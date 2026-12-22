// 傷害資料、可受擊目標與傷害計算管線（M1-10；M1-12 抽出 computeDamage 管線）。
//
// - Damageable：可受傷害的目標（M1-12 的靶標、M3 的敵人、選填的玩家自身）。
// - Hitbox：碰撞體 → 目標與部位（身體／弱點）。登記在 Physics 的 SurfaceRegistry 的 owner 欄位
//   （registerHitbox），所以物理世界重建（resetWorld）時會一併清空，不另外維護一份表。
//   受擊碰撞體要放在 CollisionGroup.ENEMY（COLLISION_PRESETS.enemy），hitscan 與投射物才打得到。
// - DamageInfo：每一筆傷害（每顆彈丸、每次範圍傷害、每次近戰各一筆），經 EventBus 的 `combat:damage` 發出。
//   payload 物件重複使用：要保存請自行複製。
// - computeDamage：傷害計算管線（基礎 → 距離衰減（範圍傷害改用半徑衰減）→ 弱點倍率 → 部位倍率）。
//   M2-02：弱點倍率乘上詞綴的爆頭加成與凍結爆頭倍率，最後乘上詞綴的傷害倍率與目標的易傷（弱點標記）；
//   元素與防禦層倍率在目標套用傷害時計算（combat/DamagePipeline.ts 的 applyLayers，依目前各層剩餘量分段），
//   實際的傷害量由 DamageOutcome.amount 寫回 DamageInfo。perk 的 modifyDamage 仍在 Ballistics.deal。
//   Ballistics 的 hitscan、投射物直擊與範圍傷害都經過這裡；M3 的敵人攻擊玩家也用同一個函式。
// - 命中區由 collider 標記：registerHitbox(physics, collider, target, 'body' | 'crit', { multiplier })。
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { SurfaceType } from '@/physics/SurfaceRegistry';

/** 命中部位：身體或弱點（爆頭／核心，套用 critMult）。 */
export type HitZone = 'body' | 'crit';

/** 傷害的傳遞方式（M2-02 加入 status：燃燒、腐蝕的持續傷害與電弧連鎖）。 */
export type DamageKind = 'hitscan' | 'projectile' | 'splash' | 'melee' | 'status';

/** 元素（M2-02）：電弧、熱能、腐蝕、冷凍。沒有元素的傷害為「動能」。 */
export type ElementId = 'arc' | 'thermal' | 'corrosive' | 'cryo';
export const ELEMENT_IDS: readonly ElementId[] = ['arc', 'thermal', 'corrosive', 'cryo'];
/** 傷害種類：動能或某個元素（防禦層倍率表的列）。 */
export type DamageType = ElementId | 'kinetic';

/** 敵人防禦層（M2-02，為 M3 準備）：護盾（藍）→ 裝甲（黃）→ 機體（白），由外到內依序承受傷害。 */
export type DefenseLayer = 'shield' | 'armor' | 'hull';
export const DEFENSE_LAYERS: readonly DefenseLayer[] = ['shield', 'armor', 'hull'];

/** 目標身上的狀態效果（M2-02 StatusEffects 建立並寫入 Damageable.status；傷害管線與目標的移動讀取）。 */
export interface DamageStatusView {
  /** 受到的傷害倍率（弱點標記；1 = 無）。 */
  readonly vulnerability: number;
  /** 腐蝕：對裝甲層的額外倍率（加在防禦層倍率上；0 = 無）。 */
  readonly armorShred: number;
  /** 凍結中（不能移動、爆頭倍率提高）。 */
  readonly frozen: boolean;
  /** 移動速度倍率（緩速；凍結時 0）。 */
  readonly speedMult: number;
}

export interface DamageInfo {
  /** 實際傷害量（已套用距離衰減、弱點倍率、部位倍率、perk 修正）。 */
  amount: number;
  /**
   * 防禦層、元素倍率與目標易傷之前的傷害（Ballistics.deal 寫入；M5-08）。命中後再引發爆炸或狀態的效果用這個值換算，
   * 否則防禦層倍率與易傷會乘兩次。省略時等於 amount（見 rawDamage）。
   */
  raw?: number;
  /** 是否命中弱點（爆頭）。 */
  isCrit: boolean;
  /** 命中點（世界座標）；範圍傷害為目標中心。 */
  readonly point: Vec3Like;
  /** 命中表面的法線；範圍傷害為「爆炸點 → 目標」方向的反向。 */
  readonly normal: Vec3Like;
  /** 傷害方向（單位向量：子彈飛行方向、爆炸點 → 目標、近戰揮擊方向）。 */
  readonly dir: Vec3Like;
  /** 造成傷害的一方（'player'；M3 的敵人用自己的 id）。 */
  source: string;
  /** 武器 id；近戰為 'melee'。 */
  weaponId: string;
  /** 這筆傷害是否擊殺目標（目標 applyDamage 的結果）。 */
  isKill: boolean;
  /** 受擊目標。 */
  target: Damageable | null;
  zone: HitZone;
  kind: DamageKind;
  /** 開火序號（同一次開火的所有彈丸、範圍傷害共用，M1-12 可合併傷害數字）。近戰為負值。 */
  shotId: number;
  /** 射擊起點（或爆炸點）到命中點的距離（m）。 */
  distance: number;
  /** 元素（M2-02；null = 動能）。 */
  element: ElementId | null;
  /** 這一筆最先打到的防禦層（M2-02；目標沒有防禦層時為 null）。 */
  layer: DefenseLayer | null;
}

/** 目標 applyDamage 的結果。 */
export interface DamageOutcome {
  /** 實際扣掉的生命（可小於 amount，例如只剩一點血）。 */
  dealt: number;
  killed: boolean;
  /** 套用防禦層與元素倍率後的傷害量（M2-02；省略時等於輸入的 amount）。寫回 DamageInfo.amount。 */
  amount?: number;
  /** 最先打到的防禦層（M2-02；省略時為 null）。 */
  layer?: DefenseLayer | null;
}

/** 可受傷害的目標。 */
export interface Damageable {
  readonly id: string;
  /** 已死亡的目標不會再被命中（hitscan 穿過、範圍傷害略過）。 */
  readonly alive: boolean;
  /** 中心點（範圍傷害距離、視線遮擋檢查、近戰鎖定用）。 */
  getCenter(out: Vec3Like): Vec3Like;
  /** 套用傷害；info 只在呼叫期間有效（物件重複使用）。 */
  applyDamage(info: Readonly<DamageInfo>): DamageOutcome;
  /** 狀態效果（M2-02：StatusEffects 第一次套用時寫入；沒有狀態時為 null 或省略）。 */
  status?: DamageStatusView | null;
  /** 被拉向 toward（speed m/s；M2-06 抓鉤模組詞綴；不能移動的目標省略）。 */
  pull?(toward: Readonly<Vec3Like>, speed: number): void;
  /**
   * 持續拉扯（M5-02 奇點手雷；每個固定步呼叫）：往 toward 移動最多 speed × dt 公尺，不離開可走的範圍、不穿牆。
   * 重型與精英依抗性打折；Boss、固定砲台與不能移動的目標省略或回傳 false。
   */
  drag?(toward: Readonly<Vec3Like>, speed: number, dt: number): boolean;
}

/** 碰撞體對應的目標與部位。 */
export interface Hitbox {
  readonly kind: 'hitbox';
  readonly target: Damageable;
  readonly zone: HitZone;
  /** 額外的部位倍率（例如裝甲 0.5）；預設 1。 */
  readonly multiplier?: number;
}

export function isHitbox(x: unknown): x is Hitbox {
  return typeof x === 'object' && x !== null && (x as { kind?: unknown }).kind === 'hitbox';
}

export function makeHitbox(target: Damageable, zone: HitZone = 'body', multiplier = 1): Hitbox {
  return { kind: 'hitbox', target, zone, multiplier };
}

/** 把碰撞體登記成受擊範圍（owner 存 Hitbox）。回傳登記的 Hitbox。 */
export function registerHitbox(
  physics: Physics,
  collider: RAPIER.Collider,
  target: Damageable,
  zone: HitZone = 'body',
  options: { multiplier?: number; surface?: SurfaceType } = {},
): Hitbox {
  const hitbox = makeHitbox(target, zone, options.multiplier ?? 1);
  physics.surfaces.register(collider.handle, { owner: hitbox, surface: options.surface ?? 'metal' });
  return hitbox;
}

/** 查詢碰撞體的 Hitbox（沒有登記或不是受擊範圍時回傳 null）。 */
export function hitboxOf(physics: Physics, handle: number): Hitbox | null {
  const owner = physics.surfaces.get(handle)?.owner;
  return isHitbox(owner) ? owner : null;
}

export function createDamageInfo(): DamageInfo {
  return {
    amount: 0,
    isCrit: false,
    point: { x: 0, y: 0, z: 0 },
    normal: { x: 0, y: 1, z: 0 },
    dir: { x: 0, y: 0, z: -1 },
    source: 'player',
    weaponId: '',
    isKill: false,
    target: null,
    zone: 'body',
    kind: 'hitscan',
    shotId: 0,
    distance: 0,
    element: null,
    layer: null,
  };
}

/** 命中後的連帶效果（爆裂彈、連鎖反應、點燃…）的換算基準：防禦層與易傷之前的傷害。 */
export function rawDamage(info: Readonly<DamageInfo>): number {
  return info.raw ?? info.amount;
}

/** 複製一筆傷害（保存用；target 保留參考）。 */
export function copyDamageInfo(src: Readonly<DamageInfo>, dst: DamageInfo = createDamageInfo()): DamageInfo {
  dst.amount = src.amount;
  if (src.raw !== undefined || dst.raw !== undefined) dst.raw = src.raw;
  dst.isCrit = src.isCrit;
  Object.assign(dst.point, src.point);
  Object.assign(dst.normal, src.normal);
  Object.assign(dst.dir, src.dir);
  dst.source = src.source;
  dst.weaponId = src.weaponId;
  dst.isKill = src.isKill;
  dst.target = src.target;
  dst.zone = src.zone;
  dst.kind = src.kind;
  dst.shotId = src.shotId;
  dst.distance = src.distance;
  dst.element = src.element;
  dst.layer = src.layer;
  return dst;
}

/**
 * 距離衰減倍率：start 以內 1、end 以外 minMult，中間線性。
 * start ≥ end 時視為沒有衰減區間（超過 start 直接 minMult）。
 */
export function falloffMultiplier(distance: number, start: number, end: number, minMult: number): number {
  if (!(distance > start)) return 1;
  if (!(end > start) || distance >= end) return minMult;
  const t = (distance - start) / (end - start);
  return 1 + (minMult - 1) * t;
}

/** 傷害計算的輸入（武器 DamageDef 的欄位 + 命中資訊）。 */
export interface DamageCalcInput {
  /** 基礎傷害（每顆彈丸、投射物直擊或範圍中心傷害）。 */
  base: number;
  /** 射擊起點（或爆炸點）到命中點的距離（m）。 */
  distance: number;
  /** 距離衰減（見 falloffMultiplier）；範圍傷害不使用。 */
  falloffStart: number;
  falloffEnd: number;
  minMult: number;
  /** 弱點倍率（zone = 'crit' 且不是範圍傷害時套用）。 */
  critMult: number;
  zone: HitZone;
  /** Hitbox 的部位倍率（預設 1）。 */
  zoneMultiplier?: number | undefined;
  /** 範圍傷害：以「距離 / 半徑」線性衰減到 minMult，不套用距離衰減與弱點。 */
  splash?: { radius: number; minMult: number } | null | undefined;
  /** 詞綴的傷害倍率（M2-02 modifyStats；預設 1）。 */
  damageMult?: number | undefined;
  /** 詞綴的爆頭傷害加成（弱點倍率 × (1 + critBonus)；預設 0）。 */
  critBonus?: number | undefined;
  /** 目標的易傷倍率（弱點標記；預設 1）。 */
  vulnerability?: number | undefined;
  /** 凍結目標的爆頭倍率（命中弱點且目標凍結時；預設 1）。 */
  frozenCritMult?: number | undefined;
}

/** 傷害計算的各階段結果（除錯面板、單元測試、M2-02 的詞綴與元素擴充）。 */
export interface DamageBreakdown {
  base: number;
  /** 距離衰減倍率（範圍傷害時為範圍衰減倍率）。 */
  falloff: number;
  /** 弱點倍率（沒有命中弱點時 1）。 */
  crit: number;
  /** 部位倍率。 */
  zone: number;
  /** 詞綴傷害倍率 × 目標易傷（M2-02；沒有時 1）。 */
  bonus: number;
  isCrit: boolean;
  /** 最終傷害 = base × falloff × crit × zone × bonus（防禦層與元素倍率在目標套用時另算）。 */
  amount: number;
}

export function createDamageBreakdown(): DamageBreakdown {
  return { base: 0, falloff: 1, crit: 1, zone: 1, bonus: 1, isCrit: false, amount: 0 };
}

/** 範圍傷害的衰減倍率：中心 1，半徑處 minMult，中間線性（半徑以外也是 minMult；呼叫端負責範圍判定）。 */
export function splashMultiplier(distance: number, radius: number, minMult: number): number {
  return falloffMultiplier(Math.min(distance, radius), 0, radius, minMult);
}

/**
 * 傷害計算管線：基礎 → 距離衰減（或範圍衰減）→ 弱點倍率（× 詞綴爆頭加成 × 凍結爆頭）→ 部位倍率 → 詞綴倍率 × 易傷。
 * 乘法順序固定（base × falloff × crit × zone × bonus）；沒有 M2-02 的欄位時 bonus = 1，結果與 M1-10 的內嵌算式逐位元相同。
 * out 可重複使用。
 */
export function computeDamage(input: Readonly<DamageCalcInput>, out: DamageBreakdown = createDamageBreakdown()): DamageBreakdown {
  const splash = input.splash ?? null;
  out.base = input.base;
  if (splash) {
    out.falloff = splashMultiplier(input.distance, splash.radius, splash.minMult);
    out.isCrit = false;
    out.crit = 1;
  } else {
    out.falloff = falloffMultiplier(input.distance, input.falloffStart, input.falloffEnd, input.minMult);
    out.isCrit = input.zone === 'crit';
    out.crit = out.isCrit ? input.critMult * (1 + (input.critBonus ?? 0)) * (input.frozenCritMult ?? 1) : 1;
  }
  out.zone = input.zoneMultiplier ?? 1;
  out.bonus = (input.damageMult ?? 1) * (input.vulnerability ?? 1);
  out.amount = out.base * out.falloff * out.crit * out.zone;
  if (out.bonus !== 1) out.amount *= out.bonus;
  return out;
}

/** DamageInfo 中的攻擊來源位置（命中點沿傷害方向倒退 distance）：受擊方向指示用。 */
export function damageSourcePosition(info: Readonly<DamageInfo>, out: Vec3Like): Vec3Like {
  out.x = info.point.x - info.dir.x * info.distance;
  out.y = info.point.y - info.dir.y * info.distance;
  out.z = info.point.z - info.dir.z * info.distance;
  return out;
}

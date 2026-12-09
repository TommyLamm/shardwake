// perk／詞綴 hook 系統（M1-10 保留介面；M2-02 擴充成詞綴使用的完整 hook）。
// WeaponDef.perks 是資料（id + 參數）；registerPerk(id, factory) 提供實作，Weapon 在設定 WeaponDef 時解析（每把武器各自一份
// hook 實例，計時與計數放在閉包裡）。沒有註冊的 id 會被忽略（只警告一次），所以存檔裡較新版本的 perk 不會讓舊版本壞掉。
//
// hook（M2-02；M2-06 的模組詞綴、M5-01 的技能共用同一組）：
//   事件：onFire、onHit、onCrit、onKill、onReload、onMagEmpty、onSlide、onDash、onWallRun、onGrappleRelease、onLand、onImpact
//   修正：modifyDamage（單筆傷害）、modifyStats（每個固定步，依空中、速度、生命比例等寫入 LiveStats）
// hook 透過 ctx.actions 對世界造成效果（爆炸、跳彈、回盾、重置 Dash、套用狀態、標記）；這些動作排進佇列，
// 在目前這筆傷害結算完之後才執行（避免重入 Ballistics），並有每步上限。ctx.random() 使用武器系統的亂數（錄影重播可重現）。
import type { DamageInfo, Damageable, ElementId } from '@/combat/Damage';
import type { Vec3Like } from '@/physics/Physics';
import type { WeaponDef, WeaponPerkRef } from '@/weapons/WeaponDef';

/** 持續修正（每步由 modifyStats 重新計算；初值為「沒有修正」）。 */
export interface LiveStats {
  /** 傷害倍率。 */
  damageMult: number;
  /** 爆頭傷害加成（弱點倍率 ×（1 + critBonus））。 */
  critBonus: number;
  /** 射速倍率。 */
  fireRateMult: number;
  /** 散布倍率。 */
  spreadMult: number;
  /** 後座倍率。 */
  recoilMult: number;
  /** 開鏡時間倍率（0 = 瞬間完成）。 */
  adsTimeMult: number;
  /** 穿透數加值（hitscan）。 */
  penetrationAdd: number;
  /** 連發數加值。 */
  burstAdd: number;
  /** 下一發必定命中弱點（原型武器「零點」）。 */
  forceCrit: boolean;
}

export function createLiveStats(): LiveStats {
  return { damageMult: 1, critBonus: 0, fireRateMult: 1, spreadMult: 1, recoilMult: 1, adsTimeMult: 1, penetrationAdd: 0, burstAdd: 0, forceCrit: false };
}

export function resetLiveStats(s: LiveStats): LiveStats {
  s.damageMult = 1;
  s.critBonus = 0;
  s.fireRateMult = 1;
  s.spreadMult = 1;
  s.recoilMult = 1;
  s.adsTimeMult = 1;
  s.penetrationAdd = 0;
  s.burstAdd = 0;
  s.forceCrit = false;
  return s;
}

export function copyLiveStats(src: Readonly<LiveStats>, dst: LiveStats): LiveStats {
  dst.damageMult = src.damageMult;
  dst.critBonus = src.critBonus;
  dst.fireRateMult = src.fireRateMult;
  dst.spreadMult = src.spreadMult;
  dst.recoilMult = src.recoilMult;
  dst.adsTimeMult = src.adsTimeMult;
  dst.penetrationAdd = src.penetrationAdd;
  dst.burstAdd = src.burstAdd;
  dst.forceCrit = src.forceCrit;
  return dst;
}

/** hook 看到的玩家狀態（WeaponManager 每步更新；沒有玩家時 present = false）。 */
export interface PerkPlayerState {
  present: boolean;
  /** 在空中（跑牆不算）。 */
  airborne: boolean;
  /** 移動狀態（ground／air／slide／wallRun／mantle／dash／grapple）。 */
  state: string;
  /** 速度（m/s）。 */
  speed: number;
  /** 開鏡進度 0..1。 */
  ads: number;
  /** 開鏡且幾乎靜止的持續時間（s）。 */
  steadyTime: number;
  /** 生命與護盾比例 0..1。 */
  healthFraction: number;
  shieldFraction: number;
}

export function createPerkPlayerState(): PerkPlayerState {
  return { present: false, airborne: false, state: 'ground', speed: 0, ads: 0, steadyTime: 0, healthFraction: 1, shieldFraction: 1 };
}

/** 對世界的動作（WeaponManager 提供；排進佇列，在這筆傷害結算後執行）。 */
export interface PerkActions {
  /** 範圍爆炸：point 周圍 radius 內的目標受到 damage（邊緣衰減到一半），不傷害自己。 */
  explode(point: Readonly<Vec3Like>, radius: number, damage: number, element: ElementId | null): void;
  /** 跳彈：從 point 跳向 range 內最近的目標（需要視線），造成 damage。 */
  ricochet(point: Readonly<Vec3Like>, range: number, damage: number, element: ElementId | null, exclude: Damageable | null): void;
  /** 回復玩家護盾。 */
  restoreShield(amount: number): void;
  /** 回充 Dash（n 格）。 */
  grantDash(n: number): void;
  /** 對目標套用元素狀態（raw 為狀態依據的傷害，potency 強度）。 */
  applyStatus(target: Damageable, element: ElementId, raw: number, potency: number): void;
  /** 弱點標記：duration 秒內受到的傷害 × vulnerability。 */
  mark(target: Damageable, vulnerability: number, duration: number): void;
  /** 玩家周圍的震波（落地震波、超載爆炸、過熱放電）：radius 內的目標受到 damage（可帶元素）。 */
  shockwave(radius: number, damage: number, element?: ElementId | null): void;
}

export const NO_PERK_ACTIONS: PerkActions = {
  explode: () => {},
  ricochet: () => {},
  restoreShield: () => {},
  grantDash: () => {},
  applyStatus: () => {},
  mark: () => {},
  shockwave: () => {},
};

/** 對武器自己的操作（Weapon 提供）。 */
export interface PerkWeaponOps {
  /** 補回彈匣 fraction（0..1，至少 1 發；過熱式為降低熱量）。回傳補回的發數。 */
  refill(fraction: number): number;
  /** 退回 n 發（機率不耗彈；過熱式為退回熱量）。 */
  refund(n: number): void;
}

/** hook 呼叫時的武器與玩家狀態（唯讀；物件重複使用，不要保存）。 */
export interface PerkContext {
  readonly def: Readonly<WeaponDef>;
  /** 彈匣剩餘（過熱式為到過熱前的發數）與容量。 */
  readonly ammo: number;
  readonly mag: number;
  readonly time: number;
  /** 熱量 0..1（彈匣式為 0）、射速爬升 0..1。 */
  readonly heat: number;
  readonly spin: number;
  readonly player: Readonly<PerkPlayerState>;
  readonly actions: PerkActions;
  readonly weapon: PerkWeaponOps;
  /** 0..1 亂數（武器系統的亂數，錄影重播可重現）。 */
  random(): number;
}

/** 一顆彈丸（或投射物）的終點（onImpact）。 */
export interface PerkImpact {
  readonly point: Readonly<Vec3Like>;
  readonly normal: Readonly<Vec3Like>;
  /** 終點打到世界（牆）。 */
  hitWorld: boolean;
  /** 命中的目標數。 */
  targets: number;
}

export interface WeaponPerkHooks {
  /** 每次開火（扣彈後）。 */
  onFire?(ctx: PerkContext): void;
  /** 傷害套用到目標前：回傳修正後的傷害量。 */
  modifyDamage?(ctx: PerkContext, info: Readonly<DamageInfo>): number;
  /** 傷害套用後（info.isKill 已決定）。 */
  onHit?(ctx: PerkContext, info: Readonly<DamageInfo>): void;
  /** 命中弱點（在 onHit 之後）。 */
  onCrit?(ctx: PerkContext, info: Readonly<DamageInfo>): void;
  /** 擊殺（在 onHit 之後）。 */
  onKill?(ctx: PerkContext, info: Readonly<DamageInfo>): void;
  /** 換彈完成（彈匣補滿時；過熱式為散熱完成）。 */
  onReload?(ctx: PerkContext): void;
  /** 打空彈匣（過熱式為過熱）。 */
  onMagEmpty?(ctx: PerkContext): void;
  /** 開始滑鏟、Dash、開始跑牆、脫鉤、落地（impactSpeed 為落地前的下落速度 m/s）。 */
  onSlide?(ctx: PerkContext): void;
  onDash?(ctx: PerkContext): void;
  onWallRun?(ctx: PerkContext): void;
  onGrappleRelease?(ctx: PerkContext): void;
  onLand?(ctx: PerkContext, impactSpeed: number): void;
  /** 每顆 hitscan 彈丸的終點與投射物的命中點。 */
  onImpact?(ctx: PerkContext, impact: Readonly<PerkImpact>): void;
  /** 每個固定步：依目前狀態寫入持續修正（從「沒有修正」開始，各 hook 依序疊上）。 */
  modifyStats?(ctx: PerkContext, stats: LiveStats): void;
}

export type PerkEventHook = 'onFire' | 'onReload' | 'onMagEmpty' | 'onSlide' | 'onDash' | 'onWallRun' | 'onGrappleRelease';
export type PerkDamageHook = 'onHit' | 'onCrit' | 'onKill';

export type PerkFactory = (params: Readonly<Record<string, number>>) => WeaponPerkHooks;

const registry = new Map<string, PerkFactory>();
const warned = new Set<string>();

/** 註冊 perk 實作；回傳取消註冊的函式。 */
export function registerPerk(id: string, factory: PerkFactory): () => void {
  registry.set(id, factory);
  return () => {
    if (registry.get(id) === factory) registry.delete(id);
  };
}

/** 是否已註冊。 */
export function hasPerk(id: string): boolean {
  return registry.has(id);
}

/** 把 perk 參照解析成 hook 清單（未註冊的 id 略過）。 */
export function resolvePerks(refs: readonly WeaponPerkRef[]): WeaponPerkHooks[] {
  const out: WeaponPerkHooks[] = [];
  for (const ref of refs) {
    const factory = registry.get(ref.id);
    if (!factory) {
      if (!warned.has(ref.id)) {
        warned.add(ref.id);
        console.warn(`[shardwake] 未知的武器 perk「${ref.id}」，已略過`);
      }
      continue;
    }
    out.push(factory(ref.params ?? {}));
  }
  return out;
}

// 敵人資料格式（M3-01；M3-02 填入 7 種敵人，M3-03 的精英與 M5-04 的變體沿用）。
//
// 一個敵人 = 組件的組合：
//   Health      defense（護盾／裝甲／機體，M2-02 的防禦層）
//   Perception  perception（視野錐、視線、聽覺、反應時間、記憶）
//   Locomotion  locomotion + movement（地面：導航網格與 Detour 群體；飛行：轉向、射線避障、3D 路點圖）
//   WeaponMount attacks（投射物或範圍重擊；強力攻擊必須有預警 telegraph）
//   Brain       brain（分層狀態機的參數與位置效用評分的權重）
// 受擊範圍 hitboxes 與外觀 visual 用同一組本地座標：原點在腳底（地面）或中心（飛行），-Z 為前方、+X 為右、+Y 為上。
// 所有數值都是設定資料（調參面板「AI/敵人」可調），邏輯不寫死數字。
import type { HitZone } from '@/combat/Damage';
import type { DropSource } from '@/loot/LootTables';

export type Vec3T = [number, number, number];
export type LocomotionKind = 'ground' | 'flying';

export interface DefenseDef {
  shield: number;
  armor: number;
  hull: number;
  /** 護盾在最後一次受傷後多久開始回復（s）與回復速度（每秒；0 = 不回復）。 */
  shieldRegenDelay: number;
  shieldRegenRate: number;
}

export interface PerceptionDef {
  /** 視野距離（m）與水平視野角（度，全角）。 */
  sightRange: number;
  fovDeg: number;
  /** 垂直視野（度，上下各半）。 */
  fovVerticalDeg: number;
  /** 近距離感知（m）：這個距離內不論方向都看得到（仍需視線）。 */
  closeRange: number;
  /** 反應時間（s）：在近距離持續看到玩家這麼久才確認（越遠越久，見 Perception）。 */
  reactionTime: number;
  /** 遠距離反應倍率：在視野距離邊緣的反應時間 = reactionTime × farReactionMult。 */
  farReactionMult: number;
  /** 失去視線後記住最後已知位置的時間（s）；之後回到警戒、前往最後已知位置搜尋。 */
  memoryTime: number;
  /** 聽覺倍率（× AI_CONFIG 的槍聲與爆炸半徑）。 */
  hearingMult: number;
  /** 眼睛高度（m；飛行為相對中心）。 */
  eyeHeight: number;
}

export interface MovementDef {
  /** 巡邏／一般移動速度與交戰時的速度（m/s）。 */
  speed: number;
  combatSpeed: number;
  /** 加速度（m/s²）。 */
  acceleration: number;
  /** 轉向速度（度/s）。 */
  turnRate: number;
  /** 體型（m）：導航半徑與高度（飛行：碰撞球半徑）。 */
  radius: number;
  height: number;
  /** 飛行高度範圍（m，地面以上；只有飛行）。 */
  flyHeightMin: number;
  flyHeightMax: number;
  /** 腳底到中心的高度（m；範圍傷害、瞄準點；飛行為 0）。 */
  centerY: number;
}

export interface BrainDef {
  /** 偏好的交戰距離（m）。 */
  preferredMin: number;
  preferredMax: number;
  /** 選位置的權重：掩體、側翼、保持視線。 */
  coverWeight: number;
  flankWeight: number;
  losWeight: number;
  /** 護盾被打破時去找掩體。 */
  coverOnShieldBreak: boolean;
  /** 在掩體停留的時間（s）。 */
  coverTime: number;
  /** 生命（機體）比例低於這個值時撤退一次（0 = 不撤退）。 */
  retreatHealth: number;
  /** 交戰中重新選位置的間隔（s）。 */
  repositionMin: number;
  repositionMax: number;
  /** 巡邏範圍（m，以生成點為中心）。 */
  patrolRadius: number;
  /** 警戒時在可疑位置搜尋的時間（s）。 */
  searchTime: number;
}

export type TelegraphKind = 'charge' | 'ground' | 'laser';

export interface TelegraphDef {
  kind: TelegraphKind;
  /** 預警時間（s）：開始預警到出手。 */
  duration: number;
  /** 雷射：出手前這段時間停止追蹤（鎖定，s），讓玩家有機會閃開。 */
  lockTime: number;
  /** 預警顏色（飽和色；深色核心與描邊由預警元件加上）。 */
  color: number;
}

export type AttackKind = 'projectile' | 'slam';

export interface AttackDef {
  id: string;
  name: string;
  kind: AttackKind;
  /** 每發傷害（重擊：中心傷害）。 */
  damage: number;
  /** 使用距離（m）。 */
  rangeMin: number;
  rangeMax: number;
  /** 冷卻（s，從出手結束起算）。 */
  cooldown: number;
  /** 投射物：速度、碰撞半徑、存在時間、連發數與間隔、散布（度）、預判（0 = 不預判，1 = 完全預判）。 */
  projectileSpeed: number;
  projectileRadius: number;
  projectileLifetime: number;
  burst: number;
  burstInterval: number;
  spreadDeg: number;
  lead: number;
  /** 槍口（本地座標）。 */
  muzzle: Vec3T;
  /** 重擊：半徑（m）、邊緣傷害倍率、中心位置（自己或目標腳下）、可跳過的高度（玩家腳底高於地面這麼多就躲過）。 */
  radius: number;
  edgeMult: number;
  target: 'self' | 'target';
  jumpClear: number;
  /** 預警（強力攻擊必填）。 */
  telegraph: TelegraphDef | null;
  /** 有多個攻擊可用時的選擇權重。 */
  weight: number;
}

export type HitShape = 'ball' | 'capsule' | 'box';

export interface HitboxDef {
  id: string;
  zone: HitZone;
  multiplier: number;
  shape: HitShape;
  /** ball：[半徑, 0, 0]；capsule：[半徑, 半長, 0]（直立）；box：半邊長。 */
  size: Vec3T;
  offset: Vec3T;
}

export type PartShape = 'box' | 'sphere' | 'cylinder' | 'cone';
export type PartMaterial = 'body' | 'trim' | 'glow' | 'weak';
export type PartAnim = 'none' | 'legL' | 'legR' | 'bob' | 'spin' | 'head';

export interface VisualPart {
  shape: PartShape;
  /** box：寬高深；sphere：[直徑, 直徑, 直徑]；cylinder／cone：[直徑, 高, 直徑]。 */
  size: Vec3T;
  offset: Vec3T;
  /** 旋轉（度，Euler XYZ）。 */
  rot?: Vec3T;
  material: PartMaterial;
  anim?: PartAnim;
}

export interface EnemyVisualDef {
  /** 機體（深色受光）、飾條（中灰受光）、發光（眼睛）、弱點發光的顏色。 */
  bodyColor: number;
  trimColor: number;
  glowColor: number;
  weakColor: number;
  parts: VisualPart[];
}

export interface EnemyDef {
  id: string;
  name: string;
  locomotion: LocomotionKind;
  defense: DefenseDef;
  perception: PerceptionDef;
  movement: MovementDef;
  brain: BrainDef;
  attacks: AttackDef[];
  hitboxes: HitboxDef[];
  visual: EnemyVisualDef;
  /** 擊毀時的掉落來源（M2-03 的掉落表；null = 不掉落）。 */
  loot: DropSource | null;
}

/** 預設值（M3-02 的資料只寫和預設不同的欄位也可以，用 defineEnemy 補齊）。 */
export const ATTACK_DEFAULTS: Omit<AttackDef, 'id' | 'name' | 'kind' | 'damage'> = {
  rangeMin: 0,
  rangeMax: 40,
  cooldown: 2,
  projectileSpeed: 30,
  projectileRadius: 0.2,
  projectileLifetime: 3,
  burst: 1,
  burstInterval: 0.12,
  spreadDeg: 1.5,
  lead: 0,
  muzzle: [0, 1.3, -0.5],
  radius: 4,
  edgeMult: 0.5,
  target: 'self',
  jumpClear: 1.1,
  telegraph: null,
  weight: 1,
};

export function attack(a: Pick<AttackDef, 'id' | 'name' | 'kind' | 'damage'> & Partial<AttackDef>): AttackDef {
  return { ...ATTACK_DEFAULTS, ...a, muzzle: [...(a.muzzle ?? ATTACK_DEFAULTS.muzzle)] as Vec3T };
}

/**
 * 驗證敵人資料：數值範圍、受擊範圍、強力攻擊必須有足夠長的預警。回傳錯誤訊息（空陣列 = 合法）。
 */
export function validateEnemyDef(def: EnemyDef, rules: { strongAttackDamage: number; minTelegraphTime: number }): string[] {
  const e: string[] = [];
  const where = `敵人「${def.id}」`;
  if (!def.id) e.push('缺少 id');
  if (!(def.defense.hull > 0)) e.push(`${where}：機體必須 > 0`);
  if (def.defense.shield < 0 || def.defense.armor < 0) e.push(`${where}：護盾與裝甲不可為負`);
  if (!(def.movement.speed > 0) || !(def.movement.radius > 0)) e.push(`${where}：速度與半徑必須 > 0`);
  if (def.locomotion === 'flying' && !(def.movement.flyHeightMax >= def.movement.flyHeightMin)) e.push(`${where}：飛行高度範圍不合法`);
  if (!(def.perception.sightRange > 0) || !(def.perception.fovDeg > 0 && def.perception.fovDeg <= 360)) e.push(`${where}：視野不合法`);
  if (!(def.perception.reactionTime >= 0)) e.push(`${where}：反應時間不可為負`);
  if (!(def.brain.preferredMax >= def.brain.preferredMin)) e.push(`${where}：偏好距離不合法`);
  if (def.hitboxes.length === 0) e.push(`${where}：沒有受擊範圍`);
  if (!def.hitboxes.some((h) => h.zone === 'body')) e.push(`${where}：至少需要一個身體受擊範圍`);
  if (def.attacks.length === 0) e.push(`${where}：沒有攻擊`);
  const ids = new Set<string>();
  for (const a of def.attacks) {
    const aw = `${where} 的攻擊「${a.id}」`;
    if (ids.has(a.id)) e.push(`${aw}：id 重複`);
    ids.add(a.id);
    if (!(a.damage > 0)) e.push(`${aw}：傷害必須 > 0`);
    if (!(a.rangeMax >= a.rangeMin)) e.push(`${aw}：距離不合法`);
    if (a.kind === 'projectile' && (!(a.projectileSpeed > 0) || !(a.burst >= 1))) e.push(`${aw}：投射物速度與連發數不合法`);
    if (a.kind === 'slam' && !(a.radius > 0)) e.push(`${aw}：重擊半徑必須 > 0`);
    const total = a.kind === 'projectile' ? a.damage * Math.max(1, a.burst) : a.damage;
    if (total >= rules.strongAttackDamage) {
      if (!a.telegraph) e.push(`${aw}：強力攻擊（${total}）沒有預警`);
      else if (a.telegraph.duration < rules.minTelegraphTime) e.push(`${aw}：預警 ${a.telegraph.duration} s 短於 ${rules.minTelegraphTime} s`);
    }
    if (a.telegraph && a.telegraph.kind === 'laser' && !(a.telegraph.lockTime >= 0 && a.telegraph.lockTime < a.telegraph.duration)) {
      e.push(`${aw}：雷射鎖定時間必須在 0 與預警時間之間`);
    }
    if (a.kind === 'slam' && a.telegraph && a.telegraph.kind !== 'ground') e.push(`${aw}：範圍重擊要用地面範圍預警`);
  }
  return e;
}

// 裝備模組資料表（M2-06；M5-02 加上手雷與超載核心，共 5 欄）：各自的基礎數值、詞綴與名稱。純資料，調參面板「裝備模組」可調。
// 手雷與超載核心另有「類型」（variants：GrenadeConfig、OverdriveConfig 的資料），存在物品的 variant。
//
// - 模組物品只存正規化擲骰值（0–1），最終數值 = 這裡的範圍 × 擲骰值（與 M2-01 的武器相同），平衡調整會套用到舊物品。
// - 基礎數值（stats）：每個模組都有，擲骰值依稀有度的擲骰下限（RARITIES.rollFloor）。
//   op 'mul'：倍率 = lerp(range, roll)；op 'add'：加值 = lerp(range, roll)（levelScaled 時再乘等級成長）。
// - 詞綴（MODULE_AFFIXES）：每個稀有度有固定的欄位數（MODULE_RARITY_SLOTS）；等級 T1–T3 依物品等級解鎖（沿用 M2-02 的 AFFIX_CONFIG）。
//   詞綴的數值在等級範圍內以詞綴自己的擲骰值內插；mods 修正玩家數值（StatAggregator 的 gear 層），perk 是事件效果（GearPerks.ts）。
//   說明文字的數字就是效果用的數字（百分比是 % 數值）。
import type { RarityId } from '@/loot/tables/rarity';
import { DEFAULT_GRENADE_TYPE, GRENADE_TYPES } from '@/grenades/GrenadeConfig';
import { DEFAULT_OVERDRIVE_TYPE, OVERDRIVE_TYPES } from '@/overdrive/OverdriveConfig';
import type { PlayerStatId } from '@/stats/PlayerStats';
import type { StatMod } from '@/stats/StatAggregator';
import type { SupportIconId } from '@/ui/supportIcons';

export type ModuleSlotId = 'shield' | 'thruster' | 'grapple' | 'grenade' | 'overdrive';
export const MODULE_SLOT_IDS: readonly ModuleSlotId[] = ['shield', 'thruster', 'grapple', 'grenade', 'overdrive'];
/** M5-02 加入的欄位：生成時用獨立的亂數決定是否換成這些欄位，其餘種子生成的模組與之前完全相同。 */
export const SUPPORT_SLOT_IDS: readonly ModuleSlotId[] = ['grenade', 'overdrive'];

/** 每一欄各一個值。 */
export function moduleSlotRecord<T>(make: (slot: ModuleSlotId) => T): Record<ModuleSlotId, T> {
  return Object.fromEntries(MODULE_SLOT_IDS.map((s) => [s, make(s)])) as Record<ModuleSlotId, T>;
}

export function isModuleSlotId(x: unknown): x is ModuleSlotId {
  return typeof x === 'string' && (MODULE_SLOT_IDS as readonly string[]).includes(x);
}

/** 模組的基礎數值。 */
export interface ModuleStatDef {
  /** 擲骰值的 key（存在物品的 rolls）。 */
  id: string;
  stat: PlayerStatId;
  op: 'add' | 'mul';
  /** 擲骰 0 → range[0]、擲骰 1 → range[1]。 */
  range: [number, number];
  /** add 類：乘上等級成長（MODULE_CONFIG.capacityGrowth）。 */
  levelScaled?: boolean;
}

/** 模組的類型（M5-02：手雷種類、超載核心種類）。 */
export interface ModuleVariantDef {
  id: string;
  name: string;
  description: string;
  /** 圖示（ui/supportIcons.ts 的 id）。 */
  icon: SupportIconId;
  weight: number;
}

export interface ModuleTypeDef {
  id: ModuleSlotId;
  name: string;
  /** 一句話說明（物品卡、背包）。 */
  description: string;
  stats: ModuleStatDef[];
  /** 掉落時的類型權重。 */
  weight: number;
  /** 地面模型配色（sRGB）。 */
  colors: { body: string; accent: string };
  /** 類型（有的欄位才有）與不認得時使用的類型。 */
  variants?: Readonly<Record<string, ModuleVariantDef>>;
  defaultVariant?: string;
}

export const MODULE_TYPES: Record<ModuleSlotId, ModuleTypeDef> = {
  shield: {
    id: 'shield',
    name: '護盾模組',
    description: '護盾容量、回復延遲與回復速度',
    stats: [
      { id: 'capacity', stat: 'maxShield', op: 'add', range: [10, 40], levelScaled: true },
      { id: 'delay', stat: 'shieldRegenDelay', op: 'mul', range: [1, 0.75] },
      { id: 'rate', stat: 'shieldRegenRate', op: 'mul', range: [1, 1.4] },
    ],
    weight: 1,
    colors: { body: '#c9d4de', accent: '#2c7fd6' },
  },
  thruster: {
    id: 'thruster',
    name: '推進器模組',
    description: 'Dash 回充、噴射燃料與燃料回充',
    stats: [
      { id: 'dashRecharge', stat: 'dashRechargeTime', op: 'mul', range: [1, 0.8] },
      { id: 'fuel', stat: 'jetFuel', op: 'mul', range: [1, 1.35] },
      { id: 'fuelRate', stat: 'jetRechargeRate', op: 'mul', range: [1, 1.3] },
    ],
    weight: 1,
    colors: { body: '#d3d7dc', accent: '#e0762a' },
  },
  grapple: {
    id: 'grapple',
    name: '抓鉤模組',
    description: '抓鉤冷卻、射程與拉力',
    stats: [
      { id: 'cooldown', stat: 'grappleCooldown', op: 'mul', range: [1, 0.75] },
      { id: 'range', stat: 'grappleRange', op: 'mul', range: [1, 1.2] },
      { id: 'pull', stat: 'grapplePullAccel', op: 'mul', range: [1, 1.3] },
    ],
    weight: 1,
    colors: { body: '#cfd6cc', accent: '#2fae6a' },
  },
  grenade: {
    id: 'grenade',
    name: '手雷模組',
    description: '決定手雷類型；充能時間、傷害與範圍',
    stats: [
      { id: 'recharge', stat: 'grenadeRechargeTime', op: 'mul', range: [1, 0.78] },
      { id: 'damage', stat: 'grenadeDamage', op: 'mul', range: [1, 1.25] },
      { id: 'radius', stat: 'grenadeRadius', op: 'mul', range: [1, 1.12] },
    ],
    weight: 0.75,
    colors: { body: '#d6cfc6', accent: '#c9572f' },
    variants: GRENADE_TYPES,
    defaultVariant: DEFAULT_GRENADE_TYPE,
  },
  overdrive: {
    id: 'overdrive',
    name: '超載核心',
    description: '決定超載技能；充能速度、持續時間與強度',
    stats: [
      { id: 'charge', stat: 'overdriveCharge', op: 'mul', range: [1, 1.2] },
      { id: 'duration', stat: 'overdriveDuration', op: 'mul', range: [1, 1.2] },
      { id: 'power', stat: 'overdrivePower', op: 'mul', range: [1, 1.2] },
    ],
    weight: 0.75,
    colors: { body: '#d2cedb', accent: '#8a5bd6' },
    variants: OVERDRIVE_TYPES,
    defaultVariant: DEFAULT_OVERDRIVE_TYPE,
  },
};

/** 詞綴的一個數值：三個等級的範圍（T1、T2、T3）。 */
export interface ModuleAffixValue {
  id: string;
  tiers: [[number, number], [number, number], [number, number]];
  /** 取整的步長（預設 1）。 */
  step?: number;
  /** 傷害類：乘上等級倍率（LOOT_CONFIG.damageGrowth，與武器傷害同一條曲線）。 */
  levelScaled?: boolean;
}

export type ModuleAffixKind = 'normal' | 'legendary';

export interface ModuleAffixDef {
  id: string;
  slot: ModuleSlotId;
  kind: ModuleAffixKind;
  /** 名稱用的形容詞 key（MODULE_NAME_ADJECTIVES）。 */
  nameKey: string;
  /** 說明文字：{值 id} 會換成實際數值，{fixed 參數} 換成固定參數。 */
  text: string;
  values: ModuleAffixValue[];
  /** 固定參數（冷卻、拉力等，不擲骰）。 */
  fixed?: Record<string, number>;
  /** 玩家數值修正（v = 數值與固定參數）。 */
  mods?: (v: Readonly<Record<string, number>>) => StatMod<PlayerStatId>[];
  /** 事件效果（GearPerks 的 id；參數 = 數值與固定參數）。 */
  perk?: string;
  weight: number;
}

const T = (a: [number, number], b: [number, number], c: [number, number]): ModuleAffixValue['tiers'] => [a, b, c];
const pct = (v: number): number => v / 100;

const LIST: ModuleAffixDef[] = [
  // ── 護盾 ──
  {
    id: 'shield.capacity',
    slot: 'shield',
    kind: 'normal',
    nameKey: 'bulwark',
    text: '護盾容量 +{pct}%',
    values: [{ id: 'pct', tiers: T([6, 10], [10, 15], [15, 22]) }],
    mods: (v) => [{ stat: 'maxShield', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'shield.quickRegen',
    slot: 'shield',
    kind: 'normal',
    nameKey: 'swift',
    text: '護盾回復延遲 −{pct}%',
    values: [{ id: 'pct', tiers: T([8, 12], [12, 18], [18, 25]) }],
    mods: (v) => [{ stat: 'shieldRegenDelay', mul: 1 - pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'shield.breakNova',
    slot: 'shield',
    kind: 'normal',
    nameKey: 'nova',
    text: '護盾被打破時釋放震波：半徑 {radius} m、{damage} 傷害（冷卻 {cooldown} 秒）',
    values: [
      { id: 'radius', tiers: T([4, 5], [5, 6], [6, 7]), step: 0.5 },
      { id: 'damage', tiers: T([60, 90], [90, 140], [140, 200]), levelScaled: true },
    ],
    fixed: { cooldown: 8 },
    perk: 'shield.breakNova',
    weight: 0.9,
  },
  {
    id: 'shield.breakHaste',
    slot: 'shield',
    kind: 'normal',
    nameKey: 'haste',
    text: '護盾被打破時移動速度 +{pct}%，持續 {duration} 秒',
    values: [
      { id: 'pct', tiers: T([10, 15], [15, 22], [22, 30]) },
      { id: 'duration', tiers: T([3, 3], [3, 4], [4, 5]), step: 0.5 },
    ],
    perk: 'shield.breakHaste',
    weight: 0.9,
  },
  {
    id: 'shield.fullPower',
    slot: 'shield',
    kind: 'normal',
    nameKey: 'overflow',
    text: '護盾全滿時武器傷害 +{pct}%',
    values: [{ id: 'pct', tiers: T([5, 8], [8, 12], [12, 16]) }],
    perk: 'shield.fullPower',
    weight: 0.9,
  },
  {
    id: 'shield.killRestore',
    slot: 'shield',
    kind: 'normal',
    nameKey: 'siphon',
    text: '擊毀敵人時回復 {amount} 護盾',
    values: [{ id: 'amount', tiers: T([8, 12], [12, 18], [18, 26]) }],
    perk: 'shield.killRestore',
    weight: 0.8,
  },
  {
    id: 'shield.legend.secondWind',
    slot: 'shield',
    kind: 'legendary',
    nameKey: 'secondWind',
    text: '護盾被打破時立即回復 {pct}% 護盾（每 {cooldown} 秒一次）',
    values: [{ id: 'pct', tiers: T([40, 60], [40, 60], [40, 60]) }],
    fixed: { cooldown: 20 },
    perk: 'shield.secondWind',
    weight: 1,
  },
  // ── 推進器 ──
  {
    id: 'thruster.extraDash',
    slot: 'thruster',
    kind: 'normal',
    nameKey: 'blink',
    text: 'Dash 充能 +{charges}',
    values: [{ id: 'charges', tiers: T([1, 1], [1, 1], [1, 1]) }],
    mods: (v) => [{ stat: 'dashCharges', add: v.charges! }],
    weight: 0.8,
  },
  {
    id: 'thruster.dashDistance',
    slot: 'thruster',
    kind: 'normal',
    nameKey: 'stride',
    text: 'Dash 距離 +{pct}%',
    values: [{ id: 'pct', tiers: T([6, 10], [10, 14], [14, 20]) }],
    mods: (v) => [{ stat: 'dashDistance', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'thruster.jumpBoost',
    slot: 'thruster',
    kind: 'normal',
    nameKey: 'soar',
    text: '二段跳速度 +{pct}%',
    values: [{ id: 'pct', tiers: T([5, 8], [8, 12], [12, 16]) }],
    mods: (v) => [{ stat: 'doubleJumpSpeed', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'thruster.jetThrust',
    slot: 'thruster',
    kind: 'normal',
    nameKey: 'flare',
    text: '噴射推力 +{pct}%',
    values: [{ id: 'pct', tiers: T([8, 12], [12, 18], [18, 25]) }],
    mods: (v) => [{ stat: 'jetThrust', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'thruster.dashShield',
    slot: 'thruster',
    kind: 'normal',
    nameKey: 'aegis',
    text: 'Dash 時回復 {amount} 護盾（冷卻 {cooldown} 秒）',
    values: [{ id: 'amount', tiers: T([10, 15], [15, 22], [22, 30]) }],
    fixed: { cooldown: 2 },
    perk: 'thruster.dashShield',
    weight: 0.8,
  },
  {
    id: 'thruster.legend.tripleJump',
    slot: 'thruster',
    kind: 'legendary',
    nameKey: 'triple',
    text: '空中跳躍次數 +{jumps}（三段跳）',
    values: [{ id: 'jumps', tiers: T([1, 1], [1, 1], [1, 1]) }],
    mods: (v) => [{ stat: 'doubleJumpCount', add: v.jumps! }],
    weight: 1,
  },
  // ── 抓鉤 ──
  {
    id: 'grapple.maxSpeed',
    slot: 'grapple',
    kind: 'normal',
    nameKey: 'reel',
    text: '抓鉤速度上限 +{pct}%',
    values: [{ id: 'pct', tiers: T([5, 8], [8, 12], [12, 16]) }],
    mods: (v) => [{ stat: 'grappleMaxSpeed', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'grapple.jumpBoost',
    slot: 'grapple',
    kind: 'normal',
    nameKey: 'spring',
    text: '按跳脫鉤時往上 +{speed} m/s',
    values: [{ id: 'speed', tiers: T([1, 1.5], [1.5, 2.5], [2.5, 3.5]), step: 0.5 }],
    mods: (v) => [{ stat: 'grappleJumpBoost', add: v.speed! }],
    weight: 1,
  },
  {
    id: 'grapple.quickHook',
    slot: 'grapple',
    kind: 'normal',
    nameKey: 'quick',
    text: '鉤爪飛行速度 +{pct}%、落空冷卻 −{pct}%',
    values: [{ id: 'pct', tiers: T([10, 15], [15, 22], [22, 30]) }],
    mods: (v) => [
      { stat: 'grappleHookSpeed', mul: 1 + pct(v.pct!) },
      { stat: 'grappleMissCooldown', mul: 1 - pct(v.pct!) },
    ],
    weight: 1,
  },
  {
    id: 'grapple.releaseShock',
    slot: 'grapple',
    kind: 'normal',
    nameKey: 'quake',
    text: '脫鉤時釋放震波：半徑 {radius} m、{damage} 傷害（冷卻 {cooldown} 秒）',
    values: [
      { id: 'radius', tiers: T([4, 5], [5, 6], [6, 7]), step: 0.5 },
      { id: 'damage', tiers: T([40, 60], [60, 90], [90, 130]), levelScaled: true },
    ],
    fixed: { cooldown: 3 },
    perk: 'grapple.releaseShock',
    weight: 0.9,
  },
  {
    id: 'grapple.yank',
    slot: 'grapple',
    kind: 'normal',
    nameKey: 'seize',
    text: '抓鉤射向敵人時把它拉近，並使它受到的傷害 +{pct}%（{duration} 秒）',
    values: [{ id: 'pct', tiers: T([10, 15], [15, 20], [20, 25]) }],
    fixed: { duration: 4, pull: 16 },
    perk: 'grapple.yank',
    weight: 0.9,
  },
  {
    id: 'grapple.legend.slingshot',
    slot: 'grapple',
    kind: 'legendary',
    nameKey: 'slingshot',
    text: '脫鉤時往視線方向加速 {speed} m/s；抓鉤冷卻 −{cd}%',
    values: [
      { id: 'speed', tiers: T([4, 6], [4, 6], [4, 6]), step: 0.5 },
      { id: 'cd', tiers: T([15, 25], [15, 25], [15, 25]) },
    ],
    mods: (v) => [{ stat: 'grappleCooldown', mul: 1 - pct(v.cd!) }],
    perk: 'grapple.slingshot',
    weight: 1,
  },
  // ── 手雷（M5-02）──
  {
    id: 'grenade.extraCharge',
    slot: 'grenade',
    kind: 'normal',
    nameKey: 'bandolier',
    text: '手雷數量 +{charges}',
    values: [{ id: 'charges', tiers: T([1, 1], [1, 1], [1, 1]) }],
    mods: (v) => [{ stat: 'grenadeCharges', add: v.charges! }],
    weight: 0.8,
  },
  {
    id: 'grenade.payload',
    slot: 'grenade',
    kind: 'normal',
    nameKey: 'payload',
    text: '手雷傷害 +{pct}%',
    values: [{ id: 'pct', tiers: T([8, 12], [12, 18], [18, 25]) }],
    mods: (v) => [{ stat: 'grenadeDamage', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'grenade.wideBlast',
    slot: 'grenade',
    kind: 'normal',
    nameKey: 'wideBlast',
    text: '手雷範圍 +{pct}%',
    values: [{ id: 'pct', tiers: T([6, 10], [10, 14], [14, 20]) }],
    mods: (v) => [{ stat: 'grenadeRadius', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'grenade.killCharge',
    slot: 'grenade',
    kind: 'normal',
    nameKey: 'scavenge',
    text: '擊毀敵人時回充 {pct}% 的一枚手雷（冷卻 {cooldown} 秒）',
    values: [{ id: 'pct', tiers: T([10, 14], [14, 18], [18, 24]) }],
    fixed: { cooldown: 1 },
    perk: 'grenade.killCharge',
    weight: 0.9,
  },
  {
    id: 'grenade.throwFury',
    slot: 'grenade',
    kind: 'normal',
    nameKey: 'fury',
    text: '投擲後 {duration} 秒武器傷害 +{pct}%',
    values: [{ id: 'pct', tiers: T([8, 12], [12, 16], [16, 22]) }],
    fixed: { duration: 4 },
    perk: 'grenade.throwFury',
    weight: 0.9,
  },
  {
    id: 'grenade.legend.twin',
    slot: 'grenade',
    kind: 'legendary',
    nameKey: 'twin',
    text: '投擲時多投出一枚，造成 {pct}% 傷害（不消耗數量）',
    values: [{ id: 'pct', tiers: T([45, 65], [45, 65], [45, 65]) }],
    perk: 'grenade.twin',
    weight: 1,
  },
  // ── 超載核心（M5-02）──
  {
    id: 'overdrive.quickCharge',
    slot: 'overdrive',
    kind: 'normal',
    nameKey: 'conduit',
    text: '超載充能 +{pct}%',
    values: [{ id: 'pct', tiers: T([6, 10], [10, 15], [15, 20]) }],
    mods: (v) => [{ stat: 'overdriveCharge', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'overdrive.longer',
    slot: 'overdrive',
    kind: 'normal',
    nameKey: 'sustain',
    text: '超載持續時間 +{pct}%（軌道打擊為砲彈數）',
    values: [{ id: 'pct', tiers: T([8, 12], [12, 18], [18, 25]) }],
    mods: (v) => [{ stat: 'overdriveDuration', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'overdrive.amplify',
    slot: 'overdrive',
    kind: 'normal',
    nameKey: 'amplify',
    text: '超載強度 +{pct}%（緩流更慢、超頻更快、轟炸傷害更高）',
    values: [{ id: 'pct', tiers: T([8, 12], [12, 18], [18, 25]) }],
    mods: (v) => [{ stat: 'overdrivePower', mul: 1 + pct(v.pct!) }],
    weight: 1,
  },
  {
    id: 'overdrive.barrier',
    slot: 'overdrive',
    kind: 'normal',
    nameKey: 'barrier',
    text: '啟動超載時回復 {pct}% 護盾',
    values: [{ id: 'pct', tiers: T([25, 35], [35, 50], [50, 70]) }],
    perk: 'overdrive.barrier',
    weight: 0.9,
  },
  {
    id: 'overdrive.haste',
    slot: 'overdrive',
    kind: 'normal',
    nameKey: 'rushing',
    text: '超載生效期間移動速度 +{pct}%',
    values: [{ id: 'pct', tiers: T([8, 12], [12, 16], [16, 22]) }],
    perk: 'overdrive.haste',
    weight: 0.9,
  },
  {
    id: 'overdrive.legend.residual',
    slot: 'overdrive',
    kind: 'legendary',
    nameKey: 'residual',
    text: '超載自然結束後保留 {pct}% 充能',
    values: [{ id: 'pct', tiers: T([18, 28], [18, 28], [18, 28]) }],
    perk: 'overdrive.residual',
    weight: 1,
  },
];

export const MODULE_AFFIXES: Record<string, ModuleAffixDef> = Object.fromEntries(LIST.map((a) => [a.id, a]));
export const MODULE_AFFIX_IDS: readonly string[] = LIST.map((a) => a.id);

/** 各稀有度的詞綴欄位數（模組沒有原型稀有度，生成時降為傳說）。 */
export const MODULE_RARITY_SLOTS: Record<RarityId, { normal: number; legendary: number }> = {
  common: { normal: 0, legendary: 0 },
  uncommon: { normal: 1, legendary: 0 },
  rare: { normal: 1, legendary: 0 },
  epic: { normal: 2, legendary: 0 },
  legendary: { normal: 2, legendary: 1 },
  prototype: { normal: 2, legendary: 1 },
};

/** 名稱的形容詞（依第一個詞綴的 nameKey；沒有詞綴時依基礎數值最高的擲骰）。 */
export const MODULE_NAME_ADJECTIVES: Record<string, readonly string[]> = {
  bulwark: ['堅壁', '厚甲'],
  swift: ['迅復', '速癒'],
  nova: ['爆環', '新星'],
  haste: ['疾逃', '脫兔'],
  overflow: ['盈能', '滿載'],
  siphon: ['汲能', '噬光'],
  secondWind: ['不屈', '再起'],
  blink: ['連閃', '雙影'],
  stride: ['長躍', '縱步'],
  soar: ['騰空', '凌雲'],
  flare: ['炎翼', '焰尾'],
  aegis: ['盾閃', '護翼'],
  triple: ['三段', '天梯'],
  reel: ['疾索', '急捲'],
  spring: ['彈跳', '躍索'],
  quick: ['迅鉤', '飛爪'],
  quake: ['震鉤', '撼地'],
  seize: ['擒拿', '奪命'],
  slingshot: ['彈弓', '投石'],
  bandolier: ['彈帶', '滿袋'],
  payload: ['重裝', '烈性'],
  wideBlast: ['廣域', '擴散'],
  scavenge: ['拾荒', '回收'],
  fury: ['狂擲', '乘勢'],
  twin: ['雙生', '成對'],
  conduit: ['導流', '引能'],
  sustain: ['綿長', '恆久'],
  amplify: ['增幅', '極化'],
  barrier: ['壁壘', '屏障'],
  rushing: ['奔湧', '疾流'],
  residual: ['餘燼', '迴響'],
  // 基礎數值
  capacity: ['厚實', '充盈'],
  delay: ['敏捷', '速應'],
  rate: ['湧泉', '奔流'],
  dashRecharge: ['回風', '急速'],
  fuel: ['長航', '續航'],
  fuelRate: ['回燃', '復熾'],
  cooldown: ['輕捷', '連環'],
  range: ['遠望', '長索'],
  pull: ['強拉', '巨力'],
  recharge: ['速裝', '連投'],
  damage: ['猛爆', '熾烈'],
  radius: ['寬幅', '席捲'],
  charge: ['蓄勢', '聚能'],
  duration: ['延時', '長鳴'],
  power: ['過載', '強能'],
};

export const MODULE_NAME_FALLBACK: readonly string[] = ['標準', '制式'];

export interface ModuleConfig {
  /** add 類基礎數值（護盾容量）的等級成長：× (1 + capacityGrowth × (等級 − 1))。 */
  capacityGrowth: number;
  /** 分解得到的晶核碎片倍率（相對武器）。 */
  salvageMult: number;
}

/** 模組的類型資料；不認得的 id（較新版本）用該欄的預設類型；沒有類型的欄位回傳 null。 */
export function moduleVariant(slot: ModuleSlotId, variant: string | null | undefined): ModuleVariantDef | null {
  const type = MODULE_TYPES[slot];
  if (!type.variants) return null;
  return (variant && Object.hasOwn(type.variants, variant) ? type.variants[variant] : type.variants[type.defaultVariant ?? '']) ?? null;
}

export const MODULE_CONFIG: ModuleConfig = {
  capacityGrowth: 0.03,
  salvageMult: 1,
};

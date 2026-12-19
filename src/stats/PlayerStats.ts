// 玩家數值（M2-06）：所有會被裝備模組、技能與增益修正的玩家數值，與它們的基礎值來源。
//
// - 能力數值（ABILITY_STATS）：基礎值是 MovementConfig 的同名欄位（M1-07 的調參面板照常調整），Abilities.stat() 讀這裡的最終值。
// - 護盾：maxShield、shieldRegenDelay、shieldRegenRate，基礎值是 PlayerHealthConfig（調參面板「戰鬥/玩家」）。
// - 倍率類（基礎值 1）：moveSpeed（地面目標速度）、weaponDamage（武器傷害）、dashRechargeRate（Dash 回充速度；M3-03 精英的電磁脈衝以倍率 0 停止回充）。
// 數值彙整見 StatAggregator.ts（基礎 → 裝備 → 技能 → 增益）。
import type { PlayerHealthConfig } from '@/combat/PlayerHealth';
import type { MovementConfig } from '@/player/MovementConfig';
import { GRENADE_CONFIG } from '@/grenades/GrenadeConfig';
import { StatAggregator, type StatRule } from '@/stats/StatAggregator';

/** 可被修正的能力數值（MovementConfig 的欄位；M1-07 起由 Abilities.stat 讀取）。 */
export const ABILITY_STATS = [
  'doubleJumpCount',
  'doubleJumpSpeed',
  'doubleJumpRedirect',
  'jetThrust',
  'jetMaxRiseSpeed',
  'jetHorizontalAccel',
  'jetHorizontalMaxSpeed',
  'jetFuel',
  'jetRechargeDelay',
  'jetRechargeRate',
  'dashCharges',
  'dashRechargeTime',
  'dashDistance',
  'dashDuration',
  'dashExitMinSpeed',
  'grappleHookSpeed',
  'grappleRange',
  'grappleMissCooldown',
  'grapplePullAccel',
  'grappleSteerAccel',
  'grappleMaxSpeed',
  'grappleGravityScale',
  'grappleJumpBoost',
  'grappleMaxTime',
  'grappleCooldown',
  // M5-01：滑鏟、跑牆、蹬牆跳與空中操控（疾行技能樹）。
  'airAccel',
  'airControlDegPerSec',
  'airSpeedSoftCap',
  'slideBoost',
  'slideBoostMaxSpeed',
  'slideFriction',
  'wallRunMaxTime',
  'wallRunEntrySpeed',
  'wallJumpUpSpeed',
  'wallJumpNormalSpeed',
] as const satisfies readonly (keyof MovementConfig)[];

export type AbilityStat = (typeof ABILITY_STATS)[number];

/** 護盾數值（PlayerHealthConfig 的欄位）。 */
export const SHIELD_STATS = ['maxShield', 'shieldRegenDelay', 'shieldRegenRate'] as const satisfies readonly (keyof PlayerHealthConfig)[];
export type ShieldStat = (typeof SHIELD_STATS)[number];

/**
 * 倍率類（基礎值 1）。weapon*（M5-01）由 WeaponManager 每步讀取（PerkHost.weaponMods）：換彈／切槍／開鏡為速度倍率（時間 ÷ 倍率），
 * 彈匣、爆頭傷害、後座、散布為倍率；damage* 為武器類型專精（weaponClassOf）；element* 為玩家武器的元素狀態強度與觸發機率（StatusEffects）。
 */
export const MULT_STATS = [
  'moveSpeed',
  'weaponDamage',
  'dashRechargeRate',
  'weaponReloadSpeed',
  'weaponMagazine',
  'weaponSwapSpeed',
  'weaponAdsSpeed',
  'weaponCrit',
  'weaponRecoil',
  'weaponSpread',
  'damageAutomatic',
  'damagePrecision',
  'damageHeavy',
  'elementPower',
  'elementChance',
  // M5-02：手雷與超載（傷害、半徑、超載充能速度、持續時間、強度）。
  'grenadeDamage',
  'grenadeRadius',
  'overdriveCharge',
  'overdriveDuration',
  'overdrivePower',
] as const;
export type MultStat = (typeof MULT_STATS)[number];

/** 手雷充能（M5-02）：基礎值是 GRENADE_CONFIG 的 charges、rechargeTime（調參面板「手雷」）。 */
export const GRENADE_STATS = ['grenadeCharges', 'grenadeRechargeTime'] as const;
export type GrenadeStat = (typeof GRENADE_STATS)[number];

export const PLAYER_STAT_IDS = [...ABILITY_STATS, ...SHIELD_STATS, ...MULT_STATS, ...GRENADE_STATS] as const;
export type PlayerStatId = (typeof PLAYER_STAT_IDS)[number];

export type PlayerStats = StatAggregator<PlayerStatId>;

const ABILITY_SET: ReadonlySet<string> = new Set(ABILITY_STATS);
const SHIELD_SET: ReadonlySet<string> = new Set(SHIELD_STATS);

export function isAbilityStat(x: string): x is AbilityStat {
  return ABILITY_SET.has(x);
}

export function isPlayerStatId(x: unknown): x is PlayerStatId {
  return typeof x === 'string' && (PLAYER_STAT_IDS as readonly string[]).includes(x);
}

export const PLAYER_STAT_RULES: Partial<Record<PlayerStatId, StatRule>> = {
  doubleJumpCount: { min: 0, integer: true },
  dashCharges: { min: 0, integer: true },
  doubleJumpRedirect: { min: 0, max: 1 },
  moveSpeed: { min: 0.1, max: 3 },
  weaponDamage: { min: 0 },
  dashRechargeRate: { min: 0, max: 10 },
  weaponReloadSpeed: { min: 0.1, max: 5 },
  weaponMagazine: { min: 0.1, max: 5 },
  weaponSwapSpeed: { min: 0.1, max: 5 },
  weaponAdsSpeed: { min: 0.1, max: 5 },
  elementChance: { min: 0, max: 5 },
  grenadeCharges: { min: 1, max: 8, integer: true },
  grenadeRechargeTime: { min: 0.5 },
  grenadeRadius: { min: 0.1, max: 3 },
  overdriveCharge: { min: 0, max: 10 },
  overdriveDuration: { min: 0.1, max: 4 },
  overdrivePower: { min: 0.1, max: 4 },
};

/** 武器類型專精的分類（M5-01）：自動、精準、重型；不認得的原型不屬於任何一類。 */
export type WeaponClass = 'automatic' | 'precision' | 'heavy';
const WEAPON_CLASSES: Readonly<Record<string, WeaponClass>> = {
  assaultRifle: 'automatic',
  smg: 'automatic',
  machineGun: 'automatic',
  beamGun: 'automatic',
  handCannon: 'precision',
  burstRifle: 'precision',
  railSniper: 'precision',
  shotgun: 'heavy',
  plasmaLauncher: 'heavy',
};
export const WEAPON_CLASS_STAT = { automatic: 'damageAutomatic', precision: 'damagePrecision', heavy: 'damageHeavy' } as const satisfies Record<WeaponClass, PlayerStatId>;

export function weaponClassOf(archetype: string): WeaponClass | null {
  return Object.hasOwn(WEAPON_CLASSES, archetype) ? WEAPON_CLASSES[archetype]! : null;
}

/** 護盾的預設基礎值（沒有 PlayerHealthConfig 時；與 PLAYER_HEALTH_CONFIG 相同）。 */
const SHIELD_DEFAULTS: Record<ShieldStat, number> = { maxShield: 100, shieldRegenDelay: 3, shieldRegenRate: 40 };

export interface PlayerStatsSources {
  movement: Readonly<MovementConfig>;
  /** 護盾的基礎值（省略時用預設值 100／3／40）。 */
  health?: Readonly<Pick<PlayerHealthConfig, ShieldStat>> | null;
}

/** 建立玩家數值彙整（基礎值讀 movement／health 設定物件的目前值）。 */
export function createPlayerStats(src: PlayerStatsSources): PlayerStats {
  return new StatAggregator<PlayerStatId>({
    keys: PLAYER_STAT_IDS,
    base: (key) => {
      if (ABILITY_SET.has(key)) return src.movement[key as AbilityStat] as number;
      if (SHIELD_SET.has(key)) return src.health ? src.health[key as ShieldStat] : SHIELD_DEFAULTS[key as ShieldStat];
      if (key === 'grenadeCharges') return GRENADE_CONFIG.charges;
      if (key === 'grenadeRechargeTime') return GRENADE_CONFIG.rechargeTime;
      return 1;
    },
    rules: PLAYER_STAT_RULES,
    defaultRule: { min: 0 },
  });
}

/** 介面顯示用：數值名稱、單位與「越小越好」。 */
export interface PlayerStatInfo {
  label: string;
  unit: string;
  /** 越小越好（冷卻、延遲）。 */
  lowerBetter?: boolean;
}

export const PLAYER_STAT_INFO: Record<PlayerStatId, PlayerStatInfo> = {
  doubleJumpCount: { label: '空中跳躍次數', unit: '次' },
  doubleJumpSpeed: { label: '二段跳速度', unit: 'm/s' },
  doubleJumpRedirect: { label: '二段跳轉向', unit: '' },
  jetThrust: { label: '噴射推力', unit: 'm/s²' },
  jetMaxRiseSpeed: { label: '噴射上升速度', unit: 'm/s' },
  jetHorizontalAccel: { label: '噴射水平推力', unit: 'm/s²' },
  jetHorizontalMaxSpeed: { label: '噴射水平速度', unit: 'm/s' },
  jetFuel: { label: '噴射燃料', unit: 's' },
  jetRechargeDelay: { label: '燃料回充延遲', unit: 's', lowerBetter: true },
  jetRechargeRate: { label: '燃料回充', unit: '/s' },
  dashCharges: { label: 'Dash 充能', unit: '格' },
  dashRechargeTime: { label: 'Dash 回充', unit: 's', lowerBetter: true },
  dashDistance: { label: 'Dash 距離', unit: 'm' },
  dashDuration: { label: 'Dash 時間', unit: 's', lowerBetter: true },
  dashExitMinSpeed: { label: 'Dash 結束速度', unit: 'm/s' },
  grappleHookSpeed: { label: '鉤爪飛行速度', unit: 'm/s' },
  grappleRange: { label: '抓鉤射程', unit: 'm' },
  grappleMissCooldown: { label: '落空冷卻', unit: 's', lowerBetter: true },
  grapplePullAccel: { label: '抓鉤拉力', unit: 'm/s²' },
  grappleSteerAccel: { label: '抓鉤轉向', unit: 'm/s²' },
  grappleMaxSpeed: { label: '抓鉤速度上限', unit: 'm/s' },
  grappleGravityScale: { label: '抓鉤中重力', unit: '×', lowerBetter: true },
  grappleJumpBoost: { label: '脫鉤跳躍', unit: 'm/s' },
  grappleMaxTime: { label: '抓鉤最長時間', unit: 's' },
  grappleCooldown: { label: '抓鉤冷卻', unit: 's', lowerBetter: true },
  maxShield: { label: '護盾容量', unit: '' },
  shieldRegenDelay: { label: '護盾回復延遲', unit: 's', lowerBetter: true },
  shieldRegenRate: { label: '護盾回復速度', unit: '/s' },
  moveSpeed: { label: '移動速度', unit: '×' },
  weaponDamage: { label: '武器傷害', unit: '×' },
  dashRechargeRate: { label: 'Dash 回充速度', unit: '×' },
  airAccel: { label: '空中加速', unit: '' },
  airControlDegPerSec: { label: '空中轉向', unit: '°/s' },
  airSpeedSoftCap: { label: '空中速度上限', unit: 'm/s' },
  slideBoost: { label: '滑鏟推進', unit: 'm/s' },
  slideBoostMaxSpeed: { label: '滑鏟推進上限', unit: 'm/s' },
  slideFriction: { label: '滑鏟摩擦', unit: '', lowerBetter: true },
  wallRunMaxTime: { label: '跑牆時間', unit: 's' },
  wallRunEntrySpeed: { label: '跑牆起始速度', unit: 'm/s' },
  wallJumpUpSpeed: { label: '蹬牆跳高度', unit: 'm/s' },
  wallJumpNormalSpeed: { label: '蹬牆跳推力', unit: 'm/s' },
  weaponReloadSpeed: { label: '換彈速度', unit: '×' },
  weaponMagazine: { label: '彈匣容量', unit: '×' },
  weaponSwapSpeed: { label: '切槍速度', unit: '×' },
  weaponAdsSpeed: { label: '開鏡速度', unit: '×' },
  weaponCrit: { label: '爆頭傷害', unit: '×' },
  weaponRecoil: { label: '後座', unit: '×', lowerBetter: true },
  weaponSpread: { label: '散布', unit: '×', lowerBetter: true },
  damageAutomatic: { label: '自動武器傷害', unit: '×' },
  damagePrecision: { label: '精準武器傷害', unit: '×' },
  damageHeavy: { label: '重型武器傷害', unit: '×' },
  elementPower: { label: '元素效果強度', unit: '×' },
  elementChance: { label: '元素觸發機率', unit: '×' },
  grenadeDamage: { label: '手雷傷害', unit: '×' },
  grenadeRadius: { label: '手雷範圍', unit: '×' },
  overdriveCharge: { label: '超載充能', unit: '×' },
  overdriveDuration: { label: '超載持續時間', unit: '×' },
  overdrivePower: { label: '超載強度', unit: '×' },
  grenadeCharges: { label: '手雷數量', unit: '枚' },
  grenadeRechargeTime: { label: '手雷充能時間', unit: 's', lowerBetter: true },
};

// 武器特效的表現數值（M1-11）：每種武器原型一組風格、每種表面一組命中顏色、共用的池上限與爆炸參數。
// 調參面板「武器表現/特效…」直接改寫這些物件，下一次生成就生效（池上限除外：改了要重新整理頁面）。
// 顏色為 sRGB hex；強度 × 顏色 > 1（線性）才會被 Bloom 抓到（M1-09 的發光規則）。
import type { ConfigSchema } from '@/debug/DebugPanel';
import type { SurfaceType } from '@/physics/SurfaceRegistry';

/** 槍口焰的形狀（M7-18；weapons/GunFx.ts）。 */
export type FlashKind = 'petals' | 'round' | 'sides' | 'star' | 'fan' | 'jets' | 'ring' | 'inhale' | 'cone';
/** 彈道的畫法（M7-18；Tracers）。 */
export type TracerKind = 'streak' | 'shock' | 'rail' | 'beam' | 'trio';
/** 拋殼：銅殼、大口徑、霰彈殼。 */
export type CasingKind = 'brass' | 'heavy' | 'shell';

export interface WeaponFxStyle {
  /** 槍口焰的形狀與外圈顏色（有元素時外圈換成元素的母題與顏色）、煙量 0..1、拋殼（省略 = 不拋）。 */
  flashKind: FlashKind;
  flashEdge: string;
  smoke: number;
  casing: CasingKind | null;
  /** 彈道的畫法、外緣色（芯維持 tracerColor；有元素時外緣換成元素色）、幾公尺外消失（0 = 不消失）。 */
  tracerKind: TracerKind;
  tracerEdge: string;
  tracerRange: number;
  /** 命中表面特效的大小（m）。 */
  impactScale: number;
  /** 槍口閃光：顏色、強度、大小（m，viewmodel 尺度）、持續時間（s）、世界點光源亮度。 */
  flashColor: string;
  flashIntensity: number;
  flashSize: number;
  flashTime: number;
  flashLight: number;
  /** 曳光：顏色、強度、寬度（m）、存在時間（s）、前進速度（m/s；0 = 整條立即出現）、拖尾長度（m）、每顆彈丸畫曳光的機率。 */
  tracerColor: string;
  tracerIntensity: number;
  tracerWidth: number;
  tracerLife: number;
  tracerSpeed: number;
  tracerLength: number;
  tracerChance: number;
  /** 命中火花：顆數、初速（m/s）、大小（m）、存在時間（s）。 */
  impactSparks: number;
  impactSpeed: number;
  impactSize: number;
  impactLife: number;
  /** 彈孔大小（m；0 = 不留彈孔）。 */
  decalSize: number;
}

// 顏色（M7-18）：動能是中性的象牙白（芯，ROLES.kinetic）到淡金（外緣）。稀有度色不出現在彈道。
const base: WeaponFxStyle = {
  flashKind: 'petals',
  flashEdge: '#ffb45c',
  smoke: 0.25,
  casing: 'brass',
  tracerKind: 'streak',
  tracerEdge: '#ffcf80',
  tracerRange: 0,
  impactScale: 0.3,
  flashColor: '#ffe6bd',
  flashIntensity: 5,
  flashSize: 0.16,
  flashTime: 0.05,
  flashLight: 8,
  tracerColor: '#b8b2a6',
  tracerIntensity: 9,
  tracerWidth: 0.022,
  tracerLife: 0.07,
  tracerSpeed: 420,
  tracerLength: 7,
  tracerChance: 1,
  impactSparks: 7,
  impactSpeed: 6,
  impactSize: 0.018,
  impactLife: 0.32,
  decalSize: 0.09,
};

/** 依武器原型（WeaponDef.archetype）的特效風格；未知原型用 default。 */
export const WEAPON_FX_STYLES: Record<string, WeaponFxStyle> = {
  default: { ...base },
  assaultRifle: { ...base },
  shotgun: {
    ...base,
    flashKind: 'fan',
    smoke: 1,
    casing: 'shell',
    tracerRange: 10,
    impactScale: 0.18,
    flashSize: 0.3,
    flashTime: 0.07,
    flashLight: 12,
    tracerWidth: 0.014,
    tracerLife: 0.09,
    tracerSpeed: 260,
    tracerLength: 3.2,
    tracerChance: 0.6,
    impactSparks: 3,
    impactSpeed: 4.5,
    decalSize: 0.06,
  },
  handCannon: {
    ...base,
    flashKind: 'jets',
    smoke: 0.7,
    casing: null,
    tracerKind: 'shock',
    impactScale: 0.75,
    flashSize: 0.3,
    flashTime: 0.075,
    flashLight: 12,
    tracerWidth: 0.075,
    tracerIntensity: 9,
    tracerLife: 0.2,
    tracerSpeed: 520,
    tracerLength: 0,
    impactSparks: 14,
    impactSpeed: 8,
    impactSize: 0.022,
    decalSize: 0.2,
  },
  railSniper: {
    ...base,
    flashKind: 'ring',
    smoke: 0,
    casing: null,
    tracerKind: 'rail',
    impactScale: 0.8,
    flashIntensity: 4,
    flashSize: 0.34,
    flashTime: 0.12,
    flashLight: 10,
    tracerIntensity: 10,
    tracerWidth: 0.05,
    tracerLife: 0.45,
    tracerSpeed: 0,
    tracerLength: 0,
    impactSparks: 20,
    impactSpeed: 10,
    impactSize: 0.024,
    impactLife: 0.45,
    decalSize: 0.22,
  },
  plasmaLauncher: {
    ...base,
    flashKind: 'inhale',
    smoke: 0.3,
    casing: null,
    impactScale: 0,
    flashIntensity: 6,
    flashSize: 0.28,
    flashTime: 0.14,
    flashLight: 10,
    tracerChance: 0,
    impactSparks: 0,
    decalSize: 0,
  },
  // M2-01 新原型。
  smg: {
    ...base,
    flashKind: 'round',
    smoke: 0.12,
    impactScale: 0.22,
    flashSize: 0.1,
    flashTime: 0.04,
    flashLight: 6,
    tracerWidth: 0.017,
    tracerLength: 3.4,
    tracerChance: 0.5,
    impactSparks: 4,
    impactSize: 0.014,
    decalSize: 0.07,
  },
  burstRifle: {
    ...base,
    flashKind: 'sides',
    smoke: 0,
    tracerKind: 'trio',
    flashSize: 0.2,
    tracerWidth: 0.024,
    tracerLife: 0.26,
    tracerSpeed: 520,
    tracerLength: 0,
    impactSparks: 8,
  },
  // 光束槍：命中判定是連續的 hitscan，曳光立即整條出現、壽命略長於射擊間隔 → 看起來是一道持續的光束；不留彈孔。
  beamGun: {
    ...base,
    flashKind: 'cone',
    smoke: 0,
    casing: null,
    tracerKind: 'beam',
    impactScale: 0.24,
    flashIntensity: 4,
    flashSize: 0.12,
    flashTime: 0.1,
    flashLight: 5,
    tracerIntensity: 8,
    tracerWidth: 0.055,
    tracerLife: 0.1,
    tracerSpeed: 0,
    tracerLength: 0,
    tracerChance: 1,
    impactSparks: 2,
    impactSpeed: 3,
    impactSize: 0.012,
    impactLife: 0.18,
    decalSize: 0,
  },
  machineGun: {
    ...base,
    flashKind: 'star',
    smoke: 0.35,
    casing: 'heavy',
    impactScale: 0.42,
    flashSize: 0.24,
    flashTime: 0.045,
    flashLight: 10,
    tracerWidth: 0.045,
    tracerIntensity: 11,
    tracerChance: 0.34,
    tracerLength: 14,
    tracerSpeed: 380,
    impactSparks: 6,
    decalSize: 0.12,
  },
};

export function fxStyleFor(archetype: string | undefined): WeaponFxStyle {
  return (archetype ? WEAPON_FX_STYLES[archetype] : undefined) ?? WEAPON_FX_STYLES.default!;
}

/** 命中表面：火花顏色與強度、是否留彈孔。發光表面（energy：抓鉤點、標線）換成青色火花。 */
export interface SurfaceImpactStyle {
  color: string;
  intensity: number;
  decal: boolean;
  /** 火花數倍率。 */
  sparks: number;
}

export const SURFACE_IMPACT: Record<SurfaceType, SurfaceImpactStyle> = {
  metal: { color: '#ffb36b', intensity: 5, decal: true, sparks: 1 },
  grate: { color: '#ffb36b', intensity: 5, decal: true, sparks: 1 },
  concrete: { color: '#ff9a5a', intensity: 3.5, decal: true, sparks: 0.7 },
  glass: { color: '#bfe8ff', intensity: 4, decal: true, sparks: 0.8 },
  energy: { color: '#39e6ff', intensity: 7, decal: false, sparks: 1.4 },
  hazard: { color: '#ff8a20', intensity: 5, decal: true, sparks: 1 },
};

export interface FxConfig {
  /** 池上限（啟動時建立；改了要重新整理）。 */
  maxSparks: number;
  maxTracers: number;
  maxDecals: number;
  maxExplosions: number;
  maxBolts: number;
  /** 火花重力倍率與拖尾（每 m/s 拉長的長度，s）。 */
  sparkGravity: number;
  sparkStretch: number;
  /** 低畫質時火花與曳光數量倍率。 */
  lowQualityMult: number;
  /** 低畫質：連射打同一種表面，間隔短於這個秒數就不重播命中配方。 */
  lowSprayGap: number;
  /** 彈孔：高溫邊緣持續時間（s）與離表面的距離（m）。 */
  decalHeatTime: number;
  decalLift: number;
  /** 爆炸：球殼持續時間（s）、顏色、強度；火花數、速度；焦痕大小倍率（× 半徑）；閃光點光源亮度與時間。 */
  explosionLife: number;
  explosionColor: string;
  explosionIntensity: number;
  explosionSparks: number;
  explosionSparkSpeed: number;
  explosionScorch: number;
  /** 焦痕剛留下時的高溫光（0..1）。 */
  explosionScorchHeat: number;
  explosionLight: number;
  explosionLightTime: number;
  /** 世界點光源的衰減距離（m）：槍口與爆炸。 */
  muzzleLightDistance: number;
  explosionLightDistance: number;
  /** 電漿投射物：發光半徑（× 碰撞半徑）、拖尾長度（m）、顏色與強度。 */
  boltGlowScale: number;
  boltTrail: number;
  boltColor: string;
  boltIntensity: number;
  /** 電漿彈照亮沿途地面的光（高、極致畫質）。 */
  boltLight: number;
  /** 電漿撞擊火花顏色。 */
  boltSparkColor: string;
}

export const FX_CONFIG: FxConfig = {
  maxSparks: 768,
  maxTracers: 128,
  maxDecals: 96,
  maxExplosions: 8,
  maxBolts: 32,
  sparkGravity: 1,
  sparkStretch: 0.012,
  lowQualityMult: 0.5,
  lowSprayGap: 0.3,
  decalHeatTime: 1.2,
  decalLift: 0.004,
  explosionLife: 0.55,
  explosionColor: '#fff3d0',
  explosionIntensity: 4,
  explosionSparks: 48,
  explosionSparkSpeed: 11,
  explosionScorch: 0.45,
  explosionScorchHeat: 0.25,
  explosionLight: 40,
  explosionLightTime: 0.25,
  muzzleLightDistance: 9,
  explosionLightDistance: 14,
  boltGlowScale: 2.2,
  boltTrail: 1.6,
  boltColor: '#fff3d0',
  boltIntensity: 6,
  boltLight: 14,
  boltSparkColor: '#ffe3b0',
};

/** 面板：共用參數（池上限唯讀說明在 description）。 */
export const FX_PANEL: ConfigSchema<FxConfig> = {
  sparkGravity: { label: '火花重力倍率', min: 0, max: 3, step: 0.05 },
  sparkStretch: { label: '火花拖尾 s', min: 0, max: 0.05, step: 0.001 },
  lowQualityMult: { label: '低畫質數量倍率', min: 0, max: 1, step: 0.05 },
  lowSprayGap: { label: '低畫質連射省略命中配方 s', min: 0, max: 1, step: 0.05 },
  decalHeatTime: { label: '彈孔高溫 s', min: 0, max: 5, step: 0.05 },
  decalLift: { label: '彈孔離面 m', min: 0, max: 0.05, step: 0.0005 },
  explosionLife: { label: '爆炸時間 s', min: 0.05, max: 2, step: 0.01 },
  explosionColor: { label: '爆炸顏色' },
  explosionIntensity: { label: '爆炸強度', min: 0, max: 20, step: 0.1 },
  explosionSparks: { label: '爆炸火花', min: 0, max: 200, step: 1 },
  explosionSparkSpeed: { label: '爆炸火花速度', min: 0, max: 40, step: 0.5 },
  explosionScorch: { label: '焦痕 × 半徑', min: 0, max: 2, step: 0.01 },
  explosionScorchHeat: { label: '焦痕高溫', min: 0, max: 1, step: 0.01 },
  explosionLight: { label: '爆炸閃光亮度', min: 0, max: 200, step: 1 },
  explosionLightTime: { label: '爆炸閃光 s', min: 0.01, max: 1, step: 0.01 },
  muzzleLightDistance: { label: '槍口光距離 m', min: 1, max: 30, step: 0.5 },
  explosionLightDistance: { label: '爆炸光距離 m', min: 1, max: 50, step: 0.5 },
  boltGlowScale: { label: '電漿發光 × 半徑', min: 0.5, max: 6, step: 0.1 },
  boltTrail: { label: '電漿拖尾 m', min: 0, max: 6, step: 0.05 },
  boltColor: { label: '電漿顏色' },
  boltIntensity: { label: '電漿強度', min: 0, max: 20, step: 0.1 },
  boltLight: { label: '電漿彈照明', min: 0, max: 60, step: 1 },
  boltSparkColor: { label: '電漿火花色' },
};

export const FX_STYLE_PANEL: ConfigSchema<WeaponFxStyle> = {
  flashColor: { label: '閃光顏色' },
  flashEdge: { label: '閃光外圈色' },
  smoke: { label: '槍口煙', min: 0, max: 1, step: 0.05 },
  flashIntensity: { label: '閃光強度', min: 0, max: 20, step: 0.1 },
  flashSize: { label: '閃光大小 m', min: 0, max: 1, step: 0.005 },
  flashTime: { label: '閃光時間 s', min: 0.01, max: 0.3, step: 0.005 },
  flashLight: { label: '槍口光亮度', min: 0, max: 60, step: 0.5 },
  tracerColor: { label: '曳光芯顏色' },
  tracerEdge: { label: '曳光外緣色' },
  tracerRange: { label: '曳光消失距離 m', min: 0, max: 60, step: 0.5, description: '0 = 不消失' },
  tracerIntensity: { label: '曳光強度', min: 0, max: 20, step: 0.1 },
  tracerWidth: { label: '曳光寬 m', min: 0.002, max: 0.2, step: 0.001 },
  tracerLife: { label: '曳光時間 s', min: 0.01, max: 1.5, step: 0.005 },
  tracerSpeed: { label: '曳光速度 m/s', min: 0, max: 3000, step: 10, description: '0 = 整條立即出現' },
  tracerLength: { label: '拖尾長 m', min: 0, max: 60, step: 0.5, description: '0 = 從槍口畫到命中點' },
  tracerChance: { label: '曳光機率', min: 0, max: 1, step: 0.05, description: '霰彈可降量' },
  impactScale: { label: '命中特效大小 m', min: 0, max: 2, step: 0.02 },
  impactSparks: { label: '命中火花數', min: 0, max: 60, step: 1 },
  impactSpeed: { label: '火花速度 m/s', min: 0, max: 30, step: 0.1 },
  impactSize: { label: '火花大小 m', min: 0.002, max: 0.1, step: 0.001 },
  impactLife: { label: '火花時間 s', min: 0.05, max: 2, step: 0.01 },
  decalSize: { label: '彈孔大小 m', min: 0, max: 0.5, step: 0.005 },
};

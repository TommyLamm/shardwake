// 關卡材質表（M1-09，取代 M1-04 的灰盒材質表；M2-00 起改成明亮的未來風格）：純資料，不依賴 Three.js 執行期。
// - 每個材質 id：表面類型與預設旗標（LevelBuilder 用來登記跑牆、抓鉤、材質音效），以及外觀（MaterialLibrary 用）。
// - 外觀種類：standard（PBR，程序貼圖 + 發光線）、glow（不受光的發光條，強度 > 1 讓 Bloom 只抓這些）、glass（半透明反射）。
// - 色彩方向（docs/design.md「美術方向」）：白與淺灰的面板（最亮約 #e8edf2，不用大面積純白）、亮底上的深色接縫與中灰格線；
//   石墨與中灰用在掩體、格柵、深坑等結構；青（主）、洋紅（輔）、橘（警示）是 5 m 有色線、邊緣發光條與抓鉤點。
// - 這裡的數值是「晴空」色調檔（world/LookProfile.ts 的 DAYLIGHT_LOOK）的基準；其他色調檔（例如「夜間」= M1-09 的暗色霓虹）
//   以 materials／patterns 覆寫。亮度定標：受光最亮的底色 < Bloom 閾值的 70%、發光 > 閾值的 2 倍（見 LookProfile.ts）。
// 數值可在調參面板「視覺/材質」「視覺/圖樣」調整（不存檔；切換色調檔會重設）。
// M4-01：新圖樣（磨損金屬、格柵通風口、管線、混凝土、細節層、槍模表面）、標誌字樣，以及每個材質的表面參數
// （細節層、大尺度變化、磨損、髒污、濕潤度、發光動畫，見 world/SurfaceShader.ts 的 SurfaceFinish），調參面板「視覺/材質」可調。
// 物件表面（槍模、敵人、Boss、掉落物）在 OBJECT_FINISHES。
import type { SurfaceType } from '@/physics/SurfaceRegistry';
import type { SurfaceFinish } from '@/world/SurfaceShader';
import type {
  ConcretePattern,
  DetailPattern,
  FacadePattern,
  GunPattern,
  HazardPattern,
  HexPattern,
  PanelPattern,
  PatternSpec,
  PipesPattern,
  VentPattern,
  WornPattern,
} from '@/world/patterns';

export type MaterialKind = 'standard' | 'glow' | 'glass';

export interface LevelMaterialDef extends Partial<SurfaceFinish> {
  label: string;
  /** 底色（sRGB hex；standard 乘在貼圖上、glow 為發光色）。 */
  color: number;
  surface: SurfaceType;
  wallRunnable?: boolean;
  grappleable?: boolean;
  /** 外觀種類（預設 standard）。 */
  kind?: MaterialKind;
  /** 程序貼圖（PATTERNS 的 key）；省略時不貼圖。 */
  pattern?: PatternId;
  roughness?: number;
  metalness?: number;
  /** 法線強度（貼圖有法線時）。 */
  normalScale?: number;
  /** 發光色與強度：standard 乘在貼圖的發光遮罩上（沒有遮罩時整面發光）；glow 的強度乘在 color 上。 */
  emissive?: number;
  emissiveIntensity?: number;
  /** 環境反射強度倍率。 */
  envIntensity?: number;
  /** 半透明（glass）。 */
  opacity?: number;
  /** 陰影（預設：standard 投射與接收；glow 都不；glass 只接收）。 */
  castShadow?: boolean;
  receiveShadow?: boolean;
}

/** 材質表查詢（LevelBuilder 用來決定表面類型與預設旗標）。 */
export type MaterialTable = Readonly<Record<string, LevelMaterialDef>>;

// ── 程序貼圖規格 ─────────────────────────────────────────

const floorPanel: PanelPattern = {
  kind: 'panel',
  panelW: 2.5,
  panelH: 2.5,
  seamWidth: 0.03,
  gridMeters: 1.25,
  gridWidth: 0.025,
  gridLevel: -0.2,
  base: 0.86,
  variation: 0.035,
  noise: 0.025,
  boltInset: 0.12,
  boltRadius: 0.022,
  glowWidth: 0.045,
  seamGlow: 0,
  seamDark: 0.6,
  glowAlbedo: 0.3,
  bump: 1.6,
  roughPanel: 0.7,
  roughSeam: 1,
  seed: 11,
  // 標誌字樣（M4-01）：少數面板角落印編號與警示標語。
  stencilChance: 0.06,
  stencilHeight: 0.07,
  stencilLevel: 0.45,
};

const wallPanel: PanelPattern = {
  ...floorPanel,
  panelW: 1.25,
  panelH: 2.5,
  gridMeters: 0,
  variation: 0.045,
  boltInset: 0.08,
  glowWidth: 0.04,
  seed: 23,
  stencilChance: 0.14,
  stencilHeight: 0.09,
};

const towerPanel: PanelPattern = {
  ...floorPanel,
  panelW: 2.5,
  panelH: 1.25,
  gridMeters: 0,
  variation: 0.05,
  boltRadius: 0,
  glowWidth: 0.05,
  seed: 37,
  stencilChance: 0.2,
  stencilHeight: 0.14,
};

const coverPanel: PanelPattern = {
  ...floorPanel,
  panelW: 1.25,
  panelH: 1.25,
  gridMeters: 0,
  base: 0.75,
  variation: 0.06,
  boltInset: 0.07,
  glowWidth: 0,
  seamGlow: 0.35,
  seed: 41,
  stencilChance: 0,
};

const hexPlate: HexPattern = {
  kind: 'hex',
  columns: 7,
  lineWidth: 0.06,
  base: 0.82,
  lineLevel: 0.36,
  fillChance: 0.12,
  fillLevel: -0.08,
  noise: 0.025,
  lineGlow: 0.55,
  bump: 1.2,
  roughPanel: 0.6,
  roughSeam: 0.95,
  seed: 5,
};

const hazardStripes: HazardPattern = {
  kind: 'hazard',
  period: 0.5,
  duty: 0.5,
  colorA: 0xff8a1a,
  colorB: 0x16181c,
  wear: 0.18,
  glow: 0.6,
  seed: 3,
};

// ── M4-01 新圖樣 ─────────────────────────────────────────

/** 磨損金屬（掩體）：大鋼板、邊緣磨亮、使用刮痕；保留橘色發光接縫。 */
const wornPlate: WornPattern = {
  kind: 'worn',
  panelW: 1.25,
  panelH: 1.25,
  seamWidth: 0.03,
  base: 0.78,
  variation: 0.05,
  noise: 0.02,
  scratchDensity: 6,
  scratchLength: 0.3,
  scratchLevel: 0.1,
  edgeWear: 0.05,
  edgeWearLevel: 0.12,
  dirt: 0.1,
  seamGlow: 0.35,
  seamDark: 0.55,
  bump: 1.6,
  roughPanel: 0.7,
  roughSeam: 1,
  seed: 43,
  stencilChance: 0.12,
  stencilHeight: 0.08,
  stencilLevel: 0.35,
};

/** 格柵與通風口（格柵）。 */
const ventGrille: VentPattern = {
  kind: 'vent',
  cols: 4,
  rows: 4,
  frame: 0.06,
  margin: 0.12,
  slat: 0.07,
  gap: 0.45,
  base: 0.82,
  variation: 0.04,
  noise: 0.02,
  depthDark: 0.75,
  seamWidth: 0.025,
  seamDark: 0.5,
  bump: 1.4,
  roughPanel: 0.65,
  roughSeam: 0.95,
  seed: 47,
};

/** 管線與電纜槽（深坑內壁）：部分管線有青色能量線（發光流動）。 */
const pipeRun: PipesPattern = {
  kind: 'pipes',
  count: 8,
  minRadius: 0.12,
  maxRadius: 0.28,
  clampSpacing: 1.25,
  base: 0.8,
  variation: 0.08,
  noise: 0.015,
  trayLevel: 0.45,
  glowChance: 0.35,
  glowWidth: 0.035,
  bump: 2,
  roughPanel: 0.55,
  roughSeam: 0.9,
  seed: 53,
};

/** 混凝土與裂紋地面（靶場；之後錨點站與晴空市區）：保留 1.25 m 細格線與 5 m 發光線（速度感）。 */
const concreteSlab: ConcretePattern = {
  kind: 'concrete',
  base: 0.84,
  variation: 0.04,
  noise: 0.03,
  pores: 0.35,
  jointSpacing: 2.5,
  jointWidth: 0.02,
  crack: 0.45,
  crackWidth: 0.004,
  gridMeters: 1.25,
  gridWidth: 0.02,
  gridLevel: -0.16,
  glowWidth: 0.045,
  glowAlbedo: 0.3,
  bump: 1.4,
  roughPanel: 0.85,
  roughSeam: 1,
  seed: 59,
};

/** 錨點站的牆板（M4-02）：橫向長板、少量面板接縫發光（青）、編號與標語較多；只在錨點站使用（離開時釋放）。 */
const stationPanel: PanelPattern = {
  ...floorPanel,
  panelW: 2.5,
  panelH: 1.25,
  seamWidth: 0.035,
  gridMeters: 0,
  base: 0.86,
  variation: 0.03,
  noise: 0.02,
  boltInset: 0.09,
  boltRadius: 0.016,
  glowWidth: 0.03,
  seamGlow: 0.12,
  seamDark: 0.5,
  bump: 1.3,
  roughPanel: 0.65,
  seed: 89,
  stencilChance: 0.16,
  stencilHeight: 0.08,
  stencilLevel: 0.4,
};

/** 晴空市區（M4-03）：高樓的帷幕牆——1.25 m 窗格、2.5 m 樓層（每 tile 兩層）、白色直櫺與樓板帶、藍灰玻璃。 */
const cityFacade: FacadePattern = {
  kind: 'facade',
  bayW: 1.25,
  floorH: 2.5,
  mullion: 0.05,
  spandrel: 0.55,
  base: 0.88,
  glassColor: 0x4a6a86,
  glassVariation: 0.12,
  reflect: 0.55,
  blinds: 0.18,
  glowChance: 0.22,
  glowWidth: 0.05,
  bump: 1.4,
  roughPanel: 0.75,
  roughGlass: 0.42,
  metalPanel: 0.25,
  metalGlass: 0.85,
  seed: 97,
};

/** 晴空市區的街面鋪面：1.25 m 方磚（伸縮縫）、細裂紋，保留 1.25 m 細格線與 5 m 青色發光線（速度感）。 */
const cityPaving: ConcretePattern = {
  ...concreteSlab,
  base: 0.8,
  variation: 0.035,
  pores: 0.2,
  jointSpacing: 1.25,
  jointWidth: 0.025,
  crack: 0.3,
  gridMeters: 0,
  glowWidth: 0.05,
  glowAlbedo: 0.35,
  seed: 101,
};

/** 水池的池底磁磚（0.625 m 小磚，搭配濕潤度）。 */
const poolTile: PanelPattern = {
  ...floorPanel,
  panelW: 0.625,
  panelH: 0.625,
  seamWidth: 0.02,
  gridMeters: 0,
  base: 0.84,
  variation: 0.06,
  noise: 0.015,
  boltRadius: 0,
  glowWidth: 0,
  seamGlow: 0,
  seamDark: 0.35,
  bump: 1,
  roughPanel: 0.5,
  roughSeam: 0.8,
  seed: 103,
  stencilChance: 0,
};

/** 冷卻核心（M5-04a）的隔熱牆板：長直板、細接縫、表面結霜的不均勻（variation 與 noise 較高），少量警示標語。 */
const frostPanel: PanelPattern = {
  ...floorPanel,
  panelW: 1.25,
  panelH: 5,
  seamWidth: 0.035,
  gridMeters: 0,
  base: 0.84,
  variation: 0.05,
  noise: 0.05,
  boltInset: 0.1,
  boltRadius: 0.018,
  glowWidth: 0.035,
  seamGlow: 0.05,
  seamDark: 0.45,
  bump: 1.2,
  roughPanel: 0.85,
  seed: 131,
  stencilChance: 0.1,
  stencilHeight: 0.1,
  stencilLevel: 0.4,
};

/** 冷卻核心的隔熱地磚：2.5 m 大磚、細格線，保留 5 m 青色發光線（速度感）。 */
const coolFloor: ConcretePattern = {
  ...concreteSlab,
  base: 0.8,
  variation: 0.05,
  noise: 0.04,
  pores: 0.1,
  jointSpacing: 2.5,
  jointWidth: 0.03,
  crack: 0.15,
  gridMeters: 1.25,
  gridWidth: 0.02,
  gridLevel: -0.12,
  glowWidth: 0.05,
  glowAlbedo: 0.35,
  seed: 137,
};

/** 冰面：沒有接縫與發光線，裂紋多而細。 */
const iceSheet: ConcretePattern = {
  ...concreteSlab,
  base: 0.84,
  variation: 0.08,
  noise: 0.03,
  pores: 0,
  jointSpacing: 5,
  jointWidth: 0.004,
  crack: 0.95,
  crackWidth: 0.012,
  gridMeters: 0,
  glowWidth: 0,
  bump: 0.8,
  roughPanel: 0.7,
  roughSeam: 0.9,
  seed: 139,
};

/** 熔爐工區（M5-04b）的白色機台板：大塊橫板、明顯的接縫與螺栓，編號較多。 */
const forgePanel: PanelPattern = {
  ...floorPanel,
  panelW: 2.5,
  panelH: 1.25,
  seamWidth: 0.045,
  gridMeters: 0,
  base: 0.85,
  variation: 0.035,
  noise: 0.03,
  boltInset: 0.12,
  boltRadius: 0.026,
  glowWidth: 0.035,
  seamGlow: 0,
  seamDark: 0.5,
  bump: 1.3,
  roughPanel: 0.8,
  seed: 151,
  stencilChance: 0.16,
  stencilHeight: 0.12,
  stencilLevel: 0.4,
};

/** 熔爐工區的耐火地磚：淺暖灰、1.25 m 格線，保留 5 m 發光線（速度感）。 */
const forgeFloor: ConcretePattern = {
  ...concreteSlab,
  base: 0.8,
  variation: 0.05,
  noise: 0.04,
  pores: 0.25,
  jointSpacing: 1.25,
  jointWidth: 0.025,
  crack: 0.3,
  gridMeters: 0,
  glowWidth: 0.05,
  glowAlbedo: 0.35,
  seed: 157,
};

/** 熔融表面：整面都是發光遮罩（glowWidth 大於半格），流動由材質的 glowFlow 做。 */
const moltenSheet: ConcretePattern = {
  ...concreteSlab,
  base: 0.7,
  variation: 0.12,
  noise: 0.06,
  pores: 0,
  jointSpacing: 5,
  jointWidth: 0.004,
  crack: 0.9,
  crackWidth: 0.03,
  gridMeters: 0,
  glowWidth: 12,
  glowAlbedo: 1,
  bump: 1,
  seed: 163,
};

/** 穹頂花園（M5-04c）的溫室牆板：寬橫板、淺接縫，少量標語。 */
const gardenPanel: PanelPattern = {
  ...floorPanel,
  panelW: 5,
  panelH: 1.25,
  seamWidth: 0.03,
  gridMeters: 0,
  base: 0.86,
  variation: 0.05,
  noise: 0.03,
  boltInset: 0.08,
  boltRadius: 0.014,
  glowWidth: 0.03,
  seamGlow: 0.04,
  seamDark: 0.45,
  bump: 1.2,
  roughPanel: 0.8,
  seed: 149,
  stencilChance: 0.08,
  stencilHeight: 0.09,
  stencilLevel: 0.4,
};

/** 穹頂花園的步道石磚：1.25 m 石板、明顯的縫（長苔的樣子），保留 5 m 發光線（速度感）。 */
const gardenPaver: ConcretePattern = {
  ...concreteSlab,
  base: 0.8,
  variation: 0.07,
  noise: 0.04,
  pores: 0.3,
  jointSpacing: 1.25,
  jointWidth: 0.05,
  crack: 0.2,
  gridMeters: 0,
  glowWidth: 0.05,
  glowAlbedo: 0.35,
  seed: 151,
};

/** 葉面：沒有接縫與發光線，明暗斑駁、細葉脈（葉、草地、樹皮共用，靠底色區分）。 */
const leafField: ConcretePattern = {
  ...concreteSlab,
  base: 0.78,
  variation: 0.16,
  noise: 0.12,
  pores: 0.8,
  jointSpacing: 5,
  jointWidth: 0.004,
  crack: 0.8,
  crackWidth: 0.01,
  gridMeters: 0,
  glowWidth: 0,
  bump: 1.6,
  roughPanel: 0.9,
  roughSeam: 1,
  seed: 157,
};

/** 程序貼圖規格表（可在調參面板改數值後重建）。 */
export const PATTERNS = {
  floorPanel,
  wallPanel,
  towerPanel,
  coverPanel,
  hexPlate,
  hazardStripes,
  wornPlate,
  ventGrille,
  pipeRun,
  concreteSlab,
  stationPanel,
  cityFacade,
  cityPaving,
  poolTile,
  frostPanel,
  coolFloor,
  iceSheet,
  forgePanel,
  forgeFloor,
  moltenSheet,
  gardenPanel,
  gardenPaver,
  leafField,
} satisfies Record<string, PatternSpec>;

/** 細節層（M4-01）：每 1 m 重複，所有環境材質共用一張（細節法線、粗糙度變化、細刮痕）。 */
export const DETAIL_PATTERN: DetailPattern = {
  kind: 'detail',
  tile: 1,
  grain: 0.6,
  brushed: 0.25,
  scratchDensity: 40,
  scratchLength: 0.08,
  bump: 0.9,
  seed: 61,
};

/** 物件表面圖樣（槍模、敵人、Boss、掉落物；物件座標盒狀投影）。 */
export const OBJECT_PATTERNS = {
  /** 槍身：拉絲、刮痕、刻字序號（25 cm 一張）。 */
  gunSurface: {
    kind: 'gun',
    tile: 0.25,
    base: 0.95,
    variation: 0.04,
    brushed: 0.6,
    scratchDensity: 220,
    scratchLength: 0.03,
    scratchLevel: 0.05,
    engrave: 0.18,
    knurl: 0,
    knurlPitch: 0.002,
    bump: 1.2,
    roughPanel: 0.9,
    roughSeam: 1,
    seed: 71,
  } satisfies GunPattern,
  /** 握把：菱形滾花。 */
  gunKnurl: {
    kind: 'gun',
    tile: 0.1,
    base: 0.95,
    variation: 0.03,
    brushed: 0,
    scratchDensity: 120,
    scratchLength: 0.02,
    scratchLevel: 0.04,
    engrave: 0,
    knurl: 1,
    knurlPitch: 0.0025,
    bump: 2.2,
    roughPanel: 0.95,
    roughSeam: 1,
    seed: 73,
  } satisfies GunPattern,
  /** 機體裝甲（敵人、Boss）：小鋼板、磨損與刮痕（1 m 一張）。 */
  hullPlate: {
    kind: 'worn',
    panelW: 0.25,
    panelH: 0.5,
    seamWidth: 0.008,
    base: 0.92,
    variation: 0.05,
    noise: 0.02,
    scratchDensity: 30,
    scratchLength: 0.08,
    scratchLevel: 0.08,
    edgeWear: 0.015,
    edgeWearLevel: 0.1,
    dirt: 0.06,
    seamGlow: 0,
    seamDark: 0.5,
    bump: 1.6,
    roughPanel: 0.9,
    roughSeam: 1,
    tile: 1,
    seed: 79,
    stencilChance: 0.15,
    stencilHeight: 0.035,
    stencilLevel: 0.4,
  } satisfies WornPattern,
} satisfies Record<string, PatternSpec>;

export type ObjectPatternId = keyof typeof OBJECT_PATTERNS;

/** 物件表面（材質外觀以外的表面參數 + 圖樣）。 */
export interface ObjectFinishDef extends Partial<SurfaceFinish> {
  label: string;
  pattern: ObjectPatternId;
}

/** 物件表面表（M4-01）：槍模的塗裝磨損另外乘上 MODEL_STYLES 的 paintWear／scratches。 */
export const OBJECT_FINISHES = {
  gunBody: { label: '槍身', pattern: 'gunSurface', detail: 0, variation: 0.03, variationMeters: 0.4, roughVariation: 0.1, wear: 0.6, wearWidth: 0.003, wearColor: 0xc3cad2, scratches: 0.35, grime: 0, edgeGrime: 0.05, grimeColor: 0x4a4440 },
  gunGrip: { label: '握把', pattern: 'gunKnurl', detail: 0, variation: 0.02, variationMeters: 0.4, roughVariation: 0.08, wear: 0.3, wearWidth: 0.002, wearColor: 0x8a9098, scratches: 0.1, grime: 0, edgeGrime: 0.1, grimeColor: 0x3a3634 },
  gunLow: { label: '地面槍模', pattern: 'gunSurface', detail: 0, variation: 0.03, variationMeters: 0.4, roughVariation: 0.1, wear: 0.5, wearWidth: 0.004, wearColor: 0xc3cad2, scratches: 0.2, grime: 0, edgeGrime: 0, grimeColor: 0x4a4440 },
  enemyHull: { label: '敵人機體', pattern: 'hullPlate', detail: 0, variation: 0.04, variationMeters: 1.5, roughVariation: 0.1, wear: 0, scratches: 0.15, grime: 0, edgeGrime: 0, grimeColor: 0x4a4440 },
  bossHull: { label: 'Boss 機體', pattern: 'hullPlate', detail: 0, variation: 0.05, variationMeters: 3, roughVariation: 0.12, wear: 0, scratches: 0.2, grime: 0, edgeGrime: 0, grimeColor: 0x4a4440 },
} satisfies Record<string, ObjectFinishDef>;

export type ObjectFinishId = keyof typeof OBJECT_FINISHES;

export type PatternId = keyof typeof PATTERNS;

// ── 材質表 ─────────────────────────────────────────────

/** 訓練場與之後關卡共用的材質表。 */
export const LEVEL_MATERIALS = {
  floor: { label: '一般地板', color: 0xdfe4ea, surface: 'concrete', pattern: 'floorPanel', roughness: 0.75, metalness: 0.12, emissive: 0x39e6ff, emissiveIntensity: 1 },
  wall: {
    label: '外牆',
    color: 0xd6dde5,
    surface: 'metal',
    wallRunnable: true,
    grappleable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.2,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.1,
  },
  spawn: { label: '出生區', color: 0xe3eaf0, surface: 'metal', pattern: 'floorPanel', roughness: 0.65, metalness: 0.15, emissive: 0x39e6ff, emissiveIntensity: 1.1 },
  range: { label: '靶場', color: 0xe6e0d8, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.8, metalness: 0.05, emissive: 0xff8a20, emissiveIntensity: 1, wear: 0.15, grime: 0.2 },
  marker: { label: '標線', color: 0xff8a20, surface: 'metal', kind: 'glow', emissiveIntensity: 4.4 },
  wallrun: {
    label: '跑牆區',
    color: 0xdcdcec,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.2,
    emissive: 0xff3df0,
    emissiveIntensity: 1.2,
  },
  pit: {
    label: '深坑',
    color: 0x3a414c,
    surface: 'metal',
    pattern: 'pipeRun',
    roughness: 0.7,
    metalness: 0.4,
    emissive: 0x39e6ff,
    emissiveIntensity: 2.8,
    wear: 0.5,
    grime: 0.3,
    grimeHeight: 1.2,
    glowFlow: 0.5,
    glowFlowSpeed: 0.35,
    glowFlowFreq: 1,
  },
  slide: { label: '滑鏟區', color: 0xd8e4e2, surface: 'metal', pattern: 'floorPanel', roughness: 0.5, metalness: 0.2, emissive: 0x39e6ff, emissiveIntensity: 1.1 },
  climb: { label: '攀爬區', color: 0xe2dccd, surface: 'concrete', pattern: 'coverPanel', roughness: 0.75, metalness: 0.1, emissive: 0xff8a20, emissiveIntensity: 1 },
  platform: { label: '浮台區', color: 0xdcd6e6, surface: 'grate', pattern: 'hexPlate', roughness: 0.65, metalness: 0.25, emissive: 0xff3df0, emissiveIntensity: 1.1 },
  tower: {
    label: '高塔',
    color: 0xd4dbe4,
    surface: 'metal',
    wallRunnable: true,
    grappleable: true,
    pattern: 'towerPanel',
    roughness: 0.6,
    metalness: 0.25,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.2,
  },
  grapple: { label: '抓鉤點', color: 0x39e6ff, surface: 'metal', grappleable: true, kind: 'glow', emissiveIntensity: 4 },
  arena: { label: '戰區', color: 0xe0dadb, surface: 'concrete', pattern: 'floorPanel', roughness: 0.75, metalness: 0.1, emissive: 0xff8a20, emissiveIntensity: 1 },
  cover: { label: '掩體', color: 0x5c636e, surface: 'metal', pattern: 'wornPlate', roughness: 0.6, metalness: 0.45, emissive: 0xff8a20, emissiveIntensity: 1.4, wear: 0.7, wearWidth: 0.04, wearColor: 0xa9b1bb, glowPulse: 0.25, glowPulseRate: 0.5 },
  grate: { label: '格柵', color: 0x8d959f, surface: 'grate', pattern: 'ventGrille', roughness: 0.65, metalness: 0.45, wear: 0.5 },
  glass: { label: '玻璃', color: 0x9ad8ff, surface: 'glass', kind: 'glass', opacity: 0.28, roughness: 0.05, metalness: 0.1, envIntensity: 1.5 },
  hazard: { label: '警示', color: 0xffffff, surface: 'hazard', pattern: 'hazardStripes', roughness: 0.7, metalness: 0.3, emissive: 0xff7a1a, emissiveIntensity: 1.2, wear: 0.6, wearWidth: 0.06 },
  glowCyan: { label: '發光條・青', color: 0x39e6ff, surface: 'metal', kind: 'glow', emissiveIntensity: 3.2 },
  glowMagenta: { label: '發光條・洋紅', color: 0xff3df0, surface: 'metal', kind: 'glow', emissiveIntensity: 5.4 },
  glowOrange: { label: '發光條・橘', color: 0xff8a20, surface: 'metal', kind: 'glow', emissiveIntensity: 4.2 },
  // ── 錨點站（M4-02）：白色面板、柔和的頂光；只有錨點站使用的材質在離開時釋放（共用的發光條、警示、抓鉤點保留）。──
  hubFloor: { label: '站內地板', color: 0xd9dee4, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.1, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0.08, grime: 0.06 },
  hubDeck: { label: '觀景台', color: 0xdde2ea, surface: 'grate', pattern: 'hexPlate', roughness: 0.45, metalness: 0.2, emissive: 0x39e6ff, emissiveIntensity: 1 },
  hubWall: {
    label: '站內牆板',
    color: 0xdfe5ec,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'stationPanel',
    roughness: 0.55,
    metalness: 0.18,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.1,
    grime: 0.05,
  },
  hubTrim: { label: '結構框架', color: 0x59626d, surface: 'metal', pattern: 'wornPlate', roughness: 0.95, metalness: 0.45, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.2, wearWidth: 0.03, wearColor: 0xa9b1bb },
  // 天花板不投射陰影：方向光穿過天花板照進站內（「柔和的頂光」，側翼不會整片落在陰影裡）；底面只受半球光，自然比牆面暗。
  hubCeiling: { label: '天花板', color: 0xcfd6de, surface: 'metal', pattern: 'towerPanel', roughness: 0.7, metalness: 0.1, emissive: 0x39e6ff, emissiveIntensity: 0.9, castShadow: false },
  hubGlass: { label: '觀景窗', color: 0xd2efff, surface: 'glass', kind: 'glass', opacity: 0.1, roughness: 0.45, metalness: 0.1, envIntensity: 1.1 },
  hubLight: { label: '頂燈', color: 0xeef6ff, surface: 'metal', kind: 'glow', emissiveIntensity: 2.1 },
  // ── 晴空市區（M4-03）：白與淺灰為底、青色主色、橘色警示。只有市區用的材質在離開時釋放（共用的發光條、警示、掩體、抓鉤點保留）。
  // 亮度定標（M2-00）：最亮的底色 ≤ #e6ebf0；玻璃與水面的粗糙度 ≥ 0.4（錨點站實測，0.03 會把太陽反射到閾值的數百倍）。──
  cityPaving: { label: '市區鋪面', color: 0xd6dadd, surface: 'concrete', pattern: 'cityPaving', roughness: 0.85, metalness: 0.05, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0.1, grime: 0.18, grimeHeight: 0.4 },
  cityTerrace: { label: '平台地板', color: 0xdfe4ea, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.12, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0.12, grime: 0.1 },
  cityFacade: {
    label: '高樓立面',
    color: 0xe6ebf0,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'cityFacade',
    roughness: 0.9,
    metalness: 0.6,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.2,
    wear: 0.05,
    grime: 0.12,
    grimeHeight: 1.2,
    variation: 0.05,
    variationMeters: 14,
  },
  // 遠景高樓（M4-03 生態區遠景）：同一張立面貼圖，不投射陰影。
  cityFacadeFar: { label: '遠景高樓', color: 0xe2e8ef, surface: 'metal', pattern: 'cityFacade', roughness: 0.9, metalness: 0.5, emissive: 0x39e6ff, emissiveIntensity: 1.1, wear: 0, grime: 0, castShadow: false },
  cityRunWall: {
    label: '跑牆面板',
    color: 0xdde4ec,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.2,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.3,
    grime: 0.08,
  },
  cityTrim: { label: '市區結構', color: 0x56606b, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.3, wearWidth: 0.03, wearColor: 0xa9b1bb },
  cityTrimFar: { label: '遠景結構', color: 0x56606b, surface: 'metal', pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.3, wearWidth: 0.03, wearColor: 0xa9b1bb, castShadow: false },
  // 懸浮列車車身（BiomeSystem 的 InstancedMesh；車窗帶用 glowCyan）。
  cityTrain: { label: '懸浮列車', color: 0xeef2f6, surface: 'metal', pattern: 'coverPanel', roughness: 0.55, metalness: 0.35, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.1, grime: 0.05, castShadow: false },
  cityGlass: { label: '天橋玻璃', color: 0xd0eefc, surface: 'glass', kind: 'glass', opacity: 0.2, roughness: 0.45, metalness: 0.1, envIntensity: 1.2 },
  cityPool: { label: '池底磁磚', color: 0xa9dde2, surface: 'concrete', pattern: 'poolTile', roughness: 0.6, metalness: 0.05, wetness: 1, wetDarken: 0.35, wetRoughness: 0.45, grime: 0, wear: 0 },
  cityWater: { label: '淺水', color: 0x6cc6d2, surface: 'glass', kind: 'glass', opacity: 0.38, roughness: 0.4, metalness: 0.05, envIntensity: 1.4 },
  cityPlanter: { label: '花台', color: 0xd9d5cd, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.85, metalness: 0.05, grime: 0.25, grimeHeight: 0.35 },
  cityFoliage: { label: '綠籬', color: 0x5d9468, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.95, metalness: 0 },
  cityAccent: { label: '橘色塗裝', color: 0xe8843c, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.2 },
  // ── 冷卻核心（M5-04a）：白與冰藍、結霜表面。與市區材質一一對應（COOLANT_MATERIAL_MAP），表面類型與跑牆、抓鉤旗標相同；離開時釋放。
  // 亮度定標同上：底色 ≤ #e6ebf0；冰面與玻璃粗糙度 ≥ 0.4。──
  coolFloor: { label: '隔熱地磚', color: 0xccd9e2, surface: 'concrete', pattern: 'coolFloor', roughness: 0.85, metalness: 0.05, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0.08, grime: 0.06, grimeHeight: 0.3, grimeColor: 0x8fa6b4 },
  coolDeck: { label: '檢修平台', color: 0xd6e2ea, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.12, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0.1, grime: 0.05, grimeColor: 0x8fa6b4 },
  coolWall: {
    label: '隔熱牆',
    color: 0xd8e6ef,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'frostPanel',
    roughness: 0.85,
    metalness: 0.2,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.1,
    wear: 0.05,
    grime: 0.1,
    grimeHeight: 1.6,
    grimeColor: 0x9fc3d6,
    variation: 0.06,
    variationMeters: 10,
  },
  coolWallFar: { label: '遠景冷卻塔', color: 0xd2e0ea, surface: 'metal', pattern: 'frostPanel', roughness: 0.9, metalness: 0.2, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0, grime: 0, castShadow: false },
  coolRunWall: {
    label: '跑牆面板（冷卻核心）',
    color: 0xc6dcea,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.2,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.3,
    grime: 0.05,
    grimeColor: 0x8fa6b4,
  },
  coolTrim: { label: '管線結構', color: 0x4c6070, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.3, wearWidth: 0.03, wearColor: 0xa9b8c4 },
  coolTrimFar: { label: '遠景管線', color: 0x566b7c, surface: 'metal', pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.3, wearWidth: 0.03, wearColor: 0xa9b8c4, castShadow: false },
  coolTank: { label: '冷卻槽', color: 0xd4e4ee, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.3, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.1, grime: 0.12, grimeHeight: 1.2, grimeColor: 0xa9cbdc },
  coolGlass: { label: '隔熱玻璃', color: 0xc6ecfb, surface: 'glass', kind: 'glass', opacity: 0.22, roughness: 0.45, metalness: 0.1, envIntensity: 1.2 },
  coolBasin: { label: '槽底', color: 0x9fd2e2, surface: 'concrete', pattern: 'coolFloor', roughness: 0.6, metalness: 0.05, grime: 0, wear: 0 },
  coolLiquid: { label: '冷卻液', color: 0x5fc4e0, surface: 'glass', kind: 'glass', opacity: 0.42, roughness: 0.4, metalness: 0.05, envIntensity: 1.3 },
  coolCurb: { label: '基座', color: 0xc9d4dc, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.85, metalness: 0.05, grime: 0.12, grimeHeight: 0.35, grimeColor: 0x9fb6c4 },
  coolFrost: { label: '結霜', color: 0xdae3ea, surface: 'concrete', pattern: 'iceSheet', roughness: 0.95, metalness: 0 },
  coolIce: { label: '冰面', color: 0x8fc4e0, surface: 'glass', pattern: 'iceSheet', roughness: 0.55, metalness: 0.05, wear: 0, grime: 0 },
  coolAccent: { label: '橘色塗裝（冷卻核心）', color: 0xe08a3c, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.2 },
  // ── 熔爐工區（M5-04b）：暖白機台、石墨結構。與市區材質一一對應（FORGE_MATERIAL_MAP），表面類型與跑牆、抓鉤旗標相同；離開時釋放。
  // 熔融（forgeMolten、glowMolten）是偏紅的深橘並緩慢流動，和弱點的暖橘色（#ff8a1a）分開。──
  forgeFloor: { label: '耐火地磚', color: 0xd9d6d1, surface: 'concrete', pattern: 'forgeFloor', roughness: 0.85, metalness: 0.05, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0.1, grime: 0.12, grimeHeight: 0.35, grimeColor: 0x9a8f86 },
  forgeDeck: { label: '工作平台', color: 0xe0dedb, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.12, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0.12, grime: 0.08, grimeColor: 0x9a8f86 },
  forgeWall: {
    label: '機台牆',
    color: 0xe4e2df,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'forgePanel',
    roughness: 0.85,
    metalness: 0.2,
    wear: 0.08,
    grime: 0.14,
    grimeHeight: 1.4,
    grimeColor: 0xa3968b,
    variation: 0.05,
    variationMeters: 10,
  },
  forgeWallFar: { label: '遠景廠房', color: 0xdcd8d3, surface: 'metal', pattern: 'forgePanel', roughness: 0.9, metalness: 0.2, wear: 0, grime: 0, castShadow: false },
  forgeRunWall: {
    label: '跑牆面板（熔爐工區）',
    color: 0xdcdfe2,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.2,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.3,
    grime: 0.06,
    grimeColor: 0x9a8f86,
  },
  forgeTrim: { label: '機台結構', color: 0x565b63, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.35, wearWidth: 0.03, wearColor: 0xb0aca6 },
  forgeTrimFar: { label: '遠景結構', color: 0x62666d, surface: 'metal', pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.3, wearWidth: 0.03, wearColor: 0xb0aca6, castShadow: false },
  forgeMachine: { label: '白色機殼', color: 0xe5e4e2, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.25, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.16, grime: 0.12, grimeHeight: 0.8, grimeColor: 0xa3968b },
  forgeGlass: { label: '隔熱觀察窗', color: 0xf4e6d6, surface: 'glass', kind: 'glass', opacity: 0.22, roughness: 0.45, metalness: 0.1, envIntensity: 1.2 },
  forgeBasin: { label: '槽底耐火磚', color: 0xb9aea4, surface: 'concrete', pattern: 'forgeFloor', roughness: 0.85, metalness: 0.05 },
  forgeCurb: { label: '基座', color: 0xd3cfc9, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.85, metalness: 0.05, grime: 0.16, grimeHeight: 0.35, grimeColor: 0x9a8f86 },
  forgeSlag: { label: '爐渣', color: 0x6f6862, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.95, metalness: 0 },
  forgeAccent: { label: '橘色塗裝（熔爐工區）', color: 0xd9743a, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.2 },
  forgeBelt: { label: '輸送帶', color: 0x4a4e55, surface: 'metal', pattern: 'wornPlate', roughness: 0.9, metalness: 0.2, wear: 0.2 },
  forgeMolten: { label: '熔融表面', color: 0x6a2412, surface: 'hazard', pattern: 'moltenSheet', roughness: 0.9, metalness: 0, emissive: 0xff4a10, emissiveIntensity: 1.3, wear: 0, grime: 0, castShadow: false, glowFlow: 0.22, glowFlowSpeed: 0.06, glowFlowFreq: 1 },
  glowMolten: { label: '發光條・熔融', color: 0xff5220, surface: 'metal', kind: 'glow', emissiveIntensity: 6.6 },
  // ── 穹頂花園（M5-04c）：暖白溫室與綠葉。與市區材質一一對應（GARDEN_MATERIAL_MAP），表面類型與跑牆、抓鉤旗標相同；離開時釋放。
  // 葉色是中間調：比敵人的石墨機體亮很多（輪廓看得出來），也遠低於發光弱點（tests/dome-garden.test.ts）。──
  gardenFloor: { label: '花園步道', color: 0xd8d6c8, surface: 'concrete', pattern: 'gardenPaver', roughness: 0.85, metalness: 0.05, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0.08, grime: 0.12, grimeHeight: 0.3, grimeColor: 0x8d9a72 },
  gardenDeck: { label: '溫室平台', color: 0xe0e2d8, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.12, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0.1, grime: 0.06, grimeColor: 0x8d9a72 },
  gardenWall: {
    label: '溫室牆',
    color: 0xdfe5dc,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'gardenPanel',
    roughness: 0.8,
    metalness: 0.15,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.1,
    wear: 0.05,
    grime: 0.14,
    grimeHeight: 1.8,
    grimeColor: 0x86a070,
    variation: 0.05,
    variationMeters: 10,
  },
  gardenWallFar: { label: '遠景溫室', color: 0xdbe3dc, surface: 'metal', pattern: 'gardenPanel', roughness: 0.9, metalness: 0.15, emissive: 0x39e6ff, emissiveIntensity: 1, wear: 0, grime: 0, castShadow: false },
  gardenRunWall: {
    label: '跑牆面板（穹頂花園）',
    color: 0xd2e2d8,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.2,
    emissive: 0x39e6ff,
    emissiveIntensity: 1.3,
    grime: 0.05,
    grimeColor: 0x8d9a72,
  },
  gardenTrim: { label: '穹頂骨架', color: 0x5d6a66, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.3, wearWidth: 0.03, wearColor: 0xb2bcb4 },
  gardenTrimFar: { label: '遠景骨架', color: 0x8b9a94, surface: 'metal', pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, emissive: 0x39e6ff, emissiveIntensity: 1.2, wear: 0.3, wearWidth: 0.03, wearColor: 0xb2bcb4, castShadow: false },
  gardenGlass: { label: '穹頂玻璃', color: 0xd6f2ea, surface: 'glass', kind: 'glass', opacity: 0.18, roughness: 0.45, metalness: 0.1, envIntensity: 1.2 },
  gardenPool: { label: '水道底', color: 0xa8d8cc, surface: 'concrete', pattern: 'gardenPaver', roughness: 0.6, metalness: 0.05, grime: 0, wear: 0 },
  gardenWater: { label: '灌溉水', color: 0x68c8c4, surface: 'glass', kind: 'glass', opacity: 0.4, roughness: 0.4, metalness: 0.05, envIntensity: 1.3 },
  gardenPlanter: { label: '植栽槽', color: 0xd9cfbe, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.85, metalness: 0.05, grime: 0.2, grimeHeight: 0.35, grimeColor: 0x8d9a72 },
  gardenLeaf: { label: '葉', color: 0x74a863, surface: 'concrete', pattern: 'leafField', roughness: 0.95, metalness: 0 },
  gardenLeafLight: { label: '嫩葉', color: 0xa9c877, surface: 'concrete', pattern: 'leafField', roughness: 0.95, metalness: 0 },
  gardenBark: { label: '樹皮', color: 0xa48d72, surface: 'concrete', pattern: 'leafField', roughness: 0.95, metalness: 0 },
  gardenBloom: { label: '花瓣', color: 0xe6bccb, surface: 'concrete', pattern: 'leafField', roughness: 0.9, metalness: 0 },
  gardenAccent: { label: '橘色塗裝（穹頂花園）', color: 0xe08c44, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.2 },
  citySkyLid: { label: '天頂（隱形）', color: 0x404850, surface: 'metal', roughness: 1, metalness: 0, emissive: 0x000000 },
} satisfies Record<string, LevelMaterialDef>;

export type LevelMaterialId = keyof typeof LEVEL_MATERIALS;

export const LEVEL_MATERIAL_TABLE: MaterialTable = LEVEL_MATERIALS;

/** 預設的 standard 數值。 */
export const MATERIAL_DEFAULTS = {
  roughness: 0.7,
  metalness: 0.4,
  normalScale: 0.6,
  envIntensity: 1,
} as const;

/** 材質的陰影旗標（預設：standard 投射與接收；glow 都不；glass 只接收）。 */
export function materialShadowFlags(def: LevelMaterialDef | undefined): { cast: boolean; receive: boolean } {
  const kind = def?.kind ?? 'standard';
  return {
    cast: def?.castShadow ?? kind === 'standard',
    receive: def?.receiveShadow ?? kind !== 'glow',
  };
}

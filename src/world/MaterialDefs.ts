// 關卡材質表（M1-09，取代 M1-04 的灰盒材質表；M2-00 起改成明亮的未來風格）：純資料，不依賴 Three.js 執行期。
// - 每個材質 id：表面類型與預設旗標（LevelBuilder 用來登記跑牆、抓鉤、材質音效），以及外觀（MaterialLibrary 用）。
// - 外觀種類：standard（PBR，程序貼圖 + 發光線）、glow（不受光的發光條，強度 > 1 讓 Bloom 只抓這些）、glass（半透明反射）。
// - 色彩方向（docs/design.md「美術方向」，M6-03 改版）：石材、風化塗裝與暗色金屬，中間調、帶暖色；黃銅收邊、暖色燈具點綴。
//   鮮豔的發光只給有意義的東西：抓鉤點、危險區、互動物件、掉落物。沒有格線與沿邊的發光條。
// - 這裡的數值是「晴空」色調檔（world/LookProfile.ts 的 DAYLIGHT_LOOK）的基準；其他色調檔（例如「夜間」= M1-09 的暗色霓虹）
//   以 materials／patterns 覆寫。亮度定標：受光最亮的底色 < Bloom 閾值的 70%、發光 > 閾值的 2 倍（見 LookProfile.ts）。
// 數值可在調參面板「視覺/材質」「視覺/圖樣」調整（不存檔；切換色調檔會重設）。
// M4-01：新圖樣（磨損金屬、格柵通風口、管線、混凝土、細節層、槍模表面）、標誌字樣，以及每個材質的表面參數
// （細節層、大尺度變化、磨損、髒污、濕潤度、發光動畫，見 world/SurfaceShader.ts 的 SurfaceFinish），調參面板「視覺/材質」可調。
// 物件表面（槍模、敵人、Boss、掉落物）在 OBJECT_FINISHES。
import type { SurfaceType } from '@/physics/SurfaceRegistry';
import type { ColorRole } from '@/fx/language/VisualLanguage';
import type { SurfaceFinish } from '@/world/SurfaceShader';
import type {
  ConcretePattern,
  DetailPattern,
  FacadePattern,
  FoliagePattern,
  GunPattern,
  HazardPattern,
  PatternSpec,
  PipesPattern,
  ReliefPattern,
  SlabPattern,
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
  /** 發光色改用戰鬥色的角色色（M7-04 還有電的晶紋；跟著色盲模式變）。 */
  emissiveRole?: ColorRole;
  /** 環境反射強度倍率。 */
  envIntensity?: number;
  /** 半透明（glass）。 */
  opacity?: number;
  /** 水面（glass）：極致畫質有即時反射（M7-03）。 */
  water?: boolean;
  /** 葉片（M7-12）：實例化的面片，依圖集的覆蓋率丟掉像素，兩面都畫。 */
  cutout?: boolean;
  /** 落下的水（M7-12）：和葉片共用著色器程式的實例化面片，水絲往下捲、邊緣散開（一定也要 cutout）。 */
  falls?: boolean;
  /** 關卡方塊的繪製順序（M7-13，預設 0）：大片地面先畫（負）、地面底下的坑壁後畫（正），被擋住的像素不必算。 */
  drawOrder?: number;
  /** 陰影（預設：standard 投射與接收；glow 都不；glass 只接收）。 */
  castShadow?: boolean;
  receiveShadow?: boolean;
}

/** 材質表查詢（LevelBuilder 用來決定表面類型與預設旗標）。 */
export type MaterialTable = Readonly<Record<string, LevelMaterialDef>>;

// ── 程序貼圖規格 ─────────────────────────────────────────

/** 建築表面的共同底子（M6-03）：10 m 一張、大小不一的板塊、細而暗的接縫、缺角與水漬。沒有格線，也沒有發光線。 */
const SLAB_BASE: SlabPattern = {
  kind: 'slab',
  tile: 10,
  layout: 'courses',
  rows: 4,
  minW: 2.4,
  maxW: 5,
  splitTo: 1.4,
  jointWidth: 0.022,
  jointDark: 0.62,
  bevel: 0.035,
  base: 0.76,
  variation: 0.05,
  tint: 0xddd2be,
  tintAmount: 0.3,
  noise: 0.05,
  pores: 0.4,
  crack: 0.25,
  crackWidth: 0.003,
  relief: 0.25,
  chips: 0.5,
  streak: 0,
  stain: 0.3,
  insetChance: 0,
  ventChance: 0,
  boltChance: 0,
  accentChance: 0,
  accentColor: 0xb8874a,
  bump: 2.2,
  roughPanel: 0.85,
  roughSeam: 1,
  metalPanel: 1,
  seed: 11,
  stencilChance: 0,
  stencilHeight: 0,
  stencilLevel: 0,
};

/** 室內與平台地板：大塊金屬石材混合板，邊角磨損。 */
const floorPanel: SlabPattern = { ...SLAB_BASE, layout: 'panels', rows: 3, minW: 2.6, maxW: 5.2, splitTo: 1.7, crack: 0.1, relief: 0.2, chips: 0.25, stain: 0.35, boltChance: 0.12, roughPanel: 0.72, seed: 11 };

/** 裝甲牆板（跑牆面板、訓練場外牆）：大小板塊交錯，少量內框、通風葉片與褪色塗裝。 */
const wallPanel: SlabPattern = {
  ...SLAB_BASE,
  layout: 'panels',
  rows: 3,
  minW: 2.4,
  maxW: 5.5,
  splitTo: 1.2,
  base: 0.75,
  variation: 0.06,
  crack: 0,
  pores: 0.1,
  relief: 0.6,
  chips: 0.2,
  streak: 0.35,
  stain: 0.25,
  insetChance: 0.28,
  ventChance: 0.1,
  boltChance: 0.3,
  accentChance: 0.015,
  roughPanel: 0.7,
  seed: 23,
};

/** 高牆與天花板：更大的板塊。 */
const towerPanel: SlabPattern = { ...wallPanel, rows: 2, minW: 3.4, maxW: 6, splitTo: 2, insetChance: 0.35, ventChance: 0.05, accentChance: 0, seed: 37 };

/** 機殼與小型物件：較小的板塊、螺栓較多。 */
const coverPanel: SlabPattern = { ...wallPanel, tile: 5, rows: 3, minW: 1.2, maxW: 2.6, splitTo: 0.75, base: 0.76, insetChance: 0.35, boltChance: 0.5, accentChance: 0.04, seed: 41 };

/** 觀景台與浮台：長條鋪板。 */
const deckPlate: SlabPattern = { ...SLAB_BASE, layout: 'courses', rows: 9, minW: 2.4, maxW: 5, base: 0.74, crack: 0, pores: 0.05, chips: 0.15, relief: 0.35, boltChance: 0.35, stain: 0.25, roughPanel: 0.62, seed: 5 };

const hazardStripes: HazardPattern = {
  kind: 'hazard',
  period: 0.9,
  duty: 0.5,
  colorA: 0xc07a2c,
  colorB: 0x24262a,
  wear: 0.45,
  glow: 0,
  seed: 3,
};

// ── M4-01 新圖樣（M6-03 改為建築表面）───────────────────────

/** 結構鋼（掩體、樑柱、框架）：厚鋼板、螺栓、刮痕與污漬。 */
const wornPlate: SlabPattern = {
  ...SLAB_BASE,
  tile: 5,
  layout: 'panels',
  rows: 3,
  minW: 1.4,
  maxW: 3,
  splitTo: 0.9,
  jointWidth: 0.018,
  jointDark: 0.55,
  bevel: 0.03,
  base: 0.78,
  variation: 0.07,
  tint: 0xcfc4b2,
  tintAmount: 0.3,
  noise: 0.045,
  pores: 0,
  crack: 0,
  relief: 0.5,
  chips: 0.25,
  streak: 0.3,
  stain: 0.35,
  insetChance: 0.25,
  ventChance: 0.06,
  boltChance: 0.45,
  roughPanel: 0.75,
  seed: 43,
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

/** 管線與電纜槽（深坑內壁）。 */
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
  glowChance: 0,
  glowWidth: 0,
  bump: 2,
  roughPanel: 0.55,
  roughSeam: 0.9,
  seed: 53,
};

/** 沒有分縫的礦物表面（冰面、熔融表面、葉面的底子）。 */
const mineralSheet: ConcretePattern = {
  kind: 'concrete',
  base: 0.84,
  variation: 0.04,
  noise: 0.03,
  pores: 0.35,
  jointSpacing: 0,
  jointWidth: 0,
  crack: 0.45,
  crackWidth: 0.004,
  gridMeters: 0,
  gridWidth: 0,
  gridLevel: 0,
  glowWidth: 0,
  glowAlbedo: 1,
  bump: 1.4,
  roughPanel: 0.85,
  roughSeam: 1,
  seed: 59,
};

/** 澆置混凝土（靶場、花台、基座）：大塊、裂紋與水漬。 */
const concreteSlab: SlabPattern = { ...SLAB_BASE, rows: 4, minW: 2.6, maxW: 5.4, pores: 0.8, crack: 0.35, chips: 0.7, streak: 0.4, stain: 0.45, seed: 59 };

/** 錨點站的石牆（M4-02）：大塊淺色石材，邊角圓潤。 */
const stationPanel: SlabPattern = { ...SLAB_BASE, rows: 4, minW: 2.2, maxW: 5.6, base: 0.8, variation: 0.045, tintAmount: 0.45, chips: 0.35, crack: 0, streak: 0.4, relief: 0.4, stain: 0.25, seed: 89 };

/** 晴空市區（M4-03）：石造高樓——5 m 樓層、寬窄不一的柱距、深窗與百葉，大半是實牆；少數窗透出暖光。 */
const cityFacade: FacadePattern = {
  kind: 'facade',
  tile: 10,
  floorH: 5,
  bayMin: 1.5,
  bayMax: 3.4,
  band: 0.42,
  windowChance: 0.34,
  louvreChance: 0.12,
  windowH: 0.72,
  reveal: 0.11,
  base: 0.8,
  variation: 0.05,
  tint: 0xd9ccb4,
  tintAmount: 0.45,
  noise: 0.045,
  streak: 0.5,
  glassColor: 0x35454f,
  glassVariation: 0.2,
  litChance: 0.26,
  litLevel: 0.8,
  bump: 2.4,
  roughPanel: 0.9,
  roughGlass: 0.46,
  metalPanel: 0.1,
  metalGlass: 0.7,
  seed: 109,
};

/** 晴空市區的街面：寬窄不一的石板，磨損與裂紋。 */
const cityPaving: SlabPattern = { ...SLAB_BASE, rows: 7, minW: 1.2, maxW: 3.2, base: 0.74, variation: 0.06, tintAmount: 0.4, pores: 0.6, crack: 0.3, chips: 0.8, stain: 0.45, relief: 0.35, seed: 101 };

/** 水池的池底石板（搭配濕潤度）。 */
const poolTile: SlabPattern = { ...SLAB_BASE, tile: 5, rows: 6, minW: 0.6, maxW: 1.4, base: 0.78, crack: 0.1, chips: 0.4, stain: 0.4, bump: 1.4, roughPanel: 0.6, roughSeam: 0.8, seed: 103 };

/** 冷卻核心（M5-04a）的隔熱牆：直向裝甲板、結霜與水漬。 */
const frostPanel: SlabPattern = { ...wallPanel, rows: 2, minW: 1.8, maxW: 4, splitTo: 1.5, base: 0.76, tint: 0xb4cbd8, tintAmount: 0.6, streak: 0.7, stain: 0.4, insetChance: 0.2, ventChance: 0.12, accentChance: 0, roughPanel: 0.8, seed: 131 };

/** 冷卻核心的地面：陵寢的大塊石板（M7-10 之前是隔熱板；同一張貼圖，不多佔記憶體）。 */
const coolFloor: SlabPattern = { ...SLAB_BASE, rows: 5, minW: 1.8, maxW: 4.2, base: 0.77, variation: 0.06, tint: 0xb4cbd8, tintAmount: 0.45, pores: 0.3, crack: 0.4, chips: 0.6, stain: 0.35, relief: 0.35, seed: 137 };

/** 冰面：沒有接縫與發光線，裂紋多而細。 */
const iceSheet: ConcretePattern = {
  ...mineralSheet,
  base: 0.84,
  variation: 0.08,
  noise: 0.03,
  pores: 0,
  crack: 0.95,
  crackWidth: 0.012,
  gridMeters: 0,
  glowWidth: 0,
  bump: 0.8,
  roughPanel: 0.7,
  roughSeam: 0.9,
  seed: 139,
};

/** 熔爐工區（M5-04b）的機台牆：厚重鋼板、螺栓、鏽痕與煙漬。 */
const forgePanel: SlabPattern = { ...wallPanel, rows: 3, minW: 2.6, maxW: 5.4, splitTo: 1.5, base: 0.74, variation: 0.08, tint: 0xc99a6c, tintAmount: 0.6, streak: 0.8, stain: 0.6, boltChance: 0.5, ventChance: 0.14, seed: 151 };

/** 熔爐工區的耐火地面：燻黑的大塊石板。 */
const forgeFloor: SlabPattern = { ...SLAB_BASE, rows: 6, minW: 1.6, maxW: 3.6, base: 0.7, variation: 0.08, tint: 0xb4aaa0, tintAmount: 0.4, crack: 0.35, chips: 0.9, stain: 0.75, seed: 157 };

/** 熔融表面：整面都是發光遮罩（glowWidth 大於半格），流動由材質的 glowFlow 做。 */
const moltenSheet: ConcretePattern = {
  ...mineralSheet,
  base: 0.7,
  variation: 0.12,
  noise: 0.06,
  pores: 0,
  crack: 0.9,
  crackWidth: 0.03,
  gridMeters: 0,
  glowWidth: 12,
  glowAlbedo: 1,
  bump: 1,
  seed: 163,
};


/** 穹頂花園的步道：不規則石板、寬縫。 */
const gardenPaver: SlabPattern = { ...SLAB_BASE, rows: 8, minW: 0.9, maxW: 2.6, jointWidth: 0.045, bevel: 0.05, base: 0.74, variation: 0.08, tint: 0xc2c2a4, tintAmount: 0.45, jointDark: 0.45, crack: 0.15, chips: 0.8, stain: 0.5, relief: 0.4, seed: 151 };

/** 葉面：沒有接縫與發光線，明暗斑駁、細葉脈（葉、草地、樹皮共用，靠底色區分）。 */
/** 柔軟的東西（積雪、布幔，M7-04）：只有細微起伏，沒有裂紋與孔洞。 */
const softSheet: ConcretePattern = { ...mineralSheet, base: 0.86, variation: 0.1, noise: 0.05, pores: 0, crack: 0, bump: 1, roughPanel: 0.95, half: true, seed: 211 };

/** 整面都會發光的（樹心、種子燈、落下的水，M7-12）：發光遮罩全開，亮度由材質的 emissiveIntensity 決定。 */
const glowSheet: ConcretePattern = { ...softSheet, glowWidth: 99, glowAlbedo: 1, seed: 213 };

const leafField: ConcretePattern = {
  ...mineralSheet,
  base: 0.78,
  variation: 0.16,
  noise: 0.12,
  pores: 0.8,
  crack: 0.8,
  crackWidth: 0.01,
  gridMeters: 0,
  glowWidth: 0,
  bump: 1.6,
  roughPanel: 0.9,
  roughSeam: 1,
  seed: 157,
};

/** 葉片圖集（M7-12）：聖林全部的葉、草、花、垂藤共用這一張。 */
const foliageAtlas: FoliagePattern = { kind: 'foliage', tile: 5, seed: 12, base: 0.56, variation: 0.24 };
/** 鋪滿葉子的表面（樹冠的核心、苔堆）。 */
/** 落下的水（M7-12）：直向的水絲與水珠；顏色與疏密由著色器決定。 */
const waterVeil: FoliagePattern = { kind: 'foliage', tile: 1.6, seed: 77, water: true, base: 0.8, variation: 0.2 };
const leafMat: FoliagePattern = { kind: 'foliage', tile: 3, seed: 21, mat: true, base: 0.56, variation: 0.2 };

/** 浮雕（M7-04）：遺跡構件的雕刻紋樣，邊長是環境貼圖的一半；深度寫在材質的 relief（極致的視差）。 */
const RELIEF_BASE: ReliefPattern = {
  kind: 'relief',
  motif: 'band',
  tile: 6,
  warden: 'ringbearer',
  depth: 0.05,
  base: 0.78,
  tint: 0xddd2be,
  tintAmount: 0.35,
  noise: 0.05,
  wear: 0.45,
  dirt: 0.5,
  rough: 0.9,
  metal: 1,
  seed: 211,
};
/** 晶紋帶：每位守序者一張（字形不同）。 */
const reliefBandRing: ReliefPattern = { ...RELIEF_BASE };
const reliefBandSleep: ReliefPattern = { ...RELIEF_BASE, warden: 'sleeper', tint: 0xb4cbd8, seed: 223 };
const reliefBandSmith: ReliefPattern = { ...RELIEF_BASE, warden: 'smith', tint: 0xc4a284, base: 0.74, seed: 227 };
const reliefBandGrow: ReliefPattern = { ...RELIEF_BASE, warden: 'grower', tint: 0xc6c6a8, seed: 229 };
/** 隊伍：長袍人形、碎晶、環。 */
const reliefProcession: ReliefPattern = { ...RELIEF_BASE, motif: 'procession', tile: 8, depth: 0.09, wear: 0.55, seed: 233 };
/** 星圖（天穹城）、霜紋（冷卻核心）、甲片（熔爐工區）、根脈（穹頂花園）。 */
const reliefOrbit: ReliefPattern = { ...RELIEF_BASE, motif: 'orbit', tile: 8, depth: 0.04, wear: 0.3, seed: 239 };
const reliefFrost: ReliefPattern = { ...RELIEF_BASE, motif: 'frost', warden: 'sleeper', depth: 0.09, tint: 0xb4cbd8, wear: 0.25, dirt: 0.35, seed: 241 };
const reliefScale: ReliefPattern = { ...RELIEF_BASE, motif: 'scale', warden: 'smith', tile: 5, depth: 0.1, tint: 0xc4a284, wear: 0.2, rough: 0.75, seed: 251 };
/** 樹皮（M7-12）。 */
const reliefBark: ReliefPattern = { ...RELIEF_BASE, motif: 'bark', warden: 'grower', tile: 3, depth: 0.09, tint: 0xb09a7c, tintAmount: 0.5, wear: 0.15, dirt: 0.4, seed: 263 };
const reliefRoot: ReliefPattern = { ...RELIEF_BASE, motif: 'root', warden: 'grower', depth: 0.14, tint: 0xb8b48c, wear: 0.25, seed: 257 };

/** 程序貼圖規格表（可在調參面板改數值後重建）。 */
export const PATTERNS = {
  floorPanel,
  wallPanel,
  towerPanel,
  coverPanel,
  deckPlate,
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
  gardenPaver,
  leafField,
  foliageAtlas,
  waterVeil,
  leafMat,
  softSheet,
  glowSheet,
  reliefBandRing,
  reliefBandSleep,
  reliefBandSmith,
  reliefBandGrow,
  reliefProcession,
  reliefOrbit,
  reliefFrost,
  reliefScale,
  reliefRoot,
  reliefBark,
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

/** 熔爐工區的積灰（SurfaceFinish.frostColor）。 */
const ASH = 0xcac3ba;
/** 聖林的苔（SurfaceFinish.growthColor）：偏灰偏黃，和腐蝕的亮黃綠分得開；刻意淺，牆腳是敵人的背景。 */
const MOSS = 0x747d56;

/** 訓練場與之後關卡共用的材質表。 */
export const LEVEL_MATERIALS = {
  floor: { label: '一般地板', color: 0xc2beb6, surface: 'concrete', pattern: 'floorPanel', roughness: 0.75, metalness: 0.12, wearColor: 0xe2d7c2 },
  // 外牆、戰區、浮台、高塔、格柵：M7-13 起只有 Boss 競技場在用（M7-15 改成石材；表面種類、跑牆與抓鉤旗標不變）。
  wall: { label: '競技場・外牆', color: 0xcfc6b5, surface: 'metal', wallRunnable: true, grappleable: true, pattern: 'stationPanel', roughness: 0.93, metalness: 0.02, wear: 0.1, grime: 0.2, grimeHeight: 2.4, wearColor: 0xe2d7c2, variation: 0.11, variationMeters: 11, relief: 0.025 },
  spawn: { label: '出生區', color: 0xbfb6a4, surface: 'metal', pattern: 'floorPanel', roughness: 0.78, metalness: 0.04, wearColor: 0xe2d7c2 },
  // 守陵者的試煉場（M7-13）：和外牆、戰區、浮台、高塔、掩體同樣的表面與跑牆、抓鉤旗標，只換成石材。
  // 背景的亮度避開敵人身體的亮度帶（40–60）：外牆與掩體是深色的玄武岩（受光面約 30 以下），牆頂的斷牆與地面是淺色石。
  trialWall: { label: '試煉場・外牆', color: 0x6b6459, surface: 'metal', wallRunnable: true, grappleable: true, pattern: 'stationPanel', roughness: 0.93, metalness: 0.02, wear: 0.1, grime: 0.22, grimeHeight: 2.4, wearColor: 0x9a8f7c, variation: 0.1, variationMeters: 11, relief: 0.025 },
  trialTower: { label: '試煉場・高塔', color: 0xcbbfa8, surface: 'metal', wallRunnable: true, grappleable: true, pattern: 'stationPanel', roughness: 0.92, metalness: 0.02, wear: 0.15, grime: 0.25, grimeHeight: 4, wearColor: 0xe2d7c2, variation: 0.1, variationMeters: 9 },
  trialArena: { label: '試煉場・戰區', drawOrder: -0.5, color: 0xb9a88f, surface: 'concrete', pattern: 'cityPaving', roughness: 0.88, metalness: 0.02, wear: 0.12, grime: 0.15, wearColor: 0xe2d7c2 },
  trialPlatform: { label: '試煉場・浮台', color: 0xafa691, surface: 'grate', pattern: 'floorPanel', roughness: 0.85, metalness: 0.03, wear: 0.2, wearColor: 0xe2d7c2 },
  trialCover: { label: '試煉場・掩體', color: 0x6f675b, surface: 'metal', pattern: 'stationPanel', roughness: 0.92, metalness: 0.02, wear: 0.5, wearWidth: 0.05, grime: 0.3, grimeHeight: 0.6, wearColor: 0xa99c86 },
  range: { label: '靶場', color: 0xc6b99f, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.8, metalness: 0.05, wear: 0.15, grime: 0.2, wearColor: 0xe2d7c2 },
  marker: { label: '標線', color: 0xffa04a, surface: 'metal', kind: 'glow', emissiveIntensity: 3.6 },
  wallrun: {
    label: '跑牆區',
    color: 0x9c907c,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.05,
  },
  pit: {
    label: '深坑',
    drawOrder: 0.5,
    color: 0x4a4e52,
    surface: 'metal',
    pattern: 'pipeRun',
    roughness: 0.7,
    metalness: 0.4,
    wear: 0.5,
    grime: 0.3,
    grimeHeight: 1.2,
    glowFlow: 0.5,
    glowFlowSpeed: 0.35,
    glowFlowFreq: 1,
  },
  slide: { label: '滑鏟區', color: 0xb3ab98, surface: 'metal', pattern: 'cityPaving', roughness: 0.72, metalness: 0.04, wearColor: 0xe2d7c2 },
  climb: { label: '攀爬區', color: 0xbaa88a, surface: 'concrete', pattern: 'stationPanel', roughness: 0.75, metalness: 0.1, wearColor: 0xe2d7c2 },
  platform: { label: '競技場・高台', color: 0xc8c1b3, surface: 'grate', pattern: 'cityPaving', roughness: 0.88, metalness: 0.02, wear: 0.4, wearWidth: 0.06, grime: 0.18, wearColor: 0xe2d7c2 },
  tower: { label: '競技場・航跡碑', color: 0xcbbfa8, surface: 'metal', wallRunnable: true, grappleable: true, pattern: 'stationPanel', roughness: 0.92, metalness: 0.02, wear: 0.15, grime: 0.25, grimeHeight: 3, wearColor: 0xe2d7c2, variation: 0.1, variationMeters: 9 },
  grapple: { label: '抓鉤點', color: 0x2fe0b8, emissiveRole: 'interact', surface: 'metal', grappleable: true, kind: 'glow', emissiveIntensity: 2.85 },
  arena: { label: '競技場・地面', drawOrder: -0.5, color: 0xb9a88f, surface: 'concrete', pattern: 'cityPaving', roughness: 0.88, metalness: 0.02, wear: 0.12, grime: 0.15, wearColor: 0xe2d7c2 },
  cover: { label: '掩體', color: 0x787b79, surface: 'metal', pattern: 'wornPlate', roughness: 0.6, metalness: 0.4, wear: 0.7, wearWidth: 0.04, wearColor: 0xa9a59c },
  grate: { label: '競技場・橋面', color: 0xa79d8c, surface: 'grate', pattern: 'floorPanel', roughness: 0.82, metalness: 0.1, wear: 0.4, wearColor: 0xe2d7c2, grime: 0.2 },
  glass: { label: '玻璃', color: 0x9ad8ff, surface: 'glass', kind: 'glass', opacity: 0.28, roughness: 0.05, metalness: 0.1, envIntensity: 1.5 },
  arenaEdge: { label: '競技場・坑緣刻線', color: 0x5a1c18, emissiveRole: 'threat', surface: 'hazard', pattern: 'wornPlate', roughness: 0.8, metalness: 0.1, wear: 0, grime: 0, emissiveIntensity: 0.75, castShadow: false },
  hazard: { label: '警示', color: 0xe6ded0, surface: 'hazard', pattern: 'hazardStripes', roughness: 0.7, metalness: 0.3, wear: 0.6, wearWidth: 0.06 },
  glowCyan: { label: '發光條・青', color: 0x39e6ff, surface: 'metal', kind: 'glow', emissiveIntensity: 3.2 },
  glowMagenta: { label: '發光條・洋紅', color: 0xff3df0, surface: 'metal', kind: 'glow', emissiveIntensity: 5.4 },
  glowOrange: { label: '發光條・橘', color: 0xffa04a, surface: 'metal', kind: 'glow', emissiveIntensity: 3.6 },
  // ── 建築收邊與燈具（M6-03）：取代 M1-09 起沿著每條邊緣的青色發光條。所有生態區共用。──
  trimBrass: { label: '黃銅收邊', color: 0x9a7a48, surface: 'metal', pattern: 'wornPlate', roughness: 0.55, metalness: 0.75, wear: 0.4, wearWidth: 0.02, wearColor: 0xd8b27a, castShadow: false },
  trimStone: { label: '石材線腳', color: 0xd2cabb, surface: 'concrete', pattern: 'stationPanel', roughness: 0.92, metalness: 0.02, wearColor: 0xe2d7c2, grime: 0.3 },
  trimDark: { label: '暗色鋼框', color: 0x55585a, surface: 'metal', pattern: 'wornPlate', roughness: 0.7, metalness: 0.55, wear: 0.35, wearWidth: 0.03, wearColor: 0xa9a59c },
  clothTeal: { label: '旗幟・青綠', color: 0x2f6a70, surface: 'concrete', pattern: 'leafField', roughness: 1, metalness: 0, wear: 0, grime: 0 },
  clothRust: { label: '旗幟・磚紅', color: 0x93452f, surface: 'concrete', pattern: 'leafField', roughness: 1, metalness: 0, wear: 0, grime: 0, transmission: 0.45 },
  lampWarm: { label: '暖色燈', color: 0xffd6a0, surface: 'metal', kind: 'glow', emissiveIntensity: 2.6 },
  lampCool: { label: '冷色燈', color: 0xd4eaff, surface: 'metal', kind: 'glow', emissiveIntensity: 2.2 },
  // ── 錨點站（M4-02）：白色面板、柔和的頂光；只有錨點站使用的材質在離開時釋放（共用的發光條、警示、抓鉤點保留）。──
  hubFloor: { label: '站內地板', color: 0xaea48f, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.08, wear: 0.08, grime: 0.06, wearColor: 0xe2d7c2 },
  hubDeck: { label: '觀景台', color: 0x8f8c84, surface: 'grate', pattern: 'deckPlate', roughness: 0.45, metalness: 0.35 },
  hubWall: {
    label: '站內牆板',
    color: 0xd8d2c6,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'stationPanel',
    roughness: 0.9,
    metalness: 0.02,
    grime: 0.22,
    wearColor: 0xe2d7c2,
    grimeHeight: 1.4,
  },
  hubTrim: { label: '結構框架', color: 0x66696b, surface: 'metal', pattern: 'wornPlate', roughness: 0.7, metalness: 0.55, wear: 0.2, wearWidth: 0.03, wearColor: 0xa9a59c },
  // 天花板不投射陰影：方向光穿過天花板照進站內（「柔和的頂光」，側翼不會整片落在陰影裡）；底面只受半球光，自然比牆面暗。
  hubCeiling: { label: '天花板', color: 0xbab5ab, surface: 'metal', pattern: 'towerPanel', roughness: 0.9, metalness: 0.1, castShadow: false },
  // 錨點站搬進來的東西（M7-13）：木料與帆布；木料的表面種類沿用原本的櫃台（金屬），腳步與彈著不變。
  hubWood: { label: '舊木料', color: 0x8f6a46, surface: 'metal', pattern: 'wornPlate', roughness: 0.92, metalness: 0, wear: 0.3, wearWidth: 0.02, wearColor: 0xb8925e, grime: 0.15 },
  hubCanvas: { label: '帆布', color: 0xb9a887, surface: 'concrete', pattern: 'softSheet', roughness: 1, metalness: 0, wear: 0, grime: 0, transmission: 0.35 },
  // 可互動的刻線（跑牆面、滑鏟坡、抓鉤點、移動平台的路線）：跟著角色色與色盲模式。
  interactLine: { label: '互動刻線', color: 0x2fe0b8, emissiveRole: 'interact', surface: 'metal', kind: 'glow', emissiveIntensity: 2.85 },
  hubGlass: { label: '觀景窗', color: 0xc6dce0, surface: 'glass', kind: 'glass', opacity: 0.1, roughness: 0.45, metalness: 0.1, envIntensity: 1.1 },
  hubLight: { label: '頂燈', color: 0xffe9c8, surface: 'metal', kind: 'glow', emissiveIntensity: 2.1 },
  // ── 晴空市區（M4-03）：白與淺灰為底、青色主色、橘色警示。只有市區用的材質在離開時釋放（共用的發光條、警示、掩體、抓鉤點保留）。
  // 亮度定標（M2-00）：最亮的底色 ≤ #e6ebf0；玻璃與水面的粗糙度 ≥ 0.4（錨點站實測，0.03 會把太陽反射到閾值的數百倍）。──
  cityPaving: { label: '市區鋪面', color: 0xbab5aa, surface: 'concrete', pattern: 'cityPaving', roughness: 0.85, metalness: 0.02, wear: 0.1, grime: 0.3, grimeHeight: 0.5, wearColor: 0xe2d7c2 },
  cityTerrace: { label: '平台地板', color: 0xc6c1b6, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.05, wear: 0.12, grime: 0.1, wearColor: 0xe2d7c2 },
  cityFacade: {
    label: '高樓立面',
    emissive: 0xffb867,
    emissiveIntensity: 1.1,
    color: 0xd6d0c4,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'cityFacade',
    roughness: 0.9,
    metalness: 0.5,
    wear: 0.05,
    grime: 0.35,
    grimeHeight: 2.2,
    variation: 0.09,
    variationMeters: 14,
    wearColor: 0xe2d7c2,
  },
  // 遠景高樓（M4-03 生態區遠景）：同一張立面貼圖，不投射陰影。
  cityHall: { label: '石造廳堂（市區）', color: 0xcfc5b2, surface: 'metal', wallRunnable: true, pattern: 'stationPanel', roughness: 0.9, metalness: 0.05, wear: 0.05, grime: 0.32, grimeHeight: 2, wearColor: 0xe2d7c2, relief: 0.025 }, // M6-04：共用房型的室內牆，沒有窗
  cityFacadeFar: { label: '遠景高樓', emissive: 0xffb867, emissiveIntensity: 0.25, color: 0xbfb6a6, surface: 'metal', pattern: 'cityFacade', roughness: 0.9, metalness: 0.4, wear: 0, grime: 0, castShadow: false },
  cityRunWall: {
    label: '跑牆面板',
    color: 0x86a4ac,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.35,
    grime: 0.2,
  },
  cityTrim: { label: '市區結構', color: 0x696a69, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.75, metalness: 0.5, wear: 0.3, wearWidth: 0.03, wearColor: 0xb0a896 },
  cityTrimFar: { label: '遠景結構', color: 0x67666a, surface: 'metal', pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, wear: 0.3, wearWidth: 0.03, wearColor: 0xa9b1bb, castShadow: false },
  // 懸浮列車車身（BiomeSystem 的 InstancedMesh）。
  cityTrain: { label: '懸浮列車', color: 0xc4baa8, surface: 'metal', pattern: 'coverPanel', roughness: 0.55, metalness: 0.35, wear: 0.1, grime: 0.05, castShadow: false },
  // M7-05：會碰撞的方塊換成神殿外觀時用的材質。表面種類、跑牆與抓鉤旗標和原本的材質相同（玩法不變），貼圖沿用既有圖樣。
  templeWall: { label: '神殿牆面（可跑牆）', color: 0xd9d0bf, surface: 'metal', wallRunnable: true, pattern: 'stationPanel', roughness: 0.93, metalness: 0.02, wear: 0.1, grime: 0.2, grimeHeight: 2.4, wearColor: 0xe2d7c2, variation: 0.11, variationMeters: 11, relief: 0.025 },
  templeRun: { label: '跑牆面板（舊裝甲板）', color: 0xc4cac0, surface: 'metal', wallRunnable: true, pattern: 'wallPanel', roughness: 0.82, metalness: 0.3, wear: 0.5, wearColor: 0xa6a39a, grime: 0.35 },
  templeTrim: { label: '神殿線腳（可抓鉤）', color: 0xbdb3a1, surface: 'metal', grappleable: true, pattern: 'stationPanel', roughness: 0.93, metalness: 0.02, wear: 0.4, wearWidth: 0.07, wearColor: 0xe2d7c2, grime: 0.3 },
  templeDeck: { label: '神殿平台石板', color: 0xc8c1b3, surface: 'metal', pattern: 'cityPaving', roughness: 0.88, metalness: 0.02, wear: 0.15, grime: 0.18, wearColor: 0xe2d7c2 },
  templeRail: { label: '晶格鋼樑（可抓鉤）', color: 0xa8a294, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.88, metalness: 0.12, wear: 0.45, wearWidth: 0.05, wearColor: 0xb0a288 },
  templeGrate: { label: '便橋鋼板', color: 0x8a867c, surface: 'glass', pattern: 'floorPanel', roughness: 0.8, metalness: 0.35, wear: 0.4, wearColor: 0xb0a288 },
  templeWreck: { label: '蒙塵的車身', color: 0xa19683, surface: 'metal', pattern: 'coverPanel', roughness: 0.92, metalness: 0.08, wear: 0.15, grime: 0.6, grimeHeight: 1.4, wearColor: 0xc4b9a4 },
  cityGlass: { label: '天橋玻璃', color: 0xb6cbd0, surface: 'glass', kind: 'glass', opacity: 0.16, roughness: 0.45, metalness: 0.1, envIntensity: 1.2 },
  cityPool: { label: '池底磁磚', color: 0x7f9f98, surface: 'concrete', pattern: 'poolTile', roughness: 0.6, metalness: 0.05, wetness: 1, wetDarken: 0.35, wetRoughness: 0.45, grime: 0, wear: 0 },
  cityWater: { label: '淺水', color: 0x4f8884, surface: 'glass', kind: 'glass', opacity: 0.5, roughness: 0.4, metalness: 0.05, envIntensity: 1.4, water: true },
  cityPlanter: { label: '花台', color: 0xc0b8a9, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.85, metalness: 0.05, grime: 0.35, grimeHeight: 0.35, wearColor: 0xe2d7c2 },
  cityFoliage: { label: '綠籬', color: 0x64813f, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.95, metalness: 0 },
  cityAccent: { label: '橘色塗裝', color: 0xb26f38, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.2 },
  // ── 冷卻核心（M5-04a）：白與冰藍、結霜表面。與市區材質一一對應（COOLANT_MATERIAL_MAP），表面類型與跑牆、抓鉤旗標相同；離開時釋放。
  // 亮度定標同上：底色 ≤ #e6ebf0；冰面與玻璃粗糙度 ≥ 0.4。──
  coolFloor: { label: '隔熱地磚', color: 0x98a5ac, surface: 'concrete', pattern: 'coolFloor', roughness: 0.85, metalness: 0.05, wear: 0.08, grime: 0.06, grimeHeight: 0.3, grimeColor: 0x8fa6b4 },
  coolDeck: { label: '檢修平台', color: 0x9fabb0, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.12, wear: 0.1, grime: 0.05, grimeColor: 0x8fa6b4 },
  coolWall: {
    label: '隔熱牆',
    color: 0xadbdc5,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'frostPanel',
    roughness: 0.85,
    metalness: 0.2,
    wear: 0.05,
    grime: 0.25,
    grimeHeight: 1.6,
    grimeColor: 0x9fc3d6,
    variation: 0.09,
    variationMeters: 10,
  },
  coolHall: { label: '槽體護牆', color: 0x8d9fa9, surface: 'metal', wallRunnable: true, pattern: 'coverPanel', roughness: 0.75, metalness: 0.3, wear: 0.06, grime: 0.2, grimeHeight: 1.6, grimeColor: 0xa9cbdc },
  coolWallFar: { label: '遠景冷卻塔', color: 0xa2b2ba, surface: 'metal', pattern: 'frostPanel', roughness: 0.9, metalness: 0.2, wear: 0, grime: 0, castShadow: false },
  coolRunWall: {
    label: '跑牆面板（冷卻核心）',
    color: 0x7599aa,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.35,
    grime: 0.05,
    grimeColor: 0x8fa6b4,
  },
  coolTrim: { label: '管線結構', color: 0x48545c, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.7, metalness: 0.55, wear: 0.3, wearWidth: 0.03, wearColor: 0xa9b8c4 },
  coolTrimFar: { label: '遠景管線', color: 0x566570, surface: 'metal', pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, wear: 0.3, wearWidth: 0.03, wearColor: 0xa9b8c4, castShadow: false },
  coolTank: { label: '冷卻槽', color: 0xb2bfc5, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.4, wear: 0.1, grime: 0.12, grimeHeight: 1.2, grimeColor: 0xa9cbdc },
  coolGlass: { label: '隔熱玻璃', color: 0xc6ecfb, surface: 'glass', kind: 'glass', opacity: 0.22, roughness: 0.45, metalness: 0.1, envIntensity: 1.2 },
  coolBasin: { label: '槽底', color: 0x7ba3b0, surface: 'concrete', pattern: 'coolFloor', roughness: 0.6, metalness: 0.05, grime: 0, wear: 0 },
  coolLiquid: { label: '冷卻液', color: 0x4aa6c0, surface: 'glass', kind: 'glass', opacity: 0.42, roughness: 0.4, metalness: 0.05, envIntensity: 1.3, water: true },
  coolCurb: { label: '基座', color: 0x9caab0, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.85, metalness: 0.05, grime: 0.12, grimeHeight: 0.35, grimeColor: 0x9fb6c4 },
  coolFrost: { label: '結霜', color: 0xc0cad0, surface: 'concrete', pattern: 'iceSheet', roughness: 0.95, metalness: 0 },
  // 可走的冰（會滑）：淺色、裂紋清楚、少一點深度，和牆上深色的冰一眼分得開（M7-10）。
  coolIce: { label: '冰面', color: 0xa3c2d0, surface: 'glass', pattern: 'iceSheet', roughness: 0.5, metalness: 0.05, wear: 0, grime: 0, transmission: 0.4, ice: 0.4 },
  // M7-10 冰封陵寢：會碰撞的方塊換成的材質（表面種類、跑牆與抓鉤旗標和 cool* 相同，貼圖沿用既有圖樣）。
  // frost 讓牆腳 2 m 與朝上的面變成霜白：敵人背後亮，往上越來越暗。
  tombWall: { label: '陵寢牆面（可跑牆）', color: 0x8b9daa, surface: 'metal', wallRunnable: true, pattern: 'stationPanel', roughness: 0.92, metalness: 0.02, wear: 0.08, grime: 0, wearColor: 0xc4d2da, variation: 0.12, variationMeters: 11, relief: 0.025, frost: 0.9 },
  tombRun: { label: '跑牆面板（冷卻機殼）', color: 0xa3b3bc, surface: 'metal', wallRunnable: true, pattern: 'wallPanel', roughness: 0.8, metalness: 0.25, wear: 0.4, wearColor: 0x8f9ea6, grime: 0, frost: 0.5 },
  tombTrim: { label: '陵寢線腳（可抓鉤）', color: 0x8294a1, surface: 'metal', grappleable: true, pattern: 'stationPanel', roughness: 0.92, metalness: 0.02, wear: 0.4, wearWidth: 0.07, wearColor: 0xc4d2da, grime: 0, frost: 0.8 },
  tombDeck: { label: '陵寢平台石板', color: 0x9babb4, surface: 'metal', pattern: 'coolFloor', roughness: 0.86, metalness: 0.02, wear: 0.15, wearColor: 0xc4d2da, grime: 0, frost: 0.3 },
  tombRail: { label: '結霜的管架（可抓鉤）', color: 0x7f8f99, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.86, metalness: 0.15, wear: 0.4, wearWidth: 0.05, wearColor: 0xa9b8c0, frost: 0.7 },
  tombGrate: { label: '便橋鋼板（冷卻核心）', color: 0x7d8c95, surface: 'glass', pattern: 'floorPanel', roughness: 0.8, metalness: 0.3, wear: 0.4, wearColor: 0xa9b8c0, frost: 0.3 },
  tombTank: { label: '結霜的儲槽', color: 0x8fa0aa, surface: 'metal', pattern: 'coverPanel', roughness: 0.86, metalness: 0.15, wear: 0.2, wearColor: 0xb6c4cc, grime: 0, frost: 0.9 },
  coolAccent: { label: '橘色塗裝（冷卻核心）', color: 0xb87434, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.2 },
  // ── 熔爐工區（M5-04b）：暖白機台、石墨結構。與市區材質一一對應（FORGE_MATERIAL_MAP），表面類型與跑牆、抓鉤旗標相同；離開時釋放。
  // 熔融（forgeMolten、glowMolten）是偏紅的深橘並緩慢流動，和弱點的暖橘色（#ff8a1a）分開。──
  forgeFloor: { label: '耐火地磚', color: 0x8b8783, surface: 'concrete', pattern: 'forgeFloor', roughness: 0.88, metalness: 0.03, wear: 0.1, grime: 0.12, grimeHeight: 0.35, grimeColor: 0x8c8782 },
  forgeDeck: { label: '工作平台', color: 0x968a7e, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.12, wear: 0.12, grime: 0.08, grimeColor: 0x9a8f86 },
  forgeWall: {
    label: '機台牆',
    color: 0xa29282,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'forgePanel',
    roughness: 0.85,
    metalness: 0.2,
    wear: 0.08,
    grime: 0.4,
    grimeHeight: 1.4,
    grimeColor: 0x5a4a40,
    variation: 0.1,
    variationMeters: 10,
  },
  forgeHall: { label: '耐火砌牆', color: 0x8b7a6c, surface: 'metal', wallRunnable: true, pattern: 'concreteSlab', roughness: 0.95, metalness: 0.05, wear: 0.05, grime: 0.34, grimeHeight: 2, grimeColor: 0x5c544e, relief: 0.03 },
  forgeWallFar: { label: '遠景廠房', color: 0x8e8074, surface: 'metal', pattern: 'forgePanel', roughness: 0.9, metalness: 0.2, wear: 0, grime: 0, castShadow: false },
  forgeRunWall: {
    label: '跑牆面板（熔爐工區）',
    color: 0xa06c48,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.35,
    grime: 0.06,
    grimeColor: 0x9a8f86,
  },
  forgeTrim: { label: '機台結構', color: 0x4c4a48, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.7, metalness: 0.55, wear: 0.35, wearWidth: 0.03, wearColor: 0xb0aca6 },
  forgeTrimFar: { label: '遠景結構', color: 0x58524e, surface: 'metal', pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, wear: 0.3, wearWidth: 0.03, wearColor: 0xb0aca6, castShadow: false },
  forgeMachine: { label: '白色機殼', color: 0xaa9c8a, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.4, wear: 0.16, grime: 0.12, grimeHeight: 0.8, grimeColor: 0xa3968b },
  forgeGlass: { label: '隔熱觀察窗', color: 0xf4e6d6, surface: 'glass', kind: 'glass', opacity: 0.22, roughness: 0.45, metalness: 0.1, envIntensity: 1.2 },
  forgeBasin: { label: '槽底耐火磚', color: 0x85786c, surface: 'concrete', pattern: 'forgeFloor', roughness: 0.85, metalness: 0.05 },
  forgeCurb: { label: '基座', color: 0x988c80, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.85, metalness: 0.05, grime: 0.16, grimeHeight: 0.35, grimeColor: 0x9a8f86 },
  forgeSlag: { label: '爐渣', color: 0x5c544e, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.95, metalness: 0 },
  forgeAccent: { label: '橘色塗裝（熔爐工區）', color: 0xb05c2c, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.2 },
  forgeBelt: { label: '輸送帶', color: 0x4a4a4a, surface: 'metal', pattern: 'wornPlate', roughness: 0.9, metalness: 0.2, wear: 0.2 },
  forgeMolten: { label: '熔融表面', color: 0x5a1a0c, surface: 'hazard', pattern: 'moltenSheet', roughness: 0.95, metalness: 0, emissive: 0xff4a10, emissiveIntensity: 1.15, wear: 0, grime: 0, castShadow: false, crust: 1 },
  glowMolten: { label: '發光條・熔融', color: 0xff5220, surface: 'metal', kind: 'glow', emissiveIntensity: 6.6 },
  // ── 穹頂花園（M5-04c）：暖白溫室與綠葉。與市區材質一一對應（GARDEN_MATERIAL_MAP），表面類型與跑牆、抓鉤旗標相同；離開時釋放。
  // 葉色是中間調：比敵人的石墨機體亮很多（輪廓看得出來），也遠低於發光弱點（tests/dome-garden.test.ts）。──
  gardenFloor: { label: '花園步道', color: 0xb8b2a0, surface: 'concrete', pattern: 'gardenPaver', roughness: 0.85, metalness: 0.05, wear: 0.08, grime: 0.12, grimeHeight: 0.3, grimeColor: 0x6e7c4c },
  gardenDeck: { label: '溫室平台', color: 0xb8b49e, surface: 'metal', pattern: 'floorPanel', roughness: 0.7, metalness: 0.12, wear: 0.1, grime: 0.06, grimeColor: 0x8d9a72 },
  gardenWall: {
    label: '溫室牆',
    color: 0xccc6b4,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'stationPanel',
    roughness: 0.8,
    metalness: 0.02,
    wear: 0.05,
    grime: 0.4,
    grimeHeight: 2.4,
    grimeColor: 0x74825a,
    variation: 0.1,
    variationMeters: 10,
  },
  gardenHall: { label: '砂岩牆', color: 0xc2b496, surface: 'metal', wallRunnable: true, pattern: 'concreteSlab', roughness: 0.92, metalness: 0.03, wear: 0.05, grime: 0.36, grimeHeight: 2.4, grimeColor: 0x6e7c4c, relief: 0.03 },
  gardenWallFar: { label: '遠景溫室', color: 0xbcb8a2, surface: 'metal', pattern: 'stationPanel', roughness: 0.9, metalness: 0.15, wear: 0, grime: 0, castShadow: false },
  gardenRunWall: {
    label: '跑牆面板（穹頂花園）',
    color: 0x7f9a86,
    surface: 'metal',
    wallRunnable: true,
    pattern: 'wallPanel',
    roughness: 0.6,
    metalness: 0.3,
    grime: 0.05,
    grimeColor: 0x8d9a72,
  },
  gardenTrim: { label: '穹頂骨架', color: 0x555c54, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.7, metalness: 0.5, wear: 0.3, wearWidth: 0.03, wearColor: 0xb2bcb4 },
  gardenTrimFar: { label: '遠景骨架', color: 0x78857c, surface: 'metal', pattern: 'wornPlate', roughness: 0.85, metalness: 0.45, wear: 0.3, wearWidth: 0.03, wearColor: 0xb2bcb4, castShadow: false },
  gardenGlass: { label: '穹頂玻璃', color: 0xd6f2ea, surface: 'glass', kind: 'glass', opacity: 0.18, roughness: 0.45, metalness: 0.1, envIntensity: 1.2 },
  gardenPool: { label: '水道底', color: 0x8aa892, surface: 'concrete', pattern: 'gardenPaver', roughness: 0.6, metalness: 0.05, grime: 0, wear: 0 },
  gardenWater: { label: '灌溉水', color: 0x5aa098, surface: 'glass', kind: 'glass', opacity: 0.4, roughness: 0.4, metalness: 0.05, envIntensity: 1.3, water: true },
  gardenPlanter: { label: '植栽槽', color: 0xb8aa90, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.85, metalness: 0.05, grime: 0.35, grimeHeight: 0.35, grimeColor: 0x6e7c4c },
  gardenLeaf: { label: '葉', color: 0x6a9148, surface: 'concrete', pattern: 'leafField', roughness: 0.95, metalness: 0, transmission: 0.55 },
  gardenLeafLight: { label: '嫩葉', color: 0x9ab65e, surface: 'concrete', pattern: 'leafField', roughness: 0.95, metalness: 0, transmission: 0.65 },
  gardenBark: { label: '樹皮', color: 0x8c755a, surface: 'concrete', pattern: 'leafField', roughness: 0.95, metalness: 0 },
  gardenBloom: { label: '花瓣', color: 0xd8a4b2, surface: 'concrete', pattern: 'leafField', roughness: 0.9, metalness: 0, transmission: 0.5 },
  gardenAccent: { label: '橘色塗裝（穹頂花園）', color: 0xb87a3a, surface: 'metal', pattern: 'coverPanel', roughness: 0.6, metalness: 0.2 },
  // ── 遺跡構件（M7-04）：世界各區共用 stationPanel 與 concreteSlab 兩張貼圖，只換底色；斷面（Core）比石材亮、沒有風化的灰。
  // 哪個生態區用哪個材質見 world/ruins/themes.ts。──
  ruinStoneSky: { label: '遺跡石材（市區）', color: 0xd2c8b6, surface: 'concrete', pattern: 'stationPanel', roughness: 0.93, metalness: 0.02, wear: 0.4, wearWidth: 0.07, wearColor: 0xe2d7c2, edgeGrime: 0.15, grime: 0.35, grimeHeight: 1.2, variation: 0.1, variationMeters: 9 },
  ruinFarSky: { label: '遠景神像（市區）', color: 0x857a6a, surface: 'concrete', pattern: 'stationPanel', roughness: 0.95, metalness: 0, wear: 0, grime: 0, edgeGrime: 0, castShadow: false },
  ruinCoreSky: { label: '遺跡斷面（市區）', color: 0xdcd2c0, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.97, metalness: 0, wear: 0, grime: 0, edgeGrime: 0 },
  ruinStoneCool: { label: '遺跡石材（冷卻核心）', color: 0x94a6b2, surface: 'concrete', pattern: 'stationPanel', roughness: 0.9, metalness: 0.02, wear: 0.4, wearWidth: 0.07, wearColor: 0xd2dee6, edgeGrime: 0.12, grime: 0, variation: 0.1, variationMeters: 9, frost: 0.6 },
  ruinCoreCool: { label: '遺跡斷面（冷卻核心）', color: 0xbdcbd3, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.97, metalness: 0, wear: 0, grime: 0, edgeGrime: 0, frost: 0.5 },
  ruinStoneForge: { label: '遺跡石材（熔爐工區）', color: 0x9a958f, surface: 'concrete', pattern: 'stationPanel', roughness: 0.95, metalness: 0.02, wear: 0.4, wearWidth: 0.07, wearColor: 0xb8b0a6, edgeGrime: 0.25, grime: 0.2, grimeHeight: 0.5, grimeColor: 0x6e6964, variation: 0.14, variationMeters: 9, frost: 0.45, frostColor: ASH },
  ruinCoreForge: { label: '遺跡斷面（熔爐工區）', color: 0xa39b92, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.97, metalness: 0, wear: 0, grime: 0, edgeGrime: 0 },
  ruinStoneGarden: { label: '遺跡石材（穹頂花園）', color: 0xcdc5ae, surface: 'concrete', pattern: 'stationPanel', roughness: 0.93, metalness: 0.02, wear: 0.35, wearWidth: 0.07, wearColor: 0xdcd6bc, edgeGrime: 0.25, grime: 0.5, grimeHeight: 2, grimeColor: 0x6e7c4c, variation: 0.13, variationMeters: 7 },
  ruinCoreGarden: { label: '遺跡斷面（穹頂花園）', color: 0xe6e0cd, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.97, metalness: 0, wear: 0, grime: 0, edgeGrime: 0 },
  ruinShade: { label: '遺跡暗部（壁龕、裂縫、眼縫）', color: 0x35322f, surface: 'concrete', pattern: 'concreteSlab', roughness: 1, metalness: 0, wear: 0, grime: 0, edgeGrime: 0, envIntensity: 0.4, castShadow: false },
  ruinInlay: { label: '遺跡鑲嵌深石', color: 0xa29a8b, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.82, metalness: 0.02, wear: 0, grime: 0.1, edgeGrime: 0, castShadow: false },
  ruinSnow: { label: '遺跡積雪', color: 0xa9b2ba, surface: 'concrete', pattern: 'softSheet', roughness: 0.96, metalness: 0, wear: 0, grime: 0, edgeGrime: 0 },
  ruinClothTeal: { label: '遺跡布幔・青綠', color: 0x2f6a70, surface: 'concrete', pattern: 'softSheet', roughness: 1, metalness: 0, wear: 0, grime: 0, transmission: 0.35 },
  ruinClothRust: { label: '遺跡布幔・磚紅', color: 0x93452f, surface: 'concrete', pattern: 'softSheet', roughness: 1, metalness: 0, wear: 0, grime: 0, transmission: 0.35 },
  ruinMolten: { label: '遺跡熔流（碰不到的：暗紅，沒有亮邊）', color: 0x2c0e07, surface: 'hazard', pattern: 'moltenSheet', roughness: 0.95, metalness: 0, emissive: 0xe0300a, emissiveIntensity: 0.62, wear: 0, grime: 0, castShadow: false, crust: 0.45 },
  // 氧化的黃銅、暗鋼與冰：比各區的 trimBrass、trimDark、coolIce 粗糙，細桿與稜角逆光時才不會閃過 Bloom 閾值。
  ruinBrass: { label: '遺跡黃銅', color: 0x94744a, surface: 'metal', pattern: 'wornPlate', roughness: 0.82, metalness: 0.6, wear: 0.25, wearWidth: 0.02, wearColor: 0xb8925e, castShadow: false },
  ruinSteel: { label: '遺跡暗鋼', color: 0x505355, surface: 'metal', pattern: 'wornPlate', roughness: 0.84, metalness: 0.45, wear: 0.3, wearWidth: 0.03, wearColor: 0x8f8b83 },
  ruinIce: { label: '遺跡碎晶與冰', color: 0x7fabc2, surface: 'glass', pattern: 'iceSheet', roughness: 0.74, metalness: 0.02, wear: 0, grime: 0, transmission: 0.4 },
  // 冰封陵寢（M7-10）：牆與柱上的冰（深、不發亮）、封著東西的冰（裡面有光）、冰裡的黑影、冷色的隊伍浮雕與鑲嵌石。
  tombIce: { label: '牆與柱上的冰', color: 0x7598ab, surface: 'glass', pattern: 'iceSheet', roughness: 0.74, metalness: 0.02, wear: 0, grime: 0, transmission: 0.4, ice: 1 },
  tombGlow: { label: '內部發光的冰', color: 0x6f93a6, surface: 'glass', pattern: 'iceSheet', roughness: 0.78, metalness: 0, wear: 0, grime: 0, emissive: 0x86b4c8, emissiveIntensity: 0.34, ice: 1, castShadow: false },
  tombDeep: { label: '冰裡的黑影', color: 0x29414f, surface: 'glass', pattern: 'iceSheet', roughness: 0.8, metalness: 0, wear: 0, grime: 0, ice: 0.7, castShadow: false },
  tombProcession: { label: '浮雕・抬棺隊伍', color: 0xa7b5be, surface: 'concrete', pattern: 'reliefProcession', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.08, frost: 0.4, castShadow: false },
  tombInlay: { label: '陵寢鑲嵌深石', color: 0x6d7f8b, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.84, metalness: 0.02, wear: 0, grime: 0, edgeGrime: 0, castShadow: false },
  // ── 熔爐工區・鍛神祭壇（M7-11）：煤黑的牆與冷灰的鐵，牆腳蒙著灰燼（敵人背後亮）；表面種類與跑牆、抓鉤旗標和換掉的材質相同。
  // 顏色分工：碰得到的熔融 forgeMolten（結殼、白黃芯、亮邊）、碰不到的 ruinMolten（暗紅）；其他表面都不發光。──
  altarWall: { label: '祭壇牆面（可跑牆）', color: 0x8a867f, surface: 'metal', wallRunnable: true, pattern: 'stationPanel', roughness: 0.94, metalness: 0.02, wear: 0.1, grime: 0, wearColor: 0x9c958c, variation: 0.14, variationMeters: 11, relief: 0.025, frost: 0.95, frostColor: ASH },
  altarRun: { label: '跑牆面板（氧化鐵）', color: 0x96756a, surface: 'metal', wallRunnable: true, pattern: 'wallPanel', roughness: 0.82, metalness: 0.2, wear: 0.4, wearColor: 0xb08a74, grime: 0, frost: 0.35, frostColor: ASH },
  altarTrim: { label: '祭壇線腳（可抓鉤）', color: 0x7a7773, surface: 'metal', grappleable: true, pattern: 'stationPanel', roughness: 0.92, metalness: 0.04, wear: 0.4, wearWidth: 0.07, wearColor: 0xa39c93, grime: 0, frost: 0.6, frostColor: ASH },
  altarDeck: { label: '祭壇平台', color: 0x827d78, surface: 'metal', pattern: 'forgeFloor', roughness: 0.88, metalness: 0.03, wear: 0.15, wearColor: 0xb3aca2, grime: 0, frost: 0.35, frostColor: ASH },
  altarRail: { label: '暗鋼（可抓鉤）', color: 0x706e6c, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.86, metalness: 0.2, wear: 0.4, wearWidth: 0.05, wearColor: 0x8e8a84, frost: 0.4, frostColor: ASH },
  altarGrate: { label: '便橋鋼板（熔爐工區）', color: 0x64615e, surface: 'glass', pattern: 'floorPanel', roughness: 0.82, metalness: 0.25, wear: 0.4, wearColor: 0x98938b, frost: 0.25, frostColor: ASH },
  altarTank: { label: '燻黑的機殼', color: 0x837c73, surface: 'metal', pattern: 'coverPanel', roughness: 0.88, metalness: 0.1, wear: 0.3, wearColor: 0xb8afa3, grime: 0.4, grimeHeight: 1.2, grimeColor: 0x55504b, frost: 0.6, frostColor: ASH },
  altarProcession: { label: '浮雕・扛鑄塊的隊伍', color: 0x7a746d, surface: 'concrete', pattern: 'reliefProcession', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.08, castShadow: false },
  altarInlay: { label: '祭壇鑲嵌黑石', color: 0x45423f, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.9, metalness: 0.02, wear: 0, grime: 0, edgeGrime: 0, castShadow: false },
  altarAsh: { label: '灰燼', color: 0xa39d95, surface: 'concrete', pattern: 'softSheet', roughness: 1, metalness: 0, wear: 0, grime: 0, edgeGrime: 0, castShadow: false },
  altarRust: { label: '氧化鐵紅的鐵件', color: 0x7a4637, surface: 'metal', pattern: 'wornPlate', roughness: 0.9, metalness: 0.2, wear: 0.3, wearWidth: 0.03, wearColor: 0x9c6f5c },
  altarSlag: { label: '冷掉的爐渣', color: 0x3b3734, surface: 'concrete', pattern: 'concreteSlab', roughness: 0.96, metalness: 0, wear: 0, grime: 0, edgeGrime: 0, castShadow: false },
  // ── 穹頂花園・聖林（M7-12）：暖石、苔綠、深褐根；表面種類與跑牆、抓鉤旗標和換掉的材質相同。苔（growth）從朝上的面與牆腳長出來，刻意淺（敵人背後亮）。
  // 顏色分工：葉是偏灰偏黃的苔綠、花是紫與白；腐蝕的亮黃綠、敵人的紫光與互動物的顏色都不用在植物上。會發光的只有樹心與菌類（groveGlow）。──
  groveWall: { label: '聖林牆面（可跑牆）', color: 0xddd6c4, surface: 'metal', wallRunnable: true, pattern: 'stationPanel', roughness: 0.94, metalness: 0.02, wear: 0.1, wearColor: 0xe8e2d2, grime: 0, variation: 0.12, variationMeters: 11, relief: 0.025, growth: 0.42, growthColor: MOSS },
  groveRun: { label: '跑牆面板（溫室銅綠）', color: 0xb9cabd, surface: 'metal', wallRunnable: true, pattern: 'wallPanel', roughness: 0.8, metalness: 0.15, wear: 0.3, wearColor: 0xb8c4b4, grime: 0, growth: 0.2, growthColor: MOSS },
  groveTrim: { label: '聖林線腳（可抓鉤）', color: 0xc9c1a8, surface: 'metal', grappleable: true, pattern: 'stationPanel', roughness: 0.92, metalness: 0.04, wear: 0.4, wearWidth: 0.07, wearColor: 0xd2cab0, grime: 0, growth: 0.5, growthColor: MOSS },
  groveDeck: { label: '聖林平台', color: 0xbfb8a2, surface: 'metal', pattern: 'gardenPaver', roughness: 0.88, metalness: 0.03, wear: 0.15, wearColor: 0xcec6ac, grime: 0, growth: 0.09, growthColor: MOSS },
  groveRail: { label: '溫室鋼肋（可抓鉤）', color: 0x6d7c70, surface: 'metal', grappleable: true, pattern: 'wornPlate', roughness: 0.86, metalness: 0.2, wear: 0.4, wearWidth: 0.05, wearColor: 0x9aa693, growth: 0.25, growthColor: MOSS },
  groveGrate: { label: '便橋木板', color: 0x8e7b60, surface: 'glass', pattern: 'deckPlate', roughness: 0.9, metalness: 0, wear: 0.3, wearColor: 0xb4a486, growth: 0.2, growthColor: MOSS },
  groveBark: { label: '樹皮', color: 0xa3957f, surface: 'concrete', pattern: 'reliefBark', roughness: 0.95, metalness: 0, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.05, growth: 0.3, growthColor: MOSS },
  groveLeaf: { label: '樹冠', color: 0xc4cab0, surface: 'concrete', pattern: 'leafMat', roughness: 0.95, metalness: 0, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, transmission: 0.45, castShadow: true },
  groveLeafLight: { label: '嫩葉樹冠', color: 0xf0eccc, surface: 'concrete', pattern: 'leafMat', roughness: 0.95, metalness: 0, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, transmission: 0.55 },
  groveBloom: { label: '花瓣', color: 0xbcaacb, surface: 'concrete', pattern: 'softSheet', roughness: 0.92, metalness: 0, wear: 0, grime: 0, edgeGrime: 0, transmission: 0.5 },
  groveMoss: { label: '苔堆', color: 0xd2d4ae, surface: 'concrete', pattern: 'leafMat', roughness: 1, metalness: 0, wear: 0, grime: 0, edgeGrime: 0, castShadow: false },
  groveSpring: { label: '彈射花苞的花心（互動色）', color: 0x63d4a5, emissiveRole: 'interact', surface: 'metal', kind: 'glow', emissiveIntensity: 3.1 },
  groveGlow: { label: '樹心與菌類的光', color: 0xb8ab84, surface: 'concrete', pattern: 'glowSheet', roughness: 0.9, metalness: 0, wear: 0, grime: 0, edgeGrime: 0, emissive: 0xf0d48c, emissiveIntensity: 0.8, castShadow: false },
  groveFall: { label: '落下的水', color: 0xbdbfb7, surface: 'concrete', pattern: 'waterVeil', cutout: true, falls: true, roughness: 0.42, metalness: 0, wetRoughness: 0.08, transmission: 0.6, emissive: 0xc8d2d0, emissiveIntensity: 0.08, castShadow: false },
  grovePool: { label: '靜止的水面', color: 0x46524e, surface: 'concrete', pattern: 'softSheet', roughness: 0.1, metalness: 0, wear: 0, grime: 0, edgeGrime: 0, castShadow: false },
  groveFoliage: { label: '葉片（圖集）', color: 0xe0e0dc, surface: 'concrete', pattern: 'foliageAtlas', cutout: true, roughness: 0.95, metalness: 0, transmission: 0.5, emissive: 0xe8d8f0, emissiveIntensity: 0.35, castShadow: false },
  ruinPlate: { label: '遺跡裝甲板', color: 0x7d8688, surface: 'metal', pattern: 'wallPanel', roughness: 0.8, metalness: 0.4, wear: 0.5, wearWidth: 0.05, wearColor: 0xa6a39a, grime: 0.2 },
  // 浮雕（邊長為環境貼圖的一半）。
  ruinBandSky: { label: '晶紋帶（持環者）', color: 0xcfc4b0, surface: 'concrete', pattern: 'reliefBandRing', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.05, castShadow: false },
  ruinBandCool: { label: '晶紋帶（沉眠者）', color: 0xa4b5bf, surface: 'concrete', pattern: 'reliefBandSleep', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.05, castShadow: false, frost: 0.35 },
  ruinBandForge: { label: '晶紋帶（鍛者）', color: 0x7d7770, surface: 'concrete', pattern: 'reliefBandSmith', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.05, castShadow: false },
  ruinBandGarden: { label: '晶紋帶（育者）', color: 0xc2b89a, surface: 'concrete', pattern: 'reliefBandGrow', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.05, castShadow: false },
  ruinLiveSky: { label: '發光晶紋（持環者）', color: 0xcfc4b0, surface: 'concrete', pattern: 'reliefBandRing', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.05, emissive: 0xfff3d0, emissiveRole: 'aegis', emissiveIntensity: 2.6, castShadow: false },
  ruinLiveCool: { label: '發光晶紋（沉眠者）', color: 0xa4b5bf, surface: 'concrete', pattern: 'reliefBandSleep', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.05, emissive: 0xfff3d0, emissiveRole: 'aegis', emissiveIntensity: 2.6, castShadow: false },
  ruinLiveForge: { label: '發光晶紋（鍛者）', color: 0x8f8072, surface: 'concrete', pattern: 'reliefBandSmith', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.05, emissive: 0xfff3d0, emissiveRole: 'aegis', emissiveIntensity: 2.6, castShadow: false },
  ruinLiveGarden: { label: '發光晶紋（育者）', color: 0xc2b89a, surface: 'concrete', pattern: 'reliefBandGrow', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.05, emissive: 0xfff3d0, emissiveRole: 'aegis', emissiveIntensity: 2.6, castShadow: false },
  ruinProcession: { label: '浮雕・隊伍', color: 0xc6bba7, surface: 'concrete', pattern: 'reliefProcession', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.08, castShadow: false },
  ruinOrbit: { label: '浮雕・星圖', color: 0xc6bca8, surface: 'concrete', pattern: 'reliefOrbit', roughness: 0.85, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.03, castShadow: false },
  ruinFrost: { label: '浮雕・霜紋', color: 0xa9bcc7, surface: 'concrete', pattern: 'reliefFrost', roughness: 0.75, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.07, castShadow: false, frost: 0.35 },
  ruinScale: { label: '浮雕・甲片', color: 0x6f6c69, surface: 'metal', pattern: 'reliefScale', roughness: 0.82, metalness: 0.35, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.08, castShadow: false },
  ruinRoot: { label: '浮雕・根脈', color: 0xb6ab8a, surface: 'concrete', pattern: 'reliefRoot', roughness: 0.95, metalness: 0.02, normalScale: 1, wear: 0, grime: 0, edgeGrime: 0, relief: 0.1, castShadow: false },
  citySkyLid: { label: '天頂（隱形）', color: 0x404850, surface: 'metal', roughness: 1, metalness: 0, emissive: 0x000000 },
} satisfies Record<string, LevelMaterialDef>;

/** M1-09 的發光條與標線：M7-13 起關卡都不再使用，只留給調參面板的亮度定標與測試。 */
export const GLOW_MATERIAL_IDS_LEGACY = ['glowCyan', 'glowMagenta', 'glowOrange', 'marker'] as const;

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

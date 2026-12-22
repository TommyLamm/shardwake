// 色調檔（M2-00，LookProfile）：純資料，描述一個場景的整體光線與色調。套用（fx/Look.ts 的 LookController）時只改
// uniform、數值與貼圖內容，不改著色器變體——燈光數量（半球光 + 1 盞方向光）、霧的種類（FogExp2）、色調映射模式
// （PostFX 的 toneMapping，全部色調檔共用）都固定，切換色調檔不會觸發新的著色器編譯。
//
// 內容：半球光與方向光、環境反射、天空（漸層、恆星光盤、氣態巨星、碎片帶、星點）、霧與遠景巨構、曝光與 Bloom、
// 全域發光倍率、全息看板、特效與回饋（深色外緣、速度線、抓鉤繩索、靶標命中色）、viewmodel 燈光倍率，
// 以及材質與程序圖樣的覆寫（依材質 id／圖樣 id，覆寫 MaterialDefs 的基準值）。
//
// - daylight「晴空」（預設）：MaterialDefs、Lighting、Sky、PostFX、HoloBoards 的預設值就是它；之後的錨點站（M4-02）
//   與生態區（M4-03、M5-04）以 `{ ...DAYLIGHT_LOOK, sky: { ...DAYLIGHT_LOOK.sky, … }, materials: { … } }` 調整。
// - night「夜間」：M1-09 的暗色霓虹參數，只在調參面板「視覺/色調檔」切換（對照用；之後的停電或夜間區域可以沿用），
//   不放進玩家設定。色調映射模式全部色調檔共用，所以夜間的最終畫面與 M1-09（AgX）不完全相同。
//
// 亮度定標規則（之後的槍模、元素特效、光柱、敵人、材質都要遵守；calibrationReport() 估算、#debug 定標監看實測）：
// - Bloom 只抓發光處：受光最亮的底色正對太陽時，HDR 緩衝中的亮度 ≤ Bloom 閾值的 70%（LIT_LIMIT）。
// - 發光（發光條、抓鉤點、槍口閃光、命中火花…）：顏色 × 強度的線性亮度 ≥ 閾值的 2 倍（GLOW_MIN）。
// - 用曝光把畫面整體拉亮（Bloom 比較的是曝光前的值），不靠加大燈光強度；需要時提高閾值，所有發光一起重新定標。
import type { PatternId } from '@/world/MaterialDefs';

/** 受光表面的亮度上限（× Bloom 閾值）。 */
export const LIT_LIMIT = 0.7;
/** 發光的亮度下限（× Bloom 閾值）。 */
export const GLOW_MIN = 2;

export interface LookLighting {
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  /** 方位（度，0 = 北 −Z，順時針）與仰角（度）；天空的恆星光盤在同一個方向。 */
  sunAzimuth: number;
  sunElevation: number;
}

export interface LookSky {
  zenith: number;
  horizon: number;
  /** 地平線以下（往深坑下看時的霧海）。 */
  ground: number;
  gradientPower: number;
  bandColor: number;
  bandStrength: number;
  bandSharpness: number;
  /** 天空整體亮度倍率（不含恆星光盤）：天空的 HDR 值要低於 Bloom 閾值，靠曝光拉亮。 */
  intensity: number;
  /** 星點（0 = 隱藏，不佔 draw call）。 */
  starBrightness: number;
  starSize: number;
  starTwinkle: number;
  fogColor: number;
  fogDensity: number;
  structureColor: number;
  structureHazeLow: number;
  structureHazeHigh: number;
  windowIntensity: number;
  /** 恆星光盤：角半徑（度）、亮度（HDR，> 閾值會泛光）、周圍光暈強度與集中度。 */
  sunDiscSize: number;
  sunDiscIntensity: number;
  sunGlow: number;
  sunGlowPower: number;
  /** 氣態巨星：方位、仰角、角半徑（度）、兩種條紋色、可見度（0 = 不畫）、條紋數、大氣霧化（0–1）。 */
  planetAzimuth: number;
  planetElevation: number;
  planetRadius: number;
  planetColorA: number;
  planetColorB: number;
  planetStrength: number;
  planetBands: number;
  planetHaze: number;
  /** 碎片帶（碎晶航跡）：顏色、強度（0 = 不畫）、對地平線的傾角、升交點方位、寬度（度）、碎片閃點比例。 */
  beltColor: number;
  beltStrength: number;
  beltTilt: number;
  beltAzimuth: number;
  beltWidth: number;
  beltSparkle: number;
}

export interface LookPost {
  /** 曝光（色調映射前的倍率；玩家的「畫面亮度」再乘 2^EV）。 */
  exposure: number;
  bloomIntensity: number;
  /** Bloom 亮度閾值（線性 HDR、曝光前）。 */
  bloomThreshold: number;
  bloomSmoothing: number;
  bloomRadius: number;
  vignetteOffset: number;
  vignetteDarkness: number;
}

export interface LookHolo {
  /** 文字與邊框的發光強度（再乘全域發光倍率）。 */
  intensity: number;
  /** 深色底板的不透明度。 */
  backgroundAlpha: number;
  scanAmount: number;
}

export interface LookFx {
  /** 特效的深色外緣（0 = 無，夜間）：曳光、火花、電漿球、爆炸的煙與外緣，在亮背景上也看得出輪廓。 */
  rim: number;
  rimColor: number;
  /** 速度線：亮色線條、深色邊的強度與顏色、最大不透明度。 */
  speedLineColor: number;
  speedLineEdge: number;
  speedLineEdgeColor: number;
  speedLineOpacity: number;
  /** 抓鉤繩索與鉤爪顏色。 */
  ropeColor: number;
  /** 靶標命中閃光的顏色（emissive）。 */
  hitFlashColor: number;
}

export interface LookViewmodel {
  /** viewmodel 場景的半球光與方向光 = 世界燈光 × 倍率。 */
  hemiScale: number;
  sunScale: number;
}

/** 材質外觀覆寫（依材質 id）。不能新增或移除發光（emissive 是否存在決定著色器變體），要關掉發光就把強度設為 0。 */
export interface MaterialLook {
  color?: number;
  emissive?: number;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  envIntensity?: number;
}

export interface LookProfile {
  id: string;
  label: string;
  lighting: LookLighting;
  /** 環境反射強度（scene.environmentIntensity）。 */
  environment: { intensity: number };
  sky: LookSky;
  post: LookPost;
  /** 全域發光倍率：發光材質、表面發光線、全息看板、巨構窗格（定標監看可設為 0）。 */
  glowScale: number;
  holo: LookHolo;
  fx: LookFx;
  viewmodel: LookViewmodel;
  /** 材質覆寫（依 LEVEL_MATERIALS 的 id；沒有列出的用材質表的基準值）。 */
  materials: Readonly<Record<string, MaterialLook>>;
  /** 程序圖樣覆寫（依 PATTERNS 的 id，只能覆寫既有的數字欄位）。改了會重新生成貼圖內容，不改著色器。 */
  patterns: Readonly<Partial<Record<PatternId, Readonly<Record<string, number>>>>>;
}

// ── 晴空（預設）────────────────────────────────────────

export const DAYLIGHT_LOOK: LookProfile = {
  id: 'daylight',
  label: '晴空',
  lighting: {
    hemiSky: 0xbcd6f2,
    hemiGround: 0x8c8a84,
    hemiIntensity: 1.1,
    sunColor: 0xfff3e2,
    sunIntensity: 1.7,
    sunAzimuth: 215,
    sunElevation: 52,
  },
  environment: { intensity: 0.12 },
  sky: {
    zenith: 0x3f86d8,
    horizon: 0xe4eef8,
    ground: 0xd2dde8,
    gradientPower: 0.5,
    bandColor: 0xffffff,
    bandStrength: 0.18,
    bandSharpness: 12,
    intensity: 0.66,
    starBrightness: 0,
    starSize: 2.2,
    starTwinkle: 0.35,
    fogColor: 0xc4d3e3,
    fogDensity: 0.0026,
    structureColor: 0x8d99a8,
    structureHazeLow: 0.6,
    structureHazeHigh: 0.22,
    windowIntensity: 0.25,
    sunDiscSize: 1.4,
    sunDiscIntensity: 7,
    sunGlow: 0.35,
    sunGlowPower: 10,
    planetAzimuth: 35,
    planetElevation: 24,
    planetRadius: 9.5,
    planetColorA: 0xf6dcb4,
    planetColorB: 0xc47848,
    planetStrength: 0.9,
    planetBands: 11,
    planetHaze: 0.22,
    beltColor: 0xffffff,
    beltStrength: 0.4,
    beltTilt: 21,
    beltAzimuth: 110,
    beltWidth: 2.6,
    beltSparkle: 0.55,
  },
  post: {
    exposure: 2,
    bloomIntensity: 0.8,
    bloomThreshold: 0.8,
    bloomSmoothing: 0.1,
    bloomRadius: 0.6,
    vignetteOffset: 0.38,
    vignetteDarkness: 0.32,
  },
  glowScale: 1,
  holo: { intensity: 2.4, backgroundAlpha: 0.86, scanAmount: 0.12 },
  fx: {
    rim: 0.6,
    rimColor: 0x0d131b,
    speedLineColor: 0xf4fbff,
    speedLineEdge: 0.7,
    speedLineEdgeColor: 0x16202b,
    speedLineOpacity: 0.45,
    ropeColor: 0x0f88b0,
    hitFlashColor: 0xffc83a,
  },
  viewmodel: { hemiScale: 1, sunScale: 0.8 },
  materials: {},
  patterns: {},
};

// ── 夜間（M1-09 的參數）────────────────────────────────

/** M1-09 材質表的外觀數值（沒有寫明的粗糙度 0.7、金屬度 0.4 也列出，才能從晴空切回）。 */
const NIGHT_MATERIALS: Record<string, MaterialLook> = {
  // 錨點站（M4-02）的白色面板在夜間換成 M1-09 風格的深色（夜間只是對照用的色調檔）。
  hubFloor: { color: 0x4a5464, emissive: 0x39e6ff, emissiveIntensity: 0.8, roughness: 0.7, metalness: 0.4 },
  hubDeck: { color: 0x465062, emissive: 0x39e6ff, emissiveIntensity: 0.8, roughness: 0.6, metalness: 0.4 },
  hubWall: { color: 0x3a4456, emissive: 0x39e6ff, emissiveIntensity: 1.2, roughness: 0.7, metalness: 0.6 },
  hubTrim: { color: 0x2e3542, emissive: 0x39e6ff, emissiveIntensity: 1.2, roughness: 0.6, metalness: 0.6 },
  hubCeiling: { color: 0x323a48, emissive: 0x39e6ff, emissiveIntensity: 1, roughness: 0.7, metalness: 0.4 },
  floor: { color: 0x4a5464, emissive: 0x39e6ff, emissiveIntensity: 0.8, roughness: 0.7, metalness: 0.4 },
  wall: { color: 0x3a4456, emissive: 0x39e6ff, emissiveIntensity: 1.2, roughness: 0.7, metalness: 0.6 },
  spawn: { color: 0x3c5a66, emissive: 0x39e6ff, emissiveIntensity: 1.2, roughness: 0.7, metalness: 0.5 },
  range: { color: 0x5e5246, emissive: 0xff8a20, emissiveIntensity: 1.2, roughness: 0.7, metalness: 0.2 },
  marker: { color: 0xff8a20, emissiveIntensity: 3.5 },
  wallrun: { color: 0x404a86, emissive: 0xff3df0, emissiveIntensity: 1.6, roughness: 0.7, metalness: 0.55 },
  pit: { color: 0x1c2029, roughness: 0.7, metalness: 0.5 },
  slide: { color: 0x36584e, emissive: 0x39e6ff, emissiveIntensity: 1.4, roughness: 0.45, metalness: 0.5 },
  climb: { color: 0x5e5838, emissive: 0xff8a20, emissiveIntensity: 1.2, roughness: 0.7, metalness: 0.25 },
  platform: { color: 0x52406e, emissive: 0xff3df0, emissiveIntensity: 1.4, roughness: 0.7, metalness: 0.55 },
  tower: { color: 0x34507a, emissive: 0x39e6ff, emissiveIntensity: 1.6, roughness: 0.7, metalness: 0.6 },
  grapple: { color: 0x39e6ff, emissiveIntensity: 4 },
  arena: { color: 0x5a3a44, emissive: 0xff8a20, emissiveIntensity: 1.1, roughness: 0.7, metalness: 0.3 },
  cover: { color: 0x464c58, emissive: 0xff8a20, emissiveIntensity: 1.4, roughness: 0.7, metalness: 0.6 },
  grate: { color: 0x4a525c, roughness: 0.7, metalness: 0.6 },
  glass: { color: 0x9ad8ff, roughness: 0.05, metalness: 0.1, envIntensity: 1.5 },
  hazard: { color: 0xffffff, emissive: 0xff7a1a, emissiveIntensity: 1.6, roughness: 0.7, metalness: 0.3 },
  glowCyan: { color: 0x39e6ff, emissiveIntensity: 3.2 },
  glowMagenta: { color: 0xff3df0, emissiveIntensity: 3.2 },
  glowOrange: { color: 0xff8a20, emissiveIntensity: 3.2 },
};

export const NIGHT_LOOK: LookProfile = {
  id: 'night',
  label: '夜間',
  lighting: {
    hemiSky: 0x8a96d8,
    hemiGround: 0x22183a,
    hemiIntensity: 1.1,
    sunColor: 0xdce6ff,
    sunIntensity: 2.4,
    sunAzimuth: 215,
    sunElevation: 52,
  },
  environment: { intensity: 0.35 },
  sky: {
    zenith: 0x050a1e,
    horizon: 0x3a1f5c,
    ground: 0x07060f,
    gradientPower: 0.55,
    bandColor: 0x8a3a9a,
    bandStrength: 0.35,
    bandSharpness: 14,
    intensity: 1,
    starBrightness: 1.2,
    starSize: 2.2,
    starTwinkle: 0.35,
    fogColor: 0x1a1430,
    fogDensity: 0.0042,
    structureColor: 0x0a0c1c,
    structureHazeLow: 0.55,
    structureHazeHigh: 0.12,
    windowIntensity: 3,
    sunDiscSize: 1.4,
    sunDiscIntensity: 0,
    sunGlow: 0,
    sunGlowPower: 10,
    planetAzimuth: 35,
    planetElevation: 26,
    planetRadius: 13,
    planetColorA: 0xf0d6b0,
    planetColorB: 0xb98a62,
    planetStrength: 0,
    planetBands: 11,
    planetHaze: 0.4,
    beltColor: 0xffffff,
    beltStrength: 0,
    beltTilt: 21,
    beltAzimuth: 110,
    beltWidth: 2.6,
    beltSparkle: 0.55,
  },
  post: {
    exposure: 1,
    bloomIntensity: 1.1,
    bloomThreshold: 0.8,
    bloomSmoothing: 0.12,
    bloomRadius: 0.7,
    vignetteOffset: 0.32,
    vignetteDarkness: 0.55,
  },
  glowScale: 1,
  holo: { intensity: 2.4, backgroundAlpha: 0.55, scanAmount: 0.22 },
  fx: {
    rim: 0,
    rimColor: 0x0d131b,
    speedLineColor: 0xc8f6ff,
    speedLineEdge: 0,
    speedLineEdgeColor: 0x16202b,
    speedLineOpacity: 0.35,
    ropeColor: 0x66f0ff,
    hitFlashColor: 0xffffff,
  },
  viewmodel: { hemiScale: 1, sunScale: 0.8 },
  materials: NIGHT_MATERIALS,
  patterns: {
    floorPanel: { base: 0.55, variation: 0.05, seamWidth: 0.035, gridLevel: 0.09, gridWidth: 0.02, glowAlbedo: 1, seamDark: 0.55 },
    wallPanel: { base: 0.55, variation: 0.07, seamWidth: 0.035, gridLevel: 0.09, gridWidth: 0.02, glowAlbedo: 1, seamDark: 0.55 },
    towerPanel: { base: 0.55, variation: 0.08, seamWidth: 0.035, gridLevel: 0.09, gridWidth: 0.02, glowAlbedo: 1, seamDark: 0.55 },
    coverPanel: { base: 0.5, variation: 0.08, seamWidth: 0.035, gridLevel: 0.09, gridWidth: 0.02, glowAlbedo: 1, seamDark: 0.55 },
    hexPlate: { base: 0.5, lineLevel: 0.2, fillLevel: 0.08 },
    stationPanel: { base: 0.55, variation: 0.06, seamWidth: 0.035, glowAlbedo: 1, seamDark: 0.55 },
    // 晴空市區（M4-03）的白色帷幕牆在夜間換成深色窗間牆（與錨點站相同的處理）。
    cityFacade: { base: 0.55, spandrel: 0.4 },
    // 冷卻核心（M5-04a）的白色隔熱牆與結霜面，同樣的處理。
    frostPanel: { base: 0.6 },
    iceSheet: { base: 0.6 },
    // 熔爐工區（M5-04b）的白色機台板。
    forgePanel: { base: 0.6 },
    // 穹頂花園（M5-04c）的暖白牆板。
    gardenPanel: { base: 0.6 },
  },
};

// ── 錨點站（M4-02）────────────────────────────────────
// 以晴空為基礎：站內是白色面板，太陽稍低、半球光提高（太陽 + 天光的總量不變，受光上限不變），讓兩翼與天花板下不會
// 落入硬陰影（柔和的頂光）。天空：氣態巨星移到正北方（觀景窗正前方）低空、放大；碎晶航跡斜切過觀景窗；霧變淡，
// 窗外的停泊臂與遠處碎晶看得清楚。材質與圖樣不覆寫（切換不重新生成貼圖）。
export const STATION_LOOK: LookProfile = {
  ...DAYLIGHT_LOOK,
  id: 'station',
  label: '錨點站',
  lighting: {
    ...DAYLIGHT_LOOK.lighting,
    hemiSky: 0xd4e2f2,
    hemiGround: 0xa4a6a8,
    hemiIntensity: 1.5,
    sunIntensity: 1.2,
    sunAzimuth: 200,
    sunElevation: 70,
  },
  environment: { intensity: 0.14 },
  sky: {
    ...DAYLIGHT_LOOK.sky,
    zenith: 0x2f6fc4,
    horizon: 0xdce8f6,
    fogColor: 0xc8d6e6,
    fogDensity: 0.0017,
    structureHazeLow: 0.5,
    structureHazeHigh: 0.16,
    planetAzimuth: 4,
    planetElevation: 15,
    planetRadius: 19,
    planetStrength: 0.95,
    planetBands: 14,
    planetHaze: 0.18,
    beltStrength: 0.55,
    beltTilt: 17,
    beltAzimuth: 300,
    beltWidth: 3.2,
    beltSparkle: 0.7,
  },
  post: { ...DAYLIGHT_LOOK.post, vignetteDarkness: 0.28 },
  materials: {},
  patterns: {},
};

// ── 晴空市區（M4-03）──────────────────────────────────
// 以晴空為基礎：崩落的城市區塊在日光下——天空更藍、地平線更白，淺霧（比晴空略濃、偏冷），遠景高樓融入霧色；
// 氣態巨星在東北方中空、較大，碎晶航跡斜切過天頂。太陽稍高（街谷裡的陰影較短），半球光略強（白牆的背光面不會太暗）；
// 太陽 + 天光總量與晴空相近（受光上限不變，M2-00 定標）。材質與圖樣不覆寫（切換不重新生成貼圖）。
export const SKY_CITY_LOOK: LookProfile = {
  ...DAYLIGHT_LOOK,
  id: 'skyCity',
  label: '晴空市區',
  lighting: {
    ...DAYLIGHT_LOOK.lighting,
    hemiSky: 0xc4dcf4,
    hemiGround: 0x9a9890,
    hemiIntensity: 1.25,
    sunIntensity: 1.55,
    sunAzimuth: 225,
    sunElevation: 58,
  },
  environment: { intensity: 0.13 },
  sky: {
    ...DAYLIGHT_LOOK.sky,
    zenith: 0x3a82da,
    horizon: 0xe8f0f8,
    ground: 0xd8e2ec,
    gradientPower: 0.46,
    fogColor: 0xcfdbe8,
    fogDensity: 0.0034,
    structureColor: 0x9aa6b4,
    structureHazeLow: 0.66,
    structureHazeHigh: 0.28,
    windowIntensity: 0.2,
    planetAzimuth: 48,
    planetElevation: 27,
    planetRadius: 14,
    planetStrength: 0.92,
    planetBands: 12,
    planetHaze: 0.24,
    beltStrength: 0.48,
    beltTilt: 34,
    beltAzimuth: 140,
    beltWidth: 2.8,
    beltSparkle: 0.6,
  },
  post: { ...DAYLIGHT_LOOK.post, vignetteDarkness: 0.3 },
  materials: {},
  patterns: {},
};

export const LOOK_PROFILES: Readonly<Record<string, LookProfile>> = {
  daylight: DAYLIGHT_LOOK,
  night: NIGHT_LOOK,
  station: STATION_LOOK,
  skyCity: SKY_CITY_LOOK,
};

export type LookProfileId = keyof typeof LOOK_PROFILES;

// ── 驗證 ───────────────────────────────────────────────

/** 驗證時需要的材質表與圖樣表資訊（避免依賴 Three.js）。 */
export interface LookValidationContext {
  materials: Readonly<Record<string, { kind?: string; emissive?: number; pattern?: string }>>;
  patterns: Readonly<Record<string, object>>;
}

const isColor = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffff;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 數值欄位的合法範圍（驗證與調參面板共用的下限／上限）。 */
export const LOOK_RANGES = {
  lighting: {
    hemiIntensity: [0, 5],
    sunIntensity: [0, 8],
    sunAzimuth: [0, 360],
    sunElevation: [5, 90],
  },
  sky: {
    gradientPower: [0.1, 3],
    bandStrength: [0, 2],
    bandSharpness: [1, 60],
    intensity: [0, 2],
    starBrightness: [0, 5],
    starSize: [0.5, 8],
    starTwinkle: [0, 1],
    fogDensity: [0, 0.02],
    structureHazeLow: [0, 1],
    structureHazeHigh: [0, 1],
    windowIntensity: [0, 10],
    sunDiscSize: [0.1, 10],
    sunDiscIntensity: [0, 50],
    sunGlow: [0, 2],
    sunGlowPower: [1, 200],
    planetAzimuth: [0, 360],
    planetElevation: [-10, 90],
    planetRadius: [1, 45],
    planetStrength: [0, 1],
    planetBands: [0, 40],
    planetHaze: [0, 1],
    beltStrength: [0, 2],
    beltTilt: [0, 90],
    beltAzimuth: [0, 360],
    beltWidth: [0.1, 20],
    beltSparkle: [0, 1],
  },
  post: {
    exposure: [0.1, 4],
    bloomIntensity: [0, 5],
    bloomThreshold: [0.1, 3],
    bloomSmoothing: [0, 1],
    bloomRadius: [0, 1],
    vignetteOffset: [0, 1],
    vignetteDarkness: [0, 1],
  },
  holo: { intensity: [0, 8], backgroundAlpha: [0, 1], scanAmount: [0, 1] },
  fx: { rim: [0, 1], speedLineEdge: [0, 1], speedLineOpacity: [0, 1] },
  viewmodel: { hemiScale: [0, 3], sunScale: [0, 3] },
  glowScale: [0, 4],
  environment: [0, 3],
} as const;

/** 檢查色調檔：欄位完整、數值在範圍內、材質與圖樣 id 存在、覆寫沒有新增發光。回傳問題清單（空 = 合法）。 */
export function validateLookProfile(p: LookProfile, ctx?: LookValidationContext): string[] {
  const errors: string[] = [];
  const checkSection = (name: string, section: object, template: object, ranges: Record<string, readonly [number, number]>): void => {
    const rec = section as Record<string, unknown>;
    for (const key of Object.keys(template)) {
      const v = rec[key];
      const t = (template as Record<string, unknown>)[key];
      if (v === undefined) {
        errors.push(`${name}.${key} 缺少`);
        continue;
      }
      if (typeof t !== typeof v) errors.push(`${name}.${key} 型別錯誤`);
      const range = ranges[key];
      if (range) {
        if (!isNum(v) || v < range[0] || v > range[1]) errors.push(`${name}.${key} = ${String(v)} 超出 ${range[0]}–${range[1]}`);
      } else if (/color|Color|^zenith$|^horizon$|^ground$|^hemi(Sky|Ground)$/.test(key) && !isColor(v)) {
        errors.push(`${name}.${key} 不是合法顏色`);
      }
    }
  };
  const T = DAYLIGHT_LOOK;
  checkSection('lighting', p.lighting, T.lighting, LOOK_RANGES.lighting);
  checkSection('sky', p.sky, T.sky, LOOK_RANGES.sky);
  checkSection('post', p.post, T.post, LOOK_RANGES.post);
  checkSection('holo', p.holo, T.holo, LOOK_RANGES.holo);
  checkSection('fx', p.fx, T.fx, LOOK_RANGES.fx);
  checkSection('viewmodel', p.viewmodel, T.viewmodel, LOOK_RANGES.viewmodel);
  const [g0, g1] = LOOK_RANGES.glowScale;
  if (!isNum(p.glowScale) || p.glowScale < g0 || p.glowScale > g1) errors.push(`glowScale = ${String(p.glowScale)} 超出 ${g0}–${g1}`);
  const [e0, e1] = LOOK_RANGES.environment;
  if (!isNum(p.environment?.intensity) || p.environment.intensity < e0 || p.environment.intensity > e1) errors.push('environment.intensity 超出範圍');
  if (!p.id || !p.label) errors.push('缺少 id 或 label');
  if (ctx) {
    for (const [id, look] of Object.entries(p.materials)) {
      const base = ctx.materials[id];
      if (!base) {
        errors.push(`materials.${id} 不在材質表`);
        continue;
      }
      if (look.emissive !== undefined && base.emissive === undefined && (base.kind ?? 'standard') === 'standard') {
        errors.push(`materials.${id} 新增了發光（會改變著色器變體）`);
      }
      for (const [k, v] of Object.entries(look)) {
        if (k === 'color' || k === 'emissive') {
          if (!isColor(v)) errors.push(`materials.${id}.${k} 不是合法顏色`);
        } else if (!isNum(v) || v < 0 || ((k === 'roughness' || k === 'metalness') && v > 1)) {
          errors.push(`materials.${id}.${k} = ${String(v)} 不合法`);
        }
      }
    }
    for (const [id, over] of Object.entries(p.patterns)) {
      const base = ctx.patterns[id] as Record<string, unknown> | undefined;
      if (!base) {
        errors.push(`patterns.${id} 不在圖樣表`);
        continue;
      }
      for (const [k, v] of Object.entries(over ?? {})) {
        if (typeof base[k] !== 'number') errors.push(`patterns.${id}.${k} 不是圖樣的數字欄位`);
        else if (!isNum(v)) errors.push(`patterns.${id}.${k} 不是數字`);
      }
    }
  }
  return errors;
}

// ── 亮度定標估算（純函式）─────────────────────────────

/** sRGB 8 位元 → 線性（0–1）。 */
export function srgbToLinear(c: number): number {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

/** sRGB hex → 線性 RGB。 */
export function hexToLinear(hex: number): [number, number, number] {
  return [srgbToLinear((hex >> 16) & 255), srgbToLinear((hex >> 8) & 255), srgbToLinear(hex & 255)];
}

/** 線性亮度（Rec. 709，與 three／postprocessing 的 luminance() 相同係數）。 */
export function luminance(rgb: readonly [number, number, number]): number {
  return 0.2126729 * rgb[0] + 0.7151522 * rgb[1] + 0.072175 * rgb[2];
}

/** 發光材質（MeshBasicMaterial：顏色 × 強度）的線性亮度。 */
export function glowLuminance(color: number, intensity: number, glowScale = 1): number {
  return luminance(hexToLinear(color)) * intensity * glowScale;
}

/** 新發光的目標亮度（Bloom 閾值 0.8 × 2 再留 10% 餘量；M2-02 起的元素特效、防禦層與槍模共用）。 */
export const GLOW_TARGET = 1.76;

/** 讓 color × 強度的亮度至少達到 target 的強度（至少 base）。 */
export function calibratedGlow(color: number, base = 0, target = GLOW_TARGET): number {
  const l = luminance(hexToLinear(color));
  return Math.max(base, l > 1e-4 ? target / l : base);
}

/**
 * 受光表面正對太陽時的 HDR 亮度估算（Lambert 漫射 + 半球光 + 環境反射，忽略鏡面高光）：
 * albedo × ((1 − metal) × (太陽 + 半球天光) / π + 環境 × envRadiance)。
 * albedoLevel 是程序圖樣的最亮底色（sRGB 0–1，乘在材質底色上）；envRadiance 是環境貼圖的平均輻射亮度（RoomEnvironment 約 1）。
 */
export function estimateLitLuminance(
  profile: Pick<LookProfile, 'lighting' | 'environment'>,
  look: Readonly<MaterialLook>,
  albedoLevel = 1,
  envRadiance = 1,
): number {
  const L = profile.lighting;
  const albedo = luminance(hexToLinear(look.color ?? 0xffffff)) * srgbToLinear(Math.round(Math.min(1, Math.max(0, albedoLevel)) * 255));
  const sun = luminance(hexToLinear(L.sunColor)) * L.sunIntensity;
  const sky = luminance(hexToLinear(L.hemiSky)) * L.hemiIntensity;
  const metal = look.metalness ?? 0.4;
  const env = profile.environment.intensity * (look.envIntensity ?? 1) * envRadiance;
  return albedo * ((1 - metal) * (sun + sky) / Math.PI + env);
}

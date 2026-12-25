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

/**
 * 方位角的約定（M7-08）：色調檔裡的 sunAzimuth、planetAzimuth、beltAzimuth、crackAzimuth 都假設遠景主角在正北（0 度）。
 * 套用時 LookController 加上目前關卡的主角方位（LevelData.vista.heading），所以太陽、巨星、碎晶環與神像永遠是同一組構圖。
 * 太陽放在主角的側後方：|sunAzimuth| 要在 30–70 度（即 30–70 或 290–330）。
 */
export const HEADING_KEYS = { lighting: ['sunAzimuth'], sky: ['planetAzimuth', 'beltAzimuth', 'crackAzimuth'] } as const;

/** 方位加上主角方位（0–360）。 */
export const turnAzimuth = (deg: number, heading: number): number => (((deg + heading) % 360) + 360) % 360;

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
  /** 雲（M6-03）：覆蓋率（0 = 不畫）、邊緣柔和、尺度、飄動速度、受光色與背光色。 */
  cloudCover: number;
  cloudSoftness: number;
  cloudScale: number;
  cloudSpeed: number;
  cloudColor: number;
  cloudShade: number;
  /** 巨星（M7-08）：相位（往正面補多少光，越大越接近滿月）、風暴眼、大氣邊光、日冕（日蝕才開）。 */
  planetPhase: number;
  planetStorm: number;
  planetRim: number;
  planetCorona: number;
  /** 碎晶環靠近主角那一側的缺口（半寬，度）、近處翻滾的碎晶數量倍率（0 = 不畫）。 */
  beltGap: number;
  beltShards: number;
  /** 高空捲雲（高以上才畫）與平台下方的雲海（0 = 不畫）。 */
  cirrusCover: number;
  seaCover: number;
  seaColor: number;
  seaShadeColor: number;
  /** 天頂的裂紋：全遊戲同一個，各區只換方位、仰角與轉角（度）；強度 0 = 被雲遮住。 */
  crackStrength: number;
  crackAzimuth: number;
  crackElevation: number;
  crackRoll: number;
  /** 極光（只在夜間天候與冷卻核心）。 */
  auroraStrength: number;
  auroraColorA: number;
  auroraColorB: number;
}

/** 大氣（M7-03）：高度霧（中以上）、光束與雲影。高度是世界座標（m），距離與霧量的可讀性限制見 validateLookProfile。 */
export interface LookAtmosphere {
  /** 霧底（以下濃度固定）與霧頂（只剩約 5%）。 */
  fogBase: number;
  fogTop: number;
  /** 霧底的濃度（1 / m）；0 = 沒有高度霧。 */
  fogDensity: number;
  /** 離相機多遠才開始有霧（m）。 */
  fogStart: number;
  /** 散射色與亮度倍率（線性 HDR）；朝向太陽時加上太陽色 × sunBoost。 */
  scatterColor: number;
  scatterLevel: number;
  sunBoost: number;
  /** 光束強度（高：開口的光束面片；極致：光線步進）。 */
  beamStrength: number;
  /** 極致的光線步進占多少（0–1；開口的面片不受影響）。開闊的場景整片空氣都受光，步進太強會像起霧，看不出一束一束。 */
  marchStrength: number;
  /** 雲影：太陽光最多減弱多少（0 = 沒有）。 */
  cloudShadow: number;
  /** 氣氛粒子（M7-08，0 = 沒有）：緩緩飄落的餘燼、隨風流動的花粉。 */
  emberAmount: number;
  pollenAmount: number;
  /** 日蝕時星盤的影子掃過地面：太陽光最多再減弱多少（和雲影同一段著色器，中以上才有）。 */
  ringShadow: number;
  /** 葉影（M7-12）：樹冠下與牆邊的太陽光最多減弱多少；和雲影同一次取樣，中以上才有。 */
  leafShadow: number;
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
  /** 調色（M6-03，色調映射之後）：對比（1 = 不變）、飽和度（1 = 不變）、暗部與亮部的色偏（中灰 = 不變）與混合量。 */
  gradeContrast: number;
  gradeSaturation: number;
  gradeShadow: number;
  gradeHighlight: number;
  gradeAmount: number;
  /** 分離調色的分界（M7-03）：0.5 = 中間調各半；越大越多畫面算暗部。各區的色彩腳本用它決定冷暖的比例。 */
  gradeBalance: number;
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
  atmosphere: LookAtmosphere;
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
  // M6-03：暖色斜陽 + 偏藍的天光，亮暗分明；陰影裡仍讀得到輪廓。
  lighting: {
    hemiSky: 0xaec6e6,
    hemiGround: 0x8e8478,
    hemiIntensity: 1.3,
    sunColor: 0xffe8c8,
    sunIntensity: 2.5,
    sunAzimuth: 305,
    sunElevation: 42,
  },
  environment: { intensity: 0.16 },
  sky: {
    zenith: 0x2f66a8,
    horizon: 0xe9dcc8,
    ground: 0xc9bca8,
    gradientPower: 0.48,
    bandColor: 0xffe6c0,
    bandStrength: 0.16,
    bandSharpness: 9,
    intensity: 0.6,
    starBrightness: 0,
    starSize: 2.2,
    starTwinkle: 0.35,
    fogColor: 0xb9b8b4,
    fogDensity: 0.0032,
    structureColor: 0x7e8792,
    structureHazeLow: 0.66,
    structureHazeHigh: 0.26,
    windowIntensity: 0.2,
    sunDiscSize: 1.4,
    sunDiscIntensity: 7,
    sunGlow: 0.45,
    sunGlowPower: 9,
    planetAzimuth: 16,
    planetElevation: 17,
    planetRadius: 22,
    planetColorA: 0xe9d2ae,
    planetColorB: 0xa96a4a,
    planetStrength: 0.88,
    planetBands: 11,
    planetHaze: 0.26,
    beltColor: 0xfff2dc,
    beltStrength: 0.3,
    beltTilt: 38,
    beltAzimuth: 78,
    beltWidth: 2.6,
    beltSparkle: 0.35,
    cloudCover: 0.5,
    cloudSoftness: 0.34,
    cloudScale: 1.1,
    cloudSpeed: 0.006,
    cloudColor: 0xfff0d8,
    cloudShade: 0x8793a8,
    planetPhase: 0.85,
    planetStorm: 0.8,
    planetRim: 0.7,
    planetCorona: 0,
    beltGap: 17,
    beltShards: 1,
    cirrusCover: 0.6,
    seaCover: 0.94,
    seaColor: 0xf6ead6,
    seaShadeColor: 0x98a3b4,
    crackStrength: 0.8,
    crackAzimuth: 330,
    crackElevation: 66,
    crackRoll: 0,
    auroraStrength: 0,
    auroraColorA: 0x58e0b0,
    auroraColorB: 0x8a6ae0,
  },
  atmosphere: {
    fogBase: 0,
    fogTop: 16,
    fogDensity: 0.0048,
    fogStart: 24,
    scatterColor: 0xc3cbd4,
    scatterLevel: 0.5,
    sunBoost: 0.12,
    // 訓練場四面開闊，沒有遮擋來分出光束，太強只會泛白。
    beamStrength: 0.45,
    marchStrength: 1,
    cloudShadow: 0.15,
    emberAmount: 0,
    pollenAmount: 0,
    ringShadow: 0,
    leafShadow: 0,
  },
  post: {
    exposure: 2,
    bloomIntensity: 0.6,
    bloomThreshold: 0.8,
    bloomSmoothing: 0.1,
    bloomRadius: 0.7,
    vignetteOffset: 0.34,
    vignetteDarkness: 0.42,
    gradeContrast: 1.08,
    gradeSaturation: 1.06,
    gradeShadow: 0x767f88,
    gradeHighlight: 0x85807a,
    gradeAmount: 0.5,
    gradeBalance: 0.5,
  },
  glowScale: 1,
  // 看板（M6-03）：刻在深色金屬牌上的字，幾乎不泛光、沒有掃描線。
  holo: { intensity: 1.15, backgroundAlpha: 0.94, scanAmount: 0 },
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
  viewmodel: { hemiScale: 0.95, sunScale: 0.6 },
  materials: {},
  patterns: {},
};

// ── 夜間（M1-09 的參數）────────────────────────────────

/** M1-09 材質表的外觀數值（沒有寫明的粗糙度 0.7、金屬度 0.4 也列出，才能從晴空切回）。 */
const NIGHT_MATERIALS: Record<string, MaterialLook> = {
  // 錨點站（M4-02）的白色面板在夜間換成 M1-09 風格的深色（夜間只是對照用的色調檔）。
  hubFloor: { color: 0x4a5464, roughness: 0.7, metalness: 0.4 },
  hubDeck: { color: 0x465062, roughness: 0.6, metalness: 0.4 },
  hubWall: { color: 0x3a4456, roughness: 0.7, metalness: 0.6 },
  hubTrim: { color: 0x2e3542, roughness: 0.6, metalness: 0.6 },
  hubCeiling: { color: 0x323a48, roughness: 0.7, metalness: 0.4 },
  floor: { color: 0x4a5464, roughness: 0.7, metalness: 0.4 },
  wall: { color: 0x3a4456, roughness: 0.7, metalness: 0.6 },
  spawn: { color: 0x3c5a66, roughness: 0.7, metalness: 0.5 },
  range: { color: 0x5e5246, roughness: 0.7, metalness: 0.2 },
  marker: { color: 0xff8a20, emissiveIntensity: 3.5 },
  wallrun: { color: 0x404a86, roughness: 0.7, metalness: 0.55 },
  pit: { color: 0x1c2029, roughness: 0.7, metalness: 0.5 },
  slide: { color: 0x36584e, roughness: 0.45, metalness: 0.5 },
  climb: { color: 0x5e5838, roughness: 0.7, metalness: 0.25 },
  platform: { color: 0x52406e, roughness: 0.7, metalness: 0.55 },
  tower: { color: 0x34507a, roughness: 0.7, metalness: 0.6 },
  grapple: { color: 0x39e6ff, emissiveIntensity: 4 },
  arena: { color: 0x5a3a44, roughness: 0.7, metalness: 0.3 },
  cover: { color: 0x464c58, roughness: 0.7, metalness: 0.6 },
  grate: { color: 0x4a525c, roughness: 0.7, metalness: 0.6 },
  glass: { color: 0x9ad8ff, roughness: 0.05, metalness: 0.1, envIntensity: 1.5 },
  hazard: { color: 0xffffff, roughness: 0.7, metalness: 0.3 },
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
    cloudCover: 0.4,
    cloudSoftness: 0.4,
    cloudScale: 1.1,
    cloudSpeed: 0.006,
    cloudColor: 0x4a3a6a,
    cloudShade: 0x120f24,
    planetPhase: 0.6,
    planetStorm: 0.6,
    planetRim: 0.8,
    planetCorona: 0,
    beltGap: 17,
    beltShards: 0,
    cirrusCover: 0,
    seaCover: 0.5,
    seaColor: 0x3a2f5c,
    seaShadeColor: 0x0d0b1c,
    crackStrength: 0.8,
    crackAzimuth: 330,
    crackElevation: 66,
    crackRoll: 0,
    auroraStrength: 0.5,
    auroraColorA: 0x58e0b0,
    auroraColorB: 0x8a6ae0,
  },
  atmosphere: { ...DAYLIGHT_LOOK.atmosphere, scatterColor: 0x2a2446, scatterLevel: 0.5, sunBoost: 0.04, beamStrength: 0.6, cloudShadow: 0 },
  post: {
    exposure: 1,
    bloomIntensity: 1.1,
    bloomThreshold: 0.8,
    bloomSmoothing: 0.12,
    bloomRadius: 0.7,
    vignetteOffset: 0.32,
    vignetteDarkness: 0.55,
    gradeContrast: 1,
    gradeSaturation: 1,
    gradeShadow: 0x808080,
    gradeHighlight: 0x808080,
    gradeAmount: 0,
    gradeBalance: 0.5,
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
  // M6-03：建築表面改用 slab／facade 圖樣，夜間只把底色調暗。
  patterns: {
    floorPanel: { base: 0.55 },
    wallPanel: { base: 0.55 },
    towerPanel: { base: 0.55 },
    coverPanel: { base: 0.5 },
    deckPlate: { base: 0.5 },
    stationPanel: { base: 0.55 },
    concreteSlab: { base: 0.55 },
    cityPaving: { base: 0.55 },
    cityFacade: { base: 0.5, litChance: 0.4 },
    frostPanel: { base: 0.55 },
    iceSheet: { base: 0.6 },
    forgePanel: { base: 0.55 },
  },
};

// ── 錨點站（M4-02；M6-03 重調）──────────────────────────
// 早晨的高塔：太陽較低、帶金色，從側面照進中庭；天光偏冷，石牆的背光面仍看得清楚。氣態巨星在正北方（觀景窗正前方）。
export const STATION_LOOK: LookProfile = {
  ...DAYLIGHT_LOOK,
  id: 'station',
  label: '錨點站',
  lighting: {
    ...DAYLIGHT_LOOK.lighting,
    hemiSky: 0xb4c9e4,
    hemiGround: 0x9c8b74,
    hemiIntensity: 1.55,
    sunColor: 0xffe8c8,
    sunIntensity: 2.15,
    sunAzimuth: 325,
    sunElevation: 52,
  },
  environment: { intensity: 0.18 },
  sky: {
    ...DAYLIGHT_LOOK.sky,
    crackRoll: 140,
    crackAzimuth: 78,
    zenith: 0x2a5c9c,
    horizon: 0xe8d9c4,
    fogColor: 0xbcbcba,
    fogDensity: 0.0019,
    structureHazeLow: 0.55,
    structureHazeHigh: 0.2,
    planetAzimuth: 40,
    planetElevation: -6,
    planetRadius: 36,
    planetStrength: 0.92,
    planetBands: 14,
    planetHaze: 0.2,
    beltStrength: 0.5,
    beltTilt: 30,
    beltAzimuth: 130,
    beltWidth: 3.2,
    beltSparkle: 0.45,
    cloudCover: 0.46,
  },
  atmosphere: { ...DAYLIGHT_LOOK.atmosphere, fogBase: -6, fogTop: 10, fogDensity: 0.003, fogStart: 34, scatterColor: 0xc8ccd0, beamStrength: 0.9 },
  post: { ...DAYLIGHT_LOOK.post, vignetteDarkness: 0.38 },
  materials: {},
  patterns: {},
};

// ── 晴空市區（M4-03；M6-03 重調）────────────────────────
// 傍晚前的金色斜陽：街谷一半在光裡、一半在藍色陰影裡，遠方高樓融進暖灰色的薄霧，雲層較厚。
export const SKY_CITY_LOOK: LookProfile = {
  ...DAYLIGHT_LOOK,
  id: 'skyCity',
  label: '晴空市區',
  lighting: {
    ...DAYLIGHT_LOOK.lighting,
    hemiSky: 0xacc4e6,
    hemiGround: 0x968b7c,
    hemiIntensity: 1.5,
    sunColor: 0xffe2b8,
    sunIntensity: 2.6,
    // 仰角沿用 M7-05：牆高 30 m，要到 66° 天穹廣場的戰鬥區（中央 40 × 35 m）才有六成直接受光。方位在 M7-08 移到神像的側後方。
    sunAzimuth: 62,
    sunElevation: 66,
  },
  environment: { intensity: 0.15 },
  sky: {
    ...DAYLIGHT_LOOK.sky,
    crackRoll: 20,
    crackElevation: 62,
    crackAzimuth: 330,
    zenith: 0x3568a6,
    horizon: 0xeed9b8,
    ground: 0xcdbca0,
    gradientPower: 0.42,
    // 60 m 外才起薄霧：再濃的話遠處的巨像與高樓會糊成一片白。
    fogColor: 0xb8b0a4,
    fogDensity: 0.003,
    structureColor: 0x8c8d90,
    structureHazeLow: 0.72,
    structureHazeHigh: 0.34,
    // 巨星在巨像背後、和太陽不同側；下緣沉在地平線下。
    planetAzimuth: 346,
    planetElevation: 19,
    planetRadius: 24,
    planetStrength: 1,
    planetBands: 12,
    planetHaze: 0.16,
    beltStrength: 0.34,
    beltTilt: 40,
    beltAzimuth: 78,
    beltWidth: 2.8,
    cloudCover: 0.42,
    cloudScale: 1.3,
  },
  atmosphere: { ...DAYLIGHT_LOOK.atmosphere, scatterColor: 0xd2c6b4, fogTop: 18, fogDensity: 0.0052, beamStrength: 1.15, marchStrength: 0.35 },
  // 分離調色：受光偏象牙、陰影偏藍灰。
  post: { ...DAYLIGHT_LOOK.post, gradeShadow: 0x707f90, gradeHighlight: 0x887f72, gradeAmount: 0.6, gradeBalance: 0.48 },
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
    cloudCover: [0, 1],
    cloudSoftness: [0.02, 1],
    cloudScale: [0.1, 6],
    cloudSpeed: [0, 0.1],
    planetPhase: [0, 2],
    planetStorm: [0, 1],
    planetRim: [0, 2],
    planetCorona: [0, 1],
    beltGap: [0, 60],
    beltShards: [0, 1],
    cirrusCover: [0, 1],
    seaCover: [0, 1],
    crackStrength: [0, 1],
    crackAzimuth: [0, 360],
    crackElevation: [30, 90],
    crackRoll: [0, 360],
    auroraStrength: [0, 1],
  },
  atmosphere: {
    fogBase: [-60, 60],
    fogTop: [-50, 120],
    fogDensity: [0, 0.05],
    fogStart: [0, 200],
    scatterLevel: [0, 2],
    sunBoost: [0, 2],
    beamStrength: [0, 4],
    marchStrength: [0, 1],
    cloudShadow: [0, 0.6],
    emberAmount: [0, 1],
    pollenAmount: [0, 1],
    ringShadow: [0, 0.6],
    leafShadow: [0, 0.6],
  },
  post: {
    exposure: [0.1, 4],
    bloomIntensity: [0, 5],
    bloomThreshold: [0.1, 3],
    bloomSmoothing: [0, 1],
    bloomRadius: [0, 1],
    vignetteOffset: [0, 1],
    vignetteDarkness: [0, 1],
    gradeContrast: [0.5, 1.6],
    gradeSaturation: [0, 2],
    gradeAmount: [0, 1],
    gradeBalance: [0.1, 0.9],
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
      } else if (/color|Color|^zenith$|^horizon$|^ground$|^hemi(Sky|Ground)$|^cloudShade$|^grade(Shadow|Highlight)$/.test(key) && !isColor(v)) {
        errors.push(`${name}.${key} 不是合法顏色`);
      }
    }
  };
  const T = DAYLIGHT_LOOK;
  checkSection('lighting', p.lighting, T.lighting, LOOK_RANGES.lighting);
  checkSection('sky', p.sky, T.sky, LOOK_RANGES.sky);
  checkSection('atmosphere', p.atmosphere, T.atmosphere, LOOK_RANGES.atmosphere);
  if (!(p.atmosphere?.fogTop > p.atmosphere?.fogBase)) errors.push('atmosphere.fogTop 要高於 fogBase');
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

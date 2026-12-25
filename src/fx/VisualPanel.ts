// 調參面板「視覺」資料夾（M1-09）：色調檔與定標監看（M2-00）、畫質預設、後處理、燈光、環境反射、天空與霧、全息看板、材質、圖樣、監看與測試按鈕。
// 玩家可選的畫質等級與「畫面色差」在「設定」資料夾（存檔）；這裡的數值是開發調校用（不存檔）。
import * as THREE from 'three';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { PENDING_QUALITY_FIELDS, QUALITY_LEVELS, QUALITY_PRESETS, type QualityPreset } from '@/core/quality';
import type { ConfigSchema, DebugPanel } from '@/debug/DebugPanel';
import { describePasses, type PostFX, type PostFxConfig } from '@/fx/PostFX';
import { OFFSCREEN_BUDGET_MIB } from '@/fx/renderTargets';
import type { RenderFx } from '@/fx/RenderFx';
import type { RenderFxConfig } from '@/fx/RenderFxConfig';
import type { WarmupReport } from '@/fx/Warmup';
import type { Atmosphere, AtmosphereConfig } from '@/world/Atmosphere';
import type { LookController } from '@/fx/Look';
import type { HoloConfig } from '@/world/HoloBoards';
import type { LightingConfig, SceneLighting } from '@/world/Lighting';
import { OBJECT_FINISHES, PATTERNS, type LevelMaterialDef, type ObjectFinishDef } from '@/world/MaterialDefs';
import type { EnvironmentConfig, MaterialLibrary } from '@/world/Materials';
import type { Sky, SkyConfig } from '@/world/Sky';
import type { SurfaceFinish } from '@/world/SurfaceShader';
import type { SlabPattern } from '@/world/Textures';

const LEVEL_LABELS = { low: '低', medium: '中', high: '高', ultra: '極致' } as const;

const QUALITY_FIELDS: ConfigSchema<QualityPreset> = {
  pixelRatioCap: { label: '像素比上限', min: 1, max: 4, step: 0.25, description: '1 = 每個 CSS 像素最多畫一個像素；設定頁的「解析度」可以覆寫' },
  renderScale: { label: '渲染比例', min: 0.5, max: 1, step: 0.01, description: '乘在像素比上' },
  shadows: { label: '陰影' },
  shadowMapSize: { label: '陰影貼圖', options: { '512': 512, '1024': 1024, '2048': 2048, '4096': 4096 } },
  farShadow: { label: '遠距陰影', options: { 關: 0, '1024': 1024, '2048': 2048, '4096': 4096 } },
  contactAo: { label: '近距遮蔽', options: { 關: 'off', 半解析度: 'half', 取樣加倍: 'halfFine' } },
  volumetric: { label: '體積光', options: { 關: 'off', 高度霧: 'heightFog', 光束面片: 'beams', 光線步進: 'raymarch' } },
  fxLights: { label: '特效點光源', min: 2, max: 8, step: 1, description: '含槍口與爆炸；改變時會重新編譯著色器' },
  distortion: { label: '熱扭曲', options: { 關: 0, '1/4': 0.25, '1/2': 0.5, 全: 1 } },
  reflection: { label: '濕地反射', options: { 關: 0, '1/4': 0.25, '1/2': 0.5, 全: 1 } },
  reliefDepth: { label: '浮雕視差' },
  decorDensity: { label: '裝飾密度', min: 0, max: 3, step: 0.1 },
  statueDetail: { label: '巨像細節', min: 0, max: 2, step: 1 },
  particleScale: { label: '粒子數倍率', min: 0.1, max: 4, step: 0.1 },
  bloom: { label: 'Bloom' },
  smaa: { label: 'SMAA' },
  smaaQuality: { label: 'SMAA 品質', options: { 低: 'low', 中: 'medium', 高: 'high', 極高: 'ultra' } },
  // M4-01：程序貼圖（改變時以新解析度在背景重新生成，完成後重新預熱）。
  textureSize: { label: '環境貼圖 px', options: { '256': 256, '512': 512, '1024': 1024, '2048': 2048 }, description: '每 5 m 一張' },
  detailSize: { label: '細節層 px', options: { '128': 128, '256': 256, '512': 512, '1024': 1024 } },
  objectTextureSize: { label: '物件貼圖 px', options: { '128': 128, '256': 256, '512': 512, '1024': 1024 }, description: '槍模、敵人、Boss' },
  anisotropy: { label: '異向過濾', options: { '1': 1, '2': 2, '4': 4, '8': 8, '16': 16 }, description: '夾在顯示卡最大值內' },
  detailLayer: { label: '細節層', description: '關閉 = 省略細節取樣的著色器變體' },
  textureBudgetMiB: { label: '貼圖預算 MiB', min: 16, max: 1024, step: 16, description: '超過時監看顯示警告' },
};

/** 畫質欄位的控制項；效果還沒做的欄位標出負責的計畫。 */
export const QUALITY_PANEL: ConfigSchema<QualityPreset> = Object.fromEntries(
  Object.entries(QUALITY_FIELDS).map(([key, spec]) => {
    const plan = PENDING_QUALITY_FIELDS[key as keyof QualityPreset];
    return [key, plan ? { ...spec, label: `${spec.label}（${plan}）`, description: `效果由 ${plan} 完成，目前沒有作用` } : spec];
  }),
);

export const POSTFX_PANEL: ConfigSchema<PostFxConfig> = {
  exposure: { label: '曝光', min: 0.1, max: 4, step: 0.01, description: '色調映射前；Bloom 閾值比較的是曝光前的值' },
  toneMapping: { label: '色調映射', options: { Neutral: 'neutral', AgX: 'agx' }, description: '全部色調檔共用；切換會重新編譯合成著色器（比較用）' },
  bloomIntensity: { label: 'Bloom 強度', min: 0, max: 5, step: 0.01 },
  bloomThreshold: { label: 'Bloom 閾值', min: 0, max: 3, step: 0.01, description: '線性亮度；一般受光表面要低於此值' },
  bloomSmoothing: { label: 'Bloom 平滑', min: 0, max: 1, step: 0.01 },
  bloomRadius: { label: 'Bloom 半徑', min: 0, max: 1, step: 0.01 },
  bloomLevels: { label: 'Bloom 層數', min: 1, max: 10, step: 1, description: '改變時重建效果 pass' },
  vignetteOffset: { label: '暗角範圍', min: 0, max: 1, step: 0.01 },
  vignetteDarkness: { label: '暗角強度', min: 0, max: 1, step: 0.01 },
  gradeContrast: { label: '調色：對比', min: 0.5, max: 1.6, step: 0.01 },
  gradeSaturation: { label: '調色：飽和度', min: 0, max: 2, step: 0.01 },
  gradeShadow: { label: '調色：暗部', params: { view: 'color' } },
  gradeHighlight: { label: '調色：亮部', params: { view: 'color' } },
  gradeAmount: { label: '調色：色偏量', min: 0, max: 1, step: 0.01 },
  gradeBalance: { label: '調色：分界', min: 0.1, max: 0.9, step: 0.01, description: '越大越多畫面算暗部' },
  aberrationMax: { label: '色差最大偏移', min: 0, max: 0.03, step: 0.0005 },
  aberrationCenter: { label: '色差中心半徑', min: 0, max: 1, step: 0.01 },
  dashAberration: { label: 'Dash 色差', min: 0, max: 1, step: 0.01 },
  dashAberrationTime: { label: 'Dash 色差時長 s', min: 0.01, max: 2, step: 0.01 },
};

export const LIGHTING_PANEL: ConfigSchema<LightingConfig> = {
  hemiSky: { label: '半球光・天', params: { view: 'color' } },
  hemiGround: { label: '半球光・地', params: { view: 'color' } },
  hemiIntensity: { label: '半球光強度', min: 0, max: 5, step: 0.05 },
  sunColor: { label: '方向光顏色', params: { view: 'color' } },
  sunIntensity: { label: '方向光強度', min: 0, max: 8, step: 0.05 },
  sunAzimuth: { label: '方位°', min: 0, max: 360, step: 1 },
  sunElevation: { label: '仰角°', min: 5, max: 90, step: 1 },
  shadowExtent: { label: '陰影範圍 ±m', min: 10, max: 120, step: 1 },
  shadowDistance: { label: '光源距離 m', min: 20, max: 300, step: 5 },
  shadowAhead: { label: '陰影前移 m', min: 0, max: 60, step: 1 },
  shadowBias: { label: '陰影 bias', min: -0.005, max: 0.005, step: 0.0001 },
  shadowNormalBias: { label: '陰影 normalBias', min: 0, max: 0.2, step: 0.005 },
};

export const SKY_PANEL: ConfigSchema<SkyConfig> = {
  zenith: { label: '天頂', params: { view: 'color' } },
  horizon: { label: '地平線', params: { view: 'color' } },
  ground: { label: '地平線下', params: { view: 'color' } },
  gradientPower: { label: '漸層指數', min: 0.1, max: 3, step: 0.01 },
  bandColor: { label: '霧光帶顏色', params: { view: 'color' } },
  bandStrength: { label: '霧光帶強度', min: 0, max: 2, step: 0.01 },
  bandSharpness: { label: '霧光帶銳利度', min: 1, max: 60, step: 0.5 },
  starBrightness: { label: '星點亮度', min: 0, max: 5, step: 0.05 },
  starSize: { label: '星點大小 px', min: 0.5, max: 8, step: 0.1 },
  starTwinkle: { label: '星點閃爍', min: 0, max: 1, step: 0.01 },
  fogColor: { label: '霧顏色', params: { view: 'color' } },
  fogDensity: { label: '霧密度', min: 0, max: 0.02, step: 0.0001, description: '指數霧（FogExp2）' },
  structureColor: { label: '遠景色調', params: { view: 'color' } },
  structureHazeLow: { label: '遠景霧化・低處', min: 0, max: 1, step: 0.01 },
  structureHazeHigh: { label: '遠景霧化・高處', min: 0, max: 1, step: 0.01 },
  windowIntensity: { label: '遠景燈火強度', min: 0, max: 10, step: 0.05 },
  intensity: { label: '天空亮度倍率', min: 0, max: 2, step: 0.01, description: '天空的 HDR 值（不含恆星光盤）要低於 Bloom 閾值' },
  sunDiscSize: { label: '恆星光盤 角半徑°', min: 0.1, max: 10, step: 0.05 },
  sunDiscIntensity: { label: '恆星光盤亮度', min: 0, max: 50, step: 0.1 },
  sunGlow: { label: '恆星光暈', min: 0, max: 2, step: 0.01 },
  sunGlowPower: { label: '光暈集中度', min: 1, max: 200, step: 1 },
  planetAzimuth: { label: '巨星方位°', min: 0, max: 360, step: 1 },
  planetElevation: { label: '巨星仰角°', min: -10, max: 90, step: 0.5 },
  planetRadius: { label: '巨星角半徑°', min: 1, max: 45, step: 0.5 },
  planetColorA: { label: '巨星條紋 A', params: { view: 'color' } },
  planetColorB: { label: '巨星條紋 B', params: { view: 'color' } },
  planetStrength: { label: '巨星可見度', min: 0, max: 1, step: 0.01 },
  planetBands: { label: '巨星條紋數', min: 0, max: 40, step: 0.5 },
  planetHaze: { label: '巨星大氣霧化', min: 0, max: 1, step: 0.01 },
  beltColor: { label: '碎片帶顏色', params: { view: 'color' } },
  beltStrength: { label: '碎片帶強度', min: 0, max: 2, step: 0.01 },
  beltTilt: { label: '碎片帶傾角°', min: 0, max: 90, step: 0.5 },
  beltAzimuth: { label: '碎片帶方位°', min: 0, max: 360, step: 1 },
  beltWidth: { label: '碎片帶寬°', min: 0.1, max: 20, step: 0.1 },
  beltSparkle: { label: '碎片閃點', min: 0, max: 1, step: 0.01 },
  cloudCover: { label: '雲量', min: 0, max: 1, step: 0.01 },
  cloudSoftness: { label: '雲邊柔和', min: 0.02, max: 1, step: 0.01 },
  cloudScale: { label: '雲尺度', min: 0.1, max: 6, step: 0.05 },
  cloudSpeed: { label: '雲速', min: 0, max: 0.1, step: 0.001 },
  cloudColor: { label: '雲：受光', params: { view: 'color' } },
  cloudShade: { label: '雲：背光', params: { view: 'color' } },
  planetPhase: { label: '巨星相位', min: 0, max: 2, step: 0.05, description: '越大越接近滿月；0 = 只照依太陽方向' },
  planetStorm: { label: '巨星風暴眼', min: 0, max: 2, step: 0.05 },
  planetRim: { label: '巨星大氣邊光', min: 0, max: 2, step: 0.05 },
  planetCorona: { label: '日冕（日蝕）', min: 0, max: 2, step: 0.05 },
  beltGap: { label: '碎片帶缺口半寬°', min: 0, max: 60, step: 1 },
  beltShards: { label: '近處碎晶倍率', min: 0, max: 2, step: 0.05 },
  cirrusCover: { label: '捲雲（高以上）', min: 0, max: 1, step: 0.01 },
  seaCover: { label: '雲海', min: 0, max: 1, step: 0.01 },
  seaColor: { label: '雲海：受光', params: { view: 'color' } },
  seaShadeColor: { label: '雲海：背光', params: { view: 'color' } },
  crackStrength: { label: '裂紋強度', min: 0, max: 1, step: 0.01 },
  crackAzimuth: { label: '裂紋方位°', min: 0, max: 360, step: 1 },
  crackElevation: { label: '裂紋仰角°', min: 30, max: 90, step: 1 },
  crackRoll: { label: '裂紋轉角°', min: 0, max: 360, step: 1 },
  auroraStrength: { label: '極光強度', min: 0, max: 2, step: 0.05 },
  auroraColorA: { label: '極光：下緣', params: { view: 'color' } },
  auroraColorB: { label: '極光：上緣', params: { view: 'color' } },
};

export const HOLO_PANEL: ConfigSchema<HoloConfig> = {
  intensity: { label: '發光強度', min: 0, max: 8, step: 0.05 },
  backgroundAlpha: { label: '背景不透明度', min: 0, max: 1, step: 0.01 },
  flicker: { label: '閃爍強度', min: 0, max: 1, step: 0.01 },
  flickerSpeed: { label: '閃爍速度', min: 0, max: 40, step: 0.5 },
  scanAmount: { label: '掃描線強度', min: 0, max: 1, step: 0.01 },
  scanDensity: { label: '掃描線 條/m', min: 1, max: 60, step: 0.5 },
  scanSpeed: { label: '掃描線速度 m/s', min: -5, max: 5, step: 0.05 },
};

/** 大氣（M7-03；前十項在色調檔裡）。 */
export const ATMOSPHERE_PANEL: ConfigSchema<AtmosphereConfig> = {
  fogBase: { label: '霧底 m', min: -40, max: 40, step: 0.5 },
  fogTop: { label: '霧頂 m', min: -30, max: 80, step: 0.5 },
  fogDensity: { label: '霧濃度 1/m', min: 0, max: 0.05, step: 0.0002 },
  fogStart: { label: '起始距離 m', min: 0, max: 100, step: 1, description: '離相機多遠才開始有霧' },
  scatterColor: { label: '散射色', params: { view: 'color' } },
  scatterLevel: { label: '散射亮度', min: 0, max: 2, step: 0.01 },
  sunBoost: { label: '朝太陽增強', min: 0, max: 2, step: 0.01 },
  beamStrength: { label: '光束強度', min: 0, max: 4, step: 0.05 },
  marchStrength: { label: '光線步進比例', min: 0, max: 1, step: 0.05, description: '極致；開闊的場景調低，避免像起霧' },
  cloudShadow: { label: '雲影', min: 0, max: 0.6, step: 0.01 },
  emberAmount: { label: '餘燼', min: 0, max: 1, step: 0.05, description: '減少動態時不畫' },
  pollenAmount: { label: '花粉', min: 0, max: 1, step: 0.05, description: '減少動態時不畫' },
  ringShadow: { label: '星盤影子', min: 0, max: 0.6, step: 0.01, description: '日蝕；中以上' },
  leafShadow: { label: '葉影', min: 0, max: 0.6, step: 0.01, description: '樹冠下與牆邊；中以上' },
  fogAmount: { label: '高度霧倍率', min: 0, max: 2, step: 0.05, description: '0 = 關；全部色調檔共用' },
  fogMax: { label: '最大霧量', min: 0, max: 1, step: 0.01 },
  fogCap: { label: '敵人的霧量上限', min: 0, max: 1, step: 0.01 },
  fogObject: { label: '敵人的高度霧比例', min: 0, max: 1, step: 0.01 },
  indoorOpen: { label: '室內：開闊度低於', min: 0, max: 1, step: 0.01 },
  outdoorOpen: { label: '室外：開闊度高於', min: 0, max: 1, step: 0.01 },
  indoorTime: { label: '室內切換 s', min: 0.05, max: 5, step: 0.05 },
  indoorFog: { label: '室內霧倍率', min: 0, max: 1, step: 0.01 },
  indoorBeam: { label: '室內光束倍率', min: 1, max: 4, step: 0.05 },
  showFog: { label: '只看霧量' },
};

/** 渲染升級（M7-03）：開關只能再關掉，畫質預設沒有的效果不會因此打開。 */
export const RENDER_FX_PANEL: ConfigSchema<RenderFxConfig> = {
  view: { label: '只看緩衝', options: { 關: 'off', 深度: 'depth', 近距遮蔽: 'ao', 光束: 'light', 反射: 'reflection', 扭曲: 'distortion', 遠距陰影: 'farShadow' }, description: '高、極致' },
  farShadow: { label: '遠距陰影' },
  farBlend: { label: '陰影混合 m', min: 1, max: 30, step: 0.5 },
  farOffset: { label: '遠影法線偏移 格', min: 0, max: 5, step: 0.1 },
  cloudAmount: { label: '雲影倍率', min: 0, max: 3, step: 0.05 },
  cloudMeters: { label: '雲圖邊長 m', min: 40, max: 600, step: 5 },
  cloudSpeed: { label: '雲影速度 m/s', min: 0, max: 20, step: 0.1 },
  contactAo: { label: '近距遮蔽' },
  aoStrength: { label: '遮蔽強度', min: 0, max: 0.6, step: 0.01 },
  aoRadius: { label: '遮蔽半徑 m', min: 0.1, max: 4, step: 0.05 },
  aoFadeNear: { label: '遮蔽淡出起點 m', min: 5, max: 200, step: 1 },
  aoFadeFar: { label: '遮蔽淡出終點 m', min: 10, max: 300, step: 1 },
  beams: { label: '光束' },
  beamAmount: { label: '光束倍率', min: 0, max: 4, step: 0.05 },
  beamDistance: { label: '步進距離 m', min: 10, max: 200, step: 5 },
  beamMax: { label: '光束亮度上限', min: 0.05, max: 1, step: 0.01 },
  beamPhase: { label: '往前散射', min: 0, max: 0.9, step: 0.01 },
  beamSoftness: { label: '面片柔邊 m', min: 0.1, max: 6, step: 0.1 },
  distortion: { label: '扭曲' },
  distortionMax: { label: '扭曲最大偏移', min: 0, max: 0.012, step: 0.0005 },
  reflection: { label: '濕地反射' },
  reflectionStrength: { label: '反射強度', min: 0, max: 1, step: 0.01 },
  reflectionDistance: { label: '反射距離 m', min: 5, max: 120, step: 1 },
  reflectionThickness: { label: '反射厚度 m', min: 0.05, max: 4, step: 0.05 },
  relief: { label: '浮雕視差' },
  reliefAmount: { label: '浮雕深度倍率', min: 0, max: 4, step: 0.05 },
  reliefFade: { label: '浮雕淡出 m', min: 2, max: 40, step: 0.5 },
  transmission: { label: '背光穿透', min: 0, max: 3, step: 0.05 },
  levelEnv: { label: '關卡環境貼圖' },
  flare: { label: '鏡頭光暈', min: 0, max: 3, step: 0.05 },
  flareClearDeg: { label: '準星淡出 °', min: 0, max: 40, step: 1 },
  fxLight: { label: '特效光源倍率', min: 0, max: 3, step: 0.05 },
};

const MATERIAL_PANEL: ConfigSchema<LevelMaterialDef> = {
  color: { label: '底色', params: { view: 'color' } },
  emissive: { label: '發光色', params: { view: 'color' } },
  emissiveIntensity: { label: '發光強度', min: 0, max: 10, step: 0.05 },
  roughness: { label: '粗糙度', min: 0, max: 1, step: 0.01 },
  metalness: { label: '金屬度', min: 0, max: 1, step: 0.01 },
};

/** 表面參數（M4-01；world/SurfaceShader.ts，全部是 uniform，即時套用不重新編譯）。 */
export const FINISH_PANEL: ConfigSchema<SurfaceFinish> = {
  detail: { label: '細節層強度', min: 0, max: 2, step: 0.01 },
  detailMeters: { label: '細節層尺寸 m', min: 0.05, max: 4, step: 0.05 },
  variation: { label: '大尺度明暗', min: 0, max: 0.3, step: 0.005 },
  variationMeters: { label: '大尺度尺寸 m', min: 0.2, max: 40, step: 0.1 },
  roughVariation: { label: '粗糙度變化', min: 0, max: 0.5, step: 0.01 },
  wear: { label: '邊緣磨損', min: 0, max: 1, step: 0.01 },
  wearWidth: { label: '磨損寬度 m', min: 0.001, max: 0.3, step: 0.001 },
  wearColor: { label: '磨損顏色', params: { view: 'color' } },
  scratches: { label: '細刮痕', min: 0, max: 1, step: 0.01 },
  grime: { label: '牆腳髒污', min: 0, max: 1, step: 0.01 },
  grimeHeight: { label: '髒污高度 m', min: 0.05, max: 3, step: 0.05 },
  edgeGrime: { label: '邊緣污漬', min: 0, max: 1, step: 0.01 },
  grimeColor: { label: '髒污顏色', params: { view: 'color' } },
  wetness: { label: '濕潤度', min: 0, max: 1, step: 0.01 },
  wetDarken: { label: '濕潤暗化', min: 0, max: 0.9, step: 0.01 },
  wetRoughness: { label: '濕潤粗糙度', min: 0.02, max: 1, step: 0.01 },
  glowFlow: { label: '發光流動', min: 0, max: 1, step: 0.01 },
  glowFlowSpeed: { label: '流動速度', min: -4, max: 4, step: 0.05 },
  glowFlowFreq: { label: '流動頻率', min: 0, max: 10, step: 0.5 },
  glowPulse: { label: '發光脈衝', min: 0, max: 1, step: 0.01 },
  glowPulseRate: { label: '脈衝 Hz', min: 0, max: 4, step: 0.05 },
};

const SLAB_PATTERN_PANEL: ConfigSchema<SlabPattern> = {
  rows: { label: '橫列數', min: 1, max: 12, step: 1 },
  minW: { label: '板寬（最小）m', min: 0.3, max: 6, step: 0.1 },
  maxW: { label: '板寬（最大）m', min: 0.5, max: 10, step: 0.1 },
  splitTo: { label: '細分到 m', min: 0.3, max: 5, step: 0.1 },
  jointWidth: { label: '接縫寬 m', min: 0, max: 0.2, step: 0.002 },
  base: { label: '底色亮度', min: 0, max: 1, step: 0.01 },
  variation: { label: '板塊亮度變化', min: 0, max: 0.3, step: 0.005 },
  tintAmount: { label: '色調變化', min: 0, max: 1, step: 0.01 },
  chips: { label: '邊角缺損', min: 0, max: 2, step: 0.05 },
  crack: { label: '裂紋', min: 0, max: 1, step: 0.05 },
  streak: { label: '水漬', min: 0, max: 1, step: 0.05 },
  stain: { label: '髒污', min: 0, max: 1, step: 0.05 },
  bump: { label: '法線強度', min: 0, max: 8, step: 0.1 },
};

export interface VisualPanelDeps {
  panel: DebugPanel;
  postfx: PostFX;
  lighting: SceneLighting;
  sky: Sky;
  library: MaterialLibrary;
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  environment: EnvironmentConfig;
  /** 目前畫質等級與預設、套用畫質、重新預熱、最後一次預熱結果。 */
  getQualityLevel: () => string;
  applyQuality: () => void;
  warmup: () => void;
  getWarmupReport: () => WarmupReport | null;
  /** 目前的繪製尺寸（含動態解析度的倍率）。 */
  getResolutionText: () => string;
  /** 色調檔（M2-00）。 */
  look: LookController;
  /** 渲染升級與大氣（M7-03）。 */
  renderFx: RenderFx;
  atmosphere: Atmosphere;
}

/** 註冊「視覺」資料夾；回傳更新監看值的 Game 系統。 */
export function bindVisualPanel(d: VisualPanelDeps): GameSystem {
  const { panel, postfx, lighting, sky, library, look } = d;
  // ── 色調檔與定標監看（M2-00）──
  const lookState = { profile: look.profileId, glowScale: look.glowScale, auto: false };
  const profileOptions: Record<string, string> = {};
  for (const p of Object.values(look.profiles)) profileOptions[p.label] = p.id;
  const lookBinding = panel.bindConfig(
    '視覺/色調檔',
    lookState,
    {
      profile: { label: '色調檔', options: profileOptions, description: '切換會重設燈光、天空、後處理與材質數值' },
      glowScale: { label: '全域發光倍率', min: 0, max: 2, step: 0.01, description: '0 = 只看受光表面（定標用）' },
      auto: { label: '自動監看', description: '每秒讀回一次 HDR 緩衝（目前畫面）' },
    },
    {
      expanded: true,
      onChange: (key) => {
        if (key === 'profile') {
          look.setProfile(lookState.profile);
          lookState.glowScale = look.glowScale;
          panel.refreshAll();
        } else if (key === 'glowScale') look.setGlowScale(lookState.glowScale);
      },
    },
  );
  const fmt = (s: { overRatio: number; max: number } | null): string =>
    s ? `${(s.overRatio * 100).toFixed(3)}%・最亮 ${s.max.toFixed(3)}` : '—';
  const cal = { threshold: '', lit: '—', full: '—' };
  panel.bindButtons('視覺/色調檔', [
    { title: '量測：受光表面（發光 0、隱藏天空）', onClick: () => void look.measure({ glow: 0, hideSky: true }) },
    { title: '量測：目前畫面', onClick: () => void look.measure({}) },
    { title: '匯出目前色調檔（主控台）', onClick: () => console.info(JSON.stringify(look.exportCurrent(), null, 2)) },
  ]);
  panel.bindConfig(
    '視覺/色調檔',
    cal,
    {
      threshold: { label: 'Bloom 閾值', readonly: true },
      lit: { label: '受光 > 閾值', readonly: true },
      full: { label: '畫面 > 閾值', readonly: true },
    },
  );
  let autoTimer = 0;
  for (const level of QUALITY_LEVELS) {
    panel.bindConfig(`視覺/畫質預設/${LEVEL_LABELS[level]}`, QUALITY_PRESETS[level], QUALITY_PANEL, {
      onChange: () => d.applyQuality(),
    });
  }
  panel.bindConfig('視覺/後處理', postfx.config, POSTFX_PANEL, {
    onChange: (key) => (key === 'bloomLevels' ? postfx.rebuild() : postfx.applyConfig()),
  });
  panel.bindConfig('視覺/M7 渲染', d.renderFx.config, RENDER_FX_PANEL);
  panel.bindConfig('視覺/M7 渲染/大氣', d.atmosphere.config, ATMOSPHERE_PANEL, { onChange: () => d.atmosphere.apply() });
  const profile = { enabled: false, times: '', capture: '' };
  panel.bindConfig(
    '視覺/M7 渲染/GPU 時間',
    profile,
    {
      enabled: { label: '逐一量測', description: '開啟時動態解析度的計時暫停' },
      times: { label: '每個 pass ms', readonly: true, params: { multiline: true, rows: 14 } },
      capture: { label: '載入時拍攝', readonly: true },
    },
    { onChange: () => postfx.setProfiling(profile.enabled) },
  );
  panel.bindButtons('視覺/M7 渲染', [
    { title: '重拍遠距陰影與環境貼圖', onClick: () => (d.renderFx.invalidate(), d.renderFx.capture()) },
    {
      title: '在準星前方加一道光束',
      onClick: () => {
        const cam = d.renderFx.camera;
        const p = cam.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(12).add(cam.position);
        d.renderFx.setExtraGaps([{ pos: [p.x, p.y + 8, p.z], size: [2.4, 2.4], length: 14 }]);
      },
    },
  ]);
  panel.bindConfig('視覺/燈光', lighting.config, LIGHTING_PANEL, {
    onChange: () => {
      lighting.apply();
      d.renderFx.invalidate();
    },
  });
  panel.bindConfig(
    '視覺/環境反射',
    d.environment,
    { intensity: { label: '環境反射強度', min: 0, max: 3, step: 0.01 } },
    { onChange: () => (d.scene.environmentIntensity = d.environment.intensity) },
  );
  panel.bindConfig('視覺/天空與霧', sky.config, SKY_PANEL, { onChange: () => sky.apply() });
  panel.bindConfig('視覺/全息看板', library.holo, HOLO_PANEL);
  const finishTargets: Record<string, Partial<SurfaceFinish>> = {};
  for (const [id, def] of Object.entries(library.table)) {
    const schema: ConfigSchema<LevelMaterialDef> = {};
    const kind = def.kind ?? 'standard';
    schema.color = MATERIAL_PANEL.color!;
    if (kind === 'glow') schema.emissiveIntensity = MATERIAL_PANEL.emissiveIntensity!;
    else {
      if (def.emissive !== undefined) {
        schema.emissive = MATERIAL_PANEL.emissive!;
        schema.emissiveIntensity = MATERIAL_PANEL.emissiveIntensity!;
      }
      schema.roughness = MATERIAL_PANEL.roughness!;
      schema.metalness = MATERIAL_PANEL.metalness!;
    }
    // 沒有寫明的數值先補上預設，面板才能顯示。
    def.roughness ??= 0.7;
    def.metalness ??= 0.4;
    def.emissiveIntensity ??= 1;
    panel.bindConfig(`視覺/材質/${def.label}（${id}）`, def, schema, { onChange: () => library.refresh() });
    if (kind === 'standard' && def.pattern) finishTargets[`材質：${def.label}（${id}）`] = def;
  }
  for (const [id, def] of Object.entries(OBJECT_FINISHES) as [string, ObjectFinishDef][]) finishTargets[`物件：${def.label}（${id}）`] = def;
  // M4-01：表面參數只建一組控制項，用「編輯對象」切換（每個材質各建 21 個控制項會讓 #debug 載入多出約 0.7 秒）。
  const finishKeys = Object.keys(finishTargets);
  const finishEditor = { target: finishKeys[0] ?? '' };
  const finishProxy: SurfaceFinish = library.resolveFinish(finishTargets[finishEditor.target]);
  const finishOptions: Record<string, string> = {};
  for (const k of finishKeys) finishOptions[k] = k;
  panel.bindConfig(
    '視覺/表面參數',
    finishEditor,
    { target: { label: '編輯對象', options: finishOptions, description: '材質表（LEVEL_MATERIALS）與物件表面（OBJECT_FINISHES）' } },
    {
      onChange: () => {
        Object.assign(finishProxy, library.resolveFinish(finishTargets[finishEditor.target]));
        finishBinding.refresh();
      },
    },
  );
  const finishBinding = panel.bindConfig('視覺/表面參數', finishProxy, FINISH_PANEL, {
    onChange: (key) => {
      const target = finishTargets[finishEditor.target];
      if (!target) return;
      target[key] = finishProxy[key];
      library.refresh();
    },
  });
  for (const id of ['floorPanel', 'wallPanel', 'towerPanel', 'coverPanel', 'wornPlate', 'concreteSlab', 'stationPanel', 'cityPaving'] as const) {
    panel.bindConfig(`視覺/圖樣/${id}`, PATTERNS[id], SLAB_PATTERN_PANEL, { onChange: () => library.refresh(true) });
  }
  panel.bindButtons('視覺/測試', [
    { title: '色差脈衝 0.5', onClick: () => postfx.pulseAberration(0.5, 0.3) },
    { title: '色差脈衝 1.0', onClick: () => postfx.pulseAberration(1, 0.6) },
    { title: '重新預熱著色器', onClick: () => d.warmup() },
  ]);
  const m = {
    quality: '',
    passes: '',
    shadows: '',
    programs: 0,
    warmup: '',
    textures: '',
    memory: '',
    generation: '',
    sky: '',
    buffer: '',
    resolution: '',
    offscreen: '',
  };
  let monitorTimer = 0;
  panel.bindConfig(
    '視覺/監看',
    m,
    {
      quality: { label: '畫質', readonly: true },
      passes: { label: '後處理', readonly: true },
      shadows: { label: '陰影', readonly: true },
      programs: { label: '著色器程式', readonly: true },
      warmup: { label: '預熱', readonly: true },
      textures: { label: '程序貼圖', readonly: true },
      memory: { label: '貼圖記憶體', readonly: true, description: '估計值：RGBA8 × 4/3（mipmap）' },
      generation: { label: '生成', readonly: true },
      sky: { label: '天空', readonly: true },
      buffer: { label: 'buffer', readonly: true },
      resolution: { label: '繪製尺寸', readonly: true },
      offscreen: { label: '離屏緩衝', readonly: true, description: '估計值：後處理、陰影與反射；極致在 4K 的上限 700 MiB' },
    },
    { expanded: true },
  );
  return {
    name: 'visualMonitor',
    order: SystemOrder.debug,
    update(_dt, frame) {
      if (!panel.isOpen) return;
      if (lookState.auto) {
        autoTimer += frame.realDt;
        if (autoTimer >= 1) {
          autoTimer = 0;
          look.measure({});
        }
      }
      cal.threshold = `${postfx.config.bloomThreshold.toFixed(2)}（受光上限 ${(postfx.config.bloomThreshold * 0.7).toFixed(2)}）`;
      cal.lit = fmt(look.lastLit);
      cal.full = fmt(look.lastFull);
      if (lookState.profile !== look.profileId) {
        lookState.profile = look.profileId;
        lookBinding.refresh();
      }
      const q = QUALITY_PRESETS[d.getQualityLevel() as keyof typeof QUALITY_PRESETS];
      m.quality = `${d.getQualityLevel()}・${q ? `${Math.round(q.renderScale * 100)}%` : ''}`;
      m.passes = q ? describePasses(q).join(' → ') : '';
      m.shadows = lighting.shadowsEnabled ? `${lighting.sun.shadow.mapSize.x}px・texel ${(lighting.texelSize * 100).toFixed(1)} cm` : '關';
      m.programs = d.renderer.info.programs?.length ?? 0;
      const w = d.getWarmupReport();
      m.warmup = w ? `${w.materials} 材質・${w.textures} 貼圖・${w.ms.toFixed(0)} ms・上傳最長 ${(w.maxUploadSliceMs ?? 0).toFixed(0)} ms` : '—';
      const ts = library.stats();
      m.textures = `${ts.patterns} 圖樣・${ts.textures} 張・${ts.sizes.env}/${ts.sizes.detail}/${ts.sizes.object} px・AF ${ts.anisotropy}・${ts.variant}`;
      m.memory = `${ts.mib.toFixed(1)} / ${ts.budgetMiB} MiB${ts.withinBudget ? '' : ' ⚠ 超出預算'}`;
      m.generation = `${ts.mode}${ts.workers ? ` ×${ts.workers}` : '' }・${ts.generated} 次・${ts.generateMs.toFixed(0)} ms・批次 ${ts.lastBatchMs.toFixed(0)} ms・主執行緒最長 ${ts.maxSliceMs.toFixed(1)} ms${ts.pending ? `・進行中 ${ts.pending}` : ''}`;
      m.sky = `${sky.stats.stars} 星`;
      m.buffer = postfx.frameBufferType === THREE.HalfFloatType ? 'HalfFloat' : '8 位元';
      m.resolution = d.getResolutionText();
      // 找出所有緩衝要走訪整條管線，一秒一次就夠。
      monitorTimer -= frame.realDt;
      if (monitorTimer <= 0) {
        monitorTimer = 1;
        const o = postfx.offscreen([lighting.sun.shadow.map, ...d.renderFx.targets]);
        if (postfx.profiling) profile.times = [...postfx.passTimes].map(([k, v]) => `${v.toFixed(2)}  ${k}`).join('\n');
        const st = d.renderFx.stats;
        profile.capture = `陰影 ${st.farShadowMs.toFixed(1)}・環境 ${st.envMs.toFixed(1)} ms・共 ${st.captures} 次`;
        m.offscreen = `${o.count} 張・${o.mib.toFixed(0)} / ${OFFSCREEN_BUDGET_MIB} MiB${o.withinBudget ? '' : ' ⚠ 超出預算'}`;
      }
    },
  };
}

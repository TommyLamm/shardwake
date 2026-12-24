// 畫質預設（M1-09）：低／中／高各自的渲染比例、陰影、Bloom、SMAA；M4-01 加上程序貼圖解析度、anisotropy、細節層與貼圖記憶體預算。
// M7-02：第四級「極致」（中高階獨立顯示卡、4K），以及 M7-03～M7-06 要用的欄位。欄位的名稱、範圍與預設值在這裡一次定案；
// 還沒有程式讀取的欄位列在 PENDING_QUALITY_FIELDS（等同關閉），完成效果的計畫把自己的欄位從清單移除。
// 玩家只選等級（設定 quality，存在 shardwake:settings:v1）；各等級的內容是設定資料，可在調參面板「視覺/畫質預設」調整
// （開發調校用，不存檔）。resolveQualityPreset() 把表中的值夾在合法範圍內，給渲染端直接使用。

export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra';

/** 由低到高（效能測試的「升一級／降一級」依這個順序）。 */
export const QUALITY_LEVELS: readonly QualityLevel[] = ['low', 'medium', 'high', 'ultra'];

export type SmaaQuality = 'low' | 'medium' | 'high' | 'ultra';
export const SMAA_QUALITIES: readonly SmaaQuality[] = ['low', 'medium', 'high', 'ultra'];
/** 近距遮蔽：關、半解析度、半解析度且取樣加倍。 */
export type ContactAoMode = 'off' | 'half' | 'halfFine';
export const CONTACT_AO_MODES: readonly ContactAoMode[] = ['off', 'half', 'halfFine'];
/** 體積光：關、解析式高度霧、高度霧加光束面片、光線步進（都含前一項的高度霧）。 */
export type VolumetricMode = 'off' | 'heightFog' | 'beams' | 'raymarch';
export const VOLUMETRIC_MODES: readonly VolumetricMode[] = ['off', 'heightFog', 'beams', 'raymarch'];
/** 離屏效果的解析度比例（乘在繪製尺寸的邊長上）；0 = 關閉。 */
export const BUFFER_SCALES: readonly number[] = [0, 0.25, 0.5, 1];

export interface QualityPreset {
  /** 像素比上限（1–4）：1 = 最多一個 CSS 像素畫一個像素；2 以上 = 高 DPI 螢幕以實體像素繪製（M7-02）。 */
  pixelRatioCap: number;
  /** 渲染比例（乘在像素比上），0.5–1。 */
  renderScale: number;
  /** 方向光陰影。 */
  shadows: boolean;
  /** 陰影貼圖邊長（像素，2 的次方，512–4096）。 */
  shadowMapSize: number;
  /** 遠距陰影貼圖邊長（像素，0 = 關閉，否則 2 的次方，512–4096；M7-03）。 */
  farShadow: number;
  /** 近距遮蔽（M7-03）。 */
  contactAo: ContactAoMode;
  /** 體積光與高度霧（M7-03）。 */
  volumetric: VolumetricMode;
  /** 特效點光源數（2–8，含槍口與爆炸；著色器依光源數編譯，同一級內固定；M7-03）。 */
  fxLights: number;
  /** 熱扭曲緩衝的解析度比例（BUFFER_SCALES，0 = 關閉；M7-03）。 */
  distortion: number;
  /** 濕地反射的解析度比例（BUFFER_SCALES，0 = 關閉；M7-03）。 */
  reflection: number;
  /** 浮雕視差（M7-03）。 */
  reliefDepth: boolean;
  /** 裝飾密度倍率（0–3；只影響沒有碰撞的裝飾；M7-04）。 */
  decorDensity: number;
  /** 巨像細節等級（0–2；M7-04）。 */
  statueDetail: number;
  /** 特效粒子數倍率（0.1–4；M7-06）。 */
  particleScale: number;
  /** Bloom（只抓發光處）。 */
  bloom: boolean;
  /** SMAA 反鋸齒（renderer 內建 MSAA 已關閉）。 */
  smaa: boolean;
  /** SMAA 品質。 */
  smaaQuality: SmaaQuality;
  /** 環境程序貼圖邊長（像素，2 的次方，256–2048；一張代表 5 m，M4-01）。 */
  textureSize: number;
  /** 細節層貼圖邊長（像素，2 的次方，128–1024；一張代表 1 m）。 */
  detailSize: number;
  /** 物件表面（槍模、敵人、掉落物）貼圖邊長（像素，2 的次方，128–1024）。 */
  objectTextureSize: number;
  /** anisotropy 上限（1–16，實際再取顯示卡最大值的較小者）。 */
  anisotropy: number;
  /** 細節層（高頻細節法線、粗糙度變化、細刮痕）；關閉時用省略細節層的著色器變體。 */
  detailLayer: boolean;
  /** 貼圖記憶體預算（MiB，估計值，不含 render target；超過時面板與探針警示）。 */
  textureBudgetMiB: number;
}

// M4-01：畫質優先。高畫質（GTX 1650 1080p ≥ 30 FPS）貼圖盡量拉高：環境 1024 px（約 4.9 mm／px）、最大 anisotropy、細節層全開；
// 中、低畫質給較弱的電腦：環境 512 px（接縫 3 cm 仍約 3 px 寬；256 px 時接縫與格線不到 1.5 px，遠處會閃）、較低 anisotropy，
// 低畫質關閉細節層。
export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: {
    pixelRatioCap: 1,
    renderScale: 0.67,
    shadows: false,
    shadowMapSize: 1024,
    farShadow: 0,
    contactAo: 'off',
    volumetric: 'off',
    fxLights: 2,
    distortion: 0,
    reflection: 0,
    reliefDepth: false,
    decorDensity: 0.3,
    statueDetail: 0,
    particleScale: 0.4,
    bloom: false,
    smaa: false,
    smaaQuality: 'low',
    textureSize: 512,
    detailSize: 256,
    objectTextureSize: 256,
    anisotropy: 2,
    detailLayer: false,
    textureBudgetMiB: 64,
  },
  medium: {
    pixelRatioCap: 1,
    renderScale: 0.85,
    shadows: true,
    shadowMapSize: 1024,
    farShadow: 1024,
    contactAo: 'off',
    volumetric: 'heightFog',
    fxLights: 2,
    distortion: 0,
    reflection: 0,
    reliefDepth: false,
    decorDensity: 0.6,
    statueDetail: 1,
    particleScale: 0.7,
    bloom: true,
    smaa: true,
    smaaQuality: 'medium',
    textureSize: 512,
    detailSize: 256,
    objectTextureSize: 256,
    anisotropy: 8,
    detailLayer: true,
    textureBudgetMiB: 128,
  },
  high: {
    pixelRatioCap: 1,
    renderScale: 1,
    shadows: true,
    shadowMapSize: 2048,
    farShadow: 2048,
    contactAo: 'half',
    volumetric: 'beams',
    fxLights: 4,
    distortion: 0.25,
    reflection: 0,
    reliefDepth: false,
    decorDensity: 1,
    statueDetail: 1,
    particleScale: 1,
    bloom: true,
    smaa: true,
    smaaQuality: 'high',
    textureSize: 1024,
    detailSize: 512,
    objectTextureSize: 512,
    anisotropy: 16,
    detailLayer: true,
    textureBudgetMiB: 512,
  },
  ultra: {
    pixelRatioCap: 2,
    renderScale: 1,
    shadows: true,
    shadowMapSize: 4096,
    farShadow: 4096,
    contactAo: 'halfFine',
    volumetric: 'raymarch',
    fxLights: 8,
    distortion: 0.5,
    reflection: 0.5,
    reliefDepth: true,
    decorDensity: 2,
    statueDetail: 2,
    particleScale: 3,
    bloom: true,
    smaa: true,
    smaaQuality: 'ultra',
    textureSize: 2048,
    detailSize: 1024,
    objectTextureSize: 1024,
    anisotropy: 16,
    detailLayer: true,
    textureBudgetMiB: 1024,
  },
};

/** 已經有值、但效果還沒做的欄位 → 負責的計畫（調參面板標示用；做完效果就移除）。 */
export const PENDING_QUALITY_FIELDS: Readonly<Partial<Record<keyof QualityPreset, string>>> = {
  farShadow: 'M7-03',
  contactAo: 'M7-03',
  volumetric: 'M7-03',
  fxLights: 'M7-03',
  distortion: 'M7-03',
  reflection: 'M7-03',
  reliefDepth: 'M7-03',
  decorDensity: 'M7-04',
  statueDetail: 'M7-04',
  particleScale: 'M7-06',
};

export const PIXEL_RATIO_RANGE = { min: 1, max: 4 } as const;
export const FX_LIGHT_RANGE = { min: 2, max: 8 } as const;
export const DECOR_DENSITY_RANGE = { min: 0, max: 3 } as const;
export const STATUE_DETAIL_RANGE = { min: 0, max: 2 } as const;
export const PARTICLE_SCALE_RANGE = { min: 0.1, max: 4 } as const;

export const RENDER_SCALE_RANGE = { min: 0.5, max: 1 } as const;
export const SHADOW_MAP_RANGE = { min: 512, max: 4096 } as const;
export const TEXTURE_SIZE_RANGE = { min: 256, max: 2048 } as const;
export const DETAIL_SIZE_RANGE = { min: 128, max: 1024 } as const;
export const OBJECT_TEXTURE_RANGE = { min: 128, max: 1024 } as const;
export const ANISOTROPY_RANGE = { min: 1, max: 16 } as const;

/** 最接近的 2 的次方（夾在範圍內）。 */
export function nearestPowerOfTwo(x: number, min: number, max: number): number {
  if (!Number.isFinite(x) || x <= 0) return min;
  const p = 2 ** Math.round(Math.log2(x));
  return Math.min(max, Math.max(min, p));
}

/** 數值夾在範圍內；不是有限數時用 fallback。 */
function within(x: number, range: Readonly<{ min: number; max: number }>, fallback: number): number {
  return Number.isFinite(x) ? Math.min(range.max, Math.max(range.min, x)) : fallback;
}

/** 選項清單中的值；不在清單時用 fallback。 */
function oneOf<T>(x: T, options: readonly T[], fallback: T): T {
  return options.includes(x) ? x : fallback;
}

/** 清單中最接近的數值；不是有限數時用第一個（0 = 關閉）。 */
function nearestOf(x: number, options: readonly number[]): number {
  if (!Number.isFinite(x)) return options[0]!;
  return options.reduce((best, o) => (Math.abs(o - x) < Math.abs(best - x) ? o : best));
}

/** 取得等級的預設（複製並夾住數值；未知等級視為 high）。 */
export function resolveQualityPreset(
  level: string,
  table: Readonly<Record<QualityLevel, QualityPreset>> = QUALITY_PRESETS,
): QualityPreset {
  const src = (QUALITY_LEVELS as readonly string[]).includes(level) ? table[level as QualityLevel] : table.high;
  const smaaQuality = oneOf(src.smaaQuality, SMAA_QUALITIES, 'high');
  return {
    pixelRatioCap: within(src.pixelRatioCap, PIXEL_RATIO_RANGE, 1),
    renderScale: within(src.renderScale, RENDER_SCALE_RANGE, 1),
    shadows: Boolean(src.shadows),
    shadowMapSize: nearestPowerOfTwo(src.shadowMapSize, SHADOW_MAP_RANGE.min, SHADOW_MAP_RANGE.max),
    farShadow: src.farShadow > 0 ? nearestPowerOfTwo(src.farShadow, SHADOW_MAP_RANGE.min, SHADOW_MAP_RANGE.max) : 0,
    contactAo: oneOf(src.contactAo, CONTACT_AO_MODES, 'off'),
    volumetric: oneOf(src.volumetric, VOLUMETRIC_MODES, 'off'),
    fxLights: Math.round(within(src.fxLights, FX_LIGHT_RANGE, FX_LIGHT_RANGE.min)),
    distortion: nearestOf(src.distortion, BUFFER_SCALES),
    reflection: nearestOf(src.reflection, BUFFER_SCALES),
    reliefDepth: Boolean(src.reliefDepth),
    decorDensity: within(src.decorDensity, DECOR_DENSITY_RANGE, 1),
    statueDetail: Math.round(within(src.statueDetail, STATUE_DETAIL_RANGE, 1)),
    particleScale: within(src.particleScale, PARTICLE_SCALE_RANGE, 1),
    bloom: Boolean(src.bloom),
    smaa: Boolean(src.smaa),
    smaaQuality,
    textureSize: nearestPowerOfTwo(src.textureSize, TEXTURE_SIZE_RANGE.min, TEXTURE_SIZE_RANGE.max),
    detailSize: nearestPowerOfTwo(src.detailSize, DETAIL_SIZE_RANGE.min, DETAIL_SIZE_RANGE.max),
    objectTextureSize: nearestPowerOfTwo(src.objectTextureSize, OBJECT_TEXTURE_RANGE.min, OBJECT_TEXTURE_RANGE.max),
    anisotropy: Number.isFinite(src.anisotropy) ? Math.round(Math.min(ANISOTROPY_RANGE.max, Math.max(ANISOTROPY_RANGE.min, src.anisotropy))) : 1,
    detailLayer: Boolean(src.detailLayer),
    textureBudgetMiB: Number.isFinite(src.textureBudgetMiB) && src.textureBudgetMiB > 0 ? src.textureBudgetMiB : 512,
  };
}

// ── 玩家覆寫（M1-14 設定頁「畫面」）──────────────────────
// 玩家可以個別覆寫渲染比例、陰影與 Bloom；'auto' = 跟隨畫質預設。存成字串列舉（設定 renderScale／shadows／bloom）。

export type QualityToggle = 'auto' | 'off' | 'on';
export const QUALITY_TOGGLES: readonly QualityToggle[] = ['auto', 'off', 'on'];
/** 渲染比例選項：'auto' 或 0.5–1 的比例（字串）。 */
export const RENDER_SCALE_OPTIONS = ['auto', '0.5', '0.67', '0.75', '0.85', '1'] as const;
export type RenderScaleOption = (typeof RENDER_SCALE_OPTIONS)[number];

/** 解析度（M7-02）：auto = 跟隨畫質的 pixelRatioCap、native = 螢幕的實體像素、saver = 像素比 1。渲染比例乘在後面。 */
export const RESOLUTION_OPTIONS = ['auto', 'native', 'saver'] as const;
export type ResolutionOption = (typeof RESOLUTION_OPTIONS)[number];

export interface QualityOverrides {
  quality: string;
  /** 省略時視為 'auto'。 */
  resolution?: string;
  renderScale: string;
  shadows: string;
  bloom: string;
}

/** 畫質預設套用玩家覆寫後的結果（數值已夾住）。 */
export function effectiveQuality(
  o: Readonly<QualityOverrides>,
  table: Readonly<Record<QualityLevel, QualityPreset>> = QUALITY_PRESETS,
): QualityPreset {
  const q = resolveQualityPreset(o.quality, table);
  if (o.resolution === 'native') q.pixelRatioCap = PIXEL_RATIO_RANGE.max;
  else if (o.resolution === 'saver') q.pixelRatioCap = PIXEL_RATIO_RANGE.min;
  if (o.renderScale !== 'auto') q.renderScale = within(Number(o.renderScale), RENDER_SCALE_RANGE, q.renderScale);
  if (o.shadows === 'on' || o.shadows === 'off') q.shadows = o.shadows === 'on';
  if (o.bloom === 'on' || o.bloom === 'off') q.bloom = o.bloom === 'on';
  return q;
}

/** 兩個預設中，需要重建後處理管線的欄位是否不同（Bloom、SMAA 開關或品質）。 */
export function postPassesChanged(a: QualityPreset, b: QualityPreset): boolean {
  return a.bloom !== b.bloom || a.smaa !== b.smaa || (a.smaa && a.smaaQuality !== b.smaaQuality);
}

/** 兩個預設中，程序貼圖的設定是否不同（解析度、anisotropy、細節層）。 */
export function textureSettingsChanged(a: QualityPreset, b: QualityPreset): boolean {
  return (
    a.textureSize !== b.textureSize ||
    a.detailSize !== b.detailSize ||
    a.objectTextureSize !== b.objectTextureSize ||
    a.anisotropy !== b.anisotropy ||
    a.detailLayer !== b.detailLayer
  );
}

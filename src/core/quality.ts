// 畫質預設（M1-09）：低／中／高各自的渲染比例、陰影、Bloom、SMAA；M4-01 加上程序貼圖解析度、anisotropy、細節層與貼圖記憶體預算。
// 玩家只選等級（設定 quality，存在 shardwake:settings:v1）；各等級的內容是設定資料，可在調參面板「視覺/畫質預設」調整
// （開發調校用，不存檔）。resolveQualityPreset() 把表中的值夾在合法範圍內，給渲染端直接使用。

export type QualityLevel = 'low' | 'medium' | 'high';

export const QUALITY_LEVELS: readonly QualityLevel[] = ['low', 'medium', 'high'];

export type SmaaQuality = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityPreset {
  /** 渲染比例（乘在像素比上），0.5–1。 */
  renderScale: number;
  /** 方向光陰影。 */
  shadows: boolean;
  /** 陰影貼圖邊長（像素，2 的次方，512–4096）。 */
  shadowMapSize: number;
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
    renderScale: 0.67,
    shadows: false,
    shadowMapSize: 1024,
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
    renderScale: 0.85,
    shadows: true,
    shadowMapSize: 1024,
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
    renderScale: 1,
    shadows: true,
    shadowMapSize: 2048,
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
};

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

/** 取得等級的預設（複製並夾住數值；未知等級視為 high）。 */
export function resolveQualityPreset(
  level: string,
  table: Readonly<Record<QualityLevel, QualityPreset>> = QUALITY_PRESETS,
): QualityPreset {
  const src = (QUALITY_LEVELS as readonly string[]).includes(level) ? table[level as QualityLevel] : table.high;
  const scale = Number.isFinite(src.renderScale) ? src.renderScale : 1;
  const smaaQuality: SmaaQuality = (['low', 'medium', 'high', 'ultra'] as const).includes(src.smaaQuality)
    ? src.smaaQuality
    : 'high';
  return {
    renderScale: Math.min(RENDER_SCALE_RANGE.max, Math.max(RENDER_SCALE_RANGE.min, scale)),
    shadows: Boolean(src.shadows),
    shadowMapSize: nearestPowerOfTwo(src.shadowMapSize, SHADOW_MAP_RANGE.min, SHADOW_MAP_RANGE.max),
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

export interface QualityOverrides {
  quality: string;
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
  if (o.renderScale !== 'auto') {
    const s = Number(o.renderScale);
    if (Number.isFinite(s)) q.renderScale = Math.min(RENDER_SCALE_RANGE.max, Math.max(RENDER_SCALE_RANGE.min, s));
  }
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

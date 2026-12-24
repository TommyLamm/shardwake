// 晶紋（M7-01）：貫穿場景、技能與介面的原創紋樣。24 個抽象字形，四位守序者各 6 個。
//
// 每個字形由 2–4 段構成（直線、圓弧、點），端點與圓心都落在 5 × 5 的格點上（0–4，原點在左下、y 往上）。
// 兩種用法：
//   筆畫資料 GLYPHS     浮雕貼圖、幾何（M7-04）：自己決定筆畫寬度與雕刻剖面，距離用 glyphDistance()。
//   圖集 glyphAtlas()   512 × 512 單通道的距離場（SDF）：特效環、地面標記、介面圖示。0.5 = 筆畫邊緣，> 0.5 = 筆畫裡面。
// 己方的技能環取四組各一個（playerRing()），表示玩家借用四位守序者的力量。
//
// 規則：不使用真實文字或宗教符號。新增或修改字形要重跑 scripts/glyph-check.mjs（與常見文字的相似度）並人工看過。
// 純函式、沒有亂數：同樣的資料永遠得到同樣的圖集。

export type GlyphPoint = readonly [x: number, y: number];

export type GlyphStroke =
  /** 直線。 */
  | { readonly t: 'line'; readonly a: GlyphPoint; readonly b: GlyphPoint }
  /** 圓弧：由 from 逆時針到 to（度；0 = 右、90 = 上；to > from，差 360 = 整圈）。 */
  | { readonly t: 'arc'; readonly c: GlyphPoint; readonly r: number; readonly from: number; readonly to: number }
  /** 點（實心圓，直徑為筆畫寬度的 1.5 倍）。 */
  | { readonly t: 'dot'; readonly c: GlyphPoint };

/** 四位守序者：持環者（天穹城）、沉眠者（冷卻核心）、鍛者（熔爐工區）、育者（穹頂花園）。 */
export const WARDEN_IDS = ['ringbearer', 'sleeper', 'smith', 'grower'] as const;
export type WardenId = (typeof WARDEN_IDS)[number];

export interface GlyphDef {
  /** 'ringbearer.1'–'grower.6'。 */
  readonly id: string;
  readonly warden: WardenId;
  /** 圖集中的格子（0–23）。 */
  readonly index: number;
  /** 圖樣的意象（給設計者看，遊戲裡不顯示）。 */
  readonly name: string;
  readonly strokes: readonly GlyphStroke[];
}

/** 格點的最大座標（0–GLYPH_GRID）。 */
export const GLYPH_GRID = 4;

const line = (x0: number, y0: number, x1: number, y1: number): GlyphStroke => ({ t: 'line', a: [x0, y0], b: [x1, y1] });
const arc = (x: number, y: number, r: number, from: number, to: number): GlyphStroke => ({ t: 'arc', c: [x, y], r, from, to });
const dot = (x: number, y: number): GlyphStroke => ({ t: 'dot', c: [x, y] });

const SOURCE: Readonly<Record<WardenId, readonly (readonly [name: string, ...strokes: GlyphStroke[]])[]>> = {
  // 環、缺口、刻度。
  ringbearer: [
    ['缺角環', arc(2, 2, 2, 75, 375), dot(2, 2), dot(4, 4)],
    ['上下弦', arc(2, 2, 2, 195, 345), arc(2, 2, 1, 15, 165), dot(2, 2)],
    ['錯環', arc(2, 2, 2, 105, 255), arc(2, 2, 1, -75, 75), dot(2, 2)],
    ['捧環', arc(2, 3, 1, 0, 360), arc(2, 2, 2, 195, 345)],
    ['軌環', arc(2, 2, 1, 0, 360), dot(2, 2), dot(0, 0), dot(4, 4)],
    ['渦軌', arc(2, 2, 2, 90, 360), arc(2, 2, 1, 270, 540), dot(2, 2)],
  ],
  // 垂下的弧、水平線、冰晶。
  sleeper: [
    ['垂眸', arc(2, 4, 2, 180, 360), line(0, 1, 4, 1), line(1, 0, 3, 0)],
    ['深眠', arc(2, 4, 1, 180, 360), arc(2, 4, 2.5, 210, 330), dot(2, 0)],
    ['凍階', line(0, 3, 2, 3), line(2, 1, 4, 1), dot(4, 3), dot(0, 1)],
    ['沉日', arc(2, 3, 1, 0, 180), line(0, 3, 4, 3), line(1, 2, 3, 2), dot(2, 1)],
    ['懸冰', arc(2, 2, 2, 180, 360), line(2, 4, 1, 2), line(2, 4, 3, 2)],
    ['側臥', arc(3, 3, 2, 180, 270), line(0, 0, 4, 0), dot(3, 3)],
  ],
  // 稜角、楔形、火花。
  smith: [
    ['雙峰', line(0, 2, 2, 4), line(2, 4, 4, 2), line(1, 0, 2, 1), line(2, 1, 3, 0)],
    ['澆口', line(0, 4, 1, 2), line(4, 4, 3, 2), line(1, 0, 3, 0), dot(2, 2)],
    ['錘痕', line(0, 2, 2, 4), line(1, 1, 3, 3), line(2, 0, 4, 2), dot(0, 0)],
    ['爐頂', line(0, 2, 1, 4), line(1, 4, 3, 4), line(3, 4, 4, 2), dot(2, 1)],
    ['開模', line(0, 2, 2, 4), line(2, 4, 4, 2), line(4, 2, 2, 0), dot(2, 2)],
    ['四楔', line(0, 4, 1, 3), line(4, 4, 3, 3), line(0, 0, 1, 1), line(4, 0, 3, 1)],
  ],
  // 枝、葉、果。
  grower: [
    ['果樹', arc(2, 2, 2, 15, 165), line(2, 0, 2, 2), dot(1, 1), dot(3, 1)],
    ['斜莢', arc(4, 0, 4, 90, 180), arc(0, 4, 4, 270, 360), dot(1, 1), dot(3, 3)],
    ['蕨', arc(4, 0, 4, 90, 180), dot(1, 4), dot(3, 2), dot(2, 0)],
    ['綻', arc(0, 0, 1.5, 0, 90), arc(4, 0, 1.5, 90, 180), arc(4, 4, 1.5, 180, 270), arc(0, 4, 1.5, 270, 360)],
    ['三瓣', arc(2, 3, 1, -60, 240), arc(1, 1, 1, 60, 360), arc(3, 1, 1, 180, 480)],
    ['分枝', arc(4, 4, 2.5, 180, 270), arc(0, 0, 2.5, 0, 90), dot(0, 4), dot(4, 0)],
  ],
};

export const GLYPHS: readonly GlyphDef[] = WARDEN_IDS.flatMap((warden, w) => SOURCE[warden].map(([name, ...strokes], i) => ({ id: `${warden}.${i + 1}`, warden, index: w * 6 + i, name, strokes })));

/** 某位守序者的 6 個字形。 */
export function wardenGlyphs(warden: WardenId): readonly GlyphDef[] {
  return GLYPHS.filter((g) => g.warden === warden);
}

/** 己方技能環：四組各取一個（variant 0–5 = 每組的第幾個），依持環、沉眠、鍛、育的順序。 */
export function playerRing(variant: number): readonly GlyphDef[] {
  const i = ((Math.trunc(variant) % 6) + 6) % 6;
  return WARDEN_IDS.map((_, w) => GLYPHS[w * 6 + i]!);
}

// ── 距離與點陣 ───────────────────────────────────────────

/** 筆畫寬度（格）；浮雕與圖集的預設。 */
export const GLYPH_STROKE_WIDTH = 0.42;
const DOT_SCALE = 1.5;
const RAD = Math.PI / 180;

function strokeDistance(s: GlyphStroke, x: number, y: number, half: number): number {
  if (s.t === 'dot') return Math.hypot(x - s.c[0], y - s.c[1]) - half * DOT_SCALE;
  if (s.t === 'line') {
    const dx = s.b[0] - s.a[0];
    const dy = s.b[1] - s.a[1];
    const t = Math.min(1, Math.max(0, ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - s.a[0] - dx * t, y - s.a[1] - dy * t) - half;
  }
  const px = x - s.c[0];
  const py = y - s.c[1];
  const span = s.to - s.from;
  let a = Math.atan2(py, px) / RAD - s.from;
  a -= Math.floor(a / 360) * 360;
  if (span >= 360 || a <= span) return Math.abs(Math.hypot(px, py) - s.r) - half;
  const end = (deg: number): number => Math.hypot(px - Math.cos(deg * RAD) * s.r, py - Math.sin(deg * RAD) * s.r);
  return Math.min(end(s.from), end(s.to)) - half;
}

/** 到字形筆畫邊緣的有號距離（格；負 = 在筆畫裡）。(x, y) 用格點座標。 */
export function glyphDistance(g: GlyphDef, x: number, y: number, strokeWidth = GLYPH_STROKE_WIDTH): number {
  let d = Infinity;
  for (const s of g.strokes) d = Math.min(d, strokeDistance(s, x, y, strokeWidth / 2));
  return d;
}

/** 黑白點陣（size × size，第一列 = 最上面；四周留 margin 格）。 */
export function glyphMask(g: GlyphDef, size: number, strokeWidth = GLYPH_STROKE_WIDTH, margin = 0.5): Uint8Array {
  const out = new Uint8Array(size * size);
  const span = GLYPH_GRID + margin * 2;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) if (glyphDistance(g, ((i + 0.5) / size) * span - margin, GLYPH_GRID + margin - ((j + 0.5) / size) * span, strokeWidth) <= 0) out[j * size + i] = 1;
  return out;
}

/** 兩個點陣的重疊比例（交集 ÷ 聯集）。 */
export function maskIou(a: Uint8Array, b: Uint8Array): number {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < a.length; i++) {
    inter += a[i]! & b[i]!;
    union += a[i]! | b[i]!;
  }
  return union > 0 ? inter / union : 1;
}

/** 左右對稱（以點陣比較；容許格點取樣的誤差）。 */
export function isMirrored(g: GlyphDef): boolean {
  const n = 48;
  const m = glyphMask(g, n);
  const f = m.map((_, i) => m[Math.floor(i / n) * n + (n - 1 - (i % n))]!);
  return maskIou(m, f) > 0.95;
}

// ── 圖集 ─────────────────────────────────────────────────

export const GLYPH_ATLAS = {
  size: 512,
  /** 每列與每欄的格數（5 × 5 = 25 格，最後一格空白）。 */
  cells: 5,
  /** 字形四周留白（格）：≥ 點的半徑 + range，光暈在格子邊界剛好歸零，不會被切齊或滲到隔壁。 */
  margin: 1,
  /** 距離場的範圍（格）：距離筆畫邊緣 ±range 對應 0–1。外框、光暈最寬能做到這裡。 */
  range: 0.6,
} as const;

let atlasCache: Uint8Array | null = null;

/**
 * SDF 圖集：size × size 的單通道資料，第一列 = 紋理的 v = 0（最下面；直接用在 DataTexture，不需要 flipY）。
 * 值 = 0.5 − 距離 ÷ (2 × range)，乘 255。第一次呼叫時計算（約 20–40 ms），之後共用同一份，請勿改寫。
 */
export function glyphAtlas(): Uint8Array {
  if (atlasCache) return atlasCache;
  const { size, cells, margin, range } = GLYPH_ATLAS;
  const out = new Uint8Array(size * size);
  const cell = size / cells;
  const unit = (GLYPH_GRID + margin * 2) / cell;
  for (let py = 0; py < size; py++) {
    const row = Math.min(cells - 1, Math.floor((py + 0.5) / cell));
    const y = (py + 0.5 - row * cell) * unit - margin;
    for (let px = 0; px < size; px++) {
      const col = Math.min(cells - 1, Math.floor((px + 0.5) / cell));
      const g = GLYPHS[row * cells + col];
      if (!g) continue;
      const d = glyphDistance(g, (px + 0.5 - col * cell) * unit - margin, y);
      out[py * size + px] = Math.round(255 * Math.min(1, Math.max(0, 0.5 - d / (2 * range))));
    }
  }
  atlasCache = out;
  return out;
}

/** 字形在圖集中的範圍（紋理座標；u0 < u1、v0 < v1，v 往上）。 */
export function glyphUv(index: number): { u0: number; v0: number; u1: number; v1: number } {
  const n = GLYPH_ATLAS.cells;
  const col = index % n;
  const row = Math.floor(index / n);
  return { u0: col / n, v0: row / n, u1: (col + 1) / n, v1: (row + 1) / n };
}

/** SVG 路徑（viewBox="0 0 4 4"，y 往下；stroke-linecap="round"、fill="none"）：介面圖示用。 */
export function glyphSvgPath(g: GlyphDef): string {
  const f = (n: number): string => String(Math.round(n * 1000) / 1000);
  const p = (x: number, y: number): string => `${f(x)} ${f(GLYPH_GRID - y)}`;
  return g.strokes
    .map((s) => {
      if (s.t === 'line') return `M${p(...s.a)}L${p(...s.b)}`;
      if (s.t === 'dot') return `M${p(...s.c)}h0.001`;
      const at = (deg: number): string => p(s.c[0] + Math.cos(deg * RAD) * s.r, s.c[1] + Math.sin(deg * RAD) * s.r);
      const mid = (s.from + s.to) / 2;
      return `M${at(s.from)}A${s.r} ${s.r} 0 0 0 ${at(mid)}A${s.r} ${s.r} 0 0 0 ${at(s.to)}`;
    })
    .join('');
}

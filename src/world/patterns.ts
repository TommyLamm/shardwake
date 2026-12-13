// 程序圖樣的純函式（M1-09 起；M4-01 擴充並搬出 Textures.ts，讓 Web Worker 不必載入 Three.js）。
// - 每個圖樣輸出四層（generatePattern）：albedo（sRGB，乘材質底色）、surface（G = 粗糙度倍率、B = 金屬度倍率）、
//   normal（高度圖中央差分）、glow（發光遮罩，sRGB 編碼的灰階）。
// - M4-01 通道打包（packLayers）：A = albedo RGB + 粗糙度（alpha 為線性）、B = 法線 XY + 金屬度 + 發光遮罩；
//   每個圖樣只要 2 張貼圖、2 次取樣（原本 4 張）。著色器在 world/SurfaceShader.ts 解開。
// - 細節層（kind 'detail'）：RG = 細節法線 XY、B = 粗糙度變化（128 = 不變）、A = 細刮痕遮罩（線性，單張）。
// - 全部圖樣在 tile 邊界無縫：格線、面板與雜訊都以 tile 為週期（雜訊的格點座標取模）。
// - 生成以 generator 函式逐列 yield（generatePatternSteps），主執行緒備援可以分批執行、不產生長任務；
//   Worker 與 generatePattern() 用同一個 generator 跑到底，像素完全相同。
// - 標誌字樣（編號、警示標語、廠商標記）用內建 5 × 7 點陣字型（純資料），不需要 Canvas 與字型，Worker 內也能生成。
import { GREYBOX_CONFIG, makeGridPixels, type GreyboxConfig } from '@/world/Greybox';

/** 預設 tile 尺寸（m；與 LevelBuilder 的世界 UV 相同）。 */
export const DEFAULT_TILE_METERS = GREYBOX_CONFIG.tileMeters;

/** 標誌字樣（印在面板角落的編號、警示標語、廠商標記）；數值為 0 時不畫。 */
export interface StencilFields {
  /** 每塊面板印字的機率（0–1）。 */
  stencilChance?: number;
  /** 字高（m）。 */
  stencilHeight?: number;
  /** 字的暗化比例（0–1）。 */
  stencilLevel?: number;
}

/** 金屬面板：接縫凹槽、倒角高光、角落螺栓、每片亮度變化；可加細格線與發光線、標誌字樣。 */
export interface PanelPattern extends StencilFields {
  kind: 'panel';
  /** 面板尺寸（m，需能整除 tileMeters）。 */
  panelW: number;
  panelH: number;
  /** 接縫寬（m）。 */
  seamWidth: number;
  /** 細格線間距（m，0 = 無；保留速度感）。 */
  gridMeters: number;
  /** 細格線寬（m）與亮度增量。 */
  gridWidth: number;
  gridLevel: number;
  /** 底色亮度（0–1）與每片面板的亮度變化（±）。 */
  base: number;
  variation: number;
  /** 細雜訊（±）。 */
  noise: number;
  /** 角落螺栓（0 = 無）：與角落距離（m）與半徑（m）。 */
  boltInset: number;
  boltRadius: number;
  /** 發光線：在 tile 邊界（每 tileMeters）畫線，寬度（m，0 = 無）。 */
  glowWidth: number;
  /** 面板接縫也發光的比例（0–1，乘在接縫遮罩上）。 */
  seamGlow: number;
  /** 接縫的暗化比例（0–1；M1-09 為 0.55，亮底上加深接縫）。 */
  seamDark: number;
  /** 發光線下的底色倍率（1 = 不變；亮底上 < 1，讓低強度的有色發光線看得出顏色，M2-00）。 */
  glowAlbedo: number;
  /** 法線強度。 */
  bump: number;
  /** 粗糙度倍率：面板／接縫。 */
  roughPanel: number;
  roughSeam: number;
  seed: number;
}

/** 六角網格：邊線、偶爾填滿的格子；邊線可發光。 */
export interface HexPattern {
  kind: 'hex';
  /** 每 tile 的六角格欄數（x 方向週期數）；y 方向自動取最接近的整數讓格子近似正六角形。 */
  columns: number;
  /** 邊線寬（以格子半徑 1 為單位，約 0–0.2）。 */
  lineWidth: number;
  base: number;
  lineLevel: number;
  /** 填滿較亮的格子比例。 */
  fillChance: number;
  fillLevel: number;
  noise: number;
  /** 邊線發光強度（0–1）。 */
  lineGlow: number;
  bump: number;
  roughPanel: number;
  roughSeam: number;
  seed: number;
}

/** 45° 危險條紋（彩色）。 */
export interface HazardPattern {
  kind: 'hazard';
  /** 條紋週期（m，tileMeters 需為其整數倍）。 */
  period: number;
  /** 亮色所占比例。 */
  duty: number;
  colorA: number;
  colorB: number;
  /** 磨損雜訊。 */
  wear: number;
  /** 亮色條紋的發光強度（0–1）。 */
  glow: number;
  seed: number;
}

/** 發光線條遮罩：間距 spacing 的格線（albedo 為白、glow 為線）。 */
export interface LinesPattern {
  kind: 'lines';
  spacing: number;
  width: number;
  /** 線外的亮度（0–1）。 */
  base: number;
}

/** M1-04 的灰盒格線（保留給除錯與比較）。 */
export interface GridPattern {
  kind: 'grid';
  config?: Partial<GreyboxConfig>;
}

/** 磨損金屬（M4-01）：大片鋼板、接縫、邊緣磨亮、使用刮痕與少量污漬；可選接縫發光。 */
export interface WornPattern extends StencilFields {
  kind: 'worn';
  /** 鋼板尺寸（m，需能整除 tile）。 */
  panelW: number;
  panelH: number;
  seamWidth: number;
  base: number;
  variation: number;
  noise: number;
  /** 刮痕：每平方公尺的數量、長度（m）、亮度增量。 */
  scratchDensity: number;
  scratchLength: number;
  scratchLevel: number;
  /** 鋼板邊緣磨亮的寬度（m）與亮度增量。 */
  edgeWear: number;
  edgeWearLevel: number;
  /** 污漬（0–1，暗化比例）。 */
  dirt: number;
  seamGlow: number;
  seamDark: number;
  bump: number;
  roughPanel: number;
  roughSeam: number;
  /** 圖樣代表的尺寸（m；省略 = tile，物件表面用較小的值）。 */
  tile?: number;
  seed: number;
}

/** 格柵與通風口（M4-01）：面板上排列的百葉通風口（斜片 + 深色縫隙）與外框。 */
export interface VentPattern {
  kind: 'vent';
  /** 每 tile 的通風口欄數與列數。 */
  cols: number;
  rows: number;
  /** 通風口外框寬（m）與通風口離格子邊緣的留白（m）。 */
  frame: number;
  margin: number;
  /** 百葉片間距（m）與縫隙比例（0–1）。 */
  slat: number;
  gap: number;
  base: number;
  variation: number;
  noise: number;
  /** 縫隙暗化（0–1）。 */
  depthDark: number;
  seamWidth: number;
  seamDark: number;
  bump: number;
  roughPanel: number;
  roughSeam: number;
  seed: number;
}

/** 管線與電纜槽（M4-01）：沿 u 方向的水平管線（半徑不同）、管夾、背板槽；部分管線上有發光的能量線。 */
export interface PipesPattern {
  kind: 'pipes';
  /** 每 tile 的管線數。 */
  count: number;
  /** 管線半徑範圍（m）。 */
  minRadius: number;
  maxRadius: number;
  /** 管夾間距（m，需能整除 tile）。 */
  clampSpacing: number;
  base: number;
  variation: number;
  noise: number;
  /** 背板槽的亮度（0–1，乘底色）。 */
  trayLevel: number;
  /** 管線帶發光線的機率與線寬（m）。 */
  glowChance: number;
  glowWidth: number;
  bump: number;
  roughPanel: number;
  roughSeam: number;
  seed: number;
}

/** 混凝土與裂紋地面（M4-01，給錨點站與晴空市區）：雜訊、氣孔、裂紋、伸縮縫；可加速度感格線與 tile 邊界發光線。 */
export interface ConcretePattern {
  kind: 'concrete';
  base: number;
  variation: number;
  noise: number;
  /** 氣孔密度（0–1）。 */
  pores: number;
  /** 伸縮縫間距與寬（m）。 */
  jointSpacing: number;
  jointWidth: number;
  /** 裂紋量（0–1）與寬（m）。 */
  crack: number;
  crackWidth: number;
  gridMeters: number;
  gridWidth: number;
  gridLevel: number;
  glowWidth: number;
  glowAlbedo: number;
  bump: number;
  roughPanel: number;
  roughSeam: number;
  seed: number;
}

/** 細節層（M4-01）：高頻的細節法線、粗糙度變化與細刮痕，以較小的尺度重複（單張線性貼圖）。 */
export interface DetailPattern {
  kind: 'detail';
  /** 一張細節貼圖代表的尺寸（m）。 */
  tile: number;
  /** 顆粒雜訊（0–1）。 */
  grain: number;
  /** 拉絲紋（0–1）。 */
  brushed: number;
  /** 細刮痕密度（每平方公尺）與長度（m）。 */
  scratchDensity: number;
  scratchLength: number;
  bump: number;
  seed: number;
}

/** 槍模表面（M4-01）：拉絲、刮痕、刻字與序號；knurl > 0 時改成菱形滾花（握把）。 */
export interface GunPattern {
  kind: 'gun';
  tile: number;
  base: number;
  variation: number;
  brushed: number;
  scratchDensity: number;
  scratchLength: number;
  scratchLevel: number;
  /** 刻字（序號）每格的機率（0–1）。 */
  engrave: number;
  /** 滾花（0 = 無、1 = 整張）。 */
  knurl: number;
  /** 滾花菱形間距（m）。 */
  knurlPitch: number;
  bump: number;
  roughPanel: number;
  roughSeam: number;
  seed: number;
}

/** 帷幕牆立面（M4-03，晴空市區的高樓）：窗格（深色玻璃，上亮下暗的天空反射）、白色直櫺與樓板帶、偶爾拉下的百葉、
 * 樓板帶上的青色細燈。玻璃與框架分開粗糙度與金屬度（打包在 A 的 alpha 與 B 的金屬度）。 */
export interface FacadePattern {
  kind: 'facade';
  /** 窗格寬（m，需能整除 tile）與樓層高（m，需能整除 tile）。 */
  bayW: number;
  floorH: number;
  /** 直櫺寬與樓板帶高（m）。 */
  mullion: number;
  spandrel: number;
  /** 框架亮度（0–1）。 */
  base: number;
  /** 玻璃顏色（sRGB hex）與每片亮度變化（±）。 */
  glassColor: number;
  glassVariation: number;
  /** 玻璃的天空反射漸層（上緣變亮的比例）。 */
  reflect: number;
  /** 拉下百葉的窗格比例（較亮、粗糙）。 */
  blinds: number;
  /** 樓板帶上青色燈線的比例與線寬（m）。 */
  glowChance: number;
  glowWidth: number;
  bump: number;
  /** 粗糙度倍率：框架／玻璃；金屬度倍率：框架／玻璃。 */
  roughPanel: number;
  roughGlass: number;
  metalPanel: number;
  metalGlass: number;
  seed: number;
}

export type PatternSpec =
  | PanelPattern
  | HexPattern
  | HazardPattern
  | LinesPattern
  | GridPattern
  | WornPattern
  | VentPattern
  | PipesPattern
  | ConcretePattern
  | DetailPattern
  | GunPattern
  | FacadePattern;

export type PatternKind = PatternSpec['kind'];

export interface PatternPixels {
  size: number;
  /** RGBA，sRGB。 */
  albedo: Uint8Array;
  /** RGBA：R = 1、G = 粗糙度倍率、B = 金屬度倍率（線性）。 */
  surface: Uint8Array;
  /** RGBA：切線空間法線。 */
  normal: Uint8Array;
  /** RGBA：發光遮罩（灰階，sRGB）。 */
  glow: Uint8Array;
  /** glow 是否有任何非零像素。 */
  hasGlow: boolean;
}

/** 打包後的像素（M4-01）：A = albedo + 粗糙度（sRGB 色彩、線性 alpha）；B = 法線 XY + 金屬度 + 發光（全部線性，發光已解碼）。細節層只有 A（線性）。 */
export interface PackedPixels {
  size: number;
  a: Uint8Array;
  b: Uint8Array | null;
  /** A 的 RGB 是否為線性（細節層）；否則為 sRGB。 */
  aLinear: boolean;
  hasGlow: boolean;
}

// ── 小工具 ─────────────────────────────────────────────

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function mod(a: number, n: number): number {
  const r = a % n;
  return r < 0 ? r + n : r;
}

/** 整數雜湊 → [0, 1)。 */
export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// 生成用的查表快取（M4-01 效能）：雜訊格點、刮痕線段、Voronoi 特徵點都是 hash2 的結果，每個 (參數, 種子) 先算一次存成
// Float64Array（與直接呼叫 hash2 的數值完全相同，結果不變），1024 px 的圖樣生成時間約減少一半以上。
// 格點表以數字 key 的 Map 快取（上限 100 萬個數值，約 8 MB，超過時清掉）；刮痕與 Voronoi 每個圖樣只用一組參數，
// 用單格記憶（參數相同就重用）。Worker 與主執行緒各自一份。
interface Lattice {
  p: number;
  seed: number;
  t: Float64Array;
}
const lattices = new Map<number, Lattice>();
let latticeValues = 0;

/** 週期 p、種子 seed 的格點值表（索引 y * p + x）。 */
function latticeTable(p: number, seed: number): Float64Array {
  const key = p * 4194304 + (seed & 0x3fffff);
  const hit = lattices.get(key);
  if (hit && hit.p === p && hit.seed === seed) return hit.t;
  if (latticeValues + p * p > 1_000_000) {
    lattices.clear();
    latticeValues = 0;
  }
  const t = new Float64Array(p * p);
  for (let y = 0; y < p; y++) for (let x = 0; x < p; x++) t[y * p + x] = hash2(x, y, seed);
  lattices.set(key, { p, seed, t });
  latticeValues += p * p;
  return t;
}

let scratchMemo: { key: readonly number[]; t: Float64Array } | null = null;
let voronoiMemo: { cells: number; seed: number; t: Float64Array } | null = null;

function sameKey(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** 週期性值雜訊：x、y 以格點為單位，period 為格點數（整數），在 period 處無縫。 */
export function periodicNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const p = Math.max(1, Math.round(period));
  return latticeNoise(latticeTable(p, seed), p, xi, yi, fx, fy);
}

function latticeNoise(t: Float64Array, p: number, xi: number, yi: number, fx: number, fy: number): number {
  const x0 = mod(xi, p);
  const y0 = mod(yi, p);
  const x1 = x0 + 1 === p ? 0 : x0 + 1;
  const y1 = y0 + 1 === p ? 0 : y0 + 1;
  const a = t[y0 * p + x0]!;
  const b = t[y0 * p + x1]!;
  const c = t[y1 * p + x0]!;
  const d = t[y1 * p + x1]!;
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** 週期性 fbm（0–1）：u、v 為 tile 內的比例（0–1），base 為最低頻的格點數。 */
export function periodicFbm(u: number, v: number, base: number, octaves: number, seed: number): number {
  const tabs = fbmTables(base, octaves, seed);
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = Math.max(1, Math.round(base));
  for (let o = 0; o < octaves; o++) {
    const x = u * f;
    const y = v * f;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let fx = x - xi;
    let fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    sum += latticeNoise(tabs[o]!, f, xi, yi, fx, fy) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// fbm 的各層格點表（最近使用的 8 組參數，線性搜尋，不建字串 key）。
const fbmCache: { base: number; octaves: number; seed: number; tabs: Float64Array[] }[] = [];

function fbmTables(base: number, octaves: number, seed: number): Float64Array[] {
  for (const e of fbmCache) if (e.base === base && e.octaves === octaves && e.seed === seed) return e.tabs;
  const tabs: Float64Array[] = [];
  let f = Math.max(1, Math.round(base));
  for (let o = 0; o < octaves; o++) {
    tabs.push(latticeTable(f, seed + o * 101));
    f *= 2;
  }
  if (fbmCache.length >= 8) fbmCache.shift();
  fbmCache.push({ base, octaves, seed, tabs });
  return tabs;
}

/** 線覆蓋率：距離 d（m）在線寬 w（m）內為 1，邊緣以 1 像素（px m）淡出。 */
function lineMask(d: number, w: number, px: number): number {
  if (w <= 0) return 0;
  return clamp01((w / 2 + px / 2 - d) / Math.max(px, 1e-9));
}

/** 到最近的週期格線的距離（m）。 */
function distToLine(m: number, spacing: number): number {
  const r = m / spacing;
  return Math.abs(r - Math.round(r)) * spacing;
}

function toByte(v: number): number {
  return Math.round(clamp01(v) * 255);
}

/** 點到線段的距離。 */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? clamp01(((px - ax) * vx + (py - ay) * vy) / len2) : 0;
  const dx = px - (ax + vx * t);
  const dy = py - (ay + vy * t);
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * 無縫刮痕：tile 分成 cells × cells 格，每格 count 條線段（長度 ≤ 格寬），查 3 × 3 鄰格（索引取模）。
 * 回傳 0–1 覆蓋率。u、v、tile 單位為 m；angleBias 0 = 任意方向、1 = 幾乎水平。
 */
function scratchMask(
  u: number,
  v: number,
  tile: number,
  density: number,
  length: number,
  width: number,
  px: number,
  seed: number,
  angleBias = 0.3,
): number {
  if (density <= 0 || length <= 0) return 0;
  const cells = Math.max(1, Math.round(tile / Math.max(length, 1e-3)));
  const cw = tile / cells;
  const perCell = Math.max(1, Math.round(density * cw * cw));
  // 每格每條線段：[作用中, 起點 x 比例, 起點 y 比例, cos·len, sin·len, 強度]（hash2 的結果先查表）。
  const STRIDE = 6;
  const memoKey = [cells, perCell, density, cw, seed, angleBias];
  if (!scratchMemo || !sameKey(scratchMemo.key, memoKey)) {
    const t = new Float64Array(cells * cells * perCell * STRIDE);
    for (let hy = 0; hy < cells; hy++) {
      for (let hx = 0; hx < cells; hx++) {
        for (let k = 0; k < perCell; k++) {
          const s = seed + k * 7919;
          const o = ((hy * cells + hx) * perCell + k) * STRIDE;
          const active = hash2(hx, hy, s + 3) > Math.min(1, density * cw * cw) ? 0 : 1;
          const r = hash2(hx, hy, s + 2);
          const ang = (r - 0.5) * Math.PI * (1 - angleBias * 0.85);
          const len = cw * (0.35 + 0.6 * hash2(hy, hx, s + 5));
          t[o] = active;
          t[o + 1] = hash2(hx, hy, s);
          t[o + 2] = hash2(hx, hy, s + 1);
          t[o + 3] = Math.cos(ang) * len;
          t[o + 4] = Math.sin(ang) * len;
          t[o + 5] = 0.55 + 0.45 * hash2(hx, hy, s + 9);
        }
      }
    }
    scratchMemo = { key: memoKey, t };
  }
  const segs = scratchMemo.t;
  const reach = cw * 0.96 + width + px;
  const cx = Math.floor(u / cw);
  const cy = Math.floor(v / cw);
  let best = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = cx + i;
      const gy = cy + j;
      const hx = mod(gx, cells);
      const hy = mod(gy, cells);
      for (let k = 0; k < perCell; k++) {
        const o = ((hy * cells + hx) * perCell + k) * STRIDE;
        if (segs[o] === 0) continue;
        const ox = (gx + segs[o + 1]!) * cw;
        const oy = (gy + segs[o + 2]!) * cw;
        // 線段長度 ≤ 0.95 格寬：起點太遠時不可能覆蓋（省掉距離計算）。
        if (Math.abs(u - ox) > reach || Math.abs(v - oy) > reach) continue;
        const d = segDist(u, v, ox, oy, ox + segs[o + 3]!, oy + segs[o + 4]!);
        const m = lineMask(d, width, px) * segs[o + 5]!;
        if (m > best) best = m;
      }
    }
  }
  return best;
}

// ── 5 × 7 點陣字型（標誌字樣）─────────────────────────────

const FONT: Record<string, readonly number[]> = {
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x11, 0x19, 0x15, 0x13, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0a],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x11, 0x0a, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  '-': [0, 0, 0, 0x1f, 0, 0, 0],
  '/': [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
  // 廠商標記：▲（三角）與 »（雙箭頭）。
  '^': [0x00, 0x04, 0x0e, 0x0e, 0x1f, 0x1f, 0x00],
  '>': [0x14, 0x0a, 0x05, 0x05, 0x0a, 0x14, 0x00],
  ' ': [0, 0, 0, 0, 0, 0, 0],
};

/** 警示標語與廠商標記（編號另外依面板座標產生）。 */
export const STENCIL_WORDS: readonly string[] = ['CAUTION', 'NO STEP', 'HIGH VOLT', 'KEEP CLEAR', '^ SHARDWAKE', '> CYROS', 'LOAD 2T', 'VENT', 'GRID SW'];

/** 字串在點陣字型中的寬度（字格數，每字 6 格含間距）。 */
export function stencilWidth(text: string): number {
  return Math.max(0, text.length * 6 - 1);
}

/** 字格 (gx, gy) 是否有墨（gx 0..，gy 0 = 最上列）。 */
export function stencilInk(text: string, gx: number, gy: number): boolean {
  if (gy < 0 || gy > 6 || gx < 0) return false;
  const ci = Math.floor(gx / 6);
  const cx = gx - ci * 6;
  if (ci >= text.length || cx > 4) return false;
  const rows = FONT[text[ci]!] ?? FONT[' ']!;
  return ((rows[gy]! >> (4 - cx)) & 1) === 1;
}

/** 面板編號：例如 "C-07"（依面板座標與種子，可重現）。 */
export function panelCode(i: number, j: number, seed: number): string {
  const letter = String.fromCharCode(65 + Math.floor(hash2(i, j, seed + 41) * 26));
  const num = String(1 + Math.floor(hash2(j, i, seed + 43) * 98)).padStart(2, '0');
  return `${letter}-${num}`;
}

/** 面板內的標誌字樣覆蓋率（du、dv 為面板內座標 m，dv 往上為正；0–1，2 × 2 超取樣）。 */
function stencilCoverage(
  du: number,
  dv: number,
  pw: number,
  ph: number,
  i: number,
  j: number,
  f: StencilFields,
  px: number,
  seed: number,
): number {
  const chance = f.stencilChance ?? 0;
  const h = f.stencilHeight ?? 0;
  if (chance <= 0 || h <= 0) return 0;
  if (hash2(i, j, seed + 31) >= chance) return 0;
  const r = hash2(i, j, seed + 37);
  const text = r < 0.6 ? panelCode(i, j, seed) : STENCIL_WORDS[Math.floor(hash2(j, i, seed + 39) * STENCIL_WORDS.length)]!;
  const cell = h / 7;
  const w = stencilWidth(text) * cell;
  const inset = Math.max(h * 0.6, 0.04);
  if (w + inset * 2 > pw || h + inset * 2 > ph) return 0;
  // 左上角（dv 大 = 上方）。
  const x0 = inset;
  const top = ph - inset;
  if (du < x0 - px || du > x0 + w + px || dv > top + px || dv < top - h - px) return 0;
  let ink = 0;
  for (let sy = 0; sy < 2; sy++) {
    for (let sx = 0; sx < 2; sx++) {
      const su = du + (sx - 0.5) * px * 0.5;
      const sv = dv + (sy - 0.5) * px * 0.5;
      const gx = Math.floor((su - x0) / cell);
      const gy = Math.floor((top - sv) / cell);
      if (stencilInk(text, gx, gy)) ink += 0.25;
    }
  }
  return ink;
}

// ── 法線 ───────────────────────────────────────────────

/** 由高度圖（可重複貼）以中央差分產生法線貼圖。 */
export function heightToNormal(height: Float32Array, size: number, strength: number, out?: Uint8Array): Uint8Array {
  const data = out ?? new Uint8Array(size * size * 4);
  const it = heightToNormalSteps(height, size, strength, data);
  while (!it.next().done) {
    /* 跑到底 */
  }
  return data;
}

function* heightToNormalSteps(height: Float32Array, size: number, strength: number, data: Uint8Array): Generator<void, void> {
  for (let y = 0; y < size; y++) {
    const y0 = ((y - 1 + size) % size) * size;
    const y1 = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const x0 = (x - 1 + size) % size;
      const x1 = (x + 1) % size;
      const dx = (height[y * size + x1]! - height[y * size + x0]!) * 0.5 * strength;
      const dy = (height[y1 + x]! - height[y0 + x]!) * 0.5 * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = toByte(-dx * inv * 0.5 + 0.5);
      data[i + 1] = toByte(-dy * inv * 0.5 + 0.5);
      data[i + 2] = toByte(inv * 0.5 + 0.5);
      data[i + 3] = 255;
    }
    if ((y & 7) === 7) yield;
  }
}

interface Layers {
  size: number;
  albedo: Uint8Array;
  surface: Uint8Array;
  glow: Uint8Array;
  height: Float32Array;
  hasGlow: boolean;
}

function allocLayers(size: number): Layers {
  const n = size * size;
  return {
    size,
    albedo: new Uint8Array(n * 4),
    surface: new Uint8Array(n * 4),
    glow: new Uint8Array(n * 4),
    height: new Float32Array(n),
    hasGlow: false,
  };
}

function writePixel(L: Layers, i: number, r: number, g: number, b: number, rough: number, metal: number, glow: number): void {
  const j = i * 4;
  L.albedo[j] = toByte(r);
  L.albedo[j + 1] = toByte(g);
  L.albedo[j + 2] = toByte(b);
  L.albedo[j + 3] = 255;
  L.surface[j] = 255;
  L.surface[j + 1] = toByte(rough);
  L.surface[j + 2] = toByte(metal);
  L.surface[j + 3] = 255;
  const gb = toByte(glow);
  L.glow[j] = gb;
  L.glow[j + 1] = gb;
  L.glow[j + 2] = gb;
  L.glow[j + 3] = 255;
  if (gb > 0) L.hasGlow = true;
}

// ── 圖樣 ───────────────────────────────────────────────

/** 列迴圈：每 8 列 yield 一次（主執行緒備援分批用）。 */
function* rows(size: number, fn: (y: number) => void): Generator<void, void> {
  for (let y = 0; y < size; y++) {
    fn(y);
    if ((y & 7) === 7) yield;
  }
}

function* panelPixels(p: PanelPattern, L: Layers, tile: number): Generator<void, void> {
  const size = L.size;
  const px = tile / size;
  const cols = Math.max(1, Math.round(tile / p.panelW));
  const rowsN = Math.max(1, Math.round(tile / p.panelH));
  const pw = tile / cols;
  const ph = tile / rowsN;
  yield* rows(size, (y) => {
    const v = (y + 0.5) * px;
    const j = Math.floor(v / ph);
    const dv = v - j * ph;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const i = Math.floor(u / pw);
      const du = u - i * pw;
      const edge = Math.min(du, pw - du, dv, ph - dv);
      const seam = lineMask(edge, p.seamWidth, px);
      // 倒角：接縫外側 1.5 倍接縫寬的範圍略亮（上、右側）略暗（下、左側），配合法線看起來有厚度。
      const bevel = 1 - smooth(p.seamWidth * 0.5, p.seamWidth * 2, edge);
      const ci = mod(i, cols);
      const cj = mod(j, rowsN);
      const cell = hash2(ci, cj, p.seed);
      let a = p.base + (cell - 0.5) * 2 * p.variation;
      a += (hash2(x, y, p.seed + 7) - 0.5) * 2 * p.noise;
      let h = 1 - seam;
      h -= bevel * 0.15;
      if (p.gridMeters > 0) {
        const g = Math.max(lineMask(distToLine(u, p.gridMeters), p.gridWidth, px), lineMask(distToLine(v, p.gridMeters), p.gridWidth, px));
        a += g * p.gridLevel;
      }
      if (p.boltRadius > 0) {
        const bx = Math.min(Math.abs(du - p.boltInset), Math.abs(pw - p.boltInset - du));
        const by = Math.min(Math.abs(dv - p.boltInset), Math.abs(ph - p.boltInset - dv));
        const bd = Math.hypot(bx, by);
        const bolt = 1 - smooth(p.boltRadius - px, p.boltRadius + px, bd);
        a += bolt * 0.12;
        h += bolt * 0.35;
      }
      const ink = stencilCoverage(du, dv, pw, ph, ci, cj, p, px, p.seed);
      a *= 1 - ink * (p.stencilLevel ?? 0);
      a *= 1 - seam * p.seamDark;
      const tileEdge = Math.min(distToLine(u, tile), distToLine(v, tile));
      const glowLine = lineMask(tileEdge, p.glowWidth, px);
      a *= 1 + (p.glowAlbedo - 1) * glowLine;
      const glow = Math.max(glowLine, seam * p.seamGlow);
      const idx = y * size + x;
      L.height[idx] = h;
      writePixel(L, idx, a, a, a, p.roughPanel + (cell - 0.5) * 0.1 + seam * (p.roughSeam - p.roughPanel) + ink * 0.08, 1, glow);
    }
  });
}

/** 六角格：回傳 (到邊線的距離, 格子 id x, 格子 id y)。p 的單位：x 週期 1、y 週期 √3（格子外接圓半徑約 0.577）。 */
export function hexCell(px: number, py: number): { edge: number; cx: number; cy: number } {
  const rx = 1;
  const ry = Math.sqrt(3);
  const ax = (((px % rx) + rx) % rx) - rx / 2;
  const ay = (((py % ry) + ry) % ry) - ry / 2;
  const bx = ((((px - rx / 2) % rx) + rx) % rx) - rx / 2;
  const by = ((((py - ry / 2) % ry) + ry) % ry) - ry / 2;
  const useA = ax * ax + ay * ay < bx * bx + by * by;
  const gx = useA ? ax : bx;
  const gy = useA ? ay : by;
  const cx = px - gx;
  const cy = py - gy;
  // 尖頂六角形：到中心的「六角距離」，邊線在 0.5。
  const qx = Math.abs(gx);
  const qy = Math.abs(gy);
  const d = Math.max(qx * 0.5 + qy * (Math.sqrt(3) / 2), qx);
  return { edge: 0.5 - d, cx, cy };
}

function* hexPixels(p: HexPattern, L: Layers): Generator<void, void> {
  const size = L.size;
  const cols = Math.max(1, Math.round(p.columns));
  const rowsN = Math.max(1, Math.round(cols / Math.sqrt(3)));
  const pxUnits = cols / size; // 一個像素在 p 空間的寬度（x）
  yield* rows(size, (y) => {
    const py = ((y + 0.5) / size) * rowsN * Math.sqrt(3);
    for (let x = 0; x < size; x++) {
      const pxp = ((x + 0.5) / size) * cols;
      const c = hexCell(pxp, py);
      const line = lineMask(c.edge, p.lineWidth, pxUnits * 1.5);
      const idX = Math.round(c.cx * 2);
      const idY = Math.round((c.cy * 2) / Math.sqrt(3));
      const wrapX = mod(idX, cols * 2);
      const wrapY = mod(idY, rowsN * 2);
      const r = hash2(wrapX, wrapY, p.seed);
      const fill = r < p.fillChance ? 1 : 0;
      let a = p.base + fill * p.fillLevel + (hash2(x, y, p.seed + 3) - 0.5) * 2 * p.noise;
      a += line * (p.lineLevel - a);
      const idx = y * size + x;
      L.height[idx] = 1 - line * 0.8 + fill * 0.1;
      writePixel(L, idx, a, a, a, p.roughPanel + line * (p.roughSeam - p.roughPanel), 1, line * p.lineGlow);
    }
  });
}

function rgb(hex: number): [number, number, number] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

function* hazardPixels(p: HazardPattern, L: Layers, tile: number): Generator<void, void> {
  const size = L.size;
  const px = tile / size;
  const period = tile / Math.max(1, Math.round(tile / p.period));
  const a = rgb(p.colorA);
  const b = rgb(p.colorB);
  // 磨損雜訊的格子：以 tile 的 1/128 為單位（與解析度無關，不同畫質看起來一樣）。
  const wearCells = 128;
  yield* rows(size, (y) => {
    const v = (y + 0.5) * px;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const s = (u + v) / period;
      const f = s - Math.floor(s);
      // 條紋邊緣 1 px 淡化。
      const edgePx = px / period;
      const onA = smooth(-edgePx, edgePx, f) * (1 - smooth(p.duty - edgePx, p.duty + edgePx, f));
      const wear = 1 - hash2(Math.floor((u / tile) * wearCells), Math.floor((v / tile) * wearCells), p.seed) * p.wear;
      const r = (b[0] + (a[0] - b[0]) * onA) * wear;
      const g = (b[1] + (a[1] - b[1]) * onA) * wear;
      const bb = (b[2] + (a[2] - b[2]) * onA) * wear;
      const idx = y * size + x;
      L.height[idx] = 1;
      writePixel(L, idx, r, g, bb, 0.7 - onA * 0.1, 0.4, onA * p.glow);
    }
  });
}

function* linesPixels(p: LinesPattern, L: Layers, tile: number): Generator<void, void> {
  const size = L.size;
  const px = tile / size;
  const spacing = tile / Math.max(1, Math.round(tile / p.spacing));
  yield* rows(size, (y) => {
    const v = (y + 0.5) * px;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const m = Math.max(lineMask(distToLine(u, spacing), p.width, px), lineMask(distToLine(v, spacing), p.width, px));
      const idx = y * size + x;
      L.height[idx] = 1;
      const a = p.base + (1 - p.base) * m;
      writePixel(L, idx, a, a, a, 1, 1, m);
    }
  });
}

function gridLayers(p: GridPattern, L: Layers): void {
  const size = L.size;
  const cfg: GreyboxConfig = { ...GREYBOX_CONFIG, ...p.config, textureSize: size };
  const px = makeGridPixels(cfg);
  L.albedo.set(px);
  for (let i = 0; i < size * size; i++) {
    L.height[i] = 1;
    L.surface[i * 4] = 255;
    L.surface[i * 4 + 1] = 255;
    L.surface[i * 4 + 2] = 255;
    L.surface[i * 4 + 3] = 255;
    L.glow[i * 4 + 3] = 255;
  }
}

function* wornPixels(p: WornPattern, L: Layers, tile: number): Generator<void, void> {
  const size = L.size;
  const px = tile / size;
  const cols = Math.max(1, Math.round(tile / p.panelW));
  const rowsN = Math.max(1, Math.round(tile / p.panelH));
  const pw = tile / cols;
  const ph = tile / rowsN;
  yield* rows(size, (y) => {
    const v = (y + 0.5) * px;
    const j = Math.floor(v / ph);
    const dv = v - j * ph;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const i = Math.floor(u / pw);
      const du = u - i * pw;
      const ci = mod(i, cols);
      const cj = mod(j, rowsN);
      const edge = Math.min(du, pw - du, dv, ph - dv);
      const seam = lineMask(edge, p.seamWidth, px);
      const bevel = 1 - smooth(p.seamWidth * 0.5, p.seamWidth * 2.5, edge);
      const cell = hash2(ci, cj, p.seed);
      const nu = u / tile;
      const nv = v / tile;
      const blot = periodicFbm(nu, nv, 6, 4, p.seed + 11);
      const fine = periodicFbm(nu, nv, 48, 2, p.seed + 13);
      // 邊緣磨亮：鋼板邊緣一圈，以雜訊打散（不是整圈一樣亮）。
      const wearEdge = (1 - smooth(p.seamWidth, p.seamWidth + p.edgeWear, edge)) * smooth(0.35, 0.65, fine + (blot - 0.5) * 0.6);
      const scratch = scratchMask(u, v, tile, p.scratchDensity, p.scratchLength, Math.max(px * 0.9, 0.0015), px, p.seed + 17, 0.5);
      const dirt = smooth(0.45, 0.8, blot) * p.dirt;
      let a = p.base + (cell - 0.5) * 2 * p.variation + (hash2(x, y, p.seed + 7) - 0.5) * 2 * p.noise + (fine - 0.5) * p.noise * 2;
      a += wearEdge * p.edgeWearLevel + scratch * p.scratchLevel;
      a *= 1 - dirt;
      const ink = stencilCoverage(du, dv, pw, ph, ci, cj, p, px, p.seed);
      a *= 1 - ink * (p.stencilLevel ?? 0);
      a *= 1 - seam * p.seamDark;
      const h = 1 - seam - bevel * 0.12 - scratch * 0.05 + (fine - 0.5) * 0.04;
      const rough = p.roughPanel + (cell - 0.5) * 0.12 + seam * (p.roughSeam - p.roughPanel) - wearEdge * 0.25 - scratch * 0.15 + dirt * 0.3;
      const idx = y * size + x;
      L.height[idx] = h;
      writePixel(L, idx, a, a, a, rough, 1, seam * p.seamGlow);
    }
  });
}

function* ventPixels(p: VentPattern, L: Layers, tile: number): Generator<void, void> {
  const size = L.size;
  const px = tile / size;
  const cols = Math.max(1, Math.round(p.cols));
  const rowsN = Math.max(1, Math.round(p.rows));
  const cw = tile / cols;
  const chh = tile / rowsN;
  const slat = Math.max(px * 3, p.slat);
  yield* rows(size, (y) => {
    const v = (y + 0.5) * px;
    const j = Math.floor(v / chh);
    const dv = v - j * chh;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const i = Math.floor(u / cw);
      const du = u - i * cw;
      const cell = hash2(mod(i, cols), mod(j, rowsN), p.seed);
      const cellEdge = Math.min(du, cw - du, dv, chh - dv);
      const seam = lineMask(cellEdge, p.seamWidth, px);
      // 通風口：格子內縮 margin 的矩形，外框 frame。
      const inner = cellEdge - p.margin;
      const inFrame = inner >= 0 && inner < p.frame;
      const inOpening = inner >= p.frame;
      let a = p.base + (cell - 0.5) * 2 * p.variation + (hash2(x, y, p.seed + 7) - 0.5) * 2 * p.noise;
      let h = 1 - seam;
      let rough = p.roughPanel + seam * (p.roughSeam - p.roughPanel);
      if (inFrame) {
        // 外框略高、略亮（倒角）。
        h += 0.25 * smooth(0, p.frame, inner);
        a += 0.04;
      } else if (inOpening) {
        // 百葉片：鋸齒高度（斜片），縫隙深色。
        const t = (dv - (p.margin + p.frame)) / slat;
        const f = t - Math.floor(t);
        const gapMask = 1 - smooth(p.gap - px / slat, p.gap + px / slat, f);
        h = 0.2 + 0.6 * f * (1 - gapMask);
        a *= 1 - gapMask * p.depthDark - (1 - f) * 0.08;
        rough = p.roughSeam;
      } else if (inner < 0) {
        h -= 0.05 * (1 - smooth(-p.margin, 0, inner));
      }
      a *= 1 - seam * p.seamDark;
      const idx = y * size + x;
      L.height[idx] = h;
      writePixel(L, idx, a, a, a, rough, 1, 0);
    }
  });
}

function* pipesPixels(p: PipesPattern, L: Layers, tile: number): Generator<void, void> {
  const size = L.size;
  const px = tile / size;
  const n = Math.max(1, Math.round(p.count));
  const band = tile / n;
  const clamp = tile / Math.max(1, Math.round(tile / Math.max(p.clampSpacing, 0.1)));
  // 每條管線的半徑與是否發光（依種子）。
  const pipes = Array.from({ length: n }, (_, k) => {
    const r = Math.min(band * 0.48, p.minRadius + (p.maxRadius - p.minRadius) * hash2(k, 1, p.seed));
    return { center: (k + 0.5) * band, r, glow: hash2(k, 2, p.seed) < p.glowChance, shade: hash2(k, 3, p.seed) };
  });
  yield* rows(size, (y) => {
    const v = (y + 0.5) * px;
    const k = Math.min(n - 1, Math.floor(v / band));
    const pipe = pipes[k]!;
    const off = (v - pipe.center) / pipe.r;
    const onPipe = Math.abs(off) < 1;
    const prof = onPipe ? Math.sqrt(1 - off * off) : 0;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const dClamp = distToLine(u, clamp);
      const clampMask = onPipe ? lineMask(dClamp, pipe.r * 0.9, px) : 0;
      let a: number;
      let h: number;
      let rough: number;
      let glow = 0;
      if (onPipe) {
        // 管線：圓柱剖面（中央亮、兩側暗），管夾為較寬、較暗的環。
        a = (p.base + (pipe.shade - 0.5) * 2 * p.variation) * (0.78 + 0.22 * prof);
        h = 0.4 + 0.6 * prof + clampMask * 0.15;
        a *= 1 - clampMask * 0.25;
        rough = p.roughPanel - prof * 0.1 + clampMask * 0.15;
        if (pipe.glow) glow = lineMask(Math.abs(v - pipe.center), p.glowWidth, px) * (1 - clampMask);
        if (glow > 0) a *= 1 - glow * 0.5;
      } else {
        // 背板槽：深色、橫向的槽邊（電纜槽）。
        const trayEdge = Math.min(Math.abs(v - k * band), Math.abs((k + 1) * band - v));
        const lip = lineMask(trayEdge, px * 3, px);
        a = p.base * p.trayLevel * (1 + lip * 0.4);
        h = 0.1 + lip * 0.3;
        rough = p.roughSeam;
      }
      a += (hash2(x, y, p.seed + 7) - 0.5) * 2 * p.noise;
      const idx = y * size + x;
      L.height[idx] = h;
      writePixel(L, idx, a, a, a, rough, 1, glow);
    }
  });
}

/** 週期性 Voronoi：到最近兩個特徵點的距離差（裂紋 = 差值小）。座標為 tile 比例，cells 為格數。 */
function voronoiEdge(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells;
  const y = v * cells;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  if (!voronoiMemo || voronoiMemo.cells !== cells || voronoiMemo.seed !== seed) {
    const t = new Float64Array(cells * cells * 2);
    for (let hy = 0; hy < cells; hy++) {
      for (let hx = 0; hx < cells; hx++) {
        t[(hy * cells + hx) * 2] = hash2(hx, hy, seed);
        t[(hy * cells + hx) * 2 + 1] = hash2(hx, hy, seed + 1);
      }
    }
    voronoiMemo = { cells, seed, t };
  }
  const pts = voronoiMemo.t;
  let d1 = 9;
  let d2 = 9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = xi + i;
      const gy = yi + j;
      const hx = mod(gx, cells);
      const hy = mod(gy, cells);
      const fx = gx + pts[(hy * cells + hx) * 2]!;
      const fy = gy + pts[(hy * cells + hx) * 2 + 1]!;
      const d = Math.sqrt((x - fx) * (x - fx) + (y - fy) * (y - fy));
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) d2 = d;
    }
  }
  return (d2 - d1) / cells;
}

function* concretePixels(p: ConcretePattern, L: Layers, tile: number): Generator<void, void> {
  const size = L.size;
  const px = tile / size;
  const joint = p.jointSpacing > 0 ? tile / Math.max(1, Math.round(tile / p.jointSpacing)) : 0;
  yield* rows(size, (y) => {
    const v = (y + 0.5) * px;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const nu = u / tile;
      const nv = v / tile;
      const big = periodicFbm(nu, nv, 4, 4, p.seed);
      const mid = periodicFbm(nu, nv, 32, 3, p.seed + 5);
      const pore = p.pores > 0 && hash2(Math.floor(nu * 384), Math.floor(nv * 384), p.seed + 9) < p.pores * 0.08 ? 1 : 0;
      // 裂紋：Voronoi 邊緣，只在雜訊高的區域出現，寬度隨雜訊變化。
      const ve = voronoiEdge(nu, nv, 5, p.seed + 21) * tile;
      const crackZone = smooth(0.55 - p.crack * 0.25, 0.7 - p.crack * 0.25, periodicFbm(nu, nv, 3, 2, p.seed + 23));
      const crack = lineMask(ve, p.crackWidth * (0.6 + mid * 0.8), px) * crackZone * (p.crack > 0 ? 1 : 0);
      const jointMask = joint > 0 ? Math.max(lineMask(distToLine(u, joint), p.jointWidth, px), lineMask(distToLine(v, joint), p.jointWidth, px)) : 0;
      let a = p.base + (big - 0.5) * 2 * p.variation + (mid - 0.5) * 2 * p.noise + (hash2(x, y, p.seed + 7) - 0.5) * p.noise;
      a *= 1 - pore * 0.12 - crack * 0.45 - jointMask * 0.45;
      if (p.gridMeters > 0) {
        const g = Math.max(lineMask(distToLine(u, p.gridMeters), p.gridWidth, px), lineMask(distToLine(v, p.gridMeters), p.gridWidth, px));
        a += g * p.gridLevel;
      }
      const tileEdge = Math.min(distToLine(u, tile), distToLine(v, tile));
      const glowLine = lineMask(tileEdge, p.glowWidth, px);
      a *= 1 + (p.glowAlbedo - 1) * glowLine;
      const h = 1 - crack * 0.7 - jointMask * 0.6 - pore * 0.3 + (mid - 0.5) * 0.15;
      const rough = p.roughPanel + (mid - 0.5) * 0.15 + (crack + jointMask) * (p.roughSeam - p.roughPanel);
      const idx = y * size + x;
      L.height[idx] = h;
      writePixel(L, idx, a, a, a, rough, 0.6, glowLine);
    }
  });
}

function* gunPixels(p: GunPattern, L: Layers): Generator<void, void> {
  const size = L.size;
  const tile = p.tile;
  const px = tile / size;
  const pitch = Math.max(px * 4, p.knurlPitch);
  const kn = tile / Math.max(1, Math.round(tile / pitch));
  // 刻字：tile 分成 4 × 8 格，每格以機率刻一段序號（字高約 3 mm）。
  const ecols = 4;
  const erows = 8;
  const ew = tile / ecols;
  const eh = tile / erows;
  const glyph = Math.max(px * 1.2, Math.min(eh * 0.45, 0.0032)) / 7;
  yield* rows(size, (y) => {
    const v = (y + 0.5) * px;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const nu = u / tile;
      const nv = v / tile;
      const blot = periodicFbm(nu, nv, 4, 3, p.seed);
      // 拉絲：沿 u 的高頻條紋（v 方向的細雜訊）。
      const brush = periodicNoise(nu * 6, nv * 512, 512, p.seed + 3) * 0.7 + periodicNoise(nu * 3, nv * 192, 192, p.seed + 4) * 0.3;
      const scratch = scratchMask(u, v, tile, p.scratchDensity, p.scratchLength, Math.max(px * 0.8, 0.00012), px, p.seed + 17, 0.2);
      let a = p.base + (blot - 0.5) * 2 * p.variation + (brush - 0.5) * 0.06 * p.brushed + scratch * p.scratchLevel;
      let h = 1 + (brush - 0.5) * 0.08 * p.brushed - scratch * 0.15;
      let rough = p.roughPanel + (brush - 0.5) * 0.12 * p.brushed - scratch * 0.2 + (blot - 0.5) * 0.1;
      if (p.knurl > 0) {
        // 菱形滾花：兩組 45° 斜線的谷。
        const s1 = distToLine(u + v, kn * Math.SQRT2) / (kn * Math.SQRT2);
        const s2 = distToLine(u - v, kn * Math.SQRT2) / (kn * Math.SQRT2);
        const peak = Math.min(s1, s2) * 2; // 0 = 谷、1 = 峰
        h = h * (1 - p.knurl) + p.knurl * (0.3 + 0.7 * peak);
        a *= 1 - p.knurl * (1 - peak) * 0.25;
        rough += p.knurl * (1 - peak) * 0.2;
      }
      if (p.engrave > 0) {
        const ei = Math.floor(u / ew);
        const ej = Math.floor(v / eh);
        const hi = mod(ei, ecols);
        const hj = mod(ej, erows);
        if (hash2(hi, hj, p.seed + 51) < p.engrave) {
          const text = `SN ${panelCode(hi, hj, p.seed)}${Math.floor(hash2(hj, hi, p.seed + 53) * 9)}`;
          const cell = glyph;
          const x0 = ei * ew + cell * 3;
          const top = (ej + 1) * eh - cell * 3;
          const gx = Math.floor((u - x0) / cell);
          const gy = Math.floor((top - v) / cell);
          if (stencilInk(text, gx, gy)) {
            a *= 0.55;
            h -= 0.35;
            rough += 0.15;
          }
        }
      }
      const idx = y * size + x;
      L.height[idx] = h;
      writePixel(L, idx, a, a, a, rough, 1, 0);
    }
  });
}

function* detailPixels(p: DetailPattern, size: number, out: Uint8Array): Generator<void, void> {
  const tile = p.tile;
  const px = tile / size;
  const height = new Float32Array(size * size);
  const scr = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  yield* rows(size, (y) => {
    const v = (y + 0.5) * px;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const nu = u / tile;
      const nv = v / tile;
      const grain = periodicFbm(nu, nv, 64, 3, p.seed);
      const brush = periodicNoise(nu * 4, nv * 256, 256, p.seed + 3);
      const s = scratchMask(u, v, tile, p.scratchDensity, p.scratchLength, Math.max(px * 0.9, 0.0008), px, p.seed + 17, 0.4);
      const idx = y * size + x;
      height[idx] = (grain - 0.5) * p.grain + (brush - 0.5) * p.brushed * 0.5 - s * 0.6;
      scr[idx] = s;
      rough[idx] = 0.5 + (grain - 0.5) * 0.6 * p.grain + (brush - 0.5) * 0.3 * p.brushed - s * 0.25;
    }
  });
  const normal = new Uint8Array(size * size * 4);
  yield* heightToNormalSteps(height, size, p.bump, normal);
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = normal[i * 4]!;
    out[i * 4 + 1] = normal[i * 4 + 1]!;
    out[i * 4 + 2] = toByte(rough[i]!);
    out[i * 4 + 3] = toByte(scr[i]!);
  }
}

function* facadePixels(p: FacadePattern, L: Layers, tile: number): Generator<void, void> {
  const size = L.size;
  const px = tile / size;
  const cols = Math.max(1, Math.round(tile / p.bayW));
  const rowsN = Math.max(1, Math.round(tile / p.floorH));
  const bw = tile / cols;
  const fh = tile / rowsN;
  const [gr, gg, gb] = rgb(p.glassColor);
  yield* rows(size, (y) => {
    // v 往上為正（LevelBuilder 的牆面 UV：v = 世界高度）；dv = 樓層內高度。
    const v = (y + 0.5) * px;
    const j = Math.floor(v / fh);
    const dv = v - j * fh;
    const cj = mod(j, rowsN);
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const i = Math.floor(u / bw);
      const du = u - i * bw;
      const ci = mod(i, cols);
      // 樓板帶在樓層底部（spandrel 高），直櫺在窗格兩側。
      const mull = lineMask(Math.min(du, bw - du), p.mullion * 2, px);
      const band = dv < p.spandrel ? 1 : lineMask(Math.min(dv - p.spandrel, fh - dv), p.mullion * 1.4, px);
      const frame = Math.max(mull, band);
      const pane = hash2(ci, cj, p.seed);
      const blind = hash2(cj, ci, p.seed + 3) < p.blinds;
      // 玻璃：每片亮度不同，上緣較亮（天空反射）；百葉是淺灰橫紋。
      const t = clamp01((dv - p.spandrel) / Math.max(1e-6, fh - p.spandrel));
      let gl = 1 + (pane - 0.5) * 2 * p.glassVariation + (t - 0.5) * p.reflect;
      let r = gr * gl;
      let g = gg * gl;
      let b = gb * gl;
      let rough = p.roughGlass;
      let metal = p.metalGlass;
      if (blind && t > 0.35) {
        const slat = 0.75 + 0.1 * Math.sin((dv / 0.06) * Math.PI * 2);
        r = g = b = 0.62 * slat;
        rough = (p.roughGlass + p.roughPanel) * 0.5;
        metal = p.metalPanel;
      }
      const n = (hash2(x, y, p.seed + 7) - 0.5) * 0.03;
      const fa = p.base + n;
      // 樓板帶上的燈線（每樓層一道，依窗格欄的比例出現）。
      const lit = hash2(ci >> 1, cj, p.seed + 11) < p.glowChance;
      const glowLine = lit ? lineMask(Math.abs(dv - p.spandrel * 0.5), p.glowWidth, px) : 0;
      r = r * (1 - frame) + fa * frame;
      g = g * (1 - frame) + fa * frame;
      b = b * (1 - frame) + fa * frame;
      rough = rough * (1 - frame) + p.roughPanel * frame;
      metal = metal * (1 - frame) + p.metalPanel * frame;
      // 高度：框架凸出、玻璃內凹，樓板帶最外。
      const h = 0.4 + frame * 0.5 + (dv < p.spandrel ? 0.1 : 0);
      const idx = y * size + x;
      L.height[idx] = h;
      writePixel(L, idx, r, g, b, rough, metal, glowLine);
    }
  });
}

/** 圖樣的 tile 尺寸（m）：細節層、槍模與物件圖樣用自己的 tile，其他用呼叫端的 tileMeters。 */
export function patternTile(spec: PatternSpec, tileMeters = DEFAULT_TILE_METERS): number {
  if ('tile' in spec && typeof spec.tile === 'number' && spec.tile > 0) return spec.tile;
  return tileMeters;
}

/** 逐列生成四層像素（generator；每 8 列 yield 一次）。detail 圖樣不支援（請用 generatePackedSteps）。 */
export function* generatePatternSteps(spec: PatternSpec, size: number, tileMeters = DEFAULT_TILE_METERS): Generator<void, PatternPixels> {
  const L = allocLayers(size);
  const tile = patternTile(spec, tileMeters);
  let bump = 0;
  switch (spec.kind) {
    case 'panel':
      yield* panelPixels(spec, L, tile);
      bump = spec.bump;
      break;
    case 'hex':
      yield* hexPixels(spec, L);
      bump = spec.bump;
      break;
    case 'hazard':
      yield* hazardPixels(spec, L, tile);
      break;
    case 'lines':
      yield* linesPixels(spec, L, tile);
      break;
    case 'grid':
      gridLayers(spec, L);
      break;
    case 'worn':
      yield* wornPixels(spec, L, tile);
      bump = spec.bump;
      break;
    case 'vent':
      yield* ventPixels(spec, L, tile);
      bump = spec.bump;
      break;
    case 'pipes':
      yield* pipesPixels(spec, L, tile);
      bump = spec.bump;
      break;
    case 'concrete':
      yield* concretePixels(spec, L, tile);
      bump = spec.bump;
      break;
    case 'gun':
      yield* gunPixels(spec, L);
      bump = spec.bump;
      break;
    case 'facade':
      yield* facadePixels(spec, L, tile);
      bump = spec.bump;
      break;
    case 'detail':
      throw new Error('detail 圖樣只有打包格式（generatePacked）');
  }
  // 高度以「像素」為單位換算斜率：bump 為 1 時，接縫邊緣約 45°。解析度改變時依比例換算（同樣的公尺斜率）。
  const normal = new Uint8Array(size * size * 4);
  yield* heightToNormalSteps(L.height, size, bump * bumpScale(size), normal);
  return { size, albedo: L.albedo, surface: L.surface, normal, glow: L.glow, hasGlow: L.hasGlow };
}

/**
 * 法線強度的解析度換算：M1-09 的 bump 以 512 px 調校（高度差除以「像素」）。解析度加倍時一個像素的實際寬度減半，
 * 同樣的高度差要除以兩倍的像素數，斜率才一樣；所以 bump × size / 512。
 */
export function bumpScale(size: number): number {
  return size / 512;
}

/** 產生圖樣的四層像素（純函式；相同規格與尺寸結果相同）。 */
export function generatePattern(spec: PatternSpec, size = 512, tileMeters = DEFAULT_TILE_METERS): PatternPixels {
  const it = generatePatternSteps(spec, size, tileMeters);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** 把四層打包成兩張（A = albedo + 粗糙度；B = 法線 XY + 金屬度 + 發光）。 */
/**
 * 發光遮罩 sRGB 位元組 → 線性位元組（M4-01）：舊版 glow 層是 sRGB 貼圖（硬體先解碼再過濾）；打包後 B 是線性貼圖，
 * 先在這裡解碼，讓 mipmap／異向過濾在線性空間進行（遠處的細發光線亮度與舊版相同，不會因先過濾再解碼而變暗）。
 */
const SRGB_TO_LINEAR_BYTE = (() => {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    t[i] = Math.round((c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)) * 255);
  }
  return t;
})();

export function* packLayersSteps(px: PatternPixels): Generator<void, PackedPixels> {
  const n = px.size * px.size;
  const a = new Uint8Array(n * 4);
  const b = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    a[j] = px.albedo[j]!;
    a[j + 1] = px.albedo[j + 1]!;
    a[j + 2] = px.albedo[j + 2]!;
    a[j + 3] = px.surface[j + 1]!;
    b[j] = px.normal[j]!;
    b[j + 1] = px.normal[j + 1]!;
    b[j + 2] = px.surface[j + 2]!;
    b[j + 3] = SRGB_TO_LINEAR_BYTE[px.glow[j]!]!;
    if ((i & 65535) === 65535) yield;
  }
  return { size: px.size, a, b, aLinear: false, hasGlow: px.hasGlow };
}

export function packLayers(px: PatternPixels): PackedPixels {
  const it = packLayersSteps(px);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** 逐步生成打包像素（Worker 與主執行緒備援共用）。 */
export function* generatePackedSteps(spec: PatternSpec, size: number, tileMeters = DEFAULT_TILE_METERS): Generator<void, PackedPixels> {
  if (spec.kind === 'detail') {
    const a = new Uint8Array(size * size * 4);
    yield* detailPixels(spec, size, a);
    return { size, a, b: null, aLinear: true, hasGlow: false };
  }
  const px = yield* generatePatternSteps(spec, size, tileMeters);
  return yield* packLayersSteps(px);
}

/** 打包像素（同步）。 */
export function generatePacked(spec: PatternSpec, size: number, tileMeters = DEFAULT_TILE_METERS): PackedPixels {
  const it = generatePackedSteps(spec, size, tileMeters);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** 圖樣快取的 key（規格欄位排序後的 JSON；不含尺寸，同一個圖樣在不同畫質共用同一組貼圖物件）。 */
export function specKey(spec: PatternSpec): string {
  const keys = Object.keys(spec).sort();
  return keys.map((k) => `${k}=${JSON.stringify((spec as unknown as Record<string, unknown>)[k])}`).join(';');
}

/** 舊介面（M1-09）：規格 + 尺寸。 */
export function patternKey(spec: PatternSpec, size: number): string {
  return `${specKey(spec)}@${size}`;
}

/** 像素資料的簡單雜湊（FNV-1a；Worker 與主執行緒比對、測試用）。 */
export function hashBytes(data: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

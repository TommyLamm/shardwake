// 浮雕紋樣（M7-04）：六種雕刻在石材或金屬上的淺浮雕，輸出反照率、粗糙度、高度（法線與極致的視差）與發光遮罩。
//   band        晶紋帶：6 列 × 6 格的守序者字形，每一列順序不同；貼的時候挑一列（glyphBandV）。凹刻，只有它有發光遮罩。
//   procession  隊伍：長袍人形、碎晶與環的抽象剪影，上下兩條橫幅。
//   orbit       星圖：同心圓、刻度、行星與一圈晶紋；中心在圖的正中央。
//   scale       重疊甲片。
//   root        分岔的根脈，由下往上爬。
//   frost       六角格與垂直的水流線。
//   bark        樹皮（M7-12）：沿 v 方向的長條裂片，接縫深而曲折。
// 高度以「浮雕深度」為單位（0 = 底、1 = 最高），depth 公尺只影響法線的斜率；視差深度在 MaterialDefs 的 relief。
// 全部是純函式，左右上下可無縫重複；晶紋只用 world/glyphs.ts 的筆畫。
import { GLYPH_GRID, glyphDistance, wardenGlyphs, type GlyphDef, type WardenId } from '@/world/glyphs';
import { hash2, periodicFbm, periodicNoise, type LayerWriter } from '@/world/patterns';

export const RELIEF_MOTIFS = ['band', 'procession', 'orbit', 'scale', 'root', 'frost', 'bark'] as const;
export type ReliefMotif = (typeof RELIEF_MOTIFS)[number];

export interface ReliefPattern {
  kind: 'relief';
  motif: ReliefMotif;
  /** 一張代表幾公尺。 */
  tile: number;
  /** 用哪一位守序者的字形（band、orbit）。 */
  warden: WardenId;
  /** 雕刻深度（m）。 */
  depth: number;
  base: number;
  tint: number;
  tintAmount: number;
  noise: number;
  /** 風化（0–1）：邊角磨圓、局部剝落。 */
  wear: number;
  /** 凹處積的灰（0–1，暗化比例）。 */
  dirt: number;
  rough: number;
  metal: number;
  seed: number;
}

/** 晶紋帶的列數與每列的格數。 */
export const BAND_ROWS = 6;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const channel = (hex: number, shift: number): number => ((hex >> shift) & 255) / 255;
const TAU = Math.PI * 2;

/** 晶紋帶第 row 列第 col 格的字形（0–5）：每一列是同一組字的不同順序，相鄰兩格不會重複。 */
export function bandGlyph(row: number, col: number): number {
  const step = row % 2 === 0 ? 1 : 5;
  return mod(col * step + row * 2 + (row >> 1), BAND_ROWS);
}

/** 一個像素的浮雕：h = 高度（0–1）、glow = 發光遮罩、dark = 額外變暗。 */
interface Sample {
  h: number;
  glow: number;
  dark: number;
}
type Field = (u: number, v: number, px: number, o: Sample) => void;

// ── 各種紋樣（u、v 為公尺，v 往上）───────────────────────

function bandField(p: ReliefPattern): Field {
  const cell = p.tile / BAND_ROWS;
  const glyphs = wardenGlyphs(p.warden);
  // 字形佔格子高度的 62%，上下留給邊線。
  const unit = (cell * 0.62) / GLYPH_GRID;
  return (u, v, _px, o) => {
    const row = Math.floor(v / cell);
    const col = Math.floor(u / cell);
    const dv = v - row * cell;
    const du = u - col * cell;
    const edge = Math.min(dv, cell - dv) / cell;
    // 上下兩道凸起的邊線，中間是略凹的帶。
    const fillet = 1 - smooth(0.05, 0.075, Math.abs(edge - 0.065));
    const field = smooth(0.1, 0.13, edge);
    const g = glyphs[bandGlyph(row, col)]!;
    const d = glyphDistance(g, (du - cell / 2) / unit + GLYPH_GRID / 2, (dv - cell / 2) / unit + GLYPH_GRID / 2, 0.5) * unit;
    const cut = 1 - smooth(-0.035 * cell, 0.012 * cell, d);
    o.h = 0.62 + fillet * 0.38 - field * 0.1 - cut * 0.52;
    o.glow = 1 - smooth(-0.03 * cell, -0.008 * cell, d);
    o.dark = cut * 0.35;
  };
}

const segment = (x: number, y: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
};

/** 長袍人形（高約 1、面向 +x）的有號距離；kind 決定手上的東西。 */
function robedFigure(x: number, y: number, kind: number): number {
  // 袍：下寬上窄，前襬往前拖。
  const half = 0.055 + 0.13 * Math.max(0, 1 - y / 0.78) ** 1.4;
  const lean = 0.03 * (1 - y / 0.78);
  let d = Math.max(Math.abs(x - lean) - half, y - 0.78, -y);
  // 肩與頭：頭與肩之間留一道縫。
  d = Math.min(d, Math.hypot((x - 0.005) / 1.5, y - 0.74) - 0.07);
  d = Math.min(d, Math.max(Math.hypot((x - 0.02) * 1.15, y - 0.915) - 0.07, -(y - 0.85)));
  if (kind === 0) {
    // 雙手捧碎晶。
    d = Math.min(d, segment(x, y, 0.05, 0.62, 0.21, 0.6) - 0.026);
    d = Math.min(d, (Math.abs(x - 0.25) * 1.9 + Math.abs(y - 0.7)) - 0.12);
  } else if (kind === 1) {
    // 舉環。
    d = Math.min(d, segment(x, y, 0.04, 0.66, 0.2, 0.86) - 0.024);
    d = Math.min(d, Math.abs(Math.hypot(x - 0.25, y - 1.0) - 0.105) - 0.022);
  } else if (kind === 2) {
    // 持杖。
    d = Math.min(d, segment(x, y, 0.04, 0.6, 0.2, 0.56) - 0.024);
    d = Math.min(d, Math.max(Math.abs(x - 0.215) - 0.014, y - 1.08, -y));
    d = Math.min(d, (Math.abs(x - 0.215) + Math.abs(y - 1.1)) - 0.05);
  } else {
    // 低頭，雙手交疊。
    d = Math.min(d, segment(x, y, 0.03, 0.55, 0.13, 0.5) - 0.032);
  }
  return d;
}

function processionField(p: ReliefPattern): Field {
  const rowH = p.tile / 2;
  const per = 6;
  const pitch = p.tile / per;
  const height = rowH * 0.66;
  return (u, v, px, o) => {
    const row = Math.floor(v / rowH);
    const dv = v - row * rowH;
    const y0 = rowH * 0.1;
    // 橫幅的上下邊框。
    const e = Math.min(dv, rowH - dv);
    const frame = 1 - smooth(rowH * 0.05, rowH * 0.058, e);
    let d = 1e3;
    for (let k = -1; k <= 1; k++) {
      const i = Math.floor(u / pitch) + k;
      const id = mod(i, per);
      const kind = Math.floor(hash2(id, row, p.seed + 3) * 4) % 4;
      const s = height * (0.92 + 0.1 * hash2(id, row, p.seed + 5));
      const x = (u - (i + 0.5) * pitch) / s;
      const y = (dv - y0) / s;
      if (x > -0.4 && x < 0.55) d = Math.min(d, robedFigure(x, y, kind) * s);
    }
    const body = 1 - smooth(-0.05, 0.015 + px, d);
    // 袍褶：直線的細溝，越靠近下襬越明顯。
    const fold = Math.abs(Math.sin((u / pitch) * Math.PI * 9 + Math.sin(dv * 1.3) * 0.5));
    const folds = body * (1 - smooth(0, 0.3, fold)) * smooth(rowH * 0.62, rowH * 0.2, dv) * 0.3;
    // 背景：從地平線放射的淺線。
    const ray = Math.abs(Math.sin(Math.atan2(dv - rowH * 0.1, mod(u, p.tile / 2) - p.tile / 4) * 18));
    const rays = (1 - smooth(0.02, 0.14, ray)) * smooth(rowH * 0.35, rowH * 0.6, dv) * 0.12;
    o.h = Math.max(frame * 0.9, 0.2 + body * 0.62 - folds - rays * (1 - body));
    o.glow = 0;
    o.dark = (1 - body) * (1 - frame) * smooth(0.1, 0, d) * 0.25 + folds * 0.5;
  };
}

function orbitField(p: ReliefPattern): Field {
  const R = p.tile / 2;
  const glyphs: readonly GlyphDef[] = wardenGlyphs(p.warden);
  const ring = (r: number, at: number, w: number): number => 1 - smooth(w * 0.5, w * 0.5 + 0.02, Math.abs(r - at));
  return (u, v, _px, o) => {
    const x = u - R;
    const y = v - R;
    const r = Math.hypot(x, y) / R;
    const a = Math.atan2(y, x);
    let cut = 0;
    for (const [at, w] of [[0.16, 0.012], [0.3, 0.008], [0.47, 0.018], [0.62, 0.008], [0.71, 0.014], [0.89, 0.014], [0.96, 0.02]] as const) cut = Math.max(cut, ring(r, at, w));
    // 刻度：外圈每 5 度，每 30 度一道長的。
    const tick = (n: number, r0: number, r1: number, w: number): number => {
      if (r < r0 || r > r1) return 0;
      const d = Math.abs(mod(a / TAU, 1 / n) - 0.5 / n) * TAU * r;
      return 1 - smooth(w * 0.5, w, Math.abs(0.5 / n * TAU * r - d));
    };
    cut = Math.max(cut, tick(72, 0.89, 0.93, 0.006), tick(12, 0.62, 0.71, 0.012), tick(24, 0.3, 0.335, 0.006));
    // 偏心的橢圓軌道與碎晶航跡（由寬到窄的弧）。
    const ex = (x * 0.82 + y * 0.57) / R - 0.1;
    const ey = (-x * 0.57 + y * 0.82) / R;
    cut = Math.max(cut, 1 - smooth(0.005, 0.02, Math.abs(Math.hypot(ex / 0.5, ey / 0.3) - 1) * 0.36));
    let raised = 0;
    const trail = mod(a / TAU - 0.12, 1);
    if (trail < 0.42) raised = 1 - smooth(0.02 * (1 - trail / 0.42), 0.02 * (1 - trail / 0.42) + 0.015, Math.abs(r - 0.545));
    // 行星：半球。
    for (const [pr, pa, s] of [[0.16, 2.2, 0.035], [0.3, 5.1, 0.045], [0.47, 0.75, 0.065], [0.62, 3.6, 0.05], [0, 0, 0.085]] as const) {
      const d = Math.hypot(x / R - Math.cos(pa) * pr, y / R - Math.sin(pa) * pr) / s;
      if (d < 1) raised = Math.max(raised, Math.sqrt(1 - d * d));
      cut *= smooth(1.05, 1.35, d);
    }
    // 晶紋圈：12 格，字的上方朝外。
    if (r > 0.71 && r < 0.89) {
      const k = Math.floor(mod(a / TAU, 1) * 12);
      const ac = ((k + 0.5) / 12) * TAU;
      const gx = (-(x * -Math.sin(ac) + y * Math.cos(ac)) / R) / 0.028 + GLYPH_GRID / 2;
      const gy = ((x * Math.cos(ac) + y * Math.sin(ac)) / R - 0.8) / 0.028 + GLYPH_GRID / 2;
      cut = Math.max(cut, 1 - smooth(-0.25, 0.2, glyphDistance(glyphs[k % glyphs.length]!, gx, gy, 0.62)));
    }
    // 四個角落：小圓花。
    const cx = R - Math.abs(x);
    const cy = R - Math.abs(y);
    const cr = Math.hypot(cx, cy) / R;
    if (r > 1) cut = Math.max(cut, ring(cr, 0.22, 0.014), ring(cr, 0.12, 0.012));
    o.h = 0.6 - cut * 0.55 + raised * 0.4;
    o.glow = cut;
    o.dark = cut * 0.3;
  };
}

function scaleField(p: ReliefPattern): Field {
  const cols = 6;
  const rows = 8;
  const w = p.tile / cols;
  const h = p.tile / rows;
  return (u, v, _px, o) => {
    // 由上往下疊：取最靠上層、蓋得到這一點的甲片。
    let best = 0;
    let dark = 0;
    const row = Math.floor(v / h);
    for (let k = 1; k >= 0; k--) {
      const j = row + k;
      const off = mod(j, 2) * 0.5;
      const i = Math.floor(u / w - off);
      const x = u / w - off - i - 0.5;
      // 甲片：上緣在 (j + 1) h，往下長 1.75 h，下端是尖弧。
      const y = ((j + 1) * h - v) / h;
      const len = 1.72 - 2.6 * x * x * Math.abs(x) - 0.5 * Math.abs(x);
      if (y > len || y < 0) continue;
      const e = Math.min((len - y) * h, (0.5 - Math.abs(x)) * w * 1.4 + (y < 0.9 ? 1 : 0));
      const lift = 0.3 + 0.55 * (y / len);
      const rim = 1 - smooth(0.02, 0.035, Math.abs(e - 0.03));
      const ridge = 1 - smooth(0.0, 0.05, Math.abs(x));
      const rivet = 1 - smooth(0.022, 0.032, Math.hypot(x * w, (y - 1.18) * h));
      const lv = lift + rim * 0.14 + ridge * 0.05 + rivet * 0.16;
      const tone = hash2(mod(i, cols), mod(j, rows), p.seed + 3) - 0.5;
      best = lv - 0.25 * (1 - smooth(0, 0.018, e)) + tone * 0.06;
      dark = (1 - smooth(0, 0.02, e)) * 0.45 + (y < 0.95 ? smooth(0.95, 0.72, y) * 0.35 : 0) - tone * 0.14;
      break;
    }
    o.h = best;
    o.glow = 0;
    o.dark = clamp01(dark);
  };
}

function rootField(p: ReliefPattern): Field {
  const T = p.tile;
  interface Root {
    x0: number;
    v0: number;
    len: number;
    dx: number;
    r: number;
    ph: number;
  }
  const roots: Root[] = [];
  const mains = 5;
  for (let i = 0; i < mains; i++) roots.push({ x0: ((i + 0.2 + 0.6 * hash2(i, 1, p.seed)) / mains) * T, v0: 0, len: T, dx: 0, r: 0.12 + 0.09 * hash2(i, 2, p.seed), ph: hash2(i, 3, p.seed) * TAU });
  for (let i = 0; i < 16; i++) {
    const m = roots[i % mains]!;
    const dir = hash2(i, 4, p.seed) < 0.5 ? -1 : 1;
    roots.push({ x0: m.x0, v0: hash2(i, 5, p.seed) * T, len: T * (0.28 + 0.3 * hash2(i, 6, p.seed)), dx: dir * T * (0.1 + 0.14 * hash2(i, 7, p.seed)), r: 0.045 + 0.06 * hash2(i, 8, p.seed), ph: m.ph });
  }
  // 主根的左右擺動（週期 = 一張）；支根從主根分出去，越遠越細。
  const sway = (v: number, ph: number): number => Math.sin((v / T) * TAU + ph) * 0.24 + Math.sin((v / T) * TAU * 3 + ph * 2.3) * 0.07;
  return (u, v, _px, o) => {
    let h = 0;
    let near = 1e3;
    for (const q of roots) {
      const t = mod(v - q.v0, T) / q.len;
      if (t >= 1) continue;
      const main = q.dx === 0;
      const k = t * t * (3 - 2 * t);
      const x = q.x0 + sway(v, q.ph) + (main ? 0 : q.dx * k + Math.sin(t * 9 + q.ph) * 0.05 * t);
      const slope = main ? 0.3 : (q.dx * 6 * t * (1 - t)) / q.len;
      const d = Math.abs(mod(u - x + T / 2, T) - T / 2) / Math.hypot(1, slope);
      const r = q.r * (main ? 1 : 1 - 0.95 * t) * (1 + 0.16 * Math.sin(v * 7 + q.ph));
      near = Math.min(near, d - r);
      if (d < r) h = Math.max(h, Math.sqrt(1 - (d / r) ** 2) * Math.min(1, r / 0.13));
    }
    o.h = 0.18 + h * 0.8 - (1 - smooth(0, 0.05, Math.abs(near))) * 0.12;
    o.glow = 0;
    o.dark = near > 0 ? (1 - smooth(0, 0.14, near)) * 0.55 : 0.08 + 0.1 * Math.abs(Math.sin(v * 40 + u * 9)) * h;
  };
}

function barkField(p: ReliefPattern): Field {
  const cols = 9;
  const T = p.tile;
  return (u, v, _px, o) => {
    // 裂縫左右蜿蜒；每一條裂片再沿 v 切成長短不一的塊。
    const bend = (periodicNoise((u / T) * 4, (v / T) * 5, 20, p.seed) - 0.5) * 0.9 + (periodicNoise((u / T) * 9, (v / T) * 14, 126, p.seed + 3) - 0.5) * 0.45;
    const q = (u / T) * cols + bend;
    const i = Math.floor(q);
    const fu = q - i;
    const k = hash2(mod(i, cols), 1, p.seed);
    const rowsN = 3 + Math.floor(k * 3);
    const w = (v / T) * rowsN + k * 7 + (fu - 0.5) * 0.35;
    const fv = w - Math.floor(w);
    const e = Math.min(fu, 1 - fu) * (0.75 + 0.5 * k);
    const cut = smooth(0.0, 0.05, Math.min(fv, 1 - fv) * 0.7 + (hash2(mod(i, cols), mod(Math.floor(w), rowsN) + 5, p.seed) < 0.45 ? 0.2 : 0));
    const plate = smooth(0.04, 0.26, e) * (0.55 + 0.45 * cut);
    const grain = periodicNoise((u / T) * 60, (v / T) * 7, 420, p.seed + 9) - 0.5;
    o.h = 0.1 + plate * (0.6 + 0.24 * k) + grain * 0.16 * plate;
    o.glow = 0;
    o.dark = (1 - smooth(0.02, 0.16, e)) * 0.5 + (1 - cut) * 0.16 - grain * 0.12;
  };
}

function frostField(p: ReliefPattern): Field {
  const cols = 8;
  const w = p.tile / cols;
  // 尖頂朝上的六角格：列距 = w × √3 / 2；取整數列讓上下接得起來。
  const rows = Math.max(2, 2 * Math.round(p.tile / (w * Math.sqrt(3))));
  const rh = p.tile / rows;
  return (u, v, _px, o) => {
    let d1 = 1e3;
    let d2 = 1e3;
    let id = 0;
    const j0 = Math.floor(v / rh);
    for (let j = j0 - 1; j <= j0 + 1; j++) {
      const off = mod(j, 2) * 0.5;
      const i0 = Math.floor(u / w - off);
      for (let i = i0 - 1; i <= i0 + 1; i++) {
        const d = Math.hypot((i + 0.5 + off) * w - u, ((j + 0.5) * rh - v) * ((w * Math.sqrt(3)) / 2 / rh));
        if (d < d1) {
          d2 = d1;
          d1 = d;
          id = mod(i, cols) + mod(j, rows) * cols;
        } else if (d < d2) d2 = d;
      }
    }
    const e = (d2 - d1) / 2;
    const level = hash2(id, 1, p.seed) ;
    const rim = 1 - smooth(0.02, 0.05, e);
    // 垂直的水流線：拉長的雜訊取稜線，蓋過六角格。
    const n = periodicNoise((u / p.tile) * 26, (v / p.tile) * 3, 26, p.seed + 11) * 0.7 + periodicNoise((u / p.tile) * 60, (v / p.tile) * 5, 60, p.seed + 13) * 0.3;
    const flow = smooth(0.58, 0.78, n);
    const facet = (1 - d1 / w) * 0.12;
    const hex = 0.25 + level * 0.3 + rim * (0.75 - 0.25 - level * 0.3) + facet;
    o.h = hex + (0.95 - hex) * flow * 0.8;
    o.glow = 0;
    o.dark = (1 - rim) * (1 - level) * 0.3 * (1 - flow) + (1 - smooth(0, 0.02, Math.abs(e - 0.045))) * 0.12;
  };
}

const FIELDS: Readonly<Record<ReliefMotif, (p: ReliefPattern) => Field>> = {
  band: bandField,
  procession: processionField,
  orbit: orbitField,
  scale: scaleField,
  root: rootField,
  frost: frostField,
  bark: barkField,
};

/** 每種紋樣在 512 px 時的法線強度：深度 ÷ 一個像素的公尺數（真實的斜率）。 */
export function reliefBump(p: Pick<ReliefPattern, 'depth' | 'tile'>): number {
  return (p.depth * 512) / p.tile;
}

export function* reliefPixels(p: ReliefPattern, L: LayerWriter): Generator<void, void> {
  const size = L.size;
  const px = p.tile / size;
  const field = FIELDS[p.motif](p);
  const tr = channel(p.tint, 16);
  const tg = channel(p.tint, 8);
  const tb = channel(p.tint, 0);
  const s: Sample = { h: 0, glow: 0, dark: 0 };
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) * px;
    const nv = v / p.tile;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const nu = u / p.tile;
      const idx = y * size + x;
      const big = periodicFbm(nu, nv, 3, 3, p.seed);
      const mid = periodicFbm(nu, nv, 36, 3, p.seed + 31);
      const grain = hash2(x, y, p.seed + 7) - 0.5;
      // 風化：取樣位置隨雜訊微移（邊緣不再筆直），局部剝落成平的。
      const j = (mid - 0.5) * p.wear * 0.05;
      field(mod(u + j, p.tile), mod(v - j * 0.7, p.tile), px, s);
      const lost = smooth(0.66 - p.wear * 0.1, 0.74, big + (mid - 0.5) * 0.5) * p.wear;
      const h = s.h + (0.45 - s.h) * lost * 0.7 + (mid - 0.5) * 0.12 * p.noise * 8 + grain * 0.02;
      // 凹處積灰、凸處磨亮。
      const hollow = clamp01(0.62 - h);
      let a = p.base + (mid - 0.5) * 2 * p.noise + grain * p.noise * 0.7 + (big - 0.5) * p.noise * 1.4 + (h - 0.5) * 0.07;
      a *= (1 - s.dark * (1 - lost * 0.6)) * (1 - hollow * p.dirt);
      const t = clamp01(p.tintAmount * (0.6 + (big - 0.5) * 1.4 + hollow * 0.5));
      const val = clamp01(a);
      L.height[idx] = h;
      L.write(idx, val * (1 + (tr - 1) * t), val * (1 + (tg - 1) * t), val * (1 + (tb - 1) * t), p.rough + (mid - 0.5) * 0.12 + hollow * 0.1, p.metal, s.glow * (1 - lost));
    }
    if ((y & 7) === 7) yield;
  }
}

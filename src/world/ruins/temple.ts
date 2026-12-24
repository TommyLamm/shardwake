// 神殿大構件（M7-05 樣板房間做出來的，M7-09～M7-12 沿用）：把「房間外殼的方盒」換成神殿的大塊面。
//   bay 神殿立面的一格（巨窗、巨像浮雕、剝落露出晶格、修補裝甲板、門楣拱）／arcade 牆頂的連續拱／gatehead 門柱頂的鐘樓
//   dado 基壇飾面／portal 門框與發光晶紋／reliefBlock 石刻掩體／girder 便橋桁架
// 貼牆的 z = 0 是牆面、往 +z 凸出 ≤ 0.35 m；3–28 m 這一層只做大塊面，細節集中在晶紋帶與拱窗，敵人的剪影才清楚。
import { archPoint, archRise } from '@/world/ruins/arches';
import { brokenProfile } from '@/world/ruins/crowns';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { IDENTITY, block, boxOf, clamp, frame, frameAlong, lathe, lerp, loft, plainBox, rock, toFrame, type Frame, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { bandPanel, bandStrip, rebar, rod } from '@/world/ruins/profiles';

/** 面向 +z 的平面多邊形（逆時針）；中心扇形，邊緣不磨損。 */
function face(m: RuinMesh, slot: RuinSlot, pts: readonly V2[], z: number, uv?: (p: V2) => V2): void {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p[0] / pts.length;
    cy += p[1] / pts.length;
  }
  const o: V2 = [cx, cy];
  m.group(slot, () => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      m.tri([cx, cy, z], [a[0], a[1], z], [b[0], b[1], z], uv ? { uv: [uv(o), uv(a), uv(b)] } : {});
    }
  }, { solid: false });
}

/** 拱窗的輪廓（逆時針，從右下開始）：y0 = 窗台、spring = 起拱、out = 往外偏。 */
function windowOutline(span: number, y0: number, spring: number, out: number, n: number): V2[] {
  const pts: V2[] = [[span / 2 + out, y0]];
  for (let i = 0; i <= n; i++) {
    const [x, y] = archPoint('round', span, 1 - (2 * i) / n, out);
    pts.push([x, spring + y]);
  }
  pts.push([-span / 2 - out, y0]);
  return pts;
}

/** 沿拱窗輪廓的線腳：profile 由外到內 = [往外幾公尺, 凸出幾公尺]。 */
function windowMould(m: RuinMesh, slot: RuinSlot, span: number, y0: number, spring: number, profile: readonly V2[], n: number): void {
  // 輪廓是逆時針（右 → 左），截面由外往內排，面朝外。
  loft(m, slot, profile.map(([out, z]) => windowOutline(span, y0, spring, out, n).map(([x, y]): V3 => [x, y, z])), { open: true, solid: false, crease: 32 });
}

/** 束柱的半截面（由左到右、面向 +z）。w = 半寬、d = 凸出。 */
const shaftRing = (x: number, w: number, d: number, y: number): V3[] =>
  ([[-1, 0], [-1, 0.3], [-0.62, 0.36], [-0.54, 0.66], [-0.24, 1], [0.24, 1], [0.54, 0.66], [0.62, 0.36], [1, 0.3], [1, 0]] as const).map(([a, b]): V3 => [x + a * w, y, b * d]);

/** 從 y0 到 y1 的束柱：柱礎、柱身、中段的環、柱頭。low = 9.5 m 以下的凸出（可跑的牆較淺）。 */
function shaft(m: RuinMesh, x: number, w: number, d: number, low: number, y0: number, y1: number, ringY: number): void {
  const k = Math.min(low, d);
  const ground = y0 < 0.5;
  const rings: V3[][] = [];
  if (ground) rings.push(shaftRing(x, w * 1.28, k, y0), shaftRing(x, w * 1.28, k, y0 + 1.1), shaftRing(x, w, k * 0.94, y0 + 1.4));
  else rings.push(shaftRing(x, w * 0.5, k * 0.3, y0 - 0.9), shaftRing(x, w * 1.15, k, y0), shaftRing(x, w, k * 0.94, y0 + 0.35));
  if (ringY > y0 + 2 && ringY < y1 - 2) rings.push(shaftRing(x, w, k * 0.94, ringY - 0.3), shaftRing(x, w, d * 0.94, ringY));
  rings.push(shaftRing(x, w, d * 0.94, y1 - 1.5), shaftRing(x, w * 1.12, d, y1 - 1.35), shaftRing(x, w * 1.05, d * 0.94, y1 - 1.1), shaftRing(x, w * 1.42, d, y1 - 0.3), shaftRing(x, w * 1.42, d, y1));
  loft(m, 'stone', rings, { open: true, solid: false, crease: 38 });
}

/** 橫帶：上下兩道線腳夾一條晶紋帶；x0–x1、下緣 y、帶高 h。 */
function course(m: RuinMesh, x0: number, x1: number, y: number, h: number, d: number, row: number): void {
  const prof = (y0: number, a: number, b: number): V3[][] => [[0, 0], [a, 0.04], [d, 0.12], [d, b - 0.06], [d * 0.55, b]].map(([z, t]) => [[x0, y0 + t!, z!], [x1, y0 + t!, z!]] as V3[]);
  loft(m, 'stone', prof(y - 0.34, d * 0.45, 0.34), { open: true, solid: false, crease: 32 });
  loft(m, 'stone', prof(y + h, d * 0.45, 0.4), { open: true, solid: false, crease: 32 });
  const w = Math.floor((x1 - x0) / h) * h;
  bandPanel(m, { o: [(x0 + x1) / 2, y + h / 2, 0.06], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, w, h, row);
}

// ── 立面一格 ────────────────────────────────────────────

export type BayParams = {
  /** window 巨窗（暗的窗洞、斷掉的窗花）／relief 巨像行列浮雕／lattice 外殼剝落露出晶格／patched 用裝甲板補上／portal 大門上方的拱／plain 只有束柱與橫帶。 */
  style: string;
  width: number;
  height: number;
  /** 窗洞從多高開始找位置（高台、門楣以上）；foot = 束柱的柱腳高度。 */
  base: number;
  foot: number;
  /** 左、右各要不要束柱（相鄰的格共用一根）。 */
  shafts: string;
  /** 凸出：上段與 9.5 m 以下。 */
  depth: number;
  low: number;
  ruin: number;
};

function buildBay(m: RuinMesh, p: BayParams, c: RuinContext): void {
  const { rng } = c;
  const W = p.width;
  const H = p.height;
  const n = c.detail === 0 ? 6 : 12;
  const d = p.depth;
  const w = clamp(W * 0.075, 0.45, 0.85);
  const frieze = H - 3.1;
  // 中段的橫帶：在可跑牆面（9–11 m）之上，那裡以下才能保持淺淺的一層。
  const mid = clamp(Math.max(H * 0.35, p.style === 'plain' ? p.base : 0), 8.5, 12);
  if (p.shafts !== 'none') for (const s of [-1, 1]) if (p.shafts === 'both' || (p.shafts === 'left') === s < 0) shaft(m, (s * W) / 2, w, d, p.low, p.foot, frieze, mid);
  const x0 = -W / 2 + w;
  const x1 = W / 2 - w;
  course(m, x0, x1, frieze + 0.36, clamp(H * 0.05, 0.9, 1.5), d * 0.8, c.seed % 6);
  if (p.style === 'plain') return;
  // 拱：淨跨度留出柱子與線腳。
  const span = W - w * 2 - 2.1;
  const portal = p.style === 'portal';
  const spring = frieze - 1.1 - span / 2 - 0.9;
  const sill = portal ? Math.min(spring - 0.5, p.base + 0.4) : Math.max(p.base + 1.6, Math.min(mid + 2.1, spring - 2));
  if (!portal && mid > p.base + 1.5) course(m, x0, x1, mid, 0.9, d * 0.8, (c.seed + 2) % 6);
  const f = d / 0.35;
  windowMould(m, 'stone', span, sill, spring, [[0.92, 0], [0.92, 0.2 * f], [0.78, 0.33 * f], [0.5, 0.33 * f], [0.42, 0.24 * f], [0.26, 0.24 * f], [0.18, 0.31 * f], [0.04, 0.31 * f], [-0.3, 0.02]], n);
  if (portal) windowMould(m, 'brass', span, sill, spring, [[0.41, 0.24 * f], [0.4, 0.3 * f], [0.28, 0.3 * f], [0.27, 0.24 * f]], n);
  // 窗台。
  if (!portal) boxOf(m, 'stone', [-span / 2 - 1.15, sill - 0.42, 0], [span / 2 + 1.15, sill, 0.34 * f], { bevel: 0.05, skip: ['-z'] });
  const inner = windowOutline(span, sill, spring, -0.28, n);
  if (p.style === 'relief' || portal) {
    // 浮雕：行列放大兩倍（人形約 7 m 高）；大門上方是整張星圖，圓心在拱心。
    const slot = portal ? 'motif' : 'procession';
    const r = span / 2 - 0.28;
    face(m, slot, inner, 0.03, portal ? (q) => [4 + (q[0] / r) * 3.92, 4 + ((q[1] - spring) / r) * 3.92] : (q) => [q[0] * 0.52, (q[1] - sill) * 0.52]);
    return;
  }
  face(m, 'shade', inner, 0.015);
  if (p.style === 'patched') {
    // 晶格時代的裝甲板封住窗洞，後來又用黃銅帶固定；上面幾塊已經掉了。
    const cols = 3;
    const rows = Math.max(2, Math.round((spring - sill) / 2.4));
    const pw = (span - 0.5) / cols;
    const ph = (spring - sill) / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      if (j === rows - 1 && rng.float() < 0.25 + p.ruin * 0.6) continue;
      const t = rng.range(-1.2, 1.2) * p.ruin;
      const g = frame([-span / 2 + 0.25 + pw * (i + 0.5), sill + ph * (j + 0.5), 0.13], 0, 0, t);
      block(m, 'plate', [pw * 0.485, ph * 0.485, 0.06], (x, y, z) => toFrame(g, x, y, z), { bevel: 0.03, skip: ['-z'] });
    }
    for (let j = 1; j < rows; j++) plainBox(m, 'brass', [-span / 2 - 0.1, sill + ph * j - 0.09, 0], [span / 2 + 0.1, sill + ph * j + 0.09, 0.25 * f], IDENTITY, ['-z']);
    for (const s of [-1, 1]) plainBox(m, 'steel', [s * span * 0.17 - 0.09, sill, 0], [s * span * 0.17 + 0.09, spring + span * 0.44, 0.24 * f], IDENTITY, ['-z']);
    return;
  }
  if (p.style === 'lattice') {
    // 外殼整片掉了：窗洞往下擴大成不規則的破口，露出鋼骨。
    const k = 13;
    const pts: V2[] = [];
    const rim: V2[] = [];
    const [cy, ry] = [lerp(p.base + 2, spring, 0.42), (spring - p.base) * 0.42];
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2;
      const r = rng.range(0.72, 1);
      pts.push([Math.cos(a) * span * 0.56 * r, cy + Math.sin(a) * ry * r]);
      rim.push([Math.cos(a) * (span * 0.56 * r + rng.range(0.25, 0.7)), cy + Math.sin(a) * (ry * r + rng.range(0.25, 0.7))]);
    }
    m.group('core', () => {
      for (let i = 0; i < k; i++) {
        const j = (i + 1) % k;
        m.quad([rim[i]![0], rim[i]![1], 0.01], [rim[j]![0], rim[j]![1], 0.01], [pts[j]![0], pts[j]![1], 0.05], [pts[i]![0], pts[i]![1], 0.05]);
      }
    }, { solid: false, crease: 20 });
    face(m, 'shade', pts, 0.05);
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * span * 0.3;
      const hy = ry * Math.sqrt(1 - (x / (span * 0.56)) ** 2) * 0.86;
      plainBox(m, 'steel', [x - 0.16, cy - hy, 0.05], [x + 0.16, cy + hy, 0.24 * f], IDENTITY, ['-z']);
    }
    for (let j = 0; j < 3; j++) {
      const y = cy + (j - 1) * ry * 0.5;
      const hx = span * 0.5 * Math.sqrt(1 - ((y - cy) / ry) ** 2) * 0.86;
      plainBox(m, 'steel', [-hx, y - 0.12, 0.05], [hx, y + 0.12, 0.18 * f], IDENTITY, ['-z']);
    }
    // 還掛著的裝甲板。
    for (let i = 0; i < 3; i++) {
      const g = frame([rng.range(-0.32, 0.32) * span, cy + rng.range(-0.55, 0.45) * ry, 0.24 * f], 0, 0, rng.range(-9, 9));
      block(m, 'plate', [1.2, 0.9, 0.05], (x, y, z) => toFrame(g, x, y, z), { bevel: 0.025, skip: ['-z'] });
    }
    for (let i = 0; i < 6; i++) {
      const q = pts[(i * 2) % k]!;
      rebar(m, [q[0], q[1], 0.08], [-q[0] * 0.2, (cy - q[1]) * 0.2, 0.02], rng.range(0.8, 1.5), 0.035, [rng.range(-0.4, 0.4), -0.5, 0], 3);
    }
    return;
  }
  // window：雙聯窗花與圓窗；破損越大，剩下的越少。
  const z1 = 0.2 * f;
  const sub = span / 2 - 0.25;
  const sy = spring - 0.6;
  const keepL = rng.float() > p.ruin * 0.5;
  const keepR = rng.float() > p.ruin * 0.9;
  const col = (x: number, y1: number): void => {
    loft(m, 'stone', [[0.34, sill], [0.34, sill + 0.4], [0.2, sill + 0.55], [0.2, y1 - 0.4], [0.36, y1]].map(([r, y]) => [[x - r!, y!, 0.02], [x - r! * 0.6, y!, z1], [x + r! * 0.6, y!, z1], [x + r!, y!, 0.02]] as V3[]), { open: true, solid: false, crease: 40 });
  };
  if (keepL || keepR) {
    col(0, sy);
    for (const s of [-1, 1]) {
      if (!(s < 0 ? keepL : keepR)) continue;
      const lines = ([[0.3, 0.02], [0.24, z1], [0.02, z1], [-0.06, 0.02]] as const).map(([out, z]) => Array.from({ length: 8 }, (_, i): V3 => {
        const [x, y] = archPoint('round', sub - 0.3, 1 - (2 * i) / 7, out);
        return [(s * span) / 4 + x, sy + y, z];
      }));
      loft(m, 'stone', lines, { open: true, solid: false, crease: 35 });
    }
  }
  if (keepL && keepR) {
    // 圓窗：守序者的環。
    const r = span * 0.15;
    const o: V2 = [0, spring + span * 0.24];
    lathe(m, 'stone', [[r * 0.72, 0.02], [r * 0.78, z1], [r, z1], [r * 1.08, 0.02]].map(([a, y]): V2 => [a!, y!]).reverse(), 12, { frame: { o: [o[0], o[1], 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false, capB: false, crease: 40 });
  }
  // 窗台上的殘牆：從裡面塌下來的輪廓，讓暗部有層次。
  const steps = 7;
  const top = Array.from({ length: steps + 1 }, () => sill + (spring - sill) * rng.range(0.05, 0.34) * (0.6 + p.ruin));
  m.group('inlay', () => {
    for (let i = 0; i < steps; i++) {
      const a = -span / 2 + 0.3 + ((span - 0.6) * i) / steps;
      const b = -span / 2 + 0.3 + ((span - 0.6) * (i + 1)) / steps;
      m.quad([a, sill, 0.03], [b, sill, 0.03], [b, top[i + 1]!, 0.03], [a, top[i]!, 0.03]);
    }
  }, { solid: false });
  // 斜掛的鋼樑。
  const g = frameAlong([-span * 0.36, sill + 0.4, 0.06], [span * rng.range(0.15, 0.4), spring + rng.range(-1, 1.4), 0.06], [0, 0, 1]);
  plainBox(m, 'steel', [-0.02, 0, -0.13], [0.1, Math.hypot(span * 0.6, spring - sill), 0.13], g);
}

// ── 牆頂的連續拱 ────────────────────────────────────────

export type ArcadeParams = {
  length: number;
  height: number;
  bays: number;
  depth: number;
  ruin: number;
  /** 開口寬度佔一格的比例。 */
  open: number;
  /** 晶格層：鋼柱與橫拉的鋼索。 */
  lattice: boolean;
};

type Span = readonly [number, number];
const minus = (a: readonly Span[], b: readonly Span[]): Span[] => {
  let out: Span[] = [...a];
  for (const [lo, hi] of b) {
    out = out.flatMap(([x, y]): Span[] => {
      if (hi <= x || lo >= y) return [[x, y]];
      const r: Span[] = [];
      if (lo > x + 1e-4) r.push([x, lo]);
      if (hi < y - 1e-4) r.push([hi, y]);
      return r;
    });
  }
  return out;
};

/** 有拱洞、頂面破碎的牆（座標系 f：x 沿牆、y 往上、z 厚度）。頂面低於拱頂的地方，拱自然就斷了。 */
export function piercedWall(m: RuinMesh, f: Frame, p: { length: number; height: number; bays: number; depth: number; ruin: number; open: number; sill: number; spring: number; seed: number; segments: number; ends: boolean; /** 頂面最低留多高。 */ keep?: number }): void {
  const pitch = p.length / p.bays;
  const span = pitch * p.open;
  const d = p.depth / 2;
  const prof = brokenProfile(p.length, p.height, p.ruin, p.seed, clamp(p.height / 9, 0.5, 1.1)).map(([u, h]): [number, number] => [u, Math.max(h, p.keep ?? 0)]);
  const at = (x: number, y: number, z: number): V3 => toFrame(f, x, y, z);
  const topAt = (u: number): number => {
    let h = prof[0]![1];
    for (let i = 0; i + 1 < prof.length; i++) if (u >= prof[i]![0] - 1e-6 && u <= prof[i + 1]![0] + 1e-6) h = prof[i + 1]![1];
    return h;
  };
  const cuts = new Set<number>([-p.length / 2, p.length / 2]);
  for (const [u] of prof) cuts.add(u);
  for (let b = 0; b < p.bays; b++) {
    const cx = -p.length / 2 + pitch * (b + 0.5);
    for (let i = 0; i <= p.segments; i++) cuts.add(cx + archPoint('round', span, -1 + (2 * i) / p.segments, 0)[0]);
  }
  const us = [...cuts].sort((a, b) => a - b).filter((u, i, l) => i === 0 || u - l[i - 1]! > 0.03);
  // 拱在 u 的高度（開口外 = null）。
  const arch = (u: number): number | null => {
    const b = clamp(Math.floor((u + p.length / 2) / pitch), 0, p.bays - 1);
    const x = u - (-p.length / 2 + pitch * (b + 0.5));
    return Math.abs(x) >= span / 2 - 0.02 ? null : p.spring + Math.sqrt(Math.max(0, (span / 2) ** 2 - x * x));
  };
  interface Cell { u0: number; u1: number; top: number; a0: number; a1: number; open: boolean; lintel: boolean }
  const cells: Cell[] = [];
  for (let i = 0; i + 1 < us.length; i++) {
    const [u0, u1] = [us[i]!, us[i + 1]!];
    const open = arch((u0 + u1) / 2) !== null;
    const top = topAt((u0 + u1) / 2);
    const a0 = arch(u0) ?? p.spring;
    const a1 = arch(u1) ?? p.spring;
    cells.push({ u0, u1, top, a0, a1, open, lintel: open && top > Math.max(a0, a1) + 0.45 });
  }
  const spans = (k: Cell | undefined, left: boolean): Span[] => {
    if (!k) return [];
    if (!k.open) return [[0, k.top]];
    const a = left ? k.a0 : k.a1;
    const low = Math.min(p.sill, k.top);
    return k.lintel ? [[0, low], [a, k.top]] : [[0, low]];
  };
  m.group('stone', () => {
    for (const k of cells) {
      const quad = (a0: number, a1: number, t: number, e: readonly [number, number, number, number]): void => {
        m.quad(at(k.u0, a0, d), at(k.u1, a1, d), at(k.u1, t, d), at(k.u0, t, d), { edge: e });
        m.quad(at(k.u1, a1, -d), at(k.u0, a0, -d), at(k.u0, t, -d), at(k.u1, t, -d), { edge: e });
      };
      if (!k.open) quad(0, 0, k.top, [3, 3, 0, 0]);
      else {
        if (p.sill > 0.05) {
          const low = Math.min(p.sill, k.top);
          quad(0, 0, low, [3, 3, 0, 0]);
          m.quad(at(k.u0, low, d), at(k.u1, low, d), at(k.u1, low, -d), at(k.u0, low, -d));
        }
        if (k.lintel) {
          quad(k.a0, k.a1, k.top, [0, 0, 0, 0]);
          m.quad(at(k.u0, k.a0, -d), at(k.u1, k.a1, -d), at(k.u1, k.a1, d), at(k.u0, k.a0, d));
        }
      }
    }
  }, { solid: false, crease: 28 });
  m.group('core', () => {
    for (let i = 0; i < cells.length; i++) {
      const k = cells[i]!;
      if (!k.open || k.lintel) m.quad(at(k.u0, k.top, d), at(k.u1, k.top, d), at(k.u1, k.top, -d), at(k.u0, k.top, -d), { edge: [0, 0, 0, 0] });
    }
    for (let i = 0; i <= cells.length; i++) {
      if (!p.ends && (i === 0 || i === cells.length)) continue;
      const u = i < cells.length ? cells[i]!.u0 : cells[i - 1]!.u1;
      const L = spans(cells[i - 1], false);
      const R = spans(cells[i], true);
      for (const [a, b] of minus(L, R)) if (b - a > 0.02) m.quad(at(u, a, d), at(u, a, -d), at(u, b, -d), at(u, b, d), { edge: [2, 2, 0, 0] });
      for (const [a, b] of minus(R, L)) if (b - a > 0.02) m.quad(at(u, a, -d), at(u, a, d), at(u, b, d), at(u, b, -d), { edge: [2, 2, 0, 0] });
    }
  }, { solid: false, crease: 20 });
  // 拱圈的線腳與起拱的墊石：只留在拱還在的地方。
  for (let b = 0; b < p.bays; b++) {
    const cx = -p.length / 2 + pitch * (b + 0.5);
    const ok = (s: number): boolean => {
      const [x, y] = archPoint('round', span, s, 0.5);
      return topAt(clamp(cx + x, -p.length / 2 + 0.01, p.length / 2 - 0.01)) > p.spring + y + 0.1;
    };
    const n = p.segments;
    let i = 0;
    while (i < n) {
      if (!ok(-1 + (2 * i + 1) / n)) {
        i++;
        continue;
      }
      let e = i;
      while (e < n && ok(-1 + (2 * e + 1) / n)) e++;
      for (const side of [1, -1]) {
        const lines = ([[0.62, 0], [0.62, 0.12], [0.1, 0.16], [0, 0]] as const).map(([out, z]) => {
          const line: V3[] = [];
          for (let q = i; q <= e; q++) {
            const [x, y] = archPoint('round', span, side > 0 ? 1 - (2 * (n - q)) / n : 1 - (2 * (n - q)) / n, out);
            line.push(at(cx + x, p.spring + y, side * (d + z)));
          }
          return side > 0 ? line.reverse() : line;
        });
        loft(m, 'stone', lines, { open: true, solid: false, crease: 35 });
      }
      i = e;
    }
    for (const s of [-1, 1]) {
      const x = cx + (s * span) / 2;
      if (topAt(clamp(x + s * 0.2, -p.length / 2 + 0.01, p.length / 2 - 0.01)) < p.spring + 0.4) continue;
      const xa = Math.min(x - s * 0.18, x + s * 0.5);
      boxOf(m, 'stone', [xa, p.spring - 0.5, -d - 0.16], [xa + 0.68, p.spring, d + 0.16], { bevel: 0.05, frame: f });
    }
  }
}

function buildArcade(m: RuinMesh, p: ArcadeParams, c: RuinContext): void {
  const { rng } = c;
  const bays = Math.max(1, Math.round(p.bays));
  const span = (p.length / bays) * p.open;
  const spring = Math.max(1.2, Math.min(p.height * 0.5, p.height - span / 2 - 1.6));
  const d = p.depth / 2;
  const sill = Math.min(1.1, spring * 0.3);
  piercedWall(m, IDENTITY, { length: p.length, height: p.height, bays, depth: p.depth, ruin: p.ruin, open: p.open, sill, spring, seed: c.seed, segments: c.detail === 0 ? 6 : 10, ends: true });
  // 牆腳的線腳與晶紋帶。
  for (const z of [-1, 1]) bandPanel(m, { o: [0, sill * 0.5, z * (d + 0.02)], x: [z, 0, 0], y: [0, 1, 0], z: [0, 0, z] }, Math.floor(p.length / (sill * 0.8)) * sill * 0.8, sill * 0.8, (c.seed + z + 6) % 6);
  for (let b = 0; b < bays; b++) {
    const u = -p.length / 2 + (p.length / bays) * b;
    m.solid([u, 0, -d], [u + (p.length / bays) * (1 - p.open) * 0.5, spring, d]);
  }
  if (!p.lattice) return;
  // 斷掉的拱用鋼骨撐著：立柱、橫樑與一片裝甲板。
  const u = -p.length / 2 + (p.length / bays) * (rng.int(0, bays - 1) + 0.5);
  for (const s of [-1, 1]) {
    plainBox(m, 'steel', [u + s * span * 0.3 - 0.14, sill, -0.14], [u + s * span * 0.3 + 0.14, p.height * rng.range(0.7, 1.08), 0.14], IDENTITY, ['-y']);
    rebar(m, [u + s * span * 0.3, p.height * 0.7, 0], [s * 0.3, 1, 0], p.height * 0.3, 0.05, [s, -0.6, rng.range(-0.5, 0.5)], 3);
  }
  plainBox(m, 'steel', [u - span * 0.5, spring * 0.94, -0.1], [u + span * 0.5, spring * 0.94 + 0.24, 0.1]);
  boxOf(m, 'plate', [u - span * 0.28, sill + 0.1, 0.16], [u + span * 0.12, spring * 0.8, 0.24], { bevel: 0.03 });
}

// ── 門柱頂的鐘樓 ────────────────────────────────────────

export type GateheadParams = {
  /** 平面邊長、總高、底下開敞的高度。 */
  size: number;
  height: number;
  open: number;
  ruin: number;
};

/** 四面都有大拱的方塔：下半是空的（塔頂還站得上去），上半是實牆，頂端斷裂。 */
function buildGatehead(m: RuinMesh, p: GateheadParams, c: RuinContext): void {
  const { rng } = c;
  const s = p.size / 2;
  const t = clamp(p.size * 0.15, 0.7, 1.4);
  const n = c.detail === 0 ? 6 : 8;
  const span = p.size - t * 2.2;
  for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    const g: Frame = { ...f, o: toFrame(f, 0, 0, s - t / 2) };
    // 南北兩面到轉角，東西兩面夾在中間，轉角不重疊。
    const L = k % 2 === 0 ? p.size : p.size - t * 2;
    piercedWall(m, g, { length: L, height: p.height * (1 - rng.range(0, 0.22) * p.ruin), bays: 1, depth: t, ruin: p.ruin * rng.range(0.5, 1), open: span / L, sill: 0, spring: p.open - span / 2, seed: c.seed + k * 17, segments: n, ends: true, keep: p.open + 1.2 });
    // 上半：晶紋帶、細長的暗窗與線腳。
    const z = s + 0.03;
    const y = p.open + 1.7;
    bandPanel(m, { o: toFrame(f, 0, y, z), x: f.x, y: f.y, z: f.z }, Math.floor(p.size * 0.9), 1, (c.seed + k) % 6);
    // 線腳的頂面往外斜：不像能站的平台（放置規則 6）。
    for (const q of [p.open + 0.85, p.open + 2.35]) loft(m, 'stone', ([[-0.2, 0], [0.16, 0], [0.22, 0.06], [0.22, 0.17], [-0.2, 0.34]] as const).map(([a, b]) => [toFrame(f, -s - Math.max(a, 0), q + b, s + a), toFrame(f, s + Math.max(a, 0), q + b, s + a)]), { open: true, solid: false, crease: 25 });
    const top = p.height * 0.62;
    if (top - y > 2.4) for (const x of [-1, 1]) {
      const pts = windowOutline(p.size * 0.16, y + 1.6, top - 0.6, 0, 5).map(([a, b]): V3 => toFrame(f, a + x * p.size * 0.2, b, z));
      m.group('shade', () => {
        for (let i = 1; i + 1 < pts.length; i++) m.tri(pts[0]!, pts[i]!, pts[i + 1]!);
      }, { solid: false });
    }
  }
  // 轉角的附柱。
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const h = p.height * rng.range(0.55, 1) * (1 - 0.3 * p.ruin);
    boxOf(m, 'stone', [x * s - 0.42, 0, z * s - 0.42], [x * s + 0.42, h, z * s + 0.42], { bevel: 0.1, skip: ['-y'] });
    if (rng.float() > p.ruin * 0.8) loft(m, 'stone', [[0.62, 0], [0.62, 0.3], [0.42, 0.45], [0.04, 2.6]].map(([r, y]) => ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([a, b]): V3 => [x * s + a * r!, h + y!, z * s + b * r!])), { crease: 25, capA: false });
    else for (let i = 0; i < 2; i++) rebar(m, [x * s, h - 0.1, z * s], [rng.range(-0.3, 0.3), 1, rng.range(-0.3, 0.3)], rng.range(1.2, 2.4), 0.05, [x, -0.5, z], 3);
  }
  // 晶格層：夾住裂開的塔身。
  for (const y of [p.open + 4.2, p.height * 0.7]) if (y < p.height * 0.72) for (let k = 0; k < 4; k++) plainBox(m, 'brass', [-s - 0.5, y, s + 0.02], [s + 0.5, y + 0.28, s + 0.1], frame([0, 0, 0], k * 90), ['-z']);
  m.solid([-s, p.open, -s], [s, p.height * 0.8, s]);
}

// ── 基壇飾面 ────────────────────────────────────────────

export type DadoParams = { length: number; height: number; panels: number; ruin: number };

/** 高台的側面：基座、壁柱、凹板（每隔一格一枚環形浮雕）、上緣線腳。 */
function buildDado(m: RuinMesh, p: DadoParams, c: RuinContext): void {
  const { rng } = c;
  const L = p.length;
  const H = p.height;
  const n = Math.max(1, Math.round(p.panels));
  const pitch = L / n;
  const top = clamp(H * 0.15, 0.4, 0.95);
  const foot = clamp(H * 0.13, 0.3, 0.8);
  boxOf(m, 'stone', [-L / 2, 0, 0], [L / 2, foot, 0.3], { bevel: 0.06, skip: ['-z', '-y'] });
  loft(m, 'stone', [[0.04, H - top * 0.5], [0.16, H - top * 0.45], [0.28, H - Math.max(0.17, top * 0.3)], [0.28, H - 0.16]].map(([z, y]) => [[-L / 2, y!, z!], [L / 2, y!, z!]] as V3[]), { open: true, solid: false, crease: 30 });
  m.group('stone', () => m.quad([-L / 2, H - 0.16, 0.28], [L / 2, H - 0.16, 0.28], [L / 2, H - 0.015, 0], [-L / 2, H - 0.015, 0]), { solid: false });
  const y1 = H - top * 0.5;
  for (let i = 0; i <= n; i++) {
    const x = clamp(-L / 2 + i * pitch, -L / 2 + 0.4, L / 2 - 0.4);
    boxOf(m, 'stone', [x - 0.4, foot, 0], [x + 0.4, y1, 0.22], { bevel: 0.06, skip: ['-z', '-y', '+y'] });
  }
  if (H < 2.4) return;
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (i + 0.5) * pitch;
    const w = pitch / 2 - 0.75;
    if (w < 0.6) continue;
    const y0 = foot + 0.35;
    const y2 = y1 - 0.35;
    if (rng.float() < p.ruin * 0.45) {
      // 掉了一塊：露出後面的深石、裝甲板與鋼筋（這個高度是敵人的背景，不用全黑的洞）。
      face(m, 'inlay', [[x - w, y0], [x + w * 0.7, y0], [x + w, y0 + 1.2], [x + w * 0.5, y2], [x - w * 0.8, y2 - 0.6]], 0.03);
      block(m, 'plate', [w * 0.62, (y2 - y0) * 0.3, 0.05], (a, b, z) => [x - w * 0.2 + a, lerp(y0, y2, 0.42) + b, 0.09 + z], { bevel: 0.02, skip: ['-z'] });
      for (let k = 0; k < 3; k++) rebar(m, [x + w * (0.6 - k * 0.5), y2 - 0.4, 0.08], [0.1, -1, 0.05], 0.9, 0.03, [rng.range(-0.4, 0.4), 0, 0.08], 3);
      continue;
    }
    if (i % 2 === c.seed % 2) {
      const r = Math.min(w, (y2 - y0) / 2);
      const o: V2 = [x, (y0 + y2) / 2];
      const pts = Array.from({ length: 16 }, (_, k): V2 => [o[0] + Math.cos((k / 16) * Math.PI * 2) * r, o[1] + Math.sin((k / 16) * Math.PI * 2) * r]);
      face(m, 'motif', pts, 0.05, (q) => [4 + ((q[0] - o[0]) / r) * 3.92, 4 + ((q[1] - o[1]) / r) * 3.92]);
    } else bandPanel(m, { o: [x, (y0 + y2) / 2, 0.05], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, Math.floor((w * 2) / 1.2) * 1.2 || 1.2, 1.2, (c.seed + i) % 6);
  }
}

// ── 門框 ────────────────────────────────────────────────

export type PortalParams = { width: number; height: number; /** 門楣晶紋的寬度比例（主路線 1、支線 0.45、封死 0）。 */ live: number; ruin: number; /** 凸出（門旁的牆可跑時要淺）。 */ depth: number; /** 線腳與門楣往外伸多少（1 = 全寬；轉角太近時縮小）。 */ trim: number; /** 兩側的線腳、門楣要不要（生成點或抓鉤點貼著時省略）。 */ jambs: boolean; lintel: boolean };

/** 貼在門洞外側的三層門框；門楣上一條發光晶紋指路。淨空 width × height。 */
function buildPortal(m: RuinMesh, p: PortalParams, c: RuinContext): void {
  const { rng } = c;
  if (p.depth < 0.34) m.warp = ([x, y, z]) => [x, y, (z * p.depth) / 0.36];
  const hw = p.width / 2;
  const h = p.height;
  // 門形的線腳：由外往內三層。
  const k = p.trim;
  const jamb = (o: number, z: number, out = o * k): V3[] => [[hw + out, 0, z], [hw + out, h + out, z], [-hw - out, h + out, z], [-hw - out, 0, z]];
  if (p.jambs) {
    loft(m, 'stone', ([[1.25, 0], [1.25, 0.2], [1.12, 0.33], [0.72, 0.33], [0.66, 0.22], [0.4, 0.22], [0.34, 0.12], [0.04, 0.12], [0.04, 0]] as const).map(([o, z]) => jamb(o, z)), { open: true, solid: false, crease: 30 });
    loft(m, 'brass', ([[0.64, 0.22], [0.62, 0.27], [0.46, 0.27], [0.44, 0.22]] as const).map(([o, z]) => jamb(o, z)), { open: true, solid: false, crease: 30 });
    for (const s of [-1, 1]) boxOf(m, 'stone', [s > 0 ? hw + 0.06 : -hw - 1.42 * k, 0, 0], [s > 0 ? hw + 1.42 * k : -hw - 0.06, 0.95, 0.34], { bevel: 0.06, skip: ['-z', '-y'] });
  }
  // 門楣：石板與晶紋。
  if (!p.lintel) {
    m.warp = null;
    return;
  }
  const y = h + 1.25;
  const L = hw + 1.3 * k;
  const bh = clamp(p.width * 0.105, 0.6, 1.05);
  boxOf(m, 'stone', [-L, y, 0], [L, y + bh + 0.5, 0.26], { bevel: 0.07, skip: ['-z'], jitter: 0.03 * p.ruin, rng });
  boxOf(m, 'stone', [-L - 0.18, y + bh + 0.5, 0], [L + 0.18, y + bh + 0.85, 0.34], { bevel: 0.07, skip: ['-z'] });
  const cells = Math.floor((L * 1.8) / bh);
  const lit = p.live > 0 ? Math.max(3, Math.round(cells * p.live)) : 0;
  const strip = (from: number, count: number, live: boolean): void => {
    if (count > 0) bandPanel(m, { o: [(from + count / 2 - cells / 2) * bh, y + 0.25 + bh / 2, 0.29], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, count * bh, bh, c.seed % 6, live);
  };
  const a = Math.floor((cells - lit) / 2);
  strip(0, a, false);
  strip(a, lit, true);
  strip(a + lit, cells - a - lit, false);
  // 拱頂石：黃銅的環。
  lathe(m, 'brass', [[bh * 0.62, 0], [bh * 0.62, 0.1], [bh * 0.42, 0.1], [bh * 0.42, 0]], 12, { frame: { o: [0, y + bh + 0.7, 0.24], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false, capB: false, crease: 40 });
  if (p.ruin > 0.3) {
    const s = rng.sign();
    rock(m, 'core', [s * (L - 0.3), y + bh + 0.42, 0.16], [0.45, 0.2, 0.15], rng, 0);
    for (let i = 0; i < 2; i++) rebar(m, [s * (L - 0.4 + i * 0.3), y + bh + 0.6, 0.2], [s * 0.6, 0.6, 0.1], 0.7, 0.025, [s * 0.3, -0.8, 0], 3);
  }
  m.warp = null;
}

// ── 石刻掩體 ────────────────────────────────────────────

export type ReliefBlockParams = { width: number; depth: number; height: number; /** slab 倒下的浮雕板／plinth 基座／basin 石槽（花台）。 */ style: string };

/** 蓋住一塊方盒掩體的石塊：輪廓和碰撞盒相差 ≤ 0.1 m。 */
function buildReliefBlock(m: RuinMesh, p: ReliefBlockParams, c: RuinContext): void {
  const { rng } = c;
  const [x, z, h] = [p.width / 2, p.depth / 2, p.height];
  const long = p.width >= p.depth;
  const foot = Math.min(0.2, h * 0.2);
  boxOf(m, 'stone', [-x - 0.08, 0, -z - 0.08], [x + 0.08, foot, z + 0.08], { bevel: 0.05, skip: ['-y'], jitter: 0.02, rng });
  if (p.style === 'slab') {
    // 兩塊疊起來的斷板，接縫錯開。
    const k = foot + (h - foot) * 0.52;
    boxOf(m, 'stone', [-x, foot, -z], [x, k, z], { bevel: 0.06, jitter: 0.028, rng });
    const cut = x * rng.range(0.1, 0.35) * rng.sign();
    boxOf(m, 'stone', [-x - 0.03, k, -z - 0.03], [cut - 0.02, h, z + 0.03], { bevel: 0.07, jitter: 0.04, rng });
    boxOf(m, 'stone', [cut + 0.02, k, -z], [x + 0.02, h - 0.04, z], { bevel: 0.07, jitter: 0.05, rng });
  } else {
    boxOf(m, 'stone', [-x, foot, -z], [x, h - 0.2, z], { bevel: 0.05, skip: ['-y'] });
    boxOf(m, 'stone', [-x - 0.08, h - 0.2, -z - 0.08], [x + 0.08, h, z + 0.08], { bevel: 0.06 });
  }
  // 長邊兩面的晶紋帶與一道黃銅箍。
  const L = (long ? x : z) * 2;
  const bh = clamp(h * 0.34, 0.2, 0.42);
  const w = Math.max(1, Math.floor((L * 0.86) / bh)) * bh;
  const yb = p.style === 'slab' ? foot + (h - foot) * 0.26 : (foot + h - 0.2) / 2;
  for (const s of [-1, 1]) {
    const o: V3 = long ? [0, yb, s * (z + 0.045)] : [s * (x + 0.045), yb, 0];
    bandPanel(m, { o, x: long ? [s, 0, 0] : [0, 0, -s], y: [0, 1, 0], z: long ? [0, 0, s] : [s, 0, 0] }, w, bh, (c.seed + s + 6) % 6);
  }
  if (p.style !== 'basin') {
    const u = (rng.range(0.25, 0.36) * L) * rng.sign();
    if (long) plainBox(m, 'brass', [u - 0.07, 0.02, -z - 0.09], [u + 0.07, h + 0.05, z + 0.09], IDENTITY, ['-y']);
    else plainBox(m, 'brass', [-x - 0.09, 0.02, u - 0.07], [x + 0.09, h + 0.05, u + 0.07], IDENTITY, ['-y']);
  }
  for (let i = 0; i < 4; i++) {
    const s = rng.range(0.1, 0.2);
    rock(m, i % 2 ? 'core' : 'stone', [rng.sign() * (x + rng.range(0, 0.2)), 0, rng.range(-1, 1) * z], [s, Math.min(0.065, s * 0.5), s * 0.8], rng);
  }
}

// ── 便橋桁架 ────────────────────────────────────────────

export type GirderParams = { length: number; width: number; /** 欄杆高（橋面以上）、橋面以下的深度。 */ up: number; down: number; ruin: number };

/** 橋面 y = 0：兩側是連到橋底的鋼桁架，黃銅節點板；幾根斜撐已經不見了，用鋼索代替。 */
function buildGirder(m: RuinMesh, p: GirderParams, c: RuinContext): void {
  const { rng } = c;
  const L = p.length;
  const n = Math.max(2, Math.round(L / 2.5));
  const pitch = L / n;
  const [y0, y1] = [-p.down, p.up];
  for (const s of [-1, 1]) {
    const z = s * (p.width / 2 - 0.05);
    const bar = (a: V3, b: V3, r: number, slot: RuinSlot = 'steel'): void => {
      const f = frameAlong(a, b, [0, 0, 1]);
      plainBox(m, slot, [-r, 0, -r * 0.7], [r, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), r * 0.7], f, ['-y', '+y']);
    };
    plainBox(m, 'steel', [-L / 2, y1 - 0.12, z - 0.08], [L / 2, y1, z + 0.08], IDENTITY, ['-x', '+x']);
    plainBox(m, 'steel', [-L / 2, y0, z - 0.1 - (s < 0 ? 0.04 : 0)], [L / 2, y0 + 0.16, z + 0.1 + (s > 0 ? 0.04 : 0)], IDENTITY, ['-x', '+x']);
    plainBox(m, 'brass', [-L / 2, -0.12, z + s * 0.1 - 0.03], [L / 2, 0.04, z + s * 0.1 + 0.03], IDENTITY, ['-x', '+x']);
    for (let i = 0; i <= n; i++) {
      const x = clamp(-L / 2 + i * pitch, -L / 2 + 0.08, L / 2 - 0.08);
      bar([x, y0, z], [x, y1, z], 0.075);
      boxOf(m, 'brass', [x - 0.2, y0, z - 0.1 - (s < 0 ? 0.06 : 0)], [x + 0.2, y0 + 0.3, z + 0.1 + (s > 0 ? 0.06 : 0)], { bevel: 0 });
      if (i === n) continue;
      const flip = i % 2 === 0;
      if (rng.float() < p.ruin * 0.35) rod(m, 'brass', [x, flip ? y0 : y1, z], [x + pitch, flip ? y1 - 0.3 : y0 + 0.3, z], 0.025, 3);
      else bar([x, flip ? y0 + 0.1 : y1 - 0.1, z], [x + pitch, flip ? y1 - 0.1 : y0 + 0.1, z], 0.06);
      // 幾格用裝甲板當擋板。
      if (rng.float() < 0.34) plainBox(m, 'plate', [x + 0.12, 0.12, z - 0.05], [x + pitch - 0.12, y1 - 0.2, z + 0.05]);
    }
  }
}

// ── 坡道飾邊 ────────────────────────────────────────────

export type RampTrimParams = { width: number; rise: number; run: number; ruin: number };

/** 有碰撞的坡道（ramp）的飾邊：踏步線與兩側的斜石樑。沒有扶手與外側的牆——那裡沒有碰撞。原點與方向和 stairTrim 相同。 */
function buildRampTrim(m: RuinMesh, p: RampTrimParams, c: RuinContext): void {
  const { rng } = c;
  const [hw, hr] = [p.width / 2, p.run / 2];
  const y = (z: number): number => ((hr - z) * p.rise) / p.run;
  const n = clamp(Math.round(p.rise / 0.34), 3, c.detail === 0 ? 6 : 16);
  for (let i = 0; i < n; i++) {
    const z = hr - (p.run * (i + 0.5)) / n;
    m.group(i % 4 === 3 ? 'brass' : 'stone', () => {
      const a = z + 0.09;
      const b = z - 0.09;
      const e = (): number => (rng.float() < p.ruin * 0.5 ? rng.range(0.4, 1.5) : 0.02);
      const [L, R] = [-hw + e(), hw - e()];
      m.quad([L, y(a) + 0.005, a], [R, y(a) + 0.005, a], [R, y(b) + 0.03, b + 0.07], [L, y(b) + 0.03, b + 0.07]);
      m.quad([L, y(b) + 0.03, b + 0.07], [R, y(b) + 0.03, b + 0.07], [R, y(b) + 0.006, b], [L, y(b) + 0.006, b]);
    }, { solid: false, crease: 20 });
  }
  for (const s of [-1, 1]) {
    const ring = (z: number): V3[] => {
      const t = y(z);
      const [a, b] = [s * hw, s * (hw + 0.26)];
      return [[a, Math.max(-0.02, t - 0.5), z], [b, Math.max(-0.02, t - 0.42), z], [b, t + 0.02, z], [s * (hw + 0.2), t + 0.09, z], [a, t + 0.09, z]];
    };
    loft(m, 'stone', [ring(hr), ring(hr - p.run * 0.12), ring(-hr)], { crease: 25 });
    const w = 0.36;
    const len = Math.hypot(p.run, p.rise) * 0.84;
    const u: V3 = [0, (s * p.rise) / Math.hypot(p.run, p.rise), (-s * p.run) / Math.hypot(p.run, p.rise)];
    const f: Frame = { o: [s * (hw + 0.275), y(-hr * 0.12) - 0.2, -hr * 0.12], x: u, y: [0, Math.abs(u[2]), (s * u[1]) * s * s], z: [s, 0, 0] };
    bandPanel(m, f, Math.floor(len / w) * w, w, (c.seed + s + 6) % 6);
  }
}

const WALLY = 0.38;

export const TEMPLE = [
  defineRuin<BayParams>({
    kind: 'bay',
    label: '神殿立面',
    group: 'wall',
    limit: () => 1100,
    defaults: { style: 'window', width: 10.5, height: 28.4, base: 0, foot: 0, shafts: 'both', depth: 0.34, low: 0.34, ruin: 0.5 },
    options: { style: ['window', 'relief', 'lattice', 'patched', 'portal', 'plain'], shafts: ['both', 'left', 'right', 'none'] },
    ranges: { width: [5, 14, 0.25], height: [12, 34, 0.5], base: [0, 16, 0.5], foot: [0, 16, 0.5], depth: [0.15, 0.35, 0.01], low: [0.1, 0.35, 0.01], ruin: [0, 1, 0.05] },
    variants: [
      { label: '巨窗', params: {} },
      { label: '行列浮雕', params: { style: 'relief' } },
      { label: '外殼剝落', params: { style: 'lattice' } },
      { label: '裝甲板修補', params: { style: 'patched' } },
      { label: '大門上方', params: { style: 'portal', base: 9.5, width: 14 } },
    ],
    bounds: (p) => ({ min: [-p.width / 2 - 1.3, Math.min(0, p.foot - 1), 0], max: [p.width / 2 + 1.3, p.height, WALLY] }),
    build: buildBay,
  }),
  defineRuin<ArcadeParams>({
    kind: 'arcade',
    label: '連續拱',
    group: 'crown',
    limit: (p) => 400 + Math.max(1, p.bays) * 420,
    defaults: { length: 20, height: 10, bays: 3, depth: 1.2, ruin: 0.55, open: 0.66, lattice: true },
    ranges: { length: [6, 60, 0.5], height: [4, 18, 0.5], bays: [1, 8, 1], depth: [0.6, 2, 0.1], ruin: [0, 1, 0.05], open: [0.4, 0.8, 0.02] },
    variants: [{ label: '破損', params: {} }, { label: '完整', params: { ruin: 0.05, lattice: false } }, { label: '重損', params: { ruin: 0.9 } }],
    bounds: (p) => ({ min: [-p.length / 2 - 1.6, -0.1, -p.depth / 2 - 1], max: [p.length / 2 + 1.6, p.height * 1.15 + 1, p.depth / 2 + 1] }),
    gaps: (p) => {
      const span = (p.length / Math.max(1, p.bays)) * p.open;
      return [{ pos: [0, Math.max(1.2, p.height * 0.5) + archRise('round', span) * 0.3, 0], size: [span, p.depth * 2], strength: 0.8 }];
    },
    build: buildArcade,
  }),
  defineRuin<GateheadParams>({
    kind: 'gatehead',
    label: '門柱頂的鐘樓',
    group: 'crown',
    limit: () => 2300,
    defaults: { size: 6.5, height: 16, open: 7.6, ruin: 0.5 },
    ranges: { size: [4, 12, 0.5], height: [10, 26, 0.5], open: [4, 12, 0.2], ruin: [0, 1, 0.05] },
    variants: [{ label: '破損', params: {} }, { label: '完整', params: { ruin: 0.05 } }],
    bounds: (p) => ({ min: [-p.size / 2 - 1.8, 0, -p.size / 2 - 1.8], max: [p.size / 2 + 1.8, p.height * 1.12 + 3, p.size / 2 + 1.8] }),
    build: buildGatehead,
  }),
  defineRuin<DadoParams>({
    kind: 'dado',
    label: '基壇飾面',
    group: 'wall',
    limit: (p) => 120 + Math.max(1, p.panels) * 130,
    defaults: { length: 16, height: 6, panels: 4, ruin: 0.4 },
    ranges: { length: [2, 48, 0.5], height: [0.6, 8, 0.1], panels: [1, 12, 1], ruin: [0, 1, 0.05] },
    variants: [{ label: '基壇', params: {} }, { label: '樓板側緣', params: { height: 0.6 } }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.1, 0, 0], max: [p.length / 2 + 0.1, p.height, WALLY] }),
    build: buildDado,
  }),
  defineRuin<PortalParams>({
    kind: 'portal',
    label: '門框與晶紋',
    group: 'wall',
    limit: () => 420,
    defaults: { width: 10, height: 8, live: 1, ruin: 0.4, depth: 0.36, trim: 1, jambs: true, lintel: true },
    ranges: { width: [4, 14, 0.5], height: [4, 12, 0.5], live: [0, 1, 0.05], ruin: [0, 1, 0.05], depth: [0.05, 0.36, 0.01], trim: [0.3, 1, 0.05] },
    variants: [{ label: '主路線', params: {} }, { label: '支線', params: { width: 6, height: 6, live: 0.45 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 2.8, 0, 0], max: [p.width / 2 + 2.8, p.height + 5, WALLY] }),
    build: buildPortal,
  }),
  defineRuin<RampTrimParams>({
    kind: 'rampTrim',
    label: '坡道飾邊',
    group: 'stairs',
    limit: () => 260,
    defaults: { width: 6, rise: 6, run: 12, ruin: 0.4 },
    ranges: { width: [2, 24, 0.5], rise: [1, 12, 0.25], run: [2, 30, 0.5], ruin: [0, 1, 0.05] },
    variants: [{ label: '坡道', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.4, -0.1, -p.run / 2 - 0.1], max: [p.width / 2 + 0.4, p.rise + 0.3, p.run / 2 + 0.2] }),
    build: buildRampTrim,
  }),
  defineRuin<ReliefBlockParams>({
    kind: 'reliefBlock',
    label: '石刻掩體',
    group: 'ground',
    limit: () => 420,
    defaults: { width: 2.4, depth: 1, height: 1.1, style: 'slab' },
    options: { style: ['slab', 'plinth', 'basin'] },
    ranges: { width: [0.6, 10, 0.1], depth: [0.6, 6, 0.1], height: [0.5, 3, 0.05] },
    variants: [{ label: '浮雕板', params: {} }, { label: '基座', params: { style: 'plinth' } }, { label: '石槽', params: { style: 'basin', width: 4, depth: 2, height: 0.9 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.5, 0, -p.depth / 2 - 0.4], max: [p.width / 2 + 0.5, p.height + 0.1, p.depth / 2 + 0.4] }),
    build: buildReliefBlock,
  }),
  defineRuin<GirderParams>({
    kind: 'girder',
    label: '便橋桁架',
    group: 'lattice',
    limit: (p) => 200 + p.length * 60,
    defaults: { length: 20, width: 3.2, up: 1.04, down: 0.6, ruin: 0.4 },
    ranges: { length: [4, 40, 0.5], width: [1.5, 6, 0.1], up: [0.4, 2, 0.05], down: [0.3, 2, 0.05], ruin: [0, 1, 0.05] },
    variants: [{ label: '便橋', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.2, -p.down - 0.1, -p.width / 2 - 0.3], max: [p.length / 2 + 0.2, p.up + 0.1, p.width / 2 + 0.3] }),
    build: buildGirder,
  }),
];

/** 晶紋帶沿圓弧的一段（星盤與星圖共用）：半徑 r0–r1、角度 a0–a1（弧度）；at 把 (半徑, 角度) 換成座標。 */
export function arcBand(m: RuinMesh, r0: number, r1: number, a0: number, a1: number, at: (r: number, a: number) => V3, row: number, live: boolean, flip: boolean): void {
  const steps = Math.max(2, Math.round((Math.abs(a1 - a0) * (r0 + r1)) / 2 / 1.2));
  const lower: V3[] = [];
  const upper: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = lerp(a0, a1, i / steps);
    lower.push(at(flip ? r1 : r0, a));
    upper.push(at(flip ? r0 : r1, a));
  }
  bandStrip(m, lower, upper, r1 - r0, row, live);
}

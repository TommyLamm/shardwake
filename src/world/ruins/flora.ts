// 聖林的植物（M7-12）：樹、巨根、藤、草與花。
// - 枝幹與根是放樣的變徑管（limb：截面有四、五道起伏，貼樹皮），樹冠＝實心的葉面核心＋外面一層葉叢面片（RuinMesh.sprig → world/Foliage.ts）。
// - 中、低畫質（密度 < 1）樹冠只有核心；草與花是面片，中畫質少放、低畫質不放。
// - 貼地的草：走道 ≤ 0.15 m、其他 ≤ 0.35 m（蟎雷高 0.55 m，要看得到）；高的蕨與花只放在牆腳與花台上。
import { LEAF_CELLS, type LeafCell } from '@/world/foliagePattern';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { TAU, add, clamp, cross, dot, lerp, loft, mad, mul, norm, smoothstep, sub, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';

/** 有葉片的畫質（高、極致）。 */
export const leafy = (c: RuinContext): boolean => c.detail > 0 && c.density >= 1;
/** 散布的草與花：依密度增減，低畫質沒有。 */
export const sown = (n: number, c: RuinContext): number => (c.detail === 0 ? 0 : Math.round(n * Math.min(2, c.density)));

export interface LimbOptions {
  /** 上緣收成一道脊（橫的枝與根：沒有看起來能站的平面）。 */
  ridge?: boolean;
  slot?: RuinSlot;
  /** 截面的起伏（半徑的比例）與沿長度扭轉幾圈。 */
  flute?: number;
  twist?: number;
  seed?: number;
  capA?: boolean;
  capB?: boolean;
  /** 壓扁：垂直方向的倍率（貼牆的根）。 */
  flat?: { axis: V3; k: number };
}

/** 枝、幹、根：沿路徑放樣，半徑 r(t)；截面不是圓的，有幾道縱向的筋。 */
export function limb(m: RuinMesh, path: readonly V3[], r: number | ((t: number) => number), sides: number, o: LimbOptions = {}): void {
  const n = path.length;
  if (n < 2) return;
  const rad = typeof r === 'number' ? (): number => r : r;
  const [fl, tw, sd] = [o.flute ?? 0.12, o.twist ?? 0.35, o.seed ?? 0];
  let t0 = norm(sub(path[1]!, path[0]!));
  let x: V3 = norm(cross(Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], t0));
  const rings: V3[][] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    t0 = norm(sub(path[Math.min(n - 1, i + 1)]!, path[Math.max(0, i - 1)]!));
    x = norm(mad(x, t0, -dot(x, t0)));
    // 有脊的：第 0 個點朝正上方。
    if (o.ridge && Math.abs(t0[1]) < 0.94) x = norm(mad([0, 1, 0], t0, -t0[1]));
    const y = cross(t0, x);
    const ring: V3[] = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * TAU;
      const w = rad(t) * (o.ridge && k === 0 ? 1.36 : 1 + fl * (Math.sin(a * 3 + t * tw * TAU + sd) * 0.6 + Math.sin(a * 5 - t * 2 + sd * 1.7) * 0.4));
      let off: V3 = add(mul(x, Math.cos(a) * w), mul(y, Math.sin(a) * w));
      if (o.flat) off = mad(off, o.flat.axis, dot(off, o.flat.axis) * (o.flat.k - 1));
      ring.push(add(path[i]!, off));
    }
    rings.push(ring);
  }
  loft(m, o.slot ?? 'bark', rings, { crease: 75, capA: o.capA ?? true, capB: o.capB ?? true });
}

/** 平滑的曲線：通過控制點，每段再切 k 份（Catmull–Rom）。 */
export function curve(p: readonly V3[], k: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i + 1 < p.length; i++) {
    const [a, b, c, d] = [p[Math.max(0, i - 1)]!, p[i]!, p[i + 1]!, p[Math.min(p.length - 1, i + 2)]!];
    for (let j = 0; j < k; j++) {
      const t = j / k;
      const q = (x: 0 | 1 | 2): number => 0.5 * (2 * b[x] + (c[x] - a[x]) * t + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * t * t + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * t * t * t);
      out.push([q(0), q(1), q(2)]);
    }
  }
  out.push(p[p.length - 1]!);
  return out;
}

/** 樹種：葉叢用哪幾格、核心用哪個材質。 */
export type LeafKind = 'broad' | 'fine' | 'bloom' | 'gold';
const KIND: Readonly<Record<LeafKind, { cells: readonly LeafCell[]; core: RuinSlot }>> = {
  broad: { cells: ['broad', 'broad', 'fine'], core: 'leaf' },
  fine: { cells: ['fine', 'fine', 'broad'], core: 'leafLight' },
  bloom: { cells: ['blossom', 'blossom', 'broad'], core: 'leaf' },
  gold: { cells: ['gold', 'fine'], core: 'leafLight' },
};

/** 一團樹冠：凹凸的實心核心（投影、遮光、中低畫質就是它），外面一層葉叢。low = 這團在整棵樹的明暗（0 暗–1 亮）。 */
export function lobe(m: RuinMesh, c: RuinContext, o: V3, r: V3, kind: LeafKind = 'broad', low = 0.5, rows = 4): void {
  const { rng } = c;
  const cards = leafy(c);
  const k = KIND[kind];
  const n = c.detail === 0 || cards ? 6 : 9;
  const rn = c.detail === 0 || cards ? 3 : rows;
  const s = cards ? 0.8 : 1.02;
  const ph = rng.range(0, TAU);
  const wob = Array.from({ length: n * (rn + 1) }, () => rng.range(0.84, 1.14));
  const rings: V3[][] = [];
  for (let j = 0; j <= rn; j++) {
    // 由下往上：下面平、上面鼓；頂端是一個角而不是平面。
    const v = lerp(-0.42, 1, j / rn) * (Math.PI / 2);
    const [cy, sy] = [j === rn ? 0.06 : Math.cos(v), Math.sin(v)];
    rings.push(Array.from({ length: n }, (_, i): V3 => {
      const a = ((i + (j % 2) * 0.5) / n) * TAU + ph;
      const w = wob[j * n + i]! * s;
      return [o[0] + Math.cos(a) * r[0] * cy * w, o[1] + sy * r[1] * s * (0.92 + 0.12 * wob[(j * n + i * 3) % wob.length]!), o[2] + Math.sin(a) * r[2] * cy * w];
    }));
  }
  loft(m, k.core, rings, { crease: 100 });
  if (!cards) return;
  const mean = (r[0] + r[1] + r[2]) / 3;
  const size = clamp(mean * 1.1, 0.7, 2.4);
  const count = Math.max(6, Math.round(((4 * Math.PI * mean * mean * 0.44) / (size * size * 0.5)) * Math.min(1.5, c.density)));
  for (let i = 0; i < count; i++) {
    // 黃金螺旋：平均分佈在橢球的上面八成。
    const y = lerp(1, -0.5, (i + 0.5) / count);
    const q = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * 2.39996 + ph;
    const d: V3 = [Math.cos(a) * q, y, Math.sin(a) * q];
    const w = rng.range(0.78, 0.98);
    const up = norm([d[0] / r[0], d[1] / r[1] + 0.12, d[2] / r[2]]);
    m.sprig('clump', LEAF_CELLS[k.cells[i % k.cells.length]!], [o[0] + d[0] * r[0] * w, o[1] + d[1] * r[1] * w, o[2] + d[2] * r[2] * w], up, size * rng.range(0.85, 1.2), { yaw: rng.range(0, TAU), tint: clamp(low * 0.55 + (y + 0.5) * 0.3 + rng.range(-0.14, 0.14), 0, 1), sway: 0.09 });
  }
}

/** 一棵樹的枝與樹冠：從 base 往上分成 n 枝，末端各一團。r = 樹冠半徑、h = 樹冠高。 */
export function canopy(m: RuinMesh, c: RuinContext, base: V3, r: number, h: number, thick: number, kind: LeafKind, n = 6, drop = 0.5): void {
  const { rng } = c;
  const top: V3 = [base[0], base[1] + h * drop, base[2]];
  const m2 = c.detail === 0 ? Math.min(n, 3) : n;
  const ph = rng.range(0, TAU);
  for (let i = 0; i < m2; i++) {
    const a = ph + (i / m2) * TAU + rng.range(-0.2, 0.2);
    const u = r * rng.range(0.56, 0.66);
    const y = top[1] + h * rng.range(-0.2, 0.08);
    const e: V3 = [top[0] + Math.cos(a) * u, y, top[2] + Math.sin(a) * u];
    const mid: V3 = [lerp(base[0], e[0], 0.5), lerp(base[1], e[1], 0.32), lerp(base[2], e[2], 0.5)];
    limb(m, c.detail === 0 ? [base, e] : curve([base, mid, e], c.detail + 1), (t) => thick * lerp(0.62, 0.16, t), c.detail === 0 ? 3 : 5, { capA: false, capB: false, seed: i });
    const s = r * rng.range(0.4, 0.5);
    lobe(m, c, [e[0], e[1] + h * 0.06, e[2]], [s, Math.min(s * 0.72, h * 0.42), s], kind, 0.4 + 0.12 * (i % 3));
  }
  // 頂上的主團：高過四周，輪廓才不是一顆球。
  const s = r * 0.56;
  limb(m, [base, [top[0], top[1] + h * 0.1, top[2]]], (t) => thick * lerp(0.7, 0.2, t), 5, { capA: false, capB: false });
  lobe(m, c, [top[0], top[1] + h * 0.26, top[2]], [s, Math.min(s * 0.8, h * 0.46), s], kind, 0.85);
}

/** 樹腳的板根：從幹面往外、往下收進地面。R = 幹的半徑、out = 伸多遠、high = 起點高度。 */
export function buttress(m: RuinMesh, c: RuinContext, R: number, out: number, high: number, n: number, y = 0, o: V3 = [0, 0, 0]): void {
  const { rng } = c;
  const count = c.detail === 0 ? Math.min(3, n) : n;
  for (let i = 0; i < count; i++) {
    const a = ((i + rng.range(-0.25, 0.25)) / count) * TAU;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const L = out * rng.range(0.75, 1);
    const b = rng.range(-0.3, 0.3) * L;
    const at = (d: number, yy: number, s: number): V3 => [o[0] + cx * (R + d) - cz * b * s, y + yy, o[2] + cz * (R + d) + cx * b * s];
    limb(m, curve([at(-R * 0.22, high * rng.range(0.8, 1.1), 0), at(L * 0.12, high * 0.4, 0), at(L * 0.45, high * 0.1, 0.4), at(L, -0.06, 1)], c.detail === 0 ? 1 : 2), (t) => Math.max(0.03, Math.min(R * 0.34, out * 1.1) * (1 - 0.82 * t)), c.detail === 0 ? 4 : 6, { capA: false, capB: false, seed: i * 2 });
  }
}

// ── 樹 ──────────────────────────────────────────────────

export type SacredTreeParams = {
  /** 地面到樹冠中心、樹幹碰撞圓柱的直徑與高度（外形包住它，凸出 ≤ 0.33 m）。 */
  height: number;
  dia: number;
  trunk: number;
  crown: number;
  crownHeight: number;
  leaf: string;
  /** 板根伸多遠（m；貼地的部分）。 */
  root: number;
  /** 樹幹上爬不爬藤（旁邊是跑牆面的不爬）。 */
  vines: boolean;
};

function buildTree(m: RuinMesh, p: SacredTreeParams, c: RuinContext): void {
  const R = p.dia / 2;
  const k = c.detail === 0 ? 6 : p.dia > 1.4 ? 14 : 9;
  // 樹冠比碰撞圓柱高很多時，樹幹跟著往上長。
  const H = Math.max(p.trunk, p.height - p.crownHeight * 0.45);
  // 截面最凹的地方也包得住碰撞圓柱。
  const lift = Math.min(0.16, R * 0.3);
  const rad = (t: number): number => (R + lift) * (1.02 + 0.16 * Math.max(0, 1 - t * 5) ** 2);
  const rows = c.detail === 0 ? 2 : clamp(Math.round(H / 1.6), 3, 9);
  limb(m, Array.from({ length: rows + 1 }, (_, i): V3 => [0, (H * i) / rows - (i === 0 ? 0.05 : 0), 0]), rad, k, { flute: Math.min(0.1, (lift / R) * 0.6), twist: 0.5, capB: false, seed: c.seed });
  if (p.root > 0) buttress(m, c, R + lift * 0.6, Math.min(0.3, p.root), Math.min(0.9, H * 0.16), p.dia > 1.4 ? 9 : 5);
  m.solid([-R, 0, -R], [R, H, R]);
  const base: V3 = [0, H - 0.25, 0];
  canopy(m, c, base, p.crown, p.crownHeight, R + lift, p.leaf as LeafKind, p.crown > 3 ? 7 : 5, clamp((p.height - H + 0.25) / p.crownHeight, 0.2, 0.9));
  m.solid([-p.crown * 0.6, p.height - p.crownHeight * 0.3, -p.crown * 0.6], [p.crown * 0.6, p.height + p.crownHeight * 0.4, p.crown * 0.6]);
  // 樹幹上的藤葉。
  if (p.vines && leafy(c)) for (let i = 0; i < Math.round(H * p.dia * 0.8); i++) {
    const a = c.rng.range(0, TAU);
    const y = H * c.rng.float() ** 1.4;
    m.sprig('pad', LEAF_CELLS.ivy, [Math.cos(a) * (R + lift + 0.07), y, Math.sin(a) * (R + lift + 0.07)], [Math.cos(a), 0.16, Math.sin(a)], c.rng.range(0.5, 0.8) * Math.min(1, p.dia), { yaw: c.rng.range(-0.5, 0.5), tint: c.rng.range(0.2, 0.7), sway: 0 });
  }
}

// ── 牆上的根與藤 ────────────────────────────────────────

export type RootWallParams = { width: number; height: number; /** 主根幾條、最粗的半徑（m）。 */ count: number; thick: number; /** 凸出上限（m）。 */ depth: number; leaf: number };

/** 從牆頂爬下來的巨根：貼著牆面分岔、交纏，到地面收進牆腳。z = 0 是牆面；全部凸出 ≤ depth。 */
function buildRootWall(m: RuinMesh, p: RootWallParams, c: RuinContext): void {
  const { rng } = c;
  const n = c.detail === 0 ? Math.max(2, Math.ceil(p.count * 0.5)) : p.count;
  const sides = c.detail === 0 ? 4 : 6;
  const main: V3[][] = [];
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : i / (n - 1) - 0.5;
    const r = p.thick * rng.range(0.6, 1) * (1 - Math.abs(u) * 0.5);
    const z = Math.min(p.depth * 0.5, r * 0.5);
    const [x0, x1] = [u * p.width * 0.42 + rng.range(-0.3, 0.3), u * p.width * rng.range(0.8, 1)];
    const ph = rng.range(0, TAU);
    const pts = Array.from({ length: 6 }, (_, k): V3 => {
      const t = k / 5;
      return [clamp(lerp(x0, x1, t ** 1.4) + Math.sin(t * 7 + ph) * p.width * 0.06, -p.width / 2, p.width / 2), lerp(p.height + 0.2, -0.05, t), z * (0.75 + 0.25 * Math.sin(t * 5 + ph))];
    });
    const path = c.detail === 0 ? pts : curve(pts, 2);
    // 牆面方向壓扁：最厚的地方剛好到 depth。
    const k = Math.min(1, (p.depth - z) / (r * 1.12));
    limb(m, path, (t) => r * (1 - 0.55 * t), sides, { flat: { axis: [0, 0, 1], k }, capA: false, capB: false, seed: i * 3 });
    main.push(path);
    // 支根。
    for (let q = 0; q < (c.detail === 0 ? 0 : 3); q++) {
      const s = path[Math.min(path.length - 2, 1 + Math.floor(rng.range(0.1, 0.8) * (path.length - 2)))]!;
      const dir = rng.sign();
      const L = rng.range(0.12, 0.3) * p.height;
      const e: V3 = [clamp(s[0] + dir * L * rng.range(0.25, 0.6), -p.width / 2, p.width / 2), Math.max(0, s[1] - L), 0.06];
      limb(m, curve([s, [lerp(s[0], e[0], 0.7), lerp(s[1], e[1], 0.35), 0.1], e], 2), (t) => r * 0.42 * (1 - 0.8 * t), 4, { flat: { axis: [0, 0, 1], k: 0.7 }, capA: false, capB: false });
    }
  }
  if (p.leaf > 0 && leafy(c)) for (const path of main) for (let i = 0; i < Math.round(p.height * 0.55 * p.leaf); i++) {
    const q = path[Math.floor(rng.float() * path.length)]!;
    m.sprig('pad', LEAF_CELLS.ivy, [q[0] + rng.range(-0.8, 0.8), q[1] + rng.range(-0.5, 0.5), rng.range(0.06, Math.max(0.08, p.depth - 0.12))], [0, 0.12, 1], rng.range(0.7, 1.3), { yaw: rng.range(-0.4, 0.4), tint: rng.range(0.25, 0.8), sway: 0 });
  }
}

export type IvyParams = { width: number; height: number; /** 每 m² 幾片。 */ dense: number; /** 垂下來的那一排：fern 沒有／vine／wisteria／moss／tendril。 */ hang: string; /** 垂多長（m）。 */ drop: number };

/** 貼牆的藤葉（牆頂往下）：原點在上緣中央。中、低畫質只有幾條莖。 */
function buildIvy(m: RuinMesh, p: IvyParams, c: RuinContext): void {
  const { rng } = c;
  const stems = c.detail === 0 ? 2 : Math.max(2, Math.round(p.width / 1.6));
  for (let i = 0; i < stems; i++) {
    const x = ((i + rng.range(0.25, 0.75)) / stems - 0.5) * p.width;
    const L = p.height * rng.range(0.5, 1);
    const ph = rng.range(0, 6);
    limb(m, curve([[x, 0.1, 0.03], [x + 0.2 * Math.sin(ph), -L * 0.35, 0.05], [x + 0.35 * Math.sin(ph + 2), -L * 0.7, 0.05], [x + 0.2 * Math.sin(ph + 4), -L, 0.03]], c.detail === 0 ? 1 : 2), (t) => 0.045 * (1 - 0.7 * t), 3, { capA: false, capB: false });
  }
  if (c.detail === 0) return;
  if (!leafy(c)) {
    // 中畫質：幾塊葉面貼片。
    for (let i = 0; i < Math.round(p.width * p.height * 0.12); i++) {
      const [x, y] = [rng.range(-0.45, 0.45) * p.width, -p.height * rng.float() ** 1.6];
      m.sprig('pad', LEAF_CELLS.ivy, [x, y, 0.09], [0, 0.1, 1], rng.range(1.2, 1.9), { tint: rng.range(0.3, 0.8), sway: 0 });
    }
    return;
  }
  const n = Math.round(p.width * p.height * p.dense);
  for (let i = 0; i < n; i++) {
    // 上面密、下面稀，下緣參差。
    const x = rng.range(-0.5, 0.5) * p.width;
    const lim = p.height * (0.55 + 0.45 * Math.sin(x * 1.7 + c.seed) ** 2);
    const y = -lim * rng.float() ** 1.5;
    // 上半部多用大片的，底下是散開的小葉。
    const big = y > -p.height * 0.55 && i % 2 === 0;
    m.sprig('pad', big ? LEAF_CELLS.patch : LEAF_CELLS.ivy, [x, y, rng.range(0.06, 0.2)], [rng.range(-0.15, 0.15), 0.18, 1], big ? rng.range(1.5, 2.3) : rng.range(0.8, 1.4), { yaw: rng.range(-0.45, 0.45), tint: clamp(0.62 + (y / p.height) * 0.4 + rng.range(-0.2, 0.2), 0, 1), sway: 0 });
  }
  if (p.hang !== 'none') {
    const cell = LEAF_CELLS[p.hang as LeafCell];
    for (let i = 0; i < Math.round(p.width * 1.1); i++) {
      const x = ((i + rng.range(0.1, 0.9)) / Math.round(p.width * 1.1) - 0.5) * p.width;
      const L = p.drop * rng.range(0.5, 1);
      m.sprig('strand', cell, [x, rng.range(-0.1, 0.15), 0.2], [0, 1, 0], Math.min(1.5, L * 0.6), { height: L, yaw: rng.range(-0.5, 0.5), tint: rng.range(0.4, 0.9), sway: 0.05 * L });
    }
  }
}

export type HangingParams = { width: number; depth: number; drop: number; count: number; leaf: string };

/** 從頂上垂下的藤與苔絲（掛點 y = 0）：頂端一段粗藤，往下是葉串。 */
function buildHanging(m: RuinMesh, p: HangingParams, c: RuinContext): void {
  const { rng } = c;
  const n = Math.max(2, Math.round(p.count * (c.detail === 0 ? 0.4 : 1)));
  for (let i = 0; i < n; i++) {
    const [x, z] = [rng.range(-0.5, 0.5) * p.width, rng.range(-0.5, 0.5) * p.depth];
    const L = p.drop * rng.range(0.45, 1);
    limb(m, [[x, 0.1, z], [x + 0.06, -L * 0.4, z], [x, -L * (leafy(c) ? 0.8 : 1), z + 0.05]], (t) => 0.03 * (1 - 0.6 * t), 3, { capA: false, capB: false });
    if (c.detail === 0) continue;
    // 一節一節接起來：長的藤用好幾段，葉子大小才一致。
    const seg = Math.min(2.6, L);
    for (let k = 0; k < Math.ceil(L / (seg * 0.8)); k++) m.sprig('strand', LEAF_CELLS[p.leaf as LeafCell], [x, -k * seg * 0.8, z], [0, 1, 0], seg * 0.5, { height: Math.min(seg, L - k * seg * 0.8), yaw: rng.range(0, 3), tint: rng.range(0.35, 0.85), sway: 0.045 * Math.min(4, (k + 1) * seg) });
  }
}

// ── 地面 ────────────────────────────────────────────────

export type MeadowParams = { width: number; depth: number; /** 草高（m）。 */ height: number; /** 每 m² 幾叢。 */ dense: number; /** 花占多少（0–1）。 */ bloom: number; kind: string; /** 中央這麼寬（m）的走道只留短草。 */ lane: number };

/** 一片草地：kind = grass 草／fern 蕨／mixed 花草／litter 落葉與花瓣；走道兩側往外越長越密。 */
function buildMeadow(m: RuinMesh, p: MeadowParams, c: RuinContext): void {
  const { rng } = c;
  const n = sown(p.width * p.depth * p.dense, c);
  for (let i = 0; i < n; i++) {
    // 橢圓形，邊緣稀疏。
    const a = rng.range(0, TAU);
    const r = Math.sqrt(rng.float());
    const [x, z] = [Math.cos(a) * r * p.width * 0.5, Math.sin(a) * r * p.depth * 0.5];
    const lane = p.lane > 0 ? smoothstep(p.lane / 2 - 0.2, p.lane / 2 + 0.8, Math.abs(x)) : 1;
    const h = lerp(Math.min(0.13, p.height), p.height, lane) * lerp(1, 0.6, r * r) * rng.range(0.7, 1);
    if (p.kind === 'litter' || h < 0.05) {
      m.sprig('pad', LEAF_CELLS.litter, [x, 0.02 + 0.02 * rng.float(), z], [0, 1, 0], rng.range(0.7, 1.3), { yaw: rng.range(0, TAU), tint: rng.range(0.4, 0.9), fade: 30, sway: 0 });
      continue;
    }
    const flower = rng.float() < p.bloom && lane > 0.6 && p.height > 0.2;
    const cell = flower ? (i % 3 === 0 ? LEAF_CELLS.white : LEAF_CELLS.violet) : p.kind === 'fern' && lane > 0.6 ? LEAF_CELLS.fern : LEAF_CELLS.grass;
    m.sprig('tuft', cell, [x, -0.02, z], [0, 1, 0], h * rng.range(1.5, 2.1), { height: Math.min(0.35, h * (flower ? 1.2 : 1)), yaw: rng.range(0, TAU), tint: rng.range(0.25, 0.95), fade: 34, sway: 0.12 * h });
  }
}

export type MossMoundParams = { length: number; depth: number; height: number; /** 上面的草最多多高（m）。 */ grass: number };

/** 牆腳的苔堆（z = 0 是牆）：高 ≤ 0.15 m，後面一排蕨與花。 */
function buildMoss(m: RuinMesh, p: MossMoundParams, c: RuinContext): void {
  const { rng } = c;
  const n = clamp(Math.round(p.length / (c.detail === 0 ? 1.4 : 0.7)), 3, 14);
  const ph = rng.range(0, 6);
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = (u - 0.5) * p.length;
    const e = Math.sin(Math.PI * clamp(u, 0.02, 0.98)) ** 0.5;
    const d = p.depth * e * (0.75 + 0.25 * Math.sin(u * 9 + ph));
    const h = p.height * e * (0.8 + 0.2 * Math.sin(u * 13 + ph));
    rings.push([[x, h, 0], [x, h * 0.92, d * 0.35], [x, h * 0.5, d * 0.75], [x, -0.01, d]]);
  }
  loft(m, 'snow', rings, { open: true, solid: false, crease: 100 });
  for (let i = 0; i < sown(p.length * 1.5, c); i++) {
    const x = rng.range(-0.44, 0.44) * p.length;
    const h = p.grass * rng.range(0.7, 1);
    const cell = i % 5 === 0 ? LEAF_CELLS.violet : i % 7 === 0 ? LEAF_CELLS.fungus : i % 2 ? LEAF_CELLS.fern : LEAF_CELLS.grass;
    m.sprig('tuft', cell, [x, 0.02, rng.range(0.15, 0.45) * p.depth], [0, 1, 0], h * 1.7, { height: h, yaw: rng.range(0, TAU), tint: rng.range(0.3, 0.9), fade: 38, sway: 0.04 });
  }
}

export type ShrubParams = { radius: number; height: number; leaf: string };

/** 牆頂、塔頂的灌木：幾團低矮的樹冠（看得出來是葉子）。 */
function buildShrub(m: RuinMesh, p: ShrubParams, c: RuinContext): void {
  const n = c.detail === 0 ? 2 : 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + c.rng.range(0, 0.6);
    const d = i === 0 ? 0 : p.radius * 0.5;
    const s = p.radius * (i === 0 ? 0.62 : c.rng.range(0.4, 0.52));
    lobe(m, c, [Math.cos(a) * d, p.height * (i === 0 ? 0.5 : 0.32), Math.sin(a) * d], [s, p.height * (i === 0 ? 0.52 : 0.38), s], p.leaf as LeafKind, 0.4 + 0.15 * i, 3);
  }
}

const LEAF_OPTIONS = ['broad', 'fine', 'bloom', 'gold'] as const;
const L2 = (a: number, b: number) => (_p: unknown, d: number): number => (d === 2 ? b : a);

export const FLORA = [
  defineRuin<SacredTreeParams>({
    kind: 'sacredTree', label: '聖林的樹', group: 'nature', limit: L2(3600, 5200), soft: true,
    defaults: { height: 8, dia: 0.7, trunk: 6.6, crown: 3, crownHeight: 4, leaf: 'broad', root: 0.3, vines: true },
    options: { leaf: LEAF_OPTIONS },
    ranges: { height: [3, 30, 0.5], dia: [0.5, 6, 0.1], trunk: [2, 26, 0.5], crown: [1, 10, 0.1], crownHeight: [1, 10, 0.1], root: [0, 0.3, 0.05] },
    variants: [{ label: '闊葉', params: {} }, { label: '花樹', params: { leaf: 'bloom', height: 6, trunk: 5, crown: 2, crownHeight: 2.6 } }, { label: '老樹', params: { height: 13, dia: 2, trunk: 12, crown: 3.6, crownHeight: 5, leaf: 'gold' } }],
    bounds: (p) => ({ min: [-p.crown * 1.25 - 0.6, -0.2, -p.crown * 1.25 - 0.6], max: [p.crown * 1.25 + 0.6, p.height + p.crownHeight + 0.6, p.crown * 1.25 + 0.6] }),
    build: buildTree,
  }),
  defineRuin<RootWallParams>({
    kind: 'rootWall', label: '爬下牆的巨根', group: 'nature', limit: L2(2600, 3200),
    defaults: { width: 6, height: 14, count: 4, thick: 0.42, depth: 0.34, leaf: 1 },
    ranges: { width: [1, 16, 0.5], height: [2, 36, 0.5], count: [1, 8, 1], thick: [0.1, 0.8, 0.02], depth: [0.1, 0.35, 0.01], leaf: [0, 3, 0.1] },
    variants: [{ label: '巨根', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.6, -0.4, -0.5], max: [p.width / 2 + 0.6, p.height + 1, 0.5] }),
    build: buildRootWall,
  }),
  defineRuin<IvyParams>({
    kind: 'ivy', label: '貼牆的藤', group: 'nature', limit: L2(900, 1200), soft: true,
    defaults: { width: 5, height: 5, dense: 2.2, hang: 'vine', drop: 1.8 },
    options: { hang: ['none', 'vine', 'wisteria', 'moss', 'tendril'] },
    ranges: { width: [1, 20, 0.5], height: [1, 16, 0.5], dense: [0.5, 5, 0.1], drop: [0.5, 5, 0.1] },
    variants: [{ label: '藤葉', params: {} }, { label: '紫藤', params: { hang: 'wisteria', drop: 2.6 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.5, -p.height - 1 - p.drop, -0.3], max: [p.width / 2 + 0.5, 0.7, 0.9] }),
    build: buildIvy,
  }),
  defineRuin<HangingParams>({
    kind: 'hanging', label: '垂掛的藤與苔絲', group: 'nature', limit: L2(1200, 1600), soft: true,
    defaults: { width: 3, depth: 2, drop: 5, count: 8, leaf: 'vine' },
    options: { leaf: ['vine', 'wisteria', 'moss', 'tendril'] },
    ranges: { width: [0.2, 30, 0.2], depth: [0.2, 30, 0.2], drop: [1, 16, 0.5], count: [2, 40, 1] },
    variants: [{ label: '垂藤', params: {} }, { label: '紫藤', params: { leaf: 'wisteria', drop: 3 } }, { label: '苔絲', params: { leaf: 'moss' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.8, -p.drop - 0.6, -p.depth / 2 - 0.8], max: [p.width / 2 + 0.8, 0.3, p.depth / 2 + 0.8] }),
    build: buildHanging,
  }),
  defineRuin<MeadowParams>({
    kind: 'meadow', label: '草地與花', group: 'nature', limit: () => 60, soft: true,
    defaults: { width: 6, depth: 6, height: 0.3, dense: 2, bloom: 0.2, kind: 'mixed', lane: 0 },
    options: { kind: ['grass', 'fern', 'mixed', 'litter'] },
    ranges: { width: [1, 30, 0.5], depth: [1, 30, 0.5], height: [0.05, 0.6, 0.01], dense: [0.2, 8, 0.1], bloom: [0, 1, 0.05], lane: [0, 10, 0.5] },
    variants: [{ label: '花草', params: {} }, { label: '蕨', params: { kind: 'fern' } }, { label: '落葉', params: { kind: 'litter' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.5, -0.05, -p.depth / 2 - 0.5], max: [p.width / 2 + 0.5, p.height * 1.3 + 0.1, p.depth / 2 + 0.5] }),
    build: buildMeadow,
  }),
  defineRuin<MossMoundParams>({
    kind: 'mossMound', label: '牆腳的苔堆', group: 'nature', limit: L2(120, 120),
    defaults: { length: 4, depth: 1.1, height: 0.13, grass: 0.33 },
    ranges: { length: [1, 14, 0.5], depth: [0.4, 3, 0.1], height: [0.05, 0.15, 0.01], grass: [0.1, 0.35, 0.01] },
    variants: [{ label: '苔堆', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.3, -0.05, -0.1], max: [p.length / 2 + 0.3, 0.55, p.depth + 0.2] }),
    build: buildMoss,
  }),
  defineRuin<ShrubParams>({
    kind: 'shrub', label: '灌木', group: 'nature', limit: L2(700, 900), soft: true,
    defaults: { radius: 1.4, height: 1.3, leaf: 'broad' },
    options: { leaf: LEAF_OPTIONS },
    ranges: { radius: [0.4, 5, 0.1], height: [0.3, 5, 0.1] },
    variants: [{ label: '灌木', params: {} }, { label: '花叢', params: { leaf: 'bloom' } }],
    bounds: (p) => ({ min: [-p.radius * 1.3 - 0.4, -0.3, -p.radius * 1.3 - 0.4], max: [p.radius * 1.3 + 0.4, p.height * 1.4 + 0.5, p.radius * 1.3 + 0.4] }),
    build: buildShrub,
  }),
];

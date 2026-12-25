// 巨像（M7-04）：四位守序者各一尊，共用 figure.ts 的零件，差別只在姿態資料與道具。
//   持環者 ringbearer（天穹城）站立，雙手高舉缺了一角的星盤環
//   沉眠者 sleeper（冷卻核心）   坐姿低頭，半身在冰裡
//   鍛者   smith（熔爐工區）     上半身從爐床裡起身，一手舉錘、一手按砧
//   育者   grower（穹頂花園）    雙手捧著一棵樹，根撐裂了手掌
// 狀態：whole 完整、armless 斷一臂（掉落的手是另一件 colossusHand）、buried 只剩頭與肩。
// 細節：0 剪影（600）、1 遠景（4,000）、2 近看（16,000，多了鷹架、箍帶、纜線與平台）。
// 腳邊一定有人的尺度的東西：2.4 m 的門、有扶手的階梯、一排燈（大小固定，不隨巨像縮放）。
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { Rng } from '@/core/Rng';
import { TAU, block, boxOf, circle, clamp, frame, frameAlong, lathe, lerp, loft, mul, plainBox, rock, tube, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';
import { bandPanel, bandStrip, catenary, glyphRelief, rebar, rectMoulding, rod } from '@/world/ruins/profiles';
import { arm, body, crackOn, hand, head, headFrame, hoop, type ArmPose, type Detail, type Fold, type HeadPose, type Key, type Surface } from '@/world/ruins/figure';
import { brokenRing, fracture, fractureCap } from '@/world/ruins/fracture';
import { beam } from '@/world/ruins/lattice';
import type { WardenId } from '@/world/glyphs';

export type ColossusParams = {
  pose: string;
  state: string;
  /** 最高點離地幾公尺（只剩頭與肩時是露出來的高度）。 */
  size: number;
  /** 細節上限（遠景用 0）；實際級別 = min(它, 畫質的 statueDetail)。 */
  detail: number;
  /** 人的尺度的東西。 */
  human: boolean;
};

interface Pose {
  /** 全高（單位；含舉起的東西與台座）。 */
  total: number;
  /** 半寬、半深（單位）。 */
  half: readonly [number, number];
  build(b: Builder): void;
  /** 只剩頭與肩時從哪個高度切、頭頂在哪（單位）。 */
  cut: number;
  crown: number;
}

interface Builder {
  m: RuinMesh;
  c: RuinContext;
  S: number;
  d: Detail;
  lost: boolean;
  /** 只剩頭與肩：不做下半身、台座與手上的東西。 */
  buried: boolean;
  human: boolean;
  /** 依細節取值。 */
  q<T>(a: T, b: T, c: T): T;
}

const ROBE: Fold = { count: 13, phase: 0.6 };

// ── 共用零件 ────────────────────────────────────────────

/** 人的尺度：門、階梯與扶手、一排燈。y = 地面高度，z = 門所在的平面，x 是階梯的一側。 */
function humanScale(b: Builder, doorAt: V3, stairAt: V3 | null, rise: number, lamps: readonly V3[]): void {
  const { m, d } = b;
  const [x, y, z] = doorAt;
  plainBox(m, 'shade', [x - 0.6, y, z - 0.4], [x + 0.6, y + 2.4, z + 0.12], undefined, ['-y', '-z']);
  if (d === 0) return;
  for (const s of [-1, 1]) plainBox(m, 'stone', [x + s * 0.85 - 0.25, y, z - 0.4], [x + s * 0.85 + 0.25, y + 2.7, z + 0.3], undefined, ['-y', '-z']);
  plainBox(m, 'stone', [x - 1.3, y + 2.4, z - 0.4], [x + 1.3, y + 3, z + 0.4], undefined, ['-z']);
  plainBox(m, 'lamp', [x - 0.4, y + 2.22, z + 0.14], [x + 0.4, y + 2.32, z + 0.24]);
  if (stairAt && rise > 0.4) {
    const n = clamp(Math.round(rise / 0.18), 2, d === 2 ? 40 : 16);
    const [sx, sy, sz] = stairAt;
    const run = rise * 1.6;
    m.group('stone', () => {
      for (let i = 0; i < n; i++) {
        const y0 = sy + (rise * i) / n;
        const y1 = sy + (rise * (i + 1)) / n;
        const z0 = sz + run - (run * i) / n;
        const z1 = sz + run - (run * (i + 1)) / n;
        m.quad([sx - 0.9, y0, z0], [sx + 0.9, y0, z0], [sx + 0.9, y1, z0], [sx - 0.9, y1, z0]);
        m.quad([sx - 0.9, y1, z0], [sx + 0.9, y1, z0], [sx + 0.9, y1, z1], [sx - 0.9, y1, z1]);
      }
      for (const s of [-1, 1]) {
        const [p, q, r]: V3[] = [[sx + s * 0.9, sy, sz + run], [sx + s * 0.9, sy, sz], [sx + s * 0.9, sy + rise, sz]];
        if (s > 0) m.tri(p!, q!, r!);
        else m.tri(p!, r!, q!);
      }
    }, { solid: false, crease: 20 });
    for (const s of [-1, 1]) {
      rod(m, 'brass', [sx + s * 0.86, sy + 1, sz + run], [sx + s * 0.86, sy + rise + 1, sz], 0.04, 3);
      const posts = clamp(Math.round(run / 1.4), 2, d === 2 ? 8 : 4);
      for (let i = 0; i <= posts; i++) {
        const k = i / posts;
        rod(m, 'steel', [sx + s * 0.86, sy + rise * k, sz + run * (1 - k)], [sx + s * 0.86, sy + rise * k + 1, sz + run * (1 - k)], 0.025, 3);
      }
    }
  }
  for (const [lx, ly, lz] of lamps) {
    rod(m, 'steel', [lx, ly, lz], [lx, ly + 2.1, lz], 0.05, 3);
    boxOf(m, 'lamp', [lx - 0.13, ly + 2.1, lz - 0.13], [lx + 0.13, ly + 2.5, lz + 0.13], { bevel: 0 });
  }
}

/** 台座：兩階石座，正面一條晶紋帶。回傳頂面高度（m）。 */
function plinth(b: Builder, hx: number, hz: number, h: number): number {
  const { m, S, d } = b;
  const [x, z, y] = [hx * S, hz * S, h * S];
  if (d === 0) {
    plainBox(m, 'stone', [-x, 0, -z], [x, y, z], undefined, ['-y']);
    return y;
  }
  rectMoulding(m, 'stone', x, z, [[y * 0.35, 0], [y * 0.35, y * 0.36], [y * 0.22, y * 0.42], [0, y * 0.44], [0, y * 0.84], [y * 0.16, y * 0.9], [y * 0.16, y]], { chamfer: x * 0.18, capA: false });
  const bh = clamp(y * 0.32, 0.4, 1.2 * Math.max(1, S / 40));
  bandPanel(m, { o: [0, y * 0.64, z + 0.02], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, Math.floor((x * 1.5) / bh) * bh, bh, b.c.seed % 6);
  m.solid([-x, 0, -z], [x, y, z]);
  return y;
}

/** 額頭的晶紋：立體筆畫。 */
function brow(b: Builder, H: (x: number, y: number, z: number) => V3, h: number): void {
  if (b.d === 0) return;
  const o = mul(H(0, 0.72, 0.475), b.S);
  const x = mul(H(1, 0.72, 0.475), b.S);
  const y = mul(H(0, 1.72, 0.475), b.S);
  const u: V3 = [(x[0] - o[0]) / (h * b.S), (x[1] - o[1]) / (h * b.S), (x[2] - o[2]) / (h * b.S)];
  const v: V3 = [(y[0] - o[0]) / (h * b.S), (y[1] - o[1]) / (h * b.S), (y[2] - o[2]) / (h * b.S)];
  const w: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  glyphRelief(b.m, 'brass', { o, x: u, y: v, z: w }, b.c.warden, 0, h * b.S * 0.2, h * b.S * 0.02, b.c.mirror, b.d === 2 ? 14 : 4);
}

/** 晶格層的鷹架：貼著身體的一側往上，每層有平台、欄杆與燈（只在近看級）。side = ±1。 */
function scaffold(b: Builder, side: number, x0: number, x1: number, z: number, y0: number, y1: number, levels: number): void {
  const { m, S, d } = b;
  const P = (x: number, y: number, zz: number): V3 => [side * x * S, y, zz * S];
  const w = clamp(S * 0.0022, 0.07, 0.3);
  const n = d === 2 ? levels : Math.min(2, levels);
  const top = lerp(y0, y1, n / levels);
  const zs = [-z, z];
  for (const x of [x0, x1]) for (const zz of zs) beam(m, P(x, y0, zz), P(x, top + (x === x1 ? 0 : (y1 - y0) * 0.06), zz), w, w, [1, 0, 0]);
  for (let i = 1; i <= n; i++) {
    const y = lerp(y0, y1, i / levels);
    const yb = lerp(y0, y1, (i - 1) / levels);
    for (const zz of zs) beam(m, P(x0, y, zz), P(x1, y, zz), w * 0.8, w * 0.8, [0, 0, 1]);
    beam(m, P(x1, y, -z), P(x1, y, z), w * 0.8, w * 0.8, [1, 0, 0]);
    beam(m, P(x1, yb, i % 2 ? -z : z), P(x1, y, i % 2 ? z : -z), w * 0.5, w * 0.5, [1, 0, 0]);
    if (d < 2) continue;
    for (const zz of zs) beam(m, P(i % 2 ? x0 : x1, yb, zz), P(i % 2 ? x1 : x0, y, zz), w * 0.45, w * 0.45, [0, 0, 1]);
    // 平台、欄杆、燈。
    const [a, c] = [P(x0, 0, 0)[0], P(x1, 0, 0)[0]];
    boxOf(m, 'plate', [Math.min(a, c), y, -z * S], [Math.max(a, c), y + 0.12, z * S * (i % 3 === 0 ? 0.4 : 1)], { bevel: 0.02 });
    for (const zz of zs) rod(m, 'brass', [a, y + 1.1, zz * S], [c, y + 1.1, zz * S], 0.04, 4);
    rod(m, 'brass', [c, y + 1.1, -z * S], [c, y + 1.1, z * S], 0.04, 4);
    for (let k = 0; k <= 4; k++) rod(m, 'steel', [c, y, lerp(-z, z, k / 4) * S], [c, y + 1.1, lerp(-z, z, k / 4) * S], 0.025, 3);
    boxOf(m, 'lamp', [c - 0.15, y + 1.7, z * S - 0.15], [c + 0.15, y + 2.1, z * S + 0.15], { bevel: 0 });
    rod(m, 'steel', [c, y, z * S], [c, y + 1.7, z * S], 0.05, 4);
  }
}

/** 站姿長袍的前襟：垂直的晶紋帶夾在兩條黃銅邊之間，貼著身體。 */
function tabard(b: Builder, s: Surface, t0: number, t1: number, half: number, rows: number): void {
  const { m, S } = b;
  if (b.d === 0) return;
  const at = (t: number, a: number, out: number): V3 => mul(s.at(t, a, out), S);
  const rings: V3[][] = [];
  const cols = b.d === 2 ? 4 : 2;
  const left: V3[] = [];
  const right: V3[] = [];
  for (let j = 0; j <= rows; j++) {
    const t = lerp(t0, t1, j / rows);
    // 固定寬度：角度隨半徑換算。
    const r = Math.hypot(...([0, 2].map((k) => s.at(t, Math.PI / 2, 0)[k]! - s.at(t, -Math.PI / 2, 0)[k]!) as [number, number])) / 2;
    const ha = Math.min(0.9, half / r);
    const flare = 1 + 0.35 * (1 - j / rows);
    const ring: V3[] = [];
    for (let i = 0; i <= cols; i++) ring.push(at(t, lerp(-ha, ha, i / cols) * flare, 0.007));
    for (let i = cols; i >= 0; i--) ring.push(at(t, lerp(-ha, ha, i / cols) * flare, -0.012));
    rings.push(ring);
    // 晶紋帶由上往下讀，字轉 90°：帶子的「下緣」在左側。
    left.push(at(t, -ha * flare * 0.62, 0.0115));
    right.push(at(t, ha * flare * 0.62, 0.0115));
  }
  loft(m, 'stone', rings, { crease: 40 });
  bandStrip(m, right, left, half * 1.24 * S, 2);
  for (const side of [-1, 1]) {
    const pts: V3[] = [];
    for (let j = 0; j <= rows; j++) {
      const t = lerp(t0, t1, j / rows);
      const r = Math.hypot(...([0, 2].map((k) => s.at(t, Math.PI / 2, 0)[k]! - s.at(t, -Math.PI / 2, 0)[k]!) as [number, number])) / 2;
      pts.push(at(t, side * Math.min(0.9, half / r) * (1 + 0.35 * (1 - j / rows)), 0.006));
    }
    tube(m, 'brass', pts, 0.0035 * S, b.q(3, 3, 5), { crease: 70 });
  }
}

/** 腳邊的碎石：掉下來的石塊。 */
function debris(b: Builder, r0: number, r1: number, n: number, size: number, y = 0): void {
  const { rng } = b.c;
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU);
    const r = lerp(r0, r1, rng.float()) * b.S;
    const s = size * b.S * rng.range(0.4, 1.2);
    rock(b.m, i % 3 ? 'stone' : 'core', [Math.cos(a) * r, y, Math.sin(a) * r], [s, s * rng.range(0.35, 0.8), s * rng.range(0.6, 1)], rng);
  }
}

/** 上半身的殘像（埋在地裡）：披肩、領巾、頭與兩截斷臂。 */
function bust(b: Builder, mantle: readonly Key[], fold: Fold, cowl: readonly Key[] | null, h: HeadPose, arms: readonly Pick<ArmPose, 'shoulder' | 'elbow'>[]): Surface {
  const { m, S, d, c } = b;
  const s = body(m, S, mantle, fold, b.q(8, 26, 60), b.q(2, 5, 10), { capA: false, capB: true });
  if (cowl && d > 0) body(m, S, cowl, { count: 7, phase: 0.4, dip: 0.045 }, b.q(8, 16, 36), b.q(2, 3, 6), { capA: false, capB: false });
  brow(b, head(m, S, h, d), h.h);
  arms.forEach((a, i) => arm(m, S, { ...a, hand: { wrist: a.elbow, dir: [0, 1, 0], palm: [0, 0, 1], curl: 0, spread: 0, thumb: 1 }, r: [0.046, 0.04, 0.03], sleeve: 0 }, 0.1, d, c.seed + 40 + i, true));
  if (d > 0) {
    crackOn(m, S, s, 0.1, 0.9, 0.7, 0.05, c.seed + 41, b.q(4, 8, 14));
    crackOn(m, S, s, 0.2, 0.95, 2.6, 0.05, c.seed + 42, b.q(4, 8, 14));
    hoop(m, S, 'brass', s, 0.72, 0.012, 0.004, b.q(10, 16, 40));
  }
  return s;
}

/** 頂端碎裂的石塊（王座的靠背、爐壁的殘段）：單位座標的範圍。 */
function brokenSlab(b: Builder, min: V3, max: V3, seed: number, slot: RuinSlot = 'stone'): void {
  const { S, d, m } = b;
  const [x0, x1, z0, z1] = [min[0] * S, max[0] * S, min[2] * S, max[2] * S];
  const [y0, y1] = [min[1] * S, max[1] * S];
  if (d === 0) {
    plainBox(m, slot, [x0, y0, z0], [x1, y1, z1], undefined, ['-y']);
    return;
  }
  const nx = d === 2 ? 9 : 4;
  const ring = (y: number): V3[] => {
    const r: V3[] = [];
    for (let i = 0; i < nx; i++) r.push([lerp(x0, x1, i / nx), y, z1]);
    r.push([x1, y, z1], [x1, y, (z0 + z1) / 2]);
    for (let i = 0; i < nx; i++) r.push([lerp(x1, x0, i / nx), y, z0]);
    r.push([x0, y, z0], [x0, y, (z0 + z1) / 2]);
    return r;
  };
  const top = ring(y1);
  const k = Math.max(1, ((x1 - x0) * 0.16) / 0.6);
  const f = fracture(top, seed, 0.6, k);
  loft(m, slot, [ring(y0), brokenRing(top, [0, 1, 0], f)], { capA: false, capB: false, crease: 30 });
  fractureCap(m, top, [0, 1, 0], f);
}

/** 起伏的小丘（積雪、冰面、樹叢的葉團）：上半個不規則的球。 */
function mound(m: RuinMesh, slot: RuinSlot, c: V3, r: V3, sides: number, rows: number, seed: number, full = false): void {
  const rng = new Rng(seed);
  const rings: V3[][] = [];
  const a0 = full ? -1.2 : -0.12;
  for (let j = 0; j <= rows; j++) {
    const v = lerp(a0, 1.45, j / rows);
    const ring: V3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU;
      const k = Math.cos(v) * rng.range(0.84, 1.12);
      ring.push([c[0] + Math.sin(a) * r[0] * k, c[1] + Math.sin(v) * r[1] * rng.range(0.9, 1.08), c[2] + Math.cos(a) * r[2] * k]);
    }
    rings.push(ring);
  }
  loft(m, slot, rings, { crease: 180, capA: full });
}

/** 一團葉子：往上鼓的傘形，下緣是長短相間的葉尖。c = 中心、r = 半徑（m）。 */
function foliage(m: RuinMesh, slot: RuinSlot, c: V3, r: V3, points: number, rows: number, seed: number): void {
  const rng = new Rng(seed);
  const n = points * 2;
  const wob = Array.from({ length: n }, () => rng.range(0.86, 1.1));
  const at = (i: number, k: number, y: number): V3 => [c[0] + Math.sin((i / n) * TAU) * r[0] * k, c[1] + y * r[1], c[2] + Math.cos((i / n) * TAU) * r[2] * k];
  const rings: V3[][] = [];
  rings.push(Array.from({ length: n }, (_, i) => at(i, 0.42, -0.1)));
  rings.push(Array.from({ length: n }, (_, i) => at(i, (i % 2 ? 0.8 : 1.08) * wob[i]!, i % 2 ? -0.08 : -0.34)));
  for (let j = 1; j <= rows; j++) {
    const v = (j / (rows + 0.6)) * (Math.PI / 2);
    rings.push(Array.from({ length: n }, (_, i) => at(i, Math.cos(v) * 0.95 * (1 + (wob[(i + j) % n]! - 1) * 0.8), Math.sin(v) * 0.92 + (wob[(i * 3 + j) % n]! - 1) * 0.5)));
  }
  loft(m, slot, rings, { crease: 75, capA: false });
}

/** 六角冰晶（單位座標）：底部埋進去一點，尖端偏一側。 */
function crystal(b: Builder, base: V3, dir: V3, length: number, r: number, slot: RuinSlot = 'ice'): void {
  const f = frameAlong(base, [base[0] + dir[0], base[1] + dir[1], base[2] + dir[2]]);
  const at = (y: number, k: number): V3[] => circle(6, r * k, f, 0, y).map((v) => mul(v, b.S));
  loft(b.m, slot, [at(-length * 0.1, 0.8), at(length * 0.62, 1), at(length * 0.86, 0.62), at(length, 0.08)], { crease: 20, capA: false });
}

/** 往下垂的冰柱（單位座標）。 */
function icicle(b: Builder, top: V3, length: number, r: number): void {
  const p = mul(top, b.S);
  const L = length * b.S;
  tube(b.m, 'ice', [p, [p[0], p[1] - L * 0.5, p[2]], [p[0] + r * b.S * 0.3, p[1] - L, p[2]]], (t) => r * b.S * (1 - 0.95 * t), b.q(3, 3, 5), { crease: 60 });
}

// ── 持環者 ──────────────────────────────────────────────

const RB_ROBE: readonly Key[] = [
  { c: [0, 0.045, -0.012], a: 0.158, b: 0.132, e: 2.3, fold: 0.16 },
  { c: [0, 0.16, -0.006], a: 0.13, b: 0.108, e: 2.3, fold: 0.15 },
  { c: [0, 0.3, 0], a: 0.11, b: 0.088, e: 2.3, fold: 0.12 },
  { c: [0, 0.43, 0], a: 0.098, b: 0.074, e: 2.4, fold: 0.08 },
  { c: [0, 0.545, 0], a: 0.083, b: 0.06, e: 2.5, fold: 0.03 },
  { c: [0, 0.66, 0], a: 0.102, b: 0.066, e: 2.6, fold: 0.02 },
  { c: [0, 0.755, -0.004], a: 0.112, b: 0.062, e: 2.5, fold: 0 },
  { c: [0, 0.8, -0.006], a: 0.06, b: 0.046, e: 2.2, fold: 0 },
];
const RB_MANTLE: readonly Key[] = [
  { c: [0, 0.625, 0.002], a: 0.128, b: 0.092, e: 2.2, fold: 0.16 },
  { c: [0, 0.69, 0.002], a: 0.133, b: 0.086, e: 2.3, fold: 0.1 },
  { c: [0, 0.76, 0], a: 0.128, b: 0.074, e: 2.3, fold: 0.05 },
  { c: [0, 0.8, 0], a: 0.082, b: 0.06, e: 2.2, fold: 0.02 },
  { c: [0, 0.826, 0.004], a: 0.044, b: 0.044, e: 2, fold: 0 },
];
/** 兜帽垂到肩上的領巾：讓頭和肩連在一起，背面不會像一顆球。 */
const RB_COWL: readonly Key[] = [
  { c: [0, 0.772, -0.006], a: 0.103, b: 0.08, e: 2.1, fold: 0.13 },
  { c: [0, 0.806, -0.006], a: 0.08, b: 0.066, e: 2.1, fold: 0.09 },
  { c: [0, 0.84, -0.012], a: 0.058, b: 0.054, e: 2, fold: 0.05 },
  { c: [0, 0.885, -0.026], a: 0.05, b: 0.042, e: 2, fold: 0 },
];
export const RB_RING = { c: [0, 1.158, 0.052] as V3, r: 0.178, w: 0.03 };

function starRing(b: Builder, gap0: number, gap1: number): void {
  const { m, S, d, c } = b;
  const { c: o, r, w } = RB_RING;
  // 角度：0 = 右、90 = 上。從缺口後面繞一大圈回到缺口前。
  const n = b.q(12, 26, 60);
  const [from, to] = [gap1, gap0 + 360];
  const at = (deg: number, rr: number, z: number): V3 => mul([o[0] + Math.cos((deg * Math.PI) / 180) * rr, o[1] + Math.sin((deg * Math.PI) / 180) * rr, o[2] + z], S);
  const sec = (deg: number): V3[] => (d === 0
    ? [at(deg, r - w / 2, -w * 0.4), at(deg, r + w / 2, -w * 0.4), at(deg, r + w / 2, w * 0.4), at(deg, r - w / 2, w * 0.4)]
    : (d === 1 ? [[-0.5, 0], [-0.4, -0.42], [0.4, -0.42], [0.5, 0], [0.4, 0.42], [-0.4, 0.42]] : [[-0.5, -0.3], [-0.38, -0.42], [0.38, -0.42], [0.5, -0.3], [0.5, 0.3], [0.38, 0.42], [-0.38, 0.42], [-0.5, 0.3]]).map(([x, z]) => at(deg, r + x! * w, z! * w)));
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) rings.push(sec(lerp(from, to, i / n)));
  if (d === 0) {
    loft(m, 'stone', rings, { crease: 40 });
    return;
  }
  const a = rings[0]!;
  const z = rings[n]!;
  const tan = (deg: number, s: number): V3 => [-Math.sin((deg * Math.PI) / 180) * s, Math.cos((deg * Math.PI) / 180) * s, 0];
  const fa = fracture(a, c.seed + 3, 0.5, Math.max(1, w * S * 0.6));
  const fz = fracture(z, c.seed + 4, 0.5, Math.max(1, w * S * 0.6));
  rings[0] = brokenRing(a, tan(from, -1), fa);
  rings[n] = brokenRing(z, tan(to, 1), fz);
  loft(m, 'stone', rings, { crease: 35, capA: false, capB: false });
  fractureCap(m, a, tan(from, -1), fa);
  fractureCap(m, z, tan(to, 1), fz);
  for (const [deg, s] of [[from, -1], [to, 1]] as const) for (let i = 0; i < d; i++) rebar(m, at(deg, r + (i - 1) * w * 0.25, 0), tan(deg, s), w * S * (1 + 0.5 * i), 0.03 + S * 0.0008, [c.rng.range(-0.4, 0.4), -0.5, c.rng.range(-0.5, 0.5)]);
  // 正面的晶紋帶（面向外側時由左到右 = 角度遞減，字頭朝外）。
  const k = b.q(8, 26, 60);
  const lower: V3[] = [];
  const upper: V3[] = [];
  for (let i = 0; i <= k; i++) {
    const deg = lerp(to - 4, from + 4, i / k);
    lower.push(at(deg, r - w * 0.36, w * 0.43));
    upper.push(at(deg, r + w * 0.36, w * 0.43));
  }
  bandStrip(m, lower, upper, w * 0.72 * S, 0);
  // 內圈：傾斜的黃銅環與刻度，指針停在缺口。
  const inner: V3[] = [];
  const ni = b.q(8, 18, 44);
  for (let i = 0; i <= ni; i++) {
    const q = (i / ni) * TAU;
    inner.push(mul([o[0] + Math.cos(q) * r * 0.76, o[1] + Math.sin(q) * r * 0.76 * 0.94, o[2] + Math.sin(q) * r * 0.26], S));
  }
  tube(m, 'brass', inner, w * 0.13 * S, b.q(3, 4, 5), { crease: 70, capA: false, capB: false });
  for (let i = 0; i < 24; i++) {
    const deg = i * 15;
    const inGap = deg > gap0 - 6 && deg < gap1 + 6;
    if (inGap || (d === 1 && i % 6)) continue;
    const long = i % 6 === 0;
    beam(m, at(deg, r - w * 0.45, 0), at(deg, r - w * (long ? 1.15 : 0.75), 0), w * S * 0.05, w * S * 0.09, [0, 0, 1], true);
  }
  rod(m, 'brass', at(gap0 + 180 + 14, r * 0.74, 0), at(gap0 + 14, r * 0.7, 0), w * S * 0.06, 5);
}

const RINGBEARER: Pose = {
  total: 1.352,
  half: [0.31, 0.31],
  cut: 0.68,
  crown: 0.975,
  build(b) {
    const { m, S, d, c } = b;
    if (b.buried) {
      bust(b, RB_MANTLE, { count: 9, phase: 2.1, dip: 0.075 }, RB_COWL, { at: [0, 0.835, 0.004], h: 0.128, pitch: 6, yaw: 8, hood: true }, [{ shoulder: [-0.108, 0.765, 0], elbow: [-0.218, 0.7, 0.028] }, { shoulder: [0.108, 0.765, 0], elbow: [0.225, 0.8, 0.028] }]);
      return;
    }
    if (c.part === 'ring') {
      starRing(b, 34, 68);
      return;
    }
    const ph = plinth(b, 0.185, 0.16, 0.045);
    const robe = body(m, S, RB_ROBE, ROBE, b.q(9, 36, 74), b.q(3, 7, 20), { capA: false, capB: false });
    m.solid([-0.1 * S, 0, -0.08 * S], [0.1 * S, 0.78 * S, 0.08 * S]);
    body(m, S, RB_MANTLE, { count: 9, phase: 2.1, dip: 0.075 }, b.q(8, 26, 60), b.q(2, 5, 10), { capA: false, capB: true });
    if (d > 0) body(m, S, RB_COWL, { count: 7, phase: 0.4, dip: 0.045 }, b.q(8, 16, 36), b.q(2, 3, 6), { capA: false, capB: false });
    const H = head(m, S, { at: [0, 0.835, 0.004], h: 0.128, pitch: -13, hood: true }, d);
    brow(b, H, 0.128);
    const L: ArmPose = { shoulder: [-0.108, 0.765, 0], elbow: [-0.218, 0.845, 0.028], hand: { wrist: [-0.171, 0.985, 0.05], dir: [0.12, 1, 0.06], palm: [0.75, 0.05, 0.1], curl: 34, spread: 0.25, thumb: 1 }, r: [0.044, 0.034, 0.024], sleeve: 0.15 };
    const R: ArmPose = { ...L, shoulder: [0.108, 0.765, 0], elbow: [0.218, 0.845, 0.028], hand: { ...L.hand, wrist: [0.171, 0.985, 0.05], dir: [-0.12, 1, 0.06], palm: [-0.75, 0.05, 0.1], thumb: -1 } };
    arm(m, S, L, 0.092, d, c.seed + 11, false);
    arm(m, S, R, 0.092, d, c.seed + 12, b.lost);
    // 缺角在右上；斷臂時連右側那一段也沒了。
    if (c.part !== 'body') starRing(b, b.lost ? -58 : 34, b.lost ? 66 : 68);
    if (d > 0) {
      tabard(b, robe, 0.02, 0.62, 0.03, b.q(4, 7, 15));
      hoop(m, S, 'brass', robe, 0.575, 0.016, 0.004, b.q(10, 16, 40));
      if (d === 2) hoop(m, S, 'brass', robe, 0.602, 0.006, 0.006, b.q(10, 16, 40));
      crackOn(m, S, robe, 0.05, 0.42, 1.0, 0.045, c.seed + 21, b.q(4, 8, 16));
      crackOn(m, S, robe, 0.3, 0.55, -1.3, 0.035, c.seed + 22, b.q(4, 6, 12));
      crackOn(m, S, robe, 0.12, 0.5, 2.8, 0.05, c.seed + 23, b.q(4, 7, 14));
      // 晶格層：右側的鷹架與夾板。
      hoop(m, S, 'plate', robe, 0.36, 0.05, 0.004, b.q(4, 10, 20), 0.75, 1.9);
      hoop(m, S, 'plate', robe, 0.27, 0.036, 0.005, b.q(4, 8, 16), 1.0, 1.7);
      scaffold(b, 1, 0.15, 0.198, 0.045, ph, 0.5 * S, 7);
    }
    if (b.human) {
      const front = robe.at(0.03, 0, 0)[2] * S;
      const lx = 0.13 * S;
      humanScale(b, [0, ph, front - 0.1], [0.075 * S, 0, 0.16 * S + ph * 0.35], ph, [-1, -0.5, 0.5, 1].map((k): V3 => [k * lx, ph, 0.14 * S]));
    }
    if (d > 0) debris(b, 0.2, 0.3, b.q(0, 4, 16), 0.012);
    if (d === 2) for (const [x, z] of [[-0.16, 0.05], [0.16, 0.06]] as const) tube(m, 'steel', catenary([x * S, 0.95 * S, z * S], [x * 0.75 * S, 0.62 * S, 0.075 * S], 0.05 * S, 16), 0.05 + S * 0.0006, 6, { crease: 80 });
  },
};

// ── 沉眠者 ──────────────────────────────────────────────

const SL_TORSO: readonly Key[] = [
  { c: [0, 0.225, -0.035], a: 0.125, b: 0.088, e: 2.5, fold: 0.06 },
  { c: [0, 0.33, -0.04], a: 0.098, b: 0.072, e: 2.4, fold: 0.05 },
  { c: [0, 0.43, -0.03], a: 0.108, b: 0.072, e: 2.5, fold: 0.03 },
  { c: [0, 0.525, -0.01], a: 0.116, b: 0.066, e: 2.4, fold: 0 },
  { c: [0, 0.57, 0.012], a: 0.06, b: 0.048, e: 2.2, fold: 0 },
];
const SL_MANTLE: readonly Key[] = [
  { c: [0, 0.375, -0.028], a: 0.136, b: 0.098, e: 2.2, fold: 0.18 },
  { c: [0, 0.45, -0.024], a: 0.136, b: 0.09, e: 2.3, fold: 0.12 },
  { c: [0, 0.525, -0.008], a: 0.128, b: 0.078, e: 2.3, fold: 0.05 },
  { c: [0, 0.565, 0.006], a: 0.084, b: 0.066, e: 2.2, fold: 0.02 },
  { c: [0, 0.59, 0.022], a: 0.046, b: 0.046, e: 2, fold: 0 },
];
const SL_COWL: readonly Key[] = [
  { c: [0, 0.54, -0.004], a: 0.106, b: 0.086, e: 2.1, fold: 0.13 },
  { c: [0, 0.574, 0.006], a: 0.082, b: 0.07, e: 2.1, fold: 0.09 },
  { c: [0, 0.61, 0.018], a: 0.06, b: 0.056, e: 2, fold: 0.05 },
  { c: [0, 0.65, 0.026], a: 0.05, b: 0.044, e: 2, fold: 0 },
];
/** 大腿到膝蓋（往前），再從膝蓋垂到腳。 */
const SL_LAP: readonly Key[] = [
  { c: [0, 0.292, -0.06], a: 0.118, b: 0.07, e: 2.6 },
  { c: [0, 0.3, 0.05], a: 0.13, b: 0.066, e: 2.9, fold: 0.05 },
  { c: [0, 0.296, 0.15], a: 0.136, b: 0.062, e: 3, fold: 0.04 },
  { c: [0, 0.288, 0.212], a: 0.122, b: 0.042, e: 2.6 },
];
const SL_SHIN: readonly Key[] = [
  { c: [0, 0.04, 0.2], a: 0.168, b: 0.094, e: 2.5, fold: 0.18 },
  { c: [0, 0.15, 0.178], a: 0.147, b: 0.076, e: 2.6, fold: 0.15 },
  { c: [0, 0.25, 0.166], a: 0.138, b: 0.064, e: 2.8, fold: 0.08 },
  { c: [0, 0.33, 0.155], a: 0.122, b: 0.046, e: 2.6, fold: 0 },
];

const SLEEPER: Pose = {
  total: 0.835,
  half: [0.42, 0.4],
  cut: 0.43,
  crown: 0.735,
  build(b) {
    const { m, S, d, c } = b;
    const armL: ArmPose = { shoulder: [-0.112, 0.53, -0.012], elbow: [-0.178, 0.405, 0.04], hand: { wrist: [-0.092, 0.372, 0.142], dir: [0.12, -0.12, 1], palm: [0, -1, -0.1], curl: 16, spread: 0.3, thumb: -1 }, r: [0.045, 0.036, 0.026], sleeve: 0.1 };
    const armR: ArmPose = { ...armL, shoulder: [0.112, 0.53, -0.012], elbow: [0.178, 0.405, 0.04], hand: { ...armL.hand, wrist: [0.092, 0.372, 0.142], dir: [-0.12, -0.12, 1], thumb: 1 } };
    const hp: HeadPose = { at: [0, 0.588, 0.03], h: 0.13, pitch: 34, yaw: 6, roll: 5, hood: true };
    if (b.buried) {
      bust(b, SL_MANTLE, { count: 9, phase: 1.4, dip: 0.06 }, SL_COWL, { ...hp, pitch: 20 }, [armL, armR]);
      const n = b.q(1, 5, 12);
      for (let i = 0; i < n; i++) crystal(b, [(i % 2 ? 1 : -1) * (0.05 + 0.1 * ((i * 0.618) % 1)), 0.42, 0.06 + 0.02 * (i % 3)], [c.rng.range(-0.5, 0.3), 1, c.rng.range(0, 0.5)], c.rng.range(0.08, 0.18), c.rng.range(0.012, 0.028));
      return;
    }
    // 王座：座台、扶手與頂端碎裂的高背。
    const B = (min: V3, max: V3, bevel = 0.006): void => boxOf(m, 'stone', mul(min, S), mul(max, S), { bevel: clamp(bevel * S, 0.05, 0.6), skip: ['-y'] });
    B([-0.215, 0, -0.2], [0.215, 0.045, 0.3]);
    B([-0.185, 0.045, -0.18], [0.185, 0.228, 0.12]);
    // 靠背中央塌到肩膀以下，只剩兩根高低不同的立柱夾著頭：從正面看，剪影才認得出是坐著的人。
    plainBox(m, 'stone', mul([-0.12, 0.22, -0.172], S), mul([0.12, 0.53, -0.108], S), undefined, ['-y']);
    brokenSlab(b, [-0.182, 0.22, -0.175], [-0.112, 0.835, -0.105], c.seed + 8);
    brokenSlab(b, [0.112, 0.22, -0.175], [0.182, 0.715, -0.105], c.seed + 9);
    for (const s of [-1, 1]) {
      B([s > 0 ? 0.15 : -0.215, 0.045, -0.185], [s > 0 ? 0.215 : -0.15, 0.345, 0.125]);
      if (d > 0) {
        B([s > 0 ? 0.143 : -0.222, 0.34, -0.12], [s > 0 ? 0.222 : -0.143, 0.362, 0.14], 0.004);
        brokenSlab(b, [s > 0 ? 0.168 : -0.222, 0.34, -0.185], [s > 0 ? 0.222 : -0.168, s > 0 ? 0.52 : 0.64, -0.11], c.seed + 6 + s);
      }
    }
    m.solid([-0.185 * S, 0, -0.18 * S], [0.185 * S, 0.24 * S, 0.12 * S]);
    m.solid([-0.168 * S, 0.24 * S, -0.175 * S], [0.168 * S, 0.55 * S, -0.02 * S]);
    const fold: Fold = { count: 11, phase: 1.1 };
    if (d > 0) body(m, S, SL_TORSO, fold, b.q(10, 16, 36), b.q(3, 2, 6), { t1: 0.62, capA: false, capB: false });
    const shin = body(m, S, SL_SHIN, { count: 13, phase: 0.3 }, b.q(9, 30, 76), b.q(2, 5, 13), { capA: false, capB: true });
    body(m, S, SL_LAP, { count: 7, phase: 0.9 }, b.q(8, 16, 40), b.q(2, 3, 9), { capA: false, capB: true });
    const mantle = body(m, S, SL_MANTLE, { count: 9, phase: 1.4, dip: 0.055 }, b.q(8, 23, 60), b.q(2, 5, 10), { capA: false, capB: true });
    if (d > 0) body(m, S, SL_COWL, { count: 7, phase: 0.9, dip: 0.03 }, b.q(8, 16, 36), b.q(2, 3, 6), { capA: false, capB: false });
    brow(b, head(m, S, hp, d), hp.h);
    arm(m, S, armL, 0.092, d, c.seed + 11, false);
    arm(m, S, armR, 0.092, d, c.seed + 12, b.lost);
    if (d > 0) {
      tabard(b, shin, 0.04, 0.86, 0.03, b.q(3, 7, 16));
      // 左邊立柱上的晶紋。
      for (const [y, row] of [[0.735, 1], [0.66, 4]] as const) bandPanel(m, { o: mul([-0.147, y, -0.103], S), x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, 0.06 * S, 0.06 * S, row);
      if (d === 2) hoop(m, S, 'brass', mantle, 0.7, 0.01, 0.004, b.q(10, 16, 40));
      hoop(m, S, 'plate', shin, 0.55, 0.045, 0.004, b.q(4, 8, 16), 0.9, 1.75);
      crackOn(m, S, shin, 0.1, 0.8, 0.75, 0.05, c.seed + 21, b.q(4, 8, 16));
      crackOn(m, S, mantle, 0.05, 0.7, 0.9, 0.05, c.seed + 22, b.q(4, 6, 12));
      scaffold(b, 1, 0.235, 0.285, 0.05, 0.045 * S, 0.6 * S, 8);
    }
    // 冰：左半身（觀看時的左側）凍在冰裡，冰晶往上竄。
    const { rng } = c;
    mound(m, 'ice', mul([-0.16, 0, 0.12], S), mul([0.16, 0.21, 0.19], S), b.q(6, 11, 28), b.q(1, 3, 8), c.seed + 31);
    if (d > 0) {
      mound(m, 'ice', mul([-0.2, 0, -0.04], S), mul([0.12, 0.33, 0.15], S), b.q(8, 8, 22), b.q(2, 3, 7), c.seed + 32);
      mound(m, 'ice', mul([0.06, 0, 0.25], S), mul([0.17, 0.07, 0.08], S), b.q(8, 8, 18), b.q(2, 2, 4), c.seed + 33);
      mound(m, 'snow', mul([-0.02, 0.352, 0.09], S), mul([0.07, 0.014, 0.06], S), b.q(6, 7, 18), b.q(2, 2, 4), c.seed + 34);
      mound(m, 'snow', mul([-0.095, 0.553, -0.012], S), mul([0.048, 0.02, 0.05], S), b.q(6, 7, 16), b.q(2, 2, 4), c.seed + 35);
      mound(m, 'snow', mul([0.09, 0.556, -0.012], S), mul([0.04, 0.015, 0.045], S), b.q(6, 7, 16), b.q(2, 2, 4), c.seed + 36);
      mound(m, 'snow', mul([0, 0.715, 0.055], S), mul([0.05, 0.02, 0.06], S), b.q(6, 7, 16), b.q(2, 2, 4), c.seed + 37);
    }
    const spikes: readonly (readonly [number, number, number, number, number, number])[] = [
      [-0.2, 0.1, 0.16, -0.35, 0.3, 0.3], [-0.25, 0.05, 0.05, -0.55, 0.32, 0.1], [-0.13, 0.15, 0.24, -0.15, 0.22, 0.45], [-0.27, 0.03, 0.2, -0.7, 0.22, 0.45], [-0.22, 0.2, -0.06, -0.3, 0.32, -0.1],
      [-0.08, 0.1, 0.3, 0.05, 0.13, 0.5], [-0.29, 0, -0.08, -0.8, 0.2, -0.2], [-0.17, 0.16, 0.12, -0.2, 0.24, 0.2], [0.05, 0.03, 0.31, 0.2, 0.09, 0.6], [-0.23, 0.12, 0.26, -0.5, 0.16, 0.7],
    ];
    // 遠景從低處仰望：擋在胸口與臉前面的冰晶不放。
    const shown = c.part ? spikes.filter(([x, , z]) => z < 0.1 || x < -0.24) : spikes;
    shown.slice(0, b.q(2, 6, 10)).forEach(([x, y, z, dx, l, dz], i) => crystal(b, [x, y, z], [dx, 1, dz], l, 0.02 + 0.012 * ((i * 7) % 3)));
    if (d === 2) for (let i = 0; i < 18; i++) crystal(b, [rng.range(-0.32, -0.04), 0.01, rng.range(-0.12, 0.34)], [rng.range(-0.8, 0.3), 1, rng.range(-0.4, 0.8)], rng.range(0.04, 0.14), rng.range(0.006, 0.014));
    if (d > 0) {
      for (let i = 0; i < b.q(0, 4, 22); i++) icicle(b, [lerp(-0.22, -0.145, rng.float()), 0.342, lerp(-0.1, 0.138, rng.float())], rng.range(0.03, 0.085), rng.range(0.003, 0.007));
      for (let i = 0; i < b.q(0, 1, 10); i++) icicle(b, [-0.092 + rng.range(-0.02, 0.02), 0.362, 0.2 + rng.range(0, 0.03)], rng.range(0.02, 0.05), 0.0035);
    }
    if (b.human) humanScale(b, [0.08 * S, 0.045 * S, shin.at(0.04, 0.45)[2] * S - 0.1], [0.15 * S, 0, 0.3 * S], 0.045 * S, [0.06, 0.12, 0.18].map((x): V3 => [x * S, 0.045 * S, 0.285 * S]));
  },
};

// ── 鍛者 ────────────────────────────────────────────────

const SM_TORSO: readonly Key[] = [
  { c: [0, 0.1, -0.05], a: 0.128, b: 0.1, e: 2.5, fold: 0.1 },
  { c: [0, 0.19, -0.05], a: 0.118, b: 0.09, e: 2.6, fold: 0.05 },
  { c: [0, 0.3, -0.045], a: 0.15, b: 0.105, e: 2.8, fold: 0.01 },
  { c: [0, 0.41, -0.04], a: 0.185, b: 0.112, e: 2.8, fold: 0 },
  { c: [0, 0.48, -0.036], a: 0.155, b: 0.088, e: 2.5, fold: 0 },
  { c: [0, 0.525, -0.03], a: 0.07, b: 0.06, e: 2.2, fold: 0 },
];
const SM_MANTLE: readonly Key[] = [
  { c: [0, 0.345, -0.042], a: 0.19, b: 0.13, e: 2.6, fold: 0.04 },
  { c: [0, 0.42, -0.04], a: 0.202, b: 0.126, e: 2.6, fold: 0.02 },
  { c: [0, 0.485, -0.036], a: 0.17, b: 0.1, e: 2.4, fold: 0 },
  { c: [0, 0.53, -0.03], a: 0.078, b: 0.068, e: 2.1, fold: 0 },
];

/** 鍛者的頭盔：額前的砧角往兩側伸出，頸甲與垂下的甲片（代替鬍鬚）。 */
function smithHelm(b: Builder, H: (x: number, y: number, z: number) => V3): void {
  const { m, S, d } = b;
  const at = (x: number, y: number, z: number): V3 => mul(H(x, y, z), S);
  // 盔脊：一片厚鰭從眉心繞過頭頂到後頸；兩側的護頸往外張開，接到肩上。
  const fin = d === 0 ? [-10, 60, 130] : d === 1 ? [-14, 20, 54, 90, 135] : [-14, 2, 18, 34, 50, 66, 84, 104, 135];
  loft(m, 'stone', fin.map((deg) => {
    const a = (deg * Math.PI) / 180;
    const [cs, sn] = [Math.cos(a), Math.sin(a)];
    const out = 0.62 + 0.09 * Math.sin(a) - (deg > 100 ? 0.08 : 0);
    const p = (x: number, r: number): V3 => at(x, 0.58 + sn * r * 0.95, cs * r - 0.02);
    return [p(-0.075, 0.34), p(-0.05, out), p(0.05, out), p(0.075, 0.34)];
  }), { crease: 30 });
  if (d === 0) return;
  for (const s of [-1, 1]) {
    loft(m, 'stone', ([[0.74, 0.3, 0.02], [0.45, 0.37, 0.05], [0.16, 0.42, 0.05], [-0.1, 0.62, 0.06]] as const).map(([y, x, t]) => [at(s * x, y, 0.3), at(s * (x + t), y, 0.24), at(s * (x + t), y, -0.26), at(s * x * 0.7, y, -0.42), at(s * x * 0.62, y, -0.36), at(s * (x - 0.03), y, -0.2)]), { crease: 35 });
  }
  for (let i = 0; i < 3; i++) {
    const w = 0.25 - i * 0.05;
    const y = 0.1 - i * 0.17;
    loft(m, 'motif', [0, 1].map((k) => [at(-w * (1 - 0.25 * k), y - 0.21 * k, 0.4 + 0.04 * i), at(0, y - 0.27 * k, 0.47 + 0.04 * i), at(w * (1 - 0.25 * k), y - 0.21 * k, 0.4 + 0.04 * i), at(w * 0.8, y - 0.15 * k, 0.3), at(-w * 0.8, y - 0.15 * k, 0.3)]), { crease: 30 });
  }
}

function block3(b: Builder, at: (x: number, y: number, z: number) => V3, min: V3, max: V3, slot: RuinSlot = 'stone'): void {
  const h: V3 = [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2];
  block(b.m, slot, h, (x, y, z) => at(min[0] + h[0] + x, min[1] + h[1] + y, min[2] + h[2] + z), { bevel: Math.min(...h) * 0.3 });
}

const SMITH: Pose = {
  total: 0.985,
  half: [0.36, 0.4],
  cut: 0.36,
  crown: 0.68,
  build(b) {
    const { m, S, d, c } = b;
    const { rng } = c;
    const hp: HeadPose = { at: [0, 0.53, -0.018], h: 0.125, pitch: 12, yaw: -10, hood: false };
    const raise: ArmPose = { shoulder: [0.178, 0.445, -0.04], elbow: [0.3, 0.52, -0.03], hand: { wrist: [0.25, 0.672, 0.0], dir: [-0.12, 1, 0.12], palm: [-0.35, 0, 1], curl: 62, spread: 0.05, thumb: 1 }, r: [0.062, 0.05, 0.037], sleeve: 0 };
    const press: ArmPose = { shoulder: [-0.178, 0.445, -0.04], elbow: [-0.275, 0.35, 0.055], hand: { wrist: [-0.2, 0.258, 0.205], dir: [0.18, -0.06, 1], palm: [0, -1, 0], curl: 7, spread: 0.45, thumb: -1 }, r: [0.062, 0.05, 0.037], sleeve: 0 };
    if (b.buried) {
      bust(b, SM_MANTLE, { count: 9, phase: 0.2 }, null, { ...hp, pitch: 8 }, [press, raise]);
      smithHelm(b, headOnly(hp));
      return;
    }
    // 爐床：八角石盆，盆裡是熔融的金屬。
    const sides = b.q(8, 12, 24);
    const oz = -0.05 * S;
    const f = frame([0, 0, oz]);
    const R = (list: readonly (readonly [number, number])[]): (readonly [number, number])[] => list.map(([x, y]) => [x * S, y * S] as const);
    lathe(m, 'stone', R(d === 0 ? [[0.275, 0], [0.28, 0.165], [0.225, 0.165], [0.22, 0.12]] : [[0.3, 0], [0.3, 0.03], [0.272, 0.042], [0.272, 0.115], [0.292, 0.132], [0.292, 0.165], [0.232, 0.165], [0.222, 0.118]]), sides, { frame: f, capA: false, capB: false, crease: 30 });
    m.group('molten', () => {
      const ring = circle(sides, 0.224 * S, f, 0, 0.126 * S);
      for (let i = 1; i + 1 < ring.length; i++) m.tri(ring[0]!, ring[i]!, ring[i + 1]!);
    }, { solid: false });
    m.solid([-0.27 * S, 0, -0.32 * S], [0.27 * S, 0.16 * S, 0.22 * S]);
    m.solid([-0.17 * S, 0.16 * S, -0.14 * S], [0.17 * S, 0.5 * S, 0.06 * S]);
    const torso = body(m, S, SM_TORSO, { count: 9, phase: 0.2 }, b.q(8, 24, 52), b.q(3, 7, 15), { capA: false, capB: true });
    const mantle = body(m, S, SM_MANTLE, { count: 9, phase: 0.2 }, b.q(8, 22, 48), b.q(2, 4, 9), { capA: false, capB: true, slot: d === 0 ? 'stone' : 'motif' });
    brow(b, head(m, S, hp, d), hp.h);
    smithHelm(b, headOnly(hp));
    arm(m, S, raise, 0.1, d, c.seed + 11, false);
    arm(m, S, press, 0.105, d, c.seed + 12, b.lost);
    // 肩甲：兩層圓盾。
    for (const s of [-1, 1]) {
      if (d === 0) continue;
      for (const [k, r, y] of [[0, 0.075, 0.462], [1, 0.062, 0.486]] as const) {
        const q = frame(mul([s * (0.176 + 0.012 * k), y, -0.04], S), 0, 0, -s * 34);
        lathe(m, k === 0 ? 'motif' : 'stone', R([[r * 1.04, -0.034], [r * 1.02, -0.012], [r * 0.86, 0.016], [r * 0.5, 0.036], [r * 0.1, 0.042]]), b.q(8, 9, 18), { frame: q, crease: 45 });
        lathe(m, 'brass', R([[r * 1.0, -0.038], [r * 1.09, -0.036], [r * 1.09, -0.026], [r * 1.0, -0.024]]), b.q(8, 9, 18), { frame: q, capA: false, capB: false, crease: 30 });
      }
    }
    // 錘：柄穿過拳頭，錘頭在頭頂上方。
    const h0: V3 = mul([0.275, 0.63, 0.03], S);
    const h1: V3 = mul([0.15, 0.93, 0.03], S);
    const hf = frameAlong(h0, h1, [0, 0, 1]);
    tube(m, 'steel', [h0, h1], 0.0125 * S, b.q(5, 8, 14), { crease: 60 });
    const L = Math.hypot(h1[0] - h0[0], h1[1] - h0[1], h1[2] - h0[2]);
    // 錘頭沿柄的垂直方向（畫面的左右）；一端方、一端漸尖。
    const hx: V3 = [hf.z[0], hf.z[1], hf.z[2]];
    const head2 = (x: number, y: number, z: number): V3 => [h0[0] + hx[0] * x + hf.y[0] * (L + y) + hf.x[0] * z, h0[1] + hx[1] * x + hf.y[1] * (L + y) + hf.x[1] * z, h0[2] + hx[2] * x + hf.y[2] * (L + y) + hf.x[2] * z];
    const u = 0.01 * S;
    loft(m, 'stone', (d === 0 ? [[-10, 4], [10, 4.4]] : [[-11, 2.6], [-9, 3.4], [-4, 3.6], [-3.6, 4.2], [3.6, 4.2], [4, 3.6], [8.5, 4.3], [10.5, 4.3], [11, 3.8]]).map(([x, r]) => [[r!, r!], [-r!, r!], [-r!, -r!], [r!, -r!]].map(([y, z]) => head2(x! * u, y! * u, z! * u))), { crease: 30 });
    if (d > 0) {
      for (const x of [-6.4, 6.2]) loft(m, 'brass', [x, x + 1.1].map((q) => [[4.2, 4.2], [-4.2, 4.2], [-4.2, -4.2], [4.2, -4.2]].map(([y, z]) => head2(q * u, y! * u, z! * u))), { crease: 30 });
      bandPanel(m, { o: head2(0, 0, 4.24 * u), x: hx, y: hf.y, z: hf.x }, 6.6 * u, 3.3 * u, 2);
    }
    // 砧：腳座、腰、檯面與角。
    const ax = -0.175;
    const A = (min: V3, max: V3, slot: RuinSlot = 'stone'): void => boxOf(m, slot, mul([min[0] + ax, min[1], min[2]], S), mul([max[0] + ax, max[1], max[2]], S), { bevel: clamp(0.005 * S, 0.05, 0.5), skip: ['-y'] });
    A([-0.075, 0, 0.235], [0.075, 0.05, 0.345]);
    A([-0.045, 0.05, 0.255], [0.045, 0.165, 0.33]);
    A([-0.095, 0.165, 0.235], [0.075, 0.232, 0.35], 'steel');
    if (d > 0) loft(m, 'steel', [[0.075, 0.03], [0.115, 0.022], [0.15, 0.006]].map(([x, r]) => circle(8, r! * S, { o: mul([ax + x!, 0.212, 0.292], S), x: [0, 1, 0], y: [1, 0, 0], z: [0, 0, -1] })), { crease: 60 });
    m.solid(mul([ax - 0.09, 0, 0.24], S), mul([ax + 0.07, 0.23, 0.345], S));
    if (d > 0) {
      // 盆沿的晶紋帶、裂口、爐渣與漏出來的熔流。
      const k = b.q(8, 24, 48);
      const lower: V3[] = [];
      const upper: V3[] = [];
      for (let i = 0; i <= k; i++) {
        const a = -1.35 + (2.7 * i) / k;
        const r = 0.278 / Math.cos(((a / TAU) * sides - Math.round((a / TAU) * sides)) * (TAU / sides)) * Math.cos(Math.PI / sides);
        lower.push([Math.sin(a) * r * S, 0.056 * S, Math.cos(a) * r * S + oz]);
        upper.push([Math.sin(a) * r * S, 0.103 * S, Math.cos(a) * r * S + oz]);
      }
      bandStrip(m, lower, upper, 0.047 * S, 3);
      hoop(m, S, 'brass', torso, 0.3, 0.018, 0.005, b.q(10, 16, 40));
      crackOn(m, S, torso, 0.32, 0.72, 0.5, 0.05, c.seed + 21, b.q(4, 7, 14));
      crackOn(m, S, mantle, 0.05, 0.75, 2.5, 0.05, c.seed + 22, b.q(4, 7, 14));
      for (let i = 0; i < b.q(0, 16, 60); i++) {
        const a = rng.range(0, TAU);
        const r = rng.range(0.13, 0.215) * S;
        const s = rng.range(0.018, 0.045) * S;
        rock(m, 'slag', [Math.sin(a) * r, 0.121 * S, Math.cos(a) * r + oz], [s, s * 0.14 + 0.004 * S, s * 0.7], rng);
      }
      // 正面右側的流口：熔流沿盆壁流到地上，邊緣結渣。
      const lip = (t: number, x: number, y: number, out: number): V3 => [Math.sin(0.55) * (0.292 + out) * S + Math.cos(0.55) * x * S, y * S, Math.cos(0.55) * (0.292 + out) * S - Math.sin(0.55) * x * S + oz + t * 0];
      m.group('molten', () => {
        const path = [[-0.07, 0.169], [0.004, 0.168], [0.016, 0.1], [0.018, 0.02], [0.05, 0.004], [0.11, 0.004]] as const;
        const w = [0.018, 0.016, 0.012, 0.014, 0.03, 0.02];
        for (let i = 0; i + 1 < path.length; i++) m.quad(lip(0, -w[i]!, path[i]![1], path[i]![0]), lip(0, w[i]!, path[i]![1], path[i]![0]), lip(0, w[i + 1]!, path[i + 1]![1], path[i + 1]![0]), lip(0, -w[i + 1]!, path[i + 1]![1], path[i + 1]![0]));
      }, { solid: false });
      for (let i = 0; i < b.q(0, 7, 18); i++) rock(m, 'slag', lip(0, rng.sign() * rng.range(0.022, 0.042), 0, rng.range(0.03, 0.12)), mul([0.012, 0.006, 0.01], S * rng.range(0.6, 1.2)), rng);
      scaffold(b, -1, 0.3, 0.345, 0.045, 0, 0.42 * S, 6);
      // 吊著錘柄與盆沿的纜線。
      for (const [p, q, sag] of [[[0.29, 0.165, -0.12], [0.29, 0.5, -0.02], 0.03], [[-0.27, 0.165, -0.16], [-0.2, 0.43, -0.1], 0.04]] as const) tube(m, 'steel', catenary(mul(p, S), mul(q, S), sag * S, b.q(4, 7, 16)), 0.04 + S * 0.0008, 5, { crease: 80 });
    }
    if (b.human) humanScale(b, [0.02 * S, 0, 0.222 * S], null, 0, [-0.06, 0.09, 0.2].map((x): V3 => [x * S, 0, 0.29 * S]));
    if (b.human && d > 0) {
      // 盆外側往上的階梯（固定大小的踏步）。
      const rise = Math.min(0.165 * S, 9);
      stairOnly(b, [0.13 * S, 0, 0.232 * S], rise);
    }
  },
};

/** 只要階梯與扶手（鍛者的爐床旁）。 */
function stairOnly(b: Builder, at: V3, rise: number): void {
  const { m } = b;
  const n = clamp(Math.round(rise / 0.2), 3, b.d === 2 ? 40 : 14);
  const run = rise * 1.3;
  for (let i = 0; i < n; i++) plainBox(m, 'plate', [at[0] - 0.8, at[1] + (rise * (i + 1)) / n - 0.08, at[2] + run - (run * (i + 1)) / n], [at[0] + 0.8, at[1] + (rise * (i + 1)) / n, at[2] + run - (run * i) / n]);
  for (const s of [-1, 1]) {
    beam(m, [at[0] + s * 0.85, at[1], at[2] + run], [at[0] + s * 0.85, at[1] + rise, at[2]], 0.06, 0.12, [1, 0, 0]);
    rod(m, 'brass', [at[0] + s * 0.85, at[1] + 1.05, at[2] + run], [at[0] + s * 0.85, at[1] + rise + 1.05, at[2]], 0.04, 4);
    for (let i = 0; i <= 4; i++) rod(m, 'steel', [at[0] + s * 0.85, at[1] + (rise * i) / 4, at[2] + run * (1 - i / 4)], [at[0] + s * 0.85, at[1] + (rise * i) / 4 + 1.05, at[2] + run * (1 - i / 4)], 0.025, 3);
  }
}

// ── 育者 ────────────────────────────────────────────────

const GR_ROBE: readonly Key[] = [
  { c: [0, 0.02, -0.012], a: 0.178, b: 0.15, e: 2.1, fold: 0.18 },
  { c: [0, 0.14, -0.006], a: 0.132, b: 0.112, e: 2.2, fold: 0.16 },
  { c: [0, 0.29, 0], a: 0.108, b: 0.088, e: 2.2, fold: 0.13 },
  { c: [0, 0.43, 0], a: 0.096, b: 0.074, e: 2.3, fold: 0.09 },
  { c: [0, 0.545, 0], a: 0.083, b: 0.062, e: 2.4, fold: 0.04 },
  { c: [0, 0.66, 0], a: 0.1, b: 0.066, e: 2.5, fold: 0.02 },
  { c: [0, 0.755, -0.004], a: 0.11, b: 0.062, e: 2.4, fold: 0 },
  { c: [0, 0.8, -0.006], a: 0.06, b: 0.046, e: 2.2, fold: 0 },
];

/** 分岔的角（育者的頭冠）：兩側各一枝，往上往外。 */
function antlers(b: Builder, H: (x: number, y: number, z: number) => V3): void {
  const { m, S, d } = b;
  if (d === 0) return;
  const at = (x: number, y: number, z: number): V3 => mul(H(x, y, z), S);
  const n = b.q(3, 4, 7);
  for (const s of [-1, 1]) {
    tube(m, 'bark', [at(s * 0.26, 0.95, 0), at(s * 0.52, 1.14, -0.04), at(s * 0.7, 1.45, -0.04), at(s * 0.62, 1.86, 0.02)], (t) => 0.055 * (1 - 0.8 * t) * 0.128 * S, n, { crease: 70 });
    for (const [p, q, r] of [[[0.5, 1.12, -0.04], [0.92, 1.22, 0.06], 0.036], [[0.66, 1.32, -0.04], [1.02, 1.62, 0], 0.032], [[0.69, 1.52, -0.02], [0.44, 1.76, 0.08], 0.026]] as const) {
      if (d === 1 && r === 0.026) continue;
      tube(m, 'bark', [at(s * p[0], p[1], p[2]), at((s * (p[0] + q[0])) / 2, (p[1] + q[1]) / 2 - 0.05, (p[2] + q[2]) / 2), at(s * q[0], q[1], q[2])], (t) => r * (1 - 0.8 * t) * 0.128 * S, n - 1, { crease: 70 });
    }
  }
}

const GROWER: Pose = {
  total: 1.3,
  half: [0.33, 0.37],
  // 頭與肩的版本連捧著樹的雙手一起留著。
  cut: 0.6,
  crown: 1.06,
  build(b) {
    const { m, S, d, c } = b;
    const { rng } = c;
    const hp: HeadPose = { at: [0, 0.832, 0.004], h: 0.128, pitch: 12, hood: true };
    const L: ArmPose = { shoulder: [-0.108, 0.762, 0], elbow: [-0.176, 0.612, 0.07], hand: { wrist: [-0.092, 0.655, 0.178], dir: [0.62, 0.02, 0.62], palm: [0.25, 1, -0.05], curl: 20, spread: 0.25, thumb: 1 }, r: [0.045, 0.035, 0.025], sleeve: 0.17 };
    const R: ArmPose = { ...L, shoulder: [0.108, 0.762, 0], elbow: [0.176, 0.612, 0.07], hand: { ...L.hand, wrist: [0.092, 0.655, 0.178], dir: [-0.62, 0.02, 0.62], palm: [-0.25, 1, -0.05], thumb: -1 } };
    if (b.buried) {
      bust(b, RB_MANTLE, { count: 9, phase: 0.9, dip: 0.07 }, RB_COWL, { ...hp, yaw: -10 }, [L, R]);
      antlers(b, headOnly({ ...hp, yaw: -10 }));
      for (let i = 0; i < b.q(0, 8, 22); i++) {
        const a = rng.range(-1.2, 1.2);
        const [x, z] = [Math.sin(a) * 0.15, Math.cos(a) * 0.12];
        tube(m, 'bark', [mul([x * 1.4, 0.66, z * 1.5], S), mul([x, 0.72, z], S), mul([x * 0.82, 0.78, z * 0.74], S), mul([x * 0.4, 0.83, z * 0.55], S)], (t) => 0.007 * S * (1 - 0.8 * t), 5, { crease: 70 });
      }
      return;
    }
    const robe = body(m, S, GR_ROBE, { count: 15, phase: 0.2 }, b.q(9, 34, 72), b.q(3, 7, 19), { capA: false, capB: false });
    m.solid([-0.1 * S, 0, -0.08 * S], [0.1 * S, 0.78 * S, 0.08 * S]);
    const mantle = body(m, S, RB_MANTLE, { count: 9, phase: 0.9, dip: 0.07 }, b.q(8, 26, 60), b.q(2, 5, 10), { capA: false, capB: true });
    if (d > 0) body(m, S, RB_COWL, { count: 7, phase: 1.2, dip: 0.045 }, b.q(8, 16, 36), b.q(2, 3, 6), { capA: false, capB: false });
    brow(b, head(m, S, hp, d), hp.h);
    antlers(b, headOnly(hp));
    arm(m, S, L, 0.1, d, c.seed + 11, false);
    arm(m, S, R, 0.1, d, c.seed + 12, b.lost);
    // 樹：從雙掌之間長出來，樹幹繞過臉的一側，樹冠撐在頭頂前方。
    const trunk: V3[] = [[0, 0.655, 0.215], [0.012, 0.72, 0.222], [0.05, 0.81, 0.214], [0.085, 0.91, 0.18], [0.07, 1.02, 0.14], [0.03, 1.13, 0.1]].map(([x, y, z]) => mul([x!, y!, z!], S));
    tube(m, 'bark', d === 0 ? [trunk[0]!, trunk[3]!, trunk[5]!] : trunk, (t) => (0.03 * (1 - t) ** 1.6 + 0.013 * (1 - 0.6 * t)) * S, b.q(4, 7, 14), { crease: 70 });
    const tips: V3[] = [[0.03, 1.19, 0.1], [-0.13, 1.1, 0.13], [0.2, 1.09, 0.15], [0.09, 1.07, 0.26], [-0.04, 1.13, 0.0], [0.17, 1.17, 0.04], [-0.17, 1.04, 0.05], [0.24, 1.01, 0.07], [-0.07, 1.03, 0.24]];
    const from: V3[] = [[0.03, 1.12, 0.1], [0.075, 1.0, 0.145], [0.085, 0.94, 0.172], [0.08, 0.97, 0.16], [0.04, 1.1, 0.11], [0.06, 1.05, 0.13], [0.07, 1.02, 0.14], [0.085, 0.92, 0.176], [0.08, 0.99, 0.15]];
    const nb = b.q(1, 6, 9);
    for (let i = 1; i < nb; i++) {
      const [p, q] = [from[i]!, tips[i]!];
      tube(m, 'bark', [mul(p, S), mul([lerp(p[0], q[0], 0.55), lerp(p[1], q[1], 0.4), lerp(p[2], q[2], 0.55)], S), mul(q, S)], (t) => 0.0095 * (1 - 0.7 * t) * S, b.q(3, 5, 8), { crease: 70 });
    }
    // 葉團：每根枝條的末端一大一小、上下錯開，之間看得到天空。
    const big = b.q(4, 8, 9);
    for (let i = 0; i < big; i++) {
      const q = tips[i]!;
      const r = [0.112, 0.094, 0.092, 0.08, 0.092, 0.088, 0.074, 0.068, 0.074][i]!;
      foliage(m, i % 3 === 1 ? 'leafLight' : 'leaf', mul([q[0], q[1] - 0.004, q[2]], S), mul([r, r * 0.66, r * 0.92], S), b.q(3, 5, 9), b.q(1, 1, 4), c.seed * 31 + i);
    }
    for (let i = 0; i < b.q(0, 0, 22); i++) {
      const q = tips[i % 9]!;
      const a = rng.range(0, TAU);
      const r = rng.range(0.055, 0.1);
      const s = rng.range(0.028, 0.05);
      foliage(m, i % 6 === 0 ? 'bloom' : i % 2 ? 'leafLight' : 'leaf', mul([q[0] + Math.cos(a) * r, q[1] + rng.range(-0.02, 0.05), q[2] + Math.sin(a) * r], S), mul([s, s * 0.7, s], S), 4, 1, c.seed * 57 + i);
    }
    if (d > 0) {
      // 根：撐裂手掌、從指縫往下垂，再纏住前襟。
      const n = b.q(0, 7, 17);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rng.range(-0.2, 0.2);
        const out = rng.range(0.035, 0.075);
        const [x, z] = [Math.sin(a) * out, 0.215 + Math.cos(a) * out * 0.8];
        const drop = rng.range(0.07, 0.24);
        const pts: V3[] = [[Math.sin(a) * 0.008, 0.672, 0.215], [x * 0.7, 0.668, lerp(0.215, z, 0.7)], [x * 1.1, 0.632, z], [x * 1.05 + rng.range(-0.012, 0.012), 0.632 - drop * 0.55, z - 0.012], [x * 0.9 + rng.range(-0.02, 0.02), 0.632 - drop, z - 0.02]];
        tube(m, 'bark', pts.map((q) => mul(q, S)), (t) => 0.0068 * (1 - 0.85 * t) * S, b.q(3, 3, 5), { crease: 70 });
      }
      if (d === 2) hoop(m, S, 'brass', robe, 0.6, 0.015, 0.005, 40);
      tabard(b, robe, 0.04, 0.6, 0.027, b.q(4, 6, 15));
      crackOn(m, S, robe, 0.08, 0.5, 1.1, 0.045, c.seed + 21, b.q(4, 8, 16));
      crackOn(m, S, mantle, 0.05, 0.7, 2.6, 0.05, c.seed + 22, b.q(4, 6, 12));
      hoop(m, S, 'plate', robe, 0.4, 0.045, 0.004, b.q(4, 10, 20), 0.8, 1.8);
      scaffold(b, 1, 0.15, 0.198, 0.045, 0, 0.42 * S, 6);
    }
    // 下襬化成樹根，往四周爬開。
    const nr = b.q(3, 8, 18);
    for (let i = 0; i < nr; i++) {
      const a = (i / nr) * TAU + rng.range(-0.15, 0.15);
      // 正面留一個缺口給門。
      if (Math.abs(((a + Math.PI) % TAU) - Math.PI) < 0.35) continue;
      const p = robe.at(0.2, a, -0.002);
      const q = robe.at(0.04, a, 0.004);
      const reach = rng.range(0.07, 0.13);
      const bend = rng.range(-0.05, 0.05);
      const dir: V3 = [Math.sin(a), 0, Math.cos(a)];
      const pts: V3[] = [p, q, [q[0] + dir[0] * reach * 0.5 + bend * 0.4, 0.012, q[2] + dir[2] * reach * 0.5 - bend * 0.4], [q[0] + dir[0] * reach + bend, -0.004, q[2] + dir[2] * reach - bend]];
      tube(m, 'bark', pts.map((v) => mul(v, S)), (t) => (0.013 - 0.006 * Math.abs(t - 0.4)) * (1 - 0.65 * t) * S, b.q(3, 4, 6), { crease: 70 });
    }
    if (b.human) humanScale(b, [0, 0, robe.at(0.03, 0, 0)[2] * S - 0.1], null, 0, [-0.11, -0.05, 0.05, 0.11].map((x): V3 => [x * S, 0, 0.215 * S]));
    if (b.human && d === 2) stairOnly(b, [0.115 * S, 0, 0.13 * S], clamp(0.07 * S, 1.6, 6));
  },
};

/** 只要頭的座標系（頭已經畫好，再加頭飾）。 */
const headOnly = (p: HeadPose): ((x: number, y: number, z: number) => V3) => headFrame(p);

// ── 掉落的手 ────────────────────────────────────────────

export type HandParams = { size: number; curl: number };

/** 巨像掉落的手掌：掌心朝上躺在地上，手腕是斷口。size = 原本那尊巨像的高度。 */
function buildHand(m: RuinMesh, p: HandParams, c: RuinContext): void {
  const L = p.size * 0.075;
  hand(m, L, { wrist: [0, 0.17, -0.5], dir: [0, 0.03, 1], palm: [0.08, 1, 0], curl: p.curl, spread: 0.9, thumb: 1 }, 1, c.detail === 0 ? 1 : 2);
  // 手腕的殘段。
  const n = 14;
  const ring = (z: number, rx: number, ry: number): V3[] => Array.from({ length: n }, (_, i): V3 => mul([Math.cos((i / n) * TAU) * rx, 0.165 + Math.sin((i / n) * TAU) * ry, z], L));
  const last = ring(-0.86, 0.17, 0.14);
  const f = fracture(last, c.seed + 9, 0.12 * L, Math.max(1, L * 0.3));
  loft(m, 'stone', [ring(-0.42, 0.2, 0.13), ring(-0.62, 0.165, 0.13), brokenRing(last, [0, 0, -1], f)], { capA: false, capB: false, crease: 60 });
  fractureCap(m, last, [0, 0, -1], f);
  for (let i = 0; i < 5; i++) rebar(m, mul([0.08 * Math.cos(i * 1.9), 0.16 + 0.07 * Math.sin(i * 2.4), -0.8], L), [0.1 * Math.cos(i), 0.1, -1], L * c.rng.range(0.16, 0.34), 0.03 + L * 0.006, [c.rng.range(-0.5, 0.5), c.rng.range(-0.8, 0.3), 0]);
  lathe(m, 'brass', [[0.176 * L, -0.02 * L], [0.19 * L, -0.016 * L], [0.19 * L, 0.03 * L], [0.176 * L, 0.034 * L]], 18, { frame: { o: mul([0, 0.165, -0.6], L), x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false, capB: false, crease: 30 });
  for (let i = 0; i < 9; i++) {
    const s = L * c.rng.range(0.02, 0.05);
    rock(m, i % 2 ? 'core' : 'stone', [c.rng.range(-0.5, 0.5) * L, 0, c.rng.range(-0.95, 0.6) * L], [s, s * 0.5, s * 0.8], c.rng);
  }
  // 人的尺度：掌邊的燈與欄杆。
  for (const [x, z] of [[-0.42, -0.35], [-0.42, 0.1]] as const) {
    rod(m, 'steel', [x * L, 0, z * L], [x * L, 2.1, z * L], 0.05, 5);
    boxOf(m, 'lamp', [x * L - 0.13, 2.1, z * L - 0.13], [x * L + 0.13, 2.5, z * L + 0.13], { bevel: 0 });
  }
  rod(m, 'brass', [-0.42 * L, 1.05, -0.35 * L], [-0.42 * L, 1.05, 0.1 * L], 0.035, 5);
  m.solid(mul([-0.26, 0, -0.55], L), mul([0.26, 0.28, 0.1], L));
}

// ── 目錄 ────────────────────────────────────────────────

const POSES: Readonly<Record<WardenId, Pose>> = { ringbearer: RINGBEARER, sleeper: SLEEPER, smith: SMITH, grower: GROWER };

export const DETAIL_LIMIT = [600, 4000, 16000] as const;

function builder(m: RuinMesh, c: RuinContext, S: number, p: { state: string; detail: number; human: boolean }): Builder {
  const d = Math.min(c.detail, Math.max(0, Math.round(p.detail))) as Detail;
  return { m, c, S, d, lost: p.state === 'armless', buried: p.state === 'buried', human: p.human, q: (x, y, z) => (d === 0 ? x : d === 1 ? y : z) };
}

/** 從牆裡走出來的神像（M7-09）：同一份姿態，背後壓平在牆裡；turn = 側身幾度、out = 凸出的比例。 */
export type WallGodParams = { size: number; turn: number; out: number; detail: number; /** 只有頭與肩（size = 露出來的高度；舉著的東西照舊）。 */ bust: boolean };

export const COLOSSI = [
  defineRuin<ColossusParams>({
    kind: 'colossus',
    label: '巨像',
    group: 'colossus',
    limit: (p, d) => DETAIL_LIMIT[Math.min(d, p.detail) as Detail]!,
    defaults: { pose: 'theme', state: 'whole', size: 40, detail: 2, human: true },
    options: { pose: ['theme', 'ringbearer', 'sleeper', 'smith', 'grower'], state: ['whole', 'armless', 'buried'] },
    ranges: { size: [12, 120, 1], detail: [0, 2, 1] },
    variants: [{ label: '完整', params: {} }, { label: '斷臂', params: { state: 'armless' } }, { label: '只剩頭與肩', params: { state: 'buried', size: 14 } }],
    bounds: (p) => {
      // 姿態 'theme' 不知道是哪一尊：用最寬的那一尊。
      const pose = POSES[p.pose as WardenId] as Pose | undefined;
      if (p.state === 'buried') return { min: [-p.size * 1.08, -0.5, -p.size * 0.95], max: [p.size * 1.08, p.size * 1.25, p.size * 0.95 + 6] };
      const k = p.size / (pose?.total ?? 0.835);
      const [hx, hz] = pose?.half ?? [0.35, 0.36];
      // 沉眠者的冰柱與雪堆往下延伸到地面以下一點。
      return { min: [-hx * k, -0.3 - p.size * 0.055, -hz * k], max: [hx * k, p.size * 1.03, hz * k + 3] };
    },
    build: (m, p, c) => {
      const w = (p.pose === 'theme' ? c.warden : p.pose) as WardenId;
      const pose = POSES[w];
      if (p.state !== 'buried') {
        pose.build(builder(m, { ...c, warden: w }, p.size / pose.total, p));
        return;
      }
      // 只剩頭與肩：以「露出來的高度」換算比例，往下沉、往一側傾，周圍堆著碎石。
      const S = p.size / (pose.crown - pose.cut);
      const [cr, sr, cp, sp] = [Math.cos(0.16), Math.sin(0.16), Math.cos(0.1), Math.sin(0.1)];
      m.warp = ([x, y, z]) => {
        const v = y - pose.cut * S;
        const [x1, y1] = [x * cr - v * sr, x * sr + v * cr];
        return [x1, y1 * cp - z * sp, y1 * sp + z * cp];
      };
      const b = builder(m, { ...c, warden: w }, S, p);
      pose.build(b);
      m.warp = null;
      m.solid([-0.12 * S, 0, -0.08 * S], [0.12 * S, p.size * 0.45, 0.08 * S]);
      debris(b, 0.13, 0.24, b.q(3, 22, 60), 0.022);
      if (p.human) {
        humanScale(b, [0.02 * S, 0, 0.115 * S], null, 0, [-0.1, 0.09, 0.16].map((x): V3 => [x * S, 0, 0.17 * S]));
        if (b.d > 0) stairOnly(b, [-0.05 * S, 0, 0.09 * S], clamp(0.05 * S, 1.2, 5));
      }
    },
  }),
  defineRuin<WallGodParams>({
    kind: 'wallGod',
    label: '從牆裡走出來的神像',
    group: 'colossus',
    // 都掛在近處的牆上：級別 0 是給遠景的剪影，近看頭是空的，所以低畫質也用級別 1。
    limit: (p, d) => DETAIL_LIMIT[Math.min(Math.max(d, 1), p.detail) as Detail]! + 200,
    defaults: { size: 24, turn: 0, out: 0.8, detail: 1, bust: false },
    ranges: { size: [4, 40, 0.5], turn: [-80, 80, 5], out: [0.3, 1, 0.05], detail: [0, 2, 1] },
    variants: [{ label: '正面', params: {} }, { label: '側身', params: { turn: 40 } }, { label: '頭與肩', params: { size: 13, bust: true } }],
    bounds: (p) => p.bust ? { min: [-p.size * 1.1, -p.size * 0.2, -0.9], max: [p.size * 1.1, p.size * 1.9, p.size * 1.1 * p.out + 0.6] } : ({ min: [-p.size * 0.46, -p.size * 0.09, -0.9], max: [p.size * 0.46, p.size * 1.03, p.size * 0.42 * p.out + 0.6] }),
    build: (m, p, c) => {
      const pose = POSES[c.warden];
      const [cs, sn] = [Math.cos((p.turn * Math.PI) / 180), Math.sin((p.turn * Math.PI) / 180)];
      const S = p.bust ? p.size / (pose.crown - pose.cut) : p.size / pose.total;
      const back = S * 0.4;
      const cut = p.bust ? pose.cut * S : 0;
      // 背後的半邊壓進牆裡：只剩牆厚以內的一層。
      m.warp = ([x, y, z]) => {
        const zz = -x * sn + z * cs;
        // 腳下的台座壓成往外斜的圓錐，併進石托（不留能站的平面）。
        if (p.bust) {
          // 只留頭與肩：以下的都壓回牆面。
          y -= cut;
          if (y < 0) return [(x * cs + z * sn) * 0.6, c.warden === 'smith' ? Math.min(p.size * 0.2, Math.hypot(x, z) * 0.5) : c.warden === 'grower' ? Math.min(p.size * 0.3, Math.hypot(x, z) * 0.7) : 0, 0];
          // 兜帽的頂收成尖的（不留能站的平面；育者頭上還有樹，兜帽比較低）；身體往前傾 14 度，俯視著房間。
          if (y > p.size * (c.warden === 'grower' ? 0.6 : 0.9)) y += Math.max(0, p.size * 0.15 - Math.hypot(x, z)) * 0.95;
          z += y * 0.25;
          // 鍛者的鎚頭與鎧甲、育者平舉的前臂是平的：多壓一點，頂面都斜過 20 度。
          y -= c.warden === 'grower' ? z * 0.62 : c.warden === 'smith' ? z * 0.45 : Math.max(0, z) * 0.25;
        } else if (y < p.size * 0.046) y -= Math.hypot(x, z) * 0.42 * Math.min(1, (0.046 - y / p.size) / 0.01);
        return [x * cs + z * sn, y, zz < 0 ? (Math.max(zz, -back) / back) * 0.8 : zz * p.out];
      };
      const near = { ...c, detail: Math.max(c.detail, 1) as Detail };
      pose.build(builder(m, near, S, { state: 'whole', detail: p.detail, human: false }));
      m.warp = null;
      // 腳下的石托：往下收進牆面。
      const r = p.size * (p.bust ? 0.42 : 0.17);
      loft(m, 'stone', [[0.25, 0.06, -0.085], [0.8, 0.5, -0.045], [1, 0.8, -0.02], [1, 0.8, 0], [0.1, 0.1, p.bust ? 0.3 : 0.085]].map(([w, z, y]) => [[-r * w!, y! * p.size, 0], [r * w!, y! * p.size, 0], [r * w! * 0.8, y! * p.size, r * z! * p.out], [-r * w! * 0.8, y! * p.size, r * z! * p.out]] as V3[]), { crease: 25, capA: false });
    },
  }),
  defineRuin<HandParams>({
    kind: 'colossusHand',
    label: '掉落的手',
    group: 'colossus',
    limit: () => 1200,
    defaults: { size: 60, curl: 17 },
    ranges: { size: [12, 120, 1], curl: [0, 60, 2] },
    variants: [{ label: '掉落的手', params: {} }],
    bounds: (p) => {
      const L = p.size * 0.075;
      return { min: [-0.6 * L, 0, -1.35 * L], max: [0.6 * L, Math.max(2.6, 0.85 * L), 0.75 * L] };
    },
    build: buildHand,
  }),
];

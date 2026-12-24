// 地面（M7-04）：鑲嵌圓盤、裂縫、塌陷邊、碎石堆（傾倒的柱段在 columns.ts）。
// 鑲嵌與裂縫貼著地面、凸出 ≤ 0.03 m，走過去不會感覺有東西；碎石在可走的地方高度 ≤ 0.15 m。
import { fracture } from '@/world/ruins/fracture';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { TAU, clamp, lerp, rock, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { bandStrip, rebar } from '@/world/ruins/profiles';

// ── 鑲嵌圓盤 ────────────────────────────────────────────

export type DiscParams = { radius: number; /** 缺掉幾成（0–0.6）。 */ damage: number; /** 外圈的晶紋還有電。 */ live: boolean };

const polar = (r: number, a: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];

/** 平環的一段（面朝上）。uv 省略 = 依公尺投影。 */
function annulus(m: RuinMesh, slot: RuinSlot, r0: number, r1: number, y: number, n: number, keep: (i: number) => boolean, uv?: (p: V3) => V2): void {
  m.group(slot, () => {
    for (let i = 0; i < n; i++) {
      if (!keep(i)) continue;
      const a = (i / n) * TAU;
      const b = ((i + 1) / n) * TAU;
      const q: [V3, V3, V3, V3] = [polar(r0, a, y), polar(r1, a, y), polar(r1, b, y), polar(r0, b, y)];
      if (r0 <= 0) m.tri(q[0], q[1], q[2], uv ? { uv: [uv(q[0]), uv(q[1]), uv(q[2])] } : {});
      else m.quad(q[0], q[1], q[2], q[3], uv ? { uv: [uv(q[0]), uv(q[1]), uv(q[2]), uv(q[3])] } : {});
    }
  }, { solid: false });
}

function buildDisc(m: RuinMesh, p: DiscParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.radius;
  const n = 40;
  // 缺口：兩到三個楔形，邊緣各圈不同。
  const wedges = Array.from({ length: 1 + Math.round(p.damage * 4) }, () => ({ at: rng.range(0, 1), w: p.damage * rng.range(0.2, 0.42) }));
  const lost = (q: number, k: number): boolean => p.damage > 0 && wedges.some((w) => Math.abs((((q - w.at + 0.5) % 1) + 1) % 1 - 0.5) < w.w * (0.35 + 0.65 * k) * 0.5);
  const keep = (k: number) => (i: number): boolean => !lost((i + 0.5) / n, k);
  const bh = clamp(R * 0.15, 0.4, 1.2);
  const r3 = R * 0.95;
  const r2 = r3 - bh;
  const r1 = r2 - R * 0.05;
  const y = 0.02;
  annulus(m, 'stone', r3, R, y, n, keep(1));
  annulus(m, 'brass', r3 - R * 0.02, r3 + R * 0.005, y + 0.004, n, keep(0.95));
  annulus(m, 'stone', r1, r2, y, n, keep(0.8));
  annulus(m, 'brass', r2 - R * 0.012, r2 + R * 0.008, y + 0.004, n, keep(0.85));
  // 晶紋圈：連續的弧段各自一條。
  const kb = keep(0.9);
  for (let i = 0; i < n; ) {
    if (!kb(i)) {
      i++;
      continue;
    }
    let e = i;
    while (e < n && kb(e)) e++;
    const inner: V3[] = [];
    const outer: V3[] = [];
    for (let k = i; k <= e; k++) {
      inner.push(polar(r2, (k / n) * TAU, y));
      outer.push(polar(r3, (k / n) * TAU, y));
    }
    bandStrip(m, inner.reverse(), outer.reverse(), bh, c.seed % 6, p.live);
    i = e;
  }
  // 中央：市區是整張星圖，其他區用該區的紋樣。
  const star = c.biome === 'skyCity';
  annulus(m, 'motif', 0, r1, y, n, keep(0.55), star ? (q) => [4 + (q[0] / r1) * 3.92, 4 - (q[2] / r1) * 3.92] : (q) => [q[0], -q[2]]);
  // 外緣一圈的側面（厚 2 cm）。
  m.group('stone', () => {
    for (let i = 0; i < n; i++) {
      if (!keep(1)(i)) continue;
      const a = (i / n) * TAU;
      const b = ((i + 1) / n) * TAU;
      m.quad(polar(R + 0.03, a, 0), polar(R + 0.03, b, 0), polar(R, b, y), polar(R, a, y));
    }
  }, { solid: false });
  // 缺口裡：露出的底層與幾塊碎石。
  for (const w of p.damage > 0 ? wedges : []) {
    for (let i = 0; i < 5; i++) {
      const s = R * rng.range(0.012, 0.03);
      const q = polar(R * rng.range(0.35, 0.98), (w.at + rng.range(-0.3, 0.3) * w.w) * TAU, 0);
      rock(m, i % 2 ? 'core' : 'stone', q, [s, Math.min(0.06, s * 0.5), s * 0.8], rng);
    }
  }
}

// ── 裂縫 ────────────────────────────────────────────────

export type CrackParams = { length: number; width: number; branches: number };

/** 貼在 y = 0 平面上的分岔裂縫：中間深色、兩側一圈崩角。 */
function buildCrack(m: RuinMesh, p: CrackParams, c: RuinContext): void {
  const { rng } = c;
  const path = (o: V2, a: number, len: number, w: number, depth: number): void => {
    const n = Math.max(3, Math.round(len / 0.45));
    const pts: { x: number; z: number; w: number }[] = [];
    let x = o[0];
    let z = o[1];
    let dir = a;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push({ x, z, w: w * (1 - t) ** 0.7 * rng.range(0.6, 1.25) + 0.004 });
      dir = a + rng.range(-0.75, 0.75);
      x += Math.cos(dir) * (len / n);
      z += Math.sin(dir) * (len / n);
      if (depth > 0 && i > 0 && i < n && rng.chance(depth / n)) path([x, z], a + rng.sign() * rng.range(0.5, 1.1), len * (1 - t) * rng.range(0.35, 0.65), w * (1 - t) * 0.7, 0);
    }
    const side = (i: number, s: number, k: number, y: number): V3 => {
      const q = pts[i]!;
      const r = pts[Math.min(n, i + 1)]!;
      const b = pts[Math.max(0, i - 1)]!;
      const l = Math.hypot(r.x - b.x, r.z - b.z) || 1;
      return [q.x - ((r.z - b.z) / l) * q.w * s * k, y, q.z + ((r.x - b.x) / l) * q.w * s * k];
    };
    m.group('shade', () => {
      for (let i = 0; i < n; i++) m.quad(side(i, 1, 0.5, 0.014), side(i + 1, 1, 0.5, 0.014), side(i + 1, -1, 0.5, 0.014), side(i, -1, 0.5, 0.014));
    }, { solid: false });
    m.group('core', () => {
      for (const s of [1, -1]) {
        for (let i = 0; i < n; i++) {
          const k = 0.75 + 0.5 * (((i * 7 + 3) % 5) / 5);
          const [q0, q1, q2, q3] = [side(i, s, k, 0.008), side(i + 1, s, k, 0.008), side(i + 1, s, 0.5, 0.014), side(i, s, 0.5, 0.014)];
          if (s > 0) m.quad(q0, q1, q2, q3);
          else m.quad(q3, q2, q1, q0);
        }
      }
    }, { solid: false });
  };
  path([-p.length / 2, 0], 0, p.length, p.width, p.branches);
}

// ── 塌陷邊 ──────────────────────────────────────────────

export type CollapseParams = { length: number; /** 樓板厚度與伸出去的深度。 */ thick: number; reach: number };

/** 坑洞的邊緣：樓板沿 x 斷開（z > 0 是洞），斷面、鋼筋與掛著的碎塊往下垂。 */
function buildCollapse(m: RuinMesh, p: CollapseParams, c: RuinContext): void {
  const { rng } = c;
  const L = p.length;
  const n = Math.max(6, Math.round(L / 0.7));
  const line: V3[] = [];
  for (let i = 0; i < n; i++) line.push([(i / n) * L, 0, 0]);
  for (let i = 0; i < n; i++) line.push([L - (i / n) * L, 0, 3]);
  const f = fracture(line, c.seed, 0.6, 1);
  const z = (i: number): number => p.reach * clamp(0.35 - f.edge[Math.min(i, n - 1)]! / 0.75, 0.15, 1);
  const x = (i: number): number => -L / 2 + (L * i) / n;
  const low = Array.from({ length: n + 1 }, () => rng.range(0.55, 1.1));
  const back = Array.from({ length: n + 1 }, () => rng.range(0.1, 0.45));
  m.group('stone', () => {
    for (let i = 0; i < n; i++) m.quad([x(i), 0.015, -0.3], [x(i), 0.015, z(i)], [x(i + 1), 0.015, z(i + 1)], [x(i + 1), 0.015, -0.3], { edge: [5, 0, 0, 5] });
  }, { solid: false });
  m.group('core', () => {
    for (let i = 0; i < n; i++) {
      const j = i + 1;
      const mid = (k: number): V3 => [x(k), -p.thick * low[k]! * 0.45, z(k) + 0.07 * (k % 2 ? 1 : -1)];
      const bot = (k: number): V3 => [x(k), -p.thick * low[k]!, Math.max(-0.25, z(k) - back[k]! * p.reach)];
      m.quad(mid(i), mid(j), [x(j), 0.015, z(j)], [x(i), 0.015, z(i)], { edge: [2, 2, 0, 0] });
      m.quad(bot(i), bot(j), mid(j), mid(i));
      m.quad([x(i), -p.thick * 0.9, -0.3], [x(j), -p.thick * 0.9, -0.3], bot(j), bot(i));
    }
  }, { solid: false, crease: 20 });
  for (let i = 1; i < n; i += 2) rebar(m, [x(i), -p.thick * 0.4, z(i) - 0.15], [rng.range(-0.3, 0.3), 0.05, 1], rng.range(0.5, 1.3), 0.03, [rng.range(-0.4, 0.4), -1, 0]);
  const chunks = Math.round(L / 2.4);
  for (let i = 0; i < chunks; i++) {
    const s = rng.range(0.16, 0.4);
    rock(m, i % 2 ? 'core' : 'stone', [rng.range(-0.45, 0.45) * L, -p.thick * rng.range(1.1, 2.1), p.reach * rng.range(0.2, 0.7)], [s, s * 0.6, s], rng);
  }
}

// ── 碎石堆 ──────────────────────────────────────────────

export type RubbleParams = { radius: number; /** 最高多少（可走的地方 ≤ 0.15）。 */ height: number; count: number };

function buildRubble(m: RuinMesh, p: RubbleParams, c: RuinContext): void {
  const { rng } = c;
  const n = Math.max(4, Math.round(p.count * Math.min(2, c.density)));
  for (let i = 0; i < n; i++) {
    // 中間大塊、外圍小塊；石板樣的扁石為主。
    const t = Math.sqrt((i + 0.5) / n);
    const a = i * 2.4 + rng.range(-0.4, 0.4);
    const r = p.radius * t * rng.range(0.75, 1.05);
    const top = p.height * (1 - t * 0.75) * rng.range(0.7, 1);
    const s = lerp(Math.max(top * 1.3, p.radius * 0.2), p.radius * 0.05, t ** 0.7) * rng.range(0.7, 1.15);
    rock(m, i % 3 === 0 ? 'core' : 'stone', [Math.cos(a) * r, 0, Math.sin(a) * r], [s, Math.max(0.02, Math.min(top, s * 1.5)) / 2, s * rng.range(0.6, 0.95)], rng);
  }
  if (p.height > 0.8) {
    for (let i = 0; i < 5; i++) rebar(m, [rng.range(-0.4, 0.4) * p.radius, 0.1, rng.range(-0.4, 0.4) * p.radius], [rng.range(-0.6, 0.6), 1, rng.range(-0.6, 0.6)], p.height * rng.range(0.7, 1.15), 0.04, [rng.range(-1, 1), -0.4, rng.range(-1, 1)]);
    m.solid([-p.radius * 0.5, 0, -p.radius * 0.5], [p.radius * 0.5, p.height * 0.6, p.radius * 0.5]);
  }
}

export const GROUND = [
  defineRuin<DiscParams>({
    kind: 'disc',
    label: '鑲嵌圓盤',
    group: 'ground',
    limit: () => 800,
    defaults: { radius: 5, damage: 0, live: false },
    ranges: { radius: [1.5, 16, 0.25], damage: [0, 0.6, 0.05] },
    variants: [{ label: '鑲嵌圓盤', params: {} }, { label: '圓盤・破損', params: { damage: 0.45 } }, { label: '圓盤・還有電', params: { live: true, damage: 0.15 } }],
    bounds: (p) => ({ min: [-p.radius * 1.05, 0, -p.radius * 1.05], max: [p.radius * 1.05, 0.15, p.radius * 1.05] }),
    build: buildDisc,
  }),
  defineRuin<CrackParams>({
    kind: 'crack',
    label: '裂縫',
    group: 'ground',
    limit: () => 800,
    defaults: { length: 7, width: 0.16, branches: 3 },
    ranges: { length: [2, 24, 0.5], width: [0.04, 0.5, 0.02], branches: [0, 8, 1] },
    variants: [{ label: '裂縫', params: {} }],
    bounds: (p) => ({ min: [-p.length * 0.6, 0, -p.length * 0.55], max: [p.length * 0.75, 0.03, p.length * 0.55] }),
    build: buildCrack,
  }),
  defineRuin<CollapseParams>({
    kind: 'collapse',
    label: '塌陷邊',
    group: 'ground',
    limit: (p) => Math.max(1, p.length / 12) * 800,
    defaults: { length: 8, thick: 1, reach: 1.4 },
    ranges: { length: [3, 30, 0.5], thick: [0.4, 3, 0.1], reach: [0.5, 4, 0.1] },
    variants: [{ label: '塌陷邊', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.6, -p.thick * 2.2 - 0.6, -0.35], max: [p.length / 2 + 0.6, 0.12, p.reach * 1.1 + 1.4] }),
    build: buildCollapse,
  }),
  defineRuin<RubbleParams>({
    kind: 'rubble',
    label: '碎石堆',
    group: 'ground',
    limit: () => 800,
    defaults: { radius: 1.4, height: 0.15, count: 18 },
    ranges: { radius: [0.4, 10, 0.1], height: [0.05, 5, 0.05], count: [4, 32, 1] },
    variants: [{ label: '碎石（可走，≤ 0.15 m）', params: {} }, { label: '碎石堆（可走範圍以外）', params: { radius: 3, height: 1.8, count: 30 } }],
    bounds: (p) => ({ min: [-p.radius * 1.5 - 0.3, 0, -p.radius * 1.5 - 0.3], max: [p.radius * 1.5 + 0.3, p.height > 0.8 ? p.height * 1.35 : p.height * 1.02, p.radius * 1.5 + 0.3] }),
    build: buildRubble,
  }),
];

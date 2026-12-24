// 牆頂（M7-04）：斷牆冠、城垛殘塊、外露樓板、懸臂鋼筋。放在牆頂（y = 0 接牆頂面），只往上長，不改牆的碰撞。
// 沿 x 軸，厚度在 z 方向；一段接一段時把 end 高度設成 0 或相同就接得起來。
import { fracture } from '@/world/ruins/fracture';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { block, boxOf, clamp, lerp, plainBox, frame, type RuinMesh, type V3 } from '@/world/ruins/mesh';
import { bandPanel, catenary, rebar, rod } from '@/world/ruins/profiles';
import { tube } from '@/world/ruins/mesh';

export type CrownParams = {
  type: string;
  length: number;
  /** 最高處（m）與厚度。 */
  height: number;
  depth: number;
  /** 破碎度（0 = 幾乎完整、1 = 只剩幾塊）。 */
  ruin: number;
  /** 晶格層：鋼柱、裝甲板與鋼筋。 */
  lattice: boolean;
};

/** 斷牆的輪廓：一層一層的砌石，破口呈階梯狀。回傳 [u, 高度] 的折線（u 遞增；同一個 u 可以有兩點）。 */
export function brokenProfile(length: number, height: number, ruin: number, seed: number, course: number): [number, number][] {
  // 用斷口函式的折線當破損的深度，保持整套構件的破碎節奏一致。
  const n = Math.max(6, Math.round(length / 0.9));
  const line: V3[] = [];
  for (let i = 0; i < n; i++) line.push([(i / n) * length, 0, 0]);
  for (let i = 0; i < n; i++) line.push([length - (i / n) * length, 0, 2]);
  const f = fracture(line, seed, 0.6, Math.max(1, length / 16));
  const amp = 0.6 * Math.max(1, length / 16);
  const out: [number, number][] = [];
  let prev = -1;
  for (let i = 0; i < n; i++) {
    const u0 = -length / 2 + (i / n) * length;
    const u1 = u0 + length / n;
    // 大起伏：兩個波，讓牆冠有主峰與缺口。
    const w = (u0 / length + 0.5) * Math.PI * 2;
    const big = 0.5 + 0.32 * Math.sin(w + seed * 1.7) + 0.24 * Math.sin(w * 2.3 + seed * 0.9);
    const cut = clamp(-f.edge[i]! / amp, 0, 1);
    const h = height * clamp(1.05 - ruin * (0.35 + cut * 0.55 + (1 - big) * 0.75), 0.06, 1);
    const q = Math.max(1, Math.round(h / course)) * course;
    if (q !== prev && prev >= 0) out.push([u0, prev]);
    if (q !== prev) out.push([u0, q]);
    prev = q;
    if (i === n - 1) out.push([u1, q]);
  }
  return out;
}

function buildCrown(m: RuinMesh, p: CrownParams, c: RuinContext): void {
  const { rng } = c;
  const d = p.depth / 2;
  const L = p.length;
  const course = clamp(p.height / 6, 0.45, 0.9);
  if (p.type === 'merlon') {
    // 城垛：間隔的方墩，有的只剩半截。
    const pitch = 2.6;
    const n = Math.max(2, Math.round(L / pitch));
    boxOf(m, 'stone', [-L / 2, 0, -d], [L / 2, course * 0.8, d], { bevel: 0.05, skip: ['-y'] });
    for (let i = 0; i < n; i++) {
      const u = -L / 2 + (L * (i + 0.5)) / n;
      const w = (L / n) * 0.29;
      const lost = rng.float() < p.ruin * 0.75;
      const h = lost ? p.height * rng.range(0.15, 0.5) : p.height * rng.range(0.92, 1);
      if (lost) broken(m, u - w, u + w, course * 0.8, h, d * 0.92, c.seed + i * 13);
      else {
        boxOf(m, 'stone', [u - w, course * 0.8, -d * 0.92], [u + w, h * 0.86, d * 0.92], { bevel: 0.06, skip: ['-y'], jitter: 0.02, rng });
        block(m, 'stone', [w * 1.14, h * 0.07, d * 1.06], (x, y, z) => [u + x, h * 0.93 + y, z], { bevel: 0.05 });
      }
    }
    if (p.lattice) for (let i = 0; i < Math.round(L / 5); i++) post(m, rng.range(-0.45, 0.45) * L, d, p.height, rng.range(-6, 6));
    return;
  }
  if (p.type === 'slab') {
    // 外露樓板：兩到三層錯開的樓板從斷牆後面伸出來，邊緣是鋼筋。
    const floors = p.height > 5 ? 2 : 1;
    wall(m, p, c, course, 0.55);
    for (let k = 1; k <= floors; k++) {
      const y = (p.height * k) / (floors + 0.6);
      const u0 = -L / 2 + rng.range(0.02, 0.25) * L;
      const u1 = L / 2 - rng.range(0.05, 0.35) * L;
      const reach = p.depth * rng.range(0.9, 1.6);
      slab(m, u0, u1, y, -d * 0.6, d + reach, c, k);
    }
    return;
  }
  if (p.type === 'rebar') {
    // 懸臂鋼筋：幾塊殘石與成束的鋼筋。
    const n = Math.max(3, Math.round(L / 1.6));
    for (let i = 0; i < n; i++) {
      const u = -L / 2 + (L * (i + rng.range(0.2, 0.8))) / n;
      const h = p.height * rng.range(0.3, 1);
      const lean = rng.range(-0.3, 0.3);
      rebar(m, [u, -0.1, rng.range(-0.5, 0.5) * d], [lean, 1, rng.range(-0.2, 0.2)], h, 0.045, [rng.range(-1, 1), rng.range(-0.8, 0.1), rng.range(-1, 1)]);
      if (i % 3 === 0) broken(m, u - 0.6, u + 0.6, 0, p.height * rng.range(0.12, 0.35), d * 0.9, c.seed + i * 7);
    }
    return;
  }
  wall(m, p, c, course, 1);
  if (p.lattice) {
    const n = Math.max(1, Math.round(L / 6));
    for (let i = 0; i < n; i++) {
      const u = -L / 2 + (L * (i + rng.range(0.25, 0.75))) / n;
      post(m, u, d, p.height * rng.range(0.7, 1.15), rng.range(-4, 4));
      const s = i % 2 ? 1 : -1;
      const y = p.height * 0.18;
      block(m, 'plate', [1.1, p.height * 0.16, 0.05], (x, yy, z) => [u + 1.2 + x, y + p.height * 0.16 + yy * (1 - 0.25 * (x / 1.1)), s * (d + 0.08) + z], { bevel: 0.025 });
    }
    for (let i = 0; i < Math.round(L / 3); i++) rebar(m, [rng.range(-0.48, 0.48) * L, p.height * 0.25, 0], [rng.range(-0.5, 0.5), 1, rng.range(-0.3, 0.3)], p.height * rng.range(0.4, 0.7), 0.04, [rng.range(-1, 1), rng.range(-0.8, 0), rng.range(-1, 1)]);
  }
}

/** 主牆：階梯狀斷面，頂面是較淺的斷口石色。 */
function wall(m: RuinMesh, p: CrownParams, c: RuinContext, course: number, k: number): void {
  const prof = brokenProfile(p.length, p.height * k, p.ruin, c.seed, course);
  extrudeProfile(m, prof, p.depth / 2, c, course);
  // 牆冠內外兩面的晶紋帶：貼在最低的完整層。
  const low = Math.min(...prof.map(([, h]) => h));
  const bh = clamp(low * 0.8, 0, 0.9);
  if (bh >= 0.4) for (const z of [-1, 1]) bandPanel(m, { o: [0, low * 0.5, z * (p.depth / 2 + 0.02)], x: [z, 0, 0], y: [0, 1, 0], z: [0, 0, z] }, Math.floor(p.length / bh) * bh, bh, (c.seed + (z > 0 ? 1 : 3)) % 6);
  // 一段一段登記遮蔽。
  const parts = Math.max(1, Math.round(p.length / 4));
  for (let i = 0; i < parts; i++) {
    const u0 = -p.length / 2 + (p.length * i) / parts;
    const u1 = u0 + p.length / parts;
    const hs = prof.filter(([u]) => u >= u0 && u <= u1).map(([, h]) => h);
    if (hs.length > 0) m.solid([u0, 0, -p.depth / 2], [u1, hs.reduce((a, b) => a + b, 0) / hs.length, p.depth / 2]);
  }
}

/** 斷牆的一塊（兩端垂直、頂面破碎）。 */
function broken(m: RuinMesh, u0: number, u1: number, y0: number, h: number, d: number, seed: number): void {
  const w = u1 - u0;
  const ring: V3[] = [];
  const nx = 4;
  for (let i = 0; i < nx; i++) ring.push([u0 + (w * i) / nx, y0 + h, d]);
  ring.push([u1, y0 + h, d], [u1, y0 + h, 0]);
  for (let i = 0; i < nx; i++) ring.push([u1 - (w * i) / nx, y0 + h, -d]);
  ring.push([u0, y0 + h, -d], [u0, y0 + h, 0]);
  const f = fracture(ring, seed, Math.min(0.6, h * 0.5), 1);
  const top = ring.map((q, i): V3 => [q[0], q[1] + f.edge[i]!, q[2]]);
  m.group('stone', () => {
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const a = ring[i]!;
      const b = ring[j]!;
      m.quad([a[0], y0, a[2]], [b[0], y0, b[2]], top[j]!, top[i]!, { edge: [3, 3, 0, 0] });
    }
  }, { crease: 30 });
  m.group('core', () => {
    const cx: V3 = [(u0 + u1) / 2, y0 + h + f.center, 0];
    for (let i = 0; i < top.length; i++) m.tri(cx, top[i]!, top[(i + 1) % top.length]!, { edge: [3, 0, 0] });
  }, { crease: 20, solid: false });
}

/** 沿 x 的折線輪廓擠出成牆：正反面、兩端與頂面（頂面用斷面石色，中線略低）。 */
export function extrudeProfile(m: RuinMesh, prof: readonly (readonly [number, number])[], d: number, c: RuinContext, course: number): void {
  const { rng } = c;
  const j = course * 0.16;
  // 正反兩面的輪廓各自微調，邊緣不會是一條直線。
  const front = prof.map(([u, h], i): V3 => [u + (i > 0 && i < prof.length - 1 ? rng.range(-j, j) : 0), Math.max(0.05, h + rng.range(-j, j)), d]);
  const back = prof.map(([u, h], i): V3 => [u + (i > 0 && i < prof.length - 1 ? rng.range(-j, j) : 0), Math.max(0.05, h + rng.range(-j * 2, 0)), -d]);
  for (const side of [front, back]) for (let i = 1; i < side.length; i++) if (side[i]![0] <= side[i - 1]![0] + 0.02) side[i] = [side[i - 1]![0] + 0.02, side[i]![1], side[i]![2]];
  const z = (v: V3): V3 => [v[0], 0, v[2]];
  m.group('stone', () => {
    for (let i = 0; i + 1 < prof.length; i++) {
      m.quad(z(front[i]!), z(front[i + 1]!), front[i + 1]!, front[i]!, { edge: [3, 3, 0, 0] });
      m.quad(z(back[i + 1]!), z(back[i]!), back[i]!, back[i + 1]!, { edge: [3, 3, 0, 0] });
    }
    const [f0, b0] = [front[0]!, back[0]!];
    m.quad(z(b0), z(f0), f0, b0);
    const [f1, b1] = [front[front.length - 1]!, back[back.length - 1]!];
    m.quad(z(f1), z(b1), b1, f1);
  }, { solid: false, crease: 20 });
  m.group('core', () => {
    for (let i = 0; i + 1 < prof.length; i++) {
      const mid = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, Math.max(0.04, (a[1] + b[1]) / 2 - course * 0.12), 0];
      const ma = mid(front[i]!, back[i]!);
      const mb = mid(front[i + 1]!, back[i + 1]!);
      m.quad(front[i]!, front[i + 1]!, mb, ma, { edge: [0, 0, 2, 2] });
      m.quad(ma, mb, back[i + 1]!, back[i]!, { edge: [2, 2, 0, 0] });
    }
  }, { solid: false, crease: 20 });
}

/** 夾在牆外側的鋼柱（頂端撕裂、微傾）。 */
function post(m: RuinMesh, u: number, d: number, h: number, tilt: number): void {
  for (const z of [-1, 1]) {
    const f = frame([u, 0, z * (d + 0.02)], 0, 0, tilt);
    plainBox(m, 'steel', [-0.16, 0, -0.05], [0.16, h, 0.05], f, ['-y']);
    plainBox(m, 'steel', [-0.04, 0, z > 0 ? 0.05 : -0.2], [0.04, h * 0.92, z > 0 ? 0.2 : -0.05], f, ['-y']);
  }
  boxOf(m, 'brass', [u - 0.24, h * 0.34, -d - 0.14], [u + 0.24, h * 0.34 + 0.16, d + 0.14], { bevel: 0 });
}

/** 外露的樓板：外緣不規則，鋼筋伸出，下面掛著斷管。 */
function slab(m: RuinMesh, u0: number, u1: number, y: number, z0: number, z1: number, c: RuinContext, k: number): void {
  const n = Math.max(3, Math.round((u1 - u0) / 1.4));
  const th = 0.32;
  const edge: number[] = [];
  for (let i = 0; i <= n; i++) edge.push(lerp(z1, z0, c.rng.range(0, 0.45)));
  m.group('stone', () => {
    for (let i = 0; i < n; i++) {
      const a = u0 + ((u1 - u0) * i) / n;
      const b = u0 + ((u1 - u0) * (i + 1)) / n;
      m.quad([a, y, z0], [a, y, edge[i]!], [b, y, edge[i + 1]!], [b, y, z0]);
      m.quad([a, y - th, edge[i]!], [a, y - th, z0], [b, y - th, z0], [b, y - th, edge[i + 1]!]);
    }
    m.quad([u0, y - th, z0], [u0, y - th, edge[0]!], [u0, y, edge[0]!], [u0, y, z0]);
    m.quad([u1, y - th, edge[n]!], [u1, y - th, z0], [u1, y, z0], [u1, y, edge[n]!]);
  }, { solid: false, crease: 20 });
  m.group('core', () => {
    for (let i = 0; i < n; i++) {
      const a = u0 + ((u1 - u0) * i) / n;
      const b = u0 + ((u1 - u0) * (i + 1)) / n;
      m.quad([a, y - th, edge[i]!], [b, y - th, edge[i + 1]!], [b, y, edge[i + 1]!], [a, y, edge[i]!]);
    }
  }, { solid: false, crease: 20 });
  for (let i = 0; i <= n; i += 1) rebar(m, [u0 + ((u1 - u0) * (i + 0.3)) / (n + 0.6), y - th / 2, edge[i]! - 0.2], [c.rng.range(-0.2, 0.2), 0, 1], c.rng.range(0.6, 1.3), 0.03, [c.rng.range(-0.5, 0.5), -1, 0]);
  plainBox(m, 'steel', [u0 + 0.4, y - th - 0.28, z0], [u0 + 0.62, y - th, edge[0]! - 0.3]);
  plainBox(m, 'steel', [u1 - 0.62, y - th - 0.28, z0], [u1 - 0.4, y - th, edge[n]! - 0.3]);
  if (k === 1) {
    rod(m, 'brass', [u0 + 0.2, y - th - 0.4, (z0 + z1) / 2 - 0.3], [u1 - 0.9, y - th - 0.4, (z0 + z1) / 2 - 0.3], 0.09);
    tube(m, 'steel', catenary([u0 + 0.8, y - th, edge[0]! - 0.5], [u1 - 0.8, y - th, edge[n]! - 0.5], 0.9, 6), 0.035, 4, { crease: 80 });
  }
  m.solid([u0, y - th, z0], [u1, y, z1 - (z1 - z0) * 0.25]);
}

export const CROWNS = [
  defineRuin<CrownParams>({
    kind: 'crown',
    label: '牆頂',
    group: 'crown',
    limit: (p) => Math.max(1, p.length / 10) * 600,
    defaults: { type: 'wall', length: 12, height: 3.5, depth: 1, ruin: 0.6, lattice: true },
    options: { type: ['wall', 'merlon', 'slab', 'rebar'] },
    ranges: { length: [3, 40, 0.5], height: [1, 14, 0.25], depth: [0.4, 3, 0.1], ruin: [0, 1, 0.05] },
    variants: [
      { label: '斷牆冠', params: {} },
      { label: '斷牆冠・重損', params: { ruin: 0.95, height: 5 } },
      { label: '城垛殘塊', params: { type: 'merlon', height: 2.6 } },
      { label: '外露樓板', params: { type: 'slab', height: 6 } },
      { label: '懸臂鋼筋', params: { type: 'rebar', height: 3 } },
    ],
    bounds: (p) => {
      const z = p.depth / 2 + (p.type === 'slab' ? p.depth * 1.6 + 1.4 : 1 + p.height * 0.35);
      return { min: [-p.length / 2 - 1.2, -0.12, -z], max: [p.length / 2 + 1.2, p.height * 1.35 + 0.5, z] };
    },
    build: buildCrown,
  }),
];

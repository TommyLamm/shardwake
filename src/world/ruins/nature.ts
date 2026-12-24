// 自然層（M7-04）：樹根、垂藤、草叢、積雪、冰柱、熔渣流痕——時間留下的東西，長在或堆在石頭上。
// 每區一套：天空之城＝枯藤與草叢、冷卻核心＝積雪與冰柱、熔爐＝熔渣流痕、穹頂花園＝樹根、藤與花。顏色由主題的材質槽決定。
// 數量隨 decorDensity 增減（上限 ×2）；貼地的都 ≤ 0.15 m，草叢除外（看得出來是草，不會被當成掩體）。
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { TAU, clamp, lerp, loft, mad, norm, rock, tube, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';

const many = (n: number, c: RuinContext): number => Math.max(1, Math.round(n * Math.min(2, c.density) * (c.detail === 0 ? 0.5 : 1)));

/** 一片葉子（菱形、中間折起）。 */
function leaf(m: RuinMesh, at: V3, dir: V3, side: V3, length: number, width: number): void {
  const mid = mad(at, dir, length * 0.45);
  const tip = mad(at, dir, length);
  const up = norm([dir[1] * side[2] - dir[2] * side[1], dir[2] * side[0] - dir[0] * side[2], dir[0] * side[1] - dir[1] * side[0]]);
  const l = mad(mad(mid, side, -width / 2), up, width * 0.18);
  const r = mad(mad(mid, side, width / 2), up, width * 0.18);
  m.tri(at, r, tip);
  m.tri(at, tip, l);
  m.tri(at, tip, r);
  m.tri(at, l, tip);
}

// ── 樹根 ────────────────────────────────────────────────

export type RootsParams = { spread: number; height: number; count: number };

/** 沿牆（z = 0）往下爬、在地上散開的根：從牆頂 y = height 到地面。 */
function buildRoots(m: RuinMesh, p: RootsParams, c: RuinContext): void {
  const { rng } = c;
  const n = many(p.count, c);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n - 0.5;
    const r = 0.13 * (1 - Math.abs(u) * 0.9) * rng.range(0.7, 1.25);
    const x0 = u * p.spread * 0.35;
    const x1 = u * p.spread * rng.range(0.8, 1.2);
    const run = rng.range(0.4, 1.5);
    const pts: V3[] = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      pts.push([lerp(x0, x1, t) + 0.16 * Math.sin(t * 7 + i * 2.1), lerp(p.height, 0.05, t), 0.03 + r * 0.6 + 0.03 * Math.sin(t * 9 + i)]);
    }
    pts.push([x1 + u * run * 1.2, r * 0.15, run * 0.55], [x1 + u * run * 2.4 + rng.range(-0.2, 0.2), 0, run]);
    tube(m, 'bark', pts, (t) => Math.max(0.012, r * (1 - 0.75 * t)), 5, { crease: 80 });
  }
}

// ── 垂藤 ────────────────────────────────────────────────

export type VineParams = { width: number; length: number; count: number; bloom: number };

/** 從牆頂（y = 0、z = 0 是牆面）垂下的藤。 */
function buildVine(m: RuinMesh, p: VineParams, c: RuinContext): void {
  const { rng } = c;
  const n = many(p.count, c);
  const dry = c.biome !== 'domeGarden';
  const leaves: { at: V3; dir: V3; side: V3; l: number; slot: RuinSlot }[] = [];
  for (let i = 0; i < n; i++) {
    const x = ((i + rng.range(0.2, 0.8)) / n - 0.5) * p.width;
    const L = p.length * rng.range(0.35, 1) * (0.65 + 0.35 * Math.cos((x / p.width) * Math.PI));
    const pts: V3[] = [[x, 0.05, -0.12], [x, 0.04, 0.05]];
    const ph = rng.range(0, 6);
    for (let k = 1; k <= 4; k++) pts.push([x + 0.09 * Math.sin(k * 1.7 + ph), (-L * k) / 4, 0.05 + 0.03 * Math.sin(k * 2.1 + ph)]);
    tube(m, 'bark', pts, (t) => 0.018 * (1 - 0.6 * t), 3, { crease: 80 });
    const k = Math.round(clamp(L * (dry ? 3 : 5), 3, dry ? 9 : 15));
    for (let q = 0; q < k; q++) {
      const t = (q + 0.6) / k;
      const a = rng.range(-1.2, 1.2);
      const o: V3 = [x + 0.09 * Math.sin(t * 6.8 + ph), -L * t, 0.06];
      const dir = norm([Math.sin(a), -0.75, 0.42]);
      leaves.push({ at: o, dir, side: norm([Math.cos(a), 0, -0.2]), l: rng.range(0.24, 0.44) * (dry ? 0.75 : 1), slot: rng.float() < p.bloom ? 'bloom' : q % 3 === 0 ? 'leafLight' : 'leaf' });
    }
  }
  for (const slot of ['leaf', 'leafLight', 'bloom'] as const) {
    const list = leaves.filter((l) => l.slot === slot);
    if (list.length > 0) m.group(slot, () => list.forEach((l) => leaf(m, l.at, l.dir, l.side, l.l, l.l * 0.62)), { solid: false, crease: 10 });
  }
}

// ── 草叢 ────────────────────────────────────────────────

export type GrassParams = { radius: number; height: number; count: number };

function buildGrass(m: RuinMesh, p: GrassParams, c: RuinContext): void {
  const { rng } = c;
  const n = many(p.count, c);
  const tufts = 5;
  const centers = Array.from({ length: tufts }, (_, i): readonly [number, number] => [Math.cos(i * 2.4) * p.radius * Math.sqrt(i / tufts), Math.sin(i * 2.4) * p.radius * Math.sqrt(i / tufts)]);
  for (const slot of ['leaf', 'leafLight'] as const) {
    m.group(slot, () => {
      for (let i = slot === 'leaf' ? 0 : 1; i < n; i += 2) {
        const [cx, cz] = centers[i % tufts]!;
        const a = rng.range(0, TAU);
        const h = p.height * rng.range(0.5, 1) * (1 - 0.12 * (i % tufts));
        const lean = rng.range(0.12, 0.55) * h;
        const w = rng.range(0.018, 0.034);
        const o: V3 = [cx + Math.cos(a) * 0.05, -0.02, cz + Math.sin(a) * 0.05];
        const side: V3 = [-Math.sin(a) * w, 0, Math.cos(a) * w];
        const mid: V3 = [o[0] + Math.cos(a) * lean * 0.35, h * 0.6, o[2] + Math.sin(a) * lean * 0.35];
        const tip: V3 = [o[0] + Math.cos(a) * lean, h * (1 - (lean / h) * 0.25), o[2] + Math.sin(a) * lean];
        const [p0, p1] = [mad(o, side, 1), mad(o, side, -1)];
        const [q0, q1] = [mad(mid, side, 0.8), mad(mid, side, -0.8)];
        m.quad(p0, p1, q1, q0);
        m.tri(q0, q1, tip);
        m.quad(p1, p0, q0, q1);
        m.tri(q1, q0, tip);
      }
    }, { solid: false, crease: 80 });
  }
}

// ── 積雪 ────────────────────────────────────────────────

export type SnowParams = { length: number; depth: number; height: number; edge: string };

/** ledge = 蓋在牆頂或線腳上的雪（往前垂出一點）；drift = 牆腳的雪堆（z = 0 是牆）。 */
function buildSnow(m: RuinMesh, p: SnowParams, c: RuinContext): void {
  const { rng } = c;
  const n = clamp(Math.round(p.length / 0.45), 4, c.detail === 0 ? 8 : 26);
  const ph = rng.range(0, 6);
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = (u - 0.5) * p.length;
    const end = Math.sin(Math.PI * clamp(u, 0.015, 0.985)) ** 0.45;
    const w = (0.72 + 0.2 * Math.sin(u * 9 + ph) + 0.1 * Math.sin(u * 23 + ph * 2)) * end;
    const h = p.height * w;
    const d = p.depth * (0.75 + 0.25 * w) * end;
    if (p.edge === 'drift') rings.push([[x, 0, 0], [x, h, 0.01], [x, h * 0.72, d * 0.28], [x, h * 0.3, d * 0.62], [x, 0.005, d]]);
    else {
      const lip = 0.05 + 0.09 * Math.max(0, Math.sin(u * 17 + ph)) * end;
      const z = d / 2;
      rings.push([[x, 0, -z], [x, h * 0.8, -z * 0.8], [x, h, 0], [x, h * 0.8, z * 0.85], [x, h * 0.2, z + 0.04], [x, -lip, z + 0.03], [x, 0, z - 0.03]]);
    }
  }
  loft(m, 'snow', rings, { crease: 100 });
}

// ── 冰柱 ────────────────────────────────────────────────

export type IciclesParams = { length: number; drop: number; count: number };

/** 沿 x 掛在邊緣下方（y = 0 是掛的那條邊）。 */
function buildIcicles(m: RuinMesh, p: IciclesParams, c: RuinContext): void {
  const { rng } = c;
  const n = many(p.count, c);
  for (let i = 0; i < n; i++) {
    const x = ((i + rng.range(0.15, 0.85)) / n - 0.5) * p.length;
    const L = p.drop * rng.range(0.25, 1) * (i % 3 === 0 ? 1 : 0.6);
    const r = clamp(L * 0.055, 0.018, 0.12);
    const z = rng.range(-0.05, 0.05);
    tube(m, 'ice', [[x, 0.03, z], [x + r * 0.2, -L * 0.3, z], [x, -L * 0.68, z + r * 0.2], [x + r * 0.15, -L, z]], (t) => r * (1 - 0.94 * t ** 0.8), 5, { crease: 70 });
  }
  // 根部相連的冰帶。
  const rings: V3[][] = [];
  const k = 10;
  for (let i = 0; i <= k; i++) {
    const x = (i / k - 0.5) * p.length;
    const h = 0.06 + 0.07 * Math.abs(Math.sin(i * 1.9 + c.seed));
    rings.push([[x, 0.03, -0.07], [x, 0.03, 0.08], [x, -h, 0.05], [x, -h, -0.04]]);
  }
  loft(m, 'ice', rings, { crease: 70 });
}

// ── 熔渣流痕 ────────────────────────────────────────────

export type SlagParams = { length: number; width: number; drop: number; live: boolean };

/** 從牆上（y = drop、z = 0）流下、在地上攤開的熔渣；live = 中間還紅著。 */
function buildSlag(m: RuinMesh, p: SlagParams, c: RuinContext): void {
  const { rng } = c;
  const n = c.detail === 0 ? 6 : 12;
  const ph = rng.range(0, 6);
  const path = (t: number): { p: V3; up: V3; w: number } => {
    const k = clamp(p.drop / (p.drop + p.length), 0, 0.9);
    const w = p.width * (0.32 + 0.1 * Math.sin(t * 9 + ph) + (t > k ? 0.42 * Math.sin(((t - k) / (1 - k)) * Math.PI * 0.82) : 0));
    const x = 0.18 * p.width * Math.sin(t * 4 + ph);
    if (t < k) return { p: [x, p.drop * (1 - t / k), 0.005], up: [0, 0, 1], w };
    return { p: [x, 0.005, ((t - k) / (1 - k)) * p.length], up: [0, 1, 0], w };
  };
  const h = 0.11;
  const rings: V3[][] = [];
  const core: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const { p: o, up, w } = path(t);
    const e = Math.sin(Math.PI * clamp(t, 0.03, 0.97)) ** 0.35;
    const a = 1 + rng.range(-0.15, 0.15);
    const b = 1 + rng.range(-0.15, 0.15);
    const at = (x: number, y: number): V3 => [o[0] + x * w * e, o[1] + up[1] * y * e, o[2] + up[2] * y * e];
    rings.push([at(b, 0), at(0.72 * b, h * 0.7), at(0.4, h * 0.95), at(0, h * 0.7), at(-0.4, h * 0.9), at(-0.72 * a, h * 0.75), at(-a, 0)]);
    core.push([at(-0.24, h * 0.86), at(0.24, h * 0.88)]);
  }
  loft(m, 'slag', rings, { open: true, solid: false, crease: 60 });
  if (p.live) {
    m.group('molten', () => {
      for (let i = 1; i + 1 < n; i++) m.quad(core[i]![1]!, core[i]![0]!, core[i + 1]![0]!, core[i + 1]![1]!);
    }, { solid: false });
  }
  for (let i = 0; i < many(8, c); i++) {
    const s = rng.range(0.05, 0.13);
    rock(m, 'slag', [rng.sign() * p.width * rng.range(0.5, 0.95), 0, rng.range(0.1, 1) * p.length], [s, s * 0.4, s * 0.8], rng);
  }
}

const L600 = (_p: unknown, d: number): number => (d === 2 ? 1200 : 600);

export const NATURE = [
  defineRuin<RootsParams>({
    kind: 'roots', label: '樹根', group: 'nature', limit: L600,
    defaults: { spread: 4, height: 4, count: 7 },
    ranges: { spread: [1, 16, 0.5], height: [0.5, 20, 0.5], count: [2, 8, 1] },
    variants: [{ label: '樹根', params: {} }],
    bounds: (p) => ({ min: [-p.spread * 0.62 - 2.2, -0.05, -0.12], max: [p.spread * 0.62 + 2.2, p.height + 0.2, 1.7] }),
    build: buildRoots,
  }),
  defineRuin<VineParams>({
    kind: 'vine', soft: true, sway: 0.03, label: '垂藤', group: 'nature', limit: L600,
    defaults: { width: 3, length: 3.5, count: 8, bloom: 0.08 },
    ranges: { width: [0.5, 16, 0.5], length: [0.5, 14, 0.5], count: [2, 9, 1], bloom: [0, 0.5, 0.02] },
    variants: [{ label: '垂藤', params: {} }, { label: '垂藤・開花', params: { bloom: 0.35 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.5, -p.length - 0.35, -0.16], max: [p.width / 2 + 0.5, 0.15, 0.34] }),
    build: buildVine,
  }),
  defineRuin<GrassParams>({
    kind: 'grass', soft: true, label: '草叢', group: 'nature', limit: L600,
    defaults: { radius: 0.9, height: 0.55, count: 80 },
    ranges: { radius: [0.2, 4, 0.1], height: [0.15, 1.5, 0.05], count: [10, 100, 5] },
    variants: [{ label: '草叢', params: {} }],
    bounds: (p) => ({ min: [-p.radius - p.height * 0.7, -0.05, -p.radius - p.height * 0.7], max: [p.radius + p.height * 0.7, p.height, p.radius + p.height * 0.7] }),
    build: buildGrass,
  }),
  defineRuin<SnowParams>({
    kind: 'snow', label: '積雪', group: 'nature', limit: L600,
    defaults: { length: 6, depth: 0.9, height: 0.28, edge: 'ledge' },
    options: { edge: ['ledge', 'drift'] },
    ranges: { length: [1, 30, 0.5], depth: [0.2, 4, 0.1], height: [0.05, 1.5, 0.05] },
    variants: [{ label: '積雪・牆頂', params: {} }, { label: '積雪・牆腳', params: { edge: 'drift', height: 0.8, depth: 1.6 } }],
    bounds: (p) => (p.edge === 'drift' ? { min: [-p.length / 2, 0, -0.02], max: [p.length / 2, p.height * 1.05, p.depth * 1.05] } : { min: [-p.length / 2, -0.16, -p.depth * 0.55], max: [p.length / 2, p.height * 1.05, p.depth * 0.55 + 0.06] }),
    build: buildSnow,
  }),
  defineRuin<IciclesParams>({
    kind: 'icicles', soft: true, label: '冰柱', group: 'nature', limit: L600,
    defaults: { length: 4, drop: 1.4, count: 12 },
    ranges: { length: [0.5, 20, 0.5], drop: [0.2, 8, 0.1], count: [3, 14, 1] },
    variants: [{ label: '冰柱', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.1, -p.drop, -0.2], max: [p.length / 2 + 0.1, 0.16, 0.2] }),
    build: buildIcicles,
  }),
  defineRuin<SlagParams>({
    kind: 'slag', label: '熔渣流痕', group: 'nature', limit: L600,
    defaults: { length: 3, width: 1.6, drop: 3, live: false },
    ranges: { length: [1, 14, 0.5], width: [0.4, 6, 0.1], drop: [0, 14, 0.5] },
    variants: [{ label: '熔渣流痕', params: {} }, { label: '熔渣・未冷', params: { live: true } }],
    bounds: (p) => ({ min: [-p.width * 1.3, 0, -0.02], max: [p.width * 1.3, p.drop + 0.12, p.length * 1.05 + 0.15] }),
    build: buildSlag,
  }),
];

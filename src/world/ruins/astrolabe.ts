// 星盤（M7-05）：持環者手上那一圈環斷下來的碎片，以及地面的大型星圖鑲嵌。
//   ringShard 斜插在水池中央的環：下半截包住原本的方柱碰撞（凸出 ≤ 0.35 m），3 m 以上才往外彎出去
//   starFloor 直徑 40 m 的地面星圖：深石底、黃銅線，厚 ≤ 0.03 m，中央讓給水池
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { TAU, clamp, lerp, loft, mad, rock, tube, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';
import { rebar } from '@/world/ruins/profiles';
import { arcBand } from '@/world/ruins/temple';

export type RingShardParams = {
  /** 環的外半徑（m）。 */
  radius: number;
  /** 環還剩幾度。 */
  arc: number;
  /** 包住的方柱：半寬、半高。 */
  post: number;
  half: number;
  /** 內側晶紋還有電。 */
  live: boolean;
};

function buildRingShard(m: RuinMesh, p: RingShardParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.radius;
  // 圓心在 −x 方向；a = 弧角（0 = 方柱中央），r = 半徑，z = 厚度方向。
  const at = (r: number, a: number, z: number): V3 => [-R + r * Math.cos(a), r * Math.sin(a), z];
  const w = 0.78;
  const shelf = (p.half + 0.04) / (R + p.post + 0.3);
  const neck = (p.half * 0.32) / R;
  const end = (p.arc * Math.PI) / 180;
  const start = -p.half / R;
  const [bandIn, bandOut] = [R - 2.5, R - 0.32];
  // 每個角度的內外半徑：下半截只剩包住方柱的寬度；方柱頂以上外側那一半斷掉，內側的環身繼續往上彎。
  const inner = (a: number): number => {
    const h = R * Math.sin(a);
    const low = R - (p.post + 0.3 - (h * h) / (2 * R));
    const t = clamp((a + neck) / (shelf * 0.75), 0, 1);
    return lerp(low, bandIn, t);
  };
  const outer = (a: number): number => (a < shelf ? R + p.post + 0.31 : bandOut);
  const angles: number[] = [];
  for (let i = 0; i <= 6; i++) angles.push(lerp(start, shelf - 0.001, i / 6));
  angles.push(shelf + 0.001);
  const n = c.detail === 0 ? 7 : 15;
  for (let i = 1; i <= n; i++) angles.push(lerp(shelf + 0.001, end, i / n));
  const ring = (a: number, k: number): V3[] => {
    const [r0, r1] = [inner(a), outer(a)];
    const cx = 0.16;
    // 邊緣崩角：只往內縮，不超出放置規則。
    const j = (): number => rng.range(-0.05, 0) * k;
    return [
      at(r1 + j(), a, -w + cx), at(r1 + j(), a, w - cx), at(r1 - cx, a, w), at(r0 + cx, a, w),
      at(r0 - j(), a, w - cx), at(r0 - j(), a, -w + cx), at(r0 + cx, a, -w), at(r1 - cx, a, -w),
    ];
  };
  const rings = angles.map((a, i) => ring(a, i === 0 ? 0 : 1));
  // 末端是斜的斷口：截面各點往前後錯開。
  const last = rings[rings.length - 1]!;
  const dir: V3 = [-Math.sin(end), Math.cos(end), 0];
  rings[rings.length - 1] = last.map((q, i) => mad(q, dir, [-0.5, -1.7, -0.3, -1.2, 0.5, -0.6, 1, -1][i]! * 0.9));
  loft(m, 'stone', rings, { crease: 30, capA: false, capB: false });
  const tipRing = rings[rings.length - 1]!;
  const mid = tipRing.reduce((s, q): V3 => [s[0] + q[0] / 8, s[1] + q[1] / 8, s[2] + q[2] / 8], [0, 0, 0] as V3);
  m.group('core', () => {
    const o = mad(mid, dir, -0.45);
    for (let i = 0; i < 8; i++) m.tri(o, tipRing[i]!, tipRing[(i + 1) % 8]!);
  }, { crease: 20, solid: false });
  // 方柱頂的斷面（外側那一半掉了）。
  const a1 = shelf + 0.0015;
  m.group('core', () => {
    const q = (r: number, z: number, d: number): V3 => at(r, a1 + d, z);
    const [r0, r1] = [bandOut - 0.1, R + p.post + 0.29];
    const e = 0.001;
    m.quad(q(r0, w, 0), q(r1, w, -0.004), q(r1, 0.1, 0), q(r0, 0.05, e));
    m.quad(q(r0, 0.05, e), q(r1, 0.1, 0), q(r1, -w, -0.004), q(r0, -w, 0));
  }, { crease: 10, solid: false });
  // 兩面的晶紋帶、黃銅刻度與邊線。
  const g0 = shelf * 0.72;
  const g1 = end - 0.06;
  const rows = c.seed % 6;
  for (const s of [1, -1]) {
    const flip = s > 0;
    arcBand(m, bandIn + 0.55, bandIn + 1.6, g0, g1, (r, a) => at(r, a, s * (w + 0.02)), rows, p.live, flip);
    for (const [r, t] of [[bandIn + 0.3, 0.07], [bandIn + 1.85, 0.07]] as const) arcBar(m, 'brass', (rr, a, z) => at(rr, a, z), r, t, s * w, s * (w + 0.06), g0, g1, n);
    // 下半截也有一小段（沒電的）。
    arcBand(m, R - 0.42, R + 0.42, start + 0.02, shelf - 0.02, (r, a) => at(r, a, s * (w + 0.02)), rows + 2, false, flip);
  }
  // 內緣的刻度齒。
  const ticks = c.detail === 0 ? 8 : 26;
  for (let i = 0; i < ticks; i++) {
    const a = lerp(g0 + 0.06, g1, i / (ticks - 1));
    const big = i % 5 === 0;
    const h = big ? 0.42 : 0.2;
    arcBar(m, 'brass', (rr, q, z) => at(rr, q, z), bandIn - h / 2 + 0.04, h, -0.22, 0.22, a - 0.0035, a + 0.0035, 1);
  }
  // 內圈的渾天儀細環：由三根輻條接在環身上，末端扭斷。
  const thin: V3[] = [];
  const b0 = g0 + 0.14;
  const b1 = end * 0.82;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    thin.push(at(R - 4.3 - Math.max(0, t - 0.8) * 5, lerp(b0, b1, t), Math.max(0, t - 0.75) * 2.4));
  }
  tube(m, 'brass', thin, 0.13, 6);
  for (const t of [0.12, 0.45, 0.72]) {
    const a = lerp(b0, b1, t);
    tube(m, 'steel', [at(bandIn + 0.1, a, 0), at(R - 4.3, a, 0)], 0.08, 5);
  }
  // 晶格時代塞進環裡的管線：從兩個斷口伸出來。
  for (let i = 0; i < 5; i++) {
    const z = -0.5 + i * 0.25;
    const r = lerp(bandIn + 0.5, bandOut - 0.4, rng.float());
    const o = at(r, end - 0.09, z);
    const len = rng.range(1.2, 2.8);
    tube(m, i % 2 ? 'steel' : 'brass', [o, mad(o, dir, len * 0.6), [o[0] + dir[0] * len - 0.2, o[1] + dir[1] * len - rng.range(0.3, 1.2), z * 1.5]], i % 2 ? 0.09 : 0.06, 6);
  }
  for (let i = 0; i < 4; i++) rebar(m, at(R + rng.range(0.72, 0.9), shelf - 0.02, rng.range(0.25, 0.6)), [rng.range(0.4, 0.8), 1, rng.range(0, 0.3)], rng.range(0.5, 0.9), 0.035, [0.7, rng.range(-0.9, 0), rng.range(0, 0.6)]);
  m.solid(at(R + 1, start, -w), at(R - 1, shelf, w));
}

/** 沿弧的方條（截面 半徑 × 厚度）；z0–z1 是兩個面。 */
function arcBar(m: RuinMesh, slot: RuinSlot, at: (r: number, a: number, z: number) => V3, r: number, t: number, z0: number, z1: number, a0: number, a1: number, n: number): void {
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const a = lerp(a0, a1, i / n);
    rings.push([at(r - t / 2, a, z0), at(r + t / 2, a, z0), at(r + t / 2, a, z1), at(r - t / 2, a, z1)]);
  }
  loft(m, slot, rings, { crease: 30 });
}

// ── 地面星圖 ────────────────────────────────────────────

export type StarFloorParams = { radius: number; /** 中央讓給水池的半徑。 */ inner: number; damage: number };

const polar = (r: number, a: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];

/** 大地星圖：深石底一圈、晶紋帶一圈、黃銅的軌道線與十二條方位線，幾顆行星；被裂縫與水池打斷。 */
function buildStarFloor(m: RuinMesh, p: StarFloorParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.radius;
  const r0 = p.inner;
  const n = 72;
  // 缺口：幾個不規則的楔形，各圈缺的寬度不同。
  const holes = Array.from({ length: Math.round(p.damage * 9) }, () => ({ a: rng.float(), w: rng.range(0.015, 0.05) * (0.6 + p.damage), r: rng.range(0.25, 1), d: rng.range(0.12, 0.4) }));
  const lost = (i: number, r: number): boolean => {
    const q = (i + 0.5) / n;
    const t = (r - r0) / (R - r0);
    return holes.some((h) => Math.abs((((q - h.a + 0.5) % 1) + 1) % 1 - 0.5) < h.w && Math.abs(t - h.r) < h.d);
  };
  const zone = (slot: RuinSlot, a: number, b: number, y: number, step = 1): void => {
    m.group(slot, () => {
      for (let i = 0; i < n; i += step) {
        if (lost(i, (a + b) / 2)) continue;
        const [u, v] = [(i / n) * TAU, ((i + step) / n) * TAU];
        m.quad(polar(a, u, y), polar(b, u, y), polar(b, v, y), polar(a, v, y));
      }
    }, { solid: false });
  };
  const line = (r: number, w: number): void => zone('brass', r - w / 2, r + w / 2, 0.02);
  // 深石底分兩圈，中間留出原本的鋪面；外圈是晶紋帶。
  const [b0, b1] = [R - 2.1, R - 0.9];
  zone('inlay', r0, r0 + 2.4, 0.01);
  zone('inlay', b0 - 3.4, b0 - 0.14, 0.01);
  zone('inlay', b1 + 0.14, R, 0.01);
  for (const r of [r0 + 0.12, r0 + 2.4, b0 - 3.4, b0 - 0.08, b1 + 0.08, R - 0.06]) line(r, 0.1);
  line(lerp(r0 + 2.4, b0 - 3.4, 0.5), 0.06);
  let i = 0;
  while (i < n) {
    if (lost(i, (b0 + b1) / 2)) {
      i++;
      continue;
    }
    let e = i;
    while (e < n && !lost(e, (b0 + b1) / 2)) e++;
    arcBand(m, b0, b1, (e / n) * TAU, (i / n) * TAU, (r, a) => polar(r, a, 0.018), c.seed % 6, false, false);
    i = e;
  }
  // 方位線：十二條，主方位的四條較寬。
  m.group('brass', () => {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      const w = k % 3 === 0 ? 0.075 : 0.035;
      const cuts = [r0 + 0.2, lerp(r0, b0, 0.35), lerp(r0, b0, 0.7), b0 - 0.1];
      for (let j = 0; j + 1 < cuts.length; j++) {
        if (rng.float() < p.damage * 0.4) continue;
        const [ra, rb] = [cuts[j]!, cuts[j + 1]!];
        const side = (r: number, s: number): V3 => {
          const q = polar(r, a, 0.024);
          return [q[0] + Math.cos(a) * w * s, q[1], q[2] - Math.sin(a) * w * s];
        };
        m.quad(side(ra, -1), side(rb, -1), side(rb, 1), side(ra, 1));
      }
    }
  }, { solid: false });
  // 行星：深石圓片加黃銅圈。
  for (let k = 0; k < 5; k++) {
    const a = rng.range(0, TAU);
    const o = polar(k % 2 ? b0 - 1.8 : lerp(r0 + 2.4, b0 - 3.4, 0.5), a, 0);
    const r = rng.range(0.45, 0.95);
    const disc = (slot: RuinSlot, ri: number, ro: number, y: number): void => m.group(slot, () => {
      for (let q = 0; q < 14; q++) {
        const [u, v] = [(q / 14) * TAU, ((q + 1) / 14) * TAU];
        const pt = (rr: number, ang: number): V3 => [o[0] + Math.sin(ang) * rr, y, o[2] + Math.cos(ang) * rr];
        if (ri <= 0) m.tri([o[0], y, o[2]], pt(ro, u), pt(ro, v));
        else m.quad(pt(ri, u), pt(ro, u), pt(ro, v), pt(ri, v));
      }
    }, { solid: false });
    disc(k % 2 ? 'core' : 'inlay', 0, r, 0.026);
    disc('brass', r - 0.06, r + 0.06, 0.03);
  }
  for (const h of holes) for (let k = 0; k < 3; k++) {
    const s = rng.range(0.12, 0.3);
    rock(m, k % 2 ? 'core' : 'inlay', polar(lerp(r0, R, clamp(h.r + rng.range(-h.d, h.d), 0, 1)), (h.a + rng.range(-h.w, h.w)) * TAU, 0), [s, Math.min(0.06, s * 0.4), s * 0.8], rng);
  }
}

export const ASTROLABE = [
  defineRuin<RingShardParams>({
    kind: 'ringShard',
    label: '星盤環碎片',
    group: 'arch',
    limit: () => 1900,
    defaults: { radius: 12, arc: 67, post: 0.7, half: 2.65, live: true },
    ranges: { radius: [8, 20, 0.5], arc: [30, 110, 1], post: [0.4, 1.5, 0.05], half: [1.5, 5, 0.05] },
    variants: [{ label: '斜插', params: {} }],
    bounds: (p) => {
      const a = (p.arc * Math.PI) / 180;
      return { min: [-p.radius * (1 - Math.cos(a)) - 4.5, -p.half - 0.2, -1.2], max: [p.post + 0.8, p.radius * Math.sin(Math.min(a, Math.PI / 2)) + 2.6, 1.6] };
    },
    build: buildRingShard,
  }),
  defineRuin<StarFloorParams>({
    kind: 'starFloor',
    label: '地面星圖',
    group: 'ground',
    limit: () => 2600,
    defaults: { radius: 20, inner: 10.3, damage: 0.4 },
    ranges: { radius: [14, 30, 0.5], inner: [2, 14, 0.1], damage: [0, 1, 0.05] },
    variants: [{ label: '破損', params: {} }, { label: '完整', params: { damage: 0 } }],
    bounds: (p) => ({ min: [-p.radius, 0, -p.radius], max: [p.radius, 0.15, p.radius] }),
    build: buildStarFloor,
  }),
];

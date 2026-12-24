// 階梯（M7-04）：對齊既有的坡道（ramp）——原點在坡道腳印中心、坡底高度，往 −z 升高，尺寸與 ramp 的 [寬, 升高, 水平長度] 相同。
// 坡面本身仍是玩家踩的地方；踏步線只凸出 3 cm，側牆與基座在坡道外側。
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { boxOf, clamp, lathe, loft, plainBox, rock, type RuinMesh, type V3 } from '@/world/ruins/mesh';
import { bandPanel, rod } from '@/world/ruins/profiles';

export type StairTrimParams = { width: number; rise: number; run: number; /** 側牆高（m）。 */ wall: number; pedestals: boolean; ruin: number };

function buildTrim(m: RuinMesh, p: StairTrimParams, c: RuinContext): void {
  const { rng } = c;
  const hw = p.width / 2;
  const hr = p.run / 2;
  const slope = p.rise / p.run;
  // 坡面高度（z = +hr 是坡底）。
  const y = (z: number): number => (hr - z) * slope;
  const n = clamp(Math.round(p.rise / 0.34), 3, c.detail === 0 ? 6 : 14);
  for (let i = 0; i < n; i++) {
    const z = hr - (p.run * (i + 0.5)) / n;
    const q = 0.09;
    // 踏步線：石條，隔幾條嵌黃銅。
    m.group(i % 4 === 3 ? 'brass' : 'stone', () => {
      const [a, b] = [z + q, z - q];
      const L = -hw + (rng.float() < p.ruin * 0.4 ? rng.range(0.3, 1.2) : 0);
      const R = hw - (rng.float() < p.ruin * 0.4 ? rng.range(0.3, 1.2) : 0);
      m.quad([L, y(a) + 0.005, a], [R, y(a) + 0.005, a], [R, y(b) + 0.03, b + q * 0.8], [L, y(b) + 0.03, b + q * 0.8]);
      m.quad([L, y(b) + 0.03, b + q * 0.8], [R, y(b) + 0.03, b + q * 0.8], [R, y(b) + 0.006, b], [L, y(b) + 0.006, b]);
    }, { solid: false, crease: 20 });
  }
  const w = 0.42;
  for (const s of [-1, 1]) {
    const x0 = s * hw;
    const x1 = s * (hw + w);
    // 側牆：沿坡往上，頂面有壓頂。
    const wall = (z0: number, z1: number): void => {
      const ring = (z: number): V3[] => [[x0, Math.max(0, y(z) - 0.6), z], [x1, 0, z], [x1, y(z) + p.wall, z], [x0, y(z) + p.wall, z]];
      loft(m, 'stone', [ring(z0), ring(z1)], { crease: 25 });
      const cap = (z: number): V3[] => [[x0 - s * 0.05, y(z) + p.wall, z], [x1 + s * 0.06, y(z) + p.wall, z], [x1 + s * 0.06, y(z) + p.wall + 0.12, z], [x0 - s * 0.05, y(z) + p.wall + 0.12, z]];
      loft(m, 'stone', [cap(z0), cap(z1)], { crease: 25 });
    };
    if (p.ruin > 0.2 && s > 0) {
      const g = rng.range(-0.2, 0.2) * p.run;
      wall(hr, g + 0.5);
      wall(g - 0.5, -hr);
      for (let i = 0; i < 3; i++) {
        const k = rng.range(0.08, 0.2);
        rock(m, i % 2 ? 'core' : 'stone', [x1 + s * rng.range(0.1, 0.5), 0, g + rng.range(-0.6, 0.6)], [k, k * 0.35, k], rng);
      }
    } else wall(hr, -hr);
    // 修補層：黃銅扶手。
    const xr = s * (hw + w * 0.5);
    rod(m, 'brass', [xr, y(hr) + p.wall + 0.95, hr], [xr, y(-hr) + p.wall + 0.95, -hr], 0.035, 5);
    const posts = clamp(Math.round(p.run / 2.4), 2, p.ruin > 0.2 ? 2 : 5);
    for (let i = 0; i <= posts; i++) {
      const z = hr - (p.run * i) / posts;
      rod(m, 'steel', [xr, y(z) + p.wall, z], [xr, y(z) + p.wall + 0.95, z], 0.025, 3);
    }
    if (p.pedestals) {
      const f = hr + 0.48;
      const xc = s * (hw + w * 0.5);
      const h = p.wall + 0.75;
      boxOf(m, 'stone', [xc - 0.46, 0, f - 0.46], [xc + 0.46, 0.2, f + 0.46], { bevel: 0, skip: ['-y'] });
      boxOf(m, 'stone', [xc - 0.38, 0.2, f - 0.38], [xc + 0.38, h, f + 0.38], { bevel: 0.04, skip: ['-y'] });
      bandPanel(m, { o: [xc, h * 0.62, f + 0.395], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, 0.5, 0.5, c.seed % 6);
    }
  }
}

export type PedestalParams = { height: number; width: number; top: string };

/** 單獨的基座（階梯兩側、門口）；上面放火盆、碎晶或空的。 */
function buildPedestal(m: RuinMesh, p: PedestalParams, c: RuinContext): void {
  const w = p.width / 2;
  const h = p.height;
  boxOf(m, 'stone', [-w * 1.2, 0, -w * 1.2], [w * 1.2, h * 0.16, w * 1.2], { bevel: 0.05, skip: ['-y'] });
  boxOf(m, 'stone', [-w * 0.9, h * 0.16, -w * 0.9], [w * 0.9, h * 0.86, w * 0.9], { bevel: 0.05, skip: ['-y'], jitter: 0.012, rng: c.rng });
  boxOf(m, 'stone', [-w * 1.12, h * 0.86, -w * 1.12], [w * 1.12, h, w * 1.12], { bevel: 0.05 });
  for (const z of [-1, 1]) bandPanel(m, { o: [0, h * 0.52, z * (w * 0.9 + 0.015)], x: [z, 0, 0], y: [0, 1, 0], z: [0, 0, z] }, w * 1.3, w * 1.3, c.seed % 6);
  plainBox(m, 'plate', [-w * 0.96, h * 0.2, -w * 0.5], [w * 0.96, h * 0.34, w * 0.5], undefined, ['-y']);
  if (p.top === 'brazier') {
    lathe(m, 'brass', [[w * 0.3, h], [w * 0.22, h + w * 0.3], [w * 0.7, h + w * 0.75], [w * 0.78, h + w * 0.95], [w * 0.66, h + w * 0.9]], 10, { capA: false, crease: 40 });
    boxOf(m, 'lamp', [-w * 0.34, h + w * 0.8, -w * 0.34], [w * 0.34, h + w * 1.1, w * 0.34], { bevel: 0.06 });
  } else if (p.top === 'shard') {
    const r = w * 0.42;
    const ring = (k: number, y: number, dx = 0): V3[] => Array.from({ length: 5 }, (_, i): V3 => [Math.cos(i * 1.2566) * r * k + dx, h + y * w, -Math.sin(i * 1.2566) * r * k]);
    loft(m, 'ice', [ring(0.55, 0), ring(1, 0.7, 0.03), ring(0.8, 1.9, 0.08), ring(0.05, 2.6, 0.16)], { crease: 15, capA: false });
  }
}

export const STAIRS = [
  defineRuin<StairTrimParams>({
    kind: 'stairTrim',
    label: '大階梯飾邊',
    group: 'stairs',
    limit: () => 400,
    defaults: { width: 6, rise: 3, run: 6, wall: 0.3, pedestals: true, ruin: 0 },
    ranges: { width: [2, 24, 0.5], rise: [1, 12, 0.25], run: [2, 30, 0.5], wall: [0.1, 1.2, 0.05], ruin: [0, 1, 0.05] },
    variants: [{ label: '大階梯飾邊', params: {} }, { label: '大階梯飾邊・破損', params: { ruin: 0.7 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 1.2, 0, -p.run / 2 - 0.1], max: [p.width / 2 + 1.2, p.rise + p.wall + 1.05, p.run / 2 + 1] }),
    build: buildTrim,
  }),
  defineRuin<PedestalParams>({
    kind: 'pedestal',
    label: '基座',
    group: 'stairs',
    limit: () => 400,
    defaults: { height: 1.3, width: 0.8, top: 'brazier' },
    options: { top: ['brazier', 'shard', 'none'] },
    ranges: { height: [0.6, 5, 0.1], width: [0.5, 3, 0.1] },
    variants: [{ label: '基座・火盆', params: {} }, { label: '基座・碎晶', params: { top: 'shard' } }],
    bounds: (p) => ({ min: [-p.width * 0.65, 0, -p.width * 0.65], max: [p.width * 0.65, p.height + p.width * 1.4, p.width * 0.65] }),
    build: buildPedestal,
  }),
];

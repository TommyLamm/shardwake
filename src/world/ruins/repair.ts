// 修補層（M7-04）：黃銅箍、鉚釘帶、撐桿、吊燈、破旗、香爐形燈座。最晚加上、人的尺度的東西，每件 ≤ 300 個三角形。
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { beam } from '@/world/ruins/lattice';
import { TAU, boxOf, clamp, lathe, plainBox, rock, sheet, type RuinMesh, type V3 } from '@/world/ruins/mesh';
import { rod } from '@/world/ruins/profiles';

export type HoopParams = { radius: number; height: number; /** 0 = 圓、其他 = 方（箍在方柱上）。 */ square: boolean };

function buildHoop(m: RuinMesh, p: HoopParams): void {
  const r = p.radius;
  const h = p.height;
  if (p.square) {
    for (let i = 0; i < 4; i++) {
      const [cs, sn] = [[1, 0], [0, 1], [-1, 0], [0, -1]][i]!;
      const f = { o: [0, 0, 0] as V3, x: [cs!, 0, sn!] as V3, y: [0, 1, 0] as V3, z: [-sn!, 0, cs!] as V3 };
      boxOf(m, 'brass', [-r - 0.06, 0, r], [r + 0.06, h, r + 0.06], { bevel: 0, frame: f, skip: ['-z'] });
      for (const x of [-0.75, 0, 0.75]) boxOf(m, 'brass', [x * r - 0.035, h * 0.5 - 0.035, r + 0.06], [x * r + 0.035, h * 0.5 + 0.035, r + 0.095], { bevel: 0, frame: f, skip: ['-z'] });
    }
    return;
  }
  lathe(m, 'brass', [[r, 0], [r + 0.05, h * 0.06], [r + 0.05, h * 0.94], [r, h]], 18, { capA: false, capB: false, crease: 30 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const f = { o: [Math.sin(a) * (r + 0.045), h / 2, Math.cos(a) * (r + 0.045)] as V3, x: [Math.cos(a), 0, -Math.sin(a)] as V3, y: [0, 1, 0] as V3, z: [Math.sin(a), 0, Math.cos(a)] as V3 };
    boxOf(m, 'brass', [-0.035, -0.035, 0], [0.035, 0.035, 0.035], { bevel: 0, frame: f, skip: ['-z'] });
  }
  // 接頭：兩片耳朵與螺桿。
  boxOf(m, 'steel', [-0.12, h * 0.1, r + 0.03], [0.12, h * 0.9, r + 0.16], { bevel: 0.015, skip: ['-z'] });
}

export type RivetParams = { length: number; width: number };

/** 鉚釘帶：貼在面上（z = 0）的黃銅條，沿 x。 */
function buildRivets(m: RuinMesh, p: RivetParams): void {
  plainBox(m, 'brass', [-p.length / 2, -p.width / 2, 0], [p.length / 2, p.width / 2, 0.03], undefined, ['-z']);
  const n = clamp(Math.round(p.length / 0.45), 2, 26);
  for (let i = 0; i < n; i++) {
    const x = -p.length / 2 + (p.length * (i + 0.5)) / n;
    boxOf(m, 'brass', [x - 0.03, -0.03, 0.03], [x + 0.03, 0.03, 0.055], { bevel: 0, skip: ['-z'] });
  }
}

export type StrutParams = { height: number; reach: number };

/** 撐桿：從地面（原點）斜撐到牆上（z = −reach、y = height）。 */
function buildStrut(m: RuinMesh, p: StrutParams): void {
  const w = clamp(p.height * 0.014, 0.05, 0.16);
  const wall = -p.reach;
  for (const x of [-0.28, 0.28]) {
    beam(m, [x, 0.06, 0], [x, p.height, wall + 0.1], w, w, [1, 0, 0]);
    boxOf(m, 'brass', [x - w * 1.6, p.height * 0.46, wall * 0.46 - w * 2.4], [x + w * 1.6, p.height * 0.46 + w * 5, wall * 0.46 + w * 2.4], { bevel: 0 });
  }
  for (const k of [0.25, 0.5, 0.75]) rod(m, 'steel', [-0.28, p.height * k, wall * k], [0.28, p.height * k, wall * k], w * 0.6, 4);
  boxOf(m, 'steel', [-0.5, 0, -0.22], [0.5, 0.07, 0.22], { bevel: 0.015, skip: ['-y'] });
  boxOf(m, 'plate', [-0.5, p.height - 0.35, wall], [0.5, p.height + 0.35, wall + 0.1], { bevel: 0.02, skip: ['-z'] });
  for (const x of [-0.4, 0.4]) for (const y of [-0.26, 0.26]) boxOf(m, 'brass', [x - 0.04, p.height + y - 0.04, wall + 0.1], [x + 0.04, p.height + y + 0.04, wall + 0.14], { bevel: 0, skip: ['-z'] });
}

export type LanternParams = { drop: number; size: number };

/** 吊燈：掛點在 y = 0，往下垂。 */
function buildLantern(m: RuinMesh, p: LanternParams): void {
  const s = p.size;
  const y = -p.drop;
  rod(m, 'steel', [0, 0, 0], [0, y, 0], 0.018, 4);
  lathe(m, 'brass', [[0.02, y], [s * 0.34, y - s * 0.22], [s * 0.5, y - s * 0.3], [s * 0.42, y - s * 0.34]], 8, { capA: false, crease: 30 });
  boxOf(m, 'lamp', [-s * 0.22, y - s * 1.02, -s * 0.22], [s * 0.22, y - s * 0.36, s * 0.22], { bevel: s * 0.06 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    rod(m, 'brass', [Math.cos(a) * s * 0.4, y - s * 0.32, Math.sin(a) * s * 0.4], [Math.cos(a) * s * 0.36, y - s * 1.08, Math.sin(a) * s * 0.36], s * 0.03, 4);
  }
  lathe(m, 'brass', [[s * 0.42, y - s * 1.06], [s * 0.44, y - s * 1.12], [s * 0.16, y - s * 1.24], [s * 0.03, y - s * 1.42]], 8, { crease: 30 });
}

export type BannerParams = { width: number; length: number; /** 破損度。 */ tear: number };

/** 破旗：掛在牆上（z = 0），橫桿凸出 0.16 m；下緣撕成長短不一的條、中間有洞。 */
function buildBanner(m: RuinMesh, p: BannerParams, c: RuinContext): void {
  const { rng } = c;
  const w = p.width;
  rod(m, 'brass', [-w / 2 - 0.2, 0, 0.14], [w / 2 + 0.2, 0, 0.14], 0.035, 6);
  for (const s of [-1, 1]) {
    plainBox(m, 'steel', [s * w * 0.42 - 0.03, -0.04, 0], [s * w * 0.42 + 0.03, 0.04, 0.14], undefined, ['-z']);
    boxOf(m, 'brass', [s * (w / 2 + 0.24) - 0.06, -0.06, 0.08], [s * (w / 2 + 0.24) + 0.06, 0.06, 0.2], { bevel: 0 });
  }
  const cols = 6;
  const rows = 7;
  const ends = Array.from({ length: cols + 1 }, (_, i) => 1 - p.tear * (0.12 + 0.55 * rng.float()) * (i % 2 ? 1 : 0.4) - (Math.abs(i - cols / 2) / cols) * 0.18);
  const grid: V3[][] = [];
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    const line: V3[] = [];
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const fold = 0.045 * Math.sin(u * 13 + c.seed) * (0.4 + v) + 0.02 * Math.sin(v * 7 + u * 4);
      line.push([(u - 0.5) * w * (1 - 0.06 * Math.sin(v * Math.PI)), -v * p.length * ends[i]!, 0.15 + fold]);
    }
    grid.push(line);
  }
  const holes = p.tear > 0.25 ? [[rng.int(3, 5), rng.int(1, 4)], [rng.int(4, 6), rng.int(0, 5)]] : [];
  sheet(m, 'cloth', grid, (r, k) => holes.some(([a, b]) => a === r && b === k));
}

export type CenserParams = { height: number };

/** 香爐形燈座：三足、爐身、鏤空的蓋，光從蓋縫透出來。 */
function buildCenser(m: RuinMesh, p: CenserParams, c: RuinContext): void {
  const h = p.height;
  const r = h * 0.2;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5;
    const d: V3 = [Math.sin(a), 0, Math.cos(a)];
    beam(m, [d[0] * r * 1.15, 0, d[2] * r * 1.15], [d[0] * r * 0.55, h * 0.42, d[2] * r * 0.55], h * 0.022, h * 0.03, [1, 0, 0]);
    boxOf(m, 'brass', [d[0] * r * 1.2 - 0.06, 0, d[2] * r * 1.2 - 0.06], [d[0] * r * 1.2 + 0.06, 0.05, d[2] * r * 1.2 + 0.06], { bevel: 0, skip: ['-y'] });
  }
  lathe(m, 'brass', [[r * 0.4, h * 0.36], [r * 0.95, h * 0.46], [r * 1.05, h * 0.58], [r * 0.95, h * 0.64]], 8, { capB: false, crease: 40 });
  lathe(m, 'lamp', [[r * 0.72, h * 0.62], [r * 0.72, h * 0.76]], 8, { capA: false });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    rod(m, 'brass', [Math.sin(a) * r * 0.9, h * 0.62, Math.cos(a) * r * 0.9], [Math.sin(a) * r * 0.85, h * 0.78, Math.cos(a) * r * 0.85], h * 0.012, 3);
  }
  lathe(m, 'brass', [[r * 1.0, h * 0.77], [r * 0.85, h * 0.84], [r * 0.3, h * 0.93], [r * 0.14, h * 0.97], [0.01, h]], 8, { crease: 40 });
  // 腳邊的煤渣。
  for (let i = 0; i < 2; i++) rock(m, 'slag', [c.rng.range(-1, 1) * r, 0, c.rng.range(-1, 1) * r], [0.05, 0.02, 0.05], c.rng);
}

const L300 = (): number => 300;

export const REPAIR = [
  defineRuin<HoopParams>({
    kind: 'hoop', label: '黃銅箍', group: 'repair', limit: L300,
    defaults: { radius: 0.8, height: 0.35, square: false },
    ranges: { radius: [0.2, 5, 0.05], height: [0.1, 1.5, 0.05] },
    variants: [{ label: '黃銅箍', params: {} }, { label: '黃銅箍・方', params: { square: true } }],
    bounds: (p) => ({ min: [-p.radius - 0.18, 0, -p.radius - 0.18], max: [p.radius + 0.18, p.height, p.radius + 0.18] }),
    build: buildHoop,
  }),
  defineRuin<RivetParams>({
    kind: 'rivets', label: '鉚釘帶', group: 'repair', limit: L300,
    defaults: { length: 5, width: 0.22 },
    ranges: { length: [1, 20, 0.5], width: [0.1, 0.6, 0.02] },
    variants: [{ label: '鉚釘帶', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2, -p.width / 2, 0], max: [p.length / 2, p.width / 2, 0.06] }),
    build: buildRivets,
  }),
  defineRuin<StrutParams>({
    kind: 'strut', label: '撐桿', group: 'repair', limit: L300,
    defaults: { height: 5, reach: 2.4 },
    ranges: { height: [1, 20, 0.5], reach: [0.5, 10, 0.1] },
    variants: [{ label: '撐桿', params: {} }],
    bounds: (p) => ({ min: [-0.55, 0, -p.reach - 0.02], max: [0.55, p.height + 0.4, 0.3] }),
    build: buildStrut,
  }),
  defineRuin<LanternParams>({
    kind: 'lantern', soft: true, label: '吊燈', group: 'repair', limit: L300,
    defaults: { drop: 2, size: 0.6 },
    ranges: { drop: [0.2, 20, 0.1], size: [0.3, 3, 0.05] },
    variants: [{ label: '吊燈', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.55, -p.drop - p.size * 1.45, -p.size * 0.55], max: [p.size * 0.55, 0, p.size * 0.55] }),
    build: buildLantern,
  }),
  defineRuin<BannerParams>({
    kind: 'banner', soft: true, sway: 0.06, label: '破旗', group: 'repair', limit: L300,
    defaults: { width: 1.6, length: 4, tear: 0.6 },
    ranges: { width: [0.6, 6, 0.1], length: [1, 16, 0.2], tear: [0, 1, 0.05] },
    variants: [{ label: '破旗', params: {} }, { label: '旗・完整', params: { tear: 0 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.32, -p.length * 1.02, 0], max: [p.width / 2 + 0.32, 0.08, 0.32] }),
    build: buildBanner,
  }),
  defineRuin<CenserParams>({
    kind: 'censer', label: '香爐形燈座', group: 'repair', limit: L300,
    defaults: { height: 1.5 },
    ranges: { height: [0.6, 5, 0.1] },
    variants: [{ label: '香爐形燈座', params: {} }],
    bounds: (p) => ({ min: [-p.height * 0.32, 0, -p.height * 0.32], max: [p.height * 0.32, p.height, p.height * 0.32] }),
    build: buildCenser,
  }),
];

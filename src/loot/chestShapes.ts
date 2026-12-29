// 寶箱的外型（M7-20）：補給箱 cache = 金屬箱、寶箱 chest = 包黃銅的石匣、隱藏寶箱 secret = 該區守序者的小型聖物匣（四種）。
// 每一種都比碰撞盒（1.2 × 0.62 × 0.72 m）略大，箱身加蓋子把碰撞盒完全蓋住；原點在底面中心，正面朝 +Z。
// 蓋子的原點在箱身頂面中央，怎麼打開由 CHEST_LIDS 決定。鎖是三個字形（lock0–2），各自亮起。
import { WARDEN_IDS, type WardenId } from '@/world/glyphs';
import { boxOf, circle, frame, IDENTITY, lathe, loft, plainBox, toFrame, tube, type Frame, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';
import { glyphRelief, rectMoulding } from '@/world/ruins/profiles';
import { arcBar, strokeBar } from '@/world/ruins/station';
import { propGeometry, type PropGeometry } from '@/world/PropBatch';

/** 碰撞盒（m）：寬（左右）、高、深（前後）。 */
export const CHEST_SIZE = { w: 1.2, h: 0.62, d: 0.72 } as const;

export type ChestStyle = 'cache' | 'chest' | WardenId;
export const CHEST_STYLES: readonly ChestStyle[] = ['cache', 'chest', ...WARDEN_IDS];

export type ChestShape = `${ChestStyle}.body` | `${ChestStyle}.lid` | `lock.${WardenId}.${0 | 1 | 2}` | 'well' | 'niche';

/** 蓋子的動作：hinge = 繞後緣掀開、slide = 抬起再往後推；數值是 m 與度。 */
export const CHEST_LIDS: Readonly<Record<ChestStyle, { lift: number; back: number; angle: number; turn: number }>> = {
  cache: { lift: 0, back: 0, angle: 105, turn: 0 },
  chest: { lift: 0.09, back: 0.5, angle: 24, turn: 0 },
  ringbearer: { lift: 0.42, back: 0.1, angle: 0, turn: 70 },
  sleeper: { lift: 0.08, back: 0.52, angle: 30, turn: 0 },
  smith: { lift: 0.05, back: 0.1, angle: 96, turn: 0 },
  grower: { lift: 0.3, back: 0.32, angle: 62, turn: 0 },
};

const [W, H, D] = [CHEST_SIZE.w / 2, CHEST_SIZE.h, CHEST_SIZE.d / 2];
/** 正面的座標系：x 往右、y 往上、z 往外。 */
const face = (y: number, z: number): Frame => ({ ...IDENTITY, o: [0, y, z] });

/** 箱口：四道牆加底，裡面是空的。 */
function tub(m: RuinMesh, slot: RuinSlot, x: number, z: number, y0: number, y1: number, wall: number, bevel = 0.02): void {
  boxOf(m, slot, [-x, y0, -z], [x, y1, -z + wall], { bevel });
  boxOf(m, slot, [-x, y0, z - wall], [x, y1, z], { bevel });
  for (const s of [-1, 1]) boxOf(m, slot, [s > 0 ? x - wall : -x, y0, -z + wall], [s > 0 ? x : -x + wall, y1, z - wall], { bevel, skip: ['-z', '+z'] });
  plainBox(m, 'shade', [-x + wall, y0 + 0.12, -z + wall], [x - wall, y0 + 0.16, z - wall]);
}

/** 三個鎖框。 */
function sockets(m: RuinMesh, slot: RuinSlot, y: number, z: number): void {
  for (const i of [-1, 0, 1]) rectMouldingFace(m, slot, i * 0.26, y, z, 0.105);
}

function rectMouldingFace(m: RuinMesh, slot: RuinSlot, x: number, y: number, z: number, r: number): void {
  const f = face(y, z);
  const ring = (k: number, out: number): V3[] => [toFrame(f, x - k, -k, out), toFrame(f, x + k, -k, out), toFrame(f, x + k, k, out), toFrame(f, x - k, k, out)];
  loft(m, slot, [ring(r + 0.02, 0), ring(r + 0.016, 0.022), ring(r, 0.022), ring(r - 0.004, 0.004)], { crease: 20, capA: false, capB: false });
  m.group('shade', () => {
    const q = ring(r - 0.004, 0.004);
    m.quad(q[0]!, q[1]!, q[2]!, q[3]!);
  }, { solid: false });
}

// ── 補給箱 ───────────────────────────────────────────────

function cacheBody(m: RuinMesh): void {
  tub(m, 'plate', W, D, 0.05, H - 0.02, 0.06, 0.025);
  // 四角的包角與腳、箱身的橫筋、兩側提把。
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    boxOf(m, 'steel', [x > 0 ? W - 0.1 : -W - 0.02, 0, z > 0 ? D - 0.1 : -D - 0.02], [x > 0 ? W + 0.02 : -W + 0.1, H, z > 0 ? D + 0.02 : -D + 0.1], { bevel: 0.015 });
  }
  for (const y of [0.12, 0.46]) for (const z of [-1, 1]) plainBox(m, 'steel', [-W + 0.1, y, z > 0 ? D - 0.005 : -D - 0.015], [W - 0.1, y + 0.045, z > 0 ? D + 0.015 : -D + 0.005]);
  for (const s of [-1, 1]) tube(m, 'steel', [[s * W, 0.4, -0.16], [s * (W + 0.07), 0.37, -0.13], [s * (W + 0.07), 0.37, 0.13], [s * W, 0.4, 0.16]], 0.018, 5);
  sockets(m, 'steel', 0.3, D);
}

function cacheLid(m: RuinMesh): void {
  // 原點在後緣的鉸鏈。
  boxOf(m, 'plate', [-W - 0.02, -0.02, -0.02], [W + 0.02, 0.1, CHEST_SIZE.d + 0.03], { bevel: 0.035 });
  for (const x of [-0.42, 0, 0.42]) boxOf(m, 'steel', [x - 0.05, -0.05, -0.035], [x + 0.05, 0.125, CHEST_SIZE.d + 0.045], { bevel: 0.012 });
  for (const x of [-0.42, 0.42]) boxOf(m, 'brass', [x - 0.035, -0.1, CHEST_SIZE.d + 0.03], [x + 0.035, 0.03, CHEST_SIZE.d + 0.065], { bevel: 0.01 });
}

// ── 寶箱：包黃銅的石匣 ───────────────────────────────────

function stoneBody(m: RuinMesh): void {
  tub(m, 'stone', W, D, 0.06, H - 0.02, 0.09, 0.03);
  rectMoulding(m, 'core', W, D, [[0.05, 0], [0.05, 0.08], [0.02, 0.12], [0, 0.12]], { chamfer: 0.02 });
  rectMoulding(m, 'brass', W, D, [[0, H - 0.09], [0.028, H - 0.085], [0.028, H - 0.02], [0, H - 0.015]], { chamfer: 0.02 });
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    boxOf(m, 'brass', [x > 0 ? W - 0.09 : -W - 0.022, 0.1, z > 0 ? D - 0.09 : -D - 0.022], [x > 0 ? W + 0.022 : -W + 0.09, H - 0.08, z > 0 ? D + 0.022 : -D + 0.09], { bevel: 0.012 });
  }
  sockets(m, 'brass', 0.31, D);
}

function stoneLid(m: RuinMesh): void {
  const ring = (x: number, z: number, y: number): V3[] => [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]];
  loft(m, 'stone', [ring(W + 0.045, D + 0.045, -0.02), ring(W + 0.045, D + 0.045, 0.045), ring(W - 0.05, D - 0.04, 0.12), ring(W - 0.28, D - 0.2, 0.17)], { crease: 20 });
  rectMoulding(m, 'brass', W + 0.045, D + 0.045, [[0, -0.012], [0.014, -0.008], [0.014, 0.03], [0, 0.036]], { chamfer: 0.01 });
  // 蓋頂的一圈黃銅環。
  arcBar(m, 'brass', frame([0, 0.165, 0], 0, -90), 0.13, 0.03, -0.01, 0.022, 0, 360, 14);
}

// ── 四位守序者的聖物匣 ───────────────────────────────────

/** 持環者：兩端圓的石匣，黃銅環箍住，蓋上立著缺口的環。 */
function ringBody(m: RuinMesh): void {
  tub(m, 'stone', W, D, 0, H - 0.02, 0.09, 0.03);
  for (const s of [-1, 1]) {
    const half = (y: number, r: number): V3[] => circle(12, r, IDENTITY, 0, y).filter((p) => p[0] >= -1e-6).map((p) => [s * (W - 0.02 + p[0] * 0.5), p[1], p[2] * s] as V3);
    loft(m, 'core', [half(0, D + 0.02), half(H - 0.06, D + 0.02), half(H - 0.02, D - 0.02)], { crease: 40 });
  }
  for (const y of [0.05, H - 0.1]) rectMoulding(m, 'brass', W, D, [[0, y], [0.03, y + 0.008], [0.03, y + 0.05], [0, y + 0.058]], { chamfer: 0.05 });
  sockets(m, 'brass', 0.3, D);
}

function ringLid(m: RuinMesh): void {
  const oval = (k: number, y: number): V3[] => circle(20, 1, IDENTITY, 0, y).map((p) => [p[0] * (W + 0.18) * k, p[1], p[2] * (D + 0.05) * k] as V3);
  plainBox(m, 'stone', [-W - 0.02, -0.02, -D - 0.02], [W + 0.02, 0.05, D + 0.02]);
  loft(m, 'core', [oval(0.86, 0.04), oval(0.84, 0.09), oval(0.5, 0.13)], { crease: 30 });
  arcBar(m, 'brass', { ...IDENTITY, o: [0, 0.36, 0] }, 0.23, 0.055, -0.035, 0.035, -62, 238, 20, true);
  arcBar(m, 'molten', { ...IDENTITY, o: [0, 0.36, 0] }, 0.185, 0.014, -0.02, 0.02, -50, 226, 18, true);
}

/** 沉眠者：頭寬腳窄的小石棺，蓋上是閉眼的面與垂冰。 */
function sleepBody(m: RuinMesh): void {
  const plan = (k: number, y: number): V3[] => ([[-0.66, -0.3], [-0.42, -0.41], [0.5, -0.4], [0.68, -0.24], [0.68, 0.24], [0.5, 0.4], [-0.42, 0.41], [-0.66, 0.3]] as const).map(([x, z]) => [x * k, y, z * k] as V3).reverse();
  loft(m, 'stone', [plan(1.04, 0), plan(1.04, 0.07), plan(1, 0.1), plan(1, H - 0.08), plan(1.03, H - 0.05), plan(1.03, H - 0.02), plan(0.86, H - 0.02), plan(0.86, 0.3)], { crease: 24, capA: false });
  for (const s of [-1, 1]) for (const x of [-0.3, 0.02, 0.34]) arcBar(m, 'ice', s > 0 ? face(0.42, 0.405) : { o: [0, 0.42, -0.405], x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] }, 0.11, 0.018, -0.01, 0.012, 180, 360, 7, true);
  sockets(m, 'ice', 0.24, 0.405);
}

function sleepLid(m: RuinMesh): void {
  const plan = (k: number, y: number): V3[] => ([[-0.68, -0.31], [-0.43, -0.43], [0.51, -0.42], [0.7, -0.25], [0.7, 0.25], [0.51, 0.42], [-0.43, 0.43], [-0.68, 0.31]] as const).map(([x, z]) => [x * k, y, z * k] as V3).reverse();
  loft(m, 'stone', [plan(1, -0.02), plan(1, 0.05), plan(0.82, 0.12), plan(0.5, 0.17)], { crease: 24 });
  // 閉著的雙眼與鼻樑。
  const f = frame([0.24, 0.155, 0], 90, -90);
  for (const s of [-1, 1]) arcBar(m, 'ice', { ...f, o: toFrame(f, s * 0.12, 0.02, 0) }, 0.075, 0.02, -0.02, 0.03, 180, 360, 7, true);
  boxOf(m, 'stone', [-0.02, 0.14, -0.025], [0.2, 0.2, 0.025], { bevel: 0.015 });
  for (const [x, l] of [[-0.35, 0.16], [-0.18, 0.1], [0.05, 0.2], [0.3, 0.13]] as const) lathe(m, 'ice', [[0.004, -l], [0.022, -0.02], [0.026, 0.02]], 5, { frame: { ...IDENTITY, o: [x, 0.03, 0.425] } });
}

/** 鍛者：兩段的砧形鐵匣，四角楔形鉚釘，蓋上橫著一支鎚。 */
function smithBody(m: RuinMesh): void {
  tub(m, 'steel', W, D, 0.2, H - 0.02, 0.1, 0.03);
  const ring = (x: number, z: number, y: number): V3[] => [[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]];
  loft(m, 'stone', [ring(W + 0.1, D + 0.08, 0), ring(W + 0.1, D + 0.08, 0.1), ring(W + 0.01, D + 0.01, 0.22), ring(W + 0.01, D + 0.01, 0.26)], { crease: 20 });
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const f = frame([x * W, 0.42, z * D], x * z > 0 ? 45 : -45);
    boxOf(m, 'brass', [-0.06, -0.12, -0.06], [0.06, 0.12, 0.06], { frame: f, bevel: 0.03 });
  }
  sockets(m, 'brass', 0.42, D);
}

function smithLid(m: RuinMesh): void {
  const d = CHEST_SIZE.d;
  boxOf(m, 'steel', [-W - 0.03, -0.02, -0.03], [W + 0.03, 0.09, d + 0.03], { bevel: 0.03 });
  boxOf(m, 'brass', [-W - 0.05, 0.0, d * 0.34], [W + 0.05, 0.1, d * 0.66], { bevel: 0.02 });
  // 橫放的短鎚。
  tube(m, 'core', [[-0.42, 0.15, d / 2], [0.24, 0.15, d / 2]], 0.028, 6);
  boxOf(m, 'steel', [0.18, 0.06, d / 2 - 0.15], [0.42, 0.25, d / 2 + 0.15], { bevel: 0.045 });
}

/** 育者：根鬚捧著的木匣，五片葉合攏成蓋。 */
function growBody(m: RuinMesh): void {
  tub(m, 'bark', W, D, 0.02, H - 0.02, 0.09, 0.035);
  for (const [x, z, a] of [[-1, 1, 0], [1, 1, 1], [-1, -1, 2], [1, -1, 3], [-0.78, 1, 4], [0.78, 1, 5], [-0.4, -1, 6], [0.4, -1, 7]] as const) {
    const ox = x * (W + 0.02);
    const oz = z * (D + 0.02);
    const sway = ((a * 37) % 10) / 10 - 0.5;
    tube(m, 'core', [[ox * 1.16, 0, oz * 1.2], [ox * 1.04, 0.1, oz * 1.06], [ox * 1.0 + sway * 0.06, 0.32, oz * 1.02], [ox * 0.94 + sway * 0.12, 0.52, oz * 1.02]], (t) => 0.052 - 0.034 * t, 6);
  }
  sockets(m, 'leaf', 0.31, D);
}

function growLid(m: RuinMesh): void {
  // 五片往中央合攏的葉。
  loft(m, 'bark', [[[-W, -0.02, D], [W, -0.02, D], [W, -0.02, -D], [-W, -0.02, -D]], [[-W * 0.96, 0.05, D * 0.95], [W * 0.96, 0.05, D * 0.95], [W * 0.96, 0.05, -D * 0.95], [-W * 0.96, 0.05, -D * 0.95]]] as V3[][], { crease: 20 });
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.25;
    const rings: V3[][] = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const w = 0.17 * Math.sin(Math.PI * Math.min(0.98, 0.12 + t * 0.88)) + 0.01;
      const z = D * 1.08 - t * D * 2.16;
      const y = 0.05 + 0.1 * Math.sin(Math.PI * t) + (i % 2) * 0.016;
      rings.push([[x - w, y, z], [x, y + 0.045, z], [x + w, y, z], [x, y - 0.01, z]]);
    }
    loft(m, i % 2 ? 'leaf' : 'snow', rings, { crease: 30 });
  }
  lathe(m, 'molten', [[0.05, 0.16], [0.075, 0.21], [0.045, 0.27], [0.004, 0.31]], 7);
}

const BODY: Readonly<Record<ChestStyle, (m: RuinMesh) => void>> = { cache: cacheBody, chest: stoneBody, ringbearer: ringBody, sleeper: sleepBody, smith: smithBody, grower: growBody };
const LID: Readonly<Record<ChestStyle, (m: RuinMesh) => void>> = { cache: cacheLid, chest: stoneLid, ringbearer: ringLid, sleeper: sleepLid, smith: smithLid, grower: growLid };
/** 鎖的高度與正面的深度。 */
export const LOCK_AT: Readonly<Record<ChestStyle, readonly [number, number]>> = { cache: [0.3, D], chest: [0.31, D], ringbearer: [0.3, D], sleeper: [0.24, 0.405], smith: [0.42, D], grower: [0.31, D] };
/** 蓋子的原點（z）：掀蓋的在後緣。 */
export const LID_Z: Readonly<Record<ChestStyle, number>> = { cache: -D, chest: 0, ringbearer: 0, sleeper: 0, smith: -D, grower: 0 };

/** 各區的木、葉、冰換成自己的顏色。 */
const TINTS: Readonly<Record<ChestStyle, Partial<Record<RuinSlot, number>>>> = {
  cache: { plate: 0x5f6a70, steel: 0x3a424a, brass: 0x86703f },
  chest: {},
  ringbearer: { stone: 0x9a917e, core: 0xb9ad97 },
  sleeper: { stone: 0x6f8187, ice: 0x9cc0c9 },
  smith: { stone: 0x4d4743, steel: 0x3b3a3c, brass: 0x8c6238, core: 0x6b4a34 },
  grower: { bark: 0x5b4a36, core: 0x7a6547, leaf: 0x546b3b, snow: 0x6c8449 },
};

/** 補給的石造壁龕：兩根石柱托著一道楣，楣上三個母題（彈匣、晶幣、護盾球）用完就熄；中間鏤空，不擋箱子也不擋人。 */
function niche(m: RuinMesh): void {
  const z = -D - 0.02;
  for (const s of [-1, 1]) {
    const x = s * (W + 0.3);
    boxOf(m, 'stone', [x - 0.15, 0, z - 0.17], [x + 0.15, 0.14, z + 0.17], { bevel: 0.025 });
    loft(m, 'stone', [[0.11, 0.14], [0.095, 1.38], [0.14, 1.46], [0.14, 1.52]].map(([r, y]): V3[] => [[x - r!, y!, z + r!], [x + r!, y!, z + r!], [x + r!, y!, z - r!], [x - r!, y!, z - r!]]), { crease: 20 });
  }
  // 楣：中央略高的三角。
  const L = W + 0.5;
  const beam = (o: number, d: number): V3[] => [[-L + o, 1.52 + o, z + d], [L - o, 1.52 + o, z + d], [L - o, 1.78 - o * 0.5, z + d], [0, 2.02 - o, z + d], [-L + o, 1.78 - o * 0.5, z + d]];
  loft(m, 'stone', [beam(0.03, -0.14), beam(0, -0.11), beam(0, 0.12), beam(0.04, 0.16)], { crease: 20 });
  plainBox(m, 'brass', [-L + 0.02, 1.525, z + 0.12], [L - 0.02, 1.56, z + 0.175]);
  const f: Frame = { ...IDENTITY, o: [0, 1.72, z + 0.16] };
  // 彈匣：斜的長方框與一發子彈。
  for (const [a, b] of [[[-0.5, -0.09], [-0.42, 0.09]], [[-0.36, -0.09], [-0.28, 0.09]], [[-0.5, -0.09], [-0.36, -0.09]], [[-0.42, 0.09], [-0.28, 0.09]]] as const) strokeBar(m, 'molten', f, a, b, 0.024, 0, 0.02);
  // 晶幣：菱形。
  for (const [a, b] of [[[0, -0.12], [0.085, 0]], [[0.085, 0], [0, 0.12]], [[0, 0.12], [-0.085, 0]], [[-0.085, 0], [0, -0.12]]] as const) strokeBar(m, 'molten', f, a, b, 0.024, 0, 0.02);
  // 護盾球：六角。
  const hex = Array.from({ length: 6 }, (_, i) => [0.4 + Math.sin((i / 6) * Math.PI * 2) * 0.1, Math.cos((i / 6) * Math.PI * 2) * 0.1] as const);
  hex.forEach((p, i) => strokeBar(m, 'molten', f, p, hex[(i + 1) % 6]!, 0.024, 0, 0.02));
}

export function chestGeometries(): Record<ChestShape, PropGeometry> {
  const out: Partial<Record<ChestShape, PropGeometry>> = {};
  for (const s of CHEST_STYLES) {
    out[`${s}.body`] = propGeometry(BODY[s], TINTS[s], 0.4);
    out[`${s}.lid`] = propGeometry(LID[s], TINTS[s], 0.01);
  }
  for (const w of WARDEN_IDS) for (const i of [0, 1, 2] as const) out[`lock.${w}.${i}`] = propGeometry((m) => glyphRelief(m, 'molten', { ...IDENTITY, o: [(i - 1) * 0.26, 0, 0.006] }, w, i, 0.135, 0.016, false, 8));
  out.niche = propGeometry(niche, {}, 0.6);
  // 箱裡的光：一片平面，開蓋後亮起。
  out.well = propGeometry((m) => plainBox(m, 'molten', [-W + 0.1, 0, -D + 0.1], [W - 0.1, 0.02, D - 0.1], IDENTITY, ['-y', '-x', '+x', '-z', '+z']));
  return out as Record<ChestShape, PropGeometry>;
}

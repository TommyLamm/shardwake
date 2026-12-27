// 霜脈的神軀（M7-16）：沉眠者的模仿品。坐在入口對面的牆外，頭低垂到場地上方，雙手交疊壓在牆頂，胸口以下全凍在冰裡。
// 輪廓沿用沉眠者（colossus.ts 的 SLEEPER、錨點站終端的剪影）：高低兩根碎裂的立柱夾著低垂的兜帽、往上竄的冰晶、肩與頭上的積雪。
// 和守門者（張開雙臂、背後一圈星盤）的剪影完全不同：這一尊是收攏的、直立的、往下垂的。
// 座標見 TitanFigure.ts：原點在競技場中央的地板，+z 朝入口。牆內面在 z = −30，牆頂 y = 16；牆頂正中央（|x| ≤ 8）沒有構件，留給這雙手。
import { Rng } from '@/core/Rng';
import type { P3, TitanJoints, TitanSpec } from '@/boss/visuals/titan/TitanFigure';
import { TitanMeshBuilder, type TitanMeshData } from '@/boss/visuals/titan/titanMesh';
import { limb } from '@/boss/visuals/gatekeeper/titanGate';
import { body, bodySurface, crackOn, hand, head, headFrame, hoop, type Detail, type Fold, type HeadPose, type Key } from '@/world/ruins/figure';
import { brokenRing, fracture, fractureCap } from '@/world/ruins/fracture';
import { TAU, circle, frameAlong, lathe, lerp, loft, mad, mul, norm, sub, tube, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';
import { bandPanel, glyphRelief } from '@/world/ruins/profiles';
import { VISTA_PALETTES, type VistaPalette } from '@/world/vista/palette';

const U = 100;
const u = (x: number, y: number, z: number): V3 => [x / U, y / U, z / U];
const side = (p: P3, s: number): P3 => [p[0] * s, p[1], p[2]];

const SHOULDER: P3 = [20, 27, -52];
const ELBOW: P3 = [26, 20.5, -40];
/** 兩手交疊：左手在下、右手在上。 */
const WRIST_L: P3 = [7.5, 18, -33.4];
const WRIST_R: P3 = [-7.5, 19.9, -34.2];
const HEAD_AT: P3 = [0, 24.5, -44];
const HEAD_H = 15.5;
/** 背後的冰晶冠（跟著胸）。 */
const HALO: P3 = [0, 30, -57];

export const FROST_JOINTS: TitanJoints = {
  chest: [0, 12, -60], head: HEAD_AT, dial: HALO,
  shoulderL: SHOULDER, elbowL: ELBOW, wristL: WRIST_L,
  shoulderR: side(SHOULDER, -1), elbowR: side(ELBOW, -1), wristR: WRIST_R,
};

const PALETTE: VistaPalette = { ...VISTA_PALETTES.coolantCore!, stone: [0x8795a0, 'stone'], core: [0x566570, 'rock'], plate: [0x748792, 'stone'], brass: [0x6f7f88, 'metal'], shade: [0x1c262e, 'rock'], ice: [0x7fb0c8, 'ice'], snow: [0xc4d2dc, 'rock'] };

const CHEST: readonly Key[] = [
  { c: u(0, 2, -66), a: 0.2, b: 0.13, e: 2.5, fold: 0.1 },
  { c: u(0, 12, -62), a: 0.18, b: 0.13, e: 2.5, fold: 0.08 },
  { c: u(0, 20, -57), a: 0.2, b: 0.125, e: 2.5, fold: 0.04 },
  { c: u(0, 26, -52.5), a: 0.19, b: 0.105, e: 2.4, fold: 0 },
  { c: u(0, 29.5, -48.5), a: 0.09, b: 0.07, e: 2.1, fold: 0 },
];
const MANTLE: readonly Key[] = [
  { c: u(0, 15, -56), a: 0.265, b: 0.165, e: 2.2, fold: 0.18 },
  { c: u(0, 21, -54.5), a: 0.265, b: 0.15, e: 2.3, fold: 0.12 },
  { c: u(0, 27, -51.5), a: 0.235, b: 0.125, e: 2.3, fold: 0.05 },
  { c: u(0, 30.6, -48.8), a: 0.14, b: 0.1, e: 2.2, fold: 0.02 },
  { c: u(0, 32.4, -46.6), a: 0.075, b: 0.075, e: 2, fold: 0 },
];
const COWL: readonly Key[] = [
  { c: u(0, 27.4, -49), a: 0.155, b: 0.12, e: 2.1, fold: 0.13 },
  { c: u(0, 30.6, -47.4), a: 0.12, b: 0.1, e: 2.1, fold: 0.09 },
  { c: u(0, 33.8, -45.6), a: 0.088, b: 0.08, e: 2, fold: 0.05 },
  { c: u(0, 37, -44), a: 0.07, b: 0.06, e: 2, fold: 0 },
];
const CHEST_FOLD: Fold = { count: 11, phase: 1.1 };
const MANTLE_FOLD: Fold = { count: 13, phase: 1.4, dip: 0.06 };
const HEAD: HeadPose = { at: u(...HEAD_AT), h: HEAD_H / U, pitch: 26, yaw: 4, roll: 4, hood: true };

/** 往 dir 長的六角冰晶（公尺）。 */
export function crystalAt(m: RuinMesh, base: V3, dir: V3, length: number, r: number, slot: RuinSlot = 'ice'): void {
  const f = frameAlong(base, mad(base, dir, 1));
  const at = (y: number, k: number): V3[] => circle(6, r * k, f, 0, y);
  loft(m, slot, [at(-length * 0.1, 0.8), at(length * 0.62, 1), at(length * 0.84, 0.66), at(length, 0.06)], { crease: 20, capA: false });
}

/** 起伏的小丘：積雪與冰（公尺；上半個不規則的球）。 */
function moundAt(m: RuinMesh, slot: RuinSlot, c: V3, r: V3, sides: number, rows: number, seed: number): void {
  const rng = new Rng(seed);
  const rings: V3[][] = [];
  for (let j = 0; j <= rows; j++) {
    const v = lerp(-0.12, 1.45, j / rows);
    rings.push(Array.from({ length: sides }, (_, i): V3 => {
      const a = (i / sides) * TAU;
      const k = Math.cos(v) * rng.range(0.84, 1.12);
      return [c[0] + Math.sin(a) * r[0] * k, c[1] + Math.sin(v) * r[1] * rng.range(0.9, 1.08), c[2] + Math.cos(a) * r[2] * k];
    }));
  }
  loft(m, slot, rings, { crease: 180, capA: false });
}

/** 頂端碎裂的石柱。 */
function stele(m: RuinMesh, x0: number, x1: number, z0: number, z1: number, top: number, seed: number, n: number): void {
  const ring = (y: number, e = 0): V3[] => {
    const r: V3[] = [];
    for (let i = 0; i < n; i++) r.push([lerp(x0 - e, x1 + e, i / n), y, z1 + e]);
    r.push([x1 + e, y, z1 + e], [x1 + e, y, (z0 + z1) / 2]);
    for (let i = 0; i < n; i++) r.push([lerp(x1 + e, x0 - e, i / n), y, z0 - e]);
    r.push([x0 - e, y, z0 - e], [x0 - e, y, (z0 + z1) / 2]);
    return r;
  };
  const last = ring(top);
  const f = fracture(last, seed, 0.6, 3.2);
  loft(m, 'stone', [ring(6), brokenRing(last, [0, 1, 0], f)], { capA: false, capB: false, crease: 30 });
  fractureCap(m, last, [0, 1, 0], f);
  // 兩道橫箍與一塊字板：看得出是同一座王座的靠背。
  for (const y of [top * 0.5, top * 0.74]) loft(m, 'plate', [ring(y - 0.9, 0.1), ring(y - 0.7, 0.55), ring(y + 0.7, 0.55), ring(y + 0.9, 0.1)], { capA: false, capB: false, crease: 30 });
  bandPanel(m, { o: [(x0 + x1) / 2, top * 0.62, z1 + 0.06], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, x1 - x0 - 1.4, top * 0.13, seed % 6);
}

function armParts(b: TitanMeshBuilder, s: number, d: Detail): void {
  const S = s > 0 ? 'L' : 'R';
  const sh = side(SHOULDER, s);
  const el = side(ELBOW, s);
  const wr = s > 0 ? WRIST_L : WRIST_R;
  const sides = d === 2 ? 18 : 12;
  const rng = new Rng(300 + s);
  b.part(`upper${S}`, (m) => {
    limb(m, 'stone', sh, el, [[-0.05, 5.2, 5.4], [0.25, 5.6, 5.6], [0.6, 5, 5], [1.02, 4.4, 4.4]], sides);
    moundAt(m, 'snow', [sh[0] * 1.06, sh[1] + 4.4, sh[2] + 1.6], [5, 1.7, 4.6], d === 2 ? 18 : 10, d === 2 ? 5 : 3, 41 + s);
  });
  b.part(`fore${S}`, (m) => {
    // 寬袖：從手肘垂到牆後，袖口掛著冰柱。
    const rows = d === 2 ? 7 : 5;
    const cols = d === 2 ? 22 : 14;
    const dir = norm(sub(wr, el));
    const out: V3 = norm([-dir[2], 0, dir[0]]);
    limb(m, 'stone', el, wr, [[-0.05, 4.2, 4.2], [0.3, 4.1, 3.9], [0.7, 3.2, 3], [0.98, 2.5, 2.2]], sides);
    const rings: V3[][] = [];
    for (let i = 0; i <= rows; i++) {
      const k = i / rows;
      const c = mad(el, sub(wr, el), lerp(-0.2, 0.74, k));
      const r = lerp(5.2, 5, k);
      const drop = lerp(4, 11, k ** 1.3);
      rings.push(Array.from({ length: cols }, (_, q) => {
        const w = (q / cols) * TAU;
        const dn = Math.cos(w);
        const p = mad(mad(c, out, Math.sin(w) * r * (1 + 0.08 * Math.sin(w * 6 + i * 0.7) * k) * (1 - 0.3 * Math.max(0, dn) * k)), [0, -1, 0], dn * r * (dn < 0 ? 0.95 : 1));
        return mad(p, [0, -1, 0], Math.max(0, dn) ** 0.8 * drop * (0.88 + 0.12 * Math.sin(w * 5)));
      }));
    }
    loft(m, 'stone', rings, { crease: 60 });
    const mouth = rings[rows]!;
    tube(m, 'plate', [...mouth, mouth[0]!], 0.4, 4, { crease: 80 });
    for (let i = 0; i < cols; i += d === 2 ? 1 : 2) if (Math.cos((i / cols) * TAU) > -0.2) crystalAt(m, mouth[i]!, [rng.range(-0.05, 0.05), -1, 0], rng.range(1.4, 4), rng.range(0.18, 0.4));
    // 手肘上的雪。
    const c = mad(el, sub(wr, el), 0.16);
    moundAt(m, 'snow', [c[0], c[1] + 4.1, c[2]], [4.6, 1.2, 3.6], d === 2 ? 16 : 9, 3, 51 + s);
  });
  b.part(`hand${S}`, (m) => {
    // 掌心朝下，手指往對面伸過去、微微彎著；右手蓋在左手背上。
    hand(m, U, { wrist: u(...wr), dir: norm([-s, s > 0 ? -0.04 : -0.07, 0.12]), palm: [0, -1, 0], curl: 9, spread: 0.26, thumb: s > 0 ? 1 : -1 }, 0.13, 2);
    lathe(m, 'plate', [[2.2, -1], [3, -0.7], [3, 0.6], [2.3, 1]], 16, { frame: frameAlong(wr, mad(wr, [-s, -0.04, 0.12], 1), [0, 0, 1]), crease: 30 });
    if (s < 0) moundAt(m, 'snow', [-2.2, 20.9, -33.6], [3.6, 0.7, 1.9], d === 2 ? 14 : 8, 3, 61);
    // 指尖與牆頂凍在一起。
    for (let i = 0; i < (d === 2 ? 9 : 5); i++) crystalAt(m, [s * rng.range(-5.5, 6), 17.2, -31.4 + rng.range(-0.6, 0.3)], [rng.range(-0.2, 0.2), -1, 0.1], rng.range(0.8, 2.2), rng.range(0.14, 0.3));
  });
}

function frostMesh(detail: 1 | 2): TitanMeshData {
  const b = new TitanMeshBuilder(PALETTE);
  const d: Detail = detail;
  const q = <T,>(one: T, two: T): T => (detail === 2 ? two : one);
  const mantle = bodySurface(MANTLE, MANTLE_FOLD);
  // ── 王座的兩根碎柱（不動）──
  b.part('root', (m) => {
    stele(m, -31, -20.5, -64, -56, 58, 81, q(4, 9));
    stele(m, 21, 30.5, -64, -56, 44, 82, q(4, 9));
    moundAt(m, 'snow', [25.6, 44.4, -60], [4, 1.3, 3.2], q(10, 18), 3, 83);
    moundAt(m, 'snow', [-25.6, 58.6, -60], [4.2, 1.2, 3.2], q(10, 18), 3, 84);
    // 冰：把身體封到胸口。前緣是一整排往上長的晶體，左右不對稱（沉眠者凍住的是觀看時的左側）。
    const rng = new Rng(17);
    moundAt(m, 'ice', [0, 8, -54], [34, 14, 16], q(18, 32), q(5, 9), 85);
    const n = q(26, 54);
    for (let i = 0; i < n; i++) {
      const t = (i + rng.range(0.1, 0.9)) / n;
      const x = lerp(-36, 36, t);
      const edge = Math.abs(x) / 36;
      const tall = (x < 0 ? 1.25 : 0.8) * lerp(8, 19, edge ** 1.4) * rng.range(0.55, 1.1);
      crystalAt(m, [x, 13 + rng.range(-2, 2), -47 - 9 * edge + rng.range(-5, 4)], [x * 0.008 + rng.range(-0.2, 0.2), 1, rng.range(0, 0.35)], tall, 0.55 + tall * 0.055 * rng.range(0.8, 1.3));
    }
    // 左邊碎柱上往上爬的冰。
    for (let i = 0; i < q(8, 18); i++) crystalAt(m, [-19.5 + rng.range(-2, 1), 20 + i * q(3, 1.4), -56], [rng.range(0.1, 0.6), 1, rng.range(0.1, 0.5)], rng.range(4, 9), rng.range(0.5, 1));
  });
  // ── 胸、披肩 ──
  b.part('chest', (m) => {
    body(m, U, CHEST, CHEST_FOLD, q(24, 48), q(6, 12), { capA: false });
    body(m, U, MANTLE, MANTLE_FOLD, q(36, 76), q(7, 13), { capA: false, capB: true });
    body(m, U, COWL, { count: 7, phase: 0.9, dip: 0.03 }, q(20, 40), q(4, 8), { capA: false, capB: false });
    hoop(m, U, 'plate', mantle, 0.04, 0.012, 0.005, q(40, 76));
    hoop(m, U, 'brass', mantle, 0.6, 0.006, 0.003, q(32, 64));
    // 下襬結的冰柱。
    const rng = new Rng(29);
    for (let i = 0; i < q(16, 34); i++) {
      const a = lerp(-1.4, 1.4, (i + 0.5) / q(16, 34));
      const p = mul(mantle.at(0.01, a, 0.002), U);
      crystalAt(m, p, [0, -1, 0], rng.range(1.5, 5), rng.range(0.2, 0.45));
    }
    for (const s of [-1, 1]) moundAt(m, 'snow', [s * 12.5, 31.2, -49.5], [6.5, 1.8, 4.8], q(12, 22), q(3, 5), 87 + s);
    crackOn(m, U, mantle, 0.1, 0.9, 1.0, 0.04, 12, q(8, 14));
    crackOn(m, U, mantle, 0.2, 0.95, -0.8, 0.04, 13, q(8, 14));
  });
  // ── 頭 ──
  const H = headFrame(HEAD);
  const at = (x: number, y: number, z: number): V3 => mul(H(x, y, z), U);
  const zf = (x: number, y: number): number => 0.405 - 0.55 * x * x - 0.1 * (y - 0.55) ** 2 - (y < 0.4 ? (0.4 - y) * 0.16 : 0) + 0.035 + 0.02 * (1 - Math.abs(x) / 0.27);
  b.part('head', (m) => {
    head(m, U, HEAD, d);
    const o = at(0, 0.72, 0.475);
    const x = norm(sub(at(1, 0.72, 0.475), o));
    const y = norm(sub(at(0, 1.72, 0.475), o));
    glyphRelief(m, 'brass', { o, x, y, z: [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]] }, 'sleeper', 0, HEAD_H * 0.2, HEAD_H * 0.02, false, q(8, 14));
    // 兩道閉著的眼皮：往下彎的弧，下緣掛著冰的睫毛。
    for (const s of [-1, 1]) {
      const lid = (t: number, k: number): V3 => {
        const [px, py] = [s * lerp(0.035, 0.215, t), 0.545 - k * (0.035 + 0.05 * Math.sin(Math.PI * t))];
        return at(px, py, zf(px, py) + 0.012 + 0.022 * Math.sin(Math.PI * t) * (1 - k * 0.5));
      };
      const n = q(6, 10);
      loft(m, 'stone', [0, 0.35, 0.7, 1].map((k) => Array.from({ length: n + 1 }, (_, i) => lid(s > 0 ? i / n : 1 - i / n, k))).reverse(), { open: true, solid: false, crease: 60 });
      for (let i = 1; i < n; i++) crystalAt(m, lid(i / n, 0.98), [0, -1, 0.15], 0.7 + 0.5 * (i % 2), 0.11);
    }
    // 頭頂與兜帽上的雪、兜帽前緣的冰柱。
    const top = at(0, 1.09, 0.02);
    moundAt(m, 'snow', [top[0], top[1] - 0.3, top[2]], [4.4, 1.6, 5.2], q(14, 24), q(3, 6), 91);
    for (let i = 0; i < q(9, 17); i++) {
      const a = lerp(-1.25, 1.25, i / q(8, 16));
      crystalAt(m, at(Math.sin(a) * 0.4, 0.62 + Math.cos(a) * 0.46, 0.5), [0, -1, 0.05], 0.8 + ((i * 5) % 4) * 0.5, 0.16);
    }
  });
  // 眼睛（第三階段才亮）：眼皮底下的兩道光。
  b.part('head', (m) => {
    m.group('bandLive', () => {
      const n = 6;
      for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
        const P = (t: number, k: number): V3 => {
          const px = s * lerp(0.05, 0.205, t);
          const py = 0.478 - 0.028 * Math.sin(Math.PI * t) + k * 0.02 * Math.sin(Math.PI * Math.min(1, Math.max(0, t * 0.9 + 0.05)));
          return at(px, py, zf(px, py) + 0.03);
        };
        const [a, c] = s > 0 ? [i / n, (i + 1) / n] : [(i + 1) / n, i / n];
        m.quad(P(a, -1), P(c, -1), P(c, 1), P(a, 1));
      }
    }, { solid: false });
  }, 'eye');
  // ── 背後的冰晶冠：一片往上張開的晶體，最長的在正中；晶體的稜上有一道冷光 ──
  const fan = Array.from({ length: q(15, 23) }, (_, i) => {
    const t = i / (q(15, 23) - 1);
    const a = lerp(-1.02, 1.02, t);
    const L = lerp(13, 27, Math.cos(a * 1.35) ** 2) * (i % 2 ? 0.72 : 1);
    return { a, L, r: i % 2 ? 0.75 : 1.15, base: [HALO[0] + Math.sin(a) * 9, HALO[1] - 3 + Math.cos(a) * 6, HALO[2] + (i % 2 ? 0.9 : 0)] as V3, dir: norm([Math.sin(a), Math.cos(a), -0.06]) };
  });
  b.part('dial', (m) => {
    for (const f of fan) crystalAt(m, f.base, f.dir, f.L, f.r);
  });
  b.part('dial', (m) => {
    m.group('bandLive', () => {
      for (const f of fan) {
        const x: V3 = [f.dir[1], -f.dir[0], 0];
        const P = (k: number, w: number): V3 => mad(mad(mad(f.base, f.dir, f.L * k), x, w), [0, 0, 1], f.r * (k > 0.62 ? 0.95 - (k - 0.62) * 1.6 : 0.95) + 0.06);
        m.quad(P(0.2, -0.05), P(0.2, 0.05), P(0.62, 0.13), P(0.62, -0.13));
        m.quad(P(0.62, -0.13), P(0.62, 0.13), P(0.9, 0.03), P(0.9, -0.03));
      }
    }, { solid: false });
  }, 'dial');
  armParts(b, 1, d);
  armParts(b, -1, d);
  // ── 發光的裂縫：血量每少四分之一多一批 ──
  const wounds: readonly (readonly [kind: 'wound1' | 'wound2' | 'wound3' | 'wound4', t0: number, t1: number, a: number, w: number, seed: number])[] = [
    ['wound1', 0.05, 0.8, 0.55, 0.05, 31], ['wound1', 0.3, 0.95, 1.2, 0.045, 32],
    ['wound2', 0.02, 0.85, -0.45, 0.055, 33], ['wound2', 0.25, 0.9, -1.2, 0.05, 34], ['wound2', 0.4, 0.98, 0.85, 0.04, 35],
    ['wound3', 0, 0.95, 0.2, 0.06, 36], ['wound3', 0.1, 0.7, 0.95, 0.05, 37], ['wound3', 0.1, 0.7, -0.85, 0.05, 38],
    ['wound4', 0, 0.98, -0.15, 0.07, 39], ['wound4', 0, 0.9, -0.65, 0.06, 40], ['wound4', 0.2, 0.95, 1.45, 0.05, 41],
  ];
  for (const [kind, t0, t1, a, w, seed] of wounds) b.part('chest', (m) => crackOn(m, U, { at: (t: number, ang: number, out = 0) => mantle.at(t, ang, out + 0.0012) }, t0, t1, a, w, seed, q(10, 16), 'bandLive'), kind);
  for (const [kind, x0, x1, seed] of [['wound3', 0.12, 0.19, 1], ['wound4', -0.06, -0.21, 2]] as const) b.part('head', (m) => {
    m.group('bandLive', () => {
      const n = 7;
      const px = (i: number): number => lerp(x0, x1, i / n) + 0.02 * Math.sin(i * 2.7 + seed);
      const py = (i: number): number => lerp(0.84, 0.14, i / n);
      const w = (i: number): number => 0.011 * Math.sin(Math.PI * Math.min(1, i / n + 0.15));
      const P = (k: number, e: number): V3 => at(px(k) + e * w(k), py(k), zf(px(k), py(k)) + 0.034);
      for (let i = 0; i < n; i++) m.quad(P(i + 1, -1), P(i + 1, 1), P(i, 1), P(i, -1));
    }, { solid: false });
  }, kind);
  return b.build();
}

export const FROST_TITAN: TitanSpec = {
  id: 'frostVein',
  mesh: frostMesh,
  joints: FROST_JOINTS,
  dialColor: [0.42, 0.82, 1],
  // 冰藍。
  crackColor: [0.2, 0.45, 0.62],
  capsules: [
    { bone: 'head', a: [0, 28, -42], b: [0, 34, -38.5], r: 6 },
    { bone: 'chest', a: [-15, 21, -55], b: [15, 21, -55], r: 11 },
    { bone: 'root', a: [-25.7, 14, -60], b: [-25.7, 54, -60], r: 5 },
    { bone: 'root', a: [25.7, 14, -60], b: [25.7, 40, -60], r: 5 },
    ...([1, -1] as const).flatMap((s) => {
      const S = s > 0 ? 'L' : 'R';
      return [
        { bone: `upper${S}` as const, a: side(SHOULDER, s), b: side(ELBOW, s), r: 5 },
        { bone: `fore${S}` as const, a: side(ELBOW, s), b: s > 0 ? WRIST_L : WRIST_R, r: 4 },
      ];
    }),
    { bone: 'handL', a: [6, 18.4, -33.2], b: [-4, 18.2, -32.2], r: 1.3 },
    { bone: 'handR', a: [-6, 20.3, -34], b: [4, 19.8, -33], r: 1.3 },
  ],
  bounds: { center: [0, 32, -50], radius: 60 },
};

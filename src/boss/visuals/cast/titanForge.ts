// 鑄核巨像的神軀（M7-16）：鍛者的模仿品。從牆外的爐床裡站起身，右手高舉巨錘，左手按著牆頂；背後是爐膛的石拱。
// 輪廓沿用鍛者（colossus.ts 的 SMITH、錨點站終端的剪影）：額前的砧角、盔脊、鐵鬚、兩層肩甲、舉過頭的錘。
// 和守門者（張開雙臂與星盤）、霜脈（收攏低垂）的剪影不同：這一尊左右不對稱、重心低、一側高高舉起。
// 座標見 TitanFigure.ts：原點在競技場中央的地板，+z 朝入口。牆內面在 z = −30，牆頂 y = 16；牆頂正中央（|x| ≤ 8）沒有構件，留給左手。
import type { P3, TitanJoints, TitanSpec } from '@/boss/visuals/titan/TitanFigure';
import { TitanMeshBuilder, type TitanMeshData } from '@/boss/visuals/titan/titanMesh';
import { limb } from '@/boss/visuals/gatekeeper/titanGate';
import { body, bodySurface, crackOn, hand, head, headFrame, hoop, type Detail, type Fold, type HeadPose, type Key } from '@/world/ruins/figure';
import { RAD, TAU, frame, frameAlong, lathe, lerp, loft, mad, mul, norm, sub, toFrame, tube, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';
import { bandPanel, glyphRelief, rectRing } from '@/world/ruins/profiles';
import { VISTA_PALETTES, type VistaPalette } from '@/world/vista/palette';

const U = 100;
const u = (x: number, y: number, z: number): V3 => [x / U, y / U, z / U];

const SHOULDER_L: P3 = [21.5, 27.5, -51];
const ELBOW_L: P3 = [27, 21.5, -39];
/** 左手按在牆頂正中偏左。 */
const WRIST_L: P3 = [12.5, 19.2, -33.6];
const SHOULDER_R: P3 = [-21.5, 27.5, -51];
const ELBOW_R: P3 = [-37, 31, -47];
const WRIST_R: P3 = [-31, 45, -45];
const HEAD_AT: P3 = [0, 28, -48.5];
const HEAD_H = 14;
/** 背後石拱的圓心（綁在 root：身體動的時候爐膛不動）。 */
const HEARTH: P3 = [0, 20, -64];
const HEARTH_R = 31;

export const FORGE_JOINTS: TitanJoints = {
  chest: [0, 12, -58], head: HEAD_AT, dial: HEARTH,
  shoulderL: SHOULDER_L, elbowL: ELBOW_L, wristL: WRIST_L,
  shoulderR: SHOULDER_R, elbowR: ELBOW_R, wristR: WRIST_R,
};
/** 錘頭的中心（右手的座標；特效與連結線用）。 */
export const HAMMER_HEAD: V3 = [-26.5, 64, -43.5];

const PALETTE: VistaPalette = { ...VISTA_PALETTES.forgeWorks!, stone: [0x574a43, 'stone'], core: [0x443a35, 'rock'], plate: [0x4c4441, 'metal'], brass: [0x7a5a38, 'metal'], steel: [0x2f2b2a, 'metal'], shade: [0x1c1817, 'rock'], motif: [0x5e5049, 'metal'] };

const CHEST: readonly Key[] = [
  { c: u(0, 0, -64), a: 0.19, b: 0.15, e: 2.7, fold: 0.05 },
  { c: u(0, 11, -61), a: 0.175, b: 0.14, e: 2.7, fold: 0.03 },
  { c: u(0, 20, -56.5), a: 0.215, b: 0.145, e: 2.9, fold: 0 },
  { c: u(0, 27, -53), a: 0.215, b: 0.125, e: 2.8, fold: 0 },
  { c: u(0, 31, -50), a: 0.11, b: 0.085, e: 2.3, fold: 0 },
];
/** 皮圍裙一樣的胸甲。 */
const MANTLE: readonly Key[] = [
  { c: u(0, 16.5, -56.5), a: 0.235, b: 0.165, e: 2.8, fold: 0.03 },
  { c: u(0, 23, -54.2), a: 0.25, b: 0.155, e: 2.8, fold: 0.02 },
  { c: u(0, 28.6, -51.6), a: 0.215, b: 0.125, e: 2.6, fold: 0 },
  { c: u(0, 32, -49.4), a: 0.1, b: 0.085, e: 2.2, fold: 0 },
];
const CHEST_FOLD: Fold = { count: 9, phase: 0.2 };
const HEAD: HeadPose = { at: u(...HEAD_AT), h: HEAD_H / U, pitch: 14, yaw: -6, hood: false };

/** 沿 a → b 的一道箍。 */
function band(m: RuinMesh, slot: RuinSlot, a: V3, b: V3, t: number, r: number, h: number, sides: number): void {
  const L = Math.hypot(...sub(b, a));
  lathe(m, slot, [[r - 0.7, t * L - h / 2], [r, t * L - h * 0.36], [r, t * L + h * 0.36], [r - 0.7, t * L + h / 2]], sides, { frame: frameAlong(a, b, [0, 0, 1]), crease: 30, capA: false, capB: false });
}

/** 頭盔：盔脊、額前往兩側挑起的砧角、護頸、三層鐵鬚。 */
function helm(m: RuinMesh, at: (x: number, y: number, z: number) => V3, d: Detail): void {
  const fin = d === 2 ? [-14, 2, 18, 34, 50, 66, 84, 104, 135] : [-14, 18, 50, 84, 135];
  loft(m, 'plate', fin.map((deg) => {
    const a = deg * RAD;
    const [cs, sn] = [Math.cos(a), Math.sin(a)];
    const out = 0.62 + 0.1 * sn - (deg > 100 ? 0.08 : 0);
    const p = (x: number, r: number): V3 => at(x, 0.58 + sn * r * 0.95, cs * r - 0.02);
    return [p(-0.075, 0.34), p(-0.05, out), p(0.05, out), p(0.075, 0.34)];
  }), { crease: 30 });
  for (const s of [-1, 1]) {
    // 砧角：從眉心往外、往上，收成尖。
    const horn = ([[0.03, 0.66, 0.44, 0.085, 0.07], [0.3, 0.7, 0.4, 0.09, 0.08], [0.55, 0.8, 0.27, 0.065, 0.06], [0.78, 0.98, 0.13, 0.03, 0.03], [0.88, 1.12, 0.05, 0.006, 0.006]] as const).map(([x, y, z, h, w]) => {
      const q: V3[] = [at(s * x, y - h, z - w), at(s * x, y - h * 0.6, z + w), at(s * x, y + h * 0.7, z + w * 0.8), at(s * x, y + h, z - w)];
      return s > 0 ? q : q.reverse();
    });
    loft(m, 'motif', horn, { crease: 34 });
    // 護頸：往外張開接到肩上。
    const neck = ([[0.74, 0.3, 0.02], [0.45, 0.37, 0.05], [0.16, 0.42, 0.05], [-0.1, 0.62, 0.06]] as const).map(([y, x, t]) => {
      const q: V3[] = [at(s * x, y, 0.3), at(s * (x + t), y, 0.24), at(s * (x + t), y, -0.26), at(s * x * 0.7, y, -0.42), at(s * x * 0.62, y, -0.36), at(s * (x - 0.03), y, -0.2)];
      return s > 0 ? q : q.reverse();
    });
    loft(m, 'plate', neck, { crease: 35 });
  }
  for (let i = 0; i < 4; i++) {
    const w = 0.27 - i * 0.05;
    const y = 0.12 - i * 0.17;
    loft(m, 'motif', [0, 1].map((k) => [at(-w * (1 - 0.25 * k), y - 0.21 * k, 0.4 + 0.04 * i), at(0, y - 0.27 * k, 0.47 + 0.04 * i), at(w * (1 - 0.25 * k), y - 0.21 * k, 0.4 + 0.04 * i), at(w * 0.8, y - 0.15 * k, 0.3), at(-w * 0.8, y - 0.15 * k, 0.3)]), { crease: 30 });
  }
}

/** 肩甲：三層疊下來的圓盾，邊緣包銅、一圈鉚釘。 */
function pauldron(m: RuinMesh, s: number, d: Detail): void {
  const n = d === 2 ? 26 : 14;
  for (const [k, r, dx, y] of [[0, 9.6, 5.5, 25.2], [1, 8.6, 3.2, 28.4], [2, 6.8, 0.6, 31]] as const) {
    const f = frame([s * (22 + dx), y, -51.5], 0, 0, -s * (38 - k * 7));
    lathe(m, k % 2 ? 'motif' : 'plate', [[r * 1.02, -3.4], [r, -1.4], [r * 0.84, 1.4], [r * 0.5, 3.2], [r * 0.1, 3.9]], n, { frame: f, crease: 45, capA: false });
    lathe(m, 'brass', [[r * 0.98, -3.8], [r * 1.07, -3.6], [r * 1.07, -2.7], [r * 0.98, -2.5]], n, { frame: f, capA: false, capB: false, crease: 30 });
    if (d === 2 || k === 0) for (let i = 0; i < (d === 2 ? 14 : 7); i++) {
      const a = (i / (d === 2 ? 14 : 7)) * TAU;
      const o = toFrame(f, Math.cos(a) * r * 0.94, -0.7, Math.sin(a) * r * 0.94);
      lathe(m, 'brass', [[0.5, 0], [0.4, 0.45], [0.05, 0.6]], 5, { frame: frameAlong(o, mad(o, norm(sub(o, f.o)), 1)), capA: false });
    }
  }
}

/** 巨錘：柄穿過拳頭；一端方頭、一端漸尖，兩道銅箍、一塊字板；方頭的面上留著餘熱。 */
function hammer(m: RuinMesh, live: boolean, d: Detail): void {
  const h0: V3 = [WRIST_R[0] - 1.6, WRIST_R[1] - 10, WRIST_R[2] + 1];
  const h1 = HAMMER_HEAD;
  const f = frameAlong(h0, h1, [0, 0, 1]);
  const L = Math.hypot(...sub(h1, h0));
  // 錘頭沿柄的垂直方向（正面看是左右）。
  const at = (x: number, y: number, z: number): V3 => [0, 1, 2].map((c) => h0[c]! + f.z[c]! * x + f.y[c]! * (L + y) + f.x[c]! * z) as unknown as V3;
  const sq = (x: number, r: number, c = 0.24): V3[] => ([[1, 1 - c], [1 - c, 1], [-1 + c, 1], [-1, 1 - c], [-1, -1 + c], [-1 + c, -1], [1 - c, -1], [1, -1 + c]] as const).map(([y, z]) => at(x, y * r, z * r));
  if (live) {
    m.group('bandLive', () => {
      const P = (y: number, z: number): V3 => at(10.75, y, z);
      for (const y of [-2.4, 0, 2.4]) m.quad(P(y - 0.22, -2.9), P(y + 0.22, -2.9), P(y + 0.22, 2.9), P(y - 0.22, 2.9));
    }, { solid: false });
    return;
  }
  tube(m, 'steel', [h0, mad(h0, sub(h1, h0), 0.5), h1], 1.05, d === 2 ? 12 : 8, { crease: 60 });
  for (const t of [0.18, 0.62]) band(m, 'brass', h0, h1, t, 1.5, 1.3, d === 2 ? 12 : 8);
  loft(m, 'stone', ([[-13, 1.4], [-10, 3.1], [-5, 3.9], [-4.4, 4.7], [4.2, 4.7], [4.8, 4], [8, 4.8], [10, 4.8], [10.7, 4.1]] as const).map(([x, r]) => sq(x, r)), { crease: 28 });
  for (const x of [-7.6, 6]) loft(m, 'brass', [x, x + 1.3].map((q) => sq(q, 4.9)), { crease: 30 });
  bandPanel(m, { o: at(0, 0, 4.74), x: f.z, y: f.y, z: f.x }, 7.4, 4, 2);
}

function forgeMesh(detail: 1 | 2): TitanMeshData {
  const b = new TitanMeshBuilder(PALETTE);
  const d: Detail = detail;
  const q = <T,>(one: T, two: T): T => (detail === 2 ? two : one);
  const mantle = bodySurface(MANTLE, CHEST_FOLD);
  // ── 爐床的石拱：一塊一塊的拱石，內緣一道暗火 ──
  const ARCH0 = -0.12;
  const n = q(15, 21);
  const at = (a: number, r: number, z: number): V3 => [HEARTH[0] + Math.cos(a) * r, HEARTH[1] + Math.sin(a) * r, HEARTH[2] + z];
  b.part('root', (m) => {
    for (let i = 0; i < n; i++) {
      const [a0, a1] = [lerp(ARCH0, Math.PI - ARCH0, (i + 0.03) / n), lerp(ARCH0, Math.PI - ARCH0, (i + 0.97) / n)];
      const key = i === (n - 1) / 2;
      const [r0, r1, zf] = [HEARTH_R - (key ? 1.6 : 0), HEARTH_R + (key ? 9 : 6 + (i % 2) * 0.9), key ? 3.4 : 2.2 + (i % 2) * 0.5];
      const k = q(1, 3);
      const ring = (z: number, e: number): V3[] => {
        const pts: V3[] = [];
        for (let j = 0; j <= k; j++) pts.push(at(lerp(a0, a1, j / k), r1 - e, z));
        for (let j = k; j >= 0; j--) pts.push(at(lerp(a0, a1, j / k), r0 + e, z));
        return pts;
      };
      loft(m, i % 3 === 1 ? 'plate' : 'stone', [ring(-3, 0), ring(zf - 0.5, 0), ring(zf, 0.5)], { crease: 24, capA: false });
    }
    // 拱腳的兩根煙道，一高一低、頂上收口。
    for (const [s, top] of [[-1, 34], [1, 46]] as const) {
      const x = s * (HEARTH_R + 3.2);
      const ring = (y: number, e: number): V3[] => rectRing(5.2 + e, 4.6 + e, 0.8, y, { o: [x, 0, HEARTH[2]], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
      loft(m, 'stone', [ring(4, 0), ring(top - 3, -0.6), ring(top - 2.8, 0.6), ring(top - 1.2, 0.6), ring(top - 1, -0.4), ring(top, -0.9)], { capA: false, crease: 30 });
      for (const y of [top * 0.55, top * 0.75]) loft(m, 'steel', [ring(y, -0.4), ring(y + 0.1, 0.35), ring(y + 1.3, 0.35), ring(y + 1.4, -0.4)], { capA: false, capB: false, crease: 30 });
    }
  });
  b.part('root', (m) => {
    m.group('bandLive', () => {
      const k = q(36, 72);
      for (let i = 0; i < k; i++) {
        if (i % 4 === 3) continue;
        const [a0, a1] = [lerp(0.02, Math.PI - 0.02, i / k), lerp(0.02, Math.PI - 0.02, (i + 0.9) / k)];
        m.quad(at(a1, HEARTH_R + 0.35, 2.85), at(a0, HEARTH_R + 0.35, 2.85), at(a0, HEARTH_R + 1.05, 2.85), at(a1, HEARTH_R + 1.05, 2.85));
      }
    }, { solid: false });
  }, 'dial');
  // ── 胸、胸甲、肩甲 ──
  b.part('chest', (m) => {
    body(m, U, CHEST, CHEST_FOLD, q(28, 56), q(7, 13), { capA: false });
    body(m, U, MANTLE, CHEST_FOLD, q(32, 68), q(6, 12), { capA: false, capB: true, slot: 'motif' });
    hoop(m, U, 'brass', mantle, 0.04, 0.012, 0.006, q(36, 72));
    hoop(m, U, 'steel', mantle, 0.42, 0.014, 0.004, q(36, 72));
    // 胸前的爐門：圓拱的鐵門，橫著三道爐條。
    const c = mul(mantle.at(0.3, 0, 0.004), U);
    const f = frame([c[0], c[1] - 4, c[2] + 0.4], 0, 14);
    const arch = (k: number, z: number): V3[] => Array.from({ length: q(12, 20) + 1 }, (_, i) => {
      const a = lerp(0, Math.PI, i / q(12, 20));
      return toFrame(f, Math.cos(a) * 5.4 * k, 3.5 + Math.sin(a) * 4.6 * k, z);
    }).concat([toFrame(f, -5.4 * k, -1.5 * k, z), toFrame(f, 5.4 * k, -1.5 * k, z)]);
    loft(m, 'steel', [arch(1.1, -2), arch(1.1, 0.8), arch(0.94, 1.1)], { crease: 30, capA: false });
    for (const y of [0.4, 2.8, 5.2]) loft(m, 'plate', [-1, 1].map((s) => [toFrame(f, s * 4.6, y - 0.4, 1), toFrame(f, s * 4.6, y - 0.4, 1.7), toFrame(f, s * 4.6, y + 0.4, 1.7), toFrame(f, s * 4.6, y + 0.4, 1)]).reverse(), { crease: 20 });
    pauldron(m, 1, d);
    pauldron(m, -1, d);
    crackOn(m, U, mantle, 0.1, 0.9, 0.9, 0.04, 12, q(8, 14));
    crackOn(m, U, mantle, 0.2, 0.95, -0.7, 0.04, 13, q(8, 14));
  });
  // ── 頭 ──
  const H = headFrame(HEAD);
  const hat = (x: number, y: number, z: number): V3 => mul(H(x, y, z), U);
  const zf = (x: number, y: number): number => 0.405 - 0.55 * x * x - 0.1 * (y - 0.55) ** 2 - (y < 0.4 ? (0.4 - y) * 0.16 : 0) + 0.035 + 0.02 * (1 - Math.abs(x) / 0.27);
  b.part('head', (m) => {
    head(m, U, HEAD, d);
    helm(m, hat, d);
    const o = hat(0, 0.8, 0.62);
    const x = norm(sub(hat(1, 0.8, 0.62), o));
    const y = norm(sub(hat(0, 1.8, 0.62), o));
    glyphRelief(m, 'brass', { o, x, y, z: [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]] }, 'smith', 0, HEAD_H * 0.15, HEAD_H * 0.02, false, q(8, 14));
  });
  b.part('head', (m) => {
    m.group('bandLive', () => {
      const k = 8;
      for (let i = 0; i < k; i++) {
        const [a, c] = [lerp(-0.225, 0.225, i / k), lerp(-0.225, 0.225, (i + 1) / k)];
        if (Math.abs(a + c) < 0.06) continue;
        const y0 = (x: number): number => 0.5 + 0.05 * Math.abs(x);
        m.quad(hat(a, y0(a), zf(a, 0.5) + 0.012), hat(c, y0(c), zf(c, 0.5) + 0.012), hat(c, y0(c) + 0.042, zf(c, 0.54) + 0.012), hat(a, y0(a) + 0.042, zf(a, 0.54) + 0.012));
      }
    }, { solid: false });
  }, 'eye');
  // ── 手臂：粗壯、裸露，護腕是鐵箍 ──
  const sides = q(12, 18);
  for (const [S, sh, el, wr] of [['L', SHOULDER_L, ELBOW_L, WRIST_L], ['R', SHOULDER_R, ELBOW_R, WRIST_R]] as const) {
    b.part(`upper${S}`, (m) => {
      limb(m, 'stone', sh, el, [[-0.05, 5.4, 5.6], [0.22, 6.2, 6.1], [0.55, 5.6, 5.4], [0.85, 4.5, 4.5], [1.03, 4.3, 4.3]], sides);
      band(m, 'steel', sh, el, 0.62, 6, 2, sides);
    });
    b.part(`fore${S}`, (m) => {
      lathe(m, 'plate', [[0.3, -5], [2.6, -4.5], [4.6, -2.4], [5.2, 0], [4.8, 2.4]], sides, { frame: frameAlong(el, wr, [0, 0, 1]), crease: 40 });
      limb(m, 'stone', el, wr, [[0, 4.4, 4.4], [0.3, 5.1, 4.9], [0.62, 4.4, 4.1], [0.97, 3.1, 2.8]], sides);
      for (const [t, r] of [[0.52, 5.3], [0.68, 4.9], [0.84, 4.4]] as const) band(m, t === 0.68 ? 'brass' : 'steel', el, wr, t, r, 1.7, sides);
    });
  }
  b.part('handL', (m) => {
    hand(m, U, { wrist: u(...WRIST_L), dir: norm([-1, -0.13, 0.22]), palm: [0, -1, 0], curl: 12, spread: 0.42, thumb: 1 }, 0.135, 2);
    lathe(m, 'steel', [[2.4, -1.1], [3.4, -0.8], [3.4, 0.8], [2.6, 1.1]], 16, { frame: frameAlong(WRIST_L, mad(WRIST_L, [-1, -0.13, 0.22], 1), [0, 0, 1]), crease: 30 });
  });
  b.part('handR', (m) => {
    // 拳頭握著錘柄：手背朝外，四指往前繞過柄。
    hand(m, U, { wrist: u(...WRIST_R), dir: norm([0.1, 1, 0.1]), palm: [0.25, 0, 1], curl: 78, spread: 0.05, thumb: 1 }, 0.125, 2);
    lathe(m, 'steel', [[2.4, -1.1], [3.4, -0.8], [3.4, 0.8], [2.6, 1.1]], 16, { frame: frameAlong(WRIST_R, mad(WRIST_R, [0.1, 1, 0.1], 1), [0, 0, 1]), crease: 30 });
    hammer(m, false, d);
  });
  b.part('handR', (m) => hammer(m, true, d), 'dial');
  // ── 裂縫：血量每少四分之一多一批 ──
  const wounds: readonly (readonly [kind: 'wound1' | 'wound2' | 'wound3' | 'wound4', t0: number, t1: number, a: number, w: number, seed: number])[] = [
    ['wound1', 0.05, 0.8, 0.62, 0.05, 31], ['wound1', 0.3, 0.95, 1.2, 0.045, 32],
    ['wound2', 0.02, 0.85, -0.6, 0.055, 33], ['wound2', 0.25, 0.9, -1.2, 0.05, 34], ['wound2', 0.45, 0.98, 0.85, 0.04, 35],
    ['wound3', 0.45, 0.98, 0.2, 0.06, 36], ['wound3', 0.1, 0.7, 1, 0.05, 37], ['wound3', 0.1, 0.7, -0.9, 0.05, 38],
    ['wound4', 0.45, 0.98, -0.2, 0.07, 39], ['wound4', 0, 0.9, -0.75, 0.06, 40], ['wound4', 0.2, 0.95, 1.45, 0.05, 41],
  ];
  for (const [kind, t0, t1, a, w, seed] of wounds) b.part('chest', (m) => crackOn(m, U, { at: (t: number, ang: number, out = 0) => mantle.at(t, ang, out + 0.0012) }, t0, t1, a, w, seed, q(10, 16), 'bandLive'), kind);
  for (const [kind, x0, x1, seed] of [['wound3', 0.12, 0.19, 1], ['wound4', -0.08, -0.21, 2]] as const) b.part('head', (m) => {
    m.group('bandLive', () => {
      const k = 6;
      const px = (i: number): number => lerp(x0, x1, i / k) + 0.018 * Math.sin(i * 2.7 + seed);
      const py = (i: number): number => lerp(0.48, 0.14, i / k);
      const w = (i: number): number => 0.011 * Math.sin(Math.PI * Math.min(1, i / k + 0.15));
      const P = (i: number, e: number): V3 => hat(px(i) + e * w(i), py(i), zf(px(i), py(i)) + 0.01);
      for (let i = 0; i < k; i++) m.quad(P(i + 1, -1), P(i + 1, 1), P(i, 1), P(i, -1));
    }, { solid: false });
  }, kind);
  return b.build();
}

export const FORGE_TITAN: TitanSpec = {
  id: 'castColossus',
  mesh: forgeMesh,
  joints: FORGE_JOINTS,
  // 爐拱的內緣與錘面的餘熱：暗熔金。
  dialColor: [0.62, 0.23, 0.05],
  crackColor: [0.38, 0.12, 0.03],
  capsules: [
    { bone: 'head', a: [0, 30, -48], b: [0, 38, -46], r: 6 },
    { bone: 'chest', a: [-15, 22, -55], b: [15, 22, -55], r: 11.5 },
    { bone: 'chest', a: [24, 27, -51.5], b: [27, 26, -51.5], r: 8.5 },
    { bone: 'chest', a: [-24, 27, -51.5], b: [-27, 26, -51.5], r: 8.5 },
    { bone: 'upperL', a: SHOULDER_L, b: ELBOW_L, r: 5.4 },
    { bone: 'foreL', a: ELBOW_L, b: WRIST_L, r: 4.4 },
    { bone: 'handL', a: [10, 19, -33.2], b: [2, 18, -31.6], r: 1.7 },
    { bone: 'upperR', a: SHOULDER_R, b: ELBOW_R, r: 5.4 },
    { bone: 'foreR', a: ELBOW_R, b: WRIST_R, r: 4.4 },
    { bone: 'handR', a: [-31.8, 47, -44.6], b: HAMMER_HEAD, r: 1.8 },
    { bone: 'handR', a: [HAMMER_HEAD[0] - 7, HAMMER_HEAD[1], HAMMER_HEAD[2]], b: [HAMMER_HEAD[0] + 7, HAMMER_HEAD[1], HAMMER_HEAD[2]], r: 5 },
    { bone: 'root', a: [HEARTH[0] - 34, 24, -64], b: [HEARTH[0] - 23, 47, -64], r: 3.6 },
    { bone: 'root', a: [HEARTH[0] - 23, 47, -64], b: [0, 55, -64], r: 3.6 },
    { bone: 'root', a: [0, 55, -64], b: [HEARTH[0] + 23, 47, -64], r: 3.6 },
    { bone: 'root', a: [HEARTH[0] + 23, 47, -64], b: [HEARTH[0] + 34, 24, -64], r: 3.6 },
  ],
  bounds: { center: [0, 32, -50], radius: 64 },
};

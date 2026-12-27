// 守門者的神軀（M7-15）：持環者的模仿品。從入口對面的牆外俯身，雙手扶著左右兩側的牆頂，背後是缺了一角的大星盤。
// 輪廓沿用持環者（colossus.ts、錨點站終端的剪影）：兜帽、水平眼縫、披肩的 V 形下緣、缺角的環；多了拼接的甲片與裂痕——它是照著神像拼出來的。
// 座標見 TitanFigure.ts：原點在競技場中央的地板，+z 朝入口。牆內面在 z = −30、|x| = 30，牆頂 y = 16。
import { buildRuin } from '@/world/ruins/catalog';
import { bodySurface, body, crackOn, hand, head, hoop, type Detail, type Fold, type Key } from '@/world/ruins/figure';
import { brokenRing, fracture, fractureCap } from '@/world/ruins/fracture';
import { TAU, frame, frameAlong, lathe, lerp, loft, mad, mul, norm, sub, toFrame, tube, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';
import { glyphRelief, rebar } from '@/world/ruins/profiles';
import { TitanMeshBuilder, type TitanMeshData } from '@/boss/visuals/titan/titanMesh';
import type { P3, TitanJoints, TitanSpec } from '@/boss/visuals/titan/TitanFigure';
import { VISTA_PALETTES, type VistaPalette } from '@/world/vista/palette';

const U = 100;
const u = (x: number, y: number, z: number): V3 => [x / U, y / U, z / U];
const side = (p: P3, s: number): P3 => [p[0] * s, p[1], p[2]];

/** 右側（+x）的關節；左側鏡射。 */
const SHOULDER: P3 = [26, 26.5, -53];
const ELBOW: P3 = [48, 29, -38];
const WRIST: P3 = [41.5, 21.2, -19];
const HEAD_AT: P3 = [0, 26.5, -47];
const HEAD_H = 14.5;
export const GATE_DIAL = { at: [0, 41, -60] as P3, radius: 21, gap: [28, 74] as const };

export const GATE_JOINTS: TitanJoints = {
  chest: [0, 14, -62],
  head: HEAD_AT,
  dial: GATE_DIAL.at,
  shoulderL: side(SHOULDER, 1),
  elbowL: side(ELBOW, 1),
  wristL: side(WRIST, 1),
  shoulderR: side(SHOULDER, -1),
  elbowR: side(ELBOW, -1),
  wristR: side(WRIST, -1),
};

const PALETTE: VistaPalette = { ...VISTA_PALETTES.skyCity!, stone: [0xa79a84, 'stone'], core: [0x6f6354, 'rock'], plate: [0x8d8474, 'stone'], brass: [0x8f6c34, 'metal'], steel: [0x47423c, 'metal'], shade: [0x241f1e, 'rock'] };

const CHEST: readonly Key[] = [
  { c: u(0, 4, -72), a: 0.17, b: 0.13, e: 2.5, fold: 0.12 },
  { c: u(0, 13, -66), a: 0.19, b: 0.13, e: 2.5, fold: 0.09 },
  { c: u(0, 20, -60), a: 0.235, b: 0.13, e: 2.6, fold: 0.04 },
  { c: u(0, 25, -56.5), a: 0.24, b: 0.115, e: 2.6, fold: 0.01 },
  { c: u(0, 28.4, -53), a: 0.14, b: 0.085, e: 2.3, fold: 0 },
  { c: u(0, 30, -51), a: 0.07, b: 0.06, e: 2, fold: 0 },
];
const MANTLE: readonly Key[] = [
  { c: u(0, 17.5, -58.5), a: 0.315, b: 0.175, e: 2.2, fold: 0.15 },
  { c: u(0, 22.5, -57), a: 0.32, b: 0.16, e: 2.3, fold: 0.1 },
  { c: u(0, 27.2, -54.5), a: 0.27, b: 0.13, e: 2.3, fold: 0.05 },
  { c: u(0, 30.2, -52), a: 0.15, b: 0.1, e: 2.2, fold: 0.02 },
  { c: u(0, 32, -50.6), a: 0.085, b: 0.08, e: 2, fold: 0 },
];
const COWL: readonly Key[] = [
  { c: u(0, 27.6, -52), a: 0.15, b: 0.12, e: 2.1, fold: 0.13 },
  { c: u(0, 30.4, -51), a: 0.115, b: 0.1, e: 2.1, fold: 0.09 },
  { c: u(0, 33.6, -51), a: 0.088, b: 0.082, e: 2, fold: 0.05 },
  { c: u(0, 37, -52), a: 0.07, b: 0.06, e: 2, fold: 0 },
];
const CHEST_FOLD: Fold = { count: 13, phase: 0.6 };
const MANTLE_FOLD: Fold = { count: 15, phase: 0.9, dip: 0.075 };

/** 沿 a → b 的一段肢體：t → 半徑（左右、前後），slot 石；ring 數 rows。 */
export function limb(m: RuinMesh, slot: RuinSlot, a: V3, b: V3, radii: readonly (readonly [t: number, rx: number, rz: number])[], sides: number, e = 2.6): void {
  const f = frameAlong(a, b, [0, 0, 1]);
  const L = Math.hypot(...sub(b, a));
  loft(m, slot, radii.map(([t, rx, rz]) => Array.from({ length: sides }, (_, i) => {
    const w = (i / sides) * TAU;
    const [c, s] = [Math.cos(w), Math.sin(w)];
    const p = 2 / e;
    return toFrame(f, Math.sign(c) * Math.abs(c) ** p * rx, t * L, Math.sign(s) * Math.abs(s) ** p * rz);
  })), { crease: 42 });
}

/** 一片肩甲：橢球面的一塊殼，邊緣包黃銅。c = 中心、r = 半徑、往外側傾。 */
function pauldron(m: RuinMesh, c: V3, r: V3, tilt: number, s: number, d: Detail, from: number, to: number): void {
  const f = frame(c, 0, 0, -tilt * s);
  const cols = d === 2 ? 26 : 16;
  const rows = d === 2 ? 7 : 5;
  const at = (j: number, i: number, k: number): V3 => {
    const v = lerp(from, to, j / rows);
    const w = (i / cols) * TAU;
    // 前後兩側往下垂，左右較短：看起來是一片披下來的甲。
    const lift = 0.16 * Math.cos(w * 2) * (1 - j / rows);
    return toFrame(f, Math.cos(w) * Math.cos(v + lift) * r[0] * k, Math.sin(v + lift) * r[1] * k, Math.sin(w) * Math.cos(v + lift) * r[2] * k);
  };
  const rings: V3[][] = [];
  rings.push(Array.from({ length: cols }, (_, i) => at(0, i, 0.86)));
  for (let j = 0; j <= rows; j++) rings.push(Array.from({ length: cols }, (_, i) => at(j, i, 1)));
  loft(m, 'plate', rings, { crease: 38, capA: false });
  const rim: V3[] = Array.from({ length: cols + 1 }, (_, i) => at(0, i % cols, 1.01));
  tube(m, 'brass', rim, r[0] * 0.034, d === 2 ? 6 : 4, { crease: 80 });
}

/** 一隻手臂的靜止姿勢：上臂、護肘與前臂、袖子、手。 */
function armParts(b: TitanMeshBuilder, s: number, d: Detail): void {
  const S = s > 0 ? 'L' : 'R';
  const [sh, el, wr] = [side(SHOULDER, s), side(ELBOW, s), side(WRIST, s)];
  const sides = d === 2 ? 18 : 12;
  b.part(`upper${S}`, (m) => {
    limb(m, 'stone', sh, el, [[-0.02, 5.4, 5.6], [0.2, 5.6, 5.6], [0.5, 4.9, 4.9], [0.8, 4.2, 4.3], [0.96, 3.7, 3.8]], sides);
    for (const [t, r] of [[0.42, 5.4], [0.74, 4.75]] as const) {
      const f = frameAlong(sh, el, [0, 0, 1]);
      const L = Math.hypot(...sub(el, sh));
      lathe(m, 'brass', [[r - 0.7, t * L - 0.5], [r, t * L - 0.36], [r, t * L + 0.36], [r - 0.7, t * L + 0.5]], sides, { frame: f, crease: 30, capA: false, capB: false });
    }
    // 手肘裡面的斷面：前臂掉下去之後才看得到。
    const f = frameAlong(sh, el, [0, 0, 1]);
    const L = Math.hypot(...sub(el, sh));
    const ring = (t: number, r: number): V3[] => Array.from({ length: 14 }, (_, i) => toFrame(f, Math.cos((i / 14) * TAU) * r, t * L, -Math.sin((i / 14) * TAU) * r));
    const last = ring(1.02, 3.2);
    const fr = fracture(last, 70 + s, 0.9, 3);
    loft(m, 'core', [ring(0.9, 3.6), brokenRing(last, f.y, fr)], { capB: false, crease: 40 });
    fractureCap(m, last, f.y, fr);
    for (let i = 0; i < 6; i++) rebar(m, mad(toFrame(f, 0, 0.9 * L, 0), [Math.cos(i), Math.sin(i * 2.1), Math.sin(i)], 1.6), f.y, 3 + (i % 3) * 0.9, 0.13, [Math.cos(i * 2), -0.5, Math.sin(i * 2)]);
  });
  b.part(`fore${S}`, (m) => {
    // 護肘：一顆圓盤加上往後的尖。
    const f = frameAlong(el, wr, [0, 0, 1]);
    const L = Math.hypot(...sub(wr, el));
    lathe(m, 'plate', [[0.2, -5.2], [2.4, -4.6], [4.5, -2.4], [5.1, 0], [4.7, 2.4], [4, 3.4]], sides, { frame: f, crease: 40 });
    lathe(m, 'brass', [[4.2, 2.7], [4.9, 3], [4.9, 3.7], [4.2, 4]], sides, { frame: f, crease: 30, capA: false, capB: false });
    limb(m, 'stone', el, wr, [[0.1, 3.9, 3.9], [0.35, 4.4, 4.3], [0.7, 3.7, 3.4], [0.98, 2.7, 2.4]], sides);
    // 三道箍與前臂外側的字板。
    for (const t of [0.5, 0.66, 0.82]) {
      const r = lerp(4.5, 3.3, (t - 0.4) / 0.5);
      lathe(m, 'brass', [[r - 0.6, t * L - 0.3], [r, t * L - 0.22], [r, t * L + 0.22], [r - 0.6, t * L + 0.3]], sides, { frame: f, crease: 30, capA: false, capB: false });
    }
    // 袖子：掛在前臂下面，往下垂到牆頂以下。
    const rows = d === 2 ? 7 : 5;
    const cols = d === 2 ? 22 : 14;
    const rings: V3[][] = [];
    for (let i = 0; i <= rows; i++) {
      const k = i / rows;
      const c = mad(el, sub(wr, el), lerp(-0.12, 0.78, k));
      const r = lerp(4.6, 5.4, k);
      const drop = lerp(3, 15, k ** 1.4);
      const dir = norm(sub(wr, el));
      const out: V3 = norm([-dir[2], 0, dir[0]]);
      rings.push(Array.from({ length: cols }, (_, q) => {
        const w = (q / cols) * TAU;
        const dn = Math.cos(w);
        const wob = 1 + 0.08 * Math.sin(w * 6 + i * 0.7) * k;
        const p = mad(mad(c, out, Math.sin(w) * r * wob * (1 - 0.3 * Math.max(0, dn) * k)), [0, -1, 0], dn * r * (dn < 0 ? 1.02 : 1));
        return mad(p, [0, -1, 0], Math.max(0, dn) ** 0.8 * drop * (0.88 + 0.12 * Math.sin(w * 5)));
      }));
    }
    loft(m, 'stone', rings, { crease: 60 });
    const mouth = rings[rows]!;
    tube(m, 'brass', [...mouth, mouth[0]!], 0.32, 4, { crease: 80 });
  });
  b.part(`hand${S}`, (m) => {
    const c = u(...wr);
    // 掌心朝下、手指越過牆頂，末節扣住內緣。
    hand(m, U, { wrist: c, dir: norm([-s, -0.2, 0.16]), palm: [0, -1, 0], curl: 15, spread: 0.32, thumb: s > 0 ? 1 : -1 }, 0.125, d === 2 ? 2 : 2);
    lathe(m, 'brass', [[2.3, -1], [3.2, -0.7], [3.2, 0.6], [2.4, 1]], 16, { frame: frameAlong(wr, mad(wr, [-s, -0.2, 0.16], 1), [0, 0, 1]), crease: 30 });
  });
}

function gateMesh(detail: 1 | 2): TitanMeshData {
  const b = new TitanMeshBuilder(PALETTE);
  const d: Detail = detail;
  const q = <T,>(one: T, two: T): T => (detail === 2 ? two : one);
  const chest = bodySurface(CHEST, CHEST_FOLD);
  const mantle = bodySurface(MANTLE, MANTLE_FOLD);
  // ── 胸、披肩、肩甲 ──
  b.part('chest', (m) => {
    body(m, U, CHEST, CHEST_FOLD, q(30, 60), q(8, 14), { capA: false });
    body(m, U, MANTLE, MANTLE_FOLD, q(40, 84), q(7, 14), { capA: false, capB: true });
    body(m, U, COWL, { count: 7, phase: 0.4, dip: 0.02 }, q(20, 40), q(4, 8), { capA: false, capB: false });
    hoop(m, U, 'brass', mantle, 0.03, 0.011, 0.005, q(44, 84));
    hoop(m, U, 'brass', mantle, 0.62, 0.007, 0.0035, q(36, 72));
    // 胸前的字板：三道浮雕的航跡字。
    for (const [i, x] of [-5.2, 0, 5.2].entries()) {
      const p = mul(chest.at(0.5, Math.atan2(x, 13) , 0.012), U);
      glyphRelief(m, 'brass', { o: [x, p[1] - 1.6, p[2] + 1.1], x: [1, 0, 0], y: [0, 0.94, -0.34], z: [0, 0.34, 0.94] }, 'ringbearer', 3 + i, 4.2, 0.5, false, q(8, 14));
    }
    for (const s of [-1, 1]) {
      pauldron(m, [s * 29.5, 26.8, -53], [10.5, 8.6, 10.5], 24, s, d, -0.5, 1.3);
      pauldron(m, [s * 27, 29.4, -53.2], [8.6, 7, 9], 20, s, d, -0.15, 1.35);
      // 肩上的小星盤（三顆鉚釘固定）。
      lathe(m, 'brass', [[3.6, 0], [3.6, 0.5], [2.8, 0.7], [2.6, 0.35], [1.2, 0.35], [1, 0.9], [0.1, 1]], q(18, 32), { frame: { o: [s * 32.5, 33.3, -51], ...axes([s * 0.45, 0.8, 0.4]) }, crease: 30 });
    }
    crackOn(m, U, mantle, 0.1, 0.9, 0.9, 0.04, 12, q(8, 14));
    crackOn(m, U, mantle, 0.2, 0.95, -0.7, 0.04, 13, q(8, 14));
  });
  // ── 頭 ──
  b.part('head', (m) => {
    const H = head(m, U, { at: u(...HEAD_AT), h: HEAD_H / U, pitch: 6, hood: true }, d);
    // 額頭的字、兜帽正中的稜。
    const o = mul(H(0, 0.72, 0.475), U);
    const x = norm(sub(mul(H(1, 0.72, 0.475), U), o));
    const y = norm(sub(mul(H(0, 1.72, 0.475), U), o));
    glyphRelief(m, 'brass', { o, x, y, z: [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]] }, 'ringbearer', 0, HEAD_H * 0.2, HEAD_H * 0.02, false, q(8, 14));
    tube(m, 'brass', Array.from({ length: 13 }, (_, i) => {
      const a = lerp(-2.3, 2.3, i / 12);
      const low = Math.max(0, Math.abs(a) - 1.5);
      return mul(H(Math.sin(a) * (0.4 + low * 0.14), 0.6 + Math.cos(a) * 0.5 - low * 0.12, 0.45 + 0.1 * Math.max(0, Math.cos(a)) - low * 0.22), U);
    }), HEAD_H * 0.022, 5, { crease: 80 });
  });
  // 眼縫：發光的一條，略凸出深色的槽。
  b.part('head', (m) => {
    const { at } = headAt();
    m.group('bandLive', () => {
      const n = 8;
      const z = (x: number): number => 0.405 - 0.55 * x * x + 0.035 + 0.02 * (1 - Math.abs(x) / 0.27) + 0.012;
      for (let i = 0; i < n; i++) {
        const [a, c] = [lerp(-0.225, 0.225, i / n), lerp(-0.225, 0.225, (i + 1) / n)];
        m.quad(at(a, 0.503, z(a)), at(c, 0.503, z(c)), at(c, 0.543, z(c)), at(a, 0.543, z(a)));
      }
    }, { solid: false });
  }, 'eye');
  // ── 星盤：外圈缺一角，內圈反向轉 ──
  const [dx, dy, dz] = GATE_DIAL.at;
  const at = (o: number): number[] => [1, 0, 0, dx, 0, 1, 0, dy, 0, 0, 1, dz + o];
  const ring = (radius: number, width: number, depth: number, from: number, to: number, ticks: number, spokes: number, relief: boolean) =>
    buildRuin({ kind: 'ring', params: { radius, width, depth, from, to, band: 'none', ticks, relief, spokes }, theme: 'skyCity', seed: 3 }, { detail: 2, density: 1, part: 'main' } as never).parts;
  const [g0, g1] = GATE_DIAL.gap;
  b.add('dial', ring(GATE_DIAL.radius, 3, 1.5, g1, g0 + 360, 72, 0, true), at(0));
  b.add('dialIn', ring(GATE_DIAL.radius - 5, 1.1, 0.9, 200, 200 + 300, 36, 0, false), at(0.6));
  b.add('dial', ring(GATE_DIAL.radius - 9, 1.6, 1, 0, 360, 24, 8, false), at(-0.8));
  b.part('dial', (m) => {
    // 十二道刻度光。
    m.group('bandLive', () => {
      for (let i = 0; i < 48; i++) {
        const a = ((i + 0.5) / 48) * 360;
        if (a > g0 - 3 && a < g1 + 3) continue;
        const big = i % 4 === 0;
        const w = big ? 0.24 : 0.12;
        const [c, s] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
        const p = (r: number, k: number): V3 => [dx + c * r - s * k, dy + s * r + c * k, dz + 0.83];
        const r0 = GATE_DIAL.radius - (big ? 1.1 : 0.7);
        const r1 = GATE_DIAL.radius + (big ? 1.1 : 0.7);
        m.quad(p(r0, -w), p(r1, -w), p(r1, w), p(r0, w));
      }
    }, { solid: false });
  }, 'dial');
  // 星盤的支架：從背後兩側撐起。
  b.part('chest', (m) => {
    for (const s of [-1, 1]) {
      tube(m, 'steel', [[s * 9, 24, -62], [s * 13, 32, -63.5], [s * 12.5, 41, -62], [s * 11.8, 43, -61]], (t) => 1.1 - 0.4 * t, 6, { crease: 60 });
      tube(m, 'steel', [[s * 4, 26, -62], [s * 4.5, 32, -63], [s * 4, 36, -61.4]], 0.7, 6, { crease: 60 });
    }
  });
  armParts(b, 1, d);
  armParts(b, -1, d);
  // ── 發光的裂縫：血量每少四分之一多一批 ──
  const wounds: readonly (readonly [kind: 'wound1' | 'wound2' | 'wound3' | 'wound4', t0: number, t1: number, a: number, w: number, seed: number])[] = [
    ['wound1', 0.05, 0.8, 0.45, 0.05, 31], ['wound1', 0.3, 0.95, 1.1, 0.045, 32],
    ['wound2', 0.02, 0.85, -0.35, 0.055, 33], ['wound2', 0.25, 0.9, -1.15, 0.05, 34], ['wound2', 0.4, 0.98, 0.75, 0.04, 35],
    ['wound3', 0, 0.95, 0.06, 0.06, 36], ['wound3', 0.1, 0.7, 0.85, 0.05, 37], ['wound3', 0.1, 0.7, -0.8, 0.05, 38],
    ['wound4', 0, 0.98, 0.28, 0.07, 39], ['wound4', 0, 0.9, -0.55, 0.06, 40], ['wound4', 0.2, 0.95, 1.4, 0.05, 41],
  ];
  for (const [kind, t0, t1, a, w, seed] of wounds) b.part('chest', (m) => {
    const lifted = { at: (t: number, ang: number, out = 0) => mantle.at(t, ang, out + 0.0012) };
    crackOn(m, U, lifted, t0, t1, a, w, seed, q(10, 16), 'bandLive');
  }, kind);
  // 臉上的裂痕（第三、第四批）。
  for (const [kind, x0, x1, seed] of [['wound3', 0.1, 0.17, 1], ['wound4', -0.05, -0.2, 2]] as const) b.part('head', (m) => {
    const { at: h } = headAt();
    const z = (x: number, y: number): number => 0.405 - 0.55 * x * x - 0.1 * (y - 0.55) ** 2 - (y < 0.4 ? (0.4 - y) * 0.16 : 0) + 0.035 + 0.02 * (1 - Math.abs(x) / 0.27) + 0.008;
    m.group('bandLive', () => {
      const n = 7;
      const px = (i: number): number => lerp(x0, x1, i / n) + 0.02 * Math.sin(i * 2.7 + seed);
      const py = (i: number): number => lerp(0.84, 0.14, i / n);
      const w = (i: number): number => 0.011 * Math.sin(Math.PI * Math.min(1, i / n + 0.15));
      for (let i = 0; i < n; i++) {
        const P = (k: number, e: number): V3 => h(px(k) + e * w(k), py(k), z(px(k), py(k)));
        m.quad(P(i + 1, -1), P(i + 1, 1), P(i, 1), P(i, -1));
      }
    }, { solid: false });
  }, kind);
  return b.build();
}

/** 頭的座標（單位 = 頭高）→ 公尺。 */
function headAt(): { at: (x: number, y: number, z: number) => V3 } {
  const rad = (6 * Math.PI) / 180;
  const [c, s] = [Math.cos(rad), Math.sin(rad)];
  return { at: (x, y, z) => [HEAD_AT[0] + x * HEAD_H, HEAD_AT[1] + (y * c - z * s) * HEAD_H, HEAD_AT[2] + (y * s + z * c) * HEAD_H] };
}

function axes(n: V3): { x: V3; y: V3; z: V3 } {
  const f = frameAlong([0, 0, 0], norm(n));
  return { x: f.x, y: f.y, z: f.z };
}

export const GATE_TITAN: TitanSpec = {
  id: 'gatekeeper',
  mesh: gateMesh,
  joints: GATE_JOINTS,
  // 暗黃銅。
  crackColor: [0.5, 0.36, 0.17],
  capsules: [
    { bone: 'head', a: [0, 32, -47], b: [0, 37, -47], r: 6 },
    { bone: 'chest', a: [-18, 23, -56], b: [18, 23, -56], r: 11 },
    ...([1, -1] as const).flatMap((s) => {
      const S = s > 0 ? 'L' : 'R';
      return [
        { bone: 'chest' as const, a: side([29, 28, -53], s), b: side([30, 28, -53], s), r: 9 },
        { bone: `upper${S}` as const, a: side(SHOULDER, s), b: side(ELBOW, s), r: 4.8 },
        { bone: `fore${S}` as const, a: side(ELBOW, s), b: side(WRIST, s), r: 4 },
        { bone: `hand${S}` as const, a: side([40, 21, -18.6], s), b: side([34, 19.6, -17.6], s), r: 1.6 },
      ];
    }),
  ],
  bounds: { center: [0, 30, -48], radius: 66 },
};

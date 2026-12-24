// 房間主角與主題構件（M7-09）：石環、星圖牆、渾天儀、日晷、裂鐘、方位石、神龕、水閘、石足、攀牆的手、無頭守衛、圓庫門，
// 以及方柱外衣、拱腹、石櫃、貨櫃、石刻路標、斜行的隊伍浮雕、盤旋的航跡、聖路地面。
// - 環類都由 arcRing 組成（石造環身、晶紋帶、黃銅邊線與刻度、斷口），守序者的主題由材質槽決定：其他三區直接可用。
// - 懸在半空的主角（下緣 ≥ 3 m）用 overhang 放；貼牆的凸出 ≤ 0.35 m；方柱外衣的平面側保留給跑牆（凸出 ≤ 0.2 m）。
import { archPoint } from '@/world/ruins/arches';
import { fracture, fractureCap, brokenRing } from '@/world/ruins/fracture';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import {
  IDENTITY, RAD, TAU, block, boxOf, circle, clamp, cross, frame, frameAlong, lathe, lerp, loft, mad, mul, norm, plainBox, rock, sub, toFrame, tube,
  type Frame, type RuinMesh, type RuinSlot, type V2, type V3,
} from '@/world/ruins/mesh';
import { bandPanel, bandStrip, catenary, glyphRelief, rebar, rectMoulding, rod } from '@/world/ruins/profiles';
import { arcBand, piercedWall } from '@/world/ruins/temple';

// ── 共用：一段石環 ──────────────────────────────────────

interface ArcOptions {
  radius: number;
  width: number;
  depth: number;
  /** 角度（度）：0 = +x、90 = +y。 */
  from: number;
  to: number;
  /** 貼牆：只有正面（z 從 0 到 depth）。 */
  relief?: boolean;
  slot?: RuinSlot;
  band?: 'none' | 'dark' | 'live';
  ticks?: number;
  steps?: number;
}

/** 座標系 f 的 xy 平面上的一段環；斷開的兩端有斷面與鋼筋。 */
function arcRing(m: RuinMesh, f: Frame, o: ArcOptions, c: RuinContext): void {
  const { rng } = c;
  const arc = o.to - o.from;
  const full = arc >= 359.9;
  const steps = o.steps ?? Math.max(4, Math.round((arc / 360) * (c.detail === 0 ? 14 : 36)));
  const [z0, z1] = o.relief ? [0, o.depth] : [-o.depth / 2, o.depth / 2];
  const at = (r: number, a: number, z: number): V3 => toFrame(f, Math.cos(a) * r, Math.sin(a) * r, z);
  const [ri, ro] = [o.radius - o.width / 2, o.radius + o.width / 2];
  const b = Math.min(o.width, o.depth) * 0.16;
  // 內外緣中間各有一道稜：環頂不是能站的平面（放置規則 6）。
  const e = Math.min((o.depth / 2 - b) * 0.42, o.width * 0.12);
  const slot = o.slot ?? 'stone';
  const sec = (a: number): V3[] =>
    o.relief
      ? [at(ro, a, z0), at(ro, a, z1 - b), at(ro - b, a, z1), at(ri + b, a, z1), at(ri, a, z1 - b), at(ri, a, z0)]
      : [at(ro - e, a, z0 + b), at(ro, a, 0), at(ro - e, a, z1 - b), at(ro - e - b, a, z1), at(ri + e + b, a, z1), at(ri + e, a, z1 - b), at(ri, a, 0), at(ri + e, a, z0 + b), at(ri + e + b, a, z0), at(ro - e - b, a, z0)];
  const [a0, a1] = [o.from * RAD, o.to * RAD];
  const rings: V3[][] = [];
  for (let i = 0; i <= steps; i++) rings.push(sec(lerp(a0, a1, i / steps)));
  if (!full && !o.relief && o.width > 0.3) {
    for (const end of [0, steps]) {
      const ring = rings[end]!;
      const a = end === 0 ? a0 : a1;
      const s = end === 0 ? -1 : 1;
      const axis = norm(sub(toFrame(f, -Math.sin(a) * s, Math.cos(a) * s, 0), f.o));
      const fr = fracture(ring, c.seed + 31 + end, o.width * 0.6, clamp(o.width, 0.6, 2.4));
      rings[end] = brokenRing(ring, axis, fr);
      fractureCap(m, ring, axis, fr);
      const mid = at(o.radius, a, 0);
      for (let k = 0; k < 3; k++) rebar(m, mad(mad(mid, axis, -o.width * 0.3), f.z, (k - 1) * o.depth * 0.25), axis, o.width * rng.range(0.7, 1.3), 0.03 + o.width * 0.02, [rng.range(-0.6, 0.6), rng.range(-0.9, 0.2), rng.range(-0.4, 0.4)], 3);
    }
  }
  loft(m, slot, rings, { crease: 34, capA: false, capB: false });
  const g0 = a0 + (full ? 0 : 0.05);
  const g1 = a1 - (full ? 0 : 0.05);
  const faces = o.relief ? [1] : [1, -1];
  if (o.band && o.band !== 'none') {
    for (const s of faces) {
      const z = s > 0 ? z1 + 0.015 : z0 - 0.015;
      const [w0, w1] = [o.radius - o.width * 0.3, o.radius + o.width * 0.3];
      arcBand(m, w0, w1, g0, g1, (r, a) => at(r, a, z), c.seed % 6, o.band === 'live', s > 0);
      for (const r of [o.radius - o.width * 0.37, o.radius + o.width * 0.37]) {
        const t = clamp(o.width * 0.045, 0.03, 0.12);
        const bars: V3[][] = [];
        for (let i = 0; i <= steps; i++) {
          const a = lerp(g0, g1, i / steps);
          bars.push([at(r - t, a, z - s * 0.02), at(r - t, a, z + s * 0.045), at(r + t, a, z + s * 0.045), at(r + t, a, z - s * 0.02)]);
        }
        loft(m, 'brass', bars, { crease: 30, capA: !full, capB: !full });
      }
    }
  }
  if (o.ticks) {
    const n = Math.max(3, Math.round((o.ticks * arc) / 360));
    for (let i = 0; i < n; i++) {
      const a = lerp(g0, g1, (i + 0.5) / n);
      const big = i % 5 === 2;
      const h = o.width * (big ? 0.42 : 0.2);
      const w = o.width * 0.05;
      const g: Frame = { o: at(ri - h / 2 + 0.03, a, (z0 + z1) / 2), x: norm(sub(at(1, a - Math.PI / 2, 0), f.o)), y: norm(sub(at(1, a, 0), f.o)), z: f.z };
      plainBox(m, 'brass', [-w, -h / 2, -o.depth * (o.relief ? 0.4 : 0.22)], [w, h / 2, o.depth * (o.relief ? 0.4 : 0.22)], g);
    }
  }
}

// ── 石環 ────────────────────────────────────────────────

export type RingParams = { radius: number; width: number; depth: number; from: number; to: number; band: string; ticks: number; relief: boolean; /** 環心的輻條（0 = 沒有）。 */ spokes: number };

/** 立起來的石環（圓心 = 原點，在 xy 平面）：環門、斷環紀念碑、環徽。 */
function buildRing(m: RuinMesh, p: RingParams, c: RuinContext): void {
  arcRing(m, IDENTITY, { radius: p.radius, width: p.width, depth: p.depth, from: p.from, to: p.to, relief: p.relief, band: p.band as ArcOptions['band'], ticks: p.ticks }, c);
  // 晶格時代夾住環身的鋼箍。
  const n = Math.max(1, Math.round((p.to - p.from) / 95));
  const z0 = p.relief ? 0 : -p.depth / 2 - 0.05;
  for (let i = 0; i < n; i++) {
    let a = lerp(p.from, p.to, (i + 0.5) / n) * RAD;
    // 箍的側面不能剛好朝上（像踏板；放置規則 6）。
    if (Math.abs(Math.cos(a)) > 0.88) a += 0.55 * Math.sign(Math.sin(a) * Math.cos(a) || 1);
    const g: Frame = { o: [Math.cos(a) * p.radius, Math.sin(a) * p.radius, 0], x: [Math.sin(a), -Math.cos(a), 0], y: [Math.cos(a), Math.sin(a), 0], z: [0, 0, 1] };
    const h = p.width / 2 + 0.06;
    plainBox(m, i % 2 ? 'steel' : 'plate', [-p.width * 0.2, -h, z0], [p.width * 0.2, h, p.relief ? p.depth + 0.02 : p.depth / 2 + 0.05], g);
  }
  if (p.spokes > 0) {
    const r = p.radius - p.width / 2;
    lathe(m, 'brass', [[r * 0.2, 0], [r * 0.24, p.depth * 0.5], [r * 0.16, p.depth * 0.7], [r * 0.05, p.depth * 0.8]], 14, { frame: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false, crease: 40 });
    for (let i = 0; i < p.spokes; i++) {
      const a = (i / p.spokes) * TAU + 0.2;
      if (c.rng.float() < 0.2) continue;
      const g: Frame = { o: [0, 0, p.relief ? p.depth * 0.4 : 0], x: [Math.sin(a), -Math.cos(a), 0], y: [Math.cos(a), Math.sin(a), 0], z: [0, 0, 1] };
      const w = p.width * 0.12;
      plainBox(m, 'stone', [-w, r * 0.2, -p.depth * 0.3], [w, r + 0.05, p.depth * 0.3], g, ['-y', '+y']);
    }
  }
}

// ── 星圖牆 ──────────────────────────────────────────────

export type StarChartParams = { radius: number; depth: number; live: boolean; /** 光芒（日盤）的數量，0 = 星圖。 */ rays: number };

/** 貼牆的圓盤浮雕：外圈晶紋、偏心的行星軌道、星座連線（星圖）或放射的光芒（日盤）。 */
function buildStarChart(m: RuinMesh, p: StarChartParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.radius;
  const D = p.depth;
  const w = R * 0.17;
  arcRing(m, IDENTITY, { radius: R - w / 2, width: w, depth: D, from: 0, to: 360, relief: true, band: p.live ? 'live' : 'dark', ticks: p.rays > 0 ? 0 : 60 }, c);
  const r = R - w;
  const n = c.detail === 0 ? 16 : 32;
  const uv = (q: V3): V2 => [4 + (q[0] / r) * 3.92, 4 + (q[1] / r) * 3.92];
  m.group('motif', () => {
    for (let i = 0; i < n; i++) {
      const [a, b]: [V3, V3] = [[Math.cos((i / n) * TAU) * r, Math.sin((i / n) * TAU) * r, 0.02], [Math.cos(((i + 1) / n) * TAU) * r, Math.sin(((i + 1) / n) * TAU) * r, 0.02]];
      const o: V3 = [0, 0, 0.02];
      m.tri(o, a, b, { uv: [uv(o), uv(a), uv(b)] });
    }
  }, { solid: false });
  const line = (path: readonly V3[], t: number): void => tube(m, 'brass', path, t, 4, { crease: 80 });
  if (p.rays > 0) {
    for (let i = 0; i < p.rays; i++) {
      const a = (i / p.rays) * TAU;
      const long = i % 2 === 0;
      const r1 = r * (long ? 0.95 : 0.7);
      const hw = r * 0.05;
      const g: Frame = { o: [0, 0, 0], x: [Math.sin(a), -Math.cos(a), 0], y: [Math.cos(a), Math.sin(a), 0], z: [0, 0, 1] };
      loft(m, long ? 'stone' : 'brass', [[r * 0.3, hw * 1.5], [r1, 0.02]].map(([y, x]) => [toFrame(g, -x!, y!, 0), toFrame(g, 0, y!, D * 0.75), toFrame(g, x!, y!, 0)]), { open: true, solid: false, crease: 12 });
    }
  } else {
    for (let k = 0; k < 4; k++) {
      const q = r * (0.36 + k * 0.17);
      const e: V2 = [rng.range(-0.06, 0.06) * r, rng.range(-0.06, 0.06) * r];
      const pts: V3[] = [];
      for (let i = 0; i <= n; i++) pts.push([e[0] + Math.cos((i / n) * TAU) * q, e[1] + Math.sin((i / n) * TAU) * q * 0.96, 0.05]);
      line(pts, 0.025 + R * 0.003);
      const a = rng.range(0, TAU);
      lathe(m, k % 2 ? 'stone' : 'brass', [[r * 0.065, 0], [r * 0.055, D * 0.5], [r * 0.02, D * 0.7]], 10, { frame: { o: [e[0] + Math.cos(a) * q, e[1] + Math.sin(a) * q * 0.96, 0.02], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false, crease: 60 });
    }
    let prev: V3 | null = null;
    for (let i = 0; i < 11; i++) {
      const a = rng.range(0, TAU);
      const q = r * rng.range(0.42, 0.93);
      const s: V3 = [Math.cos(a) * q, Math.sin(a) * q, 0.05];
      block(m, 'brass', [0.05 + R * 0.01, 0.05 + R * 0.01, 0.05], (x, y, z) => [s[0] + (x + y) * 0.707, s[1] + (y - x) * 0.707, 0.05 + z], { bevel: 0, skip: ['-z'] });
      if (prev && i % 4 !== 0) line([prev, s], 0.015);
      prev = s;
    }
  }
  // 中央的守序者徽記。
  lathe(m, 'stone', [[r * 0.3, 0], [r * 0.3, D * 0.7], [r * 0.24, D * 0.85], [r * 0.22, D * 0.5], [0.01, D * 0.5]], 20, { frame: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false, capB: false, crease: 30 });
  glyphRelief(m, 'brass', { o: [0, 0, D * 0.5], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, c.warden, c.seed % 6, r * 0.32, D * 0.3, c.mirror, 8);
}

// ── 渾天儀 ──────────────────────────────────────────────

/** 轉動的內環（RuinDecor.animate 轉動）：半徑比例、寬、傾角（度）、每分鐘幾圈。靜止畫面與低畫質時就停在這個姿勢。 */
export const ARMILLARY_RINGS: readonly { r: number; w: number; tilt: number; yaw: number; rpm: number }[] = [
  { r: 0.8, w: 0.075, tilt: 24, yaw: 10, rpm: 0.9 },
  { r: 0.61, w: 0.07, tilt: -38, yaw: 75, rpm: -1.4 },
  { r: 0.43, w: 0.06, tilt: 62, yaw: 140, rpm: 2.1 },
];

export type ArmillaryParams = { radius: number; /** 上方吊掛的長度、下方支柱的長度。 */ hang: number; stem: number; /** 四條斜纜拉到多遠的牆上（0 = 沒有）。 */ guy: number };

export type SpinRingParams = { radius: number; width: number };

/** 一圈黃銅環（局部 xz 平面，附刻度）：渾天儀會轉的環共用。 */
export function armillaryRing(m: RuinMesh, r: number, w: number, detail: number): void {
  const n = detail === 0 ? 16 : 40;
  const h = w * 1.7;
  lathe(m, 'brass', [[r - w * 0.5, -h], [r + w * 0.5, -h], [r + w * 0.5, h], [r - w * 0.5, h], [r - w * 0.5, -h]], n, { capA: false, capB: false, crease: 30 });
  const k = detail === 0 ? 8 : 24;
  for (let i = 0; i < k; i++) {
    const a = (i / k) * TAU;
    const g: Frame = { o: [Math.cos(a) * (r - w), 0, Math.sin(a) * (r - w)], x: [-Math.sin(a), 0, Math.cos(a)], y: [0, 1, 0], z: [-Math.cos(a), 0, -Math.sin(a)] };
    plainBox(m, 'steel', [-w * 0.18, -h * 0.8, -w * (i % 6 === 0 ? 1.2 : 0.4)], [w * 0.18, h * 0.8, w * 0.4], g);
  }
}

function buildArmillary(m: RuinMesh, p: ArmillaryParams, c: RuinContext): void {
  const R = p.radius;
  // 固定的子午環（石）與赤道環（黃銅），斷了一段。
  const mer: Frame = { o: [0, 0, 0], x: [Math.cos(0.5), 0, Math.sin(0.5)], y: [0, 1, 0], z: [-Math.sin(0.5), 0, Math.cos(0.5)] };
  arcRing(m, mer, { radius: R, width: R * 0.13, depth: R * 0.1, from: -65, to: 262, band: 'live', ticks: 48 }, c);
  arcRing(m, { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0.39, 0.92], z: [0, -0.92, 0.39] }, { radius: R * 1.03, width: R * 0.07, depth: R * 0.05, from: 20, to: 335, slot: 'brass' }, c);
  // 轉軸：斜 23°。
  const ax = norm([0.39, 0.92, 0]);
  rod(m, 'steel', mul(ax, -R * 0.98), mul(ax, R * 0.98), R * 0.018, 6);
  // 中心：碎晶與托座。
  loft(m, 'bandLive', [circle(6, 0.01, IDENTITY, 0, -R * 0.2), circle(6, R * 0.13, IDENTITY, 0, -R * 0.03), circle(6, R * 0.11, IDENTITY, 0, R * 0.08), circle(6, 0.01, IDENTITY, 0, R * 0.24)], { crease: 15 });
  if (p.stem > 0) {
    lathe(m, 'stone', [[R * 0.16, -R - p.stem], [R * 0.12, -R - p.stem * 0.7], [R * 0.07, -R - p.stem * 0.4], [R * 0.17, -R * 1.0], [R * 0.1, -R * 0.94]], 10, { capA: false, crease: 40 });
    lathe(m, 'brass', [[R * 0.13, -R - p.stem * 0.66], [R * 0.14, -R - p.stem * 0.62], [R * 0.12, -R - p.stem * 0.56]], 10, { capA: false, capB: false });
  }
  if (p.guy > 0) for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const a = Math.atan2(sz, sx);
    tube(m, 'steel', catenary([Math.cos(a) * R * 0.74, R * 0.72, Math.sin(a) * R * 0.74], [sx * p.guy, R + p.guy * 0.42, sz * p.guy], 0.4, 6), 0.06, 4);
  }
  if (p.hang > 0) for (const s of [-1, 1]) {
    const q = toFrame(mer, Math.cos((90 + s * 28) * RAD) * R, Math.sin((90 + s * 28) * RAD) * R, 0);
    rod(m, 'steel', q, [q[0] * 0.5, R + p.hang, q[2] * 0.5], R * 0.014, 4);
  }
}

// ── 日晷 ────────────────────────────────────────────────

export type SundialParams = { radius: number; tilt: number };

/** 赤道式日晷：傾斜的刻度環與斷了一半的指針；原點 = 環心。 */
function buildSundial(m: RuinMesh, p: SundialParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.radius;
  const f = frame([0, 0, 0], 0, p.tilt - 90, 0);
  // 環面法線 = 指針的方向（往北上方傾斜）。
  arcRing(m, f, { radius: R, width: R * 0.24, depth: R * 0.12, from: 160, to: 385, band: 'dark', ticks: 0 }, c);
  const n = f.z;
  for (let i = 0; i < 19; i++) {
    const a = lerp(166, 379, i / 18) * RAD;
    const big = i % 3 === 0;
    const at = (r: number): V3 => toFrame(f, Math.cos(a) * r, Math.sin(a) * r, 0);
    const [q0, q1] = [at(R * 0.89), at(R * (big ? 0.7 : 0.8))];
    const g = frameAlong(q0, q1, n);
    plainBox(m, 'brass', [-R * 0.012, 0, -R * 0.03], [R * 0.012, R * (big ? 0.2 : 0.1), R * 0.03], g);
  }
  // 指針：三角刃，上半截斷掉，斷口朝外。
  const u = norm(cross(n, [1, 0, 0]));
  const sec = (t: number, w: number): V3[] => [mad(mad([0, 0, 0], n, t), [1, 0, 0], w), mad(mad([0, 0, 0], n, t), u, w * 0.55), mad(mad([0, 0, 0], n, t), [1, 0, 0], -w), mad(mad([0, 0, 0], n, t), u, -w * 0.55)];
  const rings = [sec(-R * 0.75, R * 0.05), sec(-R * 0.1, R * 0.12), sec(R * 0.62, R * 0.09)];
  const last = rings.pop()!;
  const fr = fracture(last, c.seed + 3, R * 0.2, 0.7);
  loft(m, 'stone', [...rings, brokenRing(last, n, fr)], { crease: 25, capB: false });
  fractureCap(m, last, n, fr);
  for (let i = 0; i < 3; i++) rebar(m, mad([rng.range(-0.05, 0.05) * R, 0, 0], n, R * 0.55), n, R * rng.range(0.25, 0.45), 0.035, [rng.range(-0.6, 0.6), -0.4, rng.range(-0.3, 0.3)], 4);
  // 撐住環的黃銅輻條。
  for (const a of [200, 270, 340]) rod(m, 'steel', [0, 0, 0], toFrame(f, Math.cos(a * RAD) * R * 0.9, Math.sin(a * RAD) * R * 0.9, 0), R * 0.022, 5);
  for (const t of [-0.35, 0.2]) loft(m, 'brass', [sec(R * t, R * 0.135), sec(R * (t + 0.05), R * 0.14)], { crease: 25 });
}

// ── 裂鐘 ────────────────────────────────────────────────

export type BellParams = { radius: number; height: number; chain: number };

/** 垂吊的巨鐘：原點 = 鐘口中心；鐘身裂開一道縫，缺了一塊鐘口。 */
function buildBell(m: RuinMesh, p: BellParams, c: RuinContext): void {
  const { rng } = c;
  const [R, H] = [p.radius, p.height];
  const prof: readonly V2[] = [[1, 0], [0.98, 0.05], [0.86, 0.14], [0.72, 0.36], [0.63, 0.62], [0.56, 0.8], [0.4, 0.93], [0.12, 1]];
  const n = c.detail === 0 ? 14 : 28;
  const gap = Math.max(1, Math.round(n * 0.07));
  // 裂縫從鐘口往上收窄：最下面三段缺 gap 格。
  const crackTop = 4;
  const at = (k: number, i: number, out = 0): V3 => {
    const [r, y] = prof[k]!;
    const a = (i / n) * TAU + 0.35 + (k > 1 && k < 6 ? 0.03 * (k % 2 ? 1 : -1) * (i % n === 0 || i % n === gap ? 1 : 0) : 0);
    return [Math.sin(a) * (r! * R + out), y! * H, Math.cos(a) * (r! * R + out)];
  };
  const open = (k: number, i: number): boolean => k < crackTop && i % n < Math.max(1, gap - (k > 1 ? 1 : 0));
  for (const [slot, out, flip] of [['brass', 0, false], ['shade', -R * 0.09, true]] as const) {
    m.group(slot, () => {
      for (let k = 0; k + 1 < prof.length; k++) for (let i = 0; i < n; i++) {
        if (open(k, i)) continue;
        const [q0, q1, q2, q3] = [at(k, i, out), at(k, i + 1, out), at(k + 1, i + 1, out), at(k + 1, i, out)];
        if (flip) m.quad(q1, q0, q3, q2);
        else m.quad(q0, q1, q2, q3);
      }
    }, { solid: false, crease: 40 });
  }
  // 鐘口的厚度。
  m.group('steel', () => {
    for (let i = 0; i < n; i++) if (!open(0, i)) m.quad(at(0, i + 1, 0), at(0, i, 0), at(0, i, -R * 0.09), at(0, i + 1, -R * 0.09));
  }, { solid: false });
  // 晶紋帶與兩道箍。
  const strip = (y: number, h: number, live: boolean): void => {
    const lower: V3[] = [];
    const upper: V3[] = [];
    const rAt = (yy: number): number => {
      for (let k = 0; k + 1 < prof.length; k++) if (yy <= prof[k + 1]![1]) return lerp(prof[k]![0], prof[k + 1]![0], (yy - prof[k]![1]) / (prof[k + 1]![1] - prof[k]![1]));
      return 0;
    };
    for (let i = gap; i <= n; i++) {
      const a = (i / n) * TAU + 0.35;
      lower.push([Math.sin(a) * (rAt(y) * R + 0.05), y * H, Math.cos(a) * (rAt(y) * R + 0.05)]);
      upper.push([Math.sin(a) * (rAt(y + h) * R + 0.05), (y + h) * H, Math.cos(a) * (rAt(y + h) * R + 0.05)]);
    }
    bandStrip(m, lower, upper, h * H, c.seed % 6, live);
  };
  strip(0.2, 0.17, true);
  strip(0.6, 0.12, false);
  // 裂縫邊：黃銅鉸片補過兩次。
  for (const k of [2.3, 3.3]) {
    const y = lerp(prof[Math.floor(k)]![1], prof[Math.floor(k) + 1]![1], k % 1) * H;
    const a = 0.35 + (gap / n) * Math.PI;
    const r = lerp(prof[Math.floor(k)]![0], prof[Math.floor(k) + 1]![0], k % 1) * R + 0.09;
    const g: Frame = { o: [Math.sin(a) * r, y, Math.cos(a) * r], x: [Math.cos(a), 0, -Math.sin(a)], y: [0, 1, 0], z: [Math.sin(a), 0, Math.cos(a)] };
    boxOf(m, 'plate', [-R * 0.32, -0.16, -0.06], [R * 0.32, 0.16, 0.05], { frame: g, bevel: 0.03 });
  }
  // 鐘鈕、鐘軛、吊鏈與掉出來的鐘舌。
  for (const k of [0, 1]) arcRing(m, frame([0, H * 1.02, 0], k * 90), { radius: R * 0.24, width: R * 0.09, depth: R * 0.09, from: -10, to: 190, slot: 'brass', steps: 8 }, c);
  // 掛鐘的石樑：頂面是屋脊形。
  const beam = (x: number): V3[] => [[x, H * 1.02 + R * 0.22, -R * 0.2], [x, H * 1.02 + R * 0.46, -R * 0.2], [x, H * 1.02 + R * 0.58, 0], [x, H * 1.02 + R * 0.46, R * 0.2], [x, H * 1.02 + R * 0.22, R * 0.2]];
  loft(m, 'stone', [beam(-R * 1.05), beam(R * 1.05)], { crease: 20 });
  for (const s of [-1, 1]) {
    boxOf(m, 'brass', [s * R * 0.8 - 0.14, H * 1.02 + R * 0.18, -R * 0.24], [s * R * 0.8 + 0.14, H * 1.02 + R * 0.6, R * 0.24], { bevel: 0 });
    if (p.chain > 0) tube(m, 'steel', [[s * R * 0.8, H * 1.02 + R * 0.5, 0], [s * R * 0.8, H * 1.02 + R * 0.5 + p.chain, 0]], 0.09, 5);
  }
  tube(m, 'steel', [[0, H * 0.9, 0], [R * 0.12, H * 0.3, 0.1], [R * 0.16, H * 0.02, 0.12]], (t) => 0.05 + (t > 0.7 ? R * 0.1 : 0), 7);
}

// ── 方柱外衣 ────────────────────────────────────────────

export type PierParams = { width: number; height: number; /** 柱頭碰撞盒的高與每側外擴。 */ cap: number; flare: number; style: string; /** 角柱與柱礎的凸出（擋到視線的柱子用小一點）。 */ skin: number };

/** 蓋在方柱碰撞外面：四角的圓柱、柱礎、晶紋帶與同心環柱頭；四個平面留白給跑牆。 */
function buildPier(m: RuinMesh, p: PierParams, c: RuinContext): void {
  const h = p.width / 2;
  const H = p.height;
  const q0 = p.skin / 0.17;
  const r = clamp(p.width * 0.1, 0.1, 0.16) * q0;
  rectMoulding(m, 'stone', h, h, [[0.17 * q0, 0], [0.17 * q0, 0.42], [0.11 * q0, 0.5], [0.13 * q0, 0.62], [0.02, 0.72]], { chamfer: 0.12, capA: false, capB: false });
  const sides = c.detail === 0 ? 5 : 8;
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    lathe(m, 'stone', [[r, 0.6], [r, H - 0.9]], sides, { frame: { ...IDENTITY, o: [x * h, 0, z * h] }, capA: false, capB: false, crease: 70 });
    for (const y of p.style === 'cluster' ? [H * 0.33, H * 0.66] : [H * 0.5]) lathe(m, 'brass', [[r + 0.03, y], [r + 0.045, y + 0.05], [r + 0.045, y + 0.2], [r + 0.03, y + 0.25]], sides, { frame: { ...IDENTITY, o: [x * h, 0, z * h] }, capA: false, capB: false });
  }
  // 平面上：柱身下段與柱頭下的晶紋帶（貼平）。
  const bh = clamp(p.width * 0.36, 0.36, 0.8);
  const w = Math.max(1, Math.floor((p.width - r * 2.4) / bh)) * bh;
  for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    for (const [y, live] of [[H - 1.5, p.style === 'live']] as const) bandPanel(m, { o: toFrame(f, 0, y, h + 0.02), x: f.x, y: f.y, z: f.z }, w, bh, (c.seed + k) % 6, live);
    // 凹槽線：兩道淺直線，看得出是一整根柱。
    for (const x of [-0.42, 0.42]) plainBox(m, 'inlay', [x * p.width * 0.55 - 0.03, 0.8, h], [x * p.width * 0.55 + 0.03, H - 2, h + 0.012], f, ['-z', '-y', '+y', '-x', '+x']);
  }
  // 柱頭：三層同心環托著頂板（在碰撞盒外 ≤ 0.12 m）。
  const e = p.flare;
  rectMoulding(m, 'stone', h, h, [[0.02, H - 0.95], [0.12, H - 0.8], [0.12, H - 0.62], [0.05, H - 0.55], [Math.max(0.16, e * 0.6), H - 0.3], [Math.max(0.16, e * 0.6), H - 0.12], [e, H]], { chamfer: 0.14, capA: false, capB: false });
  if (p.cap > 0) {
    boxOf(m, 'stone', [-h - e - 0.06, H, -h - e - 0.06], [h + e + 0.06, H + p.cap, h + e + 0.06], { bevel: 0.08 });
    for (let k = 0; k < 4; k++) {
      const f = frame([0, H + p.cap / 2, 0], k * 90);
      const q = h + e + 0.07;
      lathe(m, 'brass', [[p.cap * 0.42, 0], [p.cap * 0.42, 0.05], [p.cap * 0.27, 0.05], [p.cap * 0.27, 0]], 12, { frame: { o: toFrame(f, 0, 0, q), x: f.x, y: f.z, z: mul(f.y, -1) }, capA: false, capB: false });
    }
  }
  m.solid([-h, 0, -h], [h, H, h]);
}

// ── 拱腹 ────────────────────────────────────────────────

export type SpandrelParams = { length: number; height: number; bays: number; depth: number; ruin: number };

/** 樓板底下的拱：原點在起拱線，只有拱以上的牆（下面靠柱子的碰撞撐著）。 */
function buildSpandrel(m: RuinMesh, p: SpandrelParams, c: RuinContext): void {
  const bays = Math.max(1, Math.round(p.bays));
  const span = Math.min((p.length / bays) * 0.88, (p.height - 0.6) * 2);
  piercedWall(m, IDENTITY, { length: p.length, height: p.height, bays, depth: p.depth, ruin: p.ruin, open: (span * bays) / p.length, sill: 0, spring: 0.02, seed: c.seed, segments: c.detail === 0 ? 6 : 10, ends: true });
  // 起拱的墊石：從下面看得到，要有底面。
  for (let i = 0; i <= bays; i++) {
    const w = (p.length / bays - span) / (i % bays === 0 ? 1 : 2);
    const x = -p.length / 2 + (p.length / bays) * i + (i === 0 ? w / 2 : i === bays ? -w / 2 : 0);
    boxOf(m, 'stone', [x - w / (i % bays === 0 ? 2 : 1) - 0.06, -0.22, -p.depth / 2 - 0.08], [x + w / (i % bays === 0 ? 2 : 1) + 0.06, 0.1, p.depth / 2 + 0.08], { bevel: 0.04, skip: ['+y'] });
  }
  for (let i = 0; i < bays; i++) {
    const x = -p.length / 2 + (p.length / bays) * (i + 0.5);
    for (const s of [-1, 1]) block(m, 'brass', [0.16, 0.3, 0.05], (a, b, z) => [x + a * (1 + b), Math.min(p.height - 0.32, span / 2 + 0.2) + b, s * (p.depth / 2 + 0.05) + z], { bevel: 0 });
  }
}

// ── 石足 ────────────────────────────────────────────────

export type FeetParams = { /** 斷口的高度（腳底到小腿的斷面）。 */ height: number; side: string };

/** 一隻巨大的石足：腳跟在原點後方、腳尖朝 +z；小腿在 height 處斷掉。 */
function buildFeet(m: RuinMesh, p: FeetParams, c: RuinContext): void {
  const { rng } = c;
  const S = p.height / 9;
  const s = p.side === 'left' ? -1 : 1;
  const at = (x: number, y: number, z: number): V3 => [x * S * s, (y - 0.5) * S, z * S];
  // 台座：原點在台座頂面（貼著塔頂），往下包住塔頂的邊。
  boxOf(m, 'stone', [-2.3 * S, -0.5 * S, -2.4 * S], [2.3 * S, 0.03, 2.6 * S], { bevel: 0.03 });
  const N = c.detail === 0 ? 8 : 14;
  const section = (z: number, w: number, h: number, off: number, flat: number): V3[] => Array.from({ length: N }, (_, i): V3 => {
    const a = (i / N) * TAU;
    const [cs, sn] = [Math.cos(a), Math.sin(a)];
    return at(off + cs * w, 0.5 + (sn > 0 ? sn * h : sn * flat) + flat, z);
  });
  // 腳掌：腳跟 → 足弓 → 趾根。
  loft(m, 'stone', [section(-2.3, 0.7, 1.3, 0, 0.25), section(-1.6, 1.25, 2.6, 0, 0.3), section(-0.2, 1.3, 3.3, 0.05, 0.3), section(1.3, 1.5, 2.45, 0.12, 0.3), section(2.9, 1.85, 1.65, 0.2, 0.3), section(3.9, 1.9, 1.0, 0.22, 0.3)], { crease: 60 });
  // 腳趾。
  const toes: readonly (readonly [number, number, number])[] = [[-1.25, 0.72, 1.9], [-0.3, 0.52, 1.95], [0.55, 0.47, 1.7], [1.3, 0.43, 1.4], [1.95, 0.38, 1.05]];
  for (const [x, r, l] of toes) {
    tube(m, 'stone', [at(x * 0.98, 1.06 + r * 1.25, 3.1), at(x, 0.5 + r * 1.25, 3.7 + l * 0.35), at(x, 0.5 + r * 1.25 - l * 0.2, 3.7 + l * 0.8), at(x, 0.5 + r * 0.6, 3.7 + l)], (t) => r * S * (t > 0.9 ? 0.55 : 1 - 0.12 * t), 7, { crease: 70 });
    plainBox(m, 'inlay', [x * S * s - r * 0.36 * S, r * 1.3 * S, (3.7 + l * 0.55) * S], [x * S * s + r * 0.36 * S, r * 1.84 * S, (3.7 + l * 0.88) * S]);
  }
  // 小腿：往上收，頂端斷裂。
  const calf = (y: number, r: number, zo: number): V3[] => Array.from({ length: N }, (_, i): V3 => {
    const a = (i / N) * TAU;
    return at(Math.cos(a) * r, y, zo - Math.sin(a) * r * 1.05);
  });
  const rings = [calf(2.2, 1.35, -0.9), calf(4.4, 1.15, -0.85), calf(6.5, 1.35, -0.95), calf(8.9, 1.62, -1.05)];
  const last = rings.pop()!;
  const fr = fracture(last, c.seed + 9, 0.6, 1.6 * S);
  loft(m, 'stone', [...rings, brokenRing(last, [0, 1, 0], fr)], { crease: 60, capA: false, capB: false });
  fractureCap(m, last, [0, 1, 0], fr);
  for (let i = 0; i < 5; i++) rebar(m, at(rng.range(-0.9, 0.9), 8.3, -1.05 + rng.range(-0.9, 0.9)), [rng.range(-0.2, 0.2), 1, rng.range(-0.2, 0.2)], S * rng.range(1.4, 2.6), 0.07 * S, [rng.range(-1, 1), rng.range(-0.6, 0.2), rng.range(-1, 1)]);
  // 涼鞋的帶子與踝環：黃銅。
  for (const [y, r, zo] of [[3.3, 1.42, -0.88], [4.9, 1.32, -0.88]] as const) loft(m, 'brass', [calf(y, r, zo), calf(y + 0.42, r, zo)], { capA: false, capB: false, crease: 60 });
  tube(m, 'brass', Array.from({ length: 9 }, (_, i): V3 => {
    const t = i / 8;
    return at(lerp(-1.75, 1.95, t), 0.8 + Math.sin(t * Math.PI) * 1.85, 2.15);
  }), 0.16 * S, 5);
  tube(m, 'brass', [at(0.1, 3.75, 0.45), at(0.12, 3.25, 1.1), at(-0.3, 1.9, 2.9), at(-0.75, 1.3, 3.75)], 0.15 * S, 5);
  // 袍角：從斷口垂下來的一片褶。
  for (let i = 0; i < 4; i++) {
    const a = 0.5 + i * 0.42;
    tube(m, 'stone', [at(Math.cos(a) * 1.55, 8.4, -1 + Math.sin(-a) * 1.6), at(Math.cos(a) * 1.75, 6, -1 + Math.sin(-a) * 1.8), at(Math.cos(a) * 1.9, 4.2 + i * 0.3, -1 + Math.sin(-a) * 2)], (t) => S * lerp(0.42, 0.16, t), 5, { crease: 50 });
  }
}

// ── 攀牆的手 ────────────────────────────────────────────

export type GripParams = { /** 四指合起來的寬度、指尖垂下多少。 */ width: number; drop: number };

/** 神像倒下時抓住牆頂的手：四指越過牆頂往 +z 垂下，手背在牆頂上隆起。原點 = 牆頂中線。 */
function buildGrip(m: RuinMesh, p: GripParams, c: RuinContext): void {
  const { rng } = c;
  const W = p.width;
  const D = p.drop;
  const r = W * 0.115;
  const sides = c.detail === 0 ? 6 : 10;
  const lens = [0.82, 1, 0.93, 0.7];
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * W * 0.25;
    const L = D * lens[i]!;
    const lost = i === 3;
    const pts: V3[] = [[x * 0.9, r * 0.8, -0.35], [x, r * 1.75, 0.15], [x * 1.03, r * 1.1, 0.75 + r], [x * 1.06, -L * 0.36, 1.15 + r * 1.35], [x * 1.13, -L * 0.72, 0.95 + r * 0.95], [x * 1.17, -L, 0.7 + r * 0.42]];
    const path = lost ? pts.slice(0, 4) : pts;
    // 指節鼓起、指腹收細，才讀得出是手指而不是柱子。
    const swell = (t: number): number => 0.09 * Math.cos(t * Math.PI * 5) + 1 - 0.26 * t;
    tube(m, 'stone', path, (t) => r * (lost ? 1 - 0.12 * t : t > 0.95 ? 0.5 : swell(t)), sides, { crease: 65 });
    // 指節：兩道皺褶與一枚環。
    for (const k of [0.3, 0.62]) if (!(lost && k > 0.5)) {
      const q: V3 = [x * 1.04, -L * k, 1.0 + r * lerp(1.05, 0.8, k)];
      for (const d of [-0.1, 0.1]) lathe(m, 'inlay', [[r * 0.965, d * r - 0.02], [r * 0.975, d * r], [r * 0.965, d * r + 0.02]], sides, { frame: { ...IDENTITY, o: q }, capA: false, capB: false });
    }
    if (i === 1) lathe(m, 'brass', [[r * 1.0, -r * 0.35], [r * 1.12, -r * 0.3], [r * 1.12, r * 0.3], [r * 1.0, r * 0.35]], sides, { frame: { ...IDENTITY, o: [x * 1.04, -L * 0.2, 1.0 + r * 1.05] }, capA: false, capB: false });
    if (lost) {
      const e = path[3]!;
      lathe(m, 'core', [[0.05, -r * 0.6], [r * 0.5, -r * 0.4], [r * 0.8, 0.1]], sides, { frame: { ...IDENTITY, o: e }, capB: false, crease: 30 });
      for (let k = 0; k < 3; k++) rebar(m, [e[0] + (k - 1) * r * 0.4, e[1], e[2]], [0.1 * (k - 1), -1, 0.1], r * rng.range(1.6, 2.6), 0.06, [rng.range(-0.6, 0.6), 0.2, rng.range(-0.2, 0.5)]);
    } else {
      // 指甲。
      const e = pts[5]!;
      const g: Frame = { o: [e[0], e[1] + r * 0.5, e[2] + r * 0.72], x: [1, 0, 0], y: norm([0, 1, 0.45]), z: norm([0, -0.45, 1]) };
      boxOf(m, 'inlay', [-r * 0.5, -r * 0.7, -0.12], [r * 0.5, r * 0.8, 0.06], { frame: g, bevel: 0.05 });
    }
  }
  // 手背：牆頂上的一排指根，斷在牆外側。
  const back = (x: number, k: number): V3[] => [[x, -0.05, -0.75], [x, r * 1.5 * k, -0.8], [x, r * 2.3 * k, -0.2], [x, r * 1.9 * k, 0.45], [x, 0, 0.5]];
  const rows: V3[][] = [];
  for (let i = 0; i <= 12; i++) rows.push(back(lerp(-W * 0.56, W * 0.56, i / 12), (i === 0 || i === 12 ? 0.35 : 1) * (0.86 + 0.14 * Math.abs(Math.cos((i / 12) * Math.PI * 4)))));
  loft(m, 'stone', rows, { crease: 50 });
  // 拇指橫壓在牆頂。
  tube(m, 'stone', [[W * 0.45, r * 0.9, -0.2], [W * 0.72, r * 1.25, 0], [W * 0.95, r * 0.8, 0.15], [W * 1.08, r * 0.55, 0.2]], (t) => r * (1.1 - 0.4 * t), sides, { crease: 65 });
}

// ── 無頭守衛 ────────────────────────────────────────────

export type GuardParams = { height: number; /** 手上的東西：staff 環杖／shield 圓盾。 */ held: string };

/** 站在牆托上的石像：長袍、披肩、斷掉的脖子；背面貼牆（z ≥ 0）。原點 = 托石頂面。 */
function buildGuard(m: RuinMesh, p: GuardParams, c: RuinContext): void {
  const { rng } = c;
  const S = p.height;
  const d = 0.17 * S;
  const N = c.detail === 0 ? 8 : 18;
  const sec = (y: number, w: number, dep: number, fold: number): V3[] => Array.from({ length: N }, (_, i): V3 => {
    const a = (i / N) * TAU;
    const k = 1 + fold * Math.cos(a * 9 + y * 3);
    return [Math.sin(a) * w * S * k, y * S, Math.max(0.02, d + Math.cos(a) * dep * S * k)];
  });
  loft(m, 'stone', [sec(0, 0.17, 0.15, 0.1), sec(0.12, 0.155, 0.135, 0.09), sec(0.36, 0.13, 0.115, 0.06), sec(0.52, 0.115, 0.1, 0.03), sec(0.66, 0.15, 0.115, 0.01), sec(0.8, 0.165, 0.11, 0)], { crease: 50, capB: false });
  loft(m, 'stone', [sec(0.55, 0.185, 0.135, 0.09), sec(0.68, 0.185, 0.13, 0.05), sec(0.8, 0.17, 0.115, 0.02), sec(0.865, 0.085, 0.075, 0)], { crease: 50, capA: false, capB: false });
  const neck = sec(0.93, 0.055, 0.055, 0);
  const f = fracture(neck, c.seed + 2, 0.25, 0.5);
  loft(m, 'stone', [sec(0.85, 0.07, 0.065, 0), brokenRing(neck, [0, 1, 0], f)], { capA: false, capB: false, crease: 60 });
  fractureCap(m, neck, [0, 1, 0], f);
  rebar(m, [0, 0.9 * S, d], [0.1, 1, 0.1], 0.13 * S, 0.02 + S * 0.003, [rng.range(-0.6, 0.6), 0.1, 0.3]);
  // 斷頸上方留著一圈光環：認得出原本是持環者的隨從。
  arcRing(m, frame([0, 0.99 * S, d * 0.6]), { radius: 0.13 * S, width: 0.025 * S, depth: 0.02 * S, from: -35, to: rng.range(150, 215), slot: 'brass', steps: 12 }, c);
  for (const s of [-1, 1]) tube(m, 'stone', [[s * 0.15 * S, 0.78 * S, d], [s * 0.19 * S, 0.62 * S, d + 0.05 * S], [s * 0.1 * S, 0.54 * S, d + 0.14 * S]], (t) => S * lerp(0.05, 0.032, t), 7, { crease: 60 });
  if (p.held === 'staff') {
    rod(m, 'steel', [0.1 * S, 0.0, d + 0.16 * S], [0.1 * S, 0.98 * S, d + 0.16 * S], 0.012 * S + 0.02, 6);
    arcRing(m, frame([0.1 * S, 1.06 * S, d + 0.16 * S]), { radius: 0.085 * S, width: 0.025 * S, depth: 0.025 * S, from: -80, to: 240, slot: 'brass', steps: 12 }, c);
  } else {
    lathe(m, 'brass', [[0.15 * S, 0], [0.15 * S, 0.012 * S], [0.12 * S, 0.02 * S], [0.045 * S, 0.02 * S], [0.02 * S, 0.045 * S]], 16, { frame: { o: [0, 0.46 * S, d + 0.14 * S], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, crease: 30 });
  }
  // 托石：往下收的倒階。
  loft(m, 'stone', [[0.05, 0.02, -0.2], [0.13, 0.17, -0.12], [0.13, 0.17, -0.09], [0.2, 0.35, -0.03], [0.2, 0.35, 0], [0.02, 0.17, 0.09]].map(([w, z, y]) => [[-w! * S, y! * S, 0], [w! * S, y! * S, 0], [w! * S, y! * S, z! * S], [-w! * S, y! * S, z! * S]] as V3[]), { crease: 25, capA: false });
  bandPanel(m, { o: [0, -0.015 * S, 0.351 * S], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, 0.03 * S * Math.floor(0.36 / 0.03), 0.03 * S, c.seed % 6);
}

// ── 神龕 ────────────────────────────────────────────────

export type ShrineParams = { width: number; height: number };

/** 空的神龕：尖頂石碑，兩面都有深拱與空台座，頂上一圈殘環。原點 = 底面中心。 */
function buildShrine(m: RuinMesh, p: ShrineParams, c: RuinContext): void {
  const { rng } = c;
  const [w, H] = [p.width / 2, p.height];
  const d = 0.34;
  const eave = H * 0.62;
  loft(m, 'stone', [[0.1, 0.08, 0], [0.1, 0.08, 0.1], [-0.2, -0.24, 0.32]].map(([a, b, y]) => [[-w - a!, y!, d + b!], [w + a!, y!, d + b!], [w + a!, y!, -d - b!], [-w - a!, y!, -d - b!]] as V3[]), { crease: 20 });
  // 兩側的牆墩、尖頂。
  for (const s of [-1, 1]) boxOf(m, 'stone', [s > 0 ? w * 0.62 : -w, 0.2, -d], [s > 0 ? w : -w * 0.62, eave, d], { bevel: 0.05, jitter: 0.02, rng });
  const gable: V3[][] = [-d - 0.06, d + 0.06].map((z) => [[-w - 0.12, eave - 0.05, z], [w + 0.12, eave - 0.05, z], [w + 0.12, eave + 0.2, z], [0, H, z], [-w - 0.12, eave + 0.2, z]]);
  loft(m, 'stone', gable, { crease: 20 });
  const y0 = eave - w * 0.62 - 0.02;
  for (const s of [-1, 1]) {
    // 龕底：越往裡越暗，中央是空台座。
    const n = 9;
    const pts: V3[] = [[s * w * 0.62, 0.22, s * 0.06]];
    for (let i = 0; i <= n; i++) {
      const [x, y] = archPoint('round', w * 1.24, 1 - (2 * i) / n, 0);
      pts.push([s * x, y0 + y, s * 0.06]);
    }
    pts.push([-s * w * 0.62, 0.22, s * 0.06]);
    m.group('shade', () => {
      for (let i = 1; i + 1 < pts.length; i++) m.tri(pts[0]!, pts[i]!, pts[i + 1]!);
    }, { solid: false });
    const rim: V3[][] = [[0, 0.06], [0, d * 0.96], [0.1, d + 0.07], [0.22, d + 0.07], [0.24, d]].map(([o, z]) => {
      const l: V3[] = [];
      for (let i = 0; i <= n; i++) {
        const [x, y] = archPoint('round', w * 1.24, 1 - (2 * i) / n, o!);
        l.push([s * x, y0 + y, s * z!]);
      }
      return l;
    });
    loft(m, 'stone', rim.reverse(), { open: true, solid: false, crease: 35 });
    lathe(m, 'stone', [[0.34, 0.2], [0.3, 0.34], [0.2, 0.4], [0.2, 0.78], [0.3, 0.9], [0.1, 0.93]], 8, { frame: { o: [0, 0, s * d * 0.6], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 0.7] }, capA: false, crease: 30 });
    bandPanel(m, { o: [0, eave + 0.07, s * (d + 0.075)], x: [s, 0, 0], y: [0, 1, 0], z: [0, 0, s] }, Math.floor((w * 1.9) / 0.24) * 0.24, 0.24, c.seed % 6, true);
  }
  arcRing(m, frame([0, H + 0.42, 0]), { radius: 0.44, width: 0.13, depth: 0.12, from: rng.range(-60, 20), to: rng.range(200, 280), slot: 'brass', steps: 12 }, c);
}

// ── 方位石 ──────────────────────────────────────────────

export type WaystoneParams = { radius: number; height: number; chain: number };

/** 懸在路口上方的八面石：四面各刻一枚字形與往下的箭頭，由四條鏈吊著。原點 = 石頭中心。 */
function buildWaystone(m: RuinMesh, p: WaystoneParams, c: RuinContext): void {
  const { rng } = c;
  const [R, h] = [p.radius, p.height / 2];
  const sq = (r: number, y: number): V3[] => [[-r, y, -r], [r, y, -r], [r, y, r], [-r, y, r]];
  loft(m, 'stone', [sq(0.05, -h), sq(R * 0.72, -h * 0.16), sq(R * 0.78, -h * 0.08), sq(R * 0.78, h * 0.34), sq(R * 0.7, h * 0.42), sq(0.12, h)], { crease: 18 });
  loft(m, 'brass', [sq(R * 0.8, -h * 0.13), sq(R * 0.84, -h * 0.1), sq(R * 0.84, -h * 0.02), sq(R * 0.8, 0.01)], { crease: 20, capA: false, capB: false });
  for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    const face: Frame = { o: toFrame(f, 0, h * 0.14, R * 0.78), x: f.x, y: f.y, z: f.z };
    glyphRelief(m, 'brass', face, c.warden, (k * 2 + c.seed) % 6, Math.min(R * 1.1, h * 0.4), 0.09, c.mirror, 8);
    // 下半面的箭頭：順著斜面指向下方的岔路。
    const t = norm([0, h * 0.84, R * 0.67]);
    const g: Frame = { o: toFrame(f, 0, -h * 0.42, R * 0.52), x: f.x, y: norm(sub(toFrame(f, 0, t[1], t[2]), f.o)), z: norm(sub(toFrame(f, 0, -t[2], t[1]), f.o)) };
    arrow(m, 'bandLive', g, -90, R * 0.75, 0.05);
    tube(m, 'steel', catenary(toFrame(f, R * 0.55, h * 0.42, R * 0.55), toFrame(f, R * 1.6, h + p.chain, R * 1.6), 0.25, 4), 0.07, 4);
  }
  arcRing(m, { o: [0, h * 0.12, 0], x: [1, 0, 0], y: [0, 0.42, 0.9075], z: [0, -0.9075, 0.42] }, { radius: R * 1.45, width: R * 0.16, depth: R * 0.12, from: 25, to: 330, slot: 'brass', ticks: 32 }, c);
  rebar(m, [0, -h * 0.9, 0], [0.1, -1, 0], 0.9, 0.04, [rng.range(-0.5, 0.5), 0, 0.3]);
}

/** 立體的箭頭（平面、厚 t）：angle 0 = +x、90 = +y。 */
function arrow(m: RuinMesh, slot: RuinSlot, f: Frame, angle: number, size: number, t: number): void {
  const a = angle * RAD;
  const at = (u: number, v: number, z: number): V3 => toFrame(f, (Math.cos(a) * u - Math.sin(a) * v) * size, (Math.sin(a) * u + Math.cos(a) * v) * size, z);
  const poly = (pts: readonly V2[]): void => {
    const top = pts.map(([u, v]) => at(u, v, t));
    const bot = pts.map(([u, v]) => at(u * 1.03, v * 1.06, 0));
    m.group(slot, () => {
      for (let i = 1; i + 1 < pts.length; i++) m.tri(top[0]!, top[i]!, top[i + 1]!);
      for (let i = 0; i < pts.length; i++) {
        const j = (i + 1) % pts.length;
        m.quad(bot[i]!, bot[j]!, top[j]!, top[i]!);
      }
    }, { crease: 20 });
  };
  poly([[0.5, 0], [0.12, 0.34], [0.02, 0.24], [0.24, 0]]);
  poly([[0.24, 0], [0.02, -0.24], [0.12, -0.34], [0.5, 0]]);
  poly([[-0.5, -0.07], [0.3, -0.07], [0.3, 0.07], [-0.5, 0.07]]);
}

// ── 水閘 ────────────────────────────────────────────────

export type SluiceParams = { width: number; height: number };

/** 倒下的水閘門：鋼肋、鉚釘板、手輪與斷掉的導軌（xy 平面、原點 = 底邊中央）。 */
function buildSluice(m: RuinMesh, p: SluiceParams, c: RuinContext): void {
  const { rng } = c;
  const [w, H] = [p.width / 2, p.height];
  boxOf(m, 'plate', [-w, 0, -0.14], [w, H * 0.86, 0.14], { bevel: 0.06 });
  // 缺角：右上角撕開，露出鋼骨。
  for (let i = 0; i < 3; i++) boxOf(m, 'plate', [lerp(-w, w * 0.2, i / 3) + 0.05, H * 0.84, -0.12], [lerp(-w, w * 0.2, (i + 1) / 3) - 0.05, H * (0.99 - i * 0.05), 0.12], { bevel: 0.03, jitter: 0.05, rng });
  for (let j = 0; j < 4; j++) for (const s of [-1, 1]) boxOf(m, 'steel', [-w - 0.05, H * (0.08 + j * 0.24), s > 0 ? 0.12 : -0.34], [w + 0.05, H * (0.08 + j * 0.24) + 0.24, s > 0 ? 0.34 : -0.12], { bevel: 0.03 });
  for (const x of [-0.62, 0, 0.62]) for (const s of [-1, 1]) plainBox(m, 'steel', [x * w - 0.1, 0, s > 0 ? 0.14 : -0.26], [x * w + 0.1, H * 0.86, s > 0 ? 0.26 : -0.14]);
  for (const s of [-1, 1]) boxOf(m, 'stone', [s > 0 ? w : -w - 0.5, 0, -0.4], [s > 0 ? w + 0.5 : -w, H * (s > 0 ? 0.55 : 0.8), 0.4], { bevel: 0.08, jitter: 0.05, rng });
  for (const s of [-1, 1]) {
    const g: Frame = { o: [0, H * 0.46, s * 0.42], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, s] };
    arcRing(m, g, { radius: w * 0.48, width: w * 0.09, depth: 0.14, from: 0, to: 360, slot: 'brass', steps: 20 }, c);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      rod(m, 'brass', g.o, toFrame(g, Math.cos(a) * w * 0.46, Math.sin(a) * w * 0.46, 0), 0.05, 5);
    }
    lathe(m, 'brass', [[0.26, -0.2], [0.26, 0.08], [0.14, 0.16]], 8, { frame: { o: g.o, x: [1, 0, 0], y: [0, 0, s], z: [0, -s, 0] }, crease: 30 });
  }
  bandPanel(m, { o: [0, H * 0.75, 0.15], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, Math.floor((w * 1.7) / 0.6) * 0.6, 0.6, c.seed % 6);
  for (let i = 0; i < 4; i++) rebar(m, [w * (0.3 + i * 0.18), H * 0.84, 0], [rng.range(-0.2, 0.3), 1, 0], rng.range(0.7, 1.6), 0.035, [rng.range(0, 0.8), 0, rng.range(-0.5, 0.5)]);
}

// ── 石櫃與貨櫃 ──────────────────────────────────────────

export type CabinetParams = { width: number; depth: number; height: number; /** shelf 石造書櫃／crate 晶格貨櫃。 */ style: string };

/** 蓋住高掩體碰撞盒的石櫃或貨櫃：輪廓和碰撞盒相差 ≤ 0.12 m。 */
function buildCabinet(m: RuinMesh, p: CabinetParams, c: RuinContext): void {
  const { rng } = c;
  const [x, z, H] = [p.width / 2, p.depth / 2, p.height];
  const long = p.width >= p.depth;
  const L = long ? x : z;
  const T = long ? z : x;
  // 在長邊的座標系裡做：u 沿長邊、w 朝外。
  const base = long ? IDENTITY : frame([0, 0, 0], 90);
  if (p.style === 'crate') {
    boxOf(m, 'plate', [-L + 0.05, 0.12, -T + 0.05], [L - 0.05, H - 0.1, T - 0.05], { frame: base, bevel: 0.05 });
    const ribs = Math.max(3, Math.round((L * 2) / 0.55));
    for (const s of [-1, 1]) {
      const f = s > 0 ? base : { ...base, x: mul(base.x, -1), z: mul(base.z, -1) };
      for (let i = 1; i < ribs; i++) {
        const u = -L + (L * 2 * i) / ribs;
        plainBox(m, 'plate', [u - 0.09, 0.22, T - 0.06], [u + 0.09, H - 0.22, T + 0.03], f, ['-z']);
      }
      for (const y of [0, H - 0.2]) plainBox(m, 'steel', [-L - 0.04, y, T - 0.16], [L + 0.04, y + 0.2, T + 0.06], f);
      for (const u of [-1, 1]) boxOf(m, 'steel', [u > 0 ? L - 0.16 : -L - 0.05, 0, T - 0.16], [u > 0 ? L + 0.05 : -L + 0.16, H, T + 0.07], { frame: f, bevel: 0.02 });
      // 舊標誌：漆在櫃身上的環與字形。
      const o = toFrame(f, L * 0.42, H * 0.56, T + 0.045);
      arcRing(m, { o, x: f.x, y: f.y, z: f.z }, { radius: H * 0.17, width: H * 0.035, depth: 0.02, from: 20, to: 320, relief: true, slot: 'brass', steps: 14 }, c);
      bandPanel(m, { o: toFrame(f, -L * 0.36, H * 0.56, T + 0.05), x: f.x, y: f.y, z: f.z }, Math.max(1, Math.floor((L * 0.8) / 0.42)) * 0.42, 0.42, (c.seed + s + 6) % 6);
    }
    return;
  }
  boxOf(m, 'stone', [-L - 0.08, 0, -T - 0.08], [L + 0.08, 0.24, T + 0.08], { frame: base, bevel: 0.05, skip: ['-y'] });
  boxOf(m, 'stone', [-L - 0.1, H - 0.26, -T - 0.1], [L + 0.1, H, T + 0.1], { frame: base, bevel: 0.06 });
  plainBox(m, 'shade', [-L + 0.06, 0.24, -T + 0.09], [L - 0.06, H - 0.26, T - 0.09], base, ['-y', '+y']);
  const cols = Math.max(2, Math.round((L * 2) / 1.3));
  const rows = 3;
  for (const s of [-1, 1]) {
    const f: Frame = s > 0 ? base : { ...base, x: mul(base.x, -1), z: mul(base.z, -1) };
    for (let i = 0; i <= cols; i++) {
      const u = clamp(-L + (L * 2 * i) / cols, -L + 0.09, L - 0.09);
      boxOf(m, 'stone', [u - 0.1, 0.22, T - 0.2], [u + 0.1, H - 0.24, T + 0.03], { frame: f, bevel: 0.03, skip: ['-z', '-y', '+y'] });
    }
    for (let j = 1; j < rows; j++) plainBox(m, 'stone', [-L + 0.05, lerp(0.24, H - 0.26, j / rows) - 0.05, T - 0.18], [L - 0.05, lerp(0.24, H - 0.26, j / rows) + 0.05, T], f, ['-z', '-x', '+x']);
    // 櫃裡剩下的卷軸與晶板，多半是空的。
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const n = rng.int(0, 4);
      const y = lerp(0.24, H - 0.26, j / rows) + 0.05;
      for (let k = 0; k < n; k++) {
        const u = -L + ((L * 2) / cols) * (i + 0.2 + k * 0.16);
        const h = rng.range(0.28, 0.52);
        plainBox(m, k % 3 === 1 ? 'brass' : k % 3 === 0 ? 'core' : 'inlay', [u - 0.06, y, T - 0.14], [u + 0.05, y + h, T - 0.03], f, ['-y', '-z']);
      }
    }
    bandPanel(m, { o: toFrame(f, 0, H - 0.13, T + 0.11), x: f.x, y: f.y, z: f.z }, Math.floor((L * 1.8) / 0.17) * 0.17, 0.17, c.seed % 6);
  }
  for (const s of [-1, 1]) boxOf(m, 'stone', [s > 0 ? L - 0.1 : -L, 0.22, -T], [s > 0 ? L : -L + 0.1, H - 0.24, T], { frame: base, bevel: 0.03, skip: ['-y', '+y'] });
}

// ── 石刻路標 ────────────────────────────────────────────

export type WaymarkParams = { size: number; /** 箭頭方向（度）：0 = 往右、90 = 往上、180 = 往左。 */ dir: number; glyph: number };

/** 門旁的路標：石板上刻一枚字形、下面一個箭頭（貼牆，凸出 ≤ 0.12 m）。 */
function buildWaymark(m: RuinMesh, p: WaymarkParams, c: RuinContext): void {
  const s = p.size;
  boxOf(m, 'stone', [-s * 0.42, 0, 0], [s * 0.42, s * 1.5, 0.07], { bevel: 0.03, skip: ['-z'], jitter: 0.02, rng: c.rng });
  plainBox(m, 'inlay', [-s * 0.34, s * 0.08, 0.06], [s * 0.34, s * 1.42, 0.075], IDENTITY, ['-z']);
  const f = (y: number): Frame => ({ o: [0, y, 0.075], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
  glyphRelief(m, 'brass', f(s * 1.02), c.warden, p.glyph, s * 0.55, 0.035, c.mirror, 8);
  arrow(m, 'bandLive', f(s * 0.36), p.dir, s * 0.52, 0.03);
}

// ── 跑牆導引線 ──────────────────────────────────────────

export type RunLineParams = { length: number; /** 刻度的間距（m）。 */ step: number };

/** 可跑牆面上的水平導引線：一條黃銅細線加短刻度（貼牆，凸出 0.03 m，不影響跑牆）。原點 = 線的中央。 */
function buildRunLine(m: RuinMesh, p: RunLineParams): void {
  const h = p.length / 2;
  plainBox(m, 'brass', [-h, -0.045, 0], [h, 0.045, 0.03], IDENTITY, ['-z']);
  const n = Math.max(1, Math.round(p.length / p.step));
  for (let i = 0; i <= n; i++) {
    const x = Math.max(-h + 0.04, Math.min(h - 0.04, -h + (p.length * i) / n));
    plainBox(m, 'brass', [x - 0.035, -0.2, 0], [x + 0.035, -0.045, 0.025], IDENTITY, ['-z', '+y']);
  }
}

// ── 斜行的隊伍浮雕 ──────────────────────────────────────

export type FriezeParams = { length: number; height: number; /** 從左到右往下降多少（m）。 */ drop: number; steps: number };

/** 沿牆一整面的朝聖隊伍，跟著階梯一階一階往下（往 +x 下降）；原點 = 左端下緣。貼牆 ≤ 0.2 m。 */
function buildFrieze(m: RuinMesh, p: FriezeParams, c: RuinContext): void {
  const n = Math.max(1, Math.round(p.steps));
  const w = p.length / n;
  const h = p.height;
  for (let i = 0; i < n; i++) {
    const x0 = i * w;
    const y0 = -(p.drop * i) / n;
    const y1 = y0 - p.drop / n;
    // 每一格是平行四邊形：框、浮雕板、上緣的晶紋。
    const at = (x: number, y: number, z: number): V3 => [x0 + x, y + lerp(y0, y1, x / w), z];
    const uv = (x: number, y: number): V2 => [(x0 + x) * (4 / h), y * (4 / h)];
    m.group('procession', () => m.quad(at(0, 0.3, 0.03), at(w, 0.3, 0.03), at(w, h - 0.3, 0.03), at(0, h - 0.3, 0.03), { uv: [uv(0, 0), uv(w, 0), uv(w, h - 0.6), uv(0, h - 0.6)] }), { solid: false });
    for (const [a, b, d] of [[0, 0.34, 0.18], [h - 0.34, h, 0.18]] as const) loft(m, 'stone', [0, w].map((x) => [at(x, a, 0), at(x, a, d * 0.7), at(x, a + (b - a) * 0.4, d), at(x, b, d), at(x, b, 0)]), { crease: 25, capA: i === 0, capB: i === n - 1 });
    plainBox(m, 'brass', [x0 + w - 0.12, y1 + 0.1, 0], [x0 + w + 0.12, y1 + h - 0.1, 0.17], IDENTITY, ['-z']);
    const bh = clamp(h * 0.12, 0.3, 0.6);
    const cells = Math.floor((w * 0.94) / bh);
    const off = (w - cells * bh) / 2;
    bandStrip(m, [at(off, h + 0.05, 0.03), at(w - off, h + 0.05, 0.03)], [at(off, h + 0.05 + bh, 0.03), at(w - off, h + 0.05 + bh, 0.03)], bh, (c.seed + i) % 6, i % 2 === 0);
  }
}

// ── 盤旋的航跡 ──────────────────────────────────────────

export type SpiralParams = { /** 方塔的邊長、總高、繞幾圈。 */ width: number; height: number; turns: number; band: number };

/** 繞著方塔往上的晶紋線：越高越亮（下半沒電、上半發光）。貼牆 ≤ 0.08 m。原點 = 塔底中心。 */
function buildSpiral(m: RuinMesh, p: SpiralParams, c: RuinContext): void {
  const h = p.width / 2;
  const n = Math.max(4, Math.round(p.turns * 4));
  const rise = p.height / n;
  for (let i = 0; i < n; i++) {
    const f = frame([0, 0, 0], i * 90);
    const y0 = rise * i;
    const at = (u: number, v: number, z: number): V3 => toFrame(f, u * h, y0 + rise * (u * 0.5 + 0.5) + v, h + z);
    const t = i / (n - 1);
    const b = p.band * lerp(0.7, 1.15, t);
    const lit = t > 0.35;
    bandStrip(m, [at(-1, 0, 0.03), at(0, 0, 0.03), at(1, 0, 0.03)], [at(-1, b, 0.03), at(0, b, 0.03), at(1, b, 0.03)], b, (c.seed + i) % 6, lit);
    for (const v of [-0.1, b]) loft(m, 'brass', [-1, 1].map((u) => [at(u, v, 0), at(u, v, 0.07), at(u, v + 0.1, 0.07), at(u, v + 0.1, 0)]), { crease: 25, capA: false, capB: false });
    // 下面跟著一條沒電的舊航跡：很淺的石線。
    loft(m, 'stone', [-1, 1].map((u) => [at(u, -0.62, 0), at(u, -0.62, 0.05), at(u, -0.36, 0.05), at(u, -0.36, 0)]), { crease: 25, capA: false, capB: false });
  }
}

// ── 圓庫門 ──────────────────────────────────────────────

export type VaultDoorParams = { radius: number; /** 開了幾度。 */ open: number };

/** 圓形的石造庫門：牆上是門框與暗的門洞，門扇往一側打開（下緣要離地 ≥ 3 m 的部分才會凸出來）。原點 = 圓心。 */
function buildVaultDoor(m: RuinMesh, p: VaultDoorParams, c: RuinContext): void {
  const R = p.radius;
  arcRing(m, IDENTITY, { radius: R * 1.1, width: R * 0.2, depth: 0.33, from: 0, to: 360, relief: true, band: 'live' }, c);
  const Z: Frame = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] };
  lathe(m, 'shade', [[R * 1.0, 0.015], [0.01, 0.015]], 28, { frame: Z, capA: false, capB: false, solid: false });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.13;
    const g: Frame = { o: [Math.cos(a) * R * 1.02, Math.sin(a) * R * 1.02, 0], x: [Math.sin(a), -Math.cos(a), 0], y: [Math.cos(a), Math.sin(a), 0], z: [0, 0, 1] };
    plainBox(m, 'brass', [-R * 0.05, -R * 0.08, 0], [R * 0.05, R * 0.03, 0.25], g, ['-z']);
  }
  // 門洞裡漏出來的光：一道弧形的縫。
  arcRing(m, IDENTITY, { radius: R * 0.93, width: R * 0.05, depth: 0.04, from: 100, to: 262, relief: true, slot: 'bandLive', steps: 16 }, c);
  // 門扇：以右側為軸打開。
  const a = p.open * RAD;
  const hinge: V3 = [R * 0.98, 0, 0.3];
  const ux: V3 = [Math.cos(a), 0, -Math.sin(a)];
  const uz: V3 = [Math.sin(a), 0, Math.cos(a)];
  const D: Frame = { o: mad(hinge, ux, -R * 0.95), x: ux, y: [0, 1, 0], z: uz };
  const L: Frame = { o: D.o, x: D.x, y: D.z, z: mul(D.y, -1) };
  const t = R * 0.16;
  lathe(m, 'stone', [[R * 0.9, 0], [R * 0.94, t * 0.2], [R * 0.94, t * 0.8], [R * 0.86, t], [R * 0.7, t], [R * 0.66, t * 0.8], [R * 0.3, t * 0.8], [R * 0.3, t * 1.15], [0.01, t * 1.15]], c.detail === 0 ? 16 : 30, { frame: L, crease: 28 });
  const lo: V3[] = [];
  const up: V3[] = [];
  for (let i = 0; i <= 28; i++) {
    const q = Math.PI / 2 - (i / 28) * TAU;
    lo.push(toFrame(D, Math.cos(q) * R * 0.72, Math.sin(q) * R * 0.72, t + 0.015));
    up.push(toFrame(D, Math.cos(q) * R * 0.85, Math.sin(q) * R * 0.85, t + 0.015));
  }
  bandStrip(m, lo, up, R * 0.13, c.seed % 6);
  for (let i = 0; i < 8; i++) {
    const q = (i / 8) * TAU;
    const g: Frame = { o: D.o, x: norm(sub(toFrame(D, Math.sin(q), -Math.cos(q), 0), D.o)), y: norm(sub(toFrame(D, Math.cos(q), Math.sin(q), 0), D.o)), z: D.z };
    plainBox(m, i % 2 ? 'steel' : 'brass', [-R * 0.035, R * 0.3, t * 0.7], [R * 0.035, R * 0.68, t * 1.05], g);
  }
  arcRing(m, { ...D, o: mad(D.o, D.z, t * 1.5) }, { radius: R * 0.24, width: R * 0.05, depth: R * 0.05, from: 0, to: 360, slot: 'brass', steps: 16 }, c);
  for (const y of [-0.45, 0.45]) boxOf(m, 'steel', [R * 0.9, y * R - 0.25, 0.02], [R * 1.12, y * R + 0.25, 0.5], { bevel: 0.05 });
}

// ── 聖路地面 ────────────────────────────────────────────

export type WayFloorParams = { width: number; length: number; damage: number; /** path 直行的聖路／flow 乾涸的水道。 */ style: string };

/** 沿 z 的地面鑲嵌（厚 ≤ 0.03 m）：兩側黃銅線、晶紋帶、每隔幾公尺一道刻度；水道則是一波一波的水紋。 */
function buildWayFloor(m: RuinMesh, p: WayFloorParams, c: RuinContext): void {
  const { rng } = c;
  const [w, L] = [p.width / 2, p.length];
  const n = Math.max(3, Math.round(L / 2.4));
  const d = L / n;
  const quad = (slot: RuinSlot, x0: number, x1: number, z0: number, z1: number, y: number): void => m.group(slot, () => m.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]), { solid: false });
  const flow = p.style === 'flow';
  for (let i = 0; i < n; i++) {
    const [z0, z1] = [-L / 2 + d * i, -L / 2 + d * (i + 1)];
    if (rng.float() > p.damage * 0.6) quad('inlay', -w * 0.62, w * 0.62, z0 + 0.03, z1 - 0.03, 0.01);
    for (const s of [-1, 1]) {
      if (rng.float() > p.damage * 0.5) quad('brass', s * w * 0.66 - 0.04, s * w * 0.66 + 0.04, z0, z1, 0.018);
      if (rng.float() > p.damage * 0.4) quad('stone', Math.min(s * w * 0.7, s * w), Math.max(s * w * 0.7, s * w), z0 + 0.02, z1 - 0.02, 0.014);
    }
    if (flow) {
      // 水紋：弧形的黃銅細線。
      if (rng.float() < p.damage * 0.4) continue;
      const pts: V3[] = [];
      for (let k = 0; k <= 8; k++) pts.push([lerp(-w * 0.56, w * 0.56, k / 8), 0.02, (z0 + z1) / 2 + Math.sin((k / 8) * Math.PI) * d * 0.42]);
      m.group('brass', () => {
        for (let k = 0; k < 8; k++) m.quad([pts[k]![0], 0.02, pts[k]![2] + 0.05], [pts[k + 1]![0], 0.02, pts[k + 1]![2] + 0.05], [pts[k + 1]![0], 0.02, pts[k + 1]![2] - 0.05], [pts[k]![0], 0.02, pts[k]![2] - 0.05]);
      }, { solid: false });
    } else if (i % 2 === 0 && rng.float() > p.damage * 0.3) quad('brass', -w * 0.62, w * 0.62, z0 - 0.04, z0 + 0.04, 0.02);
  }
  if (flow) return;
  // 中線的晶紋帶：分段、有缺。
  const bh = Math.min(0.9, w * 0.4);
  for (let i = 0; i < n; i += 2) {
    if (rng.float() < p.damage * 0.4) continue;
    const cells = Math.max(1, Math.floor((d * 1.7) / bh));
    const z = -L / 2 + d * (i + 1);
    if (z + (cells * bh) / 2 > L / 2) continue;
    bandPanel(m, { o: [0, 0.02, z], x: [0, 0, -1], y: [-1, 0, 0], z: [0, 1, 0] }, cells * bh, bh, (c.seed + i) % 6);
  }
}

const S = 0.4;
/** 環的範圍（含斷口的鋼筋）。 */
const ringBox = (r: number, w: number, d: number): { min: [number, number, number]; max: [number, number, number] } => {
  const R = r + w * 0.5 + 0.2 + w;
  return { min: [-R, -R, -d / 2 - S - w * 0.5], max: [R, R, d / 2 + S + w * 0.5] };
};

export const SANCTUM = [
  defineRuin<RingParams>({
    kind: 'ring',
    label: '石環',
    group: 'arch',
    limit: () => 2700,
    defaults: { radius: 6, width: 1.2, depth: 1, from: -60, to: 240, band: 'live', ticks: 48, relief: false, spokes: 0 },
    options: { band: ['none', 'dark', 'live'] },
    ranges: { radius: [1, 16, 0.25], width: [0.2, 3, 0.05], depth: [0.1, 3, 0.05], from: [-180, 180, 5], to: [0, 540, 5], ticks: [0, 90, 1], spokes: [0, 16, 1] },
    variants: [{ label: '斷環', params: {} }, { label: '完整的環門', params: { from: 0, to: 360 } }, { label: '貼牆的環徽', params: { relief: true, depth: 0.3, spokes: 8, from: 0, to: 360 } }],
    bounds: (p) => ringBox(p.radius, p.width, p.depth * (p.relief ? 2 : 1)),
    build: buildRing,
  }),
  defineRuin<StarChartParams>({
    kind: 'starChart',
    label: '星圖牆',
    group: 'wall',
    limit: () => 3700,
    defaults: { radius: 3.8, depth: 0.3, live: true, rays: 0 },
    ranges: { radius: [1.5, 9, 0.1], depth: [0.1, 0.35, 0.01], rays: [0, 32, 2] },
    variants: [{ label: '星圖', params: {} }, { label: '日盤', params: { rays: 24, radius: 5 } }],
    bounds: (p) => ({ min: [-p.radius - 0.1, -p.radius - 0.1, 0], max: [p.radius + 0.1, p.radius + 0.1, p.depth + 0.12] }),
    build: buildStarChart,
  }),
  defineRuin<ArmillaryParams>({
    kind: 'armillary',
    label: '渾天儀',
    group: 'arch',
    limit: () => 3450,
    defaults: { radius: 4, hang: 3, stem: 0, guy: 0 },
    ranges: { radius: [1.5, 8, 0.1], hang: [0, 14, 0.5], stem: [0, 6, 0.1], guy: [0, 16, 0.1] },
    variants: [{ label: '吊掛', params: {} }, { label: '立座', params: { hang: 0, stem: 2 } }],
    bounds: (p) => {
      const r = Math.max(p.radius * 1.25, p.guy + 0.1);
      return { min: [-r, -p.radius * 1.2 - p.stem, -r], max: [r, p.radius * 1.2 + Math.max(p.hang, p.guy * 0.42 + 0.1), r] };
    },
    build: buildArmillary,
  }),
  defineRuin<SpinRingParams>({
    kind: 'spinRing',
    label: '渾天儀內環',
    group: 'arch',
    limit: () => 700,
    defaults: { radius: 3, width: 0.24 },
    ranges: { radius: [0.5, 8, 0.1], width: [0.05, 0.6, 0.01] },
    variants: [{ label: '一圈', params: {} }],
    bounds: (p) => ({ min: [-p.radius - 0.6, -p.width * 2, -p.radius - 0.6], max: [p.radius + 0.6, p.width * 2, p.radius + 0.6] }),
    build: (m, p, c) => armillaryRing(m, p.radius, p.width, c.detail),
  }),
  defineRuin<SundialParams>({
    kind: 'sundial',
    label: '日晷',
    group: 'arch',
    limit: () => 1950,
    defaults: { radius: 3.4, tilt: 38 },
    ranges: { radius: [1.5, 7, 0.1], tilt: [0, 90, 1] },
    variants: [{ label: '斷針', params: {} }],
    bounds: (p) => ({ min: [-p.radius * 1.4, -p.radius * 1.3, -p.radius * 1.4], max: [p.radius * 1.4, p.radius * 1.4, p.radius * 1.4] }),
    build: buildSundial,
  }),
  defineRuin<BellParams>({
    kind: 'bell',
    label: '裂開的銅鐘',
    group: 'repair',
    limit: () => 2200,
    defaults: { radius: 2.4, height: 4.4, chain: 4 },
    ranges: { radius: [0.8, 5, 0.1], height: [1.5, 9, 0.1], chain: [0, 16, 0.5] },
    variants: [{ label: '垂吊', params: {} }],
    bounds: (p) => ({ min: [-p.radius * 1.15, -0.3, -p.radius * 1.15], max: [p.radius * 1.15, p.height * 1.02 + p.radius * 0.7 + p.chain, p.radius * 1.15] }),
    build: buildBell,
  }),
  defineRuin<PierParams>({
    kind: 'pier',
    label: '方柱外衣',
    group: 'column',
    limit: () => 1000,
    defaults: { width: 2, height: 14, cap: 0.8, flare: 0.2, style: 'cluster', skin: 0.17 },
    options: { style: ['cluster', 'plain', 'live'] },
    ranges: { width: [0.8, 5, 0.1], height: [3, 26, 0.5], cap: [0, 1.5, 0.1], flare: [0.1, 0.4, 0.01], skin: [0.05, 0.17, 0.01] },
    variants: [{ label: '束柱', params: {} }, { label: '素柱', params: { style: 'plain', width: 1.4, height: 11, cap: 0.7 } }],
    bounds: (p) => {
      const r = p.width / 2 + Math.max(0.26, p.flare + 0.12);
      return { min: [-r, 0, -r], max: [r, p.height + p.cap + 0.02, r] };
    },
    build: buildPier,
  }),
  defineRuin<SpandrelParams>({
    kind: 'spandrel',
    label: '樓板下的拱',
    group: 'arch',
    limit: (p) => 200 + Math.max(1, p.bays) * 420,
    defaults: { length: 15, height: 2.2, bays: 3, depth: 0.7, ruin: 0 },
    ranges: { length: [3, 40, 0.5], height: [1, 8, 0.1], bays: [1, 8, 1], depth: [0.3, 1.6, 0.1], ruin: [0, 1, 0.05] },
    variants: [{ label: '三連拱', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.7, -0.6, -p.depth / 2 - 0.4], max: [p.length / 2 + 0.7, p.height * 1.1 + 0.3, p.depth / 2 + 0.4] }),
    build: buildSpandrel,
  }),
  defineRuin<FeetParams>({
    kind: 'stoneFoot',
    label: '斷在小腿的石足',
    group: 'colossus',
    limit: () => 1500,
    defaults: { height: 9, side: 'right' },
    options: { side: ['left', 'right'] },
    ranges: { height: [3, 20, 0.5] },
    variants: [{ label: '右腳', params: {} }, { label: '左腳', params: { side: 'left' } }],
    bounds: (p) => {
      const k = p.height / 9;
      return { min: [-2.7 * k, -0.55 * k, -3.4 * k], max: [2.7 * k, 11.5 * k, 6 * k] };
    },
    build: buildFeet,
  }),
  defineRuin<GripParams>({
    kind: 'wallGrip',
    label: '攀牆的手',
    group: 'colossus',
    limit: () => 1700,
    defaults: { width: 8, drop: 6 },
    ranges: { width: [3, 16, 0.5], drop: [2, 12, 0.5] },
    variants: [{ label: '抓住牆頂', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.65, -p.drop - 0.6, -0.95], max: [p.width * 1.2, p.width * 0.32, 1.1 + p.width * 0.27] }),
    build: buildGrip,
  }),
  defineRuin<GuardParams>({
    kind: 'guard',
    label: '無頭守衛像',
    group: 'colossus',
    limit: () => 1500,
    defaults: { height: 5.5, held: 'staff' },
    options: { held: ['staff', 'shield'] },
    ranges: { height: [2, 12, 0.25] },
    variants: [{ label: '環杖', params: {} }, { label: '圓盾', params: { held: 'shield' } }],
    bounds: (p) => ({ min: [-p.height * 0.24, -p.height * 0.21, 0], max: [p.height * 0.24, p.height * 1.2, p.height * 0.4] }),
    build: buildGuard,
  }),
  defineRuin<ShrineParams>({
    kind: 'shrine',
    label: '空神龕',
    group: 'wall',
    limit: () => 1300,
    defaults: { width: 2.6, height: 3.6 },
    ranges: { width: [1.2, 5, 0.1], height: [2, 7, 0.1] },
    variants: [{ label: '兩面神龕', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.3, 0, -0.6], max: [p.width / 2 + 0.3, p.height + 1.3, 0.6] }),
    build: buildShrine,
  }),
  defineRuin<WaystoneParams>({
    kind: 'waystone',
    label: '方位石',
    group: 'arch',
    limit: () => 2050,
    defaults: { radius: 1.7, height: 5, chain: 4 },
    ranges: { radius: [0.6, 4, 0.1], height: [2, 10, 0.1], chain: [0, 14, 0.5] },
    variants: [{ label: '懸吊', params: {} }],
    bounds: (p) => ({ min: [-p.radius * 1.75, -p.height / 2 - 1.2, -p.radius * 1.75], max: [p.radius * 1.75, p.height / 2 + p.chain + 0.2, p.radius * 1.75] }),
    build: buildWaystone,
  }),
  defineRuin<SluiceParams>({
    kind: 'sluice',
    label: '倒下的水閘',
    group: 'lattice',
    limit: () => 2200,
    defaults: { width: 5, height: 6 },
    ranges: { width: [2, 10, 0.5], height: [2, 12, 0.5] },
    variants: [{ label: '閘門', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.7, -0.1, -0.8], max: [p.width / 2 + 0.9, p.height + 1.8, 0.8] }),
    build: buildSluice,
  }),
  defineRuin<CabinetParams>({
    kind: 'cabinet',
    label: '石櫃與貨櫃',
    group: 'ground',
    limit: () => 1300,
    defaults: { width: 5, depth: 1.6, height: 2.8, style: 'shelf' },
    options: { style: ['shelf', 'crate'] },
    ranges: { width: [1, 10, 0.1], depth: [0.8, 6, 0.1], height: [1.5, 4, 0.1] },
    variants: [{ label: '石造書櫃', params: {} }, { label: '晶格貨櫃', params: { style: 'crate' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.15, 0, -p.depth / 2 - 0.15], max: [p.width / 2 + 0.15, p.height + 0.02, p.depth / 2 + 0.15] }),
    build: buildCabinet,
  }),
  defineRuin<RunLineParams>({
    kind: 'runLine',
    label: '跑牆導引線',
    group: 'wall',
    limit: () => 420,
    defaults: { length: 10, step: 2 },
    ranges: { length: [1, 60, 0.1], step: [0.5, 6, 0.1] },
    variants: [{ label: '10 m', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2, -0.2, 0], max: [p.length / 2, 0.05, 0.03] }),
    build: buildRunLine,
  }),
  defineRuin<WaymarkParams>({
    kind: 'waymark',
    label: '石刻路標',
    group: 'wall',
    limit: () => 500,
    defaults: { size: 1.1, dir: 0, glyph: 0 },
    ranges: { size: [0.5, 2.5, 0.1], dir: [-180, 180, 45], glyph: [0, 5, 1] },
    variants: [{ label: '往右', params: {} }, { label: '往上', params: { dir: 90, glyph: 2 } }],
    bounds: (p) => ({ min: [-p.size * 0.5, -0.03, 0], max: [p.size * 0.5, p.size * 1.55, 0.16] }),
    build: buildWaymark,
  }),
  defineRuin<FriezeParams>({
    kind: 'frieze',
    label: '斜行的隊伍浮雕',
    group: 'wall',
    limit: (p) => 60 + Math.max(1, p.steps) * 90,
    defaults: { length: 24, height: 4, drop: 6, steps: 4 },
    ranges: { length: [4, 60, 1], height: [2, 8, 0.25], drop: [0, 14, 0.5], steps: [1, 12, 1] },
    variants: [{ label: '往下走', params: {} }],
    bounds: (p) => ({ min: [-0.2, -p.drop - 0.1, 0], max: [p.length + 0.2, p.height + 0.8, 0.25] }),
    build: buildFrieze,
  }),
  defineRuin<SpiralParams>({
    kind: 'spiral',
    label: '盤旋的航跡',
    group: 'wall',
    limit: (p) => 40 + p.turns * 160,
    defaults: { width: 11, height: 24, turns: 2, band: 0.7 },
    ranges: { width: [3, 16, 0.5], height: [6, 34, 0.5], turns: [1, 5, 0.25], band: [0.3, 1.6, 0.05] },
    variants: [{ label: '兩圈', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.1, -0.7, -p.width / 2 - 0.1], max: [p.width / 2 + 0.1, p.height + p.band * 1.2 + 0.2, p.width / 2 + 0.1] }),
    build: buildSpiral,
  }),
  defineRuin<VaultDoorParams>({
    kind: 'vaultDoor',
    label: '圓形庫門',
    group: 'wall',
    limit: () => 2600,
    defaults: { radius: 3, open: 62 },
    ranges: { radius: [1.5, 6, 0.1], open: [0, 110, 1] },
    variants: [{ label: '半開', params: {} }],
    bounds: (p) => ({ min: [-p.radius * 1.25, -p.radius * 1.25, 0], max: [p.radius * 1.9, p.radius * 1.25, p.radius * 2.1] }),
    build: buildVaultDoor,
  }),
  defineRuin<WayFloorParams>({
    kind: 'wayFloor',
    label: '聖路地面',
    group: 'ground',
    limit: (p) => 80 + p.length * 14,
    defaults: { width: 6, length: 24, damage: 0.4, style: 'path' },
    options: { style: ['path', 'flow'] },
    ranges: { width: [2, 16, 0.5], length: [4, 64, 1], damage: [0, 1, 0.05] },
    variants: [{ label: '聖路', params: {} }, { label: '乾涸的水道', params: { style: 'flow' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.05, 0, -p.length / 2 - 0.1], max: [p.width / 2 + 0.05, 0.05, p.length / 2 + 0.1] }),
    build: buildWayFloor,
  }),
];


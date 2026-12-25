// 鍛神祭壇的主角與大件（M7-11）：沒有完成的巨大兵器、扛著重量的人、爐膛與鎖鏈。每種只當一間房的主角（用法見 rooms/forgeWorks/looks.ts）。
//   crossHammers 相碰的雙錘／bearers 扛鑄塊的隊伍／bellows 風箱（板子由 RuinDecor.animate 開合）／wound 牆上的裂口／lavaFall 熔流與熔渣瀑布
//   armorMold 盔甲空模／greatSword 巨劍／atlas 跪姿的扛鼎者／greatBowl 大坩堝口／scaleBelt 甲片長帶／skyWell 圓形天光／greatChain 巨鏈／chainWheel 鏈輪
//   furnaceGate 爐膛大門／hearthGod 胸口有爐門的神像／fireHand 托火的手／splitAnvil 裂成兩半的鐵砧／greatShield 鍛造盾／greatHelm 巨盔
//   titanFist 往上伸的拳／furnaceSlit 直立的爐縫／smithStatue 未完成的神像／chainSwag 垂鏈
// 貼牆的構件 z = 0 是牆面、往 +z；3 m 以下凸出 ≤ 0.35 m，以上由房間給 overhang。
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { hand, type Detail } from '@/world/ruins/figure';
import { IDENTITY, TAU, boxOf, circle, clamp, frame, frameAlong, lathe, lerp, loft, plainBox, rock, toFrame, tube, type Frame, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { bandPanel, glyphRelief, rectRing } from '@/world/ruins/profiles';
import { anvilSolid, chainLinks, droop, fist, ingot, sawBand, squareHoop, trapMould, trapOutline } from '@/world/ruins/altar';
import { flat } from '@/world/ruins/tomb';

const cap = (n: number, u = n) => (_p: unknown, d: number): number => (d === 2 ? u : n);
const shift = (f: Frame, x: number, y: number, z: number): Frame => ({ ...f, o: toFrame(f, x, y, z) });

// ── 錘與劍 ──────────────────────────────────────────────

/** 錘：f 的原點在柄尾、y 沿著柄；錘頭朝 ±x。L = 柄長、s = 錘頭長。 */
export function hammer(m: RuinMesh, f: Frame, L: number, s: number, detail: number): void {
  const r = s * 0.075;
  tube(m, 'steel', [toFrame(f, 0, 0, 0), toFrame(f, 0, L, 0)], r, detail === 0 ? 5 : 8, { crease: 50 });
  if (detail > 0) for (const t of [0.04, 0.2, 0.36]) lathe(m, 'brass', [[r, L * t], [r * 1.5, L * t + r * 0.6], [r * 1.5, L * t + r * 1.6], [r, L * t + r * 2.2]], 8, { frame: f, capA: false, capB: false, crease: 30 });
  const g: Frame = { o: toFrame(f, 0, L, 0), x: f.y, y: f.x, z: [-f.z[0], -f.z[1], -f.z[2]] };
  const h = s * 0.27;
  // 錘身：中間收腰，兩端是外張的方面。
  loft(m, 'stone', ([[-0.5, 0.86], [-0.46, 1], [-0.3, 1], [-0.22, 0.74], [0.22, 0.74], [0.3, 1], [0.46, 1], [0.5, 0.86]] as const).map(([y, k]) => rectRing(h * k, h * k, h * 0.22, y * s, g)), { crease: 22 });
  for (const y of [-0.4, 0.33]) squareHoop(m, 'steel', h * 1.0, h * 1.0, y * s, s * 0.07, s * 0.02, g, h * 0.22);
  if (detail > 0) for (const q of [1, -1]) bandPanel(m, { o: toFrame(g, 0, 0, q * h * 0.76), x: q > 0 ? [-g.y[0], -g.y[1], -g.y[2]] : g.y, y: g.x, z: q > 0 ? g.z : [-g.z[0], -g.z[1], -g.z[2]] }, s * 0.36, s * 0.18, 1);
}

export interface BladeOptions {
  /** raw 還沒開鋒（邊緣粗、有缺口、結渣）／finished 完成（刃亮、中央晶紋）／stone 石頭的浮雕。 */
  state: string;
  /** 刀身寬與厚（m）。 */
  width: number;
  thick: number;
  detail: number;
  seed: number;
}

/** 巨劍：f 的原點在柄頭、y 朝劍尖、z = 面。L = 全長。 */
export function blade(m: RuinMesh, f: Frame, L: number, o: BladeOptions): void {
  const { width: W, thick: T, detail } = o;
  const raw = o.state === 'raw';
  const body: RuinSlot = o.state === 'stone' ? 'stone' : 'steel';
  const hilt = L * 0.22;
  const ring = (k: number, q: number, y: number, dx = 0): V3[] => ([[1, 0], [0.42, 1], [0.16, 0.72], [-0.16, 0.72], [-0.42, 1], [-1, 0], [-0.42, -1], [-0.16, -0.72], [0.16, -0.72], [0.42, -1]] as const).map(([x, z]) => toFrame(f, dx + (x * k * W) / 2, y, (-z * q * T) / 2));
  // 刀身：微微收窄，最後一段收成尖。
  const n = detail === 0 ? 2 : raw ? 7 : 3;
  const rows: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const nick = raw && i > 0 ? 0.05 * Math.sin(i * 5.3 + o.seed) : 0;
    rows.push(ring(lerp(1, 0.8, t) + nick, 1, lerp(hilt, L * 0.88, t), nick * W * 0.4));
  }
  rows.push(raw ? ring(0.4, 0.7, L * 0.965, W * 0.04) : ring(0.3, 0.7, L * 0.965), ring(raw ? 0.16 : 0.02, 0.2, L));
  loft(m, body, rows, { crease: 14, capA: false });
  // 護手：兩端下垂的楔形，像鐵砧的角。
  const g = W * 1.25;
  loft(m, body === 'steel' ? 'stone' : 'stone', ([[-1, 0.55, -0.34], [-0.55, 0.9, -0.1], [0, 1.15, 0], [0.55, 0.9, -0.1], [1, 0.55, -0.34]] as const).map(([x, k, dy]) => ([[-0.5, -0.3], [0, -0.62], [0.5, -0.3], [0.5, 0.3], [0, 0.62], [-0.5, 0.3]] as const).map(([a, b]) => toFrame(f, x * g, hilt + dy * W + a * k * W * 0.46, b * k * Math.max(T * 1.5, W * 0.3)))), { crease: 24 });
  // 握柄與柄頭。
  tube(m, 'steel', [toFrame(f, 0, L * 0.03, 0), toFrame(f, 0, hilt, 0)], W * 0.13, detail === 0 ? 5 : 8, { crease: 50 });
  loft(m, 'stone', ([[0, 0.24], [0.02, 0.32], [0.05, 0.32], [0.07, 0.16]] as const).map(([y, k]) => rectRing(W * k, Math.min(W * k, Math.max(T, W * 0.2)), W * 0.08, y * L, f)), { crease: 24 });
  if (detail === 0) return;
  if (raw) {
    // 還留在模子裡的熱：中央一道暗紅的槽，邊上掛著澆口的渣。
    for (const q of [1, -1]) m.group('molten', () => {
      const p = (x: number, y: number): V3 => toFrame(f, x * W, y, q * (T * 0.36 + 0.012));
      m.quad(p(-0.05 * q, hilt + L * 0.05), p(0.05 * q, hilt + L * 0.05), p(0.035 * q, L * 0.7), p(-0.035 * q, L * 0.7));
    }, { solid: false });
    for (let i = 0; i < 5; i++) {
      const y = lerp(hilt + L * 0.08, L * 0.8, (i + 0.5) / 5);
      const s = i % 2 ? 1 : -1;
      loft(m, 'slag', [0, 1].map((k) => circle(5, W * (0.09 - 0.07 * k), { o: toFrame(f, s * W * (0.42 + 0.17 * k), y - k * W * 0.05, 0), x: f.y, y: s > 0 ? f.x : [-f.x[0], -f.x[1], -f.x[2]], z: f.z }, 0, 0)), { crease: 50 });
    }
  } else if (o.state === 'finished') {
    for (const q of [1, -1]) bandPanel(m, { o: toFrame(f, 0, lerp(hilt, L * 0.88, 0.5), q * (T * 0.36 + 0.015)), x: q > 0 ? f.y : [-f.y[0], -f.y[1], -f.y[2]], y: q > 0 ? [-f.x[0], -f.x[1], -f.x[2]] : [-f.x[0], -f.x[1], -f.x[2]], z: q > 0 ? f.z : [-f.z[0], -f.z[1], -f.z[2]] }, Math.floor((L * 0.56) / (W * 0.3)) * W * 0.3, W * 0.3, 2, true);
    for (const s of [-1, 1]) loft(m, 'brass', [hilt + L * 0.02, L * 0.86].map((y) => ([[0.62, 0.6], [0.7, 0.52], [0.7, -0.52], [0.62, -0.6]] as const).map(([x, z]) => toFrame(f, (s * x * W) / 2, y, (z * T) / 2 * 1.12))), { crease: 20 });
  }
}

// ── 扛著重量的人 ────────────────────────────────────────

export interface BruteOptions {
  at(x: number, y: number, z: number): V3;
  /** 高 1 的身體在構件裡是幾公尺（粗細換算用）。 */
  scale: number;
  pose: 'stand' | 'kneel' | 'carry';
  detail: number;
  slot?: RuinSlot;
  /** 完成了多少（0–1）：沒完成的部分還是方石。 */
  finish?: number;
}

type Key = readonly [y: number, a: number, b: number, z: number];

/** 鍛者的工匠：方肩、粗臂、鐵砧角的頭盔、甲裙。正面朝 +z。 */
export function brute(m: RuinMesh, o: BruteOptions): void {
  const { at, detail } = o;
  const slot = o.slot ?? 'stone';
  const done = o.finish ?? 1;
  const ring = ([y, a, b, z]: Key, x = 0): V3[] => ([[1, -0.6], [1, 0.6], [0.66, 1], [-0.66, 1], [-1, 0.6], [-1, -0.6], [-0.66, -1], [0.66, -1]] as const).map(([p, q]) => at(x + p * a, y, z + q * b));
  const col = (keys: readonly Key[], x = 0, s: RuinSlot = slot, open = false): void => loft(m, s, keys.map((k) => ring(k, x)), { crease: 34, capA: false, capB: !open });
  let hd: V3;
  if (o.pose === 'kneel') {
    // 跪著往前弓，背上是平的。
    if (detail > 0) for (const s of [-1, 1]) col([[0, 0.13, 0.27, 0.1], [0.1, 0.14, 0.28, 0.1], [0.25, 0.125, 0.2, 0.13], [0.34, 0.12, 0.16, 0.06]], s * 0.17);
    else col([[0, 0.3, 0.3, 0.08], [0.3, 0.26, 0.2, 0.06]]);
    col([[0.2, 0.25, 0.18, -0.02], [0.34, 0.24, 0.17, 0], [0.52, 0.31, 0.19, 0.08], [0.7, 0.36, 0.2, 0.13], [0.8, 0.28, 0.17, 0.12]]);
    hd = [0, 0.62, 0.3];
  } else {
    if (detail > 0) for (const s of [-1, 1]) col([[0, 0.085, 0.13, 0.03], [0.05, 0.08, 0.12, 0.03], [0.07, 0.065, 0.085, 0], [0.28, 0.075, 0.09, 0], [0.46, 0.085, 0.1, 0]], s * 0.1);
    else col([[0, 0.17, 0.12, 0], [0.45, 0.17, 0.11, 0]]);
    // 甲裙與上身。
    if (done > 0.4) col([[0.3, 0.215, 0.145, 0], [0.5, 0.17, 0.12, 0]], 0, detail > 0 ? 'motif' : slot, true);
    col([[0.46, 0.165, 0.115, 0], [0.56, 0.165, 0.115, 0], [0.7, 0.235, 0.14, 0.005], [0.79, 0.25, 0.135, 0], [0.835, 0.15, 0.11, 0]]);
    hd = [0, 0.9, 0.015];
  }
  // 頭盔：上寬下窄的方塊、水平眼縫、兩側的砧角。
  const h = 0.075;
  const H = (x: number, y: number, z: number): V3 => at(hd[0] + x * h, hd[1] + y * h, hd[2] + z * h);
  const hr = (y: number, a: number, b: number): V3[] => ([[1, -0.6], [1, 0.6], [0.6, 1], [-0.6, 1], [-1, 0.6], [-1, -0.6], [-0.6, -1], [0.6, -1]] as const).map(([p, q]) => H(p * a, y, q * b));
  loft(m, slot, [hr(-1.05, 0.7, 0.75), hr(-0.2, 0.92, 1), hr(0.6, 0.95, 1), hr(1.1, 0.6, 0.65)], { crease: 34, capA: false });
  if (detail > 0 && done > 0.7) {
    m.group('shade', () => m.quad(H(-0.66, 0.02, 1.03), H(0.66, 0.02, 1.03), H(0.66, 0.24, 1.03), H(-0.66, 0.24, 1.03)), { solid: false });
    for (const s of [-1, 1]) loft(m, slot, ([[0.8, 0.5, 0.36], [1.5, 0.66, 0.24], [2.1, 1, 0.05]] as const).map(([x, y, r]) => ([[0, -1], [0.8, 0], [0, 1], [-0.8, 0]] as const).map(([p, q]) => H(s * x, y + q * r, p * r))), { crease: 30, capA: false });
  }
  // 手臂。
  const R = o.scale;
  const limb = (pts: readonly V3[], r0: number, r1: number): void => tube(m, slot, pts, (t) => R * lerp(r0, r1, t), detail > 0 ? 7 : 5, { crease: 60 });
  if (o.pose === 'kneel') for (const s of [-1, 1]) limb([at(s * 0.33, 0.66, 0.1), at(s * 0.47, 0.8, 0.14), at(s * 0.42, 1.0, 0.06)], 0.095, 0.075);
  else if (o.pose === 'carry') {
    limb([at(0.24, 0.76, 0), at(0.33, 0.86, 0.08), at(0.24, 1.03, 0.1)], 0.062, 0.05);
    limb([at(-0.24, 0.76, 0), at(-0.29, 0.6, 0.05), at(-0.2, 0.52, 0.17)], 0.062, 0.05);
  } else {
    for (const s of [-1, 1]) if (done > 0.55 || s > 0) limb([at(s * 0.255, 0.75, 0), at(s * 0.31, 0.58, 0.02), at(s * 0.13, 0.5, 0.17)], 0.068, 0.054);
    // 肩甲。
    if (done > 0.8 && detail > 0) for (const s of [-1, 1]) loft(m, 'steel', ([[0.86, 0.05], [0.8, 0.1], [0.71, 0.12]] as const).map(([y, a]) => ring([y, a, 0.15, 0], s * 0.27)), { crease: 30, capA: true, capB: false });
  }
}

// ── 工區閘口：相碰的雙錘 ────────────────────────────────

export type CrossHammersParams = { /** 兩隻手之間的寬、整件的高（錘頭在頂端中央相碰）。 */ width: number; height: number; depth: number };

function buildCross(m: RuinMesh, p: CrossHammersParams, c: RuinContext): void {
  droop(m);
  const W = p.width / 2;
  const H = p.height;
  const s = H * 0.3;
  for (const q of [-1, 1]) {
    // 前臂從牆裡伸出來，斜斜往上；拳頭握著柄。
    const wrist: V3 = [q * W, H * 0.26, p.depth * 0.55];
    const f = frame([q * W, H * 0.16, p.depth * 0.62], 0, 0, q * 34);
    const L = (H - H * 0.16) * 0.92;
    hammer(m, f, L, s, c.detail);
    const g = frameAlong([q * (W + H * 0.22), -H * 0.02, 0.1], wrist, [0, 0, 1]);
    const arm = H * 0.33;
    loft(m, 'stone', [rectRing(H * 0.11, H * 0.1, H * 0.035, -H * 0.02, g), rectRing(H * 0.105, H * 0.095, H * 0.035, arm * 0.6, g), rectRing(H * 0.075, H * 0.07, H * 0.025, arm * 0.98, g)], { crease: 30 });
    for (const t of [0.2, 0.45, 0.8]) squareHoop(m, 'steel', H * lerp(0.108, 0.082, t), H * lerp(0.1, 0.076, t), arm * t, H * 0.035, H * 0.012, g, H * 0.03);
    // 拳頭的指節朝外（+z），手臂的方向是 y。
    const k: Frame = { o: toFrame(g, 0, arm * 0.95, 0), x: [g.z[0], g.z[1], g.z[2]], y: g.y, z: g.x };
    const out = k.z[2] < 0 ? { ...k, x: [-k.x[0], -k.x[1], -k.x[2]] as V3, z: [-k.z[0], -k.z[1], -k.z[2]] as V3 } : k;
    fist(m, out, H * 0.17, 'stone', c.detail);
  }
  // 兩個錘頭相碰的地方：迸開的裂紋板。
  if (c.detail > 0) for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.3;
    const r = H * (0.1 + 0.05 * (i % 2));
    const o: V3 = [0, H * 0.86, 0.02];
    m.group('molten', () => {
      const t = (rr: number, w: number, z: number): V3 => [o[0] + Math.cos(a + w) * rr, o[1] + Math.sin(a + w) * rr, z];
      m.tri(t(H * 0.02, -0.5, 0.05), t(H * 0.02, 0.5, 0.05), t(r, 0, 0.05));
    }, { solid: false });
  }
}

// ── 進料廊道：扛鑄塊的隊伍 ──────────────────────────────

export type BearersParams = { length: number; height: number; depth: number; /** 走的方向（+1 = 面向它時的右邊）。 */ dir: number };

function buildBearers(m: RuinMesh, p: BearersParams, c: RuinContext): void {
  const { rng } = c;
  const L = p.length;
  const H = p.height;
  const d = p.depth;
  // 地平線與上緣：一條往前走的石階。
  boxOf(m, 'stone', [-L / 2, 0, 0], [L / 2, H * 0.07, d * 0.95], { bevel: 0.05, skip: ['-z'] });
  sawBand(m, 'steel', -L / 2, L / 2, H * 0.005, -H * 0.09, d * 0.5, Math.round(L / 1.1));
  const n = Math.max(2, Math.round(L / (H * 0.42)));
  const pw = L / n;
  const S = H * 0.76;
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + pw * (i + 0.5);
    const k = 0.95 + 0.05 * rng.range(-1, 1);
    const lean = 0.1 * p.dir;
    // 側身往前走：身體的正面轉向行進方向，壓平在牆上。
    const at = (a: number, y: number, z: number): V3 => {
      const [cs, sn] = [0.5, 0.866 * p.dir];
      const u = a * cs + z * sn;
      const v = -a * sn * 0.55 + z * cs;
      return [x + (u + lean * y) * S * k, H * 0.065 + y * S * k, clamp(d * 0.42 + v * S * (d / (S * 0.42)), 0, d * 1.05)];
    };
    brute(m, { at, scale: S * Math.min(1, d / (S * 0.13)) * 0.9, pose: 'carry', detail: c.detail === 0 ? 0 : 1 });
    // 肩上的鑄塊：梯形，端面還紅著。
    const f: Frame = { o: [x + lean * S + p.dir * S * 0.02, H * 0.065 + S * k * 1.0, d * 0.5], x: [1, 0.1 * p.dir, 0], y: [0, 1, 0], z: [0, 0, 1] };
    ingot(m, i % 3 === 1 ? 'ice' : 'steel', f, pw * 0.82, H * 0.13, d * 0.9);
  }
}

// ── 風箱 ────────────────────────────────────────────────

export type BellowsParams = { /** 板子的長、寬（m）。 */ length: number; width: number; /** 張開的角度（度）；RuinDecor 會在 0.35–1 倍之間來回。 */ open: number };

/** 風箱的固定部分：底板、噴嘴、支架與鎖鏈的掛環。板面沿 −y 垂掛，噴嘴朝下；z = 0 是牆面。 */
function buildBellows(m: RuinMesh, p: BellowsParams, c: RuinContext): void {
  droop(m);
  const [L, W] = [p.length, p.width / 2];
  // 底板：盾形的厚板貼著牆，上寬下窄。
  loft(m, 'stone', ([[0.02, 0], [0.02, 0.5], [-0.05, 0.62]] as const).map(([e, z]) => bellowsOutline(W + e, L, z)), { crease: 24 });
  loft(m, 'steel', ([[0.06, 0.1], [0.1, 0.14], [0.1, 0.4], [0.06, 0.44]] as const).map(([e, z]) => bellowsOutline(W + e, L, z)), { crease: 24, capA: false, capB: false });
  // 噴嘴：伸進牆腳的爐口。
  lathe(m, 'steel', [[W * 0.24, -L * 0.98], [W * 0.2, -L * 1.1], [W * 0.13, -L * 1.3], [W * 0.17, -L * 1.31], [W * 0.17, -L * 1.36]], c.detail === 0 ? 6 : 10, { frame: { ...IDENTITY, o: [0, 0, 0.34 * W * 0.6] }, crease: 40 });
  for (const s of [-1, 1]) chainLinks(m, [s * W * 0.6, L * 0.02, 0.4], [s * W * 0.85, L * 0.42, 0.25], W * 0.16, 0, 'steel', c.detail);
  m.solid([-W, -L, 0], [W, 0, 0.6]);
}

/** 風箱的輪廓（盾形，頂端平、往下收）：由上往下看的截面點，z 固定。 */
function bellowsOutline(w: number, L: number, z: number): V3[] {
  return ([[1, -0.04], [0.8, 0], [-0.8, 0], [-1, -0.04], [-1, -0.42], [-0.62, -0.78], [-0.2, -1], [0.2, -1], [0.62, -0.78], [1, -0.42]] as const).map(([x, y]) => [x * w, y * L, z] as V3);
}

export type BellowsBoardParams = { length: number; width: number; fold: number };

/** 會動的那一半：外板與皮褶（以噴嘴端為軸轉動；原點 = 軸）。fold = 皮褶的層數。 */
function buildBoard(m: RuinMesh, p: BellowsBoardParams, c: RuinContext): void {
  const [L, W] = [p.length, p.width / 2];
  const ring = (e: number, z: number): V3[] => bellowsOutline(W + e, L, 0).map(([x, y]) => [x, y + L, z] as V3);
  loft(m, 'stone', [ring(-0.04, -0.12), ring(0.03, 0), ring(0.03, 0.4), ring(-0.1, 0.52)], { crease: 24 });
  loft(m, 'steel', [ring(0.03, 0.06), ring(0.08, 0.1), ring(0.08, 0.3), ring(0.03, 0.34)], { crease: 24, capA: false, capB: false });
  // 直肋與中央的甲片，把手上掛鏈。
  for (const x of c.detail === 0 ? [0] : [-0.5, 0, 0.5]) boxOf(m, 'steel', [x * W - 0.14, L * 0.24, 0.48], [x * W + 0.14, L * 0.96, 0.66], { bevel: 0.04 });
  if (c.detail > 0) glyphRelief(m, 'stone', { ...IDENTITY, o: [W * 0.25, L * 0.64, 0.5] }, c.warden, 2, W * 0.42, 0.16, c.mirror, 6);
}

/** 皮褶：一片楔形的手風琴（軸在原點，張開 1 rad 的形狀；RuinDecor 依開合縮放厚度）。 */
export type BellowsFoldParams = { length: number; width: number };
function buildFold(m: RuinMesh, p: BellowsFoldParams, c: RuinContext): void {
  const [L, W] = [p.length, p.width / 2];
  const n = c.detail === 0 ? 3 : 6;
  const rings: V3[][] = [];
  for (let i = 0; i <= n * 2; i++) {
    const t = i / (n * 2);
    const e = i % 2 ? 0.02 : -0.13;
    // z = 1 對應板子轉開的高度；離軸越遠開得越多。
    rings.push(bellowsOutline(W * (1 + e), L, 0).map(([x, y]) => [x, y + L, t * ((y + L) / L)] as V3));
  }
  loft(m, 'cloth', rings, { crease: 14 });
}

// ── 牆上的裂口與熔流 ────────────────────────────────────

export type WoundParams = { width: number; height: number; depth: number };

/** 牆上一道往下的長裂口：兩側翻開的石唇，裡面是暗紅的熔流，往外散出細縫。 */
function buildWound(m: RuinMesh, p: WoundParams, c: RuinContext): void {
  const { rng } = c;
  const H = p.height;
  const n = c.detail === 0 ? 6 : 12;
  const pts: { x: number; w: number; y: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const w = (p.width / 2) * (0.12 + 0.88 * Math.sin(Math.PI * clamp(t * 0.86 + 0.02, 0, 1)) ** 0.8) * (i % 2 ? 1 : 0.72);
    pts.push({ x: Math.sin(t * 7 + c.seed) * p.width * 0.16 + (i % 2 ? 0.1 : -0.1) * p.width, w: i === n ? 0.02 : w, y: H * t });
  }
  m.group('molten', () => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [pts[i]!, pts[i + 1]!];
      m.quad([a.x - a.w, a.y, 0.03], [a.x + a.w, a.y, 0.03], [b.x + b.w, b.y, 0.03], [b.x - b.w, b.y, 0.03]);
    }
  }, { solid: false });
  for (const s of [-1, 1]) {
    const line = (o: number, z: number): V3[] => pts.map((q, i) => [q.x + s * (q.w + o * (i % 2 ? 1 : 0.6)), q.y + (i % 2 ? 0.15 : -0.1), z]);
    loft(m, 'stone', (s > 0 ? [line(1.3, 0), line(0.55, p.depth), line(-0.05, p.depth * 0.75), line(0.02, 0.02)] : [line(0.02, 0.02), line(-0.05, p.depth * 0.75), line(0.55, p.depth), line(1.3, 0)]), { open: true, solid: false, crease: 20 });
  }
  if (c.detail > 0) m.group('molten', () => {
    for (let i = 1; i < n; i += 2) {
      const q = pts[i]!;
      const s = i % 4 === 1 ? 1 : -1;
      const x = q.x + s * (q.w + 1.1);
      const L = rng.range(1.2, 3);
      const e = rng.range(-0.6, 1.4);
      m.tri([x, q.y - 0.09, 0.03], [x + s * L, q.y + e, 0.03], [x, q.y + 0.09, 0.03]);
    }
  }, { solid: false });
}

export type LavaFallParams = { width: number; length: number; depth: number; /** true = 還在流（暗紅）；false = 冷掉的熔渣，只剩裂紋裡有光。 */ live: boolean };

/** 沿牆流下的熔流：一層壓一層的繩狀褶，下緣不齊。原點在上緣（往 −y 垂）。 */
function buildFall(m: RuinMesh, p: LavaFallParams, c: RuinContext): void {
  const { rng } = c;
  const [W, L, d] = [p.width, p.length, p.depth];
  const cols = Math.max(4, Math.round(W / (c.detail === 0 ? 1.6 : 0.85)));
  const rows = c.detail === 0 ? 5 : Math.max(6, Math.round(L / 1.25));
  const len = Array.from({ length: cols + 1 }, (_, i) => L * (i === 0 || i === cols ? 0.62 : rng.range(0.74, 1)));
  const at = (i: number, j: number): V3 => {
    const u = i / cols;
    const v = j / rows;
    const e = Math.sin(Math.PI * clamp(u, 0.03, 0.97)) ** 0.5;
    const rope = Math.abs(Math.sin(v * rows * 1.57 + Math.sin(u * 5 + c.seed) * 1.3));
    const z = i === 0 || i === cols ? 0.0 : d * e * (0.45 + 0.35 * rope + 0.2 * (i % 2)) * (j === 0 ? 0.35 : j === rows ? 0.4 : 1);
    return [lerp(-W / 2, W / 2, u) * (0.86 + 0.14 * v) + (i > 0 && i < cols ? Math.sin(v * 6 + i) * 0.12 : 0), -len[i]! * v, z];
  };
  const hot = (i: number, j: number): boolean => (p.live ? (i * 7 + j * 5 + c.seed) % 5 !== 0 && i > 0 && i < cols - 1 : (i * 5 + j * 3 + c.seed) % 11 === 0 && i > 0 && i < cols - 1);
  for (const slot of ['slag', 'molten'] as const) m.group(slot, () => {
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (hot(i, j) !== (slot === 'molten')) continue;
      m.quad(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j));
    }
  }, { solid: false, crease: 40 });
}

// ── 盔甲空模 ────────────────────────────────────────────

export type ArmorMoldParams = { width: number; height: number; depth: number; /** full 整副／helm 只有頭盔。 */ content: string };

/** 靠牆立著的巨人盔甲石模：厚石板裡挖出一副盔甲的空腔，四角用鐵箍鎖住，澆口在頂端。 */
function buildArmor(m: RuinMesh, p: ArmorMoldParams, c: RuinContext): void {
  droop(m);
  const [W, H, d] = [p.width, p.height, p.depth];
  const e = W / 2;
  // 外框：四塊厚石，中間留空。
  trapMould(m, 'stone', W, W * 0.88, 0.02, H, [[0, 0], [-0.02, d], [-0.55, d], [-0.75, d * 0.45]]);
  // 盔甲的輪廓（一半，由下往上；單位：半寬 × 高）。
  const half: readonly V2[] = p.content === 'helm'
    ? [[0.24, 0.12], [0.5, 0.2], [0.58, 0.42], [0.52, 0.62], [0.86, 0.7], [0.5, 0.78], [0.3, 0.9]]
    : [[0.12, 0.07], [0.44, 0.07], [0.42, 0.2], [0.36, 0.34], [0.46, 0.42], [0.4, 0.5], [0.5, 0.6], [0.8, 0.62], [0.82, 0.74], [0.56, 0.81], [0.24, 0.82], [0.26, 0.93], [0.14, 0.96]];
  const out = [...half.map(([x, y]): V2 => [x * e * 0.86, y * H]), ...[...half].reverse().map(([x, y]): V2 => [-x * e * 0.86, y * H])];
  // 模面：框與空腔之間的石面，往空腔斜進去。
  flat(m, 'stone', trapOutline(W, W * 0.88, 0, H, -0.7), d * 0.44);
  const ring = (k: number, z: number): V3[] => {
    const cx = 0;
    const cy = H * 0.52;
    const r = out.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k, z] as V3);
    return [...r, r[0]!];
  };
  loft(m, 'stone', [ring(1.07, d * 0.45), ring(1.05, d * 0.72), ring(1, d * 0.72), ring(0.97, d * 0.48)], { open: true, solid: false, crease: 20 });
  // 空腔是凹的：用一列一列的四邊形填滿（輪廓不是星形）。
  m.group('shade', () => {
    for (let i = 0; i + 1 < half.length; i++) {
      const [a, b] = [half[i]!, half[i + 1]!];
      if (Math.abs(b[1] - a[1]) < 1e-4) continue;
      const [x0, x1] = [a[0] * e * 0.84, b[0] * e * 0.84];
      m.quad([-x0, a[1] * H, d * 0.5], [x0, a[1] * H, d * 0.5], [x1, b[1] * H, d * 0.5], [-x1, b[1] * H, d * 0.5]);
    }
  }, { solid: false });
  if (c.detail > 0) {
    // 腔裡的接縫：腰帶、胸甲的脊、甲片的層。
    if (p.content !== 'helm') {
      for (const [y, w] of [[0.42, 0.42], [0.36, 0.35], [0.5, 0.36]] as const) plainBox(m, 'slag', [-w * e * 0.8, y * H - 0.05, d * 0.5], [w * e * 0.8, y * H + 0.05, d * 0.62], IDENTITY, ['-z']);
      loft(m, 'slag', ([[0.44, 0.02], [0.62, 0.1], [0.79, 0.03]] as const).map(([y, w]) => [[-w * e, y * H, d * 0.5], [0, y * H, d * 0.8], [w * e, y * H, d * 0.5]] as V3[]), { open: true, solid: false, crease: 16 });
      plainBox(m, 'slag', [-0.2 * e, 0.88 * H, d * 0.5], [0.2 * e, 0.895 * H, d * 0.64], IDENTITY, ['-z']);
    }
    // 四道鐵箍與栓。
    for (const y of [0.12, 0.88]) for (const s of [-1, 1]) boxOf(m, 'steel', [s > 0 ? e * 0.62 : -e * 1.02, y * H - 0.3, d * 0.2], [s > 0 ? e * 1.02 : -e * 0.62, y * H + 0.3, d * 1.14], { bevel: 0.06, skip: ['-z'] });
    // 頂端的澆口與流下來的渣。
    loft(m, 'slag', ([[0.99, 0.5], [0.9, 0.34], [0.78, 0.12], [0.7, 0.02]] as const).map(([y, w]) => [[w, y * H, d * 0.7], [0, y * H, d * 1.08], [-w, y * H, d * 0.7]] as V3[]), { open: true, solid: false, crease: 50 });
  }
  m.solid([-e, 0, 0], [e, H, d]);
}

// ── 巨劍 ────────────────────────────────────────────────

export type GreatSwordParams = { length: number; width: number; thick: number; state: string; /** up／down 立著（原點在下端、背靠 z = 0）／flat 橫放（沿 +x，原點在中央，劍面朝上）／edge 橫放、刀背朝上。 */ point: string; /** 橫放時吊到上方多高的鏈（0 = 沒有）。 */ chain: number };

function buildSword(m: RuinMesh, p: GreatSwordParams, c: RuinContext): void {
  const o: BladeOptions = { state: p.state, width: p.width, thick: p.thick, detail: c.detail, seed: c.seed };
  const L = p.length;
  if (p.point === 'flat') {
    // 劍面朝上：z 軸往上。
    blade(m, { o: [-L / 2, 0, 0], x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] }, L, o);
    if (p.chain > 0) for (const x of [-0.24, 0.26]) {
      for (const s of [-1, 1]) chainLinks(m, [x * L, 0, s * p.width * 0.46], [x * L, p.width * 1.6, 0], p.width * 0.22, 0, 'steel', c.detail);
      chainLinks(m, [x * L, p.width * 1.6, 0], [x * L, p.chain, 0], p.width * 0.3, 0, 'steel', c.detail);
      squareHoop(m, 'steel', p.width * 0.16, p.width * 0.53, -p.thick * 0.8, p.thick * 1.6, 0.08, { ...IDENTITY, o: [x * L, 0, 0] }, 0.05);
    }
    return;
  }
  if (p.point === 'edge') {
    // 立著吊：上緣是刀背，從側面看得到整片劍面。
    blade(m, { o: [-L / 2, 0, 0], x: [0, 1, 0], y: [1, 0, 0], z: [0, 0, -1] }, L, o);
    if (p.chain > 0) for (const x of [-0.24, 0.26]) {
      chainLinks(m, [x * L, p.width * 0.5, 0], [x * L, p.chain, 0], p.width * 0.36, 0, 'steel', c.detail);
      squareHoop(m, 'steel', p.width * 0.16, p.thick * 0.62, -p.width * 0.52, p.width * 1.04, 0.09, { ...IDENTITY, o: [x * L, 0, 0] }, 0.05);
    }
    return;
  }
  droop(m);
  const z = Math.max(p.thick, p.width * 0.3) * 0.5;
  blade(m, p.point === 'up' ? { ...IDENTITY, o: [0, 0, z] } : { o: [0, L, z], x: [-1, 0, 0], y: [0, -1, 0], z: [0, 0, 1] }, L, o);
}

// ── 主祭壇：扛鼎者與大坩堝 ──────────────────────────────

export type AtlasParams = { height: number; /** 靠著的圓柱半徑（原點在圓心，人像在 +z 側，底下有托石）。 */ core: number };

function buildAtlas(m: RuinMesh, p: AtlasParams, c: RuinContext): void {
  const S = p.height;
  const back = p.core - S * 0.03;
  droop(m, back);
  // 托石：倒梯形，從柱面長出來。
  loft(m, 'stone', ([[-0.24, 0.12, 0.02], [-0.06, 0.3, 0.3], [0, 0.34, 0.36], [0.03, 0.33, 0.35]] as const).map(([y, a, b]) => ([[a, -0.12], [a, b * 0.8], [a * 0.6, b], [-a * 0.6, b], [-a, b * 0.8], [-a, -0.12]] as const).map(([x, z]) => [x * S, y * S, back + z * S] as V3)), { crease: 26 });
  brute(m, { at: (x, y, z) => [x * S, y * S * 0.96, back + (z + 0.12) * S], scale: S, pose: 'kneel', detail: c.detail });
  if (c.detail > 0) sawBand(m, 'steel', -S * 0.33, S * 0.33, 0, -S * 0.06, S * 0.02, 8, { ...IDENTITY, o: [0, 0, back + S * 0.355] });
}

export type GreatBowlParams = { radius: number; height: number; foot: number };

/** 大坩堝的口：從圓柱頂往外張的厚盆，盆沿是砧形的齒，裡面是碰不到的暗紅熔融。 */
function buildBowl(m: RuinMesh, p: GreatBowlParams, c: RuinContext): void {
  const n = c.detail === 0 ? 12 : 24;
  const [R, H, r] = [p.radius, p.height, p.foot];
  lathe(m, 'stone', [[r, 0], [r * 1.05, H * 0.1], [R * 0.9, H * 0.62], [R, H * 0.7], [R, H * 0.88], [R * 0.91, H], [R * 0.82, H * 0.7]], n, { capA: false, capB: false, crease: 26 });
  lathe(m, 'steel', [[R * 0.995, H * 0.74], [R * 1.03, H * 0.76], [R * 1.03, H * 0.9], [R * 0.995, H * 0.92]], n, { capA: false, capB: false, crease: 24 });
  m.group('molten', () => {
    // 液面往中央陷下去（漏斗形，不像能站的地方）。
    const ring = circle(n, R * 0.84, IDENTITY, 0, H * 0.86);
    for (let i = 0; i < n; i++) m.tri([0, H * 0.86 - R * 0.36, 0], ring[i]!, ring[(i + 1) % n]!);
  }, { solid: false });
  const teeth = c.detail === 0 ? 6 : 12;
  for (let i = 0; i < teeth; i++) {
    const f = frame([0, 0, 0], ((i + 0.5) / teeth) * 360);
    loft(m, 'stone', ([[0.96, 1], [1.14, 0.8], [1.34, 0.12]] as const).map(([y, k]) => rectRing(R * 0.13 * k, R * 0.055 * k, 0.05, y * H, shift(f, 0, 0, R * 0.93))), { crease: 24, capA: false });
  }
  // 流口：兩道溢出來、冷在外壁上的渣。
  if (c.detail > 0) for (let i = 0; i < 5; i++) {
    const f = frame([0, 0, 0], i * 72 + 20 + c.rng.range(-14, 14));
    const len = c.rng.range(0.3, 0.75);
    loft(m, 'slag', ([[1, 0.86, 0.5], [0.98, 1.01, 0.5], [0.72, 1.03, 0.4], [0.72 - len * 0.6, lerp(1.02, r / R, len * 0.8) + 0.03, 0.12]] as const).map(([y, k, w]) => ([[-w, -0.05], [0, 0.14], [w, -0.05]] as const).map(([x, z]) => toFrame(f, x, y * H, k * R + z))), { open: true, solid: false, crease: 60 });
  }
}

// ── 編甲廳：甲片長帶 ────────────────────────────────────

export type ScaleBeltParams = { length: number; width: number; /** 掛在幾根樑上、樑與樑之間下垂多少；start = 起點比樑低多少（從軋機吐出來）。 */ spans: number; sag: number; start: number };

/** 軋機吐出來的甲片長帶：從 −x 端的低處升上來，一段一段掛過屋樑。原點在樑的高度。 */
function buildBelt(m: RuinMesh, p: ScaleBeltParams, c: RuinContext): void {
  const n = p.spans;
  const L = p.length / n;
  const k = c.detail === 0 ? 4 : 8;
  const path: V3[] = [];
  if (p.start > 0) for (let i = 0; i < k; i++) {
    const t = i / k;
    path.push([-p.length / 2 - p.start * 0.55 * (1 - t) ** 1.6, -p.start * (1 - t) ** 1.15, 0]);
  }
  for (let s = 0; s < n; s++) for (let i = 0; i <= k; i++) {
    if (i === k && s < n - 1) continue;
    const t = i / k;
    path.push([-p.length / 2 + L * (s + t), 0.12 - p.sag * 4 * t * (1 - t), 0]);
  }
  // 尾端垂下來。
  path.push([p.length / 2 + 0.3, -1.4, 0], [p.length / 2 + 0.35, -3.4, 0]);
  const w = p.width / 2;
  loft(m, 'motif', path.map(([x, y], i) => {
    const q = path[Math.min(path.length - 1, i + 1)]!;
    const r = path[Math.max(0, i - 1)]!;
    const l = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1;
    const [nx, ny] = [-(q[1] - r[1]) / l, (q[0] - r[0]) / l];
    const o = (a: number, z: number): V3 => [x + nx * a, y + ny * a, z];
    // 甲片往上鼓：斷面是屋脊形，看不出能站。
    return [o(0.06, w), o(0.06 + w * 0.56, 0), o(0.06, -w), o(-0.06, -w), o(w * 0.56 - 0.08, 0), o(-0.06, w)];
  }), { crease: 32 });
  if (c.detail > 0) for (let i = 1; i < path.length - 1; i += 2) {
    const [x, y] = path[i]!;
    for (const s of [-1, 1]) lathe(m, 'brass', [[0.16, 0], [0.12, 0.1], [0.02, 0.13]], 6, { frame: frame([x, y + 0.06 + 0.04, s * w * 0.92], 0, s * 22, 0), capA: false });
  }
}

// ── 爐喉：圓形天光 ──────────────────────────────────────

export type SkyWellParams = { size: number; radius: number; height: number };

/** 井口：方井的四個角用斜石收成圓，內緣一圈往內的砧齒與鐵箍。原點在牆頂。 */
function buildWell(m: RuinMesh, p: SkyWellParams, c: RuinContext): void {
  const h = p.size / 2;
  const R = p.radius;
  const n = c.detail === 0 ? 16 : 32;
  const sq = (a: number): number => h / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
  const pt = (i: number, r: (a: number) => number, y: number): V3 => {
    const a = ((i + 0.5) / n) * TAU;
    return [Math.cos(a) * r(a), y, -Math.sin(a) * r(a)];
  };
  const row = (r: (a: number) => number, y: number): V3[] => Array.from({ length: n }, (_, i) => pt(i, r, y));
  loft(m, 'stone', [row(sq, 0), row(() => R, 0.7), row(() => R, p.height * 0.8), row(() => R * 1.05, p.height), row((a) => lerp(R, sq(a), 0.55), p.height * 0.92), row(sq, 0.6), row(sq, 0)], { capA: false, capB: false, crease: 28 });
  lathe(m, 'steel', [[R + 0.02, 1], [R - 0.12, 1.05], [R - 0.12, 1.5], [R + 0.02, 1.55]], n, { capA: false, capB: false, crease: 24, solid: false });
  for (let i = 0; i < 16; i++) {
    const f = frame([0, 0, 0], (i / 16) * 360);
    loft(m, 'stone', ([[0.2, 1], [0.6, 0.85], [1.5, 0.1]] as const).map(([o, k]) => ([[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]] as const).map(([x, y]) => toFrame(f, x * 0.55 * k, p.height * 0.62 + y * 0.7 * k, R - o))), { crease: 24 });
  }
}

// ── 鎖鏈 ────────────────────────────────────────────────

export type GreatChainParams = { length: number; size: number; /** 尾端：hook 吊鉤／none。 */ end: string };

/** 垂直的巨鏈：原點在上端，往 −y。 */
function buildChain(m: RuinMesh, p: GreatChainParams, c: RuinContext): void {
  const hook = p.end === 'hook' ? p.size * 2.6 : 0;
  chainLinks(m, [0, 0, 0], [0, -p.length + hook, 0], p.size, 0, 'steel', c.detail);
  if (hook <= 0) return;
  const s = p.size;
  const y = -p.length + hook;
  lathe(m, 'stone', [[s * 0.2, y - s * 0.75], [s * 0.46, y - s * 0.6], [s * 0.46, y - s * 0.15], [s * 0.2, y]], 8, { crease: 30 });
  const pts: V3[] = [[0, y - s * 0.6, 0]];
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * 0.5 - (i / 8) * Math.PI * 1.45;
    pts.push([Math.cos(a) * s * 0.62, y - s * 1.75 + Math.sin(a) * s * 0.72, 0]);
  }
  tube(m, 'steel', pts, (t) => s * (0.2 - 0.13 * t * t), c.detail === 0 ? 5 : 8, { crease: 60 });
}

export type ChainWheelParams = { radius: number; depth: number };

/** 貼牆的鏈輪：外圈方齒、六根楔形輻條、中央鐵砧形的軸蓋。 */
function buildWheel(m: RuinMesh, p: ChainWheelParams, c: RuinContext): void {
  const R = p.radius;
  const d = p.depth;
  const f: Frame = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] };
  const n = c.detail === 0 ? 12 : 24;
  lathe(m, 'steel', [[R * 0.9, 0], [R * 0.9, d * 0.8], [R * 0.82, d], [R * 0.68, d], [R * 0.64, d * 0.7], [R * 0.64, 0]], n, { frame: f, capA: false, capB: false, crease: 28, solid: false });
  const teeth = c.detail === 0 ? 8 : 16;
  for (let i = 0; i < teeth; i++) {
    const g = frame([0, 0, 0], 0, 0, (i / teeth) * 360);
    boxOf(m, 'steel', [-R * 0.07, R * 0.86, 0], [R * 0.07, R * 1.04, d * 0.8], { frame: g, bevel: 0.03, skip: ['-z'] });
  }
  for (let i = 0; i < 6; i++) {
    const g = frame([0, 0, 0], 0, 0, i * 60);
    loft(m, 'stone', ([[0.1, 0.2], [0.68, 0.1]] as const).map(([y, w]) => ([[-1, 0], [-0.7, 0.8], [0.7, 0.8], [1, 0]] as const).map(([x, z]) => toFrame(g, x * w * R, y * R, z * d))), { open: true, solid: false, crease: 24 });
  }
  lathe(m, 'brass', [[R * 0.26, 0], [R * 0.26, d * 0.85], [R * 0.16, d * 1.05], [0, d * 1.05]], 8, { frame: f, capA: false, crease: 28 });
}

export type ChainSwagParams = { length: number; sag: number; size: number; /** 掛著的鐵牌／布幡數。 */ tags: number };

/** 兩端固定、中間垂下的巨鏈；沿 x，原點在兩端的高度。 */
function buildSwag(m: RuinMesh, p: ChainSwagParams, c: RuinContext): void {
  const h = p.length / 2;
  chainLinks(m, [-h, 0, 0], [h, 0, 0], p.size, p.sag, 'steel', c.detail);
  for (const s of [-1, 1]) lathe(m, 'stone', [[p.size * 0.7, -0.2], [p.size * 0.9, 0], [p.size * 0.6, 0.3]], 6, { frame: { o: [s * h, 0, 0], x: [0, 1, 0], y: [-s, 0, 0], z: [0, 0, -s] }, crease: 30 });
  for (let i = 0; i < p.tags; i++) {
    const t = (i + 0.5) / p.tags;
    const x = lerp(-h, h, t);
    const y = -p.sag * 4 * t * (1 - t) - p.size * 0.5;
    const w = p.size * 1.1;
    boxOf(m, i % 2 ? 'ice' : 'stone', [x - w, y - w * 2.7, -0.09], [x + w, y - 0.1, 0.09], { bevel: 0.04 });
    if (c.detail > 0) for (const s of [-1, 1]) glyphRelief(m, 'brass', { o: [x, y - w * 1.35, s * 0.09], x: [s, 0, 0], y: [0, 1, 0], z: [0, 0, s] }, c.warden, i, w * 1.2, 0.05, c.mirror, 5);
  }
}

// ── 爐膛大門與神像 ──────────────────────────────────────

export type FurnaceGateParams = { /** 門洞的寬與高、整張臉的寬與高（原點在門檻中央）。 */ open: number; clear: number; width: number; height: number; depth: number };

/** 祭爐之門：巨像的臉就是爐子——門洞是爐膛，兩側是推開的爐柵，上方一道發光的眼縫，額前的砧角往兩側伸出。 */
function buildGate(m: RuinMesh, p: FurnaceGateParams, c: RuinContext): void {
  const [o, cl, W, H, d] = [p.open / 2, p.clear, p.width / 2, p.height, p.depth];
  const low = 0.33;
  // 面頰：兩片往下收的厚甲（低處貼牆，3 m 以上才往外凸）。
  for (const s of [-1, 1]) {
    const row = (y: number, a: number, b: number, z: number): V3[] => {
      const r: V3[] = [[a, y, 0], [a, y, z * 0.8], [lerp(a, b, 0.35), y, z], [b, y, z * 0.55], [b, y, 0]].map(([x, yy, zz]) => [s * x!, yy!, zz!]);
      return s > 0 ? r : r.reverse();
    };
    loft(m, 'stone', [row(0, o + 0.1, o + 2.2, low), row(2.9, o + 0.1, o + 2.8, low), row(4.4, o + 0.1, o + 3.4, d * 0.7), row(cl * 0.95, o + 0.1, W * 0.9, d), row(H * 0.72, o * 0.9, W, d * 1.1), row(H * 0.8, o * 0.5, W * 0.96, d * 0.9)].map((r) => (s > 0 ? r : r)), { open: true, solid: false, crease: 30 });
    // 推開的爐柵：直條與三道橫箍。
    const x0 = o + 0.35;
    const w = 1.7;
    for (let i = 0; i < 4; i++) plainBox(m, 'steel', [s > 0 ? x0 + (w * i) / 4 : -x0 - (w * i) / 4 - 0.2, 0.1, low - 0.05], [s > 0 ? x0 + (w * i) / 4 + 0.2 : -x0 - (w * i) / 4, 2.9, low + 0.015], IDENTITY, ['-z']);
    // 砧角。
    loft(m, 'stone', ([[0.7, 0.86, 1.1, 1.5], [1.05, 0.93, 1, 1.1], [1.4, 1.02, 0.8, 0.55], [1.62, 1.14, 0.5, 0.06]] as const).map(([x, y, z, r]) => ([[-1, 0], [0, 1], [1, 0], [0, -1]] as const).map(([a, b]) => [s * W * x, H * y + b * r, Math.max(0, d * z * 0.6 + a * Math.min(r, d * 0.6))] as V3)), { crease: 34 });
  }
  // 門楣與眉脊：楔形，最高處在中央。
  const brow = (y: number, k: number, z: number, dip: number): V3[] => [[-W * k, y + dip, 0], [-W * k, y + dip, z * 0.7], [0, y, z], [W * k, y + dip, z * 0.7], [W * k, y + dip, 0]];
  loft(m, 'stone', [brow(cl + 0.1, 0.62, d * 0.6, 0), brow(cl + 0.5, 0.7, d, 0), brow(H * 0.7, 0.72, d * 1.15, 0.1), brow(H * 0.73, 0.72, d * 0.5, 0.12)], { open: true, solid: false, crease: 26 });
  loft(m, 'stone', [brow(H * 0.8, 0.74, d * 0.5, 0.5), brow(H * 0.83, 0.8, d * 1.4, 0.7), brow(H * 0.93, 0.72, d * 1.3, 0.5), brow(H * 1.12, 0.36, d * 0.5, 0), brow(H * 1.16, 0.3, 0.02, 0)], { open: true, solid: false, crease: 26 });
  // 眼縫：全區最亮的一條線（發光晶紋的顏色），門後是爐火。
  m.group('molten', () => m.quad([-W * 0.7, H * 0.735, d * 0.4], [W * 0.7, H * 0.735, d * 0.4], [W * 0.7, H * 0.81, d * 0.4], [-W * 0.7, H * 0.81, d * 0.4]), { solid: false });
  m.group('lamp', () => {
    for (const s of [-1, 1]) {
      const q: V3[] = [[s * W * 0.16, H * 0.757, d * 0.42], [s * W * 0.52, H * 0.767, d * 0.42], [s * W * 0.5, H * 0.79, d * 0.42], [s * W * 0.16, H * 0.775, d * 0.42]];
      if (s > 0) m.quad(q[0]!, q[1]!, q[2]!, q[3]!);
      else m.quad(q[1]!, q[0]!, q[3]!, q[2]!);
    }
  }, { solid: false });
  sawBand(m, 'steel', -o, o, cl + 0.12, -0.1, d * 0.7, 8);
  if (c.detail > 0) glyphRelief(m, 'brass', { ...IDENTITY, o: [0, H * 0.96, d * 1.24] }, c.warden, 0, H * 0.12, 0.2, c.mirror, 8);
}

export type HearthGodParams = { width: number; height: number; depth: number };

/** 胸口有爐門的神像：半身從牆裡出來，圓形爐門在胸口，兩臂沿牆往下握拳。原點在胸口下緣中央。 */
function buildHearthGod(m: RuinMesh, p: HearthGodParams, c: RuinContext): void {
  droop(m);
  const [W, H, d] = [p.width / 2, p.height, p.depth];
  const row = (y: number, k: number, z: number): V3[] => ([[1, 0], [0.92, 0.6], [0.6, 1], [0, 1.08], [-0.6, 1], [-0.92, 0.6], [-1, 0]] as const).map(([x, q]) => [x * W * k, y * H, q * d * z] as V3);
  loft(m, 'stone', [row(0, 0.5, 0.3), row(0.05, 0.56, 0.9), row(0.34, 0.68, 1.1), row(0.56, 0.84, 1), row(0.64, 0.72, 0.75), row(0.68, 0.3, 0.6)].map((r) => [...r].reverse()), { open: true, solid: false, crease: 40 });
  // 爐門：圓環、六道柵、裡面的火。
  const r = H * 0.16;
  const f: Frame = { o: [0, H * 0.33, d * 1.1], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] };
  const n = c.detail === 0 ? 12 : 22;
  lathe(m, 'steel', [[r * 1.3, -d * 0.3], [r * 1.3, 0.25], [r * 1.18, 0.4], [r * 1.02, 0.4], [r * 0.96, 0.1]], n, { frame: f, capA: false, capB: false, crease: 28, solid: false });
  m.group('molten', () => {
    const ring = circle(n, r, f, 0, 0.12);
    for (let i = 1; i + 1 < n; i++) m.tri(ring[0]!, ring[i]!, ring[i + 1]!);
  }, { solid: false });
  for (const x of [-0.6, -0.2, 0.2, 0.6]) {
    const h = r * Math.sqrt(1 - x * x);
    plainBox(m, 'steel', [x * r - r * 0.07, H * 0.33 - h, d * 1.1 + 0.15], [x * r + r * 0.07, H * 0.33 + h, d * 1.1 + 0.36]);
  }
  plainBox(m, 'steel', [-r, H * 0.33 - r * 0.09, d * 1.1 + 0.12], [r, H * 0.33 + r * 0.09, d * 1.1 + 0.42]);
  // 頭：頭盔與砧角。
  const hd = H * 0.13;
  const hr = (y: number, a: number, b: number): V3[] => rectRing(a * hd, b * hd, hd * 0.3, H * 0.8 + y * hd, { ...IDENTITY, o: [0, 0, d * 0.8] });
  loft(m, 'stone', [hr(-1.1, 0.8, 0.7), hr(-0.2, 1, 0.95), hr(0.5, 1.05, 0.95), hr(1.2, 0.6, 0.55)], { crease: 32 });
  m.group('molten', () => m.quad([-hd * 0.72, H * 0.8, d * 0.8 + hd * 0.985], [hd * 0.72, H * 0.8, d * 0.8 + hd * 0.985], [hd * 0.72, H * 0.8 + hd * 0.2, d * 0.8 + hd * 0.985], [-hd * 0.72, H * 0.8 + hd * 0.2, d * 0.8 + hd * 0.985]), { solid: false });
  for (const s of [-1, 1]) {
    loft(m, 'stone', ([[0.95, 0.45, 0.42], [1.8, 0.65, 0.3], [2.7, 1.25, 0.05]] as const).map(([x, y, q]) => ([[0, -1], [0.8, 0], [0, 1], [-0.8, 0]] as const).map(([a, b]) => [s * x * hd, H * 0.8 + (y + b * q) * hd, d * 0.8 + a * q * hd] as V3)), { crease: 30, capA: false });
    // 手臂：肩甲、上臂、前臂、拳。
    const pts: V3[] = [[s * W * 0.8, H * 0.55, d * 0.5], [s * W * 0.98, H * 0.3, d * 0.6], [s * W * 0.86, H * 0.04, d * 0.9]];
    tube(m, 'stone', pts, (t) => H * lerp(0.1, 0.075, t), c.detail === 0 ? 6 : 9, { crease: 50 });
    const g = frameAlong(pts[1]!, pts[2]!, [1, 0, 0]);
    const at: Frame = { o: pts[2]!, x: g.x, y: g.y, z: g.z[2] < 0 ? [-g.z[0], -g.z[1], -g.z[2]] : g.z };
    fist(m, at, H * 0.16, 'stone', c.detail);
    for (const t of [0.35, 0.75]) squareHoop(m, 'steel', H * 0.085, H * 0.085, Math.hypot(pts[2]![0] - pts[1]![0], pts[2]![1] - pts[1]![1]) * t, H * 0.03, H * 0.012, g, H * 0.03);
    loft(m, c.detail > 0 ? 'motif' : 'stone', ([[0.76, 0.03], [0.63, 0.15], [0.5, 0.19]] as const).map(([y, q]) => rectRing(q * H, Math.min(q * H, d * 0.9), q * H * 0.3, y * H, { ...IDENTITY, o: [s * W * 0.82, 0, d * 0.4] })), { crease: 30, capB: false });
  }
}

export type FireHandParams = { size: number; /** wall = 手腕從牆裡伸出來（原點在牆面的手腕高度）；up = 立在柱頂（原點在手腕）。 */ from: string };

/** 托著火盆的石手。 */
function buildFireHand(m: RuinMesh, p: FireHandParams, c: RuinContext): void {
  const s = p.size;
  const dt = Math.min(2, Math.max(1, c.detail)) as Detail;
  const wall = p.from === 'wall';
  if (!wall) droop(m);
  const o: V3 = wall ? [0, 0, s * 0.62] : [0, 0, 0];
  if (wall) {
    // 前臂：從牆面往外，略往上抬。
    tube(m, 'stone', [[0, -s * 0.56, -0.1], [0, -s * 0.32, s * 0.3], [0, s * 0.02, s * 0.64]], (t) => s * lerp(0.27, 0.18, t), 8, { crease: 50 });
    lathe(m, 'steel', [[s * 0.3, 0], [s * 0.36, 0.06], [s * 0.36, s * 0.14], [s * 0.3, s * 0.2]], 8, { frame: { o: [0, -s * 0.5, 0], x: [1, 0, 0], y: [0, 0.5, 0.866], z: [0, -0.866, 0.5] }, crease: 30 });
    hand(m, 1, { wrist: o, dir: [0, 0.75, 1], palm: [0, 1, -0.75], curl: 30, spread: 0.7, thumb: 1 }, s, dt);
  } else hand(m, 1, { wrist: o, dir: [0, 1, 0.12], palm: [0, 0, 1], curl: 24, spread: 0.7, thumb: 1 }, s, dt);
  // 火盆與火。
  const b: V3 = wall ? [0, s * 0.54, s * 0.94] : [0, s * 0.72, s * 0.34];
  const r = s * 0.3;
  const g: Frame = { ...IDENTITY, o: b };
  lathe(m, 'steel', [[r * 0.3, 0], [r * 0.9, r * 0.35], [r * 1.15, r * 0.8], [r * 1.02, r * 0.8], [r * 0.9, r * 0.62]], c.detail === 0 ? 7 : 12, { frame: g, crease: 34, capB: false });
  m.group('molten', () => {
    const ring = circle(10, r * 0.95, g, 0, r * 0.6);
    for (let i = 0; i < 10; i++) m.tri([b[0], b[1] + r * 1.4, b[2]], ring[i]!, ring[(i + 1) % 10]!);
  }, { solid: false });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    const h = r * (i === 0 ? 1.5 : 1.0);
    const q: V3 = [b[0] + Math.cos(a) * r * 0.3 * (i ? 1 : 0), b[1] + r * 0.62, b[2] + Math.sin(a) * r * 0.3 * (i ? 1 : 0)];
    lathe(m, 'lamp', [[r * 0.05, 0], [r * 0.24, h * 0.28], [r * 0.14, h * 0.62], [0, h]], 5, { frame: { ...IDENTITY, o: q }, capA: false, crease: 60 });
  }
}

// ── 天車路口：裂成兩半的鐵砧 ────────────────────────────

export type SplitAnvilParams = { size: number; gap: number; /** 吊到上方多高的鏈（0 = 沒有）。 */ chain: number };

function buildSplit(m: RuinMesh, p: SplitAnvilParams, c: RuinContext): void {
  const L = p.size;
  const H = L * 0.46;
  const D = L * 0.36;
  for (const s of [-1, 1]) {
    const f = frame([(s * p.gap) / 2, s < 0 ? 0 : -H * 0.06, 0], s * 5, 0, -s * 24);
    anvilSolid(m, 'stone', f, L, H, D, s < 0 ? { x1: 0.02 } : { x0: 0.02 });
    // 斷面：新的石頭，中間還有一道熱。
    const g: Frame = { o: toFrame(f, 0.02 * L - s * 0.03, 0, 0), x: s > 0 ? [-f.z[0], -f.z[1], -f.z[2]] : f.z, y: f.y, z: s > 0 ? [-f.x[0], -f.x[1], -f.x[2]] : f.x };
    m.group('molten', () => {
      const z = 0.05;
      const pts: V2[] = [[0, 0.06], [0.05, 0.2], [-0.03, 0.4], [0.06, 0.62], [-0.04, 0.8], [0.02, 0.97]];
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b] = [pts[i]!, pts[i + 1]!];
        m.quad(toFrame(g, a[0] * D - D * 0.06, a[1] * H, z), toFrame(g, a[0] * D + D * 0.06, a[1] * H, z), toFrame(g, b[0] * D + D * 0.05, b[1] * H, z), toFrame(g, b[0] * D - D * 0.05, b[1] * H, z));
      }
    }, { solid: false });
    // 檯面的鐵板與箍。
    const [x0, x1] = s < 0 ? [-0.21, 0.0] : [0.04, 0.45];
    boxOf(m, 'steel', [x0 * L, H * 0.99, -D * 0.43], [x1 * L, H * 1.05, D * 0.43], { frame: f, bevel: 0.06 });
    if (p.chain > 0) for (const z of [-1, 1]) {
      const a = toFrame(f, ((x0 + x1) / 2) * L, H * 1.04, z * D * 0.34);
      chainLinks(m, a, [a[0] + s * 0.4, p.chain, a[2] * 1.15], L * 0.075, 0, 'steel', c.detail);
    }
  }
  if (c.detail > 0) for (let i = 0; i < 5; i++) rock(m, 'core', [c.rng.range(-0.5, 0.5) * p.gap, H * c.rng.range(0.1, 0.8), c.rng.range(-0.3, 0.3) * D], [0.22, 0.2, 0.24], c.rng);
}

// ── 雙線工段：鍛造盾 ────────────────────────────────────

export type GreatShieldParams = { width: number; height: number; depth: number };

/** 立著的巨盾（兩面都看得到）：上緣平、往下收，三層甲片，中央是砧形的盾心。原點在下緣中央。 */
function buildShield(m: RuinMesh, p: GreatShieldParams, c: RuinContext): void {
  const [W, H, d] = [p.width / 2, p.height, p.depth / 2];
  const out = (e: number, z: number): V3[] => ([[0.74, 0], [1, 0.34], [1, 0.86], [0.86, 1], [0.3, 0.95], [-0.3, 0.95], [-0.86, 1], [-1, 0.86], [-1, 0.34], [-0.74, 0]] as const).map(([x, y]) => [x * W - Math.sign(x) * e, y * H + (y < 0.5 ? e : -e), z]);
  loft(m, 'stone', [out(0.1, -d), out(0, -d * 0.8), out(0, -d * 0.7), out(-0.32, 0), out(0, d * 0.7), out(0.1, d)], { crease: 26, capA: false, capB: false });
  for (const s of [-1, 1]) {
    const f: Frame = { o: [0, 0, 0], x: [s, 0, 0], y: [0, 1, 0], z: [0, 0, s] };
    const R = (e: number, z: number): V3[] => {
      const r = out(e, z).map(([x, y, q]) => toFrame(f, x, y, q));
      return [...r, r[0]!];
    };
    loft(m, 'steel', [R(0.1, d), R(0.35, d + 0.12), R(1.1, d + 0.12), R(1.3, d - 0.05)], { open: true, solid: false, crease: 24 });
    flat(m, 'motif', out(1.25, 0).map(([x, y]): V2 => [x, y]), d - 0.05, undefined, f);
    // 斜的加強條與盾心。
    for (const q of [-1, 1]) loft(m, 'stone', ([[0.12, 0.3], [0.88, 0.86]] as const).map(([x, y]) => ([[-0.32, 0], [-0.2, 0.3], [0.2, 0.3], [0.32, 0]] as const).map(([a, z]) => toFrame(f, q * x * W * 0.92, y * H + a, d - 0.05 + z))).map((r) => (q < 0 ? r : [...r].reverse())), { open: true, solid: false, crease: 20 });
    lathe(m, 'stone', [[W * 0.3, 0], [W * 0.3, 0.3], [W * 0.22, 0.55], [W * 0.08, 0.95], [0, 1]], 8, { frame: { o: toFrame(f, 0, H * 0.56, d - 0.05), x: f.x, y: f.z, z: [0, -1, 0] }, capA: false, crease: 24 });
    if (c.detail > 0) {
      for (const [x, y] of [[-0.86, 0.38], [0.86, 0.38], [-0.86, 0.82], [0.86, 0.82], [-0.62, 0.08], [0.62, 0.08]] as const) lathe(m, 'brass', [[0.26, 0], [0.2, 0.16], [0, 0.24]], 7, { frame: { o: toFrame(f, x * W, y * H, d + 0.1), x: f.x, y: f.z, z: [0, -1, 0] }, capA: false, crease: 40 });
      // 錘痕：一道還沒敲平的裂。
      m.group('molten', () => {
        const q = (x: number, y: number): V3 => toFrame(f, x * W * s, y * H, d + 0.01);
        m.tri(q(0.42 * s, 0.68), q(0.62 * s, 0.5), q(0.45 * s, 0.7));
        m.tri(q(0.45 * s, 0.7), q(0.62 * s, 0.5), q(0.42 * s, 0.68));
      }, { solid: false });
    }
  }
  m.solid([-W, 0, -d], [W, H, d]);
}

// ── 模具庫：巨盔 ────────────────────────────────────────

export type GreatHelmParams = { size: number; depth: number };

/** 掛在牆上的巨盔：眉脊、水平眼縫、砧角、頸甲。原點在下緣中央。 */
function buildHelm(m: RuinMesh, p: GreatHelmParams, c: RuinContext): void {
  droop(m);
  const s = p.size;
  const d = p.depth;
  const row = (y: number, w: number, z: number, b = 0.55): V3[] => ([[1, 0], [0.95, b], [0.55, 0.92], [0, 1], [-0.55, 0.92], [-0.95, b], [-1, 0]] as const).map(([x, q]) => [x * w * s, y * s, q * z * d] as V3).reverse();
  loft(m, 'stone', [row(0, 0.36, 0.6), row(0.05, 0.4, 0.85), row(0.4, 0.42, 1), row(0.5, 0.42, 1), row(0.51, 0.38, 0.72)], { open: true, solid: false, crease: 34 });
  loft(m, 'stone', [row(0.62, 0.38, 0.72), row(0.63, 0.46, 1.14), row(0.7, 0.46, 1.1), row(0.88, 0.36, 0.86), row(1, 0.12, 0.3)], { open: true, solid: false, crease: 34 });
  m.group('shade', () => m.quad([-0.38 * s, 0.5 * s, 0.45 * d], [0.38 * s, 0.5 * s, 0.45 * d], [0.38 * s, 0.63 * s, 0.45 * d], [-0.38 * s, 0.63 * s, 0.45 * d]), { solid: false });
  loft(m, 'steel', [0.04, 0.5].map((y) => ([[-0.05, 0.9], [0, 1.2], [0.05, 0.9]] as const).map(([x, z]) => [x * s, y * s, z * d] as V3)), { open: true, solid: false, crease: 14 });
  for (const q of [-1, 1]) {
    loft(m, 'stone', ([[0.4, 0.68, 0.13], [0.62, 0.7, 0.1], [0.82, 0.8, 0.055], [0.94, 0.95, 0.01]] as const).map(([x, y, r]) => ([[0, -1], [0.9, 0], [0, 1], [-0.9, 0]] as const).map(([a, b]) => [q * x * s, (y + b * r) * s, Math.max(0, d * 0.42 + a * r * s * 0.7)] as V3)), { crease: 30, capA: false });
    if (c.detail > 0) for (let i = 0; i < 4; i++) lathe(m, 'shade', [[s * 0.017, 0], [s * 0.015, 0.03]], 6, { frame: { o: [q * s * (0.16 + 0.07 * (i % 2)), s * (0.12 + 0.08 * i), d * 0.965], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false });
  }
  // 頸甲：三層。
  for (let i = 0; i < 3; i++) loft(m, c.detail > 0 ? 'motif' : 'stone', [row(-0.12 - i * 0.08, 0.4 + i * 0.05, 0.74 + i * 0.08), row(-0.02 - i * 0.08, 0.36 + i * 0.05, 0.62 + i * 0.08)], { open: true, solid: false, crease: 30 });
}

// ── 主高爐：往上伸的拳 ──────────────────────────────────

export type TitanFistParams = { /** 底下塔身的寬、拳頂的高（原點在塔頂）。 */ width: number; height: number };

function buildFist(m: RuinMesh, p: TitanFistParams, c: RuinContext): void {
  const w = p.width / 2;
  const H = p.height;
  const s = Math.min(p.width * 0.98, H * 0.66);
  const y0 = H - s * 1.05;
  // 手腕：護甲一層層張開，接到塔身。
  loft(m, 'stone', [rectRing(w * 1.02, w * 1.02, w * 0.24, 0), rectRing(w * 1.1, w * 1.1, w * 0.24, 0.5), rectRing(w * 0.94, w * 0.94, w * 0.26, 1.1), rectRing(s * 0.4, s * 0.36, s * 0.12, y0 + 0.2)], { capA: false, crease: 26 });
  squareHoop(m, 'steel', w * 0.86, w * 0.86, lerp(1.1, y0, 0.3), 0.7, 0.16, IDENTITY, w * 0.24);
  squareHoop(m, 'steel', s * 0.47, s * 0.43, lerp(1.1, y0, 0.8), 0.7, 0.16, IDENTITY, s * 0.14);
  fist(m, { ...IDENTITY, o: [0, y0, 0] }, s, 'stone', c.detail);
  // 指縫裡的爐火。
  for (const x of [-0.255, 0, 0.255]) m.group('molten', () => {
    const q = (y: number, z: number, dx: number): V3 => [(x + dx) * s, y0 + y * s, z * s];
    m.quad(q(0.5, 0.63, -0.012), q(0.5, 0.63, 0.012), q(0.95, 0.52, 0.012), q(0.95, 0.52, -0.012));
    m.quad(q(0.95, 0.52, -0.012), q(0.95, 0.52, 0.012), q(1.0, 0.1, 0.012), q(1.0, 0.1, -0.012));
  }, { solid: false });
  m.solid([-w * 0.9, 0, -w * 0.9], [w * 0.9, H * 0.8, w * 0.9]);
}

// ── 煙道天井：直立的爐縫 ────────────────────────────────

export type FurnaceSlitParams = { width: number; height: number; depth: number; rungs: number };

/** 直立的爐縫：下寬上窄的長縫，裡面是由亮轉暗的火，外面一道道鐵箍。 */
function buildSlit(m: RuinMesh, p: FurnaceSlitParams, c: RuinContext): void {
  const [W, H, d] = [p.width, p.height, p.depth];
  const w1 = W * 0.45;
  trapMould(m, 'stone', W, w1, 0.3, H, [[0.7, 0], [0.62, d], [0.2, d], [0, d * 0.35]]);
  m.group('shade', () => m.quad([-W / 2, 0.3, 0.012], [W / 2, 0.3, 0.012], [w1 / 2, H, 0.012], [-w1 / 2, H, 0.012]), { solid: false });
  const n = c.detail === 0 ? 6 : 12;
  m.group('molten', () => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [i / n, (i + 1) / n];
      const q = (t: number): number => (lerp(W, w1, t * 0.86) / 2) * (0.78 - 0.5 * t + 0.14 * Math.sin(t * 17 + c.seed));
      const y = (t: number): number => lerp(0.4, H * 0.86, t);
      m.quad([-q(a), y(a), 0.03], [q(a), y(a), 0.03], [q(b), y(b), 0.03], [-q(b), y(b), 0.03]);
    }
  }, { solid: false });
  for (let i = 0; i < p.rungs; i++) {
    const t = (i + 0.7) / p.rungs;
    const y = lerp(0.3, H, t);
    const hw = lerp(W, w1, t) / 2 + 0.55;
    plainBox(m, 'steel', [-hw, y - 0.2, d * 0.5], [hw, y + 0.2, d + 0.01], IDENTITY, ['-z']);
  }
}

// ── 鑄像長廊：未完成的神像 ──────────────────────────────

export type SmithStatueParams = { height: number; /** 完成了多少（0–1）：0.3 還是方石、0.65 有了身體、1 完成。 */ finish: number };

/** 立在牆邊托石上的神像：完成度越低，留在石塊裡的部分越多。原點在托石頂面。 */
function buildStatue(m: RuinMesh, p: SmithStatueParams, c: RuinContext): void {
  droop(m);
  const H = p.height;
  const S = H * 0.94;
  loft(m, 'stone', ([[-0.16, 0.08, 0.02], [-0.03, 0.24, 0.23], [0, 0.27, 0.26], [0.035, 0.26, 0.25]] as const).map(([y, a, b]) => ([[a, 0], [a, b * 0.8], [a * 0.8, b], [-a * 0.8, b], [-a, b * 0.8], [-a, 0]] as const).map(([x, z]) => [x * H, y * H, z * H] as V3)), { crease: 24 });
  const oz = 0.13 * H;
  brute(m, { at: (x, y, z) => [x * S, H * 0.03 + y * S, Math.max(0, oz + z * S)], scale: S, pose: 'stand', detail: c.detail, finish: p.finish });
  // 還沒鑿掉的石頭：由下往上包住身體，邊緣一階一階。
  const rest = 1 - p.finish;
  if (rest > 0.05) {
    const top = H * (0.04 + rest * 0.86);
    const n = 3;
    for (let i = 0; i < n; i++) {
      const [a, b] = [lerp(H * 0.03, top, i / n), lerp(H * 0.03, top, (i + 1) / n)];
      const w = H * (0.25 - 0.035 * i) * (0.8 + 0.2 * rest);
      const side = i % 2 ? -1 : 1;
      boxOf(m, 'core', [-w + (side < 0 ? w * 0.5 : 0), a, 0], [w - (side > 0 ? w * 0.5 : 0), b, oz + H * (0.1 - 0.02 * i)], { bevel: H * 0.012 });
      boxOf(m, 'core', [-w, a, 0], [w, b - H * 0.05, oz * 0.8], { bevel: H * 0.012 });
    }
  }
  if (p.finish >= 1) hammer(m, frame([0, H * 0.06, oz + H * 0.17], 0, 0, 0), H * 0.5, H * 0.2, c.detail);
}

// ── 礦船機庫：吊著的錘；澆鑄台：倒模裡的手 ──────────────

export type GreatHammerParams = { /** 柄長、錘頭長（m）。 */ length: number; size: number; /** 柄頂往上的鏈（0 = 沒有）。 */ chain: number };

/** 柄朝上吊著的巨錘：原點在柄頂，錘頭在下。 */
function buildHammer(m: RuinMesh, p: GreatHammerParams, c: RuinContext): void {
  droop(m);
  hammer(m, { o: [0, 0, 0], x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] }, p.length, p.size, c.detail);
  // 夾住柄頂的吊具。
  loft(m, 'stone', ([[0.1, 0.7], [-0.25, 1], [-0.9, 1], [-1.2, 0.6]] as const).map(([y, k]) => rectRing(p.size * 0.2 * k, p.size * 0.2 * k, 0.12, y)), { crease: 24 });
  if (p.chain > 0) chainLinks(m, [0, 0, 0], [0, p.chain, 0], p.size * 0.16, 0, 'steel', c.detail);
}

export type HandMoldParams = { size: number; /** 底下圓柱的半徑（原點在柱頂）。 */ foot: number };

/** 掰開的兩半石模，一隻還沒脫模的手從中間往上伸。 */
function buildHandMold(m: RuinMesh, p: HandMoldParams, c: RuinContext): void {
  const s = p.size;
  const h = s * 0.34;
  loft(m, 'stone', [circle(10, p.foot * 1.02, IDENTITY, 0, 0), circle(10, p.foot * 1.5, IDENTITY, 0, 0.5), circle(10, p.foot * 1.5, IDENTITY, 0, 0.85), circle(10, p.foot * 0.9, IDENTITY, 0, 1.5)], { capA: false, capB: false, crease: 28 });
  for (const q of [-1, 1]) {
    // 模的一半：往外倒的厚石板，內側是空腔，頂緣斜切（不留能站的平面）。
    const f = frame([q * p.foot * 0.62, 0.7, 0], 0, 0, -q * 30);
    const d = s * 0.27;
    const w = s * 0.1;
    loft(m, 'stone', ([[0, 0.8, 0], [h * 0.12, 1, 0], [h * 0.86, 1.12, 0], [h, 1.0, w * 1.9]] as const).map(([y, k, cut]) => ([[-w, -d * k], [-w, d * k], [w - cut, d * k], [w - cut, -d * k]] as const).map(([x, z]) => toFrame(f, q * x, y, z)).map((v) => v)).map((r) => (q > 0 ? r : [...r].reverse())), { crease: 22 });
    for (const t of [0.24, 0.72]) squareHoop(m, 'steel', w + 0.03, d * 1.07, h * t, h * 0.08, 0.07, f, 0.06);
  }
  // 流到外面的渣。
  if (c.detail > 0) for (let i = 0; i < 4; i++) {
    const f = frame([0, 0, 0], i * 90 + 38);
    const R = p.foot;
    loft(m, 'slag', ([[1.5, 0.95, 0.4], [0.88, 1.52, 0.4], [0.3, 1.54, 0.3], [-0.9, 1.1, 0.06]] as const).map(([y, k, w]) => ([[-w, -0.02], [0, 0.14], [w, -0.02]] as const).map(([x, z]) => toFrame(f, x, y, R * k + z))), { crease: 60 });
  }
  m.group('molten', () => {
    const ring = circle(12, p.foot * 0.92, IDENTITY, 0, 1.49);
    for (let i = 0; i < 12; i++) m.tri([0, 1.5 + p.foot * 0.42, 0], ring[i]!, ring[(i + 1) % 12]!);
  }, { solid: false });
  tube(m, 'stone', [[0, 0.9, 0], [0, s * 0.26, 0], [0, s * 0.38, 0.05], [0, s * 0.46, 0.1]], (t) => s * (t > 0.99 ? 0.03 : lerp(0.15, 0.115, t)), c.detail === 0 ? 6 : 9, { crease: 50 });
  hand(m, 1, { wrist: [0, s * 0.36, 0.05], dir: [0.12, 1, 0.42], palm: [0, -0.42, 1], curl: 16, spread: 0.9, thumb: 1 }, s * 0.74, Math.min(2, Math.max(1, c.detail)) as Detail);
}

export const FORGE = [
  defineRuin<CrossHammersParams>({
    kind: 'crossHammers', label: '相碰的雙錘', group: 'colossus', limit: cap(3200), defaults: { width: 13, height: 13, depth: 1.1 },
    ranges: { width: [6, 30, 0.5], height: [6, 24, 0.5], depth: [0.4, 2, 0.1] }, variants: [{ label: '相碰的雙錘', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - p.height * 0.36, -p.height * 0.12, -1.6], max: [p.width / 2 + p.height * 0.36, p.height * 1.16, p.depth + p.height * 0.24] }), build: buildCross,
  }),
  defineRuin<BearersParams>({
    kind: 'bearers', label: '扛鑄塊的隊伍', group: 'wall', limit: cap(9000), defaults: { length: 18, height: 6, depth: 0.5, dir: 1 },
    ranges: { length: [5, 60, 0.5], height: [2, 12, 0.25], depth: [0.1, 0.8, 0.01], dir: [-1, 1, 2] }, variants: [{ label: '扛鑄塊的隊伍', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 1.6, -p.height * 0.12, -0.05], max: [p.length / 2 + 1.6, p.height * 1.1, p.depth * 1.6 + 0.1] }), build: buildBearers,
  }),
  defineRuin<BellowsParams>({
    kind: 'bellows', label: '巨型風箱', group: 'wall', limit: cap(1300), defaults: { length: 9, width: 7, open: 24 },
    ranges: { length: [3, 16, 0.5], width: [2, 12, 0.5], open: [8, 40, 1] }, variants: [{ label: '巨型風箱', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.62, -p.length * 1.4, -0.1], max: [p.width * 0.62, p.length * 0.5, p.length * Math.sin((p.open * Math.PI) / 180) + 1.2] }), build: buildBellows,
  }),
  defineRuin<BellowsBoardParams>({
    kind: 'bellowsBoard', label: '風箱的外板', group: 'wall', limit: cap(700), defaults: { length: 9, width: 7, fold: 6 },
    ranges: { length: [3, 16, 0.5], width: [2, 12, 0.5], fold: [2, 10, 1] }, variants: [{ label: '風箱的外板', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.52, -0.1, -0.2], max: [p.width * 0.52, p.length + 0.1, 0.8] }), build: buildBoard,
  }),
  defineRuin<BellowsFoldParams>({
    kind: 'bellowsFold', label: '風箱的皮褶', group: 'wall', limit: cap(300), defaults: { length: 9, width: 7 },
    ranges: { length: [3, 16, 0.5], width: [2, 12, 0.5] }, variants: [{ label: '風箱的皮褶', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.52, -0.1, -0.05], max: [p.width * 0.52, p.length + 0.1, 1.05] }), build: buildFold,
  }),
  defineRuin<WoundParams>({
    kind: 'wound', label: '牆上的裂口', group: 'wall', limit: cap(260), defaults: { width: 3.4, height: 14, depth: 0.5 },
    ranges: { width: [1, 10, 0.2], height: [4, 30, 0.5], depth: [0.1, 1.2, 0.05] }, variants: [{ label: '牆上的裂口', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.9 - 4.2, -0.3, -0.05], max: [p.width * 0.9 + 4.2, p.height + 1.6, p.depth + 0.05] }), build: buildWound,
  }),
  defineRuin<LavaFallParams>({
    kind: 'lavaFall', label: '熔流與熔渣瀑布', group: 'nature', limit: (p) => Math.round(80 + p.width * p.length * 4), defaults: { width: 6, length: 9, depth: 0.34, live: true },
    ranges: { width: [1, 20, 0.5], length: [2, 26, 0.5], depth: [0.1, 1.4, 0.02] }, variants: [{ label: '還在流', params: {} }, { label: '冷掉的熔渣', params: { live: false } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.2, -p.length - 0.05, -0.05], max: [p.width / 2 + 0.2, 0.05, p.depth + 0.05] }), build: buildFall,
  }),
  defineRuin<ArmorMoldParams>({
    kind: 'armorMold', label: '盔甲空模', group: 'colossus', limit: cap(500), defaults: { width: 6, height: 10, depth: 0.8, content: 'full' }, options: { content: ['full', 'helm'] },
    ranges: { width: [2, 12, 0.5], height: [4, 20, 0.5], depth: [0.2, 1.4, 0.05] }, variants: [{ label: '整副盔甲', params: {} }, { label: '頭盔', params: { content: 'helm', height: 7 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.1, 0, -0.05], max: [p.width / 2 + 0.1, p.height + 0.05, p.depth * 1.2] }), build: buildArmor,
  }),
  defineRuin<GreatSwordParams>({
    kind: 'greatSword', label: '巨劍', group: 'colossus', limit: cap(2900), defaults: { length: 18, width: 2.2, thick: 0.6, state: 'raw', point: 'up', chain: 0 }, options: { state: ['raw', 'finished', 'stone'], point: ['edge', 'up', 'down', 'flat'] },
    ranges: { length: [4, 50, 0.5], width: [0.4, 6, 0.1], thick: [0.1, 1.6, 0.05], chain: [0, 30, 0.5] }, variants: [{ label: '未完成', params: {} }, { label: '完成', params: { state: 'finished', point: 'down' } }, { label: '吊著', params: { point: 'flat', chain: 8 } }],
    bounds: (p) => (p.point === 'flat' ? { min: [-p.length / 2 - 0.1, -p.thick - 0.2, -p.width * 1.4], max: [p.length / 2 + 0.1, Math.max(p.thick + 0.2, p.chain + 0.5), p.width * 1.4] } : { min: [-p.width * 1.4, -p.width * 0.75, -0.1], max: [p.width * 1.4, p.length + 0.05, Math.max(p.thick * 1.5, p.width * 0.35) * 1.4] }), build: buildSword,
  }),
  defineRuin<AtlasParams>({
    kind: 'atlas', label: '跪姿的扛鼎者', group: 'colossus', limit: cap(900), defaults: { height: 8, core: 3 },
    ranges: { height: [3, 16, 0.5], core: [0, 8, 0.1] }, variants: [{ label: '跪姿的扛鼎者', params: {} }],
    bounds: (p) => ({ min: [-p.height * 0.6, -p.height * 0.26, p.core - p.height * 0.5], max: [p.height * 0.6, p.height * 1.12, p.core + p.height * 0.62] }), build: buildAtlas,
  }),
  defineRuin<GreatBowlParams>({
    kind: 'greatBowl', label: '大坩堝的口', group: 'colossus', limit: cap(1400), defaults: { radius: 5, height: 3.6, foot: 3 },
    ranges: { radius: [2, 10, 0.1], height: [1, 8, 0.1], foot: [1, 8, 0.1] }, variants: [{ label: '大坩堝的口', params: {} }],
    bounds: (p) => ({ min: [-p.radius * 1.06, -0.05, -p.radius * 1.06], max: [p.radius * 1.06, p.height * 1.4, p.radius * 1.06] }), build: buildBowl,
  }),
  defineRuin<ScaleBeltParams>({
    kind: 'scaleBelt', label: '甲片長帶', group: 'nature', limit: cap(2200), defaults: { length: 24, width: 3, spans: 3, sag: 1.2, start: 8 },
    ranges: { length: [6, 50, 0.5], width: [1, 6, 0.1], spans: [1, 8, 1], sag: [0, 4, 0.1], start: [0, 16, 0.5] }, variants: [{ label: '甲片長帶', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - p.start * 0.6 - 1.5, -Math.max(p.start, p.sag, 3.6) - 0.3, -p.width / 2 - 0.3], max: [p.length / 2 + 1.5, p.width * 0.25 + 0.5, p.width / 2 + 0.3] }), build: buildBelt,
  }),
  defineRuin<SkyWellParams>({
    kind: 'skyWell', label: '圓形井口', group: 'crown', limit: cap(1000), defaults: { size: 24, radius: 9, height: 5 },
    ranges: { size: [8, 40, 1], radius: [3, 18, 0.5], height: [2, 12, 0.5] }, variants: [{ label: '圓形井口', params: {} }],
    bounds: (p) => ({ min: [-p.size / 2, -0.05, -p.size / 2], max: [p.size / 2, p.height + 0.05, p.size / 2] }), build: buildWell,
  }),
  defineRuin<GreatChainParams>({
    kind: 'greatChain', label: '巨鏈', group: 'colossus', limit: (p) => Math.round(400 + (p.length / p.size) * 60), defaults: { length: 20, size: 1.5, end: 'hook' }, options: { end: ['hook', 'none'] },
    ranges: { length: [2, 44, 0.5], size: [0.3, 3, 0.1] }, variants: [{ label: '巨鏈', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.9, -p.length - p.size * 0.2, -p.size * 0.6], max: [p.size * 0.9, p.size * 0.3, p.size * 0.6] }), build: buildChain,
  }),
  defineRuin<ChainWheelParams>({
    kind: 'chainWheel', label: '鏈輪', group: 'wall', limit: cap(1300), defaults: { radius: 2, depth: 0.3 },
    ranges: { radius: [0.6, 8, 0.1], depth: [0.1, 1, 0.02] }, variants: [{ label: '鏈輪', params: {} }],
    bounds: (p) => ({ min: [-p.radius * 1.06, -p.radius * 1.06, -0.05], max: [p.radius * 1.06, p.radius * 1.06, p.depth * 1.1] }), build: buildWheel,
  }),
  defineRuin<ChainSwagParams>({
    kind: 'chainSwag', label: '垂鏈與鐵牌', group: 'colossus', limit: (p) => Math.round(500 + (p.length / p.size) * 90 + p.tags * 420), defaults: { length: 10, sag: 1.6, size: 0.5, tags: 1 },
    ranges: { length: [2, 40, 0.5], sag: [0, 8, 0.1], size: [0.2, 2, 0.05], tags: [0, 5, 1] }, variants: [{ label: '垂鏈與鐵牌', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.4, -p.sag - p.size * 4.2, -p.size], max: [p.length / 2 + 0.4, p.size, p.size] }), build: buildSwag,
  }),
  defineRuin<FurnaceGateParams>({
    kind: 'furnaceGate', label: '爐膛大門', group: 'colossus', limit: cap(1000), defaults: { open: 10.4, clear: 8.3, width: 22, height: 17, depth: 1.6 },
    ranges: { open: [4, 14, 0.2], clear: [4, 12, 0.1], width: [8, 36, 0.5], height: [10, 30, 0.5], depth: [0.4, 3, 0.1] }, variants: [{ label: '爐膛大門', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.83, -0.05, -0.05], max: [p.width * 0.83, p.height * 1.2, p.depth * 1.5 + 0.1] }), build: buildGate,
  }),
  defineRuin<HearthGodParams>({
    kind: 'hearthGod', label: '胸口有爐門的神像', group: 'colossus', limit: cap(1900), defaults: { width: 18, height: 18, depth: 2.4 },
    ranges: { width: [8, 36, 0.5], height: [8, 36, 0.5], depth: [0.6, 5, 0.1] }, variants: [{ label: '胸口有爐門的神像', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.64, -p.height * 0.2, -1.4], max: [p.width * 0.64, p.height * 1.02, p.depth * 1.5 + p.height * 0.14] }), build: buildHearthGod,
  }),
  defineRuin<FireHandParams>({
    kind: 'fireHand', label: '托火的手', group: 'colossus', limit: cap(1100), defaults: { size: 3, from: 'wall' }, options: { from: ['wall', 'up'] },
    ranges: { size: [1, 10, 0.1] }, variants: [{ label: '從牆裡伸出', params: {} }, { label: '往上托', params: { from: 'up' } }],
    bounds: (p) => ({ min: [-p.size * 0.6, -p.size * 0.95, -p.size * 0.4], max: [p.size * 0.6, p.size * 1.6, p.size * 1.9] }), build: buildFireHand,
  }),
  defineRuin<SplitAnvilParams>({
    kind: 'splitAnvil', label: '裂成兩半的鐵砧', group: 'colossus', limit: cap(2900), defaults: { size: 12, gap: 1.2, chain: 14 },
    ranges: { size: [4, 24, 0.5], gap: [0, 4, 0.1], chain: [0, 30, 0.5] }, variants: [{ label: '裂成兩半的鐵砧', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.62 - p.gap / 2, -p.size * 0.24, -p.size * 0.3], max: [p.size * 0.62 + p.gap / 2, Math.max(p.size * 0.62, p.chain + 0.6), p.size * 0.3] }), build: buildSplit,
  }),
  defineRuin<GreatShieldParams>({
    kind: 'greatShield', label: '鍛造盾', group: 'colossus', limit: cap(900), defaults: { width: 12, height: 14, depth: 1 },
    ranges: { width: [4, 24, 0.5], height: [4, 26, 0.5], depth: [0.4, 3, 0.1] }, variants: [{ label: '鍛造盾', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.1, -0.05, -p.depth / 2 - 1.1], max: [p.width / 2 + 0.1, p.height + 0.05, p.depth / 2 + 1.1] }), build: buildShield,
  }),
  defineRuin<GreatHelmParams>({
    kind: 'greatHelm', label: '巨盔', group: 'colossus', limit: cap(500), defaults: { size: 9, depth: 2 },
    ranges: { size: [3, 18, 0.5], depth: [0.3, 5, 0.1] }, variants: [{ label: '巨盔', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.96, -p.size * 0.42, -0.05], max: [p.size * 0.96, p.size * 1.02, p.depth * 1.25] }), build: buildHelm,
  }),
  defineRuin<TitanFistParams>({
    kind: 'titanFist', label: '往上伸的拳', group: 'colossus', limit: cap(700), defaults: { width: 12, height: 16 },
    ranges: { width: [4, 20, 0.5], height: [6, 30, 0.5] }, variants: [{ label: '往上伸的拳', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.62, -0.05, -p.width * 0.62], max: [p.width * 0.62, p.height + 0.3, p.width * 0.95] }), build: buildFist,
  }),
  defineRuin<FurnaceSlitParams>({
    kind: 'furnaceSlit', label: '直立的爐縫', group: 'wall', limit: cap(260), defaults: { width: 3, height: 14, depth: 0.17, rungs: 5 },
    ranges: { width: [0.6, 8, 0.1], height: [3, 34, 0.5], depth: [0.08, 0.8, 0.01], rungs: [0, 12, 1] }, variants: [{ label: '直立的爐縫', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.75, -0.45, -0.05], max: [p.width / 2 + 0.75, p.height + 0.75, p.depth + 0.05] }), build: buildSlit,
  }),
  defineRuin<SmithStatueParams>({
    kind: 'smithStatue', label: '未完成的神像', group: 'colossus', limit: cap(1300), defaults: { height: 14, finish: 1 },
    ranges: { height: [4, 30, 0.5], finish: [0, 1, 0.05] }, variants: [{ label: '剛開始', params: { finish: 0.3 } }, { label: '有了身體', params: { finish: 0.65 } }, { label: '完成', params: {} }],
    bounds: (p) => ({ min: [-p.height * 0.4, -p.height * 0.17, -0.05], max: [p.height * 0.4, p.height * 1.02, p.height * 0.42] }), build: buildStatue,
  }),
  defineRuin<GreatHammerParams>({
    kind: 'greatHammer', label: '吊著的巨錘', group: 'colossus', limit: cap(800), defaults: { length: 6, size: 4.5, chain: 4 },
    ranges: { length: [2, 16, 0.5], size: [1, 10, 0.1], chain: [0, 20, 0.5] }, variants: [{ label: '吊著的巨錘', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.52, -p.length - p.size * 0.42, -p.size * 0.32], max: [p.size * 0.52, Math.max(0.2, p.chain + 0.3), p.size * 0.32] }), build: buildHammer,
  }),
  defineRuin<HandMoldParams>({
    kind: 'handMold', label: '倒模裡的手', group: 'colossus', limit: cap(900), defaults: { size: 7.4, foot: 1.45 },
    ranges: { size: [3, 16, 0.1], foot: [0.5, 4, 0.05] }, variants: [{ label: '倒模裡的手', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.52, -1, -p.size * 0.4], max: [p.size * 0.52, p.size * 1.1, p.size * 0.5] }), build: buildHandMold,
  }),
];

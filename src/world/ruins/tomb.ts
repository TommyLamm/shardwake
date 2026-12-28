// 冰封陵寢的建築構件（M7-10）：和天穹神殿（temple.ts）用同一套參數，可以在 DressStyle.kinds 裡互換；形狀換成垂直線、六角與低垂的弧。
//   tombBay 陵寢立面的一格（冰棺龕、冰封、浮雕、名碑、音管、門楣）／tombCrown 牆頂的音管、墓碑與冰脊／tombCap 塔頂的階梯墓
//   tombPier 方柱外衣（管風琴束柱、閉眼柱頭）／organPost 圓柱（素、發光、封著守衛）／tombDado 平台的棺列／coffin 低掩體／nameRack 名碑機櫃
// 貼牆的 z = 0 是牆面、往 +z 凸出 ≤ 0.35 m。材質槽：ice＝牆柱上的冰（深）、molten＝封著東西、裡面有光的冰、slag＝冰裡的黑影（themes.ts）。
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { IDENTITY, TAU, boxOf, circle, clamp, frame, lathe, lerp, loft, plainBox, toFrame, tube, type Frame, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { bandPanel, glyphRelief, rectMoulding, rectRing } from '@/world/ruins/profiles';
import type { Rng } from '@/core/Rng';

// ── 共用的小工具（crypt.ts 也用）────────────────────────

/** 面向 +z 的平面多邊形（逆時針、對中心是星形）。 */
export function flat(m: RuinMesh, slot: RuinSlot, pts: readonly V2[], z: number, uv?: (p: V2) => V2, f: Frame = IDENTITY): void {
  const o: V2 = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  m.group(slot, () => {
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length]!;
      m.tri(toFrame(f, o[0], o[1], z), toFrame(f, a[0], a[1], z), toFrame(f, b[0], b[1], z), uv ? { uv: [uv(o), uv(a), uv(b)] } : {});
    });
  }, { solid: false });
}

/** 六角龕的輪廓（逆時針，從右下開始）：上緣是半個六角形；out = 往外偏。rise = 斜邊的高度。 */
export function hexOutline(span: number, y0: number, spring: number, rise: number, out: number): V2[] {
  const h = span / 2;
  return [[h + out, y0], [h + out, spring + out * 0.35], [h * 0.42 + out * 0.62, spring + rise + out], [-h * 0.42 - out * 0.62, spring + rise + out], [-h - out, spring + out * 0.35], [-h - out, y0]];
}

/** 沿六角龕的線腳：profile 由外到內 = [往外幾公尺, 凸出幾公尺]。 */
export function hexMould(m: RuinMesh, slot: RuinSlot, span: number, y0: number, spring: number, rise: number, profile: readonly V2[], f: Frame = IDENTITY): void {
  loft(m, slot, profile.map(([out, z]) => hexOutline(span, y0, spring, rise, out).map(([x, y]) => toFrame(f, x, y, z))), { open: true, solid: false, crease: 28 });
}

/** 一排冰柱：四面的尖錐，沿 a–b 掛著（y 往下）。 */
export function fringe(m: RuinMesh, a: V3, b: V3, n: number, drop: number, rng: Rng, slot: RuinSlot = 'ice'): void {
  m.group(slot, () => {
    for (let i = 0; i < n; i++) {
      const t = (i + rng.range(0.15, 0.85)) / n;
      const L = drop * rng.range(0.3, 1) * (i % 3 === 1 ? 1 : 0.6);
      const r = clamp(L * 0.075, 0.03, 0.24);
      const [x, y, z] = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
      const tip: V3 = [x + rng.range(-0.3, 0.3) * r, y - L, z];
      const ring: V3[] = [[x - r, y, z], [x, y - r * 0.3, z + r * 0.8], [x + r, y, z], [x, y - r * 0.3, z - r * 0.8]];
      for (let k = 0; k < 4; k++) m.tri(ring[k]!, tip, ring[(k + 1) % 4]!);
    }
  }, { solid: false, crease: 100 });
}

/** 雪脊：斜面大於 20°，不會看起來能站。沿 x 由 x0 到 x1，靠牆 z = 0。 */
export function snowLip(m: RuinMesh, x0: number, x1: number, y: number, d: number, h: number, f: Frame = IDENTITY): void {
  const n = clamp(Math.round((x1 - x0) / 1.1), 2, 10);
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const e = Math.sin(Math.PI * clamp(t, 0.03, 0.97)) ** 0.4;
    const k = e * (0.8 + 0.2 * Math.sin(i * 2.3 + x0));
    const x = lerp(x0, x1, t);
    rings.push([[x, y, 0], [x, y + h * k, 0.01], [x, y + h * 0.62 * k, d * 0.45], [x, y + 0.02, d * k], [x, y - 0.08 * k, d * k]].map(([a, b, c]) => toFrame(f, a!, b!, c!)));
  }
  loft(m, 'snow', rings, { crease: 100, open: true, solid: false });
}

/** 閉合的眼：上下兩道弧與眼瞼的一條線（沉眠者的記號）；w = 眼寬。 */
export function closedEye(m: RuinMesh, f: Frame, w: number, depth: number, slot: RuinSlot = 'stone', sides = 7): void {
  const h = w * 0.24;
  const arc = (k: number, z: number, s: number): V3[] => Array.from({ length: sides }, (_, i) => {
    const t = 1 - (i / (sides - 1)) * 2; // 右 → 左、由上往下：面朝 +z
    return toFrame(f, t * (w / 2) * s, k * h * (1 - t * t), z * Math.min(1, (1 - t * t) * 2.2));
  });
  // 眼球：從上緣鼓出來，收到下緣。
  loft(m, slot, [arc(1.25, 0, 1.12), arc(1, depth * 0.55, 1), arc(0.35, depth, 0.96), arc(-0.42, depth * 0.85, 0.96), arc(-0.6, depth * 0.35, 1), arc(-1.05, depth * 0.5, 1), arc(-1.35, 0, 1.08)], { open: true, solid: false, crease: 40 });
  // 眼瞼的縫。
  loft(m, 'shade', [arc(-0.46, depth * 0.88, 0.97), arc(-0.6, depth * 0.52, 0.99)], { open: true, solid: false });
}

export interface RobedOptions {
  /** 正面朝 +z；P 把身高 = 1 的座標換成構件座標。 */
  at(x: number, y: number, z: number): V3;
  slot?: RuinSlot;
  sides: number;
  /** 站著、跪著、坐著。 */
  pose?: 'stand' | 'kneel' | 'sit';
  /** 低頭多少（0–1）。 */
  bow?: number;
  /** 兜帽裡的暗處（無臉）；省略 = 有。 */
  void?: boolean;
  /** 交疊在胸前的手臂（'left' = 只有 −x 那一隻）。 */
  arms?: boolean | 'left';
}

type RobeKey = readonly [y: number, a: number, b: number, z: number, fold: number];
const ROBES: Readonly<Record<'stand' | 'kneel' | 'sit', readonly RobeKey[]>> = {
  stand: [[0, 0.2, 0.15, 0, 0.09], [0.06, 0.185, 0.145, 0, 0.09], [0.3, 0.16, 0.125, 0, 0.07], [0.5, 0.145, 0.11, 0, 0.05], [0.64, 0.165, 0.115, 0, 0.03], [0.75, 0.185, 0.11, 0, 0.01], [0.81, 0.15, 0.1, 0.005, 0], [0.845, 0.075, 0.075, 0.015, 0]],
  kneel: [[0, 0.33, 0.33, 0.05, 0.08], [0.08, 0.35, 0.36, 0.06, 0.08], [0.2, 0.32, 0.33, 0.04, 0.06], [0.32, 0.23, 0.22, -0.02, 0.05], [0.5, 0.2, 0.16, -0.03, 0.03], [0.66, 0.245, 0.165, 0, 0.01], [0.75, 0.21, 0.15, 0.03, 0], [0.8, 0.1, 0.1, 0.05, 0]],
  sit: [[0, 0.24, 0.17, 0.17, 0.1], [0.16, 0.22, 0.16, 0.16, 0.08], [0.31, 0.215, 0.17, 0.14, 0.05], [0.37, 0.205, 0.22, 0.06, 0.02], [0.43, 0.17, 0.14, -0.03, 0.04], [0.6, 0.175, 0.12, -0.03, 0.02], [0.73, 0.2, 0.12, -0.01, 0], [0.79, 0.15, 0.11, 0.01, 0], [0.82, 0.08, 0.08, 0.03, 0]],
};

/** 披著長袍、兜帽裡沒有臉的人（守衛、祭司、守陵像、冰裡的黑影）。 */
export function robed(m: RuinMesh, o: RobedOptions): void {
  const keys = ROBES[o.pose ?? 'stand'];
  const slot = o.slot ?? 'stone';
  const n = o.sides;
  const ring = ([y, a, b, z, fold]: RobeKey): V3[] => Array.from({ length: n }, (_, i): V3 => {
    const t = (i / n) * TAU;
    const [s, c] = [Math.sin(t), Math.cos(t)];
    const k = 1 + (n >= 14 ? fold * (i % 2 ? -1 : 0.6) : 0);
    return o.at(Math.sign(s) * Math.abs(s) ** 0.85 * a * k, y, z + Math.sign(c) * Math.abs(c) ** 0.85 * b * k);
  });
  loft(m, slot, keys.map(ring), { crease: 46, capB: false });
  const neck = keys[keys.length - 1]!;
  const bow = o.bow ?? 0.5;
  const y0 = neck[0] - 0.02;
  const lean = (t: number): number => neck[3] + t * 0.05 * (0.4 + bow);
  // 兜帽：前緣是一圈厚邊，裡面全暗。
  const k = Math.max(6, Math.min(12, n - (n % 2)));
  const hood = ([t, a, b, z]: readonly [number, number, number, number]): V3[] => Array.from({ length: k }, (_, i): V3 => {
    const q = (i / k) * TAU;
    return o.at(Math.sin(q) * a, y0 + t * (1 - y0) - Math.max(0, Math.cos(q)) * t * 0.035 * bow, lean(t) + z + Math.cos(q) * b);
  });
  loft(m, slot, ([[0, 0.105, 0.1, 0], [0.3, 0.098, 0.108, 0.005], [0.62, 0.09, 0.105, 0], [0.78, 0.066, 0.08, -0.01], [1, 0.008, 0.012, -0.03]] as const).map(hood), { crease: 60 });
  if (o.void !== false) {
    const pts = Array.from({ length: 7 }, (_, i): V2 => {
      const q = (i / 7) * TAU;
      return [Math.sin(q) * 0.052, Math.cos(q) * 0.066];
    });
    m.group('slag', () => {
      const c = (x: number, y: number): V3 => o.at(x, y0 + 0.42 * (1 - y0) + y - 0.02 * bow, lean(0.45) + 0.128 - Math.abs(x) * 0.25 - y * 0.1);
      pts.forEach((p, i) => m.tri(c(0, 0), c(pts[(i + 1) % 7]![0], pts[(i + 1) % 7]![1]), c(p[0], p[1])));
    }, { solid: false });
  }
  if (o.arms === false) return;
  const [ys, yh, zh] = o.pose === 'kneel' ? [0.66, 0.44, 0.24] : o.pose === 'sit' ? [0.66, 0.44, 0.2] : [0.72, 0.56, 0.155];
  // 手肘比手低：前臂是斜的，看起來是往上合十，也不會有能站的平面。
  for (const s of o.arms === 'left' ? [-1] : [-1, 1]) tube(m, slot, [o.at(s * 0.17, ys, 0.02), o.at(s * 0.195, yh - 0.075, 0.05), o.at(s * 0.02, yh + 0.035, zh)], (t) => distOf(o) * (0.054 - 0.006 * t), 6, { crease: 70, capA: false });
}
/** 1 單位的長度（高與寬取小的：蓋上的淺浮雕寬度會壓窄）。 */
const distOf = (o: RobedOptions): number => {
  const d = (p: V3, q: V3): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  return Math.min(d(o.at(0, 0, 0), o.at(0, 1, 0)), d(o.at(0, 0.5, 0), o.at(0.1, 0.5, 0)) * 10);
};

/** 冰裡的人影：頭、肩、交疊的手肘與垂到腳的袍子。只有剪影（平貼在 at 給的面上），遠看也認得出是人。 */
export function entombed(m: RuinMesh, at: (x: number, y: number) => V3, slot: RuinSlot = 'slag'): void {
  const half: readonly V2[] = [[0.135, 0], [0.128, 0.12], [0.125, 0.34], [0.135, 0.46], [0.158, 0.55], [0.16, 0.63], [0.148, 0.75], [0.112, 0.805], [0.045, 0.835], [0.042, 0.86], [0.066, 0.895], [0.07, 0.935], [0.05, 0.98], [0.012, 1]];
  m.group(slot, () => {
    for (let i = 0; i + 1 < half.length; i++) {
      const [[a, y0], [b, y1]] = [half[i]!, half[i + 1]!];
      // 橫向分四格：貼在圓柱上時中間才不會切進冰裡。
      for (let k = -2; k < 2; k++) m.quad(at((a * k) / 2, y0), at((a * (k + 1)) / 2, y0), at((b * (k + 1)) / 2, y1), at((b * k) / 2, y1));
    }
  }, { solid: false });
}

// ── 音管束柱 ────────────────────────────────────────────

/** 貼牆的半圓音管（五邊）。 */
const halfPipe = (x: number, r: number, d: number, y: number): V3[] => ([[-1, 0], [-0.72, 0.62], [0, 1], [0.72, 0.62], [1, 0]] as const).map(([a, b]): V3 => [x + a * r, y, b * d]);

/** 一束三根音管：中間粗、兩側細而高低不同；柱頭是閉合的眼。 */
function pipeShaft(m: RuinMesh, x: number, w: number, d: number, low: number, y0: number, y1: number, seed: number): void {
  const k = Math.min(low, d);
  const ground = y0 < 0.5;
  const at = (y: number): number => (y > 9.5 ? d : k);
  if (ground) loft(m, 'stone', [[1.3, 1, 0], [1.3, 1, 0.9], [1.08, 0.92, 1.25]].map(([a, b, y]) => [[x - w * a!, y0 + y!, 0], [x - w * a!, y0 + y!, k * b! * 0.7], [x - w * 0.7 * a!, y0 + y!, k * b!], [x + w * 0.7 * a!, y0 + y!, k * b!], [x + w * a!, y0 + y!, k * b! * 0.7], [x + w * a!, y0 + y!, 0]] as V3[]), { open: true, solid: false, crease: 30 });
  const foot = ground ? y0 + 1.2 : y0;
  const pipe = (cx: number, r: number, dd: number, top: number): void => {
    const rings = [halfPipe(cx, r, Math.min(k, at(foot)) * dd, foot)];
    if (!ground) rings.unshift(halfPipe(cx, r * 0.3, k * dd * 0.2, foot - 0.8));
    if (foot < 9 && top > 11) rings.push(halfPipe(cx, r, k * dd, 9.3), halfPipe(cx, r, d * dd, 9.7));
    rings.push(halfPipe(cx, r, at(top) * dd, top - 0.25), halfPipe(cx, r * 0.55, at(top) * dd * 0.4, top));
    loft(m, 'stone', rings, { open: true, solid: false, crease: 50 });
  };
  const e = y1 - 2.1;
  const s = seed % 2 ? 1 : -1;
  pipe(x - s * w * 0.72, w * 0.32, 0.66, foot + (e - foot) * 0.86);
  pipe(x + s * w * 0.72, w * 0.32, 0.66, foot + (e - foot) * 0.64);
  pipe(x, w * 0.44, 0.96, e + 0.1);
  // 倒階的六角柱頭，正面一隻閉合的眼。
  const cap = (a: number, b: number, y: number): V3[] => [[x - w * a, y, 0], [x - w * a * 0.86, y, d * b], [x + w * a * 0.86, y, d * b], [x + w * a, y, 0]];
  loft(m, 'stone', [cap(0.5, 0.3, e), cap(0.95, 0.72, e + 0.55), cap(0.95, 0.72, e + 1.1), cap(1.35, 0.95, e + 1.45), cap(1.35, 0.95, y1)], { open: true, solid: false, crease: 26 });
  closedEye(m, { ...IDENTITY, o: [x, e + 0.86, d * 0.72] }, w * 1.35, d * 0.24, 'stone', 5);
}

/** 低垂的弧：兩柱之間掛著的石帶（像蓋住遺體的布緣），上面一條晶紋。 */
function swag(m: RuinMesh, x0: number, x1: number, y: number, sag: number, h: number, d: number, row: number, n: number): void {
  const line = (dy: number, z: number, k = 1): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => {
    const t = i / n;
    return [lerp(x0, x1, t), y + dy - sag * k * 4 * t * (1 - t), z];
  });
  loft(m, 'stone', [line(-h * 0.5, 0, 1.06), line(-h * 0.42, d, 1.04), line(-h * 0.2, d * 0.7), line(h * 0.3, d * 0.5, 0.92), line(h * 0.5, 0, 0.9)], { open: true, solid: false, crease: 34 });
  if (row < 0) return;
  bandPanel(m, { ...IDENTITY, o: [(x0 + x1) / 2, y + h * 1.35, 0.05] }, Math.floor((x1 - x0) / (h * 1.1)) * h * 1.1, h * 1.1, row);
}

// ── 立面一格 ────────────────────────────────────────────

export type TombBayParams = {
  /** coffin 冰棺龕（發光的冰裡一個人影）／frozen 整片冰封／relief 抬棺浮雕／names 名碑／pipes 音管／portal 大門上方的霜紋龕／plain 只有束柱。 */
  style: string;
  width: number;
  height: number;
  base: number;
  foot: number;
  shafts: string;
  depth: number;
  low: number;
  ruin: number;
};

function buildBay(m: RuinMesh, p: TombBayParams, c: RuinContext): void {
  const { rng } = c;
  const W = p.width;
  const H = p.height;
  const d = p.depth;
  const w = clamp(W * 0.075, 0.45, 0.74);
  const fr = H - 2.6;
  if (p.shafts !== 'none') for (const s of [-1, 1]) if (p.shafts === 'both' || (p.shafts === 'left') === s < 0) pipeShaft(m, (s * W) / 2, w, d, p.low, p.foot, H - 0.5, c.seed + s);
  const x0 = -W / 2 + w * 0.9;
  const x1 = W / 2 - w * 0.9;
  const segs = c.detail === 0 ? 3 : 9;
  const hang = clamp(W * 0.11, 0.5, 1.3);
  swag(m, x0, x1, fr + 0.4, hang, 0.62, d * 0.75, c.seed % 6, segs);
  snowLip(m, x0 + 0.2, x1 - 0.2, H - 0.45, d * 0.8, 0.34);
  if (p.style === 'plain') {
    if (H - p.base > 16) swag(m, x0, x1, clamp(H * 0.5, p.base + 5, H - 8), hang * 0.8, 0.5, d * 0.6, -1, segs);
    return;
  }
  const portal = p.style === 'portal';
  const f = d / 0.35;
  // 窄而高的六角龕：可跑牆面（9–11 m）以上才開始，那裡以下只有淺淺的束柱。
  const span = Math.min(W - w * 2 - 1.9, portal ? 6.8 : 5.6);
  const rise = span * 0.42;
  const spring = fr - hang - 1.5 - rise;
  const mid = clamp(H * 0.36, 8.6, 12);
  const sill = portal ? Math.min(spring - 0.5, p.base + 0.5) : Math.max(p.base + 1.4, Math.min(mid + 0.6, spring - 2.4));
  // 遠高於視線的窗框只保留外緣、最前端與內緣。
  hexMould(m, 'stone', span, sill, spring, rise, c.density < 1 ?
    [[0.85, 0], [0.62, 0.34 * f], [-0.14, 0.3 * f], [-0.24, 0.03]] :
    [[0.85, 0], [0.82, 0.22 * f], [0.62, 0.34 * f], [0.4, 0.34 * f], [0.34, 0.2 * f], [0.12, 0.2 * f], [0.02, 0.3 * f], [-0.14, 0.3 * f], [-0.24, 0.03]]);
  const inner = hexOutline(span, sill, spring, rise, -0.22);
  const top = spring + rise;
  if (!portal) {
    boxOf(m, 'stone', [-span / 2 - 1.05, sill - 0.5, 0], [span / 2 + 1.05, sill, 0.34 * f], { bevel: 0.06, skip: ['-z'] });
    if (sill - 0.5 > p.base + 1.4) fringe(m, [-span / 2 - 0.9, sill - 0.48, 0.2 * f], [span / 2 + 0.9, sill - 0.48, 0.2 * f], c.detail === 0 ? 5 : 11, clamp((sill - p.base) * 0.3, 0.6, 2.4), rng);
  }
  if (portal) {
    const r = Math.max(span, top - sill) / 2;
    flat(m, 'motif', inner, 0.03, (q) => [4 + (q[0] / r) * 3.92, 4 + ((q[1] - (sill + top) / 2) / r) * 3.92]);
    hexMould(m, 'brass', span, sill, spring, rise, [[0.35, 0.2 * f], [0.34, 0.26 * f], [0.2, 0.26 * f], [0.19, 0.2 * f]]);
    return;
  }
  if (p.style === 'relief') {
    flat(m, 'procession', inner, 0.03, (q) => [q[0] * 0.52, (q[1] - sill) * 0.52]);
    return;
  }
  if (p.style === 'names') {
    // 一排一排的名字：每一格都是一個人。
    flat(m, 'inlay', inner, 0.015);
    const h = 0.62;
    const n = Math.floor((spring - sill - 0.5) / (h * 1.28));
    const cols = Math.max(1, Math.floor((span - 0.7) / h));
    for (let i = 0; i < n; i++) bandPanel(m, { ...IDENTITY, o: [0, sill + 0.55 + h * 1.28 * i, 0.05] }, cols * h, h, (c.seed + i) % 6);
    closedEye(m, { ...IDENTITY, o: [0, spring + rise * 0.42, 0.02] }, span * 0.5, 0.22 * f);
    return;
  }
  if (p.style === 'pipes') {
    flat(m, 'shade', inner, 0.012);
    const n = Math.max(3, Math.round(span / 0.95));
    const pw = (span - 0.5) / n;
    for (let i = 0; i < n; i++) {
      const u = Math.abs((i + 0.5) / n - 0.5) * 2;
      const y = lerp(spring + rise * 0.5, sill + (spring - sill) * 0.55, u) + rng.range(-0.3, 0.3);
      const x = -span / 2 + 0.25 + pw * (i + 0.5);
      loft(m, 'stone', [halfPipe(x, pw * 0.12, 0.05, sill), halfPipe(x, pw * 0.46, 0.26 * f, sill + 0.9), halfPipe(x, pw * 0.46, 0.26 * f, y - 0.1), halfPipe(x, pw * 0.36, 0.2 * f, y)], { open: true, solid: false, crease: 55 });
      plainBox(m, 'shade', [x - pw * 0.24, sill + 1.25, 0.2 * f], [x + pw * 0.24, sill + 1.5, 0.265 * f], IDENTITY, ['-z']);
    }
    return;
  }
  if (p.style === 'frozen') {
    // 冰從龕裡漲出來，漫過窗台往下掛。
    flat(m, 'ice', inner, 0.04);
    icePatch(m, -span / 2 - 0.5, span / 2 + 0.5, sill - 0.2, lerp(sill, top, 0.62), 0.32 * f, rng, c.detail === 0 ? 6 : 10);
    return;
  }
  // coffin：發光的冰裡站著一個人。
  flat(m, 'molten', inner, 0.02);
  const h = Math.min(top - sill - 0.9, span * 1.75);
  const s = h;
  entombed(m, (x, y) => [x * s, sill + 0.1 + y * h, 0.035]);
  // 龕口結的冰：下緣厚、往上變薄，人影的腳像埋在裡面。
  icePatch(m, -span / 2 + 0.05, span / 2 - 0.05, sill - 0.05, sill + (top - sill) * 0.22, 0.3 * f, rng, c.detail === 0 ? 5 : 8);
}

/** 貼牆的冰：上緣是不規則的尖峰，表面有直向的稜。 */
export function icePatch(m: RuinMesh, x0: number, x1: number, y0: number, y1: number, d: number, rng: Rng, n: number, slot: RuinSlot = 'ice'): void {
  const cols: { x: number; h: number; z: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const e = Math.sin(Math.PI * clamp(t, 0.04, 0.96)) ** 0.5;
    cols.push({ x: lerp(x0, x1, t) + (i > 0 && i < n ? rng.range(-0.2, 0.2) * ((x1 - x0) / n) : 0), h: (y1 - y0) * (i % 2 ? rng.range(0.7, 1) : rng.range(0.35, 0.7)) * lerp(0.6, 1, e), z: d * (i % 2 ? 1 : 0.45) * lerp(0.4, 1, e) });
  }
  m.group(slot, () => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [cols[i]!, cols[i + 1]!];
      const lo = (q: typeof a): V3 => [q.x, y0, q.z];
      const mi = (q: typeof a): V3 => [q.x, y0 + q.h * 0.55, q.z * 0.75];
      const hi = (q: typeof a): V3 => [q.x, y0 + q.h, 0.01];
      m.quad(lo(a), lo(b), mi(b), mi(a));
      m.quad(mi(a), mi(b), hi(b), hi(a));
      m.quad([a.x, y0 - 0.12, 0], [b.x, y0 - 0.12, 0], lo(b), lo(a));
    }
  }, { solid: false, crease: 38 });
}

// ── 牆頂 ────────────────────────────────────────────────

export type TombCrownParams = { /** pipes 音管／stelae 墓碑列／ridge 冰脊。 */ type: string; length: number; height: number; depth: number; ruin: number };

function buildCrown(m: RuinMesh, p: TombCrownParams, c: RuinContext): void {
  const { rng } = c;
  const L = p.length;
  const d = p.depth / 2;
  boxOf(m, 'stone', [-L / 2, 0, -d], [L / 2, 0.55, d], { bevel: 0.05, skip: ['-y'] });
  if (p.type === 'pipes') {
    const n = Math.max(3, Math.round(L / 1.15));
    const r = (L / n) * 0.47;
    const peak = rng.range(0.25, 0.75);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const k = 1 - Math.abs(t - peak) / Math.max(peak, 1 - peak);
      const broken = rng.float() < p.ruin * 0.35;
      const h = p.height * lerp(0.32, 1, k ** 1.3) * (broken ? rng.range(0.4, 0.75) : 1);
      const x = -L / 2 + L * t;
      const sides = c.detail === 0 ? 5 : 6;
      const ring = (q: number, y: number, tilt = 0): V3[] => circle(sides, q, IDENTITY, 0.5, 0).map(([a, , b]): V3 => [x + a, y + a * tilt, clamp(b, -d - 0.02, d + 0.02)]);
      const cut = broken ? rng.range(-0.9, 0.9) : 0;
      if (c.detail === 0) {
        loft(m, 'stone', [ring(r, 0.5), ring(r, h, cut)], { crease: 40, capA: false });
        continue;
      }
      loft(m, 'stone', [ring(r, 0.5), ring(r, h - (broken ? 0 : 0.35), cut), ...(broken ? [] : [ring(r * 1.14, h - 0.2), ring(r * 1.14, h)])], { crease: 40, capA: false, capB: broken });
      if (broken) continue;
      loft(m, 'snow', [ring(r * 1.12, h - 0.02), ring(r * 0.8, h + 0.24), ring(r * 0.1, h + 0.36)], { crease: 90, capA: false });
      if (c.detail > 0 && h > 3) plainBox(m, 'shade', [x - r * 0.4, Math.min(h * 0.4, 2.4), d - 0.04], [x + r * 0.4, Math.min(h * 0.4, 2.4) + 0.4, r + 0.03], IDENTITY, ['-z']);
    }
  } else if (p.type === 'stelae') {
    const n = Math.max(2, Math.round(L / 2.7));
    const pw = L / n;
    for (let i = 0; i < n; i++) {
      if (rng.float() < p.ruin * 0.22) continue;
      const h = p.height * rng.range(0.62, 1);
      const g = frame([-L / 2 + pw * (i + 0.5), 0.5, 0], 0, rng.range(-2, 2), rng.range(-1, 1) * p.ruin * 7);
      const hw = pw * 0.36;
      const out = (e: number): V2[] => hexOutline(hw * 2, 0, h * 0.8, h * 0.2, e);
      const q = d * 0.55;
      loft(m, 'stone', ([[-0.06, -q], [0, -q + 0.06], [0, q - 0.06], [-0.06, q]] as const).map(([e, z]) => out(e).map(([x, y]) => toFrame(g, x, y, z))), { crease: 24 });
      for (const s of [-1, 1]) {
        const face: Frame = s > 0 ? { ...g, o: toFrame(g, 0, 0, q + 0.02) } : { o: toFrame(g, 0, 0, -q - 0.02), x: [-g.x[0], -g.x[1], -g.x[2]], y: g.y, z: [-g.z[0], -g.z[1], -g.z[2]] };
        const bh = hw * 1.25;
        bandPanel(m, { ...face, o: toFrame(face, 0, h * 0.62, 0) }, bh, bh, (c.seed + i) % 6);
      }
      const tip = hexOutline(hw * 2, 0, h * 0.8, h * 0.2, 0.04);
      loft(m, 'snow', [tip.slice(1, 5).map(([x, y]) => toFrame(g, x, y, -q)), tip.slice(1, 5).map(([x, y]) => toFrame(g, x * 0.9, y + 0.22, 0)), tip.slice(1, 5).map(([x, y]) => toFrame(g, x, y, q))], { open: true, solid: false, crease: 90 });
    }
  } else {
    // 冰脊：牆頂被冰封住，往上長成一排尖峰。
    const n = Math.max(4, Math.round(L / 1.5));
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + (L * (i + rng.range(0.25, 0.75))) / n;
      const h = p.height * rng.range(0.35, 1);
      const r = clamp(h * 0.17, 0.3, 0.95);
      const [lx, lz] = [rng.range(-0.25, 0.25), rng.range(-0.12, 0.12)];
      loft(m, 'ice', ([[1, 0.3], [0.86, 0.45], [0.55, 0.8], [0.04, 1]] as const).map(([k, y]) => circle(5, r * k, IDENTITY, i * 0.3, 0).map(([a, , b]): V3 => [x + a + lx * h * y, h * y, clamp(b, -d, d) + lz * h * y])), { crease: 30, capA: false });
    }
  }
  snowLip(m, -L / 2 + 0.1, L / 2 - 0.1, 0.5, d + 0.05, 0.5);
}

// ── 塔頂的階梯墓 ────────────────────────────────────────

export type TombCapParams = { size: number; height: number; open: number; ruin: number };

/** 四層往上收的墓塔：每一層外傾的斜面、四面六角龕，頂端是合起來的尖。 */
function buildCap(m: RuinMesh, p: TombCapParams, c: RuinContext): void {
  const s = p.size / 2;
  const H = p.height;
  const tiers = [[1, 0, 0.42], [0.74, 0.5, 0.68], [0.5, 0.75, 0.88]] as const;
  for (const [i, [k, a, b]] of tiers.entries()) {
    const h = s * k;
    rectMoulding(m, 'stone', h, h, [[0, H * a], [0.06, H * a + 0.3], [-0.04, H * a + 0.45], [-h * 0.06, H * b - 0.5], [h * 0.05, H * b - 0.2], [h * 0.05, H * b]], { chamfer: h * 0.28, capA: false, capB: false });
    // 斜頂（超過 20°，不像能站）蓋著雪。
    const nx = (tiers[i + 1]?.[0] ?? 0.12) * s;
    const top = tiers[i + 1] ? H * tiers[i + 1]![1] : H;
    loft(m, i === 2 ? 'stone' : 'snow', [rectRing(h * 1.05, h * 1.05, h * 0.28, H * b), rectRing(nx, nx, nx * 0.28, top)], { crease: 30, capA: false, capB: i === 2 });
    if (c.detail === 0 && i > 0) continue;
    for (let q = 0; q < 4; q++) {
      const g = frame([0, 0, 0], q * 90);
      const span = h * (i === 0 ? 0.8 : 0.7);
      const y0 = H * a + 0.7;
      const spring = Math.max(y0 + 0.4, H * b - 1 - span * 0.42);
      if (spring + span * 0.42 > H * b - 0.3) continue;
      const f: Frame = { ...g, o: toFrame(g, 0, 0, h * 0.985) };
      hexMould(m, 'stone', span, y0, spring, span * 0.42, [[0.24, 0], [0.22, 0.14], [0.06, 0.14], [-0.02, 0.02]], f);
      flat(m, i === 0 ? 'molten' : 'shade', hexOutline(span, y0, spring, span * 0.42, 0), 0.03, undefined, f);
    }
  }
  m.solid([-s, 0, -s], [s, H * 0.45, s]);
}

// ── 方柱外衣 ────────────────────────────────────────────

export type TombPierParams = { width: number; height: number; cap: number; flare: number; style: string; skin: number };

/** 四角音管、六角柱礎、閉眼柱頭；四個平面留白給跑牆。frozen：柱腳到 3 m 結冰（角上才有，平面仍可跑）。 */
function buildPier(m: RuinMesh, p: TombPierParams, c: RuinContext): void {
  const h = p.width / 2;
  const H = p.height;
  const q = p.skin / 0.17;
  const r = clamp(p.width * 0.1, 0.1, 0.16) * q;
  rectMoulding(m, 'stone', h, h, [[0.17 * q, 0], [0.17 * q, 0.7], [0.04, 0.95]], { chamfer: p.width * 0.18, capA: false, capB: false });
  const sides = c.detail === 0 ? 4 : 6;
  for (const [i, [x, z]] of ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).entries()) {
    const top = H - 1.1 - (p.style === 'plain' ? 0 : (i % 3) * H * 0.07);
    const g: Frame = { ...IDENTITY, o: [x * h, 0, z * h] };
    lathe(m, 'stone', [[r, 0.7], [r, top - 0.3], [r * 0.5, top]], sides, { frame: g, capA: false, capB: true, crease: 65 });
    if (p.style === 'frozen') lathe(m, 'ice', [[r + 0.13 * q, 0.02], [r + 0.1 * q, 0.9], [r + 0.03, 2.2 + i * 0.35]], 6, { frame: g, capA: false, capB: false, crease: 30, phase: i * 0.4 });
  }
  const bh = clamp(p.width * 0.36, 0.36, 0.8);
  for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    for (const x of [-0.3, 0, 0.3]) plainBox(m, 'inlay', [x * p.width - 0.025, 1.1, h], [x * p.width + 0.025, H - 1.7, h + 0.012], f, ['-z', '-y', '+y', '-x', '+x']);
    closedEye(m, { o: toFrame(f, 0, H - 1.15, h + 0.01), x: f.x, y: f.y, z: f.z }, Math.min(p.width * 0.72, 1.6), 0.14, p.style === 'live' ? 'molten' : 'stone', c.detail === 0 ? 4 : 7);
  }
  const e = p.flare;
  rectMoulding(m, 'stone', h, h, [[0.02, H - 0.62], [0.13, H - 0.4], [0.13, H - 0.25], [e, H]], { chamfer: p.width * 0.16, capA: false, capB: false });
  if (p.cap > 0) {
    boxOf(m, 'stone', [-h - e - 0.06, H, -h - e - 0.06], [h + e + 0.06, H + p.cap, h + e + 0.06], { bevel: 0.1 });
    if (c.detail > 0) for (let k = 0; k < 4; k++) {
      const f = frame([0, 0, 0], k * 90);
      const at = h + e + 0.02;
      fringe(m, toFrame(f, -h * 0.9, H + 0.02, at), toFrame(f, h * 0.9, H + 0.02, at), 4, Math.min(0.55, 0.3 + bh * 0.3), c.rng);
    }
  }
  m.solid([-h, 0, -h], [h, H, h]);
}

// ── 圓柱 ────────────────────────────────────────────────

export type OrganPostParams = { height: number; dia: number; /** plain 素／lit 管縫裡有光／guard 柱身封著一名守衛（正面 +z）。 */ style: string };

function buildPost(m: RuinMesh, p: OrganPostParams, c: RuinContext): void {
  const R = p.dia / 2;
  const H = p.height;
  const n = 7;
  const guard = p.style === 'guard';
  const y0 = guard ? Math.min(4.6, H * 0.5) : 0.8;
  lathe(m, 'stone', [[R * 1.32, 0], [R * 1.32, 0.45], [R * 1.12, 0.75], [R * 1.12, 0.95], [R * 0.86, 0.95 + Math.max(0.1, R * 0.13)]], 6, { capA: false, capB: false, crease: 26 });
  lathe(m, p.style === 'lit' ? 'molten' : 'stone', [[R * 0.78, 0.9], [R * 0.78, H - 0.9]], 8, { capA: false, capB: false, crease: 60 });
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU;
    const top = H - 0.75 - (i % 3) * Math.min(0.7, H * 0.06);
    const g: Frame = { ...IDENTITY, o: [Math.cos(a) * R * 0.76, 0, Math.sin(a) * R * 0.76] };
    const r = R * (p.style === 'lit' ? 0.24 : 0.33);
    lathe(m, 'stone', [[r, y0], [r, top - 0.2], [r * 0.45, top]], c.detail === 0 ? 4 : 6, { frame: g, capA: guard, capB: true, crease: 65 });
  }
  lathe(m, 'stone', [[R * 0.8, H - 1], [R * 1.12, H - 0.62], [R * 1.12, H - 0.36], [R * 1.42, H - 0.14], [R * 1.42, H]], 6, { capA: false, crease: 26 });
  if (guard) {
    const h = y0 - 0.95;
    lathe(m, 'molten', [[R * 0.9, 0.9], [R * 1.02, 1.3], [R * 1.02, y0 - 0.5], [R * 0.9, y0 + 0.15]], 10, { capA: false, capB: false, crease: 60 });
    const s = h * 0.98;
    const k = Math.min(1, (R * 0.92) / (0.2 * s));
    robed(m, { at: (x, y, z) => {
      const xx = x * s * k;
      return [xx, 1 + y * s, Math.sqrt(Math.max(0, (R * 1.04) ** 2 - xx * xx)) + Math.max(0, z) * 0.25];
    }, slot: 'slag', sides: 12, void: false });
    lathe(m, 'stone', [[R * 0.98, y0 - 0.1], [R * 1.16, y0 + 0.1], [R * 1.16, y0 + 0.4], [R * 0.98, y0 + 0.55]], 6, { capA: false, capB: false, crease: 26 });
  } else if (c.detail > 0 && H > 3) lathe(m, 'ice', [[R * 1.2, 0.05], [R * 1.14, 0.9], [R * 1.02, 1.7], [R * 0.7, 2.3]], 7, { capA: false, capB: false, crease: 30, phase: c.rng.float() });
  m.solid([-R, 0, -R], [R, H, R]);
}

// ── 平台的棺列 ──────────────────────────────────────────

export type TombDadoParams = { length: number; height: number; panels: number; ruin: number };

/** 平台側面：一格一格的棺頭（六角板、閉合的眼），頂緣的雪與冰柱。 */
function buildDado(m: RuinMesh, p: TombDadoParams, c: RuinContext): void {
  const L = p.length;
  const H = p.height;
  const band = Math.min(0.6, H * 0.45);
  const face = [[0, 0.02], [0.08, 0.2], [0.12, 0.24], [0.18, 0.24], [band - 0.08, 0.17], [band, 0.02]];
  loft(m, 'stone', face.reverse().map(([y, z]) => [[-L / 2, H - y!, z!], [L / 2, H - y!, z!]] as V3[]), { open: true, solid: false, crease: 30 });
  if (c.detail > 0) fringe(m, [-L / 2 + 0.2, H - band + 0.05, 0.12], [L / 2 - 0.2, H - band + 0.05, 0.12], clamp(Math.round(L * 0.9), 2, 16), Math.min(1.3, H * 0.35 + 0.15), c.rng);
  if (H < 1.7) return;
  loft(m, 'stone', [[[-L / 2, 0, 0.26], [L / 2, 0, 0.26]], [[-L / 2, 0.45, 0.26], [L / 2, 0.45, 0.26]], [[-L / 2, 0.6, 0.02], [L / 2, 0.6, 0.02]]] as V3[][], { open: true, solid: false, crease: 30 });
  const n = Math.max(1, Math.round(L / clamp((H - 1.1) * 0.62, 1.5, 3)));
  const pw = L / n;
  const y0 = 0.72;
  const y1 = H - band - 0.12;
  if (y1 - y0 < 0.7) return;
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + pw * (i + 0.5);
    const span = pw * 0.7;
    const rise = Math.min(span * 0.4, (y1 - y0) * 0.3);
    const f: Frame = { ...IDENTITY, o: [x, 0, 0] };
    const spring = y1 - rise;
    loft(m, 'stone', ([[0.12, 0.01], [0.06, 0.18], [-0.1, 0.2], [-0.16, 0.12]] as const).map(([e, z]) => hexOutline(span, y0, spring, rise, e).map(([a, b]) => toFrame(f, a, b, z))), { open: true, solid: false, crease: 26 });
    flat(m, (i + c.seed) % 4 === 1 ? 'ice' : 'stone', hexOutline(span, y0, spring, rise, -0.15), 0.12, undefined, f);
    if (y1 - y0 > 1.6 && c.detail > 0) glyphRelief(m, 'stone', { ...f, o: [x, (y0 + y1) / 2, 0.12] }, c.warden, c.seed + i, Math.min(span * 0.62, 1.2), 0.07, c.mirror, 6);
  }
}

// ── 掩體 ────────────────────────────────────────────────

export type CoffinParams = { width: number; depth: number; height: number; /** effigy 蓋上躺著人／plain 素面／open 沒有蓋（裡面是冰）。 */ style: string };

/** 石棺：外形剛好蓋住掩體的方盒，頂面略高一點。長邊 = width 與 depth 較長的那一邊。 */
function buildCoffin(m: RuinMesh, p: CoffinParams, c: RuinContext): void {
  const long = p.width >= p.depth;
  const L = Math.max(p.width, p.depth) / 2;
  const B = Math.min(p.width, p.depth) / 2;
  const H = p.height;
  const g: Frame = long ? IDENTITY : frame([0, 0, 0], 90);
  const ring = (e: number, y: number): V3[] => rectRing(L + e, B + e, Math.min(0.3, B * 0.4), y, g);
  const lid = H - Math.min(0.34, H * 0.25);
  loft(m, 'stone', [ring(0.09, 0), ring(0.09, 0.16), ring(0.02, 0.26), ring(0, lid - 0.1), ring(0.08, lid - 0.04), ring(0.09, lid + 0.1), ring(0.04, H - 0.05), ring(-0.06, H)], { capA: false, capB: p.style !== 'open', crease: 32 });
  if (p.style === 'open') loft(m, 'molten', [ring(-0.05, H - 0.4), ring(-0.05, H - 0.03)]);
  for (const s of [-1, 1]) {
    const f: Frame = { o: toFrame(g, 0, (lid + 0.2) / 2, s * (B - 0.005)), x: s > 0 ? g.x : [-g.x[0], -g.x[1], -g.x[2]], y: g.y, z: s > 0 ? g.z : [-g.z[0], -g.z[1], -g.z[2]] };
    const h = Math.min(0.62, lid * 0.5);
    const n = Math.max(1, Math.floor((L * 2 - 1) / h));
    if (L > 0.8) bandPanel(m, f, n * h, h, (c.seed + s + 6) % 6);
    const e: Frame = { o: toFrame(g, s * (L - 0.005), (lid + 0.2) / 2, 0), x: s > 0 ? [-g.z[0], -g.z[1], -g.z[2]] : g.z, y: g.y, z: s > 0 ? g.x : [-g.x[0], -g.x[1], -g.x[2]] };
    if (B > 0.35) closedEye(m, e, Math.min(B * 1.2, 1.2), 0.1, 'stone', c.detail === 0 ? 4 : 6);
  }
  if (p.style === 'effigy' && L > 0.85 && c.detail > 0) {
    // 蓋上的淺浮雕人像：頭朝 −x。
    const s = L * 1.8;
    const k = Math.min(1, (B * 0.85) / (0.2 * s));
    robed(m, { at: (x, y, z) => toFrame(g, (y - 0.5) * s, H - 0.03 + Math.max(0, 0.15 - Math.abs(x * s * k) * 0.44) + Math.max(0, z) * Math.min(1.1, 0.09 / 0.17 / s) * s, x * s * k), sides: c.detail === 0 ? 8 : 12, void: false, bow: 0 });
  } else if (p.style !== 'open') loft(m, 'snow', [ring(-0.08, H - 0.01), ring(-B * 0.36, H + 0.06 + B * 0.1), ring(-B * 0.95, H + 0.06 + B * 0.33)], { capA: false, crease: 90 });
  if (c.detail > 0) for (const s of [-1, 1]) fringe(m, toFrame(g, -L * 0.85, lid, s * (B + 0.05)), toFrame(g, L * 0.85, lid, s * (B + 0.05)), Math.max(3, Math.round(L * 3)), 0.34, c.rng);
  m.solid([-p.width / 2, 0, -p.depth / 2], [p.width / 2, H, p.depth / 2]);
}

export type NameRackParams = { width: number; depth: number; height: number; /** stele 刻滿名字的石碑／server 碑裡嵌著伺服器。 */ style: string };

/** 高掩體：名碑與機櫃是同一件東西——石框裡一排排名字，後來的人把伺服器嵌了進去。 */
function buildRack(m: RuinMesh, p: NameRackParams, c: RuinContext): void {
  const { rng } = c;
  const [hx, hz, H] = [p.width / 2, p.depth / 2, p.height];
  const b = Math.min(hx, hz, 0.9);
  rectMoulding(m, 'stone', hx, hz, [[0.12, 0], [0.12, 0.28], [0.02, 0.4], [0, H - 0.42], [0.1, H - 0.3], [0.1, H - 0.05]], { chamfer: 0.1, capA: false, capB: false });
  loft(m, 'snow', [rectRing(hx + 0.1, hz + 0.1, 0.1, H - 0.06), rectRing(hx - b * 0.4, hz - b * 0.4, 0.1, H + 0.13), rectRing(hx - b * 0.95, hz - b * 0.95, 0.01, H + 0.13 + b * 0.24)], { crease: 80, capA: false });
  for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    const [half, dist] = k % 2 === 0 ? [hx, hz] : [hz, hx];
    if (half < 0.45) continue;
    const at = (x: number, y: number, z: number): Frame => ({ o: toFrame(f, x, y, dist + z), x: f.x, y: f.y, z: f.z });
    const n = Math.max(1, Math.round((half * 2) / 1.7));
    const pw = (half * 2 - 0.3) / n;
    for (let i = 0; i < n; i++) {
      const x = -half + 0.15 + pw * (i + 0.5);
      const server = p.style === 'server' && (i + k) % 2 === 0;
      const [y0, y1] = [0.52, H - 0.55];
      if (server) {
        const g = at(x, 0, 0);
        plainBox(m, 'shade', [-pw * 0.42, y0, 0], [pw * 0.42, y1, 0.02], g, ['-z']);
        const rows = Math.max(3, Math.round((y1 - y0) / 0.36));
        const rh = (y1 - y0) / rows;
        for (let j = 0; j < rows; j++) {
          if (rng.float() < 0.16) continue;
          plainBox(m, 'plate', [-pw * 0.4, y0 + rh * j + 0.03, 0], [pw * 0.4, y0 + rh * (j + 1) - 0.03, 0.07 + (j % 3 === 1 ? 0.05 : 0)], g, ['-z']);
          if (rng.float() < 0.3) plainBox(m, 'lamp', [pw * 0.24, y0 + rh * (j + 0.5) - 0.025, 0.07], [pw * 0.32, y0 + rh * (j + 0.5) + 0.025, 0.135], g, ['-z']);
        }
      } else {
        const h = clamp(pw / Math.max(2, Math.round(pw / 0.42)), 0.3, 0.6);
        const rows = Math.floor((y1 - y0) / (h * 1.12));
        const cols = Math.max(1, Math.floor((pw - 0.2) / h));
        for (let j = 0; j < rows; j++) bandPanel(m, at(x, y1 - h * (0.5 + j * 1.12), 0.025), cols * h, h, (c.seed + i + j) % 6);
      }
      if (i > 0) plainBox(m, 'stone', [x - pw / 2 - 0.08, 0.4, 0], [x - pw / 2 + 0.08, H - 0.4, 0.13], at(0, 0, 0), ['-z', '-y', '+y']);
    }
    if (c.detail > 0) fringe(m, toFrame(f, -half * 0.92, H - 0.36, dist + 0.09), toFrame(f, half * 0.92, H - 0.36, dist + 0.09), Math.max(3, Math.round(half * 3)), 0.5, rng);
  }
  m.solid([-hx, 0, -hz], [hx, H, hz]);
}

const L2 = (a: number, b: number) => (_p: unknown, d: number): number => (d === 2 ? b : a);

export const TOMB = [
  defineRuin<TombBayParams>({
    kind: 'tombBay', label: '陵寢立面', group: 'wall', limit: L2(1100, 1600),
    defaults: { style: 'coffin', width: 10, height: 28.4, base: 0, foot: 0, shafts: 'both', depth: 0.34, low: 0.34, ruin: 0.5 },
    options: { style: ['coffin', 'frozen', 'relief', 'names', 'pipes', 'portal', 'plain'], shafts: ['both', 'left', 'right', 'none'] },
    ranges: { width: [5, 14, 0.5], height: [10, 36, 0.5], base: [0, 16, 0.5], foot: [0, 16, 0.5], depth: [0.05, 0.35, 0.01], low: [0.05, 0.35, 0.01], ruin: [0, 1, 0.05] },
    variants: [{ label: '冰棺龕', params: {} }, { label: '冰封', params: { style: 'frozen' } }, { label: '抬棺浮雕', params: { style: 'relief' } }, { label: '名碑', params: { style: 'names' } }, { label: '音管', params: { style: 'pipes' } }, { label: '門楣', params: { style: 'portal', base: 11 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 1.2, 0, -0.05], max: [p.width / 2 + 1.2, p.height + 0.1, 0.4] }),
    build: buildBay,
  }),
  defineRuin<TombCrownParams>({
    kind: 'tombCrown', label: '陵寢牆頂', group: 'crown', limit: L2(1500, 2200),
    defaults: { type: 'pipes', length: 14, height: 7, depth: 1, ruin: 0.4 },
    options: { type: ['pipes', 'stelae', 'ridge'] },
    ranges: { length: [2, 40, 0.5], height: [1, 14, 0.5], depth: [0.6, 2, 0.1], ruin: [0, 1, 0.05] },
    variants: [{ label: '音管', params: {} }, { label: '墓碑列', params: { type: 'stelae', height: 5 } }, { label: '冰脊', params: { type: 'ridge', height: 4 } }],
    bounds: (p) => ({ min: [-p.length / 2 - 1.2, -0.1, -p.depth / 2 - 1.4], max: [p.length / 2 + 1.2, p.height * 1.12 + 1.2, p.depth / 2 + 1.4] }),
    build: buildCrown,
  }),
  defineRuin<TombCapParams>({
    kind: 'tombCap', label: '階梯墓塔頂', group: 'crown', limit: L2(1300, 1500),
    defaults: { size: 6.5, height: 14, open: 6, ruin: 0.3 },
    ranges: { size: [3, 14, 0.5], height: [3, 30, 0.5], open: [2, 12, 0.5], ruin: [0, 1, 0.05] },
    variants: [{ label: '階梯墓塔頂', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.56, -0.05, -p.size * 0.56], max: [p.size * 0.56, p.height + 0.1, p.size * 0.56] }),
    build: buildCap,
  }),
  defineRuin<TombPierParams>({
    kind: 'tombPier', label: '音管方柱', group: 'column', limit: L2(1100, 1400),
    defaults: { width: 2, height: 14, cap: 0.8, flare: 0.2, style: 'cluster', skin: 0.17 },
    options: { style: ['cluster', 'plain', 'live', 'frozen'] },
    ranges: { width: [0.8, 5, 0.1], height: [4, 30, 0.5], cap: [0, 1.5, 0.1], flare: [0.1, 0.4, 0.05], skin: [0.05, 0.17, 0.01] },
    variants: [{ label: '音管方柱', params: {} }, { label: '柱腳結冰', params: { style: 'frozen' } }],
    bounds: (p) => ({ min: [-p.width / 2 - p.flare - 0.3, -0.05, -p.width / 2 - p.flare - 0.3], max: [p.width / 2 + p.flare + 0.3, p.height + p.cap + 0.1, p.width / 2 + p.flare + 0.3] }),
    build: buildPier,
  }),
  defineRuin<OrganPostParams>({
    kind: 'organPost', label: '音管圓柱', group: 'column', limit: L2(900, 1100),
    defaults: { height: 10, dia: 1.4, style: 'plain' },
    options: { style: ['plain', 'lit', 'guard'] },
    ranges: { height: [2.4, 36, 0.5], dia: [0.5, 6, 0.1] },
    variants: [{ label: '素', params: {} }, { label: '管縫有光', params: { style: 'lit' } }, { label: '封著守衛', params: { style: 'guard', dia: 1.8 } }],
    bounds: (p) => ({ min: [-p.dia * 0.8, -0.05, -p.dia * 0.8], max: [p.dia * 0.8, p.height + 0.1, p.dia * 0.8] }),
    build: buildPost,
  }),
  defineRuin<TombDadoParams>({
    kind: 'tombDado', label: '平台的棺列', group: 'wall', limit: L2(2400, 2800),
    defaults: { length: 14, height: 5, panels: 4, ruin: 0.3 },
    ranges: { length: [1.4, 40, 0.5], height: [0.6, 16, 0.2], panels: [1, 10, 1], ruin: [0, 1, 0.05] },
    variants: [{ label: '平台的棺列', params: {} }, { label: '樓板側緣', params: { height: 0.6, length: 8 } }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.3, -Math.min(1.4, p.height * 0.35 + 0.2), -0.05], max: [p.length / 2 + 0.3, p.height + 0.1, 0.36] }),
    build: buildDado,
  }),
  defineRuin<CoffinParams>({
    kind: 'coffin', label: '石棺掩體', group: 'wall', limit: L2(700, 800),
    defaults: { width: 3, depth: 1.2, height: 1.2, style: 'effigy' },
    options: { style: ['effigy', 'plain', 'open'] },
    ranges: { width: [0.6, 8, 0.1], depth: [0.6, 8, 0.1], height: [0.6, 2, 0.05] },
    variants: [{ label: '躺著人像', params: {} }, { label: '素面積雪', params: { style: 'plain' } }, { label: '沒有蓋', params: { style: 'open' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.35, -0.05, -p.depth / 2 - 0.35], max: [p.width / 2 + 0.35, p.height + 0.36, p.depth / 2 + 0.35] }),
    build: buildCoffin,
  }),
  defineRuin<NameRackParams>({
    kind: 'nameRack', label: '名碑機櫃', group: 'wall', limit: L2(2600, 3000),
    defaults: { width: 5, depth: 1.4, height: 2.8, style: 'stele' },
    options: { style: ['stele', 'server'] },
    ranges: { width: [0.6, 14, 0.1], depth: [0.4, 6, 0.1], height: [1.8, 6, 0.1] },
    variants: [{ label: '名碑', params: {} }, { label: '嵌著伺服器', params: { style: 'server' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.35, -0.05, -p.depth / 2 - 0.35], max: [p.width / 2 + 0.35, p.height + 0.36, p.depth / 2 + 0.35] }),
    build: buildRack,
  }),
];

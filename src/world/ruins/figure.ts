// 巨像的身體零件（M7-04）：軀幹、手臂、袖子、手、頭、兜帽。座標是「身高 = 1」的單位，輸出時乘上 S 變成公尺。
// 三級細節共用同一份姿態資料，只改截面的點數與層數：0 = 剪影、1 = 遠景（衣褶、手指、裂縫）、2 = 近看。
import { brokenRing, fracture, fractureCap } from '@/world/ruins/fracture';
import { Rng } from '@/core/Rng';
import { TAU, add, block, clamp, cross, dot, frameAlong, len, lerp, loft, mad, mul, norm, sub, toFrame, tube, type Frame, type LoftOptions, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { rebar } from '@/world/ruins/profiles';

export type Detail = 0 | 1 | 2;

/** 一個截面的關鍵格：中心、左右半徑 a、前後半徑 b、方圓（2 = 橢圓、越大越方）、衣褶深度（比例）。 */
export interface Key {
  c: V3;
  a: number;
  b: number;
  e?: number;
  fold?: number;
}

export interface Fold {
  /** 一圈幾道褶。 */
  count: number;
  phase: number;
  /** 下襬在正面與背面往下垂多少（單位；披肩的 V 形）。 */
  dip?: number;
}

/** 可以查詢表面位置的軀體（箍帶、裂縫、鷹架用；單位座標）。t = 0（下）–1（上），angle：0 = 正面、逆時針（往 +x）。 */
export interface Surface {
  at(t: number, angle: number, out?: number): [number, number, number];
}

const catmull = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
  const t2 = t * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t2 * t);
};

/** 關鍵格之間的平滑內插（t 依關鍵格的序號平均分配）。 */
export function sampleKeys(keys: readonly Key[], t: number): Required<Key> {
  const n = keys.length - 1;
  const x = clamp(t, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(x));
  const f = x - i;
  const k = (j: number): Key => keys[clamp(j, 0, n)]!;
  const v = (get: (q: Key) => number): number => catmull(get(k(i - 1)), get(k(i)), get(k(i + 1)), get(k(i + 2)), f);
  return { c: [v((q) => q.c[0]), v((q) => q.c[1]), v((q) => q.c[2])], a: Math.max(1e-4, v((q) => q.a)), b: Math.max(1e-4, v((q) => q.b)), e: v((q) => q.e ?? 2.2), fold: Math.max(0, v((q) => q.fold ?? 0)) };
}

/** 截面的座標系：切線沿路徑，x 軸盡量保持水平朝右（正面是 z）。 */
function keyFrame(keys: readonly Key[], t: number): Frame {
  const h = 0.02;
  const y = norm(sub(sampleKeys(keys, t + h).c, sampleKeys(keys, t - h).c));
  let z = cross([1, 0, 0], y);
  if (len(z) < 1e-3) z = [0, 0, 1];
  z = norm(z);
  return { o: sampleKeys(keys, t).c, x: cross(y, z), y, z };
}

export function bodySurface(keys: readonly Key[], fold: Fold): Surface {
  return {
    at(t, angle, out = 0) {
      const k = sampleKeys(keys, t);
      const f = keyFrame(keys, t);
      const cs = Math.sin(angle);
      const sn = Math.cos(angle);
      const p = 2 / k.e;
      const x = Math.sign(cs) * Math.abs(cs) ** p * k.a;
      const z = Math.sign(sn) * Math.abs(sn) ** p * k.b;
      // 衣褶：圓的褶峰、尖的褶谷，疏密不一。
      const w = angle + 0.22 * Math.sin(angle * 2 + fold.phase) + 0.12 * Math.sin(angle * 5 + fold.phase * 2);
      const r = 1 + k.fold * 1.5 * (Math.abs(Math.sin((w * fold.count) / 2 + fold.phase + 0.35 * Math.sin(t * 4 + fold.phase))) - 0.62);
      const m = Math.hypot(x, z) || 1;
      const q = toFrame(f, x * r + (x / m) * out, 0, z * r + (z / m) * out);
      if (fold.dip) q[1] -= fold.dip * (1 - clamp(t, 0, 1)) ** 2 * (cs === 0 && sn === 0 ? 0 : sn ** 4);
      return q;
    },
  };
}

export interface BodyOptions extends LoftOptions {
  slot?: RuinSlot;
  t0?: number;
  t1?: number;
  /** 上端斷裂（手臂斷口、身體斷面）。 */
  broken?: number;
}

const scaled = (p: V3, S: number): V3 => mul(p, S);

/** 把關鍵格放樣成網格。 */
export function body(m: RuinMesh, S: number, keys: readonly Key[], fold: Fold, sides: number, rows: number, o: BodyOptions = {}): Surface {
  const s = bodySurface(keys, fold);
  const [t0, t1] = [o.t0 ?? 0, o.t1 ?? 1];
  const rings: V3[][] = [];
  for (let j = 0; j <= rows; j++) {
    const t = lerp(t0, t1, j / rows);
    const ring: V3[] = [];
    for (let i = 0; i < sides; i++) ring.push(scaled(s.at(t, (i / sides) * TAU), S));
    rings.push(ring);
  }
  const slot = o.slot ?? 'stone';
  if (o.broken !== undefined) {
    const last = rings[rings.length - 1]!;
    const axis = norm(sub(centroidOf(last), centroidOf(rings[rings.length - 2]!)));
    const r = len(sub(last[0]!, centroidOf(last)));
    const f = fracture(last, o.broken, clamp(r * 0.5, 0.1, 0.6), Math.max(1, r));
    rings[rings.length - 1] = brokenRing(last, axis, f);
    loft(m, slot, rings, { crease: 55, ...o, capB: false });
    fractureCap(m, last, axis, f);
    const rng = new Rng(o.broken);
    const c = centroidOf(last);
    for (let i = 0; i < 4; i++) rebar(m, add(mad(c, axis, -r * 0.4), [rng.range(-0.4, 0.4) * r, rng.range(-0.4, 0.4) * r, rng.range(-0.4, 0.4) * r]), axis, r * rng.range(0.9, 1.7), 0.03 + r * 0.03, [rng.range(-0.6, 0.6), rng.range(-1, 0.2), rng.range(-0.6, 0.6)]);
  } else loft(m, slot, rings, { crease: 55, ...o });
  return s;
}

const centroidOf = (ring: readonly V3[]): V3 => mul(ring.reduce((q, v) => add(q, v), [0, 0, 0] as V3), 1 / ring.length);

/** 貼著身體的箍帶：t 處繞一圈、寬 h（單位），凸出 out。from–to = 角度範圍（省略 = 整圈）。 */
export function hoop(m: RuinMesh, S: number, slot: RuinSlot, s: Surface, t: number, h: number, out: number, sides: number, from = 0, to = TAU): void {
  const full = to - from >= TAU - 1e-6;
  const rings: V3[][] = [];
  for (let i = 0; i <= sides; i++) {
    const a = from + ((to - from) * i) / sides;
    const p = s.at(t, a, -out);
    const q = s.at(t, a, out);
    const up: V3 = norm(sub(s.at(Math.min(1, t + 0.02), a), s.at(Math.max(0, t - 0.02), a)));
    rings.push([mad(p, up, -h / 2), mad(q, up, -h / 2), mad(q, up, h / 2), mad(p, up, h / 2)].map((v) => scaled(v, S)));
  }
  loft(m, slot, rings, { crease: 40, capA: !full, capB: !full });
}

/** 沿表面蜿蜒的裂縫：細帶，略凸出表面。slot 預設深色；神軀的發光裂縫用 bandLive（M7-15）。 */
export function crackOn(m: RuinMesh, S: number, s: Surface, t0: number, t1: number, a0: number, width: number, seed: number, n = 7, slot: RuinSlot = 'shade'): void {
  const rng = new Rng(seed);
  const pts: { t: number; a: number; w: number }[] = [];
  let a = a0;
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    pts.push({ t: lerp(t0, t1, k), a, w: width * Math.sin(Math.PI * clamp(k * 0.9 + 0.08, 0, 1)) * rng.range(0.6, 1.3) });
    a += rng.range(-0.16, 0.16);
  }
  m.group(slot, () => {
    for (let i = 0; i < n; i++) {
      const [p, q] = [pts[i]!, pts[i + 1]!];
      const L = (x: { t: number; a: number; w: number }, k: number): V3 => scaled(s.at(x.t, x.a + k * x.w, 0.0016), S);
      m.quad(L(p, -1), L(p, 1), L(q, 1), L(q, -1));
    }
  }, { solid: false });
}

// ── 手 ──────────────────────────────────────────────────

export interface HandPose {
  /** 手腕與手指方向、掌心朝向（單位座標）。 */
  wrist: V3;
  dir: V3;
  palm: V3;
  /** 手指彎曲（度，每一節）與張開程度。 */
  curl: number;
  spread: number;
  /** 拇指在哪一側（+1 = 掌心朝自己、手指朝上時的右邊）。 */
  thumb: 1 | -1;
}

/** 手：手掌加五指（細節 0 只有一塊握拳）。scale = 手長（單位）。 */
export function hand(m: RuinMesh, S: number, h: HandPose, scale: number, detail: Detail, slot: RuinSlot = 'stone'): void {
  const y = norm(h.dir);
  const z = norm(mad(h.palm, y, -dot(h.palm, y)));
  const f: Frame = { o: h.wrist, x: cross(y, z), y, z };
  const L = scale;
  const at = (x: number, yy: number, zz: number): V3 => scaled(toFrame(f, x * L, yy * L, zz * L), S);
  if (detail === 0) {
    block(m, slot, [0.24, 0.36, 0.12], (x, yy, zz) => at(x, 0.34 + yy, zz), { bevel: 0 });
    return;
  }
  // 手掌：手腕窄、指根寬，掌心略凹。
  const palm: readonly (readonly [number, number, number])[] = detail === 1 ? [[0, 0.17, 0.12], [0.24, 0.24, 0.13], [0.48, 0.25, 0.1]] : [[0, 0.17, 0.12], [0.16, 0.22, 0.13], [0.36, 0.26, 0.12], [0.48, 0.25, 0.1]];
  loft(m, slot, palm.map(([yy, w, d]) => [at(w, yy, -d * 0.35), at(w * 0.55, yy, -d), at(-w * 0.55, yy, -d), at(-w, yy, -d * 0.35), at(-w * 0.9, yy, d * 0.7), at(0, yy, d * 0.45), at(w * 0.9, yy, d * 0.7)]), { crease: 50 });
  const segs = detail === 2 ? 3 : 2;
  const sides = detail === 2 ? 6 : 4;
  const finger = (base: V3, dir: V3, bend: V3, lens: readonly number[], r0: number, curl: number): void => {
    const pts: V3[] = [base];
    let d = norm(dir);
    const axis = norm(cross(d, bend));
    let p = base;
    const total = lens.reduce((a, b) => a + b, 0);
    const parts = segs === 2 ? [total * 0.55, total * 0.45] : lens;
    for (const l of parts) {
      const a = (curl * Math.PI) / 180;
      d = norm(add(mul(d, Math.cos(a)), mul(cross(axis, d), Math.sin(a))));
      p = mad(p, d, l);
      pts.push(p);
    }
    tube(m, slot, pts.map((q) => scaled(toFrame(f, q[0] * L, q[1] * L, q[2] * L), S)), (t) => r0 * L * S * (1 - 0.32 * t), sides, { crease: 60 });
  };
  const xs = [-0.195, -0.065, 0.065, 0.195];
  const lens = [0.46, 0.54, 0.51, 0.4];
  for (let i = 0; i < 4; i++) {
    const k = h.thumb > 0 ? 3 - i : i;
    const x = xs[i]!;
    const l = lens[k]!;
    finger([x, 0.44, -0.01], [x * h.spread, 1, 0], [0, 0, 1], [l * 0.44, l * 0.32, l * 0.24], 0.066, h.curl);
  }
  finger([h.thumb * 0.2, 0.14, 0.03], [h.thumb * 0.85, 0.7, 0.25], [-h.thumb * 0.35, 0.2, 1], [0.2, 0.17, 0.13], 0.078, h.curl * 0.55);
}

// ── 手臂 ────────────────────────────────────────────────

export interface ArmPose {
  shoulder: V3;
  elbow: V3;
  hand: HandPose;
  /** 上臂、手肘、手腕的半徑。 */
  r: readonly [number, number, number];
  /** 袖子：垂下多長（0 = 沒有）。 */
  sleeve: number;
}

export function arm(m: RuinMesh, S: number, p: ArmPose, handSize: number, detail: Detail, seed: number, lost: boolean, slot: RuinSlot = 'stone'): void {
  const w = p.hand.wrist;
  const sides = detail === 0 ? 4 : detail === 1 ? 7 : 12;
  const path = (t: number): V3 => {
    // 二次曲線在手肘處略圓。
    const a = mad(p.shoulder, sub(p.elbow, p.shoulder), Math.min(1, t * 2));
    const b = mad(p.elbow, sub(w, p.elbow), Math.max(0, t * 2 - 1));
    const k = clamp(1 - Math.abs(t - 0.5) * 6, 0, 1) * 0.22;
    const base = t < 0.5 ? a : b;
    const chord = mad(p.shoulder, sub(w, p.shoulder), t);
    return add(mul(base, 1 - k), mul(chord, k));
  };
  const radius = (t: number): number => (t < 0.5 ? lerp(p.r[0], p.r[1], t * 2) : lerp(p.r[1], p.r[2], t * 2 - 1)) * (1 + (t > 0.55 && t < 0.8 ? 0.08 : 0));
  if (lost) {
    // 斷在上臂中段。
    const pts = [path(0), path(0.12), path(0.25)];
    const f = frameAlong(pts[1]!, pts[2]!);
    const ring = (q: V3, r: number): V3[] => Array.from({ length: Math.max(8, sides) }, (_, i) => scaled(add(q, add(mul(f.x, Math.cos((i / Math.max(8, sides)) * TAU) * r), mul(f.z, -Math.sin((i / Math.max(8, sides)) * TAU) * r))), S));
    const rings = pts.map((q, i) => ring(q, radius(i * 0.12) * 1.15));
    const last = rings.pop()!;
    const rr = radius(0.25) * S;
    const fr = fracture(last, seed, clamp(rr * 0.6, 0.1, 0.6), Math.max(1, rr));
    loft(m, slot, [...rings, brokenRing(last, f.y, fr)], { capB: false, crease: 60 });
    fractureCap(m, last, f.y, fr);
    if (detail > 0) for (let i = 0; i < detail * 2; i++) rebar(m, mad(scaled(pts[2]!, S), [Math.cos(i * 1.7), Math.sin(i * 2.3), Math.sin(i * 1.1)], rr * 0.4), f.y, rr * (1 + 0.4 * (i % 3)), 0.03 + rr * 0.04, [Math.cos(i * 2), -0.6, Math.sin(i * 2)]);
    return;
  }
  const n = detail === 0 ? 1 : detail === 1 ? 4 : 7;
  const pts: V3[] = [];
  for (let i = 0; i <= n; i++) pts.push(scaled(path(i / n), S));
  tube(m, slot, pts, (t) => radius(t) * S, sides, { crease: 70 });
  hand(m, S, p.hand, handSize, detail, slot);
  if (p.sleeve > 0) {
    // 寬袖：從上臂到前臂末端，下緣依重力往下垂；袖口開著，看得到手腕。
    const rows = detail === 0 ? 2 : detail === 1 ? 5 : 10;
    const cols = detail === 0 ? 5 : detail === 1 ? 11 : 22;
    const rings: V3[][] = [];
    for (let j = 0; j <= rows; j++) {
      const k = j / rows;
      const t = lerp(0.06, 0.84, k);
      const c = path(t);
      const dir = norm(sub(path(Math.min(1, t + 0.05)), path(Math.max(0, t - 0.05))));
      let down: V3 = norm(mad([0, -1, 0], dir, dir[1]));
      if (len(down) < 0.1) down = [0, 0, -1];
      const side = cross(dir, down);
      const r = radius(t) * lerp(1.22, 1.5, k);
      const drop = p.sleeve * k ** 1.6;
      const ring: V3[] = [];
      for (let i = 0; i < cols; i++) {
        const a = (i / cols) * TAU;
        const dn = Math.cos(a);
        const wob = 1 + (detail > 0 ? 0.1 * Math.sin(a * 6 + j * 0.8 + seed) * k : 0);
        // 垂的方向一律是世界的下方，不是垂直手臂。
        const q = add(mad(c, side, Math.sin(a) * r * wob * (1 - 0.25 * Math.max(0, dn) * k)), mul(down, dn * r));
        ring.push(scaled(mad(q, [0, -1, 0], Math.max(0, dn) ** 0.8 * drop * (0.86 + 0.14 * Math.sin(a * 5 + seed))), S));
      }
      rings.push(ring);
    }
    // 袖口往內折一圈，看起來有厚度。
    const mouth = rings[rings.length - 1]!;
    const c = centroidOf(mouth);
    rings.push(mouth.map((q) => mad(q, sub(c, q), 0.14)));
    loft(m, slot, rings, { crease: 60, capB: false });
    const inner = rings[rings.length - 1]!;
    const deep = mad(c, norm(sub(scaled(path(0.5), S), c)), radius(0.6) * S * 1.6);
    m.group('shade', () => {
      for (let i = 0; i < inner.length; i++) m.tri(inner[i]!, inner[(i + 1) % inner.length]!, deep);
    }, { solid: false });
  }
}

// ── 頭 ──────────────────────────────────────────────────

export interface HeadPose {
  /** 下巴後方的頸部位置與頭高（單位）。 */
  at: V3;
  h: number;
  /** 低頭（度，正 = 低頭）、側轉、側傾。 */
  pitch: number;
  yaw?: number;
  roll?: number;
  hood: boolean;
}

/** 頭的座標系：原點在頸部，y 往上、z 朝臉。長度單位 = 頭高。 */
export function headFrame(p: HeadPose): (x: number, y: number, z: number) => V3 {
  const rad = Math.PI / 180;
  const [cp, sp] = [Math.cos(p.pitch * rad), Math.sin(p.pitch * rad)];
  const [cy, sy] = [Math.cos((p.yaw ?? 0) * rad), Math.sin((p.yaw ?? 0) * rad)];
  const [cr, sr] = [Math.cos((p.roll ?? 0) * rad), Math.sin((p.roll ?? 0) * rad)];
  return (x, y, z) => {
    const x1 = x * cr - y * sr;
    const y1 = x * sr + y * cr;
    const y2 = y1 * cp - z * sp;
    const z2 = y1 * sp + z * cp;
    return [p.at[0] + (x1 * cy + z2 * sy) * p.h, p.at[1] + y2 * p.h, p.at[2] + (-x1 * sy + z2 * cy) * p.h];
  };
}

/** 頭：蛋形的頭顱、一片面甲、一道水平眼縫；兜帽是繞著臉的厚殼。沒有五官。 */
export function head(m: RuinMesh, S: number, p: HeadPose, detail: Detail): (x: number, y: number, z: number) => V3 {
  const H = headFrame(p);
  const at = (x: number, y: number, z: number): V3 => scaled(H(x, y, z), S);
  const sides = detail === 0 ? 6 : detail === 1 ? 8 : 20;
  const prof: readonly (readonly [number, number, number, number])[] = detail === 0
    ? [[-0.05, 0.2, 0.2, -0.05], [0.25, 0.29, 0.34, 0], [0.7, 0.31, 0.39, 0], [1.0, 0.1, 0.12, -0.02]]
    : [[-0.12, 0.19, 0.19, -0.08], [0.04, 0.2, 0.22, -0.03], [0.14, 0.25, 0.31, 0.01], [0.34, 0.295, 0.35, 0.02], [0.58, 0.32, 0.4, 0], [0.78, 0.29, 0.37, -0.02], [0.93, 0.18, 0.23, -0.03], [1.0, 0.04, 0.05, -0.03]];
  loft(m, 'stone', prof.map(([y, a, b, z0]) => Array.from({ length: sides }, (_, i) => {
    const t = (i / sides) * TAU;
    const [cs, sn] = [Math.sin(t), Math.cos(t)];
    return at(Math.sign(cs) * Math.abs(cs) ** 0.85 * a, y, z0 + Math.sign(sn) * Math.abs(sn) ** 0.85 * b);
  })), { crease: 60 });
  // 面甲：額頭到下巴的一片盾形，中央有稜。
  const zf = (x: number, y: number): number => 0.405 - 0.55 * x * x - 0.1 * (y - 0.55) ** 2 - (y < 0.4 ? (0.4 - y) * 0.16 : 0);
  const face: readonly V2[] = [[0.085, 0.1], [0.16, 0.225], [0.36, 0.262], [0.47, 0.268], [0.57, 0.272], [0.72, 0.25], [0.84, 0.16]];
  if (detail === 0) block(m, 'stone', [0.24, 0.34, 0.05], (x, y, z) => at(x * (0.7 + 0.5 * (y + 0.34)), 0.47 + y, 0.4 + z), { bevel: 0 });
  else {
    const rings = face.map(([y, w]) => {
      const top: V3[] = [];
      const cols = detail === 1 ? 4 : 8;
      for (let i = 0; i <= cols; i++) {
        const x = lerp(-w, w, i / cols);
        top.push(at(x, y, zf(x, y) + 0.035 + 0.02 * (1 - Math.abs(x / w))));
      }
      for (let i = cols; i >= 0; i--) top.push(at(lerp(-w, w, i / cols), y, zf(lerp(-w, w, i / cols), y) - 0.05));
      return top;
    });
    loft(m, 'stone', rings, { crease: 30 });
  }
  // 眼縫：一道深色的水平槽，上下有薄唇。
  const slit = (y0: number, y1: number, w: number, out: number, slot: RuinSlot): void => {
    const cols = detail === 0 ? 1 : 6;
    m.group(slot, () => {
      for (let i = 0; i < cols; i++) {
        const a = lerp(-w, w, i / cols);
        const b = lerp(-w, w, (i + 1) / cols);
        const z = (x: number, y: number): number => (detail === 0 ? 0.452 : zf(x, y) + 0.035 + 0.02 * (1 - Math.abs(x) / 0.27)) + out;
        m.quad(at(a, y0, z(a, y0)), at(b, y0, z(b, y0)), at(b, y1, z(b, y1)), at(a, y1, z(a, y1)));
      }
    }, { solid: false });
  };
  slit(0.49, 0.555, 0.235, 0.006, m.eyeSlot);
  if (detail > 0) {
    for (const [y, r] of detail === 2 ? [[0.57, 0.017], [0.477, 0.012]] : [[0.57, 0.018]]) {
      const pts: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const x = lerp(-0.25, 0.25, i / 6);
        pts.push(at(x, y!, zf(x, y!) + 0.05));
      }
      tube(m, 'stone', pts, r! * p.h * S, detail === 2 ? 5 : 3, { crease: 70 });
    }
  }
  if (p.hood) {
    // 兜帽：從左頸繞過頭頂到右頸的厚殼，前緣突出遮住額頭。
    const n = detail === 0 ? 5 : detail === 1 ? 10 : 20;
    const rings: V3[][] = [];
    for (let i = 0; i <= n; i++) {
      const a = lerp(-2.5, 2.5, i / n);
      const low = Math.max(0, Math.abs(a) - 1.5);
      const cx = Math.sin(a) * (0.4 + low * 0.14);
      const cy = 0.6 + Math.cos(a) * 0.5 - low * 0.12;
      const nx = Math.sin(a);
      const ny = Math.cos(a);
      const peak = 0.44 + 0.1 * Math.max(0, Math.cos(a)) - low * 0.22;
      const th = 0.055;
      rings.push([
        at(cx, cy, peak),
        at(cx + nx * th, cy + ny * th, peak - 0.03),
        at(cx + nx * th * 1.5, cy + ny * th * 1.5, 0.05),
        at(cx * 0.86 + nx * th, (cy - 0.55) * 0.88 + 0.55, -0.32),
        at(cx * 0.4, (cy - 0.55) * 0.5 + 0.5, -0.5),
        at(cx * 0.8, (cy - 0.55) * 0.82 + 0.55, -0.24),
        at(cx, cy, 0.05),
      ]);
    }
    loft(m, 'stone', rings, { crease: 55 });
  }
  return H;
}

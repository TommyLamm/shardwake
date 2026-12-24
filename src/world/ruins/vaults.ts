// 穹（M7-04）：破穹頂、筒拱段、單肋與放射狀的穹肋。起拱線在 y = 0，放在牆頂（H 以上）；開口是真的挖空，光照得進來、也會投射陰影。
// 殼體由 u × v 的格子組成：缺口沿格線切開，靠近缺口的頂點再亂移，露出的厚度用較淺的石色（core）。
import { Rng } from '@/core/Rng';
import { brokenRing, fracture, fractureCap } from '@/world/ruins/fracture';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { beam } from '@/world/ruins/lattice';
import { RAD, TAU, clamp, lathe, lerp, loft, mul, norm, sub, tube, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';
import { bandStrip, catenary, rebar } from '@/world/ruins/profiles';

interface ShellGrid {
  nu: number;
  nv: number;
  /** u 方向首尾相接（穹頂）。 */
  wrap: boolean;
  /** 位置：u、v ∈ 0–1，out = 離內面多遠（m）。 */
  at(u: number, v: number, out: number): V3;
  thick: number;
  missing(i: number, j: number): boolean;
  /** 缺口邊緣亂移的量（格子的比例）。 */
  jag: number;
  seed: number;
  /** 每格的寬與高（m，貼圖座標用）。 */
  cell: readonly [number, number];
}

/** 有厚度的殼：內面、外面，以及缺口的側面。 */
function shell(m: RuinMesh, g: ShellGrid): void {
  const { nu, nv, thick } = g;
  const gone = (i: number, j: number): boolean => {
    if (j < 0 || j >= nv) return false;
    if (!g.wrap && (i < 0 || i >= nu)) return false;
    return g.missing(((i % nu) + nu) % nu, j);
  };
  const off = (i: number, j: number): readonly [number, number] => {
    // 只有碰到缺口、而且不在外框上的頂點才移動。
    const near = gone(i - 1, j - 1) || gone(i, j - 1) || gone(i - 1, j) || gone(i, j);
    if (!near || j === 0) return [0, 0];
    const r = new Rng((g.seed * 7919 + (g.wrap ? i % nu : i) * 131 + j * 17) | 0);
    r.float();
    return [r.range(-g.jag, g.jag), j === nv ? 0 : r.range(-g.jag, g.jag)];
  };
  const P = (i: number, j: number, out: number): V3 => {
    const [du, dv] = off(i, j);
    return g.at((i + du) / nu, (j + dv) / nv, out);
  };
  const [cu, cv] = g.cell;
  const uv = (i: number, j: number): readonly [number, number] => [i * cu, j * cv];
  for (const [slot, out] of [['stone', 0], ['stone', thick]] as const) {
    m.group(slot, () => {
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          if (gone(i, j)) continue;
          const q = [P(i, j, out), P(i + 1, j, out), P(i + 1, j + 1, out), P(i, j + 1, out)] as const;
          const t = [uv(i, j), uv(i + 1, j), uv(i + 1, j + 1), uv(i, j + 1)] as const;
          if (out > 0) m.quad(q[0], q[1], q[2], q[3], { uv: t });
          else m.quad(q[3], q[2], q[1], q[0], { uv: [t[3], t[2], t[1], t[0]] });
        }
      }
    }, { solid: false, crease: 40 });
  }
  m.group('core', () => {
    // a → b 沿著保留的那一格的邊（從外面看逆時針），側面朝向缺口。
    const side = (i0: number, j0: number, i1: number, j1: number): void => m.quad(P(i0, j0, 0), P(i1, j1, 0), P(i1, j1, thick), P(i0, j0, thick));
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        if (gone(i, j)) continue;
        if (gone(i - 1, j) || (!g.wrap && i === 0)) side(i, j + 1, i, j);
        if (gone(i + 1, j) || (!g.wrap && i === nu - 1)) side(i + 1, j, i + 1, j + 1);
        if (gone(i, j - 1)) side(i, j, i + 1, j);
        if (gone(i, j + 1) || j === nv - 1) side(i + 1, j + 1, i, j + 1);
      }
    }
  }, { solid: false, crease: 20 });
}

/** 一根弧形的肋：path(t) 給出內緣位置與朝外的方向，斷在 t1；截面 w × h。 */
function rib(m: RuinMesh, path: (t: number) => { p: V3; n: V3 }, side: V3, w: number, h: number, t1: number, segs: number, seed: number, slot: RuinSlot = 'stone'): void {
  const sec = (t: number): V3[] => {
    const { p, n } = path(t);
    const k = 1 - 0.25 * t;
    const at = (x: number, y: number): V3 => [p[0] + side[0] * x * w * k + n[0] * y * h * k, p[1] + side[1] * x * w * k + n[1] * y * h * k, p[2] + side[2] * x * w * k + n[2] * y * h * k];
    return [at(-0.5, 0.15), at(-0.32, 0), at(0.32, 0), at(0.5, 0.15), at(0.5, 1), at(-0.5, 1)];
  };
  const n = Math.max(2, Math.round(segs * t1));
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) rings.push(sec((t1 * i) / n));
  if (t1 >= 0.999) {
    loft(m, slot, rings, { crease: 35, capA: false });
    return;
  }
  const last = rings.pop()!;
  const axis = norm(sub(path(t1).p, path(t1 - 0.02).p));
  const f = fracture(last, seed, 0.6, Math.max(1, h * 0.8));
  loft(m, slot, [...rings, brokenRing(last, axis, f)], { crease: 35, capA: false, capB: false });
  fractureCap(m, last, axis, f);
  const { p, n: up } = path(t1);
  const rng = new Rng(seed);
  for (let i = 0; i < 2; i++) rebar(m, [p[0] + up[0] * h * (0.3 + 0.4 * i), p[1] + up[1] * h * (0.3 + 0.4 * i), p[2] + up[2] * h * (0.3 + 0.4 * i)], axis, h * rng.range(1, 2), 0.03 + h * 0.03, [rng.range(-0.5, 0.5), -0.8, rng.range(-0.5, 0.5)], 3);
}

// ── 穹頂 ────────────────────────────────────────────────

export type DomeParams = {
  radius: number;
  /** 拱高（半徑的比例）。 */
  rise: number;
  ribs: number;
  /** 缺口角度（度；0 = 完整）與中心方向（度，0 = +z）。 */
  gap: number;
  face: number;
};

const OCULUS = 0.16;

/** 缺口在高度 v 處的半角（弧度）：往上越寬，邊緣參差。 */
function gapHalf(p: DomeParams, v: number): number {
  return (p.gap / 2) * RAD * (0.25 + 0.95 * v);
}

function buildDome(m: RuinMesh, p: DomeParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.radius;
  const top = Math.PI / 2 - OCULUS;
  const thick = clamp(R * 0.045, 0.35, 1.4);
  const dir = (a: number): V3 => [Math.sin(a), 0, Math.cos(a)];
  const at = (a: number, phi: number, out: number): V3 => {
    const d = dir(a);
    const r = (R + out) * Math.cos(phi);
    return [d[0] * r, (R * p.rise + out) * Math.sin(phi), d[2] * r];
  };
  const nu = c.detail === 0 ? 12 : 24;
  const nv = c.detail === 0 ? 3 : 6;
  const face = p.face * RAD;
  const wild = Array.from({ length: nu }, () => rng.range(-0.16, 0.2));
  const missing = (i: number, j: number): boolean => {
    if (p.gap <= 0) return false;
    const a = ((i + 0.5) / nu) * TAU;
    const d = Math.abs(((a - face + Math.PI * 3) % TAU) - Math.PI);
    return d < gapHalf(p, clamp((j + 0.5) / nv + wild[i]!, 0, 1.1));
  };
  shell(m, { nu, nv, wrap: true, at: (u, v, out) => at(u * TAU, v * top, out), thick, missing, jag: 0.3, seed: c.seed, cell: [(TAU * R * 0.75) / nu, (R * 1.35) / nv] });
  // 起拱線的環：線腳與晶紋帶。
  const sides = c.detail === 0 ? 16 : 32;
  const e = thick;
  lathe(m, 'stone', [[R - e * 0.35, -e * 0.9], [R + e * 1.5, -e * 0.9], [R + e * 1.8, -e * 0.4], [R + e * 1.8, e * 0.1], [R + e * 1.05, e * 0.5]], sides, { capA: false, capB: false, crease: 30, phase: 0.5 });
  const bh = clamp(R * 0.07, 0.5, 1.6);
  if (c.detail > 0) {
    const lower: V3[] = [];
    const upper: V3[] = [];
    // 從裡面看的晶紋帶：角度遞減才是由左到右。
    for (let i = 0; i <= sides; i++) {
      const a = -(i / sides) * TAU;
      const d = dir(a);
      lower.push([d[0] * (R - e * 0.35), -e * 0.9, d[2] * (R - e * 0.35)]);
      upper.push([d[0] * (R - e * 0.35), -e * 0.9 + bh, d[2] * (R - e * 0.35)]);
    }
    bandStrip(m, lower, upper, bh, c.seed % 6);
  }
  // 內側的肋：缺口裡的只剩一截，斷口高低不一。
  const n = Math.max(3, Math.round(p.ribs));
  const ends: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU;
    const d = Math.abs(((a - face + Math.PI * 3) % TAU) - Math.PI);
    let t1 = 1;
    if (p.gap > 0) for (let k = 1; k <= 20; k++) if (d < gapHalf(p, k / 20)) { t1 = clamp(k / 20 + rng.range(0.06, 0.3), 0.15, 0.92); break; }
    const side: V3 = [Math.cos(a), 0, -Math.sin(a)];
    const path = (t: number): { p: V3; n: V3 } => {
      const q = at(a, t * top, -thick * 0.62);
      return { p: q, n: norm(sub(at(a, t * top, 1), at(a, t * top, 0))) };
    };
    rib(m, path, side, thick * 0.8, thick * 0.85, t1, c.detail === 0 ? 2 : 7, c.seed * 13 + i);
    if (t1 < 1) ends.push(path(t1 * 0.92).p);
  }
  // 天眼的黃銅環：缺口方向斷開。
  const ring: V3[] = [];
  const half = p.gap > 0 ? gapHalf(p, 1) * 0.8 : 0;
  const no = c.detail === 0 ? 8 : 18;
  for (let i = 0; i <= no; i++) ring.push(at(face + half + ((TAU - half * 2) * i) / no, top, thick * 0.4));
  tube(m, 'brass', ring, thick * 0.38, 5, { crease: 60 });
  // 晶格層：缺口之間的鋼樑與垂下的纜線。
  for (let i = 0; i + 1 < ends.length; i += 2) beam(m, ends[i]!, ends[i + 1]!, thick * 0.14, thick * 0.2, [0, 1, 0], true);
  if (c.detail > 0 && ends.length > 1) for (const k of [0.25, 0.6]) {
    const [q, r] = [ends[0]!, ends[ends.length - 1]!];
    tube(m, 'steel', catenary(mul(q, 1), [lerp(q[0], r[0], 1), lerp(q[1], r[1], 1), lerp(q[2], r[2], 1)], R * k * 0.35, 8), 0.05 + R * 0.002, 4, { crease: 80 });
  }
}

/** 穹頂缺口的光：中心在缺口的中段。 */
function domeGaps(p: DomeParams): { pos: [number, number, number]; size: [number, number]; yaw: number; length: number; strength: number }[] {
  const out: ReturnType<typeof domeGaps> = [{ pos: [0, p.radius * p.rise * 0.98, 0], size: [p.radius * OCULUS * 1.6, p.radius * OCULUS * 1.6], yaw: 0, length: clamp(p.radius * 1.6 + 6, 8, 60), strength: 1 }];
  if (p.gap > 0) {
    const phi = 48 * RAD;
    const a = p.face * RAD;
    const r = p.radius * Math.cos(phi);
    const w = Math.min(2 * r * Math.sin(Math.min(Math.PI / 2, gapHalf(p, 0.55))), p.radius);
    out.push({ pos: [Math.sin(a) * r, p.radius * p.rise * Math.sin(phi), Math.cos(a) * r], size: [w * 0.75, p.radius * 0.5], yaw: p.face, length: clamp(p.radius * 1.5 + 6, 8, 60), strength: 1.1 });
  }
  return out;
}

// ── 筒拱 ────────────────────────────────────────────────

export type BarrelParams = { radius: number; length: number; /** 破碎度。 */ ruin: number };

/** 沿 z 的筒拱：橫肋每 4–8 m 一道，屋面中段有洞。 */
function buildBarrel(m: RuinMesh, p: BarrelParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.radius;
  const thick = clamp(R * 0.06, 0.3, 1.2);
  const at = (u: number, v: number, out: number): V3 => {
    const a = Math.PI * u;
    return [-Math.cos(a) * (R + out), Math.sin(a) * (R + out), (0.5 - v) * p.length];
  };
  const nu = c.detail === 0 ? 6 : 12;
  const nv = clamp(Math.round(p.length / (R * 0.32)), 3, c.detail === 0 ? 4 : 10);
  const holes = Array.from({ length: p.ruin > 0 ? 2 : 0 }, () => ({ u: rng.range(0.3, 0.7), v: rng.range(0.15, 0.95), r: 0.1 + p.ruin * rng.range(0.22, 0.4) }));
  const missing = (i: number, j: number): boolean => holes.some((h) => Math.hypot(((i + 0.5) / nu - h.u) * 1.1, (j + 0.5) / nv - h.v) < h.r);
  shell(m, { nu, nv, wrap: false, at, thick, missing, jag: 0.28, seed: c.seed, cell: [(Math.PI * R) / nu, p.length / nv] });
  const n = clamp(Math.round(p.length / Math.max(4, R * 0.7)), 2, 6);
  for (let i = 0; i < n; i++) {
    const z = p.length / 2 - (p.length * (i + 0.5)) / n;
    const broken = p.ruin > 0 && i === n - 1;
    const path = (t: number): { p: V3; n: V3 } => {
      const a = Math.PI * t;
      return { p: [-Math.cos(a) * (R - thick * 0.6), Math.sin(a) * (R - thick * 0.6), z], n: [-Math.cos(a), Math.sin(a), 0] };
    };
    rib(m, path, [0, 0, 1], thick * 1.1, thick * 0.9, broken ? 0.62 : 1, c.detail === 0 ? 5 : 12, c.seed * 7 + i);
  }
  // 起拱線：兩側的石帶與黃銅線。
  for (const s of [-1, 1]) {
    const x0 = s * (R - thick * 0.7);
    const x1 = s * (R + thick * 1.6);
    loft(m, 'stone', [-1, 1].map((z) => [[x0, -thick], [x1, -thick], [x1, thick * 0.3], [x0, thick * 0.1]].map(([x, y]): V3 => [x!, y!, (z * p.length) / 2])), { crease: 25 });
    loft(m, 'brass', [-1, 1].map((z) => [[x0, thick * 0.1], [x0 + s * 0.1, thick * 0.1], [x0 + s * 0.1, thick * 0.3], [x0, thick * 0.3]].map(([x, y]): V3 => [x! - s * 0.05, y!, (z * p.length) / 2])), { crease: 25, capA: false, capB: false });
  }
  if (p.ruin > 0) for (let i = 0; i < 2; i++) {
    const h = holes[i % holes.length]!;
    beam(m, at(0.12, clamp(h.v, 0.1, 0.9), -thick), at(0.88, clamp(h.v + 0.06, 0.1, 0.95), -thick), thick * 0.16, thick * 0.22, [0, 0, 1], true);
  }
}

// ── 穹肋 ────────────────────────────────────────────────

export type RibsParams = { type: string; radius: number; rise: number; ribs: number; /** 斷掉的比例。 */ ruin: number };

/** 只剩骨架：single = 一根大弧肋（往 +x 彎），radial = 一圈肋收到中央的環。 */
function buildRibs(m: RuinMesh, p: RibsParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.radius;
  const w = clamp(R * 0.07, 0.35, 2);
  const single = p.type === 'single';
  const n = single ? 1 : Math.max(3, Math.round(p.ribs));
  const top = single ? Math.PI / 2 : Math.PI / 2 - OCULUS;
  let whole = 0;
  for (let i = 0; i < n; i++) {
    const a = single ? Math.PI / 2 : (i / n) * TAU;
    const o = single ? R : 0;
    // 單肋的原點在底部：往 −x 弧向中心。
    const path = (t: number): { p: V3; n: V3 } => {
      const phi = t * top;
      const r = R * Math.cos(phi);
      const s = single ? -1 : 1;
      const q: V3 = [s * (Math.sin(a) * r - o), R * p.rise * Math.sin(phi), Math.cos(a) * r];
      return { p: q, n: norm([s * Math.sin(a) * Math.cos(phi) * p.rise, Math.sin(phi), Math.cos(a) * Math.cos(phi) * p.rise]) };
    };
    const t1 = rng.float() < p.ruin ? rng.range(0.28, 0.8) : single ? 0.93 : 1;
    if (t1 === 1) whole++;
    rib(m, path, [Math.cos(a), 0, -Math.sin(a)], w, w * 1.25, t1, c.detail === 0 ? 4 : single ? 18 : 9, c.seed * 11 + i);
    // 肋腳的石座與黃銅箍。
    const foot = path(0);
    const k = path(0.12);
    for (const [q, h, slot, g] of [[foot, w * 1.1, 'stone', 0.75], [k, w * 0.28, 'brass', 0.6]] as const) {
      const [x, y, z] = [q.p[0] + q.n[0] * w * 0.6, q.p[1], q.p[2] + q.n[2] * w * 0.6];
      const [cs, sn] = [Math.cos(a), Math.sin(a)];
      const ring = (yy: number, gg: number): V3[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]): V3 => [x + (cs * u! + sn * v! * 1.25) * w * gg, yy, z + (-sn * u! + cs * v! * 1.25) * w * gg]);
      loft(m, slot, [ring(y - (slot === 'stone' ? 0 : h / 2), g * 1.15), ring(y + h * 0.75, slot === 'stone' ? g : g * 1.15)], { crease: 25, capA: slot !== 'stone' });
    }
  }
  if (!single) {
    const y = R * p.rise * Math.sin(top);
    const r = R * Math.cos(top);
    if (whole > 1) lathe(m, 'brass', [[r * 0.8, y], [r * 1.25, y], [r * 1.25, y + w * 1.1], [r * 0.8, y + w * 1.1], [r * 0.8, y]], 16, { capA: false, capB: false, crease: 30 });
    // 晶格層：肋之間的水平拉桿。
    for (let i = 0; i < n; i++) {
      if (rng.float() < 0.25 + p.ruin) continue;
      const at = (k: number): V3 => {
        const a = (k / n) * TAU;
        const phi = 0.55 * top;
        return [Math.sin(a) * R * Math.cos(phi), R * p.rise * Math.sin(phi), Math.cos(a) * R * Math.cos(phi)];
      };
      beam(m, at(i), at(i + 1), w * 0.12, w * 0.18, [0, 1, 0]);
    }
  }
}

const limit = (_p: unknown, d: number): number => (d === 0 ? 1200 : 2500);

export const VAULTS = [
  defineRuin<DomeParams>({
    kind: 'dome',
    label: '穹頂',
    group: 'vault',
    limit,
    defaults: { radius: 10, rise: 0.8, ribs: 12, gap: 90, face: 0 },
    ranges: { radius: [6, 40, 0.5], rise: [0.4, 1.2, 0.05], ribs: [6, 16, 1], gap: [0, 200, 5], face: [-180, 180, 5] },
    variants: [{ label: '破穹頂', params: {} }, { label: '穹頂・完整', params: { gap: 0 } }, { label: '破穹頂（24 m，重損）', params: { radius: 24, gap: 160, rise: 0.7 } }],
    bounds: (p) => {
      const r = p.radius * 1.09 + 1;
      return { min: [-r, -1.5, -r], max: [r, p.radius * p.rise + clamp(p.radius * 0.1, 0.7, 3), r] };
    },
    gaps: domeGaps,
    build: buildDome,
  }),
  defineRuin<BarrelParams>({
    kind: 'barrel',
    label: '筒拱',
    group: 'vault',
    limit,
    defaults: { radius: 6, length: 14, ruin: 0.5 },
    ranges: { radius: [3, 24, 0.5], length: [4, 60, 1], ruin: [0, 1, 0.05] },
    variants: [{ label: '筒拱段・破損', params: {} }, { label: '筒拱段・完整', params: { ruin: 0 } }],
    bounds: (p) => {
      const r = p.radius * 1.12 + 1.2;
      return { min: [-r, -1.3, -p.length / 2 - 0.6], max: [r, p.radius * 1.1 + 1, p.length / 2 + 0.6] };
    },
    gaps: (p) => (p.ruin > 0 ? [{ pos: [0, p.radius, 0], size: [p.radius * 0.9, p.length * 0.4], length: clamp(p.radius * 2 + 4, 8, 50), strength: 0.9 }] : []),
    build: buildBarrel,
  }),
  defineRuin<RibsParams>({
    kind: 'ribs',
    label: '穹肋',
    group: 'vault',
    limit,
    defaults: { type: 'radial', radius: 10, rise: 0.8, ribs: 10, ruin: 0.3 },
    options: { type: ['radial', 'single'] },
    ranges: { radius: [6, 40, 0.5], rise: [0.4, 1.6, 0.05], ribs: [4, 16, 1], ruin: [0, 1, 0.05] },
    variants: [{ label: '放射肋', params: {} }, { label: '放射肋・完整', params: { ruin: 0 } }, { label: '單肋', params: { type: 'single', rise: 1.3, ruin: 0 } }],
    bounds: (p) => {
      const w = clamp(p.radius * 0.07, 0.35, 2) * 3;
      const h = p.radius * p.rise + w;
      return p.type === 'single' ? { min: [-w, -0.5, -w], max: [p.radius + w, h, w] } : { min: [-p.radius - w, -0.5, -p.radius - w], max: [p.radius + w, h, p.radius + w] };
    },
    build: buildRibs,
  }),
];

// 柱（M7-04）：凹槽圓柱、多角柱、束柱；四款柱頭（每位守序者一款）、柱礎、斷柱。高 4–40 m。
// 三層：石柱（神殿層）、下段的鋼夾板與外露管線（晶格層）、柱身的黃銅箍（修補層）。
import { brokenRing, fracture, fractureCap } from '@/world/ruins/fracture';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { TAU, block, boxOf, circle, clamp, frame, lathe, lerp, loft, mad, plainBox, rock, toFrame, type RuinMesh, type V3 } from '@/world/ruins/mesh';
import { BASE_PROFILE, CAPITAL_HEIGHT, bandStrip, flutedRing, rebar, rectMoulding, rectRing, rod } from '@/world/ruins/profiles';
import type { WardenId } from '@/world/glyphs';

export type ColumnParams = {
  type: string;
  state: string;
  /** 柱頭（守序者；'theme' = 依生態區）。 */
  capital: string;
  height: number;
  /** 柱身下段直徑。 */
  dia: number;
  taper: number;
  /** 斷柱留下的高度（比例）。 */
  breakAt: number;
  /** 下段的鋼夾板與管線。 */
  patched: boolean;
  /** 托在牆上的柱（底下加一塊往下收的托石；M7-09）。 */
  corbel: boolean;
};

export type ShaftRing = (r: number, y: number) => V3[];

export function shaftRing(type: string): ShaftRing {
  if (type === 'poly') return (r, y) => circle(8, r * 1.04, undefined, 0.5, y);
  if (type === 'cluster') return (r, y) => clusterRing(r, y);
  return (r, y) => flutedRing(12, r, 0.1, y);
}

/** 束柱：四大四小的圓瓣連成一圈。 */
function clusterRing(r: number, y: number): V3[] {
  const out: V3[] = [];
  const n = 32;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const lobe = Math.abs(Math.cos(a * 4));
    const big = Math.floor((a / TAU) * 8 + 0.5) % 2 === 0 ? 1 : 0.9;
    const k = 0.76 + 0.3 * Math.sqrt(lobe) * big;
    out.push([Math.cos(a) * r * k, y, -Math.sin(a) * r * k]);
  }
  return out;
}

const radiusAt = (p: ColumnParams, t: number): number => (p.dia / 2) * (1 - p.taper * t * t + 0.02 * Math.sin(t * Math.PI));

function capital(m: RuinMesh, w: WardenId, r: number, y: number, h: number, c: RuinContext): void {
  const abacus = r * 1.62;
  if (w === 'ringbearer') {
    // 持環者：一疊淺碟托著一圈直立的環，環上有缺口。
    lathe(m, 'stone', [[r * 1.02, y], [r * 1.14, y + h * 0.1], [r * 1.08, y + h * 0.18], [r * 1.5, y + h * 0.46], [r * 1.52, y + h * 0.6]], 14, { capA: false, capB: false, crease: 40 });
    const N = 12;
    const gap = c.seed % N;
    const at = (i: number, rr: number, yy: number): V3 => [Math.cos((i / N) * TAU) * rr, yy, -Math.sin((i / N) * TAU) * rr];
    const ring = (i: number): V3[] => [at(i, r * 1.36, y + h * 0.58), at(i, r * 1.62, y + h * 0.58), at(i, r * 1.62, y + h * 0.8), at(i, r * 1.36, y + h * 0.8)];
    const rings: V3[][] = [];
    for (let i = 0; i <= N - 2; i++) rings.push(ring(gap + 1 + i));
    loft(m, 'brass', rings, { crease: 40 });
    lathe(m, 'stone', [[r * 1.1, y + h * 0.55], [r * 1.1, y + h * 0.84]], 12, { capA: false, capB: false });
  } else if (w === 'sleeper') {
    // 沉眠者：六角冰晶般的倒階，逐層旋轉 30°。
    for (let k = 0; k < 3; k++) {
      const y0 = y + (h * 0.84 * k) / 3;
      const y1 = y + (h * 0.84 * (k + 1)) / 3;
      const r0 = r * (1.05 + k * 0.16);
      const r1 = r * (1.3 + k * 0.18);
      loft(m, k === 1 ? 'motif' : 'stone', [circle(6, r0, undefined, k * 0.5, y0), circle(6, r1, undefined, k * 0.5, y0 + (y1 - y0) * 0.62), circle(6, r1, undefined, k * 0.5, y1)], { crease: 25 });
    }
  } else if (w === 'smith') {
    // 鍛者：厚重的方砧，四面有斜撐與鉚釘。
    rectMoulding(m, 'stone', r * 0.98, r * 0.98, [[0, y], [r * 0.22, y + h * 0.1], [r * 0.22, y + h * 0.26], [r * 0.08, y + h * 0.32], [r * 0.12, y + h * 0.46], [r * 0.5, y + h * 0.66], [r * 0.5, y + h * 0.84]], { chamfer: r * 0.25, capA: false, capB: false });
    for (let i = 0; i < 4; i++) {
      const f = frame([0, y, 0], i * 90);
      const at = (u: number, v: number, z: number): V3 => toFrame(f, u, v, z);
      block(m, 'plate', [r * 0.16, h * 0.32, r * 0.17], (x, yy, z) => at(x, h * 0.44 + yy, r * 1.2 + z + (yy / (h * 0.32)) * r * 0.16), { bevel: 0 });
    }
  } else {
    // 育者：六片往外捲的葉托著頂板。
    lathe(m, 'stone', [[r * 1.08, y], [r * 1.0, y + h * 0.12], [r * 1.02, y + h * 0.5], [r * 1.3, y + h * 0.84]], 10, { capA: false, capB: false, crease: 40 });
    for (let i = 0; i < 6; i++) {
      const f = frame([0, y + h * 0.1, 0], i * 60);
      const tall = i % 2 === 0 ? 1 : 0.68;
      const rings: V3[][] = [];
      for (const [o, v, w2, th] of [[1.0, 0, 0.3, 0.1], [1.1, 0.38, 0.36, 0.1], [1.48, 0.64, 0.18, 0.08], [1.6, 0.5, 0.03, 0.04]] as const) {
        const yy = v * h * tall * 1.1;
        rings.push([toFrame(f, -w2 * r, yy, o * r), toFrame(f, 0, yy + 0.02 * r, (o + th) * r), toFrame(f, w2 * r, yy, o * r), toFrame(f, 0, yy - 0.05 * r, (o - 0.06) * r)]);
      }
      loft(m, 'stone', rings, { crease: 40, capA: false });
    }
  }
  boxOf(m, 'stone', [-abacus, y + h * 0.84, -abacus], [abacus, y + h, abacus], { bevel: clamp(r * 0.07, 0.03, 0.12) });
}

function buildColumn(m: RuinMesh, p: ColumnParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.dia / 2;
  const w = (p.capital === 'theme' ? c.warden : p.capital) as WardenId;
  const bevel = clamp(R * 0.08, 0.03, 0.12);
  const plinth = p.dia * 0.3;
  const baseH = plinth + p.dia * 0.31;
  const capH = p.dia * CAPITAL_HEIGHT[w];
  const y1 = p.height - capH;
  const broken = p.state !== 'whole';
  const top = broken ? Math.max(baseH + p.dia * 0.5, baseH + (y1 - baseH) * (p.state === 'stump' ? Math.min(0.2, p.breakAt) : p.breakAt)) : y1;
  // 柱礎。
  if (p.corbel) {
    const q = (k: number, y: number): V3[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]): V3 => [x! * R * k, y, z! * R * k]);
    loft(m, 'stone', [q(0.35, -p.dia * 0.95), q(0.95, -p.dia * 0.4), q(0.95, -p.dia * 0.3), q(1.45, -p.dia * 0.06), q(1.45, 0.001), q(1, plinth + p.dia * 0.12)], { crease: 20, capB: false });
  }
  else boxOf(m, 'stone', [-R * 1.45, 0, -R * 1.45], [R * 1.45, plinth, R * 1.45], { bevel, skip: ['-y'], jitter: bevel * 0.2, rng });
  lathe(m, 'stone', BASE_PROFILE.map(([r, y]) => [r * R, plinth + y * p.dia] as const), 14, { capA: false, capB: false, crease: 40 });
  // 柱身。
  const ring = shaftRing(p.type);
  const L = y1 - baseH;
  const tOf = (y: number): number => (y - baseH) / L;
  const cuts = broken ? [baseH, top] : [baseH, top];
  const rings = cuts.map((y) => ring(radiusAt(p, tOf(y)), y));
  const crease = p.type === 'cluster' ? 40 : 28;
  if (broken) {
    const last = rings.pop()!;
    const f = fracture(last, c.seed + 7, R * 0.75, clamp(R, 0.7, 2));
    loft(m, 'stone', [...rings, brokenRing(last, [0, 1, 0], f)], { capA: false, capB: false, crease });
    fractureCap(m, last, [0, 1, 0], f);
    for (let i = 0; i < 3; i++) {
      const a = rng.range(0, TAU);
      rebar(m, [Math.cos(a) * R * 0.45, top - R * 0.5, Math.sin(a) * R * 0.45], [Math.cos(a) * 0.15, 1, Math.sin(a) * 0.15], R * rng.range(1, 2), 0.03 + R * 0.02, [rng.range(-1, 1), rng.range(-0.6, 0.2), rng.range(-1, 1)]);
    }
  } else {
    loft(m, 'stone', rings, { capA: false, capB: false, crease });
    capital(m, w, radiusAt(p, 1), y1, capH, c);
  }
  m.solid([-R, 0, -R], [R, top, R]);
  // 修補層：黃銅箍（有鉚釘帶的感覺：上下兩道窄邊）。
  const hoop = (y: number, h: number): void => {
    const r = radiusAt(p, tOf(y)) * (p.type === 'poly' ? 1.07 : 1.05);
    lathe(m, 'brass', [[r, y], [r + 0.03 + R * 0.03, y + h * 0.12], [r + 0.03 + R * 0.03, y + h * 0.88], [r, y + h]], p.type === 'poly' ? 8 : 12, { capA: false, capB: false, crease: 30, phase: p.type === 'poly' ? 0.5 : 0 });
  };
  const upper = Math.min(top - R * 0.9, baseH + L * 0.36);
  if (upper > baseH + R) hoop(upper, R * 0.24);
  // 柱身下段的晶紋帶。
  const bh = clamp(R * 0.7, 0.4, 1.2);
  if (top > baseH + bh * 3) {
    const y = baseH + bh * 0.4;
    const r = radiusAt(p, 0) * 1.05;
    const pts = 12;
    const lower: V3[] = [];
    const up: V3[] = [];
    for (let i = 0; i <= pts; i++) {
      // 面向外側時由左到右：角度遞減。
      const a = (i / pts) * TAU;
      lower.push([Math.sin(a) * r, y, Math.cos(a) * r]);
      up.push([Math.sin(a) * r, y + bh, Math.cos(a) * r]);
    }
    bandStrip(m, lower, up, bh, c.seed % 6);
  }
  if (p.patched) {
    // 晶格層：兩片弧形裝甲板夾住柱身，管線沿著柱子往上。
    const y0 = baseH + bh * 1.7;
    const y2 = Math.min(top - R * 0.8, y0 + p.dia * 1.6);
    if (y2 > y0 + 0.5) {
      const a0 = rng.range(0, TAU);
      for (const [da, k0, k1] of [[0, 0, 1], [1.5, 0.25, 0.85]] as const) {
        const ya = lerp(y0, y2, k0);
        const yb = lerp(y0, y2, k1);
        const r = radiusAt(p, 0) * 1.08;
        const N = 3;
        const plate = (i: number): V3[] => {
          const a = a0 + da + (i / N) * 1.2;
          const cs = Math.cos(a);
          const sn = Math.sin(a);
          const cut = i === N ? (yb - ya) * 0.28 : 0;
          return [[cs * r, ya + cut * 0.6, sn * r], [cs * (r + 0.07), ya + cut * 0.6, sn * (r + 0.07)], [cs * (r + 0.07), yb - cut, sn * (r + 0.07)], [cs * r, yb - cut, sn * r]];
        };
        const list: V3[][] = [];
        for (let i = 0; i <= N; i++) list.push(plate(i));
        loft(m, 'plate', list, { crease: 25 });
      }
      const ap = a0 + 3.4;
      const pr = R * 1.12;
      const foot: V3 = [Math.cos(ap) * pr, plinth, Math.sin(ap) * pr];
      rod(m, 'steel', foot, [foot[0], Math.min(top - R * 0.5, y2 + p.dia), foot[2]], 0.05 + R * 0.04);
      plainBox(m, 'steel', [-R * 1.12, y2 - 0.12, -R * 1.12], [-R * 1.0, y2 + 0.12, R * 1.12], frame([0, 0, 0], (ap * 180) / Math.PI));
    }
  }
}

/** 傾倒的柱段：躺在地上的一截鼓石（原點在接地處，沿 x 軸）。 */
export type DrumParams = { type: string; length: number; dia: number };

function buildDrum(m: RuinMesh, p: DrumParams, c: RuinContext): void {
  const R = p.dia / 2;
  const f = frame([0, R * 0.93, 0], 0, 0, -90);
  const ringOf = shaftRing(p.type);
  const ring = (y: number): V3[] => ringOf(R, y).map(([x, yy, z]) => toFrame(f, x, yy, z));
  const [a, b] = [ring(-p.length / 2), ring(p.length / 2)];
  const fa = fracture(a, c.seed + 1, R * 0.7, clamp(R, 0.6, 2));
  const fb = fracture(b, c.seed + 2, R * 0.7, clamp(R, 0.6, 2));
  loft(m, 'stone', [brokenRing(a, [-1, 0, 0], fa), ring(0), brokenRing(b, [1, 0, 0], fb)], { capA: false, capB: false, crease: 28 });
  fractureCap(m, a, [-1, 0, 0], fa);
  fractureCap(m, b, [1, 0, 0], fb);
  const hoopY = p.length * 0.18;
  lathe(m, 'brass', [[R * 1.05, hoopY], [R * 1.08, hoopY + 0.04], [R * 1.08, hoopY + R * 0.2], [R * 1.05, hoopY + R * 0.24]], 14, { frame: f, capA: false, capB: false, crease: 30 });
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) rebar(m, mad([s * p.length * 0.48, R, 0], [0, 0, 1], (i - 0.5) * R * 0.8), [s, 0.2, 0], R * c.rng.range(0.8, 1.3), 0.03 + R * 0.02, [s * 0.2, c.rng.range(-1, 0.3), c.rng.range(-0.6, 0.6)]);
  for (let i = 0; i < 5; i++) {
    const s = R * c.rng.range(0.12, 0.24);
    rock(m, i % 2 ? 'core' : 'stone', [c.rng.range(-1, 1) * p.length * 0.55, 0, c.rng.sign() * R * c.rng.range(0.95, 1.3)], [s, Math.min(s * 0.6, 0.07), s * 0.8], c.rng);
  }
  m.solid([-p.length / 2, 0, -R], [p.length / 2, p.dia, R]);
}

export const COLUMNS = [
  defineRuin<ColumnParams>({
    kind: 'column',
    label: '柱',
    group: 'column',
    limit: () => 700,
    defaults: { type: 'fluted', state: 'whole', capital: 'theme', height: 10, dia: 1.5, taper: 0.14, breakAt: 0.55, patched: true, corbel: false },
    options: { type: ['fluted', 'poly', 'cluster'], state: ['whole', 'broken', 'stump'], capital: ['theme', 'ringbearer', 'sleeper', 'smith', 'grower'] },
    ranges: { height: [4, 40, 0.5], dia: [0.6, 6, 0.1], taper: [0, 0.35, 0.01], breakAt: [0.1, 0.95, 0.05] },
    variants: [
      { label: '凹槽柱・持環者', params: { capital: 'ringbearer' } },
      { label: '多角柱・沉眠者', params: { type: 'poly', capital: 'sleeper' } },
      { label: '束柱・鍛者', params: { type: 'cluster', capital: 'smith' } },
      { label: '凹槽柱・育者', params: { capital: 'grower' } },
      { label: '斷柱', params: { state: 'broken' } },
      { label: '柱樁', params: { state: 'stump', type: 'cluster' } },
      { label: '巨柱（24 m）', params: { height: 24, dia: 3.4 } },
    ],
    bounds: (p) => {
      const r = p.dia * 0.84;
      return { min: [-r, p.corbel ? -p.dia : 0, -r], max: [r, p.state === 'whole' ? p.height : p.height * 0.95 + p.dia, r] };
    },
    build: buildColumn,
  }),
  defineRuin<DrumParams>({
    kind: 'drum',
    label: '傾倒的柱段',
    group: 'ground',
    limit: () => 800,
    defaults: { type: 'fluted', length: 3.2, dia: 1.5 },
    options: { type: ['fluted', 'poly', 'cluster'] },
    ranges: { length: [1, 16, 0.2], dia: [0.6, 6, 0.1] },
    variants: [{ label: '柱段', params: {} }, { label: '束柱段', params: { type: 'cluster', length: 2.2 } }],
    bounds: (p) => ({ min: [-p.length / 2 - p.dia, 0, -p.dia * 0.8], max: [p.length / 2 + p.dia, p.dia * 1.15, p.dia * 0.8] }),
    build: buildDrum,
  }),
];

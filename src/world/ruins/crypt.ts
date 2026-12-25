// 冰封陵寢的主角構件（M7-10）：沉眠者的巨面與閉眼、凍結瀑布、冰封圓窗、石棺、抬棺隊伍、守陵像、合攏的手、石門、長明燈、獸口噴嘴與光井。
// 掛在牆上的以 z = 0 為牆面、往 +z 凸出；凸出超過 0.35 m 的只放在 3 m 以上（DecorItem.overhang）。朝上的面都超過 20°，不會看起來能站。
import { hand, type Detail } from '@/world/ruins/figure';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { IDENTITY, TAU, boxOf, clamp, circle, frame, lathe, lerp, loft, plainBox, smoothstep, toFrame, tube, type Frame, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { bandPanel, bandStrip, glyphRelief, rod } from '@/world/ruins/profiles';
import { closedEye, entombed, flat, fringe, hexMould, hexOutline, icePatch, robed, snowLip } from '@/world/ruins/tomb';

/** 高度場的浮雕：f(x, y) = 凸出多少公尺，null = 不畫。面朝 +z。 */
export function field(m: RuinMesh, slot: RuinSlot, x0: number, x1: number, y0: number, y1: number, nx: number, ny: number, f: (x: number, y: number) => number | null, crease = 62): void {
  const P: (V3 | null)[][] = [];
  for (let j = 0; j <= ny; j++) {
    const row: (V3 | null)[] = [];
    for (let i = 0; i <= nx; i++) {
      const [x, y] = [lerp(x0, x1, i / nx), lerp(y0, y1, j / ny)];
      const z = f(x, y);
      row.push(z === null ? null : [x, y, z]);
    }
    P.push(row);
  }
  m.group(slot, () => {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const [a, b, c, d] = [P[j]![i]!, P[j]![i + 1]!, P[j + 1]![i + 1]!, P[j + 1]![i]!];
      if (a && b && c && d) m.quad(a, b, c, d);
      else {
        const q = [a, b, c, d].filter((p): p is V3 => p !== null);
        if (q.length === 3) m.tri(q[0]!, q[1]!, q[2]!);
      }
    }
  }, { solid: false, crease });
}

const bump = (x: number, s: number): number => Math.exp(-(x * x) / (s * s));

// ── 巨面 ────────────────────────────────────────────────

export type SleeperFaceParams = {
  /** 臉的寬度（m）；高約 1.35 倍。 */
  width: number;
  /** 凸出倍率。 */
  out: number;
  /** 只到嘴：下面接門楣（嘴是氣閘）。 */
  mouth: boolean;
};

/** 閉著眼的沉眠者：額上的六角冠、閉合的眼瞼、長鼻；下半張臉可以由門接上。原點在臉的下緣中央。 */
function buildFace(m: RuinMesh, p: SleeperFaceParams, c: RuinContext): void {
  const R = p.width / 2;
  const low = p.mouth ? -0.5 : -1.3;
  const K = R * p.out;
  const z = (x: number, y: number): number => {
    const ax = Math.abs(x);
    const jaw = y < -0.2 ? 1 - 0.34 * smoothstep(-0.2, -1.3, y) * (p.mouth ? 0 : 1) : 1;
    const e = (x / (0.95 * jaw)) ** 2 + (y > 0 ? (y / 1.28) ** 2 : p.mouth ? 0 : (y / 1.33) ** 2);
    let h = Math.sqrt(Math.max(0, 1 - e)) * 0.62;
    const lid = 1 - ((ax - 0.4) / 0.27) ** 2 - ((y - 0.19) / 0.15) ** 2;
    h += 0.1 * bump(y - 0.47 + 0.16 * ax * ax, 0.09) * smoothstep(0.85, 0.45, ax) * (0.55 + 0.45 * smoothstep(0, 0.12, ax));
    h -= 0.15 * bump(ax - 0.4, 0.24) * bump(y - 0.19, 0.19);
    if (lid > 0) h += 0.15 * Math.sqrt(lid);
    const lash = 0.1 - 0.07 * (1 - ((ax - 0.4) / 0.27) ** 2);
    if (Math.abs(ax - 0.4) < 0.29) h -= 0.09 * bump(y - lash, 0.028);
    const nose = smoothstep(0.42, 0.2, y) * smoothstep(-0.3, -0.22, y);
    h += (0.12 + 0.2 * smoothstep(0.4, -0.2, y)) * nose * bump(x, 0.1 + 0.09 * smoothstep(0.1, -0.22, y));
    h += 0.05 * bump(ax - 0.55, 0.18) * bump(y + 0.12, 0.2);
    if (!p.mouth) h += (0.08 * bump(y + 0.5, 0.06) + 0.09 * bump(y + 0.66, 0.07) - 0.06 * bump(y + 0.575, 0.025)) * bump(x, 0.24) + 0.09 * bump(x, 0.2) * bump(y + 1.02, 0.15);
    return h;
  };
  const Y = (y: number): number => (y - low) * R;
  const nx = c.detail === 0 ? 18 : 30;
  const ny = c.detail === 0 ? 20 : p.mouth ? 34 : 44;
  field(m, 'core', -0.98 * R, 0.98 * R, 0, Y(1.27), nx, ny, (x, y) => Math.max(0, z(x / R, y / R + low)) * K);
  if (p.mouth) {
    // 上唇接門楣：往下收回牆面，不留水平面。
    const n = 14;
    const line = (dy: number, k: number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => {
      const x = lerp(-0.96, 0.96, i / n);
      return [x * R, dy, Math.max(0, z(x, low)) * K * k];
    });
    loft(m, 'core', [line(-R * 0.2, 0.02), line(-R * 0.09, 0.72), line(0, 1)], { open: true, solid: false, crease: 50 });
  }
  // 頭巾：兩側垂直的管，往上合成六角冠。
  const n = 9;
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const x = s * R * (0.98 + i * 0.13);
    const top = Y(1.02 - i * 0.2);
    const r = R * 0.075;
    const d = K * (0.34 - i * 0.07);
    const ring = (y: number, k: number): V3[] => ([[-1, 0], [-0.75, 0.75], [0, 1], [0.75, 0.75], [1, 0]] as const).map(([a, b]): V3 => [x + a * r * k, y, b * d * k]);
    loft(m, 'stone', [ring(p.mouth ? -R * 0.1 : R * 0.2 * (i + 1), 0.4), ring(R * 0.3 + i * R * 0.12, 1), ring(top, 1), ring(top + r * 2.2, 0.15)], { open: true, solid: false, crease: 55 });
  }
  const crown = (k: number, zz: number): V3[] => Array.from({ length: n }, (_, i): V3 => {
    const a = lerp(-0.92, 0.92, i / (n - 1)) * 1.35;
    return [-Math.sin(a) * R * k, Y(0.12) + Math.cos(a) * R * 1.12 * k, zz * K];
  });
  loft(m, 'stone', [crown(1.3, 0), crown(1.24, 0.3), crown(1.08, 0.46), crown(0.98, 0.42), crown(0.93, 0.08)], { open: true, solid: false, crease: 34 });
  bandStrip(m, crown(1.105, 0.465).reverse(), crown(1.225, 0.325).reverse(), R * 0.13, 2, false);
  // 冠上的冰與雪。
  if (c.detail > 0) {
    snowLip(m, -R * 0.5, R * 0.5, Y(1.22) + R * 0.16, K * 0.3, R * 0.14);
    fringe(m, [-R * 0.62, Y(0.93), K * 0.44], [R * 0.62, Y(0.93), K * 0.44], 0, 1, c.rng);
    for (const s of [-1, 1]) fringe(m, [s * R * 0.72, Y(0.42), K * 0.4], [s * R * 0.98, Y(0.25), K * 0.22], 5, R * 0.3, c.rng);
  }
}

// ── 巨眼 ────────────────────────────────────────────────

export type SleepEyeParams = { width: number; /** 睜開多少（0 = 閉著）。 */ open: number; /** 凍住的眼淚往下多長（m）。 */ tears: number; depth: number };

function buildEye(m: RuinMesh, p: SleepEyeParams, c: RuinContext): void {
  const R = p.width / 2;
  const D = p.depth;
  const h = 0.46;
  const nx = c.detail === 0 ? 16 : 26;
  const almond = (x: number): number => h * Math.max(0, 1 - x * x) ** 0.8;
  // 上眼瞼的下緣與下眼瞼的上緣。
  const lower = (x: number): number => -0.2 * Math.max(0, 1 - x * x);
  const upper = (x: number): number => lower(x) + p.open * 0.46 * Math.max(0, 1 - x * x) ** 0.7;
  const ball = (x: number, y: number): number => Math.sqrt(Math.max(0, 1 - x * x * 0.96 - (y / 0.62) ** 2));
  const rows = (f: (x: number, t: number) => V3, ts: readonly number[]): V3[][] => ts.map((t) => Array.from({ length: nx + 1 }, (_, i) => f(lerp(-1, 1, i / nx), t)));
  const flatOf = (x: number): number => Math.min(1, (1 - x * x) * 3);
  loft(m, 'core', rows((x, t) => {
    const y = lerp(upper(x), almond(x) * 1.02, t);
    return [x * R, y * R, D * (0.35 + 0.65 * ball(x, y)) * flatOf(x)];
  }, [0, 0.12, 0.45, 0.8, 1]), { open: true, solid: false, crease: 60 });
  loft(m, 'core', rows((x, t) => {
    const y = lerp(-almond(x) * 1.02, lower(x), t);
    return [x * R, y * R, D * (0.3 + 0.5 * ball(x, y)) * flatOf(x)];
  }, [0, 0.4, 0.85, 1]), { open: true, solid: false, crease: 60 });
  // 眉弓與眼袋：外圈兩道厚邊，收回牆面。
  for (const [s, a, b, k] of [[1, 1.02, 1.5, 1], [-1, 1.02, 1.42, 0.7]] as const) {
    const line = (q: number, z: number): V3[] => Array.from({ length: nx + 1 }, (_, i): V3 => {
      const x = lerp(-1, 1, i / nx);
      return [x * R * (1 + (q - 1) * 0.35), s * (almond(x) * q + (q - 1) * 0.12) * R, z * D * Math.max(0.06, flatOf(x))];
    });
    const L = [line(a, 0.3), line(lerp(a, b, 0.25), 0.62 * k), line(lerp(a, b, 0.55), 0.7 * k), line(b, 0.02)];
    loft(m, 'stone', s > 0 ? L : L.reverse(), { open: true, solid: false, crease: 45 });
  }
  if (p.open > 0.05) {
    loft(m, 'molten', rows((x, t) => [x * R * 0.97, lerp(lower(x), upper(x), t) * R, D * 0.34 * flatOf(x)], [0, 1]), { open: true, solid: false });
    const r = Math.min(0.2, p.open * 0.22) * R;
    lathe(m, 'slag', [[r, 0], [r * 0.9, D * 0.06], [0.01, D * 0.08]], 10, { frame: { o: [0, lerp(lower(0), upper(0), 0.5) * R, D * 0.35], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false });
  } else loft(m, 'shade', rows((x, t) => [x * R * 0.96, (lower(x) + lerp(-0.035, 0.012, t) * flatOf(x)) * R, D * (0.34 + 0.64 * ball(x, lower(x))) * flatOf(x)], [0, 1]), { open: true, solid: false });
  // 睫毛的六角短刺：閉眼的方向。
  if (c.detail > 0) for (let i = 0; i < 9; i++) {
    const x = lerp(-0.72, 0.72, i / 8);
    const y = lower(x) - 0.02;
    const z = D * (0.3 + 0.5 * ball(x, y));
    boxOf(m, 'stone', [-0.012 * R, -R * 0.11, -0.04], [0.012 * R, 0, D * 0.12], { bevel: 0, frame: frame([x * R, y * R, z], 0, 0, -x * 26), skip: ['-z'] });
  }
  if (p.tears > 0) for (const [x, w, l] of [[-0.42, 0.16, 0.7], [0.05, 0.24, 1], [0.5, 0.13, 0.55]] as const) strands(m, c, x * R, w * R, -almond(x) * R * 0.92, p.tears * l, 0.3, 3);
}

// ── 凍結瀑布 ────────────────────────────────────────────

/** 一束往下掛的冰：半圓的長錐，靠牆。 */
function strands(m: RuinMesh, c: RuinContext, x: number, w: number, y: number, L: number, d: number, n: number, free = false): void {
  const { rng } = c;
  const s = c.detail === 0 ? 5 : 7;
  for (let i = 0; i < n; i++) {
    const cx = x + (n > 1 ? lerp(-0.5, 0.5, i / (n - 1)) : 0) * w * 0.8;
    const k = 1 - Math.abs((n > 1 ? i / (n - 1) : 0.5) - 0.5) * 0.9;
    const l = L * lerp(0.55, 1, k) * rng.range(0.8, 1);
    const r = Math.max((w / n) * rng.range(0.55, 0.8), 0.07);
    const dd = Math.min(d * rng.range(0.65, 1), free ? 99 : d);
    const ph = rng.range(0, 6);
    const ring = (t: number): V3[] => {
      const e = (1 - t) ** 0.55 * (0.9 + 0.16 * Math.sin(t * 19 + ph));
      const yy = y - l * t;
      const xx = cx + Math.sin(t * 4 + ph) * r * 0.25;
      if (free) return Array.from({ length: s + 1 }, (_, j): V3 => {
        const a = (j / (s + 1)) * TAU;
        return [xx + Math.cos(a) * r * Math.max(0.03, e), yy, Math.sin(a) * dd * Math.max(0.03, e)];
      });
      return Array.from({ length: s }, (_, j): V3 => {
        const a = Math.PI * (1 - j / (s - 1));
        return [xx + Math.cos(a) * r * Math.max(0.04, e), yy, Math.sin(a) * dd * Math.max(0.04, e)];
      });
    };
    const rows = c.detail === 0 ? 4 : clamp(Math.round(l / 1.6), 4, 8);
    const R = Array.from({ length: rows + 1 }, (_, j) => ring(j / rows));
    if (free) loft(m, 'ice', R, { crease: 55, capA: false });
    else loft(m, 'ice', R.reverse(), { open: true, solid: false, crease: 55 });
  }
}

export type IceFallParams = { width: number; length: number; depth: number; /** 懸空的（兩面都看得到）。 */ free: boolean };

/** 凍結的瀑布：原點在上緣中央，往下掛 length；上緣翻過邊的冰與積雪。 */
function buildIceFall(m: RuinMesh, p: IceFallParams, c: RuinContext): void {
  const W = p.width;
  const D = p.depth;
  const n = clamp(Math.round(W / 1.15), 3, c.detail === 0 ? 7 : 13);
  strands(m, c, 0, W, 0, p.length, D, n, p.free);
  strands(m, c, 0, W * 0.8, 0, p.length * 0.45, D * (p.free ? 1.3 : 1), Math.max(2, Math.round(n * 0.5)), p.free);
  // 上緣：冰從牆頂翻下來。
  const k = clamp(Math.round(W / 1.2), 3, 12);
  const rings: V3[][] = [];
  for (let i = 0; i <= k; i++) {
    const t = i / k;
    const e = Math.max(0.12, Math.sin(Math.PI * t) ** 0.4);
    const x = lerp(-W / 2, W / 2, t);
    const b = p.free ? -D * e : 0;
    rings.push([[x, -0.5 * e, b], [x, 0.2 * e, b], [x, 0.55 * e, (b + D * e) / 2], [x, 0.12 * e, D * e], [x, -0.7 * e, D * e * 0.92]]);
  }
  loft(m, 'ice', rings, { crease: 60, ...(p.free ? {} : { open: true, solid: false }) });
}

// ── 冰封圓窗 ────────────────────────────────────────────

export type IceWindowParams = { radius: number; /** 橫向拉長幾倍。 */ wide: number; /** hand 手掌／guard 人影／ship 沉船／none。 */ content: string; depth: number };

/** 圓形的厚石框，裡面是發光的冰，冰裡有一個影子。原點在圓心下方 radius（框的底）。 */
function buildIceWindow(m: RuinMesh, p: IceWindowParams, c: RuinContext): void {
  const R = p.radius;
  const n = c.detail === 0 ? 16 : 28;
  const d = p.depth;
  const ring = (k: number, z: number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => {
    const a = (i / n) * TAU;
    const e = R * k;
    return [Math.cos(a) * (e + R * (p.wide - 1)), R + Math.sin(a) * e, z];
  });
  loft(m, 'stone', [ring(1.16, 0), ring(1.14, d * 0.7), ring(1.05, d), ring(0.96, d), ring(0.93, d * 0.6), ring(0.88, d * 0.6), ring(0.85, d * 0.86), ring(0.81, 0.04)], { open: true, solid: false, crease: 30 });
  bandStrip(m, ring(1.035, d + 0.012), ring(0.965, d + 0.012), R * 0.085, c.seed % 6, true);
  // 冰面：中央微微鼓起，放射的分塊讓視差的霧斑有層次。
  const disc = (k: number, z: number): V3[] => ring(0.84 * k, z);
  loft(m, 'molten', [disc(1, 0.03), disc(0.6, 0.05), disc(0.02, 0.06)], { open: true, solid: false, crease: 80 });
  const z0 = 0.07;
  if (p.content === 'hand') {
    // 按在冰上的手掌：壓扁的立體手。
    const H = R * 1.28;
    m.warp = ([x, y, z]) => [x, y, z0 + clamp(z + 0.02 * H, 0, 1) * 0.12];
    hand(m, H, { wrist: [0.02, (R * 0.3) / H, 0], dir: [0.06, 1, 0], palm: [0, 0, 1], curl: 4, spread: 0.95, thumb: 1 }, 0.96, Math.max(1, c.detail) as Detail, 'slag');
    tube(m, 'slag', [[-0.1 * R, 0.02 * R, 0], [0.02 * H, R * 0.42, 0]], (t) => R * (0.3 - 0.1 * t), 10);
    m.warp = null;
  } else if (p.content === 'guard') {
    const h = R * 1.5;
    entombed(m, (x, y) => [x * h, R * 0.22 + y * h, z0]);
  } else if (p.content === 'ship') {
    const w = R * p.wide;
    const at = (x: number, y: number): V2 => [x * w, R + y * R];
    flat(m, 'slag', [at(-0.66, 0.02), at(-0.5, -0.34), at(0.36, -0.42), at(0.7, -0.1), at(0.5, 0.0), at(0.1, -0.02)], z0);
    flat(m, 'slag', [at(-0.3, -0.05), at(0.14, -0.05), at(0.08, 0.2), at(-0.24, 0.24)], z0 + 0.01);
    for (const [x, y, t] of [[-0.12, 0.66, -7], [0.2, 0.4, -7]] as const) plainBox(m, 'slag', [-0.02 * w, 0, 0], [0.02 * w, y * R, 0.02], frame([x * w, R - 0.05 * R, z0], 0, 0, t));
  }
  // 冰從框的下緣漫出來，上緣掛著冰柱。
  const w = R * (p.wide - 1 + 0.72);
  icePatch(m, -w, w, R * 0.12, R * 0.5, Math.min(d * 0.95, 0.5), c.rng, c.detail === 0 ? 6 : 11);
  fringe(m, [-w * 0.75, R * 1.66, d * 0.7], [w * 0.75, R * 1.66, d * 0.7], c.detail === 0 ? 6 : 13, R * 0.24, c.rng);
}

// ── 石棺 ────────────────────────────────────────────────

export type CasketParams = { length: number; width: number; height: number; /** rest 平放／hang 直立懸吊／open 蓋子滑開。 */ state: string; /** 鎖鏈往上多長（m）。 */ chain: number; lit: boolean };

/** 大石棺：六角的棺形，蓋上是沉睡的人像。平放時長邊沿 x、頭在 −x；懸吊時頭在上、正面 +z。 */
function buildCasket(m: RuinMesh, p: CasketParams, c: RuinContext): void {
  const L = p.length;
  const W = p.width / 2;
  const H = p.height;
  const hang = p.state === 'hang';
  // 棺的座標：l = 從頭到腳（0–1）、w 橫向、h 厚度（底 → 蓋）。
  const at = (l: number, w: number, h: number): V3 => (hang ? [w, L * (1 - l), h - H / 2] : [(l - 0.5) * L, h, -w]);
  const plan: readonly V2[] = [[0, 0.56], [0.25, 1], [1, 0.5], [1, -0.5], [0.25, -1], [0, -0.56]];
  const ring = (e: number, h: number): V3[] => plan.map(([l, w]) => at(clamp(l, -1, 2) + ((l < 0.5 ? (l === 0 ? -1 : 0) : 1) * e) / L, w * W + Math.sign(w) * e, h));
  const lid = H * 0.72;
  loft(m, 'stone', [ring(0.1, 0), ring(0.1, H * 0.1), ring(0, H * 0.16), ring(0, lid - 0.08), ring(0.1, lid - 0.02), ring(0.1, lid)], { crease: 26, capB: false });
  if (p.state === 'open') {
    loft(m, 'molten', [ring(-0.12, lid - 0.4), ring(-0.12, lid - 0.1)], {});
    loft(m, 'stone', [ring(-0.14, lid - 0.35), ring(-0.14, lid + 0.02), ring(0.1, lid)], { capA: false, capB: false, solid: false, crease: 26 });
    // 滑到一側、斜靠著的蓋。
    const g = frame([0, lid * 0.5, W + 0.36], 0, 62, 0);
    loft(m, 'stone', [[0, 0], [0, 0.18], [-0.12, 0.3]].map(([e, h]) => plan.map(([l, w]) => toFrame(g, (l - 0.5) * L * 0.98, h!, -(w * W * 0.96 + Math.sign(w) * e!)))), { crease: 26 });
  } else {
    loft(m, 'stone', [ring(0.1, lid), ring(0.02, lid + H * 0.1), ring(-0.12, lid + H * 0.14), plan.map(([l, w]) => at(lerp(0.5, l, 0.8), w * W * 0.02, lid + H * 0.12 + W * 0.42))], { capA: false, crease: 26 });
    // 蓋上的人像。
    const s = L * 0.86;
    const k = Math.min(1, (W * 0.8) / (0.2 * s));
    robed(m, { at: (x, y, z) => at(0.93 - y * 0.86, -x * s * k, lid + H * 0.08 + Math.max(0, W - Math.abs(x) * s * k) * 0.44 + Math.max(-0.02, z) * s * 0.55), sides: c.detail === 0 ? 10 : 20, bow: 0, void: false, arms: false });
  }
  for (const s of [-1, 1]) {
    // 棺側的晶紋帶（發光的那條標出它還沒被忘記）。
    const h = H * 0.3;
    const line = (dh: number): V3[] => [at(0.28, s * (W * 0.98 + 0.015), H * 0.42 + dh), at(0.98, s * (W * 0.51 + 0.015), H * 0.42 + dh)];
    const [lo, hi] = [line(-h / 2), line(h / 2)];
    bandStrip(m, s > 0 ? lo.reverse() : lo, s > 0 ? hi.reverse() : hi, h, c.seed + s + 1, p.lit);
  }
  if (p.chain > 0) {
    const pts: [V3, V3][] = hang ? [[[-W * 0.4, L, 0], [-W * 0.7, L + p.chain, 0]], [[W * 0.4, L, 0], [W * 0.7, L + p.chain, 0]]] : ([[-0.38, 1], [-0.38, -1], [0.42, 1], [0.42, -1]] as const).map(([x, z]): [V3, V3] => [[x * L, H * 0.6, z * W * 0.92], [x * L * 1.25, H * 0.6 + p.chain, z * W * 1.6]]);
    for (const [a, b] of pts) chain(m, a, b, clamp(p.length * 0.05, 0.12, 0.4), c.detail);
  }
  if (c.detail > 0) {
    if (hang) fringe(m, [-W * 0.5, 0.05, 0], [W * 0.5, 0.05, 0], 7, L * 0.28, c.rng);
    else if (p.chain > 0) for (const s of [-1, 1]) fringe(m, at(0.05, s * W * 0.6, 0.05), at(0.95, s * W * 0.5, 0.05), Math.round(L * 1.2), H * 0.9, c.rng);
  }
}

/** 鎖鏈：交錯的扁環（遠看是一節一節）。 */
function chain(m: RuinMesh, a: V3, b: V3, r: number, detail: number): void {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = clamp(Math.round(L / (r * 4)), 2, detail === 0 ? 6 : 16);
  rod(m, 'steel', a, b, r * 0.34, 4);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const o: V3 = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    boxOf(m, 'steel', [-r, -r * 1.3, -r * 0.3], [r, r * 1.3, r * 0.3], { bevel: r * 0.25, frame: frame(o, i % 2 ? 90 : 0) });
  }
}

// ── 抬棺隊伍 ────────────────────────────────────────────

export type CortegeParams = { length: number; height: number; depth: number; /** 往哪一邊走（+1 = 構件的 +x）。 */ dir: number };

/** 牆上的抬棺浮雕：每 1.9 倍身高一組，四個人扛一具石棺；底下一條晶紋帶。 */
function buildCortege(m: RuinMesh, p: CortegeParams, c: RuinContext): void {
  const L = p.length;
  const D = p.depth;
  const h = p.height * 0.8;
  const s = p.dir < 0 ? -1 : 1;
  const y0 = p.height * 0.1;
  loft(m, 'stone', [[-0.02, 0], [0.04, D], [y0 * 0.58, D], [y0, D * 0.1]].map(([y, z]) => [[-L / 2, y!, z!], [L / 2, y!, z!]] as V3[]), { open: true, solid: false, crease: 30 });
  loft(m, 'stone', [[p.height * 0.97, 0.01], [p.height * 0.985, D], [p.height * 1.0, D], [p.height * 1.0 + D * 0.42, 0.01]].map(([y, z]) => [[-L / 2, y!, z!], [L / 2, y!, z!]] as V3[]), { open: true, solid: false, crease: 30 });
  // 隊伍走在冰裡：淺色的人、深色的底。
  flat(m, 'slag', [[-L / 2, y0 * 0.6], [L / 2, y0 * 0.6], [L / 2, p.height * 0.98], [-L / 2, p.height * 0.98]], 0.012);
  const pitch = h * 1.75;
  const n = Math.max(1, Math.floor(L / pitch));
  for (let i = 0; i < n; i++) {
    const cx = -((n - 1) / 2) * pitch + pitch * i;
    for (let k = 0; k < 4; k++) {
      const x = cx + (k - 1.5) * h * 0.36;
      const hh = h * (0.9 + 0.035 * ((k + i) % 2));
      // 側身往前走：身體往前傾、下襬拖在後面。
      robed(m, { at: (a, y, z) => [x + s * (z * 1.02 * hh + y * hh * 0.09 - (1 - y) ** 2 * 0.09 * hh), y0 + y * hh, 0.01 + D * (y > 0.8 ? clamp(0.74 + a * s * 2.9, 0, 1) : clamp(0.42 + a * s * 2.9, 0, 0.88))], slot: 'core', sides: c.detail === 0 ? 7 : 10, void: false, arms: false, bow: 1 });
    }
    // 肩上的棺：六角的側面。
    const y = y0 + h * 0.6;
    const w = h * 0.78;
    const side = (e: number, z: number): V3[] => ([[w + e, y - e * 0.4], [w * 0.92 + e, y + h * 0.2 + e], [-w * 0.55 - e, y + h * 0.24 + e], [-w - e, y + h * 0.13], [-w - e, y - e * 0.4]] as const).map(([a, b]): V3 => [cx + s * a, b, z]);
    const R = [side(0.06 + D * 0.24, 0), side(0.05, D * 0.5), side(-0.02, D * 0.62), side(-h * 0.03, D * 0.62)];
    loft(m, 'core', s > 0 ? R : R.map((q) => q.reverse()), { open: true, solid: false, crease: 28 });
    flat(m, 'core', (s > 0 ? side(-h * 0.03, 0) : side(-h * 0.03, 0).reverse()).map(([a, b]): V2 => [a, b]), D * 0.62);
    bandPanel(m, { ...IDENTITY, o: [cx, y + h * 0.165, D * 0.62 + 0.012] }, h * 1.2, h * 0.1, (c.seed + i) % 6, i === n >> 1);
  }
}

// ── 守陵像 ──────────────────────────────────────────────

export type VigilParams = { height: number; dia: number; pose: string; /** 台座高（佔全高）。 */ plinth: number; /** both 兩手交疊／left 只有一隻手（另一隻由 giantArm 接）。 */ arms: string };

/** 無臉的守陵像：剛好罩住一根圓柱狀的碰撞體（dia），六角台座。正面 +z。 */
function buildVigil(m: RuinMesh, p: VigilParams, c: RuinContext): void {
  const R = p.dia / 2;
  const y0 = Math.max(p.height * p.plinth, R * 0.3);
  const h = p.height - y0;
  const pose = p.pose === 'stand' ? 'stand' : p.pose === 'sit' ? 'sit' : 'kneel';
  lathe(m, 'stone', [[R * 1.13, 0], [R * 1.13, y0 * 0.3], [R * 1.02, y0 * 0.5], [R * 1.02, y0 * 0.8], [R * 1.1, y0 * 0.9], [R * 1.1, y0], [R * 0.6, y0 + R * 0.22]], 6, { crease: 26, capA: false, capB: false });
  const half = pose === 'stand' ? 0.2 : pose === 'sit' ? 0.24 : 0.36;
  const k = Math.min(1.6, (R * 1.03) / (half * h));
  const n = c.detail === 0 ? 12 : 26;
  robed(m, { at: (x, y, z) => [x * h * k, y0 + y * h, z * h * k - (pose === 'kneel' ? 0.05 * h * k : pose === 'sit' ? 0.1 * h * k : 0)], slot: 'core', sides: n, pose, bow: 1, ...(p.arms === 'left' ? { arms: 'left' as const } : {}) });
  // 兩肩與膝上的雪、台座前的晶紋。
  for (let i = 0; i < 3; i++) {
    const f = frame([0, y0 * 0.6, 0], 30 + 60 * (i - 1) - 30);
    bandPanel(m, { o: toFrame(f, 0, 0, R * 1.02 * 0.866 + 0.015), x: f.x, y: f.y, z: f.z }, Math.floor(R / (y0 * 0.34)) * y0 * 0.34 || R, y0 * 0.34, (c.seed + i) % 6, i === 1);
  }
  if (c.detail > 0) lathe(m, 'ice', [[R * 1.18, 0], [R * 1.1, y0 * 0.6], [R * 1.02, y0 * 1.5], [R * 0.7, y0 * 2]], 9, { capA: false, capB: false, crease: 28, phase: c.rng.float() });
  m.solid([-R * 0.9, 0, -R * 0.9], [R * 0.9, p.height * 0.8, R * 0.9]);
}

// ── 合攏的手 ────────────────────────────────────────────

export type PrayHandsParams = { height: number };

/** 從袖口伸出、指尖合攏的一雙手。 */
function buildHands(m: RuinMesh, p: PrayHandsParams, c: RuinContext): void {
  const H = p.height;
  const d = Math.max(1, c.detail) as Detail;
  const S = H / 1.32;
  // 拇指收在掌緣，不往外翹。
  m.warp = ([x, y, z]) => [x, y, Math.abs(z) < 0.27 * S ? z : Math.sign(z) * (0.27 * S + (Math.abs(z) - 0.27 * S) * 0.25)];
  for (const s of [-1, 1]) hand(m, S, { wrist: [s * 0.14, 0.32, 0], dir: [-s * 0.085, 1, 0], palm: [-s, 0, 0], curl: 1.5, spread: 0.12, thumb: s > 0 ? 1 : -1 }, 1, d);
  m.warp = null;
  for (const s of [-1, 1]) {
    const g = frame([s * 0.17 * S, 0, 0], 0, 0, s * 4);
    const ring = (y: number, a: number, b: number): V3[] => Array.from({ length: 12 }, (_, i): V3 => {
      const t = (i / 12) * TAU;
      const k = 1 + (i % 2 ? -0.06 : 0.05);
      return toFrame(g, Math.cos(t) * a * k * S, y * S, -Math.sin(t) * b * k * S);
    });
    loft(m, 'stone', [ring(0, 0.2, 0.3), ring(0.2, 0.17, 0.27), ring(0.36, 0.155, 0.25), ring(0.4, 0.13, 0.22), ring(0.33, 0.09, 0.16)], { crease: 50 });
    const cuff = (y: number, k: number): V3[] => circle(12, 1, IDENTITY, 0, 0).map(([a, , b]) => toFrame(g, a * 0.172 * k * S, y * S, b * 0.272 * k * S));
    loft(m, 'brass', [cuff(0.2, 1.02), cuff(0.21, 1.07), cuff(0.27, 1.05), cuff(0.28, 0.98)], { capA: false, capB: false });
  }
  if (c.detail > 0) fringe(m, [-0.3 * S, 0.02 * S, 0.27 * S], [0.3 * S, 0.02 * S, 0.27 * S], 6, H * 0.12, c.rng);
}

// ── 前廳的石門 ──────────────────────────────────────────

export type TombGateParams = { /** 門洞的寬與高、整座石門的高。 */ open: number; clear: number; height: number; width: number; depth: number };

/** 門洞上方的兩扇石門：中央一條縫裡有心跳般的光，六道冰鎖從兩側鎖住。 */
function buildGate(m: RuinMesh, p: TombGateParams, c: RuinContext): void {
  const W = p.width / 2;
  const [y0, y1] = [p.clear + 0.5, p.height];
  const D = p.depth;
  const rise = (y1 - y0) * 0.3;
  hexMould(m, 'stone', p.width, 0.02, y1 - rise, rise, [[1.5, 0], [1.2, D * 0.8], [1.02, D], [0.6, D], [0.5, D * 0.62], [0.2, D * 0.62], [0.05, D * 0.8], [0, 0.05]]);
  for (const s of [-1, 1]) {
    // 門扇：三層往中央縮的石板。
    for (const [k, z] of [[1, 0.1], [0.8, 0.18], [0.56, 0.26]] as const) {
      const [a, b] = [0.32 + (1 - k) * 0.35, W * (0.35 + 0.63 * k)];
      const top = (x: number): number => y1 - rise + rise * clamp((W - x) / (W * 0.58), 0, 1);
      const o = y0 + (1 - k) * 1.1;
      const pts: V2[] = [[b, o], [b, top(b) - 0.25 - (1 - k)], [Math.max(a, W * 0.42), top(W * 0.42) - 0.25 - (1 - k)], [a, top(a) - 0.25 - (1 - k)], [a, o]];
      const list = s > 0 ? pts : pts.map(([x, y]): V2 => [-x, y]).reverse();
      const zz = (z / 0.26) * D * 0.75;
      loft(m, k === 1 ? 'stone' : 'core', [list.map(([x, y]): V3 => [x, y, 0.03]), list.map(([x, y]): V3 => [x, y > o + 0.1 ? y - zz * 0.45 : y, zz])], { capA: false, crease: 25 });
    }
    glyphRelief(m, 'brass', { ...IDENTITY, o: [s * W * 0.46, lerp(y0, y1, 0.42), D * 0.76] }, c.warden, s > 0 ? 1 : 3, Math.min(W * 0.5, (y1 - y0) * 0.34), 0.08, c.mirror, 8);
  }
  // 門縫裡的光。
  flat(m, 'bandLive', [[0.34, y0], [0.34, y1 - 0.5], [-0.34, y1 - 0.5], [-0.34, y0]], 0.04, ([x, y]) => [y * 0.8, 2.5 + x]);
  closedEye(m, { ...IDENTITY, o: [0, lerp(y0, y1, 0.5), D * 0.72] }, W * 0.5, 0.22);
  // 六道冰鎖：由外框斜伸到門縫。
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const y = lerp(y0 + 0.7, y1 - rise * 0.6, i / 2);
    const [a, b]: [V3, V3] = [[s * (W + 0.7), y + 0.7, D * 0.7], [s * 0.24, y - 0.1, D * 0.86]];
    tube(m, 'ice', [a, [lerp(a[0], b[0], 0.35), lerp(a[1], b[1], 0.35) + 0.12, D * 0.95], b], (t) => 0.36 - 0.14 * t, 4, { crease: 30 });
    lathe(m, 'ice', [[0.62, 0], [0.5, 0.16], [0.08, 0.3]], 6, { frame: { o: [a[0], a[1], D * 0.72], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, crease: 26, capA: false });
    if (c.detail > 0) fringe(m, [a[0] * 0.85, lerp(a[1], b[1], 0.2) - 0.2, D * 0.9], [b[0] * 1.4, b[1] - 0.12, D * 0.9], 4, 1, c.rng);
  }
}

// ── 長明燈 ──────────────────────────────────────────────

export type TombLampParams = { size: number };

/** 牆上的六角小龕，裡面一碗還亮著的火。原點在龕底中央。 */
function buildLamp(m: RuinMesh, p: TombLampParams, c: RuinContext): void {
  const s = p.size;
  hexMould(m, 'stone', s * 0.72, 0, s * 0.95, s * 0.32, [[0.2 * s, 0], [0.17 * s, 0.16], [0.02, 0.2], [-0.05 * s, 0.03]]);
  flat(m, 'shade', hexOutline(s * 0.72, 0, s * 0.95, s * 0.32, -0.04 * s), 0.02);
  loft(m, 'stone', [[-0.3, 0.02, 0.25], [-0.1, 0.24, 0.55], [0.02, 0.32, 0.62], [0.05, 0.02, 0.6]].map(([y, z, w]) => [[-w! * s, y! * s, 0], [-w! * s * 0.8, y! * s, z! * Math.min(1, s)], [w! * s * 0.8, y! * s, z! * Math.min(1, s)], [w! * s, y! * s, 0]] as V3[]), { open: true, solid: false, crease: 26 });
  const g: Frame = { ...IDENTITY, o: [0, 0.05 * s, 0.17] };
  const r = Math.min(0.15, 0.19 * s);
  lathe(m, 'brass', [[r * 0.4, 0], [r * 0.5, 0.05 * s], [r, 0.16 * s], [r * 1.02, 0.2 * s], [r * 0.8, 0.19 * s]], 8, { frame: g, capA: false, crease: 40 });
  lathe(m, 'lamp', [[r * 0.35, 0.18 * s], [r * 0.62, 0.3 * s], [r * 0.42, 0.46 * s], [r * 0.05, 0.68 * s]], 6, { frame: g, crease: 70 });
  if (c.detail > 0) snowLip(m, -s * 0.36, s * 0.36, s * 1.36, 0.17, 0.12 * s);
}

// ── 獸口噴嘴 ────────────────────────────────────────────

export type MawParams = { radius: number; /** 掛在牆上（獸臉）；否則是地面的井口。 */ wall: boolean; /** 牆上的凸出多少（可跑的牆要淺）。 */ depth: number };

/** 噴口的石造獸口（M7-10）：地面的是一圈往內咬的牙，牆上的是張開的獸臉；閥門的葉片由 VentSystem 畫。 */
function buildMaw(m: RuinMesh, p: MawParams, c: RuinContext): void {
  const R = p.radius;
  if (!p.wall) {
    // 整圈高 ≤ 0.12 m：踩得過去。
    lathe(m, 'stone', [[R * 1.32, 0.005], [R * 1.26, 0.09], [R * 1.02, 0.12], [R * 0.9, 0.05], [R * 0.88, 0.01]], 6, { capA: false, capB: false, crease: 26, phase: 0.5 });
    m.group('shade', () => {
      const q = circle(12, R * 0.9, IDENTITY, 0, 0.022);
      q.forEach((a, i) => m.tri([0, 0.022, 0], a, q[(i + 1) % 12]!));
    }, { solid: false });
    for (let i = 0; i < 12; i++) {
      const f = frame([0, 0, 0], i * 30);
      const w = R * 0.15;
      m.group('stone', () => {
        const [a, b, t, u]: V3[] = [toFrame(f, -w, 0.03, R * 0.98), toFrame(f, w, 0.03, R * 0.98), toFrame(f, 0, 0.05, R * (i % 2 ? 0.62 : 0.74)), toFrame(f, 0, 0.13, R * 0.96)] as V3[];
        m.tri(a!, u!, t!);
        m.tri(u!, b!, t!);
        m.tri(b!, u!, a!);
      }, { solid: false, crease: 20 });
    }
    return;
  }
  // 牆上：原點在噴嘴中心，z = 0 是牆面。
  const f = p.depth;
  const o = (k: number, z: number, lift = 0): V3[] => Array.from({ length: 13 }, (_, i): V3 => {
    const a = (i / 12) * TAU;
    return [Math.cos(a) * R * k * 1.1, Math.sin(a) * R * k * 0.86 + lift * R, z];
  });
  loft(m, 'stone', [o(1.75, 0, 0.12), o(1.62, f * 0.7, 0.1), o(1.28, f, 0.03), o(1.04, f * 0.95), o(0.96, 0.05)], { open: true, solid: false, crease: 34 });
  flat(m, 'shade', o(0.97, 0).slice(0, 12).map(([x, y]): V2 => [x, y]), 0.03);
  for (const s of [-1, 1]) {
    closedEye(m, { ...frame([s * R * 0.72, R * 1.28, f * 0.55], 0, 0, s * 16) }, R * 0.8, f * 0.33);
    for (const [x, up, l] of [[0.32, 1, 0.52], [0.66, 1, 0.3], [0.45, -1, 0.34]] as const) {
      const y = up * R * 0.86 * Math.sqrt(1 - (x / 1.1) ** 2);
      m.group('stone', () => {
        const [a, b, k, t]: V3[] = [[s * x * R - R * 0.11, y, f * 0.4], [s * x * R + R * 0.11, y, f * 0.4], [s * x * R, y, f * 0.98], [s * x * R, y - up * R * l, f * 0.62]];
        const q = up > 0 ? [a!, t!, k!, k!, t!, b!] : [a!, k!, t!, k!, b!, t!];
        m.tri(q[0]!, q[1]!, q[2]!);
        m.tri(q[3]!, q[4]!, q[5]!);
      }, { solid: false, crease: 20 });
    }
  }
}

// ── 光井 ────────────────────────────────────────────────

export type GlowWellParams = { radius: number };

/** 地面的六角井：石圈、格柵，下面有光（踩得過去，整件 ≤ 0.1 m）。不是冰面，所以用格柵蓋住。 */
function buildWell(m: RuinMesh, p: GlowWellParams, c: RuinContext): void {
  const R = p.radius;
  const hex = (k: number, y: number): V3[] => circle(6, R * k, IDENTITY, 0, y);
  loft(m, 'stone', [hex(1.18, 0.005), hex(1.15, 0.06), hex(1.0, 0.08), hex(0.94, 0.02)], { capA: false, capB: false, crease: 24 });
  const lip = [hex(1.13, 0.068), hex(1.03, 0.082)];
  bandStrip(m, [...lip[0]!, lip[0]![0]!], [...lip[1]!, lip[1]![0]!], R * 0.1, c.seed % 6, true);
  m.group('molten', () => {
    const q = hex(0.95, 0.012);
    q.forEach((a, i) => m.tri([0, 0.012, 0], a, q[(i + 1) % 6]!));
  }, { solid: false });
  for (let k = 0; k < 3; k++) {
    const f = frame([0, 0, 0], 30 + k * 60);
    for (let i = -2; i <= 2; i++) {
      const x = i * R * 0.32;
      const l = Math.min(R * 0.94, (R * 0.866 - Math.abs(x)) / 0.577 + R * 0.05) * 0.9;
      plainBox(m, 'steel', [x - R * 0.024, 0.014, -l], [x + R * 0.024, 0.05 + k * 0.006, l], f, ['-y']);
    }
  }
}

// ── 冰棺柱（冷卻槽的外衣）───────────────────────────────

export type ReliquaryParams = { dia: number; height: number; /** 頂蓋的高與外擴。 */ cap: number; flare: number; /** figure 冰裡的黑影／statue 半埋在冰裡的跪像，外圍八根音管／lit 只有光。 */ content: string };

/** 原本的冷卻槽：外形剛好是同一個圓柱。冰裡封著人，或是一尊跪像頂著石蓋；儲槽的管線接在蓋上。 */
function buildReliquary(m: RuinMesh, p: ReliquaryParams, c: RuinContext): void {
  const R = p.dia / 2;
  const y1 = p.height - p.cap;
  const n = c.detail === 0 ? 10 : 16;
  const base = Math.min(0.9, p.height * 0.14);
  lathe(m, 'stone', [[R + 0.2, 0], [R + 0.2, base * 0.5], [R + 0.08, base * 0.7], [R + 0.06, base], [R * 0.9, base + 0.05]], n, { capA: false, capB: false, crease: 26 });
  const top = R + p.flare;
  lathe(m, 'stone', [[R * 0.9, y1 - 0.5], [R + 0.05, y1 - 0.42], [R + 0.05, y1 - 0.2], [top, y1], [top + 0.04, y1 + p.cap * 0.5], [top, p.height]], n, { capA: true, crease: 26 });
  if (p.content === 'statue') {
    const ice = Math.max(2, p.height * 0.24);
    const k = 10;
    // 冰面的上緣參差不齊。
    const line = (r: number, y: (i: number) => number): V3[] => Array.from({ length: k * 2 }, (_, i): V3 => {
      const a = (i / (k * 2)) * TAU;
      return [Math.cos(a) * r, y(i), -Math.sin(a) * r];
    });
    const peak = Array.from({ length: k * 2 }, (_, i) => ice + (i % 2 ? c.rng.range(-0.3, 0.1) : c.rng.range(0.2, 0.9)));
    loft(m, 'ice', [line(R * 0.99, () => base - 0.1), line(R * 0.97, () => ice * 0.6), line(R * 0.93, (i) => peak[i]!), line(R * 0.3, () => ice - 0.4)], { capA: false, crease: 34 });
    const h = y1 - 0.45 - base;
    const w = Math.min(1.5, (R * 0.86) / (0.36 * h));
    robed(m, { at: (x, y, z) => [x * h * w, base + y * h, z * h * w - 0.05 * h * w], slot: 'core', sides: c.detail === 0 ? 12 : 24, pose: 'kneel', bow: 1 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      lathe(m, 'stone', [[R * 0.055, ice * 0.5], [R * 0.055, y1 - 0.4]], 5, { frame: { ...IDENTITY, o: [Math.cos(a) * R * 0.93, 0, Math.sin(a) * R * 0.93] }, capA: false, capB: false, crease: 70 });
    }
  } else {
    lathe(m, 'molten', [[R * 0.95, base], [R * 0.97, lerp(base, y1, 0.3)], [R * 0.96, lerp(base, y1, 0.7)], [R * 0.95, y1 - 0.4]], n, { capA: false, capB: false, crease: 70 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const f: Frame = { ...IDENTITY, o: [Math.cos(a) * R * 0.96, 0, Math.sin(a) * R * 0.96] };
      lathe(m, 'stone', [[R * 0.09, base * 0.8], [R * 0.09, y1 - 0.3]], 5, { frame: f, capA: false, capB: false, crease: 70 });
      lathe(m, 'ice', [[Math.min(0.3, R * 0.2), base * 0.8], [Math.min(0.24, R * 0.16), base + (y1 - base) * 0.12], [R * 0.1, base + (y1 - base) * 0.3]], 5, { frame: f, capA: false, capB: false, crease: 28, phase: i * 0.4 });
    }
    // 前後各一個影子（從兩邊都看得到）。
    if (p.content === 'figure') for (const s of [1, -1]) {
      const h = (y1 - base) * 0.86;
      const w = Math.min(1.35, (R * 0.8) / (0.2 * h));
      entombed(m, (x, y) => {
        // 兩側貼著圓柱彎過去；中線另外鼓出一點，寬的那幾排才不會切進冰裡。
        const xx = x * h * w;
        return [xx * s, base + 0.1 + y * h, s * (Math.sqrt(Math.max(0, R * R - xx * xx)) + 0.03)];
      });
    }
  }
  if (c.detail > 0) for (let i = 0; i < 6; i++) {
    const [a, b] = [(i / 6) * TAU, ((i + 0.8) / 6) * TAU];
    fringe(m, [Math.cos(a) * (top - 0.02), y1 + 0.02, Math.sin(a) * (top - 0.02)], [Math.cos(b) * (top - 0.02), y1 + 0.02, Math.sin(b) * (top - 0.02)], 3, Math.min(1.3, p.height * 0.14), c.rng);
  }
  m.solid([-R, 0, -R], [R, p.height, R]);
}

// ── 冰龕 ────────────────────────────────────────────────

export type IceNicheParams = { width: number; height: number; /** guard 人影／flue 一整條往上流的光／empty 只有光（襯在主角背後）。 */ content: string };

/** 貼在柱面或塔面上的六角冰龕。 */
function buildNiche(m: RuinMesh, p: IceNicheParams, c: RuinContext): void {
  const s = p.width * 0.8;
  const rise = s * 0.42;
  const spring = p.height - rise - 0.2;
  hexMould(m, 'stone', s, 0.3, spring, rise, [[p.width * 0.1, 0], [p.width * 0.09, 0.24], [0.02, 0.3], [-0.05, 0.05]]);
  boxOf(m, 'stone', [-p.width / 2, 0, 0], [p.width / 2, 0.32, 0.32], { bevel: 0.05, skip: ['-z'] });
  flat(m, 'molten', hexOutline(s, 0.3, spring, rise, -0.04), 0.03);
  if (p.content === 'guard') {
    const h = Math.min(p.height - 0.9, s * 2.3);
    entombed(m, (x, y) => [x * h, 0.34 + y * h, 0.045]);
  } else if (p.content === 'flue') {
    // 光被兩側的音管夾著往上流，每隔一段一道石箍。
    for (const x of [-0.24, 0.24]) loft(m, 'stone', [[0.32, 0.6], [spring + rise * 0.4, 0.6]].map(([y]) => [[x * s - 0.13, y!, 0.02], [x * s - 0.09, y!, 0.22], [x * s + 0.09, y!, 0.22], [x * s + 0.13, y!, 0.02]] as V3[]), { open: true, solid: false, crease: 40 });
    for (let y = 2.4; y < spring - 1; y += 2.6) boxOf(m, 'stone', [-s / 2, y, 0], [s / 2, y + 0.24, 0.27], { bevel: 0.04, skip: ['-z'] });
  }
  icePatch(m, -s / 2, s / 2, 0.3, 0.3 + Math.min(1.5, p.height * 0.2), 0.28, c.rng, c.detail === 0 ? 4 : 6);
}

// ── 指路的手臂 ──────────────────────────────────────────

export type GiantArmParams = { length: number };

/** 從牆裡伸出、貼著牆指向 +x 的手臂：垂落的袖子與張開的手。 */
function buildArm(m: RuinMesh, p: GiantArmParams, c: RuinContext): void {
  const L = p.length;
  const r = L * 0.13;
  const n = 12;
  const ring = (x: number, a: number, drop: number, z: number): V3[] => Array.from({ length: n }, (_, i): V3 => {
    const t = (i / n) * TAU;
    // 上緣收成稜線（不留能站的平面）。
    const y = Math.sin(t) > 0 ? a * (0.45 * Math.sin(t) + 0.55 * (1 - Math.abs(Math.cos(t)))) : Math.sin(t) * a;
    return [x, y - (y < 0 ? drop : 0), z + Math.cos(t) * a];
  });
  loft(m, 'stone', [ring(0, r * 0.8, r * 0.4, 0), ring(L * 0.2, r * 0.95, r * 1.1, r * 0.5), ring(L * 0.42, r * 1.05, r * 1.9, r * 0.8), ring(L * 0.56, r * 1.12, r * 2.5, r * 0.9), ring(L * 0.57, r * 0.8, r * 1.9, r * 0.9)], { crease: 50 });
  tube(m, 'stone', [[L * 0.5, 0, r * 0.9], [L * 0.66, 0.02, r * 0.95]], r * 0.55, 8);
  hand(m, L, { wrist: [0.64, 0, (r * 0.95) / L], dir: [1, -0.05, 0.03], palm: [0.05, -1, 0.35], curl: 7, spread: 0.3, thumb: -1 }, 0.36, Math.max(1, c.detail) as Detail);
  if (c.detail > 0) fringe(m, [L * 0.2, -r * 1.9, r * 0.6], [L * 0.55, -r * 3.4, r * 0.95], 6, L * 0.16, c.rng);
}

// ── 滑鏟的石碑 ──────────────────────────────────────────

export type PlaqueParams = { size: number };

/** 教學石碑：一個壓低身體滑過冰面的人，底下兩道刮痕。 */
function buildPlaque(m: RuinMesh, p: PlaqueParams, _c: RuinContext): void {
  const s = p.size;
  const o = (e: number, z: number): V3[] => hexOutline(s, 0, s * 0.95, s * 0.25, e).map(([x, y]): V3 => [x, y, z]);
  loft(m, 'stone', [o(0.1 * s, 0), o(0.08 * s, 0.16), o(0, 0.18), o(-0.05 * s, 0.1)], { open: true, solid: false, crease: 26 });
  flat(m, 'stone', hexOutline(s, 0.02, s * 0.95, s * 0.25, -0.05 * s), 0.1);
  const q = (pts: readonly V2[], slot: RuinSlot = 'shade'): void => flat(m, slot, pts.map(([x, y]): V2 => [x * s, y * s]), 0.112);
  // 頭、身體、前伸的腿、撐地的手。
  q(Array.from({ length: 8 }, (_, i): V2 => [-0.16 + Math.cos((i / 8) * TAU) * 0.075, 0.74 + Math.sin((i / 8) * TAU) * 0.075]));
  q([[-0.2, 0.62], [-0.1, 0.36], [0.04, 0.36], [-0.08, 0.64]]);
  q([[-0.08, 0.36], [0.3, 0.27], [0.32, 0.34], [0, 0.47]]);
  q([[-0.22, 0.6], [-0.33, 0.33], [-0.28, 0.31], [-0.14, 0.56]]);
  for (const [a, b, y] of [[-0.36, 0.38, 0.2], [-0.2, 0.34, 0.12]] as const) q([[a, y], [b, y - 0.012], [b, y + 0.012]], 'ice');
}

// ── 可以滑的冰面 ────────────────────────────────────────

export type IceFloorParams = { width: number; depth: number; /** 冰裡看得到沉船的剪影。 */ wreck: boolean };

/** 機關冰面的鑲邊與刮痕（冰本身是 CoolantKit.ice 的薄板）：鑲邊外緣剛好是判定範圍，全區只有會滑的冰有這兩樣。原點 = 冰面中心。 */
function buildIceFloor(m: RuinMesh, p: IceFloorParams, c: RuinContext): void {
  const { rng } = c;
  const [hx, hz] = [p.width / 2, p.depth / 2];
  // 鑲邊：外緣筆直，內緣是參差的霜。
  const side = (f: Frame, h: number, w: number): void => {
    const n = clamp(Math.round((h * 2) / 0.8), 3, c.detail === 0 ? 8 : 30);
    const at = Array.from({ length: n + 1 }, (_, i) => [lerp(-h, h, i / n), i === 0 || i === n ? 0.16 : rng.range(0.14, 0.42)] as const);
    const row = (g: (x: number, d: number) => V3): V3[] => at.map(([x, d]) => g(x, d));
    loft(m, 'snow', [row((x) => toFrame(f, x, 0.004, w)), row((x) => toFrame(f, x, 0.055, w - 0.03)), row((x) => toFrame(f, x, 0.05, w - 0.13)), row((x, d) => toFrame(f, Math.max(-h + d, Math.min(h - d, x)), 0.034, w - 0.13 - d))], { open: true, solid: false, crease: 50 });
  };
  for (const [yaw, h, w] of [[0, hx, hz], [180, hx, hz], [90, hz, hx], [-90, hz, hx]] as const) side(frame([0, 0, 0], yaw), h, w);
  const long = p.depth >= p.width;
  if (p.wreck) {
    // 沉船：俯視的船身（肋骨外露）與斷成兩截的桅杆，畫在冰面以下的位置。
    const [a, b] = [Math.max(hx, hz) * 0.72, Math.min(hx, hz) * 0.42];
    const shape = (pts: readonly V2[]): void => m.group('slag', () => {
      const v = pts.map(([x, y]): V3 => (long ? [y * b, 0.033, x * a] : [x * a, 0.033, -y * b]));
      for (let i = 1; i < v.length - 1; i++) m.tri(v[0]!, v[i]!, v[i + 1]!);
    }, { solid: false });
    const half = (x: number): number => Math.max(0.04, 1 - Math.max(0, x - 0.1) ** 2 * 1.35) * (x < -0.8 ? 0.7 : 1);
    for (const s of [1, -1]) {
      const pts = Array.from({ length: 9 }, (_, i) => lerp(-0.95, 0.96, i / 8));
      for (let i = 0; i < 8; i++) {
        const [x0, x1] = [pts[i]!, pts[i + 1]!];
        const q: V2[] = [[x0, s * half(x0) * 0.82], [x1, s * half(x1) * 0.82], [x1, s * half(x1)], [x0, s * half(x0)]];
        shape(s > 0 ? q : q.reverse());
      }
    }
    shape([[-0.95, -0.07], [0.96, -0.05], [0.96, 0.05], [-0.95, 0.07]]);
    for (let i = 0; i < 7; i++) {
      const x = -0.78 + i * 0.24;
      shape([[x, -half(x) * 0.86], [x + 0.05, -half(x) * 0.86], [x + 0.05, half(x) * 0.86], [x, half(x) * 0.86]]);
    }
    shape([[-0.5, 0.2], [0.3, 1.5], [0.3, 1.62], [-0.52, 0.32]]);
    shape([[0.36, 1.5], [0.86, 1.16], [0.88, 1.24], [0.4, 1.62]]);
  }
  // 刮痕：成對的長弧線，順著長邊。
  const [L, W] = long ? [hz, hx] : [hx, hz];
  const n = clamp(Math.round((p.width * p.depth) / 9), 3, c.detail === 0 ? 6 : 22);
  m.group('snow', () => {
    for (let i = 0; i < n; i++) {
      const len = Math.min(L * 1.5, rng.range(2.2, 6));
      const a0 = rng.range(-L + 0.6, L - 0.6 - len);
      const b0 = rng.range(-W + 0.8, W - 0.8);
      const bend = rng.range(-0.5, 0.5);
      const gap = rng.range(0.16, 0.26);
      const k = 5;
      for (const g of [0, gap]) for (let j = 0; j < k; j++) {
        const q = (t: number, e: number): V3 => {
          const a = a0 + len * t;
          const b = clamp(b0 + g + bend * Math.sin(t * Math.PI) + e * 0.022 * Math.sin(Math.PI * clamp(t, 0.06, 0.94)), -W + 0.45, W - 0.45);
          return long ? [b, 0.036, a] : [a, 0.036, b];
        };
        const [t0, t1] = [j / k, (j + 1) / k];
        const v = [q(t0, -1), q(t1, -1), q(t1, 1), q(t0, 1)] as const;
        if (long) m.quad(v[0], v[1], v[2], v[3]);
        else m.quad(v[3], v[2], v[1], v[0]);
      }
    }
  }, { solid: false });
}

const cap = (n: number) => (): number => n;

export const CRYPT = [
  defineRuin<SleeperFaceParams>({
    kind: 'sleeperFace', label: '沉眠者的巨面', group: 'colossus', limit: cap(4600),
    defaults: { width: 12, out: 0.62, mouth: true },
    ranges: { width: [2, 24, 0.5], out: [0.2, 1.2, 0.02] },
    variants: [{ label: '嘴是門', params: {} }, { label: '整張臉', params: { mouth: false, width: 8 } }],
    bounds: (p) => ({ min: [-p.width * 0.78, -p.width * 0.14, -0.1], max: [p.width * 0.78, p.width * (p.mouth ? 1.05 : 1.45), p.width * p.out * 0.55 + 0.2] }),
    build: buildFace,
  }),
  defineRuin<SleepEyeParams>({
    kind: 'sleepEye', label: '閉合的巨眼', group: 'colossus', limit: cap(2600),
    defaults: { width: 9, open: 0, tears: 0, depth: 1.2 },
    ranges: { width: [1, 24, 0.5], open: [0, 1, 0.05], tears: [0, 20, 0.5], depth: [0.1, 3, 0.05] },
    variants: [{ label: '閉著', params: {} }, { label: '流著冰的淚', params: { tears: 7 } }, { label: '半睜', params: { open: 0.6 } }],
    bounds: (p) => ({ min: [-p.width * 0.62, -p.width * 0.42 - p.tears * 1.05, -0.1], max: [p.width * 0.62, p.width * 0.42, p.depth * 1.15 + 0.1] }),
    build: buildEye,
  }),
  defineRuin<IceFallParams>({
    kind: 'iceFall', label: '凍結的瀑布', group: 'nature', limit: cap(2600),
    defaults: { width: 6, length: 12, depth: 0.34, free: false },
    ranges: { width: [0.8, 30, 0.5], length: [1, 30, 0.5], depth: [0.1, 3, 0.02] },
    variants: [{ label: '掛在牆上', params: {} }, { label: '懸在半空', params: { free: true, depth: 0.8 } }],
    bounds: (p) => ({ min: [-p.width * 0.62, -p.length * 1.05, p.free ? -p.depth * 1.6 : -0.1], max: [p.width * 0.62, 0.7, p.depth * 1.6 + 0.1] }),
    build: buildIceFall,
  }),
  defineRuin<IceWindowParams>({
    kind: 'iceWindow', label: '冰封圓窗', group: 'wall', limit: cap(3000),
    defaults: { radius: 5, wide: 1, content: 'guard', depth: 0.34 },
    options: { content: ['hand', 'guard', 'ship', 'none'] },
    ranges: { radius: [1, 10, 0.25], wide: [1, 4, 0.1], depth: [0.1, 2, 0.02] },
    variants: [{ label: '人影', params: {} }, { label: '巨大的手', params: { content: 'hand', radius: 8 } }, { label: '沉船', params: { content: 'ship', wide: 2.2, radius: 3 } }],
    bounds: (p) => ({ min: [-p.radius * (p.wide + 0.2), -p.radius * 0.2, -0.1], max: [p.radius * (p.wide + 0.2), p.radius * 2.2, p.depth + 0.3] }),
    build: buildIceWindow,
  }),
  defineRuin<CasketParams>({
    kind: 'casket', label: '大石棺', group: 'wall', limit: cap(2200),
    defaults: { length: 7, width: 3, height: 2.2, state: 'rest', chain: 0, lit: false },
    options: { state: ['rest', 'hang', 'open'] },
    ranges: { length: [1.5, 20, 0.5], width: [0.8, 9, 0.1], height: [0.6, 8, 0.1], chain: [0, 30, 0.5] },
    variants: [{ label: '平放', params: {} }, { label: '懸吊', params: { state: 'hang', chain: 6, lit: true } }, { label: '蓋子滑開', params: { state: 'open' } }],
    bounds: (p) => (p.state === 'hang' ? { min: [-p.width * 0.8, -p.length * 0.3, -p.height * 0.7], max: [p.width * 0.8, p.length + p.chain + 0.3, p.height * 1.1 + p.length * 0.1] } : { min: [-p.length * 0.62, -p.height, -p.width * 1.1 - 0.2], max: [p.length * 0.62, p.height * 1.1 + p.chain + p.length * 0.12, p.width * 1.1 + 0.5] }),
    build: buildCasket,
  }),
  defineRuin<CortegeParams>({
    kind: 'cortege', label: '抬棺隊伍', group: 'wall', limit: cap(9000),
    defaults: { length: 18, height: 5, depth: 0.3, dir: 1 },
    ranges: { length: [5, 60, 0.5], height: [2, 12, 0.25], depth: [0.1, 0.35, 0.01], dir: [-1, 1, 2] },
    variants: [{ label: '抬棺隊伍', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.5, -0.1, -0.05], max: [p.length / 2 + 0.5, p.height * 1.02 + p.depth * 0.45, p.depth * 1.3 + 0.1] }),
    build: buildCortege,
  }),
  defineRuin<VigilParams>({
    kind: 'vigil', label: '無臉的守陵像', group: 'colossus', limit: cap(1800),
    defaults: { height: 6, dia: 3, pose: 'kneel', plinth: 0.14, arms: 'both' },
    options: { pose: ['kneel', 'stand', 'sit'], arms: ['both', 'left'] },
    ranges: { height: [2, 30, 0.5], dia: [0.6, 12, 0.1], plinth: [0.05, 0.4, 0.01] },
    variants: [{ label: '跪著', params: {} }, { label: '站著', params: { pose: 'stand', height: 9 } }, { label: '坐著', params: { pose: 'sit' } }],
    bounds: (p) => ({ min: [-p.dia * 0.7, -0.05, -p.dia * 0.75], max: [p.dia * 0.7, p.height + 0.2, p.dia * 0.85] }),
    build: buildVigil,
  }),
  defineRuin<PrayHandsParams>({
    kind: 'prayHands', label: '合攏的雙手', group: 'colossus', limit: cap(1800),
    defaults: { height: 14 },
    ranges: { height: [2, 40, 0.5] },
    variants: [{ label: '合攏的雙手', params: {} }],
    bounds: (p) => ({ min: [-p.height * 0.34, -p.height * 0.14, -p.height * 0.5], max: [p.height * 0.34, p.height * 1.12, p.height * 0.5] }),
    build: buildHands,
  }),
  defineRuin<TombGateParams>({
    kind: 'tombGate', label: '六道冰鎖的石門', group: 'wall', limit: cap(2600),
    defaults: { open: 8, clear: 6, height: 13, width: 9.4, depth: 0.34 },
    ranges: { open: [3, 12, 0.5], clear: [3, 10, 0.5], height: [8, 26, 0.5], width: [4, 16, 0.5], depth: [0.2, 1.2, 0.02] },
    variants: [{ label: '六道冰鎖的石門', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 1.7, -0.05, -0.05], max: [p.width / 2 + 1.7, p.height + 1.6, p.depth * 1.2 + 0.4] }),
    build: buildGate,
  }),
  defineRuin<TombLampParams>({
    kind: 'tombLamp', label: '長明燈', group: 'repair', limit: cap(260),
    defaults: { size: 1.1 },
    ranges: { size: [0.4, 3, 0.1] },
    variants: [{ label: '長明燈', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.66, -p.size * 0.32, -0.05], max: [p.size * 0.66, p.size * 1.6, 0.36] }),
    build: buildLamp,
  }),
  defineRuin<MawParams>({
    kind: 'maw', label: '獸口噴嘴', group: 'ground', limit: cap(400),
    defaults: { radius: 0.9, wall: false, depth: 0.3 },
    ranges: { radius: [0.3, 3, 0.05] },
    variants: [{ label: '地面', params: {} }, { label: '牆上', params: { wall: true } }],
    bounds: (p) => (p.wall ? { min: [-p.radius * 2, -p.radius * 1.6, -0.05], max: [p.radius * 2, p.radius * 1.9, 0.36] } : { min: [-p.radius * 1.35, 0, -p.radius * 1.35], max: [p.radius * 1.35, 0.14, p.radius * 1.35] }),
    build: buildMaw,
  }),
  defineRuin<GlowWellParams>({
    kind: 'glowWell', label: '光井', group: 'ground', limit: cap(400),
    defaults: { radius: 3 },
    ranges: { radius: [0.8, 8, 0.1] },
    variants: [{ label: '光井', params: {} }],
    bounds: (p) => ({ min: [-p.radius * 1.2, 0, -p.radius * 1.2], max: [p.radius * 1.2, 0.1, p.radius * 1.2] }),
    build: buildWell,
  }),
  defineRuin<ReliquaryParams>({
    kind: 'reliquary', label: '冰棺柱', group: 'column', limit: cap(1900),
    defaults: { dia: 4, height: 8, cap: 0.6, flare: 0.15, content: 'figure' },
    options: { content: ['figure', 'statue', 'lit'] },
    ranges: { dia: [1, 8, 0.1], height: [3, 24, 0.5], cap: [0.2, 1.2, 0.1], flare: [0.05, 0.4, 0.05] },
    variants: [{ label: '封著人影', params: {} }, { label: '半埋的跪像', params: { content: 'statue', height: 10 } }, { label: '只有光', params: { content: 'lit' } }],
    bounds: (p) => ({ min: [-p.dia / 2 - 0.4, -0.05, -p.dia / 2 - 0.4], max: [p.dia / 2 + 0.4, p.height + 0.05, p.dia / 2 + 0.4] }),
    build: buildReliquary,
  }),
  defineRuin<IceNicheParams>({
    kind: 'iceNiche', label: '冰龕', group: 'wall', limit: cap(460),
    defaults: { width: 2, height: 5, content: 'guard' },
    options: { content: ['guard', 'flue', 'empty'] },
    ranges: { width: [0.8, 8, 0.1], height: [2, 24, 0.5] },
    variants: [{ label: '封著守衛', params: {} }, { label: '往上流的光', params: { content: 'flue', width: 3.6, height: 14 } }],
    bounds: (p) => ({ min: [-p.width * 0.62, -0.15, -0.05], max: [p.width * 0.62, p.height + 0.1, 0.38] }),
    build: buildNiche,
  }),
  defineRuin<GiantArmParams>({
    kind: 'giantArm', label: '指路的手臂', group: 'colossus', limit: cap(900),
    defaults: { length: 8 },
    ranges: { length: [2, 24, 0.5] },
    variants: [{ label: '指路的手臂', params: {} }],
    bounds: (p) => ({ min: [-0.3, -p.length * 0.62, -p.length * 0.12], max: [p.length * 1.05, p.length * 0.2, p.length * 0.32] }),
    build: buildArm,
  }),
  defineRuin<PlaqueParams>({
    kind: 'plaque', label: '滑鏟的石碑', group: 'wall', limit: cap(160),
    defaults: { size: 2 },
    ranges: { size: [0.6, 4, 0.1] },
    variants: [{ label: '滑鏟的石碑', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.62, -0.05, -0.05], max: [p.size * 0.62, p.size * 1.32, 0.2] }),
    build: buildPlaque,
  }),
  defineRuin<IceFloorParams>({
    kind: 'iceFloor', label: '會滑的冰面', group: 'ground', limit: cap(1000),
    defaults: { width: 8, depth: 8, wreck: false },
    ranges: { width: [2, 40, 0.1], depth: [2, 40, 0.1] },
    variants: [{ label: '會滑的冰面', params: {} }, { label: '冰下的沉船', params: { width: 14, depth: 7, wreck: true } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.01, 0, -p.depth / 2 - 0.01], max: [p.width / 2 + 0.01, 0.08, p.depth / 2 + 0.01] }),
    build: buildIceFloor,
  }),
];

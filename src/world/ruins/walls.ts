// 牆面（M7-04）：壁龕（假深度）、盲拱、飛扶壁、扶手花格、門廊。z = 0 是牆面、往 +z 凸出；貼牆的都 ≤ 0.35 m（沒有碰撞，不能擋路）。
// 寬度預設配合 faceWall 每 8 m 一根的壁柱：一件放在兩根壁柱中間。
import { brokenRing, fracture, fractureCap } from '@/world/ruins/fracture';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { add, block, boxOf, circle, clamp, lathe, lerp, loft, norm, plainBox, rock, sub, type RuinMesh, type V2, type V3 } from '@/world/ruins/mesh';
import { archPoint } from '@/world/ruins/arches';
import { bandPanel, rebar, rod } from '@/world/ruins/profiles';

/** 拱形開口的輪廓（由左下到右下）；y0 = 起拱高度。 */
function outline(w: number, y0: number, out: number, n: number): V2[] {
  const pts: V2[] = [[-w / 2 - out, 0]];
  for (let i = 0; i <= n; i++) {
    const [x, y] = archPoint('round', w, -1 + (2 * i) / n, out);
    pts.push([x, y0 + y]);
  }
  pts.push([w / 2 + out, 0]);
  return pts;
}

/** 沿輪廓的框：profile 的每一點 = [往外幾公尺, 凸出幾公尺]。 */
function archFrame(m: RuinMesh, slot: 'stone' | 'brass' | 'steel', w: number, y0: number, profile: readonly V2[], n: number): void {
  // 由內往外排，面才會朝外。
  const lines = [...profile].reverse().map(([out, z]) => outline(w, y0, out, n).map(([x, y]): V3 => [x, y, z]));
  loft(m, slot, lines, { open: true, solid: false, crease: 35 });
}

// ── 壁龕 ────────────────────────────────────────────────

export type NicheParams = { width: number; height: number; /** 裡面的東西。 */ content: string; broken: boolean };

function buildNiche(m: RuinMesh, p: NicheParams, c: RuinContext): void {
  const { rng } = c;
  const w = p.width;
  const y0 = p.height - w / 2;
  const n = c.detail === 0 ? 5 : 9;
  // 框：外緣貼牆、中間凸出、內緣往牆面收回去——內側的斜面就是假的深度。
  archFrame(m, 'stone', w, y0, [[0.34, 0], [0.34, 0.24], [0.26, 0.3], [0.06, 0.3], [0, 0.26], [-0.16, 0.03]], n);
  archFrame(m, 'brass', w, y0, [[0.2, 0.3], [0.19, 0.33], [0.13, 0.33], [0.12, 0.3]], n);
  // 龕底：深色，中央更深一圈。
  for (const [k, z, slot] of [[-0.14, 0.02, 'core'], [-0.34, 0.03, 'shade']] as const) {
    const pts = outline(w, y0, k, n).map(([x, y]): V3 => [x, Math.max(0.2, y), z]);
    m.group(slot, () => {
      const o: V3 = [0, y0 * 0.6, z];
      for (let i = 0; i + 1 < pts.length; i++) m.tri(o, pts[i + 1]!, pts[i]!);
      m.tri(o, pts[0]!, pts[pts.length - 1]!);
    }, { solid: false });
  }
  // 台面。
  boxOf(m, 'stone', [-w / 2 - 0.45, 0, 0], [w / 2 + 0.45, 0.2, 0.34], { bevel: 0.03, skip: ['-z'] });
  if (p.content === 'figure') {
    // 面壁的長袍人形（只有前半身），手捧一塊碎晶。
    const h = Math.min(y0 * 0.95, p.height * 0.72);
    const prof: readonly V2[] = [[0.24, 0], [0.19, 0.3], [0.17, 0.55], [0.24, 0.72], [0.16, 0.8], [0.07, 0.83], [0.105, 0.88], [0.11, 0.95], [0.03, 1]];
    loft(m, 'stone', prof.map(([r, y]) => Array.from({ length: 7 }, (_, i): V3 => {
      const a = (i / 6) * Math.PI;
      return [-Math.cos(a) * r * h * 0.62, 0.2 + y * h, 0.03 + Math.sin(a) * Math.min(r * h * 0.7, 0.27)];
    })), { open: true, solid: false, crease: 60 });
    plainBox(m, 'shade', [-0.07 * h, 0.2 + 0.905 * h, 0.2], [0.07 * h, 0.2 + 0.918 * h, 0.03 + Math.min(0.11 * h * 0.7, 0.27) + 0.012]);
    loft(m, 'brass', [[0.0, 0.5], [0.045, 0.56], [0, 0.64]].map(([r, y]) => circle(4, Math.max(0.004, r! * h), { o: [0, 0.2 + y! * h, 0.27], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 0.6] })), { crease: 20 });
  } else if (p.content === 'lamp') {
    lathe(m, 'brass', [[0.05, 0.2], [0.16, 0.24], [0.05, 0.34], [0.05, 0.62], [0.2, 0.78], [0.21, 0.84]], 8, { frame: { o: [0, 0, 0.17], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 0.75] }, crease: 40 });
    boxOf(m, 'lamp', [-0.1, 0.84, 0.09], [0.1, 1.08, 0.25], { bevel: 0.03 });
  } else bandPanel(m, { o: [0, y0 * 0.75, 0.045], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, w * 0.5, w * 0.5, c.seed % 6);
  if (p.broken) {
    for (let i = 0; i < 6; i++) {
      const s = rng.range(0.05, 0.12);
      rock(m, i % 2 ? 'core' : 'stone', [rng.range(-0.45, 0.45) * w, 0.2, rng.range(0.1, 0.24)], [s, s * 0.7, s], rng);
    }
    // 掉了一塊框：露出淺色的斷面與鋼筋。
    const [x, y] = archPoint('round', w, 0.55, 0.16);
    rock(m, 'core', [x, y0 + y - 0.18, 0.2], [0.26, 0.17, 0.13], rng, 20);
    rebar(m, [x, y0 + y, 0.28], [0.4, 0.6, 0.12], 0.5, 0.018, [0.4, -0.6, 0]);
  }
}

// ── 盲拱 ────────────────────────────────────────────────

export type BlindArchParams = { width: number; height: number; bays: number; relief: string };

/** 一排貼在牆上的淺拱，中間填浮雕板。 */
function buildBlind(m: RuinMesh, p: BlindArchParams, c: RuinContext): void {
  const bays = Math.max(1, Math.round(p.bays));
  const pitch = p.width / bays;
  const w = pitch - 0.7;
  const y0 = p.height - w / 2;
  const n = c.detail === 0 || bays > 2 ? 6 : 10;
  for (let b = 0; b < bays; b++) {
    const cx = -p.width / 2 + pitch * (b + 0.5);
    const shift = (q: V3): V3 => [q[0] + cx, q[1], q[2]];
    for (const [slot, prof] of [['stone', [[0.3, 0], [0.3, 0.14], [0.24, 0.18], [0.05, 0.18], [0, 0.03]]]] as const) {
      const lines = [...prof].reverse().map(([out, z]) => outline(w, y0, out, n).map(([x, y]): V3 => shift([x, y, z])));
      loft(m, slot, lines, { open: true, solid: false, crease: 35 });
    }
    // 內板：浮雕貼圖以公尺計，圖樣接續到下一格。
    const pts = outline(w, y0, -0.02, n).map(([x, y]): V3 => shift([x, y, 0.035]));
    const slot = p.relief === 'none' ? 'core' : p.relief === 'motif' ? 'motif' : 'procession';
    m.group(slot, () => {
      const o = shift([0, y0 * 0.6, 0.035]);
      // 紋樣的圓心對準拱的中央；隊伍站在地面線上、接續到下一格。
      const uv = (q: V3): V2 => (slot === 'motif' ? [q[0] - cx + 4, q[1] - y0 + 4] : [q[0], q[1]]);
      for (let i = 0; i + 1 < pts.length; i++) m.tri(o, pts[i + 1]!, pts[i]!, { uv: [uv(o), uv(pts[i + 1]!), uv(pts[i]!)] });
      m.tri(o, pts[0]!, pts[pts.length - 1]!, { uv: [uv(o), uv(pts[0]!), uv(pts[pts.length - 1]!)] });
    }, { solid: false });
    // 拱腳的墊石與拱頂石。
    for (const s of [-1, 1]) boxOf(m, 'stone', shift([s * (w / 2 + 0.16) - 0.24, y0 - 0.22, 0]), shift([s * (w / 2 + 0.16) + 0.24, y0, 0.2]), { bevel: 0, skip: ['-z'] });
    block(m, 'brass', [0.14, 0.24, 0.1], (x, y, z) => shift([x * (1 + y), p.height + 0.14 + y, 0.1 + z]), { bevel: 0, skip: ['-z'] });
  }
  boxOf(m, 'stone', [-p.width / 2, 0, 0], [p.width / 2, 0.28, 0.2], { bevel: 0.03, skip: ['-z', '-y'] });
  plainBox(m, 'steel', [-p.width / 2, 0.28, 0], [p.width / 2, 0.34, 0.1], undefined, ['-z', '-y']);
}

// ── 飛扶壁 ──────────────────────────────────────────────

export type ButtressParams = { height: number; reach: number; width: number; broken: boolean };

/** 牆在 z = 0：外側的墩在 z = reach，弧形的飛券搭到牆上。放在牆外或 H 以上。 */
function buildButtress(m: RuinMesh, p: ButtressParams, c: RuinContext): void {
  const { rng } = c;
  const w = p.width / 2;
  const d = clamp(p.reach * 0.16, 0.4, 1.6);
  const top = p.height * 0.72;
  // 墩：三層往上收。
  let y = 0;
  for (const [h, k] of [[0.34, 1.35], [0.3, 1.15], [0.36, 1]] as const) {
    boxOf(m, 'stone', [-w * k, y, p.reach - d * k], [w * k, y + top * h, p.reach + d * k], { bevel: 0.06, skip: ['-y'], jitter: 0.02, rng });
    y += top * h;
  }
  // 頂上的小尖塔。
  loft(m, 'stone', [[1.15, 0], [1.15, 0.05], [0.8, 0.08], [0.1, 0.32]].map(([k, t]) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): V3 => [a! * w * k!, y + t! * p.height, p.reach + b! * d * k!])), { crease: 25, capA: false });
  // 飛券：下緣是四分之一圓、上緣是斜線。
  const z0 = p.reach - d;
  const y0 = top * 0.62;
  const y1 = p.height * 0.94;
  const n = c.detail === 0 ? 4 : 9;
  const end = p.broken ? 0.56 : 1;
  const sec = (t: number): V3[] => {
    const a = (t * Math.PI) / 2;
    const z = z0 * Math.cos(a) * (1 - 0) + 0;
    const low = y0 + (y1 - y0) * 0.86 * Math.sin(a);
    const high = lerp(top * 0.96, y1, 1 - z / z0) + 0.12;
    const k = 0.72;
    return [[-w * k, low, z], [w * k, low, z], [w * k, Math.max(high, low + d * 0.7), z], [-w * k, Math.max(high, low + d * 0.7), z]];
  };
  const rings: V3[][] = [];
  const steps = Math.max(2, Math.round(n * end));
  for (let i = 0; i <= steps; i++) rings.push(sec((end * i) / steps));
  if (p.broken) {
    const last = rings.pop()!;
    // 斷口的截面多分幾點，折線才不會只有四個角。
    const dense = (r: readonly V3[]): V3[] => r.flatMap((a, i) => [a, add([0, 0, 0], [(a[0] + r[(i + 1) % 4]![0]) / 2, (a[1] + r[(i + 1) % 4]![1]) / 2, (a[2] + r[(i + 1) % 4]![2]) / 2])]);
    const L = dense(last);
    const axis = norm(sub(sec(end)[0]!, sec(end - 0.04)[0]!));
    const f = fracture(L, c.seed + 5, 0.6, Math.max(1, d));
    loft(m, 'stone', [...rings.map(dense), brokenRing(L, axis, f)], { crease: 30, capA: false, capB: false });
    fractureCap(m, L, axis, f);
    for (let i = 0; i < 3; i++) rebar(m, [w * (i - 1) * 0.4, (L[0]![1] + L[4]![1]) / 2, L[0]![2] + 0.1], axis, d * rng.range(1.2, 2.2), 0.04, [rng.range(-0.3, 0.3), -0.7, 0], 3);
    // 牆上殘留的券頭。
    boxOf(m, 'stone', [-w * 0.72, y1 - d * 1.4, 0], [w * 0.72, y1 + 0.1, d * 0.5], { bevel: 0.05, skip: ['-z'], jitter: 0.08, rng });
    rod(m, 'steel', [0, top * 0.98, z0], [0, y1 - d * 0.6, d * 0.3], 0.06 + d * 0.03, 5);
  } else loft(m, 'stone', rings, { crease: 30, capA: false, capB: false });
  // 修補層：墩上的黃銅箍。
  for (const k of [0.3, 0.6]) boxOf(m, 'brass', [-w * 1.4, top * k, p.reach - d * 1.4], [w * 1.4, top * k + 0.12, p.reach + d * 1.4], { bevel: 0 });
  plainBox(m, 'plate', [-w * 1.45, top * 0.36, p.reach - d * 0.7], [w * 1.45, top * 0.56, p.reach + d * 0.7]);
  m.solid([-w, 0, p.reach - d], [w, top, p.reach + d]);
}

// ── 扶手花格 ────────────────────────────────────────────

export type BalustradeParams = { length: number; height: number; broken: number };

/** 沿 x 的石欄杆：望柱之間是圓與交叉的花格。只放在已有碰撞的矮牆或到不了的地方。 */
function buildBalustrade(m: RuinMesh, p: BalustradeParams, c: RuinContext): void {
  const { rng } = c;
  const n = Math.max(1, Math.round(p.length / 2));
  const pitch = p.length / n;
  const h = p.height;
  const lost = Array.from({ length: n }, () => rng.float() < p.broken);
  for (let i = 0; i <= n; i++) {
    const x = -p.length / 2 + i * pitch;
    boxOf(m, 'stone', [x - 0.13, 0, -0.13], [x + 0.13, h, 0.13], { bevel: 0, skip: ['-y'] });
    loft(m, 'stone', [[0.17, 0], [0.17, 0.06], [0.02, 0.24]].map(([r, y]) => circle(4, r!, { o: [x, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, 0.5, h + y!)), { crease: 25, capA: false });
  }
  for (let i = 0; i < n; i++) {
    const x0 = -p.length / 2 + i * pitch + 0.13;
    const x1 = x0 + pitch - 0.26;
    const mid = (x0 + x1) / 2;
    plainBox(m, 'stone', [x0, 0.06, -0.08], [x1, 0.16, 0.08], undefined, ['-x', '+x']);
    if (lost[i]) {
      // 斷掉：扶手只剩兩端，用一根黃銅管補上。
      rod(m, 'brass', [x0, h * 0.86, 0], [x1, h * 0.8, 0], 0.03, 5);
      rebar(m, [x0, h * 0.6, 0], [1, 0.1, 0], 0.4, 0.015, [0, -1, 0.3], 3);
      continue;
    }
    plainBox(m, 'stone', [x0, h * 0.86, -0.1], [x1, h * 0.98, 0.1], undefined, ['-x', '+x']);
    const [yc, r] = [h * 0.51, h * 0.2];
    lathe(m, 'stone', [[r * 0.74, -0.05], [r, -0.05], [r, 0.05], [r * 0.74, 0.05], [r * 0.74, -0.05]], 6, { frame: { o: [mid, yc, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] }, capA: false, capB: false, crease: 50 });
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const a: V3 = [mid + sx * r * 0.8, yc + sy * r * 0.6, 0];
      const b: V3 = [sx < 0 ? x0 : x1, sy < 0 ? 0.16 : h * 0.86, 0];
      rod(m, 'stone', a, b, 0.04, 3);
    }
  }
}

// ── 門廊 ────────────────────────────────────────────────

export type PorticoParams = { width: number; height: number; broken: boolean };

/** 貼牆的門廊：兩側半柱、楣樑與三角山花，淨空 width × height；凸出 ≤ 0.35 m。 */
function buildPortico(m: RuinMesh, p: PorticoParams, c: RuinContext): void {
  const { rng } = c;
  const hw = p.width / 2;
  const r = clamp(p.height * 0.05, 0.22, 0.5);
  const D = 0.3;
  const half = (x: number, rr: number, y: number): V3[] => Array.from({ length: 7 }, (_, i): V3 => [x - Math.cos((i / 6) * Math.PI) * rr, y, Math.min(D, Math.sin((i / 6) * Math.PI) * rr * 0.9)]);
  for (const s of [-1, 1]) {
    const x = s * (hw + r * 1.5);
    boxOf(m, 'stone', [x - r * 1.4, 0, 0], [x + r * 1.4, r * 1.6, 0.34], { bevel: 0.04, skip: ['-y', '-z'] });
    loft(m, 'stone', [half(x, r, r * 1.6), half(x, r * 0.86, p.height - r * 1.2)], { open: true, solid: false, crease: 60 });
    boxOf(m, 'stone', [x - r * 1.35, p.height - r * 1.2, 0], [x + r * 1.35, p.height, 0.34], { bevel: 0.05, skip: ['-z'] });
    loft(m, 'brass', [half(x, r * 1.08, p.height * 0.32), half(x, r * 1.08, p.height * 0.32 + 0.14)], { open: true, solid: false, crease: 60 });
  }
  const L = hw + r * 3.1;
  const fh = clamp(p.height * 0.1, 0.5, 1.1);
  boxOf(m, 'stone', [-L, p.height, 0], [L, p.height + fh, 0.31], { bevel: 0.05, skip: ['-z'] });
  bandPanel(m, { o: [0, p.height + fh / 2, 0.325], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, Math.floor((L * 1.8) / (fh * 0.8)) * fh * 0.8, fh * 0.8, c.seed % 6);
  plainBox(m, 'steel', [-L - 0.1, p.height + fh, 0], [L + 0.1, p.height + fh + 0.12, 0.35], undefined, ['-z']);
  // 山花：右半邊可以缺一角。
  const y0 = p.height + fh + 0.12;
  const ph = L * 0.36;
  const cut = p.broken ? 0.42 : 1;
  const bar = (x0: number, x1: number): void => {
    const y = (x: number): number => y0 + ph * (1 - Math.abs(x) / L);
    loft(m, 'stone', [x0, x1].map((x) => [[x, y(x) - 0.08, 0], [x, y(x) - 0.08, 0.33], [x, y(x) + 0.26, 0.34], [x, y(x) + 0.26, 0]] as V3[]), { crease: 25 });
  };
  bar(-L, 0);
  bar(0, L * cut);
  m.group('motif', () => {
    const x = L * cut;
    const y = y0 + ph * (1 - cut);
    const uv = (q: V3): V2 => [q[0] + 4, q[1] - y0 + 4];
    const tri = (a: V3, b: V3, d: V3): void => m.tri(a, b, d, { uv: [uv(a), uv(b), uv(d)] });
    tri([-L, y0, 0.05], [x, y0, 0.05], [0, y0 + ph, 0.05]);
    if (cut < 1) tri([x, y0, 0.05], [x, y, 0.05], [0, y0 + ph, 0.05]);
  }, { solid: false });
  if (p.broken) {
    rock(m, 'core', [L * cut, y0 + ph * (1 - cut) * 0.5, 0.16], [0.3, 0.25, 0.14], rng, 0);
    for (let i = 0; i < 3; i++) rebar(m, [L * cut, y0 + ph * (1 - cut) * (0.4 + 0.3 * i), 0.18], [1, 0.1, 0.05], rng.range(0.4, 0.9), 0.02, [0.2, -0.8, 0]);
  }
}

export const WALLS = [
  defineRuin<NicheParams>({
    kind: 'niche',
    label: '壁龕',
    group: 'wall',
    limit: () => 500,
    defaults: { width: 1.8, height: 3.6, content: 'figure', broken: false },
    options: { content: ['figure', 'lamp', 'glyph'] },
    ranges: { width: [1, 4, 0.1], height: [2, 9, 0.1] },
    variants: [{ label: '壁龕・立像', params: {} }, { label: '壁龕・燈', params: { content: 'lamp' } }, { label: '壁龕・晶紋（破損）', params: { content: 'glyph', broken: true } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.75, 0, -0.02], max: [p.width / 2 + 0.75, p.height + 0.8, 0.42] }),
    build: buildNiche,
  }),
  defineRuin<BlindArchParams>({
    kind: 'blindArch',
    label: '盲拱',
    group: 'wall',
    limit: () => 500,
    defaults: { width: 6.4, height: 4.2, bays: 2, relief: 'procession' },
    options: { relief: ['procession', 'motif', 'none'] },
    ranges: { width: [2, 16, 0.2], height: [2, 12, 0.2], bays: [1, 4, 1] },
    variants: [{ label: '盲拱・隊伍', params: {} }, { label: '盲拱・紋樣', params: { relief: 'motif', bays: 1, width: 5.6, height: 5.2 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.1, 0, -0.02], max: [p.width / 2 + 0.1, p.height + 0.5, 0.24] }),
    build: buildBlind,
  }),
  defineRuin<ButtressParams>({
    kind: 'buttress',
    label: '飛扶壁',
    group: 'wall',
    limit: () => 500,
    defaults: { height: 11, reach: 6, width: 1.4, broken: false },
    ranges: { height: [5, 40, 0.5], reach: [3, 20, 0.5], width: [0.8, 4, 0.1] },
    variants: [{ label: '飛扶壁', params: {} }, { label: '飛扶壁・斷裂', params: { broken: true } }],
    bounds: (p) => {
      const d = clamp(p.reach * 0.16, 0.4, 1.6) * 1.45;
      return { min: [-p.width * 0.75, 0, -0.1], max: [p.width * 0.75, p.height * 1.06, p.reach + d] };
    },
    build: buildButtress,
  }),
  defineRuin<BalustradeParams>({
    kind: 'balustrade',
    label: '扶手花格',
    group: 'wall',
    limit: (p) => Math.max(1, p.length / 6) * 500,
    defaults: { length: 6, height: 1.05, broken: 0 },
    ranges: { length: [2, 30, 1], height: [0.8, 1.6, 0.05], broken: [0, 1, 0.05] },
    variants: [{ label: '扶手花格', params: {} }, { label: '扶手花格・破損', params: { broken: 0.5 } }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.2, 0, -0.45], max: [p.length / 2 + 0.2, p.height + 0.26, 0.45] }),
    build: buildBalustrade,
  }),
  defineRuin<PorticoParams>({
    kind: 'portico',
    label: '門廊',
    group: 'wall',
    limit: () => 500,
    defaults: { width: 5.4, height: 5.6, broken: false },
    ranges: { width: [2, 12, 0.2], height: [3, 14, 0.2] },
    variants: [{ label: '門廊', params: {} }, { label: '門廊・缺角', params: { broken: true } }],
    bounds: (p) => {
      const L = p.width / 2 + clamp(p.height * 0.05, 0.22, 0.5) * 3.1 + 0.15;
      return { min: [-L, 0, -0.02], max: [L + (p.broken ? 0.4 : 0), p.height * 1.1 + 0.9 + L * 0.36, 0.42] };
    },
    build: buildPortico,
  }),
];

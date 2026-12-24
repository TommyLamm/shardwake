// 遠景的配角與群眾（M7-08）：「參數＋亂數 → 網格」的純函式，沿用 M7-04 的網格工具（ruins/mesh.ts）。原點在底部中央，單位公尺。
// - 每件都有厚度與明暗面，一眼看得出是什麼；沒有單獨的細桿。最薄的構件 ≥ 0.9 m，層與層之間 ≥ 0.5 m（900 m 遠仍分得開深度）。
// - detail 0（低、中畫質的群眾）只有輪廓與大塊的殼；detail 1 才有柱列、管線與斷面。
// - 材質槽對到什麼顏色與圖樣見 palette.ts；新增一種：寫一個函式，加進 VISTA_PIECES，再到 compose.ts 決定放哪裡。
import { Rng } from '@/core/Rng';
import { brokenRing, fracture, fractureCap } from '@/world/ruins/fracture';
import { TAU, boxOf, circle, frame, lathe, lerp, loft, mix, norm, plainBox, rock, sub, tube, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { rectRing } from '@/world/ruins/profiles';

export type VistaDetail = 0 | 1;
export interface PieceContext {
  rng: Rng;
  d: VistaDetail;
}
export type PieceParams = Readonly<Record<string, number>>;
export type VistaPieceFn = (m: RuinMesh, p: PieceParams, c: PieceContext) => void;

/** 斷裂的頂：把一圈頂點沿 y 敲成高低不平，補上斷面。 */
function brokenTop(m: RuinMesh, ring: V3[], amp: number, seed: number, wall: RuinSlot, lower: V3[], extra: readonly V3[][] = []): void {
  const f = fracture(ring, seed, 0.5, amp);
  const top = brokenRing(ring, [0, 1, 0], f);
  loft(m, wall, [lower, ...extra, top], { capA: false, capB: false, crease: 30 });
  fractureCap(m, ring, [0, 1, 0], f);
}

const lift = (ring: readonly V3[], y: number, k = 1): V3[] => ring.map((v): V3 => [v[0] * k, y, v[2] * k]);

/** 把一圈的邊切細（斷面才有起伏）。 */
function subdivide(ring: readonly V3[], n: number): V3[] {
  const out: V3[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    for (let k = 0; k < n; k++) out.push(mix(a, b, k / n));
  });
  return out;
}

/** 晴空市區：外殼剝落、露出石造核心的高樓。w、l = 寬深；h = 高；from = 這個高度以下在雲裡，只畫核心；tear = 剝落程度。 */
const tower: VistaPieceFn = (m, p, { rng, d }) => {
  const { w, l, h, from, tear } = p as { w: number; l: number; h: number; from: number; tear: number };
  const cw = w / 2 - 2.4;
  const cl = l / 2 - 2.4;
  const base = subdivide(rectRing(cw, cl, 2, 0), d ? 2 : 1);
  const split = h * rng.range(0.7, 0.82);
  // 核心：下半粗、上半內縮，頂端斷裂。
  loft(m, 'stone', [lift(base, 0), lift(base, split)], { capA: false, crease: 30 });
  plainBox(m, 'steel', [-cw - 1, split - 1.4, -cl - 1], [cw + 1, split + 0.8, cl + 1], undefined, ['-y']);
  const up = lift(base, 0, 0.78);
  brokenTop(m, lift(up, h - h * 0.07), h * 0.055, rng.int(1, 9999), 'stone', lift(up, split));
  // 柱列：露出核心的那幾面看得到神殿的立面。
  if (d) {
    for (const [sx, sz, half] of [[1, 0, cl], [-1, 0, cl], [0, 1, cw], [0, -1, cw]] as const) {
      const n = Math.max(2, Math.round(half / 4.5));
      for (let i = 0; i < n; i++) {
        const t = lerp(-half * 0.8, half * 0.8, n === 1 ? 0.5 : i / (n - 1));
        const x = sx ? sx * (cw + 0.5) : t;
        const z = sz ? sz * (cl + 0.5) : t;
        plainBox(m, 'core', [x - 0.8, from, z - 0.8], [x + 0.8, split - 5, z + 0.8], undefined, ['-y', '+y']);
      }
      const e = half * 0.9;
      plainBox(m, 'core', sx ? [sx * (cw + 0.8) - 1, split - 5, -e] : [-e, split - 5, sz * (cl + 0.8) - 1], sx ? [sx * (cw + 0.8) + 1, split - 2.6, e] : [e, split - 2.6, sz * (cl + 0.8) + 1]);
    }
  }
  // 晶格外殼：一格一片，越高缺越多；缺的地方是一整片，不是零星的洞。
  const rows = d ? Math.max(3, Math.round((split - from) / 15)) : 2;
  const cols = d ? 3 : 1;
  for (let side = 0; side < 4; side++) {
    const along = side % 2 === 0;
    const half = along ? w / 2 : l / 2;
    const out = along ? l / 2 : w / 2;
    const bias = rng.range(-0.25, 0.3);
    const lean = rng.range(-0.5, 0.5);
    for (let c = 0; c < cols; c++) {
      let run = 0;
      const u0 = lerp(-half, half, c / cols);
      const u1 = lerp(-half, half, (c + 1) / cols);
      const flush = (r: number): void => {
        if (run === 0) return;
        const y0 = lerp(from, split, (r - run) / rows);
        const y1 = lerp(from, split, r / rows) - 0.8;
        const f = frame([0, 0, 0], side * 90);
        plainBox(m, 'plate', [u0 + 0.35, y0, out - 1.1], [u1 - 0.35, y1, out], f);
        run = 0;
      };
      for (let r = 0; r < rows; r++) {
        const gone = tear * 0.75 + bias + lean * (c / Math.max(1, cols - 1) - 0.5) + ((r + 0.5) / rows - 0.5) * 0.9 > rng.range(0.35, 0.8);
        if (gone) flush(r);
        else run++;
      }
      flush(rows);
    }
  }
};

/** 冷卻核心：結冰的冷卻塔，一組高低排列的圓管（像管風琴）。r = 整組半徑；h = 最高的一根；n = 根數。 */
const organ: VistaPieceFn = (m, p, { rng, d }) => {
  const { r, h, n } = p as { r: number; h: number; n: number };
  const sides = d ? 11 : 7;
  for (let i = 0; i < n; i++) {
    // 中間高、兩側低，深度前後交錯。
    const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const k = 1 - Math.abs(u - 0.15) ** 1.4 * 0.5;
    const pr = (r / (n * 0.92)) * rng.range(0.94, 1.1);
    const x = u * r * 0.86;
    const z = (i % 2 ? 0.5 : -0.5) * pr;
    // 高低差以公尺計：整根很長，底部在霧裡。
    const top = h - (1 - k) * 110 - rng.range(0, 9);
    const f = frame([x, 0, z]);
    const lip = pr * 0.16;
    lathe(m, 'stone', [[pr * 0.94, 0], [pr * 0.94, top - 62], [pr * 1.1, top - 60], [pr * 1.1, top - 56], [pr * 0.9, top - 53], [pr * 0.9, top - 5], [pr * 0.9 + lip, top - 3], [pr * 0.9 + lip, top], [pr * 0.72, top], [pr * 0.72, top - 4]], sides, { frame: f, crease: 40, capA: false });
    // 雪帽與掛下來的冰。
    lathe(m, 'snow', [[pr * 0.9 + lip + 0.9, top + 0.6], [pr * 0.7, top + 2.6], [0.01, top + 3.4]], d ? 8 : 6, { frame: f, crease: 60, capB: false });
    if (d) {
      const drips = 4;
      for (let q = 0; q < drips; q++) {
        const a = (q / drips) * TAU + rng.range(-0.3, 0.3);
        const rr = pr * 0.98 + lip;
        const lenY = rng.range(14, 58);
        const ww = pr * rng.range(0.16, 0.3);
        const at: V3 = [x + Math.cos(a) * rr, top - 1, z + Math.sin(a) * rr];
        loft(m, 'ice', [circle(4, ww, frame(at)), circle(4, ww * 0.6, frame([at[0], at[1] - lenY * 0.55, at[2]])), circle(4, 0.15, frame([at[0], at[1] - lenY, at[2]]))], { crease: 30 });
      }
    }
  }
  // 底座的冰坡。
  loft(m, 'ice', [circle(9, r * 1.5, frame([0, h - 190, 0])), circle(9, r * 1.14, frame([0, h - 138, 0]), 0.3), circle(9, r * 0.4, frame([0, h - 118, 0]))], { crease: 20 });
};

/** 熔爐工區：高爐——粗的爐腹、一圈熔光、收窄的爐喉（頂端斷裂），旁邊一兩座矮胖的煙囪。比例從頂端往下算，爐身一路伸進煙裡。 */
const furnace: VistaPieceFn = (m, p, { rng, d }) => {
  const { r, h, stacks } = p as { r: number; h: number; stacks: number };
  const n = d ? 16 : 9;
  const y1 = h - r * 2.6;
  const y0 = y1 - r * 2.4;
  lathe(m, 'stone', [[r * 1.05, 0], [r * 1.05, y0 - r * 0.6], [r * 1.24, y0 - r * 0.55], [r * 1.24, y0 - r * 0.3], [r * 1.08, y0 - r * 0.25], [r * 1.22, y0 + r * 1.1], [r, y1 - 3], [r * 1.08, y1 - 2], [r * 1.08, y1]], n, { crease: 40, capA: false });
  const neck = circle(n, r * 0.76, undefined, 0, y1);
  const throat = circle(n, r * 0.58, undefined, 0, h - r * 0.3);
  brokenTop(m, throat, r * 0.4, rng.int(1, 9999), 'core', neck);
  // 爐腹上緣的熔光圈（窄，看得出裡面還燒著）。
  lathe(m, 'molten', [[r * 0.8, y1 + 0.6], [r * 0.8, y1 + 3]], n, { crease: 60, capA: false, capB: false });
  if (d) {
    for (let i = 0; i < 6; i++) {
      const f = frame([0, 0, 0], i * 60 + 20);
      plainBox(m, 'steel', [-1.1, y0 - r * 0.3, r * 1.12], [1.1, y1 + 1, r * 1.12 + 2.4], f, ['-y']);
    }
    // 粗的排氣管：從爐喉彎下來接到地面。
    tube(m, 'steel', [[r * 0.4, h - r * 0.9, 0], [r * 1.3, h - r * 0.5, 0], [r * 1.8, y1 - r * 0.6, 0], [r * 1.85, y0 - r * 3, 0]], r * 0.17, 7, { crease: 70 });
  }
  for (let i = 0; i < stacks; i++) {
    const s = i % 2 ? 1 : -1;
    const top = h + r * rng.range(-0.8, 0.9);
    const q = r * 0.42;
    lathe(m, 'core', [[q * 1.2, 0], [q, top - r * 0.7], [q * 1.2, top - r * 0.6], [q * 1.2, top], [q * 0.8, top], [q * 0.75, top - 4]], d ? 10 : 7, { frame: frame([s * r * 1.7, 0, rng.range(-0.5, 0.2) * r]), crease: 40, capA: false });
  }
};

/** 穹頂花園：一團樹冠（多個壓扁的圓塊疊成），底面平。 */
function canopy(m: RuinMesh, at: V3, r: number, h: number, rng: Rng, lobes: number, slot: RuinSlot = 'leaf'): void {
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * TAU + rng.range(-0.4, 0.4);
    const k = i === 0 ? 0 : rng.range(0.42, 0.68);
    const rr = r * (i === 0 ? 0.72 : rng.range(0.36, 0.52));
    const y = at[1] + (i === 0 ? h * 0.3 : rng.range(-0.05, 0.25) * h);
    const c: V3 = [at[0] + Math.cos(a) * r * k, y, at[2] + Math.sin(a) * r * k];
    const n = lobes > 3 ? 8 : 7;
    const ring = (q: number, dy: number): V3[] => circle(n, rr * q, frame([c[0], c[1] + dy, c[2]]), a + dy).map((v, j): V3 => [v[0], v[1] + (j % 2 ? 0.05 : -0.05) * rr, v[2]]);
    loft(m, i % 3 === 1 && slot === 'leaf' ? 'leafLight' : slot, [ring(0.5, -h * 0.26), ring(0.98, h * 0.02), ring(0.84, h * 0.34), ring(0.4, h * 0.6)], { crease: 62 });
  }
}

/** 穹頂花園：被樹吞沒的神殿——高聳的石基上一座列柱神殿，屋頂被樹撐破，樹根貼著牆往下抓。比例從頂端往下算。 */
const grove: VistaPieceFn = (m, p, { rng, d }) => {
  const { w, l, h, tree } = p as { w: number; l: number; h: number; tree: number };
  const [x, z] = [w / 2, l / 2];
  const base = subdivide(rectRing(x, z, d ? 1.5 : 0, 0), d ? 2 : 1);
  const floor = h - w * 1.35;
  const eave = h - w * 0.32;
  // 石基：兩段收分。
  loft(m, 'stone', [lift(base, 0, 1.3), lift(base, floor - w * 1.5, 1.3), lift(base, floor - w * 1.42, 1.16), lift(base, floor - 3, 1.16), lift(base, floor - 2.4, 1.26), lift(base, floor, 1.26)], { capA: false, crease: 30 });
  // 內殿與四面列柱。
  loft(m, 'core', [lift(base, floor, 0.78), lift(base, eave, 0.78)], { capA: false, crease: 30 });
  const columns = (half: number, n: number, put: (t: number) => V3): void => {
    for (let i = 0; i < n; i++) {
      const c = put(lerp(-half, half, i / (n - 1)));
      const r = w * 0.055;
      lathe(m, 'stone', [[r * 1.3, floor], [r, floor + 2], [r * 0.86, eave - 2], [r * 1.35, eave]], d ? 6 : 4, { frame: frame(c), capA: false, capB: false, crease: 60 });
    }
  };
  const nx = d ? 5 : 3;
  for (const s of [-1, 1]) {
    columns(x * 1.04, nx, (t) => [t, 0, s * z * 1.06]);
    columns(z * 0.62, 3, (t) => [s * x * 1.04, 0, t]);
  }
  // 楣梁與被撐破的屋頂。
  loft(m, 'stone', [lift(base, eave, 1.16), lift(base, eave + w * 0.12, 1.16)], { crease: 30 });
  const roof = lift(base, eave + w * 0.12, 0.96);
  brokenTop(m, lift(roof, h - w * 0.08), w * 0.14, rng.int(1, 9999), 'stone', roof);
  const top = h + tree * 0.5;
  tube(m, 'bark', [[0, h - w * 0.4, 0], [w * 0.08, h + tree * 0.12, l * 0.05], [-w * 0.05, h + tree * 0.34, 0], [w * 0.03, top, 0]], (t) => tree * (0.17 - 0.06 * t), d ? 7 : 5, { crease: 70 });
  canopy(m, [0, top + tree * 0.08, 0], tree * 0.92, tree * 0.86, rng, d ? 6 : 3);
  // 樹根：從屋頂翻過屋簷、貼著柱列往下，長短不一，越往下越細。
  const roots = d ? 5 : 2;
  for (let i = 0; i < roots; i++) {
    const a = (i / roots) * TAU + rng.range(-0.3, 0.3);
    const s: V3 = [Math.cos(a), 0, Math.sin(a)];
    const e = Math.min(x / Math.max(0.2, Math.abs(s[0])), z / Math.max(0.2, Math.abs(s[2]))) * 1.2 + 0.6;
    const end = floor - w * rng.range(0.1, 2.2);
    const sway = rng.range(-0.14, 0.14) * w;
    const q: V3 = [-s[2] * sway, 0, s[0] * sway];
    tube(m, 'bark', [[s[0] * tree * 0.08, h + tree * 0.14, s[2] * tree * 0.08], [s[0] * e * 0.8, h - w * 0.02, s[2] * e * 0.8], [s[0] * e, eave, s[2] * e], [s[0] * e + q[0], floor + w * 0.3, s[2] * e + q[2]], [s[0] * e * 1.08 - q[0], end, s[2] * e * 1.08 - q[2]]], (t) => tree * (0.075 - 0.055 * t), 5, { crease: 70 });
  }
};

/** 樹海：低矮的樹冠群（只畫輪廓）。 */
const forest: VistaPieceFn = (m, p, { rng, d }) => {
  const { r } = p as { r: number };
  canopy(m, [0, r * 0.3, 0], r, r * 0.62, rng, d ? 7 : 4);
  tube(m, 'bark', [[0, -r * 1.4, 0], [0, r * 0.3, 0]], r * 0.1, 5, { crease: 70 });
};

/** 半截列柱大道：兩排巨柱，有的斷了一半，頂上殘留幾段橫梁。len = 長；gap = 兩排的間距；h = 柱高。 */
const colonnade: VistaPieceFn = (m, p, { rng, d }) => {
  const { len: length, gap, h, n, drop } = p as { len: number; gap: number; h: number; n: number; drop: number };
  const r = h * 0.062;
  for (const s of [-1, 1]) {
    const tops: number[] = [];
    for (let i = 0; i < n; i++) {
      const z = lerp(-length / 2, length / 2, i / (n - 1));
      const whole = rng.chance(0.56);
      const top = whole ? h : h * rng.range(0.32, 0.72);
      tops.push(whole ? h : 0);
      const f = frame([(s * gap) / 2, 0, z]);
      const profile: V2[] = [[r * 1.5, -drop], [r * 1.5, h * 0.03], [r * 1.08, h * 0.05], [r, h * 0.3]];
      if (whole) profile.push([r * 0.86, h * 0.9], [r * 1.45, h * 0.96], [r * 1.45, h]);
      else profile.push([r * 0.94, top]);
      lathe(m, 'stone', profile, d ? 12 : 7, { frame: f, crease: 40, capA: false });
      if (!whole) rock(m, 'core', [(s * gap) / 2, top, z], [r * 0.7, r * 0.5, r * 0.7], rng);
    }
    for (let i = 0; i + 1 < n; i++) {
      if (!tops[i] || !tops[i + 1]) continue;
      const z0 = lerp(-length / 2, length / 2, i / (n - 1));
      const z1 = lerp(-length / 2, length / 2, (i + 1) / (n - 1));
      boxOf(m, 'stone', [(s * gap) / 2 - r * 1.3, h, z0 - r], [(s * gap) / 2 + r * 1.3, h * 1.09, z1 + r], { bevel: 0.6 });
    }
  }
};

/** 斷裂的通天階梯：一道往上的石階（每階 h/steps），架在越來越高的拱墩上，頂端斷在半空。 */
const stairway: VistaPieceFn = (m, p, { rng, d }) => {
  const { w, h, run, steps, drop } = p as { w: number; h: number; run: number; steps: number; drop: number };
  const n = d ? steps : Math.round(steps / 2);
  const deep = h * 0.09;
  for (let i = 0; i < n; i++) {
    // 靠近斷口的幾階缺角、下陷。
    const near = i / n;
    const cut = near > 0.86 ? rng.range(0, 0.45) * w : 0;
    const y1 = ((i + 1) / n) * h;
    const z0 = -(i / n) * run;
    plainBox(m, 'stone', [-w / 2 + (i % 2 ? cut : 0), y1 - h / n - deep, z0 - run / n], [w / 2 - (i % 2 ? 0 : cut), y1, z0], undefined, ['-y']);
  }
  for (const s of [-1, 1]) {
    loft(m, 'core', [
      [[s * w * 0.5, -deep * 1.3, 2], [s * w * 0.6, -deep * 1.3, 2], [s * w * 0.6, -deep * 0.55, 2], [s * w * 0.5, -deep * 0.55, 2]],
      [[s * w * 0.5, h * 0.84 - deep * 1.3, -run * 0.84], [s * w * 0.6, h * 0.84 - deep * 1.3, -run * 0.84], [s * w * 0.6, h * 0.84 - deep * 0.55, -run * 0.84], [s * w * 0.5, h * 0.84 - deep * 0.55, -run * 0.84]],
    ], { crease: 20 });
  }
  // 拱墩：每一座都到底部的雲裡。
  const piers = 4;
  for (let i = 0; i < piers; i++) {
    const t = 0.16 + i * 0.22;
    const z = -t * run;
    const top = t * h - deep;
    const pw = run * 0.045;
    loft(m, 'stone', [rectRing(w * 0.42, pw * 1.5, 1, -drop, frame([0, 0, z])), rectRing(w * 0.36, pw, 1, top - h * 0.1, frame([0, 0, z])), rectRing(w * 0.46, pw * 2.4, 1, top + 1, frame([0, 0, z]))], { crease: 30, capA: false });
    if (d) plainBox(m, 'plate', [-w * 0.4, top * 0.45, z - pw * 1.35], [w * 0.4, top * 0.62, z + pw * 1.35]);
  }
};

/** 神殿尖塔：八角、三層收分、頂端有環。用 rot 放倒，靠在隔壁的高樓上。 */
const spire: VistaPieceFn = (m, p, { d }) => {
  const { r, h } = p as { r: number; h: number };
  const at = (y: number, q: number): V3[] => circle(8, r * q, undefined, Math.PI / 8, h * y);
  loft(m, 'stone', [at(0, 1), at(0.32, 0.92), at(0.33, 1.06), at(0.36, 1.06), at(0.37, 0.8), at(0.62, 0.68), at(0.63, 0.82), at(0.655, 0.82), at(0.665, 0.56), at(0.97, 0.06), at(1, 0.04)], { crease: 25 });
  if (d) {
    for (let i = 0; i < 8; i++) {
      const f = frame([0, 0, 0], i * 45);
      plainBox(m, 'shade', [-r * 0.16, h * 0.08, r * 0.86], [r * 0.16, h * 0.26, r * 0.93], f);
      plainBox(m, 'core', [-r * 0.24, h * 0.02, r * 0.9], [-r * 0.17, h * 0.31, r * 1.03], f);
      plainBox(m, 'core', [r * 0.17, h * 0.02, r * 0.9], [r * 0.24, h * 0.31, r * 1.03], f);
    }
  }
  const ring: V3[] = [];
  for (let i = 0; i <= 18; i++) ring.push([Math.cos((i / 18) * TAU) * r * 0.62, h * 0.84 + Math.sin((i / 18) * TAU) * r * 0.62, 0]);
  tube(m, 'brass', ring, r * 0.07, 5, { crease: 70, capA: false, capB: false });
};

/**
 * 剝落的晶格外殼：原本包住整座城的六角外殼剩下的一片。外面是六角裝甲板（有厚度），裡面是縱橫的肋，斷口垂著管線。
 * radius = 曲率半徑；h = 高；arc = 張角（度）；cell = 六角格的大小；tear = 邊緣缺多少。凹面朝 +z。
 */
const shell: VistaPieceFn = (m, p, { rng, d }) => {
  const { radius, h, arc, cell, tear } = p as { radius: number; h: number; arc: number; cell: number; tear: number };
  const half = (arc * Math.PI) / 360;
  // 張角 a、高度 y、往外 o → 座標（整片往內傾，像碗的一角）。
  const at = (a: number, y: number, o: number): V3 => {
    const t = y / h;
    const r = radius * (1 - 0.34 * t * t) + o;
    return [Math.sin(a) * r, y, -Math.cos(a) * r + radius * 0.8];
  };
  const size = d ? cell : cell * 1.6;
  const dy = size * 1.5;
  const da = (size * Math.sqrt(3)) / radius;
  const rows = Math.floor(h / dy);
  const cols = Math.floor((half * 2) / da);
  const phase = rng.range(0, 6);
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const a = -half + (i + (j % 2) * 0.5) * da;
      const y = j * dy;
      // 邊緣參差：離中心越遠越容易缺；上緣有一個大缺口。
      const u = a / half;
      const v = (y / h) * 2 - 1;
      const edge = Math.max(Math.abs(u) ** 1.6, v > 0 ? v ** 2 : Math.abs(v) ** 4 * 0.6) + 0.12 * Math.sin(a * 9 + phase) + 0.08 * Math.sin(y * 0.05 + phase * 2);
      if (edge > 1.02 - tear * 0.22 || Math.hypot(u - 0.24, (v - 0.4) * 0.8) < tear * 0.36) continue;
      const hex = (o: number, k: number): V3[] => Array.from({ length: 6 }, (_, q): V3 => {
        const t = (q / 6) * TAU + Math.PI / 6;
        return at(a + (Math.cos(t) * size * k) / radius, y + Math.sin(t) * size * k, o);
      });
      loft(m, rng.chance(0.14) ? 'core' : 'plate', [hex(0, 0.95), hex(4, 0.95), hex(5.5, 0.82)], { crease: 20 });
    }
  }
  // 肋：直的五道、橫的三道，都在內側，有寬度與厚度。
  const ribs = d ? 5 : 3;
  for (let i = 0; i < ribs; i++) {
    const a = lerp(-half * 0.74, half * 0.74, i / (ribs - 1));
    const top = h * (0.88 - 0.34 * Math.abs(i / (ribs - 1) - 0.4));
    const path = Array.from({ length: 7 }, (_, q): V3 => at(a, (q / 6) * top, -4.5));
    tube(m, 'steel', path, (t) => 5.4 - 1.8 * t, 6, { crease: 40 });
  }
  for (let j = 0; j < (d ? 3 : 1); j++) {
    const y = h * (0.2 + 0.26 * j);
    const e = half * (0.84 - 0.12 * j);
    tube(m, 'steel', Array.from({ length: 9 }, (_, q): V3 => at(lerp(-e, e, q / 8), y, -4)), 3.4, 6, { crease: 40 });
  }
  // 斷口垂下的管線（直徑 2–3 m 的主幹管，不是細線）。
  for (let i = 0; i < (d ? 6 : 2); i++) {
    const a = lerp(-half * 0.6, half * 0.6, (i + 0.5) / (d ? 6 : 2)) + rng.range(-0.05, 0.05);
    const y = h * rng.range(0.3, 0.72);
    const s = at(a, y, -5);
    const drop = h * rng.range(0.14, 0.3);
    tube(m, 'shade', [s, [s[0], s[1] - drop * 0.3, s[2] + 9], [s[0] + rng.range(-4, 4), s[1] - drop, s[2] + 10]], 1.5, 5, { crease: 70 });
  }
};

/** 凍結的瀑布：從斷掉的水道傾瀉而下，凍成一束束冰幔。w = 寬；h = 落差。 */
const icefall: VistaPieceFn = (m, p, { rng, d }) => {
  const { w, h, drop } = p as { w: number; h: number; drop: number };
  // 水道：石造的渡槽，斷在瀑布口。
  for (const s of [-1, 1]) loft(m, 'stone', [rectRing(w * 0.1, w * 0.2, 1, -drop, frame([s * w * 0.62, 0, -w * 0.2])), rectRing(w * 0.08, w * 0.16, 1, h * 1.04, frame([s * w * 0.62, 0, -w * 0.2]))], { crease: 30, capA: false });
  boxOf(m, 'stone', [-w * 0.8, h * 0.94, -w * 0.5], [w * 0.8, h * 1.05, -w * 0.02], { bevel: 1 });
  plainBox(m, 'snow', [-w * 0.78, h * 1.056, -w * 0.48], [w * 0.78, h * 1.09, -w * 0.03]);
  // 瀑布背後與腳下的岩壁：一路到冰原，水花凍在它的平臺上。
  loft(m, 'core', [rectRing(w * 0.66, w * 0.42, w * 0.12, -drop, frame([0, 0, -w * 0.02])), rectRing(w * 0.58, w * 0.36, w * 0.12, h * 0.02, frame([0, 0, 0]))], { crease: 24, capA: false });
  loft(m, 'core', [rectRing(w * 0.54, w * 0.13, w * 0.04, 0, frame([0, 0, -w * 0.2])), rectRing(w * 0.5, w * 0.1, w * 0.04, h * 0.96, frame([0, 0, -w * 0.22]))], { crease: 24, capA: false });
  const n = d ? 11 : 5;
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * 2 - 1;
    const x = u * w * 0.48;
    const foot = h * (0.05 + 0.24 * Math.abs(u) ** 2 * rng.range(0.4, 1.4));
    const r = (w / n) * rng.range(0.62, 0.9);
    const z = w * 0.06 * (1 - u * u) + rng.range(-1, 1);
    const seg = (y: number, k: number, push: number): V3[] => circle(6, r * k, frame([x + u * push * 2, y, z + push]), i);
    loft(m, 'ice', [seg(h * 1.0, 0.7, -2), seg(h * 0.9, 1.05, 2), seg(h * 0.55, 0.86, 3.5), seg(Math.max(foot + 4, h * 0.25), 0.74, 4), seg(foot, 0.12, 4)], { crease: 28 });
  }
  // 底下凍住的水花。
  for (let i = 0; i < (d ? 7 : 3); i++) rock(m, 'ice', [rng.range(-0.6, 0.6) * w, h * 0.02, rng.range(0.02, 0.4) * w], [w * 0.13, h * rng.range(0.07, 0.17), w * 0.12], rng);
};

/** 一排垂直懸吊的石棺：兩座門形架、一道橫梁，石棺以粗鍊吊著。n = 口數。 */
const coffins: VistaPieceFn = (m, p, { rng, d }) => {
  const { w, h, n, drop } = p as { w: number; h: number; n: number; drop: number };
  for (const s of [-1, 1]) loft(m, 'stone', [rectRing(6.5, 7.5, 1.2, -drop, frame([(s * w) / 2, 0, 0])), rectRing(4.4, 5, 1.2, h, frame([(s * w) / 2, 0, 0]))], { crease: 30, capA: false });
  boxOf(m, 'stone', [-w / 2 - 9, h, -6], [w / 2 + 9, h + 9, 6], { bevel: 1 });
  plainBox(m, 'snow', [-w / 2 - 8.4, h + 9.6, -5.4], [w / 2 + 8.4, h + 11, 5.4]);
  const cw = (w * 0.86) / n;
  for (let i = 0; i < n; i++) {
    const x = lerp(-w / 2, w / 2, (i + 1) / (n + 1));
    const drop = h * (0.1 + 0.12 * ((i * 7) % 3));
    const L = h * 0.44;
    const y = h - drop - L;
    const r = cw * 0.36;
    const tilt = frame([x, y, 0], 0, 0, rng.range(-3, 3));
    // 棺：肩寬腳窄的六角形，正面一道暗縫與浮起的蓋板。
    const outline = (k: number): V2[] => [[-r * 0.55 * k, 0], [r * 0.55 * k, 0], [r * k, L * 0.68], [r * 0.6 * k, L], [-r * 0.6 * k, L], [-r * k, L * 0.68]];
    const slab = (z: number, k: number): V3[] => outline(k).map(([a, b]): V3 => [tilt.o[0] + tilt.x[0] * a + tilt.y[0] * b, tilt.o[1] + tilt.x[1] * a + tilt.y[1] * b, z]);
    loft(m, 'core', [slab(-r * 0.6, 0.94), slab(-r * 0.5, 1), slab(r * 0.34, 1)], { crease: 20 });
    loft(m, 'stone', [slab(r * 0.36 + 0.6, 0.86), slab(r * 0.62 + 0.6, 0.76)], { crease: 20 });
    for (const s of [-1, 1]) tube(m, 'steel', [[x + s * r * 0.5, h + 0.5, 0], [x + s * r * 0.42, y + L - 1, 0]], 1, d ? 5 : 3, { crease: 70 });
    if (d) for (let q = 0; q < 3; q++) loft(m, 'ice', [circle(4, r * 0.16, frame([x + (q - 1) * r * 0.36, y + 1, 0])), circle(4, 0.12, frame([x + (q - 1) * r * 0.36, y - L * rng.range(0.1, 0.24), 0]))], { crease: 20 });
  }
};

/** 熔流瀑布：岩壁上的出鐵口，熔流落進下方的河。w = 寬；h = 落差。 */
const lavafall: VistaPieceFn = (m, p, { rng, d }) => {
  const { w, h, drop } = p as { w: number; h: number; drop: number };
  const cliff = (y: number, k: number, z: number): V3[] => Array.from({ length: 11 }, (_, i): V3 => {
    const u = i / 10;
    return [lerp(-w * 1.7, w * 1.7, u) * k, y + (i % 2 ? h * 0.05 : 0), z - Math.sin(u * Math.PI) * w * 0.16 + (i % 2 ? w * 0.1 : 0)];
  });
  const back = (y: number, k: number): V3[] => [[w * 1.7 * k, y, -w * 1.2], [-w * 1.7 * k, y, -w * 1.2]];
  loft(m, 'core', [[...cliff(-drop, 1.3, w * 0.3), ...back(-drop, 1.3)], [...cliff(-h * 0.2, 1.1, w * 0.26), ...back(-h * 0.2, 1.1)], [...cliff(h * 0.4, 1, w * 0.12), ...back(h * 0.4, 1)], [...cliff(h * 0.92, 0.86, 0), ...back(h * 0.92, 0.86)], [...cliff(h * 1.12, 0.6, -w * 0.4), ...back(h * 1.12, 0.6)]], { crease: 18 });
  // 出鐵口：石造的獸口形槽，兩側有墩。
  for (const s of [-1, 1]) boxOf(m, 'stone', [s * w * 0.62 - w * 0.13, h * 0.7, -w * 0.3], [s * w * 0.62 + w * 0.13, h * 1.24, w * 0.44], { bevel: 1 });
  boxOf(m, 'stone', [-w * 0.8, h * 1.12, -w * 0.3], [w * 0.8, h * 1.28, w * 0.38], { bevel: 1 });
  // 熔流：中間厚、兩側薄的一道，往前弧下去。
  const strands = d ? 5 : 3;
  for (let i = 0; i < strands; i++) {
    const u = (i / (strands - 1)) * 2 - 1;
    const x = u * w * 0.4;
    const r = (w / strands) * (0.62 - 0.12 * Math.abs(u));
    const seg = (y: number, k: number, z: number): V3[] => circle(6, r * k, frame([x * (0.9 + 0.1 * k), y, z]), i);
    loft(m, 'molten', [seg(h * 1.0, 0.9, w * 0.1), seg(h * 0.86, 1, w * 0.44), seg(h * 0.4, 0.8, w * 0.56), seg(-drop, 0.95 + 0.2 * rng.float(), w * 0.62)], { crease: 70, capA: false, capB: false });
  }
};

/** 未完成的巨劍：浮在半空，刃還帶著餘熱，柄端是裸露的劍莖。劍尖朝下。 */
const sword: VistaPieceFn = (m, p, { d }) => {
  const { h } = p as { h: number };
  const W = h * 0.075;
  const T = h * 0.022;
  // 菱形截面的劍身。
  const cut = (y: number, w: number, t: number): V3[] => [[w, y, 0], [w * 0.4, y, t], [-w * 0.4, y, t], [-w, y, 0], [-w * 0.4, y, -t], [w * 0.4, y, -t]];
  loft(m, 'steel', [cut(h * 0.1, W * 0.5, T * 0.5), cut(h * 0.22, W * 0.98, T), cut(h * 0.7, W * 1.08, T * 1.15), cut(h * 0.74, W * 1.02, T * 1.15)], { crease: 12, capA: false });
  // 劍尖還沒打完：紅熱的一段。
  loft(m, 'molten', [cut(0, W * 0.08, T * 0.1), cut(h * 0.1, W * 0.5, T * 0.5)], { crease: 12 });
  // 護手：兩片向下彎的爪。
  for (const s of [-1, 1]) loft(m, 'brass', [[[s * W * 0.2, h * 0.74, T * 1.8], [s * W * 0.2, h * 0.79, T * 1.8], [s * W * 0.2, h * 0.79, -T * 1.8], [s * W * 0.2, h * 0.74, -T * 1.8]], [[s * W * 1.9, h * 0.735, T * 1.3], [s * W * 1.9, h * 0.77, T * 1.3], [s * W * 1.9, h * 0.77, -T * 1.3], [s * W * 1.9, h * 0.735, -T * 1.3]], [[s * W * 2.5, h * 0.69, T * 0.5], [s * W * 2.6, h * 0.71, T * 0.5], [s * W * 2.6, h * 0.71, -T * 0.5], [s * W * 2.5, h * 0.69, -T * 0.5]]], { crease: 25 });
  lathe(m, 'core', [[T * 1.0, h * 0.78], [T * 0.85, h * 0.94], [T * 1.7, h * 0.955], [T * 1.7, h * 0.99], [T * 0.6, h]], d ? 8 : 6, { crease: 35 });
  // 血槽。
  if (d) for (const s of [-1, 1]) plainBox(m, 'shade', [-W * 0.13, h * 0.3, s > 0 ? T : -T * 1.6], [W * 0.13, h * 0.68, s > 0 ? T * 1.6 : -T]);
};

/** 倒扣在地上的破穹頂：肋與玻璃殘片，頂上破了一個大洞（樹冠從裡面伸出來）。 */
const dome: VistaPieceFn = (m, p, { rng, d }) => {
  const { r, tilt } = p as { r: number; tilt: number };
  const f = frame([0, 0, 0], 0, tilt);
  const at = (a: number, e: number, k = 1): V3 => {
    const v: V3 = [Math.cos(a) * Math.cos(e) * r * k, Math.sin(e) * r * 0.86 * k, Math.sin(a) * Math.cos(e) * r * k];
    return [f.o[0] + f.x[0] * v[0] + f.y[0] * v[1] + f.z[0] * v[2], f.o[1] + f.x[1] * v[0] + f.y[1] * v[1] + f.z[1] * v[2], f.o[2] + f.x[2] * v[0] + f.y[2] * v[1] + f.z[2] * v[2]];
  };
  const ribs = d ? 16 : 10;
  const tops: number[] = [];
  for (let i = 0; i < ribs; i++) {
    // 一側斷得低，另一側還撐到將近頂端。
    const e = 0.72 + 0.5 * Math.sin((i / ribs) * TAU + 0.6) + rng.range(-0.12, 0.12);
    tops.push(e);
    const a = (i / ribs) * TAU;
    tube(m, 'stone', Array.from({ length: 6 }, (_, q): V3 => at(a, lerp(-0.25, e, q / 5))), r * 0.035, d ? 5 : 4, { crease: 50 });
  }
  for (const e of [0.02, 0.42]) {
    const ring: V3[] = [];
    for (let i = 0; i <= ribs * 2; i++) ring.push(at((i / (ribs * 2)) * TAU, e));
    tube(m, 'brass', ring, r * 0.028, 4, { crease: 60, capA: false, capB: false });
  }
  // 玻璃殘片：有厚度的板，只留靠下的幾片。
  for (let i = 0; i < ribs; i++) {
    for (let j = 0; j < 2; j++) {
      const e0 = j * 0.4 + 0.04;
      const e1 = e0 + 0.34;
      if (e1 > Math.min(tops[i]!, tops[(i + 1) % ribs]!) || rng.chance(0.25 + j * 0.2)) continue;
      const a0 = ((i + 0.1) / ribs) * TAU;
      const a1 = ((i + 0.9) / ribs) * TAU;
      const quad = (k: number): V3[] => [at(a0, e0, k), at(a1, e0, k), at(a1, e1, k), at(a0, e1, k)];
      loft(m, 'ice', [quad(0.985), quad(1.01)], { crease: 15 });
    }
  }
};

/** 根系形成的天然拱橋：三股粗根絞在一起跨過去，橋面長著樹。span = 跨距；h = 拱高。 */
const rootbridge: VistaPieceFn = (m, p, { rng, d }) => {
  const { span, h, drop } = p as { span: number; h: number; drop: number };
  const joints = d ? 15 : 9;
  const arcY = (t: number): number => Math.sin(Math.PI * t) ** 0.8 * h;
  for (let k = 0; k < 3; k++) {
    const path = Array.from({ length: joints }, (_, i): V3 => {
      const t = i / (joints - 1);
      const tw = t * 7 + (k / 3) * TAU;
      const rr = h * 0.09 * (1 + 1.4 * Math.abs(t - 0.5));
      return [lerp(-span / 2, span / 2, t), arcY(t) - (t < 0.02 || t > 0.98 ? h * 0.8 : 0) + Math.sin(tw) * rr, Math.cos(tw) * rr];
    });
    tube(m, 'bark', path, (t) => h * (0.085 + 0.07 * Math.abs(t - 0.5) * 2), d ? 7 : 5, { crease: 70 });
  }
  // 兩頭踩在岩柱上。
  for (const s of [-1, 1]) {
    const c = frame([(s * span) / 2, 0, 0]);
    loft(m, 'core', [circle(9, h * 0.42, c, 0, -drop), circle(9, h * 0.3, c, 0.3, -h * 0.9), circle(9, h * 0.36, c, 0.1, -h * 0.3), circle(9, h * 0.24, c, 0, -h * 0.1)], { crease: 22, capA: false });
    canopy(m, [(s * span) / 2, h * 0.02, h * 0.1], h * 0.4, h * 0.3, rng, 4);
  }
  for (let i = 0; i < (d ? 5 : 3); i++) {
    const t = lerp(0.2, 0.8, i / (d ? 4 : 2));
    canopy(m, [lerp(-span / 2, span / 2, t), arcY(t) + h * 0.16, rng.range(-3, 3)], h * rng.range(0.16, 0.26), h * 0.22, rng, 3);
  }
  // 橋下垂的氣根。
  if (d) for (let i = 0; i < 7; i++) {
    const t = lerp(0.22, 0.78, i / 6);
    const x = lerp(-span / 2, span / 2, t);
    const y = arcY(t);
    tube(m, 'bark', [[x, y, 0], [x + 1.5, y - h * rng.range(0.18, 0.42), 1]], (q) => 1.5 * (1 - 0.7 * q), 4, { crease: 70 });
  }
};

/** 鎖鏈：兩點之間下垂的一串環（local：從原點到 [x, y, z]）。link = 一節的長度。 */
const chain: VistaPieceFn = (m, p, { d }) => {
  const { x, y, z, sag, link } = p as { x: number; y: number; z: number; sag: number; link: number };
  const length = Math.hypot(x, y, z);
  const joints = d ? 9 : 7;
  const n = Math.max(4, Math.min(90, Math.round(length / (link * 0.74))));
  const at = (t: number): V3 => [x * t, y * t - 4 * sag * t * (1 - t), z * t];
  for (let i = 0; i < n; i++) {
    const a = at(i / n);
    const b = at((i + 1) / n);
    const dir = norm(sub(b, a));
    const c = mix(a, b, 0.5);
    const side: V3 = norm([dir[2], 0, -dir[0]]);
    const flat: V3 = i % 2 ? side : [side[1] * dir[2] - side[2] * dir[1], side[2] * dir[0] - side[0] * dir[2], side[0] * dir[1] - side[1] * dir[0]];
    const h = link * 0.56;
    const w = link * 0.27;
    const ring = Array.from({ length: joints }, (_, q): V3 => {
      const t = (q / (joints - 1)) * TAU;
      const u = Math.cos(t) * h;
      const v = Math.sin(t) * w;
      return [c[0] + dir[0] * u + flat[0] * v, c[1] + dir[1] * u + flat[1] * v, c[2] + dir[2] * u + flat[2] * v];
    });
    tube(m, 'steel', ring, link * 0.11, 4, { crease: 80, capA: false, capB: false });
  }
};

/** 主角的台座：從底部升起的一座山。kind：0 階梯神殿、1 冰崖、2 坩堝爐床、3 根與岩。r = 頂面半徑；h = 高。 */
const pedestal: VistaPieceFn = (m, p, { rng, d }) => {
  const { r, h, kind } = p as { r: number; h: number; kind: number };
  if (kind === 0) {
    // 三層收分的神殿基座，每層一圈柱列。
    const tiers = [[1.55, 0, 0.5], [1.3, 0.5, 0.78], [1.05, 0.78, 1]] as const;
    for (const [k, y0, y1] of tiers) {
      const ring = (q: number, y: number): V3[] => rectRing(r * k * q, r * k * q, r * 0.36 * k, y);
      loft(m, 'stone', [ring(0.93, h * y0), ring(0.93, h * y1 - h * 0.05), ring(1.02, h * y1 - h * 0.045), ring(1.02, h * y1)], { crease: 30, capA: false });
      if (!d) continue;
      for (let s = 0; s < 4; s++) {
        const f = frame([0, 0, 0], s * 90);
        const n = 7;
        for (let i = 0; i < n; i++) {
          const x = lerp(-0.56, 0.56, i / (n - 1)) * r * k;
          plainBox(m, 'core', [x - r * 0.035, h * Math.max(y0, 0.28), r * k * 0.93], [x + r * 0.035, h * y1 - h * 0.05, r * k * 0.99], f, ['-y', '+y', '-z']);
        }
      }
    }
    return;
  }
  const n = 13;
  const wob = Array.from({ length: n }, () => rng.range(0.84, 1.18));
  const ring = (k: number, y: number, amp = 1): V3[] => Array.from({ length: n }, (_, i): V3 => {
    const a = (i / n) * TAU;
    const q = r * k * (1 + (wob[i]! - 1) * amp);
    return [Math.cos(a) * q, h * y + (i % 2 ? h * 0.02 * amp : 0), Math.sin(a) * q];
  });
  if (kind === 1) {
    // 冰崖：從冰原拔起的一座冰山，越往上越窄，頂上積雪。
    const y = (t: number): number => 1 - (r * t) / h;
    loft(m, 'ice', [ring(1.5, 0), ring(1.36, y(2.1), 1.5), ring(1.16, y(1.9), 1.2), ring(1.2, y(1.0), 1.6), ring(1.02, y(0.85), 1.2), ring(1.06, y(0.2)), ring(0.98, y(0.06))], { crease: 18, capA: false });
    loft(m, 'snow', [ring(1.0, y(0.06)), ring(0.92, y(0.01)), ring(0.6, 1)], { crease: 40 });
    return;
  }
  if (kind === 2) {
    // 爐床：外圈的石造坩堝、溢出的熔流。
    lathe(m, 'stone', [[r * 0.7, 0], [r * 0.74, h - r * 1.5], [r * 0.86, h - r * 1.46], [r * 0.86, h - r * 1.3], [r * 0.8, h - r * 1.24], [r * 1.04, h - r * 0.36], [r * 1.18, h - r * 0.28], [r * 1.2, h - r * 0.06], [r * 1.1, h - r * 0.06], [r * 1.06, h - r * 0.12]], d ? 20 : 12, { crease: 32, capA: false });
    lathe(m, 'molten', [[r * 1.08, h - r * 0.1], [r * 0.5, h - r * 0.08]], d ? 20 : 12, { crease: 60, capA: false, capB: false });
    lathe(m, 'core', [[r * 0.94, h - r * 0.14], [r * 0.9, h]], d ? 16 : 10, { crease: 32 });
    for (let i = 0; i < 3; i++) {
      const a = 0.9 + i * 1.7;
      const q: V3 = [Math.cos(a), 0, Math.sin(a)];
      tube(m, 'molten', [[q[0] * r * 1.08, h - r * 0.06, q[2] * r * 1.08], [q[0] * r * 1.24, h - r * 0.12, q[2] * r * 1.24], [q[0] * r * 1.25, h - r * 1.2, q[2] * r * 1.25], [q[0] * r * 1.24, 0, q[2] * r * 1.24]], r * 0.055, 6, { crease: 70, capA: false, capB: false });
    }
    return;
  }
  loft(m, 'core', [ring(1.2, 0), ring(1.06, 1 - (r * 2.2) / h, 1.5), ring(1.12, 1 - (r * 1.1) / h, 1.6), ring(0.96, 1 - (r * 0.4) / h), ring(0.94, 0.99)], { crease: 24, capA: false });
  const roots = d ? 12 : 6;
  for (let i = 0; i < roots; i++) {
    const a = (i / roots) * TAU + rng.range(-0.2, 0.2);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const k = rng.range(0.9, 1.1);
    tube(m, 'bark', [[c * r * 0.66, h + r * 0.04, s * r * 0.66], [c * r * 1.02, h - r * 0.1, s * r * 1.02], [c * r * 1.2, h - r * 0.8 * k, s * r * 1.2], [c * r * 1.22, h - r * 2.4 * k, s * r * 1.22], [c * r * 1.34, h - r * 4.6 * k, s * r * 1.34]], (t) => r * (0.1 - 0.075 * t), d ? 6 : 4, { crease: 70 });
  }
  // 岩臺邊緣長出來的樹：貼著臺緣，不是浮在旁邊。
  for (let i = 0; i < (d ? 7 : 4); i++) {
    const a = ((i + 0.5) / (d ? 7 : 4)) * TAU;
    const q = r * rng.range(0.24, 0.34);
    canopy(m, [Math.cos(a) * r * 1.02, h - r * rng.range(0.16, 0.5), Math.sin(a) * r * 1.02], q, q * 0.9, rng, 3);
  }
};

/** 沉眠者身邊的冰：胸口以下的兩側與背後圍著冰壁，正面低一點，露出膝蓋與手。r = 佔地；h = 神像高。 */
const icetomb: VistaPieceFn = (m, p, { rng, d }) => {
  const { h } = p as { h: number };
  const n = d ? 13 : 8;
  for (let i = 0; i < n; i++) {
    // 角度 0 = 正面（+z）。正面的冰只到小腿，往兩側與背後升到胸口。
    const a = (i / n) * TAU + 0.12;
    const side = 0.5 - 0.5 * Math.cos(a);
    // 正面不放：從下面仰望時才看得到膝蓋、手與低垂的臉。
    if (side < 0.3) continue;
    const top = h * (0.02 + 0.44 * side ** 1.5) * rng.range(0.82, 1.1);
    const w = h * rng.range(0.09, 0.12) * (0.45 + 0.55 * Math.min(1, side * 2.2));
    // 橢圓：兩側寬、前後窄，貼著神像的手肘與背。
    const c: V3 = [Math.sin(a) * h * 0.42, 0, Math.cos(a) * h * (Math.cos(a) > 0 ? 0.33 : 0.28)];
    const lean: V3 = [-Math.sin(a) * h * 0.05, 0, -Math.cos(a) * h * 0.05];
    const ring = (y: number, k: number, t: number): V3[] => circle(5, w * k, frame([c[0] + lean[0] * t, y, c[2] + lean[2] * t]), a * 3);
    loft(m, 'ice', [ring(-h * 0.16, 0.7, 1.6), ring(top * 0.45, 1.1, 0.4), ring(top * 0.86, 0.78, 0.8), ring(top, 0.1, 1.3)], { crease: 16 });
  }
  // 冰裡微弱的光：一圈埋在冰腳的亮帶。
  lathe(m, 'lamp', [[h * 0.33, h * 0.012], [h * 0.32, h * 0.03]], d ? 16 : 10, { crease: 60, capA: false, capB: false });
};

/** 運輸船：扁長的船身、兩側貨艙、尾翼與航行燈，長約 l 公尺，船頭朝 +z。 */
const ship: VistaPieceFn = (m, p, { d }) => {
  const { l } = p as { l: number };
  const s = l / 20;
  loft(m, 'plate', [rectRing(1.2 * s, 0.8 * s, 0.4 * s, 0, frame([0, 0.6 * s, 9.6 * s], 0, 90)), rectRing(2.6 * s, 1.5 * s, 0.6 * s, 0, frame([0, 0.5 * s, 4 * s], 0, 90)), rectRing(2.8 * s, 1.8 * s, 0.6 * s, 0, frame([0, 0.6 * s, -7 * s], 0, 90)), rectRing(2 * s, 1.2 * s, 0.4 * s, 0, frame([0, 0.8 * s, -10 * s], 0, 90))], { crease: 25 });
  for (const q of [-1, 1]) {
    boxOf(m, 'steel', [q * 3.1 * s - 1.3 * s, -1.6 * s, -6 * s], [q * 3.1 * s + 1.3 * s, 0.6 * s, 3 * s], { bevel: 0 });
    if (d) plainBox(m, 'plate', [q * 1.8 * s - 0.35 * s, 1.8 * s, -10 * s], [q * 1.8 * s + 0.35 * s, 5 * s, -7 * s]);
    plainBox(m, 'lamp', [q * 4.5 * s - 0.5 * s, -0.8 * s, 1.6 * s], [q * 4.5 * s + 0.5 * s, 0.2 * s, 2.8 * s]);
  }
  plainBox(m, 'lamp', [-0.9 * s, 0.2 * s, -10.6 * s], [0.9 * s, 1.4 * s, -10 * s]);
};

/** 鷹架與燈：主角肩上的比例參考。每層 4 m，w × h 公尺；桿子粗 0.9 m 才不會在遠處閃。 */
const scaffold: VistaPieceFn = (m, p, { d }) => {
  const { w, h } = p as { w: number; h: number };
  const t = Math.max(0.45, w * 0.035);
  for (const x of [-1, 1]) for (const z of [-1, 1]) plainBox(m, 'steel', [(x * w) / 2 - t, 0, (z * w) / 4 - t], [(x * w) / 2 + t, h, (z * w) / 4 + t]);
  const n = Math.max(2, Math.round(h / (d ? 8 : 14)));
  for (let i = 1; i <= n; i++) {
    const y = (h * i) / n;
    plainBox(m, 'steel', [-w / 2 - t, y - t, -w / 4 - t], [w / 2 + t, y + t * 0.6, w / 4 + t]);
    for (const x of [-1, 1]) plainBox(m, 'lamp', [(x * w) / 2 - t * 1.6, y + t * 1.2, w / 4 - t * 1.6], [(x * w) / 2 + t * 1.6, y + t * 4.4, w / 4 + t * 1.6]);
  }
};

/** 高架軌道的一段：箱梁與下方的墩（底部在 −drop）。l = 長（沿 x）。 */
const rail: VistaPieceFn = (m, p, { d }) => {
  const { l, drop, w } = p as { l: number; drop: number; w: number };
  boxOf(m, 'steel', [-l / 2, -2.6, -w / 2], [l / 2, -0.4, w / 2], { bevel: 0 });
  if (d) for (const s of [-1, 1]) plainBox(m, 'plate', [-l / 2, -0.4, (s * w) / 2 - 0.5], [l / 2, 0.6, (s * w) / 2 + 0.5]);
  loft(m, 'stone', [rectRing(2.2, 2.4, 0.5, -drop), rectRing(1.6, 1.8, 0.5, -9), rectRing(3.4, w * 0.55, 0.5, -2.6)], { crease: 30, capA: false });
};

export const VISTA_PIECES = { tower, organ, furnace, grove, forest, colonnade, stairway, spire, shell, icefall, coffins, lavafall, sword, dome, rootbridge, chain, pedestal, icetomb, ship, scaffold, rail } satisfies Record<string, VistaPieceFn>;
export type VistaPieceId = keyof typeof VISTA_PIECES;

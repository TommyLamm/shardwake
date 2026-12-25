// 聖林的建築構件（M7-12）：和天穹神殿（temple.ts）、冰封陵寢（tomb.ts）、鍛神祭壇（altar.ts）用同一套參數，可以在 DressStyle.kinds 裡互換；形狀換成分岔、卵形、漩渦與葉脈。
//   groveBay 立面的一格（樹幹狀的半柱、頂上分枝成拱肋；溫室的葉脈窗、捧種子的隊伍、卵形龕、根脈石板、門楣）／groveCrown 牆頂的樹籬、斷掉的溫室鋼肋／groveCap 塔頂合攏的四根樹幹
//   groveGate 門框（兩棵樹長成的拱）／grovePier 方柱外衣／grovePost 樹幹柱／groveDado 平台側面／planter 花台（低掩體）／seedRack 種子架（高掩體）／greenPod 溫室艙
// 貼牆的 z = 0 是牆面、往 +z 凸出 ≤ 0.35 m。材質槽（themes.ts）：steel＝溫室鋼肋、snow＝苔堆、molten＝樹心與菌類的光、bark＝根與枝。
import { LEAF_CELLS } from '@/world/foliagePattern';
import { curve, leafy, limb, lobe, sown, type LeafKind } from '@/world/ruins/flora';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { IDENTITY, TAU, boxOf, clamp, frame, lathe, lerp, loft, plainBox, toFrame, type Frame, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { bandPanel, glyphRelief, rectMoulding, rectRing } from '@/world/ruins/profiles';
import { flat } from '@/world/ruins/tomb';

// ── 共用的小工具（groveHeroes.ts 也用）──────────────────

/** 卵形的輪廓（逆時針；下圓上尖）：w 寬、h 高，原點在下緣中央；out = 往外偏。 */
export function eggOutline(w: number, h: number, n = 14, out = 0): V2[] {
  return Array.from({ length: n }, (_, i): V2 => {
    const a = (i / n) * TAU - Math.PI / 2;
    const s = Math.sin(a);
    // 上半收尖、下半圓。
    const k = s > 0 ? 1 - 0.34 * s : 1;
    return [Math.cos(a) * (w / 2 + out) * k, h / 2 + s * (h / 2 + out)];
  });
}

/** 沿一圈輪廓的線腳：profile 由外到內 = [往外幾公尺, 凸出幾公尺]。 */
export function eggMould(m: RuinMesh, slot: RuinSlot, w: number, h: number, profile: readonly V2[], f: Frame = IDENTITY, n = 14): void {
  loft(m, slot, profile.map(([out, z]) => {
    const p = eggOutline(w, h, n, out).map(([x, y]) => toFrame(f, x, y, z));
    return [...p, p[0]!];
  }), { open: true, solid: false, crease: 32 });
}

/** 一段貼牆的枝：沿路徑（x, y），半徑 r，凸出壓到 depth 以內；兩端變細。 */
export function vein(m: RuinMesh, path: readonly V2[], r: number | ((t: number) => number), depth: number, slot: RuinSlot = 'bark', sides = 5, steps = 2, f: Frame = IDENTITY): void {
  const rad = typeof r === 'number' ? (t: number): number => r * (1 - 0.35 * t) : r;
  const big = Math.max(rad(0), rad(0.5), rad(1));
  const z = Math.min(depth * 0.45, big * 0.5);
  const k = Math.min(1, (depth - z) / (big * 1.14));
  limb(m, curve(path.map(([x, y]) => toFrame(f, x, y, z)), steps), rad, sides, { slot, flat: { axis: f.z, k }, capA: false, capB: false, flute: slot === 'bark' ? 0.1 : 0 });
}

/** 種子（卵形的浮雕或燈）：中心 (x, y, z)、高 h。 */
export function seed(m: RuinMesh, slot: RuinSlot, o: V3, h: number, f: Frame = IDENTITY, sides = 8): void {
  const w = h * 0.36;
  // 小的（六邊以下）少一圈半。
  const rows: readonly V2[] = sides < 6 ? [[0.05, 0], [0.96, 0.3], [0.8, 0.68], [0.03, 1]] : [[0.05, 0], [0.62, 0.12], [1, 0.36], [0.9, 0.6], [0.45, 0.86], [0.03, 1]];
  lathe(m, slot, rows.map(([r, y]): V2 => [r * w, (y - 0.5) * h]), sides, { frame: { ...f, o: toFrame(f, o[0], o[1], o[2]) }, crease: 70, capA: false, capB: false });
}

/** 尖拱在高度 t（0–1）的半寬比例：下面直、上面收成一點。 */
const ogive = (t: number): number => Math.sqrt(Math.max(0, 1 - t ** 1.9));

// ── 立面 ────────────────────────────────────────────────

export type GroveBayParams = { style: string; width: number; height: number; base: number; foot: number; shafts: string; depth: number; low: number; ruin: number };

function buildBay(m: RuinMesh, p: GroveBayParams, c: RuinContext): void {
  const { rng } = c;
  const [W, H] = [p.width, p.height];
  const run = p.depth < 0.25 || p.low < 0.25;
  const dAt = (y: number): number => (y < 9.5 ? p.low : p.depth);
  const ribTop = H - 0.5;
  const spring = Math.max(p.foot + 3, H - Math.min(7.5, W * 0.62));
  const sides = c.detail === 0 ? 4 : c.detail === 1 ? 5 : 6;
  const fine = c.detail === 2 ? 2 : 1;
  // 束柱：貼在牆上的半棵樹幹——下面三根合成一束，到起拱的高度分開，兩枝往格子中央彎成尖拱、一枝往上到牆頂。
  const trunk = (x: number, inward: readonly number[]): void => {
    const y0 = p.foot;
    const w = 0.62;
    const ring = (y: number, k: number, d: number): V3[] => ([[-1, 0], [-0.86, 0.62], [-0.42, 0.98], [-0.2, 0.74], [0, 1], [0.2, 0.74], [0.42, 0.98], [0.86, 0.62], [1, 0]] as const).map(([a, b]) => [x + a * w * k, y, b * d] as V3);
    const lo = Math.max(0.05, p.low);
    const rows: V3[][] = [ring(y0, 1.22, lo), ring(y0 + 0.9, 1.02, lo * 0.94), ring(lerp(y0, spring, 0.5), 0.8, lo * 0.86), ring(spring - 0.2, 0.74, dAt(spring) * 0.9), ring(spring + 0.8, 0.86, dAt(spring))];
    loft(m, 'stone', c.detail === 0 ? [rows[0]!, rows[2]!, rows[4]!] : rows, { open: true, solid: false, crease: 40 });
    // 板根：兩側往外爬。
    if (y0 < 0.1 && !run && c.detail > 0) for (const s of [-1, 1]) vein(m, [[x + s * 0.4, 1.5], [x + s * 0.72, 0.5], [x + s * 1.15, 0]], 0.17, Math.min(0.33, lo));
    const d = dAt(spring);
    for (const s of inward) {
      const pts: V2[] = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        pts.push([x + s * (W / 2) * (1 - ogive(t)) + s * 0.16, spring + 0.4 + (ribTop - spring - 0.4) * t]);
      }
      vein(m, c.detail === 0 ? [pts[0]!, pts[2]!, pts[4]!] : pts, (t) => 0.27 * (1 - 0.5 * t), d, 'stone', sides, fine);
      // 分叉的小枝（葉脈）。
      if (c.detail > 0) vein(m, [pts[1]!, [lerp(pts[1]![0], x + s * W * 0.2, 0.7), lerp(spring, ribTop, 0.62)], [x + s * W * 0.17, ribTop]], 0.12, d, 'stone', 4, 1);
    }
    vein(m, [[x, spring + 0.5], [x + 0.1, lerp(spring, ribTop, 0.6)], [x, ribTop]], 0.22, d, 'stone', sides, 1);
  };
  if (p.shafts === 'both' || p.shafts === 'left') trunk(-W / 2, [1]);
  if (p.shafts === 'both' || p.shafts === 'right') trunk(W / 2, p.shafts === 'both' ? [-1] : [-1]);
  if (p.shafts === 'left') trunk2(W / 2, -1);
  if (p.shafts === 'right') trunk2(-W / 2, 1);
  // 相鄰那格的束柱：這一格只補它往這邊彎的拱肋。
  function trunk2(x: number, s: number): void {
    const d = dAt(spring);
    const pts: V2[] = Array.from({ length: 5 }, (_, i): V2 => [x + s * (W / 2) * (1 - ogive(i / 4)) + s * 0.16, spring + 0.4 + (ribTop - spring - 0.4) * (i / 4)]);
    vein(m, c.detail === 0 ? [pts[0]!, pts[2]!, pts[4]!] : pts, (t) => 0.27 * (1 - 0.5 * t), d, 'stone', sides, fine);
  }
  // 牆頂下的線腳。
  loft(m, 'stone', ([[H - 0.45, 0], [H - 0.4, 0.8], [H - 0.1, 1], [H, 0.6]] as const).map(([y, k]) => [[-W / 2, y, k * p.depth * 0.8], [W / 2, y, k * p.depth * 0.8]] as V3[]), { open: true, solid: false, crease: 24 });
  const inner = W - 1.9;
  const y0 = p.base + 0.7;
  const y1 = spring + (ribTop - spring) * 0.3;
  const h = y1 - y0;
  if (p.style === 'portal') {
    // 門上：一把葉脈扇。
    const n = c.detail === 0 ? 3 : 5;
    if (h > 1.5) for (let i = 0; i < n; i++) {
      const a = lerp(-1.05, 1.05, i / (n - 1));
      vein(m, [[Math.sin(a) * 0.4, p.base + 0.5], [Math.sin(a) * h * 0.45, p.base + 0.5 + Math.cos(a) * h * 0.6], [clamp(Math.sin(a) * h * 1.1, -inner / 2, inner / 2), p.base + 0.5 + Math.cos(a) * h * 1.05 + 0.4]], 0.16, p.depth, 'stone', 4, 1);
    }
  } else if (p.style !== 'plain' && h > 2.4 && inner > 1.6) {
    // 窗台的線腳：往下斜，不留平面。
    const d = dAt(y0);
    loft(m, 'stone', ([[y0 - 0.55, 0.15], [y0 - 0.3, 0.9], [y0, 0.55]] as const).map(([y, k]) => [[-inner / 2, y, k * d], [inner / 2, y, k * d]] as V3[]), { open: true, solid: false, crease: 24 });
    if (p.style === 'rib') {
      // 溫室的窗：一片大葉子——中肋、左右對生的側脈，裡面是磨舊的暗玻璃。
      const w = Math.min(inner * 0.92, h * 0.62);
      const eh = Math.min(h * 0.98, w * 2.1);
      const f: Frame = { ...IDENTITY, o: [0, y0 + 0.1, 0] };
      flat(m, 'inlay', eggOutline(w, eh, c.detail === 0 ? 8 : c.detail === 1 ? 11 : 16), 0.03, undefined, f);
      eggMould(m, 'stone', w, eh, [[0.34, 0], [0.3, d * 0.9], [0.08, d], [0, 0.03]], f, c.detail === 0 ? 8 : c.detail === 1 ? 11 : 16);
      vein(m, [[0, y0 + 0.15], [0.04, y0 + eh * 0.5], [0, y0 + eh]], 0.13, Math.min(0.2, d), 'steel', 4, 1);
      const k = c.detail === 0 ? 2 : 4;
      for (let i = 0; i < k; i++) for (const s of [-1, 1]) {
        const t = (i + 0.6) / (k + 0.4);
        const yy = y0 + 0.1 + eh * t * 0.8;
        const half = Math.sqrt(Math.max(0, 1 - (2 * (t * 0.8 + 0.16) - 1) ** 2)) * w * 0.48;
        vein(m, [[0, yy], [s * half * 0.55, yy + eh * 0.07], [s * half, yy + eh * 0.17]], 0.075, Math.min(0.16, d), 'steel', 3, 1);
      }
    } else if (p.style === 'relief') {
      // 捧著種子的隊伍：一條或兩條橫幅。
      const rows = h > 7 && c.detail > 0 ? 2 : 1;
      const bh = Math.min(3.4, (h - 0.4) / rows - 0.3);
      for (let r = 0; r < rows; r++) {
        const y = y0 + 0.25 + r * (bh + 0.4);
        flat(m, 'procession', [[inner / 2 - 0.1, y], [inner / 2 - 0.1, y + bh], [-inner / 2 + 0.1, y + bh], [-inner / 2 + 0.1, y]], Math.min(0.1, d * 0.6), ([x, yy]) => [x + c.seed * 1.7, (yy - y) * (8 / bh) * 0.5 + 0.02]);
        loft(m, 'stone', ([[bh, 0.02], [bh + 0.06, d * 0.85], [bh + 0.28, d * 0.7], [bh + 0.34, 0]] as const).map(([dy, z]) => [[-inner / 2, y + dy, z], [inner / 2, y + dy, z]] as V3[]), { open: true, solid: false, crease: 24 });
      }
    } else if (p.style === 'niche') {
      // 卵形的龕，裡面一顆石種子；上方是漩渦的嫩芽。
      const eh = Math.min(h * 0.7, 6);
      const w = Math.min(inner * 0.7, eh * 0.66);
      const f: Frame = { ...IDENTITY, o: [0, y0 + 0.3, 0] };
      const en = c.detail === 2 ? 14 : 10;
      flat(m, 'inlay', eggOutline(w, eh, en), 0.02, undefined, f);
      eggMould(m, 'stone', w, eh, [[0.5, 0], [0.46, d * 0.75], [0.26, d], [0.04, d * 0.55], [0, 0.02]], f, en);
      seed(m, 'core', [0, y0 + 0.3 + eh * 0.42, 0], eh * 0.52, { ...IDENTITY, z: [0, 0, d / (eh * 0.52 * 0.36)] }, c.detail === 0 ? 6 : 10);
      if (c.detail > 0) for (const s of [-1, 1]) vein(m, [[0, y0 + 0.6 + eh], [s * w * 0.25, y0 + 1.1 + eh], [s * w * 0.55, y0 + 0.95 + eh], [s * w * 0.55, y0 + 0.5 + eh], [s * w * 0.34, y0 + 0.55 + eh]], 0.11, d, 'stone', 4, 2);
    } else {
      // root：一整塊根脈石板。
      const top = Math.min(y1, y0 + 9);
      flat(m, 'motif', [[inner / 2 - 0.25, y0 + 0.2], [inner / 2 - 0.25, top - 0.8], [0, top], [-inner / 2 + 0.25, top - 0.8], [-inner / 2 + 0.25, y0 + 0.2]], Math.min(0.08, d * 0.5));
      loft(m, 'stone', ([[0.3, 0], [0.26, d * 0.9], [0.06, d], [0, 0.05]] as const).map(([o, z]) => ([[inner / 2 - 0.25 + o, y0 + 0.2 - o], [inner / 2 - 0.25 + o, top - 0.8], [0, top + o], [-inner / 2 + 0.25 - o, top - 0.8], [-inner / 2 + 0.25 - o, y0 + 0.2 - o], [inner / 2 - 0.25 + o, y0 + 0.2 - o]] as const).map(([x, y]) => [x, y, z] as V3)), { open: true, solid: false, crease: 28 });
    }
  }
  // 牆頂垂下的藤（跑牆面上不放）。
  if (!run && p.ruin > 0.2 && c.detail > 0) {
    const n = Math.round(W * (leafy(c) ? 1.5 : 0.35) * p.ruin * Math.min(1.5, c.density));
    const x0 = rng.sign() * W * 0.28;
    for (let i = 0; i < n; i++) {
      const x = clamp(x0 + rng.range(-0.24, 0.24) * W, -W / 2, W / 2);
      m.sprig('pad', LEAF_CELLS.ivy, [x, H - 0.6 - rng.float() ** 1.5 * Math.min(5, H * 0.22), rng.range(0.08, p.depth * 0.8)], [0, 0.16, 1], rng.range(0.9, 1.5), { yaw: rng.range(-0.4, 0.4), tint: rng.range(0.35, 0.85), sway: 0 });
    }
  }
}

// ── 牆頂 ────────────────────────────────────────────────

export type GroveCrownParams = { type: string; length: number; height: number; depth: number; ruin: number };

/** canopy 牆頂長出來的樹籬／ribs 斷掉的溫室鋼肋（尖拱）與玻璃殘片／roots 翻過牆的巨根。 */
function buildCrown(m: RuinMesh, p: GroveCrownParams, c: RuinContext): void {
  const { rng } = c;
  const [L, H, D] = [p.length, p.height, p.depth];
  loft(m, 'stone', [rectRing(L / 2, D / 2, 0.1, 0), rectRing(L / 2, D / 2, 0.1, 0.35), rectRing(L / 2 - 0.1, D / 2 - 0.12, 0.1, 0.6)], { capA: false, crease: 24 });
  if (p.type === 'ribs') {
    const n = Math.max(2, Math.round(L / 3.6));
    const w = L / n;
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + w * (i + 0.5);
      const lost = rng.float() < p.ruin * 0.5;
      for (const s of [-1, 1]) {
        const top = lost && s > 0 ? 0.55 : 1;
        const pts: V3[] = Array.from({ length: 6 }, (_, k): V3 => {
          const t = (k / 5) * top;
          return [x + s * (w / 2 - 0.12) * ogive(t), 0.4 + (H - 0.4) * t, 0];
        });
        limb(m, pts, (t) => 0.15 * (1 - 0.35 * t), 4, { slot: 'steel', flute: 0 });
      }
      // 葉脈狀的橫肋。
      if (!lost) {
        limb(m, [[x, 0.4, 0], [x, H * 0.95, 0]], 0.09, 4, { slot: 'steel', flute: 0 });
        if (c.detail > 0) for (const t of [0.28, 0.52, 0.74]) for (const s of [-1, 1]) limb(m, [[x, 0.4 + (H - 0.4) * (t - 0.12), 0], [x + s * (w / 2 - 0.12) * ogive(t), 0.4 + (H - 0.4) * t, 0]], 0.055, 3, { slot: 'steel', flute: 0, capA: false, capB: false });
      }
      if (i % 2 === 0) lobe(m, c, [x + w * 0.4, 0.8, 0], [w * 0.42, 0.9, 0.95], 'broad', 0.5, 3);
    }
    return;
  }
  if (p.type === 'roots') {
    const n = Math.max(2, Math.round(L / 2.4));
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1) - 0.5) * L * 0.92;
      const e = clamp(x + rng.range(-1.5, 1.5) * 2, -L / 2, L / 2);
      const top = H * rng.range(0.45, 1);
      limb(m, curve([[x, -0.2, -0.2], [lerp(x, e, 0.3), top * 0.7, 0], [lerp(x, e, 0.6), top, 0.05], [e, -0.1, 0.15]], c.detail === 0 ? 1 : 3), (t) => (0.24 + 0.05 * H) * (1 - 0.4 * t), c.detail === 0 ? 4 : 6, { seed: i });
    }
  }
  // 樹籬：高低起伏的樹團，每隔幾公尺一棵高的。
  const n = Math.max(1, Math.round(L / 3.9));
  for (let i = 0; i < n; i++) {
    const x = (n === 1 ? 0 : (i / (n - 1) - 0.5) * (L - 2.2)) + rng.range(-0.3, 0.3);
    const tall = p.type === 'canopy' && (i + c.seed) % 3 === 1;
    const s = tall ? 0 : rng.range(1.2, 1.8);
    const kind: LeafKind = (i + c.seed) % 4 === 2 ? 'bloom' : (i + c.seed) % 2 ? 'fine' : 'broad';
    if (tall) {
      // 傘形的樹：短而彎的粗幹、往兩側與房間裡攤開的樹團（不是種在牆頭的小盆栽）。
      const r = Math.min(3, H * 0.44);
      const [dx, y] = [rng.range(-0.5, 0.5), H * 0.5];
      const top: V3 = [x + dx, y, 0.1];
      limb(m, curve([[x - dx * 0.8, 0.1, 0], [x - dx * 0.2, H * 0.25, 0.15], top], 2), (t) => 0.4 * (1 - 0.35 * t), 6, { capA: false, capB: false, seed: i });
      for (const [a, b, q, k] of [[-0.95, 0.12, 0.35, 0.62], [0.9, 0.17, 0.05, 0.58], [0.05, 0.36, -0.15, 0.66], [0.2, 0.05, 0.75, 0.42]] as const) {
        if (k < 0.5 && c.detail < 2) continue;
        const e: V3 = [x + dx + a * r, H * (0.52 + b), q];
        if (c.detail > 0 && k > 0.5) limb(m, [top, [lerp(top[0], e[0], 0.55), lerp(y, e[1], 0.35), q * 0.6], e], (t) => 0.2 * (1 - 0.6 * t), 4, { capA: false, capB: false });
        lobe(m, c, e, [r * k, r * k * 0.56, Math.min(1.5, r * k * 0.85)], kind, 0.35 + b * 1.4);
      }
    } else lobe(m, c, [x, 0.55 + s * 0.3, 0], [s * 1.2, s * 0.72, Math.min(1.05, s * 0.85)], kind, 0.55, 3);
  }
}

export type GroveCapParams = { size: number; height: number; open: number; ruin: number };

/** 塔頂：四根樹幹從四角長起來、在上方合攏，中間是空的；頂上一團樹冠。 */
function buildCap(m: RuinMesh, p: GroveCapParams, c: RuinContext): void {
  const s = p.size / 2 - 0.35;
  const H = p.height;
  rectMoulding(m, 'stone', p.size / 2, p.size / 2, [[0.02, 0], [0.1, 0.06], [0.1, 0.4], [-0.3, 0.55]], { chamfer: 0.2, capA: false, capB: false });
  const top = H * 0.62;
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const [x, z] = [Math.cos(a) * s * 1.3, Math.sin(a) * s * 1.3];
    limb(m, curve([[x, 0.1, z], [x * 1.06, top * 0.4, z * 1.06], [x * 0.62, top * 0.78, z * 0.62], [x * 0.1 - z * 0.08, top, z * 0.1 + x * 0.08]], c.detail === 0 ? 1 : 3), (t) => p.size * 0.085 * (1 - 0.45 * t), c.detail === 0 ? 4 : 6, { capA: false, seed: k });
  }
  const r = p.size * 0.5;
  lobe(m, c, [r * 0.35, top + H * 0.02, r * 0.2], [r * 0.8, H * 0.14, r * 0.72], 'broad', 0.35);
  lobe(m, c, [-r * 0.42, top + H * 0.06, -r * 0.1], [r * 0.76, H * 0.15, r * 0.76], 'fine', 0.55);
  lobe(m, c, [0, H - H * 0.16, 0], [r * 0.7, H * 0.16, r * 0.7], 'broad', 0.9);
  m.solid([-p.size / 2, 0, -p.size / 2], [p.size / 2, H * 0.3, p.size / 2]);
}

// ── 門框 ────────────────────────────────────────────────

/** 和 portal（temple.ts）相同的參數：各區的門框可以互換。 */
export type GroveGateParams = { width: number; height: number; live: number; ruin: number; depth: number; trim: number; jambs: boolean; lintel: boolean };

/** 門洞兩側各一棵貼牆的樹，在門楣上方交握；門楣的石板上一條發光晶紋指路。淨空 width × height。 */
function buildGate(m: RuinMesh, p: GroveGateParams, c: RuinContext): void {
  const hw = p.width / 2;
  const h = p.height;
  const d = Math.min(0.34, p.depth);
  const k = p.trim;
  const top = h + 1.25;
  if (p.jambs) for (const s of [-1, 1]) {
    // 門墩的石座與樹幹（內緣固定在門洞邊外 5 公分）。
    const ring = (y: number, o: number, z: number): V3[] => {
      const r: V3[] = [[hw + 0.05, y, 0], [hw + 0.05, y, z * 0.8], [hw + 0.2, y, z], [hw + o * k - 0.12, y, z], [hw + o * k, y, z * 0.5], [hw + o * k, y, 0]];
      return s > 0 ? r : r.map(([x, a, b]): V3 => [-x, a, b]).reverse();
    };
    loft(m, 'stone', [ring(0, 1.42, d), ring(0.7, 1.42, d), ring(0.95, 1.1, d * 0.75), ring(top, 0.92, d * 0.62)], { open: true, solid: false, crease: 24 });
    const x = (o: number): number => s * (hw + o * k);
    vein(m, [[x(1.35), 0.3], [x(0.85), 1.9], [x(1.05), h * 0.55], [x(0.72), h * 0.86], [x(0.9), top + 0.3], [x(0.1), top + 1.9], [x(0.1) * 0.55, top + 2.5]], (t) => 0.32 * k * (1 - 0.45 * t), d, 'bark', c.detail === 0 ? 4 : 6, c.detail === 2 ? 2 : 1);
    if (c.detail > 0) {
      vein(m, [[x(0.5), 0.9], [x(1.08), h * 0.36], [x(0.55), h * 0.72], [x(1.1), top]], 0.15, d, 'bark', 5, 2);
      vein(m, [[x(0.85), top + 0.4], [x(1.3), top + 1.5], [x(0.9), top + 2.4]], 0.17, d, 'bark', 4, 2);
    }
  }
  if (!p.lintel) return;
  const y = top;
  const bh = clamp(p.width * 0.105, 0.6, 1.05);
  const L = hw + 0.95 * k;
  // 門楣：中央微微隆起的石板。
  const N = 6;
  const row = (dy: number, z: number, out = 0): V3[] => Array.from({ length: N + 1 }, (_, i): V3 => {
    const t = (i / N) * 2 - 1;
    return [t * (L + out), y + dy + (dy > bh * 0.6 ? 0.55 * (1 - t * t) : 0), z];
  });
  loft(m, 'stone', [row(0, 0), row(0, d * 0.8), row(bh + 0.4, d * 0.8), row(bh + 0.44, d, 0.1), row(bh + 0.72, d, 0.1), row(bh + 0.9, 0.02)], { open: true, solid: false, crease: 24 });
  const cells = Math.floor((L * 1.86) / bh);
  const lit = p.live > 0 ? Math.max(3, Math.round(cells * p.live)) : 0;
  const strip = (from: number, count: number, live: boolean): void => {
    if (count > 0) bandPanel(m, { ...IDENTITY, o: [(from + count / 2 - cells / 2) * bh, y + 0.2 + bh / 2, d * 0.8 + 0.02] }, count * bh, bh, c.seed % 6, live);
  };
  const a = Math.floor((cells - lit) / 2);
  strip(0, a, false);
  strip(a, lit, true);
  strip(a + lit, cells - a - lit, false);
  // 拱心：一顆種子，樹枝從兩側握住它。
  seed(m, 'brass', [0, y + bh + 1.65, 0.04], Math.min(1.7, p.width * 0.2), { ...IDENTITY, z: [0, 0, Math.min(0.75, 0.42 / (p.width * 0.105))] }, 8);
  if (p.ruin > 0.2 && p.depth > 0.3 && c.detail > 0) for (let i = 0; i < Math.round((leafy(c) ? 14 : 4) * Math.min(1.5, c.density)); i++) {
    const s = i % 2 ? 1 : -1;
    m.sprig('pad', LEAF_CELLS.ivy, [s * (hw + 0.6 * k + c.rng.range(-0.6, 0.6)), top + c.rng.range(0.6, 2.6), 0.2], [0, 0.2, 1], c.rng.range(0.7, 1.1), { yaw: c.rng.range(-0.5, 0.5), tint: c.rng.range(0.3, 0.8), sway: 0 });
  }
}

// ── 柱 ──────────────────────────────────────────────────

export type GrovePierParams = { width: number; height: number; cap: number; flare: number; style: string; skin: number };

/** 方柱外衣：四角各一根細樹幹，往上合到柱頭；四個平面留白給跑牆。style：trunk 樹幹／plain 素／vine 纏藤。 */
function buildPier(m: RuinMesh, p: GrovePierParams, c: RuinContext): void {
  const h = p.width / 2;
  const H = p.height;
  const s = p.skin;
  rectMoulding(m, 'stone', h, h, [[s, 0], [s, 0.6], [0.03, 0.95]], { chamfer: p.width * 0.12, capA: false, capB: false });
  const r = Math.min(0.24, p.width * 0.13);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const o = h - r * 0.62 + Math.min(0.08, s * 0.5);
    limb(m, Array.from({ length: 5 }, (_, i): V3 => [x * o, 0.5 + ((H - 1) * i) / 4, z * o]), (t) => r * (1 - 0.25 * t), c.detail === 0 ? 4 : 6, { slot: p.style === 'plain' ? 'stone' : 'bark', flute: 0.08, capA: false, capB: false, twist: 1 });
    // 柱頭：角上的樹幹往外分枝。
    if (c.detail > 0) for (const [ax, az] of [[1, 0.35], [0.35, 1]] as const) limb(m, curve([[x * o, H - 1.9, z * o], [x * (o + 0.05), H - 1, z * (o + 0.05)], [x * (h * ax + p.flare), H - 0.1, z * (h * az + p.flare)]], 2), (t) => r * 0.6 * (1 - 0.4 * t), 4, { slot: p.style === 'plain' ? 'stone' : 'bark', capA: false, capB: false });
  }
  const e = p.flare;
  rectMoulding(m, 'stone', h, h, [[0.02, H - 0.75], [0.08, H - 0.6], [e, H - 0.25], [e, H]], { chamfer: p.width * 0.1, capA: false, capB: false });
  if (p.cap > 0) boxOf(m, 'stone', [-h - e - 0.06, H, -h - e - 0.06], [h + e + 0.06, H + p.cap, h + e + 0.06], { bevel: 0.14 });
  m.solid([-h, 0, -h], [h, H, h]);
}

export type GrovePostParams = { height: number; dia: number; /** plain 石樹幹／vine 纏藤開花／root 樹皮。 */ style: string; /** 柱頂往外張開的枝（m；0 = 收在柱身附近）。 */ reach: number };

/** 樹幹狀的圓柱：板根、螺旋的筋、柱頂分枝成拱肋。 */
function buildPost(m: RuinMesh, p: GrovePostParams, c: RuinContext): void {
  const R = p.dia / 2;
  const H = p.height;
  const slot: RuinSlot = p.style === 'root' ? 'bark' : 'stone';
  const lift = Math.min(0.14, R * 0.28);
  const k = c.detail === 0 ? 6 : 10;
  const rows = c.detail === 0 ? 2 : clamp(Math.round(H / 1.5), 4, 10);
  limb(m, Array.from({ length: rows + 1 }, (_, i): V3 => [0, (H * i) / rows, 0]), (t) => (R + lift) * (1 + 0.2 * Math.max(0, 1 - t * 6) ** 2 + 0.16 * Math.max(0, t * 6 - 5) ** 2), k, { slot, flute: Math.min(0.1, (lift / R) * 0.6), twist: 0.7, seed: c.seed, capA: false });
  if (c.detail > 0) for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.3;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    limb(m, curve([[x * R * 0.8, 0.95, z * R * 0.8], [x * (R + 0.12), 0.34, z * (R + 0.12)], [x * (R + 0.3), -0.03, z * (R + 0.3)]], 2), (t) => Math.min(0.2, R * 0.32) * (1 - 0.6 * t), c.detail === 2 ? 5 : 4, { slot, capA: false, capB: false });
  }
  // 柱頭：六枝往外張開。
  const out = Math.max(p.reach, 0);
  const n = c.detail === 0 ? 4 : c.detail === 1 ? 5 : 6;
  const y0 = H - Math.max(1.1, out * 0.9);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    const e = R + Math.max(0.3, out);
    limb(m, curve([[x * R * 0.7, y0, z * R * 0.7], [x * (R + (e - R) * 0.3), lerp(y0, H, 0.55), z * (R + (e - R) * 0.3)], [x * e, H - 0.02, z * e]], c.detail === 0 ? 1 : c.detail + 1), (t) => R * 0.3 * (1 - 0.5 * t), c.detail === 0 ? 3 : 4, { slot, capA: false, capB: false });
  }
  if (p.style === 'vine' && c.detail > 0) {
    // 纏上去的藤：貼著柱面繞兩圈，花越高越多。
    const steps = Math.max(8, Math.round(H * 1.6));
    const at = (t: number): V3 => {
      const a = t * TAU * Math.max(1.4, H / 4.5) + c.seed;
      return [Math.cos(a) * (R + lift + 0.06), lerp(0.2, H - 1, t), Math.sin(a) * (R + lift + 0.06)];
    };
    limb(m, Array.from({ length: steps + 1 }, (_, i) => at(i / steps)), 0.07, 4, { capA: false, capB: false });
    if (leafy(c)) for (let i = 0; i < Math.round(H * 2.2); i++) {
      const t = (i + 0.5) / (H * 2.2);
      const q = at(t);
      const l = Math.hypot(q[0], q[2]);
      m.sprig('pad', c.rng.float() < t * 0.55 ? LEAF_CELLS.blossom : LEAF_CELLS.ivy, [q[0] * 1.05, q[1], q[2] * 1.05], [q[0] / l, 0.15, q[2] / l], c.rng.range(0.5, 0.75), { yaw: c.rng.range(-0.6, 0.6), tint: c.rng.range(0.35, 0.9), sway: 0 });
    }
  }
  m.solid([-R, 0, -R], [R, H, R]);
}

// ── 平台的側面 ──────────────────────────────────────────

export type GroveDadoParams = { length: number; height: number; panels: number; ruin: number };

/** 平台側面：石緣下面是一排根——從石縫鑽出來、貼著牆往下爬，之間是石板。 */
function buildDado(m: RuinMesh, p: GroveDadoParams, c: RuinContext): void {
  const { rng } = c;
  const [L, H] = [p.length, p.height];
  const band = Math.min(0.5, H * 0.42);
  loft(m, 'stone', ([[band, 0.03], [band - 0.07, 0.24], [0.1, 0.28], [0, 0.02]] as const).map(([y, z]) => [[-L / 2, H - y, z], [L / 2, H - y, z]] as V3[]), { open: true, solid: false, crease: 24 });
  if (H < 1.2) return;
  loft(m, 'stone', ([[0, 0.3], [0.32, 0.28], [0.5, 0.03]] as const).map(([y, z]) => [[-L / 2, y, z], [L / 2, y, z]] as V3[]), { open: true, solid: false, crease: 24 });
  const n = Math.max(1, Math.round(L / 3.2));
  const w = L / n;
  const [y0, y1] = [0.62, H - band - 0.3];
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + w * (i + 0.5);
    if (y1 - y0 > 1.1) {
      // 卵形的石板，每隔一塊刻字。
      const eh = Math.min(y1 - y0, w * 0.95);
      const f: Frame = { ...IDENTITY, o: [x, (y0 + y1 - eh) / 2, 0] };
      const ew = Math.min(w * 0.72, eh * 1.1);
      flat(m, (i + c.seed) % 2 ? 'motif' : 'core', eggOutline(ew, eh, c.detail === 2 ? 12 : 8), 0.05, undefined, f);
      eggMould(m, 'stone', ew, eh, [[0.2, 0], [0.17, 0.2], [0.03, 0.2], [0, 0.05]], f, c.detail === 2 ? 12 : 8);
      if ((i + c.seed) % 2 === 0 && c.detail > 0 && eh > 1.5) glyphRelief(m, 'stone', { ...IDENTITY, o: [x, (y0 + y1) / 2, 0.05] }, c.warden, c.seed + i, eh * 0.42, 0.07, c.mirror, 6);
    }
    // 兩塊石板之間的根。
    if (c.detail > 0 || i % 2 === 0) {
      const q = x + w / 2;
      if (q > L / 2 - 0.3) continue;
      vein(m, [[q - 0.1, H - 0.3], [q + 0.14 * rng.sign(), H * 0.62], [q - 0.1, H * 0.3], [q + 0.24 * rng.sign(), 0]], 0.16, 0.31, 'bark', 5, c.detail === 2 ? 2 : 1);
      if (c.detail > 0 && p.ruin > 0.2) vein(m, [[q, H * 0.55], [q + rng.sign() * w * 0.2, H * 0.3], [q + rng.sign() * w * 0.26, 0.05]], 0.08, 0.2, 'bark', 4, 2);
    }
  }
}

// ── 掩體 ────────────────────────────────────────────────

export type PlanterParams = { width: number; depth: number; height: number; /** bed 花台／log 倒木／trough 水槽。 */ style: string; /** 種什麼：mixed 花與蕨／fern 蕨／violet 紫花／white 白花。 */ plant: string };

/** 花台：石槽（外形和碰撞盒相差 ≤ 0.1 m）被根撐裂，上面是蕨與花（離檯面 ≤ 0.45 m，蹲著看得到對面）。 */
function buildPlanter(m: RuinMesh, p: PlanterParams, c: RuinContext): void {
  const { rng } = c;
  const [hx, hz, H] = [p.width / 2, p.depth / 2, p.height];
  const long = hx >= hz;
  const [L, B] = [Math.max(hx, hz), Math.min(hx, hz)];
  const g: Frame = long ? IDENTITY : frame([0, 0, 0], 90);
  if (p.style === 'log') {
    // 倒下的樹幹：方盒裡塞得下的粗幹，兩端是年輪。
    const r = Math.min(B, H / 2) + 0.02;
    const n = c.detail === 0 ? 7 : 11;
    const ring = (x: number, k: number): V3[] => Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU;
      const w = 1 + 0.05 * Math.sin(a * 3 + x);
      return toFrame(g, x, H / 2 + Math.sin(a) * (H / 2) * k * w, Math.cos(a) * (B + 0.02) * k * w);
    });
    loft(m, 'bark', [ring(-L, 0.98), ring(-L * 0.4, 1.02), ring(L * 0.3, 0.98), ring(L, 1.02)], { crease: 60, capA: false, capB: false });
    for (const s of [-1, 1]) {
      loft(m, 'core', [ring(s * L, 0.99), ring(s * (L + 0.02), 0.6), ring(s * (L - 0.05), 0.55), ring(s * (L + 0.02), 0.3)], { crease: 20, capA: false });
    }
    // 四周填滿到碰撞盒：根與苔堆。
    loft(m, 'snow', [rectRing(L + 0.06, B + 0.08, 0.2, 0, g), rectRing(L + 0.02, B + 0.05, 0.25, H * 0.2, g), rectRing(L - 0.2, B - r * 0.1, 0.25, H * 0.34, g)], { capA: false, capB: false, crease: 60 });
    limb(m, curve([toFrame(g, -L * 0.7, H * 0.5, B * 0.9), toFrame(g, -L * 0.62, H * 0.95, B * 0.3), toFrame(g, -L * 0.5, H * 0.9, -B * 0.6), toFrame(g, -L * 0.45, 0, -B - 0.05)], 2), (t) => 0.09 * (1 - 0.5 * t), 4, { capA: false, capB: false });
  } else {
    loft(m, 'stone', [rectRing(L + 0.08, B + 0.08, 0.14, 0, g), rectRing(L + 0.08, B + 0.08, 0.14, 0.16, g), rectRing(L - 0.03, B - 0.03, 0.12, 0.26, g), rectRing(L - 0.03, B - 0.03, 0.12, H - 0.3, g), rectRing(L + 0.08, B + 0.08, 0.14, H - 0.2, g), rectRing(L + 0.08, B + 0.08, 0.14, H, g), rectRing(L - 0.14, B - 0.14, 0.08, H, g), rectRing(L - 0.14, B - 0.14, 0.08, H - 0.07, g)], { capA: false, capB: false, crease: 22 });
    loft(m, p.style === 'trough' ? 'ice' : 'snow', [rectRing(L - 0.13, B - 0.13, 0.08, H - 0.07, g), rectRing((L - 0.13) * 0.6, (B - 0.13) * 0.5, 0.08, H + (p.style === 'trough' ? -0.06 : 0.04), g)], { capA: false, crease: 60 });
    // 長邊的卵形淺龕。
    const n = Math.max(1, Math.round((L * 2) / 1.3));
    if (c.detail > (L > 1.6 ? 0 : 1) && H > 0.65) for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
      const f: Frame = { o: toFrame(g, ((i + 0.5) / n - 0.5) * 2 * (L - 0.1), 0.3, s * (B - 0.02)), x: s > 0 ? g.x : [-g.x[0], -g.x[1], -g.x[2]], y: g.y, z: s > 0 ? g.z : [-g.z[0], -g.z[1], -g.z[2]] };
      flat(m, 'motif', eggOutline(((L * 2) / n) * 0.62, H - 0.62, 10), 0.03, undefined, f);
    }
    // 根從槽口翻出來、貼著側面到地上。
    for (let i = 0; i < (c.detail === 0 ? 1 : 3); i++) {
      const s = i % 2 ? 1 : -1;
      const x = rng.range(-0.8, 0.8) * L;
      limb(m, curve([toFrame(g, x, H + 0.02, s * (B - 0.3)), toFrame(g, x + 0.06, H + 0.07, s * (B + 0.02)), toFrame(g, x + 0.16, H * 0.5, s * (B + 0.06)), toFrame(g, x + rng.range(-0.3, 0.3), 0, s * (B + 0.16))], c.detail === 2 ? 2 : 1), (t) => 0.085 * (1 - 0.55 * t), 4, { capA: false, capB: false });
    }
  }
  if (p.style !== 'trough') {
    const n = sown(L * B * 4 * (p.style === 'log' ? 0.8 : 2.6) + 2, c);
    for (let i = 0; i < n; i++) {
      const [x, z] = [rng.range(-1, 1) * (L - 0.3), rng.range(-1, 1) * Math.max(0.05, B - 0.32)];
      const h = p.style === 'log' ? rng.range(0.16, 0.26) : rng.range(0.32, 0.45);
      const f = rng.float();
      const cell = p.plant === 'violet' || (p.plant === 'mixed' && f < 0.28) ? LEAF_CELLS.violet : p.plant === 'white' || (p.plant === 'mixed' && f < 0.42) ? LEAF_CELLS.white : LEAF_CELLS.fern;
      m.sprig('tuft', cell, toFrame(g, x, H - 0.06, z), [0, 1, 0], h * 1.75, { height: h, yaw: rng.range(0, TAU), tint: rng.range(0.3, 0.95), sway: 0.05 });
    }
    // 中、低畫質：槽裡是低矮的葉團。
    if (!leafy(c) && p.style !== 'log') for (let i = 0; i < Math.max(1, Math.round(L * 1.1)); i++) {
      const k = Math.max(1, Math.round(L * 1.1));
      const q = toFrame(g, ((i + 0.5) / k - 0.5) * 2 * (L - 0.2), H, 0);
      lobe(m, { ...c, detail: 0 }, q, long ? [((L * 2) / k) * 0.5, 0.26, Math.max(0.2, B - 0.2)] : [Math.max(0.2, B - 0.2), 0.26, ((L * 2) / k) * 0.5], i % 2 ? 'fine' : 'broad', 0.6);
    }
  }
  m.solid([-hx, 0, -hz], [hx, H, hz]);
}

export type SeedRackParams = { width: number; depth: number; height: number; /** rack 種子架／bough 樹樁。 */ style: string };

/** 高掩體：三層的種子架。立柱是細樹幹，每一格一顆種子，少數還亮著；頂上長滿嫩芽。 */
function buildRack(m: RuinMesh, p: SeedRackParams, c: RuinContext): void {
  const { rng } = c;
  const [hx, hz, H] = [p.width / 2, p.depth / 2, p.height];
  // 實心的背板（擋得住視線）與三層層板。
  plainBox(m, 'inlay', [-hx + 0.06, 0.1, -hz + 0.06], [hx - 0.06, H - 0.1, hz - 0.06]);
  for (const t of [0, 0.36, 0.68, 0.96]) loft(m, 'stone', ([[0, -0.02], [0.03, 0.07], [0.13, 0.07], [0.18, -0.02]] as const).map(([y, o]) => rectRing(hx + o, hz + o, 0.08, (H - 0.18) * t + y)), { capA: false, capB: t > 0.9, crease: 24 });
  for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    const [half, dist] = k % 2 === 0 ? [hx, hz] : [hz, hx];
    const n = Math.max(1, Math.round((half * 2) / 0.95));
    for (let i = 0; i <= n; i++) {
      const x = -half + (half * 2 * i) / n;
      if (i < n || k % 2 === 0) limb(m, [toFrame(f, x, 0.05, dist), toFrame(f, x + 0.05, H * 0.5, dist + 0.02), toFrame(f, x, H - 0.08, dist)], 0.07, 4, { slot: 'bark', capA: false, capB: false });
      if (i === n) continue;
      const w = (half * 2) / n;
      if (c.detail > 0 || i % 2 === 0) for (const t of [0.05, 0.42, 0.74]) {
        const lit = (i * 7 + k * 3 + Math.round(t * 10) + c.seed) % 5 === 0;
        seed(m, lit ? 'molten' : 'core', [x + w / 2, (H - 0.18) * t + 0.42, dist - 0.02], 0.5, { ...f, z: [f.z[0] * 0.55, f.z[1] * 0.55, f.z[2] * 0.55] }, c.detail === 2 ? 6 : 5);
      }
    }
  }
  for (let i = 0; i < sown(hx * hz * 4 * 1.6 + 3, c); i++) {
    const h = rng.range(0.24, 0.34);
    m.sprig('tuft', i % 4 === 0 ? LEAF_CELLS.white : LEAF_CELLS.fern, [rng.range(-0.86, 0.86) * hx, H - 0.05, rng.range(-0.8, 0.8) * hz], [0, 1, 0], h * 1.8, { height: h, yaw: rng.range(0, TAU), tint: rng.range(0.4, 1), sway: 0.04 });
  }
  m.solid([-hx, 0, -hz], [hx, H, hz]);
}

export type GreenPodParams = { dia: number; height: number; /** 圓柱頂部環的高度與比艙體多出的半徑。 */ cap: number; flare: number; broken: boolean };

/** 溫室艙：石座、一圈往上合攏的鋼肋；玻璃早就破了，裡面的植物擠出來（凸出 ≤ 0.33 m）。 */
function buildPod(m: RuinMesh, p: GreenPodParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.dia / 2;
  const H = p.height;
  const n = c.detail === 0 ? 8 : 14;
  lathe(m, 'stone', [[R + 0.26, 0], [R + 0.26, 0.3], [R + 0.04, 0.44], [R + 0.04, 0.82], [R + 0.18, 0.92], [R + 0.18, 1.04], [R - 0.1, 1.08]], n, { capA: false, capB: false, crease: 26 });
  // 裡面：一團擠滿的葉子，剛好蓋住玻璃圓柱。
  const body = H - p.cap - 1;
  lathe(m, 'leaf', [[R - 0.12, 1], [R + 0.02, 1 + body * 0.25], [R + 0.05, 1 + body * 0.6], [R - 0.04, H - p.cap]], c.detail === 0 ? 7 : 11, { crease: 80, capA: false, capB: false });
  const ribs = c.detail === 0 ? 5 : 8;
  for (let i = 0; i < ribs; i++) {
    const a = ((i + 0.5) / ribs) * TAU;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    const at = (r: number, y: number): V3 => [x * r, y, z * r];
    limb(m, [at(R + 0.1, 0.95), at(R + 0.16, 1 + body * 0.35), at(R + 0.14, 1 + body * 0.75), at(R + p.flare, H - p.cap)], 0.075, 4, { slot: 'steel', flute: 0, capA: false, capB: false });
  }
  lathe(m, 'stone', [[R + p.flare - 0.04, H - p.cap - 0.12], [R + p.flare + 0.12, H - p.cap], [R + p.flare + 0.12, H - 0.08], [R + p.flare, H], [0.3, H + 0.01]], n, { capA: false, crease: 28 });
  if (leafy(c)) for (let i = 0; i < Math.round(R * body * 9); i++) {
    const a = i * 2.39996;
    const y = 1 + body * ((i + 0.5) / Math.round(R * body * 9));
    m.sprig('pad', i % 6 === 0 ? LEAF_CELLS.blossom : i % 2 ? LEAF_CELLS.broad : LEAF_CELLS.ivy, [Math.cos(a) * (R + 0.14), y, Math.sin(a) * (R + 0.14)], [Math.cos(a), rng.range(0, 0.5), Math.sin(a)], rng.range(0.6, 0.95), { yaw: rng.range(-1, 1), tint: rng.range(0.2, 0.8), sway: 0.02 });
  }
  if (leafy(c)) for (let i = 0; i < Math.round(R * 7); i++) {
    const a = rng.range(0, TAU);
    m.sprig('tuft', i % 3 ? LEAF_CELLS.fern : LEAF_CELLS.violet, [Math.cos(a) * (R - 0.2) * rng.float(), H - 0.02, Math.sin(a) * (R - 0.2) * rng.float()], [0, 1, 0], 0.6, { height: 0.36, yaw: a, tint: rng.range(0.4, 0.9), sway: 0.04 });
  }
  m.solid([-R, 0, -R], [R, H, R]);
}

const L2 = (a: number, b: number) => (_p: unknown, d: number): number => (d === 2 ? b : a);

export const GROVE = [
  defineRuin<GroveBayParams>({
    kind: 'groveBay', label: '聖林立面', group: 'wall', limit: L2(1500, 2000),
    defaults: { style: 'rib', width: 10, height: 28.4, base: 0, foot: 0, shafts: 'both', depth: 0.34, low: 0.34, ruin: 0.5 },
    options: { style: ['rib', 'relief', 'niche', 'root', 'portal', 'plain'], shafts: ['both', 'left', 'right', 'none'] },
    ranges: { width: [5, 14, 0.5], height: [10, 36, 0.5], base: [0, 16, 0.5], foot: [0, 16, 0.5], depth: [0.05, 0.35, 0.01], low: [0.05, 0.35, 0.01], ruin: [0, 1, 0.05] },
    variants: [{ label: '葉脈窗', params: {} }, { label: '捧種子的隊伍', params: { style: 'relief' } }, { label: '卵形龕', params: { style: 'niche' } }, { label: '根脈石板', params: { style: 'root' } }, { label: '門楣', params: { style: 'portal', base: 11 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 1.5, -0.1, -0.45], max: [p.width / 2 + 1.5, p.height + 0.3, 0.5] }),
    build: buildBay,
  }),
  defineRuin<GroveCrownParams>({
    kind: 'groveCrown', label: '聖林牆頂', group: 'crown', limit: L2(4200, 6000), soft: true,
    defaults: { type: 'canopy', length: 14, height: 6, depth: 1, ruin: 0.4 },
    options: { type: ['canopy', 'ribs', 'roots'] },
    ranges: { length: [2, 40, 0.5], height: [1, 14, 0.5], depth: [0.6, 2, 0.1], ruin: [0, 1, 0.05] },
    variants: [{ label: '樹籬', params: {} }, { label: '溫室鋼肋', params: { type: 'ribs' } }, { label: '翻過牆的根', params: { type: 'roots', height: 3 } }],
    bounds: (p) => ({ min: [-p.length / 2 - 1.6, -0.5, -p.depth / 2 - 1.6], max: [p.length / 2 + 1.6, p.height * 1.25 + 1.8, p.depth / 2 + 1.6] }),
    build: buildCrown,
  }),
  defineRuin<GroveCapParams>({
    kind: 'groveCap', label: '塔頂合攏的樹', group: 'crown', limit: L2(1700, 2400), soft: true,
    defaults: { size: 6.5, height: 14, open: 6, ruin: 0.3 },
    ranges: { size: [3, 14, 0.5], height: [3, 30, 0.5], open: [2, 12, 0.5], ruin: [0, 1, 0.05] },
    variants: [{ label: '塔頂合攏的樹', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.8, -0.05, -p.size * 0.8], max: [p.size * 0.8, p.height * 1.15 + 1, p.size * 0.8] }),
    build: buildCap,
  }),
  defineRuin<GroveGateParams>({
    kind: 'groveGate', label: '樹拱門框', group: 'wall', limit: L2(900, 1000),
    defaults: { width: 10, height: 8, live: 1, ruin: 0.4, depth: 0.36, trim: 1, jambs: true, lintel: true },
    ranges: { width: [4, 14, 0.5], height: [4, 12, 0.5], live: [0, 1, 0.05], ruin: [0, 1, 0.05], depth: [0.05, 0.36, 0.01], trim: [0.3, 1, 0.05] },
    variants: [{ label: '主路線', params: {} }, { label: '支線', params: { width: 6, height: 6, live: 0.45 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 2, -0.05, -0.6], max: [p.width / 2 + 2, p.height + 5, 0.5] }),
    build: buildGate,
  }),
  defineRuin<GrovePierParams>({
    kind: 'grovePier', label: '四角樹幹的方柱', group: 'column', limit: L2(1300, 1500),
    defaults: { width: 2, height: 14, cap: 0.8, flare: 0.2, style: 'trunk', skin: 0.17 },
    options: { style: ['trunk', 'plain'] },
    ranges: { width: [0.8, 5, 0.1], height: [4, 30, 0.5], cap: [0, 1.5, 0.1], flare: [0.1, 0.4, 0.05], skin: [0.05, 0.17, 0.01] },
    variants: [{ label: '四角樹幹', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - p.flare - 0.3, -0.05, -p.width / 2 - p.flare - 0.3], max: [p.width / 2 + p.flare + 0.3, p.height + p.cap + 0.1, p.width / 2 + p.flare + 0.3] }),
    build: buildPier,
  }),
  defineRuin<GrovePostParams>({
    kind: 'grovePost', label: '樹幹柱', group: 'column', limit: L2(1500, 1900),
    defaults: { height: 8, dia: 1.2, style: 'plain', reach: 0 },
    options: { style: ['plain', 'vine', 'root'] },
    ranges: { height: [2.4, 36, 0.5], dia: [0.5, 6, 0.1], reach: [0, 6, 0.1] },
    variants: [{ label: '石樹幹', params: {} }, { label: '纏藤', params: { style: 'vine' } }, { label: '張開的柱頭', params: { style: 'root', reach: 2.4 } }],
    bounds: (p) => ({ min: [-p.dia * 0.7 - 0.6 - p.reach, -0.1, -p.dia * 0.7 - 0.6 - p.reach], max: [p.dia * 0.7 + 0.6 + p.reach, p.height + 0.3, p.dia * 0.7 + 0.6 + p.reach] }),
    build: buildPost,
  }),
  defineRuin<GroveDadoParams>({
    kind: 'groveDado', label: '平台的根與石板', group: 'wall', limit: L2(3600, 4200),
    defaults: { length: 14, height: 5, panels: 4, ruin: 0.3 },
    ranges: { length: [1.4, 40, 0.5], height: [0.6, 16, 0.2], panels: [1, 10, 1], ruin: [0, 1, 0.05] },
    variants: [{ label: '平台的根與石板', params: {} }, { label: '樓板側緣', params: { height: 0.6, length: 8 } }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.3, -0.1, -0.2], max: [p.length / 2 + 0.3, p.height + 0.1, 0.4] }),
    build: buildDado,
  }),
  defineRuin<PlanterParams>({
    kind: 'planter', label: '花台', group: 'wall', limit: L2(1300, 1600),
    defaults: { width: 3.6, depth: 1.6, height: 0.8, style: 'bed', plant: 'mixed' },
    options: { style: ['bed', 'log', 'trough'], plant: ['mixed', 'fern', 'violet', 'white'] },
    ranges: { width: [0.6, 14, 0.1], depth: [0.6, 14, 0.1], height: [0.4, 2, 0.05] },
    variants: [{ label: '花台', params: {} }, { label: '倒木', params: { style: 'log', height: 1.2 } }, { label: '水槽', params: { style: 'trough' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.4, -0.05, -p.depth / 2 - 0.4], max: [p.width / 2 + 0.4, p.height + 0.55, p.depth / 2 + 0.4] }),
    build: buildPlanter,
  }),
  defineRuin<SeedRackParams>({
    kind: 'seedRack', label: '種子架', group: 'wall', limit: L2(3600, 4400),
    defaults: { width: 5, depth: 1.4, height: 2.5, style: 'rack' },
    options: { style: ['rack'] },
    ranges: { width: [0.6, 14, 0.1], depth: [0.4, 6, 0.1], height: [1.8, 6, 0.1] },
    variants: [{ label: '種子架', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.3, -0.05, -p.depth / 2 - 0.3], max: [p.width / 2 + 0.3, p.height + 0.5, p.depth / 2 + 0.3] }),
    build: buildRack,
  }),
  defineRuin<GreenPodParams>({
    kind: 'greenPod', label: '溫室艙', group: 'column', limit: L2(900, 1100),
    defaults: { dia: 3, height: 4, cap: 0.5, flare: 0.1, broken: true },
    ranges: { dia: [1, 8, 0.1], height: [2.4, 12, 0.5], cap: [0.3, 2, 0.1], flare: [0, 0.6, 0.05] },
    variants: [{ label: '溫室艙', params: {} }],
    bounds: (p) => ({ min: [-p.dia / 2 - 0.6, -0.05, -p.dia / 2 - 0.6], max: [p.dia / 2 + 0.6, p.height + 0.5, p.dia / 2 + 0.6] }),
    build: buildPod,
  }),
];

// 聖林的主角（M7-12）：每一間房最大的那個東西，與三種機關的外型。貼牆的 z = 0 是牆面、往 +z 凸出；3 m 以下的部分都壓在 0.35 m 以內。
//   worldTree 樹幹嵌著半張育者臉的巨樹／trunkGate 裂開的樹幹大門／treeArch 兩棵樹長成的拱門／stoneFlower 石花／giantRib 跨過谷地的肋骨與樹枝拱
//   greatRoot 橫過房間的巨根、倒下的巨枝／handTree 掌心長樹的手／waterHands 捧著水的手、waterFall 水幕／seedLamps 種子燈、prayers 祈願牌、wisteria 紫藤環
//   rootCurtain 氣根簾／rootCradle 捧著寶箱的根／seedShip 種子船／hangingIsle 長著樹的方位石／ringStump 年輪發光的樹樁／lecturer 被樹取代的講者
//   treeBraid 三股樹絞成的塔頂／growerKnees 育者的膝／feedPipes 灌溉管／towerVine 纏塔的藤／greenVault 溫室穹頂的鋼肋／rootStele 根纏住的石碑／leafHalo 神像背後的葉形光背
//   springBud 彈射花苞／fungusBed 菌叢／raft 移動平台（後兩者的動作在 GardenHazardVisuals）
import { LEAF_CELLS, type LeafCell } from '@/world/foliagePattern';
import { droop } from '@/world/ruins/altar';
import { field } from '@/world/ruins/crypt';
import { hand } from '@/world/ruins/figure';
import { buttress, canopy, curve, leafy, limb, lobe, sown, type LeafKind } from '@/world/ruins/flora';
import { eggOutline, seed, vein } from '@/world/ruins/grove';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { IDENTITY, TAU, boxOf, clamp, frame, lathe, lerp, loft, norm, plainBox, smoothstep, toFrame, type Frame, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { bandPanel, catenary, glyphRelief, rectRing, rod } from '@/world/ruins/profiles';
import { flat } from '@/world/ruins/tomb';

const bump = (x: number, s: number): number => Math.exp(-(x * x) / (s * s));

/** 貼牆的一塊鼓起：每一列 = [高度, 左, 右, 凸出]，截面是有直筋的半橢圓（樹幹、衣袍）。 */
function hump(m: RuinMesh, slot: RuinSlot, rows: readonly (readonly [number, number, number, number])[], n: number, flute = 0.08, folds = 4, seedOf = 0, crease = 65): void {
  loft(m, slot, rows.map(([y, x0, x1, d], j) => Array.from({ length: n + 1 }, (_, i): V3 => {
    const u = i / n;
    const r = Math.max(0, 1 - (2 * u - 1) ** 2) ** 0.42;
    return [lerp(x0, x1, u), y, d * r * (1 - flute + flute * Math.sin(u * folds * TAU + j * 0.5 + seedOf))];
  })), { open: true, solid: false, crease });
}

/** 撒在一段枝上的蕨與垂藤（懸在高處；大小不受貼地的限制）。 */
function epiphytes(m: RuinMesh, c: RuinContext, path: readonly V3[], r: number, per: number, hang: LeafCell = 'moss'): void {
  if (!leafy(c)) return;
  const { rng } = c;
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = [path[i]!, path[i + 1]!];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    for (let k = 0; k < Math.round(L * per); k++) {
      const t = rng.float();
      const p: V3 = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
      if (rng.float() < 0.6) m.sprig('tuft', rng.float() < 0.8 ? LEAF_CELLS.fern : LEAF_CELLS.white, [p[0], p[1] + r * 0.72, p[2] + rng.range(-0.5, 0.5) * r], [0, 1, 0], rng.range(1, 1.7), { height: rng.range(0.6, 1), yaw: rng.range(0, 3), tint: rng.range(0.4, 1), sway: 0.05 });
      else {
        const h = rng.range(1, 2.6);
        m.sprig('strand', LEAF_CELLS[hang], [p[0], p[1] - r * 0.7, p[2]], [0, 1, 0], h * 0.55, { height: h, yaw: rng.range(0, 3), tint: rng.range(0.3, 0.8), sway: 0.08 });
      }
    }
  }
}

// ── 巨樹 ────────────────────────────────────────────────

export type WorldTreeParams = { dia: number; trunk: number; height: number; crown: number; /** 樹冠的高。 */ crownHeight: number; /** 結構環：底、高、直徑（臉的冠冕）。 */ ring: number; ringHeight: number; ringDia: number };

/** 育者的臉（單位：半寬 = 1；y −1.3 下巴 … 1.25 額頂）：閉著眼、長鼻、顴骨高。 */
function growerFace(x: number, y: number): number {
  const ax = Math.abs(x);
  const jaw = y < -0.15 ? 1 - 0.42 * smoothstep(-0.15, -1.3, y) : 1;
  const e = (x / (0.96 * jaw)) ** 2 + (y > 0 ? (y / 1.36) ** 2 : (y / 1.34) ** 2);
  let h = Math.sqrt(Math.max(0, 1 - e)) * 0.7;
  const lid = 1 - ((ax - 0.42) / 0.29) ** 2 - ((y - 0.18) / 0.16) ** 2;
  h += 0.13 * bump(y - 0.5 + 0.2 * ax * ax, 0.1) * smoothstep(0.9, 0.45, ax) * (0.5 + 0.5 * smoothstep(0, 0.14, ax));
  h -= 0.19 * bump(ax - 0.42, 0.25) * bump(y - 0.18, 0.2);
  if (lid > 0) h += 0.17 * Math.sqrt(lid);
  const lash = 0.08 - 0.08 * (1 - ((ax - 0.42) / 0.29) ** 2);
  if (Math.abs(ax - 0.42) < 0.3) h -= 0.12 * bump(y - lash, 0.032);
  const nose = smoothstep(0.46, 0.22, y) * smoothstep(-0.36, -0.27, y);
  h += (0.13 + 0.24 * smoothstep(0.42, -0.24, y)) * nose * bump(x, 0.1 + 0.1 * smoothstep(0.1, -0.26, y));
  h += 0.08 * bump(ax - 0.58, 0.2) * bump(y + 0.12, 0.22);
  h += (0.1 * bump(y + 0.53, 0.06) + 0.12 * bump(y + 0.7, 0.075) - 0.08 * bump(y + 0.61, 0.026)) * bump(x, 0.27) + 0.12 * bump(x, 0.22) * bump(y + 1.06, 0.16);
  return h;
}

function buildWorldTree(m: RuinMesh, p: WorldTreeParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.dia / 2;
  const H = p.trunk;
  const k = c.detail === 0 ? 10 : c.detail === 1 ? 20 : 28;
  // 截面最凹的地方也蓋得住碰撞圓柱（R），鼓起的地方不超過 R + 0.34。
  const rad = (t: number): number => R + 0.17 + 0.1 * Math.max(0, 1 - t * 9) + 1.1 * smoothstep(0.72, 1, t) ** 2;
  const rows = c.detail === 0 ? 5 : 14;
  limb(m, Array.from({ length: rows + 1 }, (_, i): V3 => [0, (H * i) / rows - (i === 0 ? 0.05 : 0), 0]), rad, k, { flute: 0.05, twist: 0.35, capB: false, seed: 2 });
  buttress(m, c, R + 0.1, 0.2, 3.4, c.detail === 0 ? 4 : c.detail === 1 ? 8 : 12);
  // 樹幹上的粗筋：螺旋往上，跨過冠冕再張開成枝。
  for (let i = 0; i < (c.detail === 0 ? 2 : 6); i++) {
    const a0 = 2.6 + i * 0.92;
    const pts = Array.from({ length: 6 }, (_, j): V3 => {
      const t = j / 5;
      const a = a0 + t * 1.3;
      const r = R + 0.08 + 0.5 * smoothstep(0.7, 1, t);
      return [Math.cos(a) * r, 0.2 + H * 0.96 * t, Math.sin(a) * r];
    });
    limb(m, curve(pts, 2), (t) => 0.24 + 0.22 * smoothstep(0.5, 1, t), 5, { capA: false, capB: false, seed: i });
  }
  // 冠冕：原本的結構環，纏著根。
  const rr = p.ringDia / 2;
  lathe(m, 'steel', [[rr - 0.35, p.ring - 0.08], [rr + 0.06, p.ring], [rr + 0.12, p.ring + p.ringHeight * 0.5], [rr + 0.06, p.ring + p.ringHeight], [rr - 0.35, p.ring + p.ringHeight + 0.26]], c.detail === 0 ? 12 : 24, { capA: false, capB: false, crease: 26 });
  const teeth = c.detail === 0 ? 5 : 9;
  for (let i = 0; i < teeth; i++) {
    const a = Math.PI / 2 + ((i - (teeth - 1) / 2) / teeth) * 2.5;
    const f: Frame = { o: [Math.cos(a) * (rr + 0.06), p.ring + p.ringHeight * 0.4, Math.sin(a) * (rr + 0.06)], x: [-Math.sin(a), 0, Math.cos(a)], y: [0, 1, 0], z: [Math.cos(a), 0, Math.sin(a)] };
    const h = 1.5 - 0.22 * Math.abs(i - (teeth - 1) / 2);
    seed(m, 'brass', [0, h * 0.5, 0.02], h * 1.5, f, c.detail === 2 ? 8 : 5);
  }
  // 半張臉：左半是石頭，右半被樹皮吃掉；額頭頂著冠冕。
  const F = R * 1.2;
  const y0 = p.ring - 2.55 * F - 0.05;
  const z0 = R * 0.66;
  const K = F * 0.92;
  const edge = (y: number): number => 0.2 + 0.16 * Math.sin(y * 4.1 + 0.6) + 0.08 * Math.sin(y * 9.3);
  field(m, 'core', -0.97 * F, 0.62 * F, y0, y0 + 2.52 * F, c.detail === 0 ? 14 : c.detail === 1 ? 26 : 40, c.detail === 0 ? 20 : c.detail === 1 ? 44 : 66, (x, y) => {
    const [u, v] = [x / F, (y - y0) / F - 1.3];
    if (u > edge(v) + 0.1 || growerFace(u, v) < 0.012) return null;
    // 靠近邊界的地方沉進樹皮。
    return z0 + growerFace(u, v) * K - 0.5 * smoothstep(edge(v) - 0.12, edge(v) + 0.1, u);
  });
  // 頭的左側：沿著臉的輪廓往後收進樹幹。
  const rim = (v: number): number => -0.955 * (v < -0.15 ? 1 - 0.42 * smoothstep(-0.15, -1.3, v) : 1) * Math.sqrt(Math.max(0, 1 - (v / 1.35) ** 2));
  const nv = c.detail === 0 ? 6 : 12;
  const vs = Array.from({ length: nv + 1 }, (_, i) => lerp(-1.3, 1.26, i / nv));
  loft(m, 'core', [[1, 0.02], [0.98, -0.5], [0.8, -1]].map(([k, z]) => vs.map((v): V3 => [rim(v) * F * k!, y0 + (v + 1.3) * F, z0 + z! * R * 0.9])), { open: true, solid: false, crease: 60 });
  limb(m, vs.map((v): V3 => [rim(v) * F * 1.01, y0 + (v + 1.3) * F, z0 - 0.05]), (t) => 0.13 * F * (0.7 + 0.5 * t), c.detail === 0 ? 4 : 6, { capA: false, capB: false, seed: 4 });
  // 吃進臉裡的根：沿著邊界、額頭與下巴。
  const on = (u: number, v: number, out: number): V3 => [u * F, y0 + (v + 1.3) * F, z0 + growerFace(u, v) * K + out];
  const roots: readonly (readonly V2[])[] = [
    [[0.34, 1.3], [0.36, 0.8], [0.2, 0.42], [0.3, 0.02], [0.16, -0.38], [0.34, -0.8], [0.2, -1.32]],
    [[0.66, 1.2], [0.6, 0.6], [0.5, 0.1], [0.56, -0.4], [0.42, -0.9], [0.5, -1.3]],
    [[0.3, 0.86], [-0.04, 0.72], [-0.34, 0.86], [-0.66, 0.6], [-0.84, 0.2]],
    [[0.18, -0.86], [-0.1, -1.08], [-0.42, -0.94], [-0.72, -0.5], [-0.9, -0.1]],
    [[0.24, 0.24], [0.02, 0.44], [-0.16, 0.62]],
  ];
  roots.slice(0, c.detail === 0 ? 2 : 5).forEach((q, i) => limb(m, curve(q.map(([u, v]) => on(u, v, 0.03)), 2), (t) => (i < 2 ? 0.34 : 0.17) * F * 0.42 * (1 - 0.5 * t), c.detail === 0 ? 4 : 6, { capA: false, capB: false, seed: i * 5 }));
  // 眼角流下來的樹脂：整棵樹唯一的光。
  limb(m, ([[-0.4, 0.06], [-0.44, -0.12], [-0.42, -0.4], [-0.38, -0.74]] as const).map(([u, v]) => on(u, v, 0.015)), (t) => 0.1 - 0.05 * t, 5, { slot: 'molten', flute: 0, capA: false });
  // 樹冠：幾枝粗枝撐破穹頂。
  const n = c.detail === 0 ? 4 : 8;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.3) / n) * TAU;
    const out = p.crown * rng.range(0.78, 1.02);
    const y = p.height + p.crownHeight * rng.range(-0.18, 0.12);
    const e: V3 = [Math.cos(a) * out, y, Math.sin(a) * out];
    limb(m, curve([[Math.cos(a) * R * 0.5, H * 0.8, Math.sin(a) * R * 0.5], [Math.cos(a) * out * 0.42, lerp(H, y, 0.35), Math.sin(a) * out * 0.42], e], c.detail === 0 ? 1 : 3), (t) => R * 0.42 * (1 - 0.72 * t), c.detail === 0 ? 4 : 6, { capA: false, capB: false, seed: i, ridge: true });
    const s = p.crown * rng.range(0.4, 0.5);
    lobe(m, c, [e[0], e[1] + s * 0.25, e[2]], [s, s * 0.6, s], i % 4 === 1 ? 'gold' : i % 2 ? 'fine' : 'broad', 0.35 + 0.1 * (i % 3));
  }
  for (const [x, y, z, s] of [[0, 0.55, 0, 0.66], [0.42, 0.3, 0.3, 0.42], [-0.4, 0.34, -0.34, 0.44]] as const) lobe(m, c, [x * p.crown, p.height + y * p.crownHeight, z * p.crown], [s * p.crown, s * p.crown * 0.56, s * p.crown], 'broad', 0.8);
  if (leafy(c)) {
    for (let i = 0; i < 26; i++) {
      const a = rng.range(0, TAU);
      const d = p.crown * rng.range(0.35, 1);
      const L = rng.range(2, 4.5);
      m.sprig('strand', i % 3 ? LEAF_CELLS.moss : LEAF_CELLS.vine, [Math.cos(a) * d, p.height - p.crownHeight * 0.12, Math.sin(a) * d], [0, 1, 0], L * 0.5, { height: L, yaw: a, tint: rng.range(0.3, 0.8), sway: 0.16 });
    }
    for (let i = 0; i < 46; i++) {
      // 樹幹的背面與高處的藤葉；臉的正面留白。
      const a = rng.range(Math.PI * 0.86, Math.PI * 2.14);
      const y = i % 3 === 0 ? rng.range(p.ring + 1.5, H * 0.9) : rng.range(0.6, H * 0.8);
      m.sprig('pad', LEAF_CELLS.ivy, [Math.cos(a) * (R + 0.36), y, Math.sin(a) * (R + 0.36)], [Math.cos(a), 0.15, Math.sin(a)], rng.range(0.8, 1.3), { yaw: rng.range(-0.4, 0.4), tint: rng.range(0.2, 0.75), sway: 0 });
    }
  }
  m.solid([-R, 0, -R], [R, H, R]);
}

// ── 門 ──────────────────────────────────────────────────

export type TrunkGateParams = { open: number; clear: number; width: number; height: number; depth: number; /** 中央的樹心：split 一道直縫的光／ring 年輪。 */ heart: string };

/** 裂開的樹幹：門洞兩側各是半棵樹，上方的裂縫透著樹心的光，再往上是張開的枝。淨空 open × clear。 */
function buildTrunkGate(m: RuinMesh, p: TrunkGateParams, c: RuinContext): void {
  const { rng } = c;
  const [a, W, H, D] = [p.open / 2, p.width / 2, p.height, p.depth];
  const n = c.detail === 0 ? 8 : 18;
  const dep = (y: number): number => lerp(0.32, D, smoothstep(3.4, p.clear * 0.95, y));
  const top = p.clear + 1.1;
  const slit = (y: number): number => (y < top ? a + 0.12 : Math.max(0.12, (a + 0.12) * (1 - smoothstep(top, H * 0.82, y)) ** 0.9));
  const outer = (y: number): number => lerp(W, W * 0.62, smoothstep(0, H * 0.5, y)) + W * 0.2 * smoothstep(H * 0.7, H, y);
  const ys = c.detail === 0 ? [0, 0.34, 0.6, 1] : [0, 0.08, 0.18, 0.3, 0.42, 0.52, 0.62, 0.74, 0.87, 1];
  for (const s of [-1, 1]) {
    const rows = ys.map((t): readonly [number, number, number, number] => {
      const y = t * H;
      const [x0, x1] = [slit(y), outer(y)];
      return s > 0 ? [y, x0, x1, dep(y)] : [y, -x1, -x0, dep(y)];
    });
    hump(m, 'bark', rows, n, 0.16, 3.4, s * 1.4);
    // 裂口的邊：外翻的樹皮，貼著門洞往上合攏。
    const lip = [0.02, 0.2, 0.42, 0.6, 0.74, 0.86].map((t): V2 => [s * (slit(t * H) + 0.28), t * H]);
    vein(m, lip, (t) => 0.3 * (1 - 0.4 * t), 0.33, 'bark', 6, 2);
    if (c.detail > 0) for (let i = 0; i < 4; i++) {
      const x = s * lerp(a + 0.9, W * 0.92, i / 3);
      vein(m, [[x * 1.06, 0], [x, 1.6], [x * 0.94, 4]], 0.22, 0.34, 'bark', 5, 2);
      // 高處的粗筋與枝。
      limb(m, curve([[x * 0.9, 4.2, dep(4.2) * 0.8], [s * Math.max(a + 0.6, Math.abs(x) * 0.78), H * 0.55, dep(H * 0.55) * 0.95], [x * 0.95, H * 0.85, D * 0.9], [x * 1.25, H + 1.4, D * 0.7]], 2), (t) => 0.34 * (1 - 0.45 * t), 5, { capA: false, capB: false, seed: i });
    }
    // 樹幹的頂端埋在樹冠裡。
    for (const [x, y, r] of [[0.7, 1.02, 3.1], [0.26, 1.06, 2.9], [1.12, 0.97, 2.3]] as const) lobe(m, c, [s * x * W, H * y, D * 0.8], [r * 1.2, r * 0.75, r * 0.9], x > 1 ? 'gold' : 'broad', 0.4 + x * 0.25);
  }
  // 樹心：裂縫裡的光（在門洞上緣以上）。
  const g: V3[][] = [];
  const m2 = c.detail === 0 ? 4 : 9;
  for (let i = 0; i <= m2; i++) {
    const y = lerp(top, H * 0.8, i / m2);
    const w = slit(y) + 0.1;
    g.push([[-w, y, 0.08], [0, y, 0.18], [w, y, 0.08]]);
  }
  loft(m, 'molten', g, { open: true, solid: false, crease: 80 });
  // 橫過裂縫的木質纖維：把光切成一條條，不是一整片。
  for (let i = 0; i < (c.detail === 0 ? 3 : 9); i++) {
    const t = (i + 0.4) / 9;
    const y = lerp(top + 0.2, H * 0.78, t);
    const w = slit(y) + 0.5;
    vein(m, [[-w, y - 0.5], [-w * 0.3, y + rng.range(0.1, 0.6)], [w * 0.35, y + rng.range(-0.1, 0.5)], [w, y - 0.4]], 0.13 + 0.05 * rng.float(), 0.34, 'bark', 4, 2);
  }
  // 門楣：一條被根托住的晶紋石板。
  loft(m, 'stone', ([[p.clear + 0.12, 0.02], [p.clear + 0.2, 0.36], [p.clear + 0.95, 0.36], [p.clear + 1.1, 0.02]] as const).map(([y, z]) => [[-a - 0.4, y, z], [a + 0.4, y, z]] as V3[]), { open: true, solid: false, crease: 24 });
  bandPanel(m, { ...IDENTITY, o: [0, p.clear + 0.58, 0.38] }, p.open * 0.96, 0.6, 3, true);
  if (leafy(c)) for (let i = 0; i < 34; i++) {
    const s = rng.sign();
    const y = rng.range(3.4, H * 0.85);
    const x = s * rng.range(slit(y) + 0.7, outer(y));
    m.sprig('pad', LEAF_CELLS.ivy, [x, y, dep(y) * 0.95], [0, 0.15, 1], rng.range(0.8, 1.3), { yaw: rng.range(-0.5, 0.5), tint: rng.range(0.3, 0.8), sway: 0 });
  }
}

export type TreeArchParams = { open: number; clear: number; height: number; depth: number; crown: number };

/** 兩棵樹長成的拱門：樹幹在門洞兩側貼牆往上，在門上方交握成一個環，頂著樹冠。 */
function buildTreeArch(m: RuinMesh, p: TreeArchParams, c: RuinContext): void {
  const [a, H, D] = [p.open / 2, p.height, p.depth];
  const y1 = p.clear + 0.8;
  for (const s of [-1, 1]) {
    const x = (k: number): number => s * (a + k);
    // 3 m 以下壓平在牆上；往上才離開牆面。
    vein(m, [[x(2.1), 0], [x(1.3), 1.4], [x(1.2), 3.2]], (t) => 0.95 - 0.25 * t, 0.34, 'bark', c.detail === 0 ? 5 : 9, 2);
    if (c.detail > 0) for (const q of [2.9, 0.75, 1.7]) vein(m, [[x(q * 1.25), 0], [x(q), 0.9], [x(1.3), 2.8]], 0.26, 0.34, 'bark', 5, 2);
    limb(m, curve([[x(1.2), 3.9, -0.3], [x(1.15), 5, D * 0.42], [x(0.7), y1 + 0.6, D * 0.72], [-s * 0.6, y1 + 3.1, D * 0.8], [-s * (a * 0.9), y1 + 5.2, D * 0.6], [-s * (a + 0.4), H, D * 0.5]], c.detail === 0 ? 1 : 4), (t) => 0.8 * (1 - 0.55 * t), c.detail === 0 ? 5 : 10, { capA: false, capB: false, flute: 0.14, twist: 1, seed: s + 2 });
    limb(m, curve([[x(1), y1, D * 0.6], [x(2.2), y1 + 2.4, D * 0.7], [x(2.5), H * 0.8, D * 0.5], [x(4.4), H * 0.98, D * 0.55]], 2), (t) => 0.42 * (1 - 0.5 * t), 6, { capA: false, capB: false });
    lobe(m, c, [x(4.2), H, D * 0.5], [p.crown, p.crown * 0.66, p.crown * 0.72], 'broad', 0.4);
    lobe(m, c, [x(1.2), H + 1.6, D * 0.4], [p.crown * 0.95, p.crown * 0.62, p.crown * 0.7], 'fine', 0.7);
  }
  lobe(m, c, [0, H + 2.8, D * 0.4], [p.crown, p.crown * 0.6, p.crown * 0.7], 'broad', 0.95);
  // 兩枝交握處的種子燈。
  seed(m, 'molten', [0, y1 + 1.35, D * 0.62], 1.5, IDENTITY, c.detail === 0 ? 6 : 9);
  for (const s of [-1, 1]) limb(m, curve([[s * 1.3, y1 + 2.6, D * 0.72], [s * 0.75, y1 + 1.5, D * 0.9], [s * 0.15, y1 + 0.55, D * 0.75]], 2), 0.09, 4, { capA: false, capB: false });
  if (leafy(c)) for (let i = 0; i < 26; i++) {
    const s = i % 2 ? 1 : -1;
    const y = c.rng.range(3.2, H * 0.8);
    m.sprig('pad', LEAF_CELLS.ivy, [s * (a + c.rng.range(0.6, 2.2)), y, 0.3 + D * 0.4 * smoothstep(3, 6, y)], [0, 0.15, 1], c.rng.range(0.7, 1.2), { yaw: c.rng.range(-0.5, 0.5), tint: c.rng.range(0.25, 0.8), sway: 0 });
  }
}

// ── 石花 ────────────────────────────────────────────────

export type StoneFlowerParams = { radius: number; height: number; petals: number; layers: number; /** 0 含苞、1 全開下垂。 */ open: number; /** 花莖：高與直徑（0 = 沒有）。 */ stem: number; stemDia: number; /** 花心的半徑比例（0 = 中間是空的，能站人）。 */ core: number; /** 朝 +z 的浮雕（貼牆）。 */ wall: boolean; /** 四條藤把它吊在多高的地方（m；0 = 沒有）。 */ hang: number };

function buildFlower(m: RuinMesh, p: StoneFlowerParams, c: RuinContext): void {
  const f: Frame = p.wall ? { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] } : { ...IDENTITY, o: [0, p.stem, 0] };
  const n = c.detail === 0 ? Math.min(6, p.petals) : p.petals;
  const [nu, nv] = c.detail === 0 ? [2, 3] : c.detail === 1 ? [4, 5] : [6, 8];
  const r0 = p.core > 0 ? p.radius * p.core * 0.7 : p.stemDia / 2;
  for (let L = 0; L < (c.detail === 0 ? Math.min(2, p.layers) : p.layers); L++) {
    // 外層張得開、內層比較直。
    const o = clamp(p.open - L * 0.26, 0, 1);
    const R = p.radius * (1 - L * 0.2);
    for (let i = 0; i < n; i++) {
      const a = ((i + L * 0.5) / n) * TAU + 0.1;
      const wide = (TAU / n) * 0.62;
      const [cx, cz] = [Math.cos(a), Math.sin(a)];
      const rows: V3[][] = [];
      for (let j = 0; j <= nv; j++) {
        const t = j / nv;
        // 花瓣的中線：先往上鼓、再往外翻。
        const r = lerp(r0, R, t ** (1.5 - o));
        const y = p.height * ((1 - o) * t ** 0.8 + o * (Math.sin(t * Math.PI * 0.9) * 0.62 - t * t * 0.25)) + L * p.height * 0.1;
        const w = r * wide * Math.max(Math.sin(Math.PI * (0.16 + 0.8 * t)) ** 0.7, 1.1 - t * 3) * (t > 0.98 ? 0.12 : 1);
        rows.push(Array.from({ length: nu + 1 }, (_, k): V3 => {
          const u = (k / nu) * 2 - 1;
          const lift = (0.16 * p.radius * u * u * (1 - 0.6 * t) - 0.03 * p.radius * Math.exp(-u * u * 60)) * (p.wall ? 0.4 : 1);
          return toFrame(f, cx * r - cz * u * w, y + lift, cz * r + cx * u * w);
        }));
      }
      // 正反兩面（反面往下一點，邊緣合起來）。
      loft(m, L % 2 ? 'bloom' : 'core', rows, { open: true, solid: false, crease: 50 });
      if (p.wall) continue;
      // 四邊形的對角線和正面一致：花瓣扭曲的地方兩面才不會互相穿過。
      const under = rows.map((q, j) => q.map(([x, y, z], k): V3 => [x, y - 0.02 - 0.075 * p.radius * (1 - Math.abs((k / nu) * 2 - 1) ** 3) * (1 - (0.8 * j) / nv), z]));
      m.group(L % 2 ? 'core' : 'bloom', () => {
        for (let j = 0; j < nv; j++) for (let k = 0; k < nu; k++) m.quad(under[j]![k]!, under[j + 1]![k]!, under[j + 1]![k + 1]!, under[j]![k + 1]!, { uv: ([[j, k], [j + 1, k], [j + 1, k + 1], [j, k + 1]] as const).map(([v, u]): V2 => [(u / nu) * R * wide, (v / nv) * R]) as [V2, V2, V2, V2] });
        // 邊緣封起來：從側面看不到兩面之間的縫。
        for (let j = 0; j < nv; j++) for (const k of [0, nu]) {
          const [a, b, a2, b2] = [rows[j]![k]!, rows[j + 1]![k]!, under[j]![k]!, under[j + 1]![k]!];
          if (k === 0) m.quad(a, b, b2, a2);
          else m.quad(b, a, a2, b2);
        }
        for (let k = 0; k < nu; k++) m.quad(rows[nv]![k]!, rows[nv]![k + 1]!, under[nv]![k + 1]!, under[nv]![k]!);
      }, { solid: false, crease: 50 });
    }
  }
  if (p.core > 0) {
    const q = p.radius * p.core;
    lathe(m, 'stone', [[q * 0.9, 0], [q, p.height * 0.1], [q * 0.8, p.height * 0.1 + q * 0.14], [q * 0.4, p.height * 0.1 + q * 0.34], [0.01, p.height * 0.1 + q * 0.52]], c.detail === 0 ? 7 : 12, { frame: f, capA: false, capB: false, crease: 40 });
    const k = c.detail === 0 ? 5 : 11;
    for (let i = 0; i < k; i++) {
      const a = i * 2.39996;
      const d = q * 0.8 * Math.sqrt((i + 0.4) / k);
      seed(m, 'molten', [Math.cos(a) * d, p.height * 0.1 + q * (0.56 - 0.5 * (d / q)), Math.sin(a) * d], q * 0.36, f, 5);
    }
  }
  if (p.hang > 0) for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) / 4) * TAU;
    const q = (r: number, y: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r];
    limb(m, curve([q(p.radius * 0.8, p.height * 0.4), q(p.radius * 0.86, p.hang * 0.45), q(p.radius * 1.15, p.hang)], c.detail === 0 ? 1 : 3), 0.07, 4, { capA: false, capB: false, seed: i });
  }
  if (p.stem > 0) {
    const s = p.stemDia / 2;
    lathe(m, 'stone', [[s * 1.35, 0], [s * 1.2, 0.3], [s, 0.6], [s * 0.9, p.stem * 0.6], [s * 1.1, p.stem * 0.85], [Math.max(s * 1.5, r0), p.stem + p.height * 0.06]], c.detail === 0 ? 7 : 12, { capA: false, capB: false, crease: 50 });
    m.solid([-s, 0, -s], [s, p.stem, s]);
  }
}

// ── 跨過房間的東西 ──────────────────────────────────────

export type GiantRibParams = { span: number; rise: number; thick: number; /** stone 石造肋骨／bark 樹枝拱。 */ style: string; /** 中央斷開多少（0–0.6）。 */ broken: number; ferns: number };

/** 兩端落在牆上的拱（起點 y = 0）：石造的肋骨，或兩側的枝在中央交握。 */
function buildRib(m: RuinMesh, p: GiantRibParams, c: RuinContext): void {
  const n = c.detail === 0 ? 4 : 9;
  const bone = p.style === 'stone';
  for (const s of [-1, 1]) {
    const end = 1 - p.broken * (s > 0 ? 1 : 0.55);
    const over = bone ? 0 : 0.12;
    const path = Array.from({ length: n + 1 }, (_, i): V3 => {
      const a = (i / n) * end * (Math.PI / 2) * (1 + over);
      return [s * Math.cos(a) * (p.span / 2), Math.sin(a) * p.rise, bone ? 0 : s * 0.22 * Math.sin(a * 2) * p.thick];
    });
    limb(m, path, (t) => p.thick * (bone ? lerp(1.15, 0.62, t) * (1 + 0.1 * Math.sin(t * 19)) : lerp(1.1, 0.4, t)), c.detail === 0 ? 5 : 8, { slot: bone ? 'stone' : 'bark', flute: bone ? 0.07 : 0.13, twist: bone ? 0 : 0.8, capA: false, seed: s, ridge: true });
    if (bone && c.detail > 0) for (let i = 1; i < n; i += 2) {
      // 肋骨內側的稜。
      const [q, r] = [path[i]!, path[i + 1]!];
      const o: V3 = norm([-q[0] / (p.span / 2), -q[1] / p.rise - 0.2, 0]);
      limb(m, [[q[0] + o[0] * p.thick * 0.6, q[1] + o[1] * p.thick * 0.6, 0], [(q[0] + r[0]) / 2 + o[0] * p.thick * 1.35, (q[1] + r[1]) / 2 + o[1] * p.thick * 1.35, 0], [r[0] + o[0] * p.thick * 0.6, r[1] + o[1] * p.thick * 0.6, 0]], p.thick * 0.3, 4, { slot: 'stone', flute: 0, capA: false, capB: false });
    }
    if (!bone && c.detail > 0) {
      const q = path[Math.round(n * 0.62)]!;
      lobe(m, c, [q[0] * 0.96, q[1] + p.thick * 2.2, 0], [p.thick * 3.4, p.thick * 1.9, p.thick * 2.6], s > 0 ? 'broad' : 'fine', 0.6, 3);
    }
    if (p.ferns > 0) epiphytes(m, c, path.slice(1), p.thick, 0.9 * p.ferns, bone ? 'moss' : 'vine');
  }
}

export type GreatRootParams = { length: number; thick: number; /** 中央拱起多少。 */ rise: number; strands: number; /** 往上長的枝有幾枝、多高。 */ boughs: number; up: number; leaf: string };

/** 橫過房間的巨根（沿 x，中心線 y = 0）：幾股絞在一起；boughs 枝往上長出樹冠（倒下的巨枝）。 */
function buildGreatRoot(m: RuinMesh, p: GreatRootParams, c: RuinContext): void {
  const { rng } = c;
  const n = c.detail === 0 ? 5 : 12;
  const at = (t: number, k = 0): V3 => {
    const a = (k / p.strands) * TAU + t * 5;
    const o = p.strands > 1 ? p.thick * 0.52 : 0;
    return [lerp(-p.length / 2, p.length / 2, t), p.rise * Math.sin(Math.PI * t) + Math.sin(a) * o + 0.25 * p.thick * Math.sin(t * 9), Math.cos(a) * o + 0.3 * p.thick * Math.sin(t * 6)];
  };
  const kn = c.detail === 0 ? 1 : p.strands;
  for (let k = 0; k < kn; k++) limb(m, Array.from({ length: n + 1 }, (_, i) => at(i / n, k)), (t) => p.thick * (kn > 1 ? 0.62 : 1) * (1.05 - 0.3 * t), c.detail === 0 ? 6 : kn > 1 ? 7 : 11, { flute: 0.12, twist: 0.8, seed: k * 2, ridge: true });
  // 往下分岔的細根。
  if (c.detail > 0) for (let i = 0; i < Math.round(p.length / 3); i++) {
    const q = at((i + 0.5) / Math.round(p.length / 3));
    const s = rng.sign();
    limb(m, curve([[q[0], q[1] - p.thick * 0.5, q[2]], [q[0] + rng.range(-0.6, 0.6), q[1] - p.thick * 1.1, q[2] + s * p.thick * 0.6], [q[0] + rng.range(-1, 1), q[1] - p.thick * rng.range(1.2, 1.5), q[2] + s * p.thick * 0.9]], 2), (t) => p.thick * 0.16 * (1 - 0.8 * t), 4, { capA: false, capB: false });
  }
  for (let i = 0; i < p.boughs; i++) {
    const t = (i + 0.6) / (p.boughs + 0.2);
    const q = at(t);
    const lean = rng.range(-0.8, 0.8);
    const e: V3 = [q[0] + lean * 1.6, q[1] + p.up, q[2] + 0.5];
    limb(m, curve([q, [q[0] + lean, q[1] + p.up * 0.5, q[2] + 0.9], e], c.detail === 0 ? 1 : 3), (u) => p.thick * 0.42 * (1 - 0.6 * u), 6, { capA: false, capB: false, seed: i });
    const s = p.up * 0.32;
    lobe(m, c, [e[0] - s * 0.6, e[1], e[2]], [s, s * 0.6, s * 0.85], p.leaf as LeafKind, 0.45);
    lobe(m, c, [e[0] + s * 0.6, e[1] + s * 0.55, e[2] - 0.2], [s * 0.95, s * 0.6, s * 0.8], p.leaf as LeafKind, 0.8);
  }
  epiphytes(m, c, Array.from({ length: 7 }, (_, i) => at(i / 6)), p.thick, 1.1);
}

// ── 手 ──────────────────────────────────────────────────

export type HandTreeParams = { size: number; /** wall 從牆裡伸出來／arm 從地面舉起來（前臂就是柱子）。 */ from: string; /** arm：前臂多高（m）。 */ arm: number; /** 掌心的樹：幹高、樹冠半徑、幹的直徑。 */ trunk: number; crown: number; dia: number; leaf: string };

/** 攤開的石手，掌心長出一棵樹（原點：wall = 手腕在牆上；arm = 前臂的底，手掌往 +z 攤開）。 */
function buildHandTree(m: RuinMesh, p: HandTreeParams, c: RuinContext): void {
  const S = p.size;
  const wall = p.from === 'wall';
  const n = c.detail === 0 ? 7 : 12;
  // 舉起來的手往上斜 23°，從牆裡伸出來的往外斜下去（像遞給你）：掌心都不像平台。
  const tilt = 0.62;
  const wrist: V3 = wall ? [0, 0.1, 0.5] : [0, p.arm / S, 0.06];
  const palm: V3 = [0, (wrist[1] + (wall ? -0.05 : 0.02 + 0.42 * tilt)) * S, (wrist[2] + 0.42) * S];
  if (wall) droop(m, 0);
  hand(m, S, { wrist, dir: norm([0, wall ? -0.14 : tilt, 1]), palm: norm([0, 1, wall ? 0 : -tilt]), curl: 26, spread: 1, thumb: 1 }, 1, c.detail === 0 ? 1 : 2);
  const ring = (y: number, z: number, rx: number, ry: number, flat: boolean): V3[] => Array.from({ length: n }, (_, i): V3 => {
    const a = (i / n) * TAU;
    // flat = 前臂直立：截面在水平面上。
    return flat ? [Math.cos(a) * rx * S, y * S, (z - Math.sin(a) * ry) * S] : [Math.cos(a) * rx * S, (y + Math.sin(a) * ry) * S, z * S];
  });
  const [wy, wz] = [wrist[1], wrist[2]];
  if (wall) {
    loft(m, 'stone', [ring(wy, wz + 0.1, 0.2, 0.13, false), ring(wy, wz - 0.1, 0.17, 0.14, false), ring(wy - 0.03, wz - 0.3, 0.2, 0.17, false), ring(wy - 0.05, -0.06, 0.25, 0.2, false)], { capA: false, capB: false, crease: 60 });
    loft(m, 'brass', [ring(wy, wz - 0.16, 0.19, 0.16, false), ring(wy, wz - 0.17, 0.21, 0.18, false), ring(wy - 0.01, wz - 0.24, 0.215, 0.185, false), ring(wy - 0.01, wz - 0.25, 0.19, 0.16, false)], { capA: false, capB: false, crease: 30 });
  } else {
    // 前臂：剛好包住碰撞圓柱（直徑 dia），往上收成手腕、再往前彎。
    const r = (p.dia / 2 + 0.14) / S;
    const h = p.arm / S;
    loft(m, 'stone', [ring(-0.01, 0, r * 1.5, r * 1.5, true), ring(0.3 / S, 0, r * 1.45, r * 1.45, true), ring(0.55 / S, 0, r * 1.05, r * 1.05, true), ring(h * 0.55, 0, r * 1.14, r * 1.1, true), ring(h * 0.86, 0, r, r * 0.9, true), ring(h, 0.03, 0.15, 0.11, true), ring(h + 0.08, 0.1, 0.13, 0.07, true), ring(h + 0.16, 0.16, 0.05, 0.03, true)], { capA: false, crease: 50 });
    loft(m, 'brass', [ring(h * 0.7, 0, r * 1.04, r, true), ring(h * 0.71, 0, r * 1.22, r * 1.16, true), ring(h * 0.8, 0, r * 1.2, r * 1.1, true), ring(h * 0.81, 0, r, r * 0.94, true)], { capA: false, capB: false, crease: 30 });
  }
  // 樹：根撐裂掌心，從指縫往下垂。
  const R = p.dia * (wall ? 0.5 : 0.36);
  const H = palm[1] + p.trunk;
  limb(m, [[0, palm[1] - 0.15, palm[2]], [0.06, lerp(palm[1], H, 0.5), palm[2] + 0.05], [0, H, palm[2]]], (t) => (R + 0.1) * (1.15 - 0.2 * t), c.detail === 0 ? 6 : 9, { capB: false });
  const lift = (z: number): number => (wall ? 0 : tilt * z);
  for (let i = 0; i < (c.detail === 0 ? 3 : 8); i++) {
    const a = (i / 8) * TAU + 0.2;
    const [x, q] = [Math.cos(a), Math.sin(a)];
    const h = palm[1] + 0.03 * S;
    limb(m, curve([[x * R * 0.6, palm[1] + p.trunk * 0.2, palm[2] + q * R * 0.6], [x * S * 0.14, h + 0.02 * S + lift(q * S * 0.16), palm[2] + q * S * 0.16], [x * S * 0.24, h - 0.02 * S + lift(q * S * 0.26), palm[2] + q * S * 0.26], [x * S * 0.27, h - S * 0.36, palm[2] + q * S * 0.3]], 2), (t) => S * 0.03 * (1 - 0.7 * t), 5, { capA: false, capB: false });
  }
  canopy(m, c, [0, H - 0.1, palm[2]], p.crown, p.crown * 1.25, R + 0.08, p.leaf as LeafKind, 5);
  m.warp = null;
  if (wall) epiphytes(m, c, [[0, palm[1] - 0.14 * S, 0.3 * S], [0, palm[1] - 0.02 * S - tilt * palm[2], palm[2]]], 0.12 * S, 2, 'moss');
  else m.solid([-p.dia / 2, 0, -p.dia / 2], [p.dia / 2, p.arm, p.dia / 2]);
}

export type WaterHandsParams = { size: number; /** 水往下流多長（m）。 */ fall: number };

/** 一雙從牆裡伸出來、捧著水的手；水從指縫往下流。原點在手腕中間的牆面。 */
function buildWaterHands(m: RuinMesh, p: WaterHandsParams, c: RuinContext): void {
  const S = p.size;
  const n = c.detail === 0 ? 7 : 12;
  for (const s of [-1, 1]) {
    const o: V3 = [s * 0.34, 0, 0.56];
    hand(m, S, { wrist: o, dir: norm([-s * 0.32, -0.06, 1]), palm: norm([-s * 0.62, 1, 0.05]), curl: 34, spread: 0.7, thumb: s as 1 | -1 }, 1, c.detail === 0 ? 1 : 2, 'core');
    const ring = (z: number, rx: number, ry: number, x: number, y: number): V3[] => Array.from({ length: n }, (_, i): V3 => {
      const a = (i / n) * TAU;
      return [(x + Math.cos(a) * rx) * S, (y + Math.sin(a) * ry) * S, z * S];
    });
    loft(m, 'stone', [ring(0.62, 0.17, 0.13, o[0], 0), ring(0.44, 0.16, 0.14, o[0] + s * 0.05, 0.08), ring(0.2, 0.21, 0.19, o[0] + s * 0.1, 0.2), ring(-0.05, 0.3, 0.28, o[0] + s * 0.14, 0.32)], { capA: false, capB: false, crease: 60 });
    loft(m, 'brass', [ring(0.45, 0.17, 0.155, o[0] + s * 0.05, 0.075), ring(0.44, 0.19, 0.175, o[0] + s * 0.05, 0.08), ring(0.36, 0.2, 0.185, o[0] + s * 0.06, 0.12), ring(0.35, 0.18, 0.165, o[0] + s * 0.06, 0.125)], { capA: false, capB: false, crease: 30 });
  }
  // 掌心湧起來的水（中間高，像泉眼），與從指縫、掌緣流下的水：兩側的落到底，指尖的兩道半空就散成水珠（不擋下面的門）。
  const pool = Array.from({ length: 12 }, (_, i): V3 => {
    const a = -(i / 12) * TAU;
    return [Math.cos(a) * 0.36 * S, 0.075 * S, (1.08 + Math.sin(a) * 0.36) * S];
  });
  m.group('ice', () => pool.forEach((q, i) => m.tri([0, 0.22 * S, 1.08 * S], q, pool[(i + 1) % 12]!)), { solid: false });
  for (const x of [-1, 1]) {
    pour(m, c, [x * 0.42 * S, 0.08 * S, 1.04 * S], [x * 0.6, 0, 1], 0.36 * S, p.fall + 0.08 * S, 0.07 * S, x < 0 ? 3 : 7, 0);
    m.foam([x * 0.5 * S, 0.04 - p.fall, 1.12 * S], 0.52 * S, 0.44 * S, { froth: 0.75, seed: x < 0 ? 0.1 : 0.6 });
  }
  for (const [x, w, k] of [[-0.13, 0.13, 0.62], [0.16, 0.11, 0.7]] as const) m.fall([x * S, 0.06 * S, 1.38 * S], [0, 0, 1], w * S, p.fall * k, { out: 0.05 * S, flow: 0.42, scatter: 1, seed: k });
  epiphytes(m, c, [[-0.5 * S, 0.12 * S, 0.1 * S], [-0.4 * S, 0.05 * S, 0.5 * S]], 0.12 * S, 2.2);
  epiphytes(m, c, [[0.5 * S, 0.12 * S, 0.1 * S], [0.4 * S, 0.05 * S, 0.5 * S]], 0.12 * S, 2.2);
}

/** 一道落下的水：後面一片寬的、前面一片窄而厚的；低畫質只有一片。畫法見 SurfaceShader 的 swWaterFall。 */
function pour(m: RuinMesh, c: RuinContext, at: V3, dir: V3, w: number, L: number, out: number, seedOf: number, scatter: number): void {
  const n = norm([dir[0], 0, dir[2]]);
  m.fall(at, dir, w, L, { out, flow: c.detail === 0 ? 0.56 : 0.44, scatter, seed: seedOf * 0.37 });
  if (c.detail > 0) m.fall([at[0] + n[0] * 0.06, at[1] + 0.03, at[2] + n[2] * 0.06], dir, w * 0.62, L, { out: out * 1.35, flow: 0.56, scatter: scatter * 0.6 + 0.1, seed: seedOf * 0.37 + 0.41 });
}

export type WaterFallParams = { width: number; length: number; depth: number; strands: number; /** 落點的地面往 +x 升高的斜率（落在坡道上）。 */ slope: number };

/** 貼牆的水幕（原點 = 上緣中央，往下 length）：分成幾股，出水口是長滿苔的石唇。 */
function buildFall(m: RuinMesh, p: WaterFallParams, c: RuinContext): void {
  const { rng } = c;
  const W = p.width / 2;
  // 整片薄水貼著石頭（縫隙多，看得到後面的牆），前面幾道厚的寬窄、長短都不一樣。
  const ph = rng.range(0, 6);
  const parts = p.slope === 0 ? 1 : 3;
  for (let i = 0; i < parts; i++) {
    const x = ((i + 0.5) / parts - 0.5) * p.width;
    m.fall([x, 0.04, 0.05], [0, 0, 1], (p.width * 1.04) / parts, p.length - x * p.slope, { out: p.depth * 0.35, flow: c.detail === 0 ? 0.5 : 0.36, seed: ph + i * 0.7 });
  }
  for (let i = 0; i < p.strands; i++) {
    const w = (p.width / p.strands) * rng.range(0.6, 1.2);
    const short = i % 3 === 1;
    const x = ((i + rng.range(0.2, 0.8)) / p.strands - 0.5) * p.width * 0.86;
    const L = (p.length - x * p.slope) * (short ? rng.range(0.6, 0.85) : 1);
    if (c.detail === 0 && short) continue;
    m.fall([x, 0.03, p.depth * 0.35], [0, 0, 1], w, L, { out: p.depth * rng.range(0.7, 1.1), flow: rng.range(0.5, 0.6), scatter: short ? 0.9 : 0.1, seed: ph + i * 0.61 });
  }
  // 上緣：水漫過的石唇與苔。
  loft(m, 'snow', ([[-0.2, 0.05], [0.05, p.depth * 1.02], [0.24, p.depth * 0.8], [0.4, 0.02]] as const).map(([y, z]) => Array.from({ length: 7 }, (_, i): V3 => [((i / 6) * 2 - 1) * (W + 0.25), y + 0.06 * Math.sin(i * 2.1), z * (0.8 + 0.2 * Math.sin(i * 1.7 + 1))])), { open: true, solid: false, crease: 80 });
  if (leafy(c)) for (let i = 0; i < Math.round(p.width * 2.4); i++) m.sprig('pad', i % 3 ? LEAF_CELLS.moss : LEAF_CELLS.fern, [((i + 0.5) / Math.round(p.width * 2.4) - 0.5) * (p.width + 0.6), -rng.range(0, 0.5), p.depth * 0.9 + 0.05], [0, 0.12, 1], rng.range(0.7, 1.2), { tint: rng.range(0.3, 0.9), sway: 0 });
  // 落地：一灘濕地與翻騰的白沫。
  m.foam([0, 0.04 - p.length, p.depth * 1.3], p.width * 1.15 + Math.min(0.5, p.width * 0.2), Math.min(2.8, p.width * 1.4, 1.2 + p.width * 0.3), { froth: 0.7, seed: ph, slope: p.slope });
}

// ── 掛著的東西 ──────────────────────────────────────────

export type SeedLampsParams = { length: number; count: number; size: number; drop: number; /** 幾盞還亮著（比例）。 */ lit: number };

/** 一排吊著的種子燈（沿 x，掛點 y = 0）：鋼籠裡一顆種子，大半已經熄了、長出嫩芽。 */
function buildLamps(m: RuinMesh, p: SeedLampsParams, c: RuinContext): void {
  const { rng } = c;
  rod(m, 'steel', [-p.length / 2, 0, 0], [p.length / 2, 0, 0], 0.06, 4);
  for (let i = 0; i < p.count; i++) {
    const x = ((i + 0.5) / p.count - 0.5) * p.length;
    const y = -p.drop * (0.72 + 0.28 * Math.cos(i * 2.1));
    const s = p.size * (i % 2 ? 0.86 : 1);
    const lit = (i * 5 + c.seed) % 10 < p.lit * 10;
    rod(m, 'steel', [x, 0, 0], [x, y + s * 0.5, 0], 0.025, 3);
    seed(m, lit ? 'molten' : 'core', [x, y, 0], s, IDENTITY, c.detail === 0 ? 5 : 8);
    if (c.detail > 0) for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + 0.5;
      const q = (r: number, yy: number): V3 => [x + Math.cos(a) * r * s, y + yy * s, Math.sin(a) * r * s];
      limb(m, [q(0.06, 0.56), q(0.36, 0.2), q(0.44, -0.14), q(0.05, -0.56)], 0.025, 3, { slot: 'steel', flute: 0, capA: false, capB: false });
    }
    if (leafy(c) && !lit) for (let k = 0; k < 3; k++) m.sprig(k ? 'strand' : 'clump', k ? LEAF_CELLS.tendril : LEAF_CELLS.fine, [x + rng.range(-0.1, 0.1), y + (k ? -s * 0.3 : s * 0.5), rng.range(-0.1, 0.1)], [0, 1, 0], s * 0.9, { height: k ? s * 1.6 : s, yaw: rng.range(0, 3), tint: rng.range(0.5, 1), sway: 0.06 });
  }
}

export type PrayersParams = { length: number; count: number; drop: number };

/** 一條橫繩上成串的祈願牌與布條（沿 x，掛點 y = 0）。 */
function buildPrayers(m: RuinMesh, p: PrayersParams, c: RuinContext): void {
  const { rng } = c;
  const rope = catenary([-p.length / 2, 0, 0], [p.length / 2, 0, 0], p.length * 0.07, 10);
  limb(m, rope, 0.05, 4, { slot: 'bark', flute: 0 });
  const n = c.detail === 0 ? Math.ceil(p.count * 0.5) : p.count;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const q = rope[Math.round(t * 10)]!;
    const x = lerp(-p.length / 2, p.length / 2, t);
    const L = p.drop * rng.range(0.4, 1);
    const yaw = rng.range(-40, 40);
    // 一串三到五塊：越下面越小。
    const k = Math.max(1, Math.round(L / 0.95));
    rod(m, 'bark', [x, q[1], 0], [x, q[1] - L, 0], 0.014, 3);
    for (let j = 0; j < k; j++) {
      const f = frame([x, q[1] - (L * (j + 0.8)) / k, 0], yaw + j * 34 + rng.range(-20, 20), rng.range(-6, 6));
      if ((i + j) % 4 === 3) {
        // 布條。
        loft(m, 'cloth', [[0.4, 0], [0, 0.05], [-0.42, -0.03]].map(([y, z]) => [toFrame(f, -0.13, y!, z!), toFrame(f, 0.13, y!, z!)]), { open: true, solid: false });
        loft(m, 'cloth', [[0.4, 0], [0, 0.05], [-0.42, -0.03]].map(([y, z]) => [toFrame(f, 0.13, y!, z! + 0.01), toFrame(f, -0.13, y!, z! + 0.01)]), { open: true, solid: false });
      } else {
        const w = 0.24 * (1 - j * 0.07);
        const pl = ([[-1, -1.1], [1, -1.1], [1, 0.8], [0, 1.35], [-1, 0.8]] as const).map(([a, b]) => [a * w, b * w] as const);
        loft(m, (i + j) % 3 === 1 ? 'brass' : 'core', [pl.map(([a, b]) => toFrame(f, a, b, -0.025)), pl.map(([a, b]) => toFrame(f, a, b, 0.025))], { crease: 20 });
      }
    }
  }
}

export type WisteriaParams = { radius: number; drop: number; /** 吊纜往上多長。 */ hang: number };

/** 吊在半空的鋼環，垂滿紫藤：中央是空的，光從那裡下來。 */
function buildWisteria(m: RuinMesh, p: WisteriaParams, c: RuinContext): void {
  const { rng } = c;
  const n = c.detail === 0 ? 10 : 20;
  const loop = (r: number, y: number, wob: number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => {
    const a = (i / n) * TAU;
    return [Math.cos(a) * (r + wob * Math.sin(a * 3)), y + wob * Math.cos(a * 4), Math.sin(a) * (r + wob * Math.sin(a * 3))];
  });
  limb(m, loop(p.radius, 0, 0), 0.13, 4, { slot: 'steel', flute: 0, capA: false, capB: false });
  limb(m, loop(p.radius, 0.12, 0.2), 0.2, c.detail === 0 ? 4 : 6, { capA: false, capB: false });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    const q: V3 = [Math.cos(a) * p.radius, 0, Math.sin(a) * p.radius];
    limb(m, curve([q, [q[0] * 0.7, p.hang * 0.5, q[2] * 0.7], [q[0] * 0.5, p.hang, q[2] * 0.5]], 2), (t) => 0.13 * (1 - 0.4 * t), 4, { capA: false, capB: false });
  }
  const k = c.detail === 0 ? 5 : 8;
  for (let i = 0; i < k; i++) {
    const a = (i / k) * TAU;
    lobe(m, c, [Math.cos(a) * p.radius, 0.35, Math.sin(a) * p.radius], [p.radius * 0.36, 0.7, p.radius * 0.36], 'broad', 0.5 + 0.2 * (i % 2), 3);
    // 低畫質也看得到的花串核心。
    const L = p.drop * (0.5 + 0.3 * ((i * 3) % 4) / 3);
    if (!leafy(c)) seed(m, 'bloom', [Math.cos(a + 0.3) * p.radius, -L * 0.5, Math.sin(a + 0.3) * p.radius], L, IDENTITY, 5);
  }
  if (leafy(c)) for (let i = 0; i < Math.round(p.radius * 14); i++) {
    const a = rng.range(0, TAU);
    const r = p.radius * rng.range(0.82, 1.16);
    const L = p.drop * rng.range(0.4, 1);
    m.sprig('strand', i % 5 === 0 ? LEAF_CELLS.vine : LEAF_CELLS.wisteria, [Math.cos(a) * r, 0.15, Math.sin(a) * r], [0, 1, 0], Math.min(1.5, L * 0.5), { height: L, yaw: a, tint: rng.range(0.3, 0.95), sway: 0.12 });
  }
}

export type RootCurtainParams = { width: number; depth: number; drop: number; count: number };

/** 從井頂垂下的氣根簾（掛點 y = 0）：粗細不一，末端分岔，光從縫裡落下。 */
function buildCurtain(m: RuinMesh, p: RootCurtainParams, c: RuinContext): void {
  const { rng } = c;
  const n = c.detail === 0 ? Math.ceil(p.count * 0.5) : p.count;
  for (let i = 0; i < n; i++) {
    // 沿橢圓一圈：中央留給光。
    const a = (i / n) * TAU + rng.range(-0.15, 0.15);
    const k = rng.range(0.72, 1);
    const [x, z] = [Math.cos(a) * p.width * 0.5 * k, Math.sin(a) * p.depth * 0.5 * k];
    const L = p.drop * rng.range(0.42, 1);
    const r = rng.range(0.16, 0.44);
    const ph = rng.range(0, 6);
    const path = Array.from({ length: 6 }, (_, j): V3 => {
      const t = j / 5;
      return [x + 0.4 * Math.sin(t * 5 + ph) * t, 0.4 - (L + 0.4) * t, z + 0.4 * Math.cos(t * 4 + ph) * t];
    });
    limb(m, c.detail === 0 ? path.filter((_, j) => j % 5 === 0 || j === 2) : curve(path, 2), (t) => r * (1 - 0.85 * t), c.detail === 0 ? 3 : 5, { capA: false, capB: false, seed: i });
    if (c.detail > 0) for (let q = 0; q < 3; q++) {
      const s = path[2 + q]!;
      limb(m, [s, [s[0] + rng.range(-0.4, 0.4), s[1] - 0.8, s[2] + rng.range(-0.4, 0.4)], [s[0] + rng.range(-0.5, 0.5), s[1] - rng.range(1.4, 2.6), s[2] + rng.range(-0.5, 0.5)]], (t) => r * 0.3 * (1 - 0.8 * t), 3, { capA: false, capB: false });
    }
    if (leafy(c) && i % 2 === 0) {
      const s = path[3]!;
      m.sprig('strand', i % 4 ? LEAF_CELLS.moss : LEAF_CELLS.tendril, s, [0, 1, 0], 1.1, { height: 2.4, yaw: a, tint: rng.range(0.3, 0.8), sway: 0.14 });
    }
  }
}

// ── 地標 ────────────────────────────────────────────────

export type RootCradleParams = { size: number; height: number; /** 離背後的牆多遠。 */ back: number };

/** 捧著寶箱的根：石台的四面被根托住，檯面是一只淺碗的邊；背後的牆伸出兩條根，在上方提著一顆亮著的種子。原點 = 石台底面中央。 */
function buildCradle(m: RuinMesh, p: RootCradleParams, c: RuinContext): void {
  const h = p.size / 2;
  loft(m, 'stone', [rectRing(h + 0.28, h + 0.28, 0.5, p.height - 0.24), rectRing(h + 0.33, h + 0.33, 0.6, p.height + 0.04), rectRing(h + 0.2, h + 0.2, 0.55, p.height + 0.1), rectRing(h + 0.02, h + 0.02, 0.4, p.height + 0.01)], { capA: false, capB: false, crease: 30 });
  for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    for (let i = 0; i < (c.detail === 0 ? 2 : 4); i++) {
      const x = lerp(-0.8, 0.8, i / 3) * h;
      limb(m, curve([toFrame(f, x, p.height * 0.92, h + 0.16), toFrame(f, x * 1.1, p.height * 0.45, h + 0.17), toFrame(f, x * 1.3, 0.02, h + 0.24)], 2), (t) => 0.15 * (1 - 0.4 * t), 5, { capA: false, capB: false, seed: i });
    }
  }
  const y = 4.5;
  for (const s of [-1, 1]) {
    limb(m, curve([[s * 2.7, 6.4, -p.back - 0.1], [s * 2.6, 6.2, -p.back * 0.6], [s * 1.9, 5.5, -p.back * 0.2], [s * 0.9, y + 0.7, 0.1], [s * 0.2, y + 0.75, 0.15]], c.detail === 0 ? 1 : 3), (t) => 0.42 * (1 - 0.72 * t), c.detail === 0 ? 5 : 8, { capA: false, capB: false, seed: s, ridge: true });
    limb(m, curve([[s * 1.6, 5.3, -p.back * 0.12], [s * 0.85, y + 0.1, 0.35], [s * 0.2, y - 0.7, 0.2]], 2), (t) => 0.14 * (1 - 0.5 * t), 5, { capA: false, capB: false });
  }
  seed(m, 'molten', [0, y, 0.12], 1.35, IDENTITY, c.detail === 0 ? 6 : 10);
  epiphytes(m, c, [[-2.6, 6.2, -p.back * 0.6], [-1.6, 5.3, -p.back * 0.15]], 0.3, 2.4, 'wisteria');
  epiphytes(m, c, [[2.6, 6.2, -p.back * 0.6], [1.6, 5.3, -p.back * 0.15]], 0.3, 2.4, 'wisteria');
}

export type SeedShipParams = { length: number; width: number; base: number; height: number; sprout: number };

/** 種子船（船頭朝 +x）：木質的外殼是一顆躺著的種子，鋼肋是葉脈；船尾已經發芽、根紮進地面。 */
function buildSeedShip(m: RuinMesh, p: SeedShipParams, c: RuinContext): void {
  const [L, W, y0, y1] = [p.length / 2, p.width / 2, p.base, p.height];
  const cy = (y0 + y1) / 2;
  const [ry, rz] = [(y1 - y0) / 2 + 0.06, W + 0.12];
  const n = c.detail === 0 ? 8 : 14;
  const fat = (u: number): number => Math.min(1, (1 - Math.abs(u) ** 5) ** 0.7 + 0.02) * (u > 0 ? 1 - 0.28 * u ** 3 : 1);
  const ring = (u: number, k = 1): V3[] => Array.from({ length: n }, (_, i): V3 => {
    const a = (i / n) * TAU;
    // 方圓的截面：頂面可以站。
    const [s, q] = [Math.sin(a), Math.cos(a)];
    const e = 0.62;
    return [u * (L + 0.24), cy + Math.sign(s) * Math.abs(s) ** e * ry * fat(u) * k, -Math.sign(q) * Math.abs(q) ** e * rz * fat(u) * k];
  });
  const us = c.detail === 0 ? [-1, -0.8, 0, 0.75, 1] : [-1, -0.93, -0.78, -0.5, -0.2, 0.15, 0.5, 0.76, 0.92, 1];
  loft(m, 'bark', us.map((u) => ring(u)), { crease: 60 });
  // 葉脈：背脊一條，兩側斜著往前的肋。
  for (const s of [-1, 1]) {
    const side = (u: number, a: number, out: number): V3 => {
      const [q, r] = [Math.cos(a), Math.sin(a)];
      return [u * (L + 0.24), cy + Math.sign(r) * Math.abs(r) ** 0.62 * (ry * fat(u) + out), s * (Math.sign(q) * Math.abs(q) ** 0.62 * (rz * fat(u) + out))];
    };
    limb(m, us.map((u) => side(u, 0.05, 0.05)), 0.1, 4, { slot: 'steel', flute: 0 });
    if (c.detail > 0) for (let i = 0; i < 6; i++) {
      const u = -0.78 + i * 0.27;
      for (const d of [-1, 1]) limb(m, [0, 0.3, 0.62, 1].map((t) => side(u + t * 0.2, 0.05 + d * t * 1.15, 0.03)), (t) => 0.075 * (1 - 0.4 * t), 4, { slot: 'steel', flute: 0, capA: false, capB: false });
    }
    // 舷窗：三顆種子狀的窗，一顆亮著。
    for (const [i, u] of [0.32, 0.52, 0.7].entries()) seed(m, i === 1 ? 'molten' : 'inlay', side(u, 0.42, 0.02), 0.62, { ...IDENTITY, z: [0, 0, s * 0.4], x: [s, 0, 0] }, 6);
    // 根：從船底爬到地上。
    for (let i = 0; i < (c.detail === 0 ? 2 : 6); i++) {
      const u = -0.76 + i * 0.3;
      limb(m, curve([side(u, -0.15, 0), [u * L + 0.1, y0 + 0.28, s * (W + 0.04)], [u * L - 0.1, 0.02, s * (W + 0.24)], [u * L + c.rng.range(-0.3, 0.8), -0.04, s * (W + c.rng.range(0.2, 0.4))]], 2), (t) => 0.15 * (1 - 0.6 * t), 5, { capA: false, capB: false, seed: i });
    }
  }
  // 船底與地面之間的根團（碰撞盒底下的空隙看不穿）。
  plainBox(m, 'bark', [-L + 0.6, 0, -W + 0.5], [L - 0.8, y0 + 0.3, W - 0.5]);
  // 船尾的芽。
  const e: V3 = [-L + 0.7, y1 - 0.1, 0];
  const top = p.sprout;
  for (const [x, z, y, r] of [[-1, -1.7, 0.92, 2], [-0.4, 1.5, 1, 2.2], [1.4, 0, 1.12, 1.9]] as const) {
    const q: V3 = [e[0] + x, top * y, z];
    limb(m, curve([e, [e[0] - 0.2, lerp(y1, q[1], 0.45), z * 0.3], q], 3), (t) => 0.36 * (1 - 0.6 * t), 6, { capA: false, capB: false });
    lobe(m, c, [q[0], q[1] + 0.3, q[2]], [r, r * 0.62, r], y > 1 ? 'fine' : 'broad', y * 0.7);
  }
  m.solid([-L, y0, -W], [L, y1, W]);
}

export type HangingIsleParams = { size: number; hang: number; leaf: string };

/** 破裂的方位石：一塊刻著方位的圓石裂開、被藤吊在半空，上面長著一棵小樹，根從底下垂出來。原點 = 石面中央。 */
function buildIsle(m: RuinMesh, p: HangingIsleParams, c: RuinContext): void {
  const { rng } = c;
  const R = p.size / 2;
  const n = c.detail === 0 ? 9 : 18;
  for (const s of [-1, 1]) {
    // 兩半各往外斜，中間一道裂縫。
    const wob = Array.from({ length: n + 1 }, () => rng.range(0.93, 1.04));
    const half = (r: number, y: number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => {
      const a = (i / n) * Math.PI - Math.PI / 2;
      const [x, z] = [Math.cos(a) * r * wob[i]!, Math.sin(a) * r];
      return [s * (x + 0.22), y - 0.42 * x, s * z];
    });
    loft(m, 'stone', [half(R * 0.16, -R * 0.62), half(R * 0.5, -R * 0.42), half(R * 0.93, -R * 0.12), half(R, 0), half(R * 0.96, 0.1), half(R * 0.7, 0.14)], { crease: 30, capA: false });
    // 刻度與字形。
    if (c.detail > 0) for (let i = 1; i < 6; i++) {
      const a = (i / 6) * Math.PI - Math.PI / 2;
      const q: V3 = [s * (Math.cos(a) * R * 1.0 + 0.22), -0.42 * Math.cos(a) * R - 0.12, s * Math.sin(a) * R];
      const o = norm([s * Math.cos(a), 0, s * Math.sin(a)]);
      glyphRelief(m, 'brass', { o: q, x: [o[2], 0, -o[0]], y: [0, 1, 0], z: o }, c.warden, i, R * 0.2, 0.08, c.mirror, 5);
    }
  }
  for (let i = 0; i < (c.detail === 0 ? 4 : 9); i++) {
    const a = (i / 9) * TAU;
    const [x, z] = [Math.cos(a) * R * 0.32, Math.sin(a) * R * 0.32];
    const L = R * rng.range(0.6, 1.25);
    limb(m, curve([[x * 0.4, 0.2, z * 0.4], [x, -R * 0.4, z], [x * 1.5, -R * 0.62 - L * 0.4, z * 1.4], [x * rng.range(0.6, 1.8), -R * 0.6 - L, z * 1.5]], 2), (t) => 0.17 * (1 - 0.82 * t), 5, { capA: false, capB: false });
  }
  // 吊著它的藤。
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.5;
    limb(m, curve([[Math.cos(a) * R * 0.9, 0, Math.sin(a) * R * 0.9], [Math.cos(a) * R * 0.98, p.hang * 0.4, Math.sin(a) * R * 0.98], [Math.cos(a) * R * 0.75, p.hang, Math.sin(a) * R * 0.75]], 2), 0.09, 4, { capA: false, capB: false });
  }
  limb(m, curve([[0, 0.05, 0], [0.25, R * 0.45, 0.1], [-0.1, R * 0.95, 0]], 3), (t) => R * 0.13 * (1.2 - 0.5 * t), 8, { capA: false, capB: false, flute: 0.16 });
  canopy(m, c, [-0.1, R * 0.88, 0], R * 0.82, R * 0.95, R * 0.1, p.leaf as LeafKind, 6);
  if (leafy(c)) for (let i = 0; i < 22; i++) {
    const a = rng.range(0, TAU);
    m.sprig('strand', i % 3 ? LEAF_CELLS.moss : LEAF_CELLS.vine, [Math.cos(a) * R * 0.96, -0.1, Math.sin(a) * R * 0.96], [0, 1, 0], 1.1, { height: rng.range(1.4, 2.8), yaw: a, tint: rng.range(0.35, 0.85), sway: 0.12 });
  }
}

export type RingStumpParams = { dia: number; height: number; disc: number };

/** 老樹樁：柱狀的樹幹往上斜切開，朝 +z 的切面是一圈圈年輪，中心還亮著；切口的上緣又長出新枝。 */
function buildStump(m: RuinMesh, p: RingStumpParams, c: RuinContext): void {
  const R = p.dia / 2;
  const H = p.height;
  const k = c.detail === 0 ? 8 : 16;
  const D = p.disc / 2;
  const f = frame([0, H + D * 0.72, D * 0.2], 0, 0);
  // 切面的座標：法線往前上方 38°。
  const [ca, sa] = [Math.cos(0.97), Math.sin(0.97)];
  const g: Frame = { o: f.o, x: [1, 0, 0], y: [0, sa, -ca], z: [0, ca, sa] };
  const cut = (r: number, out: number): V3[] => Array.from({ length: k }, (_, i): V3 => {
    const a = (i / k) * TAU - Math.PI / 2;
    const w = r * (1 + 0.05 * Math.sin(a * 3 + 1) + 0.03 * Math.sin(a * 7));
    return toFrame(g, Math.cos(a) * w, Math.sin(a) * w * 1.06, out);
  });
  const ringAt = (y: number, r: number): V3[] => Array.from({ length: k }, (_, i): V3 => {
    const a = (i / k) * TAU - Math.PI / 2;
    const w = r * (1 + 0.05 * Math.sin(a * 4 + y));
    return [Math.cos(a) * w, y, -Math.sin(a) * w];
  });
  loft(m, 'bark', [ringAt(-0.04, R + 0.2), ringAt(0.6, R + 0.14), ringAt(H * 0.4, R + 0.1), ringAt(H * 0.8, R + 0.12), ringAt(H - 0.1, R + 0.12), cut(D * 1.02, -0.4), cut(D * 1.04, 0.05)], { crease: 55, capA: false, capB: false });
  // 年輪：高低相間的圈。
  const rings = c.detail === 0 ? 3 : 6;
  for (let i = 0; i < rings; i++) {
    const [r0, r1] = [D * (1.04 - (i * 0.83) / rings), D * (1.04 - ((i + 1) * 0.83) / rings)];
    loft(m, i % 2 ? 'motif' : 'core', [cut(r0, i % 2 ? 0 : 0.05), cut(lerp(r0, r1, 0.86), i % 2 ? 0 : 0.05), cut(r1, i % 2 ? 0.05 : 0)], { crease: 20, solid: false, capA: false, capB: false });
  }
  loft(m, 'molten', [cut(D * 0.215, 0), cut(D * 0.15, 0.08), cut(D * 0.02, 0.11)], { crease: 60, solid: false, capA: false });
  buttress(m, c, R + 0.02, 0.14, 1.6, 8);
  // 新枝。
  for (const [x, y, r] of [[-0.95, 1.5, 0.62], [0.9, 1.35, 0.55], [0.1, 2, 0.7]] as const) {
    const e: V3 = [x * D, H + D * y + 0.6, -D * 0.6];
    limb(m, curve([toFrame(g, x * D * 0.8, D * 0.62, -0.2), [e[0] * 0.95, lerp(H + D, e[1], 0.5), -D * 0.8], e], 2), (t) => 0.2 * (1 - 0.6 * t), 5, { capA: false, capB: false });
    lobe(m, c, [e[0], e[1] + 0.3, e[2]], [r * D, r * D * 0.62, r * D * 0.9], x > 0.5 ? 'gold' : 'fine', y * 0.45);
  }
  m.solid([-R, 0, -R], [R, H, R]);
}

export type LecturerParams = { height: number; depth: number };

/** 被樹取代的講者（貼牆）：長袍還在、手還按著書，領口長出一棵樹。 */
function buildLecturer(m: RuinMesh, p: LecturerParams, c: RuinContext): void {
  const [H, D] = [p.height, p.depth];
  const n = c.detail === 0 ? 10 : 24;
  const w = H * 0.29;
  droop(m, D * 0.4);
  hump(m, 'stone', [[0, -w * 1.15, w * 1.15, D * 0.3], [H * 0.04, -w * 1.12, w * 1.12, D * 0.86], [H * 0.34, -w * 0.94, w * 0.94, D * 0.9], [H * 0.55, -w * 0.9, w * 0.9, D * 0.82], [H * 0.72, -w * 1.02, w * 1.02, D * 0.84], [H * 0.8, -w * 0.86, w * 0.86, D * 0.74], [H * 0.85, -w * 0.42, w * 0.42, D * 0.66]], n, 0.13, 6, 0.4, 50);
  // 領口：翻開的石領，裡面是樹皮。
  m.warp = null;
  hump(m, 'core', [[H * 0.8, -w * 0.5, w * 0.5, D * 0.86], [H * 0.86, -w * 0.62, w * 0.62, D * 0.98], [H * 0.9, -w * 0.66, w * 0.66, D * 0.92]], n, 0.04, 2);
  for (const s of [-1, 1]) {
    // 袖子從肩膀垂到胸前。
    limb(m, curve([[s * w * 0.92, H * 0.76, D * 0.4], [s * w * 1.18, H * 0.58, D * 0.75], [s * w * 0.78, H * 0.45, D * 1.12], [s * w * 0.34, H * 0.44, D * 1.24]], c.detail === 0 ? 1 : 3), (t) => H * (0.075 + 0.025 * t), c.detail === 0 ? 5 : 9, { slot: 'stone', flute: 0.12, capB: false });
    hand(m, H, { wrist: [s * 0.08, 0.44, (D * 1.25) / H], dir: norm([-s * 0.75, -0.1, 0.35]), palm: [0, -1, 0.1], curl: 18, spread: 0.6, thumb: s as 1 | -1 }, 0.14, c.detail === 0 ? 0 : 1);
  }
  // 書：斜放、朝前翻開。
  for (const s of [-1, 1]) loft(m, 'core', [0, 0.5, 1].map((t): V3[] => ([[0, 0], [1, 0.14], [2, 0.02]] as const).map(([a, b]) => [s * a * w * 0.32, H * (0.38 + 0.085 * t) + b * 0.5, D * 1.42 - t * D * 0.42 + 0.02] as V3)).map((r) => (s > 0 ? r : [...r].reverse())), { open: true, solid: false, crease: 30 });
  const base: V3 = [0, H * 0.83, D * 0.42];
  limb(m, curve([base, [0.1, H * 0.95, D * 0.45], [-0.12, H * 1.06, D * 0.42]], 3), (t) => H * 0.05 * (1.4 - 0.5 * t), 8, { capA: false, capB: false, flute: 0.16 });
  canopy(m, c, [-0.1, H * 1.03, D * 0.42], H * 0.3, H * 0.4, H * 0.04, 'broad', 6);
  for (const s of [-1, 1]) for (let i = 0; i < (c.detail === 0 ? 1 : 3); i++) limb(m, curve([[s * 0.1, H * 0.86, D * 0.7], [s * w * (0.3 + i * 0.24), H * 0.84, D * 0.95], [s * w * (0.5 + i * 0.26), H * (0.7 - i * 0.05), D * 0.98], [s * w * (0.4 + i * 0.28), H * (0.52 - i * 0.09), D * 0.9]], 2), (t) => H * 0.014 * (1 - 0.7 * t), 4, { capA: false, capB: false });
}

export type TreeBraidParams = { width: number; height: number; crown: number };

/** 三棵樹絞成的塔頂：從塔的三個角繞上來，在高處張開成三團樹冠。原點 = 塔頂中央。 */
function buildBraid(m: RuinMesh, p: TreeBraidParams, c: RuinContext): void {
  const H = p.height;
  const n = c.detail === 0 ? 6 : 14;
  const sides = c.detail === 0 ? 6 : 10;
  for (let k = 0; k < 3; k++) {
    const a0 = (k / 3) * TAU + 0.5;
    const at = (t: number): V3 => {
      const a = a0 + t * 4.4;
      const r = p.width * (0.42 * (1 - t) ** 1.3 + 0.12 + 0.34 * smoothstep(0.72, 1, t) ** 1.5);
      return [Math.cos(a) * r, H * 0.8 * t - 0.4, Math.sin(a) * r];
    };
    limb(m, Array.from({ length: n + 1 }, (_, i) => at(i / n)), (t) => p.width * (0.17 * (1 - 0.45 * t)), sides, { flute: 0.13, twist: 1, capB: false, seed: k * 3, ridge: true });
    const e = at(1);
    canopy(m, c, [e[0] * 0.9, e[1] - 0.6, e[2] * 0.9], p.crown, H * 0.34, p.width * 0.075, k === 1 ? 'fine' : k === 2 ? 'gold' : 'broad', 5, 0.55);
    if (c.detail > 0) for (let i = 0; i < 3; i++) {
      const a = a0 + (i - 1) * 0.5;
      limb(m, curve([at(0.12), [Math.cos(a) * p.width * 0.5, 0.5, Math.sin(a) * p.width * 0.5], [Math.cos(a) * p.width * 0.52, -1.4, Math.sin(a) * p.width * 0.52]], 2), (t) => 0.4 * (1 - 0.7 * t), 5, { capA: false, capB: false, ridge: true });
    }
  }
  const core: V3[] = Array.from({ length: 4 }, (_, i) => [0, H * 0.18 * i, 0]);
  limb(m, core, (t) => p.width * 0.16 * (1 - 0.92 * t ** 3), 6, { slot: 'molten', flute: 0.1, capA: false });
  m.solid([-p.width * 0.4, 0, -p.width * 0.4], [p.width * 0.4, H * 0.5, p.width * 0.4]);
}

export type KneesParams = { open: number; clear: number; width: number; height: number; depth: number };

/** 育者的膝（貼牆）：門在兩膝之間，長袍從膝頭垂到門的兩側；膝上放著兩隻手，掌心各有一叢新芽。height = 膝頭的高度。 */
function buildKnees(m: RuinMesh, p: KneesParams, c: RuinContext): void {
  const [a, W, H, D] = [p.open / 2 + 0.2, p.width / 2, p.height, p.depth];
  const n = c.detail === 0 ? 8 : 18;
  const dep = (y: number): number => lerp(0.32, D, smoothstep(3.4, H * 0.86, y));
  for (const s of [-1, 1]) {
    const rows = [0, 0.12, 0.3, 0.5, 0.7, 0.86, 0.97, 1.04].map((t): readonly [number, number, number, number] => {
      const y = t * H;
      const x1 = lerp(W, W * 0.86, t);
      const d = t > 1 ? D * 0.5 : t > 0.96 ? D * 0.86 : dep(y);
      return s > 0 ? [y, a, x1, d] : [y, -x1, -a, d];
    });
    // 長袍是樹皮：和後面的石牆明暗分開，膝上的手才跳得出來。
    hump(m, 'bark', rows, n, 0.14, 5, s, 55);
    // 大腿往上收回牆面。
    const mid = s * (a + W * 0.86) * 0.5;
    const r = (W * 0.86 - a) / 2;
    hump(m, 'bark', [[H * 0.98, mid - r, mid + r, D * 0.92], [H * 1.1, mid - r * 0.94, mid + r * 0.94, D * 0.62], [H * 1.3, mid - r * 0.8, mid + r * 0.8, 0.04]], n, 0.05, 3, 0, 60);
    const S = r * 1.55;
    hand(m, S, { wrist: [mid / S, (H * 1.13) / S, (D * 0.5) / S], dir: norm([0, -0.34, 1]), palm: norm([0, 1, 0.34]), curl: 16, spread: 0.9, thumb: s as 1 | -1 }, 1, c.detail === 0 ? 1 : 2, 'core');
    lobe(m, c, [mid, H * 1.13 + 0.25 * S, D * 0.5 + S * 0.42], [S * 0.34, S * 0.24, S * 0.32], s > 0 ? 'bloom' : 'fine', 0.7, 3);
    for (let i = 0; i < (c.detail === 0 ? 1 : 4); i++) {
      const x = mid + r * lerp(-0.8, 0.8, i / 3);
      limb(m, curve([[mid, H * 1.12, D * 0.6], [x, H * 1.02, D * 0.96], [x * 1.02, H * 0.72, dep(H * 0.72) * 0.96], [x, H * 0.42, dep(H * 0.42) * 0.95]], 2), (t) => 0.16 * (1 - 0.7 * t), 5, { capA: false, capB: false });
    }
  }
  // 兩膝之間的門楣：垂著的衣襬與晶紋。
  loft(m, 'stone', ([[p.clear + 0.15, 0.02], [p.clear + 0.25, 0.3], [p.clear + 1.2, 0.34], [H * 0.98, D * 0.5], [H * 1.1, D * 0.3], [H * 1.2, 0.02]] as const).map(([y, z]) => Array.from({ length: 9 }, (_, i): V3 => [lerp(-a - 0.3, a + 0.3, i / 8), y, z * (1 - 0.16 * Math.cos(i * Math.PI))])), { open: true, solid: false, crease: 50 });
  if (leafy(c)) for (let i = 0; i < 26; i++) {
    const x = c.rng.sign() * c.rng.range(a + 0.4, W * 0.9);
    const y = c.rng.range(H * 0.45, H * 0.95);
    m.sprig('pad', LEAF_CELLS.ivy, [x, y, dep(y) * 0.98], [0, 0.15, 1], c.rng.range(0.8, 1.3), { yaw: c.rng.range(-0.4, 0.4), tint: c.rng.range(0.3, 0.8), sway: 0 });
  }
}

// ── 晶格層：灌溉管、纏塔的藤、溫室穹頂 ──────────────────

export type PipesParams = { dx: number; dy: number; dz: number; count: number; sag: number };

/** 插在神像上的灌溉管：從原點散開，垂到 (dx, dy, dz) 收成一束；接頭是黃銅，縫裡滴著水、長出蕨。 */
function buildPipes(m: RuinMesh, p: PipesParams, c: RuinContext): void {
  const n = c.detail === 0 ? Math.ceil(p.count / 2) : p.count;
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : i / (n - 1) - 0.5;
    const a: V3 = [u * p.count * 0.85, 1.4 * Math.sin(i * 2.3), 0];
    const b: V3 = [p.dx + u * p.count * 0.42, p.dy, p.dz];
    const path = catenary(a, b, p.sag * (0.7 + 0.3 * Math.sin(i * 1.9) ** 2), c.detail === 0 ? 4 : 9);
    const r = i % 3 === 0 ? 0.2 : 0.13;
    limb(m, path, r, c.detail === 0 ? 4 : 6, { slot: 'steel', flute: 0, capA: false });
    if (c.detail > 0) for (const j of [2, 6]) limb(m, [path[j]!, [lerp(path[j]![0], path[j + 1]![0], 0.3), lerp(path[j]![1], path[j + 1]![1], 0.3), lerp(path[j]![2], path[j + 1]![2], 0.3)]], r * 1.45, 6, { slot: 'brass', flute: 0 });
    epiphytes(m, c, path.slice(1, 8), r, 0.5, 'tendril');
  }
}

export type TowerVineParams = { width: number; height: number; turns: number; /** 纏在哪幾面（N、E、S、W；可跑的面不放）。 */ faces: string };

/** 纏著方塔往上爬的巨藤：貼著塔面（凸出 ≤ 0.32 m），愈高花愈多。原點 = 塔底中央。 */
function buildTowerVine(m: RuinMesh, p: TowerVineParams, c: RuinContext): void {
  const { rng } = c;
  const h = p.width / 2;
  const yaw = { S: 0, E: 90, N: 180, W: 270 } as const;
  const order = ['S', 'E', 'N', 'W'] as const;
  const step = p.height / (p.turns * 4);
  for (let k = 0; k < p.turns * 4; k++) {
    const face = order[k % 4]!;
    if (!p.faces.includes(face)) continue;
    const f = frame([0, 0, 0], yaw[face]);
    const g: Frame = { ...f, o: toFrame(f, 0, 0, h) };
    const [y0, y1] = [step * k, step * (k + 1)];
    const up = y0 / p.height;
    const path: V2[] = [[-h, y0], [-h * 0.5, y0 + step * 0.2 + 0.4], [0, (y0 + y1) / 2 - 0.3], [h * 0.5, y1 - step * 0.2 + 0.3], [h, y1]];
    vein(m, path, () => 0.62 - 0.22 * up, 0.32, 'bark', c.detail === 0 ? 4 : 7, c.detail === 0 ? 1 : 2, g);
    if (c.detail > 0) vein(m, path.map(([x, y], i): V2 => [x, y + 0.9 * Math.sin(i * 1.6)]), 0.2, 0.3, 'bark', 4, 2, g);
    if (leafy(c)) for (let i = 0; i < Math.round(p.width * 2.6); i++) {
      const u = rng.range(-0.96, 0.96);
      const y = lerp(y0, y1, (u + 1) / 2) + rng.range(-1.7, 1.5);
      if (y < 0.4 || y > p.height) continue;
      m.sprig('pad', rng.float() < up * 0.85 ? LEAF_CELLS.blossom : LEAF_CELLS.ivy, toFrame(g, u * h, y, 0.26), [f.z[0], 0.15, f.z[2]], rng.range(0.7, 1.25), { yaw: rng.range(-0.5, 0.5), tint: clamp(0.25 + up * 0.5 + rng.range(-0.15, 0.2), 0, 1), sway: 0 });
    }
    else if (c.detail > 0) for (let i = 0; i < 3; i++) m.sprig('pad', LEAF_CELLS.ivy, toFrame(g, (i - 1) * h * 0.6, lerp(y0, y1, 0.5 + (i - 1) * 0.3), 0.27), [f.z[0], 0.15, f.z[2]], 1.6, { tint: 0.4 + 0.3 * up, sway: 0 });
  }
}

export type GreenVaultParams = { width: number; rise: number; length: number; bays: number; ruin: number };

/** 溫室的穹頂只剩鋼肋：沿 z 一道道尖拱與葉脈狀的橫肋，斷口垂著藤。原點 = 起拱線的中央。 */
function buildVault(m: RuinMesh, p: GreenVaultParams, c: RuinContext): void {
  const { rng } = c;
  const [hw, R] = [p.width / 2, p.rise];
  const n = c.detail === 0 ? 4 : 8;
  const at = (s: number, t: number, z: number): V3 => {
    const a = t * (Math.PI / 2);
    return [s * hw * Math.cos(a) ** 0.9, R * Math.sin(a), z];
  };
  const alive: number[][] = [];
  for (let i = 0; i <= p.bays; i++) {
    const z = (i / p.bays - 0.5) * (p.length - 0.6);
    const row: number[] = [];
    for (const s of [-1, 1]) {
      const end = rng.float() < p.ruin ? rng.range(0.4, 0.75) : 1;
      row.push(end);
      const path = Array.from({ length: n + 1 }, (_, j) => at(s, (j / n) * end, z));
      limb(m, path, 0.17, 4, { slot: 'steel', flute: 0, capA: false });
      if (end < 1) {
        const q = path[n]!;
        limb(m, [q, [q[0] - s * 0.5, q[1] - 0.2, q[2] + 0.2], [q[0] - s * 0.7, q[1] - 0.9, q[2] + 0.3]], 0.1, 4, { slot: 'steel', flute: 0 });
      }
      if (leafy(c)) for (let k = 0; k < 7; k++) {
        const t = rng.range(0.05, end);
        const q = at(s, t, z + rng.range(-0.2, 0.2));
        if (k < 4) m.sprig('strand', k % 2 ? LEAF_CELLS.vine : LEAF_CELLS.moss, q, [0, 1, 0], 1.1, { height: rng.range(1.4, 3), yaw: rng.range(0, 3), tint: rng.range(0.4, 0.9), sway: 0.14 });
        else m.sprig('clump', LEAF_CELLS.broad, q, [-s * 0.4, 1, 0], rng.range(0.9, 1.5), { yaw: rng.range(0, 6), tint: rng.range(0.4, 0.9), sway: 0.05 });
      }
    }
    alive.push(row);
  }
  // 橫肋：兩道拱都還在的地方才有，像葉脈一樣往前斜。
  for (let i = 0; i < p.bays; i++) for (const [q, s] of [[0, -1], [1, 1]] as const) for (const t of c.detail === 0 ? [0.5] : [0.24, 0.5, 0.78]) {
    if (Math.min(alive[i]![q]!, alive[i + 1]![q]!) < t + 0.1 || rng.float() < p.ruin * 0.5) continue;
    const [z0, z1] = [(i / p.bays - 0.5) * (p.length - 0.6), ((i + 1) / p.bays - 0.5) * (p.length - 0.6)];
    limb(m, [at(s, t - 0.07, z0), at(s, t + 0.02, (z0 + z1) / 2), at(s, t - 0.07, z1)], 0.075, 3, { slot: 'steel', flute: 0, capA: false, capB: false });
  }
}

export type RootSteleParams = { width: number; height: number };

/** 歡迎石碑（貼牆）：刻著晶紋的石板，被兩側的根纏住、抬歪。 */
function buildStele(m: RuinMesh, p: RootSteleParams, c: RuinContext): void {
  const [w, H] = [p.width / 2, p.height];
  const tilt = (x: number, y: number, z: number): V3 => [x * 0.998 - y * 0.05, y * 0.998 + x * 0.05, z];
  const f: Frame = { o: [0.08, 0.1, 0], x: tilt(1, 0, 0), y: tilt(0, 1, 0), z: [0, 0, 1] };
  const o = eggOutline(p.width, H, c.detail === 0 ? 8 : 16).map(([x, y]): V2 => [clamp(x * 1.25, -w, w), y]);
  loft(m, 'stone', [[0, 0.1], [0.2, 0.06], [0.27, -0.02], [0.27, -0.14]].map(([z, d]) => {
    const q = o.map(([x, y]) => toFrame(f, x * (1 + d!), y * (1 + d! * 0.5), z!));
    return [...q, q[0]!];
  }), { open: true, solid: false, crease: 28 });
  flat(m, 'core', o.map(([x, y]): V2 => [x * 0.87, H * 0.5 + (y - H * 0.5) * 0.93]), 0.23, undefined, f);
  bandPanel(m, { ...f, o: toFrame(f, 0, H * 0.28, 0.25) }, p.width * 0.6, 0.34, 1, true);
  if (c.detail > 0) glyphRelief(m, 'stone', { ...f, o: toFrame(f, 0, H * 0.6, 0.23) }, c.warden, 0, p.width * 0.4, 0.06, c.mirror, 8);
  for (const s of [-1, 1]) {
    vein(m, [[s * (w + 0.9), 0], [s * (w + 0.25), H * 0.3], [s * (w - 0.1), H * 0.62], [s * w * 0.3, H * 0.86], [-s * w * 0.35, H * 0.98]], 0.21, 0.345, 'bark', 6, 3);
    vein(m, [[s * (w + 0.4), 0], [s * w * 0.9, H * 0.14], [s * w * 0.2, H * 0.1]], 0.17, 0.345, 'bark', 5, 3);
  }
}

// ── 機關 ────────────────────────────────────────────────

export type LeafHaloParams = { width: number; height: number };

/** 神像背後的葉形光背（貼牆）：深色的底、一圈樹皮的枝與往外斜的葉脈，前面淺色的石像才跳得出來。原點在下緣中央。 */
function buildHalo(m: RuinMesh, p: LeafHaloParams, c: RuinContext): void {
  const o = eggOutline(p.width, p.height, c.detail === 0 ? 10 : 20);
  flat(m, 'inlay', o, 0.06);
  vein(m, [...o, o[0]!], () => 0.34, 0.34, 'bark', c.detail === 0 ? 4 : 6, 1);
  if (c.detail > 0) for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    const y = p.height * (0.2 + i * 0.15);
    const x = p.width * 0.5 * Math.sin(Math.PI * clamp(y / p.height + 0.12, 0.1, 0.94)) * 0.94;
    vein(m, [[s * 0.2, y - p.height * 0.1], [s * x * 0.55, y - p.height * 0.03], [s * x, y + p.height * 0.04]], 0.15, 0.24, 'bark', 4, 2);
  }
  if (leafy(c)) for (const [k, [x, y]] of o.entries()) m.sprig('pad', k % 3 ? LEAF_CELLS.ivy : LEAF_CELLS.moss, [x, y, 0.38], [0, 0.15, 1], c.rng.range(1, 1.7), { yaw: c.rng.range(-0.6, 0.6), tint: c.rng.range(0.3, 0.8), sway: 0 });
}

export type SpringBudParams = { radius: number };

/** 彈射花苞（朝 +z 彈射）：外圈的花瓣貼著地面張開，靠背的三片立起來指著彈射的方向；花心用互動色（groveSpring）。整件由 GardenHazardVisuals 縮放。 */
function buildBud(m: RuinMesh, p: SpringBudParams, c: RuinContext): void {
  const R = p.radius;
  const n = 9;
  const [nu, nv] = c.detail === 0 ? [2, 3] : [4, 5];
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU - Math.PI / 2;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    // 背後（−z）的花瓣高、前方的平貼。
    const back = clamp(-cz, 0, 1);
    const tall = 0.12 + 0.2 * back;
    const rows: V3[][] = [];
    for (let j = 0; j <= nv; j++) {
      const t = j / nv;
      const r = R * lerp(0.52, 1.06 + 0.12 * cz, t);
      const w = R * 0.36 * Math.sin(Math.PI * (0.18 + 0.79 * t)) ** 0.8;
      rows.push(Array.from({ length: nu + 1 }, (_, k): V3 => {
        const u = (k / nu) * 2 - 1;
        return [cx * r - cz * u * w, 0.03 + tall * Math.sin(t * 2.4) + 0.05 * u * u, cz * r + cx * u * w];
      }));
    }
    loft(m, i % 2 ? 'bloom' : 'leaf', rows, { open: true, solid: false, crease: 60 });
    loft(m, 'leaf', rows.map((q) => q.map(([x, y, z]): V3 => [x, y - 0.025, z]).reverse()), { open: true, solid: false, crease: 60 });
  }
  // 花心：一圈互動色，中央是下凹的花托。
  lathe(m, 'bloom', [[R * 0.6, 0.02], [R * 0.58, 0.1], [R * 0.5, 0.12], [R * 0.47, 0.05]], c.detail === 0 ? 10 : 18, { capA: false, capB: false, crease: 40 });
  lathe(m, 'lamp', [[R * 0.47, 0.04], [R * 0.3, 0.055], [0.01, 0.06]], c.detail === 0 ? 10 : 18, { capA: false, capB: false, crease: 60 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.3;
    limb(m, curve([[Math.cos(a) * R * 0.6, 0.05, Math.sin(a) * R * 0.6], [Math.cos(a) * R * 1.1, 0.08, Math.sin(a) * R * 1.1], [Math.cos(a + 0.4) * R * 1.45, 0, Math.sin(a + 0.4) * R * 1.45]], 2), (t) => 0.07 * (1 - 0.6 * t), 4, { slot: 'leaf', capA: false, capB: false });
  }
}

export type FungusBedParams = { radius: number };

/** 孢子的來源：判定圈裡的菌叢（高 ≤ 0.33 m），由中央往外越來越小；菌褶發著暗光。 */
function buildFungus(m: RuinMesh, p: FungusBedParams, c: RuinContext): void {
  const { rng } = c;
  const n = Math.round(p.radius * (c.detail === 0 ? 3 : c.detail === 1 ? 4.6 : 6));
  const k = c.detail === 0 ? 6 : c.detail === 1 ? 7 : 9;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + 0.3;
    const d = p.radius * 0.86 * Math.sqrt((i + 0.4) / n);
    const h = lerp(0.32, 0.14, d / p.radius) * rng.range(0.8, 1);
    const r = h * rng.range(0.9, 1.35);
    const f: Frame = { ...frame([Math.cos(a) * d, 0, Math.sin(a) * d], rng.range(0, 360), rng.range(-8, 8)) };
    lathe(m, 'core', [[r * 0.24, 0], [r * 0.17, h * 0.6]], 5, { frame: f, capA: false, capB: false, crease: 70 });
    lathe(m, 'leafLight', [[r * 0.16, h * 0.62], [r * 0.9, h * 0.56]], k, { frame: f, capA: false, capB: false, crease: 70 });
    lathe(m, i % 3 ? 'core' : 'bloom', [[r, h * 0.54], [r * 0.96, h * 0.68], [r * 0.6, h * 0.93], [0.01, h]], k, { frame: f, capA: false, capB: false, crease: 60 });
  }
  for (let i = 0; i < sown(p.radius * 7, c); i++) {
    const a = rng.range(0, TAU);
    const d = p.radius * 0.88 * Math.sqrt(rng.float());
    const h = rng.range(0.16, 0.3);
    m.sprig('tuft', LEAF_CELLS.fungus, [Math.cos(a) * d, 0, Math.sin(a) * d], [0, 1, 0], h * 1.5, { height: h, yaw: a, tint: rng.range(0.3, 0.9), sway: 0.01 });
  }
}

export type RaftParams = { width: number; depth: number; height: number };

/** 移動平台：頂面與碰撞盒等大的石板，邊上長著苔；底下是晶格引擎，四角的導引爪朝路徑。原點 = 平台中心。 */
function buildRaft(m: RuinMesh, p: RaftParams, c: RuinContext): void {
  const [x, z, h] = [p.width / 2, p.depth / 2, p.height / 2];
  loft(m, 'stone', [rectRing(x - 0.35, z - 0.35, 0.2, -h), rectRing(x, z, 0.12, -h + 0.14), rectRing(x, z, 0.12, h - 0.06), rectRing(x - 0.05, z - 0.05, 0.12, h)], { capA: false, crease: 24 });
  // 外緣一圈亮邊：從任何角度都看得出平台到哪裡為止。
  loft(m, 'lamp', [rectRing(x + 0.005, z + 0.005, 0.12, h * 0.3), rectRing(x + 0.03, z + 0.03, 0.12, h * 0.26), rectRing(x + 0.03, z + 0.03, 0.12, h * 0.02), rectRing(x + 0.005, z + 0.005, 0.12, -h * 0.02)], { capA: false, capB: false, crease: 20 });
  loft(m, 'stone', [rectRing(x - 0.42, z - 0.42, 0.12, h + 0.004), rectRing(x - 0.44, z - 0.44, 0.12, h + 0.008)], { capA: false, crease: 24 });
  // 引擎：倒掛的晶格錐，中心是亮的。
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    limb(m, [[cx * x * 1.1, -h + 0.02, cz * z * 1.1], [cx * x * 0.7, -h - 0.42, cz * z * 0.7], [cx * 0.22, -h - 0.8, cz * 0.22]], 0.07, 4, { slot: 'steel', flute: 0, capA: false });
  }
  lathe(m, 'steel', [[0.72, -h - 0.05], [0.78, -h - 0.2], [0.6, -h - 0.36], [0.34, -h - 0.42]], c.detail === 0 ? 8 : 12, { capA: false, capB: false, crease: 24 });
  lathe(m, 'lamp', [[0.34, -h - 0.42], [0.4, -h - 0.56], [0.2, -h - 0.8], [0.01, -h - 0.92]], 8, { capA: false, capB: false, crease: 30 });
  // 包住邊緣的根與苔。
  for (let i = 0; i < (c.detail === 0 ? 2 : 6); i++) {
    const a = (i / 6) * TAU + 0.3;
    const q = (r: number, y: number): V3 => [clamp(Math.cos(a) * r * 1.6, -1, 1) * x * Math.min(1.03, r), y, clamp(Math.sin(a) * r * 1.6, -1, 1) * z * Math.min(1.03, r)];
    limb(m, curve([q(1.02, h * 0.3), q(1.02, -h * 0.6), q(0.75, -h - 0.25), q(0.4, -h - 0.5)], 2), (t) => 0.08 * (1 - 0.4 * t), 4, { slot: 'steel', capA: false, capB: false });
  }
}

const L2 = (a: number, b: number) => (_p: unknown, d: number): number => (d === 2 ? b : a);
const LEAVES = ['broad', 'fine', 'bloom', 'gold'] as const;

export const GROVE_HEROES = [
  defineRuin<WorldTreeParams>({
    kind: 'worldTree', label: '嵌著育者臉的巨樹', group: 'colossus', limit: L2(11000, 20000),
    defaults: { dia: 5, trunk: 20.6, height: 22, crown: 9.6, crownHeight: 8, ring: 11, ringHeight: 0.8, ringDia: 5.8 },
    ranges: { dia: [3, 8, 0.1], trunk: [12, 30, 0.1], height: [14, 32, 0.5], crown: [5, 14, 0.1], crownHeight: [4, 12, 0.5], ring: [8, 16, 0.1], ringHeight: [0.4, 1.5, 0.1], ringDia: [3, 9, 0.1] },
    variants: [{ label: '巨樹', params: {} }],
    bounds: (p) => ({ min: [-p.crown * 1.65, -0.2, -p.crown * 1.65], max: [p.crown * 1.65, p.height + p.crownHeight * 1.5, p.crown * 1.65] }),
    build: buildWorldTree,
  }),
  defineRuin<TrunkGateParams>({
    kind: 'trunkGate', label: '裂開的樹幹大門', group: 'wall', limit: L2(6200, 9000),
    defaults: { open: 10.4, clear: 8.3, width: 24, height: 18, depth: 1.5, heart: 'split' },
    options: { heart: ['split'] },
    ranges: { open: [6, 14, 0.1], clear: [5, 12, 0.1], width: [14, 34, 0.5], height: [12, 28, 0.5], depth: [0.6, 3, 0.1] },
    variants: [{ label: '樹幹大門', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.95, -0.1, -2.4], max: [p.width * 0.95, p.height * 1.4 + 2, p.depth + 2.6] }),
    build: buildTrunkGate,
  }),
  defineRuin<TreeArchParams>({
    kind: 'treeArch', label: '兩棵樹長成的拱門', group: 'arch', limit: L2(4600, 7000),
    defaults: { open: 6, clear: 6, height: 15, depth: 1.7, crown: 3.2 },
    ranges: { open: [4, 12, 0.1], clear: [4, 10, 0.1], height: [10, 24, 0.5], depth: [0.6, 3, 0.1], crown: [1.5, 6, 0.1] },
    variants: [{ label: '樹拱門', params: {} }],
    bounds: (p) => ({ min: [-p.open / 2 - 5.5 - p.crown * 1.4, -0.7, -p.crown * 1.2], max: [p.open / 2 + 5.5 + p.crown * 1.4, p.height + 3.4 + p.crown, p.depth + p.crown * 1.2] }),
    build: buildTreeArch,
  }),
  defineRuin<StoneFlowerParams>({
    kind: 'stoneFlower', label: '石花', group: 'colossus', limit: L2(3600, 9000),
    defaults: { radius: 3, height: 1.8, petals: 8, layers: 3, open: 0.8, stem: 3, stemDia: 1.2, core: 0.24, wall: false, hang: 0 },
    ranges: { hang: [0, 20, 0.5], radius: [0.6, 8, 0.1], height: [0.1, 6, 0.1], petals: [5, 14, 1], layers: [1, 4, 1], open: [0, 1, 0.05], stem: [0, 8, 0.1], stemDia: [0.4, 6, 0.1], core: [0, 0.6, 0.02] },
    variants: [{ label: '石花', params: {} }, { label: '貼牆', params: { wall: true, stem: 0, height: 0.7 } }, { label: '含苞', params: { open: 0.3, height: 3 } }],
    bounds: (p) => p.wall ? { min: [-p.radius * 1.15, -p.radius * 1.15, -0.1], max: [p.radius * 1.15, p.radius * 1.15, p.height * 1.7 + 0.2] } : { min: [-p.radius * 1.2, -0.05, -p.radius * 1.2], max: [p.radius * 1.2, Math.max(p.stem + p.height * 1.8, p.hang) + 0.3, p.radius * 1.2] },
    build: buildFlower,
  }),
  defineRuin<GiantRibParams>({
    kind: 'giantRib', label: '跨過房間的肋骨／枝', group: 'arch', limit: L2(1500, 2400),
    defaults: { span: 40, rise: 9, thick: 0.8, style: 'stone', broken: 0.1, ferns: 1 },
    options: { style: ['stone', 'bark'] },
    ranges: { span: [6, 60, 0.5], rise: [1, 16, 0.5], thick: [0.2, 2, 0.05], broken: [0, 0.6, 0.05], ferns: [0, 2, 0.1] },
    variants: [{ label: '肋骨', params: {} }, { label: '交握的枝', params: { style: 'bark', span: 18, rise: 5, thick: 0.4, broken: 0 } }],
    bounds: (p) => ({ min: [-p.span / 2 - p.thick * 2, -3.2, -p.thick * 4 - 1.2], max: [p.span / 2 + p.thick * 2, p.rise + p.thick * 5 + 1.2, p.thick * 4 + 1.2] }),
    build: buildRib,
  }),
  defineRuin<GreatRootParams>({
    kind: 'greatRoot', label: '橫過房間的巨根', group: 'nature', limit: L2(4200, 6400),
    defaults: { length: 30, thick: 1.1, rise: 1, strands: 3, boughs: 0, up: 5, leaf: 'broad' },
    options: { leaf: LEAVES },
    ranges: { length: [6, 60, 0.5], thick: [0.3, 2.5, 0.05], rise: [-3, 8, 0.1], strands: [1, 4, 1], boughs: [0, 6, 1], up: [2, 12, 0.1] },
    variants: [{ label: '巨根', params: {} }, { label: '倒下的巨枝', params: { strands: 1, boughs: 3, length: 18 } }],
    bounds: (p) => ({ min: [-p.length / 2 - p.thick * 1.6 - 1, Math.min(0, p.rise) - p.thick * 2.2 - 3, -p.thick * 2.4 - (p.boughs > 0 ? p.up * 0.5 : 0) - 1], max: [p.length / 2 + p.thick * 1.6 + 1, Math.max(0, p.rise) + p.thick * 2 + (p.boughs > 0 ? p.up * 1.6 : 1.2), p.thick * 2.4 + (p.boughs > 0 ? p.up * 0.6 : 0) + 1] }),
    build: buildGreatRoot,
  }),
  defineRuin<HandTreeParams>({
    kind: 'handTree', label: '掌心長樹的石手', group: 'colossus', limit: L2(4600, 6400),
    defaults: { size: 7, from: 'wall', trunk: 2.6, crown: 2.6, dia: 0.7, leaf: 'broad', arm: 4.5 },
    options: { from: ['wall', 'arm'], leaf: LEAVES },
    ranges: { size: [2, 16, 0.1], trunk: [0.5, 10, 0.1], crown: [0.5, 6, 0.1], dia: [0.2, 2, 0.1], arm: [1, 12, 0.1] },
    variants: [{ label: '從牆裡伸出', params: {} }, { label: '舉起來', params: { from: 'arm', dia: 1 } }],
    bounds: (p) => {
      const w = Math.max(p.size * 0.65, p.crown * 1.4);
      const wall = p.from === 'wall';
      return { min: [-w, wall ? -p.size : -0.2, wall ? -p.size * 0.1 - 0.3 : -w], max: [w, (wall ? p.size * 0.4 : p.arm + p.size * 0.7) + p.trunk + p.crown * 1.8, p.size * 1.7 + p.crown * 0.5] };
    },
    build: buildHandTree,
  }),
  defineRuin<WaterHandsParams>({
    kind: 'waterHands', label: '捧著水的手', group: 'colossus', limit: L2(4000, 5200),
    defaults: { size: 5, fall: 9 },
    ranges: { size: [2, 12, 0.1], fall: [1, 24, 0.5] },
    variants: [{ label: '捧水的手', params: {} }],
    bounds: (p) => ({ min: [-p.size * 1, -p.fall - 0.2 * p.size - 1, -0.6], max: [p.size * 1, p.size * 0.7 + 1, p.size * 1.75] }),
    build: buildWaterHands,
  }),
  defineRuin<WaterFallParams>({
    kind: 'waterFall', label: '水幕', group: 'nature', limit: L2(1400, 1800), soft: true,
    defaults: { width: 5, length: 8, depth: 0.3, strands: 4, slope: 0 },
    ranges: { width: [0.6, 14, 0.1], length: [0.5, 26, 0.1], depth: [0.06, 0.8, 0.01], strands: [1, 8, 1], slope: [-1, 1, 0.05] },
    variants: [{ label: '水幕', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 1, -p.length - 0.8, -0.3], max: [p.width / 2 + 1, 0.9, p.depth + 0.9] }),
    build: buildFall,
  }),
  defineRuin<SeedLampsParams>({
    kind: 'seedLamps', label: '吊著的種子燈', group: 'lattice', limit: L2(2600, 3200), soft: true, sway: 0.03,
    defaults: { length: 14, count: 9, size: 1.1, drop: 3, lit: 0.3 },
    ranges: { length: [2, 40, 0.5], count: [1, 24, 1], size: [0.3, 3, 0.1], drop: [0.5, 12, 0.1], lit: [0, 1, 0.1] },
    variants: [{ label: '種子燈', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 1, -p.drop - p.size * 2.4, -p.size], max: [p.length / 2 + 1, 0.3, p.size] }),
    build: buildLamps,
  }),
  defineRuin<PrayersParams>({
    kind: 'prayers', label: '成串的祈願牌', group: 'nature', limit: L2(2600, 3000), soft: true, sway: 0.05,
    defaults: { length: 10, count: 14, drop: 3.4 },
    ranges: { length: [2, 30, 0.5], count: [2, 40, 1], drop: [0.5, 8, 0.1] },
    variants: [{ label: '祈願牌', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.5, -p.length * 0.07 - p.drop - 0.8, -0.6], max: [p.length / 2 + 0.5, 0.4, 0.6] }),
    build: buildPrayers,
  }),
  defineRuin<WisteriaParams>({
    kind: 'wisteria', label: '紫藤環', group: 'nature', limit: L2(2600, 3400), soft: true,
    defaults: { radius: 4, drop: 4, hang: 8 },
    ranges: { radius: [1, 9, 0.1], drop: [1, 9, 0.1], hang: [1, 20, 0.5] },
    variants: [{ label: '紫藤環', params: {} }],
    bounds: (p) => ({ min: [-p.radius * 1.5 - 0.8, -p.drop - 0.6, -p.radius * 1.5 - 0.8], max: [p.radius * 1.5 + 0.8, p.hang + 0.4, p.radius * 1.5 + 0.8] }),
    build: buildWisteria,
  }),
  defineRuin<RootCurtainParams>({
    kind: 'rootCurtain', label: '氣根簾', group: 'nature', limit: L2(5200, 5600), soft: true,
    defaults: { width: 12, depth: 12, drop: 12, count: 22 },
    ranges: { width: [2, 30, 0.5], depth: [2, 30, 0.5], drop: [2, 24, 0.5], count: [4, 50, 1] },
    variants: [{ label: '氣根簾', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 1, -p.drop - 2.8, -p.depth / 2 - 1], max: [p.width / 2 + 1, 0.8, p.depth / 2 + 1] }),
    build: buildCurtain,
  }),
  defineRuin<RootCradleParams>({
    kind: 'rootCradle', label: '捧著寶箱的根', group: 'nature', limit: L2(1700, 2200),
    defaults: { size: 3, height: 0.6, back: 5.4 },
    ranges: { size: [2, 5, 0.1], height: [0.3, 2, 0.1], back: [2, 10, 0.1] },
    variants: [{ label: '根碗', params: {} }],
    bounds: (p) => ({ min: [-4.4, -0.1, -p.back - 0.8], max: [4.4, 8.4, p.size / 2 + 1.2] }),
    build: buildCradle,
  }),
  defineRuin<SeedShipParams>({
    kind: 'seedShip', label: '種子船', group: 'lattice', limit: L2(3800, 5200),
    defaults: { length: 12, width: 4.4, base: 0.7, height: 3.4, sprout: 8 },
    ranges: { length: [6, 20, 0.5], width: [2, 8, 0.1], base: [0.2, 2, 0.1], height: [2, 6, 0.1], sprout: [5, 14, 0.5] },
    variants: [{ label: '種子船', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2 - 4.6, -0.2, -p.width / 2 - 2.4], max: [p.length / 2 + 1, p.sprout * 1.12 + 2.4, p.width / 2 + 2.4] }),
    build: buildSeedShip,
  }),
  defineRuin<HangingIsleParams>({
    kind: 'hangingIsle', label: '長著樹的方位石', group: 'colossus', limit: L2(4200, 6000),
    defaults: { size: 7, hang: 9, leaf: 'gold' },
    options: { leaf: LEAVES },
    ranges: { size: [3, 14, 0.1], hang: [2, 20, 0.5] },
    variants: [{ label: '方位石', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.72 - 0.8, -p.size * 1.1 - 1, -p.size * 0.72 - 0.8], max: [p.size * 0.72 + 0.8, Math.max(p.hang, p.size * 1.25) + 0.5, p.size * 0.72 + 0.8] }),
    build: buildIsle,
  }),
  defineRuin<RingStumpParams>({
    kind: 'ringStump', label: '年輪發光的樹樁', group: 'nature', limit: L2(2600, 3600),
    defaults: { dia: 2.6, height: 5, disc: 5 },
    ranges: { dia: [1, 6, 0.1], height: [2, 14, 0.1], disc: [1.5, 9, 0.1] },
    variants: [{ label: '樹樁', params: {} }],
    bounds: (p) => ({ min: [-p.disc * 0.95 - 0.8, -0.1, -p.disc * 0.95 - 0.8], max: [p.disc * 0.95 + 0.8, p.height + p.disc * 1.45 + 1.4, p.disc * 0.8 + 0.8] }),
    build: buildStump,
  }),
  defineRuin<LecturerParams>({
    kind: 'lecturer', label: '被樹取代的講者', group: 'colossus', limit: L2(4400, 6200),
    defaults: { height: 9, depth: 1.8 },
    ranges: { height: [4, 16, 0.5], depth: [0.8, 3, 0.1] },
    variants: [{ label: '講者', params: {} }],
    bounds: (p) => ({ min: [-p.height * 0.5, -1.2, -p.height * 0.32], max: [p.height * 0.5, p.height * 1.62, p.depth * 1.6 + p.height * 0.3] }),
    build: buildLecturer,
  }),
  defineRuin<TreeBraidParams>({
    kind: 'treeBraid', label: '三股樹絞成的塔頂', group: 'crown', limit: L2(6400, 9500),
    defaults: { width: 12.6, height: 18, crown: 5 },
    ranges: { width: [4, 16, 0.1], height: [8, 28, 0.5], crown: [2, 9, 0.1] },
    variants: [{ label: '絞在一起的樹', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.65 - p.crown * 1.3, -2.8, -p.width * 0.65 - p.crown * 1.3], max: [p.width * 0.65 + p.crown * 1.3, p.height * 1.25 + 2, p.width * 0.65 + p.crown * 1.3] }),
    build: buildBraid,
  }),
  defineRuin<KneesParams>({
    kind: 'growerKnees', label: '育者的膝', group: 'colossus', limit: L2(4600, 6400),
    defaults: { open: 10.4, clear: 8.3, width: 24, height: 12, depth: 2.6 },
    ranges: { open: [6, 14, 0.1], clear: [5, 12, 0.1], width: [14, 34, 0.5], height: [9, 20, 0.5], depth: [1, 5, 0.1] },
    variants: [{ label: '膝', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 1.5, -0.1, -1.2], max: [p.width / 2 + 1.5, p.height * 1.75, p.depth + p.width * 0.4] }),
    build: buildKnees,
  }),
  defineRuin<PipesParams>({
    kind: 'feedPipes', label: '灌溉管', group: 'lattice', limit: L2(1700, 2200), soft: true,
    defaults: { dx: 0, dy: -4, dz: 12, count: 6, sag: 2 },
    ranges: { dx: [-30, 30, 0.5], dy: [-20, 20, 0.5], dz: [-40, 40, 0.5], count: [1, 12, 1], sag: [0, 8, 0.1] },
    variants: [{ label: '灌溉管', params: {} }],
    bounds: (p) => {
      const w = p.count * 0.5 + 1;
      return { min: [Math.min(0, p.dx) - w, Math.min(0, p.dy) - p.sag * 1.2 - 4, Math.min(0, p.dz) - 1], max: [Math.max(0, p.dx) + w, Math.max(0, p.dy) + 2.8, Math.max(0, p.dz) + 1] };
    },
    build: buildPipes,
  }),
  defineRuin<TowerVineParams>({
    kind: 'towerVine', label: '纏塔的巨藤', group: 'nature', limit: L2(3400, 4200),
    defaults: { width: 11, height: 27, turns: 2, faces: 'SEW' },
    ranges: { width: [3, 14, 0.1], height: [4, 32, 0.5], turns: [1, 5, 1] },
    variants: [{ label: '纏塔的藤', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.9, -1, -p.width / 2 - 0.9], max: [p.width / 2 + 0.9, p.height + 1.5, p.width / 2 + 0.9] }),
    build: buildTowerVine,
  }),
  defineRuin<GreenVaultParams>({
    kind: 'greenVault', label: '溫室穹頂的鋼肋', group: 'vault', limit: L2(3600, 4200), soft: true,
    defaults: { width: 30, rise: 8, length: 38, bays: 4, ruin: 0.4 },
    ranges: { width: [8, 60, 0.5], rise: [2, 16, 0.5], length: [8, 70, 0.5], bays: [1, 9, 1], ruin: [0, 1, 0.05] },
    variants: [{ label: '溫室穹頂', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.8, -3.4, -p.length / 2 - 0.8], max: [p.width / 2 + 0.8, p.rise + 1.2, p.length / 2 + 0.8] }),
    build: buildVault,
  }),
  defineRuin<RootSteleParams>({
    kind: 'rootStele', label: '根纏住的石碑', group: 'wall', limit: L2(1500, 1900),
    defaults: { width: 2.4, height: 3.6 },
    ranges: { width: [1, 5, 0.1], height: [1.5, 8, 0.1] },
    variants: [{ label: '石碑', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 1.4, -0.2, -0.3], max: [p.width / 2 + 1.4, p.height + 0.7, 0.5] }),
    build: buildStele,
  }),
  defineRuin<LeafHaloParams>({
    kind: 'leafHalo', label: '葉形光背', group: 'wall', limit: L2(1700, 2000),
    defaults: { width: 12, height: 14 },
    ranges: { width: [3, 20, 0.5], height: [3, 24, 0.5] },
    variants: [{ label: '葉形光背', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.9, -0.9, -0.1], max: [p.width / 2 + 0.9, p.height + 0.9, 0.7] }),
    build: buildHalo,
  }),
  defineRuin<SpringBudParams>({
    kind: 'springBud', label: '彈射花苞', group: 'nature', limit: L2(1400, 1600), soft: true,
    defaults: { radius: 1.2 },
    ranges: { radius: [0.6, 2, 0.05] },
    variants: [{ label: '彈射花苞', params: {} }],
    bounds: (p) => ({ min: [-p.radius * 1.6, -0.1, -p.radius * 1.6], max: [p.radius * 1.6, 0.5, p.radius * 1.6] }),
    build: buildBud,
  }),
  defineRuin<FungusBedParams>({
    kind: 'fungusBed', label: '菌叢', group: 'nature', limit: L2(1700, 2000), soft: true,
    defaults: { radius: 2.4 },
    ranges: { radius: [1, 4, 0.1] },
    variants: [{ label: '菌叢', params: {} }],
    bounds: (p) => ({ min: [-p.radius, -0.05, -p.radius], max: [p.radius, 0.4, p.radius] }),
    build: buildFungus,
  }),
  defineRuin<RaftParams>({
    kind: 'raft', label: '移動平台', group: 'lattice', limit: L2(800, 900), soft: true,
    defaults: { width: 3, depth: 3, height: 0.4 },
    ranges: { width: [1, 6, 0.1], depth: [1, 6, 0.1], height: [0.2, 1, 0.05] },
    variants: [{ label: '移動平台', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.3, -p.height / 2 - 1.1, -p.depth / 2 - 0.3], max: [p.width / 2 + 0.3, p.height / 2 + 0.1, p.depth / 2 + 0.3] }),
    build: buildRaft,
  }),
];

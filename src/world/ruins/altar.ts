// 鍛神祭壇的建築構件（M7-11）：和天穹神殿（temple.ts）、冰封陵寢（tomb.ts）用同一套參數，可以在 DressStyle.kinds 裡互換；形狀換成梯形、楔形、鐵砧、鎖鏈與鋸齒。
//   altarBay 祭壇立面的一格（爐膛、空甲、扛鑄塊的隊伍、劍胚、煙道、門楣）／altarCrown 牆頂的煙囪、鐵砧與劍胚／altarCap 塔頂的煙道
//   altarPier 方柱外衣（鐵箍、下寬上窄、握拳柱頭）／altarPost 圓柱（鐵箍、纏鏈、爐膛）／altarDado 平台的鋸齒階飾／anvilBlock 低掩體／moldRack 石模
//   fireVat 坩堝外殼／slagRim 熔融外緣的渣堤／pressArm 液壓機上方的石臂
// 貼牆的 z = 0 是牆面、往 +z 凸出 ≤ 0.35 m。材質槽：molten＝碰不到的熔融（暗紅）、slag＝冷掉的爐渣、snow＝灰燼、ice＝氧化鐵紅的鐵件（themes.ts）。
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { IDENTITY, TAU, block, boxOf, clamp, frame, frameAlong, lathe, lerp, loft, plainBox, rock, toFrame, tube, type Frame, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { bandPanel, glyphRelief, rectMoulding, rectRing } from '@/world/ruins/profiles';
import { flat } from '@/world/ruins/tomb';

// ── 共用的小工具（forge.ts 也用）────────────────────────

/** 高牆上的大件：離牆越遠越低（約 23°），朝上的平面都變成斜面，不會看起來能站。 */
export function droop(m: RuinMesh, z0 = 0): void {
  m.cut = -Infinity;
  m.warp = ([x, y, z]) => [x, y - 0.42 * (z - z0), z];
}

/** 梯形的輪廓（逆時針，從右下開始）：w0 = 下寬、w1 = 上寬；out = 往外偏。 */
export function trapOutline(w0: number, w1: number, y0: number, y1: number, out = 0): V2[] {
  return [[w0 / 2 + out, y0 - out], [w1 / 2 + out, y1 + out], [-w1 / 2 - out, y1 + out], [-w0 / 2 - out, y0 - out]];
}

/** 沿梯形的框（整圈）：profile 由外到內 = [往外幾公尺, 凸出幾公尺]。 */
export function trapMould(m: RuinMesh, slot: RuinSlot, w0: number, w1: number, y0: number, y1: number, profile: readonly V2[], f: Frame = IDENTITY): void {
  loft(m, slot, profile.map(([out, z]) => {
    const p = trapOutline(w0, w1, y0, y1, out).map(([x, y]) => toFrame(f, x, y, z));
    return [...p, p[0]!];
  }), { open: true, solid: false, crease: 28 });
}

/** 鋸齒帶：一排往下（或往上）的三角楔，沿 x 由 x0 到 x1；h < 0 = 往下。 */
export function sawBand(m: RuinMesh, slot: RuinSlot, x0: number, x1: number, y: number, h: number, d: number, n: number, f: Frame = IDENTITY): void {
  const w = (x1 - x0) / n;
  m.group(slot, () => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [x0 + w * i, x0 + w * (i + 1)];
      const c = (a + b) / 2;
      const p = (x: number, yy: number, z: number): V3 => toFrame(f, x, yy, z);
      const [A, B, T, R] = [p(a, y, 0.01), p(b, y, 0.01), p(c, y + h, 0.01), p(c, y, d)];
      // 兩片斜面，中間一道稜。
      if (h < 0) {
        m.tri(A, T, R);
        m.tri(T, B, R);
      } else {
        m.tri(A, R, T);
        m.tri(R, B, T);
      }
    }
  }, { solid: false, crease: 10 });
}

/** 鐵箍：繞著方形截面一圈（半寬 hx、半深 hz），凸出 out、高 h。 */
export function squareHoop(m: RuinMesh, slot: RuinSlot, hx: number, hz: number, y: number, h: number, out: number, f: Frame = IDENTITY, chamfer = 0.1): void {
  loft(m, slot, [[0, 0], [out, h * 0.15], [out, h * 0.85], [0, h]].map(([g, dy]) => rectRing(hx + g!, hz + g!, chamfer, y + dy!, f)), { capA: false, capB: false, crease: 25 });
}

/** 握緊的拳：f 的原點在手腕、y = 手臂的方向、z = 手指捲起來的那一面；s = 拳頭的寬。 */
export function fist(m: RuinMesh, f: Frame, s: number, slot: RuinSlot = 'stone', detail = 2): void {
  const at = (x: number, y: number, z: number): V3 => toFrame(f, x * s, y * s, z * s);
  // 手背與手掌。
  loft(m, slot, ([[0, 0.34, 0.3], [0.22, 0.46, 0.34], [0.72, 0.52, 0.34], [0.98, 0.46, 0.26]] as const).map(([y, a, b]) => rectRing(a * s, b * s, 0.12 * s, y * s, f)), { crease: 40, capA: false });
  const n = detail === 0 ? 2 : 4;
  for (let i = 0; i < n; i++) {
    const w = 1.02 / n;
    const x = -0.51 + w * (i + 0.5);
    const top = 1.02 - Math.abs(i - (n - 1) / 2) * 0.05;
    // 一根手指：指節朝上，往前捲下來再收回掌心。
    if (detail === 0) block(m, slot, [w * 0.46 * s, 0.3 * s, 0.2 * s], (a, b, c) => { const q = at(x, 0.66, 0.42); return [q[0] + f.x[0] * a + f.y[0] * b + f.z[0] * c, q[1] + f.x[1] * a + f.y[1] * b + f.z[1] * c, q[2] + f.x[2] * a + f.y[2] * b + f.z[2] * c]; }, { bevel: 0 });
    else loft(m, slot, [
      [at(x - w * 0.46, top - 0.1, 0.1), at(x + w * 0.46, top - 0.1, 0.1), at(x + w * 0.46, top - 0.34, 0.1), at(x - w * 0.46, top - 0.34, 0.1)],
      [at(x - w * 0.46, top, 0.34), at(x + w * 0.46, top, 0.34), at(x + w * 0.44, top - 0.3, 0.36), at(x - w * 0.44, top - 0.3, 0.36)],
      [at(x - w * 0.45, top - 0.12, 0.64), at(x + w * 0.45, top - 0.12, 0.64), at(x + w * 0.42, top - 0.34, 0.42), at(x - w * 0.42, top - 0.34, 0.42)],
      [at(x - w * 0.45, top - 0.5, 0.68), at(x + w * 0.45, top - 0.5, 0.68), at(x + w * 0.42, top - 0.5, 0.4), at(x - w * 0.42, top - 0.5, 0.4)],
      [at(x - w * 0.42, top - 0.66, 0.5), at(x + w * 0.42, top - 0.66, 0.5), at(x + w * 0.4, top - 0.62, 0.32), at(x - w * 0.4, top - 0.62, 0.32)],
    ], { crease: 38 });
  }
  // 拇指橫壓在手指上。
  if (detail > 0) loft(m, slot, ([[0.5, 0.2, 0.1, 1, 0, 0.15], [0.5, 0.36, 0.52, 0.75, 0.66, 0.135], [0.18, 0.46, 0.74, 0.3, 0.95, 0.12], [-0.12, 0.44, 0.72, 0, 1, 0.105]] as const).map(([x, y, z, nx, nz, r]) => Array.from({ length: 6 }, (_, i) => {
    const [q, u] = [Math.cos((i / 6) * TAU) * r, Math.sin((i / 6) * TAU) * r];
    return at(x + nx * q, y + u, z + nz * q);
  })), { crease: 60, capA: false });
}

/** 鎖鏈：a → b 一節一節轉 90°；size = 鏈環的寬；sag = 中間下垂。 */
export function chainLinks(m: RuinMesh, a: V3, b: V3, size: number, sag = 0, slot: RuinSlot = 'steel', detail = 2): void {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const pitch = size * 1.18;
  const n = Math.max(1, Math.round((L + sag * sag * 2.4 / Math.max(1, L)) / pitch));
  const pt = (t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t) - sag * 4 * t * (1 - t), lerp(a[2], b[2], t)];
  const k = detail === 0 ? 6 : 8;
  for (let i = 0; i < n; i++) {
    const [p, q] = [pt(i / n), pt((i + 1) / n)];
    const f = frameAlong(p, q, Math.abs(p[1] - q[1]) > Math.hypot(p[0] - q[0], p[2] - q[2]) ? [1, 0, 0] : [0, 0, 1]);
    const h = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    const [u, w] = i % 2 ? [f.x, f.z] : [f.z, f.x];
    const r = size * 0.13;
    const at = (x: number, y: number, z: number): V3 => [0, 1, 2].map((c) => (p[c]! + q[c]!) / 2 + u[c]! * x + f.y[c]! * y + w[c]! * z) as unknown as V3;
    const [hw, hh] = [size * 0.36, h * 0.5 + r * 1.1];
    const rings: V3[][] = [];
    for (let j = 0; j <= k; j++) {
      const t = ((j + 0.5) / k) * TAU;
      const [c, s] = [Math.cos(t), Math.sin(t)];
      // 方圓的環：長邊直、兩端圓。
      const x = Math.sign(c) * Math.abs(c) ** 0.6 * hw;
      const y = Math.sign(s) * Math.abs(s) ** 0.8 * hh;
      const nl = Math.hypot(c, s * 0.8);
      const [nx, ny] = [c / nl, (s * 0.8) / nl];
      rings.push([at(x + nx * r, y + ny * r, 0), at(x, y, r), at(x - nx * r, y - ny * r, 0), at(x, y, -r)]);
    }
    loft(m, slot, rings, { capA: false, capB: false, crease: 50 });
  }
}

/** 鑄塊：梯形的金屬錠；f 的原點在底面中央，長 L（x）、寬 w（z）、高 h。 */
export function ingot(m: RuinMesh, slot: RuinSlot, f: Frame, L: number, h: number, w: number): void {
  loft(m, slot, [rectRing(L / 2, w / 2, w * 0.08, 0, f), rectRing(L / 2 - h * 0.35, w / 2 - h * 0.35, w * 0.08, h, f)], { crease: 20, capA: false });
}

/** 鐵砧的側面輪廓（x 沿長邊，y 往上；逆時針）：寬腳、細腰、檯面、左邊尖角。單位：長 1 × 高 1。 */
export const ANVIL: readonly V2[] = [[0.42, 0], [0.42, 0.16], [0.2, 0.34], [0.2, 0.52], [0.46, 0.68], [0.46, 1], [-0.2, 1], [-0.5, 0.9], [-0.2, 0.7], [-0.16, 0.52], [-0.16, 0.34], [-0.36, 0.16], [-0.36, 0]];

/** 擠出一個側面（凹多邊形：分成上下兩塊凸的）：anvil 用；halfZ 可隨高度改變。 */
export function anvilSolid(m: RuinMesh, slot: RuinSlot, f: Frame, L: number, H: number, D: number, o: { x0?: number; x1?: number } = {}): void {
  // 由下往上的截面：[高, 左, 右, 半深]。
  const rows: readonly (readonly [number, number, number, number])[] = [[0, -0.38, 0.42, 0.5], [0.15, -0.38, 0.42, 0.5], [0.33, -0.17, 0.21, 0.3], [0.52, -0.17, 0.21, 0.3], [0.68, -0.22, 0.46, 0.44], [1, -0.22, 0.46, 0.44]];
  const lo = o.x0 ?? -1;
  const hi = o.x1 ?? 1;
  loft(m, slot, rows.map(([y, a, b, d]) => {
    const [p, q] = [clamp(a, lo, hi), clamp(b, lo, hi)];
    const [x, hx] = [((p + q) / 2) * L, Math.max(0.01, ((q - p) / 2) * L)];
    return rectRing(hx, d * D, Math.min(hx, D) * 0.12, y * H, { ...f, o: toFrame(f, x, 0, 0) });
  }), { crease: 22, capA: false });
  // 角：由檯面往左收成一點。
  if (lo > -0.4) return;
  loft(m, slot, ([[-0.22, 0.7, 1, 0.4], [-0.36, 0.78, 0.99, 0.26], [-0.5, 0.92, 0.97, 0.05]] as const).map(([x, y0, y1, d]) => {
    const [cy, hy] = [((y0 + y1) / 2) * H, ((y1 - y0) / 2) * H];
    return Array.from({ length: 6 }, (_, i): V3 => {
      const t = ((i + 0.5) / 6) * TAU;
      return toFrame(f, x * L, cy + Math.sin(t) * hy, Math.cos(t) * d * D);
    });
  }), { crease: 50, capA: false });
}

/** 灰燼堆在凸緣上：斜面大於 20°。 */
function ashLip(m: RuinMesh, x0: number, x1: number, y: number, d: number, h: number): void {
  const n = clamp(Math.round((x1 - x0) / 2.2), 2, 6);
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const k = Math.sin(Math.PI * clamp(t, 0.03, 0.97)) ** 0.5 * (0.75 + 0.25 * Math.sin(i * 2.7 + x0));
    const x = lerp(x0, x1, t);
    rings.push([[x, y, 0], [x, y + h * k, 0.01], [x, y + 0.02, d * k], [x, y - 0.05, d * k]]);
  }
  loft(m, 'snow', rings, { crease: 100, open: true, solid: false });
}

// ── 立面一格 ────────────────────────────────────────────

export type AltarBayParams = {
  /** hearth 爐膛（爐柵後的暗紅）／armor 甲片／relief 扛鑄塊的隊伍／blades 劍胚／flue 煙道／portal 大門上方的甲片與砧／plain 只有扶壁。 */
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

/** 下寬上窄的扶壁：兩道鐵箍，頂端握緊的拳。 */
function buttress(m: RuinMesh, x: number, w: number, d: number, low: number, y0: number, y1: number, detail: number): void {
  const k = Math.min(low, d);
  const ground = y0 < 0.5;
  const fistW = w * 1.5;
  const top = y1 - fistW * 1.05;
  const half = (hw: number, z: number, y: number): V3[] => [[x - hw, y, 0], [x - hw * 0.86, y, z], [x + hw * 0.86, y, z], [x + hw, y, 0]];
  const wide = (t: number): number => lerp(1.25, 0.72, t) * w;
  const zAt = (y: number): number => (y > 9.6 ? d : k);
  const rings: V3[][] = [];
  if (ground) rings.push(half(w * 1.45, k, y0), half(w * 1.45, k, y0 + 0.9), half(wide(0.04), k * 0.8, y0 + 1.25));
  else rings.push(half(w * 0.3, k * 0.15, y0 - 1), half(wide(0.1), k * 0.8, y0));
  if (y0 < 9 && top > 11) rings.push(half(wide(0.4), k * 0.8, 9.4), half(wide(0.42), d * 0.8, 9.8));
  rings.push(half(wide(1), zAt(top) * 0.8, top));
  loft(m, 'stone', rings, { open: true, solid: false, crease: 26 });
  for (const t of detail === 0 ? [0.62] : [0.3, 0.62, 0.9]) {
    const y = lerp(y0, top, t);
    const [hw, z] = [wide(t) + 0.05, zAt(y)];
    loft(m, 'steel', [half(hw * 0.9, 0.01, y), half(hw, z, y + 0.06), half(hw, z, y + 0.46), half(hw * 0.9, 0.01, y + 0.52)], { open: true, solid: false, crease: 20 });
  }
  // 柱頭：正面的拳，深度壓在凸出上限裡。
  const f: Frame = { o: [x, top - 0.02, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, (zAt(top) * 0.98) / (0.92 * fistW)] };
  if (detail === 0) loft(m, 'stone', [half(w * 0.72, zAt(top) * 0.6, top), half(w * 0.85, zAt(top), top + fistW * 0.3), half(w * 0.85, zAt(top), top + fistW * 0.85), half(w * 0.6, zAt(top) * 0.5, top + fistW)], { open: true, solid: false, crease: 30 });
  else fist(m, f, fistW, 'stone', 1);
}

function buildBay(m: RuinMesh, p: AltarBayParams, c: RuinContext): void {
  const { rng } = c;
  const W = p.width;
  const H = p.height;
  const d = p.depth;
  const w = clamp(W * 0.085, 0.5, 0.85);
  const e = H - 1.5;
  if (p.shafts !== 'none') for (const s of [-1, 1]) if (p.shafts === 'both' || (p.shafts === 'left') === s < 0) buttress(m, (s * W) / 2, w, d, p.low, p.foot, H - 0.4, c.detail);
  const x0 = -W / 2 + w * 0.95;
  const x1 = W / 2 - w * 0.95;
  // 簷口：斜切的石樑，下面一排鋸齒。
  loft(m, 'stone', ([[e - 0.1, 0.02], [e, d * 0.95], [e + 0.55, d * 0.95], [e + 0.95, 0.02]] as const).map(([y, z]) => [[x0, y, z], [x1, y, z]] as V3[]), { open: true, solid: false, crease: 24 });
  sawBand(m, 'stone', x0, x1, e, -0.9, d * 0.9, Math.max(3, Math.round((x1 - x0) / (c.detail === 0 ? 2.4 : 1.2))));
  if (p.style === 'plain') {
    if (H - p.base > 17 && c.detail > 0) sawBand(m, 'stone', x0, x1, clamp(H * 0.55, p.base + 6, H - 7), -0.8, d * 0.7, Math.max(3, Math.round((x1 - x0) / 1.4)));
    return;
  }
  const portal = p.style === 'portal';
  const f = d / 0.35;
  const mid = clamp(H * 0.36, 8.6, 12);
  const y1 = e - 1.7;
  const y0 = portal ? Math.min(y1 - 2.4, p.base + 0.8) : Math.max(p.base + 1.6, Math.min(mid + 0.8, y1 - 3));
  if (y1 - y0 < 1.6) return;
  const span = Math.min(W - w * 2 - 1.8, 7.2);
  const [w0, w1] = [span, span * 0.62];
  trapMould(m, 'stone', w0, w1, y0, y1, [[0.75, 0], [0.7, 0.28 * f], [0.46, 0.34 * f], [0.26, 0.34 * f], [0.18, 0.18 * f], [-0.04, 0.18 * f], [-0.12, 0.02]]);
  const inner = trapOutline(w0, w1, y0, y1, -0.08);
  const at = (y: number): number => lerp(w0, w1, (y - y0) / (y1 - y0)) / 2 - 0.1;
  if (portal) {
    flat(m, 'motif', inner, 0.03);
    return;
  }
  // 窗台底下的楔形托石。
  if (y0 - 1.6 > p.base + 0.6) for (const s of [-1, 1]) loft(m, 'stone', ([[0.62, 0.34], [0.5, 0.28], [0, 0.03]] as const).map(([a, z], i) => [[s * span * 0.34 - a, y0 - 0.7 - i * 0.55, 0], [s * span * 0.34 - a * 0.8, y0 - 0.7 - i * 0.55, z * f], [s * span * 0.34 + a * 0.8, y0 - 0.7 - i * 0.55, z * f], [s * span * 0.34 + a, y0 - 0.7 - i * 0.55, 0]] as V3[]), { open: true, solid: false, crease: 26 });
  if (p.style === 'relief') {
    flat(m, 'procession', inner, 0.03, (q) => [q[0] * 0.5, (q[1] - y0) * 0.5]);
    return;
  }
  if (p.style === 'armor') {
    // 甲片一層壓一層，中央一道脊。
    const n = Math.max(3, Math.round((y1 - y0) / 1.15));
    for (let i = 0; i < n; i++) {
      const [a, b] = [lerp(y0, y1, i / n), lerp(y0, y1, (i + 1) / n)];
      const [ha, hb] = [at(a), at(b)];
      loft(m, 'motif', [[[-ha, a, 0.02], [0, a - 0.25, 0.27 * f], [ha, a, 0.02]], [[-hb, b, 0.02], [0, b - 0.1, 0.1 * f], [hb, b, 0.02]]] as V3[][], { open: true, solid: false, crease: 16 });
    }
    return;
  }
  if (p.style === 'blades') {
    // 一排還沒開鋒的劍胚，靠在龕裡。
    flat(m, 'inlay', inner, 0.015);
    const n = c.detail === 0 ? 3 : Math.max(3, Math.round(w1 / 0.95));
    for (let i = 0; i < n; i++) {
      const x = w1 * ((i + 0.5) / n - 0.5) * 0.96;
      const bw = (w1 / n) * 0.3;
      const top = lerp(y0, y1, rng.range(0.72, 0.95));
      loft(m, i % 3 === 1 ? 'ice' : 'steel', ([[y0 + 0.05, 1, 1], [top - bw * 2.4, 0.86, 1], [top, 0.05, 0.3]] as const).map(([y, k, q]) => [[x - bw * k, y, 0.02], [x - bw * k * 0.3, y, 0.2 * f * q], [x + bw * k * 0.3, y, 0.2 * f * q], [x + bw * k, y, 0.02]] as V3[]), { open: true, solid: false, crease: 18 });
    }
    return;
  }
  if (p.style === 'flue') {
    // 煙道：直立的方管與鐵箍，管口燻黑。
    flat(m, 'shade', inner, 0.012);
    const n = Math.max(2, Math.round(w1 / 1.5));
    const pw = (w1 * 0.96) / n;
    for (let i = 0; i < n; i++) {
      const x = w1 * 0.48 * -1 + pw * (i + 0.5);
      const top = y1 - 0.3 - (i % 2) * 0.9;
      const ring = (h: number, z: number, y: number): V3[] => [[x - h, y, 0.01], [x - h, y, z], [x + h, y, z], [x + h, y, 0.01]];
      loft(m, 'stone', [ring(pw * 0.4, 0.2 * f, y0), ring(pw * 0.4, 0.2 * f, top - 0.5), ring(pw * 0.48, 0.3 * f, top - 0.35), ring(pw * 0.48, 0.3 * f, top)], { open: true, solid: false, crease: 20 });
      if (c.detail > 0) for (const t of [0.25, 0.6]) loft(m, 'steel', [ring(pw * 0.42, 0.22 * f, lerp(y0, top, t)), ring(pw * 0.44, 0.26 * f, lerp(y0, top, t) + 0.03), ring(pw * 0.44, 0.26 * f, lerp(y0, top, t) + 0.28), ring(pw * 0.42, 0.22 * f, lerp(y0, top, t) + 0.31)], { open: true, solid: false, crease: 20 });
    }
    return;
  }
  // hearth：爐膛——底部暗紅的餘火，前面是爐柵。
  flat(m, 'shade', inner, 0.012);
  const glow = lerp(y0, y1, 0.42);
  m.group('molten', () => {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const [a, b] = [i / n, (i + 1) / n];
      const h = (t: number): number => lerp(y0, glow, 0.55 + 0.45 * Math.sin(t * 9 + c.seed));
      const x = (t: number, y: number): number => at(y) * (t * 2 - 1);
      m.quad([x(a, y0), y0, 0.04], [x(b, y0), y0, 0.04], [x(b, h(b)), h(b), 0.04], [x(a, h(a)), h(a), 0.04]);
    }
  }, { solid: false });
  const bars = c.detail === 0 ? 3 : 5;
  for (let i = 0; i < bars; i++) {
    const t = (i + 0.5) / bars - 0.5;
    const r = 0.09;
    const ring = (y: number): V3[] => [[t * at(y) * 2 - r, y, 0.12 * f], [t * at(y) * 2, y, 0.24 * f], [t * at(y) * 2 + r, y, 0.12 * f]];
    loft(m, 'steel', [ring(y0), ring(y1)], { open: true, solid: false, crease: 20 });
  }
  if (c.detail > 0) for (const t of [0.35, 0.72]) {
    const y = lerp(y0, y1, t);
    plainBox(m, 'steel', [-at(y), y, 0.1 * f], [at(y), y + 0.22, 0.28 * f], IDENTITY, ['-z', '-x', '+x']);
  }
}

// ── 牆頂 ────────────────────────────────────────────────

export type AltarCrownParams = { /** flues 煙囪／anvils 鐵砧與楔形雉堞／blades 豎著的劍胚。 */ type: string; length: number; height: number; depth: number; ruin: number };

function buildCrown(m: RuinMesh, p: AltarCrownParams, c: RuinContext): void {
  const { rng } = c;
  const L = p.length;
  const d = p.depth / 2;
  boxOf(m, 'stone', [-L / 2, 0, -d], [L / 2, 0.6, d], { bevel: 0.05, skip: ['-y'] });
  for (const s of c.detail === 0 ? [1] : [-1, 1]) sawBand(m, 'stone', -L / 2, L / 2, 0.55, 0.7, 0.12, Math.max(2, Math.round(L / 1.6)), s > 0 ? IDENTITY : { o: [0, 0, 0], x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] });
  if (p.type === 'flues') {
    // 一排高矮不一的方煙囪：下寬上窄，頂上兩道箍，管口燻黑。
    const n = Math.max(1, Math.round(L / 4.2));
    const pw = L / n;
    for (let i = 0; i < n; i++) {
      const broken = rng.float() < p.ruin * 0.4;
      const h = p.height * rng.range(0.55, 1) * (broken ? 0.55 : 1);
      const x = -L / 2 + pw * (i + 0.5) + rng.range(-0.12, 0.12) * pw;
      const hw = Math.min(pw * 0.3, 1.35);
      const f: Frame = { ...IDENTITY, o: [x, 0, 0] };
      const tilt = broken ? rng.range(-0.8, 0.8) : 0;
      const ring = (k: number, y: number, t = 0): V3[] => rectRing(hw * k, Math.min(d + 0.35, hw * k), 0.14, y, f).map(([a, b, q]): V3 => [a, b + ((a - x) / hw) * t, q]);
      loft(m, 'stone', [ring(1.25, 0.5), ring(1.2, 1.1), ring(0.98, 1.4), ring(0.76, h - 0.7, tilt), ...(broken ? [] : [ring(0.98, h - 0.45), ring(0.98, h), ring(0.7, h)])], { crease: 25, capA: false, capB: broken });
      if (broken) continue;
      loft(m, 'shade', [ring(0.66, h - 0.5), ring(0.71, h + 0.01)], { capB: false, solid: false });
      for (const t of c.detail === 0 ? [0.7] : [0.35, 0.7]) squareHoop(m, 'steel', hw * lerp(0.95, 0.78, t), Math.min(d + 0.35, hw * lerp(0.95, 0.78, t)), h * t, 0.34, 0.07, f);
    }
  } else if (p.type === 'anvils') {
    const n = Math.max(1, Math.round(L / 5.2));
    const pw = L / n;
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + pw * (i + 0.5);
      if (rng.float() < p.ruin * 0.25) {
        for (let j = 0; j < 3; j++) rock(m, 'stone', [x + rng.range(-0.3, 0.3) * pw, 0.55, 0], [0.5, 0.35, d * 0.8], rng);
        continue;
      }
      const flip = i % 2 ? -1 : 1;
      anvilSolid(m, 'stone', { o: [x, 0.5, 0], x: [flip, 0, 0], y: [0, 1, 0], z: [0, 0, flip] }, pw * 0.9, p.height, d * 1.7);
    }
  } else {
    // 豎著的劍胚：楔形的尖端朝天，像一排牙。
    const n = Math.max(2, Math.round(L / 2.3));
    const pw = L / n;
    for (let i = 0; i < n; i++) {
      if (rng.float() < p.ruin * 0.2) continue;
      const h = p.height * rng.range(0.6, 1);
      const f = frame([-L / 2 + pw * (i + 0.5), 0.45, 0], 0, 0, rng.range(-1, 1) * p.ruin * 7);
      const hw = pw * 0.3;
      const ring = (k: number, q: number, y: number): V3[] => ([[k, 0], [k * 0.25, q], [-k * 0.25, q], [-k, 0], [-k * 0.25, -q], [k * 0.25, -q]] as const).map(([a, b]) => toFrame(f, a * hw, y, -b * d * 0.6));
      loft(m, i % 4 === 2 ? 'ice' : 'stone', [ring(1, 1, 0), ring(0.92, 1, h - hw * 2.6), ring(0.05, 0.2, h)], { crease: 16, capA: false });
    }
  }
}

// ── 塔頂的煙道 ──────────────────────────────────────────

export type AltarCapParams = { size: number; height: number; open: number; ruin: number };

/** 往上收窄的方煙道：四面爐門、鐵箍、頂端張開的管口。 */
function buildCap(m: RuinMesh, p: AltarCapParams, c: RuinContext): void {
  const s = p.size / 2;
  const H = p.height;
  const rows: readonly V2[] = [[1.02, 0], [1.06, 0.03], [1.06, 0.08], [0.94, 0.11], [0.7, 0.46], [0.78, 0.48], [0.78, 0.53], [0.62, 0.59], [0.48, 0.86], [0.66, 0.92], [0.66, 1]];
  loft(m, 'stone', rows.map(([k, y]) => rectRing(s * k, s * k, s * 0.22, H * y)), { capA: false, capB: false, crease: 26 });
  loft(m, 'shade', [rectRing(0.05, 0.05, 0.01, H - s * 1.1), rectRing(s * 0.42, s * 0.42, s * 0.15, H - s * 0.7), rectRing(s * 0.66, s * 0.66, s * 0.22, H - 0.01)], { capB: false, solid: false });
  for (const [k, y] of [[0.84, 0.25], [0.77, 0.36], [0.56, 0.7]] as const) squareHoop(m, 'steel', s * k, s * k, H * y, 0.42, 0.1, IDENTITY, s * 0.2);
  for (let q = 0; q < 4; q++) {
    const g = frame([0, 0, 0], q * 90);
    const [y0, y1] = [H * 0.13, H * 0.23];
    if (y1 - y0 < 0.6) break;
    const f: Frame = { ...g, o: toFrame(g, 0, 0, s * 0.94) };
    trapMould(m, 'stone', s * 1.05, s * 0.7, y0, y1, [[0.26, -0.1], [0.24, 0.1], [0.04, 0.1], [0, -0.02]], f);
    flat(m, q % 2 ? 'shade' : 'molten', trapOutline(s * 1.05, s * 0.7, y0, y1), 0.0, undefined, f);
  }
  m.solid([-s, 0, -s], [s, H * 0.45, s]);
}

// ── 方柱外衣 ────────────────────────────────────────────

export type AltarPierParams = { width: number; height: number; cap: number; flare: number; style: string; skin: number };

/** 下寬上窄的重柱：四角的斜角石、鐵箍、四面握拳的柱頭；四個平面留白給跑牆。chained：柱身纏著鎖鏈（H 以下貼著柱面）。 */
function buildPier(m: RuinMesh, p: AltarPierParams, c: RuinContext): void {
  const h = p.width / 2;
  const H = p.height;
  const s = p.skin;
  rectMoulding(m, 'stone', h, h, [[s, 0], [s, 0.8], [0.03, 1.2]], { chamfer: p.width * 0.14, capA: false, capB: false });
  // 四角的斜角石：越往上越薄。
  const cw = p.width * 0.2;
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const ring = (o: number, w: number, y: number): V3[] => ([[h + o, h + o], [h + o, h - w], [h - 0.05, h - w], [h - w, h - 0.05], [h - w, h + o]] as const).map(([a, b]) => [a * x, y, b * z] as V3);
    loft(m, 'stone', [ring(s * 0.9, cw * 1.5, 0.8), ring(s * 0.25, cw, H - 1.2)], { crease: 24, capA: false, capB: false });
  }
  const list = p.style === 'plain' ? [0.86] : p.style === 'chained' ? [0.3, 0.5, 0.7, 0.86] : [0.45, 0.86];
  for (const t of list) squareHoop(m, 'steel', h, h, H * t, 0.36, s, IDENTITY, p.width * 0.12);
  const e = p.flare;
  const y = H - Math.min(1.5, p.width * 0.75);
  rectMoulding(m, 'stone', h, h, [[0.02, y - 0.3], [0.1, y - 0.1], [0.1, y], [0.02, y + 0.05], [0.02, H - 0.2], [e, H]], { chamfer: p.width * 0.1, capA: false, capB: false });
  const fw = Math.min(p.width * 0.62, (H - y) * 0.92);
  if (c.detail > 0) for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    const q = 0.17 / (0.78 * fw);
    fist(m, { o: toFrame(f, 0, y + 0.02, h), x: f.x, y: f.y, z: [f.z[0] * q, f.z[1] * q, f.z[2] * q] }, fw, 'stone', 1);
  }
  if (p.cap > 0) boxOf(m, 'stone', [-h - e - 0.06, H, -h - e - 0.06], [h + e + 0.06, H + p.cap, h + e + 0.06], { bevel: 0.14 });
  m.solid([-h, 0, -h], [h, H, h]);
}

// ── 圓柱 ────────────────────────────────────────────────

export type AltarPostParams = { height: number; dia: number; /** plain 素／chain 纏鏈／hearth 柱腳是小爐膛。 */ style: string };

function buildPost(m: RuinMesh, p: AltarPostParams, c: RuinContext): void {
  const R = p.dia / 2;
  const H = p.height;
  // 方腳、八角柱身往上收、倒梯形的柱頭。
  // 腳與柱頭的寬：斜角到圓柱面 ≤ 0.33 m。
  const wide = Math.min(1.38, 0.175 + Math.sqrt((1 + 0.33 / R) ** 2 / 2 - 0.03));
  const sq = (k: number, y: number): V3[] => rectRing(R * k, R * k, R * 0.35, y);
  const foot = Math.min(1.1, H * 0.2);
  loft(m, 'stone', [sq(wide, 0), sq(wide, foot * 0.7), sq(1.1, foot), sq(0.86, H - 0.9), sq(0.9, H - 0.85), sq(wide, H - 0.3), sq(wide, H)], { capA: false, crease: 24 });
  const list = c.detail === 0 ? [0.55] : H > 6 ? [0.32, 0.56, 0.8] : [0.36, 0.72];
  for (const t of list) squareHoop(m, 'steel', R * lerp(1.1, 0.86, t), R * lerp(1.1, 0.86, t), H * t, 0.24, 0.07, IDENTITY, R * 0.35);
  if (p.style === 'chain' && c.detail > 0) {
    const n = Math.max(6, Math.round(H * 1.6));
    let last: V3 | null = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const a = t * TAU * Math.max(1, H / 6);
      const r = R * lerp(1.14, 0.98, t) * 1.12;
      const q: V3 = [Math.cos(a) * r, lerp(foot + 0.2, H - 1, t), Math.sin(a) * r];
      if (last) chainLinks(m, last, q, 0.3, 0, 'steel', 0);
      last = q;
    }
  }
  if (p.style === 'hearth') for (let k = 0; k < 4; k++) {
    const g = frame([0, 0, 0], k * 90);
    flat(m, 'molten', trapOutline(R * 1.2, R * 0.7, foot + 0.3, foot + 0.3 + R * 1.5), 0, undefined, { ...g, o: toFrame(g, 0, 0, R * 1.12) });
  }
  m.solid([-R, 0, -R], [R, H, R]);
}

// ── 平台的階飾 ──────────────────────────────────────────

export type AltarDadoParams = { length: number; height: number; panels: number; ruin: number };

/** 平台側面：頂緣一道鐵箍樑、鋸齒，下面是一格一格下寬上窄的砧石。 */
function buildDado(m: RuinMesh, p: AltarDadoParams, c: RuinContext): void {
  const L = p.length;
  const H = p.height;
  const band = Math.min(0.5, H * 0.42);
  loft(m, 'stone', ([[band, 0.02], [band - 0.06, 0.22], [0.1, 0.26], [0, 0.02]] as const).map(([y, z]) => [[-L / 2, H - y, z], [L / 2, H - y, z]] as V3[]), { open: true, solid: false, crease: 24 });
  const n = Math.max(1, Math.round(L / clamp((H - 0.6) * 0.8, 1.7, 3.6)));
  if (c.detail > 0 && H > 0.9) sawBand(m, 'steel', -L / 2, L / 2, H - band + 0.02, -Math.min(0.45, H * 0.2), 0.16, Math.max(2, Math.round(L / 0.8)));
  if (H < 1.7) return;
  loft(m, 'stone', ([[0, 0.3], [0.5, 0.3], [0.72, 0.03]] as const).map(([y, z]) => [[-L / 2, y, z], [L / 2, y, z]] as V3[]), { open: true, solid: false, crease: 24 });
  // 兩端的角柱：和轉角另一面的接起來。
  if (H > 2.4) for (const s of [-1, 1]) plainBox(m, 'stone', [s > 0 ? L / 2 - 0.24 : -L / 2, 0.5, 0], [s > 0 ? L / 2 : -L / 2 + 0.24, H - band + 0.02, 0.2], IDENTITY, ['-z', '-y', '+y']);
  const pw = L / n;
  const [y0, y1] = [0.62, H - band - 0.4];
  if (y1 - y0 < 0.6) return;
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + pw * (i + 0.5);
    const a = pw * 0.47;
    const b = pw * 0.34;
    const ring = (k: number, z: number): V3[] => ([[a, y0], [b, y1], [-b, y1], [-a, y0]] as const).map(([q, y]) => [x + q * k, lerp((y0 + y1) / 2, y, k), z] as V3);
    loft(m, 'stone', [ring(1, 0.01), ring(0.95, 0.24), ring(0.72, 0.24), ring(0.66, 0.12)], { capA: false, crease: 20 });
    if (y1 - y0 > 1.7 && c.detail > 0 && (i + c.seed) % 2 === 0) glyphRelief(m, 'stone', { ...IDENTITY, o: [x, (y0 + y1) / 2, 0.12] }, c.warden, c.seed + i, Math.min(pw * 0.42, (y1 - y0) * 0.5, 1.3), 0.09, c.mirror, 6);
  }
}

// ── 掩體 ────────────────────────────────────────────────

export type AnvilBlockParams = { width: number; depth: number; height: number; /** anvil 砧台／ingots 供奉的鑄塊／trough 淬火槽。 */ style: string };

function buildAnvil(m: RuinMesh, p: AnvilBlockParams, c: RuinContext): void {
  const long = p.width >= p.depth;
  const L = Math.max(p.width, p.depth) / 2;
  const B = Math.min(p.width, p.depth) / 2;
  const H = p.height;
  const g: Frame = long ? IDENTITY : frame([0, 0, 0], 90);
  const ring = (e: number, y: number, k = 0): V3[] => rectRing(L + e - k, B + e - k, Math.min(0.22, B * 0.3), y, g);
  if (p.style === 'ingots') {
    // 供桌上疊著鑄塊：梯形一層一層，最上層還留著暗紅。
    const base = Math.min(0.42, H * 0.36);
    loft(m, 'stone', [ring(0.1, 0), ring(0.1, base * 0.6), ring(0, base)], { capA: false, crease: 24 });
    const rows = Math.max(1, Math.round((H - base) / 0.36));
    const h = (H - base) / rows;
    for (let r = 0; r < rows; r++) {
      const across = r % 2 === 1;
      const [len, wid] = across ? [B * 2, L * 2] : [L * 2, B * 2];
      const n = Math.max(1, Math.round(wid / 0.62));
      const cols = across ? 1 : Math.max(1, Math.round(len / 1.7));
      for (let i = 0; i < n; i++) for (let j = 0; j < cols; j++) {
        const u = wid * ((i + 0.5) / n - 0.5);
        const v = len * ((j + 0.5) / cols - 0.5);
        const f: Frame = across ? { o: toFrame(g, u, base + h * r, 0), x: g.z, y: g.y, z: [-g.x[0], -g.x[1], -g.x[2]] } : { ...g, o: toFrame(g, v, base + h * r, u) };
        ingot(m, (i + j + r + c.seed) % 5 === 2 ? 'ice' : 'steel', f, (len / cols) * 0.97, h * 0.97, (wid / n) * 0.94);
      }
    }
  } else if (p.style === 'trough') {
    loft(m, 'stone', [ring(0.1, 0), ring(0.1, 0.2), ring(-0.02, 0.4), ring(0.08, H - 0.24), ring(0.08, H), ring(-0.14, H), ring(-0.14, H - 0.26)], { capA: false, capB: false, crease: 22 });
    loft(m, 'shade', [ring(-0.13, H - 0.26), ring(-0.15, H - 0.12)], { capA: false });
    for (const x of [-0.55, 0.55]) for (const s of [-1, 1]) plainBox(m, 'steel', [x * L - 0.1, 0.1, s * (B + 0.03) - 0.05], [x * L + 0.1, H - 0.04, s * (B + 0.03) + 0.05], g);
  } else {
    // 砧台：寬腳、收腰、整塊的檯面（檯面剛好蓋住掩體）。
    const lid = H * 0.68;
    loft(m, 'stone', [ring(0.1, 0), ring(0.1, H * 0.16), ring(-Math.min(0.14, B * 0.2), H * 0.3), ring(-Math.min(0.14, B * 0.2), H * 0.5), ring(0.06, lid)], { capA: false, capB: false, crease: 22 });
    loft(m, 'steel', [ring(0.07, lid - 0.01), ring(0.09, lid + 0.06), ring(0.09, H - 0.03), ring(0.03, H + 0.02)], { capA: false, crease: 22 });
    if (L > 0.8) for (const s of [-1, 1]) bandPanel(m, { o: toFrame(g, 0, (lid + H) / 2, s * (B + 0.105)), x: s > 0 ? g.x : [-g.x[0], -g.x[1], -g.x[2]], y: g.y, z: s > 0 ? g.z : [-g.z[0], -g.z[1], -g.z[2]] }, Math.floor((L * 1.5) / 0.3) * 0.3, 0.3, (c.seed + s + 6) % 6);
    // 檯面上的錘痕。
    if (c.detail > 0) for (let i = 0; i < 3; i++) lathe(m, 'shade', [[0.13, 0], [0.1, 0.012]], 7, { frame: { ...g, o: toFrame(g, (i - 1) * L * 0.5 + 0.1, H + 0.018, (i % 2 ? 0.3 : -0.25) * B) }, capA: false });
  }
  m.solid([-p.width / 2, 0, -p.depth / 2], [p.width / 2, H, p.depth / 2]);
}

export type MoldRackParams = { width: number; depth: number; height: number; /** mold 甲胄石模／blades 劍胚架。 */ style: string };

/** 高掩體：石模——厚石板中間挖出甲胄或劍的空腔，外面兩道鐵箍。 */
function buildRack(m: RuinMesh, p: MoldRackParams, c: RuinContext): void {
  const [hx, hz, H] = [p.width / 2, p.depth / 2, p.height];
  rectMoulding(m, 'stone', hx, hz, [[0.14, 0], [0.14, 0.32], [0.02, 0.5], [-0.02, H - 0.35], [0.09, H - 0.28], [0.09, H - 0.02]], { chamfer: 0.12, capA: false, crease: 24 });
  for (const t of [0.24, 0.8]) squareHoop(m, 'steel', hx, hz, H * t, 0.16, 0.1);
  for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    const [half, dist] = k % 2 === 0 ? [hx, hz] : [hz, hx];
    if (half < 0.5) continue;
    const n = Math.max(1, Math.round((half * 2) / 1.7));
    const pw = (half * 2 - 0.2) / n;
    for (let i = 0; i < n; i++) {
      const g: Frame = { ...f, o: toFrame(f, -half + 0.1 + pw * (i + 0.5), 0, dist) };
      const [a, b] = [H * 0.31, H * 0.78];
      if (p.style === 'blades' || (i + k + c.seed) % 3 === 2) {
        const hw = pw * 0.13;
        flat(m, 'shade', [[hw, a], [hw, b - 0.4], [0, b], [-hw, b - 0.4], [-hw, a]], 0.025, undefined, g);
        plainBox(m, 'shade', [-pw * 0.27, a + 0.22, 0], [pw * 0.27, a + 0.34, 0.03], g, ['-z']);
        if (c.detail > 0) loft(m, 'steel', ([[a - 0.1, 0.5], [b - 0.5, 0.45], [b - 0.12, 0.05]] as const).map(([y, q]) => ([[-hw * q * 1.4, 0.02], [0, 0.09], [hw * q * 1.4, 0.02]] as const).map(([x, z]) => toFrame(g, x, y, z))), { open: true, solid: false, crease: 15 });
      } else {
        // 胸甲的空腔：寬肩、收腰、甲裙。
        const w = pw * 0.36;
        const h = b - a;
        flat(m, 'shade', ([[0.55, 0], [0.42, 0.3], [0.78, 0.62], [1, 0.9], [0.62, 1], [0.3, 0.9], [-0.3, 0.9], [-0.62, 1], [-1, 0.9], [-0.78, 0.62], [-0.42, 0.3], [-0.55, 0]] as const).map(([x, y]): V2 => [x * w, a + y * h]), 0.025, undefined, g);
        if (c.detail > 0) loft(m, 'slag', ([[0.08, 0.35], [0.32, 0.26], [0.62, 0.5], [0.86, 0.6]] as const).map(([y, q]) => ([[-q, 0.03], [0, 0.09], [q, 0.03]] as const).map(([x, z]) => toFrame(g, x * w, a + y * h, z))), { open: true, solid: false, crease: 30 });
      }
    }
  }
  m.solid([-hx, 0, -hz], [hx, H, hz]);
}

// ── 坩堝 ────────────────────────────────────────────────

export type FireVatParams = { dia: number; height: number; /** 圓柱頂部環的高度與比槽體多出的半徑。 */ cap: number; flare: number; /** vat 坩堝／hearth 爐膛開口／arm 往上托的前臂。 */ style: string };

/** 坩堝的外殼：外形是同一個圓柱——石造爐體、鐵箍、鉚住的直肋，環頂是厚唇。 */
function buildVat(m: RuinMesh, p: FireVatParams, c: RuinContext): void {
  const R = p.dia / 2;
  const H = p.height;
  const n = c.detail === 0 ? 10 : 16;
  const lip = R + p.flare;
  const arm = p.style === 'arm';
  if (arm) {
    // 前臂：從地面往上收窄到手腕，袖甲一層一層。
    const rows = Math.max(3, Math.round(H / 3.2));
    for (let i = 0; i < rows; i++) {
      const [a, b] = [(H * i) / rows, (H * (i + 1)) / rows];
      lathe(m, i % 2 ? 'motif' : 'stone', [[R + 0.02, a], [R + 0.3, a + 0.12], [R + 0.26, a + 0.5], [R + 0.03, b + 0.02]], n, { capA: false, capB: i === rows - 1, crease: 30 });
    }
    m.solid([-R, 0, -R], [R, H, R]);
    return;
  }
  lathe(m, 'stone', [[R + 0.32, 0], [R + 0.32, 0.6], [R + 0.05, 1], [R + 0.03, H * 0.5], [R + 0.03, H - p.cap - 0.5], [lip + 0.02, H - p.cap], [lip + 0.16, H - p.cap + 0.12], [lip + 0.16, H - 0.08], [lip + 0.02, H]], n, { capA: false, crease: 28 });
  for (const t of H > 7 ? [0.24, 0.5, 0.76] : [0.3, 0.66]) lathe(m, 'steel', [[R + 0.02, H * t], [R + 0.14, H * t + 0.05], [R + 0.14, H * t + 0.36], [R + 0.02, H * t + 0.41]], n, { capA: false, capB: false, crease: 24 });
  // 直肋：下寬上窄的楔。
  const ribs = c.detail === 0 ? 4 : 8;
  for (let i = 0; i < ribs; i++) {
    const f = frame([0, 0, 0], ((i + 0.5) / ribs) * 360);
    const ring = (w: number, z: number, y: number): V3[] => [[-w, 0], [-w * 0.7, z], [w * 0.7, z], [w, 0]].map(([x, q]) => toFrame(f, x!, y, R - 0.05 + q!));
    loft(m, 'stone', [ring(R * 0.16, 0.36, 0.5), ring(R * 0.12, 0.3, H * 0.4), ring(R * 0.07, 0.2, H - p.cap - 0.3)], { open: true, solid: false, crease: 24 });
  }
  if (p.style === 'hearth') for (let k = 0; k < 4; k++) {
    const g = frame([0, 0, 0], k * 90);
    const [y0, y1] = [H * 0.3, H * 0.46];
    const w = Math.min(R * 0.8, 1.7);
    // 框的外角離圓柱面 ≤ 0.33 m。
    const f: Frame = { ...g, o: toFrame(g, 0, 0, Math.min(R * 0.98, Math.sqrt((R + 0.33) ** 2 - (w / 2 + 0.17) ** 2) - 0.3)) };
    trapMould(m, 'steel', w, w * 0.62, y0, y1, [[0.16, -0.05], [0.14, 0.3], [0, 0.3], [-0.02, 0.05]], f);
    flat(m, 'molten', trapOutline(w, w * 0.62, y0, y1), 0.12, undefined, f);
  }
  m.solid([-R, 0, -R], [R, H, R]);
}

// ── 熔融外緣的渣堤 ──────────────────────────────────────

export type SlagRimParams = { width: number; depth: number; /** 渣堤的寬（m）；高固定 ≤ 0.12。 */ rim: number; /** 這幾側不放（例如 'NE'）；坡道或牆緊貼著時用。 */ skip: string };

/** 凝固的渣堤：內緣剛好是判定範圍，外緣不規則；高 ≤ 0.12 m，踩得過去。M7-19 的斷續邊界線畫在它上面（內緣往外 0.12–0.3 m）。 */
function buildRim(m: RuinMesh, p: SlagRimParams, c: RuinContext): void {
  const { rng } = c;
  const [hx, hz] = [p.width / 2, p.depth / 2];
  // 四個角各多繞一點，讓外緣接起來。
  const side = (id: string, a: V2, b: V2, nx: number, nz: number): void => {
    if (p.skip.includes(id)) return;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(3, Math.round(L / (c.detail === 0 ? 1.6 : 0.8)));
    const rings: V3[][] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const [x, z] = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
      const end = i === 0 ? -1 : i === n ? 1 : 0;
      const [tx, tz] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const w = p.rim * rng.range(0.62, 1);
      const h = 0.115 * rng.range(0.55, 1);
      const at = (o: number, y: number): V3 => [x + nx * o + tx * end * o, y, z + nz * o + tz * end * o];
      rings.push([at(w, 0.012), at(w * 0.45, h), at(0.05, h * 0.8), at(0.0, 0.03)]);
    }
    loft(m, 'slag', rings, { open: true, solid: false, crease: 40 });
  };
  side('N', [-hx, -hz], [hx, -hz], 0, -1);
  side('S', [hx, hz], [-hx, hz], 0, 1);
  side('E', [hx, -hz], [hx, hz], 1, 0);
  side('W', [-hx, hz], [-hx, -hz], -1, 0);
}

// ── 液壓機上方的石臂 ────────────────────────────────────

export type PressArmParams = { width: number; depth: number; /** 機座（握著錘柄的拳）的高度、整條手臂到頂的高度。 */ height: number; arm: number };

/** 機座是握住錘頭的石拳，上面是往天花板伸的前臂；外形剛好蓋住機座的方盒。 */
function buildPressArm(m: RuinMesh, p: PressArmParams, c: RuinContext): void {
  const [hx, hz, H] = [p.width / 2, p.depth / 2, p.height];
  // 下緣的鐵箍（錘頭從這裡伸出來）。
  loft(m, 'steel', [[0.02, 0], [0.12, 0.04], [0.12, 0.6], [0.02, 0.66]].map(([g, y]) => rectRing(hx + g!, hz + g!, 0.2, y!)), { capA: false, capB: false, crease: 24 });
  loft(m, 'stone', ([[0.02, 0.6], [0.05, 1.1], [0.05, H * 0.62], [0.12, H * 0.7], [0.24, H - 0.7], [0.3, H - 0.2], [0.3, H]] as const).map(([g, y]) => rectRing(hx + g, hz + g, Math.min(hx, hz) * 0.24, y)), { capA: false, crease: 24 });
  // 四根手指從兩側包住（前後各四節）。
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const w = (hx * 2) / 4;
    const x = -hx + w * (i + 0.5);
    const top = H * 0.6 - Math.abs(i - 1.5) * 0.12;
    boxOf(m, 'stone', [x - w * 0.45, 0.95, s > 0 ? hz - 0.1 : -hz - 0.27], [x + w * 0.45, top, s > 0 ? hz + 0.27 : -hz + 0.1], { bevel: 0.12 });
  }
  if (p.arm > H + 2) {
    // 前臂與兩道護腕，往上變粗。
    const [a, b] = [Math.min(hx, hz) * 0.72, Math.min(hx, hz) * 0.86];
    loft(m, 'stone', [rectRing(a * 1.18, a * 1.18, a * 0.4, H - 0.05), rectRing(a, a, a * 0.4, H + 0.8), rectRing(lerp(a, b, 0.7), lerp(a, b, 0.7), a * 0.45, lerp(H, p.arm, 0.55)), rectRing(b, b, a * 0.45, p.arm)], { capA: false, crease: 28 });
    for (const t of [0.12, 0.3, 0.78]) squareHoop(m, 'steel', lerp(a, b, t) + 0.05, lerp(a, b, t) + 0.05, lerp(H, p.arm, t), 0.5, 0.1, IDENTITY, a * 0.4);
    if (c.detail > 0) loft(m, 'motif', [rectRing(lerp(a, b, 0.42) + 0.08, lerp(a, b, 0.42) + 0.08, a * 0.4, lerp(H, p.arm, 0.4)), rectRing(lerp(a, b, 0.6) + 0.2, lerp(a, b, 0.6) + 0.2, a * 0.4, lerp(H, p.arm, 0.7))], { capA: false, capB: false, crease: 24 });
  }
  m.solid([-hx, 0, -hz], [hx, H, hz]);
}

/** 牆腳的灰燼堆：高 ≤ 0.15 m。 */
export type AshDriftParams = { length: number; depth: number; height: number };
function buildDrift(m: RuinMesh, p: AshDriftParams): void {
  ashLip(m, -p.length / 2, p.length / 2, 0, p.depth, p.height);
}

// ── 門框 ────────────────────────────────────────────────

/** 和 portal（temple.ts）相同的參數：各區的門框可以互換。 */
export type AltarGateParams = { width: number; height: number; live: number; ruin: number; depth: number; trim: number; jambs: boolean; lintel: boolean };

/** 貼在門洞外側的梯形門框：兩根下寬上窄的門墩、三道鐵箍，門楣是一塊往外張的砧石，上面一條發光晶紋指路。淨空 width × height。 */
function buildGateFrame(m: RuinMesh, p: AltarGateParams, c: RuinContext): void {
  if (p.depth < 0.34) m.warp = ([x, y, z]) => [x, y, (z * p.depth) / 0.36];
  const hw = p.width / 2;
  const h = p.height;
  const k = p.trim;
  if (p.jambs) for (const s of [-1, 1]) {
    // 由下往上的截面：[高, 外緣, 凸出]；內緣固定在門洞邊。
    const ring = ([y, o, z]: readonly [number, number, number]): V3[] => {
      const r: V3[] = [[hw + 0.05, y, 0], [hw + 0.05, y, z * 0.72], [hw + 0.2, y, z], [hw + o * k - 0.12, y, z], [hw + o * k, y, z * 0.4], [hw + o * k, y, 0]];
      return s > 0 ? r : r.map(([x, a, b]): V3 => [-x, a, b]).reverse();
    };
    loft(m, 'stone', ([[0, 1.46, 0.35], [0.8, 1.46, 0.35], [1.05, 1.24, 0.27], [h + 1.24, 0.86, 0.24]] as const).map(ring), { open: true, solid: false, crease: 24 });
    for (const t of c.detail === 0 ? [0.6] : [0.24, 0.6, 0.92]) {
      const y = lerp(1.1, h + 1, t);
      const o = lerp(1.24, 0.86, t) + 0.05;
      loft(m, 'steel', ([[y, o, 0.29], [y + 0.05, o + 0.04, 0.35], [y + 0.34, o + 0.04, 0.35], [y + 0.39, o, 0.29]] as const).map(ring), { open: true, solid: false, crease: 20 });
    }
  }
  if (!p.lintel) {
    m.warp = null;
    return;
  }
  const y = h + 1.2;
  const bh = clamp(p.width * 0.105, 0.6, 1.05);
  const L = hw + 0.95 * k;
  const T = hw + 1.48 * k;
  // 門楣：上寬下窄（砧台的側影），底下一排鋸齒。
  loft(m, 'stone', ([[y, L, 0], [y, L, 0.27], [y + bh + 0.42, T - 0.1, 0.27], [y + bh + 0.5, T, 0.35], [y + bh + 0.86, T, 0.35], [y + bh + 1, T - 0.2, 0.02]] as const).map(([a, x, z]) => [[-x, a, 0], [-x, a, z], [x, a, z], [x, a, 0]] as V3[]), { open: true, solid: false, crease: 22 });
  sawBand(m, 'steel', -hw, hw, y + 0.02, -Math.min(0.62, p.height * 0.09), 0.2, Math.max(4, Math.round(p.width / (c.detail === 0 ? 1.5 : 0.75))));
  const cells = Math.floor((L * 1.86) / bh);
  const lit = p.live > 0 ? Math.max(3, Math.round(cells * p.live)) : 0;
  const strip = (from: number, count: number, live: boolean): void => {
    if (count > 0) bandPanel(m, { ...IDENTITY, o: [(from + count / 2 - cells / 2) * bh, y + 0.2 + bh / 2, 0.29] }, count * bh, bh, c.seed % 6, live);
  };
  const a = Math.floor((cells - lit) / 2);
  strip(0, a, false);
  strip(a, lit, true);
  strip(a + lit, cells - a - lit, false);
  // 拱心：倒梯形的楔石，往上高出門楣。
  const w = clamp(p.width * 0.1, 0.55, 0.95);
  loft(m, 'stone', ([[bh + 0.42, 0.62, 0.325], [bh + 1.5, 1.05, 0.325], [bh + 1.62, 0.95, 0.12]] as const).map(([dy, q, z]) => [[-w * q - 0.1, y + dy, 0], [-w * q, y + dy, z], [w * q, y + dy, z], [w * q + 0.1, y + dy, 0]] as V3[]), { open: true, solid: false, crease: 20 });
  if (c.detail > 0) glyphRelief(m, 'brass', { ...IDENTITY, o: [0, y + bh + 0.98, 0.32] }, c.warden, c.seed, w * 1.05, 0.02, c.mirror, 6);
  m.warp = null;
}

// ── 名牌石、砧座、鑄槽 ──────────────────────────────────

export type NameSlateParams = { width: number; height: number; depth: number };

/** 立在牆上的名牌石：上寬下窄的石板，一列一列的名字，四角鐵箍。原點在下緣中央。 */
function buildSlate(m: RuinMesh, p: NameSlateParams, c: RuinContext): void {
  const [W, H, d] = [p.width / 2, p.height, p.depth];
  const at = (t: number): number => lerp(0.72, 1, t) * W;
  const row = (y: number, w: number, z: number): V3[] => [[-w, y, 0], [-w + 0.08, y, z], [w - 0.08, y, z], [w, y, 0]];
  loft(m, 'stone', [row(-0.4, at(0) * 0.7, 0.02), row(0, at(0), d), row(H, at(1), d), row(H + d * 0.8, at(1) * 0.86, 0.02)], { open: true, solid: false, crease: 24 });
  const bh = 0.62;
  const n = Math.floor((H - 1.4) / (bh * 1.35));
  for (let i = 0; i < n; i++) {
    const y = 0.9 + (i + 0.5) * bh * 1.35;
    bandPanel(m, { ...IDENTITY, o: [0, y, d + 0.012] }, Math.max(1, Math.floor((at(y / H) * 1.62) / bh)) * bh, bh, i + c.seed, i === n - 1);
  }
  for (const t of [0.03, 0.95]) loft(m, 'steel', [row(H * t, at(t) + 0.02, d + 0.02), row(H * t + 0.05, at(t) + 0.06, d + 0.08), row(H * t + 0.35, at(t) + 0.08, d + 0.08), row(H * t + 0.4, at(t) + 0.03, d + 0.02)], { open: true, solid: false, crease: 20 });
}

export type PressBedParams = { width: number; depth: number };

/** 錘下的砧座：地面上一塊鋼板，四角切掉，中央是反覆鍛打出來的印子。高 ≤ 0.04 m（錘頭的下死點是 0.05 m）。 */
function buildBed(m: RuinMesh, p: PressBedParams): void {
  const [x, z] = [p.width / 2, p.depth / 2];
  const ring = (k: number, y: number): V3[] => rectRing(x * k, z * k, Math.min(x, z) * 0.22 * k, y);
  loft(m, 'steel', [ring(0.66, 0.02), ring(0.72, 0.035), ring(0.97, 0.035), ring(1, 0)], { capA: false, capB: false, solid: false, crease: 20 });
  loft(m, 'slag', [ring(0.3, 0.022), ring(0.66, 0.02)], { capB: false, solid: false, crease: 40 });
}

export type CastHiltParams = { width: number };

/** 劍形鑄槽的護手與握柄（貼地 ≤ 0.12 m）：接在一段熔融的端頭，原點在熔融邊緣中央、往 −z。 */
function buildHilt(m: RuinMesh, p: CastHiltParams, c: RuinContext): void {
  const w = p.width / 2;
  const flatBar = (slot: RuinSlot, pts: readonly (readonly [number, number, number])[], h: number): void => loft(m, slot, pts.map(([x, z0, z1]) => [[x, 0, z0], [x, h, z0 - 0.12], [x, h, z1 + 0.12], [x, 0, z1]] as V3[]), { crease: 24 });
  // 護手：兩端往劍尖的方向彎。
  flatBar('stone', [[-w * 1.42, -0.15, -0.75], [-w * 0.9, -0.5, -1.45], [0, -0.6, -1.75], [w * 0.9, -0.5, -1.45], [w * 1.42, -0.15, -0.75]], 0.11);
  flatBar('slag', [[-w * 0.24, -1.85, -3.7], [0, -1.85, -3.7], [w * 0.24, -1.85, -3.7]], 0.1);
  flatBar('stone', [[-w * 0.4, -3.95, -4.3], [0, -3.8, -4.6], [w * 0.4, -3.95, -4.3]], 0.11);
  if (c.detail > 0) for (let i = 0; i < 3; i++) plainBox(m, 'steel', [-w * 0.27, 0, -2.4 - i * 0.55], [w * 0.27, 0.118, -2.24 - i * 0.55], IDENTITY, ['-y']);
}

// ── 機關會動的部分（由 hazards/ForgeVisuals.ts 畫）──────

export type PressHeadParams = { width: number; depth: number; height: number };

/** 液壓機的錘頭：外形剛好是同一個方盒（切角 ≤ 0.1 m），下緣是一圈厚唇，四面各兩道直肋。原點在底面中央。 */
function buildHead(m: RuinMesh, p: PressHeadParams, c: RuinContext): void {
  const [x, z, H] = [p.width / 2, p.depth / 2, p.height];
  loft(m, 'steel', ([[0, -0.08], [0.08, 0], [0.62, 0], [0.74, -0.07], [H, -0.07]] as const).map(([y, g]) => rectRing(x + g, z + g, 0.12, y)), { crease: 22 });
  if (c.detail > 0) for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    const [half, dist] = k % 2 ? [z, x] : [x, z];
    for (const s of [-0.45, 0.45]) plainBox(m, 'steel', [s * half - 0.16, 0.72, dist - 0.09], [s * half + 0.16, H, dist], f, ['-z', '-y', '+y']);
  }
}

export type BeltToothParams = { width: number };

/** 輸送帶的齒：指向 +z 的 V 形楔，前緣陡、後緣緩，灰階也看得出方向。 */
function buildTooth(m: RuinMesh, p: BeltToothParams): void {
  const w = p.width / 2;
  const h = 0.055;
  m.group('core', () => {
    for (const s of [-1, 1]) {
      // 尾端、V 的尖端；每一臂由後往前升起，前緣直落。
      const [a0, a1]: [V3, V3] = [[s * w, 0, -0.42], [0, 0, 0.02]];
      const [b0, b1]: [V3, V3] = [[s * w, h, -0.12], [0, h, 0.32]];
      const [c0, c1]: [V3, V3] = [[s * w, 0, -0.1], [0, 0, 0.34]];
      if (s < 0) {
        m.quad(a1, a0, b0, b1);
        m.quad(b1, b0, c0, c1);
      } else {
        m.quad(a0, a1, b1, b0);
        m.quad(b0, b1, c1, c0);
      }
    }
  }, { solid: false, crease: 5 });
}

export type BeltCargoParams = { size: number };

/** 輸送帶上的一組貨：一把平放的劍胚、一片胸甲（高 ≤ 0.15 m，沒有碰撞）。帶子往 +z 走。 */
function buildCargo(m: RuinMesh, p: BeltCargoParams): void {
  const s = p.size;
  const bar = (y: number, k: number, z: number): V3[] => [[-0.16 * k, y, z], [-0.05 * k, y + 0.07, z], [0.05 * k, y + 0.07, z], [0.16 * k, y, z]].map(([x, yy, zz]) => [x! * s - 0.28 * s, yy!, zz! * s] as V3).reverse();
  loft(m, 'steel', [bar(0.03, 0.9, -1.1), bar(0.03, 1, 0.5), bar(0.03, 0.1, 0.95)], { open: true, solid: false, crease: 15 });
  plainBox(m, 'steel', [-0.56 * s, 0.03, -1.2 * s], [0, 0.12, -1.06 * s], IDENTITY, ['-y']);
  plainBox(m, 'steel', [-0.33 * s, 0.03, -1.6 * s], [-0.23 * s, 0.1, -1.2 * s], IDENTITY, ['-y']);
  const o: readonly V2[] = [[0.3, -0.5], [0.24, -0.1], [0.44, 0.28], [0.3, 0.5], [0.12, 0.42], [-0.12, 0.42], [-0.3, 0.5], [-0.44, 0.28], [-0.24, -0.1], [-0.3, -0.5]];
  loft(m, 'steel', [[1, 0.02], [0.92, 0.09], [0.35, 0.14]].map(([k, y]) => o.map(([x, z]): V3 => [(0.62 + x * k! * 0.9) * s, y!, -z * k! * s])), { capA: false, crease: 30 });
}

const L2 = (a: number, b: number) => (_p: unknown, d: number): number => (d === 2 ? b : a);

export const ALTAR = [
  defineRuin<AltarBayParams>({
    kind: 'altarBay', label: '祭壇立面', group: 'wall', limit: L2(1300, 1600),
    defaults: { style: 'hearth', width: 10, height: 28.4, base: 0, foot: 0, shafts: 'both', depth: 0.34, low: 0.34, ruin: 0.5 },
    options: { style: ['hearth', 'armor', 'relief', 'blades', 'flue', 'portal', 'plain'], shafts: ['both', 'left', 'right', 'none'] },
    ranges: { width: [5, 14, 0.5], height: [10, 36, 0.5], base: [0, 16, 0.5], foot: [0, 16, 0.5], depth: [0.05, 0.35, 0.01], low: [0.05, 0.35, 0.01], ruin: [0, 1, 0.05] },
    variants: [{ label: '爐膛', params: {} }, { label: '甲片', params: { style: 'armor' } }, { label: '扛鑄塊的隊伍', params: { style: 'relief' } }, { label: '劍胚', params: { style: 'blades' } }, { label: '煙道', params: { style: 'flue' } }, { label: '門楣', params: { style: 'portal', base: 11 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 1.5, 0, -0.05], max: [p.width / 2 + 1.5, p.height + 0.1, 0.4] }),
    build: buildBay,
  }),
  defineRuin<AltarCrownParams>({
    kind: 'altarCrown', label: '祭壇牆頂', group: 'crown', limit: L2(1500, 2200),
    defaults: { type: 'flues', length: 14, height: 7, depth: 1, ruin: 0.4 },
    options: { type: ['flues', 'anvils', 'blades'] },
    ranges: { length: [2, 40, 0.5], height: [1, 14, 0.5], depth: [0.6, 2, 0.1], ruin: [0, 1, 0.05] },
    variants: [{ label: '煙囪', params: {} }, { label: '鐵砧', params: { type: 'anvils', height: 3.4 } }, { label: '劍胚', params: { type: 'blades', height: 5 } }],
    bounds: (p) => ({ min: [-p.length / 2 - 1.2, -0.1, -p.depth / 2 - 1.2], max: [p.length / 2 + 1.2, p.height * 1.1 + 1, p.depth / 2 + 1.2] }),
    build: buildCrown,
  }),
  defineRuin<AltarCapParams>({
    kind: 'altarCap', label: '塔頂煙道', group: 'crown', limit: L2(700, 900),
    defaults: { size: 6.5, height: 14, open: 6, ruin: 0.3 },
    ranges: { size: [3, 14, 0.5], height: [3, 30, 0.5], open: [2, 12, 0.5], ruin: [0, 1, 0.05] },
    variants: [{ label: '塔頂煙道', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.56, -0.05, -p.size * 0.56], max: [p.size * 0.56, p.height + 0.1, p.size * 0.56] }),
    build: buildCap,
  }),
  defineRuin<AltarPierParams>({
    kind: 'altarPier', label: '握拳重柱', group: 'column', limit: L2(1500, 1700),
    defaults: { width: 2, height: 14, cap: 0.8, flare: 0.2, style: 'banded', skin: 0.17 },
    options: { style: ['banded', 'plain', 'chained'] },
    ranges: { width: [0.8, 5, 0.1], height: [4, 30, 0.5], cap: [0, 1.5, 0.1], flare: [0.1, 0.4, 0.05], skin: [0.05, 0.17, 0.01] },
    variants: [{ label: '握拳重柱', params: {} }, { label: '多道鐵箍', params: { style: 'chained' } }],
    bounds: (p) => ({ min: [-p.width / 2 - p.flare - 0.2, -0.05, -p.width / 2 - p.flare - 0.2], max: [p.width / 2 + p.flare + 0.2, p.height + p.cap + 0.1, p.width / 2 + p.flare + 0.2] }),
    build: buildPier,
  }),
  defineRuin<AltarPostParams>({
    kind: 'altarPost', label: '鐵箍石柱', group: 'column', limit: L2(1500, 1800),
    defaults: { height: 8, dia: 1.2, style: 'plain' },
    options: { style: ['plain', 'chain', 'hearth'] },
    ranges: { height: [2.4, 36, 0.5], dia: [0.5, 6, 0.1] },
    variants: [{ label: '素', params: {} }, { label: '纏鏈', params: { style: 'chain' } }, { label: '小爐膛', params: { style: 'hearth', dia: 1.8 } }],
    bounds: (p) => ({ min: [-p.dia * 0.75 - 0.1, -0.05, -p.dia * 0.75 - 0.1], max: [p.dia * 0.75 + 0.1, p.height + 0.1, p.dia * 0.75 + 0.1] }),
    build: buildPost,
  }),
  defineRuin<AltarDadoParams>({
    kind: 'altarDado', label: '平台的砧石階飾', group: 'wall', limit: L2(2400, 2800),
    defaults: { length: 14, height: 5, panels: 4, ruin: 0.3 },
    ranges: { length: [1.4, 40, 0.5], height: [0.6, 16, 0.2], panels: [1, 10, 1], ruin: [0, 1, 0.05] },
    variants: [{ label: '平台的砧石階飾', params: {} }, { label: '樓板側緣', params: { height: 0.6, length: 8 } }],
    bounds: (p) => ({ min: [-p.length / 2 - 0.1, -0.1, -0.05], max: [p.length / 2 + 0.1, p.height + 0.1, 0.36] }),
    build: buildDado,
  }),
  defineRuin<AnvilBlockParams>({
    kind: 'anvilBlock', label: '砧台掩體', group: 'wall', limit: L2(900, 1100),
    defaults: { width: 3.6, depth: 1.6, height: 1.3, style: 'anvil' },
    options: { style: ['anvil', 'ingots', 'trough'] },
    ranges: { width: [0.6, 8, 0.1], depth: [0.6, 8, 0.1], height: [0.6, 2, 0.05] },
    variants: [{ label: '砧台', params: {} }, { label: '供奉的鑄塊', params: { style: 'ingots' } }, { label: '淬火槽', params: { style: 'trough' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.2, -0.05, -p.depth / 2 - 0.2], max: [p.width / 2 + 0.2, p.height + 0.1, p.depth / 2 + 0.2] }),
    build: buildAnvil,
  }),
  defineRuin<MoldRackParams>({
    kind: 'moldRack', label: '甲胄石模', group: 'wall', limit: L2(1400, 1700),
    defaults: { width: 5, depth: 1.4, height: 2.8, style: 'mold' },
    options: { style: ['mold', 'blades'] },
    ranges: { width: [0.6, 14, 0.1], depth: [0.4, 6, 0.1], height: [1.8, 6, 0.1] },
    variants: [{ label: '甲胄石模', params: {} }, { label: '劍胚架', params: { style: 'blades' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.2, -0.05, -p.depth / 2 - 0.2], max: [p.width / 2 + 0.2, p.height + 0.1, p.depth / 2 + 0.2] }),
    build: buildRack,
  }),
  defineRuin<FireVatParams>({
    kind: 'fireVat', label: '石造坩堝', group: 'column', limit: L2(1500, 1700),
    defaults: { dia: 4, height: 8, cap: 0.6, flare: 0.15, style: 'vat' },
    options: { style: ['vat', 'hearth', 'arm'] },
    ranges: { dia: [1, 14, 0.1], height: [2, 30, 0.5], cap: [0.3, 2, 0.1], flare: [0, 0.6, 0.05] },
    variants: [{ label: '坩堝', params: {} }, { label: '爐膛開口', params: { style: 'hearth' } }, { label: '前臂', params: { style: 'arm', height: 13 } }],
    bounds: (p) => ({ min: [-p.dia / 2 - p.flare - 0.35, -0.05, -p.dia / 2 - p.flare - 0.35], max: [p.dia / 2 + p.flare + 0.35, p.height + 0.1, p.dia / 2 + p.flare + 0.35] }),
    build: buildVat,
  }),
  defineRuin<SlagRimParams>({
    kind: 'slagRim', label: '熔融外緣的渣堤', group: 'ground', limit: L2(700, 700),
    defaults: { width: 6, depth: 5, rim: 0.55, skip: '' },
    ranges: { width: [1, 30, 0.5], depth: [1, 30, 0.5], rim: [0.2, 1, 0.05] },
    variants: [{ label: '渣堤', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - p.rim, -0.02, -p.depth / 2 - p.rim], max: [p.width / 2 + p.rim, 0.13, p.depth / 2 + p.rim] }),
    build: buildRim,
  }),
  defineRuin<PressArmParams>({
    kind: 'pressArm', label: '握錘的石臂', group: 'colossus', limit: L2(1100, 1300),
    defaults: { width: 4, depth: 4, height: 4.6, arm: 16 },
    ranges: { width: [2, 6, 0.1], depth: [2, 6, 0.1], height: [2, 8, 0.1], arm: [4, 40, 0.5] },
    variants: [{ label: '握錘的石臂', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.35, -0.05, -p.depth / 2 - 0.35], max: [p.width / 2 + 0.35, Math.max(p.height, p.arm) + 0.1, p.depth / 2 + 0.35] }),
    build: buildPressArm,
  }),
  defineRuin<AshDriftParams>({
    kind: 'ashDrift', label: '灰燼堆', group: 'nature', limit: L2(120, 120),
    defaults: { length: 4, depth: 1.2, height: 0.14 },
    ranges: { length: [1, 12, 0.5], depth: [0.4, 3, 0.1], height: [0.05, 0.15, 0.01] },
    variants: [{ label: '灰燼堆', params: {} }],
    bounds: (p) => ({ min: [-p.length / 2, -0.08, -0.02], max: [p.length / 2, p.height + 0.02, p.depth + 0.05] }),
    build: buildDrift,
  }),
  defineRuin<AltarGateParams>({
    kind: 'altarGate', label: '祭壇門框', group: 'wall', limit: L2(620, 700),
    defaults: { width: 10, height: 8, live: 1, ruin: 0.4, depth: 0.36, trim: 1, jambs: true, lintel: true },
    ranges: { width: [4, 14, 0.5], height: [4, 12, 0.5], live: [0, 1, 0.05], ruin: [0, 1, 0.05], depth: [0.05, 0.36, 0.01], trim: [0.3, 1, 0.05] },
    variants: [{ label: '主路線', params: {} }, { label: '支線', params: { width: 6, height: 6, live: 0.45 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 1.6, -0.05, -0.05], max: [p.width / 2 + 1.6, p.height + 4.2, 0.4] }),
    build: buildGateFrame,
  }),
  defineRuin<NameSlateParams>({
    kind: 'nameSlate', label: '名牌石', group: 'wall', limit: L2(260, 260),
    defaults: { width: 3.6, height: 11, depth: 0.5 },
    ranges: { width: [1.2, 8, 0.1], height: [3, 20, 0.5], depth: [0.1, 1.2, 0.05] },
    variants: [{ label: '名牌石', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.15, -0.45, -0.05], max: [p.width / 2 + 0.15, p.height + p.depth + 0.2, p.depth + 0.15] }),
    build: buildSlate,
  }),
  defineRuin<PressBedParams>({
    kind: 'pressBed', label: '錘下的砧座', group: 'ground', limit: L2(80, 80),
    defaults: { width: 4, depth: 4 },
    ranges: { width: [2, 6, 0.1], depth: [2, 6, 0.1] },
    variants: [{ label: '錘下的砧座', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2, -0.02, -p.depth / 2], max: [p.width / 2, 0.05, p.depth / 2] }),
    build: buildBed,
  }),
  defineRuin<CastHiltParams>({
    kind: 'castHilt', label: '劍形鑄槽的護手', group: 'ground', limit: L2(160, 160),
    defaults: { width: 6 },
    ranges: { width: [2, 10, 0.5] },
    variants: [{ label: '劍形鑄槽的護手', params: {} }],
    bounds: (p) => ({ min: [-p.width * 0.72, -0.02, -4.7], max: [p.width * 0.72, 0.13, 0.05] }),
    build: buildHilt,
  }),
  defineRuin<PressHeadParams>({
    kind: 'pressHead', label: '液壓機的錘頭', group: 'wall', limit: L2(140, 140),
    defaults: { width: 4, depth: 4, height: 4.6 },
    ranges: { width: [2, 6, 0.1], depth: [2, 6, 0.1], height: [2, 8, 0.1] },
    variants: [{ label: '錘頭', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.02, -0.02, -p.depth / 2 - 0.02], max: [p.width / 2 + 0.02, p.height + 0.02, p.depth / 2 + 0.02] }),
    build: buildHead,
  }),
  defineRuin<BeltToothParams>({
    kind: 'beltTooth', label: '輸送帶的齒', group: 'ground', limit: L2(16, 16),
    defaults: { width: 1 },
    ranges: { width: [0.5, 4, 0.1] },
    variants: [{ label: '輸送帶的齒', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.01, -0.01, -0.45], max: [p.width / 2 + 0.01, 0.07, 0.36] }),
    build: buildTooth,
  }),
  defineRuin<BeltCargoParams>({
    kind: 'beltCargo', label: '輸送帶上的劍胚與胸甲', group: 'ground', limit: L2(90, 90),
    defaults: { size: 1 },
    ranges: { size: [0.5, 2, 0.1] },
    variants: [{ label: '劍胚與胸甲', params: {} }],
    bounds: (p) => ({ min: [-p.size * 0.6, -0.01, -p.size * 1.65], max: [p.size * 1.1, 0.16, p.size] }),
    build: buildCargo,
  }),
];

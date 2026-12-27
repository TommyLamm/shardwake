// 錨點站的構件（M7-13）：持環者神殿的觀星室（窗櫺、壁龕、石盤、迴廊石拱）與搬進來的東西（貨架、置物櫃、工具牆、抓鉤艇、
// 帆布棚、吊床、曬衣繩、燈串、盆栽、小孩的畫）。材質槽依主題 station：ice＝木料、snow＝帆布、molten＝會照亮附近的燈（HEAT_LOOKS.station）。
// - 貼著碰撞的構件原點在牆面或碰撞盒的背面，z 朝外；人碰得到的高度凸出 ≤ 0.35 m。布、繩、燈串是軟的，可以穿過。
import { defineRuin, type RuinContext, type RuinDef } from '@/world/ruins/kit';
import { head } from '@/world/ruins/figure';
import {
  IDENTITY, RAD, TAU, block, boxOf, clamp, frame, lathe, lerp, loft, plainBox, rock, sheet, toFrame, tube,
  type Frame, type RuinMesh, type RuinSlot, type V2, type V3,
} from '@/world/ruins/mesh';
import { bandPanel, bandStrip, catenary, rod } from '@/world/ruins/profiles';
import { closedEye } from '@/world/ruins/tomb';

const cap = (n: number) => (): number => n;
/** f 的 z 軸當成車削的軸。 */
const facing = (f: Frame, x: number, y: number, z: number): Frame => ({ o: toFrame(f, x, y, z), x: f.x, y: f.z, z: [-f.y[0], -f.y[1], -f.y[2]] });
const at = (f: Frame, x: number, y: number, z: number): V3 => toFrame(f, x, y, z);
const shift = (f: Frame, x: number, y: number, z: number): Frame => ({ ...f, o: toFrame(f, x, y, z) });

/** f 的 xy 平面上的弧形方條（角度 0 = +x、90 = +y），z 從 z0 到 z1。 */
export function arcBar(m: RuinMesh, slot: RuinSlot, f: Frame, r: number, w: number, z0: number, z1: number, from: number, to: number, steps: number, ends = false): void {
  const rings: V3[][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = lerp(from, to, i / steps) * RAD;
    const p = (rr: number, z: number): V3 => at(f, Math.cos(a) * rr, Math.sin(a) * rr, z);
    rings.push([p(r - w / 2, z0), p(r - w / 2, z1), p(r + w / 2, z1), p(r + w / 2, z0)]);
  }
  loft(m, slot, rings, { crease: 40, capA: ends, capB: ends });
}

/** f 的 xy 平面上的直條（兩端各多出一點），z 從 z0 到 z1。 */
export function strokeBar(m: RuinMesh, slot: RuinSlot, f: Frame, a: readonly [number, number], b: readonly [number, number], w: number, z0: number, z1: number): void {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const l = Math.hypot(dx, dy);
  if (l < 1e-4) return;
  const u: V3 = [(f.x[0] * dx + f.y[0] * dy) / l, (f.x[1] * dx + f.y[1] * dy) / l, (f.x[2] * dx + f.y[2] * dy) / l];
  const v: V3 = [(f.y[0] * dx - f.x[0] * dy) / l, (f.y[1] * dx - f.x[1] * dy) / l, (f.y[2] * dx - f.x[2] * dy) / l];
  plainBox(m, slot, [-w * 0.3, -w / 2, z0], [l + w * 0.3, w / 2, z1], { o: at(f, a[0], a[1], 0), x: u, y: v, z: f.z }, ['-z']);
}

// ── 觀景窗 ──────────────────────────────────────────────

export type TraceryParams = { width: number; height: number };
/** 窗櫺的弧：半徑與寬（m）；圓心在窗台中央。 */
export const TRACERY_ARCS: readonly (readonly [number, number])[] = [[7.2, 0.34], [13.4, 0.44], [22, 0.36], [30.6, 0.32]];

/** 圓形星圖的窗櫺：四圈石弧、放射的細鋼條、黃銅刻度。原點 = 窗台中央，xy 平面 = 玻璃，+z = 室內。 */
function buildTracery(m: RuinMesh, p: TraceryParams, c: RuinContext): void {
  const [W, H] = [p.width / 2, p.height];
  const fine = c.detail === 2;
  TRACERY_ARCS.forEach(([r, w], k) => {
    const lim = r > H ? Math.asin(H / r) / RAD : 90;
    const spans = r > H ? [[0, lim], [180 - lim, 180]] : [[0, 180]];
    for (const [a, b] of spans as [number, number][]) {
      const n = Math.max(6, Math.round(((b - a) / 180) * (fine ? 44 : 18)));
      arcBar(m, 'stone', IDENTITY, r, w, -0.05, 0.3, a, b, n);
      if (c.detail > 0) arcBar(m, 'brass', IDENTITY, r + w / 2 + 0.06, 0.05, 0.04, 0.14, a, b, n);
      // 刻度：外圈比較密。
      const step = k === 1 ? 5 : 3;
      if (k > 0 && k < 3 && c.detail > 0) for (let d = Math.ceil(a / step) * step; d <= b; d += step) {
        const long = Math.round(d / step) % 3 === 0;
        const f = frame([Math.cos(d * RAD) * (r - w / 2), Math.sin(d * RAD) * (r - w / 2), 0], 0, 0, d - 90);
        plainBox(m, 'brass', [-0.03, long ? -0.5 : -0.26, 0.02], [0.03, 0.02, 0.1], f, ['+y']);
      }
    }
  });
  // 放射的鋼條：後來補上去撐玻璃的。
  for (let i = 1; i < 12; i++) {
    const d = i * 15;
    const [cs, sn] = [Math.cos(d * RAD), Math.sin(d * RAD)];
    const end = Math.min(H / sn, Math.abs(cs) < 1e-6 ? Infinity : W / Math.abs(cs));
    const r0 = i % 2 ? TRACERY_ARCS[1]![0] : TRACERY_ARCS[0]![0];
    plainBox(m, 'steel', [-0.06, r0, -0.02], [0.06, end, 0.16], frame([0, 0, 0], 0, 0, d - 90), ['-y', '+y']);
    if (c.detail > 0) lathe(m, 'brass', [[0.26, 0.2], [0.3, 0.3], [0.2, 0.37], [0.01, 0.37]], fine ? 12 : 6, { frame: facing(IDENTITY, cs * TRACERY_ARCS[1]![0], sn * TRACERY_ARCS[1]![0], 0), capA: false, capB: false });
  }
  // 圓心：半個石盤。
  arcBar(m, 'stone', IDENTITY, 1.5, 0.5, -0.05, 0.34, 0, 180, fine ? 16 : 8);
  // 左右的石框。
  for (const s of [-1, 1]) boxOf(m, 'stone', [s > 0 ? W - 0.5 : -W, 0, -0.1], [s > 0 ? W : -W + 0.5, H, 0.4], { bevel: 0.06, skip: ['-y', '+y'] });
}

// ── 迴廊石拱、壁龕、石盤 ──────────────────────────────

export type SegArchParams = { span: number; rise: number; crown: number; depth: number };

/** 樓板下的弓形石拱：原點 = 樓板底面中央，往下 rise + crown；沿 x。 */
function buildSegArch(m: RuinMesh, p: SegArchParams, c: RuinContext): void {
  const [h, d] = [p.span / 2, p.depth / 2];
  const n = c.detail === 2 ? 18 : 8;
  const low = (x: number): number => -p.crown - p.rise * (1 - Math.sqrt(Math.max(0, 1 - (x / h) ** 2 * 0.96)));
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const x = -h * Math.cos((i / n) * Math.PI);
    rings.push([[x, low(x), -d], [x, 0, -d], [x, 0, d], [x, low(x), d]]);
  }
  loft(m, 'stone', rings, { crease: 30 });
  // 拱緣的線腳與拱心石。
  if (c.detail > 0) for (const s of [-1, 1]) {
    const line: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const x = -h * 0.985 * Math.cos((i / n) * Math.PI);
      line.push([x, low(x) + 0.16, s * (d + 0.01)]);
    }
    tube(m, 'brass', line, 0.025, 4, { capA: false, capB: false });
  }
  boxOf(m, 'stone', [-0.3, -p.crown - 0.24, -d - 0.07], [0.3, 0, d + 0.07], { bevel: 0.05, skip: ['+y'] });
}

export type RelicNicheParams = { width: number; height: number; sill: number };

/** 紀念物的壁龕：深色的龕底、圓拱石框、往外伸的石台與晶紋帶。原點 = 石台頂面中央的牆面。 */
function buildRelicNiche(m: RuinMesh, p: RelicNicheParams, c: RuinContext): void {
  const w = p.width / 2;
  const spring = p.height - w;
  const n = c.detail === 2 ? 20 : 10;
  m.group('shade', () => {
    const top: V3[] = [];
    for (let i = 0; i <= n; i++) top.push([Math.cos((i / n) * Math.PI) * w, spring + Math.sin((i / n) * Math.PI) * w, 0.03]);
    m.quad([-w, 0, 0.03], [w, 0, 0.03], [w, spring, 0.03], [-w, spring, 0.03]);
    for (let i = 0; i < n; i++) m.tri([0, spring, 0.03], top[i]!, top[i + 1]!);
  }, { solid: false });
  for (const s of [-1, 1]) {
    boxOf(m, 'stone', [s > 0 ? w - 0.05 : -w - 0.4, 0, 0], [s > 0 ? w + 0.4 : -w + 0.05, spring, 0.3], { bevel: 0.05, skip: ['-z', '-y'] });
    boxOf(m, 'stone', [s > 0 ? w - 0.12 : -w - 0.5, spring - 0.28, 0], [s > 0 ? w + 0.5 : -w + 0.12, spring, 0.38], { bevel: 0.05, skip: ['-z'] });
  }
  arcBar(m, 'stone', shift(IDENTITY, 0, spring, 0), w + 0.17, 0.44, 0, 0.32, 0, 180, n);
  if (c.detail > 0) arcBar(m, 'brass', shift(IDENTITY, 0, spring, 0), w + 0.43, 0.06, 0, 0.26, 0, 180, n);
  boxOf(m, 'stone', [-0.24, spring + w - 0.1, 0], [0.24, spring + w + 0.62, 0.42], { bevel: 0.05, skip: ['-z'] });
  // 石台：兩層往外收的線腳，正面是晶紋帶。
  boxOf(m, 'stone', [-w - 0.45, -0.42, 0], [w + 0.45, 0, p.sill], { bevel: 0.05, skip: ['-z'] });
  boxOf(m, 'stone', [-w - 0.2, -0.74, 0], [w + 0.2, -0.42, p.sill * 0.62], { bevel: 0.05, skip: ['-z', '+y'] });
  bandPanel(m, { o: [0, -0.21, p.sill + 0.012], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, Math.max(1, Math.round((p.width + 0.5) / 0.3)) * 0.3, 0.3, c.seed % 6);
}

export type StarTableParams = { radius: number; height: number };

/** 任務終端的古老石盤：鼓形的石座、晶紋帶、星圖盤面（四區的插座在 0.64 R）；側面接著後來的電纜與接線盒。 */
function buildStarTable(m: RuinMesh, p: StarTableParams, c: RuinContext): void {
  const { radius: R, height: H } = p;
  const n = c.detail === 2 ? 40 : 20;
  lathe(m, 'stone', [[R + 0.1, 0], [R + 0.1, 0.12], [R - 0.02, 0.19], [R - 0.08, 0.28], [R - 0.08, H - 0.29], [R + 0.02, H - 0.2], [R + 0.12, H - 0.13], [R + 0.12, H], [R - 0.12, H + 0.02], [R - 0.2, H + 0.005]], n, { capA: false, capB: false, crease: 28 });
  lathe(m, 'inlay', [[R - 0.18, H + 0.006], [0.01, H + 0.006]], n, { capA: false, capB: false, solid: false });
  // 側面的晶紋帶：還有電。
  const [lo, up]: [V3[], V3[]] = [[], []];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    lo.push([Math.sin(a) * (R - 0.066), 0.32, Math.cos(a) * (R - 0.066)]);
    up.push([Math.sin(a) * (R - 0.066), H - 0.33, Math.cos(a) * (R - 0.066)]);
  }
  bandStrip(m, lo, up, H - 0.65, c.seed % 6, true);
  // 盤面：同心的黃銅圈、刻度與五個插座。
  const flat = frame([0, H + 0.006, 0], 0, -90);
  for (const [r, w] of [[R - 0.26, 0.05], [R * 0.64, 0.03], [R * 0.3, 0.03]] as const) arcBar(m, 'brass', flat, r, w, 0, 0.016, 0, 360, n);
  if (c.detail > 0) for (let i = 0; i < 48; i++) {
    const f = frame([0, H + 0.006, 0], (i / 48) * 360);
    plainBox(m, 'brass', [-0.012, 0, R - (i % 4 ? 0.4 : 0.56)], [0.012, 0.016, R - 0.28], f, ['-y', '-z', '+z']);
  }
  for (let i = 0; i < 5; i++) {
    const a = ((i * 90 + 45) * Math.PI) / 180;
    const o: V3 = i === 4 ? [0, H, 0] : [Math.sin(a) * R * 0.64, H, Math.cos(a) * R * 0.64];
    const r = i === 4 ? 0.34 : 0.2;
    lathe(m, 'brass', [[r + 0.05, 0.005], [r + 0.04, 0.05], [r - 0.03, 0.05], [r - 0.05, 0.012], [0.01, 0.012]], c.detail === 2 ? 16 : 8, { frame: { ...IDENTITY, o }, capA: false, capB: false });
  }
  // 補過的裂縫：兩個黃銅扒釘；後面接著接線盒與電纜。
  for (const [a, y] of [[205, 0.5], [214, 0.72]] as const) boxOf(m, 'brass', [-0.22, y - 0.04, R - 0.09], [0.22, y + 0.04, R + 0.01], { bevel: 0.012, frame: frame([0, 0, 0], a) });
  const g = frame([0, 0, 0], 150);
  boxOf(m, 'plate', [-0.34, 0.2, R - 0.14], [0.34, 0.76, R + 0.16], { bevel: 0.03, frame: g });
  boxOf(m, 'lamp', [-0.2, 0.62, R + 0.15], [-0.1, 0.68, R + 0.18], { bevel: 0, frame: g });
  for (const x of [-0.2, 0, 0.2]) tube(m, 'steel', [at(g, x, 0.24, R + 0.1), at(g, x * 1.4, 0.08, R + 0.24), at(g, x * 2.2, 0.03, R + 0.7), at(g, x * 1.6, 0.03, R + 1.5)], 0.028, 5);
}

// ── 人的東西 ────────────────────────────────────────────

/** 掛在架上的武器側影（長度約 1.1–1.6 m，沿 x、槍口在 +x）。 */
function weapon(m: RuinMesh, f: Frame, kind: number, k: number): void {
  const b = (slot: RuinSlot, x0: number, x1: number, y0: number, y1: number, t = 0.045): void => plainBox(m, slot, [x0 * k, y0 * k, -t * k], [x1 * k, y1 * k, t * k], f);
  const L = [0.62, 0.74, 1.0, 0.34][kind % 4]!;
  b('steel', -0.3, 0.26, -0.05, 0.09);
  rod(m, 'steel', at(f, 0.24 * k, 0.045 * k, 0), at(f, (0.24 + L) * k, 0.045 * k, 0), 0.024 * k, 6);
  b(kind % 4 === 1 ? 'ice' : 'steel', 0.26, kind % 4 === 3 ? 0.4 : 0.6, -0.03, 0.035, 0.04);
  // 握把、彈匣、槍托。
  b('steel', -0.2, -0.11, -0.24, -0.05, 0.035);
  if (kind % 4 !== 1) b('steel', 0.02, kind % 4 === 3 ? 0.1 : 0.14, kind % 4 === 3 ? -0.34 : -0.26, -0.05, 0.03);
  b(kind % 2 ? 'ice' : 'plate', -0.72, -0.3, -0.03, 0.05, 0.035);
  b(kind % 2 ? 'ice' : 'plate', -0.76, -0.62, -0.16, 0.06, 0.035);
  if (kind % 4 === 2) {
    rod(m, 'brass', at(f, -0.16 * k, 0.15 * k, 0), at(f, 0.2 * k, 0.15 * k, 0), 0.034 * k, 6);
    b('steel', 0.86, 0.9, -0.2, 0.04, 0.02);
  } else b('brass', -0.02, 0.06, 0.09, 0.12, 0.02);
}

export type GunRackParams = { width: number; height: number; depth: number; front: number };

/** 貨架：鋼架、木層板、帆布背板前掛著武器；每層的燈條照著貨。原點 = 牆面、地面；z 到 front。 */
function buildGunRack(m: RuinMesh, p: GunRackParams, c: RuinContext): void {
  const { rng } = c;
  const [w, H, z1] = [p.width / 2, p.height, p.front];
  const z0 = z1 - p.depth;
  for (const x of [-1, 1]) for (const z of [z0 + 0.06, z1 - 0.06]) boxOf(m, 'steel', [x * (w - 0.06) - 0.06, 0, z - 0.06], [x * (w - 0.06) + 0.06, H, z + 0.06], { bevel: 0 });
  const back = z0 + p.depth * 0.42;
  plainBox(m, 'snow', [-w + 0.12, 0.3, back - 0.03], [w - 0.12, H - 0.1, back], IDENTITY, ['-z']);
  const rows = 3;
  for (let j = 0; j <= rows; j++) {
    const y = j === rows ? H - 0.1 : 0.3 + (j * (H - 0.4)) / rows;
    for (let i = 0; i < 3; i++) boxOf(m, 'ice', [-w + 0.02, y - 0.06, lerp(back, z1, i / 3) + 0.01], [w - 0.02, y, lerp(back, z1, (i + 1) / 3) - 0.01], { bevel: c.detail === 2 ? 0.012 : 0 });
    boxOf(m, 'steel', [-w, y - 0.1, z1 - 0.05], [w, y - 0.02, z1 + 0.02], { bevel: 0 });
    if (j === 0) continue;
    // 層板下的燈條。
    boxOf(m, 'molten', [-w + 0.3, y - 0.13, back + 0.16], [w - 0.3, y - 0.09, back + 0.24], { bevel: 0 });
    const by = y - (H - 0.4) / rows;
    const n = 2;
    for (let i = 0; i < n; i++) weapon(m, frame([lerp(-w, w, (i + 0.5) / n) - 0.02, by + 0.74, back + 0.12], 0, 0, rng.range(-3, 3)), rng.int(0, 4), 0.98);
    // 層板上的彈藥盒。
    for (let i = 0; i < 4; i++) {
      if (rng.float() < 0.35) continue;
      const [x, s, h] = [lerp(-w + 0.35, w - 0.35, i / 3) + rng.range(-0.1, 0.1), rng.range(0.13, 0.22), rng.range(0.14, 0.26)];
      boxOf(m, rng.pick(['plate', 'ice', 'brass'] as const)!, [x - s, by, z1 - 0.42], [x + s, by + h, z1 - 0.12], { bevel: 0.015 });
    }
  }
}

export type StatueHeadParams = { size: number; depth: number };

/** 修補中的神像頭：靠在牆邊的兜帽巨面，黃銅扒釘、木撐與兩盞工作燈。原點 = 牆面、地面；高約 1.35 × size。 */
function buildStatueHead(m: RuinMesh, p: StatueHeadParams, c: RuinContext): void {
  const s = p.size;
  const y0 = s * 0.2;
  head(m, s, { at: [0, 0.24, 0.2], h: 1, pitch: 4, yaw: 7, roll: -5, hood: true }, c.detail);
  // 斷頸底下的碎石與木墊。
  for (let i = 0; i < 9; i++) rock(m, i % 3 ? 'stone' : 'core', [lerp(-0.5, 0.5, i / 8) * s, 0, s * (0.24 + 0.08 * (i % 2))], [s * 0.1, y0 * (0.35 + 0.25 * c.rng.float()), s * 0.09], c.rng);
  for (const x of [-0.42, 0.42]) boxOf(m, 'ice', [x * s - 0.1, 0, 0.1], [x * s + 0.1, y0, s * 0.5], { bevel: 0.015 });
  // 兩側的木撐與橫桿。
  for (const d of [-1, 1]) {
    const x = d * s * 0.56;
    boxOf(m, 'ice', [x - 0.07, 0, 0.12], [x + 0.07, s * 1.38, 0.26], { bevel: 0 });
    boxOf(m, 'ice', [x - 0.07, 0, s * 0.5], [x + 0.07, s * 1.16, s * 0.5 + 0.14], { bevel: 0 });
    for (const y of [0.42, 0.86]) boxOf(m, 'steel', [x - 0.09, y * s, 0.1], [x + 0.09, y * s + 0.09, s * 0.5 + 0.18], { bevel: 0 });
    // 工作燈。
    const g = facing(frame([0, 0, 0], d * -34), 0, 0, 0);
    lathe(m, 'steel', [[0.05, -0.16], [0.16, -0.05], [0.17, 0]], 10, { frame: { ...g, o: [x, s * 1.02, s * 0.5 + 0.2] }, capB: false, crease: 40 });
    lathe(m, 'molten', [[0.15, -0.01], [0.01, -0.01]], 10, { frame: { ...g, o: [x, s * 1.02, s * 0.5 + 0.2] }, capA: false, capB: false, solid: false });
  }
  boxOf(m, 'ice', [-s * 0.6, s * 1.3, 0.14], [s * 0.6, s * 1.3 + 0.13, 0.26], { bevel: 0 });
  // 臉頰上的扒釘：裂成兩片又接回去。
  for (const [x, y, r] of [[0.17, 0.62, 28], [0.2, 0.8, 34], [0.14, 0.46, 22]] as const) boxOf(m, 'brass', [-0.17, -0.035, 0], [0.17, 0.035, 0.05], { bevel: 0.012, frame: frame([(x - 0.03) * s, y * s, s * (0.62 - x * 0.35)], 24, -6, r) });
}

export type StashNicheParams = { width: number; height: number; depth: number };
/** 一座神龕裡的置物格：每排幾個、幾排，與小燈的位置（構件座標）。 */
export const STASH_CELLS = { cols: 2, rows: 3 } as const;
export function stashLamp(p: StashNicheParams, i: number): V3 {
  const col = i % STASH_CELLS.cols;
  const row = Math.floor(i / STASH_CELLS.cols);
  const w = p.width - 0.5;
  return [-w / 2 + (w * (col + 0.5)) / STASH_CELLS.cols, 0.34 + ((p.height - 1.1) * (row + 0.86)) / STASH_CELLS.rows, p.depth - 0.1];
}

/** 嵌在神龕裡的置物櫃：石框與圓拱，裡面兩排三層的鋼門（小燈由 HubDecor 依倉庫件數點亮）。原點 = 牆面、地面。 */
function buildStashNiche(m: RuinMesh, p: StashNicheParams, c: RuinContext): void {
  const [w, H, D] = [p.width / 2, p.height, p.depth];
  const top = H - 0.62;
  for (const s of [-1, 1]) {
    boxOf(m, 'stone', [s > 0 ? w - 0.22 : -w, 0, 0], [s > 0 ? w : -w + 0.22, top, D + 0.03], { bevel: 0.04, skip: ['-z', '-y'] });
    boxOf(m, 'stone', [s > 0 ? w - 0.26 : -w, top - 0.2, 0], [s > 0 ? w : -w + 0.26, top, D + 0.09], { bevel: 0.03, skip: ['-z'] });
  }
  boxOf(m, 'stone', [-w, 0, 0], [w, 0.24, D + 0.05], { bevel: 0.04, skip: ['-z', '-y'] });
  // 弓形的龕頂。
  const n = c.detail === 2 ? 12 : 6;
  const low = (x: number): number => top + 0.34 * Math.sqrt(Math.max(0, 1 - (x / (w - 0.2)) ** 2));
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const x = -w * Math.cos((i / n) * Math.PI);
    rings.push([[x, low(x), 0], [x, H, 0], [x, H, D + 0.03], [x, low(x), D + 0.03]]);
  }
  loft(m, 'stone', rings, { crease: 30 });
  bandPanel(m, { o: [0, H - 0.12, D + 0.045], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, Math.floor((p.width - 0.3) / 0.2) * 0.2, 0.2, c.seed % 6);
  const back = D - 0.2;
  plainBox(m, 'shade', [-w + 0.2, 0.24, back - 0.06], [w - 0.2, top + 0.36, back - 0.03], IDENTITY, ['-z']);
  const iw = p.width - 0.5;
  const ih = (H - 1.1) / STASH_CELLS.rows;
  for (let i = 0; i < STASH_CELLS.cols * STASH_CELLS.rows; i++) {
    const [x] = stashLamp(p, i);
    const y = 0.3 + ih * Math.floor(i / STASH_CELLS.cols);
    const hw = iw / STASH_CELLS.cols / 2 - 0.04;
    boxOf(m, 'plate', [x - hw, y + 0.04, back - 0.04], [x + hw, y + ih - 0.03, back + 0.03], { bevel: 0.02 });
    if (c.detail > 0) {
      boxOf(m, 'brass', [x + hw - 0.16, y + ih * 0.3, back + 0.02], [x + hw - 0.1, y + ih * 0.58, back + 0.07], { bevel: 0 });
      boxOf(m, 'steel', [x - hw + 0.1, y + ih * 0.2, back + 0.02], [x + hw - 0.26, y + ih * 0.2 + 0.04, back + 0.045], { bevel: 0 });
    }
    // 燈座。
    const [lx, ly] = stashLamp(p, i);
    lathe(m, 'brass', [[0.07, 0], [0.07, 0.035], [0.045, 0.05]], 8, { frame: facing(IDENTITY, lx, ly, back + 0.025), capA: false });
  }
}

export type ToolWallParams = { width: number; height: number; foot: number };

/** 掛牆工具：木板、鐵鎚、鉗子、扳手、鋸子、軟管，左邊嵌著一座小鍛爐。原點 = 牆面、地面。 */
function buildToolWall(m: RuinMesh, p: ToolWallParams, c: RuinContext): void {
  const { rng } = c;
  const [w, H, y0] = [p.width / 2, p.height, p.foot];
  plainBox(m, 'shade', [-w + 2, y0 + 0.03, 0], [w - 0.08, H - 0.03, 0.02], IDENTITY, ['-z']);
  const boards = Math.max(3, Math.round((H - y0) / 0.34));
  for (let i = 0; i < boards; i++) {
    const [a, b] = [lerp(y0, H, i / boards), lerp(y0, H, (i + 1) / boards)];
    boxOf(m, 'ice', [-w + 1.9 + rng.range(-0.05, 0.05), a + 0.012, 0], [w + rng.range(-0.05, 0.02), b - 0.012, 0.06], { bevel: 0, skip: ['-z'] });
  }
  for (const x of [-w + 2.1, w - 0.4]) boxOf(m, 'steel', [x - 0.05, y0 - 0.1, 0.05], [x + 0.05, H + 0.08, 0.09], { bevel: 0, skip: ['-z'] });
  // 工具：一格一件。
  const cols = 6;
  for (let i = 0; i < cols * 2; i++) {
    const x = lerp(-w + 2.35, w - 0.55, (i % cols) / (cols - 1));
    const y = y0 + (H - y0) * (i < cols ? 0.92 : 0.45);
    const f = frame([x, y, 0.1], 0, 0, rng.range(-4, 4));
    rod(m, 'brass', at(f, 0, 0, -0.04), at(f, 0, 0.02, 0.05), 0.018, 4);
    const k = (i * 5 + 1) % 6;
    if (k === 0 || k === 3) {
      const hd = k ? 0.13 : 0.19;
      plainBox(m, 'ice', [-0.025, -0.72, -0.02], [0.025, 0, 0.025], f);
      boxOf(m, 'steel', [-hd, -0.86, -0.045], [hd, -0.7, 0.06], { bevel: 0.02, frame: f });
    } else if (k === 1) {
      plainBox(m, 'steel', [-0.035, -0.62, -0.01], [0.035, -0.08, 0.02], f);
      for (const [cy, a] of [[-0.03, 60], [-0.68, 240]] as const) arcBar(m, 'steel', shift(f, 0, cy, 0), 0.075, 0.05, -0.01, 0.03, a, a + 280, 7, true);
    } else if (k === 2) for (const s of [-1, 1]) {
      strokeBar(m, 'steel', f, [s * 0.09, 0], [-s * 0.02, -0.56], 0.035, -0.01, 0.025);
      strokeBar(m, 'steel', f, [-s * 0.02, -0.56], [-s * 0.075, -0.68], 0.04, -0.01, 0.025);
      strokeBar(m, 'steel', f, [-s * 0.075, -0.68], [-s * 0.01, -0.82], 0.04, -0.01, 0.025);
    } else if (k === 4) {
      strokeBar(m, 'steel', f, [0, -0.02], [0, -0.7], 0.12, -0.005, 0.012);
      plainBox(m, 'ice', [-0.09, -0.86, -0.02], [0.1, -0.68, 0.03], f);
    } else for (const r of [0.27, 0.22]) arcBar(m, 'brass', shift(f, 0, -0.3, 0), r, 0.045, -0.02, 0.03, 20, 380, 14);
  }
  // 鍛爐：石框、鐵緣與爐火。
  const hx = -w + 0.9;
  for (const s of [-1, 1]) boxOf(m, 'stone', [hx + s * 0.72 - 0.18, 0, 0], [hx + s * 0.72 + 0.18, 2.3, 0.3], { bevel: 0.04, skip: ['-z', '-y'] });
  boxOf(m, 'stone', [hx - 1, 2.2, 0], [hx + 1, 2.62, 0.34], { bevel: 0.05, skip: ['-z'] });
  boxOf(m, 'stone', [hx - 0.6, 0, 0], [hx + 0.6, 0.95, 0.24], { bevel: 0.04, skip: ['-z', '-y'] });
  plainBox(m, 'shade', [hx - 0.55, 0.95, 0], [hx + 0.55, 2.2, 0.03], IDENTITY, ['-z']);
  boxOf(m, 'steel', [hx - 0.56, 0.93, 0.02], [hx + 0.56, 1.0, 0.3], { bevel: 0 });
  // 炭火：一堆亮的塊。
  for (let i = 0; i < 9; i++) rock(m, i % 4 === 3 ? 'steel' : 'molten', [hx + lerp(-0.42, 0.42, i / 8), 1.0, 0.13 + 0.06 * (i % 2)], [0.085, 0.07 + 0.05 * rng.float(), 0.07], rng);
  for (let i = -2; i <= 2; i++) rod(m, 'steel', [hx + i * 0.2, 1.0, 0.27], [hx + i * 0.2, 1.32, 0.27], 0.014, 4);
  rod(m, 'steel', [hx - 0.5, 1.32, 0.27], [hx + 0.5, 1.32, 0.27], 0.018, 4);
}

/** 工作台上的東西：鐵砧（原點）、老虎鉗、噴槍與氣瓶、拆開的零件。 */
function buildBenchTop(m: RuinMesh, p: { length: number }, c: RuinContext): void {
  const L = p.length / 2;
  // 鐵砧：木墊、腰身、平台、尖角。
  boxOf(m, 'ice', [-0.3, 0, -0.26], [0.3, 0.16, 0.26], { bevel: 0.03 });
  loft(m, 'steel', [[0.24, 0.16, 0.19], [0.2, 0.24, 0.15], [0.12, 0.33, 0.09], [0.13, 0.4, 0.1], [0.27, 0.47, 0.13], [0.28, 0.58, 0.14]].map(([x, y, z]) => [[-x!, y!, z!], [x!, y!, z!], [x!, y!, -z!], [-x!, y!, -z!]] as V3[]), { crease: 25 });
  lathe(m, 'steel', [[0.1, 0], [0.085, 0.12], [0.05, 0.24], [0.008, 0.36]], 8, { frame: { o: [0.27, 0.51, 0], x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] }, capB: false });
  rod(m, 'ice', [-0.16, 0.63, 0.1], [0.3, 0.68, 0.24], 0.022, 5);
  boxOf(m, 'steel', [-0.26, 0.58, 0], [-0.1, 0.7, 0.2], { bevel: 0.015 });
  // 老虎鉗。
  const v = frame([-L + 0.5, 0, 0.3], 0);
  boxOf(m, 'plate', [-0.14, 0, -0.2], [0.14, 0.24, 0.04], { bevel: 0.03, frame: v });
  boxOf(m, 'steel', [-0.16, 0.2, -0.06], [0.16, 0.36, 0.02], { bevel: 0.02, frame: v });
  boxOf(m, 'steel', [-0.16, 0.2, 0.08], [0.16, 0.36, 0.16], { bevel: 0.02, frame: v });
  rod(m, 'brass', at(v, 0, 0.28, 0.1), at(v, 0, 0.28, 0.36), 0.025, 6);
  rod(m, 'brass', at(v, -0.14, 0.28, 0.34), at(v, 0.14, 0.28, 0.34), 0.014, 4);
  // 噴槍與兩支氣瓶。
  for (const [x, s] of [[L - 0.35, 'cloth'], [L - 0.66, 'plate']] as const) {
    lathe(m, s, [[0.12, 0], [0.12, 0.62], [0.09, 0.72], [0.04, 0.76]], 10, { frame: { ...IDENTITY, o: [x, 0, -0.35] } });
    lathe(m, 'brass', [[0.045, 0.75], [0.045, 0.86], [0.02, 0.88]], 6, { frame: { ...IDENTITY, o: [x, 0, -0.35] } });
  }
  tube(m, 'steel', [[L - 0.35, 0.84, -0.33], [L - 0.5, 0.7, 0], [L - 0.8, 0.05, 0.2], [L - 1.1, 0.05, 0.36], [L - 1.28, 0.08, 0.2]], 0.018, 5);
  tube(m, 'brass', [[L - 1.28, 0.08, 0.2], [L - 1.44, 0.1, 0.05], [L - 1.56, 0.16, -0.02]], (t) => 0.026 - t * 0.012, 6);
  // 拆到一半的槍與零件盒。
  weapon(m, { o: [-L + 1.7, 0.06, 0.15], x: [0.96, 0, 0.28], y: [-0.28, 0, 0.96], z: [0, -1, 0] }, 0, 0.8);
  for (let i = 0; i < 3; i++) boxOf(m, i === 1 ? 'brass' : 'plate', [0.7 + i * 0.3, 0, -0.45], [0.94 + i * 0.3, 0.14 + 0.05 * c.rng.float(), -0.2], { bevel: 0.015 });
}

export type AwningParams = { width: number; depth: number; rise: number; pole: number; rope: number };

/** 帆布棚：條紋布、波浪的前緣、前面兩根木桿、後面兩條繩吊到天花板。原點 = 前緣中央，往 −z 升高。 */
function buildAwning(m: RuinMesh, p: AwningParams, c: RuinContext): void {
  const n = Math.max(4, Math.round(p.width / 1.0));
  const rows = c.detail === 2 ? 5 : 2;
  const sub = c.detail === 2 ? 3 : 1;
  const y = (x: number, t: number): number => p.rise * t - 0.3 * Math.sin(Math.PI * t) - 0.1 * Math.sin(((x + p.width / 2) / p.width) * Math.PI * 3) ** 2 * (1 - t * 0.6);
  for (let i = 0; i < n; i++) {
    const grid: V3[][] = [];
    for (let j = rows; j >= 0; j--) {
      const row: V3[] = [];
      for (let k = 0; k <= sub; k++) {
        const x = -p.width / 2 + ((i + k / sub) * p.width) / n;
        row.push([x, y(x, j / rows), -p.depth * (j / rows)]);
      }
      grid.push(row);
    }
    // 前緣垂下來的波浪邊。
    const last: V3[] = [];
    for (let k = 0; k <= sub; k++) {
      const x = -p.width / 2 + ((i + k / sub) * p.width) / n;
      last.push([x, y(x, 0) - 0.22 - (k === 0 || k === sub ? 0 : 0.1), 0.02]);
    }
    grid.push(last);
    sheet(m, i % 2 ? 'cloth' : 'snow', grid);
  }
  for (const s of [-1, 1]) {
    const x = s * (p.width / 2 - 0.1);
    rod(m, 'ice', [x, -p.pole, -0.06], [x, y(x, 0) + 0.12, -0.06], 0.05, 6);
    rod(m, 'ice', [x, y(x, 0) + 0.03, -0.06], [x, y(x, 1) + 0.03, -p.depth], 0.035, 5);
    tube(m, 'brass', [[x, y(x, 1), -p.depth], [x, y(x, 1) + p.rope, -p.depth - 0.1]], 0.014, 4);
  }
  for (const [z, t] of [[-0.06, 0], [-p.depth, 1]] as const) rod(m, 'ice', [-p.width / 2, y(p.width / 2, t) + 0.02, z], [p.width / 2, y(p.width / 2, t) + 0.02, z], 0.035, 5);
}

export type TimberCrateParams = { width: number; depth: number; height: number; lid: boolean };

/** 木箱：板條、鐵角、噴在箱上的環。原點 = 底面中心。 */
function buildTimberCrate(m: RuinMesh, p: TimberCrateParams, c: RuinContext): void {
  const [w, d, H] = [p.width / 2, p.depth / 2, p.height];
  boxOf(m, 'shade', [-w + 0.05, 0.03, -d + 0.05], [w - 0.05, H - 0.06, d - 0.05], { bevel: 0 });
  const n = Math.max(2, Math.round(H / 0.3));
  for (let k = 0; k < 4; k++) {
    const f = frame([0, 0, 0], k * 90);
    const [u, z] = k % 2 ? [d, w] : [w, d];
    for (let i = 0; i < n; i++) boxOf(m, 'ice', [-u + 0.02, lerp(0.02, H - 0.04, i / n) + 0.014, z - 0.055], [u - 0.02, lerp(0.02, H - 0.04, (i + 1) / n) - 0.014, z + 0.005 + c.rng.range(-0.012, 0.012)], { bevel: 0, frame: f, skip: ['-z'] });
    for (const s of [-1, 1]) boxOf(m, 'ice', [s * (u - 0.09) - 0.09, 0, z - 0.02], [s * (u - 0.09) + 0.09, H, z + 0.045], { bevel: 0.012, frame: f, skip: ['-z'] });
    for (const y of [0.1, H - 0.2]) plainBox(m, 'steel', [-u - 0.045, y, z + 0.02], [u + 0.045, y + 0.09, z + 0.055], f, ['-z']);
  }
  for (let i = 0; i < 4; i++) boxOf(m, 'ice', [lerp(-w, w, i / 4) + 0.012, H - 0.06, -d], [lerp(-w, w, (i + 1) / 4) - 0.012, H, d], { bevel: 0 });
  arcBar(m, 'snow', shift(frame([0, 0, 0], c.seed % 2 ? 90 : 0), 0, H * 0.52, (c.seed % 2 ? w : d) + 0.012), Math.min(w, H / 2) * 0.42, 0.045, 0, 0.012, 20, 330, 12, true);
}

export type SandbagParams = { length: number; rows: number };

const SACK = [[-1, 0.045, 0.09], [-0.86, 0.105, 0.13], [-0.3, 0.13, 0.16], [0.4, 0.13, 0.155], [0.88, 0.1, 0.13], [1, 0.045, 0.09]] as const;
const SACK_LOW = [[-1, 0.06, 0.1], [-0.6, 0.13, 0.155], [0.6, 0.13, 0.155], [1, 0.06, 0.1]] as const;

/** 沙袋牆：原點 = 牆面、地面；厚 0.32 m。 */
function buildSandbags(m: RuinMesh, p: SandbagParams, c: RuinContext): void {
  const { rng } = c;
  const L = 0.62;
  const n = Math.max(1, Math.round(p.length / L));
  const step = p.length / n;
  const sides = c.detail === 2 ? 7 : c.detail === 1 ? 5 : 4;
  // 中間鼓、兩端收、開口綁緊；低畫質少兩圈。
  const profile = c.detail === 0 ? SACK_LOW : SACK;
  for (let j = 0; j < Math.round(p.rows); j++) for (let i = 0; i < n - (j % 2); i++) {
    const x = -p.length / 2 + step * (i + 0.5 + (j % 2) * 0.5);
    const f = frame([x, 0.14 + j * 0.23, 0.17 + rng.range(-0.02, 0.02)], rng.range(-5, 5), 0, rng.range(-3, 3));
    const h = step / 2 + 0.01;
    const rings = profile.map(([t, ry, rz]) => {
      const ring: V3[] = [];
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * TAU + 0.3;
        ring.push(at(f, t! * h, Math.sin(a) * ry! - (Math.sin(a) < -0.3 ? -0.015 : 0), -Math.cos(a) * rz!));
      }
      return ring;
    });
    loft(m, 'snow', rings, { crease: 60 });
  }
}

/** 靶場後擋牆的木靶板：木板、鐵框、白漆的同心圓與打鈴的鋼片。原點 = 牆面、地面。 */
function buildTargetBoards(m: RuinMesh, p: { width: number; height: number }, c: RuinContext): void {
  const [w, H] = [p.width / 2, p.height];
  const n = Math.max(3, Math.round(p.width / 0.42));
  for (let i = 0; i < n; i++) boxOf(m, 'ice', [lerp(-w, w, i / n) + 0.012, c.rng.range(0, 0.06), 0.03], [lerp(-w, w, (i + 1) / n) - 0.012, H - c.rng.range(0, 0.14), 0.1], { bevel: 0, skip: ['-z'] });
  for (const y of [0.3, H - 0.4]) boxOf(m, 'steel', [-w - 0.04, y, 0.09], [w + 0.04, y + 0.1, 0.14], { bevel: 0, skip: ['-z'] });
  const k = Math.max(1, Math.round(p.width / 3));
  for (let i = 0; i < k; i++) {
    const f = shift(IDENTITY, lerp(-w, w, (i + 0.5) / k), H * 0.5, 0.1);
    for (const r of [0.95, 0.62, 0.3]) arcBar(m, 'snow', f, r, 0.07, 0, 0.014, 0, 360, c.detail === 2 ? 24 : 12);
    lathe(m, 'steel', [[0.15, 0.02], [0.15, 0.06], [0.01, 0.06]], 10, { frame: facing(f, 0, 0, 0), capA: false, capB: false });
  }
}

// ── 抵達區 ──────────────────────────────────────────────

export type GrilleParams = { width: number; height: number };

/** 月台的鐵格柵：直條、橫條、中央的黃銅轉輪。原點 = 門檻中央，xy 平面。 */
function buildGrille(m: RuinMesh, p: GrilleParams, c: RuinContext): void {
  const [w, H] = [p.width / 2, p.height];
  const n = Math.round(p.width / 0.62);
  for (let i = 0; i <= n; i++) plainBox(m, 'steel', [lerp(-w, w, i / n) - 0.03, 0, -0.03], [lerp(-w, w, i / n) + 0.03, H, 0.03], IDENTITY, ['-y', '+y']);
  for (const y of [0.08, H * 0.36, H * 0.72, H - 0.08]) plainBox(m, 'steel', [-w, y - 0.06, -0.05], [w, y + 0.06, 0.05], IDENTITY, ['-x', '+x']);
  boxOf(m, 'steel', [-0.24, H * 0.36 - 0.24, 0.03], [0.24, H * 0.36 + 0.24, 0.12], { bevel: 0.03 });
  arcBar(m, 'brass', shift(IDENTITY, 0, H * 0.36, 0.12), 0.3, 0.05, 0, 0.06, 0, 360, c.detail === 2 ? 20 : 10);
  for (let i = 0; i < 3; i++) strokeBar(m, 'brass', shift(IDENTITY, 0, H * 0.36, 0.12), [Math.cos(i * 1.05) * 0.29, Math.sin(i * 1.05) * 0.29], [-Math.cos(i * 1.05) * 0.29, -Math.sin(i * 1.05) * 0.29], 0.05, 0, 0.05);
}

/** 斷裂的月台：石板、撕開的外緣、繫船柱與幾塊木跳板。原點 = 門檻中央的地面，往 +z 伸出去。 */
function buildDock(m: RuinMesh, p: { width: number; length: number }, c: RuinContext): void {
  const { rng } = c;
  const w = p.width / 2;
  const n = 6;
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [lerp(-w, w, i / n), lerp(-w, w, (i + 1) / n)];
    const len = p.length * [0.95, 0.72, 0.5, 0.56, 0.84, 1][i]!;
    const rows = Math.max(2, Math.round(len / 1.9));
    for (let j = 0; j < rows; j++) {
      const last = j === rows - 1;
      const f = frame([(x0 + x1) / 2, 0, (len * (j + 0.5)) / rows], 0, last ? rng.range(0, 5) : 0, last ? rng.range(-4, 4) : 0);
      boxOf(m, 'stone', [-(x1 - x0) / 2 + 0.02, -0.9, (-len / rows / 2) + 0.02], [(x1 - x0) / 2 - 0.02, rng.range(-0.03, 0), len / rows / 2 - 0.02], { bevel: 0.05, frame: f });
    }
    for (let k = 0; k < 2; k++) rock(m, 'core', [lerp(x0, x1, 0.3 + 0.4 * k), -0.6, len + 0.05], [0.3, 0.25, 0.3], rng);
    if (i % 2) for (let k = 0; k < 3; k++) rod(m, 'steel', [lerp(x0, x1, 0.25 * (k + 1)), -0.4 - 0.1 * k, len - 0.2], [lerp(x0, x1, 0.25 * (k + 1)) + 0.1, -0.7, len + rng.range(0.5, 1.1)], 0.03, 4);
  }
  // 撐在底下的鋼架。
  for (const x of [-w * 0.7, w * 0.7]) boxOf(m, 'steel', [x - 0.12, -1.3, 0], [x + 0.12, -0.9, p.length * 0.8], { bevel: 0 });
  // 繫船柱與木跳板。
  for (const x of [-w * 0.62, w * 0.62]) lathe(m, 'steel', [[0.24, 0], [0.2, 0.1], [0.13, 0.2], [0.13, 0.5], [0.22, 0.58], [0.2, 0.68], [0.01, 0.7]], 10, { frame: { ...IDENTITY, o: [x, 0, p.length * 0.45] }, capB: false });
  for (let i = 0; i < 4; i++) boxOf(m, 'ice', [-0.9 + i * 0.46, 0.02, p.length * 0.3], [-0.48 + i * 0.46, 0.08, p.length * 0.3 + 2.6 + 0.2 * (i % 2)], { bevel: 0 });
}

/** 抓鉤艇：補過好幾次的艇身、艇首的抓鉤炮、兩具推進器、捲起的帆布。沿 +x 為艇首，原點 = 龍骨下 0.4 m。 */
function buildSkiff(m: RuinMesh, p: { length: number }, c: RuinContext): void {
  const s = p.length / 7;
  const { rng } = c;
  const hull: readonly (readonly [number, number, number, number])[] = [[-3.4, 0.7, 0.62, 1.5], [-2.9, 1.05, 0.45, 1.62], [-1.2, 1.3, 0.4, 1.62], [0.8, 1.28, 0.42, 1.6], [2.2, 0.95, 0.58, 1.6], [3.1, 0.42, 0.88, 1.64], [3.5, 0.08, 1.2, 1.66]];
  const ring = ([x, hw, y0, y1]: readonly [number, number, number, number], g = 0): V3[] => {
    const cc = Math.min(0.4, hw * 0.7);
    return ([[-hw + cc, y0], [hw - cc, y0], [hw + g, y0 + cc], [hw + g, y1], [-hw - g, y1], [-hw - g, y0 + cc]] as const).map(([z, y]) => [x * s, y * s, -z * s] as V3);
  };
  loft(m, 'plate', hull.map((h) => ring(h)), { crease: 25 });
  // 舷緣、艙口的凹處。
  for (const d of [-1, 1]) tube(m, 'ice', hull.map(([x, hw, , y1]) => [x * s, (y1 + 0.03) * s, d * hw * s] as V3), 0.06 * s, 5);
  plainBox(m, 'shade', [-2.4 * s, 1.6 * s, -0.8 * s], [0.9 * s, 1.625 * s, 0.8 * s]);
  // 補丁：各種材質的鐵片，鉚釘釘在艇側。
  const side = (x: number): number => { for (let i = 0; i + 1 < hull.length; i++) if (x <= hull[i + 1]![0]) return lerp(hull[i]![1], hull[i + 1]![1], (x - hull[i]![0]) / (hull[i + 1]![0] - hull[i]![0])); return 0.1; };
  for (const d of [-1, 1]) for (let i = 0; i < 6; i++) {
    const x = -2.6 + i * 0.8 + rng.range(-0.12, 0.12);
    const yaw = Math.atan2(side(x + 0.2) - side(x - 0.2), 0.4) / RAD;
    const f = frame([x * s, rng.range(1.02, 1.3) * s, d * (side(x) + 0.015) * s], d > 0 ? -yaw : 180 + yaw, 0, rng.range(-7, 7));
    const [a, b] = [rng.range(0.24, 0.42) * s, rng.range(0.16, 0.26) * s];
    boxOf(m, (['steel', 'brass', 'cloth', 'ice', 'steel', 'brass'] as const)[(i + (d > 0 ? 2 : 0)) % 6]!, [-a, -b, -0.02], [a, b, 0.035 * s], { bevel: 0.01, frame: f });
    if (c.detail === 2) for (const u of [-1, 1]) for (const v of [-1, 1]) plainBox(m, 'brass', [u * a * 0.84 - 0.02, v * b * 0.78 - 0.02, 0.03 * s], [u * a * 0.84 + 0.02, v * b * 0.78 + 0.02, 0.05 * s], f, ['-z']);
  }
  // 座位、操縱桿、捲起的帆布。
  for (const x of [-0.2, -1.3]) boxOf(m, 'cloth', [(x - 0.3) * s, 1.6 * s, -0.45 * s], [(x + 0.3) * s, 1.86 * s, 0.45 * s], { bevel: 0.05 });
  boxOf(m, 'steel', [0.55 * s, 1.6 * s, -0.5 * s], [0.85 * s, 2.1 * s, 0.5 * s], { bevel: 0.04 });
  tube(m, 'snow', [[-2.3 * s, 1.78 * s, -0.75 * s], [-2.3 * s, 1.82 * s, 0], [-2.3 * s, 1.78 * s, 0.75 * s]], 0.2 * s, 8);
  // 艇首的抓鉤炮：轉座、砲管、四爪鉤與鋼索盤。
  lathe(m, 'steel', [[0.3, 0], [0.26, 0.12], [0.14, 0.18], [0.14, 0.42]], 10, { frame: { ...IDENTITY, o: [2.2 * s, 1.6 * s, 0] } });
  const g = frame([2.2 * s, 2.1 * s, 0], 0, 0, 14);
  boxOf(m, 'plate', [-0.55 * s, -0.16 * s, -0.16 * s], [0.2 * s, 0.16 * s, 0.16 * s], { bevel: 0.03, frame: g });
  rod(m, 'steel', at(g, 0.2 * s, 0, 0), at(g, 1.05 * s, 0, 0), 0.09 * s, 8);
  for (let i = 0; i < 4; i++) {
    const a = i * 90 * RAD + 0.78;
    const o = (r: number, x: number): V3 => at(g, x * s, Math.sin(a) * r * s, Math.cos(a) * r * s);
    tube(m, 'brass', [o(0.04, 1.05), o(0.24, 1.32), o(0.34, 1.12)], 0.035 * s, 5);
  }
  lathe(m, 'brass', [[0.24, -0.14], [0.24, -0.1], [0.14, -0.1], [0.14, 0.1], [0.24, 0.1], [0.24, 0.14]], 12, { frame: { o: at(g, -0.35 * s, 0.32 * s, 0), x: g.x, y: g.z, z: g.y }, crease: 30 });
  // 兩側的推進器與尾燈、頭燈。
  for (const d of [-1, 1]) {
    const o: V3 = [-2.3 * s, 0.95 * s, d * 1.55 * s];
    lathe(m, 'steel', [[0.2, -0.7], [0.34, -0.55], [0.36, 0.3], [0.26, 0.62], [0.05, 0.75]], 12, { frame: { o, x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] }, crease: 35 });
    lathe(m, 'brass', [[0.38, -0.2], [0.38, -0.08]], 12, { frame: { o, x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] }, capA: false, capB: false });
    boxOf(m, 'steel', [-2.6 * s, 1.0 * s, d * 1.2 * s - 0.1], [-2.0 * s, 1.12 * s, d * 1.2 * s + 0.1], { bevel: 0 });
    lathe(m, 'molten', [[0.13, 0], [0.13, 0.06], [0.01, 0.08]], 8, { frame: { o: [2.75 * s, 1.35 * s, d * 0.66 * s], x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] }, capA: false, capB: false });
  }
  // 掛在艇側的輪胎狀護墊與纜繩。
  for (const x of [-1.6, 0.4]) tube(m, 'shade', Array.from({ length: 13 }, (_, i): V3 => [(x + Math.cos((i / 12) * TAU) * 0.26) * s, (1.12 + Math.sin((i / 12) * TAU) * 0.26) * s, (side(x) + 0.08) * s]), 0.09 * s, 6, { capA: false, capB: false });
}

// ── 住人的痕跡 ──────────────────────────────────────────

/** 吊床：兩個牆座之間的帆布、枕頭與毯子。原點 = 兩個掛點的中央，沿 x；z 朝外。 */
function buildHammock(m: RuinMesh, p: { length: number; sag: number }, c: RuinContext): void {
  const L = p.length / 2;
  const n = c.detail === 2 ? 9 : 5;
  const w = 4;
  const curve = (t: number): number => -p.sag * (1 - (2 * t - 1) ** 2);
  const grid = (z0: number, z1: number, lift: number, t0: number, t1: number): V3[][] => Array.from({ length: w + 1 }, (_, j) => Array.from({ length: n }, (_, i): V3 => {
    const t = lerp(t0, t1, i / (n - 1));
    const open = 0.32 + 0.68 * Math.sin(Math.PI * clamp(t, 0.04, 0.96));
    const v = lerp(z0, z1, j / w);
    return [lerp(-L * 0.82, L * 0.82, t), curve(t) - 0.14 * open + 0.22 * open * v * v + lift, 0.42 + v * 0.42 * open];
  }));
  sheet(m, 'cloth', grid(1, -1, 0, 0, 1));
  sheet(m, 'snow', grid(1.04, -0.5, 0.035, 0.36, 0.86));
  const pf = frame([-L * 0.5, curve(0.2) + 0.02, 0.42], 0, 0, -30);
  boxOf(m, 'snow', [-0.17, -0.06, -0.24], [0.17, 0.08, 0.24], { bevel: 0.055, frame: pf });
  for (const s of [-1, 1]) {
    for (const v of [-0.3, 0, 0.3]) tube(m, 'brass', [[s * L, 0, 0.3], [s * L * 0.81, curve(0.02) - 0.02, 0.42 + v * 0.6]], 0.012, 3);
    boxOf(m, 'steel', [s * L - 0.05, -0.1, 0], [s * L + 0.05, 0.1, 0.32], { bevel: 0.012, skip: ['-z'] });
  }
}

/** 曬衣繩：垂鏈的繩與上衣、毛巾、襪子。原點 = 兩個掛點的中央，沿 x。 */
function buildWashLine(m: RuinMesh, p: { length: number; count: number }, c: RuinContext): void {
  const { rng } = c;
  const L = p.length / 2;
  const line = catenary([-L, 0, 0], [L, 0, 0], p.length * 0.05, c.detail === 2 ? 14 : 8);
  tube(m, 'brass', line, 0.012, 3);
  const yAt = (x: number): number => -p.length * 0.05 * (1 - (x / L) ** 2);
  for (let i = 0; i < Math.round(p.count); i++) {
    const x = lerp(-L * 0.84, L * 0.84, p.count < 2 ? 0.5 : i / (p.count - 1)) + rng.range(-0.1, 0.1);
    const y = yAt(x);
    const slot = (['snow', 'cloth', 'snow', 'cloth', 'snow'] as const)[i % 5]!;
    const wave = (u: number, v: number): number => 0.05 * Math.sin(u * 5 + i) * v;
    const cut = (pts: readonly (readonly [number, number, number])[]): void => sheet(m, slot, pts.map(([v, a, b]) => Array.from({ length: 4 }, (_, k): V3 => { const u = lerp(a, b, k / 3); return [x + u, y - v, wave(u, v)]; })));
    const kind = i % 3;
    if (kind === 0) {
      cut([[0, -0.2, 0.2], [0.12, -0.26, 0.26], [0.45, -0.24, 0.24], [0.8, -0.27, 0.27]]);
      for (const s of [-1, 1]) sheet(m, slot, [[[x + s * 0.2, y, 0], [x + s * 0.44, y - 0.3, 0.02]], [[x + s * 0.25, y - 0.2, 0.01], [x + s * 0.36, y - 0.44, 0.03]]]);
    } else if (kind === 1) cut([[0, -0.32, 0.32], [0.35, -0.31, 0.31], [0.7, -0.32, 0.32], [1.02 + rng.range(0, 0.15), -0.31, 0.31]]);
    else for (const s of [-0.13, 0.13]) cut([[0, s - 0.06, s + 0.06], [0.22, s - 0.055, s + 0.055], [0.34, s - 0.055, s + 0.12]]);
    for (const s of [-0.17, 0.17]) plainBox(m, 'ice', [x + s - 0.012, y - 0.04, -0.02], [x + s + 0.012, y + 0.05, 0.02]);
  }
}

export type BulbStringParams = { length: number; sag: number; count: number; dy: number };

/** 燈串：垂鏈的電線與小燈泡。原點 = 起點，往 +x 走 length、往上 dy。 */
function buildBulbString(m: RuinMesh, p: BulbStringParams, c: RuinContext): void {
  const n = Math.max(2, Math.round(p.count));
  const line = catenary([0, 0, 0], [p.length, p.dy, 0], p.sag, c.detail === 2 ? n + 1 : Math.max(4, Math.round(n / 2)));
  tube(m, 'steel', line, 0.016, 3);
  const exact = catenary([0, 0, 0], [p.length, p.dy, 0], p.sag, n * 2);
  for (let i = 0; i < n; i++) {
    const o = exact[i * 2 + 1]!;
    const f: Frame = { ...IDENTITY, o: [o[0], o[1] - 0.05, o[2]] };
    if (c.detail > 0) lathe(m, 'brass', [[0.034, -0.06], [0.034, 0.06]], 5, { frame: f });
    lathe(m, 'molten', c.detail > 0 ? [[0.01, -0.24], [0.062, -0.19], [0.075, -0.13], [0.034, -0.05]] : [[0.01, -0.24], [0.075, -0.14], [0.034, -0.05]], c.detail === 2 ? 7 : c.detail === 1 ? 5 : 4, { frame: f, crease: 80 });
  }
}

/** 盆栽：陶盆（或鐵罐）與一叢葉子。原點 = 底面中心。 */
function buildPotPlant(m: RuinMesh, p: { size: number; leaves: number }, c: RuinContext): void {
  const { rng } = c;
  const r = p.size * 0.32;
  const h = p.size * 0.5;
  lathe(m, c.seed % 3 === 0 ? 'plate' : 'core', [[r * 0.68, 0], [r * 0.96, h * 0.84], [r * 1.12, h * 0.84], [r * 1.12, h], [r * 0.9, h], [r * 0.86, h * 0.9]], 10, { crease: 30, capB: false });
  lathe(m, 'shade', [[r * 0.88, h * 0.9], [0.01, h * 0.92]], 10, { capA: false, capB: false, solid: false });
  const n = Math.round(p.leaves * (c.detail === 2 ? 1 : 0.6));
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + rng.range(-0.3, 0.3);
    const out = p.size * rng.range(0.25, 0.62);
    const up = p.size * rng.range(0.45, 1.15);
    const w = p.size * rng.range(0.05, 0.09);
    const [cs, sn] = [Math.cos(a), Math.sin(a)];
    const q = (t: number, side: number): V3 => {
      const d = r * 0.3 + out * t * t;
      const ww = w * Math.sin(Math.PI * clamp(t * 0.9 + 0.1, 0, 1)) * side;
      return [cs * d - sn * ww, h * 0.9 + up * (t - 0.42 * t * t * t), sn * d + cs * ww];
    };
    sheet(m, i % 3 ? 'leaf' : 'leafLight', [0, 0.35, 0.7, 1].map((t) => [q(t, -1), q(t, 1)]));
  }
}

export type KidDrawingParams = { who: number; width: number };

/** 小孩畫的守序者：釘在牆上的紙與粗線條（0 持環者、1 沉眠者、2 鍛者、3 育者）。原點 = 紙中央的牆面。 */
function buildKidDrawing(m: RuinMesh, p: KidDrawingParams, c: RuinContext): void {
  const w = p.width / 2;
  const h = w * 1.3;
  const f = frame([0, 0, 0], 0, 0, ((c.seed % 7) - 3) * 1.6);
  plainBox(m, 'snow', [-w, -h, 0], [w, h, 0.012], f, ['-z']);
  for (const x of [-1, 1]) plainBox(m, 'brass', [x * w * 0.86 - 0.02, h * 0.9 - 0.02, 0.01], [x * w * 0.86 + 0.02, h * 0.9 + 0.02, 0.03], f, ['-z']);
  const k = w;
  const line = (slot: RuinSlot, a: readonly [number, number], b: readonly [number, number], t = 0.08): void => strokeBar(m, slot, f, [a[0] * k, a[1] * k], [b[0] * k, b[1] * k], t * k, 0.01, 0.02);
  const ring = (slot: RuinSlot, x: number, y: number, r: number, from = 0, to = 360, t = 0.08): void => arcBar(m, slot, shift(f, x * k, y * k, 0), r * k, t * k, 0.01, 0.02, from, to, 12, true);
  const D: RuinSlot = 'shade';
  ring(D, 0, 0.18, 0.2);
  // 地上一排小人：畫的是大家。
  for (let i = 0; i < 4; i++) { line('cloth', [-0.6 + i * 0.4, -1.02], [-0.6 + i * 0.4, -0.86], 0.05); ring('cloth', -0.6 + i * 0.4, -0.8, 0.05, 0, 360, 0.05); }
  const who = ((Math.round(p.who) % 4) + 4) % 4;
  if (who === 0) {
    line(D, [0, -0.02], [-0.34, -0.7]); line(D, [0, -0.02], [0.34, -0.7]); line(D, [-0.34, -0.7], [0.34, -0.7]);
    line(D, [-0.08, -0.12], [-0.44, 0.42]); line(D, [0.08, -0.12], [0.44, 0.42]);
    ring('brass', 0, 0.68, 0.44, 78, 400, 0.11);
  } else if (who === 1) {
    line(D, [0, -0.02], [0, -0.42]); line(D, [0, -0.42], [0.42, -0.42]); line(D, [0.42, -0.42], [0.42, -0.72]);
    line('leaf', [-0.24, 0.3], [-0.24, -0.72]); line('leaf', [-0.24, -0.5], [0.3, -0.5]);
    for (const [x, y] of [[0.3, 0.5], [0.5, 0.72], [0.72, 0.92]] as const) { line('leaf', [x - 0.07, y + 0.07], [x + 0.07, y + 0.07], 0.05); line('leaf', [x + 0.07, y + 0.07], [x - 0.07, y - 0.07], 0.05); line('leaf', [x - 0.07, y - 0.07], [x + 0.07, y - 0.07], 0.05); }
  } else if (who === 2) {
    line(D, [0, -0.02], [0, -0.5], 0.2); line(D, [0, -0.5], [-0.24, -0.72]); line(D, [0, -0.5], [0.24, -0.72]);
    line(D, [0, -0.1], [0.42, 0.3]); line(D, [0, -0.1], [-0.4, -0.3]);
    line('cloth', [0.42, 0.1], [0.42, 0.76]); line('cloth', [0.18, 0.82], [0.68, 0.82], 0.24);
    for (let i = 0; i < 5; i++) line('brass', [-0.62 + 0.06 * i, -0.52 + 0.16 * (i % 2)], [-0.56 + 0.06 * i, -0.4 + 0.16 * (i % 2)], 0.05);
  } else {
    line(D, [0, -0.02], [0, -0.7], 0.14); line(D, [0, -0.1], [-0.5, 0.06]); line(D, [0, -0.1], [0.5, 0.06]);
    for (const s of [-1, 1]) { line('ice', [s * 0.1, 0.36], [s * 0.34, 0.86]); line('ice', [s * 0.22, 0.6], [s * 0.5, 0.7]); for (const [x, y] of [[0.36, 0.94], [0.56, 0.74], [0.54, 0.14]] as const) ring('leaf', s * x, y, 0.1, 0, 360, 0.09); }
  }
}

// ── 紀念物（大廳的壁龕；HubDecor 依 Boss 紀錄顯示）──────

/**
 * 守門者的冠頂碎瓣（M7-15）：四片蓋瓣中的一片，和 Boss 身上的同一個形狀——四分之一圓的石板、兩道黃銅弧與星盤刻度；
 * 立在小座上，裂成兩塊，外緣缺了一角。
 */
function buildRelicRing(m: RuinMesh, _p: { size: number }, c: RuinContext): void {
  const n = c.detail === 2 ? 12 : 6;
  const R = 1.42;
  // 兩塊沿著裂縫錯開：左邊大塊、右邊小塊往下滑了一點。
  const big = frame([0.02, 0.3, 0], 10, 0, 0);
  const small = frame([0.07, 0.24, 0.03], 7, 0, -4);
  const piece = (f: Frame, a0: number, a1: number, k: number): void => {
    arcBar(m, 'stone', f, R - 0.6, 1.2, -0.075, 0.075, a0, a1, k, true);
    arcBar(m, 'brass', f, R - 0.12, 0.09, -0.095, 0.095, a0 + 2, a1 - 2, k, true);
    arcBar(m, 'brass', f, 0.78, 0.06, -0.095, 0.095, a0 + 2, a1 - 2, k, true);
    const o: Frame = { ...f, o: [0, 0, 0] };
    for (let d = Math.ceil((a0 + 3) / 6) * 6; d < a1 - 2; d += 6) {
      const long = d % 18 === 0 ? 0.3 : 0.16;
      plainBox(m, 'brass', [-0.014, 1.2 - long, -0.09], [0.014, 1.2, 0.09], { ...f, x: toFrame(o, Math.sin(d * RAD), -Math.cos(d * RAD), 0), y: toFrame(o, Math.cos(d * RAD), Math.sin(d * RAD), 0) });
    }
  };
  piece(big, 74, 133, n);
  piece(small, 50, 72, Math.ceil(n / 2));
  // 裂縫裡還有一點電。
  for (const r of [0.45, 0.95]) lathe(m, 'molten', [[0.008, -0.06], [0.035, 0], [0.008, 0.06]], 5, { frame: { ...big, o: at(big, Math.cos(72.6 * RAD) * r, Math.sin(72.6 * RAD) * r, 0) }, capA: false, capB: false });
  // 小座：兩支夾腳與底板。
  for (const s of [-1, 1]) boxOf(m, 'steel', [s * 0.24 - 0.05, 0, -0.17], [s * 0.24 + 0.05, 0.66, 0.17], { bevel: 0.015 });
  boxOf(m, 'steel', [-0.5, 0, -0.24], [0.5, 0.1, 0.24], { bevel: 0.02 });
  // 掉在座邊的碎角。
  boxOf(m, 'stone', [-0.16, -0.05, -0.12], [0.14, 0.07, 0.11], { bevel: 0.03, frame: frame([0.66, 0.06, 0.28], 30, 0, 8) });
}

/** 霜脈掉下來的一塊：閉著眼的半張面具，凍在冰晶冠的碎片中間（和 boss/visuals/frost/frostModel.ts 的臉同一張）。 */
function buildRelicHeart(m: RuinMesh, _p: { size: number }, c: RuinContext): void {
  const [cx, cy] = [-0.04, 1.02];
  // 面具：額、眼、鼻的一塊，右側與下緣是斷口。
  const edge: readonly V2[] = [[0.5, -0.5], [0.62, -0.12], [0.5, 0.16], [0.6, 0.46], [0.3, 0.6], [-0.42, 0.56], [-0.58, 0.3], [-0.56, -0.26], [-0.3, -0.46], [0.08, -0.38]];
  const ring = (k: number, z: number): V3[] => edge.map(([x, y]) => [cx + x * k, cy + y * k, z + 0.1 * (1 - (x * k) ** 2 * 1.6)]);
  loft(m, 'stone', [ring(0.86, -0.12), ring(1, -0.04), ring(1, 0.06), ring(0.93, 0.12)], { crease: 30 });
  closedEye(m, { ...IDENTITY, o: [cx - 0.12, cy + 0.06, 0.2] }, 0.62, 0.12, 'stone', c.detail === 2 ? 11 : 7);
  // 眉骨與鼻樑。
  tube(m, 'stone', [[cx - 0.5, cy + 0.24, 0.17], [cx - 0.14, cy + 0.36, 0.24], [cx + 0.24, cy + 0.27, 0.24], [cx + 0.34, cy - 0.1, 0.3], [cx + 0.38, cy - 0.32, 0.28]], (t) => 0.045 + 0.03 * t, c.detail === 2 ? 7 : 5, { crease: 70 });
  // 睫毛結的冰。
  for (let i = 0; i < 5; i++) {
    const x = cx - 0.34 + i * 0.11;
    lathe(m, 'ice', [[0.002, 0], [0.022, 0.12 + (i % 2) * 0.05]], 4, { frame: frame([x, cy - 0.17 - (i % 2) * 0.05, 0.3]), crease: 20 });
  }
  // 冰裡剩下的一點光，與從底座往上長、把面具捧住的尖晶。
  lathe(m, 'molten', [[0.03, 0.16], [0.16, 0.34], [0.05, 0.6]], 6, { frame: frame([cx + 0.1, 0, -0.06]), crease: 10 });
  const spikes: readonly (readonly [number, number, number, number])[] = [[-0.52, 0.02, 1.25, 12], [0.54, -0.04, 1.4, -13], [-0.3, -0.24, 1.75, 5], [0.28, -0.26, 1.95, -4], [-0.72, 0.1, 0.7, 24], [0.74, 0.08, 0.82, -22], [-0.24, 0.27, 0.5, 7], [0.22, 0.28, 0.54, -8], [0, -0.3, 2.05, 0]];
  for (const [x, z, h, roll] of spikes) lathe(m, 'ice', [[0.13, 0], [0.16, h * 0.55], [0.01, h]], 5, { frame: frame([x, 0, z], x * 40, 0, roll), capB: false, crease: 10 });
  lathe(m, 'ice', [[0.78, 0], [0.7, 0.14], [0.3, 0.26]], 9, { frame: { ...IDENTITY, z: [0, 0, 0.5] }, crease: 10 });
}

/** 斷錘頭與爐柵面具的殘片：鍛者的錘（一端方、一端漸尖，兩道銅箍、一塊字板）斷了柄，斜靠著機體臉上的那片爐柵（和 M7-16 的鑄核巨像同一套造型）。 */
function buildRelicHammer(m: RuinMesh, _p: { size: number }, c: RuinContext): void {
  const f = frame([-0.02, 0.62, 0.1], 14, 0, -9);
  // 八角的截面沿 x 排：左邊漸尖、右邊方頭。
  const sq = (x: number, r: number): V3[] => ([[1, 0.74], [0.74, 1], [-0.74, 1], [-1, 0.74], [-1, -0.74], [-0.74, -1], [0.74, -1], [1, -0.74]] as const).map(([y, z]) => at(f, x, y * r, z * r));
  loft(m, 'steel', ([[-0.94, 0.09], [-0.72, 0.23], [-0.36, 0.29], [-0.32, 0.35], [0.32, 0.35], [0.36, 0.3], [0.6, 0.36], [0.76, 0.36], [0.82, 0.3]] as const).map(([x, r]) => sq(x, r)), { crease: 28 });
  for (const x of [-0.58, 0.44]) loft(m, 'brass', [x, x + 0.1].map((q) => sq(q, x < 0 ? 0.3 : 0.37)), { crease: 30 });
  // 字板的位置：一塊銅砧。
  for (const [w, y0, y1] of [[0.4, 0.06, 0.16], [0.16, -0.08, 0.06], [0.3, -0.16, -0.08]] as const) plainBox(m, 'brass', [-w / 2, y0, 0.34], [w / 2, y1, 0.366], f, ['-z']);
  // 方頭面上的餘熱。
  for (const y of [-0.15, 0, 0.15]) m.group('molten', () => m.quad(at(f, 0.823, y - 0.018, 0.2), at(f, 0.823, y - 0.018, -0.2), at(f, 0.823, y + 0.018, -0.2), at(f, 0.823, y + 0.018, 0.2)), { solid: false });
  // 折斷的柄：往上，斷口參差。
  lathe(m, 'ice', [[0.09, 0.3], [0.085, 0.7], [0.08, 0.84]], 8, { frame: f });
  for (let i = 0; i < 3; i++) lathe(m, 'ice', [[0.036, 0], [0.004, 0.14 + 0.06 * (i % 3)]], 4, { frame: { ...f, o: at(f, Math.cos(i * 1.57) * 0.04, 0.82, Math.sin(i * 1.57) * 0.04) }, capB: false });
  lathe(m, 'brass', [[0.1, 0.4], [0.12, 0.45], [0.1, 0.53]], 8, { frame: f, capA: false, capB: false });
  // 後面立著的爐柵：外框、直條，右上角熔掉了一塊。
  const g = frame([-0.06, 0.24, -0.42], 0, -9, 4);
  boxOf(m, 'steel', [-0.72, 0, -0.05], [0.72, 0.13, 0.05], { bevel: 0.02, frame: g });
  boxOf(m, 'steel', [-0.72, 0.13, -0.05], [-0.6, 1.86, 0.05], { bevel: 0.02, frame: g });
  boxOf(m, 'steel', [0.6, 0.13, -0.05], [0.72, 1.1, 0.05], { bevel: 0.02, frame: g });
  boxOf(m, 'steel', [-0.72, 1.74, -0.05], [0.16, 1.86, 0.05], { bevel: 0.02, frame: g });
  for (const [x, h] of [[-0.4, 1.76], [-0.18, 1.76], [0.04, 1.64], [0.26, 1.4], [0.46, 1.16]] as const) boxOf(m, 'steel', [x - 0.035, 0.12, -0.03], [x + 0.035, h, 0.03], { bevel: 0, frame: g });
  plainBox(m, 'brass', [-0.6, 1.02, -0.04], [0.6, 1.1, 0.04], g);
  // 熔掉的角往下滴的一道。
  for (const [x, y, h] of [[0.26, 1.4, 0.2], [0.46, 1.16, 0.12]] as const) lathe(m, 'molten', [[0.015, 0], [0.045, h * 0.7], [0.035, h]], 5, { frame: { ...g, o: at(g, x, y - h + 0.03, 0.035) }, crease: 30 });
  for (let i = 0; i < 2; i++) rock(m, 'steel', [lerp(-0.62, 0.72, i), 0, 0.42 - 0.08 * i], [0.09, 0.05, 0.08], c.rng);
  for (const x of [-0.42, 0.46]) boxOf(m, 'stone', [x - 0.16, 0, -0.5], [x + 0.16, 0.24, 0.34], { bevel: 0.03 });
}

/** 樹心種子：裂開發芽的大種子，根抓著石台。 */
function buildRelicSeed(m: RuinMesh, _p: { size: number }, c: RuinContext): void {
  const n = c.detail === 2 ? 12 : 8;
  const o: V3 = [0, 0.3, 0];
  const f = frame(o, 0, 0, -8);
  // 亮的核與三片裂開的殼。
  lathe(m, 'molten', [[0.02, 0.1], [0.27, 0.34], [0.33, 0.6], [0.2, 0.92], [0.02, 1.16]], n, { frame: f, capA: false, capB: false });
  for (let k = 0; k < 4; k++) {
    const rows: V3[][] = [];
    for (let j = 0; j <= 6; j++) {
      const t = j / 6;
      const r = 0.52 * Math.sin(Math.PI * (0.06 + 0.86 * t)) ** 0.8 + (t > 0.6 ? (t - 0.6) * 0.34 : 0);
      rows.push(Array.from({ length: 4 }, (_, i): V3 => { const a = (k * 90 + 45 + (i - 1.5) * lerp(29, 17, t)) * RAD; return at(f, Math.sin(a) * r, 1.16 * t, Math.cos(a) * r); }));
    }
    sheet(m, 'ice', rows.reverse());
  }
  // 根與新葉。
  for (let i = 0; i < 6; i++) {
    const a = i * 60 * RAD + 0.3;
    tube(m, 'ice', [[Math.sin(a) * 0.1, 0.42, Math.cos(a) * 0.08], [Math.sin(a) * 0.36, 0.26, Math.cos(a) * 0.24], [Math.sin(a) * 0.62, 0.05, Math.cos(a) * 0.36], [Math.sin(a) * 0.86, 0.02, Math.cos(a) * 0.4]], (t) => 0.075 - 0.055 * t, 5);
  }
  tube(m, 'leaf', [at(f, 0, 1.05, 0), at(f, 0.03, 1.4, 0), at(f, -0.02, 1.62, 0.03)], 0.03, 5);
  for (const s of [-1, 1]) sheet(m, 'leaf', [[at(f, 0, 1.52, 0), at(f, 0, 1.56, 0)], [at(f, s * 0.2, 1.6, -0.1), at(f, s * 0.16, 1.8, 0.1)], [at(f, s * 0.42, 1.68, -0.08), at(f, s * 0.38, 1.84, 0.08)], [at(f, s * 0.6, 1.66, 0), at(f, s * 0.6, 1.68, 0)]]);
}

export type TerminalCaseParams = { height: number };

/** 終端的機殼：石座、包銅的箱身、往後仰的面板框。原點 = 底面中心，螢幕朝 +z（碰撞 0.7 × 1.25 × 0.45）。 */
function buildTerminalCase(m: RuinMesh, p: TerminalCaseParams): void {
  const H = p.height;
  boxOf(m, 'stone', [-0.4, 0, -0.27], [0.4, 0.16, 0.27], { bevel: 0.03 });
  boxOf(m, 'steel', [-0.3, 0.16, -0.2], [0.3, H - 0.5, 0.18], { bevel: 0.03 });
  boxOf(m, 'steel', [-0.35, H - 0.5, -0.22], [0.35, H, 0.2], { bevel: 0.04 });
  for (const s of [-1, 1]) boxOf(m, 'brass', [s * 0.325 - 0.03, H - 0.52, 0.12], [s * 0.325 + 0.03, H - 0.02, 0.255], { bevel: 0.012 });
  plainBox(m, 'shade', [-0.31, H - 0.5, 0.19], [0.31, H - 0.05, 0.222], IDENTITY, ['-z']);
  for (const y of [H - 0.5, H - 0.1]) boxOf(m, 'brass', [-0.3, y - 0.02, 0.12], [0.3, y + 0.03, 0.25], { bevel: 0.012 });
  for (const y of [0.24, 0.32, 0.4]) plainBox(m, 'shade', [-0.2, y, 0.17], [0.2, y + 0.035, 0.187], IDENTITY, ['-z']);
}

/** 貼牆與貼碰撞的構件背後看不到，不計入背面檢查。 */
export const STATION: readonly RuinDef[] = [
  defineRuin<TraceryParams>({ kind: 'windowTracery', label: '星圖窗櫺', group: 'arch', limit: cap(5200), defaults: { width: 68, height: 14.6 }, variants: [{ label: '觀景窗', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.2, -0.3, -0.12], max: [p.width / 2 + 0.2, p.height + 0.3, 0.45] }), build: buildTracery }),
  defineRuin<SegArchParams>({ kind: 'segArch', label: '弓形石拱', group: 'arch', limit: cap(520), defaults: { span: 9.4, rise: 0.75, crown: 0.16, depth: 0.7 }, variants: [{ label: '迴廊', params: {} }], bounds: (p) => ({ min: [-p.span / 2 - 0.05, -p.rise - p.crown - 0.12, -p.depth / 2 - 0.1], max: [p.span / 2 + 0.05, 0.02, p.depth / 2 + 0.1] }), build: buildSegArch }),
  defineRuin<RelicNicheParams>({ kind: 'relicNiche', label: '紀念物壁龕', group: 'wall', limit: cap(700), defaults: { width: 2.8, height: 4.4, sill: 0.9 }, variants: [{ label: '壁龕', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.55, -0.8, 0], max: [p.width / 2 + 0.55, p.height + 0.7, p.sill + 0.05] }), build: buildRelicNiche }),
  defineRuin<StarTableParams>({ kind: 'starTable', label: '星圖石盤', group: 'ground', limit: cap(3400), defaults: { radius: 2.4, height: 1.05 }, variants: [{ label: '任務終端', params: {} }], bounds: (p) => ({ min: [-p.radius - 1.6, -0.02, -p.radius - 1.7], max: [p.radius + 1.6, p.height + 0.1, p.radius + 0.3] }), build: buildStarTable }),
  defineRuin<GunRackParams>({ kind: 'gunRack', label: '武器貨架', group: 'repair', limit: cap(1900), defaults: { width: 3.4, height: 4.2, depth: 1.4, front: 1.6 }, variants: [{ label: '軍需官', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.1, 0, 0], max: [p.width / 2 + 0.1, p.height + 0.05, p.front + 0.1] }), build: buildGunRack }),
  defineRuin<StatueHeadParams>({ kind: 'statueHead', label: '修補中的神像頭', group: 'colossus', limit: cap(2600), defaults: { size: 2.9, depth: 1.8 }, variants: [{ label: '軍需官', params: {} }], bounds: (p) => ({ min: [-p.size * 0.66, -0.05, -p.size * 0.3], max: [p.size * 0.66, p.size * 1.45, p.size * 0.72] }), build: buildStatueHead }),
  defineRuin<StashNicheParams>({ kind: 'stashNiche', label: '置物神龕', group: 'wall', limit: cap(1100), defaults: { width: 2.2, height: 3.6, depth: 1.4 }, variants: [{ label: '倉庫', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.05, 0, 0], max: [p.width / 2 + 0.05, p.height + 0.05, p.depth + 0.14] }), build: buildStashNiche }),
  defineRuin<ToolWallParams>({ kind: 'toolWall', label: '掛牆工具與鍛爐', group: 'repair', limit: cap(2600), defaults: { width: 7.6, height: 3.7, foot: 1.3 }, variants: [{ label: '工坊', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.2, 0, 0], max: [p.width / 2 + 0.1, p.height + 0.15, 0.4] }), build: buildToolWall }),
  defineRuin<{ length: number }>({ kind: 'benchTop', label: '工作台與鐵砧', group: 'repair', limit: cap(1400), defaults: { length: 5.6 }, variants: [{ label: '工坊', params: {} }], bounds: (p) => ({ min: [-p.length / 2, 0, -0.6], max: [p.length / 2, 0.95, 0.75] }), build: buildBenchTop }),
  defineRuin<AwningParams>({ kind: 'awning', label: '帆布棚', group: 'repair', soft: true, sway: 0.02, limit: cap(2200), defaults: { width: 12.4, depth: 3.6, rise: 0.9, pole: 1.9, rope: 2 }, variants: [{ label: '軍需官', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.15, -Math.max(p.pole, 0.5), -p.depth - 0.2], max: [p.width / 2 + 0.15, p.rise + p.rope + 0.1, 0.12] }), build: buildAwning }),
  defineRuin<TimberCrateParams>({ kind: 'timberCrate', label: '木箱', group: 'repair', limit: cap(900), defaults: { width: 1.4, depth: 1.4, height: 1.4, lid: true }, variants: [{ label: '木箱', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.08, 0, -p.depth / 2 - 0.08], max: [p.width / 2 + 0.08, p.height + 0.02, p.depth / 2 + 0.08] }), build: buildTimberCrate }),
  defineRuin<SandbagParams>({ kind: 'sandbags', label: '沙袋', group: 'repair', limit: (p) => Math.ceil(p.length / 0.6) * Math.round(p.rows) * 90 + 90, defaults: { length: 5, rows: 3 }, variants: [{ label: '靶場', params: {} }], bounds: (p) => ({ min: [-p.length / 2 - 0.05, -0.02, -0.03], max: [p.length / 2 + 0.05, p.rows * 0.23 + 0.12, 0.42] }), build: buildSandbags }),
  defineRuin<{ width: number; height: number }>({ kind: 'targetBoards', label: '木靶板', group: 'repair', limit: cap(2600), defaults: { width: 9, height: 2.6 }, variants: [{ label: '靶場', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.1, 0, 0], max: [p.width / 2 + 0.1, p.height + 0.02, 0.2] }), build: buildTargetBoards }),
  defineRuin<GrilleParams>({ kind: 'grille', label: '月台格柵', group: 'lattice', limit: cap(520), defaults: { width: 7, height: 6 }, variants: [{ label: '抵達區', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.05, 0, -0.08], max: [p.width / 2 + 0.05, p.height, 0.22] }), build: buildGrille }),
  defineRuin<{ width: number; length: number }>({ kind: 'dock', label: '斷裂的月台', group: 'ground', limit: cap(2200), defaults: { width: 13, length: 9 }, variants: [{ label: '抵達區', params: {} }], bounds: (p) => ({ min: [-p.width / 2 - 0.4, -1.5, 0], max: [p.width / 2 + 0.4, 0.75, p.length + 1.3] }), build: buildDock }),
  defineRuin<{ length: number }>({ kind: 'skiff', label: '抓鉤艇', group: 'repair', limit: cap(2700), defaults: { length: 7 }, variants: [{ label: '抵達區', params: {} }], bounds: (p) => ({ min: [-p.length * 0.52, 0, -p.length * 0.3], max: [p.length * 0.56, p.length * 0.42, p.length * 0.3] }), build: buildSkiff }),
  defineRuin<{ length: number; sag: number }>({ kind: 'hammock', label: '吊床', group: 'repair', soft: true, limit: cap(500), defaults: { length: 3, sag: 0.62 }, variants: [{ label: '迴廊', params: {} }], bounds: (p) => ({ min: [-p.length / 2 - 0.1, -p.sag - 0.35, 0], max: [p.length / 2 + 0.1, 0.35, 0.95] }), build: buildHammock }),
  defineRuin<{ length: number; count: number }>({ kind: 'washLine', label: '曬衣繩', group: 'repair', soft: true, sway: 0.05, limit: (p) => 200 + Math.round(p.count) * 80, defaults: { length: 6, count: 6 }, variants: [{ label: '迴廊', params: {} }], bounds: (p) => ({ min: [-p.length / 2 - 0.1, -p.length * 0.05 - 1.35, -0.2], max: [p.length / 2 + 0.1, 0.15, 0.2] }), build: buildWashLine }),
  defineRuin<BulbStringParams>({ kind: 'bulbString', label: '燈串', group: 'repair', soft: true, limit: (p) => 200 + Math.round(p.count) * 80, defaults: { length: 10, sag: 0.8, count: 12, dy: 0 }, variants: [{ label: '大廳', params: {} }], bounds: (p) => ({ min: [-0.15, Math.min(0, p.dy) - p.sag - 0.4, -0.15], max: [p.length + 0.15, Math.max(0, p.dy) + 0.1, 0.15] }), build: buildBulbString }),
  defineRuin<{ size: number; leaves: number }>({ kind: 'potPlant', label: '盆栽', group: 'nature', soft: true, limit: cap(420), defaults: { size: 0.8, leaves: 14 }, variants: [{ label: '迴廊', params: {} }], bounds: (p) => ({ min: [-p.size * 0.8, 0, -p.size * 0.8], max: [p.size * 0.8, p.size * 1.35, p.size * 0.8] }), build: buildPotPlant }),
  defineRuin<KidDrawingParams>({ kind: 'kidDrawing', label: '小孩的畫', group: 'wall', limit: cap(1400), defaults: { who: 0, width: 0.9 }, variants: [{ label: '持環者', params: {} }, { label: '沉眠者', params: { who: 1 } }, { label: '鍛者', params: { who: 2 } }, { label: '育者', params: { who: 3 } }], bounds: (p) => ({ min: [-p.width * 0.65, -p.width * 0.78, 0], max: [p.width * 0.65, p.width * 0.78, 0.06] }), build: buildKidDrawing }),
  defineRuin<{ size: number }>({ kind: 'relicRing', label: '紀念物・守門者的冠頂碎瓣', group: 'repair', limit: cap(1100), defaults: { size: 1 }, variants: [{ label: '壁龕', params: {} }], bounds: () => ({ min: [-1.05, 0, -0.75], max: [1.05, 2.05, 0.75] }), build: buildRelicRing }),
  defineRuin<{ size: number }>({ kind: 'relicHeart', label: '紀念物・閉眼的面具', group: 'repair', limit: cap(700), defaults: { size: 1 }, variants: [{ label: '壁龕', params: {} }], bounds: () => ({ min: [-1.1, 0, -0.75], max: [1.1, 2.1, 0.75] }), build: buildRelicHeart }),
  defineRuin<{ size: number }>({ kind: 'relicHammer', label: '紀念物・斷錘與爐柵', group: 'repair', limit: cap(800), defaults: { size: 1 }, variants: [{ label: '壁龕', params: {} }], bounds: () => ({ min: [-1.05, 0, -0.75], max: [1.05, 2.2, 0.75] }), build: buildRelicHammer }),
  defineRuin<{ size: number }>({ kind: 'relicSeed', label: '紀念物・樹心種子', group: 'repair', limit: cap(900), defaults: { size: 1 }, variants: [{ label: '壁龕', params: {} }], bounds: () => ({ min: [-1.1, 0, -0.75], max: [1.1, 2.3, 0.75] }), build: buildRelicSeed }),
  defineRuin<TerminalCaseParams>({ kind: 'terminalCase', label: '終端', group: 'repair', limit: cap(620), defaults: { height: 1.25 }, variants: [{ label: '終端', params: {} }], bounds: (p) => ({ min: [-0.45, 0, -0.3], max: [0.45, p.height + 0.05, 0.3] }), build: buildTerminalCase }),
];

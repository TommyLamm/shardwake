// 葉片圖集（M7-12 聖林）：4 × 4 格，程序畫出葉叢、草、蕨、花、垂藤與貼地的苔葉。純函式，可在 Worker 生成、可無頭測試。
// - 不透明材質的「粗糙度」通道在這張圖改放覆蓋率（葉片著色器用它決定丟掉哪些像素，見 SurfaceShader 的 SW_LEAF）；發光通道只有菌類用到。
// - 格子裡沒有葉子的地方填同一格的平均色：縮小的 mipmap 不會在葉緣混進黑邊。每格四周留 4% 空白，縮小時不會滲進隔壁格。
// - 顏色分工：葉子是偏灰偏黃的苔綠（和腐蝕的黃綠 #9be21e 分得開），花是紫與白，花粉是少量的金。
import { hash2, type LayerWriter } from '@/world/patterns';

export interface FoliagePattern {
  kind: 'foliage';
  /** 一張代表幾公尺（葉片用自己的貼圖座標，這裡只用來符合共同格式）。 */
  tile: number;
  seed: number;
  /** true = 整張鋪滿、可無縫重複的葉面（樹冠的實心核心、苔堆）；粗糙度通道照常。 */
  mat?: boolean;
  /** true = 落下的水：覆蓋率通道是粗細不一的直向水絲，紅色是水珠，綠色是大片的疏密（著色器自己組合，見 SurfaceShader 的水）。 */
  water?: boolean;
  /** 貼圖實際的亮度（平均、95 百分位與平均的差）：只給受光亮度的估算用，不影響圖案。 */
  base: number;
  variation: number;
}

/** 圖集每邊幾格。 */
export const LEAF_GRID = 4;

/** 每一格畫什麼（名字 → 格子編號，由左下往右、再往上）。 */
export const LEAF_CELLS = {
  /** 葉叢（樹冠、灌木；繞著格子中心）。 */
  broad: 0, fine: 1, blossom: 2, gold: 3,
  /** 直立（根部在格子下緣中央）。 */
  grass: 4, fern: 5, violet: 6, white: 7,
  /** 垂掛（掛點在格子上緣中央）。 */
  vine: 8, moss: 9, wisteria: 10, tendril: 11,
  /** 平貼（繞著格子中心）；fungus 是直立的菌叢。 */
  ivy: 12, patch: 13, litter: 14, fungus: 15,
} as const;
export type LeafCell = keyof typeof LEAF_CELLS;

type Rgb = readonly [number, number, number];
const rgb = (hex: number): Rgb => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

const GREEN = [0x84935a, 0x96a368, 0xa6b078, 0x74834f, 0xb4b886].map(rgb);
const PALE = [0x9aa870, 0xaeb884, 0x8c9a62].map(rgb);
const VIOLET = [0xa88cc4, 0xc0a8d6, 0x8e74b0, 0xd6c6e2].map(rgb);
const WHITE = [0xe2dfce, 0xd2d2c0, 0xeee8d4].map(rgb);
const GOLD = [0xc8a452, 0xd8b868, 0xb08c44].map(rgb);
const DRY = [0x9a8558, 0x86744c, 0xa89a6c, 0x7c8450].map(rgb);
const BARK: Rgb = rgb(0x6f604a);

class Cell {
  readonly color: Float32Array;
  readonly cover: Float32Array;
  readonly glow: Float32Array;
  readonly high: Float32Array;
  private readonly sum: [number, number, number, number] = [0, 0, 0, 0];
  private n = 0;

  constructor(readonly px: number, private readonly seed: number, private readonly wrap = false) {
    this.color = new Float32Array(px * px * 3);
    this.cover = new Float32Array(px * px);
    this.glow = new Float32Array(px * px);
    this.high = new Float32Array(px * px);
  }

  /** 0–1 的亂數（順序固定）。 */
  r(): number {
    return hash2(this.n++, 17, this.seed);
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.r();
  }
  pick(list: readonly Rgb[]): Rgb {
    return list[Math.min(list.length - 1, Math.floor(this.r() * list.length))]!;
  }

  private put(i: number, a: number, c: Rgb, shade: number, h: number, glow: number): void {
    if (a <= 0) return;
    for (let k = 0; k < 3; k++) this.color[i * 3 + k] = this.color[i * 3 + k]! * (1 - a) + c[k]! * shade * a;
    this.cover[i] = Math.max(this.cover[i]!, a);
    this.glow[i] = this.glow[i]! * (1 - a) + glow * a;
    this.high[i] = this.high[i]! * (1 - a) + h * a;
    this.sum[0] += c[0] * shade * a;
    this.sum[1] += c[1] * shade * a;
    this.sum[2] += c[2] * shade * a;
    this.sum[3] += a;
  }

  /** 一片葉（根部 x, y；角度 a：0 = 往右；長 L、寬 W）。shape 越大越尖；座標 0–1，y 往上。 */
  leaf(x: number, y: number, a: number, L: number, W: number, c: Rgb, shade = 1, shape = 1, glow = 0): void {
    const n = this.px;
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    const pad = W + 1.5 / n;
    const x1 = x + ca * L;
    const y1 = y + sa * L;
    const at = (v: number): number => (this.wrap ? Math.floor(v * n) : Math.min(n - 1, Math.max(0, Math.floor(v * n))));
    for (let j = at(Math.min(y, y1) - pad); j <= at(Math.max(y, y1) + pad); j++) for (let i = at(Math.min(x, x1) - pad); i <= at(Math.max(x, x1) + pad); i++) {
      const [dx, dy] = [(i + 0.5) / n - x, (j + 0.5) / n - y];
      const t = (dx * ca + dy * sa) / L;
      if (t < 0 || t > 1) continue;
      const v = -dx * sa + dy * ca;
      // 葉形：基部收圓、最寬在 0.35、往尖端收。
      const half = W * 0.5 * Math.min(1, Math.sqrt(t * 5)) * Math.min(1, ((1 - t) * 1.55) ** (0.55 + 0.35 * shape));
      const d = (half - Math.abs(v)) * n;
      const cover = Math.min(1, Math.max(0, d + 0.5));
      if (cover <= 0) continue;
      // 中肋亮一線、左右兩半一明一暗。
      const rib = Math.max(0, 1 - Math.abs(v) * n * 0.7) * (L * n > 14 ? 0.12 : 0);
      this.put((((j % n) + n) % n) * n + (((i % n) + n) % n), cover, c, shade * (0.9 + (v > 0 ? 0.1 : -0.04) + rib + 0.12 * t), 0.4 + 0.6 * (1 - Math.abs(v) / Math.max(half, 1e-4)), glow);
    }
  }

  /** 一段枝或莖。 */
  stem(x0: number, y0: number, x1: number, y1: number, w: number, c: Rgb = BARK): void {
    const n = this.px;
    const L = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(L * n));
    const r = Math.max(w * n * 0.5, 0.6);
    for (let s = 0; s <= steps; s++) {
      const [cx, cy] = [(x0 + ((x1 - x0) * s) / steps) * n, (y0 + ((y1 - y0) * s) / steps) * n];
      for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(n - 1, cy + r); j++) for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(n - 1, cx + r); i++) {
        if (Math.hypot(i + 0.5 - cx, j + 0.5 - cy) <= r) this.put(j * n + i, 1, c, 0.92 + 0.1 * ((s * 7) % 3), 0.5, 0);
      }
    }
  }

  /** 一朵五瓣的花。 */
  flower(x: number, y: number, r: number, c: Rgb, petals = 5): void {
    const a0 = this.range(0, 6.28);
    for (let i = 0; i < petals; i++) this.leaf(x, y, a0 + (i / petals) * Math.PI * 2, r, r * 0.86, c, 0.92 + 0.12 * (i % 2), 0.2);
    for (let i = 0; i < 4; i++) this.leaf(x, y, i * 1.57 + a0, r * 0.26, r * 0.3, GOLD[1]!, 1, 0.1);
  }

  get mean(): Rgb {
    const n = this.sum[3] || 1;
    return [this.sum[0] / n, this.sum[1] / n, this.sum[2] / n];
  }
}

/** 葉叢：幾根小枝從中心往外，枝上兩側長葉；邊緣參差，中央密。 */
function spray(c: Cell, leaves: readonly Rgb[], count: number, L: number, W: number, accent: readonly Rgb[] | null, accents: number): void {
  const twigs = 9;
  const ends: (readonly [number, number])[] = [];
  for (let i = 0; i < twigs; i++) {
    const a = (i / twigs) * Math.PI * 2 + c.range(-0.25, 0.25);
    const r = c.range(0.26, 0.4);
    ends.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]);
    c.stem(0.5, 0.5, ends[i]![0], ends[i]![1], 0.012);
  }
  for (let k = 0; k < count; k++) {
    const t = k / count;
    // 由裡往外畫：外圈的葉子疊在上面、比較亮。
    const e = ends[k % twigs]!;
    const u = Math.sqrt(c.range(0.02, 1)) * (0.55 + 0.45 * t);
    const x = 0.5 + (e[0] - 0.5) * u + c.range(-0.05, 0.05);
    const y = 0.5 + (e[1] - 0.5) * u + c.range(-0.05, 0.05);
    const a = Math.atan2(e[1] - 0.5, e[0] - 0.5) + c.range(-1.25, 1.25);
    c.leaf(x, y, a, Math.min(L * c.range(0.75, 1.15), 0.46 - Math.hypot(x - 0.5, y - 0.5) * 0.72), W * c.range(0.8, 1.15), c.pick(leaves), 0.66 + 0.4 * t);
  }
  if (accent) for (let i = 0; i < accents; i++) {
    const a = c.range(0, 6.28);
    const r = Math.sqrt(c.r()) * 0.36;
    c.flower(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r, c.range(0.045, 0.07), c.pick(accent));
  }
}

/** 直立的一叢：從下緣中央往上散開的長葉。 */
function blades(c: Cell, count: number, top: number, w: number, colors: readonly Rgb[], fan = 0.8): void {
  for (let i = 0; i < count; i++) {
    const s = c.range(-1, 1);
    const x = 0.5 + s * 0.2;
    const lean = s * fan * 0.55 + c.range(-0.12, 0.12);
    const h = top * c.range(0.55, 1) * (1 - 0.25 * Math.abs(s));
    // 兩段：下半直、上半往外彎。
    const mx = x + Math.sin(lean) * h * 0.55;
    const my = Math.cos(lean) * h * 0.55;
    const col = c.pick(colors);
    const shade = 0.72 + 0.34 * (i / count);
    c.stem(x, 0, mx, my, w * 0.8, [col[0] * shade * 0.86, col[1] * shade * 0.86, col[2] * shade * 0.86]);
    c.leaf(mx, my, Math.PI / 2 - lean * 1.7, h * 0.48, w, col, shade, 1.4);
  }
}

function draw(c: Cell, id: number): void {
  switch (id) {
    case LEAF_CELLS.broad:
      return spray(c, GREEN, 74, 0.15, 0.085, null, 0);
    case LEAF_CELLS.fine:
      return spray(c, PALE, 150, 0.1, 0.046, null, 0);
    case LEAF_CELLS.blossom:
      return spray(c, GREEN, 46, 0.13, 0.07, [...VIOLET, ...WHITE], 26);
    case LEAF_CELLS.gold:
      return spray(c, [...PALE, GOLD[0]!, GOLD[2]!], 96, 0.12, 0.06, null, 0);
    case LEAF_CELLS.grass:
      return blades(c, 34, 0.9, 0.034, [...GREEN, ...PALE]);
    case LEAF_CELLS.fern: {
      for (let f = 0; f < 7; f++) {
        const s = f / 3 - 1;
        const h = c.range(0.74, 0.92) * (1 - 0.3 * Math.abs(s));
        const col = c.pick(GREEN);
        const n = 15;
        let [px, py] = [0.5 + s * 0.05, 0];
        for (let k = 1; k <= n; k++) {
          const t = k / n;
          const x = 0.5 + s * (0.05 + 0.4 * t ** 1.35);
          const y = h * (1.18 * t - 0.42 * Math.abs(s) * t * t);
          c.stem(px, py, x, y, 0.011, [col[0] * 0.7, col[1] * 0.72, col[2] * 0.7]);
          const a = Math.atan2(y - py, x - px);
          const L = 0.13 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.86)) + 0.018;
          for (const side of [-1, 1]) c.leaf(x, y, a + side * 1.05, L, 0.036, col, 0.74 + 0.36 * t, 1);
          [px, py] = [x, y];
        }
      }
      return;
    }
    case LEAF_CELLS.violet:
    case LEAF_CELLS.white: {
      blades(c, 20, 0.5, 0.04, GREEN, 1);
      const set = id === LEAF_CELLS.violet ? VIOLET : WHITE;
      for (let i = 0; i < 9; i++) {
        const x = 0.5 + (i / 8 - 0.5) * 0.66 + c.range(-0.03, 0.03);
        const y = c.range(0.55, 0.86);
        c.stem(0.5 + (x - 0.5) * 0.45, 0, x, y, 0.013, GREEN[3]!);
        c.flower(x, y, c.range(0.06, 0.085), c.pick(set), id === LEAF_CELLS.violet ? 6 : 5);
      }
      return;
    }
    case LEAF_CELLS.vine:
    case LEAF_CELLS.moss:
    case LEAF_CELLS.wisteria:
    case LEAF_CELLS.tendril: {
      const strands = id === LEAF_CELLS.moss ? 9 : id === LEAF_CELLS.tendril ? 3 : 5;
      for (let s = 0; s < strands; s++) {
        const x0 = 0.5 + ((s + 0.5) / strands - 0.5) * 0.7;
        const len = c.range(0.55, 0.94);
        const ph = c.range(0, 6.28);
        const n = id === LEAF_CELLS.moss ? 26 : id === LEAF_CELLS.wisteria ? 30 : 17;
        let [px, py] = [x0, 1];
        for (let k = 1; k <= n; k++) {
          const t = k / n;
          const x = x0 + 0.03 * Math.sin(t * 6 + ph) * t;
          const y = 1 - len * t;
          c.stem(px, py, x, y, id === LEAF_CELLS.moss ? 0.008 : 0.011, id === LEAF_CELLS.moss ? DRY[3]! : BARK);
          if (id === LEAF_CELLS.wisteria && t > 0.32) {
            const w = 0.066 * Math.sin(Math.PI * Math.min(1, (t - 0.32) / 0.68 + 0.14)) + 0.012;
            for (let q = 0; q < 3; q++) c.leaf(x, y, c.range(0, 6.28), w, w * 0.8, c.pick(VIOLET), 0.86 + 0.2 * c.r(), 0.2);
          } else for (const side of [-1, 1]) {
            if (id === LEAF_CELLS.tendril && c.r() < 0.35) continue;
            const L = id === LEAF_CELLS.moss ? 0.042 : c.range(0.07, 0.1);
            c.leaf(x, y, -Math.PI / 2 + side * c.range(0.5, 1.1), L, L * (id === LEAF_CELLS.moss ? 0.4 : 0.62), c.pick(id === LEAF_CELLS.moss ? PALE : GREEN), 0.72 + 0.34 * c.r(), 0.8);
          }
          if (id === LEAF_CELLS.tendril && k % 6 === 0) c.flower(x, y, 0.05, c.pick(WHITE));
          [px, py] = [x, y];
        }
      }
      return;
    }
    case LEAF_CELLS.ivy:
    case LEAF_CELLS.patch:
    case LEAF_CELLS.litter: {
      const n = id === LEAF_CELLS.patch ? 240 : id === LEAF_CELLS.ivy ? 90 : 44;
      for (let i = 0; i < n; i++) {
        const a = c.range(0, 6.28);
        const r = Math.sqrt(c.r()) * (id === LEAF_CELLS.litter ? 0.42 : 0.37) * (0.8 + 0.2 * Math.sin(a * 3 + 1));
        const L = id === LEAF_CELLS.patch ? c.range(0.035, 0.06) : id === LEAF_CELLS.ivy ? c.range(0.08, 0.12) : c.range(0.06, 0.1);
        const down = id === LEAF_CELLS.ivy ? -Math.PI / 2 + c.range(-0.9, 0.9) : c.range(0, 6.28);
        c.leaf(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r + (id === LEAF_CELLS.ivy ? L * 0.5 : 0), down, L, L * (id === LEAF_CELLS.litter ? 0.5 : 0.78), c.pick(id === LEAF_CELLS.litter ? DRY : GREEN), 0.7 + 0.36 * (i / n), 0.6);
      }
      return;
    }
    default: {
      // 菌叢：細柄上的圓傘，傘緣微亮。
      for (let i = 0; i < 8; i++) {
        const x = 0.5 + (i / 7 - 0.5) * 0.7;
        const y = c.range(0.32, 0.8) * (1 - 0.6 * Math.abs(x - 0.5));
        const r = c.range(0.07, 0.12);
        c.stem(0.5 + (x - 0.5) * 0.7, 0, x, y, 0.022, WHITE[1]!);
        for (let k = -4; k <= 4; k++) c.leaf(x + (k / 4) * r * 0.75, y - 0.012, Math.PI / 2 - k * 0.2, r * (0.72 - 0.05 * Math.abs(k)), r * 0.5, VIOLET[3]!, 0.94, 0.1, 0.45);
        c.stem(x - r, y, x + r, y, 0.014, WHITE[2]!);
      }
    }
  }
}

/** 水絲（可無縫重複；直向 = v）：每一絲左右晃、忽粗忽細，斷斷續續。 */
function* waterPixels(p: FoliagePattern, out: LayerWriter): Generator<void, void> {
  const n = out.size;
  const strand = new Float32Array(n * n);
  const drops = new Float32Array(n * n);
  const broad = new Float32Array(n * n);
  const r = (i: number, k: number): number => hash2(i, k, p.seed);
  const wave = (t: number, i: number, k: number): number => Math.sin((t * (1 + (k % 3)) + r(i, k)) * Math.PI * 2);
  for (let i = 0; i < 96; i++) {
    // 少數粗的、多數細的。
    const w = (0.004 + 0.03 * r(i, 1) ** 3) * n;
    const top = 0.45 + 0.55 * r(i, 2);
    for (let y = 0; y < n; y++) {
      const t = y / n;
      const x = (r(i, 3) + 0.012 * wave(t, i, 4) + 0.006 * wave(t, i, 5)) * n;
      const a = top * Math.min(1, Math.max(0, 0.62 + 0.42 * wave(t, i, 6) + 0.3 * wave(t, i, 8)));
      const ww = w * (0.8 + 0.35 * wave(t, i, 7));
      for (let q = Math.floor(x - ww * 2.2); q <= x + ww * 2.2; q++) {
        const o = y * n + (((q % n) + n) % n);
        strand[o] = Math.max(strand[o]!, a * Math.exp(-(((q - x) / ww) ** 2)));
      }
    }
    if ((i & 31) === 31) yield;
  }
  for (let i = 0; i < 900; i++) {
    const [cx, cy] = [r(i, 11) * n, r(i, 12) * n];
    const w = (0.003 + 0.009 * r(i, 13) ** 2) * n;
    const h = w * (1 + 2.4 * r(i, 14));
    const a = 0.5 + 0.5 * r(i, 15);
    for (let y = Math.floor(cy - h * 1.6); y <= cy + h * 1.6; y++) for (let x = Math.floor(cx - w * 1.6); x <= cx + w * 1.6; x++) {
      const o = (((y % n) + n) % n) * n + (((x % n) + n) % n);
      drops[o] = Math.max(drops[o]!, a * Math.exp(-(((x - cx) / w) ** 2) - ((y - cy) / h) ** 2));
    }
  }
  yield;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const [u, v] = [(x / n) * Math.PI * 2, (y / n) * Math.PI * 2];
    broad[y * n + x] = 0.5 + 0.17 * Math.sin(u * 2 + Math.sin(v) * 1.1) + 0.14 * Math.sin(u * 3 - v + 1.7) + 0.11 * Math.sin(u * 5 + v * 2 + Math.sin(u) * 1.4) + 0.08 * Math.sin(v * 3 - u + 0.6);
  }
  for (let i = 0; i < n * n; i++) {
    out.height[i] = strand[i]! * 0.02;
    out.write(i, drops[i]!, broad[i]!, 0.5, strand[i]!, 0, 0);
  }
}

/** 一格的像素（測試用：驗證每一格都畫了東西、四周有留白）。 */
export function* foliagePixels(p: FoliagePattern, out: LayerWriter): Generator<void, void> {
  if (p.water) return yield* waterPixels(p, out);
  if (p.mat) {
    // 由下往上疊三層：底層暗、上層亮，縫隙看得到陰影。
    const c = new Cell(out.size, p.seed, true);
    const n = 1500;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const L = c.range(0.055, 0.085);
      c.leaf(c.r(), c.r(), -Math.PI / 2 + c.range(-1.3, 1.3), L, L * 0.62, c.pick(t > 0.7 ? [...GREEN, ...PALE] : GREEN), 0.5 + 0.58 * t, 0.7);
      if ((i & 127) === 127) yield;
    }
    for (let i = 0; i < c.cover.length; i++) {
      const a = c.cover[i]!;
      out.height[i] = c.high[i]! * 0.9 * a;
      out.write(i, c.color[i * 3]! + 0.2 * (1 - a), c.color[i * 3 + 1]! + 0.23 * (1 - a), c.color[i * 3 + 2]! + 0.14 * (1 - a), 0.95, 0, 0);
    }
    return;
  }
  const px = Math.floor(out.size / LEAF_GRID);
  for (let id = 0; id < LEAF_GRID * LEAF_GRID; id++) {
    const c = new Cell(px, p.seed * 101 + id);
    draw(c, id);
    const mean = c.mean;
    const x0 = (id % LEAF_GRID) * px;
    const y0 = Math.floor(id / LEAF_GRID) * px;
    const upright = id >= 4 && id < 8;
    const hung = id >= 8 && id < 12;
    for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
      const i = y * px + x;
      const a = c.cover[i]!;
      // 四周留白（直立的不切下緣、垂掛的不切上緣）。
      const m = px * 0.03;
      const cut = Math.min(1, Math.max(0, Math.min(x, px - 1 - x, upright || id === LEAF_CELLS.fungus ? 1e9 : y, hung ? 1e9 : px - 1 - y) / m));
      const o = (y0 + y) * out.size + x0 + x;
      out.height[o] = c.high[i]! * 0.02;
      out.write(o, c.color[i * 3]! + mean[0] * (1 - a), c.color[i * 3 + 1]! + mean[1] * (1 - a), c.color[i * 3 + 2]! + mean[2] * (1 - a), a * cut, 0, c.glow[i]!);
    }
    yield;
  }
}

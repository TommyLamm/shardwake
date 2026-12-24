// 特效序列圖與噪聲圖集（M7-06，純函式）：在 textureWorker 生成，不匯入 three，結果固定（同樣的參數逐位元相同）。
//
// 每張序列圖是 8 × 8 = 64 格。做法不是畫圓形漸層，而是每一格真的算一小塊三維的密度（Worley 雲團或扭曲的絲狀噪聲），
// 再沿右、上兩個方向累加遮擋，所以煙有受光面與暗面、火看得到煙縫裡的亮光、霧看得到一絲一絲的形狀。
//   通道：R = 光從右邊來時的亮度、G = 光從上面來時的亮度（左與下用 1 − 值近似，六向打光的簡化版）、B = 熱度（只有火）、A = 不透明度
//   第一列 = 紋理的 v = 0（最下面，和 DataTexture 一致，不需要 flipY）；每格四周留白，縮小時不會滲到隔壁。
//   blast 爆炸火球（播放一次）：全亮 → 煙縫透光 → 煙散開     smoke 煙與塵（播放一次）：雲團翻開、變薄、碎成幾縷
//   flame 火焰（循環）：往上捲的火舌，尖端會斷開           mist 霧（循環）：貼地的扁平霧，一絲一絲地流動
// 一張圖可以分幾次生成（from、count），每次只佔用一個 Worker 幾百毫秒。

export const SHEET_IDS = ['blast', 'flame', 'smoke', 'mist'] as const;
export type SheetId = (typeof SHEET_IDS)[number];

/** 每邊幾格、共幾格。 */
export const SHEET_CELLS = 8;
export const SHEET_FRAMES = SHEET_CELLS * SHEET_CELLS;
/** 循環播放的序列圖（最後一格接得回第一格）。 */
export const SHEET_LOOPS: Readonly<Record<SheetId, boolean>> = { blast: false, flame: true, smoke: false, mist: true };

export interface SheetJob {
  /** 'noise' = 整張噪聲圖集（noiseAtlas；其他欄位不用）。 */
  sheet: SheetId | 'noise';
  /** 圖集邊長（像素，8 的倍數）。 */
  size: number;
  /** 這次生成的格子。 */
  from: number;
  count: number;
}

// ── 可拼接的三維噪聲（64³，邊界相接）────────────────────

const N = 64;
const MASK = N - 1;

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1) ^ Math.imul(seed + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** 反轉的 Worley（1 = 細胞中心）：一團一團的雲。cells = 每邊幾個細胞。 */
function worley(out: Float32Array, cells: number, weight: number, seed: number): void {
  const step = N / cells;
  const px = new Float32Array(cells ** 3 * 3);
  for (let i = 0; i < cells ** 3; i++) for (let k = 0; k < 3; k++) px[i * 3 + k] = hash3(i, k, 7, seed);
  for (let z = 0, o = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++, o++) {
        const fx = x / step, fy = y / step, fz = z / step;
        const cx = Math.floor(fx), cy = Math.floor(fy), cz = Math.floor(fz);
        let best = 9;
        for (let k = -1; k <= 1; k++)
          for (let j = -1; j <= 1; j++)
            for (let i = -1; i <= 1; i++) {
              const c = (((cz + k + cells) % cells) * cells + ((cy + j + cells) % cells)) * cells + ((cx + i + cells) % cells);
              const dx = cx + i + px[c * 3]! - fx;
              const dy = cy + j + px[c * 3 + 1]! - fy;
              const dz = cz + k + px[c * 3 + 2]! - fz;
              const d = dx * dx + dy * dy + dz * dz;
              if (d < best) best = d;
            }
        out[o] = out[o]! + weight * Math.max(0, 1 - Math.sqrt(best));
      }
}

/** 平滑的格點噪聲疊加（−1..1 附近）：扭曲座標與絲狀紋理用。 */
function smooth(out: Float32Array, cells: number, weight: number, seed: number): void {
  const step = N / cells;
  const s = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
  const v = (x: number, y: number, z: number): number => hash3(x % cells, y % cells, z % cells, seed) * 2 - 1;
  for (let z = 0, o = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++, o++) {
        const fx = x / step, fy = y / step, fz = z / step;
        const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
        const a = s(fx - ix), b = s(fy - iy), c = s(fz - iz);
        const l = (p: number, q: number, t: number): number => p + (q - p) * t;
        out[o] = out[o]! + weight * l(l(l(v(ix, iy, iz), v(ix + 1, iy, iz), a), l(v(ix, iy + 1, iz), v(ix + 1, iy + 1, iz), a), b), l(l(v(ix, iy, iz + 1), v(ix + 1, iy, iz + 1), a), l(v(ix, iy + 1, iz + 1), v(ix + 1, iy + 1, iz + 1), a), b), c);
      }
}

interface Noise {
  /** 雲團（0–1）。 */
  puff: Float32Array;
  /** 平滑噪聲兩組（約 −1..1）。 */
  flowA: Float32Array;
  flowB: Float32Array;
}

let noiseCache: Noise | null = null;

/** 建立三塊噪聲（共約 0.5 s，只做一次）；每疊一層讓出一次，沒有 Worker 時才不會卡住整段。 */
function* noiseSteps(): Generator<void, Noise, void> {
  if (noiseCache) return noiseCache;
  const puff = new Float32Array(N ** 3);
  worley(puff, 4, 0.6, 11);
  yield;
  worley(puff, 8, 0.28, 12);
  yield;
  worley(puff, 16, 0.12, 13);
  yield;
  const flowA = new Float32Array(N ** 3);
  smooth(flowA, 4, 0.62, 21);
  yield;
  smooth(flowA, 8, 0.28, 22);
  yield;
  smooth(flowA, 16, 0.14, 23);
  yield;
  const flowB = new Float32Array(N ** 3);
  smooth(flowB, 4, 0.62, 31);
  yield;
  smooth(flowB, 8, 0.28, 32);
  yield;
  smooth(flowB, 16, 0.14, 33);
  noiseCache = { puff, flowA, flowB };
  return noiseCache;
}

function noise(): Noise {
  if (noiseCache) return noiseCache;
  const it = noiseSteps();
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** 三線性取樣（座標單位 = 格；超出時繞回）。 */
function sample(t: Float32Array, x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const a = x - ix, b = y - iy, c = z - iz;
  const x0 = ix & MASK, x1 = (ix + 1) & MASK;
  const y0 = (iy & MASK) << 6, y1 = ((iy + 1) & MASK) << 6;
  const z0 = (iz & MASK) << 12, z1 = ((iz + 1) & MASK) << 12;
  const p = t[z0 + y0 + x0]! * (1 - a) + t[z0 + y0 + x1]! * a;
  const q = t[z0 + y1 + x0]! * (1 - a) + t[z0 + y1 + x1]! * a;
  const r = t[z1 + y0 + x0]! * (1 - a) + t[z1 + y0 + x1]! * a;
  const s = t[z1 + y1 + x0]! * (1 - a) + t[z1 + y1 + x1]! * a;
  return (p * (1 - b) + q * b) * (1 - c) + (r * (1 - b) + s * b) * c;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ── 各種形狀的密度 ───────────────────────────────────────
// 座標 x、y、z ∈ [−1, 1]（y 往上、z 朝向鏡頭），t = 播放進度 0–1。寫進 cell：[0] 密度、[1] 熱度。

type DensityFn = (x: number, y: number, z: number, t: number, cell: Float32Array) => void;

const DENSITY: Readonly<Record<SheetId, DensityFn>> = {
  blast(x, y, z, t, cell) {
    const n = noise();
    const grow = 1 - Math.exp(-5.5 * t);
    const R = 0.34 + 0.5 * grow;
    const cy = 0.1 * t;
    const r = Math.hypot(x, y - cy, z * 1.05);
    // 表面最多往外鼓 40%：超過的一定是空的，不必取樣。
    if (r > R * 1.16) return;
    const k = 21 / (R + 0.18);
    const w = sample(n.flowA, x * 14 + 9, y * 14 - t * 16, z * 14 + 31) * 2.6;
    const puff = sample(n.puff, x * k + 20 + w, (y - cy) * k + 11 - w - t * 5, z * k + 40);
    const fine = sample(n.puff, x * k * 2.3 + 7, (y - cy) * k * 2.3 + 3 - t * 9, z * k * 2.3);
    // 內部封頂：後段的侵蝕從雲團之間的縫吃進去，散成幾縷，而不是整顆縮小。
    const late = smoothstep(0.3, 1, t);
    const shape = Math.min(0.5 - 0.12 * late, (1 - r / R) * 1.25) + (puff - 0.44) * (1.15 + 0.95 * late) + (fine - 0.44) * (0.34 + 0.7 * late);
    const d = clamp01((shape - 0.08 - 0.78 * late) * 3.6) * (1 - 0.25 * late);
    if (d <= 0) return;
    cell[0] = d;
    // 熱：一開始全部發亮，之後只剩雲團之間的縫與中心。
    const cool = t * 2.7;
    cell[1] = clamp01(1.25 - cool + (1 - r / R) * 0.75 * (1 - t) - (puff - 0.35) * (0.6 + cool * 1.5)) * clamp01(1.25 - t * 1.45);
  },
  smoke(x, y, z, t, cell) {
    const n = noise();
    const R = 0.4 + 0.44 * (1 - Math.exp(-3.2 * t));
    const cy = 0.02 + 0.06 * t;
    const r = Math.hypot(x * (1 - 0.06 * t), (y - cy) * 1.06, z);
    if (r > R * 1.2) return;
    const k = 19 / (R + 0.2);
    const w = sample(n.flowB, x * 11 + 5, y * 11 - t * 11, z * 11 + 17) * (2.5 + 4 * t);
    const puff = sample(n.puff, x * k + 3 + w, (y - cy) * k + 47 - w * 0.7 - t * 7, z * k + 9 + t * 4);
    const fine = sample(n.puff, x * k * 2.4 + 31 + w, (y - cy) * k * 2.4 + 13 - t * 15, z * k * 2.4 + 5);
    const late = smoothstep(0.15, 1, t);
    const shape = Math.min(0.42 - 0.12 * late, (1 - r / R) * 1.2) + (puff - 0.46) * (1.7 + 0.7 * late) + (fine - 0.44) * (0.5 + 0.75 * late);
    cell[0] = clamp01((shape - 0.05 - 0.78 * late) * (4 - 1.4 * late)) * (1 - 0.4 * late);
  },
  flame(x, y, z, t, cell) {
    const n = noise();
    // h = 高度 0–1；噪聲往上捲動整整兩個週期（64 格 × 2），所以可以循環。
    const h = (y + 0.92) / 1.8;
    if (h < 0 || h > 1) return;
    const scroll = t * N * 2;
    const sway = sample(n.flowA, 5, y * 15 - scroll, t * N) * 0.34 * h + sample(n.flowB, x * 17 + 3, y * 24 - scroll, z * 14 + 8) * 0.26 * (0.25 + h);
    const px = x + sway;
    // 圓底、往上收尖；兩側各有一條較矮的火舌。
    const base = clamp01((h - 0.42 * px * px) / 0.2);
    const main = 1 - Math.hypot(px / (0.42 * Math.pow(1 - h, 0.8) + 0.02), z * 1.5);
    const reach = h / (px > 0 ? 0.72 : 0.58);
    const arm = 1 - Math.hypot((Math.abs(px) - 0.3 - 0.08 * h) / (0.05 + 0.2 * clamp01(1 - reach)), z * 1.8) - 2.2 * smoothstep(0.45, 1, reach);
    const body = Math.max(main, arm) - (1 - base) * 0.9;
    if (body < -0.7) return;
    // 火舌：垂直拉長的雲團咬出缺口，越高咬得越深，尖端會斷開。
    const bite = sample(n.puff, px * 30 + 12, y * 13 - scroll, z * 20 + 30);
    const lick = sample(n.flowB, px * 44 + 40, y * 20 - scroll, z * 20);
    const v = body + (bite - 0.42) * (0.95 + 1.9 * h) + lick * (0.25 + 0.5 * h) - 0.55 * h * h;
    const d = clamp01(v * 2.6) * smoothstep(0, 0.07, base) * smoothstep(1, 0.86, h);
    if (d <= 0) return;
    cell[0] = d * 0.75;
    cell[1] = clamp01(v * 1.35 + 0.16 - h * 0.45) * d;
  },
  mist(x, y, z, t, cell) {
    const n = noise();
    // 扁平、底部平整；噪聲沿 z 走整整一個週期，形狀慢慢變化又接得回來。
    const r = Math.hypot(x, z * 0.9);
    if (r > 0.97 || y > 0.72 || y < -0.62) return;
    const zt = z * 11 + t * N;
    const wx = sample(n.flowA, x * 9 + 11, y * 13 + 3, zt) * 9;
    const wy = sample(n.flowB, x * 9 + 29, y * 13 + 7, zt) * 9;
    // 絲：平滑噪聲過零的地方最濃，橫向拉長。
    const a = sample(n.flowA, x * 9 + wx * 1.5 + 40, y * 34 + wy * 1.5, zt + 20);
    const b = sample(n.flowB, x * 19 + wx * 1.3, y * 42 + wy * 1.4 + 13, zt + 5);
    const ridge = Math.pow(1 - Math.min(1, Math.abs(a) * 2.6), 1.6) * 0.95 + Math.pow(1 - Math.min(1, Math.abs(b) * 2.4), 1.6) * 0.5;
    const bulk = sample(n.puff, x * 13 + 8 + wx * 0.5, y * 19 + 21 + wy * 0.5, zt);
    const top = 0.34 - 0.5 * r * r + (bulk - 0.4) * 1.1;
    const env = smoothstep(top, top - 0.7, y) * smoothstep(-0.62, -0.4, y) * smoothstep(0.97, 0.35, r);
    cell[0] = clamp01((ridge + bulk * 0.5 - 0.42) * 1.15) * env * 0.7;
  },
};

/** 消光係數（每單位長度）與發光的遮擋：越大越像實心的雲團。 */
const SIGMA: Readonly<Record<SheetId, number>> = { blast: 11, smoke: 8, flame: 4.5, mist: 3.6 };
const LIGHT_SIGMA: Readonly<Record<SheetId, number>> = { blast: 6, smoke: 5, flame: 1, mist: 3 };

/** 生成指定的格子；每算完一片深度讓出一次。回傳 count 格直向相接的 RGBA（每格 cell × cell，cell = size ÷ 8）。 */
export function* sheetSteps(job: Readonly<SheetJob>): Generator<void, Uint8Array, void> {
  const { sheet } = job;
  if (sheet === 'noise') {
    yield* noiseSteps();
    yield;
    return noiseAtlas();
  }
  const px = Math.floor(job.size / SHEET_CELLS);
  // 深度切片：再多看不出差別，時間卻等比增加。
  const depth = Math.min(32, Math.max(12, Math.round(px / (sheet === 'flame' ? 6 : 4))));
  const fn = DENSITY[sheet];
  const out = new Uint8Array(px * px * 4 * job.count);
  const D = new Float32Array(px * px * depth);
  const H = new Float32Array(px * px * depth);
  // 每格的累加：右光與上光的透射。
  const TX = new Float32Array(px * px * depth);
  const TY = new Float32Array(px * px * depth);
  const cell = new Float32Array(2);
  const ds = 2 / px;
  const dz = 2 / depth;
  const sigma = SIGMA[sheet];
  const ls = LIGHT_SIGMA[sheet] * ds;
  yield* noiseSteps();
  yield;
  for (let f = 0; f < job.count; f++) {
    const frame = job.from + f;
    const t = SHEET_LOOPS[sheet] ? frame / SHEET_FRAMES : frame / (SHEET_FRAMES - 1);
    for (let k = 0, o = 0; k < depth; k++) {
      const z = 1 - (k + 0.5) * dz;
      for (let j = 0; j < px; j++) {
        const y = (j + 0.5) * ds - 1;
        for (let i = 0; i < px; i++, o++) {
          const x = (i + 0.5) * ds - 1;
          cell[0] = 0;
          cell[1] = 0;
          const rr = x * x + y * y;
          if (rr < 0.95) fn(x, y, z, t, cell);
          // 格子邊緣一定歸零。
          D[o] = cell[0]! * (rr > 0.7 ? smoothstep(0.95, 0.7, rr) : 1);
          H[o] = cell[1]!;
        }
      }
      // 沒有 Worker 時在主執行緒分批：一片約 2 ms，不會卡住畫面。
      yield;
      const layer = k * px * px;
      for (let j = 0; j < px; j++) {
        let acc = 0;
        for (let i = px - 1; i >= 0; i--) {
          const q = layer + j * px + i;
          acc += D[q]!;
          TX[q] = Math.exp(-acc * ls);
        }
      }
      for (let i = 0; i < px; i++) {
        let acc = 0;
        for (let j = px - 1; j >= 0; j--) {
          const q = layer + j * px + i;
          acc += D[q]!;
          TY[q] = Math.exp(-acc * ls);
        }
      }
    }
    const base = f * px * px * 4;
    for (let j = 0; j < px; j++)
      for (let i = 0; i < px; i++) {
        let T = 1;
        let lx = 0;
        let ly = 0;
        let heat = 0;
        for (let k = 0, q = j * px + i; k < depth; k++, q += px * px) {
          const d = D[q]!;
          if (d <= 0) continue;
          const a = 1 - Math.exp(-d * sigma * dz);
          lx += T * a * TX[q]!;
          ly += T * a * TY[q]!;
          heat += T * a * H[q]!;
          T *= 1 - a;
          if (T < 0.01) break;
        }
        const alpha = 1 - T;
        const o = base + (j * px + i) * 4;
        const x = (i + 0.5) * ds - 1;
        const y = (j + 0.5) * ds - 1;
        // 幾乎透明的地方沒有意義的亮度，填位置的漸層，線性取樣時邊緣才不會變黑。
        const w = clamp01(alpha * 12);
        const nx = alpha > 1e-4 ? lx / alpha : 0.5;
        const ny = alpha > 1e-4 ? ly / alpha : 0.5;
        out[o] = Math.round(255 * clamp01(nx * w + (0.5 + 0.35 * x) * (1 - w)));
        out[o + 1] = Math.round(255 * clamp01(ny * w + (0.5 + 0.35 * y) * (1 - w)));
        out[o + 2] = Math.round(255 * clamp01(alpha > 1e-4 ? heat / alpha : 0));
        out[o + 3] = Math.round(255 * clamp01(alpha));
      }
    yield;
  }
  return out;
}

/** 一次生成（測試用）。 */
export function generateSheet(job: Readonly<SheetJob>): Uint8Array {
  const it = sheetSteps(job);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** 把一段格子寫進整張圖集（size × size × 4）。 */
export function placeFrames(atlas: Uint8Array, size: number, from: number, frames: Uint8Array): void {
  const px = Math.floor(size / SHEET_CELLS);
  const count = frames.length / (px * px * 4);
  for (let f = 0; f < count; f++) {
    const cell = from + f;
    const ox = (cell % SHEET_CELLS) * px;
    const oy = Math.floor(cell / SHEET_CELLS) * px;
    for (let j = 0; j < px; j++) atlas.set(frames.subarray((f * px + j) * px * 4, (f * px + j + 1) * px * 4), ((oy + j) * size + ox) * 4);
  }
}

// ── 噪聲圖（地面貼花、殼與彩帶用）─────────────────────────

export const NOISE_SIZE = 256;

/**
 * 可拼接的二維噪聲（RGBA8）：R = 平滑雲狀、G = 細胞邊界（1 = 裂縫的中線）、B = 細碎雜訊、A = 細胞的編號（每塊一個固定值）。
 * 由三維噪聲的切面與二維 Voronoi 產生，約 30 ms。
 */
export function noiseAtlas(): Uint8Array {
  const n = noise();
  const S = NOISE_SIZE;
  const out = new Uint8Array(S * S * 4);
  const cells = 9;
  const pts = Float32Array.from({ length: cells * cells * 2 }, (_, i) => 0.12 + 0.76 * hash3(i, 3, 5, 77));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const o = (y * S + x) * 4;
      const u = (x / S) * N;
      const v = (y / S) * N;
      const wx = sample(n.flowA, u * 2, v * 2, 3) * 0.12;
      const wy = sample(n.flowB, u * 2, v * 2, 9) * 0.12;
      const fx = (x / S) * cells + wx;
      const fy = (y / S) * cells + wy;
      const cx = Math.floor(fx);
      const cy = Math.floor(fy);
      let d1 = 9;
      let d2 = 9;
      let id = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const c = ((cy + j + cells * 2) % cells) * cells + ((cx + i + cells * 2) % cells);
          const d = Math.hypot(cx + i + pts[c * 2]! - fx, cy + j + pts[c * 2 + 1]! - fy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            id = c;
          } else if (d < d2) d2 = d;
        }
      out[o] = Math.round(255 * clamp01(0.5 + 0.5 * sample(n.flowA, u, v, 20) + 0.22 * sample(n.flowB, u * 3, v * 3, 41)));
      out[o + 1] = Math.round(255 * clamp01(1 - (d2 - d1) * 1.9));
      out[o + 2] = Math.round(255 * clamp01(0.5 + 0.8 * sample(n.flowB, u * 5, v * 5, 7) + 0.4 * (hash3(x, y, 1, 5) - 0.5)));
      out[o + 3] = Math.round(255 * hash3(id, 9, 2, 3));
    }
  return out;
}

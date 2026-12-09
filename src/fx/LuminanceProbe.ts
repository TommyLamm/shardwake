// 亮度定標監看（M2-00，#debug）：在後處理管線中「場景與 viewmodel 畫完、效果之前」讀回 HDR 緩衝（曝光前的線性值），
// 統計亮度超過 Bloom 閾值的像素比例與最亮值。只在要求時讀一次（readRenderTargetPixels），平常不做任何事，
// 不畫任何東西（沒有 draw call、沒有著色器）。之後的計畫用來檢查新內容有沒有讓受光表面超過 Bloom 閾值。
import * as THREE from 'three';
import { Pass } from 'postprocessing';
import { luminance } from '@/world/LookProfile';

export interface LuminanceStats {
  /** 統計的像素數（寬 × 高）。 */
  pixels: number;
  /** 亮度 > 閾值的像素數與比例。 */
  over: number;
  overRatio: number;
  /** 最亮的像素亮度與平均亮度（線性）。 */
  max: number;
  mean: number;
  /** 亮度 > 閾值 × LIT 上限（例如 0.7）的像素比例（受光表面接近閾值的警示）。 */
  nearRatio: number;
  threshold: number;
  width: number;
  height: number;
  /** 最亮像素的位置（像素，左上為原點；找出是哪個表面）。 */
  maxX: number;
  maxY: number;
}

/**
 * 統計 RGBA 線性 HDR 像素（Float32Array 或半浮點 Uint16Array）的亮度分布（純函式）。
 * near = 閾值的比例（例如 0.7）；step 抽樣間隔（1 = 全部像素）。
 */
export function luminanceStats(
  data: Float32Array | Uint16Array,
  width: number,
  height: number,
  threshold: number,
  near = 0.7,
  step = 1,
): LuminanceStats {
  const half = data instanceof Uint16Array;
  const read = half ? (i: number) => THREE.DataUtils.fromHalfFloat(data[i]!) : (i: number) => data[i]!;
  let n = 0;
  let over = 0;
  let nearCount = 0;
  let max = 0;
  let maxX = 0;
  let maxY = 0;
  let sum = 0;
  const nearT = threshold * near;
  const rgb: [number, number, number] = [0, 0, 0];
  const s = Math.max(1, Math.floor(step));
  for (let y = 0; y < height; y += s) {
    for (let x = 0; x < width; x += s) {
      const i = (y * width + x) * 4;
      rgb[0] = read(i);
      rgb[1] = read(i + 1);
      rgb[2] = read(i + 2);
      const l = luminance(rgb);
      if (!Number.isFinite(l)) continue;
      n++;
      sum += l;
      if (l > max) {
        max = l;
        maxX = x;
        maxY = height - 1 - y;
      }
      if (l > threshold) over++;
      if (l > nearT) nearCount++;
    }
  }
  return {
    pixels: n,
    over,
    overRatio: n > 0 ? over / n : 0,
    max,
    mean: n > 0 ? sum / n : 0,
    nearRatio: n > 0 ? nearCount / n : 0,
    threshold,
    width,
    height,
    maxX,
    maxY,
  };
}

/** 後處理管線中的讀回 pass（needsSwap = false，不畫任何東西）。 */
export class LuminanceProbePass extends Pass {
  /** 下一次 render 時讀回（讀完自動清除）。 */
  private pending: ((buf: THREE.WebGLRenderTarget, renderer: THREE.WebGLRenderer) => void) | null = null;

  constructor() {
    super('LuminanceProbePass');
    this.needsSwap = false;
  }

  /** 下一個畫面讀回場景 buffer，回呼收到統計（讀不到時為 null）。 */
  request(threshold: number, near: number, done: (stats: LuminanceStats | null) => void): void {
    this.pending = (buf, renderer) => {
      try {
        const w = buf.width;
        const h = buf.height;
        const type = buf.texture.type;
        if (type === THREE.HalfFloatType) {
          const data = new Uint16Array(w * h * 4);
          renderer.readRenderTargetPixels(buf, 0, 0, w, h, data);
          done(luminanceStats(data, w, h, threshold, near));
        } else if (type === THREE.FloatType) {
          const data = new Float32Array(w * h * 4);
          renderer.readRenderTargetPixels(buf, 0, 0, w, h, data);
          done(luminanceStats(data, w, h, threshold, near));
        } else {
          // 8 位元 buffer（顯示卡不支援半浮點）：沒有 HDR 資訊，無法定標。
          done(null);
        }
      } catch (err) {
        console.warn('[shardwake] 定標監看讀回失敗', err);
        done(null);
      }
    };
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget | null): void {
    const p = this.pending;
    if (!p || !inputBuffer) return;
    this.pending = null;
    p(inputBuffer, renderer);
  }
}

// 離屏緩衝的記憶體估計（M7-02）：給調參面板「視覺/監看」與檢查腳本。極致等級在 4K 的總量上限見 OFFSCREEN_BUDGET_MIB。
// 估計值：寬 × 高 × 每像素位元組（依格式與類型）＋ 深度（4 位元組）；不含驅動程式的對齊與壓縮。
import * as THREE from 'three';

/** 全部離屏緩衝（後處理、陰影、反射…）在 4K 的上限（M7-02 計畫）。 */
export const OFFSCREEN_BUDGET_MIB = 700;

const CHANNELS = new Map<number, number>([
  [THREE.RedFormat, 1],
  [THREE.RedIntegerFormat, 1],
  [THREE.RGFormat, 2],
  [THREE.RGIntegerFormat, 2],
  [THREE.RGBFormat, 4], // 多數顯示卡以 4 通道儲存
  [THREE.DepthFormat, 1],
  [THREE.DepthStencilFormat, 1],
]);

const CHANNEL_BYTES = new Map<number, number>([
  [THREE.UnsignedByteType, 1],
  [THREE.ByteType, 1],
  [THREE.HalfFloatType, 2],
  [THREE.ShortType, 2],
  [THREE.UnsignedShortType, 2],
  [THREE.FloatType, 4],
  [THREE.UnsignedIntType, 4],
  [THREE.IntType, 4],
  [THREE.UnsignedInt248Type, 4],
]);

function texelBytes(t: THREE.Texture): number {
  return (CHANNELS.get(t.format) ?? 4) * (CHANNEL_BYTES.get(t.type) ?? 1);
}

/** 一個 render target 的位元組數（含深度與 mipmap）。 */
export function renderTargetBytes(rt: THREE.WebGLRenderTarget): number {
  // 立方體貼圖有六個面（M7-03 的環境貼圖）。
  const cube = (rt as THREE.WebGLRenderTarget & { isWebGLCubeRenderTarget?: boolean }).isWebGLCubeRenderTarget === true;
  const px = rt.width * rt.height * Math.max(1, rt.samples) * (cube ? 6 : 1);
  let bytes = 0;
  for (const t of rt.textures) bytes += px * texelBytes(t) * (t.generateMipmaps || (cube && t.mipmaps.length > 1) ? 4 / 3 : 1);
  if (rt.depthTexture) bytes += px * texelBytes(rt.depthTexture);
  else if (rt.depthBuffer) bytes += px * 4;
  return bytes;
}

/**
 * 找出物件持有的 render target（後處理的 composer、pass、effect 把它們放在一般欄位與陣列裡）。
 * 只往下走 maxDepth 層，不進場景、相機、材質與 DOM。
 */
export function collectRenderTargets(roots: readonly unknown[], maxDepth = 6): Set<THREE.WebGLRenderTarget> {
  const found = new Set<THREE.WebGLRenderTarget>();
  const seen = new Set<object>();
  const walk = (x: unknown, depth: number): void => {
    if (typeof x !== 'object' || x === null || seen.has(x)) return;
    seen.add(x);
    const o = x as Record<string, unknown>;
    if (o.isWebGLRenderTarget === true) {
      found.add(x as THREE.WebGLRenderTarget);
      return;
    }
    if (depth >= maxDepth || o.isObject3D || o.isMaterial || o.isTexture || o.isBufferGeometry || o.isWebGLRenderer || ArrayBuffer.isView(x)) return;
    if (typeof Node !== 'undefined' && x instanceof Node) return;
    const values = Array.isArray(x) || x instanceof Set ? x : x instanceof Map ? x.values() : Object.values(o);
    for (const v of values) walk(v, depth + 1);
  };
  for (const r of roots) walk(r, 0);
  return found;
}

export interface OffscreenUsage {
  count: number;
  mib: number;
  withinBudget: boolean;
}

export function offscreenUsage(roots: readonly unknown[]): OffscreenUsage {
  const targets = collectRenderTargets(roots);
  let bytes = 0;
  for (const rt of targets) bytes += renderTargetBytes(rt);
  const mib = bytes / 1048576;
  return { count: targets.size, mib, withinBudget: mib <= OFFSCREEN_BUDGET_MIB };
}

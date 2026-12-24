// 截圖後處理（M7-01）：灰階、色盲模擬、並排、像素差、非同步 PNG 編碼。只用 Node 內建的 zlib。
// 影像一律是 { width, height, rgba: Uint8Array }（decodePng 的輸出格式），alpha 固定 255。
import { deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { chunk, decodePng, PNG_SIGNATURE } from './png.mjs';

const deflateAsync = promisify(deflate);

const TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
});
/** 線性 0–1（量化成 4096 階）→ sRGB 0–255。 */
const TO_SRGB = Uint8Array.from({ length: 4097 }, (_, i) => {
  const x = i / 4096;
  return Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
});
const srgb = (x) => TO_SRGB[x <= 0 ? 0 : x >= 1 ? 4096 : Math.round(x * 4096)];

/** 每個像素的線性 RGB 乘上 3 × 3 矩陣（列優先，9 個數字）。灰階與色盲模擬共用。 */
export function applyLinearMatrix(img, m) {
  const out = new Uint8Array(img.rgba.length);
  const s = img.rgba;
  for (let i = 0; i < s.length; i += 4) {
    const r = TO_LINEAR[s[i]];
    const g = TO_LINEAR[s[i + 1]];
    const b = TO_LINEAR[s[i + 2]];
    out[i] = srgb(m[0] * r + m[1] * g + m[2] * b);
    out[i + 1] = srgb(m[3] * r + m[4] * g + m[5] * b);
    out[i + 2] = srgb(m[6] * r + m[7] * g + m[8] * b);
    out[i + 3] = 255;
  }
  return { width: img.width, height: img.height, rgba: out };
}

/** 相對亮度（Rec. 709，線性）。 */
export const GRAY_MATRIX = [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722];
export const toGray = (img) => applyLinearMatrix(img, GRAY_MATRIX);

/** RGB PNG（Up 濾波）；deflate 在執行緒池，多張可以同時編碼。 */
export async function encodePng({ width, height, rgba }) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    raw[o] = y === 0 ? 0 : 2;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const j = o + 1 + x * 3;
      for (let c = 0; c < 3; c++) raw[j + c] = y === 0 ? rgba[i + c] : rgba[i + c] - rgba[i + c - width * 4];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const data = await deflateAsync(raw, { level: 4 });
  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', data), chunk('IEND', Buffer.alloc(0))]);
}

/** 兩張 PNG 的差異：mean = 平均像素差（0–1，每個色版的絕對差平均）；changed = 任一色版差 > 8 的像素比例；max = 最大差（0–1）。 */
export function diffPng(a, b) {
  const p = decodePng(a);
  const q = decodePng(b);
  if (p.width !== q.width || p.height !== q.height) throw new Error(`尺寸不同：${p.width} × ${p.height} 與 ${q.width} × ${q.height}`);
  let sum = 0;
  let changed = 0;
  let max = 0;
  const n = p.width * p.height;
  for (let i = 0; i < n * 4; i += 4) {
    let m = 0;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(p.rgba[i + c] - q.rgba[i + c]);
      sum += d;
      if (d > m) m = d;
    }
    if (m > 8) changed++;
    if (m > max) max = m;
  }
  return { mean: sum / (n * 3 * 255), changed: changed / n, max: max / 255 };
}

/** 左右並排（前 | 後），中間 gap 像素的白線。 */
export function sideBySide(a, b, gap = 6) {
  const width = a.width + gap + b.width;
  const height = Math.max(a.height, b.height);
  const rgba = new Uint8Array(width * height * 4).fill(255);
  const put = (img, ox) => {
    for (let y = 0; y < img.height; y++) rgba.set(img.rgba.subarray(y * img.width * 4, (y + 1) * img.width * 4), (y * width + ox) * 4);
  };
  put(a, 0);
  put(b, a.width + gap);
  return { width, height, rgba };
}

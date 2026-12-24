// 極簡 PNG 工具（M2-00）：解碼瀏覽器截圖（8 位元 RGB／RGBA）、量化成 256 色調色盤 PNG（文件截圖用，檔案約小 3–5 倍）。
// 只用 Node 內建的 zlib（inflate／deflate／crc32），不新增套件。
import { crc32, deflateSync, inflateSync } from 'node:zlib';

export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 解碼 PNG → { width, height, rgba: Uint8Array }（只支援 8 位元、非交錯的 RGB／RGBA／調色盤）。 */
export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('不是 PNG');
  let off = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  let plte = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const depth = data[8];
      colorType = data[9];
      if (depth !== 8 || (colorType !== 2 && colorType !== 6 && colorType !== 3) || data[12] !== 0) throw new Error('只支援 8 位元非交錯 RGB／RGBA／調色盤');
    } else if (type === 'PLTE') plte = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : colorType === 3 ? 1 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const base = y * (stride + 1);
    const filter = raw[base];
    for (let i = 0; i < stride; i++) {
      const x = raw[base + 1 + i];
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`未知的 PNG 濾波 ${filter}`);
      }
      cur[i] = v & 255;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (colorType === 3) {
        const k = cur[x] * 3;
        rgba[o] = plte[k];
        rgba[o + 1] = plte[k + 1];
        rgba[o + 2] = plte[k + 2];
        rgba[o + 3] = 255;
        continue;
      }
      rgba[o] = cur[x * bpp];
      rgba[o + 1] = cur[x * bpp + 1];
      rgba[o + 2] = cur[x * bpp + 2];
      rgba[o + 3] = bpp === 4 ? cur[x * bpp + 3] : 255;
    }
    prev.set(cur);
  }
  return { width, height, rgba };
}

/** 中位切割（median cut）取得 ≤ colors 個顏色的調色盤（以 5 位元直方圖計算）。 */
function medianCut(rgba, colors) {
  const hist = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    const k = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
    hist.set(k, (hist.get(k) ?? 0) + 1);
  }
  const entries = [...hist.entries()].map(([k, n]) => [(k >> 10) & 31, (k >> 5) & 31, k & 31, n]);
  let boxes = [entries];
  while (boxes.length < colors) {
    // 切像素數 × 範圍最大的盒子。
    let best = -1;
    let bestScore = 0;
    let bestAxis = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      let total = 0;
      const lo = [31, 31, 31];
      const hi = [0, 0, 0];
      for (const e of box) {
        total += e[3];
        for (let a = 0; a < 3; a++) {
          if (e[a] < lo[a]) lo[a] = e[a];
          if (e[a] > hi[a]) hi[a] = e[a];
        }
      }
      const ranges = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
      const axis = ranges.indexOf(Math.max(...ranges));
      const score = ranges[axis] * Math.sqrt(total);
      if (score > bestScore) {
        bestScore = score;
        best = i;
        bestAxis = axis;
      }
    });
    if (best < 0) break;
    const box = boxes[best].sort((p, q) => p[bestAxis] - q[bestAxis]);
    let total = 0;
    for (const e of box) total += e[3];
    let acc = 0;
    let cut = 1;
    for (let i = 0; i < box.length - 1; i++) {
      acc += box[i][3];
      if (acc >= total / 2) {
        cut = i + 1;
        break;
      }
      cut = i + 1;
    }
    boxes.splice(best, 1, box.slice(0, cut), box.slice(cut));
  }
  return boxes.map((box) => {
    let n = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    for (const e of box) {
      n += e[3];
      r += (e[0] * 8 + 4) * e[3];
      g += (e[1] * 8 + 4) * e[3];
      b += (e[2] * 8 + 4) * e[3];
    }
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
}

export function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
  return out;
}

/** 把 PNG（瀏覽器截圖）量化成 ≤ 256 色的調色盤 PNG。 */
export function quantizePng(buf, colors = 256) {
  const { width, height, rgba } = decodePng(buf);
  const palette = medianCut(rgba, colors);
  // 5 位元格點 → 最近的調色盤索引（快取）。
  const lut = new Int16Array(32768).fill(-1);
  const nearest = (k) => {
    const r = ((k >> 10) & 31) * 8 + 4;
    const g = ((k >> 5) & 31) * 8 + 4;
    const b = (k & 31) * 8 + 4;
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const p = palette[i];
      const d = (p[0] - r) ** 2 * 2 + (p[1] - g) ** 2 * 4 + (p[2] - b) ** 2 * 3;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  };
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const k = ((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3);
      let idx = lut[k];
      if (idx < 0) idx = lut[k] = nearest(k);
      raw[y * (width + 1) + 1 + x] = idx;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 3;
  const plte = Buffer.from(palette.flat());
  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

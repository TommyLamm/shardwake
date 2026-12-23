// 建築表面圖樣（M6-03）：大小不一的石材／裝甲板（slab）與石造樓面（facade），取代 M1-09 起的格線與發光線。
// - slab：tile（預設 10 m）先分成幾道橫列，每列的起點錯開，再切成寬度不同的板；panels 會再細分成大小不同的板塊
//   （部分有內框、通風葉片、螺栓、塗裝色），courses 保持整塊石材。接縫細而暗、邊角有缺損，表面有水漬、裂紋與色調變化。
//   橫列與板塊都不對齊 1 m／5 m 的格子，遠看是一整面材料，不是重複的方格。
// - facade：每層樓 floorH 公尺，由石材實牆、深窗與百葉隨機組成，樓層之間有腰線；少數窗格透出暖光（發光遮罩）。
// 兩者都是純函式：同樣規格的結果相同，左右上下可無縫重複。
import { hash2, periodicFbm, periodicNoise, type LayerWriter, type StencilFields } from '@/world/patterns';

export interface SlabPattern extends StencilFields {
  kind: 'slab';
  /** 一張代表幾公尺。 */
  tile: number;
  /** courses = 整塊石材分列；panels = 每塊再細分成大小不同的板。 */
  layout: 'courses' | 'panels';
  /** 橫列數，以及每塊板的寬度範圍（m）。 */
  rows: number;
  minW: number;
  maxW: number;
  /** panels：板塊細分到短邊小於這個值為止（m）。 */
  splitTo: number;
  /** 接縫寬（m）、變暗程度、倒角寬（m）。 */
  jointWidth: number;
  jointDark: number;
  bevel: number;
  /** 底色亮度、每塊板的亮度差（±）、色調（sRGB，和白色混合）與混合量。 */
  base: number;
  variation: number;
  tint: number;
  tintAmount: number;
  noise: number;
  pores: number;
  crack: number;
  crackWidth: number;
  /** 每塊板的高低差（0–1）、邊角缺損、垂直水漬（牆面）、大片髒污。 */
  relief: number;
  chips: number;
  streak: number;
  stain: number;
  /** panels：有內框、通風葉片、螺栓的比例；塗裝色與比例。 */
  insetChance: number;
  ventChance: number;
  boltChance: number;
  accentChance: number;
  accentColor: number;
  bump: number;
  roughPanel: number;
  roughSeam: number;
  metalPanel: number;
  seed: number;
}

export interface FacadePattern {
  kind: 'facade';
  tile: number;
  /** 樓層高（m，需能整除 tile）、柱距範圍（m）、腰線高（m）。 */
  floorH: number;
  bayMin: number;
  bayMax: number;
  band: number;
  /** 窗與百葉的比例（其餘是實牆）、窗高佔樓層的比例、窗的內凹邊寬（m）。 */
  windowChance: number;
  louvreChance: number;
  windowH: number;
  reveal: number;
  /** 石材亮度、每塊的亮度差、色調與混合量。 */
  base: number;
  variation: number;
  tint: number;
  tintAmount: number;
  noise: number;
  streak: number;
  /** 玻璃顏色與每片亮度變化、透出暖光的窗格比例與亮度。 */
  glassColor: number;
  glassVariation: number;
  litChance: number;
  litLevel: number;
  bump: number;
  roughPanel: number;
  roughGlass: number;
  metalPanel: number;
  metalGlass: number;
  seed: number;
}

interface Cell {
  x0: number;
  y0: number;
  w: number;
  h: number;
  id: number;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const lineMask = (d: number, w: number, px: number): number => (w <= 0 ? 0 : clamp01((w / 2 + px / 2 - d) / Math.max(px, 1e-9)));
const channel = (hex: number, shift: number): number => ((hex >> shift) & 255) / 255;

/** 把 total 切成幾段，每段在 [min, max] 附近，總和剛好是 total（種子決定，可重現）。 */
export function partition(total: number, min: number, max: number, seed: number, row = 0): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; sum < total - min * 0.5 && i < 256; i++) {
    const w = min + (max - min) * hash2(i, row, seed);
    out.push(w);
    sum += w;
  }
  if (out.length === 0) return [total];
  const k = total / sum;
  return out.map((w) => w * k);
}

/** slab 的板塊（x 可超出 tile，由呼叫端取模）。 */
export function slabCells(p: SlabPattern): Cell[] {
  const cells: Cell[] = [];
  const rows = Math.max(1, Math.round(p.rows));
  const mean = p.tile / rows;
  const heights = partition(p.tile, mean * 0.8, mean * 1.2, p.seed + 1);
  let y = 0;
  let id = 0;
  heights.forEach((h, j) => {
    let x = hash2(j, 3, p.seed + 2) * p.maxW;
    for (const w of partition(p.tile, p.minW, p.maxW, p.seed + 5, j)) {
      if (p.layout === 'courses') cells.push({ x0: x, y0: y, w, h, id: id++ });
      else {
        // 細分：長邊超過 splitTo 的兩倍就切開，切點在 32–68 % 之間；小塊有機會提早停下，留下大小對比。
        const stack: { x: number; y: number; w: number; h: number; d: number }[] = [{ x, y, w, h, d: 0 }];
        while (stack.length > 0) {
          const c = stack.pop()!;
          const r = hash2(id * 7 + c.d, j * 31 + stack.length, p.seed + 11);
          const long = Math.max(c.w, c.h);
          if (long < p.splitTo * 1.6 || c.d > 5 || (c.d > 1 && r < 0.3)) {
            cells.push({ x0: c.x, y0: c.y, w: c.w, h: c.h, id: id++ });
            continue;
          }
          const t = 0.32 + 0.36 * hash2(c.d * 13 + 1, id * 5 + stack.length, p.seed + 17);
          if (c.w >= c.h) {
            stack.push({ x: c.x, y: c.y, w: c.w * t, h: c.h, d: c.d + 1 }, { x: c.x + c.w * t, y: c.y, w: c.w * (1 - t), h: c.h, d: c.d + 1 });
          } else {
            stack.push({ x: c.x, y: c.y, w: c.w, h: c.h * t, d: c.d + 1 }, { x: c.x, y: c.y + c.h * t, w: c.w, h: c.h * (1 - t), d: c.d + 1 });
          }
        }
      }
      x += w;
    }
    y += h;
  });
  return cells;
}

/** 每個像素屬於哪一塊板。 */
function cellMap(cells: readonly Cell[], size: number, tile: number): Uint16Array {
  const map = new Uint16Array(size * size);
  const s = size / tile;
  cells.forEach((c, k) => {
    const y0 = Math.ceil(c.y0 * s - 0.5);
    const y1 = Math.ceil((c.y0 + c.h) * s - 0.5);
    const x0 = Math.ceil(c.x0 * s - 0.5);
    const x1 = Math.ceil((c.x0 + c.w) * s - 0.5);
    for (let y = y0; y < y1; y++) {
      const o = mod(y, size) * size;
      for (let x = x0; x < x1; x++) map[o + mod(x, size)] = k;
    }
  });
  return map;
}

export function* slabPixels(p: SlabPattern, L: LayerWriter): Generator<void, void> {
  const size = L.size;
  const tile = p.tile;
  const px = tile / size;
  const cells = slabCells(p);
  const map = cellMap(cells, size, tile);
  const tr = channel(p.tint, 16);
  const tg = channel(p.tint, 8);
  const tb = channel(p.tint, 0);
  const ar = channel(p.accentColor, 16);
  const ag = channel(p.accentColor, 8);
  const ab = channel(p.accentColor, 0);
  // 每塊板的隨機值先算好。
  const props = cells.map((c, k) => ({
    tone: hash2(k, 1, p.seed + 21) - 0.5,
    hue: hash2(k, 2, p.seed + 22),
    level: hash2(k, 3, p.seed + 23) - 0.5,
    inset: Math.min(c.w, c.h) > 0.7 && hash2(k, 4, p.seed + 24) < p.insetChance,
    vent: Math.min(c.w, c.h) > 0.35 && Math.max(c.w, c.h) < 2.2 && hash2(k, 5, p.seed + 25) < p.ventChance,
    bolts: Math.min(c.w, c.h) > 0.5 && hash2(k, 6, p.seed + 26) < p.boltChance,
    accent: hash2(k, 7, p.seed + 27) < p.accentChance,
  }));
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) * px;
    const nv = v / tile;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const nu = u / tile;
      const idx = y * size + x;
      const k = map[idx]!;
      const c = cells[k]!;
      const q = props[k]!;
      const du = mod(u - c.x0, tile);
      const dv = mod(v - c.y0, tile);
      const big = periodicFbm(nu, nv, 3, 4, p.seed);
      const mid = periodicFbm(nu, nv, 40, 3, p.seed + 31);
      const grain = hash2(x, y, p.seed + 7) - 0.5;
      const edge = Math.min(du, c.w - du, dv, c.h - dv);
      // 邊角缺損：接縫的邊界往板內隨雜訊起伏。
      const e = edge - p.chips * 0.05 * smooth(0.56, 0.78, mid) - p.chips * 0.012 * mid;
      const seam = lineMask(e, p.jointWidth, px);
      const bevel = 1 - smooth(p.jointWidth * 0.5, p.jointWidth * 0.5 + p.bevel, e);
      let a = p.base + q.tone * 2 * p.variation + (mid - 0.5) * 2 * p.noise + grain * p.noise + (big - 0.5) * p.noise;
      let h = 1 + q.level * p.relief - seam * 0.9 - bevel * 0.35 + (mid - 0.5) * 0.1;
      let rough = p.roughPanel + q.tone * 0.12 + (mid - 0.5) * 0.12;
      let dark = 1 - seam * p.jointDark;
      if (q.inset) {
        const m = Math.min(0.16, Math.min(c.w, c.h) * 0.2);
        const groove = lineMask(Math.abs(edge - m), 0.022, px);
        const inside = smooth(m - px, m + px, edge);
        h -= groove * 0.5 + inside * 0.18;
        a -= inside * 0.03;
        dark *= 1 - groove * p.jointDark * 0.7;
      }
      if (q.vent) {
        const m = Math.min(0.1, Math.min(c.w, c.h) * 0.22);
        if (edge > m) {
          const s = Math.abs(mod(dv - m, 0.07) / 0.07 - 0.5) * 2;
          dark *= 0.42 + 0.5 * s;
          h -= 0.5 * (1 - s);
        }
      }
      if (q.bolts) {
        const bx = Math.min(Math.abs(du - 0.09), Math.abs(c.w - 0.09 - du));
        const by = Math.min(Math.abs(dv - 0.09), Math.abs(c.h - 0.09 - dv));
        const bolt = 1 - smooth(0.018, 0.018 + px * 1.5, Math.hypot(bx, by));
        h += bolt * 0.4;
        a += bolt * 0.05;
      }
      if (p.pores > 0 && hash2(Math.floor(nu * 512), Math.floor(nv * 512), p.seed + 9) < p.pores * 0.06) {
        dark *= 0.9;
        h -= 0.2;
      }
      if (p.crack > 0) {
        // 裂紋：兩層雜訊的零交叉線，只出現在雜訊高的區域。
        const zone = smooth(0.62 - p.crack * 0.2, 0.74 - p.crack * 0.2, periodicFbm(nu, nv, 5, 2, p.seed + 41));
        if (zone > 0) {
          const f = Math.abs(periodicFbm(nu, nv, 3, 6, p.seed + 43) - 0.5);
          const crack = (1 - smooth(p.crackWidth * 0.4, p.crackWidth * 1.4, f)) * zone * smooth(0.36, 0.6, mid);
          dark *= 1 - crack * 0.4;
          h -= crack * 0.5;
        }
      }
      if (p.streak > 0) {
        // 水漬：沿垂直方向拉長的雜訊，從板的上緣往下淡出。
        const s1 = periodicNoise(nu * 90, nv * 4, 90, p.seed + 51) * 0.6 + periodicNoise(nu * 240, nv * 8, 240, p.seed + 53) * 0.4;
        const top = Math.exp(-(c.h - dv) / 1.1);
        const st = smooth(0.52, 0.85, s1) * (0.35 + 0.65 * top) * p.streak;
        dark *= 1 - st * 0.55;
        rough += st * 0.1;
      }
      const stain = smooth(0.52, 0.78, big) * p.stain;
      dark *= 1 - stain * 0.35;
      rough += seam * (p.roughSeam - p.roughPanel) + stain * 0.08;
      const t = clamp01(p.tintAmount * (0.35 + q.hue * 0.9 + (big - 0.5) * 1.2));
      const val = clamp01(a) * dark;
      let r = val * (1 + (tr - 1) * t);
      let g = val * (1 + (tg - 1) * t);
      let b = val * (1 + (tb - 1) * t);
      if (q.accent && edge > p.jointWidth * 0.5) {
        // 塗裝：磨損處露出底材。
        const paint = 0.92 * smooth(0.24, 0.36, mid + edge * 0.6);
        r += (val * ar * 1.15 - r) * paint;
        g += (val * ag * 1.15 - g) * paint;
        b += (val * ab * 1.15 - b) * paint;
      }
      L.height[idx] = h;
      L.write(idx, r, g, b, rough, p.metalPanel, 0);
    }
    if ((y & 7) === 7) yield;
  }
}

type BayKind = 'solid' | 'window' | 'louvre';

export function* facadePixels(p: FacadePattern, L: LayerWriter): Generator<void, void> {
  const size = L.size;
  const tile = p.tile;
  const px = tile / size;
  const floors = Math.max(1, Math.round(tile / p.floorH));
  const fh = tile / floors;
  const bays = Array.from({ length: floors }, (_, j) => {
    const widths = partition(tile, p.bayMin, p.bayMax, p.seed + 3, j);
    let x = hash2(j, 9, p.seed) * p.bayMax;
    return widths.map((w, i) => {
      const r = hash2(i, j, p.seed + 5);
      const kind: BayKind = r < p.windowChance ? 'window' : r < p.windowChance + p.louvreChance ? 'louvre' : 'solid';
      const bay = { x0: x, w, kind, tone: hash2(i, j, p.seed + 6) - 0.5, lit: hash2(i, j, p.seed + 8) < p.litChance };
      x += w;
      return bay;
    });
  });
  const tr = channel(p.tint, 16);
  const tg = channel(p.tint, 8);
  const tb = channel(p.tint, 0);
  const gr = channel(p.glassColor, 16);
  const gg = channel(p.glassColor, 8);
  const gb = channel(p.glassColor, 0);
  for (let y = 0; y < size; y++) {
    // v 往上為正（牆面 UV：v = 世界高度）；dv = 樓層內高度。
    const v = (y + 0.5) * px;
    const nv = v / tile;
    const j = Math.min(floors - 1, Math.floor(v / fh));
    const dv = v - j * fh;
    const row = bays[j]!;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * px;
      const nu = u / tile;
      const idx = y * size + x;
      let bay = row[0]!;
      let du = 0;
      for (const b of row) {
        const d = mod(u - b.x0, tile);
        if (d < b.w) {
          bay = b;
          du = d;
          break;
        }
      }
      const big = periodicFbm(nu, nv, 3, 4, p.seed);
      const mid = periodicFbm(nu, nv, 40, 3, p.seed + 31);
      const grain = hash2(x, y, p.seed + 7) - 0.5;
      let a = p.base + bay.tone * 2 * p.variation + (mid - 0.5) * 2 * p.noise + grain * p.noise;
      let h = 1 + (mid - 0.5) * 0.08;
      let rough = p.roughPanel + (mid - 0.5) * 0.1;
      let metal = p.metalPanel;
      let dark = 1;
      let glow = 0;
      // 腰線：樓層底部的凸帶，上緣有陰影線。
      const inBand = dv < p.band;
      const bandEdge = Math.min(Math.abs(dv - p.band), dv, fh - dv);
      const bandLine = lineMask(bandEdge, 0.035, px);
      if (inBand) {
        h += 0.6;
        a += 0.03;
      }
      dark *= 1 - bandLine * 0.5;
      h -= bandLine * 0.4;
      // 柱距之間的細縫與實牆的橫向分縫。
      const side = Math.min(du, bay.w - du);
      const joint = lineMask(side, 0.02, px);
      dark *= 1 - joint * 0.42;
      h -= joint * 0.5;
      let r = 1;
      let g = 1;
      let b = 1;
      let glass = 0;
      if (!inBand && bay.kind !== 'solid') {
        // 開口：左右留牆垛，上緣留過梁；邊框內凹，陰影在上緣與側面較深。
        const pier = Math.max(0.28, bay.w * 0.2);
        const y0 = p.band + 0.35;
        const y1 = p.band + 0.35 + (fh - p.band - 0.35) * p.windowH;
        const ex = side - pier;
        const ey = Math.min(dv - y0, y1 - dv);
        const e = Math.min(ex, ey);
        const frame = lineMask(Math.abs(e + 0.05), 0.1, px);
        h += frame * 0.35;
        a += frame * 0.02;
        if (e > 0) {
          const inner = smooth(0, p.reveal, e);
          const shade = 0.3 + 0.7 * Math.min(inner, smooth(0, p.reveal * 3.5, y1 - dv));
          h = 0.1 + (1 - inner) * 0.7;
          if (bay.kind === 'window') {
            glass = inner;
            const mull = Math.max(lineMask(Math.abs(du - bay.w / 2), 0.06, px), lineMask(Math.abs(dv - (y0 + (y1 - y0) * 0.68)), 0.06, px));
            const f = 1 + bay.tone * 2 * p.glassVariation + ((dv - y0) / (y1 - y0) - 0.5) * 0.5;
            r = gr * f * shade;
            g = gg * f * shade;
            b = gb * f * shade;
            if (bay.lit) glow = p.litLevel * inner * (0.55 + 0.45 * mid) * (1 - mull);
            glass *= 1 - mull;
            r += (0.2 - r) * mull;
            g += (0.2 - g) * mull;
            b += (0.21 - b) * mull;
          } else {
            const s = Math.abs(mod(dv, 0.16) / 0.16 - 0.5) * 2;
            dark *= shade * (0.4 + 0.5 * s);
            h += s * 0.3;
          }
        }
      } else if (!inBand) {
        const third = fh * 0.5 + (bay.tone > 0 ? 0.45 : -0.35);
        const hj = lineMask(Math.abs(dv - third), 0.018, px);
        dark *= 1 - hj * 0.35;
        h -= hj * 0.4;
      }
      const s1 = periodicNoise(nu * 90, nv * 4, 90, p.seed + 51) * 0.6 + periodicNoise(nu * 240, nv * 8, 240, p.seed + 53) * 0.4;
      const streak = smooth(0.5, 0.85, s1) * p.streak * (0.4 + 0.6 * (inBand ? 1 : Math.exp(-(fh - dv) / 1.4)));
      dark *= 1 - streak * 0.5;
      const t = clamp01(p.tintAmount * (0.6 + bay.tone * 0.6 + (big - 0.5) * 1.4));
      const val = clamp01(a) * dark;
      const wr = val * (1 + (tr - 1) * t);
      const wg = val * (1 + (tg - 1) * t);
      const wb = val * (1 + (tb - 1) * t);
      const useGlass = r !== 1 || g !== 1 || b !== 1;
      if (useGlass) {
        rough = p.roughGlass + (p.roughPanel - p.roughGlass) * (1 - glass);
        metal = p.metalPanel + (p.metalGlass - p.metalPanel) * glass;
      }
      L.height[idx] = h;
      L.write(idx, useGlass ? r : wr, useGlass ? g : wg, useGlass ? b : wb, rough, metal, glow);
    }
    if ((y & 7) === 7) yield;
  }
}

// 色盲模式的配色與模擬（M5-07，資料 + 純函式）。
// - CVD_PALETTES：每種模式的稀有度色、狀態色（警示／危險／良好／護盾）與命中色；「關」就是各系統原本的顏色，不在這裡。
// - simulateCvd：Machado、Oliveira、Fernandes（2009）嚴重度 1.0 的矩陣（線性 sRGB）。
// - deltaE：CIELAB（D65）歐氏距離；測試用它核對每種模式在自己的模擬下，稀有度與狀態色兩兩分得開。
// 配色原則：紅綠色盲只剩「藍—黃」與明度可用，稀有度改成白、淡藍、藍、深紫、黃、橙；藍黃色盲用「紅—青」與明度。
import type { ColorBlindMode } from '@/core/accessibilitySettings';
import type { RarityId } from '@/loot/tables/rarity';
import { parseHex, type Rgb } from '@/ui/readability';

export type CvdKind = Exclude<ColorBlindMode, 'off'>;

export interface CvdPalette {
  rarity: Record<RarityId, string>;
  /** HUD 與選單的狀態色。 */
  state: { warn: string; danger: string; good: string; shield: string };
  /** 命中標記與傷害數字：一般、爆頭、擊殺。 */
  hit: { hit: string; crit: string; kill: string };
}

export const CVD_PALETTES: Readonly<Record<CvdKind, CvdPalette>> = {
  deutan: {
    rarity: { common: '#eef2f6', uncommon: '#8fd0ff', rare: '#2f7dff', epic: '#7a4fd0', legendary: '#ffd21f', prototype: '#d9730a' },
    state: { warn: '#ffd84a', danger: '#ff9a5c', good: '#cdeaff', shield: '#76b6ff' },
    hit: { hit: '#ffffff', crit: '#ffd23a', kill: '#ff7a2a' },
  },
  protan: {
    rarity: { common: '#eef2f6', uncommon: '#8fd0ff', rare: '#3f8cff', epic: '#6b45b5', legendary: '#ffd21f', prototype: '#e88a2a' },
    state: { warn: '#ffd84a', danger: '#ff9a5c', good: '#cdeaff', shield: '#76b6ff' },
    hit: { hit: '#ffffff', crit: '#ffd23a', kill: '#ff7a2a' },
  },
  tritan: {
    rarity: { common: '#eef2f6', uncommon: '#3fd6c0', rare: '#1f8fa8', epic: '#9a6a86', legendary: '#ff9aa8', prototype: '#ff3b4a' },
    state: { warn: '#ffdadd', danger: '#ff9698', good: '#5ff0dc', shield: '#52bfdf' },
    hit: { hit: '#ffffff', crit: '#ff9aa8', kill: '#ff3b3b' },
  },
};

export const CVD_MATRICES: Readonly<Record<CvdKind, readonly number[]>> = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

const toLinear = (c: number): number => {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};

/** 模擬色盲看到的顏色（線性 sRGB 0–1）；kind 為 null 時只轉成線性。 */
export function simulateCvd(color: string | Rgb, kind: CvdKind | null): Rgb {
  const rgb = typeof color === 'string' ? parseHex(color) : color;
  const v = rgb.map(toLinear) as [number, number, number];
  if (!kind) return v;
  const m = CVD_MATRICES[kind];
  const row = (i: number): number => Math.min(1, Math.max(0, m[i]! * v[0] + m[i + 1]! * v[1] + m[i + 2]! * v[2]));
  return [row(0), row(3), row(6)];
}

function lab([r, g, b]: Rgb): Rgb {
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** 兩個顏色在某種色覺下的差距（CIELAB ΔE*ab；約 2.3 為剛好可察覺）。 */
export function deltaE(a: string, b: string, kind: CvdKind | null = null): number {
  const p = lab(simulateCvd(a, kind));
  const q = lab(simulateCvd(b, kind));
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** 一組顏色兩兩之間的最小差距。 */
export function minDeltaE(colors: readonly string[], kind: CvdKind | null = null): number {
  let min = Infinity;
  for (let i = 0; i < colors.length; i++) for (let j = i + 1; j < colors.length; j++) min = Math.min(min, deltaE(colors[i]!, colors[j]!, kind));
  return min;
}

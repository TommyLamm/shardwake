// 視覺語言的色差計算（M7-01，純函式）：OKLab 距離 × 100。10 以下在戰鬥中很難分辨；2 左右為剛好可察覺。
// （介面配色沿用 ui/a11y/colorBlind.ts 的 CIELAB deltaE；戰鬥色跨越高飽和的色相，OKLab 比較接近實際感受。）
import { simulateCvd, type CvdKind } from '@/ui/a11y/colorBlind';

export type OkLab = readonly [L: number, a: number, b: number];

export function okLab(color: string, kind: CvdKind | null = null): OkLab {
  const [r, g, b] = simulateCvd(color, kind);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** 兩個顏色的 OKLab 距離 × 100（kind = 在某種色盲模擬下）。 */
export function okDistance(a: string, b: string, kind: CvdKind | null = null): number {
  const p = okLab(a, kind);
  const q = okLab(b, kind);
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

export interface ColorPair<K extends string = string> {
  a: K;
  b: K;
  distance: number;
}

/** 一組具名顏色兩兩之間的距離，由近到遠。 */
export function colorPairs<K extends string>(colors: Readonly<Record<K, string>>, kind: CvdKind | null = null): ColorPair<K>[] {
  const keys = Object.keys(colors) as K[];
  const out: ColorPair<K>[] = [];
  for (let i = 0; i < keys.length; i++)
    for (let j = i + 1; j < keys.length; j++) out.push({ a: keys[i]!, b: keys[j]!, distance: okDistance(colors[keys[i]!], colors[keys[j]!], kind) });
  return out.sort((p, q) => p.distance - q.distance);
}

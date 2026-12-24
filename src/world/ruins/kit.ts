// 遺跡構件的共同型別（M7-04）：每一種構件是一個 RuinDef——預設參數、三角形上限、範圍、透光開口與建構函式。
import type { Rng } from '@/core/Rng';
import type { LightGap } from '@/world/LevelData';
import type { WardenId } from '@/world/glyphs';
import type { Box, RuinMesh } from '@/world/ruins/mesh';

export type RuinValue = number | string | boolean;
export type RuinParams = Readonly<Record<string, RuinValue>>;

export const RUIN_GROUPS = ['arch', 'column', 'vault', 'crown', 'wall', 'stairs', 'ground', 'lattice', 'repair', 'nature', 'colossus'] as const;
export type RuinGroup = (typeof RUIN_GROUPS)[number];
export const GROUP_LABELS: Readonly<Record<RuinGroup, string>> = { arch: '拱', column: '柱', vault: '穹', crown: '牆頂', wall: '牆面', stairs: '階梯', ground: '地面', lattice: '晶格', repair: '修補', nature: '自然', colossus: '巨像' };

export interface RuinContext {
  rng: Rng;
  seed: number;
  biome: string;
  warden: WardenId;
  /** 細節級別（statueDetail）：0 = 剪影、1 = 遠景、2 = 近看。 */
  detail: 0 | 1 | 2;
  /** 鏡像的副本：立體字形要先反過來（貼圖的晶紋帶由 bake 處理）。 */
  mirror: boolean;
  /** 只做一部分（遠景的星盤環要單獨轉動；M7-08）；省略 = 全部。 */
  part?: 'body' | 'ring';
  /** 數量倍率（decorDensity）：葉片、碎石這種散布的小東西。 */
  density: number;
}

export interface RuinDef<P extends RuinParams = RuinParams> {
  kind: string;
  label: string;
  group: RuinGroup;
  /** 一件的三角形上限（密度 ≤ 1；極致的密度 2 另乘散布物）。 */
  limit(p: P, detail: 0 | 1 | 2): number;
  defaults: P;
  /** 可選的字串參數。 */
  options?: Readonly<Partial<Record<keyof P & string, readonly string[]>>>;
  /** 數字參數的範圍（調參面板；[最小, 最大, 步進]）。 */
  ranges?: Readonly<Partial<Record<keyof P & string, readonly [number, number, number]>>>;
  /** 樣品間展示的變化（完整、破損……）。 */
  variants: readonly { label: string; params: Partial<P> }[];
  /** 放得下整件的方塊（構件座標）；任務拼裝與放置檢查用，所以要便宜、寧可大不可小。 */
  bounds(p: P): Box;
  /** 透光的開口（構件座標）。 */
  gaps?(p: P): LightGap[];
  /** 看得出來是軟的或懸空的細物（草、藤、纜線、旗、吊燈）：不受凸出與「能站」的規則限制。 */
  soft?: boolean;
  /** 隨風擺動：往下垂 1 m 擺幾公尺（掛點 = 構件原點的高度；上限 0.3 m）。 */
  sway?: number;
  build(m: RuinMesh, p: P, c: RuinContext): void;
}

/** 具名參數的定義 → 目錄用的一般型別。 */
export function defineRuin<P extends RuinParams>(d: RuinDef<P>): RuinDef {
  return d as unknown as RuinDef;
}

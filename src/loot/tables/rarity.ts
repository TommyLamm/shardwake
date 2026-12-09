// 稀有度資料表（M2-01）：顏色、詞綴欄位數、數值擲骰下限、基礎權重。純資料，調參面板「生成器」可檢視與調整權重。
// 顏色（sRGB）用在槍模發光條、HUD 與之後的光柱（M2-03）；發光強度由 WeaponModelFactory 依 M2-00 定標自動補足（亮度 ≥ Bloom 閾值 × 2）。
// 詞綴（M2-02 填入）：affixSlots 個一般詞綴，legendarySlots 個傳說詞綴；原型武器的專屬詞綴在 uniques.ts。

export type RarityId = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'prototype';

export const RARITY_IDS: readonly RarityId[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'prototype'];

export interface RarityDef {
  id: RarityId;
  /** 顯示名稱（繁體中文）。 */
  name: string;
  /** 0（普通）… 5（原型）：槍模細節量與排序。 */
  tier: number;
  /** 稀有度色（sRGB hex）。 */
  color: string;
  /** 一般詞綴欄位數。 */
  affixSlots: number;
  /** 傳說詞綴欄位數。 */
  legendarySlots: number;
  /** 數值擲骰下限：擲骰值 = floor + (1 − floor) × 亂數（原型武器用固定擲骰，見 uniques.ts）。 */
  rollFloor: number;
  /** 基礎權重（不必合計 100）。 */
  weight: number;
}

export const RARITIES: Record<RarityId, RarityDef> = {
  common: { id: 'common', name: '普通', tier: 0, color: '#d6dde6', affixSlots: 0, legendarySlots: 0, rollFloor: 0, weight: 55 },
  uncommon: { id: 'uncommon', name: '精良', tier: 1, color: '#46e06a', affixSlots: 1, legendarySlots: 0, rollFloor: 0.15, weight: 25 },
  rare: { id: 'rare', name: '稀有', tier: 2, color: '#3d8cff', affixSlots: 2, legendarySlots: 0, rollFloor: 0.3, weight: 12 },
  epic: { id: 'epic', name: '史詩', tier: 3, color: '#a95cff', affixSlots: 3, legendarySlots: 0, rollFloor: 0.45, weight: 6 },
  legendary: { id: 'legendary', name: '傳說', tier: 4, color: '#ff8a1f', affixSlots: 3, legendarySlots: 1, rollFloor: 0.6, weight: 1.8 },
  prototype: { id: 'prototype', name: '原型', tier: 5, color: '#ff3fd2', affixSlots: 0, legendarySlots: 0, rollFloor: 1, weight: 0.2 },
};

export function isRarityId(x: unknown): x is RarityId {
  return typeof x === 'string' && (RARITY_IDS as readonly string[]).includes(x);
}

/** 稀有度的權重比例（0..1；測試與面板用）。 */
export function rarityShares(table: Readonly<Record<RarityId, RarityDef>> = RARITIES): Record<RarityId, number> {
  const total = RARITY_IDS.reduce((s, id) => s + Math.max(0, table[id].weight), 0);
  const out = {} as Record<RarityId, number>;
  for (const id of RARITY_IDS) out[id] = total > 0 ? Math.max(0, table[id].weight) / total : 0;
  return out;
}

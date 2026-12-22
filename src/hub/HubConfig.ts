// 錨點站的數值（M4-02）：商人（軍需官）的庫存、價格與買回，倉庫容量，場景切換。純資料，調參面板「錨點站」可調（不存檔）。
// 價格公式（Vendor.ts）：買價 = 稀有度基礎價 × (1 + perLevel × (等級 − 1)) × （模組 modulePriceScale），四捨五入到 priceRound；
// 賣價 = 買價 × sellRatio；買回價 = 賣出時拿到的晶幣（不隨之後的調參改變）。
import type { RarityId } from '@/loot/tables/rarity';

export interface VendorConfig {
  /** 每次刷新的武器與模組數量。 */
  weaponStock: number;
  moduleStock: number;
  /** 庫存的物品等級：level + [levelOffsetMin, levelOffsetMax]（M5-01 之前沒有玩家等級，先用固定的站內等級）。 */
  level: number;
  levelOffsetMin: number;
  levelOffsetMax: number;
  /** 庫存等級跟著最高已解鎖難度：level + 該難度的等級加成 × 這個比例（M5-03；下一次補貨生效）。 */
  levelFollow: number;
  /** 庫存的稀有度權重（商人不賣普通，原型只來自 Boss 與特殊來源）。 */
  rarityWeights: Record<RarityId, number>;
  /** 各稀有度的基礎買價（等級 1 時，晶幣）。 */
  basePrice: Record<RarityId, number>;
  /** 每提高 1 級，價格 ×(1 + perLevel)。 */
  perLevel: number;
  /** 模組的價格倍率。 */
  modulePriceScale: number;
  /** 賣價 = 買價 × sellRatio。 */
  sellRatio: number;
  /** 價格取整的單位（晶幣）。 */
  priceRound: number;
  /** 買回清單長度（最近賣掉的 N 件）。 */
  buybackSize: number;
  /** 賣出確認的最低稀有度階級（0 普通 … 5 原型；6 = 都不用確認；垃圾不用確認）。 */
  confirmFromTier: number;
  /** 庫存種子的基底（刷新種子 = hash(基底, 任務次數)）。 */
  seed: number;
}

export const VENDOR_CONFIG: VendorConfig = {
  weaponStock: 8,
  moduleStock: 3,
  level: 10,
  levelOffsetMin: -1,
  levelOffsetMax: 2,
  levelFollow: 0.8,
  rarityWeights: { common: 0, uncommon: 48, rare: 34, epic: 14, legendary: 4, prototype: 0 },
  basePrice: { common: 40, uncommon: 110, rare: 280, epic: 700, legendary: 1800, prototype: 4000 },
  perLevel: 0.08,
  modulePriceScale: 0.85,
  sellRatio: 0.25,
  priceRound: 5,
  buybackSize: 10,
  confirmFromTier: 3,
  seed: 0x5a17_0de4,
};

export interface StashConfig {
  /** 倉庫容量（件；武器與模組共用）。 */
  capacity: number;
}

export const STASH_CONFIG: StashConfig = { capacity: 200 };

export interface TravelConfig {
  /** 載入畫面淡入、淡出的時間（秒）。 */
  fadeIn: number;
  fadeOut: number;
  /** 載入畫面最短顯示時間（秒；太快時提示一閃而過看不清楚）。 */
  minShow: number;
  /** 前往訓練室與返回錨點站的終端長按時間（秒；0 = 點按即出發）。 */
  holdTime: number;
}

export const TRAVEL_CONFIG: TravelConfig = { fadeIn: 0.18, fadeOut: 0.3, minShow: 0.6, holdTime: 0.5 };

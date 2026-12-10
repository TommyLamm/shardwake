// 背包與物品介面的數值（M2-05）：分解換算、擊殺時間的參考目標、介面偏好的預設值。純資料，調參面板「背包」可調。
// 背包容量在 loot/Backpack.ts 的 BACKPACK_CONFIG（60；之後的升級加在那裡）。
import type { RarityId } from '@/loot/tables/rarity';

/** 擊殺時間（TTK）的參考目標：各防禦層的量（0 = 沒有這一層）。 */
export interface TtkTarget {
  id: string;
  /** 顯示名稱（繁體中文）。 */
  name: string;
  shield: number;
  armor: number;
  hull: number;
}

export interface SalvageConfig {
  /** 各稀有度分解得到的晶核碎片（等級 1 時）。 */
  shards: Record<RarityId, number>;
  /** 每提高 1 級，碎片 ×(1 + perLevel)。 */
  perLevel: number;
  /** 分解（沒有標記垃圾的物品）需要再按一次確認的最低稀有度階級（0 = 全部要確認；6 = 都不用）。 */
  confirmFromTier: number;
}

export interface InventoryConfig {
  salvage: SalvageConfig;
  /** 擊殺時間的參考目標（依序顯示）。 */
  ttkTargets: TtkTarget[];
  /** 擊殺時間的上限（s）：超過時顯示「> 上限」（例如完全打不動的組合）。 */
  ttkCap: number;
  /** 二次確認按鈕的有效時間（s）。 */
  confirmWindow: number;
}

export const INVENTORY_CONFIG: InventoryConfig = {
  salvage: {
    shards: { common: 1, uncommon: 3, rare: 8, epic: 20, legendary: 45, prototype: 90 },
    perLevel: 0.04,
    confirmFromTier: 3,
  },
  // 與訓練場防禦層假人同一個量級（M2-02：護盾 800、裝甲 800、三層 500 + 500 + 機體 1000）。
  ttkTargets: [
    { id: 'hull', name: '機體', shield: 0, armor: 0, hull: 1000 },
    { id: 'shield', name: '護盾', shield: 1000, armor: 0, hull: 0 },
    { id: 'armor', name: '裝甲', shield: 0, armor: 1000, hull: 0 },
    { id: 'layered', name: '三層', shield: 500, armor: 500, hull: 1000 },
  ],
  ttkCap: 99,
  confirmWindow: 4,
};

/** 參考目標的組成文字（例如「機體 1000；三層 護盾 500＋裝甲 500＋機體 1000」）。 */
export function ttkTargetsText(targets: readonly TtkTarget[] = INVENTORY_CONFIG.ttkTargets): string {
  return targets
    .map((tg) => {
      const parts: string[] = [];
      if (tg.shield > 0) parts.push(`護盾 ${tg.shield}`);
      if (tg.armor > 0) parts.push(`裝甲 ${tg.armor}`);
      if (tg.hull > 0) parts.push(`機體 ${tg.hull}`);
      return parts.length === 1 && tg.name === parts[0]!.split(' ')[0] ? parts[0]! : `${tg.name} ${parts.join('＋')}`;
    })
    .join('；');
}

/** 一件物品分解得到的晶核碎片。 */
export function salvageShards(rarity: RarityId, itemLevel: number, cfg: Readonly<SalvageConfig> = INVENTORY_CONFIG.salvage): number {
  const base = cfg.shards[rarity] ?? 0;
  const lvl = Math.max(1, Math.floor(Number.isFinite(itemLevel) ? itemLevel : 1));
  return Math.max(0, Math.round(base * (1 + Math.max(0, cfg.perLevel) * (lvl - 1))));
}

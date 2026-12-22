// 工坊製作的費用（M5-03）。調參面板「工坊」可調（不存檔）。
//
// 費用 = 比例 × 該稀有度的基準 × 等級倍率 × 次數倍率：
// - 晶幣的基準與等級倍率用軍需官的買價公式（VENDOR_CONFIG.basePrice、perLevel），碎片用分解公式（INVENTORY_CONFIG.salvage）。
// - 次數倍率 = 1 + countGrowth × min(改造次數, countCap)：重鑄與注入每做一次就變貴；強化不看次數（每一級各自計價後加總）。
// - 強化每一級的晶幣比例必須大於賣價增加的比例（perLevel × sellRatio = 2%），碎片比例必須大於分解增加的比例（4%），
//   所以「買 → 強化 → 賣」與「強化 → 分解」都不會賺（tests/difficulty-endgame.test.ts 逐級檢查）。
import type { ConfigSchema } from '@/debug/DebugPanel';

export interface CraftConfig {
  /** 重鑄、注入：晶幣與碎片的比例。 */
  rerollCredits: number;
  rerollShards: number;
  infuseCredits: number;
  infuseShards: number;
  /** 強化每一級：晶幣與碎片的比例。 */
  enhanceCredits: number;
  enhanceShards: number;
  countGrowth: number;
  countCap: number;
  /** 強化上限 = baseLevel + 最高已解鎖難度的等級加成（不超過物品等級上限）。 */
  baseLevel: number;
  /** 晶幣費用取整的單位。 */
  creditRound: number;
}

export const CRAFT_CONFIG: CraftConfig = {
  rerollCredits: 0.25,
  rerollShards: 0.6,
  infuseCredits: 0.4,
  infuseShards: 1,
  enhanceCredits: 0.25,
  enhanceShards: 0.6,
  countGrowth: 0.35,
  countCap: 20,
  baseLevel: 10,
  creditRound: 5,
};

export const CRAFT_PANEL: ConfigSchema<CraftConfig> = {
  rerollCredits: { label: '重鑄晶幣比例', min: 0, max: 2, step: 0.01 },
  rerollShards: { label: '重鑄碎片比例', min: 0, max: 5, step: 0.05 },
  infuseCredits: { label: '注入晶幣比例', min: 0, max: 2, step: 0.01 },
  infuseShards: { label: '注入碎片比例', min: 0, max: 5, step: 0.05 },
  enhanceCredits: { label: '強化每級晶幣比例', min: 0.03, max: 1, step: 0.01, description: '低於 0.02 時強化後轉賣會賺錢' },
  enhanceShards: { label: '強化每級碎片比例', min: 0.05, max: 2, step: 0.01 },
  countGrowth: { label: '每次改造加價', min: 0, max: 2, step: 0.05 },
  countCap: { label: '加價次數上限', min: 0, max: 100, step: 1 },
  baseLevel: { label: '強化上限基準等級', min: 1, max: 50, step: 1 },
  creditRound: { label: '晶幣取整', min: 1, max: 100, step: 1 },
};

// 終局的設定資料（M5-03）：難度解鎖與深潛。調參面板「終局」可調（不存檔）。
//
// 深潛（delve）：每一層是一個普通任務（同一套 MissionFlow：主要目標 → Boss → 撤離），層數沒有上限。
// - 強度：血量與傷害倍率 = 1 + gain × x ÷ (x + half)，x = 層數 − 1。嚴格遞增、收斂到 1 + gain，任何層數都是有限值。
// - 獎勵：經驗與晶幣倍率用同一種曲線（收斂到 1 + rewardGain）；晶幣與碎片先放進獎金池，撤離時才發放。
// - 修飾詞：第 2 層起每層加入一個，最多同時 maxModifiers 個，之後每層換掉最舊的一個。沒有「限時」（高層數血量高，限時會變成無法完成）。
// - 同時敵人數只由難度表的 pressure 決定，不隨層數增加（效能與可讀性）。
import type { ConfigSchema } from '@/debug/DebugPanel';
import type { ModifierId, ObjectiveKind } from '@/missions/flow/config';

export interface DelveConfig {
  /** 已解鎖幾個難度後開放（4 = 完成難度 3 之後；舊存檔直接開放）。 */
  unlockTiers: number;
  healthGain: number;
  /** Boss 的血量增益：比一般敵人小，避免深層的 Boss 戰只是變長（estimateBossClearTime；見 endgame/balance.ts 的 Boss 表）。 */
  bossHealthGain: number;
  damageGain: number;
  rewardGain: number;
  /** 曲線到達一半增益的層數（x = half 時增加 gain ÷ 2）。 */
  half: number;
  maxModifiers: number;
  /** 每層的碎片（物品等級 1、第 1 層；依物品等級與層數倍率增加）。 */
  shardsPerLayer: number;
  shardsPerLevel: number;
}

export interface EndgameConfig {
  delve: DelveConfig;
}

export const ENDGAME_CONFIG: EndgameConfig = {
  delve: { unlockTiers: 4, healthGain: 2, bossHealthGain: 0.5, damageGain: 0.8, rewardGain: 2.5, half: 10, maxModifiers: 3, shardsPerLayer: 30, shardsPerLevel: 0.04 },
};

/** 深潛會輪到的修飾詞與目標。 */
export const DELVE_MODIFIERS: readonly ModifierId[] = ['lowGravity', 'eliteSurge', 'shieldBoost', 'frenzy', 'attrition'];
export const DELVE_OBJECTIVES: readonly ObjectiveKind[] = ['exterminate', 'uplink', 'cores', 'assassinate', 'boss'];

export const DELVE_PANEL: ConfigSchema<DelveConfig> = {
  unlockTiers: { label: '開放所需難度數', min: 1, max: 10, step: 1 },
  healthGain: { label: '血量增益（收斂）', min: 0, max: 10, step: 0.1 },
  bossHealthGain: { label: 'Boss 血量增益（收斂）', min: 0, max: 10, step: 0.1 },
  damageGain: { label: '傷害增益（收斂）', min: 0, max: 5, step: 0.05 },
  rewardGain: { label: '獎勵增益（收斂）', min: 0, max: 10, step: 0.1 },
  half: { label: '半增益層數', min: 1, max: 100, step: 1 },
  maxModifiers: { label: '同時修飾詞上限', min: 0, max: 5, step: 1 },
  shardsPerLayer: { label: '每層碎片', min: 0, max: 1000, step: 5 },
  shardsPerLevel: { label: '碎片每級加成', min: 0, max: 0.5, step: 0.01 },
};

// 任務獎勵（M4-05）：任務終端的預估獎勵與結算的經驗、晶幣。純函式。
// - 完成：經驗 = (基礎 + Boss + 擊毀 × 每擊毀) × 目標倍率 × 難度倍率 × (1 + 修飾詞加成) × 重生扣減；晶幣 = (基礎 + Boss) × 同樣的倍率。
// - 失敗與放棄：沒有完成獎勵（經驗與晶幣都是 0）；任務中拾取的物品與晶幣照常保留（已經在背包裡）。
// - M5-01：擊毀與階段目標的經驗在任務中就先發放，完成時只補「這裡算出的經驗 − 已發放」，所以這裡的數字就是整場的總經驗；
//   失敗與放棄時已發放的保留（progression/MissionXp.ts）。
import { PROGRESSION_CONFIG } from '@/progression/config';
import { MISSION_FLOW_CONFIG, modifierBonus, type MissionFlowConfig, type MissionSelection } from '@/missions/flow/config';

export type MissionResult = 'success' | 'failed' | 'abandoned';

export interface RewardBreakdown {
  xp: number;
  credits: number;
  /** 倍率（顯示用）：目標、難度、修飾詞（1 + 加成）、重生扣減。 */
  objectiveMult: number;
  difficultyMult: number;
  modifierMult: number;
  lifeFactor: number;
  /** 深潛的層數倍率（只有深潛才有）。 */
  depthMult?: number;
}

function difficultyMult(cfg: MissionFlowConfig, difficulty: number): number {
  const t = cfg.rewards.difficulty;
  if (t.length === 0) return 1;
  return t[Math.max(0, Math.min(t.length - 1, Math.round(difficulty)))] ?? 1;
}

/** 倍率（不含重生扣減）。 */
export function rewardMultipliers(sel: Readonly<MissionSelection>, cfg: MissionFlowConfig = MISSION_FLOW_CONFIG): { objective: number; difficulty: number; modifier: number } {
  return { objective: cfg.rewards.objective[sel.objective] ?? 1, difficulty: difficultyMult(cfg, sel.difficulty), modifier: 1 + modifierBonus(sel.modifiers, cfg.modifiers) };
}

/** 任務終端的預估獎勵（完成、沒有重生；擊毀數用 expectedKills 估計）。 */
export function estimateReward(sel: Readonly<MissionSelection>, expectedKills: number, cfg: MissionFlowConfig = MISSION_FLOW_CONFIG): RewardBreakdown {
  return computeReward(sel, { result: 'success', kills: expectedKills, respawnsUsed: 0, bossDefeated: true }, cfg);
}

export interface RewardInput {
  result: MissionResult;
  kills: number;
  respawnsUsed: number;
  bossDefeated: boolean;
  /** 深潛的層數倍率（M5-03；省略 = 1）。 */
  depthMult?: number;
}

export function computeReward(sel: Readonly<MissionSelection>, input: Readonly<RewardInput>, cfg: MissionFlowConfig = MISSION_FLOW_CONFIG): RewardBreakdown {
  const r = cfg.rewards;
  const m = rewardMultipliers(sel, cfg);
  const lifeFactor = Math.max(r.minLifeFactor, 1 - r.perRespawnPenalty * Math.max(0, input.respawnsUsed));
  const out: RewardBreakdown = { xp: 0, credits: 0, objectiveMult: m.objective, difficultyMult: m.difficulty, modifierMult: m.modifier, lifeFactor };
  const depth = input.depthMult ?? 1;
  if (depth !== 1) out.depthMult = depth;
  if (input.result !== 'success') return out;
  const mult = m.objective * m.difficulty * m.modifier * lifeFactor * depth;
  const boss = input.bossDefeated ? 1 : 0;
  out.xp = Math.round((r.baseXp + boss * r.bossXp + Math.max(0, Math.min(input.kills, PROGRESSION_CONFIG.live.killCap)) * r.xpPerKill) * mult);
  // 晶幣取整到 5（與軍需官的價格一致）。
  out.credits = Math.round(((r.baseCredits + boss * r.bossCredits) * mult) / 5) * 5;
  return out;
}

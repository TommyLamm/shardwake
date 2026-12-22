// 敵人難度倍率（M3-02）與難度表（M3-03）：同一份 EnemyDef 在不同難度下的血量（防禦層與機體）、傷害、移動速度、反應時間、精準度（散布）。
// 生成時依難度階級取一組倍率當作敵人數值（ai/EnemyStats.ts）的基礎值（之後改難度只影響新生成的敵人）。預警時間不隨難度縮短（閃避的公平性）。
// M3-03 擴充成「難度表」：每一階另有敵人等級加成（掉落物品等級）、精英比例與詞綴數上限、遭遇戰預算與壓力上限的倍率；
// 遭遇戰（encounters/）依選擇的難度讀這張表。M5-03 的難度階級與任務修飾詞擴充這張表並改由任務設定傳入。
import type { ConfigSchema } from '@/debug/DebugPanel';

export interface EnemyScale {
  /** 護盾、裝甲、機體的倍率。 */
  health: number;
  /** 傷害倍率（投射物、範圍、近戰）。 */
  damage: number;
  /** 移動速度倍率。 */
  speed: number;
  /** 反應時間倍率（越小越快發現玩家）。 */
  reaction: number;
  /** 散布倍率（越小越準）。 */
  spread: number;
}

export interface DifficultyTier extends EnemyScale {
  name: string;
  /** 敵人等級加成（M3-03：掉落的物品等級 = 關卡等級 + 這個值）。 */
  levelBonus: number;
  /** 遭遇戰中每個可當精英的敵人成為精英的機率（M3-03）。 */
  eliteChance: number;
  /** 精英詞綴數的範圍（1–3）。 */
  eliteAffixMin: number;
  eliteAffixMax: number;
  /** 遭遇戰預算倍率（敵人數量）。 */
  budget: number;
  /** 導演的同時壓力上限倍率。 */
  pressure: number;
}

export interface EnemyDifficultyConfig {
  tiers: DifficultyTier[];
}

export const ENEMY_DIFFICULTY: EnemyDifficultyConfig = {
  tiers: [
    { name: '標準', health: 1, damage: 1, speed: 1, reaction: 1, spread: 1, levelBonus: 0, eliteChance: 0.06, eliteAffixMin: 1, eliteAffixMax: 1, budget: 1, pressure: 1 },
    { name: '困難', health: 1.35, damage: 1.2, speed: 1.05, reaction: 0.85, spread: 0.8, levelBonus: 3, eliteChance: 0.12, eliteAffixMin: 1, eliteAffixMax: 2, budget: 1.2, pressure: 1.15 },
    { name: '專家', health: 1.8, damage: 1.45, speed: 1.1, reaction: 0.72, spread: 0.65, levelBonus: 6, eliteChance: 0.2, eliteAffixMin: 1, eliteAffixMax: 2, budget: 1.4, pressure: 1.3 },
    { name: '大師', health: 2.4, damage: 1.75, speed: 1.15, reaction: 0.6, spread: 0.5, levelBonus: 10, eliteChance: 0.3, eliteAffixMin: 2, eliteAffixMax: 3, budget: 1.6, pressure: 1.45 },
    // M5-03：難度 5–10（索引 4–9）。血量 = 物品等級加成的武器傷害成長（1.07^levelBonus）再多一些；傷害配合護盾容量的成長溫和增加；
    // 敵人數量（budget、pressure）只小幅增加，難度來自精英、血量與傷害，效能不隨難度失控。
    { name: '夢魘', health: 3.3, damage: 2, speed: 1.17, reaction: 0.57, spread: 0.47, levelBonus: 14, eliteChance: 0.34, eliteAffixMin: 2, eliteAffixMax: 3, budget: 1.65, pressure: 1.5 },
    { name: '深淵', health: 4.5, damage: 2.25, speed: 1.19, reaction: 0.54, spread: 0.44, levelBonus: 18, eliteChance: 0.38, eliteAffixMin: 2, eliteAffixMax: 3, budget: 1.7, pressure: 1.54 },
    { name: '裂隙', health: 6.5, damage: 2.5, speed: 1.21, reaction: 0.51, spread: 0.42, levelBonus: 23, eliteChance: 0.42, eliteAffixMin: 2, eliteAffixMax: 3, budget: 1.75, pressure: 1.58 },
    { name: '湮滅', health: 9.4, damage: 2.75, speed: 1.23, reaction: 0.48, spread: 0.4, levelBonus: 28, eliteChance: 0.46, eliteAffixMin: 2, eliteAffixMax: 3, budget: 1.8, pressure: 1.62 },
    { name: '虛空', health: 14.4, damage: 3, speed: 1.25, reaction: 0.46, spread: 0.38, levelBonus: 34, eliteChance: 0.5, eliteAffixMin: 2, eliteAffixMax: 3, budget: 1.85, pressure: 1.66 },
    { name: '終焉', health: 22, damage: 3.3, speed: 1.27, reaction: 0.44, spread: 0.36, levelBonus: 40, eliteChance: 0.55, eliteAffixMin: 2, eliteAffixMax: 3, budget: 1.9, pressure: 1.7 },
  ],
};

export const DIFFICULTY_TIER_PANEL: ConfigSchema<DifficultyTier> = {
  name: { label: '名稱', readonly: true },
  health: { label: '血量倍率', min: 0.1, max: 60, step: 0.05 },
  damage: { label: '傷害倍率', min: 0.1, max: 10, step: 0.05 },
  speed: { label: '速度倍率', min: 0.5, max: 2, step: 0.01 },
  reaction: { label: '反應時間倍率', min: 0.1, max: 3, step: 0.01 },
  spread: { label: '散布倍率', min: 0, max: 3, step: 0.01 },
  levelBonus: { label: '敵人等級加成', min: 0, max: 50, step: 1, description: '掉落物品等級 = 關卡等級 + 這個值' },
  eliteChance: { label: '精英比例', min: 0, max: 1, step: 0.01, description: '遭遇戰中每個敵人成為精英的機率' },
  eliteAffixMin: { label: '精英詞綴（最少）', min: 1, max: 3, step: 1 },
  eliteAffixMax: { label: '精英詞綴（最多）', min: 1, max: 3, step: 1 },
  budget: { label: '遭遇戰預算倍率', min: 0.2, max: 5, step: 0.05 },
  pressure: { label: '壓力上限倍率', min: 0.2, max: 5, step: 0.05 },
};

/** 難度階級 → 該階的難度表列（超出範圍時夾住；沒有任何階級時回傳 null）。 */
export function difficultyTier(level: number, cfg: Readonly<EnemyDifficultyConfig> = ENEMY_DIFFICULTY): DifficultyTier | null {
  const n = cfg.tiers.length;
  if (n === 0) return null;
  return cfg.tiers[clampTierIndex(level, n)]!;
}

/** 介面上的難度：數字（索引 0 → 1）加名稱，例如「2 困難」（M5-03）。 */
export function difficultyLabel(level: number, cfg: Readonly<EnemyDifficultyConfig> = ENEMY_DIFFICULTY): string {
  const t = difficultyTier(level, cfg);
  return t ? `${clampTierIndex(level, cfg.tiers.length) + 1} ${t.name}` : String(level + 1);
}

/** 難度階級夾到 0..n−1 的整數（NaN → 0）。 */
export function clampTierIndex(level: number, n = ENEMY_DIFFICULTY.tiers.length): number {
  return Math.max(0, Math.min(Math.max(0, n - 1), Math.round(Number.isFinite(level) ? level : 0)));
}

/** 難度階級 → 倍率（超出範圍時夾住；寫入 out）。 */
export function difficultyScale(level: number, cfg: Readonly<EnemyDifficultyConfig> = ENEMY_DIFFICULTY, out: EnemyScale = unitScale()): EnemyScale {
  const t = difficultyTier(level, cfg);
  out.health = t ? Math.max(0.01, t.health) : 1;
  out.damage = t ? Math.max(0, t.damage) : 1;
  out.speed = t ? Math.max(0.1, t.speed) : 1;
  out.reaction = t ? Math.max(0.01, t.reaction) : 1;
  out.spread = t ? Math.max(0, t.spread) : 1;
  return out;
}

export function unitScale(): EnemyScale {
  return { health: 1, damage: 1, speed: 1, reaction: 1, spread: 1 };
}

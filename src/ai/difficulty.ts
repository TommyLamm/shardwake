// 敵人難度倍率（M3-02）：同一份 EnemyDef 在不同難度下的血量（防禦層與機體）、傷害、移動速度、反應時間、精準度（散布）。
// 生成時依難度階級取一組倍率存在 Enemy.scale（之後改難度只影響新生成的敵人）。預警時間不隨難度縮短（閃避的公平性）。
// M3-02 由調參面板「AI/難度」選階級；M5-03 的難度階級與任務修飾詞改由任務設定傳入 EnemyManager.spawn 的 difficulty。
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
}

export interface EnemyDifficultyConfig {
  tiers: DifficultyTier[];
}

export const ENEMY_DIFFICULTY: EnemyDifficultyConfig = {
  tiers: [
    { name: '標準', health: 1, damage: 1, speed: 1, reaction: 1, spread: 1 },
    { name: '困難', health: 1.35, damage: 1.2, speed: 1.05, reaction: 0.85, spread: 0.8 },
    { name: '專家', health: 1.8, damage: 1.45, speed: 1.1, reaction: 0.72, spread: 0.65 },
    { name: '大師', health: 2.4, damage: 1.75, speed: 1.15, reaction: 0.6, spread: 0.5 },
  ],
};

export const DIFFICULTY_TIER_PANEL: ConfigSchema<DifficultyTier> = {
  name: { label: '名稱', readonly: true },
  health: { label: '血量倍率', min: 0.1, max: 10, step: 0.05 },
  damage: { label: '傷害倍率', min: 0.1, max: 10, step: 0.05 },
  speed: { label: '速度倍率', min: 0.5, max: 2, step: 0.01 },
  reaction: { label: '反應時間倍率', min: 0.1, max: 3, step: 0.01 },
  spread: { label: '散布倍率', min: 0, max: 3, step: 0.01 },
};

/** 難度階級 → 倍率（超出範圍時夾住；寫入 out）。 */
export function difficultyScale(level: number, cfg: Readonly<EnemyDifficultyConfig> = ENEMY_DIFFICULTY, out: EnemyScale = unitScale()): EnemyScale {
  const n = cfg.tiers.length;
  const t = n > 0 ? cfg.tiers[Math.max(0, Math.min(n - 1, Math.round(Number.isFinite(level) ? level : 0)))]! : null;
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

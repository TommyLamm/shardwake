// 生成器的共用參數（M2-01）：物品等級曲線、等級範圍。敵人血量（M3）使用同一條曲線（levelScale），讓擊殺時間維持穩定。

export interface LootConfig {
  /** 物品等級範圍。 */
  minLevel: number;
  maxLevel: number;
  /** 傷害 = 基礎 × growth^(等級 − 1)。 */
  damageGrowth: number;
}

export const LOOT_CONFIG: LootConfig = {
  minLevel: 1,
  maxLevel: 50,
  damageGrowth: 1.07,
};

/** 等級倍率：growth^(level − 1)（等級夾在範圍內）。 */
export function levelScale(level: number, cfg: Readonly<LootConfig> = LOOT_CONFIG): number {
  return cfg.damageGrowth ** (clampLevel(level, cfg) - 1);
}

export function clampLevel(level: number, cfg: Readonly<LootConfig> = LOOT_CONFIG): number {
  if (!Number.isFinite(level)) return cfg.minLevel;
  return Math.min(cfg.maxLevel, Math.max(cfg.minLevel, Math.round(level)));
}

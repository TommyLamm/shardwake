// 等級與技能的設定（M5-01）：經驗曲線、即時經驗、技能點、重置價格。全部集中在這裡，調參面板「等級與技能」可調。
//
// 經驗曲線：從等級 L 升到 L+1 需要 round(base + linear × (L−1) + quad × (L−1)²)，取整到 round。
// 預設值讓標準難度的一場任務（約 1500 經驗）從 1 級升到 3 級，滿級共約 10 萬經驗（標準約 68 場、困難約 46 場）。
import type { ConfigSchema } from '@/debug/DebugPanel';

export interface XpCurveConfig {
  base: number;
  linear: number;
  quad: number;
  /** 取整單位。 */
  round: number;
}

export interface ProgressionConfig {
  /** 等級上限（之後可擴充；滿級後的經驗保留，提高上限後自動換成等級）。 */
  maxLevel: number;
  /** 每升一級的技能點。 */
  pointsPerLevel: number;
  curve: XpCurveConfig;
  /** 任務中即時發放的經驗（完成時從任務獎勵扣除，不重複計算；失敗與放棄時保留）。 */
  live: {
    /** 每個任務最多即時計入幾次擊毀（會無限生成的敵人不能拿來刷）。 */
    killCap: number;
    /** 完成主要目標、擊敗 Boss 時先發的經驗。 */
    primaryXp: number;
    bossXp: number;
  };
  /** 重置價格（晶幣）= base + perLevel × 等級。 */
  respec: { base: number; perLevel: number };
}

/** 等級的絕對上限（設定與存檔修復用；避免損壞的值讓迴圈跑太久）。 */
export const LEVEL_HARD_CAP = 100;
/** 經驗的絕對上限（損壞的值、溢位）。 */
export const XP_HARD_CAP = 1e9;

export const PROGRESSION_CONFIG: ProgressionConfig = {
  maxLevel: 30,
  pointsPerLevel: 1,
  curve: { base: 400, linear: 110, quad: 6, round: 10 },
  live: { killCap: 80, primaryXp: 150, bossXp: 100 },
  respec: { base: 100, perLevel: 60 },
};

export const PROGRESSION_PANEL: ConfigSchema<ProgressionConfig> = {
  maxLevel: { label: '等級上限', min: 2, max: LEVEL_HARD_CAP, step: 1 },
  pointsPerLevel: { label: '每級技能點', min: 1, max: 5, step: 1 },
};
export const XP_CURVE_PANEL: ConfigSchema<XpCurveConfig> = {
  base: { label: '基礎經驗', min: 1, max: 5000, step: 10 },
  linear: { label: '每級增加', min: 0, max: 2000, step: 5 },
  quad: { label: '二次項', min: 0, max: 200, step: 0.5 },
  round: { label: '取整單位', min: 1, max: 100, step: 1 },
};
export const LIVE_XP_PANEL: ConfigSchema<ProgressionConfig['live']> = {
  killCap: { label: '每場即時擊毀上限', min: 0, max: 500, step: 5 },
  primaryXp: { label: '主要目標經驗', min: 0, max: 2000, step: 10 },
  bossXp: { label: '擊敗 Boss 經驗', min: 0, max: 2000, step: 10 },
};
export const RESPEC_PANEL: ConfigSchema<ProgressionConfig['respec']> = {
  base: { label: '重置基礎價格', min: 0, max: 10000, step: 10 },
  perLevel: { label: '每級價格', min: 0, max: 1000, step: 5 },
};

export function maxLevelOf(cfg: Readonly<ProgressionConfig> = PROGRESSION_CONFIG): number {
  const m = Math.floor(cfg.maxLevel);
  return Number.isFinite(m) ? Math.max(1, Math.min(LEVEL_HARD_CAP, m)) : 1;
}

/** 從 level 升到 level + 1 需要的經驗（至少 1；不受等級上限影響）。 */
export function xpToNext(level: number, cfg: Readonly<ProgressionConfig> = PROGRESSION_CONFIG): number {
  const k = Math.max(0, level - 1);
  const c = cfg.curve;
  const unit = c.round > 0 ? c.round : 1;
  const v = Math.round((c.base + c.linear * k + c.quad * k * k) / unit) * unit;
  return Number.isFinite(v) ? Math.max(1, v) : 1;
}

/** 從 1 級升到 level 的累計經驗。 */
export function xpForLevel(level: number, cfg: Readonly<ProgressionConfig> = PROGRESSION_CONFIG): number {
  let sum = 0;
  for (let l = 1; l < Math.min(level, LEVEL_HARD_CAP); l++) sum += xpToNext(l, cfg);
  return sum;
}

/** 重置技能的價格（晶幣）。 */
export function respecCost(level: number, cfg: Readonly<ProgressionConfig> = PROGRESSION_CONFIG): number {
  const v = Math.round(cfg.respec.base + cfg.respec.perLevel * Math.max(1, level));
  return Number.isFinite(v) ? Math.max(0, v) : 0;
}

// 敵人數值（M3-03）：每個敵人一個 StatAggregator（M2-06，與玩家數值同一套「基礎 → 裝備 → 技能 → 增益」計算）。
//
// - 基礎值：難度倍率（ai/difficulty.ts；health／damage／speed／reaction／spread），其他倍率基礎值 1、armorFromHull 基礎值 0。
// - gear 層：生成時的固定修正（分裂子體的血量與大小）。
// - buff 層：精英效果（elites/：精英本身的血量與傷害加成、每個詞綴一個來源、狂暴等觸發型效果另一個來源）。
//   M5-03 的難度修飾詞與 M5-04 的變體也寫在這裡。
// Enemy 生成時依最終值建立防禦層（health × 各層倍率；armorFromHull 把機體的一部分加成裝甲層），
// 之後每次修正改變（revision 遞增）就重新整理 Enemy.scale（傷害、速度、反應、散布、冷卻立即生效）。
import { StatAggregator, type StatMod, type StatRule } from '@/stats/StatAggregator';
import type { EnemyScale } from '@/ai/difficulty';

export const ENEMY_STAT_IDS = [
  /** 全部防禦層與機體的倍率（難度）。 */
  'health',
  /** 各層額外倍率。 */
  'shield',
  'armor',
  'hull',
  /** 機體 × 這個值加到裝甲層（堅甲；沒有裝甲的敵人也會有）。 */
  'armorFromHull',
  'damage',
  'speed',
  'reaction',
  'spread',
  /** 攻擊冷卻倍率（越小越頻繁）。 */
  'cooldown',
  /** 轉向速度倍率。 */
  'turnRate',
  /** 外觀與受擊範圍的大小倍率。 */
  'size',
] as const;

export type EnemyStatId = (typeof ENEMY_STAT_IDS)[number];
export type EnemyStats = StatAggregator<EnemyStatId>;
export type EnemyStatMod = StatMod<EnemyStatId>;

export const ENEMY_STAT_RULES: Partial<Record<EnemyStatId, StatRule>> = {
  health: { min: 0.01 },
  speed: { min: 0.1, max: 4 },
  reaction: { min: 0.05 },
  cooldown: { min: 0.1 },
  turnRate: { min: 0.1 },
  size: { min: 0.3, max: 3 },
};

export const ENEMY_STAT_NAMES: Record<EnemyStatId, string> = {
  health: '血量',
  shield: '護盾',
  armor: '裝甲',
  hull: '機體',
  armorFromHull: '附加裝甲（× 機體）',
  damage: '傷害',
  speed: '速度',
  reaction: '反應時間',
  spread: '散布',
  cooldown: '攻擊冷卻',
  turnRate: '轉向速度',
  size: '大小',
};

/** 建立敵人數值（基礎值讀 scale；scale 物件之後不應再被修改）。 */
export function createEnemyStats(base: Readonly<EnemyScale>): EnemyStats {
  return new StatAggregator<EnemyStatId>({
    keys: ENEMY_STAT_IDS,
    base: (key) => {
      switch (key) {
        case 'health':
          return base.health;
        case 'damage':
          return base.damage;
        case 'speed':
          return base.speed;
        case 'reaction':
          return base.reaction;
        case 'spread':
          return base.spread;
        case 'armorFromHull':
          return 0;
        default:
          return 1;
      }
    },
    rules: ENEMY_STAT_RULES,
    defaultRule: { min: 0 },
  });
}

/** 防禦層的初始值（def 的基礎值 × 數值）。 */
export function enemyDefensePools(
  defense: Readonly<{ shield: number; armor: number; hull: number }>,
  stats: EnemyStats,
): { shield: number; armor: number; hull: number } {
  const hs = stats.get('health');
  const hull = defense.hull * hs * stats.get('hull');
  return {
    shield: defense.shield * hs * stats.get('shield'),
    armor: defense.armor * hs * stats.get('armor') + hull * stats.get('armorFromHull'),
    hull,
  };
}

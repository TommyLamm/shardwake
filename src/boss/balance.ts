// Boss 的平衡工具（M3-04）：通關時間估算模型（設定血量用）與勝利掉落的擲骰（傳說機率、專屬原型）。純函式，可無頭測試。
import type { BossDef } from '@/boss/BossDef';
import { phaseThreshold } from '@/boss/BossDef';
import { LAYER_MULTIPLIERS } from '@/combat/DamagePipeline';
import type { Rng } from '@/core/Rng';

export interface ClearTimeEstimate {
  /** 各階段的輸出時間（s，不含演出）。 */
  phases: number[];
  /** 開場與轉換的演出時間（s，Boss 無敵）。 */
  staging: number;
  /** 總時間（s）。 */
  total: number;
}

/**
 * 估算通關時間：參考裝備的持續 DPS × 各階段有效輸出比例 × 部位倍率 × 防禦層倍率（動能）。
 * 第三階段（核心循環）：暴露比例 × 命中核心比例的時間打弱點（爆頭倍率 × 弱點倍率），其餘時間只有機體倍率。
 * healthMult：難度血量倍率；dpsMult：裝備強度（1 = 參考裝備）。
 */
export function estimateBossClearTime(def: Readonly<BossDef>, healthMult = 1, dpsMult = 1): ClearTimeEstimate {
  const m = def.timeModel;
  const d = def.defense;
  const total = (d.shield + d.armor + d.hull) * healthMult;
  const out: number[] = [];
  let prev = 1;
  def.phases.forEach((p, i) => {
    const th = phaseThreshold(def, i);
    const hp = Math.max(0, prev - th) * total;
    prev = th;
    // 這個階段主要打在哪一層（以門檻判斷）：護盾、裝甲或機體。
    const layer = p.until === 'shield' ? 'shield' : p.until === 'armor' ? 'armor' : typeof p.until === 'number' ? 'hull' : 'hull';
    const layerMult = LAYER_MULTIPLIERS.kinetic[layer];
    const uptime = m.uptime[i] ?? 0.5;
    let mult: number;
    if (p.coreCycle) {
      const c = p.coreCycle;
      const cycle = c.closed + c.opening + c.open + c.closing;
      const coreFrac = (c.open / Math.max(1e-6, cycle)) * m.coreHitRate;
      mult = coreFrac * m.critMult * p.weakMult + (1 - coreFrac) * p.bodyMult;
    } else mult = (1 - m.weakShare) * p.bodyMult + m.weakShare * m.critMult * p.weakMult;
    const dps = m.referenceDps * dpsMult * uptime * mult * layerMult;
    out.push(dps > 0 ? hp / dps : Infinity);
  });
  const staging = def.intro.duration + def.transition.duration * Math.max(0, def.phases.length - 1);
  return { phases: out, staging, total: out.reduce((a, b) => a + b, 0) + staging };
}

export interface BossLootRoll {
  /** 額外的傳說武器（M2-03 掉落表的 boss 來源之外）。 */
  legendary: boolean;
  /** 專屬原型武器。 */
  unique: boolean;
}

/** 勝利掉落的額外擲骰（基本掉落走 M2-03 的 boss 來源：保證史詩、3–5 把武器）。 */
export function rollBossLoot(def: Readonly<BossDef>, rng: Rng): BossLootRoll {
  return { legendary: rng.chance(def.loot.legendaryChance), unique: rng.chance(def.loot.uniqueChance) };
}

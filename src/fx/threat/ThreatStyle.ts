// 預警的外觀數值（M7-19）。形狀的大小一律由判定算出，這裡只放線寬、透明度、亮度與上限。
import type { ConfigSchema } from '@/debug/DebugPanel';

export interface ThreatStyle {
  /** 齒框的寬度（m；遠處至少 FRAME_MIN_PIXELS px）、外緣外側的深色墊底寬度（m）、離地高度（m；低、中畫質的平面）。 */
  frameWidth: number;
  underlay: number;
  lift: number;
  /** 危險區內的深色底、已填滿部分的紅色不透明度。 */
  baseAlpha: number;
  fillAlpha: number;
  /** 邊線的亮度（Bloom 閾值的倍數）。 */
  glow: number;
  /** 較晚生效的攻擊：填滿的亮度倍率（最先生效的是 1）。 */
  laterDim: number;
  /** 蓄力光的最大半徑（m）；射線的寬度（m）、鎖定後的倍率、最長距離（m）。 */
  chargeRadius: number;
  beamWidth: number;
  beamLockMult: number;
  beamRange: number;
  /** 臨界（最後這個比例）亮度跳一階；0 = 減少閃光：改成邊框加粗。 */
  flashFraction: number;
  /** 同時最多幾個威脅；超過時從最遠的開始省略（所以 40 m 以外的一定先省略）。 */
  maxThreats: number;
  /** 常駐的機關邊線（熔融、墜落區、孢子霧）：顯示距離（m）、靠近幾公尺時加亮。 */
  hazardRange: number;
  nearBoost: number;
}

export const THREAT_STYLE: ThreatStyle = {
  frameWidth: 0.3,
  underlay: 0.12,
  lift: 0.045,
  baseAlpha: 0.34,
  fillAlpha: 0.42,
  glow: 0.75,
  laterDim: 0.5,
  chargeRadius: 0.42,
  beamWidth: 0.05,
  beamLockMult: 2.6,
  beamRange: 80,
  flashFraction: 0.2,
  maxThreats: 48,
  hazardRange: 32,
  nearBoost: 1.5,
};

export const THREAT_PANEL: ConfigSchema<ThreatStyle> = {
  frameWidth: { label: '齒框寬 m', min: 0.05, max: 1, step: 0.01 },
  underlay: { label: '外側墊底寬 m', min: 0, max: 0.5, step: 0.01 },
  lift: { label: '離地高度 m（低、中畫質）', min: 0, max: 0.3, step: 0.005 },
  baseAlpha: { label: '深色底不透明度', min: 0, max: 0.9, step: 0.01 },
  fillAlpha: { label: '填滿不透明度', min: 0, max: 0.9, step: 0.01 },
  glow: { label: '邊線亮度', min: 0, max: 6, step: 0.1 },
  laterDim: { label: '較晚生效的亮度倍率', min: 0.1, max: 1, step: 0.05 },
  chargeRadius: { label: '蓄力光半徑 m', min: 0.05, max: 2, step: 0.01 },
  beamWidth: { label: '瞄準線寬 m', min: 0.005, max: 0.5, step: 0.005 },
  beamLockMult: { label: '鎖定後寬度倍率', min: 1, max: 6, step: 0.1 },
  beamRange: { label: '瞄準線最長 m', min: 5, max: 200, step: 1 },
  flashFraction: { label: '臨界加亮（0 = 改成加粗）', min: 0, max: 0.8, step: 0.01 },
  maxThreats: { label: '同時最多幾個', min: 8, max: 48, step: 1 },
  hazardRange: { label: '機關邊線距離 m', min: 5, max: 80, step: 1 },
  nearBoost: { label: '靠近加亮距離 m', min: 0, max: 6, step: 0.1 },
};

// 位置效用評分（M3-01）：交戰時從一組候選位置（目標周圍一圈、自己附近）選出最好的位置。
// 特徵由呼叫端用物理與導航算好（PositionFeatures），這裡只負責打分（純函式，可測試）。
//   分數 = 距離適合度 × range + 視線 × los + 掩體 × cover + 側翼 × flank + 遠離 × away
//        − 移動距離 × travel − 擁擠 × crowd
// 三種用途的權重（attack／cover／retreat）由 EnemyDef.brain 的 coverWeight、flankWeight、losWeight 組出。
import type { BrainDef } from '@/ai/EnemyDef';

export interface PositionFeatures {
  /** 候選位置到目標（玩家）的水平距離（m）。 */
  distToTarget: number;
  /** 從候選位置看得到目標（眼睛 → 玩家）。 */
  hasLos: boolean;
  /** 從目標看過來時身體被擋住（掩體）。 */
  covered: boolean;
  /** 側翼角（度）：0 = 在玩家正前方，180 = 在玩家正後方。 */
  flankDeg: number;
  /** 從目前位置過去的距離（m）。 */
  travel: number;
  /** 到最近同伴（或同伴的目標位置）的距離（m）。 */
  nearestAlly: number;
}

export interface UtilityWeights {
  preferredMin: number;
  preferredMax: number;
  range: number;
  los: number;
  cover: number;
  flank: number;
  /** 偏好遠離目標（撤退）。 */
  away: number;
  /** 每公尺移動距離的扣分。 */
  travel: number;
  crowd: number;
  /** 同伴在這個距離內才算擁擠（m）。 */
  crowdRadius: number;
}

/** 距離適合度：在 [min, max] 內為 1，外面依距離線性下降（每超出 range 寬度降 1，最低 0）。 */
export function rangeFitness(d: number, min: number, max: number): number {
  if (d >= min && d <= max) return 1;
  const width = Math.max(2, max - min);
  const off = d < min ? min - d : d - max;
  return Math.max(0, 1 - off / width);
}

export function scorePosition(f: Readonly<PositionFeatures>, w: Readonly<UtilityWeights>): number {
  let s = rangeFitness(f.distToTarget, w.preferredMin, w.preferredMax) * w.range;
  s += (f.hasLos ? 1 : 0) * w.los;
  s += (f.covered ? 1 : 0) * w.cover;
  s += Math.min(1, Math.max(0, f.flankDeg / 120)) * w.flank;
  s += Math.min(1, f.distToTarget / 40) * w.away;
  s -= f.travel * w.travel;
  if (f.nearestAlly < w.crowdRadius) s -= (1 - f.nearestAlly / Math.max(1e-3, w.crowdRadius)) * w.crowd;
  return s;
}

/** attack 交戰位置、cover 掩體、retreat 撤退或保持距離、relocate 射擊後換位（M3-02：偏好離開目前位置）。 */
export type PositionMode = 'attack' | 'cover' | 'retreat' | 'relocate';

/** 依用途組出權重（out 重複使用）。 */
export function utilityWeights(mode: PositionMode, b: Readonly<BrainDef>, out: UtilityWeights = createWeights()): UtilityWeights {
  out.preferredMin = b.preferredMin;
  out.preferredMax = b.preferredMax;
  out.crowdRadius = 4;
  out.crowd = 1.2;
  out.travel = 0.03;
  out.away = 0;
  switch (mode) {
    case 'attack':
      out.range = 1.5;
      out.los = 1.2 * b.losWeight;
      out.cover = 0.4 * b.coverWeight;
      out.flank = 0.8 * b.flankWeight;
      break;
    case 'cover':
      // 掩體：身體被擋住最重要，距離放寬到偏好距離附近，靠近一點的掩體比較好（移動扣分加重）。
      out.range = 0.6;
      out.los = 0;
      out.cover = 2.5;
      out.flank = 0.2 * b.flankWeight;
      out.travel = 0.08;
      break;
    case 'relocate':
      // 換位：和交戰一樣重視距離與視線，但移動距離不扣分（候選點已排除太近的位置）。
      out.range = 1.5;
      out.los = 1.4 * b.losWeight;
      out.cover = 0.6 * b.coverWeight;
      out.flank = 0.4 * b.flankWeight;
      out.travel = 0;
      break;
    case 'retreat':
      out.range = 0;
      out.los = -0.5;
      out.cover = 1.5;
      out.flank = 0;
      out.away = 2;
      out.travel = 0.02;
      break;
  }
  return out;
}

export function createWeights(): UtilityWeights {
  return { preferredMin: 0, preferredMax: 0, range: 0, los: 0, cover: 0, flank: 0, away: 0, travel: 0, crowd: 0, crowdRadius: 4 };
}

/** 側翼角：玩家朝向（yaw）與「玩家 → 候選位置」水平方向的夾角（度）。 */
export function flankAngleDeg(targetYaw: number, tx: number, tz: number, px: number, pz: number): number {
  const dx = px - tx;
  const dz = pz - tz;
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return 0;
  const fx = -Math.sin(targetYaw);
  const fz = -Math.cos(targetYaw);
  const c = Math.min(1, Math.max(-1, (dx * fx + dz * fz) / l));
  return (Math.acos(c) * 180) / Math.PI;
}

// 每週挑戰（M5-03）：以 UTC 週（週一 00:00 UTC 換週）為種子產生固定任務，所有玩家同一週拿到同一張圖、同樣的生態區、目標與修飾詞。
// 時鐘由呼叫端注入；只在本機記錄本週最佳時間（endgame.weekly）。獎勵與一般任務相同，沒有額外獎勵。
import { Rng, hashSeed } from '@/core/Rng';
import { MODIFIER_IDS, OBJECTIVE_KINDS, type MissionSelection } from '@/missions/flow/config';
import { BIOME_IDS, DEFAULT_BIOME } from '@/world/rooms/biomes';

const DAY_MS = 86_400_000;
/** 固定難度（索引 2 = 難度 3）：需要先解鎖。 */
export const WEEKLY_DIFFICULTY = 2;
export const WEEKLY_MODIFIERS = 2;

export interface WeeklyChallenge {
  week: number;
  seed: number;
  selection: MissionSelection;
  /** 下次換週的時間（ms，UTC）。 */
  endsAt: number;
}

/** UTC 週序號（1970-01-05 週一起為第 1 週；時鐘不合法或在 1970 以前時為 0）。 */
export function weekIndex(now: number): number {
  return Number.isFinite(now) && now > 0 ? Math.floor((Math.floor(now / DAY_MS) + 3) / 7) : 0;
}

export function weeklyChallenge(now: number): WeeklyChallenge {
  const week = weekIndex(now);
  const rng = new Rng(hashSeed(`shardwake:weekly:${week}`));
  const seed = rng.nextUint32();
  const objective = rng.pick(OBJECTIVE_KINDS.filter((k) => k !== 'boss')) ?? 'exterminate';
  const modifiers = rng.shuffle([...MODIFIER_IDS]).slice(0, WEEKLY_MODIFIERS);
  // 最後才抽：同一週的種子、目標與修飾詞不受生態區數量影響。
  const biome = rng.pick(BIOME_IDS) ?? DEFAULT_BIOME;
  return { week, seed, selection: { biome, difficulty: WEEKLY_DIFFICULTY, objective, modifiers }, endsAt: ((week + 1) * 7 - 3) * DAY_MS };
}

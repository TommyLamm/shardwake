// 任務之間的變化（M6-04）：挑下一個種子時，試幾個候選，選和最近幾場任務重複最少的那張地圖。
// 比較的是「房型」：鏡像算同一種，四個生態區共用的骨架也算同一種（換了外觀，動線還是一樣）。
// 只影響任務終端給的下一個種子；同一個種子產生的地圖永遠相同，玩家輸入的種子也不會被換掉。
import { baseRoomId } from '@/world/rooms/mirror';
import { SHARED_PREFIX, SHARED_ROOM_KEYS } from '@/world/rooms/shared/params';

export const VARIETY_CONFIG = {
  /** 每次試幾個候選種子。 */
  candidates: 6,
  /** 記得最近幾場（越近權重越高）。 */
  memory: 4,
  /** 入口重複的加權：一進場就看得到。 */
  entryWeight: 3,
};

const SHAPES: ReadonlyMap<string, string> = new Map(Object.values(SHARED_PREFIX).flatMap((p) => SHARED_ROOM_KEYS.map((k) => [`${p}-${k}`, `shared-${k}`] as const)));

/** 模組 id → 房型。 */
export function roomShape(moduleId: string): string {
  const base = baseRoomId(moduleId);
  return SHAPES.get(base) ?? base;
}

/** 一張地圖和最近幾場的重複程度（0 = 完全不同）。rooms[0] 是入口；recent[0] 是最近一場。 */
export function repetition(rooms: readonly string[], recent: readonly (readonly string[])[], entryWeight = VARIETY_CONFIG.entryWeight): number {
  let score = 0;
  recent.forEach((past, i) => {
    const seen = new Set(past);
    const w = 1 / (i + 1);
    rooms.forEach((r, k) => {
      if (seen.has(r)) score += w * (k === 0 && past[0] === r ? entryWeight : 1);
    });
  });
  return score;
}

/** 重複最少的候選（同分取前面的）。 */
export function leastRepeated<T>(candidates: readonly T[], roomsOf: (c: T) => readonly string[], recent: readonly (readonly string[])[]): T {
  let best = candidates[0] as T;
  let score = Infinity;
  for (const c of candidates) {
    const s = repetition(roomsOf(c), recent);
    if (s < score) [best, score] = [c, s];
  }
  return best;
}

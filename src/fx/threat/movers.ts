// 移動平台往哪裡走、多久後停（M7-19）；時間的算法和 hazards/MoverSystem.ts 的 moverFraction 相同。純函式。
import type { MoverMarker } from '@/hazards/gardenHazards';

/** 停靠前幾秒換燈號（s）。 */
export const MOVER_TURN = 1;

const _h = { back: false, left: 0 };

/** 目前（或停靠後接著）往 to（false）還是往 from（true）走；left = 幾秒後停靠（停著時是 0）。回傳的物件會重複使用。 */
export function moverHeading(m: Readonly<Pick<MoverMarker, 'travel' | 'dwell' | 'phase'>>, clock: number): { back: boolean; left: number } {
  const half = m.travel + m.dwell;
  const cycle = half * 2;
  let t = (clock + m.phase * cycle) % cycle;
  if (t < 0) t += cycle;
  _h.back = t >= half;
  if (_h.back) t -= half;
  _h.left = t < m.dwell ? 0 : half - t;
  return _h;
}

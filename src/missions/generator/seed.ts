// 任務種子（M4-04）：32 位元無號整數，顯示成 8 位十六進位（中間一個連字號，例如 1A2B-3C4D）方便分享。
// 解析接受 1–8 位十六進位（大小寫、連字號、空白都可以）；其他格式回傳 null（呼叫端改用預設，不讓啟動失敗）。
import { Rng } from '@/core/Rng';

export const MISSION_HASH_KEY = 'mission';

/** 種子 → 「1A2B-3C4D」。 */
export function formatSeed(seed: number): string {
  const hex = (seed >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

/** 種子 → 關卡 id 用的 8 位十六進位（小寫）。 */
export function seedKey(seed: number): string {
  return (seed >>> 0).toString(16).padStart(8, '0');
}

/** 「1A2B-3C4D」「1a2b3c4d」「ff」→ 數字；格式錯誤 → null。 */
export function parseSeed(text: string | null | undefined): number | null {
  if (typeof text !== 'string') return null;
  const s = text.replace(/[\s-]/g, '');
  if (!/^[0-9a-fA-F]{1,8}$/.test(s)) return null;
  const n = Number.parseInt(s, 16);
  return Number.isFinite(n) && n >= 0 && n <= 0xffffffff ? n >>> 0 : null;
}

/** 下一個種子（調參面板「下一個種子」；由目前種子衍生，不用 Math.random 或時間）。 */
export function nextSeed(seed: number): number {
  return new Rng((seed ^ 0x6d15_51a7) >>> 0).nextUint32();
}

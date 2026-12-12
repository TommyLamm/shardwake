// Boss 戰紀錄（M3-04）：挑戰次數、擊敗次數、最快時間、最高難度、第一次擊敗時間。存在存檔的 bosses 欄位（save/schema.ts）。
import { emptyBossRecord, type BossRecord } from '@/save/schema';

export class BossRecords {
  /** id → 紀錄（讀檔時整份換掉；不認得的 Boss id 也保留）。 */
  records: Record<string, BossRecord> = {};

  get(id: string): BossRecord {
    let r = this.records[id];
    if (!r) {
      r = emptyBossRecord();
      this.records[id] = r;
    }
    return r;
  }

  /** 查詢（不建立）。 */
  peek(id: string): Readonly<BossRecord> | null {
    return this.records[id] ?? null;
  }

  /** 開始挑戰：回傳第幾次。 */
  attempt(id: string): number {
    const r = this.get(id);
    r.attempts++;
    return r.attempts;
  }

  /** 擊敗：回傳是否刷新最快時間。 */
  victory(id: string, time: number, tier: number, now: number): boolean {
    const r = this.get(id);
    r.kills++;
    if (!(r.firstClearAt > 0)) r.firstClearAt = now;
    r.highestTier = Math.max(r.highestTier, Math.max(0, Math.round(tier)) + 1);
    const best = r.bestTime <= 0 || time < r.bestTime;
    if (best && time > 0) r.bestTime = time;
    return best;
  }

  /** 讀檔：複製一份（不和存檔資料共用物件）。 */
  load(records: Readonly<Record<string, BossRecord>> | undefined): void {
    const out: Record<string, BossRecord> = {};
    for (const [id, r] of Object.entries(records ?? {})) out[id] = { ...r, extra: { ...r.extra } };
    this.records = out;
  }

  /** 存檔：複製一份。 */
  save(): Record<string, BossRecord> {
    const out: Record<string, BossRecord> = {};
    for (const [id, r] of Object.entries(this.records)) out[id] = { ...r, extra: { ...r.extra } };
    return out;
  }
}

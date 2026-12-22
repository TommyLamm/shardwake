// 終局進度（M5-03；存檔參與者 'endgame'）：難度解鎖與深潛紀錄。
// - 解鎖：在已解鎖的最高難度完成任務（或深潛的一層）→ 解鎖下一級。新存檔只有難度 1；沒有 endgame 欄位的舊存檔有難度 1–4（save/schema.ts）。
// - 只限制任務終端與深潛；訓練場、Boss 終端、調參面板與 #mission= 除錯路由不受限制。
// - M5-05 的排行榜讀 deepest（最深完成層數）與 deepestTier（當時的難度索引）。
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';
import { cloneSelection, type MissionSelection } from '@/missions/flow/config';
import { emptyEndgame, type SaveData, type SavedEndgame } from '@/save/schema';
import type { SaveParticipant } from '@/save/SaveSystem';

function copy(e: Readonly<SavedEndgame>): SavedEndgame {
  return {
    unlocked: e.unlocked,
    delve: { ...e.delve, extra: { ...e.delve.extra } },
    weekly: e.weekly ? { ...e.weekly, extra: { ...e.weekly.extra } } : null,
    extra: { ...e.extra },
  };
}

export class EndgameProgress {
  private state: SavedEndgame = emptyEndgame();
  /** 每次改變遞增（存檔觸發）。 */
  version = 0;

  /** 已解鎖的難度數（夾在難度表範圍內，至少 1）。 */
  get unlocked(): number {
    return Math.max(1, Math.min(ENEMY_DIFFICULTY.tiers.length, this.state.unlocked));
  }

  get delve(): Readonly<SavedEndgame['delve']> {
    return this.state.delve;
  }

  get deepest(): number {
    return this.state.delve.deepest;
  }

  get weekly(): Readonly<SavedEndgame['weekly']> {
    return this.state.weekly;
  }

  isUnlocked(difficulty: number): boolean {
    return difficulty >= 0 && difficulty < this.unlocked;
  }

  /** 選到未解鎖的難度 → 最高的已解鎖難度。 */
  clampDifficulty(difficulty: number): number {
    const d = Number.isFinite(difficulty) ? Math.round(difficulty) : 0;
    return Math.max(0, Math.min(this.unlocked - 1, d));
  }

  clampSelection(sel: Readonly<MissionSelection>): MissionSelection {
    return { ...cloneSelection(sel), difficulty: this.clampDifficulty(sel.difficulty) };
  }

  /** 完成某個難度：是目前最高的已解鎖難度時解鎖下一級，回傳新解鎖的難度索引（沒有時 null）。 */
  complete(difficulty: number): number | null {
    if (difficulty !== this.unlocked - 1 || this.unlocked >= ENEMY_DIFFICULTY.tiers.length) return null;
    this.state.unlocked = this.unlocked + 1;
    this.version++;
    return this.state.unlocked - 1;
  }

  /** 除錯與測試：直接設定已解鎖的難度數。 */
  unlock(count: number): void {
    this.state.unlocked = Math.max(1, Math.min(ENEMY_DIFFICULTY.tiers.length, Math.round(count)));
    this.version++;
  }

  recordDive(): void {
    this.state.delve.dives++;
    this.version++;
  }

  /** 完成一層；回傳是否刷新最深紀錄（同層數、較高難度也算）。 */
  recordLayer(layer: number, difficulty: number): boolean {
    const d = this.state.delve;
    const best = layer > d.deepest || (layer === d.deepest && difficulty > d.deepestTier);
    if (best) {
      d.deepest = layer;
      d.deepestTier = difficulty;
      this.version++;
    }
    return best;
  }

  recordDelveEnd(extracted: boolean): void {
    if (extracted) this.state.delve.extracted++;
    else this.state.delve.lost++;
    this.version++;
  }

  /** 每週挑戰完成：同一週留最佳時間，新的一週重新計。回傳是否為本週最佳。 */
  recordWeekly(week: number, time: number): boolean {
    const w = this.state.weekly;
    const t = Math.max(0.1, time);
    const same = w !== null && w.week === week;
    const best = !same || w.bestTime <= 0 || t < w.bestTime;
    this.state.weekly = { week, bestTime: best ? t : w!.bestTime, clears: (same ? w.clears : 0) + 1, extra: w?.extra ?? {} };
    this.version++;
    return best;
  }

  snapshot(): SavedEndgame {
    return copy(this.state);
  }

  restore(e: Readonly<SavedEndgame>): void {
    this.state = copy(e);
    this.version++;
  }
}

export function endgameParticipant(progress: EndgameProgress): SaveParticipant {
  return {
    id: 'endgame',
    write(data: SaveData): void {
      data.endgame = progress.snapshot();
    },
    read(data: Readonly<SaveData>): void {
      progress.restore(data.endgame);
    },
  };
}

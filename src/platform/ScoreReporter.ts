// 深潛排行榜的回報（M5-05）：指標是「完成的最深層數」。規格見平台「帳號成績 SDK 與排行榜」。
//
// - 每一層是平台的一局：進入一層時 startRun，完成且需要回報時 finishRun（分數 = 層數）。不等待網路，失敗不影響遊玩。
// - 什麼時候回報：完成一層而且刷新最深紀錄 → 立刻回報；沒有刷新這個瀏覽器的紀錄（例如紀錄是登入前留下的）→ 這次下潛結束時
//   回報最深的一層。兩者都只在比「這次連線已保存的層數」更深時才送，所以同一個成績不會重複，也不會每層都送。
// - 分數一律來自剛完成的那一層，不讀存檔裡的紀錄（存檔可以匯入、修改）。範圍外的分數不送。
// - 待提交的成績只在記憶體：不寫進 localStorage、不跨帳號、不跨頁面（規格要求）。
// - 用過除錯路由或調參面板（RankGuard）之後，直到重新整理都不回報。
import { LEADERBOARD, PLATFORM_CONFIG, type PlatformConfig } from '@/platform/config';
import { classifyFailure, type PlatformClient } from '@/platform/PlatformClient';

/** 會讓成績不列入排行榜的網址旗標（除錯與開發路由）。 */
export const UNRANKED_FLAGS = ['debug', 'nolock', 'mission', 'biome', 'room', 'training', 'demo', 'cover', 'gallery', 'enemies', 'vfx'] as const;

/** 這次開啟頁面的成績是否可以列入排行榜；一旦擋下就到重新整理為止。 */
export class RankGuard {
  private _reason: string | null = null;
  get reason(): string | null {
    return this._reason;
  }
  block(reason: string): void {
    if (this._reason !== null) return;
    this._reason = reason;
    console.info(`[shardwake] 這次開啟的成績不列入排行榜（${reason}）`);
  }
  checkHash(hash: string, hasFlag: (hash: string, flag: string) => boolean): void {
    const flag = UNRANKED_FLAGS.find((f) => hasFlag(hash, f));
    if (flag) this.block(`#${flag}`);
  }
}

export function isValidScore(score: number): boolean {
  return Number.isSafeInteger(score) && score >= LEADERBOARD.minScore && score <= LEADERBOARD.maxScore;
}

/** 深潛的狀態（endgame.delve 與 endgame.progress 的唯讀視圖）；每畫面傳入，回報器自己找出變化。 */
export interface DelveView {
  state: 'none' | 'layer' | 'choice' | 'over';
  /** 目前這一層（每次進入一層都是新的物件）。 */
  current: Readonly<{ layer: number }> | null;
  /** 這個瀏覽器的最深紀錄。 */
  deepest: number;
}

export type ScoreState = 'idle' | 'sending' | 'saved' | 'preview' | 'retrying' | 'failed' | 'signedOut';

interface Run {
  id: string | null;
  status: 'starting' | 'ready' | 'failed' | 'none';
  attempts: number;
  retryAt: number;
  settled: Promise<void>;
}

interface Job {
  run: Run;
  score: number;
  attempts: number;
  retryAt: number;
}

export interface ScoreReporterOptions {
  client: Pick<PlatformClient, 'startRun' | 'finishRun'>;
  guard: RankGuard;
  now?: () => number;
  config?: PlatformConfig['score'];
  /** 確定保存（saved: true）時呼叫。 */
  onSaved?: (score: number) => void;
}

export class ScoreReporter {
  state: ScoreState = 'idle';
  /** 這次連線已確定保存的最深層數。 */
  reported = 0;
  private layer: DelveView['current'] = null;
  private run: Run | null = null;
  private cleared = false;
  private deepest = 0;
  /** 沒有刷新紀錄、等下潛結束才回報的成績。 */
  private candidate: Job | null = null;
  private job: Job | null = null;
  private busy = false;
  private stopped = false;
  private readonly now: () => number;
  private readonly config: PlatformConfig['score'];

  constructor(private readonly o: ScoreReporterOptions) {
    this.now = o.now ?? (() => Date.now());
    this.config = o.config ?? PLATFORM_CONFIG.score;
  }

  /** 每畫面呼叫。 */
  update(v: Readonly<DelveView>): void {
    if (v.state === 'layer' && v.current && v.current !== this.layer) {
      // 從第 1 層開始 = 新的一次下潛。
      if (v.current.layer <= 1) this.endDive();
      this.layer = v.current;
      this.cleared = false;
      this.run = this.begin();
    } else if (v.state === 'choice' && v.current && v.current === this.layer && !this.cleared) {
      this.cleared = true;
      this.onCleared(v.current.layer, v.deepest === v.current.layer && this.deepest < v.current.layer);
    } else if ((v.state === 'none' || v.state === 'over') && this.layer) {
      this.endDive();
      this.layer = null;
      this.run = null;
    }
    this.deepest = v.deepest;
    this.tick();
  }

  private get blocked(): boolean {
    return this.stopped || this.o.guard.reason !== null;
  }

  private begin(run: Run = { id: null, status: 'none', attempts: 0, retryAt: 0, settled: Promise.resolve() }): Run {
    if (this.blocked) return run;
    run.status = 'starting';
    run.attempts++;
    run.settled = this.o.client.startRun().then(
      (r) => {
        run.id = r?.runId ?? null;
        run.status = run.id === null ? 'none' : 'ready';
      },
      (err: unknown) => {
        const kind = classifyFailure(err);
        if (kind === 'auth') this.signOut();
        // 開始失敗的局沒有可提交的 ID；這一層還在進行時可以再開始一次。
        run.status = kind === 'retry' || kind === 'rate' ? 'failed' : 'none';
        run.retryAt = this.now() + this.config.startRetry;
      },
    );
    return run;
  }

  private onCleared(layer: number, record: boolean): void {
    const run = this.run;
    if (!run || this.blocked || !isValidScore(layer) || layer <= this.reported) return;
    const job: Job = { run, score: layer, attempts: 0, retryAt: 0 };
    if (record) {
      this.candidate = null;
      this.submit(job);
    } else this.candidate = job;
  }

  private endDive(): void {
    const c = this.candidate;
    this.candidate = null;
    if (c && !this.blocked && c.score > this.reported) this.submit(c);
  }

  /** 只留最深的一筆：較深的成績取代還沒送出的較淺成績。 */
  private submit(job: Job): void {
    if (!this.job || this.job.score < job.score) this.job = job;
    this.tick();
  }

  private tick(): void {
    const now = this.now();
    const r = this.run;
    if (r && r.status === 'failed' && !this.cleared && !this.blocked && r.attempts < this.config.startAttempts && now >= r.retryAt) this.begin(r);
    if (this.job && !this.busy && now >= this.job.retryAt) void this.send(this.job);
  }

  private async send(job: Job): Promise<void> {
    this.busy = true;
    try {
      await job.run.settled;
      if (this.blocked || job.run.id === null) {
        this.done(job);
        return;
      }
      this.state = 'sending';
      const res = await this.o.client.finishRun({ runId: job.run.id, score: job.score });
      this.done(job);
      this.reported = Math.max(this.reported, job.score);
      // null = 管理預覽的模擬（或平台已不可用）：不能顯示已保存。
      this.state = res?.saved === true ? 'saved' : 'preview';
      if (res?.saved === true) this.o.onSaved?.(job.score);
    } catch (err) {
      const kind = classifyFailure(err);
      if (kind === 'auth') this.signOut();
      else {
        const delay = kind === 'retry' || kind === 'rate' ? this.config.retryDelays[job.attempts] : undefined;
        if (delay === undefined) {
          this.done(job);
          this.state = 'failed';
        } else {
          // 同一局、同一個分數重試，不會增加紀錄。
          job.attempts++;
          job.retryAt = this.now() + delay;
          this.state = 'retrying';
        }
      }
    } finally {
      this.busy = false;
    }
  }

  private done(job: Job): void {
    if (this.job === job) this.job = null;
  }

  private signOut(): void {
    this.stopped = true;
    this.job = null;
    this.candidate = null;
    this.state = 'signedOut';
  }
}

// 動態解析度（M7-02，選用，預設關閉）：設定「目標幀率」後，在 70–100% 之間調整渲染比例；只改解析度，不改畫質等級（不會重新編譯著色器）。
//
// 判斷依據是最近 60 個畫面：
// - 有 GPU 計時器時用 GPU 時間的平均（去掉最慢的 5%，偶發的停頓不算）。不受螢幕更新率限制，所以看得出餘裕。
// - 沒有時用畫面間隔的 p75。間隔被更新率擋住，看不出餘裕：剛好達標時隔一段時間試著升一階，撐不住就降回來並延長下次嘗試的等待；
//   連降幾階都沒有變快，代表瓶頸不在解析度（處理器，或螢幕更新率本來就低於目標），還原並暫停調整。
// 連續超標 0.5 s 降一階（0.05），連續 3 s 有 20% 以上的餘裕升一階。每次調整都要重新配置緩衝，所以至少隔 2 s，而且有預警（P0）時不調整。
export const TARGET_FPS_OPTIONS = ['off', '60', '90', '120', '144', '160'] as const;
export type TargetFpsOption = (typeof TARGET_FPS_OPTIONS)[number];

/** 設定值 → 目標畫面時間（ms）；'off' 為 null。 */
export function targetFrameMs(option: string): number | null {
  const fps = Number(option);
  return Number.isFinite(fps) && fps > 0 ? 1000 / fps : null;
}

export interface DynamicResolutionConfig {
  /** 倍率範圍與一階的大小（乘在渲染比例上）。 */
  min: number;
  max: number;
  step: number;
  /** 取樣的畫面數，以及開始判斷前至少要有的數量。 */
  window: number;
  minSamples: number;
  /** 連續超標幾秒降一階。 */
  dropAfter: number;
  /** 連續有餘裕幾秒升一階；餘裕 = 低於目標時間的比例。 */
  raiseAfter: number;
  headroom: number;
  /** 兩次調整的最短間隔（秒）。 */
  cooldown: number;
  /** 用畫面間隔判斷時的容許誤差（間隔會在更新週期上下抖動）。 */
  intervalTolerance: number;
  /** 用畫面間隔判斷：達標幾秒後試著升一階；試了撐不住時等待加倍，最長 probeMax 秒。 */
  probeAfter: number;
  probeMax: number;
  /** 達標幾秒後視為這一輪調整已經穩定。 */
  settleAfter: number;
  /** 用畫面間隔判斷：連降幾階都沒有變快（改善低於 uselessGain）就還原，並暫停 pauseAfterUseless 秒。 */
  uselessSteps: number;
  uselessGain: number;
  pauseAfterUseless: number;
}

export const DYNAMIC_RESOLUTION_CONFIG: DynamicResolutionConfig = {
  min: 0.7,
  max: 1,
  step: 0.05,
  window: 60,
  minSamples: 20,
  dropAfter: 0.5,
  raiseAfter: 3,
  headroom: 0.2,
  cooldown: 2,
  intervalTolerance: 0.08,
  probeAfter: 12,
  probeMax: 120,
  settleAfter: 5,
  uselessSteps: 3,
  uselessGain: 0.04,
  pauseAfterUseless: 60,
};

export type TimingSource = 'gpu' | 'interval';

export class DynamicResolution {
  /** 目前的倍率（乘在渲染比例上）。 */
  scale: number;
  /** 調整次數（除錯用）。 */
  changes = 0;
  private samples: Float64Array;
  private sorted: Float64Array;
  private count = 0;
  private head = 0;
  private source: TimingSource = 'interval';
  private over = 0;
  private under = 0;
  private steady = 0;
  private sinceChange = Number.POSITIVE_INFINITY;
  private paused = 0;
  private probeWait: number;
  /** 上一次調整是不是嘗試升階（用畫面間隔判斷時）。 */
  private probing = false;
  /** 連續降階：開始時的倍率與時間、已降幾階。 */
  private dropFrom = 1;
  private dropMetric = 0;
  private drops = 0;

  constructor(readonly config: DynamicResolutionConfig = DYNAMIC_RESOLUTION_CONFIG) {
    this.scale = config.max;
    this.probeWait = config.probeAfter;
    this.samples = new Float64Array(config.window);
    this.sorted = new Float64Array(config.window);
  }

  /** 回到最高倍率並清掉歷史（關閉、換畫質、換關卡）。回傳倍率是否改變。 */
  reset(): boolean {
    const changed = this.scale !== this.config.max;
    this.scale = this.config.max;
    this.sinceChange = Number.POSITIVE_INFINITY;
    this.probeWait = this.config.probeAfter;
    this.paused = 0;
    this.probing = false;
    this.drops = 0;
    this.clearSamples();
    return changed;
  }

  /** 加入一個樣本（ms）。換了來源時重新取樣。 */
  sample(source: TimingSource, ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    if (source !== this.source) {
      this.source = source;
      this.clearSamples();
    }
    this.samples[this.head] = ms;
    this.head = (this.head + 1) % this.samples.length;
    this.count = Math.min(this.count + 1, this.samples.length);
  }

  /** 判斷依據：GPU 時間的平均（去掉最慢的 5%），或畫面間隔的 p75；樣本不足時 null。 */
  get metric(): number | null {
    const n = this.count;
    if (n < Math.min(this.config.minSamples, this.samples.length)) return null;
    const s = this.sorted;
    s.fill(Number.POSITIVE_INFINITY);
    for (let i = 0; i < n; i++) s[i] = this.samples[i]!;
    s.sort();
    if (this.source === 'gpu') {
      const kept = Math.max(1, Math.ceil(n * 0.95));
      let sum = 0;
      for (let i = 0; i < kept; i++) sum += s[i]!;
      return sum / kept;
    }
    return s[Math.min(n - 1, Math.floor(n * 0.75))]!;
  }

  /** 每畫面呼叫。busy = 有預警中的攻擊（只延後調整，照常累計）。回傳倍率是否改變。 */
  update(dt: number, targetMs: number, busy: boolean): boolean {
    const c = this.config;
    this.sinceChange += dt;
    if (this.paused > 0) {
      this.paused -= dt;
      return false;
    }
    const m = this.metric;
    if (m === null) return false;
    const interval = this.source === 'interval';
    const isOver = m > targetMs * (interval ? 1 + c.intervalTolerance : 1);
    const hasRoom = m < targetMs * (1 - c.headroom);
    this.over = isOver ? this.over + dt : 0;
    this.under = hasRoom ? this.under + dt : 0;
    this.steady = isOver ? 0 : this.steady + dt;
    // 穩定一段時間：之後再超標是新的一輪（場景變重），不是上一次降階沒有用，也不是上一次嘗試失敗。
    if (this.steady > c.settleAfter) {
      this.drops = 0;
      if (this.probing) this.probeWait = c.probeAfter;
      this.probing = false;
    }
    if (busy || this.sinceChange < c.cooldown) return false;
    if (this.over >= c.dropAfter) return this.drop(m, interval);
    if (this.scale >= c.max) return false;
    if (this.under >= c.raiseAfter) return this.change(this.scale + c.step, false);
    if (interval && this.steady >= this.probeWait) return this.change(this.scale + c.step, true);
    return false;
  }

  private drop(metric: number, interval: boolean): boolean {
    const c = this.config;
    if (interval && this.probing) this.probeWait = Math.min(c.probeMax, this.probeWait * 2);
    if (this.drops === 0) {
      this.dropFrom = this.scale;
      this.dropMetric = metric;
    }
    // 降了幾階都沒有變快：瓶頸不在解析度，不要白白犧牲畫質。
    if (interval && this.drops >= c.uselessSteps && metric > this.dropMetric * (1 - c.uselessGain)) {
      this.paused = c.pauseAfterUseless;
      this.drops = 0;
      return this.change(this.dropFrom, false);
    }
    if (this.scale <= c.min + 1e-9) return false;
    const n = this.drops + 1;
    const changed = this.change(this.scale - c.step, false);
    this.drops = n;
    return changed;
  }

  private change(to: number, probing: boolean): boolean {
    const c = this.config;
    // 對齊到一階的整數倍，避免浮點誤差累積。
    const next = Math.min(c.max, Math.max(c.min, Math.round(to / c.step) * c.step));
    this.over = 0;
    this.under = 0;
    this.steady = 0;
    this.probing = probing;
    this.drops = 0;
    this.sinceChange = 0;
    this.clearSamples();
    if (Math.abs(next - this.scale) < 1e-9) return false;
    this.scale = next;
    this.changes++;
    return true;
  }

  private clearSamples(): void {
    this.count = 0;
    this.head = 0;
    this.over = 0;
    this.under = 0;
    this.steady = 0;
  }
}

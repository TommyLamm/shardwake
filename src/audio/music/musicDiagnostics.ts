// 音樂的離線量測（M5-06）：用 OfflineAudioContext 以遊戲的播放器與音色渲染一段樂曲。
// 回報渲染時間佔音訊長度的比例（音訊執行緒 CPU 佔用的估計：單一執行緒、不含其他音效）、響度與峰值、每半秒的響度（找斷音）。
// 只在瀏覽器使用（調參面板、check:browser 的 music 情境）；不支援 OfflineAudioContext 或它的 suspend（Firefox）時回傳 null。
import type { InstrumentBank } from '@/audio/music/InstrumentBank';
import type { MusicConfig } from '@/audio/music/MusicConfig';
import { MusicPlayer } from '@/audio/music/MusicPlayer';

export interface MusicRenderReport {
  track: string;
  seconds: number;
  notes: number;
  /** 音訊渲染時間 ÷ 音訊長度（%）。 */
  audioCpuPercent: number;
  /** 建立排程（主執行緒）的時間 ÷ 音訊長度（%）。 */
  scheduleCpuPercent: number;
  peakDb: number;
  rmsDb: number;
  /** 每半秒的最小 RMS（dBFS；斷音時會是 -Infinity 或很低）。 */
  quietestDb: number;
}

export interface MusicRenderOptions {
  track: string;
  layer: 'explore' | 'combat' | 'boss';
  variant?: number;
  seconds: number;
}

const toDb = (x: number): number => (x > 0 ? 20 * Math.log10(x) : Number.NEGATIVE_INFINITY);

export async function renderMusic(bank: InstrumentBank, config: MusicConfig, opts: MusicRenderOptions): Promise<MusicRenderReport | null> {
  const g = globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext };
  if (!g.OfflineAudioContext || typeof g.OfflineAudioContext.prototype.suspend !== 'function') return null;
  const sr = 48000;
  const ctx = new g.OfflineAudioContext(2, Math.ceil(opts.seconds * sr), sr);
  const player = new MusicPlayer({
    output: { context: ctx, running: true, bus: () => ctx.destination },
    bank,
    config,
  });
  player.setTrack(opts.track);
  player.setVariant(opts.variant ?? 0);
  player.setLevels(opts.layer === 'boss' ? 0 : 1, opts.layer === 'combat' ? 1 : 0, 1);
  // 與遊戲相同：每次只提前排 lookahead 的長度。一次排完整段的話，還沒開始與已經播完的音每個音訊區塊都要走訪一遍，
  // 量到的是「整段的音數 × 時間」，不是播放時的佔用。離線的時間在 suspend 的時間點停住，排好再繼續。
  let schedule = 0;
  let render = 0;
  let mark = 0;
  const tick = (): void => {
    const t0 = performance.now();
    player.tick();
    schedule += performance.now() - t0;
  };
  tick();
  const step = config.schedule.lookahead * 0.6;
  for (let t = step; t < opts.seconds; t += step) {
    void ctx.suspend(t).then(() => {
      render += performance.now() - mark;
      tick();
      mark = performance.now();
      return ctx.resume();
    });
  }
  mark = performance.now();
  const buf = await ctx.startRendering();
  render += performance.now() - mark;
  let peak = 0;
  let sum = 0;
  let quiet = Number.POSITIVE_INFINITY;
  const win = sr / 2;
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  let acc = 0;
  for (let i = 0; i < L.length; i++) {
    peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
    const e = (L[i]! * L[i]! + R[i]! * R[i]!) / 2;
    sum += e;
    acc += e;
    if ((i + 1) % win === 0) {
      // 開頭半秒是淡入
      if (i >= win) quiet = Math.min(quiet, acc / win);
      acc = 0;
    }
  }
  return {
    track: opts.track,
    seconds: opts.seconds,
    notes: player.stats.notes,
    audioCpuPercent: render / opts.seconds / 10,
    scheduleCpuPercent: schedule / opts.seconds / 10,
    peakDb: toDb(peak),
    rmsDb: toDb(Math.sqrt(sum / L.length)),
    quietestDb: toDb(Math.sqrt(quiet)),
  };
}

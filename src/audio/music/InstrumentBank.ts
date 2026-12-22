// 樂器庫（M5-06）：載入時分段預渲染所有樂器（讓出主執行緒），第一次用到時轉成 AudioBuffer 並釋放樣本。
import { INSTRUMENT_IDS, INSTRUMENTS, pickRoot, rateFor, renderInstrument, type Instrument, type InstrumentId } from '@/audio/music/instruments';

interface Entry {
  def: Instrument;
  gain: number;
  data: (Float32Array | null)[];
  buffers: (AudioBuffer | null)[];
}

export interface BankSample {
  def: Instrument;
  /** 樂器音量（線性）。 */
  gain: number;
  buffer: AudioBuffer;
  rate: number;
}

export interface BankReport {
  samples: number;
  seconds: number;
  bytes: number;
  /** 運算時間（ms，不含讓出的等待）。 */
  ms: number;
}

export class InstrumentBank {
  report: BankReport | null = null;
  private readonly entries = new Map<InstrumentId, Entry>();
  private readonly out: BankSample = { def: INSTRUMENTS.keys, gain: 1, buffer: null as unknown as AudioBuffer, rate: 1 };

  constructor(readonly sampleRate: number) {}

  get ready(): boolean {
    return this.entries.size === INSTRUMENT_IDS.length;
  }

  private renderOne(id: InstrumentId): void {
    const def: Instrument = INSTRUMENTS[id];
    const data = def.roots.map((r) => renderInstrument(id, r, this.sampleRate));
    this.entries.set(id, { def, gain: Math.pow(10, def.gainDb / 20), data, buffers: data.map(() => null) });
  }

  private finish(ms: number): BankReport {
    let samples = 0;
    let frames = 0;
    for (const e of this.entries.values()) {
      for (let i = 0; i < e.data.length; i++) {
        samples++;
        frames += e.data[i]?.length ?? e.buffers[i]?.length ?? 0;
      }
    }
    return (this.report = { samples, seconds: frames / this.sampleRate, bytes: frames * 4, ms });
  }

  renderSync(): BankReport {
    const t0 = performance.now();
    for (const id of INSTRUMENT_IDS) if (!this.entries.has(id)) this.renderOne(id);
    return this.finish(performance.now() - t0);
  }

  async render(sliceMs = 12): Promise<BankReport> {
    let work = 0;
    let slice = performance.now();
    for (const id of INSTRUMENT_IDS) {
      if (this.entries.has(id)) continue;
      const t = performance.now();
      this.renderOne(id);
      const e = performance.now();
      work += e - t;
      if (e - slice > sliceMs) {
        await new Promise((r) => setTimeout(r, 0));
        slice = performance.now();
      }
    }
    return this.finish(work);
  }

  /** 樣本（測試與離線分析用；已經轉成 AudioBuffer 的回傳 null）。 */
  data(id: InstrumentId, root: number): Float32Array | null {
    return this.entries.get(id)?.data[root] ?? null;
  }

  /** 一個音要用的樣本；回傳的物件重複使用。還沒渲染好時回傳 null。 */
  sample(ctx: BaseAudioContext, id: InstrumentId, midi: number): BankSample | null {
    const e = this.entries.get(id);
    if (!e) return null;
    const i = pickRoot(e.def, midi);
    let buffer = e.buffers[i] ?? null;
    if (!buffer) {
      const d = e.data[i]!;
      buffer = ctx.createBuffer(1, d.length, this.sampleRate);
      buffer.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
      e.buffers[i] = buffer;
      e.data[i] = null;
    }
    this.out.def = e.def;
    this.out.gain = e.gain;
    this.out.buffer = buffer;
    this.out.rate = rateFor(e.def, midi, i);
    return this.out;
  }
}

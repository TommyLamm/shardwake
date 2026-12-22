// 音樂測試用的假 AudioContext（M5-06）：記錄每個音源的開始／停止與增益自動化，並能把錄到的內容混成樣本
// （純 JS，包含分層、樂曲增益與避讓），用來檢查響度、峰值與循環點有沒有斷音。
// 自動化參數依 Web Audio 的規則計算（setValueAtTime、linearRamp、setTargetAtTime、cancelScheduledValues）。

interface ParamEvent {
  type: 'set' | 'ramp' | 'target';
  value: number;
  time: number;
  tau: number;
}

export class TimelineParam {
  events: ParamEvent[] = [];
  constructor(private base = 0) {}
  get value(): number {
    return this.base;
  }
  set value(v: number) {
    this.base = v;
  }
  cancelScheduledValues(t: number): this {
    this.events = this.events.filter((e) => e.time < t);
    return this;
  }
  private add(e: ParamEvent): this {
    if (!Number.isFinite(e.value) || !Number.isFinite(e.time) || e.time < 0) throw new Error(`不合法的自動化 ${JSON.stringify(e)}`);
    let i = this.events.length;
    while (i > 0 && this.events[i - 1]!.time > e.time) i--;
    this.events.splice(i, 0, e);
    return this;
  }
  setValueAtTime(value: number, time: number): this {
    return this.add({ type: 'set', value, time, tau: 0 });
  }
  linearRampToValueAtTime(value: number, time: number): this {
    return this.add({ type: 'ramp', value, time, tau: 0 });
  }
  setTargetAtTime(value: number, time: number, tau: number): this {
    return this.add({ type: 'target', value, time, tau });
  }
  at(t: number): number {
    let v = this.base;
    let prevTime = 0;
    for (let i = 0; i < this.events.length; i++) {
      const e = this.events[i]!;
      const next = this.events[i + 1];
      if (e.type === 'ramp') {
        if (t < e.time) return v + ((e.value - v) * (t - prevTime)) / Math.max(1e-9, e.time - prevTime);
        v = e.value;
      } else {
        if (t < e.time) return v;
        if (e.type === 'set') v = e.value;
        else {
          const until = next ? Math.min(t, next.time) : t;
          v = e.value + (v - e.value) * Math.exp(-(until - e.time) / e.tau);
        }
      }
      prevTime = e.time;
    }
    return v;
  }
}

export class MusicNode {
  outputs: MusicNode[] = [];
  disconnected = false;
  constructor(readonly kind: string) {}
  connect<T>(n: T): T {
    this.outputs.push(n as unknown as MusicNode);
    return n;
  }
  disconnect(): void {
    this.outputs = [];
    this.disconnected = true;
  }
}

class GainN extends MusicNode {
  gain = new TimelineParam(1);
}
class PanN extends MusicNode {
  pan = new TimelineParam(0);
}
class FilterN extends MusicNode {
  type = 'lowpass';
  frequency = new TimelineParam(350);
  Q = new TimelineParam(1);
}

export interface FakeAudioBuffer {
  length: number;
  sampleRate: number;
  duration: number;
  data: Float32Array;
}

export class MusicSource extends MusicNode {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  playbackRate = new TimelineParam(1);
  startedAt = Number.NaN;
  stoppedAt = Number.POSITIVE_INFINITY;
  /** 建立時的輸出路徑（斷開後仍保留，給混音用）。 */
  path: MusicNode[] = [];
  constructor(private readonly ctx: FakeMusicContext) {
    super('source');
  }
  start(t = 0): void {
    if (t < this.ctx.currentTime - 1e-6) this.ctx.late.push(t);
    this.startedAt = t;
    let n: MusicNode | undefined = this.outputs[0];
    while (n) {
      this.path.push(n);
      n = n.outputs[0];
    }
    this.ctx.started.push(this);
  }
  stop(t = 0): void {
    this.stoppedAt = t;
  }
  get envelope(): TimelineParam {
    return (this.path[0] as GainN).gain;
  }
}

export class FakeMusicContext {
  state = 'running';
  currentTime = 0;
  sampleRate = 48000;
  destination = new MusicNode('destination');
  started: MusicSource[] = [];
  /** 排在過去的開始時間（應該永遠是空的）。 */
  late: number[] = [];
  created = 0;
  track<T extends MusicNode>(n: T): T {
    this.created++;
    return n;
  }
  createGain(): GainN {
    return this.track(new GainN('gain'));
  }
  createStereoPanner(): PanN {
    return this.track(new PanN('panner'));
  }
  createBiquadFilter(): FilterN {
    return this.track(new FilterN('filter'));
  }
  createBufferSource(): MusicSource {
    return this.track(new MusicSource(this));
  }
  createBuffer(_ch: number, length: number, sampleRate: number): FakeAudioBuffer & { copyToChannel(d: Float32Array): void } {
    return {
      length,
      sampleRate,
      duration: length / sampleRate,
      data: new Float32Array(0),
      copyToChannel(d: Float32Array) {
        this.data = d;
      },
    };
  }
}

export function asContext(ctx: FakeMusicContext): AudioContext {
  return ctx as unknown as AudioContext;
}

/** 把 [from, to) 秒內的音混成單聲道樣本（聲像忽略；低通忽略）。 */
export function mixdown(ctx: FakeMusicContext, from: number, to: number, sampleRate = 16000): Float32Array {
  const n = Math.round((to - from) * sampleRate);
  const out = new Float32Array(n);
  const BLOCK = 32;
  for (const s of ctx.started) {
    const buf = s.buffer!;
    const rate = s.playbackRate.value;
    const end = Math.min(s.stoppedAt, s.loop ? Number.POSITIVE_INFINITY : s.startedAt + buf.duration / rate);
    if (end <= from || s.startedAt >= to) continue;
    const i0 = Math.max(0, Math.ceil((s.startedAt - from) * sampleRate));
    const i1 = Math.min(n, Math.floor((end - from) * sampleRate));
    const gains = s.path.filter((p) => p.kind === 'gain') as unknown as { gain: TimelineParam }[];
    const step = (buf.sampleRate * rate) / sampleRate;
    for (let b = i0; b < i1; b += BLOCK) {
      const t = from + b / sampleRate;
      let g = 1;
      for (const x of gains) g *= x.gain.at(t);
      if (g < 1e-6) continue;
      const lim = Math.min(i1, b + BLOCK);
      let pos = (t - s.startedAt) * buf.sampleRate * rate;
      for (let i = b; i < lim; i++, pos += step) {
        let j = Math.floor(pos);
        const f = pos - j;
        if (s.loop) j %= buf.length;
        const a = buf.data[j] ?? 0;
        const c = buf.data[s.loop ? (j + 1) % buf.length : j + 1] ?? 0;
        out[i]! += (a + (c - a) * f) * g;
      }
    }
  }
  return out;
}

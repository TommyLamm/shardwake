// 音樂播放器（M5-06）：以 AudioContext 的時間提前排程，循環沒有接縫。
//
// 圖：音符（音源 → 增益）→ 聲像（左／中／右）→ 分層增益 → 樂曲增益（deck）→ 低通 → 情境音量 → 側鏈避讓 → 音樂匯流排（AudioEngine）。
// - 兩個 deck：換曲時舊的淡出、新的從小節（或拍）線開始淡入。每個 deck 的第 n 步時間 = 起點 + n × 步長，不累加誤差；
//   tick() 每畫面把還沒排的步排到「現在 + lookahead」，每一步只排一次。
// - 分層：音量為 0 的分層不排音符；淡入從下一拍開始，已經排過的區間會補排這一層；淡出從下一小節開始，淡完才停止排程。
// - 變奏（Boss 換階段）在下一小節開頭切換，從樂曲開頭重新開始。
// - 主執行緒卡住超過 lookahead 時略過錯過的步（不會一次補播），還在延續的持續音從現在接續。
// - 節點：每個音兩個節點，播完在 tick() 斷開並釋放；同時存在的音有上限（maxVoices），超過就丟棄新的音。
// 亂數（力度、裝飾音）是自己的 Rng，與玩法無關。
import type { InstrumentBank } from '@/audio/music/InstrumentBank';
import type { MusicConfig } from '@/audio/music/MusicConfig';
import { MUSIC_LAYERS, type CompiledTrack, type CompiledVariant, type NoteEvent } from '@/audio/music/MusicFormat';
import { compiledTrack } from '@/audio/music/tracks';
import { Rng } from '@/core/Rng';

/** 播放器需要的輸出（AudioEngine 符合；離線量測與測試可以自己提供）。 */
export interface MusicOutput {
  readonly context: BaseAudioContext | null;
  /** context 正在執行且分頁可見。 */
  readonly running: boolean;
  bus(name: 'music'): AudioNode | null;
}

const LAYER_COUNT = MUSIC_LAYERS.length;
/** 排程的安全邊界（s）：比現在早於這個值的事件視為錯過。 */
const LATE = 0.005;
const MARGIN = 0.03;

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  deck: Deck;
  end: number;
}

interface Deck {
  active: boolean;
  track: CompiledTrack | null;
  variant: number;
  /** 起點（小節線）與之後已經排過的步數；下一步的時間 = base + count × stepDur。 */
  base: number;
  count: number;
  step: number;
  time: number;
  startAt: number;
  stopAt: number;
  loops: number;
  gain: GainNode;
  layerGain: GainNode[];
  lanes: AudioNode[][];
  /** 分層的目標增益、開始與停止排程的時間、已經排到的時間。 */
  level: number[];
  onAt: number[];
  offAt: number[];
  frontier: number[];
}

interface Graph {
  ctx: BaseAudioContext;
  filter: BiquadFilterNode;
  trim: GainNode;
  duck: GainNode;
  decks: [Deck, Deck];
  nodes: number;
}

export interface MusicStats {
  notes: number;
  /** 超過音符上限而丟棄的音。 */
  dropped: number;
  /** 主執行緒卡住而略過的步。 */
  skipped: number;
  steps: number;
  loops: number;
  transitions: number;
  variantChanges: number;
  ducks: number;
  voices: number;
  peakVoices: number;
  /** 目前存在的音訊節點（固定的 + 每個音兩個）。 */
  nodes: number;
  peakNodes: number;
  /** 排程耗時：最近一秒佔用主執行緒的比例（%）、單次最長（ms）、累計（ms）。 */
  cpuPercent: number;
  tickMaxMs: number;
  tickTotalMs: number;
}

export interface MusicPlayerOptions {
  output: MusicOutput;
  bank: InstrumentBank;
  config: MusicConfig;
  seed?: number;
  /** 樂曲查表（測試注入）。 */
  resolve?: (id: string) => CompiledTrack;
  now?: () => number;
}

export class MusicPlayer {
  readonly stats: MusicStats = {
    notes: 0, dropped: 0, skipped: 0, steps: 0, loops: 0, transitions: 0, variantChanges: 0, ducks: 0,
    voices: 0, peakVoices: 0, nodes: 0, peakNodes: 0, cpuPercent: 0, tickMaxMs: 0, tickTotalMs: 0,
  };
  private readonly rng: Rng;
  private readonly resolve: (id: string) => CompiledTrack;
  private readonly clock: () => number;
  private graph: Graph | null = null;
  private current: Deck | null = null;
  private readonly voices: Voice[] = [];
  private enabled = true;
  private wantTrack: string | null = null;
  private urgent = false;
  private wantVariant = 0;
  private readonly wantLevel = [1, 0, 0];
  private moodGain = 1;
  private moodCutoff: number;
  private moodDirty = false;
  private duckDb = 0;
  private duckHoldUntil = -1;
  private windowStart = -1;
  private windowMs = 0;

  constructor(private readonly o: MusicPlayerOptions) {
    this.rng = new Rng(o.seed ?? 'shardwake:music');
    this.resolve = o.resolve ?? compiledTrack;
    this.clock = o.now ?? (() => performance.now());
    this.moodCutoff = o.config.mood.openCutoff;
  }

  // ── 控制（只記下目標，實際排程在 tick）─────────────────

  /** 目標樂曲（null = 停止）。urgent：從下一拍開始並快速淡出舊曲（Boss 戰）。 */
  setTrack(id: string | null, urgent = false): void {
    if (this.wantTrack === id) return;
    this.wantTrack = id;
    this.urgent = urgent;
  }

  /** 三個分層的目標增益（線性，0 = 關閉）。 */
  setLevels(explore: number, combat: number, boss: number): void {
    this.wantLevel[0] = explore;
    this.wantLevel[1] = combat;
    this.wantLevel[2] = boss;
  }

  /** 變奏索引（超出樂曲的變奏數時用最後一個）。 */
  setVariant(index: number): void {
    this.wantVariant = Math.max(0, Math.floor(index));
  }

  /** 情境（暫停、時間減緩）：音量與低通。 */
  setMood(gain: number, cutoff: number): void {
    if (gain === this.moodGain && cutoff === this.moodCutoff) return;
    this.moodGain = gain;
    this.moodCutoff = cutoff;
    this.moodDirty = true;
  }

  /** 關閉（音樂或主音量為 0）：停止所有音並不再排程；重新開啟時從樂曲開頭開始。 */
  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    if (!on) this.halt();
  }

  /** 側鏈避讓：壓低 db（正值）後自動恢復；較弱的避讓不會蓋過正在進行的較強避讓。 */
  duck(db: number): void {
    const g = this.graph;
    if (!g || !this.enabled || !this.current || !this.o.output.running) return;
    const c = this.o.config.duck;
    const amount = Math.min(c.maxDb, db);
    const now = g.ctx.currentTime;
    if (!(amount > 0.1) || amount < this.duckLevel(now) - 0.05) return;
    // 連續觸發同樣強度（連環爆炸）：保持時間還剩一半以上時不用重排
    if (amount <= this.duckDb + 0.05 && this.duckHoldUntil - now > (c.attack + c.hold) * 0.5) return;
    const p = g.duck.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(Math.pow(10, -amount / 20), now, Math.max(0.001, c.attack / 3));
    this.duckDb = amount;
    this.duckHoldUntil = now + c.attack + c.hold;
    p.setTargetAtTime(1, this.duckHoldUntil, Math.max(0.01, c.release / 3));
    this.stats.ducks++;
  }

  /** 目前的避讓量（dB；估計值）。 */
  duckLevel(now = this.graph?.ctx.currentTime ?? 0): number {
    if (this.duckHoldUntil < 0) return 0;
    if (now <= this.duckHoldUntil) return this.duckDb;
    return this.duckDb * Math.exp((-3 * (now - this.duckHoldUntil)) / Math.max(0.01, this.o.config.duck.release));
  }

  // ── 監看 ───────────────────────────────────────────────

  get trackId(): string | null {
    return this.current?.track?.def.id ?? null;
  }

  get variantName(): string {
    const d = this.current;
    return d?.track?.variants[d.variant]?.name ?? '';
  }

  get playing(): boolean {
    return this.current !== null;
  }

  /** 目前樂曲的位置（小節從 1 起算；已經排程的位置，不是正在發聲的位置）與分層目標。 */
  position(): { bar: number; loops: number; levels: readonly number[]; bpm: number } {
    const d = this.current;
    if (!d?.track) return { bar: 0, loops: 0, levels: [0, 0, 0], bpm: 0 };
    return { bar: Math.floor(d.step / d.track.stepsPerBar) + 1, loops: d.loops, levels: d.level, bpm: d.track.variants[d.variant]!.bpm };
  }

  // ── 排程 ───────────────────────────────────────────────

  /** 每畫面呼叫。lookahead 可以臨時加長（載入關卡前）。 */
  tick(lookahead = this.o.config.schedule.lookahead): void {
    const t0 = this.clock();
    const out = this.o.output;
    const ctx = out.context;
    const bus = out.bus('music');
    if (!ctx || !bus || !out.running) return;
    if (this.graph?.ctx !== ctx) this.build(ctx, bus);
    const g = this.graph!;
    const now = ctx.currentTime;
    this.reap(now);
    if (this.enabled) {
      if (this.moodDirty) this.applyMood(g, now);
      if ((this.current?.track?.def.id ?? null) !== this.wantTrack) this.switchTrack(g, now);
      const cur = this.current;
      if (cur) for (let i = 0; i < LAYER_COUNT; i++) this.applyLevel(cur, i, this.wantLevel[i]!, now);
      for (const d of g.decks) {
        if (!d.active) continue;
        if (now >= d.stopAt) this.kill(d, now);
        else this.advance(d, now, now + lookahead);
      }
    }
    this.count();
    this.measure(t0, now);
  }

  private build(ctx: BaseAudioContext, bus: AudioNode): void {
    // context 換了（關閉後重建）：舊節點全部作廢
    this.voices.length = 0;
    this.current = null;
    this.duckHoldUntil = -1;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.5;
    filter.frequency.value = this.moodCutoff;
    const trim = ctx.createGain();
    trim.gain.value = this.moodGain;
    const duck = ctx.createGain();
    filter.connect(trim);
    trim.connect(duck);
    duck.connect(bus);
    let nodes = 3;
    const mk = (): Deck => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(filter);
      nodes++;
      const layerGain: GainNode[] = [];
      const lanes: AudioNode[][] = [];
      for (let i = 0; i < LAYER_COUNT; i++) {
        const lg = ctx.createGain();
        lg.connect(gain);
        nodes++;
        const lane = (pan: number): AudioNode => {
          if (typeof ctx.createStereoPanner !== 'function') return lg;
          const p = ctx.createStereoPanner();
          p.pan.value = pan;
          p.connect(lg);
          nodes++;
          return p;
        };
        layerGain.push(lg);
        lanes.push([lane(-0.5), lg, lane(0.5)]);
      }
      return {
        active: false, track: null, variant: 0, base: 0, count: 0, step: 0, time: 0, startAt: 0, stopAt: Number.POSITIVE_INFINITY, loops: 0,
        gain, layerGain, lanes, level: [0, 0, 0], onAt: [0, 0, 0], offAt: [0, 0, 0], frontier: [0, 0, 0],
      };
    };
    const decks: [Deck, Deck] = [mk(), mk()];
    this.graph = { ctx, filter, trim, duck, decks, nodes };
    this.moodDirty = false;
  }

  private applyMood(g: Graph, now: number): void {
    const tau = Math.max(0.001, this.o.config.mood.smoothing);
    g.trim.gain.cancelScheduledValues(now);
    g.trim.gain.setTargetAtTime(this.moodGain, now, tau);
    g.filter.frequency.cancelScheduledValues(now);
    g.filter.frequency.setTargetAtTime(this.moodCutoff, now, tau);
    this.moodDirty = false;
  }

  private variantOf(d: Deck): CompiledVariant {
    return d.track!.variants[d.variant]!;
  }

  /** 下一個 quant 步的格線（≥ now + 邊界）。 */
  private boundary(d: Deck, now: number, quant: number): number {
    const q = quant * this.variantOf(d).stepDur;
    return d.base + Math.max(0, Math.ceil((now + MARGIN - d.base) / q - 1e-6)) * q;
  }

  private switchTrack(g: Graph, now: number): void {
    const tr = this.o.config.transition;
    const old = this.current;
    const track = this.wantTrack === null ? null : this.resolve(this.wantTrack);
    // 未知的樂曲退回預設樂曲；已經在播就不用換
    if (track && old?.track === track) return;
    // 換曲時間：舊曲的下一小節（太久就下一拍）；沒有舊曲時馬上開始
    let at = now + 0.06;
    if (old) {
      if (old.startAt > now) at = Math.max(at, old.startAt);
      else {
        const bar = this.boundary(old, now, old.track!.stepsPerBar);
        at = this.urgent || bar - now > tr.maxWait ? this.boundary(old, now, old.track!.stepsPerBeat) : bar;
        if (at < now + 0.06) at += this.variantOf(old).stepDur * old.track!.stepsPerBeat;
      }
    }
    let next = g.decks[0] === old ? g.decks[1] : g.decks[0];
    if (old) {
      if (old.startAt > now) {
        // 還沒開始就又換了：直接取代
        this.kill(old, now);
        next = old;
      } else {
        const fade = this.urgent ? tr.bossFadeOut : tr.fadeOut;
        old.gain.gain.cancelScheduledValues(now);
        old.gain.gain.setTargetAtTime(0, at, Math.max(0.005, fade / 3));
        old.stopAt = at + fade * 1.5;
      }
      this.stats.transitions++;
    }
    this.current = null;
    if (!track) return;
    // 上一次換曲還在淡出的 deck：先收掉再重用（kill 已經排了快速淡出，新樂曲在那之後才歸零）
    if (next.active) this.kill(next, now);
    next.active = true;
    next.track = track;
    next.variant = Math.min(this.wantVariant, track.variants.length - 1);
    next.base = next.time = next.startAt = at;
    next.count = next.step = next.loops = 0;
    next.stopAt = Number.POSITIVE_INFINITY;
    next.gain.gain.setValueAtTime(0, now + 0.05);
    next.gain.gain.setTargetAtTime(1, at, Math.max(0.005, tr.fadeIn / 3));
    for (let i = 0; i < LAYER_COUNT; i++) {
      const v = this.wantLevel[i]!;
      next.level[i] = v;
      next.onAt[i] = next.offAt[i] = next.frontier[i] = at;
      const p = next.layerGain[i]!.gain;
      p.cancelScheduledValues(now);
      p.setValueAtTime(v, now + 0.05);
    }
    this.current = next;
  }

  private applyLevel(d: Deck, i: number, target: number, now: number): void {
    const prev = d.level[i]!;
    if (target === prev || (target > 0 && prev > 0 && Math.abs(target - prev) < 0.04)) return;
    // 還沒開始的樂曲不能取消起始音量：等它開始後再改
    if (now < d.startAt) return;
    const c = this.o.config.layers;
    const track = d.track!;
    let at = now;
    let tau = 0.3;
    if (prev === 0) {
      at = this.boundary(d, now, track.stepsPerBeat);
      tau = c.fadeIn / 3;
      // 上一次淡出還沒結束時，這段時間的音符已經排了，從原本排到的地方接續
      d.onAt[i] = at;
    } else if (target === 0) {
      at = this.boundary(d, now, track.stepsPerBar);
      tau = c.fadeOut / 3;
      d.offAt[i] = at + c.fadeOut * 1.5;
    }
    d.level[i] = target;
    const p = d.layerGain[i]!.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(target, at, Math.max(0.005, tau));
    if (prev === 0 && track.hasLayer[i]) this.backfill(d, i, at);
  }

  /** 補排一個剛打開的分層：格線之後、整體排程進度之前的步。 */
  private backfill(d: Deck, layer: number, from: number): void {
    const dur = this.variantOf(d).stepDur;
    const steps = d.track!.steps;
    const n = Math.min(d.count, Math.round((d.time - from) / dur));
    for (let k = n; k > 0; k--) {
      const t = d.base + (d.count - k) * dur;
      this.scheduleLayer(d, layer, (((d.step - k) % steps) + steps) % steps, t, dur);
    }
  }

  private advance(d: Deck, now: number, horizon: number): void {
    const track = d.track!;
    const end = Math.min(horizon, d.stopAt);
    while (d.time < end) {
      if (d === this.current && d.step % track.stepsPerBar === 0) {
        const want = Math.min(this.wantVariant, track.variants.length - 1);
        if (want !== d.variant) {
          this.cutSustained(d, d.time);
          d.variant = want;
          d.base = d.time;
          d.count = 0;
          d.step = 0;
          this.stats.variantChanges++;
        }
      }
      const dur = this.variantOf(d).stepDur;
      const t = d.time;
      if (t < now - LATE) {
        this.stats.skipped++;
        this.resumeSustained(d, now, t, dur);
      } else {
        for (let i = 0; i < LAYER_COUNT; i++) if (track.hasLayer[i]) this.scheduleLayer(d, i, d.step, t, dur);
      }
      this.stats.steps++;
      d.count++;
      if (++d.step >= track.steps) {
        d.step = 0;
        d.loops++;
        this.stats.loops++;
      }
      d.time = d.base + d.count * dur;
    }
  }

  private layerOn(d: Deck, i: number, t: number): boolean {
    return d.level[i]! > 0 ? t >= d.onAt[i]! - 1e-6 : t < d.offAt[i]!;
  }

  private scheduleLayer(d: Deck, i: number, step: number, t: number, dur: number): void {
    if (t < d.frontier[i]! - 1e-6 || !this.layerOn(d, i, t)) return;
    d.frontier[i] = t + dur * 0.5;
    const events = this.variantOf(d).layers[i]![step]!;
    for (let k = 0; k < events.length; k++) this.note(d, i, events[k]!, t, events[k]!.steps * dur);
  }

  /** 錯過的步裡還在延續的持續音：從現在接續剩下的長度。 */
  private resumeSustained(d: Deck, now: number, t: number, dur: number): void {
    for (let i = 0; i < LAYER_COUNT; i++) {
      if (!d.track!.hasLayer[i] || t < d.frontier[i]! - 1e-6 || !this.layerOn(d, i, t)) continue;
      d.frontier[i] = t + dur * 0.5;
      for (const e of this.variantOf(d).layers[i]![d.step]!) {
        const left = t + e.steps * dur - now;
        if (left > 0.3) this.note(d, i, e, now + 0.01, left, true);
      }
    }
  }

  private note(d: Deck, layer: number, e: NoteEvent, t: number, length: number, sustainedOnly = false): void {
    const r = this.rng.float();
    if (e.chance < 1 && this.rng.float() >= e.chance) return;
    const ctx = this.graph!.ctx;
    const s = this.o.bank.sample(ctx, e.instrument, e.midi);
    if (!s || (sustainedOnly && s.def.kind !== 'pad')) return;
    const sc = this.o.config.schedule;
    if (this.voices.length >= sc.maxVoices) {
      this.stats.dropped++;
      return;
    }
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = s.buffer;
    src.playbackRate.value = s.rate;
    const vel = e.gain * s.gain * (1 + (r * 2 - 1) * sc.humanize);
    const g = gain.gain;
    const off = t + length;
    let end: number;
    if (s.def.kind === 'pad') {
      src.loop = true;
      g.setValueAtTime(0, t);
      g.linearRampToValueAtTime(vel, t + Math.min(s.def.attack, length * 0.5));
      g.setTargetAtTime(0, off, s.def.release / 3);
      end = off + s.def.release * 1.8;
    } else {
      // 固定音量：音源在 t 之前沒有聲音，不需要排自動化（有排程的參數每個取樣都要計算）
      g.value = vel;
      end = t + s.buffer.duration / s.rate;
      const rel = s.def.release;
      if (rel !== undefined && off + rel * 6 < end) {
        g.setTargetAtTime(0, off, rel);
        end = off + rel * 6;
      }
    }
    src.connect(gain);
    gain.connect(d.lanes[layer]![e.pan + 1]!);
    src.start(t);
    src.stop(end);
    this.voices.push({ source: src, gain, deck: d, end });
    this.stats.notes++;
  }

  // ── 釋放 ───────────────────────────────────────────────

  /** 斷開播完的音（不用 onended，避免每個音一個閉包）。 */
  private reap(now: number): void {
    const v = this.voices;
    let n = 0;
    for (let i = 0; i < v.length; i++) {
      const x = v[i]!;
      if (x.end > now) v[n++] = x;
      else {
        x.source.disconnect();
        x.gain.disconnect();
      }
    }
    v.length = n;
  }

  /** 變奏切換：把跨過 t 的持續音在 t 收掉（避免和新變奏的調性重疊）。 */
  private cutSustained(d: Deck, t: number): void {
    for (const v of this.voices) {
      if (v.deck !== d || !v.source.loop || v.end <= t + 0.3) continue;
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0, t, 0.06);
      v.source.stop(t + 0.3);
      v.end = t + 0.3;
    }
  }

  /** 停止一個 deck：快速淡出後停止它所有的音（包括還沒開始的）。 */
  private kill(d: Deck, now: number): void {
    d.gain.gain.cancelScheduledValues(now);
    d.gain.gain.setTargetAtTime(0, now, 0.008);
    const stop = now + 0.04;
    for (const v of this.voices) {
      if (v.deck !== d || v.end <= stop) continue;
      try {
        v.source.stop(stop);
      } catch {
        // 已停止
      }
      v.end = stop;
    }
    d.active = false;
    d.track = null;
    if (this.current === d) this.current = null;
  }

  private halt(): void {
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;
    for (const d of g.decks) if (d.active) this.kill(d, now);
    this.current = null;
    this.count();
  }

  private count(): void {
    const s = this.stats;
    s.voices = this.voices.length;
    s.nodes = (this.graph?.nodes ?? 0) + s.voices * 2;
    if (s.voices > s.peakVoices) s.peakVoices = s.voices;
    if (s.nodes > s.peakNodes) s.peakNodes = s.nodes;
  }

  private measure(t0: number, now: number): void {
    const ms = this.clock() - t0;
    const s = this.stats;
    s.tickTotalMs += ms;
    if (ms > s.tickMaxMs) s.tickMaxMs = ms;
    this.windowMs += ms;
    if (this.windowStart < 0) this.windowStart = now;
    else if (now - this.windowStart >= 1) {
      s.cpuPercent = this.windowMs / (now - this.windowStart) / 10;
      this.windowStart = now;
      this.windowMs = 0;
    }
  }

  dispose(): void {
    this.halt();
    for (const v of this.voices) {
      v.source.disconnect();
      v.gain.disconnect();
    }
    this.voices.length = 0;
    this.graph?.duck.disconnect();
    this.graph = null;
  }
}

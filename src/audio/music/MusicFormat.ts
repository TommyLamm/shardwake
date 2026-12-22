// 樂曲資料格式（M5-06）：純資料 + 編譯，不依賴 Web Audio。
//
// 樂曲（TrackDef）= 速度與拍號、和弦進行（每小節一個，循環使用）、三個分層（explore 探索／combat 交戰／boss Boss 戰）的聲部，
// 以及可選的變奏（Boss 換階段）。聲部（PartDef）的 bars 是每小節一條字串，一個字元 = 一步（stepsPerBeat 4 時是十六分音符），
// 小節數不足時循環使用。字元依 mode 解讀：
//   chord   x 整個和弦（X 重音、o 輕）
//   tone    0–9 和弦內音（超過和弦音數時往上一個八度）
//   degree  0–9、a–e 音階級數（7 音音階時 7 = 高八度主音）
//   hit     x X o 打擊（固定音高）
//   -       延長前一個音（跨小節有效；曲尾截止，不會跨越循環點）
//   .       休止
// compileTrack 把每個變奏展開成「步 → 音符」的表；播放時只查表，不解析字串、不配置記憶體。
import type { InstrumentId } from '@/audio/music/instruments';

export const MUSIC_LAYERS = ['explore', 'combat', 'boss'] as const;
export type MusicLayer = (typeof MUSIC_LAYERS)[number];

export type PartMode = 'chord' | 'tone' | 'degree' | 'hit';

export interface PartDef {
  instrument: InstrumentId;
  mode: PartMode;
  bars: readonly string[];
  /** 相對主音（key）的八度。 */
  octave?: number;
  gainDb?: number;
  /** 聲像：-1 左、0 中、1 右（固定的三條聲像匯流排）。 */
  pan?: -1 | 0 | 1;
  /** 每個音的出現機率（預設 1；裝飾音用）。 */
  chance?: number;
  /** 只在這些變奏出現（索引；預設全部）。 */
  variants?: readonly number[];
}

export interface ChordDef {
  /** 相對主音的半音數（可為負）。 */
  root: number;
  /** 和弦音（相對 root 的半音，由低到高）。 */
  notes: readonly number[];
}

export interface VariantDef {
  name: string;
  /** 移調（半音）。 */
  transpose?: number;
  /** 速度覆寫。 */
  bpm?: number;
}

export interface TrackDef {
  id: string;
  name: string;
  bpm: number;
  beatsPerBar: number;
  stepsPerBeat: number;
  /** 循環長度（小節）。 */
  bars: number;
  /** 主音（MIDI）。 */
  key: number;
  scale: readonly number[];
  chords: readonly ChordDef[];
  layers: Partial<Record<MusicLayer, readonly PartDef[]>>;
  /** 變奏（預設只有一個原型）。 */
  variants?: readonly VariantDef[];
  /** 整首的音量修正（dB；讓各樂曲響度一致）。 */
  gainDb?: number;
}

export interface NoteEvent {
  instrument: InstrumentId;
  midi: number;
  /** 長度（步）。 */
  steps: number;
  /** 線性增益（聲部音量 × 力度 × 樂曲修正；樂器自己的音量由樂器庫套用）。 */
  gain: number;
  pan: -1 | 0 | 1;
  chance: number;
}

export interface CompiledVariant {
  name: string;
  bpm: number;
  /** 一步的長度（s）。 */
  stepDur: number;
  /** [分層][步] → 音符。分層順序同 MUSIC_LAYERS；沒有音符的步共用同一個空陣列。 */
  layers: readonly (readonly (readonly NoteEvent[])[])[];
}

export interface CompiledTrack {
  def: TrackDef;
  steps: number;
  stepsPerBar: number;
  stepsPerBeat: number;
  hasLayer: readonly boolean[];
  variants: readonly CompiledVariant[];
}

const EMPTY: readonly NoteEvent[] = Object.freeze([]);
const VELOCITY: Readonly<Record<string, number>> = { X: 1.25, x: 1, o: 0.6 };
const dB = (v: number): number => Math.pow(10, v / 20);

/** 級數字元（0–9、a–e）→ 數字；不是級數時回傳 -1。 */
export function digitOf(ch: string): number {
  const v = Number.parseInt(ch, 36);
  return ch.length === 1 && v >= 0 && v <= 14 ? v : -1;
}

/** 循環取用的音階／和弦音：index 超過長度時往上一個八度。 */
export function wrapNote(notes: readonly number[], index: number): number {
  const n = notes.length;
  return notes[index % n]! + 12 * Math.floor(index / n);
}

export function chordAt(def: Pick<TrackDef, 'chords'>, bar: number): ChordDef {
  return def.chords[bar % def.chords.length]!;
}

/** 檢查樂曲資料；回傳錯誤訊息（空陣列 = 合法）。 */
export function validateTrack(def: Readonly<TrackDef>, instruments: Readonly<Record<string, unknown>>): string[] {
  const errors: string[] = [];
  const err = (m: string): void => void errors.push(`${def.id}: ${m}`);
  if (!(def.bpm >= 40 && def.bpm <= 220)) err(`bpm ${def.bpm} 超出 40–220`);
  for (const k of ['beatsPerBar', 'stepsPerBeat', 'bars'] as const) if (!Number.isInteger(def[k]) || def[k] < 1) err(`${k} 必須是正整數`);
  if (def.chords.length === 0 || def.bars % def.chords.length !== 0) err('chords 的長度必須整除 bars');
  if (def.chords.some((c) => c.notes.length === 0)) err('和弦不能是空的');
  if (def.scale.length === 0) err('scale 不能是空的');
  const variantCount = Math.max(1, def.variants?.length ?? 0);
  for (const v of def.variants ?? []) if (v.bpm !== undefined && !(v.bpm >= 40 && v.bpm <= 220)) err(`變奏「${v.name}」bpm 不合法`);
  const perBar = def.beatsPerBar * def.stepsPerBeat;
  let parts = 0;
  for (const layer of MUSIC_LAYERS) {
    (def.layers[layer] ?? []).forEach((p, i) => {
      parts++;
      const at = `${layer}.${i}（${p.instrument}）`;
      if (!(p.instrument in instruments)) err(`${at} 未知的樂器`);
      if (p.bars.length === 0 || def.bars % p.bars.length !== 0) err(`${at} bars 的長度必須整除 ${def.bars}`);
      if (p.chance !== undefined && !(p.chance > 0 && p.chance <= 1)) err(`${at} chance 必須在 (0, 1]`);
      if (p.variants?.some((v) => v < 0 || v >= variantCount)) err(`${at} variants 超出範圍`);
      p.bars.forEach((bar, b) => {
        if (bar.length !== perBar) err(`${at} 第 ${b + 1} 小節長度 ${bar.length}，應為 ${perBar}`);
        for (const ch of bar) {
          if (ch === '.' || ch === '-') continue;
          const ok = p.mode === 'chord' || p.mode === 'hit' ? ch in VELOCITY : digitOf(ch) >= 0 && (p.mode === 'degree' || digitOf(ch) <= 9);
          if (!ok) err(`${at} 第 ${b + 1} 小節有不認識的字元「${ch}」`);
        }
      });
    });
  }
  if (parts === 0) err('沒有任何聲部');
  return errors;
}

function expandPart(def: Readonly<TrackDef>, p: Readonly<PartDef>, transpose: number, trackGain: number, out: NoteEvent[][]): void {
  const perBar = def.beatsPerBar * def.stepsPerBeat;
  const total = def.bars * perBar;
  const charAt = (s: number): string => p.bars[Math.floor(s / perBar) % p.bars.length]![s % perBar]!;
  const base = def.key + 12 * (p.octave ?? 0) + transpose;
  const gain = dB(p.gainDb ?? 0) * trackGain;
  const push = (step: number, midi: number, steps: number, vel: number): void => {
    out[step]!.push({ instrument: p.instrument, midi, steps, gain: gain * vel, pan: p.pan ?? 0, chance: p.chance ?? 1 });
  };
  for (let s = 0; s < total; s++) {
    const ch = charAt(s);
    if (ch === '.' || ch === '-') continue;
    let len = 1;
    while (s + len < total && charAt(s + len) === '-') len++;
    const chord = chordAt(def, Math.floor(s / perBar));
    if (p.mode === 'hit') push(s, def.key, len, VELOCITY[ch]!);
    else if (p.mode === 'tone') push(s, base + chord.root + wrapNote(chord.notes, digitOf(ch)), len, 1);
    else if (p.mode === 'degree') push(s, base + wrapNote(def.scale, digitOf(ch)), len, 1);
    // 和弦音數越多，每個音越小聲（總功率大致不變）
    else for (const n of chord.notes) push(s, base + chord.root + n, len, VELOCITY[ch]! / Math.sqrt(chord.notes.length));
  }
}

export function compileTrack(def: Readonly<TrackDef>): CompiledTrack {
  const perBar = def.beatsPerBar * def.stepsPerBeat;
  const steps = def.bars * perBar;
  const trackGain = dB(def.gainDb ?? 0);
  const variantDefs = def.variants && def.variants.length > 0 ? def.variants : [{ name: '原型' } as VariantDef];
  const variants = variantDefs.map((v, vi): CompiledVariant => {
    const bpm = v.bpm ?? def.bpm;
    const layers = MUSIC_LAYERS.map((layer) => {
      const table: NoteEvent[][] = Array.from({ length: steps }, () => []);
      for (const p of def.layers[layer] ?? []) {
        if (p.variants && !p.variants.includes(vi)) continue;
        expandPart(def, p, v.transpose ?? 0, trackGain, table);
      }
      return table.map((e) => (e.length > 0 ? e : EMPTY));
    });
    return { name: v.name, bpm, stepDur: 60 / bpm / def.stepsPerBeat, layers };
  });
  return {
    def,
    steps,
    stepsPerBar: perBar,
    stepsPerBeat: def.stepsPerBeat,
    hasLayer: MUSIC_LAYERS.map((l) => (def.layers[l]?.length ?? 0) > 0),
    variants,
  };
}

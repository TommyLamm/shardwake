// 樂器（M5-06）：全部以程式合成，載入時預先渲染成樣本，播放時只有「音源 + 增益」兩個節點（音訊執行緒的負擔很小）。
// - shot：單次發聲（撥弦、貝斯、鐘、打擊）。沿用 M1-13 的合成器（synth.ts 的 renderRecipe），每個根音渲染一份，
//   其他音高以播放速率移調（挑最近的根音）。
// - pad：持續音。加法合成，所有泛音的頻率都對齊循環長度的整數倍，所以樣本首尾本來就連續，循環沒有接縫也不需要交叉淡化。
// 決定性：同樣的定義與取樣率得到同樣的樣本（雜訊種子來自樂器 id）。
import { renderRecipe } from '@/audio/synth';
import { noise, tone, type SynthLayer, type SynthReverb } from '@/audio/SynthRecipes';
import { Rng, hashSeed } from '@/core/Rng';

interface InstrumentBase {
  name: string;
  /** 渲染的根音（MIDI）；單次打擊只有一個。 */
  roots: readonly number[];
  gainDb: number;
}

export interface ShotInstrument extends InstrumentBase {
  kind: 'shot';
  /** 樣本長度（s，含殘響尾巴）。 */
  duration: number;
  /** f：根音頻率（Hz）。 */
  layers: (f: number) => SynthLayer[];
  reverb?: SynthReverb;
  /** 打擊：忽略音高，永遠以原速播放。 */
  fixed?: boolean;
  /** 有給時，音符結束後以這個時間常數（s）收掉尾音；沒有時自然衰減到樣本結束。 */
  release?: number;
}

export interface PadInstrument extends InstrumentBase {
  kind: 'pad';
  /** 循環長度（s）。 */
  loop: number;
  /** 最多幾個泛音、振幅 1/k^rolloff、低通轉折（Hz）、偶次泛音比例。 */
  partials: number;
  rolloff: number;
  cutoff: number;
  even: number;
  /** 各聲部的失諧（音分）。 */
  detune: readonly number[];
  attack: number;
  release: number;
}

export type Instrument = ShotInstrument | PadInstrument;

const verb = (mix: number, decay: number, size = 0.8, damp = 0.45): SynthReverb => ({ mix, decay, size, damp });

export const INSTRUMENTS = {
  // ── 持續音 ──
  padWarm: { kind: 'pad', name: '溫暖鋪底', roots: [48, 60, 72], gainDb: -10, loop: 2, partials: 14, rolloff: 1, cutoff: 900, even: 0.8, detune: [-7, 0, 6], attack: 0.5, release: 0.6 },
  padGlass: { kind: 'pad', name: '冰晶鋪底', roots: [60, 72, 84], gainDb: -12, loop: 2, partials: 9, rolloff: 1.3, cutoff: 3200, even: 0.12, detune: [-5, 4], attack: 0.7, release: 0.9 },
  padDark: { kind: 'pad', name: '低沉鋪底', roots: [36, 48, 60], gainDb: -9, loop: 2, partials: 18, rolloff: 0.9, cutoff: 520, even: 1, detune: [-9, 0, 8], attack: 0.35, release: 0.45 },
  // ── 旋律與和聲 ──
  keys: {
    kind: 'shot', name: '電鋼琴', roots: [48, 60, 72], gainDb: -11, duration: 2, reverb: verb(0.22, 1.2),
    layers: (f) => [tone('sine', f, { fmRatio: 1, fmDepth: 1.1, env: { attack: 0.004, decay: 1.7 } }), tone('sine', f * 4, { gain: 0.12, env: { decay: 0.25 } })],
  },
  pluck: {
    kind: 'shot', name: '撥弦合成', roots: [48, 60, 72], gainDb: -13, duration: 1.1, reverb: verb(0.25, 0.9),
    layers: (f) => [
      tone('saw', f, { gain: 0.6, env: { attack: 0.002, decay: 0.5 }, filter: { type: 'lowpass', freq: 4200, freqEnd: 700, sweep: 0.07, q: 1.4 } }),
      tone('square', f * 1.004, { gain: 0.35, env: { attack: 0.002, decay: 0.4 }, filter: { type: 'lowpass', freq: 3000, freqEnd: 600, sweep: 0.06, q: 0.9 } }),
    ],
  },
  bell: {
    kind: 'shot', name: '晶鐘', roots: [60, 72, 84], gainDb: -13, duration: 2.6, reverb: verb(0.35, 2, 1),
    layers: (f) => [tone('sine', f, { fmRatio: 3.5, fmDepth: 0.7, env: { attack: 0.003, decay: 2 } }), tone('sine', f * 2, { gain: 0.25, env: { attack: 0.003, decay: 1.1 } })],
  },
  glass: {
    kind: 'shot', name: '玻璃琴', roots: [72, 84], gainDb: -15, duration: 1.8, reverb: verb(0.4, 1.6, 1.1, 0.25),
    layers: (f) => [tone('sine', f, { gain: 0.8, env: { attack: 0.002, decay: 0.9 }, partials: [2.76] }), tone('sine', f * 5.4, { gain: 0.08, env: { decay: 0.2 } })],
  },
  lead: {
    kind: 'shot', name: '主奏', roots: [60, 72], gainDb: -13, duration: 1.8, reverb: verb(0.25, 1.2), release: 0.16,
    layers: (f) => [
      tone('saw', f, { gain: 0.5, env: { attack: 0.015, hold: 0.5, decay: 1 }, filter: { type: 'lowpass', freq: 1500, freqEnd: 2600, sweep: 0.12, q: 1 } }),
      tone('saw', f * 1.006, { gain: 0.5, env: { attack: 0.02, hold: 0.5, decay: 1 }, filter: { type: 'lowpass', freq: 1500, freqEnd: 2400, sweep: 0.12, q: 1 } }),
    ],
  },
  stab: {
    kind: 'shot', name: '和弦短擊', roots: [48, 60], gainDb: -12, duration: 0.8, reverb: verb(0.2, 0.7),
    layers: (f) => [
      tone('saw', f, { gain: 0.6, env: { attack: 0.003, hold: 0.05, decay: 0.32 }, filter: { type: 'lowpass', freq: 3400, freqEnd: 900, sweep: 0.08, q: 1.2 } }),
      tone('saw', f * 0.995, { gain: 0.5, env: { attack: 0.003, hold: 0.05, decay: 0.3 }, filter: { type: 'lowpass', freq: 2600, freqEnd: 800, sweep: 0.08, q: 1 } }),
    ],
  },
  brass: {
    kind: 'shot', name: '合成銅管', roots: [36, 48, 60], gainDb: -10, duration: 2.2, reverb: verb(0.25, 1.4, 1), release: 0.2,
    layers: (f) => [
      tone('saw', f, { gain: 0.6, env: { attack: 0.05, hold: 0.7, decay: 1.1 }, filter: { type: 'lowpass', freq: 300, freqEnd: 1700, sweep: 0.16, q: 0.8 } }),
      tone('saw', f * 1.007, { gain: 0.5, env: { attack: 0.06, hold: 0.7, decay: 1.1 }, filter: { type: 'lowpass', freq: 280, freqEnd: 1500, sweep: 0.18, q: 0.8 } }),
    ],
  },
  // ── 低音 ──
  bass: {
    kind: 'shot', name: '貝斯', roots: [36, 48], gainDb: -7, duration: 1.1, release: 0.08,
    layers: (f) => [
      tone('sine', f, { gain: 0.8, env: { attack: 0.004, hold: 0.25, decay: 0.7 } }),
      tone('saw', f, { gain: 0.45, env: { attack: 0.003, hold: 0.1, decay: 0.5 }, filter: { type: 'lowpass', freq: 1100, freqEnd: 320, sweep: 0.09, q: 1.1 } }),
    ],
  },
  bassDeep: {
    kind: 'shot', name: '深低音', roots: [36, 48], gainDb: -8, duration: 3.2, release: 0.25,
    layers: (f) => [tone('sine', f, { gain: 0.9, env: { attack: 0.03, hold: 1.4, decay: 2.2 } }), tone('triangle', f * 2, { gain: 0.16, env: { attack: 0.03, hold: 0.6, decay: 1.6 } })],
  },
  bassGrit: {
    kind: 'shot', name: '粗礪貝斯', roots: [36, 48], gainDb: -10, duration: 0.7, release: 0.05,
    layers: (f) => [
      tone('square', f, { gain: 0.5, drive: 0.8, env: { attack: 0.002, hold: 0.12, decay: 0.35 }, filter: { type: 'lowpass', freq: 1500, freqEnd: 420, sweep: 0.07, q: 2 } }),
      tone('sine', f, { gain: 0.7, env: { attack: 0.003, hold: 0.12, decay: 0.4 } }),
    ],
  },
  // ── 打擊 ──
  kick: {
    kind: 'shot', name: '大鼓', roots: [36], fixed: true, gainDb: -6, duration: 0.42,
    layers: () => [tone('sine', 165, { freqEnd: 46, glide: 0.028, env: { attack: 0.001, hold: 0.03, decay: 0.32 } }), noise('white', { gain: 0.18, env: { decay: 0.012 }, filter: { type: 'highpass', freq: 1800 } })],
  },
  kickSoft: {
    kind: 'shot', name: '柔和大鼓', roots: [36], fixed: true, gainDb: -9, duration: 0.5,
    layers: () => [tone('sine', 95, { freqEnd: 44, glide: 0.04, env: { attack: 0.004, hold: 0.02, decay: 0.4 } })],
  },
  snare: {
    kind: 'shot', name: '小鼓', roots: [36], fixed: true, gainDb: -12, duration: 0.45, reverb: verb(0.18, 0.5, 0.5),
    layers: () => [noise('white', { gain: 0.7, env: { attack: 0.001, decay: 0.19 }, filter: { type: 'bandpass', freq: 2100, q: 0.6 } }), tone('triangle', 205, { freqEnd: 175, glide: 0.03, gain: 0.6, env: { decay: 0.12 } })],
  },
  hat: {
    kind: 'shot', name: '腳踏鈸', roots: [36], fixed: true, gainDb: -22, duration: 0.09,
    layers: () => [noise('white', { env: { attack: 0.001, decay: 0.05 }, filter: { type: 'highpass', freq: 7600 } })],
  },
  hatOpen: {
    kind: 'shot', name: '開鈸', roots: [36], fixed: true, gainDb: -22, duration: 0.36,
    layers: () => [noise('white', { env: { attack: 0.001, decay: 0.3 }, filter: { type: 'highpass', freq: 6800 } })],
  },
  shaker: {
    kind: 'shot', name: '沙鈴', roots: [36], fixed: true, gainDb: -23, duration: 0.14,
    layers: () => [noise('white', { env: { attack: 0.02, decay: 0.08 }, filter: { type: 'bandpass', freq: 6200, q: 0.9 } })],
  },
  tom: {
    kind: 'shot', name: '通鼓', roots: [36], fixed: true, gainDb: -10, duration: 0.7, reverb: verb(0.2, 0.7),
    layers: () => [tone('sine', 150, { freqEnd: 78, glide: 0.06, env: { attack: 0.001, decay: 0.42 } }), noise('pink', { gain: 0.2, env: { decay: 0.05 }, filter: { type: 'bandpass', freq: 700, q: 0.8 } })],
  },
  wood: {
    kind: 'shot', name: '木擊', roots: [36], fixed: true, gainDb: -17, duration: 0.3, reverb: verb(0.25, 0.6),
    layers: () => [tone('sine', 740, { freqEnd: 620, glide: 0.01, env: { attack: 0.001, decay: 0.07 }, partials: [2.4] })],
  },
  anvil: {
    kind: 'shot', name: '鍛砧', roots: [36], fixed: true, gainDb: -18, duration: 1.1, reverb: verb(0.3, 1, 0.9, 0.3),
    layers: () => [tone('sine', 430, { gain: 0.7, fmRatio: 1.41, fmDepth: 3.2, env: { attack: 0.001, decay: 0.5 } }), noise('white', { gain: 0.4, env: { decay: 0.03 }, filter: { type: 'bandpass', freq: 2800, q: 1 } })],
  },
  drip: {
    kind: 'shot', name: '冷凝滴答', roots: [36], fixed: true, gainDb: -20, duration: 0.8, reverb: verb(0.5, 1.2, 1.1, 0.2),
    layers: () => [tone('sine', 2100, { freqEnd: 2900, glide: 0.02, env: { attack: 0.001, decay: 0.05 } })],
  },
} as const satisfies Record<string, Instrument>;

export type InstrumentId = keyof typeof INSTRUMENTS;
export const INSTRUMENT_IDS = Object.keys(INSTRUMENTS) as InstrumentId[];

export const midiToHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

/** 持續音的一個循環：每個泛音的頻率對齊 1/loop Hz，首尾連續。峰值正規化到 -3 dBFS。 */
export function renderPad(def: Readonly<PadInstrument>, freq: number, sampleRate: number, seed: number): Float32Array {
  const len = Math.round(def.loop * sampleRate);
  const out = new Float32Array(len);
  const rng = new Rng(seed);
  const grid = sampleRate / len;
  const top = Math.min(def.cutoff * 5, sampleRate * 0.45);
  for (const cents of def.detune) {
    const f = Math.max(1, Math.round((freq * Math.pow(2, cents / 1200)) / grid)) * grid;
    for (let k = 1; k <= def.partials && f * k < top; k++) {
      const r = (f * k) / def.cutoff;
      const amp = ((k % 2 === 0 ? def.even : 1) * Math.pow(k, -def.rolloff)) / Math.sqrt(1 + r * r * r * r);
      if (amp < 1e-4) continue;
      // 遞推的正弦（每個樣本一次乘法）
      const w = (2 * Math.PI * f * k) / sampleRate;
      const phase = rng.float() * 2 * Math.PI;
      const c = 2 * Math.cos(w);
      let a = Math.sin(phase - w);
      let b = Math.sin(phase - 2 * w);
      for (let i = 0; i < len; i++) {
        const y = c * a - b;
        b = a;
        a = y;
        out[i]! += y * amp;
      }
    }
  }
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0) {
    const g = Math.SQRT1_2 / peak;
    for (let i = 0; i < len; i++) out[i]! *= g;
  }
  return out;
}

/** 渲染一個樂器的一個根音。 */
export function renderInstrument(id: InstrumentId, root: number, sampleRate: number): Float32Array {
  const def: Instrument = INSTRUMENTS[id];
  const seed = hashSeed(`music:${id}:${root}`);
  const f = midiToHz(root);
  if (def.kind === 'pad') return renderPad(def, f, sampleRate, seed);
  const out = renderRecipe(
    { duration: def.duration, peakDb: -3, layers: def.layers(f), ...(def.reverb ? { reverb: def.reverb } : {}), vary: { pitch: 0, time: 0, filter: 0, gain: 0 } },
    { sampleRate, seed },
  );
  return trimTail(out, sampleRate);
}

/** 尾音低於這個比例（對峰值，-54 dB）之後聽不到。 */
const TAIL_FLOOR = 0.002;

/** 切掉聽不到的尾音（加 10 ms 淡出）：播放中的音源越少，音訊執行緒的佔用越低。 */
export function trimTail(data: Float32Array, sampleRate: number): Float32Array {
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]!));
  let end = data.length;
  while (end > 0 && Math.abs(data[end - 1]!) <= peak * TAIL_FLOOR) end--;
  const fade = Math.round(sampleRate * 0.01);
  if (end + fade >= data.length) return data;
  const out = data.slice(0, end + fade);
  for (let i = 0; i < fade; i++) out[end + i]! *= 1 - (i + 1) / fade;
  return out;
}

/** 一個音用哪一份樣本（根音索引）與播放速率。 */
export function pickRoot(def: Readonly<Instrument>, midi: number): number {
  let best = 0;
  for (let i = 1; i < def.roots.length; i++) if (Math.abs(def.roots[i]! - midi) < Math.abs(def.roots[best]! - midi)) best = i;
  return best;
}

export function rateFor(def: Readonly<Instrument>, midi: number, rootIndex: number): number {
  if (def.kind === 'shot' && def.fixed) return 1;
  return Math.pow(2, (midi - def.roots[rootIndex]!) / 12);
}

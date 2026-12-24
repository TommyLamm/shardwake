// 合成配方（M1-13）：用參數描述音色，不使用任何音效檔。M2 的元素、M3 的敵人音效沿用同一格式。
//
// 一個配方（SynthRecipe）= 數個圖層（雜訊爆發＋濾波、振盪器＋音高包絡）疊加，可選短殘響，最後正規化到 peakDb。
// 全部是 JSON 相容的普通資料：可匯出、可在調參面板逐欄調整（面板的範圍與驗證共用 SYNTH_FIELD_SPECS）。
// 載入時由 synth.ts 預先渲染成 AudioBuffer，每種音效 3–5 個變體（vary 決定變體間的隨機偏移）。
//
// 圖層時間軸：delay 秒後開始；包絡 attack（線性 0 → 1）→ hold → decay（指數衰減到 -60 dB 所需秒數）。
// 音高包絡：freq 以時間常數 glide 指數滑向 freqEnd（freqEnd > freq 時為上升；glide 0 = 不滑動）；濾波的 freq → freqEnd 以 sweep 同理。
// 循環音（loop: true）忽略包絡（持續音量 1），渲染後把尾端交叉淡化回開頭，可無縫循環。
import type { ParamSpec } from '@/debug/DebugPanel';

export type NoiseColor = 'white' | 'pink' | 'brown';
export type FilterType = 'lowpass' | 'highpass' | 'bandpass';
export type Waveform = 'sine' | 'triangle' | 'saw' | 'square';

export interface SynthEnvelope {
  attack: number;
  hold: number;
  decay: number;
}

export interface SynthFilter {
  type: FilterType;
  freq: number;
  freqEnd: number;
  sweep: number;
  q: number;
  /** 濾波頻率的 LFO（Hz）與深度（比例 0..1）：風聲、摩擦。 */
  lfoFreq: number;
  lfoDepth: number;
}

interface LayerBase {
  /** 標籤（武器參數 body／crack／charge 依此縮放；其他用途自由）。 */
  tag?: string;
  gain: number;
  delay: number;
  env: SynthEnvelope;
  /** 飽和（tanh）0 = 無。 */
  drive: number;
  /** 振幅調變（Hz、深度 0..1）：棘輪、格柵、噴射爆裂。 */
  amFreq: number;
  amDepth: number;
  filter?: SynthFilter;
}

export interface NoiseLayer extends LayerBase {
  kind: 'noise';
  color: NoiseColor;
}

export interface ToneLayer extends LayerBase {
  kind: 'tone';
  wave: Waveform;
  freq: number;
  freqEnd: number;
  glide: number;
  /** FM（只對 sine）：調變頻率 = freq × fmRatio，調變指數 fmDepth。 */
  fmRatio: number;
  fmDepth: number;
  /** 額外的正弦泛音（頻率倍率；第 k 個振幅 1/(k+2)）：金屬、玻璃。 */
  partials: number[];
}

export type SynthLayer = NoiseLayer | ToneLayer;

export interface SynthReverb {
  /** 濕聲比例 0..1。 */
  mix: number;
  /** RT60（s）。 */
  decay: number;
  /** 空間大小（梳狀濾波延遲倍率）。 */
  size: number;
  /** 高頻阻尼 0..1。 */
  damp: number;
}

export interface SynthVary {
  /** 變體間的音高偏移（比例）。 */
  pitch: number;
  /** 時間（包絡、滑音）偏移（比例）。 */
  time: number;
  /** 濾波頻率偏移（比例）。 */
  filter: number;
  /** 各圖層音量偏移（比例）。 */
  gain: number;
}

export interface SynthRecipe {
  /** 緩衝長度（s，含殘響尾巴；循環音為一個循環的長度）。 */
  duration: number;
  /** 正規化後的峰值（dBFS）。 */
  peakDb: number;
  layers: SynthLayer[];
  reverb?: SynthReverb;
  vary: SynthVary;
  loop?: boolean;
}

export type AudioBusName = 'sfx' | 'ui' | 'music';

/** 一種音效：配方 + 播放規則。 */
export interface SoundDef {
  recipe: SynthRecipe;
  /** 預渲染的變體數（3–5；循環音 1–2）。 */
  variants: number;
  bus: AudioBusName;
  /** 發聲上限的類別（AUDIO_CONFIG.voices.categories）。 */
  category: string;
  /** 音量（dB）。 */
  gainDb: number;
  /** 優先序（高的可以搶占低的）。 */
  priority: number;
  /** 節流：同一音效最短間隔（s）。 */
  minInterval: number;
  /** 同一音效的同時發聲上限（0 = 只受類別限制）。 */
  maxInstances: number;
  /** 世界音源（呼叫端會給位置；沒給時以 2D 播放）。 */
  spatial?: boolean;
}

// ── 欄位規格（面板範圍 = 驗證範圍）───────────────────────

const n = (label: string, min: number, max: number, step: number): ParamSpec => ({ label, min, max, step });

/** 依欄位名稱（路徑最後一段）決定的範圍；面板與 validateRecipe 共用。 */
export const SYNTH_FIELD_SPECS: Readonly<Record<string, ParamSpec>> = {
  duration: n('長度 s', 0.02, 6, 0.01),
  peakDb: n('峰值 dBFS', -30, 0, 0.5),
  gain: n('音量', 0, 4, 0.01),
  delay: n('延遲 s', 0, 2, 0.001),
  drive: n('飽和', 0, 4, 0.01),
  amFreq: n('AM Hz', 0, 200, 0.1),
  amDepth: n('AM 深度', 0, 1, 0.01),
  attack: n('起音 s', 0, 2, 0.001),
  hold: n('保持 s', 0, 4, 0.001),
  decay: n('衰減 s', 0.001, 6, 0.001),
  freq: n('頻率 Hz', 10, 20000, 1),
  freqEnd: n('結束頻率 Hz', 10, 20000, 1),
  glide: n('滑音 s', 0, 2, 0.001),
  sweep: n('掃頻 s', 0, 2, 0.001),
  q: n('Q', 0.1, 30, 0.05),
  lfoFreq: n('LFO Hz', 0, 20, 0.01),
  lfoDepth: n('LFO 深度', 0, 0.95, 0.01),
  fmRatio: n('FM 倍率', 0, 8, 0.01),
  fmDepth: n('FM 指數', 0, 20, 0.05),
  partials: n('泛音倍率', 0.1, 16, 0.01),
  mix: n('殘響比例', 0, 1, 0.01),
  size: n('空間', 0.1, 2, 0.01),
  damp: n('阻尼', 0, 1, 0.01),
  pitch: n('變體音高', 0, 0.3, 0.005),
  time: n('變體時間', 0, 0.5, 0.005),
  filter: n('變體濾波', 0, 0.5, 0.005),
};

export const SYNTH_ENUMS = {
  color: ['white', 'pink', 'brown'],
  type: ['lowpass', 'highpass', 'bandpass'],
  wave: ['sine', 'triangle', 'saw', 'square'],
} as const;

/** 配方中所有數值欄位的路徑（例如 layers.0.filter.freq、layers.1.partials.0）；面板代理與驗證使用。 */
export function recipeNumericPaths(recipe: SynthRecipe): string[] {
  const out: string[] = [];
  const walk = (obj: unknown, prefix: string): void => {
    if (typeof obj === 'number') {
      out.push(prefix);
      return;
    }
    if (Array.isArray(obj)) {
      obj.forEach((v, i) => walk(v, prefix ? `${prefix}.${i}` : String(i)));
      return;
    }
    if (typeof obj === 'object' && obj !== null) {
      for (const [k, v] of Object.entries(obj)) walk(v, prefix ? `${prefix}.${k}` : k);
    }
  };
  walk(recipe, '');
  return out;
}

/** 路徑對應的欄位規格：取最後一個非數字段（partials.0 → partials）。 */
export function fieldSpecFor(path: string): ParamSpec | undefined {
  const parts = path.split('.');
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]!;
    if (!/^\d+$/.test(p)) {
      // vary.gain 與圖層 gain 同名但範圍不同
      if (p === 'gain' && parts[i - 1] === 'vary') return n('變體音量', 0, 0.5, 0.005);
      return SYNTH_FIELD_SPECS[p];
    }
  }
  return undefined;
}

export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const p of path.split('.')) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

export function setPath(obj: unknown, path: string, value: unknown): void {
  const parts = path.split('.');
  let cur: unknown = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (typeof cur !== 'object' || cur === null) return;
    cur = (cur as Record<string, unknown>)[parts[i]!];
  }
  if (typeof cur === 'object' && cur !== null) (cur as Record<string, unknown>)[parts[parts.length - 1]!] = value;
}

/** 驗證配方；回傳錯誤訊息（空陣列 = 合法）。不丟例外。 */
export function validateRecipe(recipe: unknown, label = 'recipe'): string[] {
  const errors: string[] = [];
  if (typeof recipe !== 'object' || recipe === null) return [`${label} 必須是物件`];
  const r = recipe as Partial<SynthRecipe>;
  if (!Array.isArray(r.layers) || r.layers.length === 0) errors.push(`${label}.layers 至少要有一個圖層`);
  if (typeof r.vary !== 'object' || r.vary === null) errors.push(`${label}.vary 必須是物件`);
  for (const path of recipeNumericPaths(r as SynthRecipe)) {
    const v = getPath(r, path) as number;
    const spec = fieldSpecFor(path);
    if (!Number.isFinite(v)) errors.push(`${label}.${path} 不是有限數值`);
    else if (!spec) errors.push(`${label}.${path} 是不認識的欄位`);
    else if ((spec.min !== undefined && v < spec.min) || (spec.max !== undefined && v > spec.max)) {
      errors.push(`${label}.${path} = ${v} 超出範圍 ${spec.min}–${spec.max}`);
    }
  }
  const required = ['duration', 'peakDb'] as const;
  for (const k of required) if (typeof r[k] !== 'number') errors.push(`${label}.${k} 必須是數值`);
  (r.layers ?? []).forEach((layer, i) => {
    const L = layer as Partial<SynthLayer> & Record<string, unknown>;
    const p = `${label}.layers.${i}`;
    if (L.kind !== 'noise' && L.kind !== 'tone') errors.push(`${p}.kind 必須是 noise 或 tone`);
    for (const k of ['gain', 'delay', 'drive', 'amFreq', 'amDepth']) if (typeof L[k] !== 'number') errors.push(`${p}.${k} 必須是數值`);
    const env = L.env as Partial<SynthEnvelope> | undefined;
    if (!env || typeof env.attack !== 'number' || typeof env.hold !== 'number' || typeof env.decay !== 'number') {
      errors.push(`${p}.env 需要 attack、hold、decay`);
    }
    if (L.kind === 'noise' && !(SYNTH_ENUMS.color as readonly string[]).includes(String(L.color))) errors.push(`${p}.color 不合法`);
    if (L.kind === 'tone') {
      if (!(SYNTH_ENUMS.wave as readonly string[]).includes(String(L.wave))) errors.push(`${p}.wave 不合法`);
      for (const k of ['freq', 'freqEnd', 'glide', 'fmRatio', 'fmDepth']) if (typeof L[k] !== 'number') errors.push(`${p}.${k} 必須是數值`);
      if (!Array.isArray(L.partials)) errors.push(`${p}.partials 必須是陣列`);
    }
    if (L.filter !== undefined) {
      const f = L.filter as Partial<SynthFilter>;
      if (!(SYNTH_ENUMS.type as readonly string[]).includes(String(f.type))) errors.push(`${p}.filter.type 不合法`);
      for (const k of ['freq', 'freqEnd', 'sweep', 'q', 'lfoFreq', 'lfoDepth'] as const) {
        if (typeof f[k] !== 'number') errors.push(`${p}.filter.${k} 必須是數值`);
      }
    }
    if (typeof L.delay === 'number' && typeof r.duration === 'number' && L.delay >= r.duration) {
      errors.push(`${p}.delay 不能超過配方長度`);
    }
  });
  return errors;
}

/** 驗證音效定義（配方 + 播放規則）。 */
export function validateSoundDef(id: string, def: Readonly<SoundDef>): string[] {
  const errors = validateRecipe(def.recipe, id);
  if (!Number.isInteger(def.variants) || def.variants < 1 || def.variants > 8) errors.push(`${id}.variants 必須是 1–8 的整數`);
  if (!def.recipe.loop && (def.variants < 3 || def.variants > 5)) errors.push(`${id}.variants：單次音效需要 3–5 個變體`);
  if (def.bus !== 'sfx' && def.bus !== 'ui' && def.bus !== 'music') errors.push(`${id}.bus 不合法`);
  if (!Number.isFinite(def.gainDb) || def.gainDb < -60 || def.gainDb > 12) errors.push(`${id}.gainDb 超出 -60–12`);
  if (!Number.isFinite(def.minInterval) || def.minInterval < 0 || def.minInterval > 5) errors.push(`${id}.minInterval 超出 0–5`);
  if (!Number.isInteger(def.maxInstances) || def.maxInstances < 0) errors.push(`${id}.maxInstances 必須是非負整數`);
  if (!Number.isFinite(def.priority)) errors.push(`${id}.priority 必須是數值`);
  if (typeof def.category !== 'string' || def.category === '') errors.push(`${id}.category 不能是空的`);
  return errors;
}

// ── 變體與武器參數 ───────────────────────────────────────

export function cloneRecipe(recipe: Readonly<SynthRecipe>): SynthRecipe {
  return JSON.parse(JSON.stringify(recipe)) as SynthRecipe;
}

/** 0..1 的亂數來源（core/Rng 的 float 相容）。 */
export interface RandomSource {
  float(): number;
}

const jitter = (rng: RandomSource, amount: number): number => 1 + (rng.float() * 2 - 1) * amount;

/**
 * 產生一個變體：所有音高（振盪器頻率）× (1 ± vary.pitch)，濾波頻率 × (1 ± vary.filter)，
 * 包絡與滑音時間 × (1 ± vary.time)，每個圖層音量 × (1 ± vary.gain)。結果夾在欄位範圍內。
 */
export function varyRecipe(recipe: Readonly<SynthRecipe>, rng: RandomSource): SynthRecipe {
  const out = cloneRecipe(recipe);
  const v = recipe.vary;
  const pitch = jitter(rng, v.pitch);
  const time = jitter(rng, v.time);
  const filt = jitter(rng, v.filter);
  const clampField = (key: string, x: number): number => {
    const s = SYNTH_FIELD_SPECS[key];
    return s ? Math.min(s.max ?? x, Math.max(s.min ?? x, x)) : x;
  };
  for (const L of out.layers) {
    L.gain = clampField('gain', L.gain * jitter(rng, v.gain));
    if (!out.loop) {
      L.env.hold = clampField('hold', L.env.hold * time);
      L.env.decay = clampField('decay', L.env.decay * time);
    }
    if (L.kind === 'tone') {
      L.freq = clampField('freq', L.freq * pitch);
      L.freqEnd = clampField('freqEnd', L.freqEnd * pitch);
      L.glide = clampField('glide', L.glide * time);
    }
    if (L.filter) {
      L.filter.freq = clampField('freq', L.filter.freq * filt);
      L.filter.freqEnd = clampField('freqEnd', L.filter.freqEnd * filt);
      L.filter.sweep = clampField('sweep', L.filter.sweep * time);
    }
  }
  return out;
}

/**
 * 武器開火配方：以 WeaponDef.audio.params 調整基礎配方（M2 生成的武器沿用）。
 * pitch：所有音高與濾波頻率倍率；body／crack／charge：對應標籤圖層的音量倍率（charge 預設 0 = 關閉）；
 * tail：殘響比例與長度倍率。未知的參數忽略。
 */
export function weaponFireRecipe(base: Readonly<SynthRecipe>, params: Readonly<Record<string, number>>): SynthRecipe {
  const out = cloneRecipe(base);
  const num = (k: string, d: number): number => {
    const x = params[k];
    return typeof x === 'number' && Number.isFinite(x) ? x : d;
  };
  const pitch = Math.min(4, Math.max(0.25, num('pitch', 1)));
  const scale: Record<string, number> = {
    body: Math.max(0, num('body', 1)),
    crack: Math.max(0, num('crack', 1)),
    charge: Math.max(0, num('charge', 0)),
  };
  const tail = Math.max(0, num('tail', 0.5));
  const cl = (key: string, x: number): number => {
    const s = SYNTH_FIELD_SPECS[key]!;
    return Math.min(s.max!, Math.max(s.min!, x));
  };
  out.layers = out.layers.filter((L) => !(L.tag === 'charge' && scale.charge === 0));
  for (const L of out.layers) {
    const k = L.tag ? scale[L.tag] : undefined;
    if (k !== undefined) L.gain = cl('gain', L.gain * k);
    if (L.kind === 'tone') {
      L.freq = cl('freq', L.freq * pitch);
      L.freqEnd = cl('freqEnd', L.freqEnd * pitch);
    }
    if (L.filter) {
      L.filter.freq = cl('freq', L.filter.freq * pitch);
      L.filter.freqEnd = cl('freqEnd', L.filter.freqEnd * pitch);
    }
  }
  if (out.reverb) {
    // tail 0.5 = 配方原值；0 = 乾聲；1 = 比例與長度都 ×2（上限依欄位範圍）
    out.reverb.mix = cl('mix', out.reverb.mix * tail * 2);
    out.reverb.decay = cl('decay', out.reverb.decay * (0.5 + tail));
  }
  return out;
}

/** 武器參數的簽章（快取 key；參數改變時重新渲染）。 */
export function weaponSoundKey(fire: string, params: Readonly<Record<string, number>>): string {
  const keys = Object.keys(params).sort();
  let s = `fire.${fire}`;
  for (const k of keys) s += `|${k}=${params[k]}`;
  return s;
}

// ── 建構輔助（補齊預設值，資料保持完整，面板才找得到每個欄位）──

type LayerInit = Partial<Omit<LayerBase, 'env' | 'filter'>> & {
  env?: Partial<SynthEnvelope>;
  filter?: Partial<SynthFilter> & { type: FilterType; freq: number };
};

function env(e: Partial<SynthEnvelope> | undefined): SynthEnvelope {
  return { attack: e?.attack ?? 0.001, hold: e?.hold ?? 0, decay: e?.decay ?? 0.1 };
}

function filter(f: LayerInit['filter']): SynthFilter | undefined {
  if (!f) return undefined;
  return {
    type: f.type,
    freq: f.freq,
    freqEnd: f.freqEnd ?? f.freq,
    sweep: f.sweep ?? 0,
    q: f.q ?? 0.707,
    lfoFreq: f.lfoFreq ?? 0,
    lfoDepth: f.lfoDepth ?? 0,
  };
}

function base(init: LayerInit): Omit<LayerBase, 'filter'> & { filter?: SynthFilter } {
  const out: Omit<LayerBase, 'filter'> & { filter?: SynthFilter } = {
    gain: init.gain ?? 1,
    delay: init.delay ?? 0,
    env: env(init.env),
    drive: init.drive ?? 0,
    amFreq: init.amFreq ?? 0,
    amDepth: init.amDepth ?? 0,
  };
  if (init.tag !== undefined) out.tag = init.tag;
  const f = filter(init.filter);
  if (f) out.filter = f;
  return out;
}

export function noise(color: NoiseColor, init: LayerInit = {}): NoiseLayer {
  return { kind: 'noise', color, ...base(init) };
}

export function tone(
  wave: Waveform,
  freq: number,
  init: LayerInit & { freqEnd?: number; glide?: number; fmRatio?: number; fmDepth?: number; partials?: number[] } = {},
): ToneLayer {
  return {
    kind: 'tone',
    wave,
    freq,
    freqEnd: init.freqEnd ?? freq,
    glide: init.glide ?? 0,
    fmRatio: init.fmRatio ?? 0,
    fmDepth: init.fmDepth ?? 0,
    partials: init.partials ? [...init.partials] : [],
    ...base(init),
  };
}

function recipe(
  duration: number,
  layers: SynthLayer[],
  opts: { reverb?: Partial<SynthReverb>; vary?: Partial<SynthVary>; peakDb?: number; loop?: boolean } = {},
): SynthRecipe {
  const out: SynthRecipe = {
    duration,
    peakDb: opts.peakDb ?? -1,
    layers,
    vary: { pitch: 0.04, time: 0.1, filter: 0.12, gain: 0.1, ...opts.vary },
  };
  if (opts.reverb) out.reverb = { mix: 0.2, decay: 0.8, size: 0.6, damp: 0.4, ...opts.reverb };
  if (opts.loop) out.loop = true;
  return out;
}

interface DefInit {
  variants?: number;
  bus?: AudioBusName;
  gainDb?: number;
  priority?: number;
  minInterval?: number;
  maxInstances?: number;
  spatial?: boolean;
}

function sound(category: string, r: SynthRecipe, init: DefInit = {}): SoundDef {
  const out: SoundDef = {
    recipe: r,
    variants: init.variants ?? (r.loop ? 1 : 4),
    bus: init.bus ?? 'sfx',
    category,
    gainDb: init.gainDb ?? 0,
    priority: init.priority ?? 50,
    minInterval: init.minInterval ?? 0,
    maxInstances: init.maxInstances ?? 0,
  };
  if (init.spatial) out.spatial = true;
  return out;
}

// ── 音效清單 ─────────────────────────────────────────────

/** 武器開火的基礎配方（WeaponDef.audio.fire → fire.<id>；再以 audio.params 調整）。 */
export const WEAPON_FIRE_RECIPES: Readonly<Record<string, SynthRecipe>> = {
  // 突擊步槍：乾脆的中頻爆裂 + 短促低頻 + 機件聲
  rifle: recipe(
    0.75,
    [
      noise('white', { tag: 'crack', gain: 1, env: { decay: 0.11 }, filter: { type: 'bandpass', freq: 2600, freqEnd: 1100, sweep: 0.04, q: 0.8 } }),
      tone('sine', 190, { tag: 'body', freqEnd: 55, glide: 0.03, gain: 1.1, env: { decay: 0.16 }, drive: 0.6 }),
      noise('white', { tag: 'crack', gain: 0.35, env: { decay: 0.035 }, filter: { type: 'highpass', freq: 5000 } }),
      tone('triangle', 1450, { gain: 0.08, delay: 0.02, env: { decay: 0.05 }, partials: [2.7, 4.2] }),
    ],
    { reverb: { mix: 0.22, decay: 0.7, size: 0.7 }, vary: { pitch: 0.03, filter: 0.08 } },
  ),
  // 霰彈槍：寬、重的低頻與粗糙中頻
  shotgun: recipe(
    1.3,
    [
      tone('sine', 130, { tag: 'body', freqEnd: 38, glide: 0.06, gain: 1.3, env: { decay: 0.32 }, drive: 0.9 }),
      noise('white', { tag: 'crack', gain: 0.9, env: { decay: 0.22 }, filter: { type: 'bandpass', freq: 1500, freqEnd: 500, sweep: 0.08, q: 0.6 } }),
      noise('brown', { tag: 'body', gain: 0.8, env: { decay: 0.4 }, filter: { type: 'lowpass', freq: 900, freqEnd: 250, sweep: 0.2 } }),
    ],
    { reverb: { mix: 0.3, decay: 1.2, size: 0.9 }, vary: { pitch: 0.03 } },
  ),
  // 重型手炮：高能量的爆裂 + 金屬餘響
  handcannon: recipe(
    1.1,
    [
      tone('sine', 150, { tag: 'body', freqEnd: 42, glide: 0.045, gain: 1.2, env: { decay: 0.26 }, drive: 1.1 }),
      noise('white', { tag: 'crack', gain: 1, env: { decay: 0.14 }, filter: { type: 'bandpass', freq: 3200, freqEnd: 900, sweep: 0.05, q: 1 } }),
      tone('triangle', 880, { gain: 0.12, delay: 0.005, env: { decay: 0.25 }, partials: [2.31, 3.87] }),
    ],
    { reverb: { mix: 0.28, decay: 1.0, size: 0.85 } },
  ),
  // 磁軌狙擊槍：電磁「啪嚓」+ 下滑的嗡鳴 + 長尾巴；charge 圖層為啟動的上升音
  railgun: recipe(
    1.6,
    [
      tone('saw', 1800, { tag: 'charge', freqEnd: 5200, glide: 0.03, gain: 0.25, env: { attack: 0.002, decay: 0.05 }, filter: { type: 'lowpass', freq: 7000 } }),
      noise('white', { tag: 'crack', gain: 0.9, env: { decay: 0.08 }, filter: { type: 'highpass', freq: 2800 } }),
      tone('square', 1600, { tag: 'crack', freqEnd: 140, glide: 0.07, gain: 0.35, env: { decay: 0.3 }, filter: { type: 'lowpass', freq: 5000, freqEnd: 900, sweep: 0.15 } }),
      tone('sine', 95, { tag: 'body', freqEnd: 32, glide: 0.08, gain: 1.1, env: { decay: 0.45 }, drive: 0.7 }),
      tone('sine', 420, { gain: 0.25, env: { attack: 0.01, decay: 0.6 }, fmRatio: 1.41, fmDepth: 2.5, amFreq: 31, amDepth: 0.4 }),
    ],
    { reverb: { mix: 0.4, decay: 1.5, size: 1.1, damp: 0.3 } },
  ),
  // 電漿發射器：低沉的「噗咻」+ 氣泡感 FM
  plasma: recipe(
    1.0,
    [
      tone('saw', 320, { tag: 'body', freqEnd: 85, glide: 0.1, gain: 0.8, env: { attack: 0.004, decay: 0.32 }, filter: { type: 'lowpass', freq: 2400, freqEnd: 380, sweep: 0.12, q: 2 } }),
      tone('sine', 230, { gain: 0.6, freqEnd: 140, glide: 0.12, env: { decay: 0.28 }, fmRatio: 1.5, fmDepth: 3 }),
      noise('pink', { tag: 'crack', gain: 0.6, env: { decay: 0.2 }, filter: { type: 'bandpass', freq: 900, freqEnd: 400, sweep: 0.1, q: 0.9 } }),
    ],
    { reverb: { mix: 0.28, decay: 0.9, size: 0.8 } },
  ),
};

/** 武器開火音效的播放規則（每把武器共用）。 */
export const WEAPON_FIRE_DEF: Omit<SoundDef, 'recipe'> = {
  variants: 4,
  bus: 'sfx',
  category: 'weapon',
  gainDb: -2,
  priority: 90,
  minInterval: 0.02,
  maxInstances: 4,
};

const click = (freq: number, decay: number, gain = 1, delay = 0): NoiseLayer =>
  noise('white', { gain, delay, env: { decay }, filter: { type: 'bandpass', freq, q: 1.6 } });
const thud = (freq: number, decay: number, gain = 1, delay = 0): ToneLayer =>
  tone('sine', freq, { freqEnd: freq * 0.55, glide: decay * 0.4, gain, delay, env: { decay } });
const ring = (freq: number, decay: number, gain: number, partials: number[], delay = 0): ToneLayer =>
  tone('triangle', freq, { gain, delay, env: { decay }, partials });

/** 全部音效（武器開火另外由 WEAPON_FIRE_RECIPES 產生，id 為 fire.<archetype>）。 */
export const SOUND_DEFS: Record<string, SoundDef> = {
  // ── 武器 ──
  dryFire: sound('weapon', recipe(0.1, [click(3200, 0.018), tone('sine', 2400, { gain: 0.3, env: { decay: 0.012 } })]), {
    gainDb: -6,
    minInterval: 0.08,
  }),
  'reload.magOut': sound('weapon', recipe(0.28, [click(1800, 0.05), ring(620, 0.07, 0.25, [2.7, 5.1]), click(2600, 0.03, 0.6, 0.045)]), {
    gainDb: -5,
  }),
  'reload.magIn': sound('weapon', recipe(0.22, [click(2400, 0.03), thud(210, 0.06, 0.8), ring(980, 0.05, 0.18, [2.2])]), { gainDb: -4 }),
  'reload.cellOut': sound(
    'weapon',
    recipe(0.3, [
      tone('sine', 1300, { freqEnd: 380, glide: 0.05, gain: 0.5, env: { decay: 0.15 }, fmRatio: 2, fmDepth: 1.5 }),
      click(2000, 0.04, 0.7),
    ]),
    { gainDb: -6 },
  ),
  'reload.cellIn': sound(
    'weapon',
    recipe(0.35, [
      click(2600, 0.03),
      tone('sine', 420, { freqEnd: 1500, glide: 0.08, gain: 0.45, delay: 0.02, env: { attack: 0.01, decay: 0.2 } }),
      thud(180, 0.05, 0.6),
    ]),
    { gainDb: -5 },
  ),
  'reload.cylinderOpen': sound('weapon', recipe(0.25, [click(2200, 0.03), ring(1350, 0.09, 0.3, [1.9, 3.3]), click(1500, 0.04, 0.5, 0.06)]), {
    gainDb: -5,
  }),
  'reload.cylinderClose': sound('weapon', recipe(0.3, [click(1900, 0.03), thud(260, 0.06, 0.8), ring(1700, 0.12, 0.3, [2.4, 3.9])]), {
    gainDb: -4,
  }),
  'reload.rack': sound('weapon', recipe(0.32, [click(2000, 0.035), ring(800, 0.05, 0.2, [2.5]), click(1500, 0.04, 0.9, 0.08), thud(240, 0.05, 0.5, 0.08)]), {
    gainDb: -4,
  }),
  'reload.shell': sound('weapon', recipe(0.2, [click(1200, 0.04, 0.8), thud(300, 0.05, 0.9), click(3000, 0.015, 0.3, 0.01)]), {
    gainDb: -6,
  }),
  'reload.pumpBack': sound(
    'weapon',
    recipe(0.25, [noise('white', { gain: 0.7, env: { attack: 0.01, decay: 0.06 }, filter: { type: 'bandpass', freq: 900, q: 1.2 } }), click(1600, 0.04, 0.9, 0.04)]),
    { gainDb: -4 },
  ),
  'reload.pumpForward': sound('weapon', recipe(0.25, [click(1300, 0.04), thud(220, 0.06, 0.8, 0.01), ring(700, 0.06, 0.15, [2.3])]), {
    gainDb: -4,
  }),
  'swap.out': sound(
    'weapon',
    recipe(0.3, [noise('pink', { gain: 0.6, env: { attack: 0.02, decay: 0.12 }, filter: { type: 'bandpass', freq: 1500, q: 0.7 } }), click(2200, 0.03, 0.5, 0.1)]),
    { gainDb: -9, minInterval: 0.05 },
  ),
  'swap.in': sound(
    'weapon',
    recipe(0.3, [noise('pink', { gain: 0.5, env: { attack: 0.015, decay: 0.1 }, filter: { type: 'bandpass', freq: 1800, q: 0.7 } }), ring(1500, 0.05, 0.3, [2.1], 0.06), click(2600, 0.025, 0.6, 0.06)]),
    { gainDb: -7, minInterval: 0.05 },
  ),
  'ads.in': sound('weapon', recipe(0.2, [noise('pink', { gain: 0.6, env: { attack: 0.03, decay: 0.08 }, filter: { type: 'lowpass', freq: 1400 } }), click(3000, 0.012, 0.25, 0.04)]), {
    gainDb: -12,
    minInterval: 0.08,
  }),
  'ads.out': sound('weapon', recipe(0.18, [noise('pink', { gain: 0.6, env: { attack: 0.02, decay: 0.07 }, filter: { type: 'lowpass', freq: 1900 } })]), {
    gainDb: -14,
    minInterval: 0.08,
  }),
  'melee.swing': sound(
    'weapon',
    recipe(0.32, [noise('white', { gain: 1, env: { attack: 0.05, decay: 0.15 }, filter: { type: 'bandpass', freq: 500, freqEnd: 2200, sweep: 0.08, q: 1.5 } })]),
    { gainDb: -6 },
  ),
  'melee.hit': sound('weapon', recipe(0.4, [thud(160, 0.12, 1.2), click(1200, 0.06, 0.8), ring(520, 0.1, 0.15, [2.6])], { reverb: { mix: 0.15, decay: 0.5 } }), {
    gainDb: -2,
  }),
  'plasma.flight': sound(
    'weapon',
    recipe(
      1.2,
      [
        tone('sine', 180, { gain: 0.7, fmRatio: 0.5, fmDepth: 2, amFreq: 10, amDepth: 0.3 }),
        noise('pink', { gain: 0.5, filter: { type: 'bandpass', freq: 750, q: 1.2, lfoFreq: 2.5, lfoDepth: 0.3 } }),
      ],
      { loop: true, vary: { pitch: 0.05 } },
    ),
    { gainDb: -6, spatial: true },
  ),
  explosion: sound(
    'explosion',
    recipe(
      2.2,
      [
        tone('sine', 85, { freqEnd: 28, glide: 0.15, gain: 1.3, env: { decay: 0.8 }, drive: 1.3 }),
        noise('brown', { gain: 1.1, env: { decay: 1.2 }, filter: { type: 'lowpass', freq: 1600, freqEnd: 260, sweep: 0.3 } }),
        noise('white', { gain: 0.5, env: { decay: 0.18 }, filter: { type: 'bandpass', freq: 2500, q: 0.8 }, amFreq: 43, amDepth: 0.5 }),
      ],
      { reverb: { mix: 0.38, decay: 1.8, size: 1.2 } },
    ),
    { gainDb: 0, priority: 85, maxInstances: 3, spatial: true },
  ),
  impact: sound('impact', recipe(0.14, [click(3200, 0.03, 0.9), ring(2300, 0.04, 0.2, [1.7, 2.9])]), {
    gainDb: -14,
    priority: 10,
    minInterval: 0.025,
    spatial: true,
  }),

  // ── 移動 ──
  'step.metal': sound('footstep', recipe(0.22, [thud(125, 0.05, 1), click(1800, 0.04, 0.7), ring(1100, 0.07, 0.12, [2.4])]), {
    gainDb: -11,
    minInterval: 0.07,
  }),
  'step.grate': sound('footstep', recipe(0.22, [thud(140, 0.04, 0.8), noise('white', { gain: 0.8, env: { decay: 0.07 }, filter: { type: 'bandpass', freq: 2400, q: 2 }, amFreq: 60, amDepth: 0.7 })]), {
    gainDb: -11,
    minInterval: 0.07,
  }),
  'step.glass': sound('footstep', recipe(0.26, [thud(150, 0.04, 0.6), tone('sine', 3200, { gain: 0.25, env: { decay: 0.08 }, partials: [1.6, 2.3] }), noise('white', { gain: 0.3, env: { decay: 0.02 }, filter: { type: 'highpass', freq: 5000 } })]), {
    gainDb: -12,
    minInterval: 0.07,
  }),
  jump: sound(
    'movement',
    recipe(0.26, [
      noise('pink', { gain: 0.7, env: { attack: 0.01, decay: 0.1 }, filter: { type: 'bandpass', freq: 900, q: 0.8 } }),
      thud(140, 0.04, 0.6),
      tone('sine', 600, { freqEnd: 950, glide: 0.04, gain: 0.12, env: { decay: 0.08 } }),
    ]),
    { gainDb: -10, minInterval: 0.05 },
  ),
  doubleJump: sound(
    'movement',
    recipe(0.5, [
      noise('white', { gain: 0.9, env: { attack: 0.005, decay: 0.25 }, filter: { type: 'bandpass', freq: 800, freqEnd: 280, sweep: 0.1, q: 0.9 } }),
      thud(95, 0.15, 0.9),
      noise('brown', { gain: 0.6, env: { decay: 0.3 }, filter: { type: 'lowpass', freq: 600 } }),
    ]),
    { gainDb: -6, minInterval: 0.05 },
  ),
  jet: sound(
    'movement',
    recipe(
      1.4,
      [
        noise('brown', { gain: 1, filter: { type: 'lowpass', freq: 1100, q: 0.8, lfoFreq: 0.7, lfoDepth: 0.15 } }),
        noise('white', { gain: 0.35, filter: { type: 'bandpass', freq: 2500, q: 0.7 }, amFreq: 23, amDepth: 0.25 }),
        tone('sine', 72, { gain: 0.4, amFreq: 7, amDepth: 0.2 }),
      ],
      { loop: true },
    ),
    { gainDb: -8 },
  ),
  'land.light': sound('movement', recipe(0.26, [thud(115, 0.08, 1), noise('white', { gain: 0.6, env: { decay: 0.05 }, filter: { type: 'bandpass', freq: 1000, q: 0.9 } })]), {
    gainDb: -8,
    minInterval: 0.08,
  }),
  'land.heavy': sound(
    'movement',
    recipe(
      0.85,
      [
        tone('sine', 80, { freqEnd: 34, glide: 0.08, gain: 1.3, env: { decay: 0.3 }, drive: 1.2 }),
        noise('white', { gain: 0.6, env: { decay: 0.22 }, filter: { type: 'lowpass', freq: 1600, freqEnd: 500, sweep: 0.1 } }),
        ring(410, 0.4, 0.12, [2.1, 3.7]),
      ],
      { reverb: { mix: 0.18, decay: 0.7 } },
    ),
    { gainDb: -3, minInterval: 0.1 },
  ),
  'slide.start': sound('movement', recipe(0.38, [noise('white', { gain: 0.8, env: { attack: 0.01, decay: 0.2 }, filter: { type: 'bandpass', freq: 1400, freqEnd: 3000, sweep: 0.1, q: 1 } }), thud(120, 0.05, 0.6)]), {
    gainDb: -8,
    minInterval: 0.1,
  }),
  slide: sound(
    'movement',
    recipe(
      1.0,
      [
        noise('white', { gain: 0.8, filter: { type: 'bandpass', freq: 2200, q: 0.8, lfoFreq: 7, lfoDepth: 0.25 } }),
        noise('brown', { gain: 0.6, filter: { type: 'lowpass', freq: 420 } }),
      ],
      { loop: true },
    ),
    { gainDb: -12 },
  ),
  wallRun: sound(
    'movement',
    recipe(
      1.0,
      [
        noise('white', { gain: 0.7, filter: { type: 'bandpass', freq: 1600, q: 1.4, lfoFreq: 3, lfoDepth: 0.3 }, amFreq: 6, amDepth: 0.45 }),
        noise('brown', { gain: 0.5, filter: { type: 'lowpass', freq: 320 } }),
      ],
      { loop: true },
    ),
    { gainDb: -13 },
  ),
  wallJump: sound(
    'movement',
    recipe(0.42, [thud(150, 0.08, 1), noise('pink', { gain: 0.7, env: { attack: 0.01, decay: 0.18 }, filter: { type: 'bandpass', freq: 1200, q: 0.8 } }), ring(900, 0.1, 0.15, [2.6])]),
    { gainDb: -7, minInterval: 0.05 },
  ),
  mantle: sound(
    'movement',
    recipe(0.48, [
      click(1400, 0.06, 0.8),
      thud(200, 0.06, 0.7),
      noise('pink', { gain: 0.6, delay: 0.12, env: { attack: 0.02, decay: 0.15 }, filter: { type: 'bandpass', freq: 900, q: 0.8 } }),
    ]),
    { gainDb: -8, minInterval: 0.1 },
  ),
  dash: sound(
    'movement',
    recipe(
      0.5,
      [
        noise('white', { gain: 1, env: { attack: 0.005, decay: 0.22 }, filter: { type: 'bandpass', freq: 400, freqEnd: 3000, sweep: 0.08, q: 1.2 } }),
        tone('sine', 220, { freqEnd: 80, glide: 0.1, gain: 0.5, env: { decay: 0.15 } }),
      ],
      { reverb: { mix: 0.15, decay: 0.5 } },
    ),
    { gainDb: -4, minInterval: 0.05 },
  ),
  'grapple.fire': sound(
    'movement',
    recipe(0.36, [
      tone('saw', 900, { freqEnd: 300, glide: 0.1, gain: 0.4, env: { decay: 0.2 }, filter: { type: 'lowpass', freq: 4000 } }),
      click(2400, 0.03, 0.8),
      noise('white', { gain: 0.3, env: { decay: 0.05 }, filter: { type: 'highpass', freq: 4000 } }),
    ]),
    { gainDb: -7, minInterval: 0.05 },
  ),
  'grapple.attach': sound('movement', recipe(0.5, [ring(700, 0.25, 0.4, [2.3, 4.1]), click(2500, 0.04, 0.9), thud(160, 0.06, 0.8)]), {
    gainDb: -5,
    minInterval: 0.05,
  }),
  'grapple.reel': sound(
    'movement',
    recipe(
      0.75,
      [
        tone('saw', 140, { gain: 0.6, amFreq: 32, amDepth: 0.9, filter: { type: 'bandpass', freq: 1800, q: 1.2 } }),
        noise('white', { gain: 0.3, filter: { type: 'highpass', freq: 3000 }, amFreq: 32, amDepth: 0.8 }),
      ],
      { loop: true },
    ),
    { gainDb: -10 },
  ),
  'grapple.release': sound('movement', recipe(0.2, [click(3000, 0.05, 0.7), tone('sine', 1200, { freqEnd: 600, glide: 0.04, gain: 0.3, env: { decay: 0.06 } })]), {
    gainDb: -9,
    minInterval: 0.05,
  }),
  wind: sound(
    'ambient',
    recipe(
      4.0,
      [
        noise('pink', { gain: 1, filter: { type: 'bandpass', freq: 520, q: 0.5, lfoFreq: 0.5, lfoDepth: 0.4 } }),
        noise('white', { gain: 0.25, filter: { type: 'highpass', freq: 3000, lfoFreq: 0.75, lfoDepth: 0.3 } }),
      ],
      { loop: true },
    ),
    { gainDb: -10 },
  ),
  abilityReady: sound('feedback', recipe(0.16, [tone('sine', 1320, { gain: 0.6, env: { decay: 0.08 } }), tone('sine', 1980, { gain: 0.4, delay: 0.04, env: { decay: 0.08 } })]), {
    gainDb: -16,
    minInterval: 0.1,
  }),

  // ── 戰鬥回饋 ──
  hit: sound('feedback', recipe(0.08, [tone('sine', 2600, { gain: 0.8, env: { decay: 0.03 } }), noise('white', { gain: 0.3, env: { decay: 0.012 }, filter: { type: 'highpass', freq: 6000 } })]), {
    gainDb: -8,
    priority: 70,
    minInterval: 0.03,
    maxInstances: 2,
  }),
  'hit.crit': sound('feedback', recipe(0.16, [tone('sine', 4200, { gain: 0.7, env: { decay: 0.08 }, partials: [1.5] }), tone('sine', 2600, { gain: 0.4, env: { decay: 0.03 } })]), {
    gainDb: -7,
    priority: 72,
    minInterval: 0.03,
    maxInstances: 2,
  }),
  'hit.kill': sound(
    'feedback',
    recipe(0.45, [tone('sine', 900, { freqEnd: 620, glide: 0.06, gain: 0.8, env: { decay: 0.15 } }), tone('sine', 1800, { gain: 0.4, env: { decay: 0.12 } }), click(3000, 0.03, 0.5)], {
      reverb: { mix: 0.2, decay: 0.6 },
    }),
    { gainDb: -6, priority: 80, minInterval: 0.05, maxInstances: 2 },
  ),
  shieldBreak: sound(
    'feedback',
    recipe(
      0.9,
      [
        noise('white', { gain: 0.8, env: { decay: 0.3 }, filter: { type: 'highpass', freq: 4000 }, amFreq: 37, amDepth: 0.5 }),
        tone('sine', 2800, { gain: 0.35, env: { decay: 0.35 }, partials: [1.37, 1.93, 2.71] }),
        tone('sine', 320, { freqEnd: 100, glide: 0.08, gain: 0.7, env: { decay: 0.2 } }),
      ],
      { reverb: { mix: 0.3, decay: 0.9 } },
    ),
    { gainDb: -3, priority: 88, minInterval: 0.2 },
  ),
  'hurt.shield': sound('feedback', recipe(0.26, [tone('sine', 520, { freqEnd: 200, glide: 0.04, gain: 0.7, env: { decay: 0.1 }, fmRatio: 3, fmDepth: 2 }), click(2000, 0.06, 0.6)]), {
    gainDb: -7,
    priority: 75,
    minInterval: 0.05,
  }),
  'hurt.health': sound('feedback', recipe(0.32, [tone('sine', 125, { freqEnd: 52, glide: 0.06, gain: 1.1, env: { decay: 0.15 }, drive: 1 }), noise('brown', { gain: 0.6, env: { decay: 0.1 }, filter: { type: 'lowpass', freq: 800 } })]), {
    gainDb: -5,
    priority: 78,
    minInterval: 0.05,
  }),
  heartbeat: sound('feedback', recipe(0.6, [thud(62, 0.12, 1), thud(55, 0.14, 0.8, 0.22)], { vary: { pitch: 0.02, time: 0.05 } }), {
    gainDb: -6,
    priority: 60,
    minInterval: 0.25,
  }),
  shieldRecharge: sound(
    'feedback',
    recipe(0.6, [tone('sine', 420, { freqEnd: 1250, glide: 0.18, gain: 0.5, env: { attack: 0.05, decay: 0.4 }, amFreq: 18, amDepth: 0.3 })]),
    { gainDb: -14, minInterval: 0.5 },
  ),
  death: sound(
    'feedback',
    recipe(
      1.8,
      [
        tone('saw', 200, { freqEnd: 48, glide: 0.4, gain: 0.6, env: { decay: 1.0 }, filter: { type: 'lowpass', freq: 800 } }),
        noise('brown', { gain: 0.6, env: { decay: 0.8 }, filter: { type: 'lowpass', freq: 600 } }),
      ],
      { reverb: { mix: 0.45, decay: 1.6 } },
    ),
    { gainDb: -4, priority: 95, minInterval: 0.5 },
  ),
  revive: sound(
    'feedback',
    recipe(1.0, [tone('sine', 300, { freqEnd: 600, glide: 0.25, gain: 0.5, env: { attack: 0.1, decay: 0.5 } }), tone('sine', 450, { freqEnd: 900, glide: 0.25, gain: 0.35, env: { attack: 0.1, decay: 0.5 } })], {
      reverb: { mix: 0.35, decay: 1.0 },
    }),
    { gainDb: -10, priority: 60, minInterval: 0.5 },
  ),

  // ── 敵人（M1-12 訓練無人機；M3 的敵人沿用）──
  'enemy.fire': sound(
    'enemy',
    recipe(0.42, [tone('sine', 700, { freqEnd: 280, glide: 0.08, gain: 0.7, env: { decay: 0.2 }, fmRatio: 1.5, fmDepth: 2 }), noise('pink', { gain: 0.5, env: { decay: 0.1 }, filter: { type: 'bandpass', freq: 1200, q: 1 } })], {
      reverb: { mix: 0.15, decay: 0.6 },
    }),
    { gainDb: -6, priority: 65, minInterval: 0.03, spatial: true },
  ),
  'enemy.impact': sound('enemy', recipe(0.36, [noise('white', { gain: 0.8, env: { decay: 0.15 }, filter: { type: 'bandpass', freq: 1800, q: 1 } }), thud(300, 0.1, 0.6)]), {
    gainDb: -8,
    priority: 40,
    minInterval: 0.03,
    spatial: true,
  }),
  // ── 敵人預警與攻擊（M3-01）：預警音要在混戰中聽得出來（高優先），上行音高 = 蓄力、警報脈衝 = 地面範圍與雷射鎖定。──
  'enemy.charge': sound(
    'enemy',
    recipe(0.55, [
      tone('saw', 300, { freqEnd: 1400, glide: 0.45, gain: 0.35, env: { attack: 0.05, hold: 0.3, decay: 0.15 }, filter: { type: 'lowpass', freq: 2600 } }),
      tone('sine', 600, { freqEnd: 2200, glide: 0.45, gain: 0.3, env: { attack: 0.05, hold: 0.3, decay: 0.15 }, amFreq: 18, amDepth: 0.5 }),
    ]),
    { gainDb: -6, priority: 88, minInterval: 0.08, maxInstances: 3, spatial: true },
  ),
  'enemy.warn': sound(
    'enemy',
    recipe(0.5, [tone('square', 880, { gain: 0.3, env: { attack: 0.005, hold: 0.25, decay: 0.15 }, amFreq: 12, amDepth: 1, filter: { type: 'lowpass', freq: 3200 } }), thud(140, 0.2, 0.5)]),
    { gainDb: -5, priority: 90, minInterval: 0.08, maxInstances: 3, spatial: true },
  ),
  'enemy.lock': sound('enemy', recipe(0.25, [click(3200, 0.02, 0.8), tone('sine', 1760, { gain: 0.45, env: { decay: 0.18 } })]), {
    gainDb: -4,
    priority: 92,
    minInterval: 0.05,
    maxInstances: 3,
    spatial: true,
  }),
  'enemy.slam': sound(
    'explosion',
    recipe(
      1,
      [
        tone('sine', 90, { freqEnd: 35, glide: 0.15, gain: 1.1, env: { decay: 0.45 }, drive: 1 }),
        noise('brown', { gain: 0.9, env: { decay: 0.4 }, filter: { type: 'lowpass', freq: 1200, freqEnd: 300, sweep: 0.2 } }),
        click(900, 0.04, 0.8),
      ],
      { reverb: { mix: 0.25, decay: 0.9 } },
    ),
    { gainDb: -3, priority: 85, minInterval: 0.1, maxInstances: 3, spatial: true },
  ),
  'enemy.alert': sound('enemy', recipe(0.3, [tone('square', 520, { freqEnd: 780, glide: 0.06, gain: 0.3, env: { decay: 0.16 }, filter: { type: 'lowpass', freq: 2400 } })]), {
    gainDb: -10,
    priority: 50,
    minInterval: 0.25,
    maxInstances: 2,
    spatial: true,
  }),
  // ── 敵人陣容（M3-02）：各種攻擊與能力的專屬聲音（世界音源）。──
  // 長眼的軌道砲：尖銳的爆裂 + 下滑的電弧尾音（長距離也聽得出來）。
  'enemy.rail': sound(
    'enemy',
    recipe(
      0.9,
      [
        click(4200, 0.03, 1),
        tone('saw', 2600, { freqEnd: 240, glide: 0.07, gain: 0.55, env: { decay: 0.35 }, filter: { type: 'lowpass', freq: 5200, freqEnd: 900, sweep: 0.15 } }),
        noise('white', { gain: 0.5, env: { decay: 0.18 }, filter: { type: 'highpass', freq: 2500 } }),
        thud(120, 0.25, 0.6),
      ],
      { reverb: { mix: 0.3, decay: 1.2, size: 0.9 } },
    ),
    { gainDb: -2, priority: 80, minInterval: 0.05, maxInstances: 3, spatial: true },
  ),
  // 蜂刺與砲台的小型掃射：短促的高頻脈衝。
  'enemy.needle': sound(
    'enemy',
    recipe(0.22, [tone('square', 1500, { freqEnd: 700, glide: 0.03, gain: 0.35, env: { decay: 0.07 }, filter: { type: 'lowpass', freq: 3600 } }), click(2600, 0.02, 0.5)]),
    { gainDb: -10, priority: 45, minInterval: 0.025, maxInstances: 4, spatial: true },
  ),
  // 手雷與火箭發射：低沉的推進聲 + 嘶聲。
  'enemy.launch': sound(
    'enemy',
    recipe(
      0.7,
      [
        thud(160, 0.18, 0.9),
        noise('pink', { gain: 0.7, env: { attack: 0.01, decay: 0.4 }, filter: { type: 'bandpass', freq: 900, freqEnd: 2400, sweep: 0.2, q: 0.8 } }),
      ],
      { reverb: { mix: 0.2, decay: 0.7 } },
    ),
    { gainDb: -6, priority: 70, minInterval: 0.05, maxInstances: 4, spatial: true },
  ),
  // 獵犬跳撲：伺服器的上衝聲與破風聲。
  'enemy.leap': sound(
    'enemy',
    recipe(0.55, [
      tone('saw', 180, { freqEnd: 520, glide: 0.12, gain: 0.4, env: { attack: 0.01, decay: 0.3 }, filter: { type: 'lowpass', freq: 1600 } }),
      noise('white', { gain: 0.6, env: { attack: 0.03, decay: 0.3 }, filter: { type: 'bandpass', freq: 1400, freqEnd: 3200, sweep: 0.25, q: 0.7 } }),
    ]),
    { gainDb: -5, priority: 78, minInterval: 0.08, maxInstances: 3, spatial: true },
  ),
  // 蜂刺俯衝：急升的嗡鳴。
  'enemy.dive': sound(
    'enemy',
    recipe(0.6, [tone('saw', 320, { freqEnd: 900, glide: 0.25, gain: 0.4, env: { attack: 0.02, hold: 0.2, decay: 0.2 }, amFreq: 40, amDepth: 0.6, filter: { type: 'lowpass', freq: 2800 } })]),
    { gainDb: -7, priority: 72, minInterval: 0.08, maxInstances: 3, spatial: true },
  ),
  // 堡壘的正面能量盾擋下子彈：清脆的能量回響。
  'enemy.block': sound(
    'enemy',
    recipe(0.4, [ring(1250, 0.25, 0.5, [2.01, 3.03]), click(3800, 0.02, 0.5)]),
    { gainDb: -12, priority: 40, minInterval: 0.06, maxInstances: 2, spatial: true },
  ),
  // 織網者替同伴加護盾：上行的閃爍音。
  'enemy.ward': sound(
    'enemy',
    recipe(
      0.9,
      [
        tone('sine', 520, { freqEnd: 1560, glide: 0.3, gain: 0.45, env: { attack: 0.05, decay: 0.5 }, amFreq: 22, amDepth: 0.4 }),
        tone('triangle', 780, { freqEnd: 2340, glide: 0.3, gain: 0.25, delay: 0.06, env: { attack: 0.05, decay: 0.45 } }),
      ],
      { reverb: { mix: 0.35, decay: 1 } },
    ),
    { gainDb: -6, priority: 70, minInterval: 0.2, maxInstances: 2, spatial: true },
  ),
  // 織網者部署砲台：機械落地 + 啟動的嗶聲。
  'enemy.deploy': sound(
    'enemy',
    recipe(0.8, [thud(200, 0.15, 0.8), click(1200, 0.05, 0.7), tone('square', 900, { freqEnd: 1400, glide: 0.05, gain: 0.25, delay: 0.25, env: { decay: 0.12 }, filter: { type: 'lowpass', freq: 3000 } })]),
    { gainDb: -6, priority: 68, minInterval: 0.2, maxInstances: 2, spatial: true },
  ),
  // 蟎雷引爆前：越來越急的嗶嗶聲（預警音）。
  'enemy.arm': sound(
    'enemy',
    recipe(0.65, [tone('square', 1700, { freqEnd: 2300, glide: 0.4, gain: 0.32, env: { attack: 0.005, hold: 0.45, decay: 0.12 }, amFreq: 16, amDepth: 1, filter: { type: 'lowpass', freq: 4200 } })]),
    { gainDb: -6, priority: 89, minInterval: 0.06, maxInstances: 3, spatial: true },
  ),
  // 敵人碎裂：金屬碎片四散的鏗鏘聲。
  'enemy.shatter': sound(
    'enemy',
    recipe(0.9, [
      noise('white', { gain: 0.5, env: { decay: 0.3 }, filter: { type: 'bandpass', freq: 3200, q: 1.2 } }),
      ring(780, 0.3, 0.35, [2.7, 4.1], 0.02),
      click(2400, 0.03, 0.6, 0.12),
      click(3100, 0.03, 0.45, 0.24),
      click(1900, 0.03, 0.35, 0.38),
    ]),
    { gainDb: -8, priority: 55, minInterval: 0.05, maxInstances: 3, spatial: true },
  ),
  // ── 遭遇戰與精英（M3-03）──
  // 傳送閃光的生成預警：上行的相位掃頻 + 空氣聲（1 秒內聽得出「有東西要出來」）。
  'encounter.warp': sound(
    'enemy',
    recipe(
      1.05,
      [
        tone('saw', 180, { freqEnd: 900, glide: 0.95, gain: 0.3, env: { attack: 0.3, hold: 0.55, decay: 0.2 }, filter: { type: 'bandpass', freq: 700, freqEnd: 2600, sweep: 0.95, q: 2 } }),
        tone('sine', 360, { freqEnd: 1450, glide: 0.95, gain: 0.25, env: { attack: 0.3, hold: 0.55, decay: 0.2 }, amFreq: 14, amDepth: 0.5 }),
        noise('pink', { gain: 0.25, env: { attack: 0.5, hold: 0.4, decay: 0.15 }, filter: { type: 'highpass', freq: 1800 } }),
      ],
      { reverb: { mix: 0.3, decay: 1 } },
    ),
    { gainDb: -8, priority: 72, minInterval: 0.12, maxInstances: 3, spatial: true },
  ),
  // 空投艙的生成預警：從高處下滑的呼嘯。
  'encounter.pod': sound(
    'enemy',
    recipe(
      1.05,
      [
        tone('saw', 1400, { freqEnd: 260, glide: 1, gain: 0.25, env: { attack: 0.2, hold: 0.65, decay: 0.15 }, filter: { type: 'lowpass', freq: 3000, freqEnd: 900, sweep: 1 } }),
        noise('white', { gain: 0.35, env: { attack: 0.25, hold: 0.6, decay: 0.15 }, filter: { type: 'bandpass', freq: 2400, freqEnd: 700, sweep: 1, q: 1.4 } }),
      ],
      { reverb: { mix: 0.25, decay: 0.8 } },
    ),
    { gainDb: -8, priority: 72, minInterval: 0.12, maxInstances: 3, spatial: true },
  ),
  // 生成（傳送完成、空投艙落地）：低頻撞擊 + 金屬聲。
  'encounter.land': sound(
    'enemy',
    recipe(0.5, [thud(110, 0.3, 0.9), noise('pink', { gain: 0.4, env: { decay: 0.2 }, filter: { type: 'lowpass', freq: 1400 } }), click(1600, 0.03, 0.4)]),
    { gainDb: -8, priority: 66, minInterval: 0.08, maxInstances: 3, spatial: true },
  ),
  // 新的一波：兩聲低沉的警示音（介面）。
  'encounter.wave': sound(
    'ui',
    recipe(0.9, [
      tone('square', 330, { gain: 0.3, env: { attack: 0.01, hold: 0.18, decay: 0.12 }, filter: { type: 'lowpass', freq: 1600 } }),
      tone('square', 247, { gain: 0.3, delay: 0.38, env: { attack: 0.01, hold: 0.2, decay: 0.2 }, filter: { type: 'lowpass', freq: 1400 } }),
    ]),
    { bus: 'ui', gainDb: -8, priority: 80, minInterval: 0.5, maxInstances: 1 },
  ),
  // 遭遇戰完成：上行三和弦。
  'encounter.clear': sound(
    'ui',
    recipe(0.9, [
      tone('sine', 660, { gain: 0.45, env: { decay: 0.3 } }),
      tone('sine', 880, { gain: 0.45, delay: 0.1, env: { decay: 0.3 } }),
      tone('sine', 1320, { gain: 0.45, delay: 0.2, env: { decay: 0.45 } }),
    ], { reverb: { mix: 0.3, decay: 1 } }),
    { bus: 'ui', gainDb: -6, priority: 80, minInterval: 0.5, maxInstances: 1 },
  ),
  // 精英出現：帶顫音的低音 + 金屬共鳴（和一般生成區別）。
  'elite.spawn': sound(
    'enemy',
    recipe(0.8, [tone('saw', 110, { gain: 0.35, env: { attack: 0.02, hold: 0.25, decay: 0.4 }, amFreq: 9, amDepth: 0.6, filter: { type: 'lowpass', freq: 900 } }), ring(520, 0.5, 0.3, [2.4, 3.9], 0.02)], {
      reverb: { mix: 0.3, decay: 1 },
    }),
    { gainDb: -6, priority: 78, minInterval: 0.3, maxInstances: 2, spatial: true },
  ),
  // 狂暴：失真的吼聲（下滑）。
  'elite.berserk': sound(
    'enemy',
    recipe(0.7, [tone('saw', 220, { freqEnd: 90, glide: 0.6, gain: 0.45, drive: 0.6, env: { attack: 0.02, hold: 0.25, decay: 0.35 }, amFreq: 24, amDepth: 0.5, filter: { type: 'lowpass', freq: 1800 } }), noise('pink', { gain: 0.3, env: { decay: 0.4 }, filter: { type: 'bandpass', freq: 600, q: 1.2 } })]),
    { gainDb: -5, priority: 84, minInterval: 0.3, maxInstances: 2, spatial: true },
  ),
  // 傳送：預警的上行嗡聲（warn）與到達的爆裂（start 用同一個，較短的變化由變體提供）。
  'elite.blink': sound(
    'enemy',
    recipe(0.6, [tone('sine', 400, { freqEnd: 2400, glide: 0.5, gain: 0.4, env: { attack: 0.05, hold: 0.35, decay: 0.15 }, amFreq: 30, amDepth: 0.6 }), click(2600, 0.03, 0.5, 0.55)]),
    { gainDb: -6, priority: 86, minInterval: 0.1, maxInstances: 2, spatial: true },
  ),
  // 反射護盾展開前的預警：明亮的閃爍音。
  'elite.reflect': sound(
    'enemy',
    recipe(0.6, [tone('triangle', 1250, { gain: 0.35, env: { attack: 0.01, hold: 0.4, decay: 0.15 }, amFreq: 10, amDepth: 1 }), tone('sine', 1875, { gain: 0.2, env: { attack: 0.01, hold: 0.4, decay: 0.15 } })]),
    { gainDb: -7, priority: 85, minInterval: 0.2, maxInstances: 2, spatial: true },
  ),
  // 電磁脈衝命中玩家：電流的嗞聲（2D）。
  'elite.emp': sound(
    'status',
    recipe(0.45, [noise('white', { gain: 0.5, env: { decay: 0.35 }, filter: { type: 'bandpass', freq: 3600, q: 3 }, amFreq: 60, amDepth: 1 }), tone('square', 120, { gain: 0.25, env: { decay: 0.3 }, filter: { type: 'lowpass', freq: 900 } })]),
    { gainDb: -6, priority: 88, minInterval: 0.3, maxInstances: 1 },
  ),
  // ── 首個 Boss（M3-04）──
  // 開場：從高處降下的低沉轟鳴 + 金屬共鳴（2D，整個競技場都要聽到）。
  'boss.intro': sound(
    'enemy',
    recipe(
      1.4,
      [
        tone('saw', 55, { freqEnd: 82, glide: 1, gain: 0.45, drive: 0.4, env: { attack: 0.3, hold: 0.6, decay: 0.5 }, filter: { type: 'lowpass', freq: 500, freqEnd: 1400, sweep: 1 } }),
        ring(196, 0.9, 0.3, [2.1, 3.3], 0.3),
        noise('pink', { gain: 0.25, env: { attack: 0.4, hold: 0.4, decay: 0.5 }, filter: { type: 'lowpass', freq: 900 } }),
      ],
      { reverb: { mix: 0.35, decay: 1.4 } },
    ),
    { variants: 3, gainDb: -5, priority: 92, minInterval: 1, maxInstances: 1 },
  ),
  // 階段轉換：上行的能量掃頻 + 重擊（2D）。
  'boss.phase': sound(
    'enemy',
    recipe(
      1.2,
      [
        tone('saw', 90, { freqEnd: 360, glide: 0.8, gain: 0.4, drive: 0.5, env: { attack: 0.05, hold: 0.5, decay: 0.5 }, filter: { type: 'lowpass', freq: 800, freqEnd: 3200, sweep: 0.8 } }),
        thud(70, 0.5, 1),
        noise('white', { gain: 0.25, env: { attack: 0.2, hold: 0.3, decay: 0.4 }, filter: { type: 'bandpass', freq: 1200, freqEnd: 4200, sweep: 0.8, q: 1.4 } }),
      ],
      { reverb: { mix: 0.35, decay: 1.2 } },
    ),
    { variants: 3, gainDb: -4, priority: 92, minInterval: 1, maxInstances: 1 },
  ),
  // 雷射牆預警：越來越快的充能嗡聲（1.6 秒預警的前段，空間化在 Boss）。
  'boss.laserWarn': sound(
    'enemy',
    recipe(1.1, [
      tone('saw', 220, { freqEnd: 660, glide: 1, gain: 0.3, env: { attack: 0.1, hold: 0.8, decay: 0.15 }, amFreq: 8, amDepth: 0.7, filter: { type: 'bandpass', freq: 1200, freqEnd: 2600, sweep: 1, q: 2 } }),
      tone('sine', 440, { freqEnd: 1320, glide: 1, gain: 0.25, env: { attack: 0.1, hold: 0.8, decay: 0.15 } }),
    ]),
    { variants: 3, gainDb: -6, priority: 88, minInterval: 0.5, maxInstances: 1, spatial: true },
  ),
  // 雷射牆展開：明亮的爆裂 + 持續的嘶聲尾巴。
  'boss.laserFire': sound(
    'enemy',
    recipe(0.9, [
      click(3800, 0.03, 0.8),
      tone('saw', 880, { freqEnd: 740, glide: 0.4, gain: 0.3, env: { attack: 0.005, hold: 0.3, decay: 0.45 }, filter: { type: 'bandpass', freq: 2400, q: 1.5 } }),
      noise('white', { gain: 0.35, env: { attack: 0.005, hold: 0.2, decay: 0.5 }, filter: { type: 'highpass', freq: 2600 } }),
    ]),
    { gainDb: -5, priority: 88, minInterval: 0.5, maxInstances: 1, spatial: true },
  ),
  // 飛彈鎖定：快速的雙音嗶聲（2D：鎖定的是玩家）。
  'boss.missileLock': sound(
    'enemy',
    recipe(0.7, [
      tone('square', 1480, { gain: 0.25, env: { attack: 0.005, hold: 0.06, decay: 0.03 }, filter: { type: 'lowpass', freq: 4000 } }),
      tone('square', 1480, { gain: 0.25, delay: 0.16, env: { attack: 0.005, hold: 0.06, decay: 0.03 }, filter: { type: 'lowpass', freq: 4000 } }),
      tone('square', 1975, { gain: 0.3, delay: 0.34, env: { attack: 0.005, hold: 0.22, decay: 0.08 }, filter: { type: 'lowpass', freq: 4500 } }),
    ]),
    { gainDb: -8, priority: 90, minInterval: 0.5, maxInstances: 1 },
  ),
  // 飛彈發射：短促的推進器點火。
  'boss.missileLaunch': sound(
    'enemy',
    recipe(0.5, [noise('white', { gain: 0.55, env: { attack: 0.005, decay: 0.35 }, filter: { type: 'bandpass', freq: 1600, freqEnd: 700, sweep: 0.4, q: 1 } }), thud(140, 0.12, 0.5)]),
    { gainDb: -9, priority: 70, minInterval: 0.06, maxInstances: 3, spatial: true },
  ),
  // 地面電弧預警：低沉的嗡聲 + 斷續的電流聲（2D：整片地面）。
  'boss.arcWarn': sound(
    'enemy',
    recipe(1.1, [
      tone('square', 98, { gain: 0.3, env: { attack: 0.15, hold: 0.7, decay: 0.2 }, amFreq: 6, amDepth: 0.6, filter: { type: 'lowpass', freq: 700 } }),
      noise('white', { gain: 0.25, env: { attack: 0.3, hold: 0.5, decay: 0.2 }, filter: { type: 'bandpass', freq: 3200, q: 3 }, amFreq: 18, amDepth: 1 }),
    ]),
    { variants: 3, gainDb: -7, priority: 88, minInterval: 0.5, maxInstances: 1 },
  ),
  // 地面通電：爆裂的電弧聲。
  'boss.arcActive': sound(
    'enemy',
    recipe(0.8, [
      noise('white', { gain: 0.55, env: { attack: 0.005, hold: 0.2, decay: 0.5 }, filter: { type: 'bandpass', freq: 2800, q: 2 }, amFreq: 45, amDepth: 1 }),
      tone('saw', 60, { gain: 0.35, env: { attack: 0.005, hold: 0.25, decay: 0.45 }, filter: { type: 'lowpass', freq: 600 } }),
    ]),
    { gainDb: -6, priority: 86, minInterval: 0.5, maxInstances: 1 },
  ),
  // 晶核開啟：機械開合 + 上行的明亮音（弱點出現的提示）。
  'boss.coreOpen': sound(
    'enemy',
    recipe(1, [
      thud(160, 0.15, 0.6),
      click(900, 0.04, 0.6, 0.12),
      tone('triangle', 520, { freqEnd: 1040, glide: 0.5, gain: 0.35, delay: 0.2, env: { attack: 0.05, hold: 0.3, decay: 0.3 } }),
      ring(780, 0.6, 0.25, [2.2, 3.6], 0.25),
    ]),
    { variants: 3, gainDb: -5, priority: 90, minInterval: 0.8, maxInstances: 1, spatial: true },
  ),
  // 狂暴：失真的低吼（下滑）。
  'boss.enrage': sound(
    'enemy',
    recipe(1, [
      tone('saw', 140, { freqEnd: 55, glide: 0.8, gain: 0.5, drive: 0.7, env: { attack: 0.02, hold: 0.45, decay: 0.45 }, amFreq: 18, amDepth: 0.5, filter: { type: 'lowpass', freq: 1400 } }),
      noise('pink', { gain: 0.3, env: { decay: 0.6 }, filter: { type: 'bandpass', freq: 500, q: 1 } }),
    ]),
    { variants: 3, gainDb: -4, priority: 92, minInterval: 1, maxInstances: 1 },
  ),
  // 擊敗：下滑的失速聲 + 低頻重擊（死亡演出的開頭）。
  'boss.defeated': sound(
    'explosion',
    recipe(
      1.4,
      [
        tone('saw', 320, { freqEnd: 40, glide: 1.2, gain: 0.45, drive: 0.5, env: { attack: 0.01, hold: 0.8, decay: 0.5 }, filter: { type: 'lowpass', freq: 2400, freqEnd: 300, sweep: 1.2 } }),
        thud(55, 0.8, 1),
        noise('pink', { gain: 0.35, env: { attack: 0.01, decay: 1 }, filter: { type: 'lowpass', freq: 1200 } }),
      ],
      { reverb: { mix: 0.35, decay: 1.4 } },
    ),
    { variants: 3, gainDb: -3, priority: 95, minInterval: 1, maxInstances: 1 },
  ),
  // 勝利：上行的和弦（介面）。
  'boss.victory': sound(
    'ui',
    recipe(
      1.3,
      [
        tone('sine', 523, { gain: 0.4, env: { decay: 0.4 } }),
        tone('sine', 659, { gain: 0.4, delay: 0.12, env: { decay: 0.4 } }),
        tone('sine', 784, { gain: 0.4, delay: 0.24, env: { decay: 0.5 } }),
        tone('triangle', 1047, { gain: 0.35, delay: 0.38, env: { hold: 0.2, decay: 0.6 } }),
      ],
      { reverb: { mix: 0.35, decay: 1.2 } },
    ),
    { variants: 3, bus: 'ui', gainDb: -5, priority: 90, minInterval: 1, maxInstances: 1 },
  ),
  // Boss 的扇形能量彈。
  'boss.volley': sound(
    'enemy',
    recipe(0.3, [tone('square', 620, { freqEnd: 260, glide: 0.18, gain: 0.35, env: { attack: 0.003, decay: 0.2 }, filter: { type: 'lowpass', freq: 2600 } }), noise('white', { gain: 0.3, env: { decay: 0.1 }, filter: { type: 'bandpass', freq: 2200, q: 1 } })]),
    { gainDb: -10, priority: 64, minInterval: 0.08, maxInstances: 2, spatial: true },
  ),
  dodge: sound('status', recipe(0.3, [noise('white', { gain: 0.6, env: { attack: 0.01, decay: 0.18 }, filter: { type: 'bandpass', freq: 2400, freqEnd: 900, sweep: 0.2, q: 0.8 } })]), {
    gainDb: -10,
    priority: 60,
    minInterval: 0.1,
  }),
  'explosion.small': sound(
    'explosion',
    recipe(
      1.4,
      [
        tone('sine', 120, { freqEnd: 40, glide: 0.1, gain: 1.1, env: { decay: 0.5 }, drive: 1 }),
        noise('brown', { gain: 1, env: { decay: 0.7 }, filter: { type: 'lowpass', freq: 2000, freqEnd: 400, sweep: 0.2 } }),
        noise('white', { gain: 0.4, env: { decay: 0.12 }, filter: { type: 'bandpass', freq: 3000, q: 0.8 }, amFreq: 51, amDepth: 0.5 }),
      ],
      { reverb: { mix: 0.3, decay: 1.2 } },
    ),
    { gainDb: -2, priority: 80, maxInstances: 3, spatial: true },
  ),

  // ── 元素與狀態（M2-02；在目標位置播放）──
  'status.burn': sound(
    'status',
    recipe(0.5, [
      noise('pink', { gain: 0.9, env: { attack: 0.02, decay: 0.3 }, filter: { type: 'bandpass', freq: 700, freqEnd: 2200, sweep: 0.15, q: 0.8 } }),
      thud(140, 0.08, 0.5),
    ]),
    { gainDb: -9, priority: 45, minInterval: 0.12, maxInstances: 2, spatial: true },
  ),
  'status.corrode': sound(
    'status',
    recipe(0.45, [
      noise('white', { gain: 0.7, env: { attack: 0.01, decay: 0.3 }, filter: { type: 'highpass', freq: 3500 }, amFreq: 43, amDepth: 0.8 }),
      tone('sine', 380, { freqEnd: 240, glide: 0.1, gain: 0.25, env: { decay: 0.15 } }),
    ]),
    { gainDb: -10, priority: 44, minInterval: 0.12, maxInstances: 2, spatial: true },
  ),
  'status.freeze': sound(
    'status',
    recipe(
      0.8,
      [
        click(5200, 0.05, 0.9),
        tone('sine', 3400, { gain: 0.35, env: { decay: 0.4 }, partials: [1.41, 2.12, 2.87] }),
        noise('white', { gain: 0.5, env: { decay: 0.25 }, filter: { type: 'highpass', freq: 6000 } }),
      ],
      { reverb: { mix: 0.25, decay: 0.7 } },
    ),
    { gainDb: -5, priority: 70, minInterval: 0.15, spatial: true },
  ),
  'status.thaw': sound('status', recipe(0.4, [click(2600, 0.04, 0.7), noise('white', { gain: 0.4, env: { decay: 0.2 }, filter: { type: 'bandpass', freq: 4200, q: 1.5 } })]), {
    gainDb: -10,
    priority: 40,
    minInterval: 0.15,
    spatial: true,
  }),
  'status.arc': sound(
    'status',
    recipe(0.3, [
      noise('white', { gain: 0.9, env: { decay: 0.12 }, filter: { type: 'bandpass', freq: 2600, q: 1.2 }, amFreq: 110, amDepth: 0.9 }),
      tone('square', 180, { freqEnd: 90, glide: 0.08, gain: 0.25, env: { decay: 0.1 } }),
    ]),
    { gainDb: -8, priority: 55, minInterval: 0.06, maxInstances: 3, spatial: true },
  ),
  ricochet: sound('status', recipe(0.35, [tone('sine', 3800, { freqEnd: 1700, glide: 0.25, gain: 0.5, env: { decay: 0.25 } }), click(4200, 0.02, 0.6)]), {
    gainDb: -10,
    priority: 40,
    minInterval: 0.05,
    maxInstances: 2,
    spatial: true,
  }),
  'armor.break': sound(
    'status',
    recipe(
      0.8,
      [
        click(1500, 0.06, 1),
        thud(170, 0.12, 1),
        tone('sine', 920, { gain: 0.4, env: { decay: 0.45 }, partials: [1.53, 2.38, 3.4] }),
        noise('brown', { gain: 0.6, env: { decay: 0.2 }, filter: { type: 'lowpass', freq: 1800 } }),
      ],
      { reverb: { mix: 0.25, decay: 0.8 } },
    ),
    { gainDb: -3, priority: 86, minInterval: 0.2, spatial: true },
  ),

  // ── 掉落與拾取（M2-03）──
  // 掉落提示音：稀有度越高越亮、越長（傳說、原型加上上行琶音與殘響）；在掉落位置播放。
  'loot.drop.common': sound('loot', recipe(0.25, [thud(220, 0.08, 0.6), click(2400, 0.02, 0.4)]), {
    variants: 3,
    gainDb: -14,
    priority: 30,
    minInterval: 0.05,
    maxInstances: 3,
    spatial: true,
  }),
  'loot.drop.uncommon': sound('loot', recipe(0.35, [thud(220, 0.08, 0.5), ring(660, 0.2, 0.4, [2, 3])]), {
    variants: 3,
    gainDb: -12,
    priority: 35,
    minInterval: 0.05,
    maxInstances: 3,
    spatial: true,
  }),
  'loot.drop.rare': sound('loot', recipe(0.5, [thud(200, 0.08, 0.5), ring(784, 0.25, 0.45, [2, 3]), ring(1175, 0.25, 0.3, [2], 0.07)]), {
    variants: 3,
    gainDb: -10,
    priority: 45,
    minInterval: 0.05,
    maxInstances: 3,
    spatial: true,
  }),
  'loot.drop.epic': sound(
    'loot',
    recipe(0.8, [thud(180, 0.1, 0.6), ring(880, 0.35, 0.45, [2, 3]), ring(1320, 0.35, 0.35, [2], 0.08), ring(1760, 0.3, 0.25, [], 0.16)], {
      reverb: { mix: 0.25, decay: 0.9 },
    }),
    { variants: 3, gainDb: -8, priority: 60, minInterval: 0.08, maxInstances: 2, spatial: true },
  ),
  'loot.drop.legendary': sound(
    'loot',
    recipe(
      1.3,
      [
        thud(150, 0.14, 0.8),
        ring(659, 0.5, 0.45, [2, 3]),
        ring(988, 0.5, 0.4, [2], 0.09),
        ring(1319, 0.5, 0.35, [2], 0.18),
        ring(1976, 0.6, 0.3, [], 0.27),
        noise('white', { gain: 0.25, env: { attack: 0.05, decay: 0.6 }, filter: { type: 'highpass', freq: 6000 } }),
      ],
      { reverb: { mix: 0.35, decay: 1.3 } },
    ),
    { variants: 3, gainDb: -5, priority: 80, minInterval: 0.15, maxInstances: 2, spatial: true },
  ),
  'loot.drop.prototype': sound(
    'loot',
    recipe(
      1.6,
      [
        thud(120, 0.16, 0.9),
        tone('saw', 440, { freqEnd: 880, glide: 0.4, gain: 0.2, env: { attack: 0.05, decay: 0.5 }, filter: { type: 'lowpass', freq: 2400 } }),
        ring(880, 0.6, 0.4, [1.5, 2]),
        ring(1320, 0.6, 0.35, [1.5], 0.1),
        ring(1760, 0.6, 0.3, [1.5], 0.2),
        ring(2640, 0.7, 0.25, [], 0.3),
      ],
      { reverb: { mix: 0.4, decay: 1.5 } },
    ),
    { variants: 3, gainDb: -4, priority: 85, minInterval: 0.2, maxInstances: 2, spatial: true },
  ),
  'loot.pickup': sound('loot', recipe(0.22, [click(3000, 0.02, 0.6), tone('sine', 990, { freqEnd: 1480, glide: 0.06, gain: 0.5, env: { decay: 0.1 } })]), {
    variants: 3,
    gainDb: -10,
    priority: 60,
    minInterval: 0.04,
  }),
  'loot.equip': sound('loot', recipe(0.35, [click(1800, 0.03, 0.8), thud(260, 0.08, 0.6), tone('sine', 660, { gain: 0.4, delay: 0.06, env: { decay: 0.15 } })]), {
    variants: 3,
    gainDb: -8,
    priority: 65,
    minInterval: 0.08,
  }),
  'pickup.ammo': sound('loot', recipe(0.2, [click(2200, 0.025, 0.8), click(3400, 0.02, 0.5, 0.05)]), {
    variants: 3,
    gainDb: -11,
    priority: 50,
    minInterval: 0.03,
    maxInstances: 3,
  }),
  'pickup.credits': sound('loot', recipe(0.3, [ring(1760, 0.12, 0.35, [2.4]), ring(2350, 0.12, 0.3, [2.4], 0.05)]), {
    variants: 3,
    gainDb: -13,
    priority: 45,
    minInterval: 0.03,
    maxInstances: 3,
  }),
  'pickup.orb': sound('loot', recipe(0.4, [tone('sine', 520, { freqEnd: 1040, glide: 0.2, gain: 0.5, env: { attack: 0.02, decay: 0.25 } }), noise('white', { gain: 0.2, env: { decay: 0.2 }, filter: { type: 'highpass', freq: 5000 } })]), {
    variants: 3,
    gainDb: -10,
    priority: 55,
    minInterval: 0.05,
  }),
  'chest.open': sound(
    'loot',
    recipe(0.7, [thud(140, 0.12, 0.9), click(900, 0.05, 0.7), noise('brown', { gain: 0.6, env: { attack: 0.05, decay: 0.3 }, filter: { type: 'lowpass', freq: 1400 } }), ring(990, 0.3, 0.3, [2], 0.2)], {
      reverb: { mix: 0.2, decay: 0.7 },
    }),
    { variants: 3, gainDb: -6, priority: 70, minInterval: 0.2, spatial: true },
  ),
  'interact.deny': sound('ui', recipe(0.2, [tone('square', 220, { gain: 0.3, env: { decay: 0.08 }, filter: { type: 'lowpass', freq: 1200 } }), tone('square', 180, { gain: 0.3, delay: 0.08, env: { decay: 0.08 }, filter: { type: 'lowpass', freq: 1200 } })]), {
    variants: 3,
    bus: 'ui',
    gainDb: -12,
    minInterval: 0.2,
  }),

  // ── 生態區環境音（M4-03 晴空市區；BiomeSystem 排程）──
  // 高空的風（循環）、懸浮列車經過（空間循環音，跟著列車移動）、遠處的風鈴與月台廣播（叮咚 + 含糊的人聲共振峰）。
  'amb.city.wind': sound(
    'ambient',
    recipe(
      4.0,
      [
        noise('pink', { gain: 1, filter: { type: 'bandpass', freq: 360, q: 0.55, lfoFreq: 0.25, lfoDepth: 0.5 } }),
        noise('brown', { gain: 0.6, filter: { type: 'lowpass', freq: 220, lfoFreq: 0.5, lfoDepth: 0.3 } }),
        noise('white', { gain: 0.12, filter: { type: 'bandpass', freq: 2400, q: 2.5, lfoFreq: 0.75, lfoDepth: 0.6 } }),
      ],
      { loop: true },
    ),
    { gainDb: -16 },
  ),
  'amb.city.train': sound(
    'ambient',
    recipe(
      3.0,
      [
        tone('saw', 46, { gain: 0.5, filter: { type: 'lowpass', freq: 320 }, amFreq: 4, amDepth: 0.25 }),
        noise('brown', { gain: 0.8, filter: { type: 'lowpass', freq: 700, lfoFreq: 1, lfoDepth: 0.3 } }),
        tone('sine', 932, { gain: 0.07, amFreq: 2, amDepth: 0.4, partials: [1.5] }),
        noise('pink', { gain: 0.25, filter: { type: 'bandpass', freq: 1800, q: 0.8 }, amFreq: 8, amDepth: 0.5 }),
      ],
      { loop: true, reverb: { mix: 0.25, decay: 1.4, size: 0.9 } },
    ),
    { gainDb: -3, spatial: true },
  ),
  'amb.city.chime': sound(
    'ambient',
    recipe(
      1.6,
      [
        tone('sine', 1568, { gain: 0.5, env: { attack: 0.004, decay: 1.0 }, partials: [2.76] }),
        tone('sine', 2093, { gain: 0.4, delay: 0.18, env: { attack: 0.004, decay: 0.9 }, partials: [2.76] }),
        tone('sine', 2637, { gain: 0.3, delay: 0.42, env: { attack: 0.004, decay: 0.8 } }),
      ],
      { reverb: { mix: 0.4, decay: 1.6, size: 0.9, damp: 0.5 }, vary: { pitch: 0.12 } },
    ),
    { gainDb: -10, variants: 3, spatial: true, minInterval: 2 },
  ),
  'amb.city.pa': sound(
    'ambient',
    recipe(
      2.4,
      [
        tone('sine', 784, { gain: 0.45, env: { attack: 0.01, decay: 0.45 } }),
        tone('sine', 659, { gain: 0.45, delay: 0.32, env: { attack: 0.01, decay: 0.5 } }),
        noise('pink', { gain: 0.55, delay: 0.9, env: { attack: 0.05, hold: 1.0, decay: 0.3 }, filter: { type: 'bandpass', freq: 650, q: 3, lfoFreq: 3.1, lfoDepth: 0.35 }, amFreq: 5.2, amDepth: 0.85 }),
        noise('pink', { gain: 0.35, delay: 0.9, env: { attack: 0.05, hold: 1.0, decay: 0.3 }, filter: { type: 'bandpass', freq: 1700, q: 4, lfoFreq: 4.3, lfoDepth: 0.4 }, amFreq: 7.3, amDepth: 0.8 }),
      ],
      { reverb: { mix: 0.5, decay: 1.8, size: 1, damp: 0.6 } },
    ),
    { gainDb: -9, variants: 3, spatial: true, minInterval: 4 },
  ),

  // 遠處神像掉落碎石（M7-05，LandmarkLife 排程）：低沉的崩落聲與零星撞擊。
  'amb.city.fall': sound(
    'ambient',
    recipe(
      2.6,
      [
        noise('brown', { gain: 0.9, env: { attack: 0.25, hold: 0.5, decay: 1.4 }, filter: { type: 'lowpass', freq: 240, lfoFreq: 5.3, lfoDepth: 0.5 } }),
        noise('pink', { gain: 0.3, delay: 0.4, env: { attack: 0.02, decay: 0.5 }, filter: { type: 'bandpass', freq: 520, q: 1.2 }, amFreq: 11, amDepth: 0.8 }),
        tone('sine', 62, { gain: 0.5, delay: 0.7, env: { attack: 0.01, decay: 0.6 } }),
      ],
      { reverb: { mix: 0.5, decay: 2, size: 1, damp: 0.7 } },
    ),
    { gainDb: -8, variants: 3, spatial: true, minInterval: 5 },
  ),

  // 冷卻核心（M5-04a）：機組低鳴（循環）、冷卻液流動（空間循環音，跟著液艙）、冰裂、遠處洩壓；噴口的預警與噴發。
  'amb.coolant.hum': sound(
    'ambient',
    recipe(
      2.0,
      [
        tone('sine', 55, { gain: 0.8, partials: [2, 3], amFreq: 1, amDepth: 0.15 }),
        noise('brown', { gain: 0.55, filter: { type: 'lowpass', freq: 260, lfoFreq: 0.5, lfoDepth: 0.25 } }),
        noise('white', { gain: 0.06, filter: { type: 'bandpass', freq: 3200, q: 1.5, lfoFreq: 0.5, lfoDepth: 0.4 } }),
      ],
      { loop: true },
    ),
    { gainDb: -18 },
  ),
  'amb.coolant.flow': sound(
    'ambient',
    recipe(
      1.5,
      [
        noise('pink', { gain: 0.8, filter: { type: 'bandpass', freq: 520, q: 0.9, lfoFreq: 2, lfoDepth: 0.35 } }),
        noise('brown', { gain: 0.5, filter: { type: 'lowpass', freq: 420 }, amFreq: 4, amDepth: 0.3 }),
      ],
      { loop: true },
    ),
    { gainDb: -6, spatial: true },
  ),
  'amb.coolant.crack': sound(
    'ambient',
    recipe(0.7, [click(2600, 0.02, 0.8), ring(1240, 0.3, 0.35, [2.3, 3.7], 0.25), noise('white', { gain: 0.25, delay: 0.05, env: { decay: 0.12 }, filter: { type: 'highpass', freq: 3000 } })], {
      vary: { pitch: 0.25, time: 0.15 },
    }),
    { gainDb: -11, variants: 3, spatial: true, minInterval: 1.5 },
  ),
  'amb.coolant.vent': sound(
    'ambient',
    recipe(1.1, [noise('white', { gain: 0.6, env: { attack: 0.08, hold: 0.35, decay: 0.55 }, filter: { type: 'bandpass', freq: 1500, freqEnd: 900, sweep: 0.4, q: 0.8 } })], { vary: { filter: 0.15 } }),
    { gainDb: -14, variants: 3, spatial: true, minInterval: 3 },
  ),
  'hazard.ventWarn': sound(
    'ambient',
    recipe(0.7, [noise('white', { gain: 0.5, env: { attack: 0.5, decay: 0.15 }, filter: { type: 'bandpass', freq: 900, freqEnd: 3200, sweep: 0.4, q: 2 } }), tone('sine', 620, { freqEnd: 980, glide: 0.4, gain: 0.3, env: { attack: 0.3, decay: 0.3 } })]),
    { gainDb: -9, variants: 3, spatial: true, minInterval: 0.1 },
  ),
  'hazard.ventJet': sound(
    'ambient',
    recipe(1.4, [noise('white', { gain: 0.9, env: { attack: 0.02, hold: 0.9, decay: 0.45 }, filter: { type: 'bandpass', freq: 2200, q: 0.6 } }), noise('brown', { gain: 0.5, env: { attack: 0.02, hold: 0.8, decay: 0.4 }, filter: { type: 'lowpass', freq: 500 } })]),
    { gainDb: -5, variants: 3, spatial: true, minInterval: 0.1 },
  ),
  // Boss「霜脈」（M5-04a）：霜環、冰錐與永凍領域。
  'boss.frostWarn': sound(
    'enemy',
    recipe(1.0, [tone('triangle', 330, { freqEnd: 990, glide: 0.6, gain: 0.5, env: { attack: 0.6, decay: 0.35 } }), noise('white', { gain: 0.25, env: { attack: 0.7, decay: 0.25 }, filter: { type: 'highpass', freq: 3500 } })]),
    { gainDb: -5, variants: 3, spatial: true, priority: 80, minInterval: 0.2 },
  ),
  'boss.frostRing': sound(
    'enemy',
    recipe(1.0, [thud(90, 0.25, 1), noise('white', { gain: 0.5, env: { attack: 0.01, decay: 0.6 }, filter: { type: 'bandpass', freq: 2600, freqEnd: 900, sweep: 0.4, q: 0.7 } }), ring(1480, 0.5, 0.25, [1.5, 2.7], 0.2)]),
    { gainDb: -3, variants: 3, spatial: true, priority: 80, minInterval: 0.15 },
  ),
  'boss.icefall': sound(
    'enemy',
    recipe(0.6, [thud(140, 0.16, 0.9), click(3000, 0.03, 0.8), ring(2100, 0.3, 0.4, [1.7, 2.9], 0.3)], { vary: { pitch: 0.15 } }),
    { gainDb: -4, variants: 3, spatial: true, priority: 75, minInterval: 0.05 },
  ),

  // 熔爐工區（M5-04b）：爐火低吼（循環）、料斗車的滾輪（空間循環音）、遠處鍛打、換班警鈴；液壓機與熔融；Boss「鑄核巨像」。
  'amb.forge.roar': sound(
    'ambient',
    recipe(
      2.0,
      [
        noise('brown', { gain: 0.9, filter: { type: 'lowpass', freq: 240, lfoFreq: 0.5, lfoDepth: 0.35 } }),
        tone('sine', 43, { gain: 0.5, partials: [2], amFreq: 1.5, amDepth: 0.2 }),
        noise('pink', { gain: 0.12, filter: { type: 'bandpass', freq: 900, q: 0.8, lfoFreq: 1, lfoDepth: 0.5 } }),
      ],
      { loop: true },
    ),
    { gainDb: -17 },
  ),
  'amb.forge.cart': sound(
    'ambient',
    recipe(
      1.5,
      [
        noise('brown', { gain: 0.7, filter: { type: 'lowpass', freq: 520 }, amFreq: 6, amDepth: 0.55 }),
        tone('saw', 62, { gain: 0.3, filter: { type: 'lowpass', freq: 380 }, amFreq: 4, amDepth: 0.3 }),
        noise('pink', { gain: 0.2, filter: { type: 'bandpass', freq: 2300, q: 2.5 }, amFreq: 6, amDepth: 0.7 }),
      ],
      { loop: true },
    ),
    { gainDb: -7, spatial: true },
  ),
  'amb.forge.clang': sound('ambient', recipe(1.0, [thud(110, 0.14, 0.7), click(1900, 0.02, 0.5), ring(610, 0.7, 0.4, [1.51, 2.76, 4.1], 0.3)], { reverb: { mix: 0.35, decay: 1.2, size: 0.9 }, vary: { pitch: 0.18 } }), {
    gainDb: -12,
    variants: 3,
    spatial: true,
    minInterval: 1.5,
  }),
  'amb.forge.alarm': sound(
    'ambient',
    recipe(1.4, [tone('square', 415, { gain: 0.25, env: { attack: 0.02, hold: 0.4, decay: 0.1 }, filter: { type: 'lowpass', freq: 1400 } }), tone('square', 330, { gain: 0.25, delay: 0.6, env: { attack: 0.02, hold: 0.45, decay: 0.15 }, filter: { type: 'lowpass', freq: 1300 } })], {
      reverb: { mix: 0.45, decay: 1.4, size: 1 },
    }),
    { gainDb: -16, variants: 3, spatial: true, minInterval: 4 },
  ),
  'hazard.pressWarn': sound(
    'ambient',
    recipe(0.8, [tone('square', 520, { gain: 0.35, env: { attack: 0.01, hold: 0.1, decay: 0.06 }, filter: { type: 'lowpass', freq: 1800 } }), tone('square', 520, { gain: 0.35, delay: 0.35, env: { attack: 0.01, hold: 0.1, decay: 0.06 }, filter: { type: 'lowpass', freq: 1800 } }), noise('white', { gain: 0.2, env: { attack: 0.4, decay: 0.3 }, filter: { type: 'bandpass', freq: 1200, q: 1.5 } })]),
    { gainDb: -10, variants: 3, spatial: true, minInterval: 0.1 },
  ),
  'hazard.pressSlam': sound('ambient', recipe(0.9, [thud(62, 0.3, 1), click(1300, 0.03, 0.8), ring(420, 0.5, 0.3, [1.6, 2.9], 0.25), noise('white', { gain: 0.35, delay: 0.12, env: { attack: 0.03, decay: 0.5 }, filter: { type: 'highpass', freq: 2200 } })]), {
    gainDb: -4,
    variants: 3,
    spatial: true,
    minInterval: 0.1,
  }),
  'hazard.molten': sound('ambient', recipe(0.5, [noise('white', { gain: 0.6, env: { attack: 0.02, decay: 0.4 }, filter: { type: 'bandpass', freq: 3200, freqEnd: 1600, sweep: 0.3, q: 0.8 } }), noise('brown', { gain: 0.5, env: { attack: 0.02, decay: 0.3 }, filter: { type: 'lowpass', freq: 600 } })]), {
    gainDb: -8,
    variants: 3,
    minInterval: 0.3,
  }),
  'boss.castWarn': sound(
    'enemy',
    recipe(1.0, [tone('saw', 92, { freqEnd: 184, glide: 0.7, gain: 0.5, env: { attack: 0.6, decay: 0.35 }, filter: { type: 'lowpass', freq: 900 } }), ring(740, 0.3, 0.3, [1.5], 0.2), noise('brown', { gain: 0.5, env: { attack: 0.7, decay: 0.25 }, filter: { type: 'lowpass', freq: 700 } })]),
    { gainDb: -5, variants: 3, spatial: true, priority: 80, minInterval: 0.2 },
  ),
  'boss.pour': sound(
    'enemy',
    recipe(1.0, [thud(74, 0.2, 0.8), noise('pink', { gain: 0.8, env: { attack: 0.03, hold: 0.45, decay: 0.4 }, filter: { type: 'bandpass', freq: 700, q: 0.6 } }), noise('white', { gain: 0.25, env: { attack: 0.03, hold: 0.4, decay: 0.4 }, filter: { type: 'highpass', freq: 3200 } })]),
    { gainDb: -5, variants: 3, priority: 80, minInterval: 0.15 },
  ),
  'boss.hammer': sound('enemy', recipe(1.0, [thud(52, 0.35, 1), click(1600, 0.03, 0.9), ring(520, 0.6, 0.4, [1.52, 2.8], 0.3)], { vary: { pitch: 0.1 } }), {
    gainDb: -2,
    variants: 3,
    spatial: true,
    priority: 80,
    minInterval: 0.1,
  }),
  'boss.burstWarn': sound(
    'enemy',
    recipe(3.0, [tone('saw', 70, { freqEnd: 280, glide: 2, gain: 0.5, env: { attack: 2, hold: 0.4, decay: 0.5 }, filter: { type: 'lowpass', freq: 1200 }, amFreq: 7, amDepth: 0.4 }), noise('pink', { gain: 0.5, env: { attack: 2, hold: 0.5, decay: 0.4 }, filter: { type: 'bandpass', freq: 600, q: 0.8 } })]),
    { gainDb: -3, variants: 3, spatial: true, priority: 85, minInterval: 0.5 },
  ),
  'boss.burst': sound('enemy', recipe(1.4, [thud(44, 0.5, 1), noise('pink', { gain: 0.9, env: { attack: 0.01, hold: 0.2, decay: 1.0 }, filter: { type: 'lowpass', freq: 1800 } })]), {
    gainDb: -1,
    variants: 3,
    spatial: true,
    priority: 85,
    minInterval: 0.3,
  }),

  // 穹頂花園（M5-04c）：林間風（循環）、接駁車（空間循環音）、鳥鳴、遠處灑水；藤蔓彈射、孢子累積；Boss「萌芽主機」。
  'amb.garden.breeze': sound(
    'ambient',
    recipe(
      3.0,
      [
        noise('pink', { gain: 0.6, filter: { type: 'bandpass', freq: 620, q: 0.6, lfoFreq: 1 / 3, lfoDepth: 0.45 } }),
        noise('white', { gain: 0.12, filter: { type: 'highpass', freq: 4200, lfoFreq: 2 / 3, lfoDepth: 0.3 }, amFreq: 2 / 3, amDepth: 0.5 }),
      ],
      { loop: true },
    ),
    { gainDb: -18 },
  ),
  'amb.garden.tram': sound(
    'ambient',
    recipe(
      2.0,
      [
        tone('sine', 220, { gain: 0.35, partials: [1.5, 2], amFreq: 2, amDepth: 0.2 }),
        noise('pink', { gain: 0.5, filter: { type: 'bandpass', freq: 900, q: 0.8, lfoFreq: 1, lfoDepth: 0.2 } }),
      ],
      { loop: true },
    ),
    { gainDb: -8, spatial: true },
  ),
  'amb.garden.bird': sound(
    'ambient',
    recipe(
      0.9,
      [
        tone('sine', 2600, { freqEnd: 3400, glide: 0.07, gain: 0.4, env: { attack: 0.01, decay: 0.09 } }),
        tone('sine', 3200, { freqEnd: 2700, glide: 0.06, gain: 0.35, delay: 0.16, env: { attack: 0.01, decay: 0.08 } }),
        tone('sine', 2900, { freqEnd: 3700, glide: 0.09, gain: 0.35, delay: 0.3, env: { attack: 0.01, decay: 0.14 } }),
      ],
      { reverb: { mix: 0.35, decay: 1.2, size: 0.8, damp: 0.4 }, vary: { pitch: 0.2, time: 0.2 } },
    ),
    { gainDb: -14, variants: 3, spatial: true, minInterval: 1.5 },
  ),
  'amb.garden.sprinkler': sound(
    'ambient',
    recipe(1.8, [noise('white', { gain: 0.5, env: { attack: 0.05, hold: 1.2, decay: 0.4 }, filter: { type: 'bandpass', freq: 3000, q: 0.9 }, amFreq: 7, amDepth: 0.8 })], { vary: { pitch: 0.1 } }),
    { gainDb: -18, variants: 3, spatial: true, minInterval: 3 },
  ),
  'hazard.vineLaunch': sound(
    'ambient',
    recipe(0.6, [tone('triangle', 160, { freqEnd: 620, glide: 0.18, gain: 0.7, env: { attack: 0.005, decay: 0.3 } }), noise('pink', { gain: 0.5, env: { attack: 0.02, decay: 0.4 }, filter: { type: 'bandpass', freq: 700, freqEnd: 2400, sweep: 0.3, q: 0.9 } }), thud(110, 0.12, 0.8)]),
    { gainDb: -4, variants: 3, spatial: true, minInterval: 0.1 },
  ),
  'hazard.sporeEnter': sound(
    'ambient',
    recipe(0.7, [noise('pink', { gain: 0.5, env: { attack: 0.2, decay: 0.4 }, filter: { type: 'bandpass', freq: 1400, freqEnd: 700, sweep: 0.4, q: 1.5 } }), tone('sine', 520, { freqEnd: 440, glide: 0.3, gain: 0.3, env: { attack: 0.1, decay: 0.4 } })]),
    { gainDb: -9, variants: 3, spatial: true, minInterval: 0.8 },
  ),
  'hazard.sporeFull': sound(
    'ambient',
    recipe(0.5, [tone('square', 330, { gain: 0.3, env: { attack: 0.005, decay: 0.12 } }), tone('square', 330, { gain: 0.3, delay: 0.18, env: { attack: 0.005, decay: 0.16 } }), noise('white', { gain: 0.3, env: { decay: 0.2 }, filter: { type: 'bandpass', freq: 1800, q: 1 } })]),
    { gainDb: -8, variants: 3, spatial: true, minInterval: 0.4 },
  ),
  'boss.sproutWarn': sound(
    'enemy',
    recipe(1.1, [tone('triangle', 140, { freqEnd: 420, glide: 0.7, gain: 0.6, env: { attack: 0.5, decay: 0.45 } }), noise('brown', { gain: 0.5, env: { attack: 0.6, decay: 0.4 }, filter: { type: 'bandpass', freq: 420, q: 1.2, lfoFreq: 9, lfoDepth: 0.4 } })]),
    { gainDb: -4, variants: 3, spatial: true, priority: 80, minInterval: 0.2 },
  ),
  'boss.rootBurst': sound(
    'enemy',
    recipe(0.7, [thud(75, 0.25, 1), noise('brown', { gain: 0.8, env: { attack: 0.005, decay: 0.3 }, filter: { type: 'lowpass', freq: 900 } }), click(1700, 0.02, 0.6)], { vary: { pitch: 0.12 } }),
    { gainDb: -3, variants: 3, spatial: true, priority: 80, minInterval: 0.1 },
  ),
  'boss.bloomBurst': sound(
    'enemy',
    recipe(0.8, [thud(120, 0.2, 0.8), noise('pink', { gain: 0.6, env: { attack: 0.01, decay: 0.5 }, filter: { type: 'bandpass', freq: 1900, freqEnd: 600, sweep: 0.3, q: 0.8 } }), ring(880, 0.4, 0.3, [1.5, 2.25], 0.2)], { vary: { pitch: 0.12 } }),
    { gainDb: -3, variants: 3, spatial: true, priority: 80, minInterval: 0.1 },
  ),

  // ── 介面（M1-14 的選單使用）──
  'ui.hover': sound('ui', recipe(0.06, [tone('sine', 1800, { gain: 0.5, env: { decay: 0.03 } })]), {
    variants: 3,
    bus: 'ui',
    gainDb: -18,
    minInterval: 0.03,
  }),
  'ui.click': sound('ui', recipe(0.08, [tone('sine', 1200, { gain: 0.6, env: { decay: 0.04 } }), click(4000, 0.01, 0.3)]), {
    variants: 3,
    bus: 'ui',
    gainDb: -12,
    minInterval: 0.03,
  }),
  'ui.confirm': sound('ui', recipe(0.26, [tone('sine', 880, { gain: 0.6, env: { decay: 0.08 } }), tone('sine', 1320, { gain: 0.6, delay: 0.06, env: { decay: 0.12 } })]), {
    variants: 3,
    bus: 'ui',
    gainDb: -12,
    minInterval: 0.05,
  }),
  // 升級（M5-01）：兩個上行音、很短，控制預先算圖的時間。
  'ui.levelUp': sound('ui', recipe(0.42, [tone('sine', 880, { gain: 0.5, env: { decay: 0.14 } }), tone('sine', 1320, { gain: 0.55, delay: 0.12, env: { decay: 0.28 } })]), {
    variants: 3,
    bus: 'ui',
    gainDb: -8,
    minInterval: 0.5,
  }),
  // 手雷與超載（M5-02）：短、層數少、變體少，控制預先算圖的時間。
  'grenade.throw': sound('movement', recipe(0.16, [noise('white', { gain: 0.5, env: { attack: 0.02, decay: 0.09 }, filter: { type: 'bandpass', freq: 1400, q: 1 } })]), {
    variants: 3,
    gainDb: -12,
    minInterval: 0.1,
  }),
  'grenade.contact': sound('impact', recipe(0.09, [tone('triangle', 620, { gain: 0.6, env: { decay: 0.05 } })]), { variants: 3, gainDb: -14, minInterval: 0.05, spatial: true }),
  'grenade.gravity': sound('explosion', recipe(0.8, [tone('sine', 70, { gain: 0.8, freqEnd: 170, glide: 0.7, env: { attack: 0.08, decay: 0.6 } })]), {
    variants: 3,
    gainDb: -6,
    minInterval: 0.2,
    spatial: true,
  }),
  'overdrive.ready': sound('ui', recipe(0.3, [tone('triangle', 660, { gain: 0.5, env: { decay: 0.1 } }), tone('triangle', 990, { gain: 0.5, delay: 0.09, env: { decay: 0.18 } })]), {
    variants: 3,
    bus: 'ui',
    gainDb: -10,
    minInterval: 0.5,
  }),
  'overdrive.start': sound('movement', recipe(0.5, [tone('saw', 110, { gain: 0.45, freqEnd: 440, glide: 0.35, env: { attack: 0.02, decay: 0.4 } })]), { variants: 3, gainDb: -10, minInterval: 0.3 }),
  'overdrive.end': sound('movement', recipe(0.36, [tone('sine', 420, { gain: 0.5, freqEnd: 130, glide: 0.3, env: { decay: 0.28 } })]), { variants: 3, gainDb: -12, minInterval: 0.3 }),
  'ui.back': sound('ui', recipe(0.26, [tone('sine', 1320, { gain: 0.5, env: { decay: 0.08 } }), tone('sine', 880, { gain: 0.6, delay: 0.06, env: { decay: 0.12 } })]), {
    variants: 3,
    bus: 'ui',
    gainDb: -12,
    minInterval: 0.05,
  }),
};

/** 武器開火音效的 id（WeaponDef.audio.fire；未知的回退到 rifle）。 */
export function weaponFireSoundId(fire: string): string {
  return `fire.${fire in WEAPON_FIRE_RECIPES ? fire : 'rifle'}`;
}

/** 預設武器開火音效（params 用原型預設值時的定義；實際播放以 WeaponDef.audio.params 渲染）。 */
export function weaponFireDef(fire: string, params: Readonly<Record<string, number>> = {}): SoundDef {
  const baseRecipe = WEAPON_FIRE_RECIPES[fire] ?? WEAPON_FIRE_RECIPES.rifle!;
  return { ...WEAPON_FIRE_DEF, recipe: weaponFireRecipe(baseRecipe, params) };
}

// 數值彙整（M2-06）：基礎值 → 裝備 → 技能 → 增益 → 最終數值，有快取與失效機制。
//
// 用途：玩家的能力數值（Dash 充能、噴射燃料、抓鉤冷卻…）、護盾、移動速度、武器傷害倍率等「會被裝備、技能與增益修正」的數值。
// M2-06 的裝備模組寫入 gear 層；M5-01 的技能寫入 skill 層；M5-02 的超載、M3-03 的精英效果、裝備模組的短暫效果寫入 buff 層。
// 基礎值由呼叫端提供（例如 MovementConfig、PlayerHealthConfig），本類別不修改它們，調參面板照常調整基礎值。
//
// 計算順序（每一層先加後乘，層與層之間依序套用）：
//   v = base
//   v = (v + Σadd[gear])  × Πmul[gear]
//   v = (v + Σadd[skill]) × Πmul[skill]
//   v = (v + Σadd[buff])  × Πmul[buff]
//   最後依規則夾值（min／max）與取整（integer：向下取整）。
//
// 修正以「來源」為單位管理：setSource(來源, 層, 修正清單) 取代同一來源的全部修正（裝備換模組時整組換掉），
// removeSource 移除。每次修正改變時 revision 遞增。
//
// 快取：每個數值記住（revision、基礎值、結果）；revision 沒變、基礎值也沒變時直接回傳快取。
// 基礎值每次都重新讀取（只是讀一個欄位），所以調參面板改了基礎值會自動失效，不需要另外通知；
// 基礎值來自無法比較的來源時可以呼叫 invalidate() 強制重算。
export type StatLayer = 'gear' | 'skill' | 'buff';
export const STAT_LAYERS: readonly StatLayer[] = ['gear', 'skill', 'buff'];

export interface StatMod<K extends string = string> {
  stat: K;
  /** 加值（同一層內先加）。 */
  add?: number;
  /** 倍率（同一層內後乘）。 */
  mul?: number;
}

/** 夾值與取整規則。 */
export interface StatRule {
  min?: number;
  max?: number;
  /** 向下取整（次數類）。 */
  integer?: boolean;
}

export interface StatAggregatorOptions<K extends string> {
  keys: readonly K[];
  /** 基礎值（每次 get 都會讀；請保持便宜）。 */
  base: (key: K) => number;
  /** 各數值的規則；沒有指定的用 defaultRule。 */
  rules?: Partial<Record<K, StatRule>>;
  /** 預設規則（預設 min 0）。 */
  defaultRule?: StatRule;
}

/** 某個數值的計算明細（調參面板、介面、測試用）。 */
export interface StatBreakdown {
  base: number;
  layers: Record<StatLayer, { add: number; mul: number; value: number }>;
  final: number;
}

interface SourceEntry<K extends string> {
  layer: StatLayer;
  mods: readonly StatMod<K>[];
}

interface CacheEntry {
  rev: number;
  base: number;
  value: number;
}

const EPS = 1e-9;
let anonId = 0;

export type StatListener = (revision: number) => void;

export class StatAggregator<K extends string = string> {
  readonly keys: readonly K[];
  /** 修正每次改變時遞增（快取與介面比對用）。 */
  revision = 0;
  /** 快取命中與重算次數（測試、調參面板用）。 */
  readonly counters = { hits: 0, misses: 0 };
  private readonly baseOf: (key: K) => number;
  private readonly rules: Partial<Record<K, StatRule>>;
  private readonly defaultRule: StatRule;
  private readonly sources = new Map<string, SourceEntry<K>>();
  private readonly cache = new Map<K, CacheEntry>();
  private readonly keySet: ReadonlySet<string>;
  private readonly listeners = new Set<StatListener>();

  constructor(options: StatAggregatorOptions<K>) {
    this.keys = options.keys;
    this.keySet = new Set(options.keys);
    this.baseOf = options.base;
    this.rules = options.rules ?? {};
    this.defaultRule = options.defaultRule ?? { min: 0 };
  }

  has(key: string): key is K {
    return this.keySet.has(key);
  }

  /** 基礎值（沒有任何修正）。 */
  base(key: K): number {
    const v = this.baseOf(key);
    return Number.isFinite(v) ? v : 0;
  }

  /** 最終數值（有快取）。 */
  get(key: K): number {
    const base = this.base(key);
    const c = this.cache.get(key);
    if (c && c.rev === this.revision && c.base === base) {
      this.counters.hits++;
      return c.value;
    }
    this.counters.misses++;
    const value = this.compute(key, base, null);
    if (c) {
      c.rev = this.revision;
      c.base = base;
      c.value = value;
    } else this.cache.set(key, { rev: this.revision, base, value });
    return value;
  }

  /** 計算明細（不使用快取）。 */
  breakdown(key: K): StatBreakdown {
    const base = this.base(key);
    const layers = {
      gear: { add: 0, mul: 1, value: base },
      skill: { add: 0, mul: 1, value: base },
      buff: { add: 0, mul: 1, value: base },
    };
    const final = this.compute(key, base, layers);
    return { base, layers, final };
  }

  /**
   * 假設某些來源換成別的修正（null = 移除）時的最終數值；不改變目前的修正、不寫快取（背包的「裝備後」預覽用）。
   */
  preview(key: K, overrides: Readonly<Record<string, { layer: StatLayer; mods: readonly StatMod<K>[] } | null>>): number {
    const map = new Map(this.sources);
    for (const [id, o] of Object.entries(overrides)) {
      if (o) map.set(id, { layer: o.layer, mods: o.mods.filter((m) => this.keySet.has(m.stat)) });
      else map.delete(id);
    }
    return this.compute(key, this.base(key), null, map);
  }

  private compute(key: K, base: number, out: StatBreakdown['layers'] | null, sources: ReadonlyMap<string, SourceEntry<K>> = this.sources): number {
    let v = base;
    for (const layer of STAT_LAYERS) {
      let add = 0;
      let mul = 1;
      for (const s of sources.values()) {
        if (s.layer !== layer) continue;
        for (const m of s.mods) {
          if (m.stat !== key) continue;
          if (m.add !== undefined && Number.isFinite(m.add)) add += m.add;
          if (m.mul !== undefined && Number.isFinite(m.mul)) mul *= m.mul;
        }
      }
      v = (v + add) * mul;
      if (out) {
        out[layer].add = add;
        out[layer].mul = mul;
        out[layer].value = v;
      }
    }
    return this.applyRule(key, v);
  }

  private applyRule(key: K, v: number): number {
    const r = this.rules[key] ?? this.defaultRule;
    if (!Number.isFinite(v)) v = 0;
    if (r.min !== undefined) v = Math.max(r.min, v);
    if (r.max !== undefined) v = Math.min(r.max, v);
    if (r.integer) v = Math.floor(v + EPS);
    return v;
  }

  /** 以 mods 取代某來源的全部修正（空清單 = 移除）。只保留認得的數值。 */
  setSource(source: string, layer: StatLayer, mods: readonly StatMod<K>[]): void {
    const list = mods.filter((m) => this.keySet.has(m.stat)).map((m) => ({ ...m }));
    const prev = this.sources.get(source);
    if (list.length === 0) {
      if (prev) {
        this.sources.delete(source);
        this.bump();
      }
      return;
    }
    if (prev && prev.layer === layer && sameMods(prev.mods, list)) return;
    this.sources.set(source, { layer, mods: list });
    this.bump();
  }

  /** 加入單一修正（匿名來源時自動產生 id）；回傳移除函式。 */
  addModifier(mod: StatMod<K>, layer: StatLayer = 'buff', source?: string): () => void {
    const id = source ?? `anon:${++anonId}`;
    const entry = this.sources.get(id);
    if (!this.keySet.has(mod.stat)) return () => {};
    const m = { ...mod };
    if (entry && entry.layer === layer) this.sources.set(id, { layer, mods: [...entry.mods, m] });
    else this.sources.set(id, { layer, mods: [m] });
    this.bump();
    return () => {
      const e = this.sources.get(id);
      if (!e) return;
      const i = e.mods.indexOf(m);
      if (i < 0) return;
      const rest = e.mods.filter((x) => x !== m);
      if (rest.length === 0) this.sources.delete(id);
      else this.sources.set(id, { layer: e.layer, mods: rest });
      this.bump();
    };
  }

  hasSource(source: string): boolean {
    return this.sources.has(source);
  }

  /** 移除某來源；回傳是否有移除。 */
  removeSource(source: string): boolean {
    if (!this.sources.delete(source)) return false;
    this.bump();
    return true;
  }

  /** 某一層的所有來源 id。 */
  sourceIds(layer?: StatLayer): string[] {
    const out: string[] = [];
    for (const [id, s] of this.sources) if (!layer || s.layer === layer) out.push(id);
    return out;
  }

  /** 某來源的修正（複本；沒有時空陣列）。 */
  modsOf(source: string): StatMod<K>[] {
    return (this.sources.get(source)?.mods ?? []).map((m) => ({ ...m }));
  }

  clearLayer(layer: StatLayer): void {
    let n = 0;
    for (const [id, s] of [...this.sources]) {
      if (s.layer !== layer) continue;
      this.sources.delete(id);
      n++;
    }
    if (n > 0) this.bump();
  }

  clear(): void {
    if (this.sources.size === 0) return;
    this.sources.clear();
    this.bump();
  }

  /** 強制所有快取失效（基礎值來源無法比較時）。 */
  invalidate(): void {
    this.bump();
  }

  /** 修正改變時通知（介面用）；回傳取消函式。 */
  subscribe(listener: StatListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private bump(): void {
    this.revision++;
    for (const l of [...this.listeners]) l(this.revision);
  }
}

function sameMods<K extends string>(a: readonly StatMod<K>[], b: readonly StatMod<K>[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x.stat !== y.stat || x.add !== y.add || x.mul !== y.mul) return false;
  }
  return true;
}

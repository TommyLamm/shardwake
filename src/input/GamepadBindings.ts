// 手把配置（M5-07）：目前的預設配置 + 玩家改過的按鍵，存在 `shardwake:gamepad:v1`：
//   { "version": 1, "layout": "standard", "bindings": { 動作: { button, mod?, gesture? } | null } }
// bindings 只存與預設配置不同的動作（null = 清除）；不認得的動作與欄位原樣保留並寫回，不合法的內容丟棄。
import type { GameStorage } from '@/core/Storage';
import { isAction, type Action } from '@/input/Actions';
import { PAD_ACTIONS, PAD_BUTTON_COUNT, PAD_CONTINUOUS, padButtonName, padLayout, PAD_LAYOUTS, type PadBinding, type PadGesture, type PadGlyphs, type PadLayout } from '@/input/GamepadConfig';
import { t } from '@/i18n';

export const GAMEPAD_KEY = 'gamepad:v1';
export const GAMEPAD_VERSION = 1;

type Overrides = Partial<Record<Action, PadBinding | null>>;

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

const isButton = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < PAD_BUTTON_COUNT;

/** 驗證一個綁定；不合法回傳 undefined。 */
export function sanitizePadBinding(action: Action, raw: unknown): PadBinding | null | undefined {
  if (raw === null) return null;
  if (!isRecord(raw) || !isButton(raw.button)) return undefined;
  const out: PadBinding = { button: raw.button };
  if (raw.mod !== undefined) {
    if (!isButton(raw.mod) || raw.mod === raw.button) return undefined;
    out.mod = raw.mod;
  }
  const g = raw.gesture;
  if (g === 'hold' || (g === 'tap' && !PAD_CONTINUOUS.has(action))) out.gesture = g;
  else if (g !== undefined && g !== 'press' && g !== 'tap') return undefined;
  return out;
}

export function samePadBinding(a: PadBinding | null | undefined, b: PadBinding | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.button === b.button && a.mod === b.mod && (a.gesture ?? 'press') === (b.gesture ?? 'press');
}

export interface ParsedPad {
  layout: string;
  overrides: Overrides;
  extra: Record<string, unknown>;
  extraBindings: Record<string, unknown>;
  version: number;
}

/** 存檔 → 合法配置；永遠不丟例外。 */
export function parsePadBindings(raw: unknown): ParsedPad {
  const out: ParsedPad = { layout: PAD_LAYOUTS[0]!.id, overrides: {}, extra: {}, extraBindings: {}, version: GAMEPAD_VERSION };
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) if (k !== 'version' && k !== 'layout' && k !== 'bindings') out.extra[k] = v;
  if (typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version > GAMEPAD_VERSION) out.version = raw.version;
  if (typeof raw.layout === 'string' && PAD_LAYOUTS.some((l) => l.id === raw.layout)) out.layout = raw.layout;
  if (isRecord(raw.bindings)) {
    for (const [k, v] of Object.entries(raw.bindings)) {
      if (!isAction(k) || !PAD_ACTIONS.includes(k)) {
        out.extraBindings[k] = v;
        continue;
      }
      const b = sanitizePadBinding(k, v);
      if (b !== undefined) out.overrides[k] = b;
    }
  }
  return out;
}

export class GamepadBindings {
  private data: ParsedPad;
  private map = new Map<Action, PadBinding>();
  private readonly listeners = new Set<() => void>();
  /** 每次改變加一（輸入層重建查詢表用）。 */
  revision = 0;

  constructor(private readonly storage?: GameStorage) {
    this.data = parsePadBindings(storage?.getJSON<unknown>(GAMEPAD_KEY) ?? null);
    this.rebuild();
  }

  get layout(): PadLayout {
    return padLayout(this.data.layout);
  }

  get entries(): ReadonlyMap<Action, PadBinding> {
    return this.map;
  }

  get(action: Action): PadBinding | null {
    return this.map.get(action) ?? null;
  }

  /** 換成預設配置（清除自訂的按鍵）。 */
  setLayout(id: string): boolean {
    if (!PAD_LAYOUTS.some((l) => l.id === id)) return false;
    this.data.layout = id;
    this.data.overrides = {};
    this.changed();
    return true;
  }

  /**
   * 設定一個動作的按鍵（null = 清除）。相同按鍵、手勢與組合的其他動作會被清除並回傳（同一個輸入不觸發兩個動作）；
   * 單獨「按下」與同一顆按鍵的「點按／長按」也互相衝突。
   */
  set(action: Action, binding: PadBinding | null): Action[] {
    if (!PAD_ACTIONS.includes(action)) return [];
    const b = sanitizePadBinding(action, binding);
    if (b === undefined) return [];
    const replaced: Action[] = [];
    if (b) {
      for (const [a, other] of this.map) {
        if (a !== action && padConflict(b, other)) {
          replaced.push(a);
          this.override(a, null);
        }
      }
    }
    this.override(action, b);
    this.changed();
    return replaced;
  }

  /** 顯示名稱，例如「A」、「X（長按）」、「View＋A」；沒有綁定時為 null。 */
  labelFor(action: Action, glyphs: PadGlyphs): string | null {
    const b = this.map.get(action);
    return b ? padBindingLabel(b, glyphs) : null;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private override(action: Action, b: PadBinding | null): void {
    if (samePadBinding(b, this.layout.bindings[action])) delete this.data.overrides[action];
    else this.data.overrides[action] = b;
  }

  private changed(): void {
    this.rebuild();
    const d = this.data;
    this.storage?.setJSON(GAMEPAD_KEY, { ...d.extra, version: d.version, layout: d.layout, bindings: { ...d.extraBindings, ...d.overrides } });
    for (const l of [...this.listeners]) l();
  }

  private rebuild(): void {
    this.map = new Map();
    const base = this.layout.bindings;
    for (const a of PAD_ACTIONS) {
      const o = this.data.overrides[a];
      const b = o === undefined ? base[a] : o;
      if (b) this.map.set(a, b);
    }
    this.revision++;
  }
}

/** 兩個綁定會不會被同一個操作觸發。 */
export function padConflict(a: PadBinding, b: PadBinding): boolean {
  if (a.button !== b.button || a.mod !== b.mod) return false;
  const ga: PadGesture = a.gesture ?? 'press';
  const gb: PadGesture = b.gesture ?? 'press';
  return ga === gb || ga === 'press' || gb === 'press';
}

export function padBindingLabel(b: PadBinding, glyphs: PadGlyphs, gesture = true): string {
  const name = padButtonName(b.button, glyphs);
  const full = b.mod !== undefined ? `${padButtonName(b.mod, glyphs)}＋${name}` : name;
  return gesture && b.gesture === 'hold' ? t('pad.label.hold', { key: full }) : full;
}

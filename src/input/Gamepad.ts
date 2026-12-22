// 手把輸入（M5-07）：Gamepad API → 既有的動作與 InputFrame（與鍵鼠共用下游）。
//
//   GamepadReader   每畫面讀 navigator.getGamepads()：API 不存在、被平台 iframe 的權限政策拒絕（丟例外）、沒有手把、
//                   多支手把（使用最後有動作的那一支）、熱插拔都在這裡處理，輸出一份 PadSnapshot。
//   PadMapper       按鍵 → 動作（按下／點按／長按／組合鍵），只回報動作的按下與放開。
//   InputDeviceTracker  目前使用的裝置（kbm／pad）：手把有動作就切成 pad，鍵盤、滑鼠按鍵或明顯的滑鼠移動切回 kbm。
//   GamepadInput    InputSystem.source：把動作送進 InputFrameBuilder、用搖桿轉動視角（含瞄準輔助）與覆寫移動向量。
//                   選單開啟時按鍵交給介面導覽（ui/a11y/PadNavigator）。
//   PadRumble       震動（支援時）。
//
// 視角轉動 = 角速度 × 真實時間；滿推加速用解析積分、瞄準輔助用固定小步積分，所以結果與幀率無關。
import type { Action } from '@/input/Actions';
import type { AimAssist } from '@/input/AimAssist';
import type { GamepadBindings } from '@/input/GamepadBindings';
import { GAMEPAD_CONFIG, PAD, PAD_BUTTON_COUNT, RUMBLE_CONFIG, glyphsForPadId, type GamepadConfig, type PadBinding, type PadGlyphs, type RumbleId } from '@/input/GamepadConfig';
import type { InputSource } from '@/input/Input';
import type { ViewAngles } from '@/input/Mouse';

const DEG2RAD = Math.PI / 180;

// ── 搖桿數學（純函式）────────────────────────────────────

export interface Stick {
  x: number;
  y: number;
}

/** 放射狀死區：inner 以內為 0，inner → 1 − outer 線性對應到 0 → 1，方向不變；不合法的輸入視為 0。 */
export function radialDeadzone(x: number, y: number, inner: number, outer: number, out: Stick): Stick {
  const sx = Number.isFinite(x) ? x : 0;
  const sy = Number.isFinite(y) ? y : 0;
  const mag = Math.hypot(sx, sy);
  const lo = Math.min(0.95, Math.max(0, inner));
  if (mag <= lo || mag < 1e-6) {
    out.x = 0;
    out.y = 0;
    return out;
  }
  const hi = Math.max(lo + 0.01, 1 - Math.max(0, outer));
  const k = Math.min(1, (mag - lo) / (hi - lo)) / mag;
  out.x = sx * k;
  out.y = sy * k;
  return out;
}

/** 反應曲線：幅度取 exponent 次方，方向不變（0 → 0、1 → 1，單調遞增）。 */
export function applyCurve(s: Stick, exponent: number): Stick {
  const mag = Math.min(1, Math.hypot(s.x, s.y));
  if (mag < 1e-6) return s;
  const k = Math.pow(mag, Math.max(0.1, exponent)) / mag;
  s.x *= k;
  s.y *= k;
  return s;
}

/** 單軸死區（單手模式：直走時不會一直轉彎）。 */
export function axialDeadzone(v: number, dz: number): number {
  const a = Math.abs(v);
  return a <= dz ? 0 : (Math.sign(v) * (a - dz)) / (1 - dz);
}

/** ∫ clamp(t / T, 0, 1) dt，t 從 0 到 x（滿推加速的解析積分）。 */
export function rampIntegral(x: number, T: number): number {
  if (x <= 0) return 0;
  if (T <= 1e-6) return x;
  return x < T ? (x * x) / (2 * T) : x - T / 2;
}

// ── 讀取裝置 ─────────────────────────────────────────────

export interface PadLike {
  readonly id: string;
  readonly index: number;
  readonly connected: boolean;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
  readonly vibrationActuator?: { playEffect?(type: string, params: Record<string, number>): Promise<unknown>; reset?(): Promise<unknown> } | null;
}

/** unsupported：瀏覽器沒有 Gamepad API；blocked：被權限政策拒絕；none：沒有偵測到手把。 */
export type PadStatus = 'unsupported' | 'blocked' | 'none' | 'connected';

export interface PadSnapshot {
  id: string;
  index: number;
  /** 是否為 standard mapping（不是時仍以同樣的編號使用，配置頁提示可能要重新設定）。 */
  standard: boolean;
  readonly down: boolean[];
  /** 原始搖桿值（未套用死區）：左 x、左 y、右 x、右 y；y 向下為正。 */
  readonly axes: [number, number, number, number];
}

export type GetPads = () => ArrayLike<PadLike | null> | null | undefined;

function browserPads(): GetPads | null {
  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { getGamepads?: () => ArrayLike<PadLike | null> }) : null;
  return nav && typeof nav.getGamepads === 'function' ? () => (navigator as unknown as { getGamepads(): ArrayLike<PadLike | null> }).getGamepads() : null;
}

export class GamepadReader {
  status: PadStatus = 'none';
  /** 目前使用的手把（給震動用；每次讀取更新）。 */
  pad: PadLike | null = null;
  readonly snapshot: PadSnapshot = { id: '', index: -1, standard: true, down: Array.from({ length: PAD_BUTTON_COUNT }, () => false), axes: [0, 0, 0, 0] };
  /** 連接中的手把數。 */
  count = 0;

  constructor(
    private readonly getPads: GetPads | null | undefined = undefined,
    private readonly config: GamepadConfig = GAMEPAD_CONFIG,
  ) {}

  /** 讀取一次；沒有可用的手把時回傳 null。 */
  poll(): PadSnapshot | null {
    // 每次重新取用：測試與瀏覽器檢查可能在載入後才換掉 getGamepads。
    const get = this.getPads === undefined ? browserPads() : this.getPads;
    if (!get) return this.lost('unsupported');
    let list: ArrayLike<PadLike | null> | null | undefined;
    try {
      list = get();
    } catch {
      return this.lost('blocked');
    }
    let chosen: PadLike | null = null;
    let active: PadLike | null = null;
    this.count = 0;
    for (let i = 0; i < (list?.length ?? 0); i++) {
      const p = list![i];
      if (!p || !p.connected) continue;
      this.count++;
      if (p.index === this.snapshot.index) chosen = p;
      if (!active && isActive(p, this.config.switchStick)) active = p;
    }
    // 目前的手把沒有動作、另一支有動作：換過去。
    if (active && (!chosen || !isActive(chosen, this.config.switchStick))) chosen = active;
    if (!chosen) for (let i = 0; i < (list?.length ?? 0) && !chosen; i++) if (list![i]?.connected) chosen = list![i]!;
    if (!chosen) return this.lost('none');
    const s = this.snapshot;
    if (s.index !== chosen.index) s.down.fill(false);
    this.status = 'connected';
    this.pad = chosen;
    s.id = chosen.id;
    s.index = chosen.index;
    s.standard = chosen.mapping === 'standard';
    for (let i = 0; i < PAD_BUTTON_COUNT; i++) {
      const b = chosen.buttons[i];
      if (i === PAD.LT || i === PAD.RT) {
        const v = b ? Math.max(b.value || 0, b.pressed && !(b.value > 0) ? 1 : 0) : 0;
        s.down[i] = v >= (s.down[i] ? Math.min(this.config.triggerRelease, this.config.triggerPress) : this.config.triggerPress);
      } else s.down[i] = Boolean(b && (b.pressed || b.value > 0.5));
    }
    for (let i = 0; i < 4; i++) {
      const v = chosen.axes[i];
      s.axes[i] = typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0;
    }
    return s;
  }

  private lost(status: PadStatus): null {
    this.status = status;
    this.pad = null;
    this.count = 0;
    this.snapshot.index = -1;
    this.snapshot.down.fill(false);
    this.snapshot.axes.fill(0);
    return null;
  }
}

function isActive(p: PadLike, stick: number): boolean {
  for (const b of p.buttons) if (b.pressed || b.value > 0.5) return true;
  return Math.hypot(p.axes[0] ?? 0, p.axes[1] ?? 0) > stick || Math.hypot(p.axes[2] ?? 0, p.axes[3] ?? 0) > stick;
}

// ── 按鍵 → 動作 ──────────────────────────────────────────

export interface PadSink {
  press(action: Action): void;
  release(action: Action): void;
}

interface ButtonState {
  down: boolean;
  time: number;
  /** 這次按住已經觸發長按、被當成組合鍵的前鍵或被封鎖：放開時不算點按。 */
  consumed: boolean;
  active: Action[];
}

export class PadMapper {
  private readonly states: ButtonState[] = Array.from({ length: PAD_BUTTON_COUNT }, () => ({ down: false, time: 0, consumed: false, active: [] }));
  private readonly byButton: { action: Action; b: PadBinding }[][] = Array.from({ length: PAD_BUTTON_COUNT }, () => []);
  private revision = -1;

  constructor(
    private readonly bindings: Pick<GamepadBindings, 'entries' | 'revision'>,
    private readonly sink: PadSink,
    private readonly config: Pick<GamepadConfig, 'holdTime'> = GAMEPAD_CONFIG,
    /** 情境：長按的動作現在可以立即生效（準星指著可互動的物件時，互動鍵不必先等長按時間）。 */
    private readonly eager: ((action: Action) => boolean) | null = null,
  ) {}

  update(down: readonly boolean[], dt: number): void {
    if (this.revision !== this.bindings.revision) this.rebuild(down);
    // 先處理放開與計時，再處理按下（同一個畫面內前鍵先算）。
    for (let i = 0; i < PAD_BUTTON_COUNT; i++) {
      const s = this.states[i]!;
      if (!s.down) continue;
      if (!down[i]) {
        const tap = this.find(i, 'tap');
        const hold = this.find(i, 'hold');
        if (tap && !s.consumed && (!hold || s.time < this.config.holdTime)) {
          this.sink.press(tap);
          this.sink.release(tap);
        }
        this.end(s);
        continue;
      }
      s.time += dt;
      if (!s.consumed && s.time >= this.config.holdTime) {
        const hold = this.find(i, 'hold');
        if (hold) {
          s.consumed = true;
          s.active.push(hold);
          this.sink.press(hold);
        }
      }
    }
    for (let i = 0; i < PAD_BUTTON_COUNT; i++) {
      const s = this.states[i]!;
      if (s.down || !down[i]) continue;
      s.down = true;
      s.time = 0;
      s.consumed = false;
      const combo = this.byButton[i]!.find((x) => x.b.mod !== undefined && x.b.mod !== i && down[x.b.mod]);
      if (combo) {
        this.states[combo.b.mod!]!.consumed = true;
        s.consumed = true;
        s.active.push(combo.action);
        this.sink.press(combo.action);
        continue;
      }
      const press = this.find(i, 'press');
      if (press) {
        s.active.push(press);
        this.sink.press(press);
        continue;
      }
      const hold = this.find(i, 'hold');
      if (hold && this.eager?.(hold)) {
        s.consumed = true;
        s.active.push(hold);
        this.sink.press(hold);
      }
    }
  }

  /** 放開所有動作，並封鎖目前按著的按鍵（放開後才能再觸發）：切換選單與遊玩、換裝置時使用。 */
  block(down: readonly boolean[]): void {
    for (let i = 0; i < PAD_BUTTON_COUNT; i++) {
      const s = this.states[i]!;
      this.end(s);
      if (down[i]) {
        s.down = true;
        s.consumed = true;
      }
    }
  }

  private find(button: number, gesture: 'press' | 'tap' | 'hold'): Action | undefined {
    return this.byButton[button]!.find((x) => x.b.mod === undefined && (x.b.gesture ?? 'press') === gesture)?.action;
  }

  private end(s: ButtonState): void {
    const list = s.active;
    s.active = [];
    s.down = false;
    s.time = 0;
    s.consumed = false;
    for (const a of list) this.sink.release(a);
  }

  private rebuild(down: readonly boolean[]): void {
    this.block(down);
    this.revision = this.bindings.revision;
    for (const l of this.byButton) l.length = 0;
    for (const [action, b] of this.bindings.entries) this.byButton[b.button]!.push({ action, b });
  }
}

// ── 目前使用的裝置 ───────────────────────────────────────

export type InputDevice = 'kbm' | 'pad';

export class InputDeviceTracker {
  private _device: InputDevice = 'kbm';
  private readonly listeners = new Set<(d: InputDevice) => void>();
  private moved = 0;
  private movedAt = -Infinity;
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly now: () => number = () => performance.now() / 1000,
    private readonly config: Pick<GamepadConfig, 'switchMouse' | 'switchMouseTime'> = GAMEPAD_CONFIG,
  ) {}

  get device(): InputDevice {
    return this._device;
  }

  set(d: InputDevice): void {
    if (d === this._device) return;
    this._device = d;
    this.moved = 0;
    for (const l of [...this.listeners]) l(d);
  }

  onChange(fn: (d: InputDevice) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 滑鼠移動：短時間內累計超過門檻才算（桌面震動、放下滑鼠不會搶走手把）。 */
  mouseMoved(dx: number, dy: number): void {
    if (this._device === 'kbm') return;
    const t = this.now();
    if (t - this.movedAt > this.config.switchMouseTime) {
      this.moved = 0;
      this.movedAt = t;
    }
    this.moved += Math.hypot(dx, dy);
    if (this.moved >= this.config.switchMouse) this.set('kbm');
  }

  /** 在 window 的 capture 階段監聽（比選單與點擊重新鎖定更早）；程式合成的事件不算。 */
  attach(win: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>): void {
    const real = (e: Event): void => {
      if (e.isTrusted) this.set('kbm');
    };
    const move = (e: Event): void => {
      const m = e as MouseEvent;
      if (e.isTrusted) this.mouseMoved(m.movementX || 0, m.movementY || 0);
    };
    const add = (type: string, fn: (e: Event) => void): void => {
      win.addEventListener(type, fn, { capture: true, passive: true });
      this.offs.push(() => win.removeEventListener(type, fn, { capture: true }));
    };
    for (const type of ['keydown', 'pointerdown', 'mousedown', 'wheel']) add(type, real);
    add('mousemove', move);
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    this.listeners.clear();
  }
}

// ── 震動 ─────────────────────────────────────────────────

export class PadRumble {
  private until = 0;
  private strength = 0;
  /** 觸發次數（測試、監看）。 */
  played = 0;

  constructor(
    private readonly getPad: () => PadLike | null,
    /** 震動強度 0–1（0 = 關；沒有在使用手把時也回傳 0）。 */
    private readonly getGain: () => number,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {}

  /** 目前的手把是否支援震動。 */
  get supported(): boolean {
    return typeof this.getPad()?.vibrationActuator?.playEffect === 'function';
  }

  play(id: RumbleId, scale = 1): boolean {
    const gain = Math.min(1, Math.max(0, this.getGain() * scale));
    const act = this.getPad()?.vibrationActuator;
    if (!(gain > 0) || typeof act?.playEffect !== 'function') return false;
    const e = RUMBLE_CONFIG[id];
    const strength = Math.max(e.strong, e.weak) * gain;
    const t = this.now();
    // 比較強的震動還沒結束：不被弱的（例如連射）蓋掉。
    if (t < this.until && strength < this.strength) return false;
    this.until = t + e.duration;
    this.strength = strength;
    this.played++;
    try {
      // 平台可能拒絕（權限、頁面沒有焦點）：不影響遊玩。
      void act.playEffect('dual-rumble', { startDelay: 0, duration: Math.round(e.duration * 1000), strongMagnitude: e.strong * gain, weakMagnitude: e.weak * gain })?.catch?.(() => {});
    } catch {
      return false;
    }
    return true;
  }
}

// ── InputSystem.source ───────────────────────────────────

export interface GamepadLookSettings {
  padSensitivityX: number;
  padSensitivityY: number;
  padCurve: number;
  padDeadzoneLeft: number;
  padDeadzoneRight: number;
  padInvertY: boolean;
}

export interface PadUiSink {
  /** 選單開啟時每畫面呼叫。 */
  update(pad: Readonly<PadSnapshot>, dt: number): void;
  /** 進入選單：封鎖目前按著的按鍵。 */
  block(down: readonly boolean[]): void;
}

export interface GamepadInputOptions {
  bindings: GamepadBindings;
  view: ViewAngles;
  getSettings: () => GamepadLookSettings;
  sink: PadSink;
  tracker: InputDeviceTracker;
  reader?: GamepadReader;
  config?: GamepadConfig;
  /** 開鏡靈敏度倍率（MouseLook.scale）。 */
  getLookScale?: () => number;
  assist?: AimAssist | null;
  ui?: PadUiSink | null;
  now?: () => number;
  /** 見 PadMapper.eager。 */
  eager?: (action: Action) => boolean;
  /** 使用中的手把被拔掉。 */
  onDisconnect?: () => void;
}

/** 單手模式的單軸死區。 */
const ONE_HAND_AXIAL = 0.22;

export class GamepadInput implements InputSource {
  readonly reader: GamepadReader;
  readonly mapper: PadMapper;
  readonly config: GamepadConfig;
  /** 套用死區後的移動與視角（−1..1；look.y 向上為正），監看用。 */
  readonly move: Stick = { x: 0, y: 0 };
  readonly look: Stick = { x: 0, y: 0 };
  private readonly now: () => number;
  private last: number | null = null;
  private wasPlaying = false;
  private boost = 0;
  private hadPad = false;
  private readonly raw: Stick = { x: 0, y: 0 };

  constructor(private readonly o: GamepadInputOptions) {
    this.config = o.config ?? GAMEPAD_CONFIG;
    this.reader = o.reader ?? new GamepadReader(undefined, this.config);
    this.mapper = new PadMapper(o.bindings, o.sink, this.config, o.eager ?? null);
    this.now = o.now ?? (() => performance.now() / 1000);
  }

  get glyphs(): PadGlyphs {
    return glyphsForPadId(this.reader.snapshot.id);
  }

  beginFrame(playing: boolean): void {
    const t = this.now();
    const dt = this.last === null ? 0 : Math.min(this.config.maxFrameTime, Math.max(0, t - this.last));
    this.last = t;
    const pad = this.reader.poll();
    if (!pad) {
      if (this.hadPad) {
        this.hadPad = false;
        this.stop();
        if (this.o.tracker.device === 'pad') {
          this.o.tracker.set('kbm');
          this.o.onDisconnect?.();
        }
      }
      this.wasPlaying = playing;
      return;
    }
    this.hadPad = true;
    if (this.active(pad)) this.o.tracker.set('pad');
    if (playing !== this.wasPlaying) {
      this.wasPlaying = playing;
      this.mapper.block(pad.down);
      this.boost = 0;
      if (!playing) this.o.ui?.block(pad.down);
    }
    if (!playing) {
      this.move.x = this.move.y = this.look.x = this.look.y = 0;
      this.o.ui?.update(pad, dt);
      return;
    }
    this.mapper.update(pad.down, dt);
    this.readSticks(pad);
    if (this.o.tracker.device === 'pad') this.turn(dt);
  }

  applyMove(move: { x: number; y: number }): void {
    if (this.o.tracker.device !== 'pad' || (this.move.x === 0 && this.move.y === 0)) return;
    move.x = this.move.x;
    move.y = this.move.y;
  }

  /** 手把這個畫面有沒有動作（按鍵或搖桿推過門檻）。 */
  private active(pad: Readonly<PadSnapshot>): boolean {
    const a = pad.axes;
    return pad.down.includes(true) || Math.hypot(a[0], a[1]) > this.config.switchStick || Math.hypot(a[2], a[3]) > this.config.switchStick;
  }

  private stop(): void {
    this.mapper.block([]);
    this.move.x = this.move.y = this.look.x = this.look.y = 0;
    this.boost = 0;
  }

  private readSticks(pad: Readonly<PadSnapshot>): void {
    const s = this.o.getSettings();
    const layout = this.o.bindings.layout;
    const a = pad.axes;
    const outer = this.config.outerDeadzone;
    const { move, look, raw } = this;
    if (layout.sticks === 'leftOnly' || layout.sticks === 'rightOnly') {
      const left = layout.sticks === 'leftOnly';
      radialDeadzone(a[left ? 0 : 2], a[left ? 1 : 3], left ? s.padDeadzoneLeft : s.padDeadzoneRight, outer, raw);
      const aiming = layout.aimHold !== null && Boolean(pad.down[layout.aimHold]);
      move.x = 0;
      move.y = aiming ? 0 : -axialDeadzone(raw.y, ONE_HAND_AXIAL);
      look.x = aiming ? raw.x : axialDeadzone(raw.x, ONE_HAND_AXIAL);
      look.y = aiming ? -raw.y : 0;
    } else {
      const swap = layout.sticks === 'swapped';
      radialDeadzone(a[swap ? 2 : 0], a[swap ? 3 : 1], swap ? s.padDeadzoneRight : s.padDeadzoneLeft, outer, move);
      move.y = -move.y;
      radialDeadzone(a[swap ? 0 : 2], a[swap ? 1 : 3], swap ? s.padDeadzoneLeft : s.padDeadzoneRight, outer, look);
      look.y = -look.y;
    }
    // −0 會寫進錄影：正規化。
    move.y += 0;
    look.y += 0;
  }

  private turn(dt: number): void {
    if (!(dt > 0)) return;
    const s = this.o.getSettings();
    const cfg = this.config;
    const { look, raw } = this;
    raw.x = look.x;
    raw.y = look.y;
    const full = Math.hypot(raw.x, raw.y) >= cfg.boostFrom;
    applyCurve(raw, s.padCurve);
    const scale = this.o.getLookScale?.() ?? 1;
    // 滿推加速：平均角速度 = 這段時間內加速曲線的積分 ÷ dt（與幀率無關）。
    let extra = 0;
    if (full && scale > 0.98) {
      extra = (cfg.boostYaw * (rampIntegral(this.boost + dt, cfg.boostTime) - rampIntegral(this.boost, cfg.boostTime))) / dt;
      this.boost += dt;
    } else this.boost = 0;
    const yawRate = -raw.x * (cfg.yawSpeed + extra) * s.padSensitivityX * scale * DEG2RAD;
    const pitchRate = raw.y * cfg.pitchSpeed * s.padSensitivityY * scale * (s.padInvertY ? -1 : 1) * DEG2RAD;
    const assist = this.o.assist;
    if (assist) {
      const d = assist.integrate(yawRate, pitchRate, dt, Math.max(Math.hypot(look.x, look.y), Math.hypot(this.move.x, this.move.y)));
      if (d.yaw !== 0 || d.pitch !== 0) this.o.view.rotate(d.yaw, d.pitch);
    } else if (yawRate !== 0 || pitchRate !== 0) this.o.view.rotate(yawRate * dt, pitchRate * dt);
  }
}

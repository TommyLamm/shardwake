// M5-07 手把與無障礙：搖桿數學、手把 → InputFrame、熱插拔、瞄準輔助、按住／切換、介面導覽、設定相容與色盲配色。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCESSIBILITY_KEYS, ACCESSIBILITY_SCHEMA, COMFORT_PRESET, HOLD_MODE_KEYS } from '@/core/accessibilitySettings';
import { Game, SystemOrder } from '@/core/Game';
import { SETTINGS_SCHEMA, SettingsStore, defaultSettings, type Settings } from '@/core/Settings';
import { GameStorage, type StorageBackend } from '@/core/Storage';
import { WEAPON_FX_STYLES } from '@/fx/FxConfig';
import { LOOT_BEAM_CONFIG } from '@/fx/LootBeam';
import { ZH_TW } from '@/i18n/zh-TW';
import { ACTIONS, TOGGLEABLE_ACTIONS } from '@/input/Actions';
import { AIM_ASSIST_CONFIG, AimAssist, type AssistTarget } from '@/input/AimAssist';
import { Bindings, DEFAULT_BINDINGS, isValidCode } from '@/input/Bindings';
import {
  GamepadInput,
  GamepadReader,
  InputDeviceTracker,
  PadRumble,
  applyCurve,
  axialDeadzone,
  radialDeadzone,
  rampIntegral,
  type PadLike,
  type PadUiSink,
} from '@/input/Gamepad';
import { GAMEPAD_KEY, GamepadBindings, padConflict, parsePadBindings } from '@/input/GamepadBindings';
import { GAMEPAD_CONFIG, PAD, PAD_ACTIONS, PAD_CONTINUOUS, PAD_LAYOUTS, glyphsForPadId } from '@/input/GamepadConfig';
import { InputSystem } from '@/input/Input';
import { InputFrameBuilder, createInputFrame, isHeld, wasPressed, wasReleased, type InputFrame } from '@/input/InputFrame';
import { LockFlow, type LockFlowLock } from '@/input/LockFlow';
import { RIGHT_HAND_KEYS, applyKeyboardPreset } from '@/input/keyboardPresets';
import { TOGGLE_GRACE_STEPS, ToggleRules } from '@/input/toggleRules';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import { ConfigOverrides, colorOverrides, flashOverrides, hudPalette } from '@/ui/a11y/AccessibilityVisuals';
import { CVD_PALETTES, deltaE, minDeltaE, simulateCvd, type CvdKind } from '@/ui/a11y/colorBlind';
import { fontShorthandSize, scaleFontSize } from '@/ui/a11y/fontScale';
import { DirRepeater, PAD_NAV_CONFIG, PadNavigator, focusKey, nearestRect, pickNeighbour, stickDir, type NavRect } from '@/ui/a11y/PadNavigator';
import { FEEDBACK_CONFIG } from '@/ui/FeedbackConfig';
import { HUD_PALETTE, contrastOnWhite, hudTextColors } from '@/ui/readability';

const DEG = Math.PI / 180;

class MemStorage implements StorageBackend {
  readonly map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  get length() {
    return this.map.size;
  }
}
const storageOf = (ls = new MemStorage()) => new GameStorage({ backend: () => ls });

interface FakePad extends PadLike {
  axes: number[];
  buttons: { pressed: boolean; value: number }[];
  connected: boolean;
}

function fakePad(index = 0, extra: Partial<PadLike> = {}): FakePad {
  return {
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',
    index,
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    ...extra,
  } as FakePad;
}
const hold = (p: FakePad, ...b: number[]) => b.forEach((i) => (p.buttons[i] = { pressed: true, value: 1 }));
const release = (p: FakePad, ...b: number[]) => b.forEach((i) => (p.buttons[i] = { pressed: false, value: 0 }));

/** Game + InputSystem + 手把；fps 可調，時間由測試推進。 */
function setup(opts: { fps?: number; settings?: Partial<Settings>; assist?: (input: InputSystem) => AimAssist; pads?: (PadLike | null)[]; eager?: () => boolean } = {}) {
  const settings: Settings = { ...defaultSettings(), ...opts.settings };
  const clock = { t: 0 };
  const pad = fakePad();
  const pads: (PadLike | null)[] = opts.pads ?? [pad];
  const game = new Game();
  const input = new InputSystem({ bindings: new Bindings(), getSettings: () => settings, isLocked: () => true, isRaw: () => true, win: null, doc: null, now: () => clock.t });
  const bindings = new GamepadBindings();
  const tracker = new InputDeviceTracker(() => clock.t);
  const ui = { update: vi.fn<PadUiSink['update']>(), block: vi.fn<PadUiSink['block']>() };
  const onDisconnect = vi.fn();
  const gamepad = new GamepadInput({
    bindings,
    view: input.view,
    getSettings: () => settings,
    sink: { press: (a) => input.pressAction(a), release: (a) => input.releaseAction(a) },
    tracker,
    reader: new GamepadReader(() => pads),
    getLookScale: () => input.mouse.scale,
    assist: opts.assist?.(input) ?? null,
    ui,
    now: () => clock.t,
    onDisconnect,
    eager: opts.eager ?? (() => false),
  });
  input.source = gamepad;
  const seen: InputFrame[] = [];
  game.addSystem(input);
  game.addSystem({ name: 'consumer', order: SystemOrder.player, fixedUpdate: () => void seen.push({ ...input.frame, move: { ...input.frame.move } }) });
  game.setMode('title');
  const dt = 1 / (opts.fps ?? 60);
  const frame = (n = 1) => {
    for (let i = 0; i < n; i++) {
      clock.t += dt;
      game.frame(clock.t * 1000);
    }
  };
  game.frame(0);
  const run = (sec: number) => frame(Math.round(sec / dt));
  return { game, input, settings, pad, pads, bindings, tracker, gamepad, ui, onDisconnect, seen, frame, run, clock };
}

const count = (seen: InputFrame[], f: (x: InputFrame) => boolean) => seen.filter(f).length;

describe('搖桿：死區與反應曲線', () => {
  const s = { x: 0, y: 0 };
  it('死區以內為 0，邊緣從 0 連續增加，滿推為 1，方向不變', () => {
    expect(radialDeadzone(0.08, 0.08, 0.12, 0.04, s)).toEqual({ x: 0, y: 0 });
    radialDeadzone(0.121, 0, 0.12, 0.04, s);
    expect(s.x).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(0.01);
    radialDeadzone(0.96, 0, 0.12, 0.04, s);
    expect(s.x).toBeCloseTo(1, 6);
    radialDeadzone(1, 1, 0.12, 0.04, s);
    expect(Math.hypot(s.x, s.y)).toBeCloseTo(1, 6);
    radialDeadzone(0.3, -0.4, 0.12, 0.04, s);
    expect(Math.atan2(s.y, s.x)).toBeCloseTo(Math.atan2(-0.4, 0.3), 6);
    expect(radialDeadzone(NaN, Infinity, 0.12, 0.04, s)).toEqual({ x: 0, y: 0 });
  });

  it('曲線：兩端不動、單調遞增、指數 1 為線性；單軸死區保留正負', () => {
    let last = 0;
    for (let i = 1; i <= 20; i++) {
      const c = applyCurve({ x: i / 20, y: 0 }, 1.8);
      expect(c.x).toBeGreaterThan(last);
      expect(c.x).toBeLessThanOrEqual(i / 20 + 1e-9);
      last = c.x;
    }
    expect(last).toBeCloseTo(1, 6);
    expect(applyCurve({ x: 0.3, y: 0.4 }, 1).x).toBeCloseTo(0.3, 6);
    expect(axialDeadzone(0.1, 0.2)).toBe(0);
    expect(axialDeadzone(-1, 0.2)).toBe(-1);
    expect(rampIntegral(0.2, 0.4)).toBeCloseTo(0.05, 9);
    expect(rampIntegral(1, 0.4)).toBeCloseTo(0.8, 9);
  });
});

describe('手把 → InputFrame', () => {
  it('按鍵對應到既有動作；類比移動直接寫入移動向量，鍵鼠同時按著也能用', () => {
    const { game, input, pad, seen, frame, tracker } = setup();
    game.start();
    frame(2);
    expect(tracker.device).toBe('kbm');
    hold(pad, PAD.RT);
    pad.axes[1] = -0.6;
    frame(2);
    expect(tracker.device).toBe('pad');
    const f = seen.at(-1)!;
    expect(isHeld(f, 'fire')).toBe(true);
    expect(count(seen, (x) => wasPressed(x, 'fire'))).toBe(1);
    expect(f.move.x).toBeCloseTo(0, 6);
    expect(f.move.y).toBeGreaterThan(0.4);
    expect(f.move.y).toBeLessThan(0.7);
    release(pad, PAD.RT);
    pad.axes[1] = 0;
    input.handleKeyDown({ code: 'KeyW', preventDefault: () => {} });
    frame(2);
    expect(isHeld(seen.at(-1)!, 'fire')).toBe(false);
    expect(count(seen, (x) => wasReleased(x, 'fire'))).toBe(1);
    expect(seen.at(-1)!.move).toEqual({ x: 0, y: 1 });
  });

  it('點按與長按分開；組合鍵優先，前鍵的點按不觸發', () => {
    const { game, pad, seen, frame, run } = setup();
    game.start();
    frame();
    hold(pad, PAD.X);
    run(0.1);
    expect(count(seen, (x) => isHeld(x, 'interact') || isHeld(x, 'reload'))).toBe(0);
    release(pad, PAD.X);
    frame(2);
    expect(count(seen, (x) => wasPressed(x, 'reload'))).toBe(1);
    hold(pad, PAD.X);
    run(0.5);
    expect(isHeld(seen.at(-1)!, 'interact')).toBe(true);
    release(pad, PAD.X);
    frame(2);
    expect(isHeld(seen.at(-1)!, 'interact')).toBe(false);
    expect(count(seen, (x) => wasPressed(x, 'reload'))).toBe(1);
    hold(pad, PAD.BACK);
    frame(2);
    hold(pad, PAD.X);
    frame(2);
    release(pad, PAD.X, PAD.BACK);
    frame(2);
    expect(count(seen, (x) => wasPressed(x, 'weapon3'))).toBe(1);
    expect(count(seen, (x) => wasPressed(x, 'reload'))).toBe(1);
    expect(count(seen, (x) => wasPressed(x, 'inventory'))).toBe(0);
  });

  it('準星指著可互動物件時，互動不必先等長按時間', () => {
    const { game, pad, seen, frame } = setup({ eager: () => true });
    game.start();
    frame();
    hold(pad, PAD.X);
    frame(2);
    expect(isHeld(seen.at(-1)!, 'interact')).toBe(true);
    release(pad, PAD.X);
    frame(2);
    expect(count(seen, (x) => wasPressed(x, 'reload'))).toBe(0);
  });

  it('扳機有遲滯；暫停是即時動作；進入選單時按鍵交給介面，返回後按住的按鍵要先放開', async () => {
    const { game, input, pad, seen, frame, ui } = setup();
    const paused = vi.fn(() => void game.pause('user'));
    input.onAction('pause', paused);
    game.start();
    frame();
    pad.buttons[PAD.LT] = { pressed: false, value: 0.3 };
    frame(2);
    expect(isHeld(seen.at(-1)!, 'ads')).toBe(false);
    pad.buttons[PAD.LT] = { pressed: true, value: 0.5 };
    frame(2);
    pad.buttons[PAD.LT] = { pressed: false, value: 0.3 };
    frame(2);
    expect(isHeld(seen.at(-1)!, 'ads')).toBe(true);
    release(pad, PAD.LT);
    hold(pad, PAD.START);
    frame();
    await Promise.resolve();
    expect(paused).toHaveBeenCalledTimes(1);
    expect(game.mode).toBe('paused');
    frame(2);
    expect(ui.block).toHaveBeenCalled();
    expect(ui.update).toHaveBeenCalled();
    release(pad, PAD.START);
    hold(pad, PAD.A);
    frame(2);
    game.resume();
    const n = seen.length;
    frame(3);
    expect(seen.slice(n).some((x) => isHeld(x, 'jump') || wasPressed(x, 'jump'))).toBe(false);
    release(pad, PAD.A);
    frame(2);
    hold(pad, PAD.A);
    frame(2);
    expect(isHeld(seen.at(-1)!, 'jump')).toBe(true);
  });

  it('視角：30／60／144 FPS 轉動量相同（含滿推加速）；上推往上看，反轉與開鏡倍率有效', () => {
    const turn = (fps: number, s: Partial<Settings> = {}, scale = 1) => {
      const x = setup({ fps, settings: s });
      x.game.start();
      x.frame();
      x.input.mouse.scale = scale;
      x.pad.axes[2] = 1;
      x.pad.axes[3] = -0.02;
      const y0 = x.input.view.yaw;
      let total = 0;
      let prev = y0;
      for (let i = 0; i < fps; i++) {
        x.frame();
        let d = x.input.view.yaw - prev;
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        total += d;
        prev = x.input.view.yaw;
      }
      return total;
    };
    const base = turn(60);
    expect(base).toBeLessThan(-GAMEPAD_CONFIG.yawSpeed * DEG);
    expect(turn(30)).toBeCloseTo(base, 3);
    expect(turn(144)).toBeCloseTo(base, 3);
    expect(turn(60, {}, 0.5)).toBeCloseTo(-0.5 * GAMEPAD_CONFIG.yawSpeed * DEG, 2);
    const pitch = (invert: boolean) => {
      const x = setup({ settings: { padInvertY: invert } });
      x.game.start();
      x.pad.axes[3] = -0.7;
      x.run(0.2);
      return x.input.view.pitch;
    };
    expect(pitch(false)).toBeGreaterThan(0.05);
    expect(pitch(true)).toBeCloseTo(-pitch(false), 9);
  });

  it('單手配置：同一支搖桿前後移動、左右轉身，按住瞄準鍵改成控制視角', () => {
    const x = setup();
    x.bindings.setLayout('leftHand');
    x.game.start();
    x.frame();
    x.pad.axes[1] = -1;
    x.frame(3);
    expect(x.seen.at(-1)!.move.y).toBeCloseTo(1, 6);
    expect(x.input.view.pitch).toBe(0);
    hold(x.pad, PAD.LB);
    x.frame(3);
    expect(x.seen.at(-1)!.move.y).toBe(0);
    expect(isHeld(x.seen.at(-1)!, 'ads')).toBe(true);
    expect(x.input.view.pitch).toBeGreaterThan(0);
  });

  it('每種配置：可執行的動作齊全、互不衝突、單手配置只用一側', () => {
    const left = new Set<number>([PAD.LB, PAD.LT, PAD.BACK, PAD.L3, PAD.UP, PAD.DOWN, PAD.LEFT, PAD.RIGHT]);
    const right = new Set<number>([PAD.RB, PAD.RT, PAD.START, PAD.R3, PAD.A, PAD.B, PAD.X, PAD.Y]);
    for (const l of PAD_LAYOUTS) {
      const list = Object.entries(l.bindings);
      for (const a of ['fire', 'ads', 'jump', 'crouch', 'dash', 'grapple', 'reload', 'interact', 'weaponNext', 'grenade', 'overdrive', 'melee', 'inventory', 'skills', 'pause'] as const) expect(l.bindings[a], `${l.id} ${a}`).toBeDefined();
      for (const [a, b] of list) {
        expect(PAD_ACTIONS, a).toContain(a);
        if (PAD_CONTINUOUS.has(a as never)) expect(b!.gesture, `${l.id} ${a}`).not.toBe('tap');
        for (const [c, d] of list) if (a !== c) expect(padConflict(b!, d!), `${l.id}: ${a} / ${c}`).toBe(false);
      }
      const side = l.sticks === 'leftOnly' ? left : l.sticks === 'rightOnly' ? right : null;
      if (side) {
        for (const [a, b] of list) expect(side.has(b!.button) && (b!.mod === undefined || side.has(b!.mod)), `${l.id} ${a}`).toBe(true);
        for (const b of [...l.ui.confirm, ...l.ui.back, ...l.ui.nextTab, ...l.ui.secondary]) expect(side.has(b)).toBe(true);
      }
    }
    expect(ACTIONS.length).toBe(32);
  });
});

describe('手把：連線狀態與多支手把', () => {
  it('沒有 API、被拒絕、空清單都不丟例外', () => {
    expect(new GamepadReader(null).poll()).toBeNull();
    const blocked = new GamepadReader(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(blocked.poll()).toBeNull();
    expect(blocked.status).toBe('blocked');
    const none = new GamepadReader(() => [null, null]);
    expect(none.poll()).toBeNull();
    expect(none.status).toBe('none');
    expect(new GamepadReader(() => null).poll()).toBeNull();
  });

  it('遊玩中拔除：放開所有動作、切回鍵鼠、通知一次；重新接上可以繼續用', () => {
    const { game, pad, pads, seen, frame, tracker, onDisconnect } = setup();
    game.start();
    frame();
    hold(pad, PAD.RT);
    frame(2);
    pads[0] = null;
    frame(3);
    expect(isHeld(seen.at(-1)!, 'fire')).toBe(false);
    expect(tracker.device).toBe('kbm');
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    release(pad, PAD.RT);
    pads[0] = pad;
    frame(2);
    expect(tracker.device).toBe('kbm');
    hold(pad, PAD.RT);
    frame(2);
    expect(tracker.device).toBe('pad');
    expect(isHeld(seen.at(-1)!, 'fire')).toBe(true);
  });

  it('使用最後有動作的那一支', () => {
    const a = fakePad(0);
    const b = fakePad(1, { id: 'DualSense Wireless Controller (Vendor: 054c)' });
    const r = new GamepadReader(() => [a, b]);
    expect(r.poll()!.index).toBe(0);
    hold(b, PAD.A);
    expect(r.poll()!.index).toBe(1);
    release(b, PAD.A);
    expect(r.poll()!.index).toBe(1);
    expect(r.count).toBe(2);
    hold(a, PAD.B);
    expect(r.poll()!.index).toBe(0);
    expect(glyphsForPadId(b.id)).toBe('playstation');
    expect(glyphsForPadId(a.id)).toBe('xbox');
  });

  it('滑鼠輕微晃動不搶走手把，明顯移動才切回', () => {
    let t = 0;
    const tr = new InputDeviceTracker(() => t);
    tr.set('pad');
    for (let i = 0; i < 20; i++) {
      t += 1;
      tr.mouseMoved(5, 0);
    }
    expect(tr.device).toBe('pad');
    for (let i = 0; i < 6; i++) tr.mouseMoved(5, 0);
    expect(tr.device).toBe('kbm');
  });

  it('震動：強度 0 不播放、平台拒絕不影響、強的震動不被連射蓋掉', async () => {
    const playEffect = vi.fn(() => Promise.reject(new Error('denied')));
    const pad = fakePad(0, { vibrationActuator: { playEffect } });
    let gain = 0;
    let t = 0;
    const r = new PadRumble(() => pad, () => gain, () => t);
    expect(r.play('fire')).toBe(false);
    gain = 1;
    expect(r.play('shieldBreak')).toBe(true);
    expect(r.play('fire')).toBe(false);
    t = 1;
    expect(r.play('fire')).toBe(true);
    await Promise.resolve();
    expect(playEffect).toHaveBeenCalledTimes(2);
    expect(new PadRumble(() => fakePad(), () => 1).play('fire')).toBe(false);
  });

  it('使用手把時不需要滑鼠鎖定', async () => {
    const game = new Game();
    game.setMode('title');
    let pad = true;
    const request = vi.fn(() => Promise.resolve(false));
    const lock = { locked: false, request, exit: vi.fn(), supported: true, inCooldown: false } as unknown as LockFlowLock;
    const flow = new LockFlow({ game, lock, useLock: true, bypass: () => pad });
    await flow.click();
    expect(game.mode).toBe('playing');
    expect(request).not.toHaveBeenCalled();
    expect(flow.needsRelock).toBe(false);
    pad = false;
    expect(flow.needsRelock).toBe(true);
  });
});

describe('手把配置', () => {
  it('改按鍵會清掉衝突的動作、存檔並讀回；換配置清除自訂', () => {
    const ls = new MemStorage();
    const b = new GamepadBindings(storageOf(ls));
    expect(b.set('melee', { button: PAD.A })).toEqual(['jump']);
    expect(b.get('jump')).toBeNull();
    expect(b.set('grenade', { button: PAD.UP, mod: PAD.LB })).toEqual([]);
    const again = new GamepadBindings(storageOf(ls));
    expect(again.get('melee')).toEqual({ button: PAD.A });
    expect(again.get('jump')).toBeNull();
    expect(again.labelFor('grenade', 'playstation')).toBe('L1＋十字上');
    expect(again.labelFor('interact', 'xbox')).toBe('X（長按）');
    again.setLayout('southpaw');
    expect(new GamepadBindings(storageOf(ls)).get('jump')).toEqual({ button: PAD.A });
    expect([...ls.map.keys()]).toEqual([`shardwake:${GAMEPAD_KEY}`]);
  });

  it('損毀或未知的內容：丟棄不合法的、保留不認得的', () => {
    for (const bad of [null, 1, 'x', [], { bindings: 3, layout: 'nope' }]) expect(parsePadBindings(bad).layout).toBe('standard');
    const p = parsePadBindings({ version: 9, layout: 'leftHand', future: 1, bindings: { jump: { button: 99 }, fire: { button: 5, gesture: 'tap' }, dash: null, later: { x: 1 } } });
    expect(p.version).toBe(9);
    expect(p.layout).toBe('leftHand');
    expect(p.overrides.jump).toBeUndefined();
    expect(p.overrides.fire).toEqual({ button: 5 });
    expect(p.overrides.dash).toBeNull();
    expect(p.extra).toEqual({ future: 1 });
    expect(p.extraBindings).toEqual({ later: { x: 1 } });
  });
});

describe('瞄準輔助', () => {
  const target = (x: number, y: number, z: number): AssistTarget => ({
    alive: true,
    getCenter: (o) => {
      o.x = x;
      o.y = y;
      o.z = z;
      return o;
    },
  });
  /** 目標在正前方偏右 offset 度、20 m。 */
  function sim(o: { fps?: number; strength?: number; offset?: number; visible?: boolean; stick?: [number, number]; sec?: number }) {
    const t = target(Math.sin((o.offset ?? 0) * DEG) * 20, 0, -Math.cos((o.offset ?? 0) * DEG) * 20);
    const x = setup({
      fps: o.fps ?? 60,
      assist: (input) =>
        new AimAssist({
          view: input.view,
          getStrength: () => o.strength ?? 1,
          getEye: (out) => Object.assign(out, { x: 0, y: 0, z: 0 }),
          findTargets: (_e, _r, out) => (out.push(t), 1),
          isVisible: () => o.visible ?? true,
        }),
    });
    x.game.start();
    x.frame();
    x.pad.axes[2] = o.stick?.[0] ?? 0;
    x.pad.axes[1] = o.stick?.[1] ?? 0;
    x.run(o.sec ?? 0.25);
    return x.input.view.yaw / DEG;
  }

  it('關閉（強度 0）、被牆擋住或沒有目標在範圍內時，與沒有輔助完全相同', () => {
    const off = sim({ strength: 0, offset: 1, stick: [0.4, 0] });
    expect(sim({ visible: false, offset: 1, stick: [0.4, 0] })).toBeCloseTo(off, 9);
    expect(sim({ offset: 60, stick: [0.4, 0] })).toBeCloseTo(off, 9);
  });

  it('準星在目標附近時減速；移動時輕微靠過去、停在目標邊緣；沒有推搖桿時不動', () => {
    const off = sim({ strength: 0, stick: [0.4, 0] });
    const on = sim({ strength: 1, stick: [0.4, 0] });
    expect(Math.abs(on)).toBeLessThan(Math.abs(off) * 0.9);
    const pulled = sim({ offset: 2, stick: [0, -1], sec: 0.5 });
    expect(pulled).toBeLessThan(-0.5);
    expect(pulled).toBeGreaterThan(-2);
    // 不鎖定：不會被拉到正中心。
    const inner = (Math.atan(AIM_ASSIST_CONFIG.targetRadius / 20) / DEG) * AIM_ASSIST_CONFIG.settle;
    expect(Math.abs(sim({ offset: 2, stick: [0, -1], sec: 2 }) + 2)).toBeCloseTo(inner, 1);
    expect(sim({ offset: 2, sec: 1 })).toBe(0);
  });

  it('推離目標時一定能離開', () => {
    expect(Math.abs(sim({ offset: 0, stick: [1, 0], sec: 0.5 }))).toBeGreaterThan(30);
  });

  it('30／60／144 FPS 的結果相同', () => {
    for (const s of [
      { offset: 2, stick: [0, -1] as [number, number], sec: 0.5 },
      { offset: 4, stick: [0.5, 0] as [number, number], sec: 0.5 },
    ]) {
      const base = sim({ ...s, fps: 60 });
      expect(Math.abs(sim({ ...s, fps: 30 }) - base)).toBeLessThan(0.12);
      expect(Math.abs(sim({ ...s, fps: 144 }) - base)).toBeLessThan(0.12);
    }
  });

  it('使用鍵鼠時不經過瞄準輔助', () => {
    const integrate = vi.fn();
    const x = setup({ assist: () => ({ integrate }) as unknown as AimAssist });
    x.game.start();
    x.input.handleKeyDown({ code: 'KeyW', preventDefault: () => {} });
    x.run(0.2);
    expect(integrate).not.toHaveBeenCalled();
    expect(x.input.view.yaw).toBe(0);
  });
});

describe('按住 → 切換', () => {
  function rig(ctx: Partial<ConstructorParameters<typeof ToggleRules>[1]> = {}) {
    const b = new InputFrameBuilder(new Bindings());
    b.setModes(Object.fromEntries(TOGGLEABLE_ACTIONS.map((a) => [a, 'toggle'])));
    b.setEnabled(true);
    const c = { autoFire: () => true, jetting: () => false, grounded: () => false, aimingGrenade: () => false, holdingInteract: () => false, ...ctx };
    const rules = new ToggleRules(b, c);
    const frame = createInputFrame();
    const step = () => {
      b.build(frame, 0, 0);
      rules.step(frame);
      return { ...frame, move: { ...frame.move } };
    };
    const tap = (code: string) => {
      b.down(code);
      b.up(code);
    };
    return { b, rules, c, step, tap };
  }

  it('切換互動不會把拾取變成裝備，純長按目標仍會自動維持', () => {
    const { b, step, c } = rig({ dualInteract: () => true });
    b.down('KeyE');
    expect(isHeld(step(), 'interact')).toBe(true);
    b.up('KeyE');
    expect(isHeld(step(), 'interact')).toBe(false);
    c.dualInteract = () => false;
    b.down('KeyE');
    step();
    b.up('KeyE');
    expect(isHeld(step(), 'interact')).toBe(true);
  });

  it('每個按住動作都有設定欄位，預設都是按住', () => {
    const d = defaultSettings();
    for (const a of TOGGLEABLE_ACTIONS) expect(d[HOLD_MODE_KEYS[a]], a).toBe('hold');
    for (const a of PAD_CONTINUOUS) expect(TOGGLEABLE_ACTIONS, a).toContain(a);
  });

  it('射擊：全自動翻轉，切換武器時停止；半自動每次按下照常、放開就結束', () => {
    const r = rig();
    r.tap('Mouse0');
    expect(isHeld(r.step(), 'fire')).toBe(true);
    expect(isHeld(r.step(), 'fire')).toBe(true);
    r.tap('Mouse0');
    expect(isHeld(r.step(), 'fire')).toBe(false);
    r.tap('Mouse0');
    r.step();
    r.rules.stopFire();
    expect(isHeld(r.step(), 'fire')).toBe(false);
    const semi = rig({ autoFire: () => false });
    for (let i = 0; i < 3; i++) {
      semi.b.down('Mouse0');
      const f = semi.step();
      expect(wasPressed(f, 'fire') && isHeld(f, 'fire')).toBe(true);
      semi.b.up('Mouse0');
      const g = semi.step();
      expect(wasReleased(g, 'fire') && !isHeld(g, 'fire')).toBe(true);
    }
  });

  it('噴射：空中每次按下都是新的一次，噴射中再按停止，著地後自動關閉', () => {
    let jet = false;
    let ground = false;
    const r = rig({ jetting: () => jet, grounded: () => ground });
    r.tap('Space');
    expect(wasPressed(r.step(), 'jump')).toBe(true);
    r.tap('Space');
    const f = r.step();
    expect(wasPressed(f, 'jump') && isHeld(f, 'jump')).toBe(true);
    jet = true;
    r.tap('Space');
    expect(isHeld(r.step(), 'jump')).toBe(false);
    jet = false;
    r.tap('Space');
    r.step();
    ground = true;
    for (let i = 0; i <= TOGGLE_GRACE_STEPS; i++) r.step();
    expect(isHeld(r.step(), 'jump')).toBe(false);
  });

  it('手雷：按一下瞄準、再按一下投擲；沒有進入瞄準就自動關閉', () => {
    let aiming = true;
    const r = rig({ aimingGrenade: () => aiming });
    r.tap('KeyG');
    r.step();
    for (let i = 0; i < 30; i++) expect(isHeld(r.step(), 'grenade')).toBe(true);
    r.tap('KeyG');
    expect(wasReleased(r.step(), 'grenade')).toBe(true);
    aiming = false;
    r.tap('KeyG');
    for (let i = 0; i <= TOGGLE_GRACE_STEPS; i++) r.step();
    expect(isHeld(r.step(), 'grenade')).toBe(false);
  });

  it('預設（按住）完全不介入', () => {
    const b = new InputFrameBuilder(new Bindings());
    b.setEnabled(true);
    const rule = vi.fn(() => 'flip' as const);
    b.pressRule = rule;
    const f = createInputFrame();
    b.down('Mouse0');
    b.build(f, 0, 0);
    expect(isHeld(f, 'fire')).toBe(true);
    b.up('Mouse0');
    b.build(f, 0, 0);
    expect(isHeld(f, 'fire')).toBe(false);
    expect(rule).not.toHaveBeenCalled();
  });

  it('InputSystem 依設定同步；進入選單時停止射擊', () => {
    const x = setup({ settings: { fireMode: 'toggle' } });
    x.game.start();
    x.frame();
    hold(x.pad, PAD.RT);
    x.frame();
    release(x.pad, PAD.RT);
    x.frame(3);
    expect(isHeld(x.seen.at(-1)!, 'fire')).toBe(true);
    x.game.pause('user');
    x.frame(2);
    x.game.resume();
    x.frame(3);
    expect(isHeld(x.seen.at(-1)!, 'fire')).toBe(false);
  });
});

// ── 介面導覽 ─────────────────────────────────────────────

class El {
  readonly dataset: Record<string, string | undefined> = {};
  id = '';
  disabled = false;
  isConnected = true;
  children: El[] = [];
  parentElement: El | null = null;
  readonly log: string[] = [];
  readonly attrs: Record<string, string> = {};
  readonly cls = new Set<string>();
  value = '';
  min = '0';
  max = '100';
  step = '1';
  type = '';
  onEvent: ((e: Event) => void) | null = null;
  constructor(readonly tagName: string, readonly rect: NavRect, cls = '') {
    for (const c of cls.split(' ').filter(Boolean)) this.cls.add(c);
  }
  get className() {
    return [...this.cls].join(' ');
  }
  readonly classList = {
    add: (c: string) => void this.cls.add(c),
    remove: (c: string) => void this.cls.delete(c),
    contains: (c: string) => this.cls.has(c),
  };
  getAttribute(k: string) {
    return this.attrs[k] ?? null;
  }
  getClientRects() {
    return [this.rect];
  }
  getBoundingClientRect() {
    return this.rect;
  }
  all(): El[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  contains(o: El): boolean {
    return o === this || this.all().includes(o);
  }
  querySelector() {
    return null;
  }
  querySelectorAll(sel: string): El[] {
    if (sel === '[role="tablist"]') return this.all().filter((c) => c.attrs.role === 'tablist');
    if (sel === '[role="tab"]') return this.all().filter((c) => c.attrs.role === 'tab');
    return this.all().filter((c) => ['BUTTON', 'INPUT', 'SELECT'].includes(c.tagName) || c.dataset.uid !== undefined);
  }
  closest() {
    return null;
  }
  focus() {}
  click() {
    this.log.push('click');
  }
  dispatchEvent(e: Event) {
    this.log.push(e.type);
    this.onEvent?.(e);
    return !e.defaultPrevented;
  }
  append(...c: El[]) {
    for (const x of c) {
      x.parentElement = this;
      this.children.push(x);
    }
    return this;
  }
}
const at = (x: number, y: number, w = 40, h = 20): NavRect => ({ left: x, top: y, right: x + w, bottom: y + h });

describe('介面導覽', () => {
  beforeEach(() => {
    // node 沒有 CustomEvent／MouseEvent 時補上最小實作。
    const g = globalThis as unknown as Record<string, unknown>;
    g.CustomEvent ??= class extends Event {};
    g.MouseEvent ??= class extends Event {};
  });

  it('方向鍵依位置選下一個：格子、錯開的列、沒有時停住', () => {
    const grid = [at(0, 0), at(50, 0), at(100, 0), at(0, 30), at(50, 30)];
    expect(pickNeighbour(grid[0]!, grid, 'right', 0)).toBe(1);
    expect(pickNeighbour(grid[1]!, grid, 'down', 1)).toBe(4);
    expect(pickNeighbour(grid[4]!, grid, 'up', 4)).toBe(1);
    expect(pickNeighbour(grid[2]!, grid, 'down', 2)).toBe(4);
    expect(pickNeighbour(grid[0]!, grid, 'left', 0)).toBe(-1);
    // 同一列高度不同的元素不算「下面」。
    expect(pickNeighbour(at(0, 0, 40, 40), [at(50, 12, 40, 40)], 'down')).toBe(-1);
    expect(nearestRect(at(48, 2), grid)).toBe(1);
  });

  it('按住方向會連續移動；搖桿轉成四個方向', () => {
    const r = new DirRepeater();
    let n = 0;
    for (let i = 0; i < 60; i++) n += r.step('down', 1 / 60);
    expect(n).toBeGreaterThan(5);
    expect(n).toBeLessThan(12);
    expect(r.step(null, 1 / 60)).toBe(0);
    expect(r.step('up', 1 / 60)).toBe(1);
    expect(stickDir(0.2, 0.2)).toBeNull();
    expect(stickDir(0.1, 0.9)).toBe('down');
    expect(stickDir(-0.9, 0.1)).toBe('left');
  });

  function nav(screen: El | null, layout = PAD_LAYOUTS[0]!) {
    const host = { screen: () => screen as unknown as HTMLElement | null, back: vi.fn(), compare: vi.fn(), sound: vi.fn(), active: () => true };
    const n = new PadNavigator({ layout }, host, (fn) => fn());
    const down = Array.from({ length: 16 }, () => false);
    const snap = { id: '', index: 0, standard: true, down, axes: [0, 0, 0, 0] as [number, number, number, number] };
    const tick = () => n.update(snap, 1 / 60);
    const press = (b: number) => {
      down[b] = true;
      tick();
      down[b] = false;
      tick();
    };
    return { n, host, press, tick, down };
  }

  it('沒有登記的面板也能操作：移動焦點、確定、返回、頁籤；停用的按鈕跳過', () => {
    const s = new El('SECTION', at(0, 0, 400, 400));
    const tabs = new El('DIV', at(0, 0, 200, 20));
    tabs.attrs.role = 'tablist';
    const [t1, t2] = [new El('BUTTON', at(0, 0)), new El('BUTTON', at(50, 0))];
    for (const t of [t1, t2]) t.attrs.role = 'tab';
    t1.attrs['aria-selected'] = 'true';
    tabs.append(t1, t2);
    const [a, b, c] = [new El('BUTTON', at(0, 40)), new El('BUTTON', at(0, 80)), new El('BUTTON', at(0, 120))];
    b.disabled = true;
    s.append(tabs, a, b, c);
    const x = nav(s);
    x.tick();
    expect(x.n.current).toBe(a);
    expect(a.cls.has('sw-pad-focus')).toBe(true);
    x.press(PAD.DOWN);
    expect(x.n.current).toBe(c);
    expect(a.cls.has('sw-pad-focus')).toBe(false);
    x.press(PAD.A);
    expect(c.log).toContain('click');
    x.press(PAD.RB);
    expect(t2.log).toContain('click');
    expect(x.n.current).toBe(t2);
    x.press(PAD.B);
    expect(x.host.back).toHaveBeenCalledTimes(1);
    // 比較鍵：按住與放開。
    x.press(PAD.LT);
    expect(x.host.compare.mock.calls).toEqual([[true], [false]]);
  });

  it('格子：移到就選取，再按確定送出 dblclick；重繪後找回同一格', () => {
    const s = new El('SECTION', at(0, 0, 400, 400));
    const tile = (uid: string, x: number) => {
      const e = new El('DIV', at(x, 0));
      e.dataset.uid = uid;
      e.onEvent = null;
      e.click = () => {
        e.log.push('click');
        e.cls.add('is-selected');
      };
      return e;
    };
    const [a, b] = [tile('a', 0), tile('b', 50)];
    s.append(a, b);
    const x = nav(s);
    x.tick();
    x.press(PAD.RIGHT);
    expect(b.log.filter((e) => e === 'click')).toHaveLength(1);
    x.press(PAD.A);
    expect(b.log).toContain('dblclick');
    x.press(PAD.X);
    expect(b.log).toContain('contextmenu');
    s.children = [];
    b.isConnected = false;
    const [c, d] = [tile('b', 0), tile('c', 50)];
    s.append(c, d);
    x.tick();
    expect(x.n.current).toBe(c);
    expect(focusKey(c as unknown as HTMLElement)).toBe('uid:b');
  });

  it('滑桿左右改變數值並夾在範圍內；畫面關閉時清除焦點', () => {
    const s = new El('SECTION', at(0, 0, 400, 400));
    const r = new El('INPUT', at(0, 0));
    r.type = 'range';
    r.value = '98';
    s.append(r);
    let open: El | null = s;
    const x = nav(s);
    x.host.screen = () => open as unknown as HTMLElement | null;
    x.press(PAD.RIGHT);
    expect(r.value).toBe('100');
    expect(r.log).toContain('input');
    x.press(PAD.LEFT);
    expect(r.value).toBe('95');
    open = null;
    x.tick();
    expect(x.n.current).toBeNull();
  });

  it('設定按鍵：放開後回報，兩顆一起按是組合鍵，逾時取消', () => {
    const s = new El('SECTION', at(0, 0, 400, 400)).append(new El('BUTTON', at(0, 0)));
    const x = nav(s);
    x.tick();
    const done = vi.fn();
    x.n.capture(done);
    x.press(PAD.Y);
    expect(done).toHaveBeenLastCalledWith({ button: PAD.Y });
    x.n.capture(done);
    x.down[PAD.LB] = true;
    x.tick();
    x.press(PAD.A);
    x.down[PAD.LB] = false;
    x.tick();
    expect(done).toHaveBeenLastCalledWith({ button: PAD.A, mod: PAD.LB });
    x.n.capture(done);
    for (let i = 0; i < 60 * PAD_NAV_CONFIG.captureTime + 5; i++) x.tick();
    expect(done).toHaveBeenLastCalledWith(null);
    expect(x.host.back).not.toHaveBeenCalled();
  });
});

describe('設定', () => {
  it('舊設定讀進來補預設值、原有的值不變；不合法的值被修正', () => {
    const ls = new MemStorage();
    ls.setItem('shardwake:settings:v1', JSON.stringify({ version: 1, values: { sensitivity: 1.5, crouchMode: 'toggle', padCurve: 99, colorBlindMode: 'purple', reduceFlashes: 'yes', fontScale: 'big' } }));
    const s = new SettingsStore(storageOf(ls)).value;
    const d = defaultSettings();
    expect(s.sensitivity).toBe(1.5);
    expect(s.crouchMode).toBe('toggle');
    expect(s.padCurve).toBeLessThanOrEqual(ACCESSIBILITY_SCHEMA.padCurve.max);
    expect(s.colorBlindMode).toBe('off');
    expect(s.reduceFlashes).toBe(false);
    expect(s.fontScale).toBe(1);
    for (const k of ACCESSIBILITY_KEYS) if (k !== 'padCurve') expect(s[k], k).toBe(d[k]);
  });

  it('每個欄位都有名稱與說明；舒適預設只含合法的設定', () => {
    for (const k of ACCESSIBILITY_KEYS) {
      expect(ZH_TW, k).toHaveProperty([`setting.${k}`]);
      expect(ZH_TW, k).toHaveProperty([`settingHint.${k}`]);
    }
    const store = new SettingsStore(storageOf());
    store.update({ ...COMFORT_PRESET });
    for (const [k, v] of Object.entries(COMFORT_PRESET)) {
      expect(SETTINGS_SCHEMA).toHaveProperty(k);
      expect(store.value[k as keyof Settings], k).toBe(v);
    }
  });

  it('右側鍵盤配置：按鍵合法、不重複、可以恢復預設', () => {
    const codes = Object.values(RIGHT_HAND_KEYS);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(isValidCode(c), c).toBe(true);
    const b = new Bindings();
    applyKeyboardPreset(b, RIGHT_HAND_KEYS);
    for (const [a, c] of Object.entries(RIGHT_HAND_KEYS)) expect(b.get(a as never), a).toEqual([c]);
    expect(b.get('fire')).toEqual(DEFAULT_BINDINGS.fire);
    b.reset();
    expect(b.get('moveForward')).toEqual(DEFAULT_BINDINGS.moveForward);
  });
});

describe('色盲模式與減少閃光', () => {
  const kinds = Object.keys(CVD_PALETTES) as CvdKind[];
  it('模擬：灰階不變；預設的稀有與史詩在綠色弱下幾乎分不出來', () => {
    for (const k of kinds) {
      const [r, g, b] = simulateCvd('#808080', k);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.01);
    }
    expect(minDeltaE(RARITY_IDS.map((id) => RARITIES[id].color), 'deutan')).toBeLessThan(5);
    expect(deltaE('#ffffff', '#000000')).toBeCloseTo(100, 0);
  });

  it.each(kinds)('%s：稀有度、狀態與命中色兩兩可分（ΔE ≥ 14），一般色覺也可分', (k) => {
    const p = CVD_PALETTES[k];
    for (const sim of [k, null]) {
      expect(minDeltaE(Object.values(p.rarity), sim), '稀有度').toBeGreaterThanOrEqual(14);
      expect(minDeltaE(Object.values(p.state), sim), '狀態').toBeGreaterThanOrEqual(14);
      expect(minDeltaE(Object.values(p.hit), sim), '命中').toBeGreaterThanOrEqual(14);
    }
  });

  it('HUD 文字在白色背景前的對比 ≥ 4.5；預設等於原本的配色，調低底板會變淡', () => {
    for (const k of kinds) {
      const p = hudPalette(k, 1);
      for (const [name, c] of Object.entries(hudTextColors(p))) expect(contrastOnWhite(c, p.panel.rgb, p.panel.alphaTo), `${k} ${name}`).toBeGreaterThanOrEqual(4.5);
      expect(contrastOnWhite(CVD_PALETTES[k].state.shield, p.panel.rgb, p.panel.alphaTo), `${k} shield`).toBeGreaterThanOrEqual(4.5);
    }
    expect(hudPalette('off', 1)).toEqual(HUD_PALETTE);
    expect(hudPalette('off', 0.5).panel.alphaTo).toBeCloseTo(HUD_PALETTE.panel.alphaTo / 2, 9);
    expect(hudPalette('off', 1.3).panel.alphaFrom).toBe(1);
  });

  it('改寫設定資料後可以完全還原；預設不改寫任何東西', () => {
    const snap = () => JSON.stringify([RARITIES, FEEDBACK_CONFIG, WEAPON_FX_STYLES, LOOT_BEAM_CONFIG]);
    const before = snap();
    expect(colorOverrides('off')).toEqual([]);
    expect(LOOT_BEAM_CONFIG.shapes).toBe(0);
    const c = new ConfigOverrides();
    const f = new ConfigOverrides();
    c.apply(colorOverrides('deutan'));
    f.apply(flashOverrides());
    expect(RARITIES.rare.color).toBe(CVD_PALETTES.deutan.rarity.rare);
    expect(FEEDBACK_CONFIG.screen.healthHitFlash).toBe(0);
    c.apply(colorOverrides('tritan'));
    c.restore();
    f.restore();
    expect(snap()).toBe(before);
  });
});

describe('字體大小', () => {
  it('只改隨介面縮放的字級，不重複套用', () => {
    expect(scaleFontSize('calc(12px * var(--u))')).toBe('calc(calc(12px * var(--u)) * var(--sw-font-scale, 1))');
    expect(scaleFontSize(scaleFontSize('calc(12px * var(--s))')!)).toBeNull();
    expect(scaleFontSize('14px')).toBeNull();
    expect(scaleFontSize('')).toBeNull();
    expect(fontShorthandSize('calc(14px * var(--u)) / 1.5 var(--sw-font-ui)')).toBe('calc(14px * var(--u))');
    expect(fontShorthandSize('inherit')).toBeNull();
  });
});

// 手把的設定資料（M5-07）：手感數值（調參面板「手把」）、按鍵名稱、配置（動作 → 手把按鍵）與預設配置。
//
// 32 個動作位元已用滿，手把不加新動作，只對應到既有動作；按鍵不夠的部分用「點按／長按」與「組合鍵」：
//   { button }                      按下就生效、放開結束（可按住的動作一律用這種）
//   { button, gesture: 'tap' }      短按：放開時觸發一次（按超過 holdTime 就不算，除非這顆按鍵沒有長按的動作）
//   { button, gesture: 'hold' }     按住超過 holdTime 後生效，放開結束
//   { button, mod }                 先按住 mod 再按 button（組合鍵優先於 button 單獨的動作，mod 的點按／長按這次不觸發）
// 按鍵編號為 Gamepad API 的 standard mapping（0 A／✕、1 B／○、2 X／□、3 Y／△、4 LB、5 RB、6 LT、7 RT、8 選單左、9 選單右、
// 10 L3、11 R3、12–15 十字鍵上下左右）。
import type { ConfigSchema } from '@/debug/DebugPanel';
import { ACTIONS, type Action } from '@/input/Actions';

export interface GamepadConfig {
  /** 滿推時的轉動速度（度/s；× 靈敏度設定 × 開鏡靈敏度）。 */
  yawSpeed: number;
  pitchSpeed: number;
  /** 滿推加速：推到 boostFrom 以上持續 boostTime 秒後，水平速度再加 boostYaw 度/s（快速轉身；開鏡時不加）。 */
  boostFrom: number;
  boostTime: number;
  boostYaw: number;
  /** 外圈死區：超過 1 − outerDeadzone 視為滿推（舊搖桿推不到 1）。 */
  outerDeadzone: number;
  /** 單手配置的單軸死區：直走時不會一直轉彎。 */
  oneHandAxial: number;
  /** 扳機視為按下／放開的門檻（遲滯，避免在門檻附近抖動）。 */
  triggerPress: number;
  triggerRelease: number;
  /** 點按與長按的分界（s）。 */
  holdTime: number;
  /** 切換成手把的門檻：搖桿推過這個幅度（按鍵一律算）。 */
  switchStick: number;
  /** 切回鍵鼠的門檻：滑鼠在 switchMouseTime 秒內累計移動的像素。 */
  switchMouse: number;
  switchMouseTime: number;
  /** 單一畫面最多轉動多久（s；分頁卡住後不會一次轉一大圈）。 */
  maxFrameTime: number;
}

export const GAMEPAD_CONFIG: GamepadConfig = {
  yawSpeed: 210,
  pitchSpeed: 140,
  boostFrom: 0.92,
  boostTime: 0.35,
  boostYaw: 130,
  outerDeadzone: 0.04,
  oneHandAxial: 0.22,
  triggerPress: 0.35,
  triggerRelease: 0.22,
  holdTime: 0.28,
  switchStick: 0.35,
  switchMouse: 24,
  switchMouseTime: 0.25,
  maxFrameTime: 0.1,
};

export const GAMEPAD_PANEL: ConfigSchema<GamepadConfig> = {
  yawSpeed: { label: '水平速度 °/s', min: 30, max: 720, step: 5 },
  pitchSpeed: { label: '垂直速度 °/s', min: 30, max: 720, step: 5 },
  boostFrom: { label: '滿推加速門檻', min: 0.5, max: 1, step: 0.01 },
  boostTime: { label: '滿推加速時間 s', min: 0.01, max: 2, step: 0.01 },
  boostYaw: { label: '滿推加速 °/s', min: 0, max: 720, step: 5 },
  outerDeadzone: { label: '外圈死區', min: 0, max: 0.3, step: 0.01 },
  oneHandAxial: { label: '單手單軸死區', min: 0, max: 0.6, step: 0.01 },
  triggerPress: { label: '扳機按下門檻', min: 0.05, max: 0.95, step: 0.01 },
  triggerRelease: { label: '扳機放開門檻', min: 0.01, max: 0.9, step: 0.01 },
  holdTime: { label: '長按時間 s', min: 0.1, max: 1, step: 0.01 },
};

/** 震動：強（低頻）與弱（高頻）馬達 0–1、時間（s）。 */
export interface RumbleEffect {
  strong: number;
  weak: number;
  duration: number;
}

export const RUMBLE_CONFIG = {
  fire: { strong: 0.12, weak: 0.35, duration: 0.05 },
  damaged: { strong: 0.5, weak: 0.3, duration: 0.14 },
  shieldBreak: { strong: 0.85, weak: 0.6, duration: 0.3 },
  died: { strong: 1, weak: 0.8, duration: 0.5 },
  explosion: { strong: 0.7, weak: 0.4, duration: 0.25 },
  land: { strong: 0.35, weak: 0.1, duration: 0.09 },
  dash: { strong: 0.25, weak: 0.25, duration: 0.07 },
  grapple: { strong: 0.2, weak: 0.4, duration: 0.08 },
  overdrive: { strong: 0.7, weak: 0.7, duration: 0.3 },
  test: { strong: 0.8, weak: 0.8, duration: 0.25 },
} satisfies Record<string, RumbleEffect>;

export type RumbleId = keyof typeof RUMBLE_CONFIG;

/** 爆炸在這個距離（m）外不震動；落地速度（m/s）低於門檻不震動。 */
export const RUMBLE_LIMITS = { explosionRange: 14, landSpeed: 9 };

// ── 按鍵 ─────────────────────────────────────────────────

export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;
export const PAD_BUTTON_COUNT = 16;

export type PadGlyphs = 'xbox' | 'playstation';

const NAMES: Readonly<Record<PadGlyphs, readonly string[]>> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', '十字上', '十字下', '十字左', '十字右'],
  playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', '十字上', '十字下', '十字左', '十字右'],
};

export function padButtonName(button: number, glyphs: PadGlyphs = 'xbox'): string {
  return NAMES[glyphs][button] ?? `按鍵 ${button}`;
}

/** 依手把的 id 猜按鍵圖示（DualShock／DualSense／Sony 的廠商代碼 054c）。 */
export function glyphsForPadId(id: string): PadGlyphs {
  return /054c|dualshock|dualsense|playstation|^wireless controller/i.test(id) ? 'playstation' : 'xbox';
}

// ── 配置 ─────────────────────────────────────────────────

export type PadGesture = 'press' | 'tap' | 'hold';

export interface PadBinding {
  button: number;
  mod?: number;
  gesture?: PadGesture;
}

/** 手把可以綁定的動作：移動是搖桿，開發用的動作不提供。 */
export const PAD_ACTIONS: readonly Action[] = ACTIONS.filter(
  (a) => !a.startsWith('move') && a !== 'debugPanel' && a !== 'recordToggle' && a !== 'replayToggle',
);

/** 在按下途中持續有意義的動作：只能用按下或長按（點按沒有「按住」的時間）。 */
export const PAD_CONTINUOUS: ReadonlySet<Action> = new Set<Action>(['jump', 'crouch', 'sprint', 'grapple', 'fire', 'ads', 'compare', 'grenade', 'interact']);

/**
 * 搖桿的用法：
 *   normal       左搖桿移動、右搖桿視角
 *   swapped      左右對調
 *   leftOnly／rightOnly  單手：只用一支搖桿——平時前後推是移動、左右推是轉身；按住瞄準鍵（aimHold）時整支搖桿控制視角。
 */
export type PadSticks = 'normal' | 'swapped' | 'leftOnly' | 'rightOnly';

/** 介面操作的按鍵（隨配置改變，單手配置只用一側的按鍵）。 */
export interface PadUiButtons {
  confirm: readonly number[];
  back: readonly number[];
  /** 次要動作（右鍵選單；背包為標記垃圾）。 */
  secondary: readonly number[];
  prevTab: readonly number[];
  nextTab: readonly number[];
  /** 按住顯示詳細數值。 */
  compare: readonly number[];
}

export interface PadLayout {
  id: string;
  sticks: PadSticks;
  /** 單手配置的瞄準鍵：按住時搖桿改成控制視角。 */
  aimHold: number | null;
  bindings: Partial<Record<Action, PadBinding>>;
  ui: PadUiButtons;
}

const UI_DEFAULT: PadUiButtons = {
  confirm: [PAD.A],
  back: [PAD.B, PAD.START, PAD.BACK],
  secondary: [PAD.X],
  prevTab: [PAD.LB],
  nextTab: [PAD.RB],
  compare: [PAD.LT, PAD.Y],
};

const STANDARD: PadLayout['bindings'] = {
  jump: { button: PAD.A },
  crouch: { button: PAD.B },
  reload: { button: PAD.X, gesture: 'tap' },
  interact: { button: PAD.X, gesture: 'hold' },
  weaponNext: { button: PAD.Y, gesture: 'tap' },
  weaponLast: { button: PAD.Y, gesture: 'hold' },
  dash: { button: PAD.LB },
  grapple: { button: PAD.RB },
  ads: { button: PAD.LT },
  fire: { button: PAD.RT },
  grenade: { button: PAD.L3 },
  melee: { button: PAD.R3 },
  overdrive: { button: PAD.UP },
  skills: { button: PAD.DOWN },
  compare: { button: PAD.LEFT },
  weaponPrev: { button: PAD.RIGHT, gesture: 'tap' },
  restartCourse: { button: PAD.RIGHT, gesture: 'hold' },
  inventory: { button: PAD.BACK, gesture: 'tap' },
  pause: { button: PAD.START },
  weapon1: { button: PAD.A, mod: PAD.BACK },
  weapon2: { button: PAD.B, mod: PAD.BACK },
  weapon3: { button: PAD.X, mod: PAD.BACK },
  weapon4: { button: PAD.Y, mod: PAD.BACK },
  weapon5: { button: PAD.RB, mod: PAD.BACK },
};

/** 預設配置：標準、搖桿對調、左手單手、右手單手。 */
export const PAD_LAYOUTS: readonly PadLayout[] = [
  { id: 'standard', sticks: 'normal', aimHold: null, bindings: STANDARD, ui: UI_DEFAULT },
  { id: 'southpaw', sticks: 'swapped', aimHold: null, bindings: { ...STANDARD, ads: { button: PAD.RT }, fire: { button: PAD.LT }, dash: { button: PAD.RB }, grapple: { button: PAD.LB }, grenade: { button: PAD.R3 }, melee: { button: PAD.L3 }, weapon5: { button: PAD.LB, mod: PAD.BACK } }, ui: UI_DEFAULT },
  {
    id: 'leftHand',
    sticks: 'leftOnly',
    aimHold: PAD.LB,
    bindings: {
      fire: { button: PAD.LT },
      ads: { button: PAD.LB },
      dash: { button: PAD.L3 },
      jump: { button: PAD.UP },
      crouch: { button: PAD.DOWN },
      reload: { button: PAD.LEFT, gesture: 'tap' },
      interact: { button: PAD.LEFT, gesture: 'hold' },
      weaponNext: { button: PAD.RIGHT, gesture: 'tap' },
      grenade: { button: PAD.RIGHT, gesture: 'hold' },
      inventory: { button: PAD.BACK, gesture: 'tap' },
      pause: { button: PAD.BACK, gesture: 'hold' },
      grapple: { button: PAD.UP, mod: PAD.LB },
      skills: { button: PAD.DOWN, mod: PAD.LB },
      melee: { button: PAD.LEFT, mod: PAD.LB },
      overdrive: { button: PAD.RIGHT, mod: PAD.LB },
      weaponLast: { button: PAD.L3, mod: PAD.LB },
    },
    ui: { confirm: [PAD.LT], back: [PAD.BACK], secondary: [PAD.L3], prevTab: [], nextTab: [PAD.LB], compare: [] },
  },
  {
    id: 'rightHand',
    sticks: 'rightOnly',
    aimHold: PAD.RB,
    bindings: {
      fire: { button: PAD.RT },
      ads: { button: PAD.RB },
      dash: { button: PAD.R3 },
      jump: { button: PAD.A },
      crouch: { button: PAD.B },
      reload: { button: PAD.X, gesture: 'tap' },
      interact: { button: PAD.X, gesture: 'hold' },
      weaponNext: { button: PAD.Y, gesture: 'tap' },
      grenade: { button: PAD.Y, gesture: 'hold' },
      inventory: { button: PAD.START, gesture: 'tap' },
      pause: { button: PAD.START, gesture: 'hold' },
      grapple: { button: PAD.A, mod: PAD.RB },
      skills: { button: PAD.B, mod: PAD.RB },
      melee: { button: PAD.X, mod: PAD.RB },
      overdrive: { button: PAD.Y, mod: PAD.RB },
      weaponLast: { button: PAD.R3, mod: PAD.RB },
    },
    ui: { confirm: [PAD.A], back: [PAD.B, PAD.START], secondary: [PAD.X], prevTab: [], nextTab: [PAD.RB], compare: [PAD.Y] },
  },
];

export function padLayout(id: string): PadLayout {
  return PAD_LAYOUTS.find((l) => l.id === id) ?? PAD_LAYOUTS[0]!;
}

// 手把與無障礙的設定欄位（M5-07）：獨立一個檔案，由 core/Settings.ts 併進 Settings 與 SETTINGS_SCHEMA。
// 全部是可省略的欄位（舊設定讀進來自動補預設值），預設值等於 M5-07 之前的行為與畫面。
// 顯示頁籤在 ui/a11y/（「手把」「無障礙」兩個額外頁籤），不在 SETTINGS_PAGES。
import type { SettingSpec } from '@/core/Settings';

type HoldToggle = 'hold' | 'toggle';

/** 色盲模式：關、紅綠（綠色弱 deutan／紅色弱 protan）、藍黃（tritan）。 */
export type ColorBlindMode = 'off' | 'deutan' | 'protan' | 'tritan';
/** 手把按鍵提示的樣式。 */
export type PadGlyphSetting = 'auto' | 'xbox' | 'playstation';

export interface AccessibilitySettings {
  // ── 手把 ──
  /** 手把水平／垂直靈敏度倍率（× GAMEPAD_CONFIG 的每秒角度）。 */
  padSensitivityX: number;
  padSensitivityY: number;
  /** 反應曲線指數：1 = 線性，越大小幅推動越細。 */
  padCurve: number;
  /** 左／右搖桿死區（0–0.5）。 */
  padDeadzoneLeft: number;
  padDeadzoneRight: number;
  padInvertY: boolean;
  /** 震動強度 0–1（0 = 關）。 */
  padRumble: number;
  padGlyphs: PadGlyphSetting;
  /** 瞄準輔助（只在使用手把時作用）與強度 0–1。 */
  aimAssist: boolean;
  aimAssistStrength: number;

  // ── 按住／切換（蹲、開鏡、抓鉤是 M1-03 的欄位）──
  fireMode: HoldToggle;
  jumpMode: HoldToggle;
  sprintMode: HoldToggle;
  forwardMode: HoldToggle;
  grenadeMode: HoldToggle;
  interactMode: HoldToggle;
  compareMode: HoldToggle;

  // ── 畫面 ──
  colorBlindMode: ColorBlindMode;
  /** 地面光圈內顯示稀有度形狀（色盲模式開啟時一律顯示）。 */
  lootShapes: boolean;
  /** 字體大小、HUD 縮放倍率。 */
  fontScale: number;
  hudScale: number;
  /** HUD 底板不透明度倍率（1 = M2-00 的底板；加大提高對比）。 */
  hudPlateOpacity: number;
  /** 減少閃光：受擊、槍口、爆炸、預警閃爍。 */
  reduceFlashes: boolean;
  /** 減少介面動態效果（脈動、轉場）。 */
  reduceMotion: boolean;
}

const HOLD = { type: 'enum', default: 'hold', options: ['hold', 'toggle'], optionLabels: ['按住', '切換'] } as const;

export const ACCESSIBILITY_SCHEMA = {
  padSensitivityX: { type: 'number', default: 1, min: 0.1, max: 4, step: 0.05, label: '手把水平靈敏度' },
  padSensitivityY: { type: 'number', default: 1, min: 0.1, max: 4, step: 0.05, label: '手把垂直靈敏度' },
  padCurve: { type: 'number', default: 1.8, min: 1, max: 3, step: 0.1, label: '反應曲線' },
  padDeadzoneLeft: { type: 'number', default: 0.12, min: 0, max: 0.5, step: 0.01, label: '左搖桿死區' },
  padDeadzoneRight: { type: 'number', default: 0.1, min: 0, max: 0.5, step: 0.01, label: '右搖桿死區' },
  padInvertY: { type: 'boolean', default: false, label: '手把 Y 軸反轉' },
  padRumble: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.05, label: '震動強度' },
  padGlyphs: { type: 'enum', default: 'auto', options: ['auto', 'xbox', 'playstation'], optionLabels: ['自動', 'Xbox', 'PlayStation'], label: '按鍵圖示' },
  aimAssist: { type: 'boolean', default: true, label: '瞄準輔助' },
  aimAssistStrength: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.05, label: '瞄準輔助強度' },
  fireMode: { ...HOLD, label: '射擊' },
  jumpMode: { ...HOLD, label: '噴射（跳躍）' },
  sprintMode: { ...HOLD, label: '手動衝刺' },
  forwardMode: { ...HOLD, label: '前進' },
  grenadeMode: { ...HOLD, label: '手雷瞄準' },
  interactMode: { ...HOLD, label: '長按互動' },
  compareMode: { ...HOLD, label: '詳細數值' },
  colorBlindMode: {
    type: 'enum',
    default: 'off',
    options: ['off', 'deutan', 'protan', 'tritan'],
    optionLabels: ['關', '紅綠（綠色弱）', '紅綠（紅色弱）', '藍黃'],
    label: '色盲模式',
  },
  lootShapes: { type: 'boolean', default: false, label: '地面光圈形狀標記' },
  fontScale: { type: 'number', default: 1, min: 0.85, max: 1.5, step: 0.05, label: '字體大小' },
  hudScale: { type: 'number', default: 1, min: 0.7, max: 1.5, step: 0.05, label: 'HUD 縮放' },
  hudPlateOpacity: { type: 'number', default: 1, min: 0.5, max: 1.3, step: 0.05, label: 'HUD 底板不透明度' },
  reduceFlashes: { type: 'boolean', default: false, label: '減少閃光' },
  reduceMotion: { type: 'boolean', default: false, label: '減少介面動態' },
} as const satisfies Record<keyof AccessibilitySettings, SettingSpec>;

export type AccessibilityKey = keyof AccessibilitySettings;
export const ACCESSIBILITY_KEYS = Object.keys(ACCESSIBILITY_SCHEMA) as AccessibilityKey[];

/** 按住動作 → 設定欄位（InputSystem 每畫面同步；未列出的動作沒有按住語意）。 */
export const HOLD_MODE_KEYS = {
  crouch: 'crouchMode',
  ads: 'adsMode',
  grapple: 'grappleMode',
  fire: 'fireMode',
  jump: 'jumpMode',
  sprint: 'sprintMode',
  moveForward: 'forwardMode',
  grenade: 'grenadeMode',
  interact: 'interactMode',
  compare: 'compareMode',
} as const;

/** 「舒適」預設：套用這些欄位（其他設定不動）。 */
export const COMFORT_PRESET = {
  screenShake: 0.2,
  cameraTilt: 0,
  headBob: false,
  dynamicFov: false,
  landingDip: false,
  speedLines: false,
  chromaticAberration: false,
  reduceFlashes: true,
  reduceMotion: true,
} as const;

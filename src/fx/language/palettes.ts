// 色盲模式的戰鬥角色替換色（M7-01）：由 AccessibilityVisuals 的 colorOverrides 一起套用與還原。
// 每一組在自己的模擬下兩兩色差 ≥ 11.8（OKLab × 100；預設色在色盲模擬下最低只有 1），盡量貼近原本的色相與明度。
// 形狀母題與邊框不變：替換色只是輔助，分辨仍以形狀為主。
import type { ColorRole } from '@/fx/language/VisualLanguage';
import type { CvdKind } from '@/ui/a11y/colorBlind';

export const CVD_ROLE_COLORS: Readonly<Record<CvdKind, Readonly<Record<ColorRole, string>>>> = {
  protan: {
    threat: '#fd030c',
    weak: '#fbbd2b',
    aegis: '#fdf6cf',
    interact: '#63d4a5',
    thermal: '#ff7a1f',
    arc: '#a076fb',
    corrosive: '#97f94d',
    cryo: '#b4dcfe',
    kinetic: '#aba29e',
    shield: '#475dc9',
    armor: '#907968',
  },
  deutan: {
    threat: '#f10e31',
    weak: '#ebc587',
    aegis: '#fff4d0',
    interact: '#12cff5',
    thermal: '#fe7e1e',
    arc: '#aa7af9',
    corrosive: '#c7ff18',
    cryo: '#a3e9fe',
    kinetic: '#b1ab9b',
    shield: '#136ef2',
    armor: '#7c6a57',
  },
  tritan: {
    threat: '#fe2130',
    weak: '#fdbf4a',
    aegis: '#fef4d1',
    interact: '#42cea5',
    thermal: '#fb8834',
    arc: '#7848ee',
    corrosive: '#74fe70',
    cryo: '#c5cdeb',
    kinetic: '#afa7a2',
    shield: '#3a7ffe',
    armor: '#8e7340',
  },
};

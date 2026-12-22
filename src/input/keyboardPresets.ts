// 鍵盤的單手配置（M5-07）：右手操作鍵盤右側、左手操作滑鼠（左撇子或只方便用鍵盤右半邊時）。
// 只列要改的動作，其他維持玩家目前的綁定；套用後仍可在「按鍵配置」逐項修改或恢復預設。
import { ACTIONS, type Action } from '@/input/Actions';
import type { Bindings, InputCode } from '@/input/Bindings';

export type KeyboardPreset = Partial<Record<Action, InputCode>>;

export const RIGHT_HAND_KEYS: KeyboardPreset = {
  moveForward: 'KeyI',
  moveBack: 'KeyK',
  moveLeft: 'KeyJ',
  moveRight: 'KeyL',
  jump: 'Space',
  crouch: 'KeyN',
  dash: 'Semicolon',
  grapple: 'KeyO',
  reload: 'KeyU',
  interact: 'KeyP',
  melee: 'KeyH',
  grenade: 'KeyY',
  overdrive: 'BracketRight',
  weapon1: 'Digit6',
  weapon2: 'Digit7',
  weapon3: 'Digit8',
  weapon4: 'Digit9',
  weapon5: 'Digit0',
  weaponLast: 'KeyM',
  inventory: 'Backspace',
  skills: 'Comma',
  compare: 'Slash',
  restartCourse: 'Backslash',
};

export function applyKeyboardPreset(bindings: Bindings, preset: KeyboardPreset): void {
  for (const a of ACTIONS) {
    const code = preset[a];
    if (!code) continue;
    if (bindings.get(a).length > 1) bindings.unbind(a, 1);
    bindings.bind(a, 0, code, { replace: true });
  }
}

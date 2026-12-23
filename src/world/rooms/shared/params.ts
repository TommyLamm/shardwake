// 共用房型（M6-04）的設定資料：類型、尺寸、遭遇戰預算與飛行敵人高度。四個生態區共用。
import type { Vec3Tuple } from '@/world/LevelData';
import type { RoomKind } from '@/world/rooms/RoomFormat';

export interface SharedRoomSpec {
  kind: RoomKind;
  size: Vec3Tuple;
  encounterBudget: number;
  flyHeight: [number, number];
}

export const SHARED_ROOM_SPECS = {
  hangar: { kind: 'entry', size: [40, 24, 36], encounterBudget: 0, flyHeight: [5, 9] },
  overlook: { kind: 'entry', size: [36, 30, 32], encounterBudget: 0, flyHeight: [5, 9] },
  colonnade: { kind: 'corridor', size: [20, 24, 44], encounterBudget: 7, flyHeight: [5, 8] },
  cross: { kind: 'corridor', size: [32, 24, 32], encounterBudget: 9, flyHeight: [8, 11] },
  descent: { kind: 'corridor', size: [20, 30, 52], encounterBudget: 8, flyHeight: [5, 9] },
  mound: { kind: 'smallCombat', size: [36, 24, 36], encounterBudget: 15, flyHeight: [5, 9] },
  split: { kind: 'smallCombat', size: [32, 24, 36], encounterBudget: 15, flyHeight: [5, 9] },
  stacks: { kind: 'smallCombat', size: [36, 24, 32], encounterBudget: 16, flyHeight: [6, 9] },
  theatre: { kind: 'smallCombat', size: [36, 24, 36], encounterBudget: 16, flyHeight: [5, 9] },
  spire: { kind: 'largeCombat', size: [56, 30, 56], encounterBudget: 38, flyHeight: [7, 11] },
  steps: { kind: 'largeCombat', size: [48, 30, 64], encounterBudget: 36, flyHeight: [6, 10] },
  islands: { kind: 'largeCombat', size: [64, 30, 44], encounterBudget: 36, flyHeight: [7, 11] },
  coil: { kind: 'shaft', size: [28, 36, 28], encounterBudget: 9, flyHeight: [4, 8] },
  crypt: { kind: 'loot', size: [28, 24, 24], encounterBudget: 6, flyHeight: [4, 7] },
  hall: { kind: 'antechamber', size: [32, 30, 48], encounterBudget: 0, flyHeight: [6, 10] },
} satisfies Record<string, SharedRoomSpec>;

export type SharedRoomKey = keyof typeof SHARED_ROOM_SPECS;
export const SHARED_ROOM_KEYS = Object.keys(SHARED_ROOM_SPECS) as SharedRoomKey[];

/** 各生態區的模組 id 前綴。 */
export const SHARED_PREFIX: Readonly<Record<string, string>> = { skyCity: 'city', coolantCore: 'cool', forgeWorks: 'forge', domeGarden: 'dome' };

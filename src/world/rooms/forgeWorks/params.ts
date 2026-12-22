// 熔爐工區模組的設定資料（M5-04b）：尺寸（手工配置，固定）、遭遇戰預算與飛行敵人高度。
// 預算是 M3-03 的威脅值；各類型的份量與前兩區相近（任務長度與獎勵的平衡沿用同一套）。調參面板「熔爐工區/模組設定」可調。
import type { SkyCityRoomParams } from '@/world/rooms/skyCity/params';

export type ForgeRoomParams = SkyCityRoomParams;

export const FORGE_PARAMS = {
  'forge-entry': { name: '工區閘口', size: [32, 24, 40], encounterBudget: 0, flyHeight: [5, 9] },
  'forge-conveyor': { name: '進料廊道', size: [16, 24, 44], encounterBudget: 6, flyHeight: [5, 8] },
  'forge-bend': { name: '鍋爐轉角', size: [28, 24, 28], encounterBudget: 8, flyHeight: [5, 9] },
  'forge-chute': { name: '出渣坡道', size: [20, 30, 44], encounterBudget: 8, flyHeight: [5, 9] },
  'forge-stamping': { name: '鍛壓間', size: [32, 24, 32], encounterBudget: 14, flyHeight: [5, 9] },
  'forge-molds': { name: '鑄模工間', size: [28, 24, 36], encounterBudget: 16, flyHeight: [5, 9] },
  'forge-gantry': { name: '吊車橋廊', size: [36, 24, 28], encounterBudget: 16, flyHeight: [5, 9] },
  'forge-crucible': { name: '坩堝大廳', size: [56, 30, 56], encounterBudget: 36, flyHeight: [6, 11] },
  'forge-casting': { name: '澆鑄長廊', size: [44, 30, 64], encounterBudget: 34, flyHeight: [6, 11] },
  'forge-mill': { name: '軋鋼廠', size: [52, 30, 48], encounterBudget: 40, flyHeight: [6, 10] },
  'forge-stack': { name: '爐塔螺旋井', size: [24, 36, 24], encounterBudget: 10, flyHeight: [4, 8] },
  'forge-hoist': { name: '上料升降井', size: [20, 36, 28], encounterBudget: 8, flyHeight: [4, 8] },
  'forge-vault': { name: '特種合金庫', size: [24, 24, 28], encounterBudget: 6, flyHeight: [4, 7] },
  'forge-antechamber': { name: '鑄核前廳', size: [36, 30, 40], encounterBudget: 0, flyHeight: [6, 10] },
} satisfies Record<string, ForgeRoomParams>;

export type ForgeRoomId = keyof typeof FORGE_PARAMS;
export const FORGE_ROOM_IDS = Object.keys(FORGE_PARAMS) as ForgeRoomId[];

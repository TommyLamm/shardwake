// 穹頂花園模組的設定資料（M5-04c）：尺寸（手工配置，固定）、遭遇戰預算與飛行敵人高度。
// 預算是 M3-03 的威脅值；各類型的份量與前兩區相近（任務長度與獎勵的平衡沿用同一套）。調參面板「穹頂花園/模組設定」可調。
import type { SkyCityRoomParams } from '@/world/rooms/skyCity/params';

export type GardenRoomParams = SkyCityRoomParams;

export const GARDEN_PARAMS = {
  'dome-entry': { name: '迎賓溫室', size: [32, 24, 40], encounterBudget: 0, flyHeight: [5, 9] },
  'dome-arcade': { name: '藤蔓拱廊', size: [16, 24, 44], encounterBudget: 6, flyHeight: [5, 8] },
  'dome-bend': { name: '苗圃轉角', size: [28, 24, 28], encounterBudget: 8, flyHeight: [5, 9] },
  'dome-cascade': { name: '階梯水瀑', size: [20, 30, 44], encounterBudget: 8, flyHeight: [5, 9] },
  'dome-court': { name: '授粉中庭', size: [32, 24, 32], encounterBudget: 14, flyHeight: [5, 9] },
  'dome-nursery': { name: '育苗棚架', size: [28, 24, 36], encounterBudget: 16, flyHeight: [5, 9] },
  'dome-canopy': { name: '林冠步道', size: [36, 24, 28], encounterBudget: 16, flyHeight: [5, 9] },
  'dome-grove': { name: '大樹穹頂', size: [56, 30, 56], encounterBudget: 36, flyHeight: [6, 11] },
  'dome-valley': { name: '蕨谷', size: [44, 30, 64], encounterBudget: 34, flyHeight: [6, 11] },
  'dome-biolab': { name: '生態實驗場', size: [52, 30, 48], encounterBudget: 40, flyHeight: [6, 10] },
  'dome-spiral': { name: '螺旋花梯', size: [24, 36, 24], encounterBudget: 10, flyHeight: [4, 8] },
  'dome-farm': { name: '垂直農場', size: [20, 36, 28], encounterBudget: 8, flyHeight: [4, 8] },
  'dome-seedvault': { name: '種子庫', size: [24, 24, 28], encounterBudget: 6, flyHeight: [4, 7] },
  'dome-antechamber': { name: '根廳', size: [36, 30, 40], encounterBudget: 0, flyHeight: [6, 10] },
} satisfies Record<string, GardenRoomParams>;

export type GardenRoomId = keyof typeof GARDEN_PARAMS;
export const GARDEN_ROOM_IDS = Object.keys(GARDEN_PARAMS) as GardenRoomId[];

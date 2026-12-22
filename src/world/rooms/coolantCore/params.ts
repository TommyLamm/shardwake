// 冷卻核心模組的設定資料（M5-04a）：尺寸（手工配置，固定）、遭遇戰預算與飛行敵人高度。
// 預算是 M3-03 的威脅值；各類型的份量與晴空市區相近（任務長度與獎勵的平衡沿用同一套）。調參面板「冷卻核心/模組設定」可調。
import type { SkyCityRoomParams } from '@/world/rooms/skyCity/params';

export type CoolantRoomParams = SkyCityRoomParams;

export const COOLANT_PARAMS = {
  'cool-entry': { name: '氣閘大廳', size: [32, 24, 40], encounterBudget: 0, flyHeight: [5, 9] },
  'cool-gallery': { name: '冷凝廊道', size: [16, 24, 44], encounterBudget: 6, flyHeight: [5, 8] },
  'cool-bend': { name: '冷卻機轉角', size: [28, 24, 28], encounterBudget: 8, flyHeight: [5, 9] },
  'cool-sluice': { name: '洩流閘道', size: [20, 30, 44], encounterBudget: 8, flyHeight: [5, 9] },
  'cool-pumps': { name: '循環泵站', size: [32, 24, 32], encounterBudget: 14, flyHeight: [5, 9] },
  'cool-racks': { name: '資料冷櫃', size: [28, 24, 36], encounterBudget: 16, flyHeight: [5, 9] },
  'cool-catwalk': { name: '高架管廊', size: [36, 24, 28], encounterBudget: 16, flyHeight: [5, 9] },
  'cool-basin': { name: '凍結蓄水池', size: [56, 30, 56], encounterBudget: 36, flyHeight: [6, 11] },
  'cool-ravine': { name: '冷凝峽谷', size: [44, 30, 64], encounterBudget: 34, flyHeight: [6, 11] },
  'cool-reactor': { name: '主冷卻機房', size: [52, 30, 48], encounterBudget: 40, flyHeight: [6, 10] },
  'cool-shaft': { name: '螺旋冷卻井', size: [24, 36, 24], encounterBudget: 10, flyHeight: [4, 8] },
  'cool-lift': { name: '維修升降井', size: [20, 36, 28], encounterBudget: 8, flyHeight: [4, 8] },
  'cool-vault': { name: '低溫樣本庫', size: [24, 24, 28], encounterBudget: 6, flyHeight: [4, 7] },
  'cool-antechamber': { name: '霜脈前廳', size: [36, 30, 40], encounterBudget: 0, flyHeight: [6, 10] },
} satisfies Record<string, CoolantRoomParams>;

export type CoolantRoomId = keyof typeof COOLANT_PARAMS;
export const COOLANT_ROOM_IDS = Object.keys(COOLANT_PARAMS) as CoolantRoomId[];
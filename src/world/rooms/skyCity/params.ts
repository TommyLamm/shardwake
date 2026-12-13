// 晴空市區模組的設定資料（M4-03）：每個模組的尺寸（手工配置，固定）、遭遇戰預算與飛行敵人高度。
// 預算與飛行高度可在調參面板「房間模組/模組設定」調整（改了按「重新產生並驗證」或重新載入預覽）；尺寸只顯示（幾何是手工配置的）。
// 預算是 M3-03 的威脅值（蜂刺 1、蟎雷 0.7、哨兵 2、獵犬 2.2、長眼 3、織網者 3.5、堡壘 6），M4-04 依此挑選或縮放遭遇戰。
import type { Vec3Tuple } from '@/world/LevelData';

export interface SkyCityRoomParams {
  name: string;
  size: Vec3Tuple;
  encounterBudget: number;
  flyHeight: [number, number];
}

export const SKY_CITY_PARAMS = {
  'city-entry': { name: '抵達平台', size: [32, 24, 40], encounterBudget: 0, flyHeight: [5, 9] },
  'city-street': { name: '天橋下街道', size: [16, 24, 44], encounterBudget: 6, flyHeight: [5, 8] },
  'city-bend': { name: '轉角拱廊', size: [28, 24, 28], encounterBudget: 8, flyHeight: [5, 9] },
  'city-railway': { name: '懸浮軌道橋', size: [20, 30, 44], encounterBudget: 8, flyHeight: [5, 9] },
  'city-fountain': { name: '噴泉小廣場', size: [32, 24, 32], encounterBudget: 14, flyHeight: [5, 9] },
  'city-market': { name: '市集騎樓', size: [28, 24, 36], encounterBudget: 16, flyHeight: [5, 9] },
  'city-overpass': { name: '高架匝道', size: [36, 24, 28], encounterBudget: 16, flyHeight: [5, 9] },
  'city-plaza': { name: '天穹廣場', size: [56, 30, 56], encounterBudget: 36, flyHeight: [6, 11] },
  'city-canyon': { name: '玻璃峽谷', size: [44, 30, 64], encounterBudget: 34, flyHeight: [6, 11] },
  'city-station': { name: '環線車站', size: [52, 30, 48], encounterBudget: 40, flyHeight: [6, 10] },
  'city-atrium': { name: '中庭垂直井', size: [24, 36, 24], encounterBudget: 10, flyHeight: [4, 8] },
  'city-well': { name: '塔樓天井', size: [20, 36, 28], encounterBudget: 8, flyHeight: [4, 8] },
  'city-vault': { name: '樓頂溫室寶庫', size: [24, 24, 28], encounterBudget: 6, flyHeight: [4, 7] },
  'city-antechamber': { name: '守門者前廳', size: [36, 30, 40], encounterBudget: 0, flyHeight: [6, 10] },
} satisfies Record<string, SkyCityRoomParams>;

export type SkyCityRoomId = keyof typeof SKY_CITY_PARAMS;
export const SKY_CITY_ROOM_IDS = Object.keys(SKY_CITY_PARAMS) as SkyCityRoomId[];

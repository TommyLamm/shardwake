// 天穹廣場的設定資料（M7-05 樣板房間）：破損度、各項數量與遠景巨像。調參面板「房間模組/天穹廣場」可調，改了按「重新載入」套用。
// 破損度切換：`damage` = light／medium／heavy（預設 medium），只換 PLAZA_DAMAGE 的參數，同一批構件、同一份碰撞。

export type PlazaDamage = 'light' | 'medium' | 'heavy';

export interface PlazaDamageParams {
  /** 牆頂、拱與鐘樓的破碎度（0–1）。 */
  crown: number;
  /** 立面的破損（窗花、裝甲板）。 */
  facade: number;
  /** 地面：裂縫條數、碎石堆數、星圖缺損。 */
  cracks: number;
  rubble: number;
  floor: number;
  /** 植被：草叢數、垂藤數。 */
  grass: number;
  vines: number;
  /** 幾格立面整片剝落、露出晶格（其餘是窗、浮雕與修補）。 */
  lattice: number;
  /** 旗幟的破損。 */
  cloth: number;
}

export const PLAZA_DAMAGE: Record<PlazaDamage, PlazaDamageParams> = {
  light: { crown: 0.22, facade: 0.15, cracks: 3, rubble: 8, floor: 0.12, grass: 8, vines: 2, lattice: 1, cloth: 0.2 },
  medium: { crown: 0.55, facade: 0.5, cracks: 6, rubble: 18, floor: 0.4, grass: 18, vines: 5, lattice: 3, cloth: 0.5 },
  heavy: { crown: 0.85, facade: 0.85, cracks: 10, rubble: 34, floor: 0.75, grass: 34, vines: 9, lattice: 6, cloth: 0.85 },
};

export const PLAZA_CONFIG = {
  damage: 'medium' as PlazaDamage,
};

/**
 * 臨時的遠景巨像（M7-08 會取代）：持環者站在廣場正北。
 * size：巨像高（m）；distance：離廣場中心多遠；offset：往東偏幾公尺（避開頭頂的列車軌道）；base：腳底比廣場地面高多少。
 * 廣場在地圖南邊、中間隔著別的房間時，神像要站到地圖外面，這四個數字會依距離等比例放大，看起來一樣大。
 * edge：至少離地圖北緣多遠。
 * detail：細節級別（0 = 剪影 ≤ 600 三角形）；columns：列柱大道每側幾根。
 */
export const PLAZA_LANDMARK = {
  enabled: true,
  size: 120,
  distance: 140,
  edge: 60,
  offset: 14,
  base: 40,
  detail: 1,
  columns: 3,
  /** 視線走廊的半寬（m）：這裡面的遠景高樓不畫。 */
  clear: 34,
};

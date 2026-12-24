// 天穹廣場的設定資料（M7-05 樣板房間）：破損度、各項數量與遠景主角的視角大小。調參面板「房間模組/天穹廣場」可調，改了按「重新載入」套用。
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
 * 遠景主角的視角大小（M7-05 的決定，M7-08 沿用並套用到四區；使用者可調）：
 * 離觀看點 distance 公尺時高 size 公尺、腳底比觀看點的地面高 base 公尺。實際站得更遠時三個數字等比例放大，看起來一樣大
 * （放大上限見 VISTA_CONFIG.maxScale）；其他區依各自的比例（VISTA_MAINS）縮放。
 */
export const PLAZA_LANDMARK = {
  enabled: true,
  size: 120,
  distance: 140,
  base: 40,
};

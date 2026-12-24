// 渲染升級（M7-03）的可調數值：遠距陰影、雲影、近距遮蔽、光束、扭曲、反射、浮雕、環境貼圖、鏡頭光暈。
// 「有沒有這個效果」由畫質預設（core/quality.ts）決定；這裡的開關是調參用（調參面板「視覺/M7 渲染」），只能再關掉。
// 高度霧、光束強度與雲影強度依色調檔（LookProfile.atmosphere），這裡只放共用的數值。

/** 只看某一個效果的緩衝（調參面板）。 */
export type RenderFxView = 'off' | 'depth' | 'ao' | 'light' | 'reflection' | 'distortion' | 'farShadow';
export const RENDER_FX_VIEWS: readonly RenderFxView[] = ['off', 'depth', 'ao', 'light', 'reflection', 'distortion', 'farShadow'];

export interface RenderFxConfig {
  /** 遠距陰影：開關、在近距陰影邊緣幾公尺內混合、沿法線偏移（texel）。 */
  farShadow: boolean;
  farBlend: number;
  farOffset: number;
  /** 雲影：強度倍率（乘在色調檔的 cloudShadow 上）、一張雲圖的邊長（m）、移動速度（m/s）。 */
  cloudAmount: number;
  cloudMeters: number;
  cloudSpeed: number;
  /** 近距遮蔽：開關、強度上限、半徑（m）、淡出的起點與終點（m）。 */
  contactAo: boolean;
  aoStrength: number;
  aoRadius: number;
  aoFadeNear: number;
  aoFadeFar: number;
  /** 光束：開關、強度倍率、光線步進的最遠距離（m）、加上去的亮度上限、往前散射的集中度。 */
  beams: boolean;
  beamAmount: number;
  beamDistance: number;
  beamMax: number;
  beamPhase: number;
  /** 光束面片：貼近表面時淡出的距離（m）。 */
  beamSoftness: number;
  /** 扭曲：開關、最大偏移（畫面寬度比例）。 */
  distortion: boolean;
  distortionMax: number;
  /** 濕地反射：開關、強度、最遠距離（m）、判定命中的厚度（m）。 */
  reflection: boolean;
  reflectionStrength: number;
  reflectionDistance: number;
  reflectionThickness: number;
  /** 浮雕視差：開關、深度倍率、淡出距離（m）。 */
  relief: boolean;
  reliefAmount: number;
  reliefFade: number;
  /** 背光穿透的強度倍率（0 = 關）。 */
  transmission: number;
  /** 關卡環境貼圖：開關。關閉時用共用的室內環境。 */
  levelEnv: boolean;
  /** 鏡頭光暈：強度倍率（0 = 關）、準星周圍不顯示的角度。 */
  flare: number;
  flareClearDeg: number;
  /** 特效光源池：強度倍率。 */
  fxLight: number;
  /** 只看這個效果的緩衝（高、極致）。 */
  view: RenderFxView;
}

export const RENDER_FX_CONFIG: RenderFxConfig = {
  farShadow: true,
  farBlend: 10,
  farOffset: 1.5,
  cloudAmount: 1,
  cloudMeters: 190,
  cloudSpeed: 2.6,
  contactAo: true,
  aoStrength: 0.6,
  aoRadius: 1.2,
  aoFadeNear: 35,
  aoFadeFar: 70,
  beams: true,
  beamAmount: 1,
  beamDistance: 90,
  beamMax: 0.3,
  beamPhase: 0.55,
  beamSoftness: 1.2,
  distortion: true,
  distortionMax: 0.012,
  reflection: true,
  reflectionStrength: 0.75,
  reflectionDistance: 45,
  reflectionThickness: 0.9,
  relief: true,
  reliefAmount: 1,
  reliefFade: 12,
  transmission: 1,
  levelEnv: true,
  flare: 2,
  flareClearDeg: 10,
  fxLight: 1,
  view: 'off',
};

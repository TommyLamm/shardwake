// 錨點站的時段（M7-13）：正午＝基本色調檔 station；任務成功回來是日出，失敗或撤退回來是黃昏。
// 只換燈光、天空、霧與調色（variant 的規則），所以切換不重新生成貼圖、不編譯著色器；數值照 M2-00 的定標（受光面 < Bloom 閾值 × 0.7）。
import type { MissionResult } from '@/missions/flow/rewards';
import { STATION_LOOK, type LookProfile } from '@/world/LookProfile';
import { variant } from '@/world/looks/variants';

export const STATION_LOOKS: Readonly<Record<'noon' | 'dawn' | 'dusk', LookProfile>> = {
  noon: STATION_LOOK,
  dawn: variant(STATION_LOOK, 'dawn', '日出', {
    lighting: { hemiSky: 0xb9b8dc, hemiGround: 0xa08470, hemiIntensity: 1.25, sunColor: 0xffc79a, sunIntensity: 2.2, sunAzimuth: 62, sunElevation: 24 },
    sky: { zenith: 0x3f62a4, horizon: 0xe8ccb4, ground: 0xb8a49c, gradientPower: 0.52, bandColor: 0xffc9a0, bandStrength: 0.16, fogColor: 0xb8a4a4, fogDensity: 0.0021, structureColor: 0x8a8494, sunGlow: 0.42, sunGlowPower: 9, cloudCover: 0.42, cloudColor: 0xffd6bc, cloudShade: 0x8a83ac },
    atmosphere: { scatterColor: 0xd8b8a8, sunBoost: 0.24, beamStrength: 1.3 },
    post: { gradeShadow: 0x787c90, gradeHighlight: 0x8a7e76 },
  }),
  dusk: variant(STATION_LOOK, 'dusk', '黃昏', {
    lighting: { hemiSky: 0x8f92c4, hemiGround: 0x84685c, hemiIntensity: 1.15, sunColor: 0xffa070, sunIntensity: 2.3, sunAzimuth: 300, sunElevation: 20 },
    sky: { zenith: 0x232f5e, horizon: 0xcf9a7c, ground: 0x7c6c74, gradientPower: 0.56, bandColor: 0xf0a474, bandStrength: 0.16, fogColor: 0x76707e, fogDensity: 0.0023, structureColor: 0x5e5a70, windowIntensity: 1, sunGlow: 0.45, sunGlowPower: 9, cloudCover: 0.5, cloudColor: 0xd2a08c, cloudShade: 0x4c4c74 },
    atmosphere: { scatterColor: 0xb0847c, scatterLevel: 0.42, sunBoost: 0.24, beamStrength: 1.3 },
    post: { exposure: 2.05, gradeShadow: 0x74768e, gradeHighlight: 0x8c7e74 },
  }),
};

/** 上一次任務的結果 → 色調檔 id（第一次進遊戲、這次開啟後沒出過任務 = 正午）。 */
export function stationLook(last: MissionResult | null): string {
  return (last === null ? STATION_LOOKS.noon : last === 'success' ? STATION_LOOKS.dawn : STATION_LOOKS.dusk).id;
}

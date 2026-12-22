// 「穹頂花園」色調檔（M5-04c）：以晴空為基礎，天空更清澈，太陽偏暖，天光帶一點青綠（穹頂玻璃與葉子的反射），地面反光偏綠。
// 太陽 + 天光總量不高於晴空（M2-00 亮度定標：受光上限不變）。材質與圖樣不覆寫。
// 不放進 LOOK_PROFILES；main.ts 以 LookController.register 登記，載入 biome 'domeGarden' 的關卡時套用。
import { DAYLIGHT_LOOK, type LookProfile } from '@/world/LookProfile';

export const GARDEN_LOOK: LookProfile = {
  ...DAYLIGHT_LOOK,
  id: 'domeGarden',
  label: '穹頂花園',
  lighting: {
    ...DAYLIGHT_LOOK.lighting,
    hemiSky: 0xc6e6e4,
    hemiGround: 0x8a9c78,
    hemiIntensity: 1.15,
    sunColor: 0xfff1d6,
    sunIntensity: 1.6,
    sunAzimuth: 235,
    sunElevation: 56,
  },
  environment: { intensity: 0.12 },
  sky: {
    ...DAYLIGHT_LOOK.sky,
    zenith: 0x2f8fd8,
    horizon: 0xe2f4f0,
    ground: 0xc9dcc6,
    gradientPower: 0.55,
    fogColor: 0xc9dfd8,
    fogDensity: 0.0024,
    structureColor: 0x8fa89c,
    structureHazeLow: 0.62,
    structureHazeHigh: 0.26,
    windowIntensity: 0.2,
    planetAzimuth: 80,
    planetElevation: 28,
    planetRadius: 8,
    planetColorA: 0xf2ead0,
    planetColorB: 0x86a98c,
    planetStrength: 0.75,
    planetHaze: 0.3,
    beltStrength: 0.35,
    beltTilt: 30,
    beltAzimuth: 200,
  },
  post: { ...DAYLIGHT_LOOK.post, vignetteDarkness: 0.28 },
  materials: {},
  patterns: {},
};

// 「熔爐工區」色調檔（M5-04b）：以晴空為基礎，暖白的強烈日光（像工作照明）、淡橘色地平線與薄霧、高處仍是藍天。
// 太陽 + 天光總量不高於晴空（M2-00 亮度定標：受光上限不變）。材質與圖樣不覆寫（切換不重新生成貼圖）。
// 不放進 LOOK_PROFILES；main.ts 以 LookController.register 登記，載入 biome 'forgeWorks' 的關卡時套用。
import { DAYLIGHT_LOOK, type LookProfile } from '@/world/LookProfile';

export const FORGE_LOOK: LookProfile = {
  ...DAYLIGHT_LOOK,
  id: 'forgeWorks',
  label: '熔爐工區',
  lighting: {
    ...DAYLIGHT_LOOK.lighting,
    hemiSky: 0xd4dcea,
    hemiGround: 0xa88f7c,
    hemiIntensity: 1.05,
    sunColor: 0xfff0dc,
    sunIntensity: 1.7,
    sunAzimuth: 235,
    sunElevation: 46,
  },
  environment: { intensity: 0.12 },
  sky: {
    ...DAYLIGHT_LOOK.sky,
    zenith: 0x5b8fcb,
    horizon: 0xf6e2cd,
    ground: 0xdccab9,
    gradientPower: 0.42,
    fogColor: 0xe2d3c4,
    fogDensity: 0.0038,
    structureColor: 0xab9c90,
    structureHazeLow: 0.68,
    structureHazeHigh: 0.3,
    windowIntensity: 0.3,
    planetAzimuth: 80,
    planetElevation: 26,
    planetRadius: 8,
    planetColorA: 0xf4dcc2,
    planetColorB: 0xb98a6e,
    planetStrength: 0.7,
    planetHaze: 0.36,
    beltStrength: 0.25,
    beltTilt: 14,
    beltAzimuth: 150,
  },
  post: { ...DAYLIGHT_LOOK.post, vignetteDarkness: 0.3 },
  materials: {},
  patterns: {},
};

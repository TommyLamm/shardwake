// 「冷卻核心」色調檔（M5-04a）：以晴空為基礎，太陽更白、天光偏冰藍，地平線與霧接近白色（冷凝霧），星環淡、沒有暖色。
// 太陽 + 天光總量不高於晴空（M2-00 亮度定標：受光上限不變）。材質與圖樣不覆寫（切換不重新生成貼圖）。
// 不放進 LOOK_PROFILES（那張表是共用的基本色調檔）；main.ts 以 LookController.register 登記，載入 biome 'coolantCore' 的關卡時套用。
import { DAYLIGHT_LOOK, type LookProfile } from '@/world/LookProfile';

export const COOLANT_LOOK: LookProfile = {
  ...DAYLIGHT_LOOK,
  id: 'coolantCore',
  label: '冷卻核心',
  lighting: {
    ...DAYLIGHT_LOOK.lighting,
    hemiSky: 0xc2e2f6,
    hemiGround: 0x93a6b2,
    hemiIntensity: 1.25,
    sunColor: 0xf2f8ff,
    sunIntensity: 1.45,
    sunAzimuth: 200,
    sunElevation: 60,
  },
  environment: { intensity: 0.13 },
  sky: {
    ...DAYLIGHT_LOOK.sky,
    zenith: 0x5aa4dc,
    horizon: 0xe6f3fa,
    ground: 0xd2e4ee,
    gradientPower: 0.4,
    fogColor: 0xcfe2ee,
    fogDensity: 0.0042,
    structureColor: 0x96aebf,
    structureHazeLow: 0.74,
    structureHazeHigh: 0.36,
    windowIntensity: 0.2,
    planetAzimuth: 300,
    planetElevation: 30,
    planetRadius: 11,
    planetColorA: 0xdcebf4,
    planetColorB: 0x7fa6c4,
    planetStrength: 0.8,
    planetHaze: 0.34,
    beltStrength: 0.3,
    beltTilt: 40,
    beltAzimuth: 60,
    beltSparkle: 0.7,
  },
  post: { ...DAYLIGHT_LOOK.post, vignetteDarkness: 0.28 },
  materials: {},
  patterns: {},
};
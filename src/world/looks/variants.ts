// 任務的天候與時段（M6-04）：每個生態區除了基本色調檔，另有 2–3 種變化，由任務種子決定（同一個種子永遠相同）。
// 只改燈光、天空、霧與調色——不覆寫材質與圖樣、不開星點（星點要多一個著色器），所以換變化不會重新生成貼圖或編譯著色器。
// 亮度守 M2-00 的定標（受光最亮的底色 < Bloom 閾值 × 0.7）；暗的時段靠曝光與天光保持看得清楚，不靠加強燈光。
import { hashSeed } from '@/core/Rng';
import { SKY_CITY_LOOK, type LookAtmosphere, type LookLighting, type LookPost, type LookProfile, type LookSky } from '@/world/LookProfile';
import { COOLANT_LOOK } from '@/world/looks/coolantLook';
import { FORGE_LOOK } from '@/world/looks/forgeLook';
import { GARDEN_LOOK } from '@/world/looks/gardenLook';

function variant(base: LookProfile, id: string, label: string, o: { lighting: Partial<LookLighting>; sky: Partial<LookSky>; atmosphere: Partial<LookAtmosphere>; post?: Partial<LookPost>; environment?: number }): LookProfile {
  return {
    ...base,
    id: `${base.id}:${id}`,
    label: `${base.label}・${label}`,
    lighting: { ...base.lighting, ...o.lighting },
    environment: { intensity: o.environment ?? base.environment.intensity },
    sky: { ...base.sky, ...o.sky },
    atmosphere: { ...base.atmosphere, ...o.atmosphere },
    post: { ...base.post, ...o.post },
  };
}

/** 生態區 → 可用的色調檔（第一個是基本款）。 */
export const BIOME_LOOKS: Readonly<Record<string, readonly LookProfile[]>> = {
  skyCity: [
    SKY_CITY_LOOK,
    variant(SKY_CITY_LOOK, 'dusk', '黃昏', {
      lighting: { hemiSky: 0xa9a2cc, hemiGround: 0x8e7468, hemiIntensity: 1.35, sunColor: 0xffb27c, sunIntensity: 2.9, sunAzimuth: 262, sunElevation: 26 },
      sky: { zenith: 0x35457e, horizon: 0xf2ac7c, ground: 0xb08a7c, gradientPower: 0.5, bandColor: 0xffb878, bandStrength: 0.32, fogColor: 0xb0928c, fogDensity: 0.005, structureColor: 0x7c7282, windowIntensity: 0.8, sunGlow: 0.75, sunGlowPower: 6, planetAzimuth: 60, planetStrength: 0.9, cloudCover: 0.5, cloudColor: 0xffbe92, cloudShade: 0x645f86 },
      atmosphere: { scatterColor: 0xc9988a, scatterLevel: 0.46, sunBoost: 0.26, beamStrength: 1.3 },
      post: { exposure: 2.05, gradeShadow: 0x767890, gradeHighlight: 0x8c7e72 },
    }),
    variant(SKY_CITY_LOOK, 'overcast', '陰天', {
      lighting: { hemiSky: 0xbcc9d8, hemiGround: 0x878b90, hemiIntensity: 1.85, sunColor: 0xe4eaf2, sunIntensity: 1.2, sunAzimuth: 205, sunElevation: 58 },
      sky: { zenith: 0x74869a, horizon: 0xc6ced4, ground: 0xa6aeb4, gradientPower: 0.36, bandStrength: 0.04, fogColor: 0xa9b2b9, fogDensity: 0.0078, structureColor: 0x7f8992, structureHazeLow: 0.8, structureHazeHigh: 0.46, windowIntensity: 0.7, sunDiscIntensity: 0.6, sunGlow: 0.12, planetStrength: 0.12, beltStrength: 0, cloudCover: 0.94, cloudSoftness: 0.6, cloudColor: 0xd4dae0, cloudShade: 0x6f7b88 },
      atmosphere: { fogTop: 26, scatterColor: 0xb4bcc4, sunBoost: 0.02, beamStrength: 0.5, cloudShadow: 0.05 },
      post: { gradeSaturation: 0.94, gradeShadow: 0x72808e, gradeHighlight: 0x828588 },
    }),
    variant(SKY_CITY_LOOK, 'dawn', '清晨', {
      lighting: { hemiSky: 0xb4c0ea, hemiGround: 0x92858a, hemiIntensity: 1.45, sunColor: 0xffd2b6, sunIntensity: 2.3, sunAzimuth: 112, sunElevation: 28 },
      sky: { zenith: 0x4672b6, horizon: 0xf4cabc, ground: 0xc4a8a6, gradientPower: 0.46, bandColor: 0xffd4c0, bandStrength: 0.26, fogColor: 0xc2b2b8, fogDensity: 0.0062, structureColor: 0x8a8898, planetAzimuth: 290, planetElevation: 22, planetRadius: 18, cloudCover: 0.4, cloudColor: 0xffd8c8, cloudShade: 0x8088ae },
      atmosphere: { fogDensity: 0.0064, scatterColor: 0xd0bcc0, sunBoost: 0.2, beamStrength: 1.2, cloudShadow: 0.12 },
      post: { gradeShadow: 0x767e90, gradeHighlight: 0x887f7c },
    }),
  ],
  coolantCore: [
    COOLANT_LOOK,
    variant(COOLANT_LOOK, 'whiteout', '冰霧', {
      lighting: { hemiSky: 0xc2d6e0, hemiGround: 0x8a979e, hemiIntensity: 1.7, sunColor: 0xeef4f8, sunIntensity: 1.1, sunAzimuth: 170, sunElevation: 62 },
      sky: { zenith: 0x8aa2b0, horizon: 0xd6e0e4, ground: 0xb6c4ca, fogColor: 0xb4c4cc, fogDensity: 0.0108, structureHazeLow: 0.88, structureHazeHigh: 0.6, sunDiscIntensity: 0.5, sunGlow: 0.2, planetStrength: 0.08, beltStrength: 0, cloudCover: 0.96, cloudSoftness: 0.7, cloudColor: 0xe2eaee, cloudShade: 0x8a9ca6 },
      atmosphere: { fogTop: 30, fogDensity: 0.0044, scatterColor: 0xc0ced6, sunBoost: 0.02, beamStrength: 0.6, cloudShadow: 0.05 },
      post: { gradeSaturation: 0.92 },
    }),
    variant(COOLANT_LOOK, 'polar', '極夜', {
      lighting: { hemiSky: 0x7f9cd0, hemiGround: 0x5a6478, hemiIntensity: 1.35, sunColor: 0xc4d6ff, sunIntensity: 1.5, sunAzimuth: 320, sunElevation: 38 },
      sky: { zenith: 0x14284e, horizon: 0x5c84a4, ground: 0x3e566c, gradientPower: 0.5, bandColor: 0x7ad0c0, bandStrength: 0.36, bandSharpness: 6, fogColor: 0x54708a, fogDensity: 0.0056, structureColor: 0x3f5264, windowIntensity: 1.4, sunDiscIntensity: 2, sunGlow: 0.2, planetAzimuth: 200, planetElevation: 34, planetRadius: 20, planetStrength: 0.85, planetHaze: 0.2, beltStrength: 0.7, cloudCover: 0.3, cloudColor: 0x7c9ab4, cloudShade: 0x24384e },
      atmosphere: { scatterColor: 0x5f7f9c, scatterLevel: 0.36, sunBoost: 0.05, beamStrength: 0.8, cloudShadow: 0.08 },
      post: { exposure: 2.5, vignetteDarkness: 0.36, gradeShadow: 0x6c7e94 },
    }),
  ],
  forgeWorks: [
    FORGE_LOOK,
    variant(FORGE_LOOK, 'ashfall', '灰霾', {
      lighting: { hemiSky: 0xbcb2a8, hemiGround: 0x86705f, hemiIntensity: 1.65, sunColor: 0xf6d2ac, sunIntensity: 1.4, sunAzimuth: 200, sunElevation: 54 },
      sky: { zenith: 0x776e68, horizon: 0xc0a68e, ground: 0x94806e, gradientPower: 0.34, bandStrength: 0.06, fogColor: 0xa08e7e, fogDensity: 0.0104, structureColor: 0x786c62, structureHazeLow: 0.86, structureHazeHigh: 0.56, windowIntensity: 0.8, sunDiscIntensity: 2.2, sunGlow: 0.35, sunGlowPower: 4, planetStrength: 0.08, beltStrength: 0, cloudCover: 0.95, cloudSoftness: 0.66, cloudColor: 0xc4ae98, cloudShade: 0x6a5e56 },
      atmosphere: { fogTop: 28, fogDensity: 0.0044, scatterColor: 0xab9684, sunBoost: 0.05, beamStrength: 0.7, cloudShadow: 0.05 },
      post: { gradeSaturation: 0.94, gradeShadow: 0x807c78 },
    }),
    variant(FORGE_LOOK, 'nightshift', '夜班', {
      lighting: { hemiSky: 0x8a86ac, hemiGround: 0x8a5438, hemiIntensity: 1.4, sunColor: 0xd8d4f0, sunIntensity: 1.4, sunAzimuth: 130, sunElevation: 46 },
      sky: { zenith: 0x1c1f3a, horizon: 0x9c5c40, ground: 0x5c3e34, gradientPower: 0.62, bandColor: 0xff9050, bandStrength: 0.4, bandSharpness: 7, fogColor: 0x6e5450, fogDensity: 0.0062, structureColor: 0x43383c, windowIntensity: 1.6, sunDiscIntensity: 2, sunGlow: 0.18, planetAzimuth: 20, planetElevation: 32, planetRadius: 17, planetStrength: 0.8, planetHaze: 0.24, beltStrength: 0.5, cloudCover: 0.5, cloudColor: 0x9c6450, cloudShade: 0x2e2836 },
      atmosphere: { scatterColor: 0x7c5a50, scatterLevel: 0.36, sunBoost: 0.04, beamStrength: 0.8, cloudShadow: 0.08 },
      post: { exposure: 2.5, vignetteDarkness: 0.36, gradeShadow: 0x7a7884 },
    }),
  ],
  domeGarden: [
    GARDEN_LOOK,
    variant(GARDEN_LOOK, 'mist', '晨霧', {
      lighting: { hemiSky: 0xbcd4d4, hemiGround: 0x8c9480, hemiIntensity: 1.5, sunColor: 0xfff0d4, sunIntensity: 1.6, sunAzimuth: 105, sunElevation: 30 },
      sky: { zenith: 0x7ca0b2, horizon: 0xe2e6da, ground: 0xb8c2b6, gradientPower: 0.4, fogColor: 0xbac6bc, fogDensity: 0.0088, structureHazeLow: 0.84, structureHazeHigh: 0.52, sunDiscIntensity: 4, sunGlow: 0.6, sunGlowPower: 4, planetStrength: 0.25, beltStrength: 0, cloudCover: 0.7, cloudSoftness: 0.6, cloudColor: 0xf0f2e8, cloudShade: 0xa0b0ac },
      atmosphere: { fogTop: 20, fogDensity: 0.0056, scatterColor: 0xc8d2c6, sunBoost: 0.14, beamStrength: 1.3, cloudShadow: 0.08 },
      post: { gradeSaturation: 0.98 },
    }),
    variant(GARDEN_LOOK, 'dusk', '暮色', {
      lighting: { hemiSky: 0xa49ccc, hemiGround: 0x7c7464, hemiIntensity: 1.35, sunColor: 0xffb888, sunIntensity: 2.7, sunAzimuth: 278, sunElevation: 24 },
      sky: { zenith: 0x33447e, horizon: 0xf0a88c, ground: 0x9c8480, gradientPower: 0.56, bandColor: 0xffae90, bandStrength: 0.32, fogColor: 0xa28c92, fogDensity: 0.0046, structureColor: 0x646678, windowIntensity: 0.8, sunGlow: 0.7, sunGlowPower: 6, planetAzimuth: 110, planetRadius: 16, planetStrength: 0.9, beltStrength: 0.4, cloudCover: 0.46, cloudColor: 0xffbca4, cloudShade: 0x5e5c84 },
      atmosphere: { scatterColor: 0xb48f92, scatterLevel: 0.44, sunBoost: 0.24, beamStrength: 1.3 },
      post: { exposure: 2.05, gradeShadow: 0x767a8c, gradeHighlight: 0x8a7e76 },
    }),
  ],
};

/** 這張任務地圖的色調檔 id（生態區未登記時 undefined）。 */
export function missionLook(biome: string, seed: number): string | undefined {
  const list = Object.hasOwn(BIOME_LOOKS, biome) ? BIOME_LOOKS[biome]! : [];
  if (list.length === 0) return undefined;
  return list[hashSeed(`look:${biome}:${seed >>> 0}`) % list.length]!.id;
}

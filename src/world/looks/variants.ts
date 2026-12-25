// 任務的天候與時段（M6-04）：每個生態區除了基本色調檔，另有 2–3 種變化，由任務種子決定（同一個種子永遠相同）。
// 方位角都以遠景主角在正北為準（見 LookProfile.ts 的 HEADING_KEYS）。
// 只改燈光、天空、霧與調色——不覆寫材質與圖樣、不開星點（星點要多一個著色器），所以換變化不會重新生成貼圖或編譯著色器。
// 亮度守 M2-00 的定標（受光最亮的底色 < Bloom 閾值 × 0.7）；暗的時段靠曝光與天光保持看得清楚，不靠加強燈光。
import { Rng, hashSeed } from '@/core/Rng';
import { SKY_CITY_LOOK, type LookAtmosphere, type LookLighting, type LookPost, type LookProfile, type LookSky } from '@/world/LookProfile';
import { COOLANT_LOOK } from '@/world/looks/coolantLook';
import { FORGE_LOOK } from '@/world/looks/forgeLook';
import { GARDEN_LOOK } from '@/world/looks/gardenLook';

/** 由基本色調檔改幾個欄位（不碰材質與圖樣）。 */
export function variant(base: LookProfile, id: string, label: string, o: { lighting: Partial<LookLighting>; sky: Partial<LookSky>; atmosphere: Partial<LookAtmosphere>; post?: Partial<LookPost>; environment?: number }): LookProfile {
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
      lighting: { hemiSky: 0xa9a2cc, hemiGround: 0x967b6f, hemiIntensity: 1.5, sunColor: 0xffb27c, sunIntensity: 2.9, sunAzimuth: 302, sunElevation: 26 },
      sky: { zenith: 0x35457e, horizon: 0xf2ac7c, ground: 0xb08a7c, gradientPower: 0.5, bandColor: 0xffb878, bandStrength: 0.32, fogColor: 0xa08480, fogDensity: 0.0036, structureColor: 0x7c7282, windowIntensity: 0.8, sunGlow: 0.75, sunGlowPower: 6, planetAzimuth: 14, planetStrength: 0.95, seaColor: 0xf0ac84, seaShadeColor: 0x74688a, cloudCover: 0.44, cloudColor: 0xffbe92, cloudShade: 0x645f86 },
      atmosphere: { scatterColor: 0xc9988a, scatterLevel: 0.46, sunBoost: 0.26, beamStrength: 1.3 },
      post: { exposure: 2.05, gradeShadow: 0x767890, gradeHighlight: 0x8c7e72 },
    }),
    variant(SKY_CITY_LOOK, 'overcast', '陰天', {
      lighting: { hemiSky: 0xbcc9d8, hemiGround: 0x92969a, hemiIntensity: 2.3, sunColor: 0xe4eaf2, sunIntensity: 1.45, sunAzimuth: 318, sunElevation: 58 },
      sky: { zenith: 0x74869a, horizon: 0xc6ced4, ground: 0xa6aeb4, gradientPower: 0.36, bandStrength: 0.04, fogColor: 0x9fa9b0, fogDensity: 0.0064, structureColor: 0x7f8992, structureHazeLow: 0.8, structureHazeHigh: 0.46, windowIntensity: 0.7, sunDiscIntensity: 0.6, sunGlow: 0.12, planetStrength: 0.12, beltStrength: 0, cloudCover: 0.94, cloudSoftness: 0.6, cloudColor: 0xd4dae0, cloudShade: 0x6f7b88, planetRim: 0.1, beltShards: 0, crackStrength: 0.25, seaColor: 0xc4ccd2, seaShadeColor: 0x86929c },
      atmosphere: { fogTop: 26, scatterColor: 0xb4bcc4, sunBoost: 0.02, beamStrength: 0.5, cloudShadow: 0.05 },
      post: { gradeSaturation: 0.94, gradeShadow: 0x72808e, gradeHighlight: 0x828588 },
    }),
    variant(SKY_CITY_LOOK, 'dawn', '清晨', {
      lighting: { hemiSky: 0xb4c0ea, hemiGround: 0x9c8f94, hemiIntensity: 1.7, sunColor: 0xffd2b6, sunIntensity: 2.3, sunAzimuth: 56, sunElevation: 28 },
      sky: { zenith: 0x4672b6, horizon: 0xf4cabc, ground: 0xc4a8a6, gradientPower: 0.46, bandColor: 0xffd4c0, bandStrength: 0.26, fogColor: 0xb0a2aa, fogDensity: 0.005, structureColor: 0x8a8898, cloudCover: 0.36, cloudColor: 0xffd8c8, cloudShade: 0x8088ae, seaColor: 0xfad8c8, seaShadeColor: 0x8c8cae },
      atmosphere: { fogDensity: 0.0064, scatterColor: 0xd0bcc0, sunBoost: 0.2, beamStrength: 1.2, cloudShadow: 0.12 },
      post: { gradeShadow: 0x767e90, gradeHighlight: 0x887f7c },
    }),
  ],
  coolantCore: [
    COOLANT_LOOK,
    variant(COOLANT_LOOK, 'whiteout', '冰霧', {
      lighting: { hemiSky: 0xc2d6e0, hemiGround: 0x8a979e, hemiIntensity: 1.7, sunColor: 0xeef4f8, sunIntensity: 1.1, sunAzimuth: 45, sunElevation: 62 },
      sky: { zenith: 0x8aa2b0, horizon: 0xd6e0e4, ground: 0xb6c4ca, fogColor: 0xb4c4cc, fogDensity: 0.0108, structureHazeLow: 0.88, structureHazeHigh: 0.6, sunDiscIntensity: 0.5, sunGlow: 0.2, planetStrength: 0.08, beltStrength: 0, cloudCover: 0.96, cloudSoftness: 0.7, cloudColor: 0xe2eaee, cloudShade: 0x8a9ca6, planetAzimuth: 344, planetRim: 0.1, beltShards: 0, crackStrength: 0.2, auroraStrength: 0 },
      atmosphere: { fogTop: 30, fogDensity: 0.0044, scatterColor: 0xc0ced6, sunBoost: 0.02, beamStrength: 0.6, cloudShadow: 0.05 },
      post: { gradeSaturation: 0.92 },
    }),
    variant(COOLANT_LOOK, 'polar', '極夜', {
      lighting: { hemiSky: 0x7f9cd0, hemiGround: 0x5a6478, hemiIntensity: 1.55, sunColor: 0xc4d6ff, sunIntensity: 1.88, sunAzimuth: 320, sunElevation: 38 },
      sky: { zenith: 0x14284e, horizon: 0x5c84a4, ground: 0x3e566c, gradientPower: 0.5, bandColor: 0x7ad0c0, bandStrength: 0.36, bandSharpness: 6, fogColor: 0x54708a, fogDensity: 0.0056, structureColor: 0x3f5264, windowIntensity: 1.4, sunDiscIntensity: 2, sunGlow: 0.2, planetAzimuth: 16, planetElevation: 20, planetRadius: 23, planetStrength: 0.85, planetHaze: 0.2, beltStrength: 0.7, cloudCover: 0.3, cloudColor: 0x7c9ab4, cloudShade: 0x24384e, seaColor: 0x5d7c98, seaShadeColor: 0x24384e, crackStrength: 0.9, auroraStrength: 0.4 },
      atmosphere: { scatterColor: 0x5f7f9c, scatterLevel: 0.36, sunBoost: 0.05, beamStrength: 0.8, cloudShadow: 0.08 },
      post: { exposure: 2.5, vignetteDarkness: 0.36, gradeShadow: 0x6c7e94 },
    }),
  ],
  forgeWorks: [
    FORGE_LOOK,
    variant(FORGE_LOOK, 'ashfall', '灰霾', {
      lighting: { hemiSky: 0xb8b6b2, hemiGround: 0x80766e, hemiIntensity: 1.65, sunColor: 0xf6d2ac, sunIntensity: 1.4, sunAzimuth: 40, sunElevation: 54 },
      sky: { zenith: 0x776e68, horizon: 0xc0a68e, ground: 0x94806e, gradientPower: 0.34, bandStrength: 0.06, fogColor: 0x988e84, fogDensity: 0.0104, structureColor: 0x786c62, structureHazeLow: 0.86, structureHazeHigh: 0.56, windowIntensity: 0.8, sunDiscIntensity: 2.2, sunGlow: 0.35, sunGlowPower: 4, planetStrength: 0.08, beltStrength: 0, cloudCover: 0.95, cloudSoftness: 0.66, cloudColor: 0xc4ae98, cloudShade: 0x6a5e56, planetAzimuth: 342, planetRim: 0.1, beltShards: 0, crackStrength: 0.2, seaColor: 0xb49a84, seaShadeColor: 0x6e6058 },
      atmosphere: { fogTop: 28, fogDensity: 0.0044, scatterColor: 0xab9684, sunBoost: 0.05, beamStrength: 0.7, cloudShadow: 0.05 },
      post: { gradeSaturation: 0.94, gradeShadow: 0x807c78 },
    }),
    variant(FORGE_LOOK, 'nightshift', '夜班', {
      lighting: { hemiSky: 0x8a88a8, hemiGround: 0x7c6254, hemiIntensity: 1.4, sunColor: 0xd8d4f0, sunIntensity: 1.4, sunAzimuth: 52, sunElevation: 46 },
      sky: { zenith: 0x1c1f3a, horizon: 0x9c5c40, ground: 0x5c3e34, gradientPower: 0.62, bandColor: 0xff9050, bandStrength: 0.4, bandSharpness: 7, fogColor: 0x6e5450, fogDensity: 0.0062, structureColor: 0x43383c, windowIntensity: 1.6, sunDiscIntensity: 2, sunGlow: 0.18, planetAzimuth: 344, planetElevation: 19, planetRadius: 22, planetStrength: 0.8, planetHaze: 0.24, beltStrength: 0.5, cloudCover: 0.5, cloudColor: 0x9c6450, cloudShade: 0x2e2836, seaColor: 0x7c5040, seaShadeColor: 0x2a2432, crackStrength: 0.85 },
      atmosphere: { scatterColor: 0x7c5a50, scatterLevel: 0.36, sunBoost: 0.04, beamStrength: 0.8, cloudShadow: 0.08 },
      post: { exposure: 2.5, vignetteDarkness: 0.36, gradeShadow: 0x7a7884 },
    }),
  ],
  domeGarden: [
    GARDEN_LOOK,
    variant(GARDEN_LOOK, 'mist', '晨霧', {
      lighting: { hemiSky: 0xbcd4d4, hemiGround: 0x8c9480, hemiIntensity: 1.5, sunColor: 0xfff0d4, sunIntensity: 1.6, sunAzimuth: 58, sunElevation: 30 },
      sky: { zenith: 0x7ca0b2, horizon: 0xe2e6da, ground: 0xb8c2b6, gradientPower: 0.4, fogColor: 0xbac6bc, fogDensity: 0.0088, structureHazeLow: 0.84, structureHazeHigh: 0.52, sunDiscIntensity: 4, sunGlow: 0.6, sunGlowPower: 4, planetStrength: 0.25, beltStrength: 0, cloudCover: 0.7, cloudSoftness: 0.6, cloudColor: 0xf0f2e8, cloudShade: 0xa0b0ac, planetAzimuth: 342, planetRim: 0.2, beltShards: 0, crackStrength: 0.35 },
      atmosphere: { fogTop: 20, fogDensity: 0.0056, scatterColor: 0xc8d2c6, sunBoost: 0.14, beamStrength: 1.3, cloudShadow: 0.08 },
      post: { gradeSaturation: 0.98 },
    }),
    variant(GARDEN_LOOK, 'dusk', '暮色', {
      lighting: { hemiSky: 0xa49ccc, hemiGround: 0x7c7464, hemiIntensity: 1.35, sunColor: 0xffb888, sunIntensity: 2.7, sunAzimuth: 304, sunElevation: 24 },
      sky: { zenith: 0x33447e, horizon: 0xf0a88c, ground: 0x9c8480, gradientPower: 0.56, bandColor: 0xffae90, bandStrength: 0.32, fogColor: 0xa28c92, fogDensity: 0.0046, structureColor: 0x646678, windowIntensity: 0.8, sunGlow: 0.7, sunGlowPower: 6, planetAzimuth: 16, planetRadius: 22, planetStrength: 0.9, beltStrength: 0.4, cloudCover: 0.46, cloudColor: 0xffbca4, cloudShade: 0x5e5c84, seaColor: 0xe8a890, seaShadeColor: 0x68668a },
      atmosphere: { scatterColor: 0xb48f92, scatterLevel: 0.44, sunBoost: 0.24, beamStrength: 1.3 },
      post: { exposure: 2.05, gradeShadow: 0x767a8c, gradeHighlight: 0x8a7e76 },
    }),
  ],
};

/** 史詩天候的識別（M7-08）：寫在 LevelData.epic；M7-21 的配樂用它選曲。 */
export type EpicWeatherId = 'eclipse' | 'aurora' | 'emberfall' | 'pollen';

/** 史詩天候出現的機率。 */
export const EPIC_WEATHER = { chance: 0.1 };

/**
 * 生態區 → 史詩天候。沿用一般天候的規則：只改燈光、天空、霧、調色與氣氛粒子，不覆寫材質與圖樣、不開星點。
 * 受光最亮的底色一樣 < Bloom 閾值 × 0.7；天空的飽和色避開敵方預警的紅與弱點的橘（tests/vista.test.ts 會檢查）。
 */
export const EPIC_LOOKS: Readonly<Record<string, { epic: EpicWeatherId; look: LookProfile }>> = {
  skyCity: {
    epic: 'eclipse',
    look: variant(SKY_CITY_LOOK, 'eclipse', '日蝕', {
      lighting: { hemiSky: 0x9fb0d8, hemiGround: 0x7a7a90, hemiIntensity: 1.95, sunColor: 0xffe9cc, sunIntensity: 1.7, sunAzimuth: 32, sunElevation: 34 },
      sky: { zenith: 0x141d40, horizon: 0xb98f86, ground: 0x545672, gradientPower: 0.42, bandColor: 0xffc08a, bandStrength: 0.3, bandSharpness: 7, fogColor: 0x6e6c84, fogDensity: 0.0036, structureColor: 0x5d6076, structureHazeLow: 0.6, structureHazeHigh: 0.26, windowIntensity: 1.2, sunDiscIntensity: 7, sunGlow: 0.5, sunGlowPower: 7, planetAzimuth: 32, planetElevation: 33, planetRadius: 18, planetStrength: 1, planetHaze: 0.04, planetPhase: 0, planetStorm: 0.4, planetRim: 0.5, planetCorona: 1, beltStrength: 0.7, beltShards: 1, crackStrength: 1, cloudCover: 0.24, cloudColor: 0xd9a48e, cloudShade: 0x2c3154, cirrusCover: 0.4, seaColor: 0x9a8290, seaShadeColor: 0x343a5c },
      atmosphere: { scatterColor: 0x7c7c98, scatterLevel: 0.4, sunBoost: 0.14, beamStrength: 1.2, cloudShadow: 0.08, ringShadow: 0.45 },
      post: { exposure: 2.4, vignetteDarkness: 0.36, gradeShadow: 0x6e7892, gradeHighlight: 0x8c8072 },
    }),
  },
  coolantCore: {
    epic: 'aurora',
    look: variant(COOLANT_LOOK, 'aurora', '極光夜', {
      lighting: { hemiSky: 0x7ab4c8, hemiGround: 0x5c6a8a, hemiIntensity: 1.7, sunColor: 0xc8dcff, sunIntensity: 1.7, sunAzimuth: 318, sunElevation: 42 },
      sky: { zenith: 0x0c1c3a, horizon: 0x4c8494, ground: 0x34586c, gradientPower: 0.46, bandColor: 0x74dcc0, bandStrength: 0.3, bandSharpness: 6, fogColor: 0x4a6c82, fogDensity: 0.0048, structureColor: 0x38505f, structureHazeLow: 0.62, structureHazeHigh: 0.3, windowIntensity: 1.4, sunDiscIntensity: 1.6, sunGlow: 0.14, planetAzimuth: 16, planetElevation: 16, planetRadius: 22, planetStrength: 0.8, planetHaze: 0.14, planetPhase: 0.5, beltStrength: 0.6, crackStrength: 1, cloudCover: 0.16, cloudColor: 0x7aa4b4, cloudShade: 0x1c3048, cirrusCover: 0, seaColor: 0x4f8494, seaShadeColor: 0x1c3448, auroraStrength: 1 },
      atmosphere: { scatterColor: 0x5c8c98, scatterLevel: 0.36, sunBoost: 0.04, beamStrength: 0.8, cloudShadow: 0.05 },
      post: { exposure: 2.5, vignetteDarkness: 0.36, gradeShadow: 0x6a8492 },
    }),
  },
  forgeWorks: {
    epic: 'emberfall',
    look: variant(FORGE_LOOK, 'emberfall', '灰燼雨', {
      lighting: { hemiSky: 0xa49694, hemiGround: 0x74625a, hemiIntensity: 1.55, sunColor: 0xf2c4a0, sunIntensity: 1.6, sunAzimuth: 306, sunElevation: 40 },
      // 暗紅天空：明度與飽和度都壓低（偏磚褐），和敵方預警的亮紅拉開。
      sky: { zenith: 0x2e2024, horizon: 0x8a5446, ground: 0x4a3230, gradientPower: 0.42, bandColor: 0xb07a62, bandStrength: 0.16, bandSharpness: 7, fogColor: 0x6e5048, fogDensity: 0.0068, structureColor: 0x4c3c3a, structureHazeLow: 0.72, structureHazeHigh: 0.36, windowIntensity: 1.4, sunDiscIntensity: 2.4, sunGlow: 0.22, sunGlowPower: 5, planetAzimuth: 20, planetStrength: 0.5, planetHaze: 0.3, beltStrength: 0.2, beltShards: 0.6, crackStrength: 0.7, cloudCover: 0.78, cloudSoftness: 0.5, cloudColor: 0xa06a58, cloudShade: 0x33262a, cirrusCover: 0, seaColor: 0x6e4a40, seaShadeColor: 0x2a2022 },
      atmosphere: { fogTop: 26, scatterColor: 0x84604f, scatterLevel: 0.38, sunBoost: 0.06, beamStrength: 0.8, cloudShadow: 0.05, emberAmount: 1 },
      post: { exposure: 2.4, vignetteDarkness: 0.36, gradeShadow: 0x807a78 },
    }),
  },
  domeGarden: {
    epic: 'pollen',
    look: variant(GARDEN_LOOK, 'pollen', '花粉潮', {
      lighting: { hemiSky: 0xc4cdb0, hemiGround: 0x8c8868, hemiIntensity: 1.5, sunColor: 0xffe2a0, sunIntensity: 2.4, sunAzimuth: 306, sunElevation: 36 },
      sky: { zenith: 0x6c9490, horizon: 0xecdc9e, ground: 0xb8b488, gradientPower: 0.44, bandColor: 0xffe69a, bandStrength: 0.34, bandSharpness: 6, fogColor: 0xc0ba90, fogDensity: 0.0056, structureColor: 0x7f8a68, structureHazeLow: 0.76, structureHazeHigh: 0.42, sunGlow: 0.65, sunGlowPower: 5, planetStrength: 0.7, planetHaze: 0.34, beltStrength: 0.22, cloudCover: 0.4, cloudColor: 0xfff0c0, cloudShade: 0x98a288, seaColor: 0xefe4b4, seaShadeColor: 0x9ca27e, crackStrength: 0.7 },
      atmosphere: { fogTop: 18, fogDensity: 0.0052, scatterColor: 0xcdc496, sunBoost: 0.2, beamStrength: 1.3, cloudShadow: 0.1, pollenAmount: 1 },
      post: { gradeShadow: 0x7a8272, gradeHighlight: 0x8a836c },
    }),
  },
};

/** 這個種子有沒有抽中史詩天候（獨立的雜湊，不動遊戲亂數，也不影響一般天候的抽選）。 */
export function missionEpic(biome: string, seed: number): EpicWeatherId | undefined {
  if (!Object.hasOwn(EPIC_LOOKS, biome)) return undefined;
  return new Rng(hashSeed(`epic:${biome}:${seed >>> 0}`)).float() < EPIC_WEATHER.chance ? EPIC_LOOKS[biome]!.epic : undefined;
}

/** 關卡實際使用的色調檔：抽中史詩天候時用它，否則是一般天候（data.look）。沒有指定時 undefined。 */
export function levelLook(data: { biome?: string; look?: string; epic?: EpicWeatherId } | null | undefined): string | undefined {
  const e = data?.epic && data.biome ? EPIC_LOOKS[data.biome] : undefined;
  return e && e.epic === data!.epic ? e.look.id : data?.look;
}

/** 這張任務地圖的色調檔 id（生態區未登記時 undefined）。 */
export function missionLook(biome: string, seed: number): string | undefined {
  const list = Object.hasOwn(BIOME_LOOKS, biome) ? BIOME_LOOKS[biome]! : [];
  if (list.length === 0) return undefined;
  return list[hashSeed(`look:${biome}:${seed >>> 0}`) % list.length]!.id;
}

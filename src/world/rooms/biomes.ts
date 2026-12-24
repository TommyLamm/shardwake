// 生態區（M4-03）：LevelData.biome → 色調檔、遠景、列車、環境音。第一個是「晴空市區」；M5-04 的新生態區在這裡登記。
// 數值（遠景、列車、環境音的音量與間隔）都在設定物件裡，調參面板「房間模組/遠景」「房間模組/環境音」可調。
import type { DecorItem, LevelLabel, LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';
import { COOLANT_AMBIENCE, COOLANT_TRAINS } from '@/world/rooms/coolantCore/ambience';
import { COOLANT_BACKDROP, coolantBackdrop } from '@/world/rooms/coolantCore/backdrop';
import { FORGE_AMBIENCE, FORGE_TRAINS } from '@/world/rooms/forgeWorks/ambience';
import { FORGE_BACKDROP, forgeBackdrop } from '@/world/rooms/forgeWorks/backdrop';
import { GARDEN_AMBIENCE, GARDEN_TRAINS } from '@/world/rooms/domeGarden/ambience';
import { GARDEN_BACKDROP, gardenBackdrop } from '@/world/rooms/domeGarden/backdrop';
import { SKY_CITY_BACKDROP, skyCityBackdrop } from '@/world/rooms/skyCity/backdrop';

export interface BiomeAmbienceConfig {
  /** 循環的風聲（音量 0–1）。 */
  windGain: number;
  /** 列車經過聲：與聽者距離小於這個值才播放（m）、音量（dB）。 */
  trainRange: number;
  trainGainDb: number;
  /** 遠處的風鈴與廣播：間隔範圍（s）與音量（dB）。 */
  chimeMin: number;
  chimeMax: number;
  chimeGainDb: number;
  announceMin: number;
  announceMax: number;
  announceGainDb: number;
  /** 一次性環境音的發聲位置離聽者的距離（m，3D 聲像）。 */
  emitterDistance: number;
}

export interface TrainConfig {
  /** 車廂長、寬、高（m）、車廂間距（m）。 */
  carLength: number;
  carWidth: number;
  carHeight: number;
  carGap: number;
  /** 一列車走完全程後，下一班出現前的空檔（s）。 */
  headway: number;
}

/** 生態區 ID（M5-04 起固定，寫進存檔）。domeGarden 在 M5-04c 登記；登記之前不出現在介面上。 */
export type BiomeId = 'skyCity' | 'coolantCore' | 'forgeWorks' | 'domeGarden';

export const DEFAULT_BIOME: BiomeId = 'skyCity';

/** 環境音 id（SOUND_DEFS；null = 不播放）：循環底噪、列車循環、兩種隨機的一次性音效。 */
export interface BiomeSounds {
  wind: string;
  train: string;
  chime: string | null;
  announce: string | null;
}

export interface BiomeDef {
  id: string;
  label: string;
  /** 色調檔 id（LOOK_PROFILES）。 */
  look: string;
  ambience: BiomeAmbienceConfig;
  trains: TrainConfig;
  sounds: BiomeSounds;
  /** 列車的車身與車窗材質 id。 */
  trainMaterials: { body: string; band: string };
  /** 遠景（範圍 = 關卡的水平範圍）。 */
  backdrop(area: { min: [number, number]; max: [number, number]; /** 主角房間的中心（地面）：遠景地標對準它。 */ focus?: Vec3Tuple }): { primitives: LevelPrimitive[]; labels: LevelLabel[]; trainLines: TrainLine[]; decor?: DecorItem[] };
}

export const SKY_CITY_AMBIENCE: BiomeAmbienceConfig = {
  windGain: 0.55,
  trainRange: 260,
  trainGainDb: -2,
  chimeMin: 14,
  chimeMax: 30,
  chimeGainDb: -6,
  announceMin: 32,
  announceMax: 64,
  announceGainDb: -8,
  emitterDistance: 45,
};

export const SKY_CITY_TRAINS: TrainConfig = {
  carLength: 14,
  carWidth: 3.2,
  carHeight: 2.8,
  carGap: 0.8,
  headway: 7,
};

export const SKY_CITY_BIOME: BiomeDef = {
  id: 'skyCity',
  label: '晴空市區',
  look: 'skyCity',
  ambience: SKY_CITY_AMBIENCE,
  trains: SKY_CITY_TRAINS,
  sounds: { wind: 'amb.city.wind', train: 'amb.city.train', chime: 'amb.city.chime', announce: 'amb.city.pa' },
  trainMaterials: { body: 'cityTrain', band: 'lampWarm' },
  backdrop: (area) => skyCityBackdrop(area, SKY_CITY_BACKDROP),
};

export const COOLANT_BIOME: BiomeDef = {
  id: 'coolantCore',
  label: '冷卻核心',
  look: 'coolantCore',
  ambience: COOLANT_AMBIENCE,
  trains: COOLANT_TRAINS,
  sounds: { wind: 'amb.coolant.hum', train: 'amb.coolant.flow', chime: 'amb.coolant.crack', announce: 'amb.coolant.vent' },
  trainMaterials: { body: 'coolTank', band: 'lampWarm' },
  backdrop: (area) => coolantBackdrop(area, COOLANT_BACKDROP),
};

export const FORGE_BIOME: BiomeDef = {
  id: 'forgeWorks',
  label: '熔爐工區',
  look: 'forgeWorks',
  ambience: FORGE_AMBIENCE,
  trains: FORGE_TRAINS,
  sounds: { wind: 'amb.forge.roar', train: 'amb.forge.cart', chime: 'amb.forge.clang', announce: 'amb.forge.alarm' },
  trainMaterials: { body: 'forgeMachine', band: 'glowMolten' },
  backdrop: (area) => forgeBackdrop(area, FORGE_BACKDROP),
};

export const GARDEN_BIOME: BiomeDef = {
  id: 'domeGarden',
  label: '穹頂花園',
  look: 'domeGarden',
  ambience: GARDEN_AMBIENCE,
  trains: GARDEN_TRAINS,
  sounds: { wind: 'amb.garden.breeze', train: 'amb.garden.tram', chime: 'amb.garden.bird', announce: 'amb.garden.sprinkler' },
  trainMaterials: { body: 'gardenDeck', band: 'lampWarm' },
  backdrop: (area) => gardenBackdrop(area, GARDEN_BACKDROP),
};

export const BIOMES: Readonly<Record<string, BiomeDef>> = {
  skyCity: SKY_CITY_BIOME,
  coolantCore: COOLANT_BIOME,
  forgeWorks: FORGE_BIOME,
  domeGarden: GARDEN_BIOME,
};

/** 已登記、可以選擇的生態區（任務終端的順序）。 */
export const BIOME_IDS: readonly string[] = Object.keys(BIOMES);

export function isBiome(id: unknown): id is string {
  return typeof id === 'string' && Object.hasOwn(BIOMES, id);
}

export function biomeOf(id: string | undefined | null): BiomeDef | null {
  return isBiome(id) ? BIOMES[id]! : null;
}

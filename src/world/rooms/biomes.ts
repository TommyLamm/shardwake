// 生態區（M4-03）：LevelData.biome → 色調檔、遠景、列車、環境音。第一個是「晴空市區」；M5-04 的新生態區在這裡登記。
// 數值（遠景、列車、環境音的音量與間隔）都在設定物件裡，調參面板「房間模組/遠景」「房間模組/環境音」可調。
import type { LevelLabel, LevelPrimitive } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';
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

export interface BiomeDef {
  id: string;
  label: string;
  /** 色調檔 id（LOOK_PROFILES）。 */
  look: string;
  ambience: BiomeAmbienceConfig;
  trains: TrainConfig;
  /** 遠景（範圍 = 關卡的水平範圍）。 */
  backdrop(area: { min: [number, number]; max: [number, number] }): { primitives: LevelPrimitive[]; labels: LevelLabel[]; trainLines: TrainLine[] };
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
  backdrop: (area) => skyCityBackdrop(area, SKY_CITY_BACKDROP),
};

export const BIOMES: Readonly<Record<string, BiomeDef>> = {
  skyCity: SKY_CITY_BIOME,
};

export function biomeOf(id: string | undefined | null): BiomeDef | null {
  return id ? (BIOMES[id] ?? null) : null;
}

// 冷卻核心的環境音與管道艙設定（M5-04a）：循環的機組低鳴、冷卻液流動（跟著管道艙移動）、冰裂聲與遠處的洩壓聲。
// 調參面板「冷卻核心/環境音」「冷卻核心/管道艙」可調。
import type { BiomeAmbienceConfig, TrainConfig } from '@/world/rooms/biomes';

export const COOLANT_AMBIENCE: BiomeAmbienceConfig = {
  windGain: 0.5,
  trainRange: 200,
  trainGainDb: -4,
  chimeMin: 9,
  chimeMax: 22,
  chimeGainDb: -7,
  announceMin: 20,
  announceMax: 44,
  announceGainDb: -9,
  emitterDistance: 38,
};

/** 沿管線移動的冷卻液艙（沿用列車的 InstancedMesh）。 */
export const COOLANT_TRAINS: TrainConfig = {
  carLength: 6,
  carWidth: 2.6,
  carHeight: 2.4,
  carGap: 3,
  headway: 5,
};
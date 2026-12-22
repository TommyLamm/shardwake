// 穹頂花園的環境音與接駁車設定（M5-04c）：循環的林間風、接駁車、鳥鳴與遠處的灑水。調參面板「穹頂花園/環境音」「穹頂花園/接駁車」可調。
import type { BiomeAmbienceConfig, TrainConfig } from '@/world/rooms/biomes';

export const GARDEN_AMBIENCE: BiomeAmbienceConfig = {
  windGain: 0.5,
  trainRange: 220,
  trainGainDb: -6,
  chimeMin: 5,
  chimeMax: 14,
  chimeGainDb: -8,
  announceMin: 16,
  announceMax: 38,
  announceGainDb: -10,
  emitterDistance: 32,
};

/** 溫室之間的接駁車（沿用列車的 InstancedMesh）。 */
export const GARDEN_TRAINS: TrainConfig = {
  carLength: 8,
  carWidth: 2.8,
  carHeight: 2.6,
  carGap: 1,
  headway: 8,
};

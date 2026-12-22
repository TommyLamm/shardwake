// 熔爐工區的環境音與料斗車設定（M5-04b）：循環的爐火低吼、料斗車的滾輪聲（跟著車移動）、遠處的鍛打與警鈴。
// 調參面板「熔爐工區/環境音」「熔爐工區/料斗車」可調。
import type { BiomeAmbienceConfig, TrainConfig } from '@/world/rooms/biomes';

export const FORGE_AMBIENCE: BiomeAmbienceConfig = {
  windGain: 0.5,
  trainRange: 180,
  trainGainDb: -5,
  chimeMin: 7,
  chimeMax: 18,
  chimeGainDb: -8,
  announceMin: 26,
  announceMax: 54,
  announceGainDb: -10,
  emitterDistance: 42,
};

/** 沿高架軌道移動的鑄料斗車（沿用列車的 InstancedMesh）。 */
export const FORGE_TRAINS: TrainConfig = {
  carLength: 4,
  carWidth: 2.6,
  carHeight: 2.2,
  carGap: 5,
  headway: 4,
};

// 聖林的空氣（M7-12）：樹下緩緩飄落的花粉、花與菌叢上方的飛蟲、水邊的濕霧，以及花苞彈射時甩出的花粉。
// 前三種是 P3 的裝飾，預算不足時最先消失；沒有判定、不發光，低畫質全部不畫（填色），中畫質沒有飛蟲。何時、在哪裡播放見 fx/GardenAir.ts。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const AIR = { owner: 'neutral', element: 'corrosive', priority: 'P3', merge: false } as const;

/** 一團的半徑（m）。 */
export const GARDEN_SCALE = 3;
/** 濕霧頂端的高度上限（m；scale = GARDEN_SCALE 時）：不能擋住敵人的上半身。 */
export const DEW_MAX_HEIGHT = 0.6;

export const GARDEN_AIR_RECIPES: readonly VfxRecipe[] = [
  {
    ...AIR, id: 'air.pollen', name: '飄落的花粉', radius: 1, duration: 'hold',
    phases: {
      burst: { layers: [{ flipbook: 'smoke', matter: 'pollen', loop: true, count: 18, size: [0.005, 0.004], area: [0.1, 1.2], height: [0.3, 1.5], rise: -0.35, out: 0.12, life: 10, motion: true, min: 'medium' }] },
      end: { layers: [{ flipbook: 'smoke', matter: 'pollen', count: 5, size: [0.005, 0.003], area: [0.1, 1.2], height: [0.3, 1.2], rise: -0.06, life: 1.4, motion: true, secondary: true, min: 'medium' }] },
    },
  },
  {
    ...AIR, id: 'air.gnats', name: '飛蟲', radius: 1, duration: 'hold',
    phases: {
      burst: { layers: [{ flipbook: 'smoke', matter: 'soot', loop: true, count: 9, size: [0.0035, 0.0035], area: [0, 0.35], height: [0.35, 0.65], rise: 0.12, out: 0.22, life: 2.6, motion: true, min: 'high' }] },
      end: { layers: [{ flipbook: 'smoke', matter: 'soot', count: 3, size: [0.0035, 0.002], area: [0, 0.35], height: [0.35, 0.65], rise: 0.1, out: 0.3, life: 0.8, motion: true, secondary: true, min: 'high' }] },
    },
  },
  {
    ...AIR, id: 'air.dew', name: '水邊的濕霧', radius: 1, duration: 'hold',
    phases: {
      burst: { layers: [{ flipbook: 'mist', count: 12, size: [0.11, 0.13], area: [0.1, 1], height: [0.01, 0.04], out: 0.1, life: 8, alpha: 0.2, min: 'medium' }] },
      end: { layers: [{ flipbook: 'mist', loop: false, count: 5, size: [0.11, 0.13], area: [0.2, 1], height: [0.01, 0.03], out: 0.1, life: 1.2, alpha: 0.12, secondary: true, min: 'medium' }] },
    },
  },
  {
    id: 'hazard.vine.pollen', name: '花苞甩出的花粉', owner: 'neutral', element: 'corrosive', priority: 'P2', merge: false, radius: 1,
    phases: {
      burst: {
        layers: [
          { flipbook: 'smoke', matter: 'pollen', count: 9, size: [0.12, 0.42], area: [0.2, 0.8], height: [0.05, 0.3], rise: 0.9, out: 0.35, rush: 0.4, life: 0.9, alpha: 0.34, min: 'medium' },
          { flipbook: 'smoke', matter: 'pollen', count: 16, size: [0.02, 0.012], area: [0.1, 0.9], height: [0.1, 0.5], rise: 1.8, out: 0.8, life: 1.3, secondary: true, motion: true },
        ],
      },
    },
  },
];

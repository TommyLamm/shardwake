// 熔爐工區的空氣與鍛錘的塵（M7-11）：熔融上方緩緩升起的餘燼、貼地的低矮黑煙、錘頭砸下時往外推的塵。
// 餘燼與黑煙是 P3 的裝飾，預算不足時最先消失；沒有判定，低畫質全部不畫（填色），中畫質沒有黑煙。何時、在哪裡播放見 fx/HeatAir.ts。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const AIR = { owner: 'neutral', priority: 'P3', merge: false } as const;

/** 黑煙頂端的高度上限（m；scale = HEAT_SCALE 時）：不能擋住敵人的上半身。 */
export const SOOT_MAX_HEIGHT = 0.8;
/** 一團的半徑（m）。 */
export const HEAT_SCALE = 3;

export const HEAT_AIR_RECIPES: readonly VfxRecipe[] = [
  {
    ...AIR, id: 'air.ember', name: '升起的餘燼', element: 'thermal', radius: 1, duration: 'hold',
    phases: {
      burst: { layers: [{ flipbook: 'flame', loop: true, count: 12, size: [0.012, 0.004], area: [0.1, 1], height: [0.02, 0.12], rise: 0.95, out: 0.12, life: 4.2, glow: 0.7, motion: true, min: 'medium' }] },
      end: { layers: [{ flipbook: 'flame', loop: false, count: 4, size: [0.01, 0.003], area: [0.1, 1], height: [0.1, 0.5], rise: 0.3, life: 0.9, glow: 0.5, motion: true, secondary: true, min: 'medium' }] },
    },
  },
  {
    ...AIR, id: 'air.soot', name: '貼地的黑煙', element: 'kinetic', radius: 1, duration: 'hold',
    phases: {
      burst: { layers: [{ flipbook: 'smoke', matter: 'soot', loop: true, count: 6, size: [0.08, 0.15], area: [0.5, 1.05], height: [0.02, 0.05], rise: 0.02, out: 0.14, life: 5, alpha: 0.22, motion: true, min: 'high' }] },
      end: { layers: [{ flipbook: 'smoke', matter: 'soot', count: 3, size: [0.1, 0.15], area: [0.5, 1], height: [0.02, 0.06], rise: 0.02, life: 1.2, alpha: 0.14, motion: true, secondary: true, min: 'high' }] },
    },
  },
  {
    id: 'hazard.press.dust', name: '鍛錘的塵', owner: 'neutral', element: 'kinetic', priority: 'P2', merge: false, radius: 1,
    phases: {
      burst: {
        layers: [
          { flipbook: 'smoke', matter: 'dust', count: 12, size: [0.16, 0.42], area: [0.95, 1.1], height: [0.02, 0.1], rise: 0.12, out: 0.7, rush: 0.35, life: 1.1, alpha: 0.42, min: 'medium' },
          { shard: 'metal', count: 8, sizeM: [0.03, 0.07], reach: [0.5, 1.4], area: [0.9, 1], pitch: [12, 40], life: 0.7, secondary: true, motion: true },
        ],
      },
    },
  },
];

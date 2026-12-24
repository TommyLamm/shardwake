// 冷卻核心的空氣（M7-10）：貼地的冷霧、緩慢飄落的霜晶、呼出的白氣。全部是 P3 的裝飾，預算不足時最先消失；不發光、沒有判定。低畫質全部不畫（填色約 0.4 ms），中畫質沒有霜晶。
// 何時、在哪裡播放見 fx/ColdAir.ts。敵方與機關的預警畫在所有特效之後，所以不會被霧蓋住。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const AIR = { owner: 'neutral', element: 'cryo', priority: 'P3', merge: false } as const;

/** 冷霧頂端的高度上限（m；scale = FOG_SCALE 時）。 */
export const FOG_MAX_HEIGHT = 0.6;
/** 一團冷霧的半徑（m）。 */
export const FOG_SCALE = 3.2;

export const COLD_AIR_RECIPES: readonly VfxRecipe[] = [
  {
    ...AIR, id: 'air.fog', name: '貼地冷霧', radius: 1, duration: 'hold',
    phases: {
      burst: { layers: [{ flipbook: 'mist', count: 20, size: [0.11, 0.13], area: [0.1, 1], height: [0.01, 0.03], out: 0.1, life: 7, alpha: 0.62, min: 'medium' }] },
      end: { layers: [{ flipbook: 'mist', loop: false, count: 8, size: [0.11, 0.13], area: [0.2, 1], height: [0.01, 0.03], out: 0.1, life: 1.2, alpha: 0.36, secondary: true, min: 'medium' }] },
    },
  },
  {
    ...AIR, id: 'air.frost', name: '飄落的霜晶', radius: 1, duration: 'hold',
    phases: {
      burst: { layers: [{ flipbook: 'smoke', matter: 'ice', loop: true, count: 26, size: [0.0035, 0.0022], area: [0.12, 1], height: [0.1, 0.75], rise: -0.22, out: 0.06, life: 9, motion: true, min: 'high' }] },
      end: { layers: [{ flipbook: 'smoke', matter: 'ice', count: 6, size: [0.0035, 0.002], area: [0.12, 1], height: [0.1, 0.6], rise: -0.05, life: 1.4, motion: true, secondary: true, min: 'high' }] },
    },
  },
  {
    ...AIR, id: 'air.breath', name: '呼出的白氣', radius: 1,
    phases: { burst: { layers: [{ flipbook: 'smoke', matter: 'steam', count: 3, size: [0.03, 0.13], area: [0, 0.03], rise: 0.34, out: 0.05, life: 1.3, alpha: 0.16, min: 'medium', motion: true }] } },
  },
];

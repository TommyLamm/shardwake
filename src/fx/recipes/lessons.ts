// 識別教學的敵方危險圈（M7-13）：配方庫裡還沒有敵方的特效（敵人的預警由 M7-19 換成配方），先用同樣的圖層排出「尖齒邊框＋填滿」。
// 己方晶紋環直接播放 demo.glyphRing。M7-19 做好正式的危險圈後，把 tools/TrainingLessons.ts 的 id 換掉並刪除這一份。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

export const LESSON_THREAT: VfxRecipe = {
  id: 'lesson.threat',
  name: '識別教學・敵方危險圈',
  owner: 'enemy',
  element: 'threat',
  priority: 'P0',
  radius: 'gameplay',
  duration: 'hold',
  phases: {
    burst: {
      layers: [
        { ring: 'teeth', frame: true, r: 1, width: 0.36, glow: 2, life: 'hold' },
        { ground: 'fill', r: 1, glow: 1.2, life: 'hold' },
      ],
    },
    end: { layers: [{ ring: 'line', r: [1, 0.9], grow: 0.25, glow: 1.6, life: 0.3 }] },
  },
};

export const LESSON_RECIPES: readonly VfxRecipe[] = [LESSON_THREAT];

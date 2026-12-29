// 掉落物的陪襯（M7-20）：光柱、光圈與本體由 fx/LootBeam.ts、loot/GroundVisuals.ts 畫，這裡只有落地揚起的塵。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

export const LOOT_RECIPES: readonly VfxRecipe[] = [
  {
    // 史詩以上落地：塵往外推、幾粒石屑。+Y = 上。
    id: 'loot.land',
    name: '史詩以上落地的塵',
    owner: 'neutral',
    element: 'kinetic',
    priority: 'P3',
    radius: 1,
    merge: false,
    phases: {
      burst: {
        layers: [
          { flipbook: 'smoke', matter: 'dust', count: 7, size: [0.2, 0.62], area: [0.25, 0.5], height: [0.05, 0.16], out: 1.2, rush: 0.3, life: 0.8, alpha: 0.5 },
          { shard: 'stone', count: 6, sizeM: [0.02, 0.05], reach: [0.5, 1.4], pitch: [25, 60], life: 0.6, secondary: true, motion: true },
        ],
      },
    },
  },
];

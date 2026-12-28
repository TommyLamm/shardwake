// 所有特效配方（M7-06）：一個系統一個檔案，在這裡集中註冊。新增配方時三個地方都要登記，見 docs/plans/M7-06 的「給後續計畫」：
//   1. 這裡的 VFX_RECIPES   2. fx/language/bindings.ts（對照表）   3. tools/vfxEffects.ts（展示台的節目表）
import { BOSS_RECIPES } from '@/fx/recipes/boss';
import { COLD_AIR_RECIPES } from '@/fx/recipes/coldAir';
import { DEMO_RECIPES } from '@/fx/recipes/demo';
import { ELEMENT_RECIPES } from '@/fx/recipes/elements';
import { GRENADE_RECIPES } from '@/fx/recipes/grenades';
import { GARDEN_AIR_RECIPES } from '@/fx/recipes/gardenAir';
import { HEAT_AIR_RECIPES } from '@/fx/recipes/heatAir';
import { IMPACT_RECIPES } from '@/fx/recipes/impacts';
import { KILL_RECIPES } from '@/fx/recipes/kills';
import { LAYER_RECIPES } from '@/fx/recipes/layers';
import { LESSON_RECIPES } from '@/fx/recipes/lessons';
import { MOVEMENT_RECIPES } from '@/fx/recipes/movement';
import { OVERDRIVE_RECIPES } from '@/fx/recipes/overdrives';
import { VENT_RECIPES } from '@/fx/recipes/vents';
import { WARDEN_RECIPES } from '@/fx/recipes/wardens';
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

export const VFX_RECIPES: readonly VfxRecipe[] = [...DEMO_RECIPES, ...GRENADE_RECIPES, ...OVERDRIVE_RECIPES, ...VENT_RECIPES, ...COLD_AIR_RECIPES, ...HEAT_AIR_RECIPES, ...GARDEN_AIR_RECIPES, ...LESSON_RECIPES, ...WARDEN_RECIPES, ...BOSS_RECIPES, ...LAYER_RECIPES, ...ELEMENT_RECIPES, ...KILL_RECIPES, ...IMPACT_RECIPES, ...MOVEMENT_RECIPES];

// 防禦層的命中與擊破（M7-17）。命中類的 radius 是 1，由 CombatFx 以 scale 傳公尺數；+Y = 命中面的法線。
//
// 分辨靠形狀，不靠顏色：
//   護盾 六角格往外盪開、破裂成六角薄片　　裝甲 一束直的金屬火花與刮痕、破裂時甲片落地（EnemyVisuals.breakLayer）
//   機體 黑油加一小截短路的電光　　　　　　弱點 琥珀菱形碎晶加一圈細環　　擋下 灰白的盾形輪廓，碎屑往外彈開
// 命中特效很小、很短（≤ 0.35 s）：機槍連射時一次只有兩三個同時存在。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const PLAYER = { owner: 'player', priority: 'P2' } as const;

/** 護盾命中：六角漣漪（外殼上的大漣漪由 EnemyVisuals 畫）。 */
export const SHIELD_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'layer.shield',
  name: '護盾命中',
  element: 'shield',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { ring: 'hex', facing: 'air', pos: [0, 0.06, 0], r: [0.3, 1], grow: 0.16, width: 0.13, glow: 2.6, life: 0.28 },
        { shard: 'hex', count: 4, sizeM: [0.03, 0.06], reach: [0.5, 1.3], pitch: [25, 70], glow: 1.8, life: 0.35, secondary: true, motion: true },
      ],
    },
  },
};

/** 護盾破裂：六角薄片往外飛，外殼從此消失。scale = 身體的半高。 */
export const SHIELD_BREAK: VfxRecipe = {
  ...PLAYER,
  id: 'layer.shield.break',
  name: '護盾破裂',
  element: 'shield',
  radius: 1,
  merge: false,
  phases: {
    burst: {
      layers: [
        { ring: 'hex', facing: 'camera', r: [0.3, 1.15], grow: 0.2, width: 0.26, glow: 2.2, life: 0.26, alpha: 0.7 },
        { shard: 'hex', count: 30, sizeM: [0.08, 0.22], area: [0.4, 0.7], height: [-0.6, 0.7], reach: [0.6, 1.7], pitch: [-15, 40], glow: 2, life: 0.55, motion: true },
        { light: 26, lightM: 6, life: 0.16, flash: true },
      ],
    },
  },
};

/** 裝甲命中：貼著甲面一圈直的火花（星形）、沿法線一束，加幾片彈開的金屬片。 */
export const ARMOR_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'layer.armor',
  name: '裝甲命中',
  element: 'armor',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { ribbon: 'streak', role: 'aegis', path: 'radial', count: 9, reach: [0.12, 1.25], height: [0.06, 0.2], width: 0.05, grow: 0.07, tail: 0.6, glow: 3.8, life: 0.2 },
        { ribbon: 'streak', role: 'aegis', path: 'up', count: 4, reach: [0.02, 0.75], height: [0, 1.05], width: 0.03, grow: 0.09, tail: 0.45, glow: 3.6, life: 0.17, secondary: true },
        { shard: 'metal', count: 5, sizeM: [0.07, 0.15], reach: [0.7, 1.8], pitch: [20, 70], life: 0.6, motion: true },
      ],
    },
  },
};

/** 裝甲破裂：火花往四周噴、一圈塵。整片的甲由 EnemyVisuals 掉落。 */
export const ARMOR_BREAK: VfxRecipe = {
  ...PLAYER,
  id: 'layer.armor.break',
  name: '裝甲破裂',
  element: 'armor',
  radius: 1,
  merge: false,
  phases: {
    burst: {
      layers: [
        { ribbon: 'streak', role: 'aegis', path: 'radial', count: 16, reach: [0.25, 1.35], height: [0, 0.35], width: 0.035, grow: 0.13, tail: 0.4, glow: 3.6, life: 0.24 },
        { shard: 'metal', count: 16, sizeM: [0.05, 0.14], area: [0.2, 0.5], height: [-0.4, 0.5], reach: [0.6, 1.7], pitch: [0, 45], life: 1.2, secondary: true, motion: true },
        { flipbook: 'smoke', matter: 'dust', count: 5, size: [0.16, 0.34], area: [0.2, 0.45], height: [-0.3, 0.3], out: 0.5, rush: 0.25, life: 0.45, alpha: 0.5 },
        { light: 22, lightM: 6, life: 0.12, flash: true },
      ],
    },
  },
};

/** 機體命中：黑油往外濺，夾一小截短路的火花。 */
export const HULL_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'layer.hull',
  name: '機體命中',
  element: 'kinetic',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { shard: 'drop', count: 10, sizeM: [0.05, 0.13], reach: [0.5, 1.6], pitch: [15, 70], glow: 0, life: 0.5 },
        { flipbook: 'smoke', matter: 'soot', count: 2, size: [0.35, 0.75], area: [0, 0.2], height: [0.1, 0.3], out: 0.4, rush: 0.08, life: 0.3, alpha: 0.75 },
        { shard: 'stone', count: 3, sizeM: [0.03, 0.07], reach: [0.6, 1.6], pitch: [20, 70], life: 0.5, secondary: true, motion: true },
        { ribbon: 'bolt', role: 'aegis', path: 'radial', count: 2, reach: [0.05, 0.5], height: [0.1, 0.25], width: 0.03, jitter: 0.12, glow: 2.4, life: 0.1, secondary: true },
      ],
    },
  },
};

/** 快要擊毀：機體冒煙、偶爾短路。 */
export const HULL_LOW: VfxRecipe = {
  ...PLAYER,
  id: 'layer.hull.low',
  name: '機體快破',
  element: 'kinetic',
  priority: 'P3',
  radius: 1,
  merge: false,
  phases: {
    burst: {
      layers: [
        { flipbook: 'smoke', matter: 'soot', count: 2, size: [0.12, 0.3], area: [0, 0.2], height: [0.1, 0.5], rise: 0.7, life: 0.9, alpha: 0.55 },
        { ribbon: 'bolt', role: 'aegis', path: 'radial', count: 2, reach: [0.12, 0.42], height: [0.1, 0.3], width: 0.02, jitter: 0.06, glow: 0.7, life: 0.1, flash: true },
      ],
    },
  },
};

/** 弱點：菱形碎晶往外，加一圈細環。 */
export const WEAK_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'hit.weak',
  name: '弱點命中',
  element: 'weak',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { ring: 'lock', facing: 'camera', pos: [0, 0.1, 0], r: [0.3, 0.72], grow: 0.1, width: 0.05, glow: 3, life: 0.22 },
        { ring: 'line', facing: 'camera', pos: [0, 0.1, 0], r: [0.4, 1], grow: 0.16, width: 0.035, glow: 2.6, life: 0.24 },
        { shard: 'crystal', count: 8, sizeM: [0.035, 0.09], reach: [0.7, 1.9], pitch: [20, 75], glow: 2.6, life: 0.5, motion: true },
      ],
    },
  },
};

/** 抗性：灰色的鈍環與幾點小火花，看得出「打得到但不划算」。 */
export const RESIST_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'hit.resist',
  name: '抗性命中',
  element: 'kinetic',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { ring: 'line', facing: 'camera', pos: [0, 0.1, 0], r: [0.34, 0.5], grow: 0.08, width: 0.1, glow: 0.22, life: 0.2, alpha: 0.6 },
        { shard: 'stone', count: 3, sizeM: [0.02, 0.045], reach: [0.3, 0.7], pitch: [20, 60], life: 0.35, secondary: true },
      ],
    },
  },
};

/** 擋下（正面能量盾、反射護盾、Boss 免疫；M7-20 沿用）：灰白盾形輪廓，碎屑沿表面彈開。 */
export const BLOCK_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'hit.block',
  name: '擋下',
  element: 'kinetic',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { ring: 'ward', facing: 'camera', pos: [0, 0.14, 0], r: [0.62, 0.8], grow: 0.08, width: 0.1, glow: 2.2, life: 0.32 },
        { ribbon: 'streak', path: 'radial', count: 5, reach: [0.45, 1.3], height: [0.1, 0.3], width: 0.025, grow: 0.09, tail: 0.4, glow: 2, life: 0.18 },
      ],
    },
  },
};

export const LAYER_RECIPES: readonly VfxRecipe[] = [SHIELD_HIT, SHIELD_BREAK, ARMOR_HIT, ARMOR_BREAK, HULL_HIT, HULL_LOW, WEAK_HIT, RESIST_HIT, BLOCK_HIT];

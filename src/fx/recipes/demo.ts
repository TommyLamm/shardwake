// 三個示範配方（M7-06）：之後每個特效的樣板，只在展示台播放。
// 共同的安排：預兆只給範圍（邊框 + 填滿）→ 爆發很短、很亮，中央 0.3 s 內清空 → 殘留是受光的物質（不發光），
// 主體壓低在地面與外圈，不擋準星 → 結束時收乾淨。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

/** 碎裂爆炸：動能。石塊往外拋、地面裂開、塵土往外推；沒有火球（沒有屬性就不發屬性色的光）。 */
export const SHATTER: VfxRecipe = {
  id: 'demo.shatter',
  name: '示範・碎裂爆炸',
  owner: 'player',
  element: 'kinetic',
  priority: 'P2',
  radius: 'gameplay',
  warn: 0.5,
  phases: {
    omen: {
      layers: [
        { ring: 'glyph', frame: true, r: 1, width: 0.42, spin: [0.25, -0.5], glow: 2, life: 'hold' },
        { ground: 'fill', r: 1, glow: 1.2, life: 'hold' },
      ],
    },
    burst: {
      layers: [
        { flipbook: 'blast', count: 1, size: [0.2, 0.5], pos: [0, 0.16, 0], glow: 4, life: 0.42, flash: true, role: 'thermal' },
        { ring: 'shock', r: [0.12, 1], grow: 0.24, width: 0.9, glow: 2.6, life: 0.34 },
        { ribbon: 'streak', path: 'radial', count: 14, reach: [0.1, 0.92], height: [0.02, 0.3], width: 0.05, grow: 0.16, tail: 0.45, glow: 4, life: 0.24 },
        { shard: 'stone', count: 34, sizeM: [0.07, 0.3], reach: [0.35, 0.95], pitch: [22, 68], life: 2.4, secondary: true },
        { shard: 'stone', count: 26, sizeM: [0.03, 0.09], reach: [0.5, 1], pitch: [12, 50], life: 1.5, secondary: true, motion: true },
        { flipbook: 'smoke', matter: 'dust', count: 16, size: [0.1, 0.28], area: [0.05, 0.25], height: [0.02, 0.08], out: 0.62, rise: 0.06, life: 1.4, alpha: 0.85 },
        { light: 90, lightM: 13, life: 0.3, flash: true },
        { distort: 'pulse', r: 1.15, strength: 0.7, life: 0.4 },
      ],
    },
    linger: {
      at: 0.08,
      layers: [
        { ground: 'scorch', r: 0.62, glow: 1, life: 5, alpha: 0.7 },
        { ground: 'crack', r: 0.92, grow: 0.12, glow: 2, life: 5 },
        { flipbook: 'smoke', matter: 'smoke', count: 5, size: [0.12, 0.24], area: [0.3, 0.72], height: [0.02, 0.1], out: 0.12, rise: 0.22, life: 2.6, at: 0.25, alpha: 0.5, secondary: true },
      ],
    },
  },
  reduced: {
    // 減少閃光：沒有火球與光，用較慢的衝擊環表示爆發。
    flash: {
      burst: {
        layers: [
          { ring: 'shock', r: [0.12, 1], grow: 0.4, width: 0.7, glow: 1.4, life: 0.55 },
          { shard: 'stone', count: 34, sizeM: [0.07, 0.3], reach: [0.35, 0.95], pitch: [22, 68], life: 2.4, secondary: true },
          { flipbook: 'smoke', matter: 'dust', count: 16, size: [0.1, 0.28], area: [0.05, 0.25], height: [0.02, 0.08], out: 0.62, rise: 0.06, life: 1.4, alpha: 0.85 },
        ],
      },
    },
  },
};

/** 冰霧：冷凍的範圍，持續到停止。冰柱圍在外圈、霧貼地流動、地面結霜。 */
export const MIST: VfxRecipe = {
  id: 'demo.mist',
  name: '示範・冰霧',
  owner: 'player',
  element: 'cryo',
  priority: 'P2',
  radius: 'gameplay',
  warn: 0.45,
  duration: 'hold',
  phases: {
    omen: {
      layers: [
        { ring: 'glyph', frame: true, r: 1, width: 0.42, spin: [0.25, -0.5], glow: 2, life: 'hold' },
        { ground: 'fill', r: 1, glow: 1, life: 'hold' },
      ],
    },
    burst: {
      layers: [
        { ring: 'glyph', frame: true, r: 1, width: 0.42, spin: [0.12, -0.25], glow: 1.6, life: 'hold' },
        { ground: 'frost', r: [0.15, 1], grow: 0.4, glow: 2, life: 'hold' },
        { shard: 'ice', count: 40, sizeM: [0.6, 1.8], reach: [0.7, 0.9], pitch: [62, 84], spike: true, glow: 0.8, life: 'hold' },
        { shard: 'ice', count: 14, sizeM: [0.25, 0.6], reach: [0.4, 0.68], pitch: [55, 82], spike: true, glow: 0.8, life: 'hold', secondary: true },
        { shard: 'ice', count: 24, sizeM: [0.03, 0.09], reach: [0.3, 1], pitch: [30, 70], life: 1, secondary: true, motion: true },
        { ring: 'shock', r: [0.1, 1], grow: 0.22, width: 0.8, glow: 3, life: 0.32, flash: true },
        { light: 36, lightM: 12, life: 0.45, flash: true },
        { flipbook: 'smoke', matter: 'steam', count: 7, size: [0.1, 0.26], area: [0.1, 0.3], height: [0.02, 0.06], out: 0.55, life: 0.9, alpha: 0.55, secondary: true },
      ],
    },
    linger: {
      at: 0.2,
      layers: [
        { flipbook: 'mist', count: 20, size: [0.24, 0.36], area: [0.25, 0.8], height: [0.05, 0.11], out: 0.1, life: 4, alpha: 0.9 },
        { light: 6, lightM: 10, life: 'hold', pos: [0, 0.3, 0] },
      ],
    },
    end: {
      layers: [
        { shard: 'ice', count: 30, sizeM: [0.05, 0.16], reach: [0.75, 1.05], pitch: [40, 80], life: 1.1, secondary: true, motion: true },
        { ground: 'frost', r: 1, glow: 1, life: 1.6, alpha: 0.7 },
        { ring: 'line', r: [1, 0.9], grow: 0.3, glow: 2, life: 0.35 },
      ],
    },
  },
};

/** 晶紋環：己方能量。展示環、刻度盤、殼與光柱怎麼搭配。 */
export const GLYPH_RING: VfxRecipe = {
  id: 'demo.glyphRing',
  name: '示範・晶紋環',
  owner: 'player',
  element: 'aegis',
  priority: 'P2',
  radius: 'gameplay',
  warn: 0.5,
  duration: 'hold',
  phases: {
    omen: {
      layers: [
        { ring: 'glyph', frame: true, r: 1, width: 0.5, spin: [0.5, -0.9], glow: 2.2, life: 'hold' },
        { ribbon: 'streak', path: 'spiral', count: 9, reach: [0.12, 0.96], height: [0.05, 0.25], width: 0.045, grow: 0.42, tail: 0.5, glow: 3, life: 0.5, motion: true },
      ],
    },
    burst: {
      layers: [
        { ring: 'glyph', frame: true, r: 1, width: 0.5, spin: [0.16, -0.3], glow: 2.2, life: 'hold' },
        { ring: 'dial', r: 0.78, width: 0.34, glow: 2, life: 'hold' },
        { shell: 'cylinder', r: [0.9, 0.985], height: 0.34, grow: 0.2, pattern: 'flow', glow: 0.75, life: 'hold', dissolve: true },
        { beam: 'lance', r: 0.09, height: 0.95, glow: 4, life: 0.26, flash: true },
        { ring: 'shock', r: [0.1, 1], grow: 0.22, width: 0.7, glow: 3, life: 0.32, flash: true },
        { shard: 'crystal', count: 22, sizeM: [0.04, 0.12], reach: [0.4, 0.95], pitch: [50, 82], glow: 2, life: 1.1, secondary: true, motion: true },
        { light: 34, lightM: 12, life: 0.4, flash: true },
      ],
    },
    linger: {
      at: 0.2,
      layers: [
        { ribbon: 'streak', path: 'up', count: 12, reach: [0.94, 0.94], height: [0.02, 0.6], width: 0.03, grow: 1.1, tail: 0.35, glow: 2, life: 1.3, secondary: true, motion: true },
        { light: 5, lightM: 10, life: 'hold', pos: [0, 0.35, 0] },
      ],
    },
    end: {
      layers: [
        { ring: 'line', r: [1, 0.2], grow: 0.35, glow: 2.4, life: 0.4 },
        { shard: 'crystal', count: 18, sizeM: [0.03, 0.09], reach: [0.7, 1.05], pitch: [35, 75], glow: 2, life: 0.8, secondary: true, motion: true },
        { ground: 'dust', r: 1, life: 1.2, alpha: 0.6 },
      ],
    },
  },
};

export const DEMO_RECIPES: readonly VfxRecipe[] = [SHATTER, MIST, GLYPH_RING];

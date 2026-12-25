// 守陵者的登場（M7-14）：地面敵人從石板裡升起——地面裂開、縫裡透出紅光、站定時揚起一圈塵；飛行敵人從頭上的傳送環落下。
// 只是登場的裝飾，沒有判定（P1）；預兆的秒數由呼叫端帶入 encounter:spawnWarn 的時間。原本的生成預警圈與光柱仍由 Telegraphs 畫，M7-19 統一轉換。
// 晶紋環是己方的形狀（VisualLanguage），所以敵方的「字形」用發光的裂紋，不用 glyph。石像本身由 ai/EnemyVisuals.ts 的 rise() 畫。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

/** 傳送環在落點上方的高度（m；EnemyVisuals 的飛行敵人從這裡落下）。 */
export const DESCEND_HEIGHT = 2.6;

const BASE = { owner: 'enemy', element: 'threat', priority: 'P1', merge: false, radius: 1 } as const;

export const WARDEN_RECIPES: readonly VfxRecipe[] = [
  {
    ...BASE, id: 'warden.rise', name: '守陵者・從石板升起', warn: 1.2,
    phases: {
      omen: {
        layers: [
          { ground: 'crack', r: [0.35, 1], grow: 0.7, glow: 1.5, life: 'hold' },
          { ring: 'line', r: [0.3, 0.92], grow: 0.7, width: 0.07, glow: 1.3, life: 'hold' },
          { flipbook: 'smoke', matter: 'dust', count: 5, size: [0.2, 0.55], area: [0.2, 0.7], height: [0, 0.1], rise: 0.35, out: 0.3, at: 0.35, life: 0.9, alpha: 0.3, secondary: true, min: 'medium' },
        ],
      },
      burst: {
        layers: [
          { ground: 'crack', r: 1, glow: 1.2, life: 0.6 },
          { flipbook: 'smoke', matter: 'dust', count: 7, size: [0.25, 0.75], area: [0.3, 0.8], height: [0, 0.1], rise: 0.3, out: 0.9, rush: 0.3, life: 0.9, alpha: 0.32, min: 'medium' },
          { shard: 'stone', count: 7, sizeM: [0.05, 0.12], reach: [0.5, 1.3], area: [0.3, 0.6], pitch: [25, 60], life: 0.8, secondary: true, motion: true },
        ],
      },
    },
  },
  {
    ...BASE, id: 'warden.descend', name: '守陵者・從傳送環落下', warn: 1.2,
    phases: {
      omen: {
        layers: [
          { ring: 'line', r: [0.15, 1], grow: 0.4, width: 0.1, glow: 1.5, facing: 'air', life: 'hold' },
          { ring: 'line', r: [0.1, 0.72], grow: 0.55, width: 0.05, glow: 1.3, facing: 'air', life: 'hold' },
        ],
      },
      burst: { layers: [{ ring: 'line', r: [1, 0.1], grow: 0.3, width: 0.08, glow: 1.3, facing: 'air', life: 0.35 }] },
    },
  },
];

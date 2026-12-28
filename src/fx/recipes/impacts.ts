// 子彈打在表面上的特效（M7-18）：八種材質外觀 + 能量面，由 fx/impactLooks.ts 的對照表選，彈孔由 Decals 畫。
//
// 單位：scale = 特效的大小（m；武器決定，WEAPON_FX_STYLES.impactScale），+Y = 表面的法線。
// 高射速的武器每秒播十幾次，所以每一個都很短（≤ 0.6 s）、最多一片煙；靠節奏累積，不靠單發的大小。
// 顏色是物質本身的顏色，不用威脅色；只有熔融、能量面會發光。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const IMPACT = { owner: 'player', element: 'kinetic', priority: 'P2', radius: 1 } as const;

export const IMPACT_RECIPES: readonly VfxRecipe[] = [
  {
    ...IMPACT,
    id: 'impact.stone',
    name: '命中・石',
    phases: {
      burst: {
        layers: [
          { flipbook: 'smoke', matter: 'dust', count: 2, size: [0.3, 0.85], area: [0, 0.15], height: [0.2, 0.7], rise: 0.6, rush: 0.09, life: 0.42, alpha: 0.75 },
          { shard: 'stone', count: 7, sizeM: [0.02, 0.06], reach: [0.8, 3], pitch: [25, 80], life: 0.55, motion: true },
        ],
      },
    },
  },
  {
    ...IMPACT,
    id: 'impact.metal',
    name: '命中・金屬',
    phases: {
      burst: {
        layers: [
          { ribbon: 'streak', role: 'weak', path: 'radial', count: 6, reach: [0.1, 1.8], height: [0.1, 0.9], width: 0.014, grow: 0.09, tail: 0.4, glow: 3, life: 0.2 },
          { shard: 'metal', count: 3, sizeM: [0.015, 0.035], reach: [1, 3.2], pitch: [15, 60], life: 0.5, secondary: true, motion: true },
          { flipbook: 'smoke', matter: 'soot', count: 1, size: [0.12, 0.4], height: [0.1, 0.2], rise: 0.6, life: 0.3, alpha: 0.4, secondary: true },
        ],
      },
    },
  },
  {
    ...IMPACT,
    id: 'impact.glass',
    name: '命中・玻璃',
    phases: {
      burst: {
        layers: [
          { shard: 'hex', role: 'cryo', count: 9, sizeM: [0.02, 0.055], reach: [0.7, 2.6], pitch: [10, 70], glow: 1.1, life: 0.6, motion: true },
          { ribbon: 'streak', role: 'aegis', path: 'radial', count: 5, reach: [0.2, 1.2], height: [0.02, 0.1], width: 0.01, grow: 0.05, tail: 0.7, glow: 2, life: 0.14 },
          { flipbook: 'smoke', matter: 'glass', count: 1, size: [0.2, 0.6], height: [0.1, 0.2], rise: 0.3, life: 0.28, alpha: 0.35, secondary: true },
        ],
      },
    },
  },
  {
    ...IMPACT,
    id: 'impact.ice',
    name: '命中・冰',
    phases: {
      burst: {
        layers: [
          { shard: 'ice', role: 'cryo', count: 8, sizeM: [0.03, 0.09], reach: [0.6, 2.2], pitch: [25, 75], glow: 0.35, life: 0.6, motion: true },
          { flipbook: 'smoke', matter: 'steam', count: 2, size: [0.35, 0.95], area: [0, 0.2], height: [0.1, 0.4], rise: 0.15, out: 0.35, rush: 0.1, life: 0.6, alpha: 0.6 },
        ],
      },
    },
  },
  {
    ...IMPACT,
    id: 'impact.water',
    name: '命中・水',
    phases: {
      burst: {
        layers: [
          { shard: 'drop', role: 'cryo', count: 10, sizeM: [0.03, 0.08], reach: [0.3, 1.6], pitch: [60, 88], glow: 0.7, life: 0.6, motion: true },
          { flipbook: 'smoke', matter: 'steam', count: 2, size: [0.16, 0.34], area: [0, 0.06], height: [0.08, 0.5], rise: 0.8, rush: 0.14, life: 0.36, alpha: 0.6 },
          { ring: 'line', facing: 'air', role: 'aegis', pos: [0, 0.05, 0], r: [0.2, 1.7], grow: 0.5, width: 0.05, glow: 0.8, life: 0.55 },
          { at: 0.12, ring: 'line', facing: 'air', role: 'aegis', pos: [0, 0.05, 0], r: [0.1, 1.1], grow: 0.45, width: 0.035, glow: 0.6, life: 0.45 },
        ],
      },
    },
  },
  {
    ...IMPACT,
    id: 'impact.plant',
    name: '命中・植物',
    phases: {
      burst: {
        layers: [
          { shard: 'hex', role: 'corrosive', count: 9, sizeM: [0.03, 0.075], reach: [0.5, 1.9], pitch: [15, 75], glow: 0.16, life: 0.75, motion: true },
          { shard: 'drop', role: 'corrosive', count: 5, sizeM: [0.02, 0.045], reach: [0.4, 1.2], pitch: [20, 65], glow: 0.5, life: 0.4 },
          // 草往外倒：貼著表面往四周的短條。
          { ribbon: 'streak', role: 'corrosive', path: 'radial', count: 9, reach: [0.1, 0.5], height: [0.03, 0.12], width: 0.022, grow: 0.1, tail: 0.9, glow: 0.14, life: 0.35, secondary: true },
        ],
      },
    },
  },
  {
    ...IMPACT,
    id: 'impact.molten',
    name: '命中・熔融',
    element: 'thermal',
    phases: {
      burst: {
        layers: [
          { shard: 'drop', count: 10, sizeM: [0.04, 0.11], reach: [0.4, 1.9], pitch: [45, 85], glow: 3, life: 0.65 },
          { flipbook: 'smoke', matter: 'soot', count: 1, size: [0.3, 0.8], height: [0.2, 0.4], rise: 0.9, life: 0.55, alpha: 0.55, secondary: true },
        ],
      },
    },
  },
  {
    ...IMPACT,
    id: 'impact.cloth',
    name: '命中・布',
    phases: {
      burst: {
        layers: [
          { flipbook: 'smoke', matter: 'dust', count: 1, size: [0.2, 0.6], height: [0.1, 0.3], rise: 0.35, life: 0.35, alpha: 0.5 },
          // 布往外盪開的波紋與飄下的線頭。
          { ring: 'line', facing: 'air', pos: [0, 0.06, 0], r: [0.15, 1.5], grow: 0.35, width: 0.09, glow: 0.14, life: 0.4, alpha: 0.5 },
          { ribbon: 'sweep', path: 'radial', count: 4, reach: [0.05, 0.6], height: [0.1, 0.5], width: 0.02, jitter: 0.2, grow: 0.2, tail: 0.6, glow: 0.2, life: 0.6, motion: true },
        ],
      },
    },
  },
  {
    ...IMPACT,
    id: 'impact.energy',
    name: '命中・能量面',
    element: 'interact',
    phases: {
      burst: {
        layers: [
          { ring: 'line', facing: 'air', pos: [0, 0.05, 0], r: [0.2, 1.3], grow: 0.16, width: 0.04, glow: 2.2, life: 0.24 },
          { shard: 'crystal', count: 4, sizeM: [0.02, 0.05], reach: [0.5, 1.6], pitch: [15, 65], glow: 2, life: 0.4, motion: true },
        ],
      },
    },
  },
  {
    // 霰彈在近距離：整片揚塵。scale = 1（m）。
    ...IMPACT,
    id: 'impact.dustSheet',
    name: '近距離揚塵',
    phases: {
      burst: {
        layers: [
          { flipbook: 'smoke', matter: 'dust', count: 6, size: [0.22, 0.6], area: [0.15, 0.7], height: [0.1, 0.35], rise: 0.45, out: 0.25, rush: 0.12, life: 0.65, alpha: 0.6 },
          { shard: 'stone', count: 10, sizeM: [0.015, 0.05], area: [0.1, 0.6], reach: [0.3, 1.1], pitch: [30, 80], life: 0.6, secondary: true, motion: true },
        ],
      },
    },
  },
  {
    // 軌道穿過東西：+Y = 朝射手，前後各噴一次。
    ...IMPACT,
    id: 'impact.pierce',
    name: '貫穿',
    element: 'aegis',
    phases: {
      burst: {
        layers: [
          { ribbon: 'streak', path: 'up', count: 5, reach: [0.02, 0.35], height: [0.05, 1.1], width: 0.026, grow: 0.07, tail: 0.5, glow: 3.2, life: 0.2 },
          { ribbon: 'streak', path: 'up', count: 7, reach: [0.02, 0.6], height: [-0.05, -1.9], width: 0.03, grow: 0.09, tail: 0.5, glow: 3.2, life: 0.26 },
          { ring: 'line', facing: 'air', r: [0.12, 0.85], grow: 0.14, width: 0.05, glow: 2.6, life: 0.26 },
          { at: 0.03, ring: 'line', facing: 'air', pos: [0, -0.7, 0], r: [0.1, 0.55], grow: 0.16, width: 0.035, glow: 1.8, life: 0.26 },
        ],
      },
    },
  },
  {
    // 傳說武器的晶紋全滿後那一次擊殺：碎晶從目標身上炸開、晶紋環收攏再放出。scale = m，+Y = 上。
    ...IMPACT,
    id: 'weapon.relic',
    name: '傳說擊殺的爆散',
    element: 'aegis',
    merge: false,
    phases: {
      burst: {
        layers: [
          { ring: 'glyph', facing: 'air', r: [0.25, 1], grow: 0.22, width: 0.2, glow: 2.8, life: 0.55, spin: [1.8, -1.2] },
          { at: 0.06, ring: 'line', facing: 'camera', r: [0.2, 1.25], grow: 0.3, width: 0.05, glow: 2.2, life: 0.4 },
          { shard: 'crystal', count: 26, sizeM: [0.05, 0.16], area: [0.05, 0.25], reach: [0.6, 1.9], pitch: [-25, 70], glow: 2.6, life: 0.9, motion: true },
          { ribbon: 'streak', path: 'radial', count: 9, reach: [0.15, 1.7], height: [0, 0.9], width: 0.05, grow: 0.14, tail: 0.5, glow: 3.2, life: 0.32 },
          { light: 30, lightM: 7, life: 0.28, flash: true },
        ],
      },
    },
  },
  {
    // 手砲擊發：腳邊的塵往外推。scale = 推多遠（m）。
    ...IMPACT,
    id: 'weapon.dustPush',
    name: '手砲推開的地塵',
    priority: 'P3',
    phases: {
      burst: {
        layers: [
          { flipbook: 'smoke', matter: 'dust', count: 9, size: [0.1, 0.32], area: [0.35, 0.5], height: [0.02, 0.06], out: 0.65, rush: 0.22, life: 0.6, alpha: 0.32 },
        ],
      },
    },
  },
];

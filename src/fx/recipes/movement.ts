// 移動技的特效（M7-18；由 fx/MovementFx.ts 播放）。
//
// 原則：全部在身後與腳下，畫面中央永遠乾淨；己方能量（象牙白、晶紋），可抓鉤的提示用 interact。
// 不要求光源（低、中畫質沒有位置，高畫質讓給戰鬥）。scale = 公尺；+Y 的意思每個配方寫在註解裡。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const MOVE = { owner: 'player', element: 'aegis', priority: 'P2', radius: 1, merge: false } as const;
const DUST = { ...MOVE, element: 'kinetic', priority: 'P3' } as const;

export const MOVEMENT_RECIPES: readonly VfxRecipe[] = [
  {
    // 起點：0.25 s 的晶紋環與殘影碎片。+Y = 上。
    ...MOVE,
    id: 'move.dash',
    name: '衝刺的起點',
    phases: {
      burst: {
        layers: [
          { ring: 'glyph', r: [0.55, 1.05], grow: 0.1, width: 0.26, glow: 1.9, life: 0.25 },
          { ring: 'line', r: [0.4, 1.4], grow: 0.22, width: 0.05, glow: 1.3, life: 0.25 },
          { shard: 'crystal', count: 9, sizeM: [0.03, 0.08], area: [0.1, 0.4], height: [0.1, 0.85], reach: [0.25, 0.7], pitch: [-20, 30], glow: 1.2, life: 0.35, motion: true },
        ],
      },
    },
  },
  {
    // 無敵時間：腳下跟著走的一圈光，長度 = MovementConfig.dashInvulnTime（呼叫端傳 duration）。
    ...MOVE,
    id: 'move.guard',
    name: '衝刺的無敵時間',
    sustained: true,
    duration: 0.1,
    phases: {
      burst: { layers: [{ ring: 'glyph', r: 0.8, width: 0.2, glow: 2.6, life: 'hold' }] },
      end: { layers: [{ ring: 'line', r: 0.8, width: 0.04, glow: 0.8, life: 0.1 }] },
    },
  },
  {
    // 地面塵被切開：+Y = 往旁邊（略朝上）。
    ...DUST,
    id: 'move.wake',
    name: '切開的地塵',
    phases: {
      burst: {
        layers: [{ flipbook: 'smoke', matter: 'dust', count: 2, size: [0.12, 0.42], area: [0, 0.15], height: [0.1, 0.35], rise: 0.8, rush: 0.2, life: 0.5, alpha: 0.42 }],
      },
    },
  },
  {
    // 踩碎一塊晶紋圓板，碎片往下落。+Y = 上。
    ...MOVE,
    id: 'move.doubleJump',
    name: '二段跳',
    phases: {
      burst: {
        layers: [
          { ring: 'glyph', facing: 'air', pos: [0, 0.14, 0], r: [0.4, 0.72], grow: 0.08, width: 0.3, glow: 1.9, life: 0.3 },
          { ring: 'line', facing: 'air', pos: [0, 0.14, 0], r: [0.5, 1.25], grow: 0.2, width: 0.05, glow: 1.3, life: 0.26 },
          { shard: 'crystal', count: 14, sizeM: [0.04, 0.11], area: [0.1, 0.65], reach: [0.2, 0.7], pitch: [-55, 5], glow: 1.1, life: 0.6, motion: true },
        ],
      },
    },
  },
  {
    // 一道短噴流：+Y = 噴出的方向（朝下）。每次很短，連續播放就是噴射，斷續播放就是燃料不足。
    ...MOVE,
    id: 'move.jet',
    name: '噴射',
    phases: {
      burst: {
        layers: [
          { ribbon: 'streak', path: 'up', count: 2, reach: [0.02, 0.07], height: [0.02, 0.62], width: 0.05, grow: 0.07, tail: 0.75, glow: 2.4, life: 0.13 },
          { flipbook: 'smoke', matter: 'steam', count: 1, size: [0.06, 0.26], height: [0.45, 0.6], rise: 0.55, life: 0.26, alpha: 0.28, secondary: true },
          { distort: 'heat', r: 0.5, strength: 0.25, life: 0.16 },
        ],
      },
    },
  },
  {
    // 噴流打到地面，塵往外推。+Y = 上。
    ...DUST,
    id: 'move.jetDust',
    name: '噴射推開的地塵',
    phases: {
      burst: { layers: [{ flipbook: 'smoke', matter: 'dust', count: 6, size: [0.16, 0.5], area: [0.3, 0.5], height: [0.06, 0.16], out: 1.1, rush: 0.3, life: 0.6, alpha: 0.55 }] },
    },
  },
  {
    // 腳踩過的一格晶紋：+Y = 牆的法線。亮度 = 還能跑多久（play 的 gain）。
    ...MOVE,
    id: 'move.wallStep',
    name: '跑牆的晶紋',
    phases: {
      burst: {
        layers: [
          { ring: 'glyph', r: [0.3, 0.46], grow: 0.1, width: 0.22, glow: 2.2, life: 0.4 },
          { shard: 'crystal', count: 3, sizeM: [0.02, 0.045], reach: [0.2, 0.7], pitch: [10, 50], glow: 1.2, life: 0.3, secondary: true, motion: true },
        ],
      },
    },
  },
  {
    // 滑鏟：+Y = 往後（略朝上）；scale 隨速度變長。
    ...MOVE,
    id: 'move.slide',
    name: '滑鏟',
    element: 'kinetic',
    phases: {
      burst: {
        layers: [
          { ribbon: 'streak', role: 'weak', path: 'up', count: 4, reach: [0.03, 0.42], height: [0.02, 1.2], width: 0.018, grow: 0.12, tail: 0.4, glow: 2.2, life: 0.24 },
          { flipbook: 'smoke', matter: 'dust', count: 2, size: [0.12, 0.5], area: [0, 0.15], height: [0.15, 0.5], rise: 0.7, life: 0.6, alpha: 0.45 },
          { shard: 'stone', count: 3, sizeM: [0.015, 0.04], reach: [0.4, 1.3], pitch: [30, 80], life: 0.5, secondary: true, motion: true },
        ],
      },
    },
  },
  {
    ...MOVE,
    id: 'move.slideIce',
    name: '滑鏟（冰面）',
    element: 'cryo',
    phases: {
      burst: {
        layers: [
          { shard: 'ice', count: 5, sizeM: [0.025, 0.07], reach: [0.3, 1.2], pitch: [35, 80], glow: 0.35, life: 0.55, motion: true },
          { flipbook: 'smoke', matter: 'steam', count: 1, size: [0.12, 0.42], area: [0, 0.12], height: [0.1, 0.4], rise: 0.6, life: 0.45, alpha: 0.32 },
        ],
      },
    },
  },
  {
    // 長刮痕的一段：貼地的短霜痕，連續播放連成一條。+Y = 上。
    ...DUST,
    id: 'move.scrape',
    name: '冰面的刮痕',
    element: 'cryo',
    phases: { burst: { layers: [{ ground: 'frost', r: [0.7, 1], grow: 0.1, life: 1.6, alpha: 0.8 }] } },
  },
  {
    // 手按處：+Y = 朝玩家。
    ...MOVE,
    id: 'move.mantle',
    name: '攀爬',
    phases: {
      burst: {
        layers: [
          { ring: 'glyph', facing: 'air', pos: [0, 0.05, 0], r: [0.5, 0.85], grow: 0.08, width: 0.07, glow: 1.5, life: 0.2 },
          { shard: 'stone', count: 5, sizeM: [0.015, 0.04], reach: [0.4, 1.4], pitch: [-30, 40], life: 0.5, motion: true },
          { flipbook: 'smoke', matter: 'dust', count: 1, size: [0.2, 0.7], rise: 0.3, life: 0.35, alpha: 0.3 },
        ],
      },
    },
  },
  {
    // 重落地：環狀塵；scale 依落地速度。貼花由 Decals 畫。+Y = 上。
    ...MOVE,
    id: 'move.land',
    name: '重落地',
    element: 'kinetic',
    phases: {
      burst: {
        layers: [
          { flipbook: 'smoke', matter: 'dust', count: 12, size: [0.1, 0.3], area: [0.3, 0.42], height: [0.02, 0.1], out: 0.7, rise: 0.08, rush: 0.25, life: 0.7, alpha: 0.5 },
          { ring: 'line', role: 'aegis', r: [0.25, 1], grow: 0.22, width: 0.06, glow: 0.9, life: 0.26 },
          { shard: 'stone', count: 8, sizeM: [0.02, 0.06], area: [0.15, 0.4], reach: [0.3, 0.8], pitch: [40, 80], life: 0.55, secondary: true, motion: true },
        ],
      },
    },
  },
  {
    // 完美連段：腳下多一層晶紋環（最多三層，由 MovementFx 以不同的 scale 播放）。+Y = 上。
    ...MOVE,
    id: 'move.combo',
    name: '完美連段',
    phases: {
      burst: {
        layers: [
          { ring: 'glyph', facing: 'air', pos: [0, 0.14, 0], r: [0.6, 1], grow: 0.16, width: 0.16, glow: 1.7, life: 0.42, spin: [1.4, -1] },
        ],
      },
    },
  },
  {
    // 鉤爪勾住：雙環收緊。+Y = 表面的法線。
    ...MOVE,
    id: 'move.grapple',
    name: '抓鉤命中',
    element: 'interact',
    phases: {
      burst: {
        layers: [
          { ring: 'line', facing: 'air', pos: [0, 0.06, 0], r: [1.5, 0.62], grow: 0.16, width: 0.035, glow: 0.8, life: 0.4, alpha: 0.8 },
          { ring: 'line', facing: 'air', pos: [0, 0.06, 0], r: [1.05, 0.36], grow: 0.22, width: 0.03, glow: 0.8, life: 0.4, alpha: 0.8 },
          { shard: 'crystal', role: 'aegis', count: 6, sizeM: [0.03, 0.07], reach: [0.4, 1.3], pitch: [15, 65], glow: 0.6, life: 0.4, motion: true },
          { flipbook: 'smoke', matter: 'dust', count: 1, size: [0.2, 0.6], rise: 0.3, life: 0.4, alpha: 0.5, secondary: true },
        ],
      },
    },
  },
  {
    // 準星移到可以勾的地方：雙環合攏一次。+Y 不用（面向鏡頭），scale 隨距離放大。
    ...MOVE,
    id: 'move.aim',
    name: '可抓鉤的提示',
    element: 'interact',
    phases: {
      burst: {
        layers: [
          { ring: 'line', facing: 'camera', r: [1.7, 1], grow: 0.16, width: 0.02, glow: 0.7, life: 0.34, alpha: 0.8 },
          { ring: 'dash', facing: 'camera', r: [0.45, 0.86], grow: 0.16, width: 0.02, glow: 0.7, life: 0.34, alpha: 0.8 },
        ],
      },
    },
  },
];

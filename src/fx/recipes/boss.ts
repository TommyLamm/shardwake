// Boss 的特效（M7-15 守門者）：登場、轉階段、受傷與死亡的瞬間。都是演出，沒有判定；五種攻擊的範圍由 boss/visuals/LightConstruct.ts 直接照判定值畫。
// 單位：radius 1 = 1 m（呼叫端用 scale 放大）。顏色只用角色；石塊與塵是受光的物質。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const BASE = { owner: 'enemy', element: 'threat', priority: 'P1', merge: false } as const;

export const BOSS_RECIPES: readonly VfxRecipe[] = [
  {
    ...BASE, id: 'boss.gate.land', name: '守門者・落定', radius: 18,
    phases: {
      burst: {
        layers: [
          { ring: 'shock', r: [0.1, 1], grow: 0.7, width: 0.6, glow: 1.4, life: 0.8 },
          { ground: 'dust', r: [0.2, 0.8], grow: 0.8, alpha: 0.5, life: 1.8 },
          { flipbook: 'smoke', matter: 'dust', count: 14, size: [0.08, 0.23], area: [0.24, 0.54], height: [0, 0.05], rise: 0.1, out: 0.5, rush: 0.5, life: 1.6, alpha: 0.32 },
          { distort: 'pulse', r: 0.8, strength: 0.5, life: 0.5, motion: true },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.gate.wall', name: '守門者・光牆升起', radius: 4.8,
    phases: {
      burst: {
        layers: [
          { ring: 'line', r: [0.2, 1], grow: 0.35, width: 0.09, glow: 1.8, life: 0.45 },
          { ground: 'crack', r: 0.62, glow: 1.2, life: 1.2 },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.gate.shed', name: '守門者・外甲剝落', radius: 2.4,
    phases: {
      burst: {
        layers: [
          { shard: 'stone', count: 14, sizeM: [0.12, 0.42], reach: [0.8, 2.6], area: [0.7, 1], pitch: [-20, 40], life: 1.5 },
          { flipbook: 'smoke', matter: 'dust', count: 6, size: [0.3, 0.7], area: [0.6, 1], height: [-0.3, 0.5], rise: -0.2, out: 0.5, life: 1, alpha: 0.35, secondary: true },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.gate.shatter', name: '守門者・光環碎裂', radius: 7.5,
    phases: {
      burst: {
        layers: [
          { ring: 'line', r: [0.6, 1], grow: 0.4, width: 0.18, glow: 2, facing: 'air', life: 0.5 },
          { shard: 'crystal', count: 22, sizeM: [0.12, 0.38], reach: [0.2, 0.9], area: [0.85, 1], pitch: [-60, 10], life: 1.6, glow: 1.5 },
          { distort: 'pulse', r: 1.1, strength: 0.4, life: 0.4, motion: true },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.gate.rubble', name: '守門者・牆頂落石', radius: 5,
    phases: {
      burst: {
        layers: [
          { shard: 'stone', count: 16, sizeM: [0.25, 0.9], reach: [0.2, 1.2], area: [0.1, 0.8], pitch: [10, 60], life: 2 },
          { flipbook: 'smoke', matter: 'dust', count: 10, size: [0.35, 0.95], area: [0.2, 0.9], height: [-0.2, 0.3], rise: -0.35, out: 0.35, life: 2.2, alpha: 0.4 },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.gate.summon', name: '守門者・碎石化形', radius: 1.4, warn: 1.2,
    phases: {
      omen: {
        layers: [
          { shard: 'stone', count: 8, sizeM: [0.1, 0.26], reach: [0.9, 1.8], pull: true, life: 0.6, motion: true },
          { ring: 'line', r: [1, 0.35], grow: 1.1, width: 0.1, glow: 1.4, facing: 'camera', life: 'hold' },
        ],
      },
      burst: { layers: [{ flipbook: 'smoke', matter: 'dust', count: 6, size: [0.4, 0.9], area: [0, 0.4], out: 0.6, rush: 0.3, life: 0.8, alpha: 0.35 }] },
    },
  },
  {
    // 塌縮之後的光：不再危險，所以是象牙白，不是敵方的紅。
    ...BASE, owner: 'neutral', element: 'aegis', id: 'boss.gate.fall', name: '守門者・終結', radius: 8,
    phases: {
      burst: {
        layers: [
          { ring: 'shock', r: [0.05, 3.2], grow: 1.3, width: 0.7, glow: 1.6, facing: 'air', life: 1.4 },
          { ring: 'line', r: [0.05, 2.2], grow: 1.1, width: 0.2, glow: 1.4, facing: 'camera', life: 1.1 },
          { shell: 'sphere', r: [0.6, 0.04], grow: 0.35, glow: 2, life: 0.4, flash: true },
          { shard: 'stone', count: 26, sizeM: [0.15, 0.6], reach: [0.3, 1.5], area: [0, 0.25], pitch: [-10, 60], life: 2.2 },
          { flipbook: 'smoke', matter: 'dust', count: 12, size: [0.2, 0.55], area: [0, 0.35], height: [-0.2, 0.2], rise: -0.15, out: 0.6, rush: 0.5, life: 2, alpha: 0.35 },
          { distort: 'pulse', r: 1.6, strength: 0.6, life: 0.6, motion: true },
        ],
      },
    },
    reduced: {
      flash: {
        burst: {
          layers: [
            { ring: 'line', r: [0.05, 2.4], grow: 1.6, width: 0.3, glow: 1, facing: 'air', life: 1.6 },
            { shard: 'stone', count: 26, sizeM: [0.15, 0.6], reach: [0.3, 1.5], area: [0, 0.25], pitch: [-10, 60], life: 2.2 },
          ],
        },
      },
    },
  },
];

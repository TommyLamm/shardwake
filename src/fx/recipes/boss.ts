// Boss 的特效（M7-15 守門者、M7-16 霜脈）：登場、轉階段、受傷與死亡的瞬間。都是演出，沒有判定；五種攻擊的範圍由 boss/visuals/LightConstruct.ts 直接照判定值畫。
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
  // ── 霜脈 ──
  {
    ...BASE, id: 'boss.frost.creep', name: '霜脈・霜往中央爬', radius: 5.5,
    phases: { burst: { layers: [{ ground: 'frost', r: [0.25, 1], grow: 0.8, alpha: 0.6, life: 3, role: 'cryo' }, { shard: 'ice', spike: true, count: 9, sizeM: [0.12, 0.4], reach: [0.2, 0.8], life: 3.4, secondary: true }] } },
  },
  {
    ...BASE, id: 'boss.frost.land', name: '霜脈・落定', radius: 16,
    phases: {
      burst: {
        layers: [
          { ring: 'shock', r: [0.1, 1], grow: 0.8, width: 0.5, glow: 1.1, role: 'cryo', life: 0.9 },
          { ground: 'frost', r: [0.2, 0.9], grow: 0.7, alpha: 0.45, life: 1.6, role: 'cryo' },
          { flipbook: 'smoke', matter: 'steam', count: 14, size: [0.08, 0.24], area: [0.2, 0.55], height: [0, 0.04], rise: 0.04, out: 0.5, rush: 0.5, life: 2, alpha: 0.24 },
          { distort: 'pulse', r: 0.8, strength: 0.4, life: 0.5, motion: true },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.frost.shed', name: '霜脈・冰甲剝落', radius: 2.4,
    phases: {
      burst: {
        layers: [
          { shard: 'ice', count: 16, sizeM: [0.12, 0.42], reach: [0.8, 2.6], area: [0.7, 1], pitch: [-20, 40], life: 1.5 },
          { flipbook: 'smoke', matter: 'steam', count: 6, size: [0.3, 0.7], area: [0.6, 1], height: [-0.3, 0.5], rise: -0.3, out: 0.5, life: 1, alpha: 0.28, secondary: true },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.frost.shatter', name: '霜脈・冰晶冠碎裂', radius: 6,
    phases: {
      burst: {
        layers: [
          { ring: 'line', r: [0.4, 1], grow: 0.35, width: 0.16, glow: 1.4, facing: 'air', role: 'cryo', life: 0.5 },
          { shard: 'ice', count: 24, sizeM: [0.1, 0.36], reach: [0.2, 1], area: [0.4, 0.7], pitch: [-40, 30], life: 1.8 },
          { flipbook: 'smoke', matter: 'steam', count: 8, size: [0.2, 0.5], area: [0.2, 0.6], out: 0.5, rush: 0.3, rise: -0.2, life: 1.4, alpha: 0.26 },
          { distort: 'pulse', r: 1.1, strength: 0.35, life: 0.4, motion: true },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.frost.rubble', name: '霜脈・牆頂的冰崩落', radius: 5,
    phases: {
      burst: {
        layers: [
          { shard: 'ice', count: 18, sizeM: [0.25, 0.9], reach: [0.2, 1.2], area: [0.1, 0.8], pitch: [10, 60], life: 2 },
          { flipbook: 'smoke', matter: 'steam', count: 9, size: [0.35, 0.95], area: [0.2, 0.9], height: [-0.2, 0.3], rise: -0.45, out: 0.35, life: 2.4, alpha: 0.3 },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.frost.ring', name: '霜脈・霜環放出', radius: 3,
    phases: {
      burst: {
        layers: [
          { shard: 'ice', count: 14, sizeM: [0.1, 0.34], reach: [0.5, 1.4], area: [0.5, 0.7], pitch: [10, 50], life: 0.9 },
          { flipbook: 'smoke', matter: 'steam', count: 6, size: [0.2, 0.5], area: [0.3, 0.7], height: [0, 0.05], rise: 0.05, out: 0.7, rush: 0.3, life: 0.8, alpha: 0.26, secondary: true },
        ],
      },
    },
  },
  {
    // 半徑由呼叫端傳判定值（IcefallAttack.radius）；傷害範圍的圓由 LightConstruct 畫，這裡只有碎冰。
    ...BASE, id: 'boss.frost.icicle', name: '霜脈・落冰碎裂', radius: 1,
    phases: {
      burst: {
        layers: [
          { shard: 'ice', count: 14, sizeM: [0.16, 0.6], reach: [0.3, 1.2], area: [0, 0.3], pitch: [15, 70], life: 1.1 },
          { shard: 'ice', spike: true, count: 7, sizeM: [0.35, 0.9], reach: [0.05, 0.45], life: 0.9 },
          { ground: 'frost', r: 0.9, alpha: 0.5, life: 0.7, role: 'cryo' },
          { flipbook: 'smoke', matter: 'steam', count: 6, size: [0.3, 0.8], area: [0, 0.4], height: [0, 0.1], rise: 0.15, out: 0.6, rush: 0.25, life: 0.8, alpha: 0.26, secondary: true },
        ],
      },
    },
  },
  {
    ...BASE, id: 'boss.frost.summon', name: '霜脈・棺蓋打開', radius: 1.4, warn: 1.2,
    phases: {
      omen: { layers: [{ shard: 'ice', count: 8, sizeM: [0.1, 0.26], reach: [0.9, 1.8], pull: true, life: 0.6, motion: true }] },
      burst: { layers: [{ flipbook: 'smoke', matter: 'steam', count: 6, size: [0.4, 0.9], area: [0, 0.4], out: 0.6, rush: 0.3, life: 0.8, alpha: 0.3 }] },
    },
  },
  {
    // 神軀的吐氣：寒霧從牆頂翻下來。
    ...BASE, owner: 'neutral', element: 'cryo', priority: 'P3', id: 'boss.frost.breath', name: '霜脈・神軀吐氣', radius: 7,
    phases: { burst: { layers: [{ flipbook: 'smoke', matter: 'steam', count: 16, size: [0.24, 0.62], area: [0.1, 1], height: [-0.05, 0.1], rise: -1.15, out: 0.18, life: 3.6, alpha: 0.2, min: 'medium' }] } },
  },
  {
    // 攻擊期間的吐氣：淡一半，不影響看地面。
    ...BASE, owner: 'neutral', element: 'cryo', priority: 'P3', id: 'boss.frost.breathThin', name: '霜脈・神軀吐氣（攻擊中）', radius: 7,
    phases: { burst: { layers: [{ flipbook: 'smoke', matter: 'steam', count: 7, size: [0.2, 0.45], area: [0.1, 1], height: [-0.05, 0.1], rise: -0.55, out: 0.1, life: 2.4, alpha: 0.12, min: 'medium' }] } },
  },
  {
    ...BASE, owner: 'neutral', element: 'cryo', priority: 'P3', id: 'boss.frost.snow', name: '霜脈・死後的雪', radius: 20,
    phases: { burst: { layers: [{ flipbook: 'smoke', matter: 'ice', count: 32, size: [0.004, 0.0028], area: [0.05, 1], height: [0.15, 0.85], rise: -0.4, out: 0.04, life: 7, min: 'medium' }] } },
  },
  {
    // 碎成雪：不再危險，所以是象牙白的光加上冰。
    ...BASE, owner: 'neutral', element: 'aegis', id: 'boss.frost.fall', name: '霜脈・終結', radius: 8,
    phases: {
      burst: {
        layers: [
          { ring: 'shock', r: [0.05, 3], grow: 1.5, width: 0.6, glow: 1.4, facing: 'air', life: 1.6 },
          { shell: 'sphere', r: [0.5, 0.05], grow: 0.35, glow: 1.6, life: 0.4, flash: true },
          { shard: 'ice', count: 34, sizeM: [0.12, 0.6], reach: [0.2, 1.3], area: [0, 0.28], pitch: [-20, 50], life: 2.6 },
          { flipbook: 'smoke', matter: 'steam', count: 14, size: [0.2, 0.6], area: [0, 0.35], height: [-0.2, 0.2], rise: -0.3, out: 0.6, rush: 0.5, life: 2.4, alpha: 0.32 },
          { flipbook: 'smoke', matter: 'ice', count: 32, size: [0.012, 0.007], area: [0, 0.6], height: [-0.2, 0.5], rise: -0.6, out: 1, rush: 0.8, life: 4, min: 'medium' },
          { distort: 'pulse', r: 1.6, strength: 0.5, life: 0.6, motion: true },
        ],
      },
    },
    reduced: {
      flash: {
        burst: {
          layers: [
            { ring: 'line', r: [0.05, 2.4], grow: 1.8, width: 0.3, glow: 1, facing: 'air', life: 1.8 },
            { shard: 'ice', count: 34, sizeM: [0.12, 0.6], reach: [0.2, 1.3], area: [0, 0.28], pitch: [-20, 50], life: 2.6 },
          ],
        },
      },
    },
  },
];

// 三種超載的配方（M7-07）。共同起手 overdrive.start（四圈四色的晶紋環）之後各走各的：
//   時間緩流 往外擴散的日晷環，腳邊的刻度與指針 = 剩餘時間（世界的去飽和在 fx/slowLook.ts）
//   武器超頻 槍口前三圈小晶紋環隨每一發張縮、拋出象牙白碎晶（槍身的刻紋在 WeaponModelFactory）
//   軌道打擊 晶紋環 = 散布 + 爆炸半徑，外緣的紅色斷續線 = 會傷到自己；環內不填色，天空一座同心環陣
// 沒有判定的配方 radius 是 1，以 scale 傳公尺數。
import type { CombatRole } from '@/fx/language/VisualLanguage';
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const PLAYER = { owner: 'player', element: 'aegis', priority: 'P2', merge: false } as const;
const deco = (id: string, name: string, phases: VfxRecipe['phases'], duration?: 'hold'): VfxRecipe => ({ ...PLAYER, id, name, radius: 1, phases, ...(duration ? { duration } : {}) });

/** 四位守序者各一圈（持環、沉眠、鍛、育）。 */
const WARDEN_ROLES: readonly CombatRole[] = ['aegis', 'cryo', 'thermal', 'corrosive'];

export const ORBITAL: VfxRecipe = {
  ...PLAYER,
  id: 'overdrive.orbital',
  name: '軌道打擊',
  radius: 'gameplay',
  duration: 'hold',
  phases: {
    burst: {
      layers: [
        { ring: 'glyph', frame: true, r: 1, width: 0.85, spin: [0.14, -0.2], glow: 3, life: 'hold' },
        { ring: 'dash', role: 'threat', r: 1, width: 0.24, glow: 2.4, life: 'hold' },
        { ring: 'dial', r: 1.14, width: 0.8, glow: 2.6, life: 1.6 },
        ...[0, 0.3, 0.6, 0.9, 1.15].map((at) => ({ ribbon: 'streak', path: 'up', inward: true, count: 5, reach: [0.7, 0.8], height: [0, 2.05], width: 0.09, grow: 0.35, tail: 0.3, glow: 2.6, life: 0.45, at, motion: true }) as const),
      ],
    },
    end: { layers: [{ ring: 'line', r: [1, 1.06], grow: 0.3, glow: 2, life: 0.35 }] },
  },
};

export const ORBITAL_SHELL: VfxRecipe = {
  ...PLAYER,
  id: 'overdrive.orbital.shell',
  name: '軌道打擊・光矛',
  radius: 'gameplay',
  active: 0.14,
  phases: {
    burst: {
      layers: [
        { ring: 'glyph', frame: true, r: 1, width: 0.3, glow: 2, life: 0.2 },
        { beam: 'lance', r: 0.15, height: 4.9, grow: 0.05, glow: 4, life: 0.24 },
        { beam: 'column', r: 0.26, height: 0.9, grow: 0.05, glow: 1.4, life: 0.16, flash: true },
        { ring: 'shock', r: [0.08, 0.95], grow: 0.14, width: 1, glow: 3, life: 0.26 },
        { shard: 'stone', count: 12, sizeM: [0.09, 0.3], reach: [0.12, 0.6], pitch: [55, 82], life: 1, secondary: true },
        { flipbook: 'smoke', matter: 'dust', count: 4, size: [0.1, 0.22], area: [0, 0.1], height: [0.05, 0.3], rise: 0.75, out: 0.12, rush: 0.3, life: 0.55, alpha: 0.6, secondary: true },
        { flipbook: 'smoke', matter: 'dust', count: 6, size: [0.06, 0.15], area: [0.15, 0.25], height: [0.02, 0.05], out: 0.6, rush: 0.35, life: 0.7, alpha: 0.6 },
        { light: 120, lightM: 14, life: 0.18, flash: true },
        { distort: 'pulse', r: 1.2, strength: 0.8, life: 0.35 },
      ],
    },
    linger: { layers: [{ ground: 'scorch', r: 0.46, glow: 1.2, life: 5, alpha: 0.6 }] },
  },
};

export const OVERDRIVE_RECIPES: readonly VfxRecipe[] = [
  ORBITAL,
  ORBITAL_SHELL,
  deco('overdrive.orbital.next', '軌道打擊・下一發', {
    burst: { layers: [{ ring: 'line', r: [0.5, 0.2], grow: 0.2, width: 0.1, glow: 3, life: 0.24 }, { ground: 'fill', r: 0.2, glow: 1.4, alpha: 0.6, life: 0.24 }] },
  }),
  // 中心在天上：三層同心環，雲氣往外推，結束時碎成光塵落下。
  deco('overdrive.orbital.sky', '軌道打擊・天陣', {
    burst: {
      layers: [
        { ring: 'glyph', r: [0.3, 1], grow: 0.5, width: 1.9, facing: 'air', spin: [0.25, -0.4], glow: 2.6, life: 'hold' },
        { ring: 'glyph', r: [0.2, 0.68], grow: 0.6, width: 1.4, facing: 'air', spin: [-0.4, 0.5], glow: 2.6, life: 'hold' },
        { ring: 'glyph', r: [0.1, 0.4], grow: 0.7, width: 1, facing: 'air', spin: [0.6, -0.7], glow: 3, life: 'hold' },
        { flipbook: 'smoke', matter: 'steam', count: 12, size: [0.14, 0.3], area: [0.5, 0.7], height: [0.02, 0.1], out: 0.8, life: 1.8, alpha: 0.5, secondary: true },
      ],
    },
    end: { layers: [{ shard: 'crystal', count: 40, sizeM: [0.06, 0.2], reach: [0.2, 1.1], pitch: [5, 30], glow: 2, life: 1.3, secondary: true, motion: true }] },
  }, 'hold'),
  deco('overdrive.start', '超載起手', {
    burst: {
      layers: [
        ...WARDEN_ROLES.map((role, i) => ({ ring: 'glyph', role, r: [0.1, 1 - i * 0.2], grow: 0.16 + i * 0.03, width: 0.26, spin: [i % 2 ? -1.6 : 1.6, 1], glow: 3, life: 0.6 }) as const),
        { ribbon: 'streak', path: 'up', count: 10, reach: [0.9, 1], height: [0.02, 0.75], width: 0.035, grow: 0.2, tail: 0.4, glow: 3, life: 0.34, motion: true },
        { light: 26, lightM: 8, life: 0.3, flash: true },
      ],
    },
  }),
  // scale = 波前的最大半徑（與去飽和的前緣相同）。
  deco('overdrive.timeslow', '時間緩流・日晷波', {
    burst: { layers: [{ ring: 'dial', r: [0.02, 1], grow: 0.8, width: 2.6, glow: 3, life: 0.85 }, { ring: 'shock', r: [0.02, 1], grow: 0.8, width: 3, glow: 3, life: 0.8 }] },
  }),
  deco('overdrive.timeslow.end', '時間緩流・收回', { burst: { layers: [{ ring: 'dial', r: [1, 0.02], grow: 0.45, width: 1.8, glow: 3, life: 0.45 }] } }),
  deco('overdrive.timeslow.dial', '時間緩流・日晷', {
    burst: {
      layers: [
        { ring: 'dial', r: [0.3, 1], grow: 0.35, width: 0.9, late: 0.2, glow: 2.2, life: 'hold' },
        { ring: 'line', r: [0.2, 0.8], grow: 0.35, width: 0.05, glow: 1.4, life: 'hold' },
        { ground: 'hand', r: [0.2, 0.8], grow: 0.35, glow: 2, life: 'hold' },
      ],
    },
    end: { layers: [] },
  }, 'hold'),
  deco('overdrive.overclock', '武器超頻・槍口環', { burst: { layers: [{ ring: 'glyph', r: [0.3, 1], grow: 0.25, width: 0.035, facing: 'air', spin: [1.6, -2.2], glow: 2.4, life: 'hold' }] }, end: { layers: [] } }, 'hold'),
  deco('overdrive.overclock.casing', '武器超頻・碎晶彈殼', { burst: { layers: [{ shard: 'crystal', count: 1, sizeM: [0.02, 0.034], reach: [0.25, 0.55], pitch: [45, 75], glow: 2, life: 0.5, secondary: true, motion: true }] } }),
];

// 八種擊殺（M7-17）。機體怎麼散開由 EnemyVisuals 負責（deathCause.ts 決定是哪一種），這裡是火、碎片與地上的痕跡。
// pos = 腳底，scale = 身體的大小；近戰另外以打擊方向當法線、從身體中央播放。
// 時間：主體 ≤ 0.35 s 就讓開（準星前要看得到下一個敵人），之後只剩貼地與往外滾的碎片，0.9 s 內結束（地上的痕跡除外）。
// 閃光獨立成 kill.flash：連續擊殺時只閃第一次。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const KILL = { owner: 'player', priority: 'P2', radius: 1, merge: false } as const;

const PLAIN: VfxRecipe = {
  ...KILL,
  id: 'kill.plain',
  name: '擊殺・一般',
  element: 'kinetic',
  phases: {
    burst: {
      layers: [
        { shard: 'stone', count: 18, sizeM: [0.05, 0.16], area: [0.08, 0.2], height: [0.15, 0.85], reach: [0.35, 0.95], pitch: [-5, 45], life: 0.9, motion: true },
        { shard: 'metal', count: 10, sizeM: [0.05, 0.12], area: [0.05, 0.18], height: [0.2, 0.8], reach: [0.4, 1.05], pitch: [0, 50], life: 0.9, secondary: true, motion: true },
        { ring: 'shock', r: [0.2, 0.85], grow: 0.22, width: 0.35, glow: 1.2, life: 0.3, alpha: 0.6 },
        { flipbook: 'smoke', matter: 'dust', count: 9, size: [0.06, 0.15], area: [0.18, 0.3], height: [0.02, 0.06], out: 0.5, rise: 0.03, rush: 0.3, life: 0.5, alpha: 0.6 },
      ],
    },
  },
};

const WEAK: VfxRecipe = {
  ...KILL,
  id: 'kill.weak',
  name: '擊殺・弱點',
  element: 'weak',
  phases: {
    burst: {
      layers: [
        // 頸部：琥珀光往上噴，碎晶散開。
        { beam: 'cone', pos: [0, 0.72, 0], r: 0.035, height: 0.42, glow: 3, life: 0.24 },
        { ribbon: 'streak', path: 'up', count: 9, reach: [0.02, 0.32], height: [0.75, 1.4], width: 0.028, grow: 0.16, tail: 0.35, glow: 3.4, life: 0.3 },
        { ring: 'line', facing: 'camera', pos: [0, 0.82, 0], r: [0.1, 0.42], grow: 0.2, width: 0.035, glow: 2.6, life: 0.26 },
        { shard: 'crystal', count: 14, sizeM: [0.04, 0.11], pos: [0, 0.8, 0], reach: [0.35, 0.95], pitch: [5, 65], glow: 2.2, life: 0.85, motion: true },
        { shard: 'stone', count: 12, sizeM: [0.05, 0.14], area: [0.08, 0.18], height: [0.15, 0.6], reach: [0.3, 0.8], pitch: [0, 40], life: 0.85, secondary: true, motion: true },
      ],
    },
  },
};

const THERMAL: VfxRecipe = {
  ...KILL,
  id: 'kill.thermal',
  name: '擊殺・熱能',
  element: 'thermal',
  phases: {
    burst: {
      layers: [
        { flipbook: 'flame', count: 4, size: [0.14, 0.24], area: [0.08, 0.2], height: [0.1, 0.4], rise: 0.6, loop: false, glow: 3, life: 0.3 },
        { ground: 'scorch', r: [0.2, 0.55], grow: 0.3, glow: 0.9, life: 3, alpha: 0.7 },
        // 灰燼崩落、餘燼上飄。
        { at: 0.3, flipbook: 'smoke', matter: 'soot', count: 4, size: [0.08, 0.18], area: [0.02, 0.14], height: [0.05, 0.3], out: 0.22, rise: 0.06, rush: 0.4, life: 0.6, alpha: 0.35 },
        { at: 0.24, ribbon: 'streak', path: 'up', count: 9, reach: [0.06, 0.34], height: [0.15, 1.35], width: 0.018, grow: 0.62, tail: 0.07, glow: 2.4, life: 0.66 },
        { at: 0.32, shard: 'stone', count: 14, sizeM: [0.025, 0.07], area: [0.02, 0.16], height: [0.1, 0.75], reach: [0.04, 0.22], pitch: [-30, 10], life: 0.55, secondary: true },
      ],
    },
  },
};

const ARC: VfxRecipe = {
  ...KILL,
  id: 'kill.arc',
  name: '擊殺・電弧',
  element: 'arc',
  phases: {
    burst: {
      layers: [
        // 身體化成幾道往下落的電弧，在地上往外爬。
        { at: 0.05, ribbon: 'bolt', path: 'up', count: 6, reach: [0.34, 0.06], height: [0.01, 0.95], width: 0.055, jitter: 0.09, glow: 3.6, life: 0.2 },
        { at: 0.12, ribbon: 'bolt', path: 'radial', count: 8, reach: [0.12, 0.9], height: [0.02, 0.02], width: 0.05, jitter: 0.1, glow: 3.2, life: 0.32 },
        { at: 0.36, ribbon: 'bolt', path: 'radial', count: 4, reach: [0.4, 0.85], height: [0.02, 0.03], width: 0.03, jitter: 0.08, glow: 2.4, life: 0.24, secondary: true },
        { at: 0.1, ribbon: 'vine', path: 'radial', count: 9, reach: [0.04, 0.75], height: [0.02, 0.02], width: 0.035, jitter: 0.045, grow: 0.08, glow: 0.8, life: 2 },
        { at: 0.06, shard: 'metal', count: 10, sizeM: [0.03, 0.08], area: [0.05, 0.18], height: [0.2, 0.9], reach: [0.3, 0.8], pitch: [0, 50], life: 0.75, secondary: true, motion: true },
      ],
    },
  },
};

const CORROSIVE: VfxRecipe = {
  ...KILL,
  id: 'kill.corrosive',
  name: '擊殺・腐蝕',
  element: 'corrosive',
  phases: {
    burst: {
      layers: [
        { shard: 'drop', count: 18, sizeM: [0.06, 0.15], area: [0.06, 0.2], height: [0.15, 0.85], reach: [0.08, 0.35], pitch: [-40, 15], glow: 1.5, life: 0.8 },
        { at: 0.08, ground: 'etch', r: [0.18, 0.62], grow: 0.45, glow: 1.4, life: 4 },
        { at: 0.3, shard: 'drop', count: 8, sizeM: [0.05, 0.1], height: [0.02, 0.05], area: [0.05, 0.25], reach: [0.12, 0.36], pitch: [40, 75], glow: 1.4, life: 0.55, secondary: true },
      ],
    },
  },
};

const CRYO: VfxRecipe = {
  ...KILL,
  id: 'kill.cryo',
  name: '擊殺・冷凍',
  element: 'cryo',
  phases: {
    burst: {
      layers: [
        // 大塊的晶體貼著地面滑開。
        { shard: 'ice', count: 10, sizeM: [0.2, 0.42], area: [0.06, 0.2], height: [0.05, 0.6], reach: [0.5, 1.15], pitch: [-12, 6], glow: 0.7, life: 0.9, motion: true },
        { shard: 'ice', count: 18, sizeM: [0.05, 0.14], area: [0.06, 0.2], height: [0.2, 0.95], reach: [0.35, 0.95], pitch: [-10, 35], glow: 0.9, life: 0.85, secondary: true, motion: true },
        { flipbook: 'mist', count: 5, size: [0.08, 0.18], area: [0.12, 0.26], height: [0.03, 0.1], out: 0.45, rush: 0.2, loop: false, life: 0.5, alpha: 0.5 },
        { ground: 'frost', r: [0.3, 0.7], grow: 0.15, glow: 0.9, life: 3 },
      ],
    },
  },
};

/** 近戰：+Y = 打擊方向，pos = 身體中央。 */
const MELEE: VfxRecipe = {
  ...KILL,
  id: 'kill.melee',
  name: '擊殺・近戰',
  element: 'kinetic',
  phases: {
    burst: {
      layers: [
        { ribbon: 'streak', role: 'aegis', path: 'up', count: 10, reach: [0.12, 0.3], height: [0.05, 1.35], width: 0.035, grow: 0.12, tail: 0.4, glow: 3.2, life: 0.24 },
        { shard: 'stone', count: 20, sizeM: [0.06, 0.17], area: [0.05, 0.3], reach: [0.6, 1.5], pitch: [55, 86], life: 0.85, motion: true },
        { shard: 'metal', count: 10, sizeM: [0.05, 0.13], area: [0.05, 0.3], reach: [0.7, 1.7], pitch: [50, 86], life: 0.85, secondary: true, motion: true },
        { ring: 'shock', role: 'aegis', facing: 'air', r: [0.12, 0.55], grow: 0.14, width: 0.2, glow: 2, life: 0.2 },
      ],
    },
  },
};

/** 過度傷害：疊在任何一種上面——衝擊環與兩倍速的碎片。 */
const OVER: VfxRecipe = {
  ...KILL,
  id: 'kill.over',
  name: '擊殺・過度傷害',
  element: 'aegis',
  phases: {
    burst: {
      layers: [
        { ring: 'shock', r: [0.25, 1.9], grow: 0.24, width: 0.6, glow: 3, life: 0.32 },
        { ring: 'line', facing: 'camera', pos: [0, 0.55, 0], r: [0.2, 0.62], grow: 0.14, width: 0.04, glow: 2, life: 0.18 },
        { ribbon: 'streak', path: 'radial', count: 14, reach: [0.2, 1.7], height: [0.35, 0.6], width: 0.04, grow: 0.14, tail: 0.35, glow: 3.4, life: 0.24 },
        { shard: 'metal', role: 'kinetic', count: 16, sizeM: [0.06, 0.16], area: [0.05, 0.2], height: [0.2, 0.8], reach: [1.1, 2.4], pitch: [0, 35], life: 0.9, secondary: true, motion: true },
      ],
    },
  },
};

const FLASH: VfxRecipe = {
  ...KILL,
  id: 'kill.flash',
  name: '擊殺的光',
  element: 'aegis',
  phases: { burst: { layers: [{ light: 30, lightM: 7, life: 0.14, flash: true, pos: [0, 0.6, 0] }] } },
};

export const KILL_RECIPES: readonly VfxRecipe[] = [PLAIN, WEAK, THERMAL, ARC, CORROSIVE, CRYO, MELEE, OVER, FLASH];

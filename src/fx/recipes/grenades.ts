// 五種手雷的配方（M7-07）。主配方 grenade.<類型> 的 radius 直接傳遊戲的判定半徑，外框（晶紋環）就是傷害範圍；
// 其餘是陪襯：aim 落點預覽、fly／trail 飛行、fuse 引信、pull 奇點的拉力、encase 冰殼（radius: 1，以 scale 傳公尺數）。
//
// 分辨靠輪廓與動態，不靠顏色：
//   碎裂 直線往外、低而平      電弧 往上分岔的折線、地面電紋      冷凍 冷霧衝出去就停住、一圈往外傾斜的冰柱
//   奇點 唯一往內流動、中心全黑  黏性 沿著黏著面往外噴的窄錐、紅熱的凹痕
// 爆發後 0.5 s 準星附近要看得到敵人：煙與塵貼地、往外推，中央不留東西（npm run look -- --clear 量測）。
import type { CombatRole } from '@/fx/language/VisualLanguage';
import type { RingLayer, VfxRecipe } from '@/fx/vfx/VfxRecipe';

/** 外框在爆發後停留的秒數：看得清楚剛剛炸到哪裡。 */
const FRAME_SECONDS = 0.35;
const frame = (life: number | 'hold' = FRAME_SECONDS, width = 0.42): RingLayer => ({ ring: 'glyph', frame: true, r: 1, width, spin: [0.3, -0.5], glow: 2.4, life });
const PLAYER = { owner: 'player', priority: 'P2', merge: false } as const;

/** 碎裂：石球炸開。白閃一下，石塊、金屬片與拖尾筆直往外，沙塵貼地外推，留下放射狀的焦痕。 */
export const FRAG: VfxRecipe = {
  ...PLAYER,
  id: 'grenade.frag',
  name: '碎裂手雷',
  element: 'kinetic',
  radius: 'gameplay',
  active: FRAME_SECONDS,
  phases: {
    burst: {
      layers: [
        frame(),
        { flipbook: 'blast', role: 'aegis', count: 1, size: [0.16, 0.34], pos: [0, 0.1, 0], glow: 4, life: 0.16, flash: true },
        { ring: 'shock', role: 'aegis', r: [0.35, 1], grow: 0.1, width: 1.3, glow: 3, life: 0.26 },
        { ribbon: 'streak', role: 'aegis', path: 'radial', count: 26, reach: [0.12, 1], height: [0.03, 0.16], width: 0.075, grow: 0.12, tail: 0.4, glow: 4, life: 0.24 },
        { ribbon: 'streak', role: 'aegis', path: 'up', count: 9, reach: [0.05, 0.62], height: [0.05, 0.5], width: 0.05, grow: 0.14, tail: 0.35, glow: 3.4, life: 0.24, motion: true },
        { shard: 'stone', count: 24, sizeM: [0.1, 0.34], reach: [0.7, 1], pitch: [10, 34], life: 1.9, secondary: true },
        { shard: 'metal', count: 12, sizeM: [0.06, 0.16], reach: [0.6, 1.05], pitch: [10, 36], glow: 1.4, life: 1.3, secondary: true, motion: true },
        { flipbook: 'smoke', matter: 'dust', count: 16, size: [0.06, 0.17], area: [0.22, 0.32], height: [0.02, 0.05], out: 0.68, rise: 0.03, rush: 0.4, life: 1, alpha: 0.85 },
        { ground: 'dust', r: [0.3, 1], grow: 0.25, life: 0.6, alpha: 0.7 },
        { light: 100, lightM: 13, life: 0.16, flash: true },
        { distort: 'pulse', r: 1.1, strength: 0.8, life: 0.35 },
      ],
    },
    linger: {
      at: 0.05,
      layers: [
        { ground: 'scorch', r: 0.62, glow: 0.5, life: 8, alpha: 0.5 },
        { flipbook: 'smoke', matter: 'smoke', count: 4, size: [0.05, 0.12], area: [0.45, 0.7], height: [0.02, 0.05], rise: 0.12, out: 0.1, life: 1.2, alpha: 0.4, secondary: true },
      ],
    },
  },
};

/** 電弧：從中心往上劈開的分岔閃電，往每個被波及的敵人各一條折線，地面爬滿電紋。 */
export const ARC: VfxRecipe = {
  ...PLAYER,
  id: 'grenade.arc',
  name: '電弧手雷',
  element: 'arc',
  radius: 'gameplay',
  active: FRAME_SECONDS,
  phases: {
    burst: {
      layers: [
        frame(),
        { ribbon: 'bolt', path: 'up', count: 3, reach: [0.01, 0.14], height: [0, 1.08], width: 0.26, jitter: 0.075, glow: 4, life: 0.3 },
        { ribbon: 'bolt', path: 'up', count: 8, reach: [0.03, 0.6], height: [0.18, 0.95], width: 0.1, jitter: 0.09, glow: 3.4, life: 0.26 },
        { ribbon: 'bolt', path: 'link', count: 8, reach: [0, 1], width: 0.17, jitter: 0.06, glow: 4, life: 0.42 },
        { ribbon: 'bolt', path: 'radial', count: 9, reach: [0.05, 0.98], height: [0.02, 0.03], width: 0.09, jitter: 0.09, glow: 3, life: 0.34 },
        { ground: 'web', r: 1, glow: 2.6, life: 0.9 },
        { light: 90, lightM: 14, life: 0.22, flash: true },
      ],
    },
    linger: {
      at: 0.3,
      layers: [
        { ribbon: 'bolt', path: 'radial', count: 5, reach: [0.35, 0.8], height: [0.02, 0.05], width: 0.05, jitter: 0.06, glow: 2, life: 0.55, secondary: true },
      ],
    },
  },
};

/** 冷凍：冷霧衝到邊緣後瞬間靜止，地面長出一圈往外傾斜的冰柱，中央只有一層薄霜。 */
export const CRYO: VfxRecipe = {
  ...PLAYER,
  id: 'grenade.cryo',
  name: '冷凍手雷',
  element: 'cryo',
  radius: 'gameplay',
  active: FRAME_SECONDS,
  phases: {
    burst: {
      layers: [
        frame(),
        { ground: 'frost', r: [0.1, 1], grow: 0.25, glow: 1.6, alpha: 0.6, life: 4 },
        { flipbook: 'smoke', matter: 'steam', count: 18, size: [0.05, 0.16], area: [0.12, 0.2], height: [0.02, 0.06], out: 0.8, rush: 0.2, life: 0.9, alpha: 0.65 },
        { shard: 'ice', count: 28, sizeM: [0.35, 1.05], reach: [0.78, 0.97], pitch: [48, 74], spike: true, glow: 0.8, life: 3.4 },
        { shard: 'ice', count: 7, sizeM: [0.25, 0.45], reach: [0.45, 0.7], pitch: [50, 76], spike: true, glow: 0.8, life: 3, secondary: true },
        { ring: 'shock', r: [0.1, 1], grow: 0.18, width: 0.7, glow: 2.6, life: 0.24 },
        { shard: 'ice', count: 18, sizeM: [0.04, 0.1], reach: [0.4, 1], pitch: [20, 55], life: 0.9, secondary: true, motion: true },
        { light: 45, lightM: 12, life: 0.3, flash: true },
      ],
    },
  },
};

/** 黑球離地多高（半徑的倍數；9 m → 1.8 m）：浮在被拉過來的敵人頭上，準星那一帶不會被黑球蓋住。 */
export const SINGULARITY_HEIGHT = 0.2;

/** 奇點（拉扯）：中心全黑的球與傾斜的吸積盤，石塊與塵沿弧線往內捲。進度 → 1 = 縮成一點。 */
export const SINGULARITY: VfxRecipe = {
  ...PLAYER,
  id: 'grenade.singularity',
  name: '奇點手雷',
  element: 'void',
  radius: 'gameplay',
  duration: 'hold',
  phases: {
    burst: {
      layers: [
        frame('hold', 0.5),
        { shell: 'hole', r: [0.012, 0.075], grow: 0.3, pos: [0, SINGULARITY_HEIGHT, 0], glow: 3, life: 'hold', solid: true },
        { shell: 'disc', r: [0.03, 0.44], height: 0.075, grow: 0.4, pos: [0, SINGULARITY_HEIGHT, 0], glow: 3.6, life: 'hold' },
        { shard: 'stone', count: 36, sizeM: [0.12, 0.46], reach: [0.45, 1], pull: true, pos: [0, SINGULARITY_HEIGHT, 0], life: 0.95 },
        { shard: 'crystal', role: 'aegis', count: 16, sizeM: [0.03, 0.09], reach: [0.3, 0.95], pull: true, pos: [0, SINGULARITY_HEIGHT, 0], glow: 1.6, life: 0.7, secondary: true, motion: true },
        { flipbook: 'mist', matter: 'dust', count: 9, size: [0.1, 0.05], area: [0.7, 0.92], height: [0.02, 0.04], out: -0.55, life: 1, alpha: 0.5, secondary: true },
        { light: 8, lightM: 10, life: 'hold', pos: [0, SINGULARITY_HEIGHT, 0] },
        { distort: 'lens', r: 0.5, strength: 0.85, life: 'hold', pos: [0, SINGULARITY_HEIGHT, 0] },
      ],
    },
    end: { layers: [] },
  },
};

/** 奇點（塌縮）：靜止之後才炸開的白色衝擊環，中央乾淨。 */
export const COLLAPSE: VfxRecipe = {
  ...PLAYER,
  id: 'grenade.singularity.collapse',
  name: '奇點塌縮',
  element: 'void',
  radius: 'gameplay',
  active: FRAME_SECONDS,
  phases: {
    burst: {
      layers: [
        frame(),
        { ring: 'shock', r: [0.04, 1], grow: 0.2, width: 1.7, glow: 4, life: 0.4 },
        { shell: 'sphere', r: [0.05, 0.92], grow: 0.18, pos: [0, 0.1, 0], glow: 1.6, alpha: 0.6, life: 0.24, flash: true },
        { flipbook: 'blast', count: 1, size: [0.1, 0.24], pos: [0, 0.16, 0], glow: 4, life: 0.14, flash: true },
        { ribbon: 'streak', path: 'radial', count: 14, reach: [0.2, 1], height: [0.1, 0.12], width: 0.05, grow: 0.14, tail: 0.3, glow: 3.4, life: 0.24, motion: true },
        { shard: 'stone', count: 22, sizeM: [0.07, 0.24], reach: [0.6, 1.05], pitch: [12, 40], life: 1.4, secondary: true },
        { ground: 'dust', r: [0.1, 1], grow: 0.3, life: 1.5 },
        { light: 110, lightM: 14, life: 0.2, flash: true },
        { distort: 'pulse', r: 1.2, strength: 1, life: 0.45 },
      ],
    },
  },
};

/** 黏性：沿著黏著面往外噴的窄錐，比碎裂窄而兇；之後一柱直直的黑煙，留下紅熱邊緣的凹痕。 */
export const STICKY: VfxRecipe = {
  ...PLAYER,
  id: 'grenade.sticky',
  name: '黏性手雷',
  element: 'thermal',
  radius: 'gameplay',
  active: FRAME_SECONDS,
  phases: {
    burst: {
      layers: [
        frame(),
        { beam: 'cone', r: 0.5, height: 1.2, grow: 0.05, glow: 2.6, alpha: 0.8, life: 0.18 },
        { flipbook: 'blast', count: 1, size: [0.12, 0.34], pos: [0, 0.22, 0], rise: 0.45, glow: 4, life: 0.24, flash: true },
        { ribbon: 'streak', path: 'up', count: 24, reach: [0.02, 0.95], height: [0.03, 1.7], width: 0.055, grow: 0.12, tail: 0.65, glow: 4, life: 0.26 },
        { shard: 'metal', count: 30, sizeM: [0.07, 0.24], reach: [0.2, 0.75], pitch: [62, 84], glow: 3, life: 1.5, secondary: true },
        { ring: 'shock', r: [0.1, 1], grow: 0.12, width: 0.6, glow: 2.6, life: 0.2 },
        { flipbook: 'smoke', matter: 'soot', count: 9, size: [0.07, 0.17], area: [0, 0.07], height: [0.05, 0.9], rise: 0.8, out: 0.04, rush: 0.35, life: 0.95, alpha: 0.6 },
        { light: 95, lightM: 12, life: 0.2, flash: true },
        { distort: 'pulse', r: 1.2, strength: 0.7, life: 0.3 },
      ],
    },
    linger: { at: 0.03, layers: [{ ground: 'dent', r: 0.55, glow: 1.7, life: 2.4 }] },
  },
};

// ── 陪襯 ─────────────────────────────────────────────────

/** 落點預覽：晶紋環 = 實際半徑，裡面淡淡的屬性色。 */
const aim = (type: string, name: string, element: CombatRole): VfxRecipe => ({
  ...PLAYER,
  id: `grenade.${type}.aim`,
  name: `${name}落點`,
  element,
  radius: 'gameplay',
  duration: 'hold',
  phases: {
    burst: { layers: [{ ...frame('hold'), glow: 2 }, { ground: 'fill', r: 1, glow: 0.8, alpha: 0.35, life: 'hold' }, { ring: 'line', role: 'aegis', r: 0.05, width: 0.05, glow: 2, life: 'hold' }] },
    end: { layers: [] },
  },
});

const small = (id: string, name: string, element: CombatRole, phases: VfxRecipe['phases'], duration?: 'hold'): VfxRecipe => ({ ...PLAYER, id, name, element, radius: 1, phases, ...(duration ? { duration } : {}) });

/** 場景反應：只有視覺，最先被刪減。 */
const shake = (id: string, name: string, phases: VfxRecipe['phases']): VfxRecipe => ({ ...PLAYER, id, name, element: 'kinetic', priority: 'P3', radius: 1, phases });

export const GRENADE_RECIPES: readonly VfxRecipe[] = [
  // scale = 爆炸半徑：範圍內外的小石子被震得跳一下。
  shake('grenade.shake', '碎石跳動', { burst: { layers: [{ shard: 'stone', count: 14, sizeM: [0.03, 0.08], area: [0.7, 1.35], reach: [0.02, 0.05], pitch: [78, 88], life: 0.7, secondary: true, motion: true }] } }),
  // 附近的牆被震落的塵（scale = 1 m）。
  shake('grenade.shake.wall', '牆上落下的塵', { burst: { layers: [{ flipbook: 'mist', matter: 'dust', count: 5, size: [0.25, 0.6], area: [0, 0.7], height: [0, 0.5], rise: -1.3, life: 1, alpha: 0.45, secondary: true }] } }),
  FRAG, ARC, CRYO, SINGULARITY, COLLAPSE, STICKY,
  aim('frag', '碎裂', 'kinetic'), aim('arc', '電弧', 'arc'), aim('cryo', '冷凍', 'cryo'), aim('singularity', '奇點', 'void'), aim('sticky', '黏性', 'thermal'),
  small('grenade.lock', '直接命中的菱形框', 'aegis', { burst: { layers: [{ ring: 'lock', r: 1, width: 0.07, facing: 'camera', glow: 2.4, life: 'hold' }] }, end: { layers: [] } }, 'hold'),
  small('grenade.arc.fly', '電弧晶片互相放電', 'arc', { burst: { layers: [{ ribbon: 'bolt', path: 'ring', count: 3, reach: [0.3, 0.34], height: [-0.08, 0.1], width: 0.045, jitter: 0.16, glow: 3, life: 'hold' }] }, end: { layers: [] } }, 'hold'),
  small('grenade.cryo.trail', '結霜晶塊的冷霧', 'cryo', { burst: { layers: [{ flipbook: 'smoke', matter: 'steam', count: 1, size: [0.14, 0.34], life: 0.55, alpha: 0.55, secondary: true }] } }),
  small('grenade.singularity.fly', '奇點小球', 'void', {
    burst: { layers: [{ shell: 'hole', r: 0.17, grow: 0.01, glow: 3, life: 'hold', solid: true }, { shell: 'disc', r: 0.46, height: 0.17, grow: 0.01, glow: 2.4, life: 'hold' }, { distort: 'lens', r: 1.1, strength: 0.4, life: 'hold' }] },
    end: { layers: [] },
  }, 'hold'),
  small('grenade.sticky.fuse', '黏性引信', 'thermal', { burst: { layers: [{ ring: 'fuse', r: 1, width: 0.13, facing: 'camera', glow: 3, life: 'hold' }] }, end: { layers: [] } }, 'hold'),
  // 每 0.3 s 一次：每個被拉的敵人一條往中心的彩帶，加上幾條往內捲的弧線。
  small('grenade.singularity.pull', '奇點的拉力', 'void', {
    burst: {
      layers: [
        { ribbon: 'streak', path: 'link', inward: true, count: 8, reach: [0, 1], width: 0.11, grow: 0.3, tail: 0.55, glow: 3, life: 0.4 },
        { ribbon: 'streak', path: 'spiral', count: 7, reach: [0.08, 0.98], height: [0.02, SINGULARITY_HEIGHT], width: 0.13, grow: 0.42, tail: 0.45, glow: 2.4, life: 0.5, motion: true },
      ],
    },
  }),
  small('grenade.cryo.encase', '冰殼', 'cryo', {
    burst: {
      layers: [
        { shard: 'ice', count: 8, sizeM: [0.45, 1.05], reach: [0.38, 0.66], pitch: [76, 94], spike: true, glow: 0.9, life: 1.8 },
      ],
    },
  }),
];

// 四種元素 × 命中、觸發、持續、殘留（M7-17）。表面的變化（紅熱、蝕孔、霜與冰殼、跳電）在 ai/warden/WardenShader.ts，這裡是離開表面的部分。
//
// 母題（關掉顏色也要分得出來）：
//   熱能 往上舔的火舌，移動時往後拖　　電弧 分岔的折線，貼著表面與地面跳
//   腐蝕 液滴，濺開後往下流、在地上蝕出冒泡的洞　　冷凍 直角的晶柱，長出來就靜止，然後碎掉
// 命中 radius = 1（scale 傳公尺數，+Y = 法線）；其他的 pos 是腳底，scale = 身體的大小（身高與寬度取大的）。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

const PLAYER = { owner: 'player', priority: 'P2' } as const;
const BODY = { ...PLAYER, radius: 1, merge: false } as const;
const HELD = { ...BODY, sustained: true, duration: 'hold' } as const;

// ── 命中 ──

const THERMAL_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'element.thermal.hit',
  name: '熱能命中',
  element: 'thermal',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { flipbook: 'flame', count: 2, size: [0.3, 0.52], area: [0, 0.18], height: [0.1, 0.25], rise: 0.35, loop: false, glow: 2.6, life: 0.26 },
        { ribbon: 'streak', path: 'up', count: 5, reach: [0.05, 0.6], height: [0.05, 1], width: 0.022, grow: 0.12, tail: 0.35, glow: 3.4, life: 0.24 },
      ],
    },
  },
};

const ARC_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'element.arc.hit',
  name: '電弧命中',
  element: 'arc',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { ribbon: 'bolt', path: 'radial', count: 3, reach: [0, 1.4], height: [0.1, 0.08], width: 0.042, jitter: 0.2, glow: 3.8, life: 0.16 },
        { ribbon: 'bolt', path: 'radial', count: 4, reach: [0.45, 1.05], height: [0.12, 0.2], width: 0.024, jitter: 0.14, glow: 2.8, life: 0.2 },
      ],
    },
  },
};

const CORROSIVE_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'element.corrosive.hit',
  name: '腐蝕命中',
  element: 'corrosive',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { shard: 'drop', count: 10, sizeM: [0.07, 0.16], reach: [0.4, 1.3], pitch: [10, 60], glow: 2.4, life: 0.6 },
        { shard: 'drop', count: 4, sizeM: [0.18, 0.28], area: [0, 0.3], reach: [0.1, 0.35], pitch: [5, 25], glow: 1.5, life: 0.5 },
      ],
    },
  },
};

const CRYO_HIT: VfxRecipe = {
  ...PLAYER,
  id: 'element.cryo.hit',
  name: '冷凍命中',
  element: 'cryo',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { shard: 'ice', count: 8, sizeM: [0.24, 0.52], reach: [0.05, 0.4], pitch: [25, 80], spike: true, glow: 2.2, life: 0.28 },
        { at: 0.22, shard: 'ice', count: 6, sizeM: [0.05, 0.12], reach: [0.4, 1.1], pitch: [10, 60], glow: 0.8, life: 0.5, secondary: true },
      ],
    },
  },
};

// ── 觸發（第一層、凍結、連鎖）──

const IGNITE: VfxRecipe = {
  ...BODY,
  id: 'element.thermal.trigger',
  name: '著火',
  element: 'thermal',
  phases: {
    burst: {
      layers: [
        { flipbook: 'flame', count: 5, size: [0.16, 0.3], area: [0.06, 0.2], height: [0.42, 0.8], rise: 0.22, loop: false, glow: 3, life: 0.36 },
        { ribbon: 'streak', path: 'up', count: 7, reach: [0.12, 0.3], height: [0.4, 1.25], width: 0.022, grow: 0.3, tail: 0.18, glow: 3, life: 0.45, secondary: true },
      ],
    },
  },
};

const MELT: VfxRecipe = {
  ...BODY,
  id: 'element.corrosive.trigger',
  name: '蝕穿',
  element: 'corrosive',
  phases: {
    burst: {
      layers: [
        { shard: 'drop', count: 14, sizeM: [0.05, 0.14], area: [0.12, 0.24], height: [0.35, 0.8], reach: [0.12, 0.4], pitch: [-20, 30], glow: 1.5, life: 0.8 },
      ],
    },
  },
};

const FREEZE: VfxRecipe = {
  ...BODY,
  id: 'element.cryo.trigger',
  name: '凍結',
  element: 'cryo',
  phases: {
    burst: {
      layers: [
        { flipbook: 'mist', count: 5, size: [0.14, 0.28], area: [0.1, 0.24], height: [0.05, 0.5], out: 0.28, rush: 0.12, loop: false, life: 0.36, alpha: 0.45 },
        { shard: 'ice', count: 8, sizeM: [0.05, 0.13], area: [0.12, 0.24], height: [0.2, 0.8], reach: [0.2, 0.5], pitch: [0, 40], glow: 0.8, life: 0.6, secondary: true, motion: true },
      ],
    },
  },
};

/** 連鎖的一跳：粗電弧，加一條分岔。radius 1，pos = 起點，links = [終點, 岔出去的點]。 */
const CHAIN: VfxRecipe = {
  ...BODY,
  id: 'element.arc.trigger',
  name: '電弧連鎖',
  element: 'arc',
  phases: {
    burst: {
      layers: [
        { ribbon: 'bolt', path: 'link', count: 2, reach: [0, 1], width: 0.09, jitter: 0.05, glow: 3.8, life: 0.2 },
        { at: 0.04, ribbon: 'bolt', path: 'link', count: 2, reach: [0, 1], width: 0.03, jitter: 0.09, glow: 2.6, life: 0.18 },
      ],
    },
  },
};

/** 跳彈：一條直的白線（動能，不是電弧）。 */
const RICOCHET: VfxRecipe = {
  ...BODY,
  id: 'hit.ricochet',
  name: '跳彈',
  element: 'kinetic',
  phases: {
    burst: { layers: [{ ribbon: 'streak', role: 'aegis', path: 'link', count: 1, reach: [0, 1], width: 0.035, grow: 0.1, tail: 0.35, glow: 3, life: 0.16 }] },
  },
};

// ── 持續與殘留 ──

const BURN: VfxRecipe = {
  ...HELD,
  id: 'element.thermal',
  name: '燃燒',
  element: 'thermal',
  phases: {
    burst: {
      layers: [
        { flipbook: 'flame', count: 5, size: [0.22, 0.3], area: [0.12, 0.2], height: [0.58, 1], rise: 0.08, glow: 2.2, life: 0.7 },
        { flipbook: 'flame', count: 4, size: [0.13, 0.18], area: [0.16, 0.25], height: [0.2, 0.7], rise: 0.1, glow: 2.4, life: 0.55, secondary: true },
        { flipbook: 'smoke', matter: 'soot', count: 3, size: [0.09, 0.2], area: [0, 0.1], height: [0.98, 1.06], rise: 0.3, loop: true, life: 1.2, alpha: 0.32, secondary: true },
      ],
    },
    // 餘燼往上飄、焦黑處冒煙（2 秒）。
    end: {
      layers: [
        { ribbon: 'streak', path: 'up', count: 5, reach: [0.1, 0.24], height: [0.3, 1.3], width: 0.018, grow: 1.7, tail: 0.05, glow: 2, life: 1.9 },
        { flipbook: 'smoke', matter: 'soot', count: 3, size: [0.08, 0.2], area: [0.04, 0.16], height: [0.6, 1], rise: 0.45, life: 1.5, alpha: 0.4 },
      ],
    },
  },
};

/** 遠處的燃燒：兩片火舌。 */
const BURN_FAR: VfxRecipe = {
  ...HELD,
  id: 'element.thermal.far',
  name: '燃燒（遠處）',
  element: 'thermal',
  phases: {
    burst: { layers: [{ flipbook: 'flame', count: 2, size: [0.26, 0.32], area: [0.02, 0.12], height: [0.5, 0.85], rise: 0.08, glow: 2.2, life: 0.7 }] },
    end: { layers: [] },
  },
};

/** 燃燒中走過的地方：幾點火星。 */
const BURN_GROUND: VfxRecipe = {
  ...PLAYER,
  id: 'element.thermal.ground',
  name: '落地的火星',
  element: 'thermal',
  priority: 'P3',
  radius: 1,
  phases: {
    burst: {
      layers: [
        { ground: 'scorch', r: 0.45, glow: 0.5, life: 2, alpha: 0.55 },
        { shard: 'crystal', count: 4, sizeM: [0.02, 0.045], reach: [0.1, 0.5], pitch: [10, 60], glow: 0.7, life: 1.4, secondary: true },
      ],
    },
  },
};

const CORRODE: VfxRecipe = {
  ...HELD,
  id: 'element.corrosive',
  name: '腐蝕',
  element: 'corrosive',
  phases: {
    burst: { layers: [{ shard: 'drop', count: 12, sizeM: [0.05, 0.11], reach: [0.1, 0.24], height: [0.3, 0.85], drip: true, glow: 1.5, life: 1.1 }] },
    end: { layers: [] },
  },
};

/** 地上的蝕斑：慢慢變大、冒泡，4 秒。 */
const CORRODE_GROUND: VfxRecipe = {
  ...PLAYER,
  id: 'element.corrosive.ground',
  name: '蝕斑',
  element: 'corrosive',
  priority: 'P3',
  radius: 1,
  phases: { burst: { layers: [{ ground: 'etch', r: [0.35, 1], grow: 2.4, glow: 0.7, life: 4 }] } },
};

/** 電擊中：身體旁邊的折線（表面的跳電在著色器）。 */
const SHOCK: VfxRecipe = {
  ...HELD,
  id: 'element.arc',
  name: '電擊',
  element: 'arc',
  phases: {
    burst: {
      layers: [
        { ribbon: 'bolt', path: 'radial', count: 3, reach: [0.12, 0.42], height: [0.7, 0.45], width: 0.035, jitter: 0.09, glow: 3, life: 0.22 },
        { at: 0.16, ribbon: 'bolt', path: 'radial', count: 3, reach: [0.12, 0.4], height: [0.4, 0.75], width: 0.03, jitter: 0.09, glow: 3, life: 0.2 },
      ],
    },
    end: { layers: [] },
  },
};

/** 對地放電：links = [地面的點]；地上留下分岔的焦痕。 */
const SHOCK_GROUND: VfxRecipe = {
  ...PLAYER,
  id: 'element.arc.ground',
  name: '對地放電',
  element: 'arc',
  radius: 1,
  merge: false,
  phases: {
    burst: { layers: [{ ribbon: 'bolt', path: 'link', count: 1, reach: [0, 1], width: 0.05, jitter: 0.12, glow: 3.2, life: 0.16 }] },
  },
};
const SHOCK_SCAR: VfxRecipe = {
  ...PLAYER,
  id: 'element.arc.scar',
  name: '分岔的焦痕',
  element: 'arc',
  priority: 'P3',
  radius: 1,
  phases: { burst: { layers: [{ ribbon: 'vine', path: 'radial', count: 5, reach: [0.03, 0.95], height: [0.05, 0.05], width: 0.025, jitter: 0.05, grow: 0.06, glow: 0.5, life: 1.6 }] } },
};

const FROZEN: VfxRecipe = {
  ...HELD,
  id: 'element.cryo',
  name: '凍結中',
  element: 'cryo',
  phases: {
    burst: {
      layers: [
        { shard: 'ice', count: 8, sizeM: [0.22, 0.48], reach: [0.16, 0.32], pitch: [50, 82], spike: true, glow: 0.7, life: 'hold' },
        { ground: 'frost', r: [0.2, 0.55], grow: 0.25, glow: 0.8, alpha: 0.8, life: 'hold' },
      ],
    },
    // 解凍：冰殼碎成塊。
    end: {
      layers: [
        { shard: 'ice', count: 22, sizeM: [0.06, 0.2], area: [0.1, 0.24], height: [0.1, 0.9], reach: [0.2, 0.6], pitch: [-10, 40], glow: 0.7, life: 1.2, motion: true },
        { flipbook: 'mist', count: 4, size: [0.12, 0.24], area: [0.05, 0.2], height: [0.1, 0.6], out: 0.2, rush: 0.2, loop: false, life: 0.45, alpha: 0.4 },
      ],
    },
  },
};

/** 地上的霜花，3 秒。 */
const FROST_GROUND: VfxRecipe = {
  ...PLAYER,
  id: 'element.cryo.ground',
  name: '霜花',
  element: 'cryo',
  priority: 'P3',
  radius: 1,
  phases: { burst: { layers: [{ ground: 'frost', r: 0.9, glow: 0.7, life: 3 }] } },
};

export const ELEMENT_RECIPES: readonly VfxRecipe[] = [
  BURN, BURN_FAR, THERMAL_HIT, IGNITE, BURN_GROUND,
  SHOCK, ARC_HIT, CHAIN, SHOCK_GROUND, SHOCK_SCAR, RICOCHET,
  CORRODE, CORROSIVE_HIT, MELT, CORRODE_GROUND,
  FROZEN, CRYO_HIT, FREEZE, FROST_GROUND,
];

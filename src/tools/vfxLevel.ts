// 特效展示台的場地（M7-01，#vfx）：60 × 60 m 的平台，北面白石牆、東面暗鋼牆、南面與西面是開放的天空——三種背景各驗一次特效。
// 變體：base（一般特效）、boss:<生態區>（48 × 48 m 的 Boss 場地與四根柱子）、hazard:<機關>（用正式房間的 RoomKit 蓋出機關，外觀與任務地圖相同）、
// garden（M7-12：聖林的石牆、孢子霧與花台，驗證腐蝕、孢子霧與弱點琥珀同框時分得開）、forge（M7-11：煤黑的祭壇牆與熔融地面，驗證熱能技能和熔融同框時分得開；用 capture 的 variant 指定）。
import type { BossArenaGeometry } from '@/boss/BossSystem';
import type { ForgeHazardSource } from '@/hazards/forgeMarkers';
import type { GardenHazardSource } from '@/hazards/gardenHazards';
import type { HazardSource } from '@/hazards/roomHazards';
import { DataLevel } from '@/world/Level';
import type { LevelData, LevelPrimitive } from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import { CoolantKit } from '@/world/rooms/coolantCore/kit';
import { GardenKit } from '@/world/rooms/domeGarden/kit';
import { ForgeKit } from '@/world/rooms/forgeWorks/kit';
import type { RoomKit } from '@/world/rooms/RoomKit';

export const HAZARD_IDS = ['molten', 'press', 'vent', 'spore', 'belt', 'ice', 'vine', 'mover', 'grapple'] as const;
export type StageHazard = (typeof HAZARD_IDS)[number];
export type StageVariant = 'base' | `boss:${string}` | `hazard:${StageHazard}` | 'forge' | 'garden';

/** Boss 場地：中心在原點，尺寸與正式的競技場相同（四根柱子擋爐心爆燃）。 */
export const STAGE_ARENA: BossArenaGeometry = {
  center: [0, 0],
  floorY: 0,
  floorMin: [-24, -24],
  floorMax: [24, 24],
  wallMin: [-30, -30],
  wallMax: [30, 30],
  wallHeight: 16,
  barrier: { pos: [0, 4, 26], size: [8, 8, 0.6] },
  spawn: { pos: [0, 0, 20], yaw: 0 },
};

/** 牆的位置（原點到牆面，m）：一般特效離牆近一點，背景才塞得滿。 */
const WALL_NEAR = 18;
const WALL_BOSS = 31;
const WALL_HEIGHT = 24;
const SIZE = 60;

type HazardData = HazardSource & ForgeHazardSource & GardenHazardSource;

function hazardKit(id: StageHazard): RoomKit {
  const size = [SIZE, 20, SIZE] as const;
  switch (id) {
    case 'molten':
      return new ForgeKit('vfx', [...size]).molten('a', -3, -3, 3, 3);
    case 'press':
      return new ForgeKit('vfx', [...size]).press('a', 0, 0, 4, 4, 0, 0, 3.4, 13);
    case 'belt':
      return new ForgeKit('vfx', [...size]).belt('a', -6, -1.5, 6, 1.5, 'E');
    case 'vent':
      return new CoolantKit('vfx', [...size]).vent('a', 0, 0, 0, 'U', 6, 1.6, 0);
    case 'ice':
      return new CoolantKit('vfx', [...size]).ice('a', -4, -4, 4, 4);
    case 'spore':
      return new GardenKit('vfx', [...size]).spores('a', 0, 0, 3);
    case 'vine':
      return new GardenKit('vfx', [...size]).vine('a', [-5, 0, 0], [6, 0, 0], 1.3);
    case 'mover':
      return new GardenKit('vfx', [...size]).mover('a', [-5, 2, 0], [5, 2, 0], 3, { dwell: 0.5 });
    case 'grapple':
      return new ForgeKit('vfx', [...size]).cyl('post', 'trimDark', 0, 0, 0.5, 0, 4).cyl('ring', 'grapple', 0, 0, 1.6, 4, 4.4);
  }
}

function box(id: string, material: LevelMaterialId, min: readonly [number, number, number], max: readonly [number, number, number]): LevelPrimitive {
  return { id, type: 'box', material, pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

export function stageLevelData(variant: StageVariant): LevelData & HazardData {
  const [kind, arg] = variant.split(':') as [string, string | undefined];
  const wall = kind === 'boss' ? WALL_BOSS : WALL_NEAR;
  const x0 = wall - SIZE;
  const z1 = SIZE - wall;
  const primitives: LevelPrimitive[] = [
    box('floor', 'floor', [x0 - 1, -1, -wall - 1], [wall + 1, 0, z1 + 1]),
    box('wall-stone', 'trimStone', [x0 - 1, 0, -wall - 1], [wall + 1, WALL_HEIGHT, -wall]),
    box('wall-steel', 'trimDark', [wall, 0, -wall], [wall + 1, WALL_HEIGHT, z1 + 1]),
    // 埋在地板下的警示條紋：任務閘門用的材質，和場地一起載入貼圖。
    box('hazard-sample', 'hazard', [0, -3, 0], [0.1, -2.9, 0.1]),
  ];
  const data: LevelData & HazardData = {
    id: `vfx-stage:${variant}`,
    name: '特效展示台',
    version: 1,
    primitives,
    spawnPoints: [{ id: 'default', pos: [0, 0, 9], yaw: 0 }],
    checkpoints: [],
    killVolumes: [],
    zones: [],
    labels: [],
    look: 'skyCity',
    // 固定的背景與光線：不要遠景。
    vista: null,
  };
  if (kind === 'forge') {
    data.biome = 'forgeWorks';
    delete data.look;
    const swap: Record<string, LevelMaterialId> = { floor: 'forgeFloor', 'wall-stone': 'altarWall', 'wall-steel': 'altarTank' };
    for (const p of primitives) p.material = swap[p.id ?? ''] ?? p.material;
    // 特效的正後方與兩側各一塊熔融：同一個畫面裡都看得到。
    const kit = new ForgeKit('vfx', [SIZE, 20, SIZE]).molten('a', -7, -13, 7, -7).molten('b', 7.5, -6, 13, 6).molten('c', -13, -6, -7.5, 6);
    primitives.push(...kit.P);
    data.moltenZones = kit.moltenZones;
  } else if (kind === 'garden') {
    data.biome = 'domeGarden';
    delete data.look;
    const swap: Record<string, LevelMaterialId> = { floor: 'groveDeck', 'wall-stone': 'groveWall', 'wall-steel': 'groveRun' };
    for (const p of primitives) p.material = swap[p.id ?? ''] ?? p.material;
    // 正後方與右側各一團孢子霧，左側一排蕨與花、一棵樹：同一個畫面裡都看得到。
    const kit = new GardenKit('vfx', [SIZE, 20, SIZE]).spores('a', 0, -9, 3).spores('b', 9, 0, 3);
    primitives.push(...kit.P);
    data.sporeClouds = kit.sporeClouds;
    data.decor = [
      { kind: 'fungusBed', pos: [0, 0, -9], params: { radius: 2.9 } },
      { kind: 'fungusBed', pos: [9, 0, 0], params: { radius: 2.9 } },
      { kind: 'sacredTree', pos: [-9, 0, -9], params: { height: 8, dia: 0.8, trunk: 6.4, crown: 2.6, crownHeight: 2.6 } },
      ...[-6, 0, 6].map((z, i) => ({ kind: 'meadow', pos: [-9, 0, z] as [number, number, number], params: { width: 4, depth: 5, height: 0.33, dense: 3, bloom: 0.4, kind: i % 2 ? 'fern' : 'mixed' } })),
    ];
  } else if (kind === 'boss') {
    data.biome = arg!;
    delete data.look;
    for (const [i, x, z] of [[0, -11, -11], [1, 11, -11], [2, -11, 11], [3, 11, 11]] as const) primitives.push(box(`pylon-${i}`, 'trimStone', [x - 3.5, 0, z - 1], [x + 3.5, 10, z + 1]));
  } else if (kind === 'hazard') {
    const kit = hazardKit(arg as StageHazard) as RoomKit & HazardData;
    primitives.push(...kit.P);
    for (const key of ['iceZones', 'vents', 'moltenZones', 'belts', 'presses', 'vines', 'sporeClouds', 'movers'] as const) if (kit[key]) Object.assign(data, { [key]: kit[key] });
  }
  return data;
}

export class VfxStageLevel extends DataLevel {
  constructor(readonly variant: StageVariant) {
    super(stageLevelData(variant));
  }
}

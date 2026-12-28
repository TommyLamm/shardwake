// 命中外觀（M7-18）：打在世界上的子彈看起來像打到什麼，由材質 ID 決定，另存這一張表。
//
// SurfaceRegistry 的表面類型（metal、grate、glass、concrete、energy、hazard）是玩法資料：跑牆、抓鉤與聲音讀它，這裡不新增、不改寫。
// 許多石牆的表面類型是 metal，所以外觀不能只看表面類型；查不到材質時（移動平台、閘門）才退回表面類型。
// 新增材質時要在 MATERIAL_LOOK 加一列（tests/weapon-fx-m7.test.ts 會檢查每個材質都有）。
import type { SurfaceType } from '@/physics/SurfaceRegistry';
import type { LevelMaterialId } from '@/world/MaterialDefs';

export const IMPACT_LOOK_IDS = ['stone', 'metal', 'glass', 'ice', 'water', 'plant', 'molten', 'cloth', 'energy'] as const;
export type ImpactLook = (typeof IMPACT_LOOK_IDS)[number];

/** 彈孔的畫法（Decals 的著色器）；scorch 是爆炸的焦痕、melt 是光束熔出的亮斑。 */
export const DECAL_STYLE = { stone: 0, metal: 1, glass: 2, ice: 3, molten: 4, cloth: 5, scorch: 6, melt: 7, landing: 8 } as const;
export type DecalStyle = keyof typeof DECAL_STYLE;

export interface ImpactLookDef {
  readonly name: string;
  /** 特效配方（recipes/impacts.ts）。 */
  readonly recipe: string;
  /** 彈孔；null = 不留。scale 乘在武器的彈孔大小上（裂紋的範圍比洞大）。 */
  readonly decal: DecalStyle | null;
  readonly decalScale: number;
  /** 高溫邊緣幾秒冷掉。 */
  readonly heatTime: number;
  /** 火花：數量倍率與顏色（省略 = 依表面類型）。 */
  readonly sparks: number;
  readonly sparkColor?: string;
  readonly sparkIntensity?: number;
}

export const IMPACT_LOOKS: Readonly<Record<ImpactLook, ImpactLookDef>> = {
  stone: { name: '石', recipe: 'impact.stone', decal: 'stone', decalScale: 1.7, heatTime: 0.05, sparks: 0.18, sparkColor: '#ffd9a0', sparkIntensity: 3 },
  metal: { name: '金屬', recipe: 'impact.metal', decal: 'metal', decalScale: 1.2, heatTime: 0.4, sparks: 1.6, sparkColor: '#ffc887', sparkIntensity: 6 },
  glass: { name: '玻璃', recipe: 'impact.glass', decal: 'glass', decalScale: 3.4, heatTime: 0.05, sparks: 0.4, sparkColor: '#dcefff', sparkIntensity: 3 },
  ice: { name: '冰', recipe: 'impact.ice', decal: 'ice', decalScale: 3, heatTime: 0.05, sparks: 0 },
  water: { name: '水', recipe: 'impact.water', decal: null, decalScale: 1, heatTime: 0.05, sparks: 0 },
  plant: { name: '植物', recipe: 'impact.plant', decal: null, decalScale: 1, heatTime: 0.05, sparks: 0 },
  molten: { name: '熔融', recipe: 'impact.molten', decal: 'molten', decalScale: 4, heatTime: 0.6, sparks: 1, sparkColor: '#ff8a2a', sparkIntensity: 5 },
  cloth: { name: '布', recipe: 'impact.cloth', decal: 'cloth', decalScale: 1.5, heatTime: 0.05, sparks: 0 },
  energy: { name: '能量面', recipe: 'impact.energy', decal: null, decalScale: 1, heatTime: 0.05, sparks: 1 },
};

/** 查不到材質時依表面類型。 */
export const SURFACE_LOOK: Readonly<Record<SurfaceType, ImpactLook>> = { metal: 'metal', grate: 'metal', concrete: 'stone', glass: 'glass', energy: 'energy', hazard: 'metal' };

/** 材質 ID → 命中外觀（型別要求每個關卡材質都有）。 */
export const MATERIAL_LOOK: Readonly<Record<LevelMaterialId, ImpactLook>> = {
  floor: 'stone', wall: 'stone', spawn: 'stone', trialWall: 'stone', trialTower: 'stone', trialArena: 'stone', trialPlatform: 'stone', trialCover: 'stone', range: 'stone', pit: 'stone',
  slide: 'stone', climb: 'stone', platform: 'stone', tower: 'stone', arena: 'stone', trimStone: 'stone', hubFloor: 'stone', hubWall: 'stone', hubCeiling: 'stone', cityPaving: 'stone',
  cityTerrace: 'stone', cityHall: 'stone', templeWall: 'stone', templeTrim: 'stone', templeDeck: 'stone', cityPool: 'stone', cityPlanter: 'stone', coolFloor: 'stone', coolBasin: 'stone',
  coolCurb: 'stone', tombWall: 'stone', tombTrim: 'stone', tombDeck: 'stone', forgeFloor: 'stone', forgeHall: 'stone', forgeBasin: 'stone', forgeCurb: 'stone', forgeSlag: 'stone',
  gardenFloor: 'stone', gardenWall: 'stone', gardenHall: 'stone', gardenWallFar: 'stone', gardenPool: 'stone', gardenPlanter: 'stone', ruinStoneSky: 'stone', ruinFarSky: 'stone',
  ruinCoreSky: 'stone', ruinStoneCool: 'stone', ruinCoreCool: 'stone', ruinStoneForge: 'stone', ruinCoreForge: 'stone', ruinStoneGarden: 'stone', ruinCoreGarden: 'stone', ruinShade: 'stone',
  ruinInlay: 'stone', tombProcession: 'stone', tombInlay: 'stone', altarWall: 'stone', altarTrim: 'stone', altarDeck: 'stone', altarProcession: 'stone', altarInlay: 'stone', altarAsh: 'stone',
  altarSlag: 'stone', groveWall: 'stone', groveTrim: 'stone', groveDeck: 'stone', ruinBandSky: 'stone', ruinBandCool: 'stone', ruinBandForge: 'stone', ruinBandGarden: 'stone', ruinLiveSky: 'stone',
  ruinLiveCool: 'stone', ruinLiveForge: 'stone', ruinLiveGarden: 'stone', ruinProcession: 'stone', ruinOrbit: 'stone', ruinFrost: 'stone', ruinRoot: 'stone', grate: 'stone',
  wallrun: 'metal', cover: 'metal', arenaEdge: 'metal', hazard: 'metal', trimBrass: 'metal', trimDark: 'metal', hubDeck: 'metal', hubTrim: 'metal', cityFacade: 'metal', cityFacadeFar: 'metal',
  cityRunWall: 'metal', cityTrim: 'metal', cityTrimFar: 'metal', cityTrain: 'metal', templeRun: 'metal', templeRail: 'metal', templeGrate: 'metal', templeWreck: 'metal', cityAccent: 'metal',
  coolDeck: 'metal', coolWall: 'metal', coolHall: 'metal', coolWallFar: 'metal', coolRunWall: 'metal', coolTrim: 'metal', coolTrimFar: 'metal', coolTank: 'metal', tombRun: 'metal', tombRail: 'metal',
  tombGrate: 'metal', tombTank: 'metal', coolAccent: 'metal', forgeDeck: 'metal', forgeWall: 'metal', forgeWallFar: 'metal', forgeRunWall: 'metal', forgeTrim: 'metal', forgeTrimFar: 'metal',
  forgeMachine: 'metal', forgeAccent: 'metal', forgeBelt: 'metal', gardenDeck: 'metal', gardenRunWall: 'metal', gardenTrim: 'metal', gardenTrimFar: 'metal', gardenAccent: 'metal', ruinBrass: 'metal',
  ruinSteel: 'metal', altarRun: 'metal', altarRail: 'metal', altarGrate: 'metal', altarTank: 'metal', altarRust: 'metal', groveRun: 'metal', groveRail: 'metal', ruinPlate: 'metal',
  ruinScale: 'metal', citySkyLid: 'metal',
  glass: 'glass', hubGlass: 'glass', cityGlass: 'glass', coolGlass: 'glass', forgeGlass: 'glass', gardenGlass: 'glass',
  coolFrost: 'ice', coolIce: 'ice', ruinSnow: 'ice', ruinIce: 'ice', tombIce: 'ice', tombGlow: 'ice', tombDeep: 'ice',
  cityWater: 'water', coolLiquid: 'water', gardenWater: 'water', groveFall: 'water', grovePool: 'water',
  hubWood: 'plant', cityFoliage: 'plant', gardenLeaf: 'plant', gardenLeafLight: 'plant', gardenBark: 'plant', gardenBloom: 'plant', groveGrate: 'plant', groveBark: 'plant', groveLeaf: 'plant',
  groveLeafLight: 'plant', groveBloom: 'plant', groveMoss: 'plant', groveGlow: 'plant', groveFoliage: 'plant',
  forgeMolten: 'molten', glowMolten: 'molten', ruinMolten: 'molten',
  clothTeal: 'cloth', clothRust: 'cloth', hubCanvas: 'cloth', ruinClothTeal: 'cloth', ruinClothRust: 'cloth',
  marker: 'energy', grapple: 'energy', glowCyan: 'energy', glowMagenta: 'energy', glowOrange: 'energy', lampWarm: 'energy', lampCool: 'energy', interactLine: 'energy', hubLight: 'energy',
  groveSpring: 'energy',
};

const BY_ID: Readonly<Record<string, ImpactLook | undefined>> = MATERIAL_LOOK;

/** 打到的東西是什麼樣子：先看材質，再看表面類型。 */
export function impactLookOf(material: string | null | undefined, surface: SurfaceType): ImpactLook {
  // 發光的表面（抓鉤點、標線）維持能量的外觀。
  return (material ? BY_ID[material] : undefined) ?? SURFACE_LOOK[surface] ?? 'metal';
}

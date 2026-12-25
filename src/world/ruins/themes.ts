// 遺跡構件的主題（M7-04）：每個生態區對應一位守序者，以及各材質槽用哪個關卡材質。
// 石材共用 stationPanel／concreteSlab 兩張貼圖，換區只換底色；浮雕一區只用晶紋帶、隊伍與該區紋樣三張。
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { WardenId } from '@/world/glyphs';
import type { RuinSlot } from '@/world/ruins/mesh';

// molten、slag 是「這一區裡面會發光的東西」與「它冷掉、變暗的樣子」：熔爐＝熔流與爐渣，冷卻核心＝內部發光的冰與冰裡的黑影（M7-10）。
// 熔爐工區的 snow＝灰燼、ice＝氧化鐵紅的鐵件、slag＝熔融表面的黑色結殼（M7-11）。
export interface RuinTheme {
  id: string;
  warden: WardenId;
  /** 守序者的名字（樣品間、調參面板）。 */
  name: string;
  slots: Readonly<Record<RuinSlot, LevelMaterialId>>;
  /** 遠景（DecorItem.far）改用的材質：深一階，隔著薄霧才有明暗，不會糊成一片白；全部併成一個材質 = 一個 draw call。 */
  far?: Readonly<Partial<Record<RuinSlot, LevelMaterialId>>>;
  /** 葉片的材質（M7-12）；省略 = 這一區沒有葉片。 */
  foliage?: LevelMaterialId;
  /** 落下的水與水花的材質（M7-12）；省略 = 不畫。 */
  falls?: LevelMaterialId;
  /** 中、低畫質再併掉哪些槽（M7-11：每間房少幾個 draw call；共用的合併見 RuinDecor 的 MERGE_*）。 */
  merge?: Readonly<Record<'medium' | 'low', Readonly<Partial<Record<RuinSlot, RuinSlot>>>>>;
}

const COMMON = {
  shade: 'ruinShade',
  steel: 'ruinSteel',
  plate: 'ruinPlate',
  brass: 'ruinBrass',
  lamp: 'lampWarm',
  procession: 'ruinProcession',
  leaf: 'gardenLeaf',
  leafLight: 'gardenLeafLight',
  bark: 'gardenBark',
  bloom: 'gardenBloom',
  snow: 'ruinSnow',
  ice: 'ruinIce',
  slag: 'forgeSlag',
  molten: 'ruinMolten',
  inlay: 'ruinInlay',
} as const satisfies Partial<Record<RuinSlot, LevelMaterialId>>;

export const RUIN_THEMES: Readonly<Record<string, RuinTheme>> = {
  skyCity: { id: 'skyCity', warden: 'ringbearer', name: '持環者', slots: { ...COMMON, stone: 'ruinStoneSky', core: 'ruinCoreSky', cloth: 'ruinClothTeal', band: 'ruinBandSky', bandLive: 'ruinLiveSky', motif: 'ruinOrbit' }, far: { stone: 'ruinFarSky', core: 'ruinFarSky', shade: 'ruinFarSky', steel: 'ruinFarSky', plate: 'ruinFarSky', brass: 'ruinFarSky', band: 'ruinFarSky' } },
  coolantCore: { id: 'coolantCore', warden: 'sleeper', name: '沉眠者', slots: { ...COMMON, stone: 'ruinStoneCool', core: 'ruinCoreCool', cloth: 'ruinClothTeal', band: 'ruinBandCool', bandLive: 'ruinLiveCool', motif: 'ruinFrost', procession: 'tombProcession', inlay: 'tombInlay', ice: 'tombIce', molten: 'tombGlow', slag: 'tombDeep' } },
  forgeWorks: { id: 'forgeWorks', warden: 'smith', name: '鍛者', slots: { ...COMMON, stone: 'ruinStoneForge', core: 'ruinCoreForge', cloth: 'ruinClothRust', band: 'ruinBandForge', bandLive: 'ruinLiveForge', motif: 'ruinScale', steel: 'altarRail', procession: 'altarProcession', inlay: 'altarInlay', snow: 'altarAsh', ice: 'altarRust', slag: 'altarSlag' }, merge: { medium: { ice: 'steel', slag: 'steel', inlay: 'steel' }, low: { ice: 'steel', slag: 'steel', inlay: 'steel', brass: 'steel', snow: 'stone', motif: 'stone' } } },
  domeGarden: { id: 'domeGarden', warden: 'grower', name: '育者', slots: { ...COMMON, stone: 'ruinStoneGarden', core: 'ruinCoreGarden', cloth: 'ruinClothTeal', band: 'ruinBandGarden', bandLive: 'ruinLiveGarden', motif: 'ruinRoot', steel: 'groveRail', bark: 'groveBark', leaf: 'groveLeaf', leafLight: 'groveLeafLight', bloom: 'groveBloom', snow: 'groveMoss', molten: 'groveGlow', ice: 'grovePool' }, foliage: 'groveFoliage', falls: 'groveFall', merge: { medium: { bark: 'bark', inlay: 'core', slag: 'shade' }, low: { bark: 'bark', inlay: 'stone', slag: 'steel', brass: 'steel', snow: 'leaf', core: 'stone', motif: 'stone', procession: 'stone' } } },
};

/** 不認得的生態區用市區的主題。 */
export function ruinTheme(id: string | undefined): RuinTheme {
  return RUIN_THEMES[id ?? 'skyCity'] ?? RUIN_THEMES.skyCity!;
}

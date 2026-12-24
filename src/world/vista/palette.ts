// 遠景的顏色與圖樣（M7-08）：材質槽 → 底色與圖樣編號。遠景只有一個材質、一個著色器程式，外觀寫在頂點上。
// 底色是「沒有大氣時」的顏色；霧化、受光與天候由著色器依色調檔處理，換天候不用重建網格。
import type { RuinSlot } from '@/world/ruins/mesh';

/** 圖樣編號（vistaShader.ts 的分支順序；只能往後加）。 */
export const VISTA_PATTERNS = ['stone', 'facade', 'metal', 'ice', 'leaf', 'molten', 'lamp', 'crystal', 'seam', 'void', 'ember', 'pollen', 'rock'] as const;
export type VistaPattern = (typeof VISTA_PATTERNS)[number];
export const patternId = (p: VistaPattern): number => VISTA_PATTERNS.indexOf(p);

export type VistaSurface = readonly [color: number, pattern: VistaPattern];
export type VistaPalette = Readonly<Partial<Record<RuinSlot, VistaSurface>>> & { readonly stone: VistaSurface };

const COMMON = {
  steel: [0x4a4640, 'metal'],
  plate: [0x8f8878, 'metal'],
  brass: [0x8a6a38, 'metal'],
  shade: [0x2e2b2a, 'rock'],
  lamp: [0xffd9a0, 'lamp'],
  cloth: [0x4c7a78, 'rock'],
  leaf: [0x55703a, 'leaf'],
  leafLight: [0x74884a, 'leaf'],
  bark: [0x5c4a38, 'rock'],
  bloom: [0xd8b878, 'leaf'],
  snow: [0xc8d4dc, 'rock'],
  ice: [0x7ba6bc, 'ice'],
  slag: [0x3c3634, 'rock'],
  molten: [0xff7a2a, 'molten'],
  inlay: [0x8a6a38, 'metal'],
} as const;

/** 群眾與配角。 */
export const VISTA_PALETTES: Readonly<Record<string, VistaPalette>> = {
  skyCity: { ...COMMON, stone: [0x9c8f7a, 'stone'], core: [0x7c705e, 'rock'], plate: [0xa39d90, 'facade'], band: [0x8d806c, 'stone'], bandLive: [0x9fe8ff, 'seam'], procession: [0x8d806c, 'stone'], motif: [0x8d806c, 'stone'] },
  coolantCore: { ...COMMON, stone: [0x7d8c96, 'stone'], core: [0x61707c, 'rock'], plate: [0x71838e, 'facade'], lamp: [0xa8e4ff, 'lamp'], leaf: [0x6c8a90, 'leaf'], band: [0x6f7f8a, 'stone'], bandLive: [0x8ce8ff, 'seam'], procession: [0x6f7f8a, 'stone'], motif: [0x6f7f8a, 'stone'] },
  forgeWorks: { ...COMMON, stone: [0x6e5f55, 'stone'], core: [0x574a42, 'rock'], plate: [0x5e5148, 'metal'], band: [0x62544a, 'stone'], bandLive: [0xffb060, 'seam'], procession: [0x62544a, 'stone'], motif: [0x62544a, 'stone'] },
  domeGarden: { ...COMMON, stone: [0x8d8b74, 'stone'], core: [0x6c6b56, 'rock'], plate: [0x8a8c78, 'metal'], ice: [0x8fb4ae, 'ice'], band: [0x7c7b64, 'stone'], bandLive: [0xc8f080, 'seam'], procession: [0x7c7b64, 'stone'], motif: [0x7c7b64, 'stone'] },
};

/** 晶格外殼：六角裝甲板偏冷、肋很暗，和石造的神殿分得開。 */
export const SHELL_PALETTE: VistaPalette = { ...COMMON, stone: [0x8d9096, 'metal'], plate: [0x9a9fa6, 'metal'], core: [0x74787e, 'metal'], steel: [0x3c3e44, 'metal'], shade: [0x34353a, 'rock'] };

export const vistaPalette = (biome: string): VistaPalette => VISTA_PALETTES[biome] ?? VISTA_PALETTES.skyCity!;

/** 底部地形的兩種底色（低處、高處）。 */
export const VISTA_GROUND: Readonly<Record<string, { low: VistaSurface; high: VistaSurface; vein?: VistaSurface }>> = {
  coolantCore: { low: [0x5c86a0, 'ice'], high: [0xb4c8d4, 'rock'], vein: [0x16304a, 'rock'] },
  forgeWorks: { low: [0x2c2624, 'rock'], high: [0x54463e, 'rock'], vein: [0xff7a2a, 'molten'] },
  domeGarden: { low: [0x4c6a3c, 'leaf'], high: [0x6c8450, 'leaf'] },
};

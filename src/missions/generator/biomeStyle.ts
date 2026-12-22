// 生態區的外觀替換（M5-04a）：任務地圖的隱藏平台與 Boss 競技場是各區共用的幾何，依生態區換材質與名稱。
// 幾何、id 與旗標（跑牆、抓鉤）完全不變；晴空市區原樣回傳。
import type { HiddenArea } from '@/missions/generator/content';
import type { MissionArena } from '@/world/levels/BossArena';
import type { LevelPrimitive } from '@/world/LevelData';
import { LEVEL_MATERIAL_TABLE } from '@/world/MaterialDefs';
import { COOLANT_MATERIAL_MAP } from '@/world/rooms/coolantCore/kit';
import { FORGE_MATERIAL_MAP } from '@/world/rooms/forgeWorks/kit';
import { GARDEN_MATERIAL_MAP } from '@/world/rooms/domeGarden/kit';

interface BiomeStyle {
  materials: Readonly<Partial<Record<string, string>>>;
  arenaName: string;
}

export const BIOME_STYLES: Readonly<Partial<Record<string, BiomeStyle>>> = {
  coolantCore: {
    materials: { ...COOLANT_MATERIAL_MAP, wall: 'coolWall', arena: 'coolFloor', tower: 'coolRunWall', platform: 'coolDeck' },
    arenaName: '霜脈競技場',
  },
  forgeWorks: {
    materials: { ...FORGE_MATERIAL_MAP, wall: 'forgeWall', arena: 'forgeFloor', tower: 'forgeRunWall', platform: 'forgeDeck' },
    arenaName: '鑄核競技場',
  },
  domeGarden: {
    materials: { ...GARDEN_MATERIAL_MAP, wall: 'gardenWall', arena: 'gardenFloor', tower: 'gardenRunWall', platform: 'gardenDeck' },
    arenaName: '萌芽競技場',
  },
};

/** 換材質：跑牆與抓鉤旗標固定成原材質的結果（換了外觀，移動玩法不變）。 */
function restyle(p: LevelPrimitive, style: BiomeStyle): LevelPrimitive {
  const material = style.materials[p.material];
  if (!material) return p;
  const from = LEVEL_MATERIAL_TABLE[p.material];
  const to = LEVEL_MATERIAL_TABLE[material];
  const flags = { ...p.flags };
  for (const k of ['wallRunnable', 'grappleable'] as const) {
    const want = p.flags?.[k] ?? from?.[k] ?? false;
    if (p.flags?.[k] !== undefined || want !== (to?.[k] ?? false)) flags[k] = want;
  }
  return { ...p, material, ...(Object.keys(flags).length > 0 ? { flags } : {}) } as LevelPrimitive;
}

export function styleArena(arena: MissionArena, biome: string): MissionArena {
  const style = BIOME_STYLES[biome];
  if (!style) return arena;
  return { ...arena, primitives: arena.primitives.map((p) => restyle(p, style)), zone: { ...arena.zone, name: style.arenaName } };
}

/** 隱藏平台（直接改寫清單裡的基本體）。 */
export function styleHidden(hidden: HiddenArea[], biome: string): void {
  const style = BIOME_STYLES[biome];
  if (!style) return;
  for (const h of hidden) h.primitives = h.primitives.map((p) => restyle(p, style));
}
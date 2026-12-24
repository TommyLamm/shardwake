// 各生態區的房間模組登記（M5-04a）：生成器、模組預覽、俯瞰圖都經由這裡找模組，不直接依賴某一區。
// 新生態區：在 ROOM_SETS 加一列（模組建構函式 + 設定表），再到 biomes.ts 登記外觀。
// 每區 = 14 個手工房間 + 15 個共用房型（M6-04，shared/）；生成器另外為每一間加上鏡像（mirror.ts）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { COOLANT_PARAMS, COOLANT_ROOMS } from '@/world/rooms/coolantCore';
import { FORGE_PARAMS, FORGE_ROOMS } from '@/world/rooms/forgeWorks';
import { GARDEN_PARAMS, GARDEN_ROOMS } from '@/world/rooms/domeGarden';
import { baseRoomId, mirrorModule } from '@/world/rooms/mirror';
import { sharedRoomSet } from '@/world/rooms/shared/rooms';
import type { SHARED_THEMES } from '@/world/rooms/shared/themes';
import { SKY_CITY_PARAMS, SKY_CITY_ROOMS } from '@/world/rooms/skyCity';
import type { SkyCityRoomParams } from '@/world/rooms/skyCity/params';

export type RoomParams = SkyCityRoomParams;

export interface BiomeRoomSet {
  rooms: Readonly<Record<string, (cfg?: RoomKitConfig) => RoomModule>>;
  params: Readonly<Record<string, RoomParams>>;
}

/** 手工房間 + 該生態區的共用房型。 */
function withShared(biome: keyof typeof SHARED_THEMES, own: BiomeRoomSet): BiomeRoomSet {
  const shared = sharedRoomSet(biome);
  return { rooms: { ...own.rooms, ...shared.rooms }, params: { ...own.params, ...shared.params } };
}

export const ROOM_SETS: Readonly<Record<string, BiomeRoomSet>> = {
  skyCity: withShared('skyCity', { rooms: SKY_CITY_ROOMS, params: SKY_CITY_PARAMS }),
  coolantCore: withShared('coolantCore', { rooms: COOLANT_ROOMS, params: COOLANT_PARAMS }),
  forgeWorks: withShared('forgeWorks', { rooms: FORGE_ROOMS, params: FORGE_PARAMS }),
  domeGarden: withShared('domeGarden', { rooms: GARDEN_ROOMS, params: GARDEN_PARAMS }),
};

/** 所有生態區的模組 id（調參面板與 #room=<id>）。 */
export const ALL_ROOM_IDS: readonly string[] = Object.values(ROOM_SETS).flatMap((s) => Object.keys(s.params));

function setOf(id: string): BiomeRoomSet | null {
  return Object.values(ROOM_SETS).find((s) => Object.hasOwn(s.params, id)) ?? null;
}

export function isBiomeRoom(id: string): boolean {
  return setOf(baseRoomId(id)) !== null;
}

/** 模組的設定（鏡像沿用原本的）。 */
export function roomParams(id: string): RoomParams | null {
  const base = baseRoomId(id);
  return setOf(base)?.params[base] ?? null;
}

/** 產生單一模組（未知 id 時丟錯）。id 結尾是 ~m 時給左右鏡像版（預覽與檢查用；M7-09）。 */
export function buildBiomeRoom(id: string, cfg?: RoomKitConfig): RoomModule {
  const base = baseRoomId(id);
  const build = setOf(base)?.rooms[base];
  if (!build) throw new Error(`未知的房間模組「${id}」`);
  return base === id ? build(cfg) : mirrorModule(build(cfg));
}

/** 產生一個生態區的全部模組（依設定表的順序）。 */
export function buildBiomeRooms(biome: string, cfg?: RoomKitConfig): RoomModule[] {
  const set = Object.hasOwn(ROOM_SETS, biome) ? ROOM_SETS[biome] : undefined;
  if (!set) throw new Error(`生態區「${biome}」沒有房間模組`);
  return Object.keys(set.params).map((id) => set.rooms[id]!(cfg));
}
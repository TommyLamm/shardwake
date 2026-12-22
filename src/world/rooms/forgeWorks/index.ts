// 熔爐工區（M5-04b）的 14 個房間模組。FORGE_ROOMS[id](cfg) 產生模組；每次呼叫都會依當前設定重新產生。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { forgeAntechamber, forgeBend, forgeChute, forgeConveyor, forgeEntry, forgeVault } from '@/world/rooms/forgeWorks/basic';
import { forgeCasting, forgeCrucible, forgeGantry, forgeMill, forgeMolds, forgeStamping } from '@/world/rooms/forgeWorks/combat';
import { FORGE_ROOM_IDS, type ForgeRoomId } from '@/world/rooms/forgeWorks/params';
import { forgeHoist, forgeStack } from '@/world/rooms/forgeWorks/vertical';

export { FORGE_PARAMS, FORGE_ROOM_IDS, type ForgeRoomId } from '@/world/rooms/forgeWorks/params';

export const FORGE_ROOMS: Record<ForgeRoomId, (cfg?: RoomKitConfig) => RoomModule> = {
  'forge-entry': forgeEntry,
  'forge-conveyor': forgeConveyor,
  'forge-bend': forgeBend,
  'forge-chute': forgeChute,
  'forge-stamping': forgeStamping,
  'forge-molds': forgeMolds,
  'forge-gantry': forgeGantry,
  'forge-crucible': forgeCrucible,
  'forge-casting': forgeCasting,
  'forge-mill': forgeMill,
  'forge-stack': forgeStack,
  'forge-hoist': forgeHoist,
  'forge-vault': forgeVault,
  'forge-antechamber': forgeAntechamber,
};

/** 產生全部模組。 */
export function buildForgeRooms(cfg?: RoomKitConfig): RoomModule[] {
  return FORGE_ROOM_IDS.map((id) => FORGE_ROOMS[id](cfg));
}

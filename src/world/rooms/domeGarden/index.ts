// 穹頂花園（M5-04c）的 14 個房間模組。GARDEN_ROOMS[id](cfg) 產生模組；每次呼叫都會依當前設定重新產生。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { domeAntechamber, domeArcade, domeBend, domeCascade, domeEntry, domeSeedvault } from '@/world/rooms/domeGarden/basic';
import { domeBiolab, domeCanopy, domeCourt, domeGrove, domeNursery, domeValley } from '@/world/rooms/domeGarden/combat';
import { GARDEN_ROOM_IDS, type GardenRoomId } from '@/world/rooms/domeGarden/params';
import { domeFarm, domeSpiral } from '@/world/rooms/domeGarden/vertical';

export { GARDEN_PARAMS, GARDEN_ROOM_IDS, type GardenRoomId } from '@/world/rooms/domeGarden/params';

export const GARDEN_ROOMS: Record<GardenRoomId, (cfg?: RoomKitConfig) => RoomModule> = {
  'dome-entry': domeEntry,
  'dome-arcade': domeArcade,
  'dome-bend': domeBend,
  'dome-cascade': domeCascade,
  'dome-court': domeCourt,
  'dome-nursery': domeNursery,
  'dome-canopy': domeCanopy,
  'dome-grove': domeGrove,
  'dome-valley': domeValley,
  'dome-biolab': domeBiolab,
  'dome-spiral': domeSpiral,
  'dome-farm': domeFarm,
  'dome-seedvault': domeSeedvault,
  'dome-antechamber': domeAntechamber,
};

/** 產生全部模組。 */
export function buildGardenRooms(cfg?: RoomKitConfig): RoomModule[] {
  return GARDEN_ROOM_IDS.map((id) => GARDEN_ROOMS[id](cfg));
}

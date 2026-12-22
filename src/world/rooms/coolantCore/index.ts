// 冷卻核心（M5-04a）的 14 個房間模組。COOLANT_ROOMS[id](cfg) 產生模組；每次呼叫都會依當前設定重新產生。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { coolAntechamber, coolBend, coolEntry, coolGallery, coolSluice, coolVault } from '@/world/rooms/coolantCore/basic';
import { coolBasin, coolCatwalk, coolPumps, coolRacks, coolRavine, coolReactor } from '@/world/rooms/coolantCore/combat';
import { COOLANT_ROOM_IDS, type CoolantRoomId } from '@/world/rooms/coolantCore/params';
import { coolLift, coolShaft } from '@/world/rooms/coolantCore/vertical';

export { COOLANT_PARAMS, COOLANT_ROOM_IDS, type CoolantRoomId } from '@/world/rooms/coolantCore/params';

export const COOLANT_ROOMS: Record<CoolantRoomId, (cfg?: RoomKitConfig) => RoomModule> = {
  'cool-entry': coolEntry,
  'cool-gallery': coolGallery,
  'cool-bend': coolBend,
  'cool-sluice': coolSluice,
  'cool-pumps': coolPumps,
  'cool-racks': coolRacks,
  'cool-catwalk': coolCatwalk,
  'cool-basin': coolBasin,
  'cool-ravine': coolRavine,
  'cool-reactor': coolReactor,
  'cool-shaft': coolShaft,
  'cool-lift': coolLift,
  'cool-vault': coolVault,
  'cool-antechamber': coolAntechamber,
};

/** 產生全部模組。 */
export function buildCoolantRooms(cfg?: RoomKitConfig): RoomModule[] {
  return COOLANT_ROOM_IDS.map((id) => COOLANT_ROOMS[id](cfg));
}
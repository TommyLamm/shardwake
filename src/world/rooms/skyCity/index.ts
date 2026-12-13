// 晴空市區（M4-03）的 14 個房間模組。SKY_CITY_ROOMS[id](cfg) 產生模組；每次呼叫都會依當前設定重新產生。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { cityAntechamber, cityBend, cityEntry, cityRailway, cityStreet, cityVault } from '@/world/rooms/skyCity/basic';
import { cityCanyon, cityFountain, cityMarket, cityOverpass, cityPlaza, cityStation } from '@/world/rooms/skyCity/combat';
import { SKY_CITY_ROOM_IDS, type SkyCityRoomId } from '@/world/rooms/skyCity/params';
import { cityAtrium, cityWell } from '@/world/rooms/skyCity/vertical';

export { SKY_CITY_PARAMS, SKY_CITY_ROOM_IDS, type SkyCityRoomId } from '@/world/rooms/skyCity/params';

export const SKY_CITY_ROOMS: Record<SkyCityRoomId, (cfg?: RoomKitConfig) => RoomModule> = {
  'city-entry': cityEntry,
  'city-street': cityStreet,
  'city-bend': cityBend,
  'city-railway': cityRailway,
  'city-fountain': cityFountain,
  'city-market': cityMarket,
  'city-overpass': cityOverpass,
  'city-plaza': cityPlaza,
  'city-canyon': cityCanyon,
  'city-station': cityStation,
  'city-atrium': cityAtrium,
  'city-well': cityWell,
  'city-vault': cityVault,
  'city-antechamber': cityAntechamber,
};

export function isSkyCityRoom(id: string): id is SkyCityRoomId {
  return (SKY_CITY_ROOM_IDS as string[]).includes(id);
}

/** 產生全部模組。 */
export function buildSkyCityRooms(cfg?: RoomKitConfig): RoomModule[] {
  return SKY_CITY_ROOM_IDS.map((id) => SKY_CITY_ROOMS[id](cfg));
}

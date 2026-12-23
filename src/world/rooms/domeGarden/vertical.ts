// 穹頂花園（M5-04c）：垂直井 ×2（入口在地面、出口高 18 m）。主線是坡道；藤蔓與移動平台是捷徑，掉下去都落在下層的地板。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { SIGN } from '@/world/rooms/RoomKit';
import { GardenKit } from '@/world/rooms/domeGarden/kit';
import { GARDEN_PARAMS } from '@/world/rooms/domeGarden/params';

/** 垂直井「螺旋花梯」：沿四面牆螺旋上升的坡道，南門地面進、西門 18 m 出；中央 12 m 的樹樁頂可以用藤蔓抄近路。 */
export function domeSpiral(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-spiral'];
  const k = new GardenKit('dome-spiral', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('w', 'W', 5, 18);
  k.shell();
  k.dome(28, 6);
  // 與冷卻核心的螺旋井方向相反（順時針 ↔ 逆時針）。
  k.ramp('ramp-1', 'cityTerrace', -9.5, 0.1, 3, 4.5, 8.2, 'N', 0);
  k.terrace('land-nw', -11, -11, -8, -4, 4.5, { edges: ['E'] });
  k.terrace('land-nw2', -8, -11, -5, -8, 4.5, { edges: ['S'] });
  k.ramp('ramp-2', 'cityTerrace', -0.5, -9.5, 3, 4.5, 9, 'E', 4.5);
  k.terrace('land-ne', 4, -11, 11, -8, 9, { edges: ['S'] });
  k.terrace('land-ne2', 8, -8, 11, -5, 9, { edges: ['W'] });
  k.ramp('ramp-3', 'cityTerrace', 9.5, -0.5, 3, 4.5, 9, 'S', 9);
  k.terrace('land-se', 8, 4, 11, 11, 13.5, { edges: ['W'] });
  k.terrace('land-se2', 5, 8, 8, 11, 13.5, { edges: ['N'] });
  k.ramp('ramp-4', 'cityTerrace', 0.5, 9.5, 3, 4.5, 9, 'W', 13.5);
  k.terrace('land-sw', -11, 8, -4, 11, 18, { edges: ['N', 'E'] });
  k.terrace('land-sw2', -11, 2, -8, 8, 18, { edges: ['E'] });
  k.railing('rail-top', 'z', 2, 8, -7.95, 18);
  k.cyl('stump', 'gardenBark', 0, 0, 5, 0, 11.6, undefined, 24);
  k.cyl('stump-crown', 'cityTrim', 0, 0, 5.4, 11.6, 12, undefined, 24);
  k.cyl(null, 'trimBrass', 0, 0, 5.46, 11.7, 11.8, { noCollide: true }, 24);
  k.fern(-1.4, 1.5, 0.9, 0.9, 12);
  k.vine('stump', [5, 0, 5.5], [0.4, 12, -0.4], 1.6);
  k.grapple('high', 0, 25, 0, k.H - 0.2);
  k.grapple('nw', -6, 14, -6, k.H - 0.2);
  k.runPanel('e', 'E', -4, 4, 2, 8);
  k.runPanel('n', 'N', -4, 4, 10, 16);
  k.spores('ground', 4.8, -4.6, 2);
  k.cover('cv-1', 5.4, 1, 1, 2.4, 1.1, 'E');
  k.bed('bed-1', -5.8, -5.4, -4.2, -2.6, 0.8, 'E');
  k.hang(-9.5, -7, 1.8, 3.8, 1.4, 3, 6);
  k.hang(9.5, -7, 6.4, 8.3, 1.4, 2, 6);
  k.hang(9.5, 7, 10.9, 12.8, 1.4, 3, 6);
  k.fern(-9.8, -9.8, 0.9, 0.8, 4.5).fern(9.8, -9.8, 0.9, 0.8, 9).fern(9.8, 9.8, 0.9, 0.8, 13.5).fern(-6, 9.9, 0.8, 0.7, 0);
  k.spawn('ground', 2.6, -6).spawn('ground', -5.2, 4).spawn('ledge', -9.5, -7, 4.5).spawn('ledge', 9.5, -7, 9);
  k.spawn('ledge', 9.5, 7, 13.5).spawn('top', -9.5, 9.5, 18);
  k.loot('cache-stump', 'cache', [0, 12, 1.4]);
  k.sign('螺旋花梯', '↑ 上層溫室 18 m', [0, 4, 10.6], 180, 1.1, SIGN.main);
  k.sign('攀緣植物區', undefined, [10.85, 21, 0], -90, 1.6, SIGN.plain);
  k.zone('top', '頂層出口', [-11, 18, 2], [-4, 22, 11], { pos: [-9.5, 18, 9.5], yaw: 90 });
  return k.build({ name: p.name, kind: 'shaft', tags: ['vertical'], floorLevels: [0, 4.5, 9, 12, 13.5, 18], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 垂直井「垂直農場」：兩側牆的折返坡道，南門地面進、北門 18 m 出；中央的水耕塔可以跑牆，旁邊的升降平台接 6 m 與 12 m 兩層。 */
export function domeFarm(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-farm'];
  const k = new GardenKit('dome-farm', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0, 18);
  k.shell();
  k.dome(28, 6);
  k.ramp('ramp-1', 'cityTerrace', 7.5, 1, 3, 6, 14, 'N', 0);
  k.terrace('land-n6', -9, -13, 9, -6, 6, { edges: ['S'] });
  k.ramp('ramp-2', 'cityTerrace', -7.5, 1, 3, 6, 14, 'S', 6);
  k.terrace('land-s12', -9, 8, 9, 13, 12, { edges: ['N'] });
  k.ramp('ramp-3', 'cityTerrace', 7.5, 1, 3, 6, 14, 'N', 12);
  k.terrace('land-n18', -4, -13, 9, -6, 18, { edges: ['S', 'W'] });
  k.tower('tower', -1.7, -1, 2.1, 3, 15, 0, 'cityRunWall');
  k.runMark('tower-e', [2.12, 0, 2.5], [2.12, 0, -0.5], 13);
  k.runMark('tower-w', [-1.72, 0, -0.5], [-1.72, 0, 2.5], 13);
  for (const y of [3, 6, 9, 12]) k.deco(null, 'trimBrass', [-1.75, y, -1.05], [2.15, y + 0.06, 3.05]);
  k.mover('lift', [-3.9, 6, -4.4], [-3.9, 12, 6.4], 5, { size: [3, 0.4, 3], dwell: 2 });
  k.vine('top', [4, 12, 10.8], [4, 18, -9.4], 1.5);
  k.grapple('tower', 0.2, 17, 1, k.H - 0.2);
  k.grapple('south', 0, 16, 10.5, k.H - 0.2);
  k.spores('ground', 0, -5, 2.2);
  k.bed('bed-1', -5.4, 1.5, -3.8, 5, 0.8, 'E');
  k.cover('cv-1', 3.8, -3.6, 1, 2.4, 1.1, 'E');
  k.cover('cv-2', 3, -9, 1, 2.4, 1.1, 'W', 6);
  k.hang(0, -5.9, 3.2, 5.3, 8, 0.1, 9);
  k.hang(0, 7.9, 9.2, 11.3, 8, 0.1, 9);
  k.fern(-8, -12, 0.9, 0.8, 6).fern(8, 12, 0.8, 0.8, 12).fern(-8, 12, 0.8, 0.8, 0).fern(8, -12, 0.8, 0.8, 18);
  k.spawn('ground', 4, 8.5).spawn('ground', -4.5, -3.5).spawn('ledge', 6, -9, 6).spawn('ledge', -5, -9, 6);
  k.spawn('ledge', -2, 10.5, 12).spawn('top', 6, -9, 18);
  k.loot('cache-ledge', 'cache', [-6, 12, 11]);
  k.sign('垂直農場', '水耕塔・六層', [0, 9, 12.6], 180, 1.1, SIGN.main);
  k.sign('本週收成 2.4 t', undefined, [0, 27, -12.6], 0, 1.4, SIGN.plain);
  k.sign('↑ 頂層 18 m', undefined, [8.85, 9, 4], -90, 0.8, SIGN.warn);
  k.zone('top', '頂層出口', [-4, 18, -13], [9, 22, -6], { pos: [0, 18, -8], yaw: 0 });
  return k.build({ name: p.name, kind: 'shaft', tags: ['vertical'], floorLevels: [0, 6, 12, 18], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

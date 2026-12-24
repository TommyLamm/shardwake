// 冷卻核心（M5-04a）：垂直井 ×2（入口在地面、出口高 18 m）。坡道坡度都在 27° 以下；噴口只放在地面，坡道與平台上沒有（不會把人推下去）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { SIGN } from '@/world/rooms/RoomKit';
import { coolantKit } from '@/world/rooms/coolantCore/theme';
import { applyTheme } from '@/world/rooms/theme';
import { COOLANT_PARAMS } from '@/world/rooms/coolantCore/params';

/** 垂直井「螺旋冷卻井」：沿四面牆螺旋上升的坡道，南門地面進、東門 18 m 出；中央 12 m 高的冷卻槽頂可以抓鉤抄近路。 */
export function coolShaft(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-shaft'];
  const k = coolantKit('cool-shaft', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('e', 'E', 5, 18);
  k.shell();
  k.ramp('ramp-1', 'cityTerrace', 9.5, 0.5, 3, 4.5, 9, 'N', 0);
  k.terrace('land-ne', 8, -11, 11, -4, 4.5, { edges: ['W'] });
  k.terrace('land-ne2', 5, -11, 8, -8, 4.5, { edges: ['S'] });
  k.ramp('ramp-2', 'cityTerrace', 0.5, -9.5, 3, 4.5, 9, 'W', 4.5);
  k.terrace('land-nw', -11, -11, -4, -8, 9, { edges: ['S'] });
  k.terrace('land-nw2', -11, -8, -8, -5, 9, { edges: ['E'] });
  k.ramp('ramp-3', 'cityTerrace', -9.5, -0.5, 3, 4.5, 9, 'S', 9);
  k.terrace('land-sw', -11, 4, -8, 11, 13.5, { edges: ['E'] });
  k.terrace('land-sw2', -8, 8, -5, 11, 13.5, { edges: ['N'] });
  k.ramp('ramp-4', 'cityTerrace', -0.5, 9.5, 3, 4.5, 9, 'E', 13.5);
  k.terrace('land-se', 4, 8, 11, 11, 18, { edges: ['N', 'W'] });
  k.terrace('land-se2', 8, 2, 11, 8, 18, { edges: ['W'] });
  k.railing('rail-top', 'z', 2, 8, 7.95, 18);
  k.tank('core', 0, 0, 5, 12);
  k.cyl(null, 'trimDark', 0, 0, 0.5, 12, 30, { noCollide: true }, 12);
  k.grapple('high', 0, 26, 0, k.H - 0.2);
  k.grapple('ne', 6, 14, -6, k.H - 0.2);
  k.runPanel('w', 'W', -4, 4, 2, 8);
  k.runPanel('n', 'N', -4, 4, 10, 16);
  k.ice('floor', -7, -6, 7, 5.5);
  k.vent('ground', -5, 0, -4, 'U', 4.5, 1.3, 0.4);
  k.cover('cv-1', -5, 3, 2.4, 1, 1.1, 'S');
  k.cover('cv-2', 5, -4, 1, 2.4, 1.1, 'W');
  k.spawn('ground', -4, -6).spawn('ground', 5.5, 4).spawn('ledge', 9.5, -8, 4.5).spawn('ledge', -9.5, -8, 9);
  k.spawn('ledge', -9.5, 7, 13.5).spawn('top', 9.5, 9.5, 18);
  k.loot('cache-core', 'cache', [0, 12, 1.2]);
  k.sign('螺旋冷卻井', '↑ 上層循環 18 m', [0, 4, 10.6], 180, 1.1, SIGN.main);
  k.sign('−196 °C', undefined, [-10.85, 22, 0], 90, 2, SIGN.plain);
  k.zone('top', '頂層出口', [4, 18, 2], [11, 22, 11], { pos: [9.5, 18, 9.5], yaw: -90 });
  applyTheme(k, 'shaft');
  return k.build({ name: p.name, kind: 'shaft', tags: ['vertical'], floorLevels: [0, 4.5, 9, 12, 13.5, 18], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 垂直井「維修升降井」：兩側牆的折返坡道，南門地面進、北門 18 m 出；中央的升降機柱可以跑牆，柱頂有抓鉤點。 */
export function coolLift(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-lift'];
  const k = coolantKit('cool-lift', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0, 18);
  k.shell();
  k.ramp('ramp-1', 'cityTerrace', -7.5, 1, 3, 6, 14, 'N', 0);
  k.terrace('land-n6', -9, -13, 9, -6, 6, { edges: ['S'] });
  k.ramp('ramp-2', 'cityTerrace', 7.5, 1, 3, 6, 14, 'S', 6);
  k.terrace('land-s12', -9, 8, 9, 13, 12, { edges: ['N'] });
  k.ramp('ramp-3', 'cityTerrace', -7.5, 1, 3, 6, 14, 'N', 12);
  k.terrace('land-n18', -9, -13, 4, -6, 18, { edges: ['S', 'E'] });
  k.tower('lift', -2, -1, 2, 3, 15, 0, 'cityRunWall');
  k.runMark('lift-e', [2.02, 0, 2.5], [2.02, 0, -0.5], 13);
  k.runMark('lift-w', [-2.02, 0, -0.5], [-2.02, 0, 2.5], 13);
  k.grapple('lift', 0, 17, 1, k.H - 0.2);
  k.grapple('south', 0, 16, 10.5, k.H - 0.2);
  k.ice('landing', -5, -12, 5, -7, 6);
  k.pump('pump-1', 5, 4, 'z', 'W');
  k.cover('cv-1', -4, -3, 1, 2.4, 1.1, 'E');
  k.cover('cv-2', 2, -8, 1, 2.4, 1.1, 'W', 6);
  k.spawn('ground', -4, 8).spawn('ground', 3.5, -4).spawn('ledge', -6, -9, 6).spawn('ledge', 5, -9, 6);
  k.spawn('ledge', 4, 10.5, 12).spawn('top', -4, -9, 18);
  k.loot('cache-ledge', 'cache', [6, 12, 10.5]);
  k.sign('維修升降井', '升降機停用・請走坡道', [0, 9, 12.6], 180, 1.1, SIGN.plain);
  k.sign('主幹管接點', undefined, [0, 28, -12.85], 0, 1.6, SIGN.main);
  k.sign('↑ 頂層 18 m', undefined, [-8.85, 9, 4], 90, 0.8, SIGN.warn);
  k.zone('top', '頂層出口', [-9, 18, -13], [4, 22, -6], { pos: [0, 18, -8], yaw: 0 });
  applyTheme(k, 'lift');
  return k.build({ name: p.name, kind: 'shaft', tags: ['vertical'], floorLevels: [0, 6, 12, 18], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}
// 熔爐工區（M5-04b）：垂直井 ×2（入口在地面、出口高 18 m）。熔融只放在井底，坡道與平台上沒有液壓機；高處的輸送帶順著行進方向送，帶尾離邊緣夠遠。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { SIGN } from '@/world/rooms/RoomKit';
import { forgeKit } from '@/world/rooms/forgeWorks/theme';
import { applyTheme } from '@/world/rooms/theme';
import { FORGE_PARAMS } from '@/world/rooms/forgeWorks/params';

/** 垂直井「爐塔螺旋井」：沿四面牆螺旋上升的坡道，南門地面進、西門 18 m 出；中央 12 m 高的爐心頂可以抓鉤抄近路，井底北側是熔融池。 */
export function forgeStack(cfg?: RoomKitConfig): RoomModule {
  const p = FORGE_PARAMS['forge-stack'];
  const k = forgeKit('forge-stack', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('w', 'W', 5, 18);
  k.shell();
  k.ramp('ramp-1', 'cityTerrace', -9.5, 0.5, 3, 4.5, 9, 'N', 0);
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
  k.terrace('land-sw2', -11, 2, -7, 8, 18, { edges: ['E'] });
  k.railing('rail-top', 'z', 2, 8, -6.95, 18);
  k.crucible('core', 0, 0, 5, 12);
  k.cyl(null, 'glowMolten', 0, 0, 0.5, 12, 30, { noCollide: true }, 12);
  k.grapple('high', 0, 26, 0, k.H - 0.2);
  k.grapple('nw', -6, 14, -6, k.H - 0.2);
  k.runPanel('e', 'E', -4, 4, 2, 8);
  k.runPanel('n', 'N', -4, 4, 10, 16);
  k.molten('floor', -6.5, -7.6, 7, -3.2);
  k.cover('cv-1', 5, 3, 2.4, 1, 1.1, 'S');
  k.cover('cv-2', -5, 1, 1, 2.4, 1.1, 'E');
  k.spawn('ground', 7.5, -1).spawn('ground', -5.5, 5).spawn('ledge', -9.5, -8, 4.5).spawn('ledge', 9.5, -8, 9);
  k.spawn('ledge', 9.5, 7, 13.5).spawn('top', -9.5, 9.5, 18);
  k.loot('cache-core', 'cache', [0, 12, 1.2]);
  k.sign('爐塔螺旋井', '↑ 上層爐台 18 m', [0, 4, 10.6], 180, 1.1, SIGN.warn);
  k.sign('1200 °C', undefined, [10.85, 22, 0], -90, 2, SIGN.plain);
  k.zone('top', '頂層出口', [-11, 18, 2], [-4, 22, 11], { pos: [-9.5, 18, 9.5], yaw: 90 });
  applyTheme(k, 'stack');
  return k.build({ name: p.name, kind: 'shaft', tags: ['vertical'], floorLevels: [0, 4.5, 9, 12, 13.5, 18], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 垂直井「上料升降井」：兩側牆的折返坡道，南門地面進、北門 18 m 出；兩層平台的輸送帶順著路線送，中央的升降機柱可以跑牆。 */
export function forgeHoist(cfg?: RoomKitConfig): RoomModule {
  const p = FORGE_PARAMS['forge-hoist'];
  const k = forgeKit('forge-hoist', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0, 18);
  k.shell();
  k.ramp('ramp-1', 'cityTerrace', 7.5, 1, 3, 6, 14, 'N', 0);
  k.terrace('land-n6', -9, -13, 9, -6, 6, { edges: ['S'] });
  k.ramp('ramp-2', 'cityTerrace', -7.5, 1, 3, 6, 14, 'S', 6);
  k.terrace('land-s12', -9, 8, 9, 13, 12, { edges: ['N'] });
  k.ramp('ramp-3', 'cityTerrace', 7.5, 1, 3, 6, 14, 'N', 12);
  k.terrace('land-n18', -4, -13, 9, -6, 18, { edges: ['S', 'W'] });
  k.belt('n6', -5, -11.4, 5, -8.6, 'W', 2.4, 6);
  k.belt('s12', -5, 9.6, 5, 12.2, 'E', 2.4, 12);
  k.molten('sump', -8.4, -12.4, 5, -7.4);
  k.tower('lift', -2, -1, 2, 3, 15, 0, 'cityRunWall');
  k.runMark('lift-w', [-2.02, 0, 2.5], [-2.02, 0, -0.5], 13);
  k.runMark('lift-e', [2.02, 0, -0.5], [2.02, 0, 2.5], 13);
  k.grapple('lift', 0, 17, 1, k.H - 0.2);
  k.grapple('south', 0, 16, 10.5, k.H - 0.2);
  k.machine('machine-1', -5, 4, 'z', 'E');
  k.cover('cv-1', 4, -3, 1, 2.4, 1.1, 'W');
  k.cover('cv-2', -2, -7.4, 2.4, 0.8, 1.1, 'S', 6);
  k.spawn('ground', 4, 8).spawn('ground', -3.5, -4).spawn('ledge', 6, -9, 6).spawn('ledge', -6, -9, 6);
  k.spawn('ledge', -4, 10.5, 12).spawn('top', 4, -9, 18);
  k.loot('cache-ledge', 'cache', [-6.4, 12, 10.5]);
  k.sign('上料升降井', '升降機停用・請走坡道', [0, 9, 12.6], 180, 1.1, SIGN.plain);
  k.sign('爐頂料場', undefined, [0, 28, -12.85], 0, 1.6, SIGN.warn);
  k.sign('↑ 頂層 18 m', undefined, [8.85, 9, 4], -90, 0.8, SIGN.main);
  k.zone('top', '頂層出口', [-4, 18, -13], [9, 22, -6], { pos: [0, 18, -8], yaw: 0 });
  applyTheme(k, 'hoist');
  return k.build({ name: p.name, kind: 'shaft', tags: ['vertical'], floorLevels: [0, 6, 12, 18], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

// 晴空市區（M4-03）：垂直井 ×2（入口在地面、出口高 18 m）。坡道坡度都在 27° 以下（導航 40°、玩家 50°）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { RoomKit, SIGN } from '@/world/rooms/RoomKit';
import { SKY_CITY_PARAMS } from '@/world/rooms/skyCity/params';

/**
 * 垂直井「中庭垂直井」：沿四面牆螺旋上升的坡道（每段升 4.5 m、長 9 m），南門地面進、東門 18 m 出；
 * 中央 16 m 見方的天井有全像燈柱與中層浮台（抓鉤或跑牆過去），可以抄近路。
 */
export function cityAtrium(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-atrium'];
  const k = new RoomKit('city-atrium', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('e', 'E', 5, 18);
  k.shell();
  // 螺旋：東 → 北 → 西 → 南。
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
  // 中央天井：燈柱與中層浮台。
  k.cyl('column', 'cityPlanter', 0, 0, 2.4, 0, 9, undefined, 20);
  k.box('float', 'cityTerrace', [-2.5, 8.6, -2.5], [2.5, 9, 2.5]);
  k.deco(null, 'glowCyan', [-2.55, 8.75, -2.55], [2.55, 8.85, 2.55]);
  k.cyl(null, 'glowCyan', 0, 0, 0.5, 9, 30, { noCollide: true }, 12);
  k.grapple('high', 0, 26, 0, k.H - 0.2);
  k.grapple('ne', 6, 14, -6, k.H - 0.2);
  k.runPanel('w', 'W', -4, 4, 2, 8);
  k.runPanel('n', 'N', -4, 4, 10, 16);
  k.planter('pl-1', -6, 3, -3, 5, 0.9, 'N');
  k.planter('pl-2', 3, -6, 5, -3, 0.9, 'W');
  k.cover('cv-1', -4, -5, 2.4, 1, 1.1, 'S');
  k.spawn('ground', -5, -5).spawn('ground', 5, 5).spawn('ledge', 9.5, -8, 4.5).spawn('ledge', -9.5, -8, 9);
  k.spawn('ledge', -9.5, 7, 13.5).spawn('top', 9.5, 9.5, 18);
  k.loot('cache-float', 'cache', [0, 9, 0]);
  k.sign('中庭', '↑ 第七環線月台 18 m', [0, 4, 10.6], 180, 1.2, SIGN.cyan);
  k.sign('LUMA·RA', undefined, [-10.85, 22, 0], 90, 2.2, SIGN.cyan);
  k.sign('晴空電台', 'FM 88.6', [0, 26, -10.85], 0, 1.6, SIGN.magenta);
  k.zone('top', '頂層出口', [4, 18, 2], [11, 22, 11], { pos: [9.5, 18, 9.5], yaw: -90 });
  return k.build({ name: p.name, kind: 'shaft', tags: ['vertical'], floorLevels: [0, 4.5, 9, 13.5, 18], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/**
 * 垂直井「塔樓天井」：兩側牆的折返坡道（每段升 6 m、長 14 m），南門地面進、北門 18 m 出；
 * 中央的玻璃帷幕柱可以跑牆，柱頂的抓鉤點可以直接上到 12 m 的南側平台。
 */
export function cityWell(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-well'];
  const k = new RoomKit('city-well', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0, 18);
  k.shell();
  k.ramp('ramp-1', 'cityTerrace', 7.5, 1, 3, 6, 14, 'N', 0);
  k.terrace('land-n6', -9, -13, 9, -6, 6, { edges: ['S'] });
  k.ramp('ramp-2', 'cityTerrace', -7.5, 1, 3, 6, 14, 'S', 6);
  k.terrace('land-s12', -9, 8, 9, 13, 12, { edges: ['N'] });
  k.ramp('ramp-3', 'cityTerrace', 7.5, 1, 3, 6, 14, 'N', 12);
  k.terrace('land-n18', -4, -13, 9, -6, 18, { edges: ['S', 'W'] });
  // 中央的帷幕柱（可跑牆），柱頂抓鉤。
  k.tower('core', -2, -1, 2, 3, 15);
  k.runMark('core-e', [2.02, 0, 2.5], [2.02, 0, -0.5], 14);
  k.runMark('core-w', [-2.02, 0, -0.5], [-2.02, 0, 2.5], 14);
  k.grapple('core', 0, 17, 1, k.H - 0.2);
  k.grapple('south', 0, 16, 10.5, k.H - 0.2);
  k.planter('pl-1', -5, 5, -3, 7, 0.9, 'N');
  k.cover('cv-1', 4, -3, 1, 2.4, 1.1, 'W');
  k.cover('cv-2', -4, -4, 2.4, 1, 1.1, 'S', 6);
  k.spawn('ground', -4, 8).spawn('ground', 4, 6).spawn('ledge', -6, -9, 6).spawn('ledge', 5, -9, 6);
  k.spawn('ledge', -4, 10.5, 12).spawn('top', 4, -9, 18);
  k.loot('cache-ledge', 'cache', [-6, 12, 10.5]);
  k.sign('塔樓天井', '晴空住宅・東棟', [0, 9, 12.6], 180, 1.4, SIGN.white);
  k.sign('QELVO', '水務・頂樓水塔', [0, 28, -12.85], 0, 1.8, SIGN.cyan);
  k.sign('↑ 頂層 18 m', undefined, [8.85, 9, 4], -90, 0.8, SIGN.orange);
  k.zone('top', '頂層出口', [-4, 18, -13], [9, 22, -6], { pos: [0, 18, -8], yaw: 0 });
  return k.build({ name: p.name, kind: 'shaft', tags: ['vertical'], floorLevels: [0, 6, 12, 18], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

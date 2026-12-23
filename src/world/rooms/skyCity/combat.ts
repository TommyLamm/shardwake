// 晴空市區（M4-03）：小型戰鬥 ×3、大型戰鬥 ×3（多層、可跑牆）。座標見 RoomFormat.ts（-Z 為北，地面 y = 0）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { RoomKit, SIGN } from '@/world/rooms/RoomKit';
import { SKY_CITY_PARAMS } from '@/world/rooms/skyCity/params';

/** 小型戰鬥「噴泉小廣場」：中央噴泉水池，東西兩側 3 m 的平台（坡道上去），南側玻璃雨遮；三個門（南、北、西）。 */
export function cityFountain(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-fountain'];
  const k = new RoomKit('city-fountain', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0);
  k.door('w', 'W', -6);
  k.shell();
  k.pool('pool', -5, -5, 5, 5, { rim: 0.6 });
  k.cyl('fountain', 'cityPlanter', 0, 0, 2, 0, 1.8, undefined, 20);
  k.cyl(null, 'glowCyan', 0, 0, 2.1, 1.74, 1.82, { noCollide: true }, 20);
  k.cyl('fountain-top', 'cityTrim', 0, 0, 0.9, 1.8, 3.2, undefined, 12);
  k.coverAt(0, 0, 10, 10, 'S');
  k.coverAt(0, 0, 10, 10, 'N');
  // 東平台與坡道（往東升）。
  k.terrace('terrace-e', 9, -12, 15, 12, 3, { edges: ['W'] });
  k.ramp('ramp-e', 'cityTerrace', 6, -9, 4, 3, 6, 'E');
  k.railing('rail-e', 'z', -6, 12, 9.05, 3);
  k.link('drop-e', [9.5, 3, 8], [7, 0, 8], false);
  // 西平台與坡道（往西升），避開西門。
  k.terrace('terrace-w', -15, 2, -9, 12, 3, { edges: ['E', 'N'] });
  k.ramp('ramp-w', 'cityTerrace', -6, 10, 4, 3, 6, 'W');
  k.link('drop-w', [-9.5, 3, 4], [-7, 0, 4], false);
  k.canopy('canopy-s', -8, 10, 8, 13, 5);
  k.runPanel('n-w', 'N', -14, -5, 1, 7);
  k.runPanel('n-e', 'N', 5, 14, 1, 7);
  k.grapple('center', 0, 11, 0, k.H - 0.2);
  k.grapple('nw', -11, 9, -10, k.H - 0.2);
  // 掩體。
  k.planter('pl-nw', -10, -11, -7, -9, 0.9, 'S');
  k.planter('pl-ne', 4, -13, 7, -11, 0.9, 'S');
  k.cover('cv-sw', -8, 5, 1, 2.4, 1.1, 'E');
  k.cover('cv-e', 12, -4, 2, 1, 1.1, 'S', 3);
  k.cover('cv-w', -12, 8, 2, 1, 1.1, 'S', 3);
  k.vehicle('car', 9, 6, 'z', 'W');
  k.spawn('north', -8, -13).spawn('north', 8, -14).spawn('east', 12, -8, 3).spawn('east', 12, 8, 3);
  k.spawn('west', -12, 6, 3).spawn('center', -9, -3).spawn('center', 7, 2).spawn('south', -12, 13.5);
  k.sign('噴泉廣場', 'QELVO 水務・公共用水', [0, 10, -14.85], 0, 2.2, SIGN.cyan);
  k.sign('晴空市集 →', undefined, [14.85, 8, 0], -90, 1.2, SIGN.white);
  k.sign('禁止戲水', '水深 0.4 m', [-4.6, 1.6, 5.6], 0, 0.5, SIGN.orange);
  k.zone('terrace-e', '東平台', [9, 3, -12], [15, 7, 12], { pos: [12, 3, 0], yaw: 90 });
  return k.build({ name: p.name, kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 3], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 小型戰鬥「市集騎樓」：中間六座攤位（櫃台當掩體、橘色雨棚），西側 4.5 m 的騎樓步道（支柱、坡道），東牆的跑牆面板。 */
export function cityMarket(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-market'];
  const k = new RoomKit('city-market', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('e', 'E', -8);
  k.shell();
  // 西側騎樓步道。
  k.terrace('arcade', -13, -16, -8, 7, 4.5, { edges: ['E'] });
  for (let z = -14; z <= 6; z += 5) k.cyl(null, 'cityTrim', -8.4, z, 0.6, 0, 3.9, undefined, 12);
  k.ramp('arcade-ramp', 'cityTerrace', -10.5, 11.5, 5, 4.5, 9, 'N');
  k.railing('arcade-rail', 'z', -16, -1, -8.05, 4.5);
  k.link('arcade-drop', [-8.5, 4.5, 2], [-6.5, 0, 2], false);
  // 攤位。
  const stalls: [number, number, string][] = [
    [-1, -10, '鮮果'],
    [6, -10, '義體維修'],
    [-1, -1, '晶片回收'],
    [6, -1, '熱湯麵'],
    [-1, 8, '舊零件'],
    [6, 8, '電池交換'],
  ];
  stalls.forEach(([x, z, name], i) => {
    k.cover(`stall-${i}`, x, z, 3.2, 1.2, 1.1, i % 2 === 0 ? 'S' : 'N');
    k.box(`stall-${i}-post-a`, 'cityTrim', [x - 1.55, 1.1, z - 0.55], [x - 1.4, 2.5, z - 0.4]);
    k.box(`stall-${i}-post-b`, 'cityTrim', [x + 1.4, 1.1, z - 0.55], [x + 1.55, 2.5, z - 0.4]);
    k.deco(`stall-${i}-awning`, 'cityAccent', [x - 1.9, 2.5, z - 1.4], [x + 1.9, 2.62, z + 0.9]);
    k.sign(name, undefined, [x, 3.05, z + 0.95], 0, 0.42, i % 2 === 0 ? SIGN.cyan : SIGN.orange);
  });
  k.runPanel('e', 'E', -3, 15, 1, 8);
  k.grapple('north', -3, 10, -12, k.H - 0.2);
  k.grapple('south', 3, 10, 12, k.H - 0.2);
  k.planter('pl-1', 9, -15, 12, -13, 0.9, 'S');
  k.spawn('north', -4, -14).spawn('north', 6, -14).spawn('west', -10.5, -12, 4.5).spawn('west', -10.5, 4, 4.5);
  k.spawn('east', 10, 8).spawn('east', 10, 14).spawn('center', 2.5, -5);
  k.sign('晴空市集', '週末夜市・天氣晴', [0, 9, -16.85], 0, 2.6, SIGN.orange);
  k.sign('騎樓', '↑ 二樓步道', [-12.85, 7.5, -4], 90, 1.0, SIGN.cyan);
  k.zone('arcade', '騎樓步道', [-13, 4.5, -16], [-8, 8, 7], { pos: [-10.5, 4.5, -6], yaw: 0 });
  return k.build({ name: p.name, kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 4.5], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 小型戰鬥「高架匝道」：西門地面、東門高 6 m；高架車道（下方是有支柱的下層街道）與往西下降的匝道。 */
export function cityOverpass(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-overpass'];
  const k = new RoomKit('city-overpass', p.size, cfg);
  k.door('w', 'W', 4);
  k.door('e', 'E', -4, 6);
  k.shell();
  k.terrace('deck', 2, -9, 17, 1, 6, { thickness: 0.8, edges: ['S', 'W'] });
  k.ramp('ramp', 'cityPaving', -5, -4, 10, 6, 14, 'E');
  for (const x of [5, 10, 15]) {
    for (const z of [-8, 0]) k.cyl(`col-${x}-${z}`, 'cityTrim', x, z, 0.9, 0, 5.2, undefined, 16);
  }
  k.box('deck-beam-s', 'cityTrim', [2, 4.6, 0.6], [17, 5.2, 1]);
  k.box('deck-beam-n', 'cityTrim', [2, 4.6, -9], [17, 5.2, -8.6]);
  k.railing('deck-rail', 'x', 4, 17, 0.95, 6);
  k.link('deck-drop', [4, 6, 0.5], [4, 0, 3], false);
  k.runPanel('s-w', 'S', -16, -2, 1, 8);
  k.runPanel('s-e', 'S', 2, 16, 1, 8);
  k.grapple('west', -6, 12, 8, k.H - 0.2);
  k.grapple('under', 7.5, 4, -4);
  k.vehicle('car-deck', 11, -5, 'x', 'S', 6);
  k.vehicle('car-low-1', 9, 7, 'x', 'N');
  k.vehicle('car-low-2', -9, 9, 'x', 'N');
  k.cover('cv-1', -14, -10, 1, 2.4, 1.1, 'E');
  k.cover('cv-2', 14, 11, 2.4, 1, 1.1, 'N');
  k.planter('pl-1', -2, 10, 2, 12, 0.9, 'N');
  k.spawn('deck', 12, -2, 6).spawn('deck', 6, -6, 6).spawn('lower', 8, 9).spawn('lower', 14, 6).spawn('lower', -4, 9);
  k.spawn('west', -15, -6).spawn('west', -15, -12);
  k.sign('天穹大道', '限速 120・懸浮車道', [0, 13, -12.85], 0, 2.4, SIGN.cyan);
  k.sign('匝道出口', '← 下層街道', [16.85, 9, 6], -90, 1.0, SIGN.orange);
  k.zone('deck', '高架車道', [2, 6, -9], [17, 10, 1], { pos: [10, 6, -4], yaw: 90 });
  return k.build({ name: p.name, kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 6], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/**
 * 大型戰鬥「天穹廣場」：中央大水池與水晶雕塑；西側 6 m 的高台（接西門）、東側 4 m 的平台；北側兩棟高樓之間 12 m 的玻璃天橋；
 * 南側 14 m 的懸浮軌道（支柱可當掩體），頭頂 24 m 有列車通過。四個門（南北大門、東門、西門 6 m）。
 */
export function cityPlaza(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-plaza'];
  const k = new RoomKit('city-plaza', p.size, cfg);
  k.door('s', 'S', 0, 0, 'gate');
  k.door('n', 'N', 0, 0, 'gate');
  k.door('e', 'E', 10);
  k.door('w', 'W', -10, 6);
  k.shell();
  // 中央水池與雕塑。
  k.pool('pool', -8, -6, 8, 6, { rim: 0.6, rimWidth: 0.6 });
  k.cyl('sculpture-base', 'cityPlanter', 0, 0, 3.2, 0, 1.2, undefined, 24);
  k.box('sculpture-shard', 'cityTrim', [-0.7, 1.2, -0.7], [0.7, 6.5, 0.7]);
  k.P[k.P.length - 1]!.rot = [0, 30, 8];
  k.cyl(null, 'glowCyan', 0, 0, 3.3, 1.14, 1.22, { noCollide: true }, 24);
  k.coverAt(0, 0, 16, 12, 'S');
  k.coverAt(0, 0, 16, 12, 'N');
  // 西高台（6 m，接西門）與坡道。
  k.terrace('terrace-w', -27, -22, -16, 16, 6, { solid: true, edges: ['E', 'S'] });
  k.ramp('ramp-w', 'cityTerrace', -10, 12, 6, 6, 12, 'W');
  k.link('drop-w', [-16.5, 6, -20], [-14, 0, -20], false);
  // 東平台（4 m）與坡道。
  k.terrace('terrace-e', 16, -22, 27, -2, 4, { edges: ['W', 'S'] });
  k.ramp('ramp-e', 'cityTerrace', 12.5, -6, 5, 4, 8, 'E');
  k.link('drop-e', [16.5, 4, -20], [14, 0, -20], false);
  for (const z of [-18, -11]) k.cyl(null, 'cityTrim', 16.6, z, 0.6, 0, 3.4, undefined, 12);
  // 北側雙塔與 12 m 天橋。
  k.tower('tower-w', -16, -18, -10, -12, 22);
  k.tower('tower-e', 10, -18, 16, -12, 22);
  k.bridge('sky', 'x', -10, 10, -15, 12, 3.2);
  k.runMark('tower-w-e', [-9.98, 0, -12.5], [-9.98, 0, -17.5], 11);
  k.runMark('tower-e-w', [9.98, 0, -17.5], [9.98, 0, -12.5], 11);
  k.grapple('bridge', 0, 10, -15);
  k.grapple('sw', -20, 13, 14, k.H - 0.2);
  k.grapple('se', 20, 12, 16, k.H - 0.2);
  // 南側懸浮軌道（14 m，支柱）與頭頂的列車軌道。
  k.rail('rail-s', 'x', -26, 26, 20, 14, { spacing: 16 });
  k.rail('rail-high', 'z', -27, 27, -2, 24, { pylons: false });
  k.train('train', [-2, 25.3, -27], [-2, 25.3, 27], 28, 5, 0.1);
  k.runPanel('s-w', 'S', -26, -6, 1, 9);
  k.runPanel('s-e', 'S', 6, 26, 1, 9);
  // 掩體。
  k.planter('pl-1', -14, 22, -10, 24, 0.9, 'N');
  k.planter('pl-2', 10, 8, 14, 10, 0.9, 'S');
  k.planter('pl-3', -4, -14, 4, -12, 0.9, 'S');
  k.cover('cv-1', -20, 13, 2.4, 1, 1.1, 'S', 6);
  k.cover('cv-2', 20, 14, 2.4, 1, 1.1, 'S');
  k.cover('cv-3', -22, -10, 1, 2.4, 1.1, 'E', 6);
  k.cover('cv-4', 22, -12, 1, 2.4, 1.1, 'W', 4);
  k.vehicle('car-1', -6, 18, 'x', 'N');
  k.vehicle('car-2', 18, 4, 'z', 'W');
  k.spawn('north', -6, -24).spawn('north', 6, -24).spawn('west', -21, -18, 6).spawn('west', -21, 2, 6);
  k.spawn('east', 21, -16, 4).spawn('east', 21, -6, 4).spawn('south', -18, 24).spawn('south', 14, 22);
  k.spawn('center', -13, 0).spawn('center', 13, 2).spawn('center', 0, 10).spawn('north', 0, -20);
  k.sign('天穹廣場', 'LUMA·RA 中央車站 ←', [0, 18, -26.85], 0, 3.5, SIGN.cyan);
  k.sign('碎晶航運', 'SHARDWAKE CARGO', [-13, 7, -11.9], 0, 1.6, SIGN.white);
  k.sign('晴空電台', 'FM 88.6', [13, 7, -11.9], 0, 1.6, SIGN.magenta);
  k.sign('結構崩落', '小心落物', [26.85, 8, 10], -90, 1.0, SIGN.orange);
  k.sign('觀景天橋', undefined, [0, 13.6, -13.3], 0, 0.6, SIGN.cyan);
  k.zone('terrace-w', '西高台', [-27, 6, -22], [-16, 10, 6], { pos: [-21, 6, -8], yaw: -90 });
  k.zone('terrace-e', '東平台', [16, 4, -22], [27, 8, -2], { pos: [21, 4, -12], yaw: 90 });
  k.zone('bridge', '觀景天橋', [-10, 12, -17], [10, 15, -13], { pos: [0, 12, -15], yaw: 180 });
  return k.build({ name: p.name, kind: 'largeCombat', tags: ['combat'], floorLevels: [0, 4, 6, 12, 22], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/**
 * 大型戰鬥「玻璃峽谷」：南北向的長峽谷。兩側 6 m 的陽台（西陽台接西門），6 m 與 12 m 的玻璃天橋橫越；中央分隔島的花台與懸浮車；
 * 兩側整面的帷幕牆可以長距離跑牆；頭頂 22 m 的軌道有列車。
 */
export function cityCanyon(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-canyon'];
  const k = new RoomKit('city-canyon', p.size, cfg);
  k.door('s', 'S', 0, 0, 'gate');
  k.door('n', 'N', 0, 0, 'gate');
  k.door('w', 'W', -12, 6);
  k.shell();
  k.terrace('balcony-w', -21, -30, -14, 30, 6, { edges: ['E'] });
  k.terrace('balcony-e', 14, -24, 21, 24, 6, { edges: ['W'] });
  k.ramp('ramp-w', 'cityTerrace', -11.5, 22, 5, 6, 12, 'N');
  k.ramp('ramp-e', 'cityTerrace', 11.5, -22, 5, 6, 12, 'S');
  // 坡頂的平台接上陽台。
  k.terrace('landing-w', -14, 10, -9, 16, 6, { edges: ['E', 'S'] });
  k.terrace('landing-e', 9, -16, 14, -10, 6, { edges: ['W', 'N'] });
  k.railing('rail-w', 'z', -30, 10, -14.05, 6);
  k.railing('rail-e', 'z', -10, 24, 14.05, 6);
  for (const z of [-26, -16, -6, 4, 14, 24]) k.cyl(null, 'cityTrim', -14.5, z, 0.6, 0, 5.4, undefined, 12);
  for (const z of [-20, -10, 0, 10, 20]) k.cyl(null, 'cityTrim', 14.5, z, 0.6, 0, 5.4, undefined, 12);
  // 避開 landing-w／e（z 10～16、−16～−10），落點才不會在平台底下。
  k.link('drop-w', [-14.5, 6, 8], [-12, 0, 8], false);
  k.link('drop-e', [14.5, 6, -8], [12, 0, -8], false);
  k.bridge('bridge-low', 'x', -14, 14, -4, 6, 3.2);
  k.terrace('ledge-w', -21, 10, -17, 18, 12, { thickness: 0.5, edges: ['E'] });
  k.terrace('ledge-e', 17, 10, 21, 18, 12, { thickness: 0.5, edges: ['W'] });
  k.bridge('bridge-high', 'x', -17, 17, 14, 12, 3.2);
  k.runMark('wall-w', [-21, 6.5, -30], [-21, 6.5, -16], 9);
  k.runMark('wall-e', [21, 6.5, -22], [21, 6.5, 22], 9);
  k.runMark('wall-w-low', [-21, 0, 12], [-21, 0, 28], 5.5);
  k.rail('rail-high', 'z', -31, 31, 0, 22, { pylons: false });
  k.train('train', [0, 23.3, 31], [0, 23.3, -31], 26, 5, 0.45);
  k.grapple('bridge-high', 0, 10, 14);
  k.grapple('north', -4, 18, -18, k.H - 0.2);
  k.grapple('south', -6, 15, 24, k.H - 0.2);
  // 中央分隔島。
  for (const z of [-22, -12, 6, 18]) k.planter(`median-${z}`, -1.2, z - 2.5, 1.2, z + 2.5, 0.9, z < 0 ? 'S' : 'N');
  k.vehicle('car-1', -6, -14, 'z', 'E');
  k.vehicle('car-2', 6, 10, 'z', 'W');
  k.vehicle('car-3', -7, 20, 'z', 'E');
  k.cover('cv-w', -17, -18, 2.4, 1, 1.1, 'S', 6);
  k.cover('cv-e', 17, 0, 2.4, 1, 1.1, 'N', 6);
  k.spawn('north', -8, -28).spawn('north', 8, -28).spawn('west', -17, -24, 6).spawn('west', -17, 4, 6);
  k.spawn('east', 17, -8, 6).spawn('east', 17, 18, 6).spawn('center', -6, -10).spawn('center', 6, 4);
  k.spawn('center', 0, 0).spawn('ledge', 19, 14, 12).spawn('south', 8, 26).spawn('north', 4, -20);
  k.sign('玻璃峽谷', '第二商業區・觀景天橋', [0, 18, -30.85], 0, 3.2, SIGN.cyan);
  k.sign('LUMA·RA', '航運', [-20.85, 16, -10], 90, 2.2, SIGN.cyan);
  k.sign('晴空電台', 'FM 88.6・全天候', [20.85, 16, 4], -90, 2.0, SIGN.magenta);
  k.sign('↑ 觀景天橋 12 m', undefined, [-20.85, 13.6, 14], 90, 0.7, SIGN.white);
  k.zone('balcony-w', '西陽台', [-21, 6, -30], [-14, 10, 30], { pos: [-17.5, 6, -12], yaw: -90 });
  k.zone('bridge-high', '高天橋', [-17, 12, 12], [17, 15, 16], { pos: [0, 12, 14], yaw: -90 });
  return k.build({ name: p.name, kind: 'largeCombat', tags: ['combat'], floorLevels: [0, 6, 12], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/**
 * 大型戰鬥「環線車站」：崩落的懸浮列車車站。軌道（地面）兩側 3 m 的月台，停在軌道上的列車車廂（可爬上去當高點）；
 * 北側 9 m 的夾層（接北門）與長坡道；頭頂 16 m 的屋頂樑（可抓鉤，一根已經塌落）。南大門、東大門（列車隧道口）、北門。
 */
export function cityStation(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-station'];
  const k = new RoomKit('city-station', p.size, cfg);
  k.door('s', 'S', 0, 0, 'gate');
  k.door('e', 'E', 0, 0, 'gate');
  k.door('n', 'N', -12, 9);
  k.shell({ walls: { E: 'cityTrim' } });
  // 月台（3 m）與坡道。
  k.terrace('platform-n', -21, -14, 21, -6, 3, { solid: true, edges: ['S', 'N'] });
  k.terrace('platform-s', -21, 6, 21, 14, 3, { solid: true, edges: ['N', 'S'] });
  k.ramp('ramp-s', 'cityTerrace', -16, 17, 4, 3, 6, 'N');
  k.ramp('ramp-n', 'cityTerrace', 20, -17, 4, 3, 6, 'S');
  k.link('drop-n', [0, 3, -6.5], [0, 0, -4], false);
  k.link('drop-s', [8, 3, 6.5], [8, 0, 4], false);
  // 軌道與停靠的車廂。
  k.deco('track-a', 'cityTrim', [-25, 0, -2.4], [25, 0.15, -1.9]);
  k.deco('track-b', 'cityTrim', [-25, 0, 1.9], [25, 0.15, 2.4]);
  k.deco('track-glow', 'glowCyan', [-25, 0, -0.06], [25, 0.04, 0.06]);
  k.box('carriage', 'cityTrim', [-14, 0, -1.8], [6, 3.6, 1.8]);
  k.deco('carriage-windows', 'cityGlass', [-13.5, 1.8, -1.85], [5.5, 3.0, 1.85]);
  k.deco('carriage-band', 'glowCyan', [-14.02, 1.5, -1.82], [6.02, 1.6, 1.82]);
  k.deco('carriage-accent', 'cityAccent', [-14.02, 0.6, -1.83], [6.02, 0.75, 1.83]);
  k.coverAt(-4, 0, 20, 3.6, 'N');
  k.coverAt(-4, 0, 20, 3.6, 'S');
  // 北側夾層（9 m，接北門）與長坡道。
  k.terrace('mezz', -25, -23, 0, -17, 9, { edges: ['S', 'E'] });
  k.ramp('mezz-ramp', 'cityTerrace', 9, -20, 4, 9, 18, 'W');
  k.railing('mezz-rail', 'x', -25, -2, -17.05, 9);
  for (const x of [-20, -10, -2]) k.cyl(null, 'cityTrim', x, -17.5, 0.6, 0, 8.4, undefined, 12);
  // 屋頂樑（16 m，可抓鉤）與玻璃；一根塌落斜靠在南月台上。
  for (const x of [-20, -12, -4, 4, 12, 20]) k.box(`roof-beam-${x}`, 'cityTrim', [x - 0.3, 15.5, -16], [x + 0.3, 16.2, 16]);
  k.deco('roof-glass-a', 'cityGlass', [-20, 16.2, -16], [-4, 16.28, 16]);
  k.deco('roof-glass-b', 'cityGlass', [4, 16.2, -16], [20, 16.28, 16]);
  k.box('fallen-beam', 'cityTrim', [9, 7.95, -1.5], [9.6, 8.65, 14.5]);
  k.P[k.P.length - 1]!.rot = [40, 0, 0];
  k.grapple('mezz', -12, 13.5, -12, 15.5);
  k.grapple('center', 0, 12.5, 0, 15.5);
  k.grapple('south', 12, 12.5, 10, 15.5);
  k.runPanel('w', 'W', -16, 16, 3.5, 11);
  // 月台上的掩體。
  k.cover('kiosk-n', -8, -10, 3, 1.6, 1.4, 'S', 3);
  k.cover('kiosk-s', 10, 10, 3, 1.6, 1.4, 'N', 3);
  k.cover('bench-n', 12, -9, 2.4, 0.8, 0.9, 'N', 3);
  k.cover('bench-s', -10, 9, 2.4, 0.8, 0.9, 'S', 3);
  k.cover('crate-1', -22, 19, 2, 2, 1.4, 'S');
  k.cover('crate-2', 18, 20, 2, 2, 1.4, 'S');
  k.spawn('platform-n', -12, -10, 3).spawn('platform-n', 10, -11, 3).spawn('platform-s', -12, 11, 3).spawn('platform-s', 14, 11, 3);
  k.spawn('track', -19, 0).spawn('track', 16, 0).spawn('north', -10, -16).spawn('mezz', -18, -20, 9);
  k.spawn('mezz', -6, -20, 9).spawn('south', -10, 20).spawn('south', 10, 21);
  k.sign('環線・晴空站', 'RING LINE・SKY CITY', [9, 14, -22.85], 0, 2.4, SIGN.cyan);
  k.sign('往 碎晶港', '本線列車停駛', [0, 11, 22.85], 180, 1.8, SIGN.orange);
  k.sign('1 號月台', undefined, [-24.6, 6, -10], 90, 0.9, SIGN.white);
  k.sign('2 號月台', undefined, [-24.6, 6, 10], 90, 0.9, SIGN.white);
  k.sign('列車隧道', '禁止進入', [24.85, 10, 0], -90, 1.0, SIGN.orange);
  k.zone('mezz', '北側夾層', [-25, 9, -23], [0, 13, -17], { pos: [-14, 9, -20], yaw: 180 });
  k.zone('platform-s', '2 號月台', [-21, 3, 6], [21, 7, 14], { pos: [0, 3, 10], yaw: 0 });
  return k.build({ name: p.name, kind: 'largeCombat', tags: ['combat'], floorLevels: [0, 3, 9], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

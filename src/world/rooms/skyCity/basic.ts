// 晴空市區（M4-03）：入口、走廊 ×3、寶物房、Boss 前廳。座標見 RoomFormat.ts（-Z 為北，地面 y = 0）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { RoomKit, SIGN } from '@/world/rooms/RoomKit';
import { SKY_CITY_PARAMS } from '@/world/rooms/skyCity/params';

/**
 * 入口「抵達平台」：南側的降落平台（高 1.5 m，坡道下來），北門（主線）與東門（支線）。西牆的跑牆面板接到高處的隱藏平台，
 * 東側 4.5 m 的步道；西側小噴泉、北側的售票亭與懸浮車。沒有遭遇戰。
 */
export function cityEntry(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-entry'];
  const k = new RoomKit('city-entry', p.size, cfg);
  k.door('n', 'N', 0);
  k.door('e', 'E', -12);
  k.shell();
  // 降落平台（實心台座，橘色警示邊）與坡道。
  k.terrace('pad', -7, 8, 7, 17, 1.5, { solid: true, edges: ['N', 'W', 'E'], glow: 'trimBrass' });
  k.deco('pad-hazard', 'hazard', [-7, 1.5, 8], [7, 1.52, 8.6]);
  k.ramp('pad-ramp', 'cityTerrace', 0, 6, 6, 1.5, 4, 'S');
  for (const [x, z] of [
    [-6.4, 16.4],
    [6.4, 16.4],
    [-6.4, 8.6],
    [6.4, 8.6],
  ] as const) {
    k.cyl(null, 'trimDark', x, z, 0.16, 1.5, 3.1, { noCollide: true }, 12);
    k.cyl(null, 'lampWarm', x, z, 0.26, 3.1, 3.42, { noCollide: true }, 12);
    k.cyl(null, 'trimDark', x, z, 0.44, 3.42, 3.5, { noCollide: true }, 12);
  }
  // 東側步道（4.5 m）與坡道，北端可跳下。
  k.terrace('walk-e', 10, -4, 15, 8, 4.5, { edges: ['W', 'N'] });
  k.ramp('walk-ramp', 'cityTerrace', 12.5, 12.5, 5, 4.5, 9, 'N');
  k.railing('walk-rail', 'z', -4, 8, 10.05, 4.5);
  k.link('walk-drop', [12.5, 4.5, -3.5], [12.5, 0, -6.5], false);
  for (const z of [-3, 3]) k.cyl(null, 'cityTrim', 10.6, z, 0.5, 0, 3.9, undefined, 12);
  // 西牆跑牆面板 → 高處的隱藏平台（7 m）。
  k.runPanel('w', 'W', -12, 10, 1, 7);
  k.terrace('ledge-w', -15, 8, -12, 12, 7, { thickness: 0.4, edges: ['E'], glow: 'trimBrass' });
  k.loot('secret-ledge', 'secret', [-13.5, 7, 10], ['wallrun', 'grapple']);
  k.grapple('pad', -9, 10, 3, k.H - 0.2);
  // 小噴泉、花台、售票亭、懸浮車。
  k.pool('fountain', -12, -2, -4, 6);
  k.cyl('fountain-col', 'cityPlanter', -8, 2, 1.4, 0, 1.4, undefined, 16);
  k.cyl(null, 'trimBrass', -8, 2, 1.5, 1.35, 1.42, { noCollide: true }, 16);
  k.planter('pl-1', -13, -12, -10, -8, 0.9, 'E');
  k.planter('pl-2', 4, 4, 8, 6, 0.9, 'N');
  k.box('kiosk', 'cityTrim', [4, 0, -10], [8, 2.6, -7]);
  k.deco('kiosk-band', 'trimBrass', [3.98, 2.0, -10.02], [8.02, 2.1, -6.98]);
  k.canopy('kiosk-roof', 3, -11, 9, -6, 3);
  k.coverAt(6, -8.5, 4, 3, 'S');
  k.vehicle('car-1', -4, -14, 'x', 'S');
  k.loot('cache-walk', 'cache', [12.5, 4.5, 2]);
  // 看板：北牆上方的大招牌、東門的支線提示、步道上的電台廣告。
  k.sign('晴空市區', '第三街區・抵達平台', [0, 13, -18.85], 0, 3, SIGN.main);
  k.sign('支線 →', '東側街區', [14.85, 7.5, -12], -90, 1.1, SIGN.warn);
  k.sign('晴空電台', 'FM 88.6・天氣晴', [14.85, 9, 4], -90, 1.4, SIGN.plain);
  k.sign('LUMA·RA', '航運・碎晶港', [-14.85, 12, -2], 90, 1.8, SIGN.main);
  k.zone('pad', '降落平台', [-7, 1.5, 8], [7, 6, 17], { pos: [0, 1.5, 13], yaw: 0 });
  k.zone('walk', '東側步道', [10, 4.5, -4], [15, 8, 8], { pos: [12.5, 4.5, 2], yaw: 0 });
  return k.build({
    name: p.name,
    kind: 'entry',
    tags: ['entry'],
    floorLevels: [0, 1.5, 4.5, 7],
    encounterBudget: p.encounterBudget,
    flyHeight: p.flyHeight,
    spawn: { pos: [0, 1.5, 13], yaw: 0 },
  });
}

/**
 * 走廊「天橋下街道」：南北向的窄街。西牆整面的跑牆面板，東側 3 m 的人行高台；9 m 高的玻璃天橋橫越街道（兩端的牆邊小平台），
 * 頭頂 18 m 的懸浮軌道有列車通過。路中間的懸浮車與花台當掩體。
 */
export function cityStreet(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-street'];
  const k = new RoomKit('city-street', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0);
  k.shell();
  k.terrace('walk-e', 4, -14, 7, 14, 3, { edges: ['W'] });
  k.ramp('walk-ramp-s', 'cityTerrace', 5.5, 17, 3, 3, 6, 'N');
  k.link('walk-drop-n', [5.5, 3, -13.5], [5.5, 0, -17], false);
  k.railing('walk-rail', 'z', -14, 8, 4.05, 3);
  k.runPanel('w', 'W', -18, 18, 1, 9);
  // 天橋與兩端的小平台。
  k.terrace('ledge-w', -7, -6, -5, -2, 9, { thickness: 0.5 });
  k.terrace('ledge-e', 5, -6, 7, -2, 9, { thickness: 0.5 });
  k.bridge('sky', 'x', -5, 5, -4, 9, 3.2);
  k.grapple('mid', -3.5, 14, 6, k.H - 0.2);
  k.grapple('north', -3, 12, -14, k.H - 0.2);
  // 頭頂的懸浮軌道（兩端靠牆，沒有支柱）與列車。
  k.rail('rail', 'z', -21, 21, 0, 18, { pylons: false });
  k.train('train', [0, 19.3, -21], [0, 19.3, 21], 24, 4, 0.2);
  // 掩體。
  k.vehicle('car-1', -2.5, 6, 'z', 'W');
  k.vehicle('car-2', 1.5, -10, 'z', 'E');
  k.planter('pl-1', -6.5, 12, -4.5, 16, 0.9, 'E');
  k.planter('pl-2', -6.5, -16, -4.5, -12, 0.9, 'E');
  k.cover('cv-1', 5.5, 0, 2, 1, 1.1, 'S', 3);
  k.spawn('north', -1, -16).spawn('north', -5, -9).spawn('east', 5.5, -10, 3).spawn('south', -5, 10);
  k.sign('天橋街', 'SKYBRIDGE ST.', [6.85, 7, 10], -90, 1.6, SIGN.main);
  k.sign('QELVO', '飲料・冰涼', [-6.85, 12, -12], 90, 1.4, SIGN.accent);
  k.sign('注意列車', '軌道淨空 18 m', [0, 16, -20.85], 0, 1.0, SIGN.warn);
  k.zone('bridge', '天橋', [-5, 9, -6], [5, 12, -2], { pos: [0, 9, -4], yaw: -90 });
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 3, 9], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/**
 * 走廊「轉角拱廊」：L 形，從南門往北、轉向東門。東南角是一整棟大樓（可跑牆的帷幕牆）；西北角 4 m 的夾層平台（坡道上去），
 * 北側玻璃雨遮。
 */
export function cityBend(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-bend'];
  const k = new RoomKit('city-bend', p.size, cfg);
  k.door('s', 'S', -6);
  k.door('e', 'E', -6);
  k.shell();
  k.tower('block', -1, -1, 13, 13, k.H - 0.2);
  k.runMark('block-w', [-1.02, 0, 12], [-1.02, 0, -1], 14);
  k.runMark('block-n', [-1, 0, -1.02], [13, 0, -1.02], 14);
  // 夾層平台與坡道、支柱。
  k.terrace('mezz', -13, -13, -5, -5, 4, { edges: ['E', 'S'] });
  k.ramp('mezz-ramp', 'cityTerrace', -11.5, -1, 3, 4, 8, 'N');
  k.cyl(null, 'cityTrim', -5.5, -5.5, 0.6, 0, 3.4, undefined, 12);
  k.link('mezz-drop', [-6, 4, -8], [-3.5, 0, -8], false);
  k.canopy('arcade', -1, -13, 13, -10, 5);
  k.grapple('corner', 4, 10, -7, k.H - 0.2);
  // 掩體與花台。
  k.planter('pl-1', -9, 4, -6, 6, 0.9, 'S');
  k.cover('cv-1', 6, -6, 2.2, 1, 1.1, 'E');
  k.cover('cv-2', -8, -9, 1, 2.2, 1.1, 'S');
  k.vehicle('car-1', -5, 10, 'z', 'E');
  k.spawn('north', 6, -6).spawn('north', 10, -11).spawn('west', -8, 6).spawn('west', -11, 9).spawn('mezz', -9, -9, 4);
  k.sign('拱廊商店街', '←  晴空市集', [-1.1, 6, 6], -90, 1.6, SIGN.main);
  k.sign('碎晶航運', 'SHARDWAKE CARGO', [6, 7, -1.1], 180, 1.5, SIGN.plain);
  k.zone('mezz', '夾層平台', [-13, 4, -13], [-5, 8, -5], { pos: [-9, 4, -9], yaw: 0 });
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 4], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/**
 * 走廊「懸浮軌道橋」：南門地面、北門高 6 m。中央的大坡道升上北側平台；兩側牆的跑牆面板可以抄捷徑；
 * 西側 12 m 的軌道樑（可站、可抓鉤），東側 20 m 的高架軌道有列車通過。
 */
export function cityRailway(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-railway'];
  const k = new RoomKit('city-railway', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0, 6);
  k.shell();
  k.terrace('upper', -9, -21, 9, -8, 6, { solid: true, edges: ['S'] });
  k.ramp('boulevard', 'cityPaving', 0, 0, 8, 6, 16, 'N');
  k.link('upper-drop-w', [-6.5, 6, -9], [-6.5, 0, -6], false);
  k.link('upper-drop-e', [6.5, 6, -9], [6.5, 0, -6], false);
  k.runPanel('w', 'W', -8, 10, 1, 8);
  k.runPanel('e', 'E', -8, 10, 1, 8);
  k.rail('beam', 'z', -21, 21, -6, 12, { pylons: false });
  k.rail('elevated', 'z', -21, 21, 5, 20, { pylons: false });
  k.train('train', [5, 21.3, 21], [5, 21.3, -21], 26, 5, 0.6);
  k.grapple('mid', 3, 15, 0, k.H - 0.2);
  k.grapple('south', -3, 11, 14, k.H - 0.2);
  k.cover('cv-1', -4, -14, 2.4, 1, 1.1, 'N', 6);
  k.cover('cv-2', 4, -17, 2.4, 1, 1.1, 'N', 6);
  k.vehicle('car-1', -5, 14, 'z', 'E');
  k.planter('pl-1', 5, 15, 8, 17, 0.9, 'N');
  k.spawn('upper', -5, -15, 6).spawn('upper', 5, -14, 6).spawn('lower', -6, 14).spawn('lower', 6, 12);
  k.sign('第七環線', '軌道維修區・注意列車', [0, 15, -20.85], 0, 2.4, SIGN.warn);
  k.sign('↑ 上行月台', undefined, [-8.85, 9, 4], 90, 0.9, SIGN.main);
  k.zone('upper', '北側平台', [-9, 6, -21], [9, 10, -8], { pos: [0, 6, -12], yaw: 0 });
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 6, 12], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/**
 * 寶物房「樓頂溫室寶庫」：死路（只有南門）。玻璃頂的溫室、整排花台；中央台座上的寶箱、東北角寶箱、門口補給；
 * 兩個隱藏點：北牆 8 m 的高台（抓鉤或西牆跑牆上去）、東南角儲物棚頂（跑牆或抓鉤）。
 */
export function cityVault(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-vault'];
  const k = new RoomKit('city-vault', p.size, cfg);
  k.door('s', 'S', 0);
  k.shell({ walls: { N: 'cityRunWall' } });
  // 溫室頂：結構樑（可抓鉤）與玻璃。
  for (const z of [-9, -3, 3, 9]) k.box(`roof-beam-${z}`, 'cityTrim', [-11, 10, z - 0.25], [11, 10.6, z + 0.25]);
  k.deco('roof-glass', 'cityGlass', [-11, 10.6, -13], [11, 10.68, 13]);
  // 花台。
  k.planter('bed-w1', -10, -8, -8, 0, 0.8, 'E');
  k.planter('bed-w2', -10, 3, -8, 8, 0.8);
  k.planter('bed-e1', 4, -4, 6, 4, 0.8, 'W');
  k.planter('bed-c', -4, 2, 0, 4, 0.8, 'N');
  // 中央台座寶箱、東北角寶箱、門口補給。
  k.terrace('pedestal', -1.5, -7.5, 1.5, -4.5, 0.6, { solid: true, edges: ['N', 'S', 'E', 'W'] });
  k.loot('chest-main', 'chest', [0, 0.6, -6]);
  k.loot('chest-ne', 'chest', [8.5, 0, -10.5]);
  k.loot('cache-door', 'cache', [-8, 0, 10]);
  // 隱藏點 1：北牆高台（8 m）。
  k.terrace('ledge-n', -6, -13, 6, -10.5, 8, { thickness: 0.4, edges: ['S'], glow: 'trimBrass' });
  k.grapple('ledge', 0, 8.8, -6.5, 10);
  k.runPanel('w', 'W', -10, 8, 1, 8);
  k.loot('secret-ledge', 'secret', [-3.5, 8, -11.8], ['grapple', 'wallrun']);
  // 隱藏點 2：東南角儲物棚（6 m）。
  k.tower('shed', 6, 6, 11, 13, 6, 0, 'cityRunWall');
  k.runMark('shed-w', [5.98, 0, 12.5], [5.98, 0, 6.5], 5.5);
  k.loot('secret-shed', 'secret', [8.5, 6, 9.5], ['wallrun', 'grapple']);
  k.spawn('north', -6, -8).spawn('north', 6, -7).spawn('center', -6, 1).spawn('center', 8, 1);
  k.sign('溫室寶庫', '晶格時代的種子庫', [-10.6, 9.2, -2], 90, 1.4, SIGN.main);
  k.sign('限制區域', '未授權者禁止進入', [-10.85, 4, 10], 90, 0.8, SIGN.warn);
  k.zone('ledge', '北牆高台', [-6, 8, -13], [6, 11, -10.5], { pos: [0, 8, -11.5], yaw: 180 });
  return k.build({ name: p.name, kind: 'loot', tags: ['loot'], floorLevels: [0, 0.6, 6, 8], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/**
 * Boss 前廳「守門者前廳」：南門進入；北側 3 m 的平台上是通往 Boss 競技場（M3-04 的 BOSS_ARENA，M4-05 接上）的大型門（gate）。
 * 寬大的坡道、四根方柱（可跑牆）、兩側補給、門前的重生檢查點與警示招牌。沒有遭遇戰（Boss 前的喘息）。
 */
export function cityAntechamber(cfg?: RoomKitConfig): RoomModule {
  const p = SKY_CITY_PARAMS['city-antechamber'];
  const k = new RoomKit('city-antechamber', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('boss', 'N', 0, 3, 'gate');
  k.shell();
  k.terrace('dais', -14, -19, 14, -8, 3, { solid: true, edges: ['S'], glow: 'trimBrass' });
  k.ramp('dais-ramp', 'cityPaving', 0, -5, 12, 3, 6, 'N');
  k.deco('gate-hazard', 'hazard', [-6, 3, -15], [6, 3.02, -13.6]);
  for (const x of [-9, 9]) {
    for (const z of [-2, 9]) {
      k.box(`pillar-${x}-${z}`, 'cityRunWall', [x - 1, 0, z - 1], [x + 1, 14, z + 1]);
      k.box(`pillar-${x}-${z}-cap`, 'cityTrim', [x - 1.2, 14, z - 1.2], [x + 1.2, 14.8, z + 1.2]);
      k.deco(null, 'trimBrass', [x - 1.04, 13.1, z - 1.04], [x + 1.04, 13.4, z + 1.04]);
    }
  }
  k.runPanel('w', 'W', -16, 16, 1, 10);
  k.runPanel('e', 'E', -16, 16, 1, 10);
  for (const z of [-12, -4, 4, 12]) k.box(`sky-beam-${z}`, 'cityTrim', [-17, 18, z - 0.3], [17, 18.7, z + 0.3]);
  k.deco('skylight', 'cityGlass', [-17, 18.7, -19], [17, 18.78, 19]);
  k.grapple('center', 0, 12, 4, 18);
  k.grapple('dais', -13, 10, -12, 18);
  k.cover('cv-1', -5, 6, 2.4, 1, 1.1, 'S');
  k.cover('cv-2', 5, 6, 2.4, 1, 1.1, 'S');
  k.box('supply-w', 'cityTrim', [-17, 0, 10], [-15, 1.2, 14]);
  k.box('supply-e', 'cityTrim', [15, 0, 10], [17, 1.2, 14]);
  k.deco(null, 'trimBrass', [-15.02, 1.0, 10], [-14.98, 1.1, 14]);
  k.deco(null, 'trimBrass', [14.98, 1.0, 10], [15.02, 1.1, 14]);
  k.loot('cache-w', 'cache', [-14, 0, 12]);
  k.loot('cache-e', 'cache', [14, 0, 12]);
  k.sign('前方：守門者', '監序機群・高威脅', [0, 16, -18.85], 0, 3, SIGN.warn);
  k.sign('補給站', undefined, [-16.6, 3, 12], 90, 0.9, SIGN.main);
  k.sign('補給站', undefined, [16.6, 3, 12], -90, 0.9, SIGN.main);
  k.zone('dais', '閘門平台', [-14, 3, -19], [14, 8, -8], { pos: [0, 3, -10], yaw: 0 });
  return k.build({ name: p.name, kind: 'antechamber', tags: ['boss'], floorLevels: [0, 3], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

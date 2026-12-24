// 冷卻核心（M5-04a）：入口、走廊 ×3、寶物房、Boss 前廳。座標見 RoomFormat.ts（-Z 為北，地面 y = 0）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { SIGN } from '@/world/rooms/RoomKit';
import { coolantKit } from '@/world/rooms/coolantCore/theme';
import { applyTheme } from '@/world/rooms/theme';
import { COOLANT_PARAMS } from '@/world/rooms/coolantCore/params';

/** 入口「氣閘大廳」：南側的氣閘平台，北門（主線）、東門（支線）；西側的小冰面與一座單獨的噴口讓玩家先認識機關。沒有遭遇戰。 */
export function coolEntry(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-entry'];
  const k = coolantKit('cool-entry', p.size, cfg);
  k.door('n', 'N', 0);
  k.door('e', 'E', -12);
  k.shell();
  k.terrace('pad', -7, 8, 7, 17, 1.5, { solid: true, edges: ['N', 'W', 'E'], glow: 'trimBrass' });
  k.deco('pad-hazard', 'hazard', [-7, 1.5, 8], [7, 1.52, 8.6]);
  k.ramp('pad-ramp', 'cityTerrace', 0, 6, 6, 1.5, 4, 'S');
  // 東側的機台步道（4.5 m）與坡道。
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
  // 機關示範：冰面與噴口（都不在往門的直線上）。
  k.ice('demo', -12, -5, -4, 5);
  k.vent('demo', 7, 0, -1, 'U', 4.5, 1.3, 0);
  k.tank('tank-a', -9, -11, 4, 9);
  k.coverAt(-9, -11, 4, 4, 'S');
  k.box('console', 'cityTrim', [4, 0, -10], [8, 1.4, -8]);
  k.deco('console-top', 'cityGlass', [4.2, 1.4, -9.8], [7.8, 1.9, -9.6]);
  k.deco(null, 'trimBrass', [3.98, 1.1, -10.02], [8.02, 1.2, -7.98]);
  k.coverAt(6, -9, 4, 2, 'S');
  k.pump('pump-1', -4, -14, 'x', 'S');
  k.loot('cache-walk', 'cache', [12.5, 4.5, 2]);
  k.sign('冷卻核心', '第一循環・氣閘大廳', [0, 13, -18.85], 0, 3, SIGN.main);
  k.sign('支線 →', '東側管區', [14.85, 7.5, -12], -90, 1.1, SIGN.warn);
  k.sign('注意', '液氮定時排放', [7, 5.6, 6.9], 0, 0.6, SIGN.warn);
  k.sign('地面結冰', '滑鏟會更快', [-14.7, 3, 0], 90, 0.7, SIGN.plain);
  k.sign('核心溫度', '−196 °C・穩定', [-14.85, 12, -2], 90, 1.6, SIGN.main);
  k.zone('pad', '氣閘平台', [-7, 1.5, 8], [7, 6, 17], { pos: [0, 1.5, 13], yaw: 0 });
  applyTheme(k, 'entry');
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

/** 走廊「冷凝廊道」：南北向窄廊。東側 3 m 的實心機台，兩座噴口從機台側面橫向噴出（錯開半個週期）；可從西側繞、跑牆越過或走機台上方。 */
export function coolGallery(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-gallery'];
  const k = coolantKit('cool-gallery', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0);
  k.shell();
  k.terrace('bench', 4, -14, 7, 14, 3, { solid: true, edges: ['W'] });
  k.ramp('bench-ramp', 'cityTerrace', 5.5, 17, 3, 3, 6, 'N');
  k.link('bench-drop', [5.5, 3, -13.5], [5.5, 0, -17], false);
  k.runPanel('w', 'W', -18, 18, 1, 9);
  // 橫越走廊的冷凝主管（可站、可抓鉤）與北側小平台。
  k.rail('main-a', 'x', -7, 7, -7, 9, { pylons: false });
  k.rail('main-b', 'x', -7, 7, 5, 9, { pylons: false });
  k.terrace('ledge-w', -7, -6, -5, 4, 9, { thickness: 0.5, edges: ['E'] });
  k.grapple('mid', -2, 14, 0, k.H - 0.2);
  k.grapple('north', -3, 12, -14, k.H - 0.2);
  k.ice('lane', -6.5, 0, 3.5, 11);
  k.vent('a', 4, 1.1, -3, 'W', 6.5, 1, 0);
  k.vent('b', 4, 1.1, -11, 'W', 6.5, 1, 0.5);
  k.pump('pump-1', -4.5, 14, 'z', 'E');
  k.pump('pump-2', 0.5, -7, 'x', 'N');
  k.cover('cv-1', 5.5, 0, 2, 1, 1.1, 'S', 3);
  k.cover('cv-2', -5, -15, 2.4, 1, 1.1, 'S');
  k.spawn('north', -1, -16).spawn('north', -5, -8).spawn('east', 5.5, -10, 3).spawn('south', -3, 9);
  k.sign('冷凝廊道', '回流管 A・B', [6.85, 7, 10], -90, 1.4, SIGN.main);
  k.sign('液氮排放', '看到藍光先退開', [3.9, 2.4, 1.6], -90, 0.45, SIGN.warn);
  k.sign('第二循環', undefined, [0, 16, -20.85], 0, 1.2, SIGN.plain);
  applyTheme(k, 'gallery');
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 3, 9], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 走廊「冷卻機轉角」：L 形，南門轉東門。東南角是整座冷卻機組（可跑牆），西北角 4 m 的檢修平台；轉角的地面結冰。 */
export function coolBend(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-bend'];
  const k = coolantKit('cool-bend', p.size, cfg);
  k.door('s', 'S', -6);
  k.door('e', 'E', -6);
  k.shell();
  k.tower('chiller', -1, -1, 13, 13, 14);
  k.runMark('chiller-w', [-1.02, 0, 12], [-1.02, 0, -1], 12);
  k.runMark('chiller-n', [-1, 0, -1.02], [13, 0, -1.02], 12);
  k.tank('roof-tank', 6, 6, 7, 6, 14);
  k.terrace('deck', -13, -13, -5, -5, 4, { edges: ['E', 'S'] });
  k.ramp('deck-ramp', 'cityTerrace', -11.5, -1, 3, 4, 8, 'N');
  k.cyl(null, 'cityTrim', -5.5, -5.5, 0.6, 0, 3.4, undefined, 12);
  k.link('deck-drop', [-6, 4, -8], [-3.5, 0, -8], false);
  k.grapple('corner', 2, 10, -7, k.H - 0.2);
  k.ice('corner', -4.5, -10, 7, -2);
  k.vent('side', -1.27, 1.1, 5, 'W', 5.5, 1.1, 0.25);
  k.pump('pump-1', -8, 3, 'x', 'S');
  k.cover('cv-1', 8.5, -6, 1, 2.2, 1.1, 'E');
  k.cover('cv-2', -8, -9, 1, 2.2, 1.1, 'S');
  k.pump('pump-2', 3, -12, 'x', 'S');
  k.spawn('north', 5, -5).spawn('north', 10, -11).spawn('west', -8, 6).spawn('west', -11, 9).spawn('deck', -9, -9, 4);
  k.sign('冷卻機 07', '運轉中・請勿觸摸', [-1.1, 6, 8], -90, 1.4, SIGN.main);
  k.sign('→ 循環泵站', undefined, [6, 7, -1.1], 180, 1.2, SIGN.plain);
  k.zone('deck', '檢修平台', [-13, 4, -13], [-5, 8, -5], { pos: [-9, 4, -9], yaw: 0 });
  applyTheme(k, 'bend');
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 4], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 走廊「洩流閘道」：南門地面、北門高 6 m。兩側各一條坡道，中央是結冰的洩流道與正面的大噴口；兩側牆可跑牆抄捷徑。 */
export function coolSluice(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-sluice'];
  const k = coolantKit('cool-sluice', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0, 6);
  k.shell();
  k.terrace('upper', -9, -21, 9, -8, 6, { solid: true, edges: ['S'] });
  k.ramp('ramp-w', 'cityTerrace', -6, 0, 5, 6, 16, 'N');
  k.ramp('ramp-e', 'cityTerrace', 6, 0, 5, 6, 16, 'N');
  k.link('upper-drop', [0, 6, -9], [0, 0, -5], false);
  k.ice('chute', -3, -7.5, 3, 13);
  k.ice('upper', -5, -17, 5, -11, 6);
  k.vent('gate', 0, 1.2, -8, 'S', 11, 1.3, 0.1);
  k.runPanel('w', 'W', -8, 10, 1, 9);
  k.runPanel('e', 'E', -8, 10, 1, 9);
  k.rail('pipe-w', 'z', -21, 21, -6, 13, { pylons: false });
  k.rail('pipe-e', 'z', -21, 21, 5, 20, { pylons: false });
  k.train('flow', [5, 21.3, 21], [5, 21.3, -21], 14, 3, 0.6);
  k.grapple('mid', 2, 15, 0, k.H - 0.2);
  k.grapple('south', -2, 11, 14, k.H - 0.2);
  k.cover('cv-1', -7, -13, 2, 1, 1.1, 'N', 6);
  k.cover('cv-2', 7, -16, 2, 1, 1.1, 'N', 6);
  k.pump('pump-1', -6, 14, 'x', 'N');
  k.pump('pump-2', 6, 14, 'x', 'N');
  k.spawn('upper', -5, -15, 6).spawn('upper', 5, -14, 6).spawn('lower', -7, 11).spawn('lower', 7, 11);
  k.sign('洩流閘道', '主閘 02・自動排放', [0, 15, -20.85], 0, 2.2, SIGN.warn);
  k.sign('↑ 上層機房', undefined, [-8.7, 10.5, 4], 90, 0.9, SIGN.main);
  k.zone('upper', '閘門平台', [-9, 6, -21], [9, 10, -8], { pos: [0, 6, -18], yaw: 180 });
  applyTheme(k, 'sluice');
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 6, 13], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 寶物房「低溫樣本庫」：死路。成排的樣本冷櫃與結冰的中央走道；兩個隱藏點：北牆 8 m 高台、東南角冷櫃頂。 */
export function coolVault(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-vault'];
  const k = coolantKit('cool-vault', p.size, cfg);
  k.door('s', 'S', 0);
  k.shell({ walls: { N: 'cityRunWall' } });
  for (const z of [-9, -3, 3, 9]) k.box(`roof-beam-${z}`, 'cityTrim', [-11, 10, z - 0.25], [11, 10.6, z + 0.25]);
  k.deco('roof-glass', 'cityGlass', [-11, 10.6, -13], [11, 10.68, 13]);
  k.rack('rack-w1', -8, -4, 1.2, 6, 'E');
  k.rack('rack-w2', -8, 5, 1.2, 5, 'E');
  k.rack('rack-e1', 6, -2, 1.2, 6, 'W');
  k.ice('aisle', -4, -3.5, 3.5, 8);
  k.terrace('pedestal', -1.5, -8.5, 1.5, -5.5, 0.6, { solid: true, edges: ['N', 'S', 'E', 'W'] });
  k.loot('chest-main', 'chest', [0, 0.6, -7]);
  k.loot('chest-ne', 'chest', [8.5, 0, -10.5]);
  k.loot('cache-door', 'cache', [-8, 0, 10.5]);
  k.terrace('ledge-n', -6, -13, 6, -10.5, 8, { thickness: 0.4, edges: ['S'], glow: 'trimBrass' });
  k.grapple('ledge', 0, 8.8, -6.5, 10);
  k.runPanel('w', 'W', -10, 8, 1, 8);
  k.loot('secret-ledge', 'secret', [-3.5, 8, -11.8], ['grapple', 'wallrun']);
  k.tower('store', 6, 6, 11, 13, 6, 0, 'cityRunWall');
  k.runMark('store-w', [5.98, 0, 12.5], [5.98, 0, 6.5], 5);
  k.loot('secret-store', 'secret', [8.5, 6, 9.5], ['wallrun', 'grapple']);
  k.spawn('north', -5, -8).spawn('north', 5, -8).spawn('center', -5, 1).spawn('center', 8.5, 1);
  k.sign('低溫樣本庫', '保存溫度 −150 °C', [-10.7, 9.2, -2], 90, 1.2, SIGN.main);
  k.sign('限制區域', '取出樣本須經核准', [-10.85, 4, 11], 90, 0.7, SIGN.warn);
  k.zone('ledge', '北牆高台', [-6, 8, -13], [6, 11, -10.5], { pos: [0, 8, -11.5], yaw: 180 });
  applyTheme(k, 'vault');
  return k.build({ name: p.name, kind: 'loot', tags: ['loot'], floorLevels: [0, 0.6, 6, 8], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** Boss 前廳「霜脈前廳」：北側 3 m 平台上的大門通往霜脈競技場。四座冷卻槽、補給、檢查點；沒有遭遇戰也沒有噴口（Boss 前的喘息）。 */
export function coolAntechamber(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-antechamber'];
  const k = coolantKit('cool-antechamber', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('boss', 'N', 0, 3, 'gate');
  k.shell();
  k.terrace('dais', -14, -19, 14, -8, 3, { solid: true, edges: ['S'], glow: 'trimBrass' });
  k.ramp('dais-ramp', 'cityPaving', 0, -5, 12, 3, 6, 'N');
  k.deco('gate-hazard', 'hazard', [-6, 3, -15], [6, 3.02, -13.6]);
  for (const x of [-10, 10]) for (const z of [0, 10]) k.tank(`tank-${x}-${z}`, x, z, 4, 13);
  k.runPanel('w', 'W', -16, 16, 1, 10);
  k.runPanel('e', 'E', -16, 16, 1, 10);
  for (const z of [-12, -4, 4, 12]) k.box(`sky-beam-${z}`, 'cityTrim', [-17, 18, z - 0.3], [17, 18.7, z + 0.3]);
  k.deco('skylight', 'cityGlass', [-17, 18.7, -19], [17, 18.78, 19]);
  k.grapple('center', 0, 12, 4, 18);
  k.grapple('dais', -13, 10, -12, 18);
  k.ice('floor', -5, 1, 5, 11);
  k.cover('cv-1', -6.5, 13, 2.4, 1, 1.1, 'S');
  k.cover('cv-2', 6.5, 13, 2.4, 1, 1.1, 'S');
  k.box('supply-w', 'cityTrim', [-17, 0, 14], [-15, 1.2, 18]);
  k.box('supply-e', 'cityTrim', [15, 0, 14], [17, 1.2, 18]);
  k.deco(null, 'trimBrass', [-15.02, 1.0, 14], [-14.98, 1.1, 18]);
  k.deco(null, 'trimBrass', [14.98, 1.0, 14], [15.02, 1.1, 18]);
  k.loot('cache-w', 'cache', [-13.5, 0, 16]);
  k.loot('cache-e', 'cache', [13.5, 0, 16]);
  k.sign('前方：霜脈', '核心溫度異常・高威脅', [0, 16, -18.85], 0, 3, SIGN.warn);
  k.sign('補給站', undefined, [-16.6, 3, 16], 90, 0.9, SIGN.main);
  k.sign('補給站', undefined, [16.6, 3, 16], -90, 0.9, SIGN.main);
  k.zone('dais', '閘門平台', [-14, 3, -19], [14, 8, -8], { pos: [0, 3, -10], yaw: 0 });
  applyTheme(k, 'antechamber');
  return k.build({ name: p.name, kind: 'antechamber', tags: ['boss'], floorLevels: [0, 3], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}
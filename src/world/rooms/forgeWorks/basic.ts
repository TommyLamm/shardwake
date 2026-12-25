// 熔爐工區（M5-04b）：入口、走廊 ×3、寶物房、Boss 前廳。座標見 RoomFormat.ts（-Z 為北，地面 y = 0）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { SIGN } from '@/world/rooms/RoomKit';
import { forgeKit } from '@/world/rooms/forgeWorks/theme';
import { applyTheme } from '@/world/rooms/theme';
import { FORGE_PARAMS } from '@/world/rooms/forgeWorks/params';

/** 入口「工區閘口」：南側的卸貨平台，北門（主線）、西門（支線）；通往北門的輸送帶、東側的熔融池與一台單獨的液壓機讓玩家先認識機關。 */
export function forgeEntry(cfg?: RoomKitConfig): RoomModule {
  const p = FORGE_PARAMS['forge-entry'];
  const k = forgeKit('forge-entry', p.size, cfg);
  k.door('n', 'N', 0);
  k.door('w', 'W', -12);
  k.shell();
  k.terrace('pad', -7, 8, 7, 17, 1.5, { solid: true, edges: ['N', 'W', 'E'], glow: 'trimBrass' });
  k.deco('pad-hazard', 'hazard', [-7, 1.5, 8], [7, 1.52, 8.6]);
  k.ramp('pad-ramp', 'cityTerrace', 0, 6, 6, 1.5, 4, 'S');
  // 西側的檢修步道（4.5 m）與坡道。
  k.terrace('walk-w', -15, -4, -10, 8, 4.5, { edges: ['E', 'N'] });
  k.ramp('walk-ramp', 'cityTerrace', -12.5, 12.5, 5, 4.5, 9, 'N');
  k.railing('walk-rail', 'z', -4, 8, -10.05, 4.5);
  k.link('walk-drop', [-12.5, 4.5, -3.5], [-12.5, 0, -6.5], false);
  for (const z of [-3, 3]) k.box(null, 'cityTrim', [-10.9, 0, z - 0.3], [-10.3, 3.9, z + 0.3]);
  // 東牆跑牆面板（越過熔融池）→ 高處的隱藏平台（7 m）。
  k.runPanel('e', 'E', -12, 10, 1, 7);
  k.terrace('ledge-e', 12, 8, 15, 12, 7, { thickness: 0.4, edges: ['W'], glow: 'trimBrass' });
  k.loot('secret-ledge', 'secret', [13.5, 7, 10], ['wallrun', 'grapple']);
  k.grapple('pad', 9, 10, 3, k.H - 0.2);
  // 機關示範（熔融與液壓機都不在往門的直線上）。
  k.belt('demo', -1.6, -13, 1.6, 2, 'N', 2.6);
  k.molten('demo', 5, -5, 12, 4);
  k.press('demo', -5.5, -1, 3, 3, 0);
  k.crucible('crucible-a', 10, -13, 4, 9);
  k.coverAt(10, -13, 4, 4, 'S');
  k.box('console', 'forgeMachine', [3, 0, -10], [6.5, 1.4, -8.4]);
  k.deco('console-top', 'cityGlass', [3.2, 1.4, -9.8], [6.3, 1.9, -9.6]);
  k.deco(null, 'trimBrass', [2.98, 1.1, -10.02], [6.52, 1.2, -8.38]);
  k.coverAt(4.75, -9.2, 3.5, 1.6, 'S');
  k.machine('machine-1', -6, -16, 'x', 'S');
  k.loot('cache-walk', 'cache', [-12.5, 4.5, 2]);
  k.sign('熔爐工區', '第一鑄造線・工區閘口', [0, 13, -18.85], 0, 3, SIGN.warn);
  k.sign('← 支線', '西側料場', [-14.85, 7.5, -12], 90, 1.1, SIGN.main);
  k.sign('注意', '液壓機定時下壓', [-7, 5.6, 6.9], 0, 0.6, SIGN.warn);
  k.sign('熔融區', '勿踏入・可跑牆越過', [14.7, 8.4, 0], -90, 0.8, SIGN.plain);
  k.sign('爐溫', '1540 °C・穩定', [14.85, 13, -2], -90, 1.6, SIGN.warn);
  k.zone('pad', '卸貨平台', [-7, 1.5, 8], [7, 6, 17], { pos: [0, 1.5, 13], yaw: 0 });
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

/** 走廊「進料廊道」：南北向窄廊。中央的輸送帶往南送（逆著走較慢），東側一段熔融渠（可跑牆越過），北端一台液壓機；西側 3 m 機台可以全程避開。 */
export function forgeConveyor(cfg?: RoomKitConfig): RoomModule {
  const p = FORGE_PARAMS['forge-conveyor'];
  const k = forgeKit('forge-conveyor', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0);
  k.shell();
  k.terrace('bench', -7, -14, -4, 14, 3, { solid: true, edges: ['E'] });
  k.ramp('bench-ramp', 'cityTerrace', -5.5, 17, 3, 3, 6, 'N');
  k.link('bench-drop', [-5.5, 3, -13.5], [-5.5, 0, -17], false);
  k.runPanel('e', 'E', -18, 18, 1, 9);
  k.belt('feed', -1, -10, 2.4, 13, 'S', 2.4);
  k.molten('gutter', 3.6, -5, 6.6, 6);
  k.press('gate', 1, -14, 3, 3, 0.2);
  // 橫越走廊的吊軌（可站、可抓鉤）與東側小平台。
  k.rail('hoist-a', 'x', -7, 7, -7, 9, { pylons: false });
  k.rail('hoist-b', 'x', -7, 7, 5, 9, { pylons: false });
  k.terrace('ledge-e', 5, -5, 7, 4, 9, { thickness: 0.5, edges: ['W'] });
  k.grapple('mid', 2, 14, 0, k.H - 0.2);
  k.grapple('north', 4, 12, -17, k.H - 0.2);
  k.machine('machine-1', 4.8, 14, 'z', 'W');
  k.cover('cv-1', -5.5, 0, 2, 1, 1.1, 'S', 3);
  k.cover('cv-2', 5.2, -9, 2.4, 1, 1.1, 'S');
  k.cover('cv-3', -2.6, 5, 1, 2.2, 1.1, 'E');
  k.spawn('north', 5, -16).spawn('north', 5, -11).spawn('west', -5.5, -10, 3).spawn('south', -2.5, 9);
  k.sign('進料廊道', '輸送帶 A・運轉中', [-6.85, 7, 10], 90, 1.4, SIGN.warn);
  k.sign('液壓閘', '看到紅圈先退開', [-3.9, 2.4, -11], 90, 0.45, SIGN.warn);
  k.sign('第二鑄造線', undefined, [0, 16, -20.85], 0, 1.2, SIGN.plain);
  applyTheme(k, 'conveyor');
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 3, 9], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 走廊「鍋爐轉角」：L 形，南門轉西門。西南角是整座鍋爐（可跑牆，牆邊是熔融池），東北角 4 m 的檢修平台；北側的輸送帶通往西門。 */
export function forgeBend(cfg?: RoomKitConfig): RoomModule {
  const p = FORGE_PARAMS['forge-bend'];
  const k = forgeKit('forge-bend', p.size, cfg);
  k.door('s', 'S', 6);
  k.door('w', 'W', -6);
  k.shell();
  k.tower('boiler', -13, -1, 1, 13, 14);
  k.runMark('boiler-e', [1.02, 0, 12], [1.02, 0, -1], 12);
  k.runMark('boiler-n', [1, 0, -1.02], [-13, 0, -1.02], 12);
  k.crucible('roof-crucible', -6, 6, 7, 6, 14);
  k.terrace('deck', 5, -13, 13, -5, 4, { edges: ['W', 'S'] });
  k.ramp('deck-ramp', 'cityTerrace', 11.5, -1, 3, 4, 8, 'N');
  k.box(null, 'cityTrim', [5.2, 0, -5.8], [5.8, 3.4, -5.2]);
  k.link('deck-drop', [6, 4, -8], [3.5, 0, -8], false);
  k.grapple('corner', -2, 10, -7, k.H - 0.2);
  k.molten('corner', -7, -7, 1.5, -2);
  k.belt('out', -11, -11.4, 3, -8.6, 'W', 2.6);
  k.press('turn', 5.6, 5, 3, 3, 0.4);
  k.machine('machine-1', 10.8, 9.5, 'x', 'S');
  k.cover('cv-1', -10, -4, 1, 2.2, 1.1, 'W');
  k.cover('cv-2', 8, -9, 1, 2.2, 1.1, 'S');
  k.machine('machine-2', 0, -12.2, 'x', 'S');
  k.spawn('north', -5, -9.5).spawn('north', -10, -11).spawn('east', 9.5, 6).spawn('east', 11, 12).spawn('deck', 9, -9, 4);
  k.sign('鍋爐 07', '高溫・請勿觸摸', [1.1, 6, 8], 90, 1.4, SIGN.warn);
  k.sign('← 鑄造區', undefined, [-6, 7, -1.1], 180, 1.2, SIGN.plain);
  k.zone('deck', '檢修平台', [5, 4, -13], [13, 8, -5], { pos: [9, 4, -9], yaw: 0 });
  applyTheme(k, 'bend');
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 4], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 走廊「出渣坡道」：南門地面、北門高 6 m。兩側各一條坡道，中央是熔融的出渣槽；兩側牆可跑牆，南側一台液壓機、上層輸送帶送往北門。 */
export function forgeChute(cfg?: RoomKitConfig): RoomModule {
  const p = FORGE_PARAMS['forge-chute'];
  const k = forgeKit('forge-chute', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0, 6);
  k.shell();
  k.terrace('upper', -9, -21, 9, -8, 6, { solid: true, edges: ['S'] });
  k.ramp('ramp-w', 'cityTerrace', -6, 0, 5, 6, 16, 'N');
  k.ramp('ramp-e', 'cityTerrace', 6, 0, 5, 6, 16, 'N');
  k.molten('chute', -2.8, -7.4, 2.8, 7);
  k.deco('chute-spout', 'glowMolten', [-1.6, 0.4, -8.0], [1.6, 4.6, -7.94]);
  k.deco('chute-frame', 'forgeTrim', [-2.1, 4.6, -8.0], [2.1, 5.2, -7.7]);
  k.press('low', 0, 12.4, 3, 3, 0.1);
  k.belt('upper', -1.8, -17, 1.8, -10, 'N', 2.4, 6);
  k.runPanel('w', 'W', -8, 10, 1, 9);
  k.runPanel('e', 'E', -8, 10, 1, 9);
  k.rail('hoist-e', 'z', -21, 21, 6, 13, { pylons: false });
  k.rail('hoist-w', 'z', -21, 21, -5, 20, { pylons: false });
  k.train('ladle', [-5, 21.3, 21], [-5, 21.3, -21], 12, 3, 0.6);
  k.grapple('mid', -2, 15, 0, k.H - 0.2);
  k.grapple('south', 2, 12, 16.5, k.H - 0.2);
  k.cover('cv-1', -6, -13, 2, 1, 1.1, 'N', 6);
  k.cover('cv-2', 6, -16, 2, 1, 1.1, 'N', 6);
  k.machine('machine-1', -6, 14, 'x', 'N');
  k.machine('machine-2', 6, 14, 'x', 'N');
  k.spawn('upper', -5, -15, 6).spawn('upper', 5, -13, 6).spawn('lower', -7, 11).spawn('lower', 7, 11);
  k.sign('出渣坡道', '主槽 02・連續出渣', [0, 15, -20.85], 0, 2.2, SIGN.warn);
  k.sign('↑ 上層爐台', undefined, [8.7, 10.5, 4], -90, 0.9, SIGN.main);
  k.zone('upper', '爐台', [-9, 6, -21], [9, 10, -8], { pos: [0, 6, -18], yaw: 180 });
  applyTheme(k, 'chute');
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 6, 13], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 寶物房「特種合金庫」：死路。成排的模具架與通往主寶箱的輸送帶；兩個隱藏點：北牆 8 m 高台（下方是熔融池）、西南角庫房頂。 */
export function forgeVault(cfg?: RoomKitConfig): RoomModule {
  const p = FORGE_PARAMS['forge-vault'];
  const k = forgeKit('forge-vault', p.size, cfg);
  k.door('s', 'S', 0);
  k.shell({ walls: { N: 'cityRunWall' } });
  for (const z of [-9, -3, 3, 9]) k.box(`roof-beam-${z}`, 'cityTrim', [-11, 10, z - 0.25], [11, 10.6, z + 0.25]);
  k.deco('roof-glass', 'cityGlass', [-11, 10.6, -13], [11, 10.68, 13]);
  k.mold('mold-e1', 8, -4, 1.2, 6, 'W');
  k.mold('mold-e2', 8, 5, 1.2, 5, 'W');
  k.mold('mold-w1', -6, -2, 1.2, 6, 'E');
  k.belt('aisle', -1.5, -4, 1.5, 8, 'N', 2.2);
  k.terrace('pedestal', -1.5, -8.5, 1.5, -5.5, 0.6, { solid: true, edges: ['N', 'S', 'E', 'W'] });
  k.loot('chest-main', 'chest', [0, 0.6, -7]);
  k.loot('chest-nw', 'chest', [-8.5, 0, -10.5]);
  k.loot('cache-door', 'cache', [8, 0, 10.5]);
  k.molten('pit', 2.4, -12.4, 9.5, -9.6);
  k.terrace('ledge-n', -6, -13, 6, -10.5, 8, { thickness: 0.4, edges: ['S'], glow: 'trimBrass' });
  k.grapple('ledge', 0, 8.8, -6.5, 10);
  k.runPanel('e', 'E', -10, 8, 1, 8);
  k.loot('secret-ledge', 'secret', [3.5, 8, -11.8], ['grapple', 'wallrun']);
  k.tower('store', -11, 6, -6, 13, 6, 0, 'cityRunWall');
  k.runMark('store-e', [-5.98, 0, 12.5], [-5.98, 0, 6.5], 5);
  k.loot('secret-store', 'secret', [-8.5, 6, 9.5], ['wallrun', 'grapple']);
  k.spawn('north', 5, -7.5).spawn('north', -4, -9.5).spawn('center', 5, 1).spawn('center', -8.5, 1);
  k.sign('特種合金庫', '編號鑄錠・限量配發', [10.7, 9.2, -2], -90, 1.2, SIGN.warn);
  k.sign('限制區域', '取出鑄錠須經核准', [10.85, 4, 11], -90, 0.7, SIGN.main);
  k.zone('ledge', '北牆高台', [-6, 8, -13], [6, 11, -10.5], { pos: [0, 8, -11.5], yaw: 180 });
  applyTheme(k, 'vault');
  return k.build({ name: p.name, kind: 'loot', tags: ['loot'], floorLevels: [0, 0.6, 6, 8], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** Boss 前廳「鑄核前廳」：北側 3 m 平台上的大門通往鑄核競技場。四座坩堝、兩條熔融渠夾著中央大道、補給；沒有遭遇戰也沒有液壓機。 */
export function forgeAntechamber(cfg?: RoomKitConfig): RoomModule {
  const p = FORGE_PARAMS['forge-antechamber'];
  const k = forgeKit('forge-antechamber', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('boss', 'N', 0, 3, 'gate');
  k.shell();
  k.terrace('dais', -14, -19, 14, -8, 3, { solid: true, edges: ['S'], glow: 'trimBrass' });
  k.ramp('dais-ramp', 'cityPaving', 0, -5, 12, 3, 6, 'N');
  k.deco('gate-hazard', 'hazard', [-6, 3, -15], [6, 3.02, -13.6]);
  for (const x of [-11, 11]) for (const z of [0, 10]) k.crucible(`crucible-${x}-${z}`, x, z, 4, 13);
  k.molten('canal-w', -7.6, 0, -4.6, 10);
  k.molten('canal-e', 4.6, 0, 7.6, 10);
  k.runPanel('w', 'W', -16, 16, 1, 10);
  k.runPanel('e', 'E', -16, 16, 1, 10);
  for (const z of [-12, -4, 4, 12]) k.box(`sky-beam-${z}`, 'cityTrim', [-17, 18, z - 0.3], [17, 18.7, z + 0.3]);
  k.deco('skylight', 'cityGlass', [-17, 18.7, -19], [17, 18.78, 19]);
  k.grapple('center', 0, 12, 4, 18);
  k.grapple('dais', 13, 10, -12, 18);
  k.cover('cv-1', -6.5, 13.4, 2.4, 1, 1.1, 'S');
  k.cover('cv-2', 6.5, 13.4, 2.4, 1, 1.1, 'S');
  k.box('supply-w', 'forgeMachine', [-17, 0, 14], [-15, 1.2, 18]);
  k.box('supply-e', 'forgeMachine', [15, 0, 14], [17, 1.2, 18]);
  k.deco(null, 'trimBrass', [-15.02, 1.0, 14], [-14.98, 1.1, 18]);
  k.deco(null, 'trimBrass', [14.98, 1.0, 14], [15.02, 1.1, 18]);
  k.loot('cache-w', 'cache', [-13.5, 0, 16]);
  k.loot('cache-e', 'cache', [13.5, 0, 16]);
  k.sign('前方：鑄核巨像', '鑄核失控・高威脅', [0, 16, -18.85], 0, 3, SIGN.warn);
  k.sign('補給站', undefined, [-16.6, 3, 16], 90, 0.9, SIGN.main);
  k.sign('補給站', undefined, [16.6, 3, 16], -90, 0.9, SIGN.main);
  k.zone('dais', '閘門平台', [-14, 3, -19], [14, 8, -8], { pos: [0, 3, -10], yaw: 0 });
  applyTheme(k, 'antechamber');
  return k.build({ name: p.name, kind: 'antechamber', tags: ['boss'], floorLevels: [0, 3], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

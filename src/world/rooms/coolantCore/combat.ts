// 冷卻核心（M5-04a）：小型戰鬥 ×3、大型戰鬥 ×3（多層、可跑牆、冰面與噴口）。座標見 RoomFormat.ts（-Z 為北，地面 y = 0）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { SIGN } from '@/world/rooms/RoomKit';
import { coolantKit } from '@/world/rooms/coolantCore/theme';
import { applyTheme } from '@/world/rooms/theme';
import { COOLANT_PARAMS } from '@/world/rooms/coolantCore/params';

/** 小型戰鬥「循環泵站」：四座冷卻槽圍著結冰的中庭，東西兩側 3 m 的平台；三個門（南、北、西）。 */
export function coolPumps(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-pumps'];
  const k = coolantKit('cool-pumps', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0);
  k.door('w', 'W', -6);
  k.shell();
  k.ice('court', -7.5, -7.5, 7.5, 7.5);
  for (const [i, x, z] of [
    [1, -5, -5],
    [2, 5, -5],
    [3, -5, 5],
    [4, 5, 5],
  ] as const) {
    k.tank(`tank-${i}`, x, z, 3.6, 7);
    k.coverAt(x, z, 3.6, 3.6, z < 0 ? 'S' : 'N');
  }
  k.pump('core', 0, 0, 'x', 'S');
  k.vent('n', 0, 0, -5, 'U', 5, 1.3, 0);
  k.vent('s', 0, 0, 5, 'U', 5, 1.3, 0.5);
  k.terrace('terrace-e', 9, -13, 15, 12, 3, { edges: ['W'] });
  k.ramp('ramp-e', 'cityTerrace', 6, -10.5, 4, 3, 6, 'E');
  k.railing('rail-e', 'z', -8, 12, 9.05, 3);
  k.link('drop-e', [9.5, 3, 9], [7.5, 0, 9], false);
  k.terrace('terrace-w', -15, 2, -9, 12, 3, { edges: ['E', 'N'] });
  k.ramp('ramp-w', 'cityTerrace', -6, 10, 4, 3, 6, 'W');
  k.link('drop-w', [-9.5, 3, 4], [-7.5, 0, 3], false);
  k.runPanel('n-w', 'N', -14, -5, 1, 7);
  k.runPanel('s-e', 'S', 5, 14, 3.5, 9);
  k.grapple('center', 0, 11, 0, k.H - 0.2);
  k.grapple('nw', -11, 9, -10, k.H - 0.2);
  k.cover('cv-nw', -10, -11, 2.4, 1, 1.1, 'S');
  k.cover('cv-e', 12, -4, 2, 1, 1.1, 'S', 3);
  k.cover('cv-w', -12, 8, 2, 1, 1.1, 'S', 3);
  k.spawn('north', -8, -13).spawn('north', 3, -13).spawn('east', 12, -8, 3).spawn('east', 12, 8, 3);
  k.spawn('west', -12, 6, 3).spawn('center', -9, -3).spawn('center', 8, 0).spawn('south', -12, 13.5);
  k.sign('循環泵站', '流量 100%・壓力正常', [0, 10, -14.85], 0, 2, SIGN.main);
  k.sign('結冰中庭', undefined, [14.85, 8, 0], -90, 1.1, SIGN.plain);
  k.zone('terrace-e', '東平台', [9, 3, -13], [15, 7, 12], { pos: [12, 3, 0], yaw: 90 });
  applyTheme(k, 'pumps');
  return k.build({ name: p.name, kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 3], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 小型戰鬥「資料冷櫃」：三排高冷櫃隔出的走道（擋視線），走道結冰；西側 4.5 m 的檢修步道，東牆的跑牆面板。 */
export function coolRacks(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-racks'];
  const k = coolantKit('cool-racks', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('e', 'E', -8);
  k.shell();
  k.terrace('gantry', -13, -16, -8, 7, 4.5, { edges: ['E'] });
  for (let z = -14; z <= 6; z += 5) k.cyl(null, 'cityTrim', -8.4, z, 0.6, 0, 3.9, undefined, 12);
  k.ramp('gantry-ramp', 'cityTerrace', -10.5, 11.5, 5, 4.5, 9, 'N');
  k.railing('gantry-rail', 'z', -16, -1, -8.05, 4.5);
  k.link('gantry-drop', [-8.5, 4.5, 2], [-6.5, 0, 2], false);
  [-11, -3, 5].forEach((z, i) => {
    k.rack(`rack-${i}-a`, -1.5, z, 5, 1.2, 'S');
    k.rack(`rack-${i}-b`, 5.5, z, 4, 1.2, 'N');
    k.sign(`冷櫃列 ${'ABC'[i]}`, undefined, [-1.5, 3.3, z + 0.7], 0, 0.42, i === 1 ? SIGN.warn : SIGN.main);
  });
  k.ice('lane-n', -4, -9, 7.5, -5);
  k.ice('lane-s', -4, -1, 7.5, 3);
  k.vent('gap', 2.2, 0, 8.5, 'U', 5, 1.3, 0.2);
  k.vent('east', 9.8, 0, 1, 'U', 5, 1.4, 0.65);
  k.runPanel('e', 'E', -3, 15, 1, 8);
  k.grapple('north', -3, 10, -13, k.H - 0.2);
  k.grapple('south', 3, 10, 12, k.H - 0.2);
  k.pump('pump-1', 10, -14.5, 'x', 'S');
  k.spawn('north', -4, -14).spawn('north', 5, -14).spawn('west', -10.5, -12, 4.5).spawn('west', -10.5, 4, 4.5);
  k.spawn('east', 10, 7).spawn('east', 10, 13).spawn('center', 1.5, -7);
  k.sign('資料冷櫃', '備援節點 12・離線', [0, 9, -16.85], 0, 2.2, SIGN.main);
  k.sign('↑ 檢修步道', undefined, [-12.85, 7.5, -4], 90, 0.9, SIGN.plain);
  k.zone('gantry', '檢修步道', [-13, 4.5, -16], [-8, 8, 7], { pos: [-10.5, 4.5, -6], yaw: 0 });
  applyTheme(k, 'racks');
  return k.build({ name: p.name, kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 4.5], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 小型戰鬥「高架管廊」：西門地面、東門高 6 m；高架管廊下方是結冰的低層，牆上的噴口橫掃低層。 */
export function coolCatwalk(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-catwalk'];
  const k = coolantKit('cool-catwalk', p.size, cfg);
  k.door('w', 'W', 4);
  k.door('e', 'E', -4, 6);
  k.shell();
  k.terrace('deck', 2, -9, 17, 1, 6, { thickness: 0.8, edges: ['S', 'W'] });
  k.ramp('ramp', 'cityPaving', -5, -4, 8, 6, 14, 'E');
  for (const x of [5, 10, 15]) for (const z of [-8, 0]) k.cyl(`col-${x}-${z}`, 'cityTrim', x, z, 0.9, 0, 5.2, undefined, 16);
  k.box('deck-beam-s', 'cityTrim', [2, 4.6, 0.6], [17, 5.2, 1]);
  k.railing('deck-rail', 'x', 5, 17, 0.95, 6);
  k.link('deck-drop', [3.5, 6, 0.5], [3.5, 0, 3], false);
  k.ice('low', 1, 2, 15, 9);
  k.vent('wall', 17, 1.1, 5.5, 'W', 8, 1.1, 0);
  k.vent('west', -9.5, 0, 8.5, 'U', 5, 1.4, 0.5);
  k.runPanel('s-w', 'S', -16, -2, 1, 8);
  k.runPanel('s-e', 'S', 2, 16, 1, 8);
  k.tank('tank-nw', -14, -10, 4, 8);
  k.coverAt(-14, -10, 4, 4, 'S');
  k.grapple('west', -6, 12, 8, k.H - 0.2);
  k.grapple('under', 7.5, 4, -4);
  k.pump('pump-deck', 11, -6, 'x', 'S', 6);
  k.pump('pump-low-1', 9, 11, 'x', 'N');
  k.pump('pump-low-2', -5, 10.5, 'x', 'N');
  k.cover('cv-2', 14, -11, 2.4, 1, 1.1, 'S');
  k.spawn('deck', 13, -2, 6).spawn('deck', 6, -6, 6).spawn('lower', 6, 8).spawn('lower', 12, 4).spawn('lower', -3, 6);
  k.spawn('west', -15, -5).spawn('west', -10, -11);
  k.sign('高架管廊', '主幹管・−80 °C', [0, 13, -12.85], 0, 2.2, SIGN.main);
  k.sign('↓ 低層結冰', undefined, [16.85, 9, 6], -90, 0.9, SIGN.warn);
  k.zone('deck', '高架管廊', [2, 6, -9], [17, 10, 1], { pos: [8, 6, -3], yaw: 90 });
  applyTheme(k, 'catwalk');
  return k.build({ name: p.name, kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 6], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 大型戰鬥「凍結蓄水池」：中央整片冰湖與主槽，四座噴口輪流噴發；西側 6 m 高台（接西門）、東側 4 m 平台、北側雙塔與 12 m 天橋。 */
export function coolBasin(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-basin'];
  const k = coolantKit('cool-basin', p.size, cfg);
  k.door('s', 'S', 0, 0, 'gate');
  k.door('n', 'N', 0, 0, 'gate');
  k.door('e', 'E', 10);
  k.door('w', 'W', -10, 6);
  k.shell();
  k.ice('lake', -12, -9, 12, 8.5);
  k.tank('main', 0, 0, 6, 13);
  k.coverAt(0, 0, 6, 6, 'S');
  k.coverAt(0, 0, 6, 6, 'N');
  k.vent('nw', -8, 0, -4, 'U', 6, 1.6, 0);
  k.vent('ne', 8, 0, -4, 'U', 6, 1.6, 0.5);
  k.vent('se', 8, 0, 4.5, 'U', 6, 1.6, 0.25);
  k.vent('sw', -7, 0, 4.5, 'U', 6, 1.6, 0.75);
  k.terrace('terrace-w', -27, -22, -16, 16, 6, { solid: true, edges: ['E', 'S'] });
  k.ramp('ramp-w', 'cityTerrace', -10, 12.5, 6, 6, 12, 'W');
  k.link('drop-w', [-16.5, 6, -20], [-14, 0, -21], false);
  k.terrace('terrace-e', 16, -22, 27, -2, 4, { edges: ['W', 'S'] });
  k.ramp('ramp-e', 'cityTerrace', 21, 2, 5, 4, 8, 'N');
  k.link('drop-e', [16.5, 4, -20], [14, 0, -21], false);
  for (const z of [-18, -11, -4]) k.cyl(null, 'cityTrim', 16.6, z, 0.6, 0, 3.4, undefined, 12);
  k.tower('tower-w', -16, -18, -10, -12, 20);
  k.tower('tower-e', 10, -18, 16, -12, 20);
  k.bridge('sky', 'x', -10, 10, -15, 12, 3.2);
  k.runMark('tower-w-e', [-9.98, 0, -12.5], [-9.98, 0, -17.5], 11);
  k.runMark('tower-e-w', [9.98, 0, -17.5], [9.98, 0, -12.5], 11);
  k.grapple('bridge', 0, 10, -15);
  k.grapple('sw', -20, 13, 14, k.H - 0.2);
  k.grapple('se', 20, 12, 16, k.H - 0.2);
  k.rail('pipe-s', 'x', -26, 26, 21, 14, { spacing: 16 });
  k.rail('pipe-high', 'z', -27, 27, -6, 24, { pylons: false });
  k.train('flow', [-6, 25.3, -27], [-6, 25.3, 27], 14, 4, 0.1);
  k.runPanel('s-w', 'S', -26, -6, 1, 9);
  k.runPanel('s-e', 'S', 6, 26, 1, 9);
  k.pump('pump-1', -13, 23.5, 'x', 'N');
  k.pump('pump-2', 13, 11, 'x', 'S');
  k.pump('pump-3', 0, -12.5, 'x', 'S');
  k.pump('pump-4', 6, 17, 'x', 'N');
  k.cover('cv-1', -20, 13, 2.4, 1, 1.1, 'S', 6);
  k.cover('cv-2', 21, 15, 2.4, 1, 1.1, 'S');
  k.cover('cv-3', -22, -10, 1, 2.4, 1.1, 'E', 6);
  k.cover('cv-4', 22, -12, 1, 2.4, 1.1, 'W', 4);
  k.spawn('north', -6, -24).spawn('north', 6, -24).spawn('west', -21, -18, 6).spawn('west', -21, 2, 6);
  k.spawn('east', 21, -16, 4).spawn('east', 21, -6, 4).spawn('south', -18, 24).spawn('south', 14, 24);
  k.spawn('center', -14, 0).spawn('center', 14, 2).spawn('center', 0, 11).spawn('north', 0, -21);
  k.sign('凍結蓄水池', '總循環槽・水位 0%', [0, 18, -26.85], 0, 3.2, SIGN.main);
  k.sign('塔 A', '熱交換', [-13, 7, -11.9], 0, 1.4, SIGN.plain);
  k.sign('塔 B', '熱交換', [13, 7, -11.9], 0, 1.4, SIGN.plain);
  k.sign('排放順序 A→C→B→D', undefined, [26.85, 8, 10], -90, 0.8, SIGN.warn);
  k.zone('terrace-w', '西高台', [-27, 6, -22], [-16, 10, 6], { pos: [-21, 6, -8], yaw: -90 });
  k.zone('terrace-e', '東平台', [16, 4, -22], [27, 8, -2], { pos: [21, 4, -8], yaw: 90 });
  k.zone('bridge', '熱交換天橋', [-10, 12, -17], [10, 15, -13], { pos: [0, 12, -15], yaw: 180 });
  applyTheme(k, 'basin');
  return k.build({ name: p.name, kind: 'largeCombat', tags: ['combat'], floorLevels: [0, 4, 6, 12, 20], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 大型戰鬥「冷凝峽谷」：南北向長谷。兩側 6 m 陽台（西陽台接西門）、6 m 與 12 m 的橋；谷底中央整條冰道，噴口沿路錯開。 */
export function coolRavine(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-ravine'];
  const k = coolantKit('cool-ravine', p.size, cfg);
  k.door('s', 'S', 0, 0, 'gate');
  k.door('n', 'N', 0, 0, 'gate');
  k.door('w', 'W', -12, 6);
  k.shell();
  k.terrace('balcony-w', -21, -30, -14, 30, 6, { edges: ['E'] });
  k.terrace('balcony-e', 14, -24, 21, 24, 6, { edges: ['W'] });
  k.ramp('ramp-w', 'cityTerrace', -11.5, 22, 5, 6, 12, 'N');
  k.ramp('ramp-e', 'cityTerrace', 11.5, -22, 5, 6, 12, 'S');
  k.terrace('landing-w', -14, 10, -9, 16, 6, { edges: ['E', 'S'] });
  k.terrace('landing-e', 9, -16, 14, -10, 6, { edges: ['W', 'N'] });
  k.railing('rail-w', 'z', -30, 10, -14.05, 6);
  k.railing('rail-e', 'z', -10, 24, 14.05, 6);
  for (const z of [-26, -16, -6, 4, 14, 24]) k.cyl(null, 'cityTrim', -14.5, z, 0.6, 0, 5.4, undefined, 12);
  for (const z of [-20, -10, 0, 10, 20]) k.cyl(null, 'cityTrim', 14.5, z, 0.6, 0, 5.4, undefined, 12);
  k.link('drop-w', [-14.5, 6, 8], [-12, 0, 8], false);
  k.link('drop-e', [14.5, 6, -8], [12, 0, -8], false);
  k.bridge('bridge-low', 'x', -14, 14, 2, 6, 3.2);
  k.terrace('ledge-w', -21, -8.6, -17, -2, 12, { thickness: 0.5, edges: ['E'] });
  k.terrace('ledge-e', 17, -10, 21, -2, 12, { thickness: 0.5, edges: ['W'] });
  k.bridge('bridge-high', 'x', -17, 17, -6, 12, 3.2);
  k.runMark('wall-w', [-21, 6.5, 6], [-21, 6.5, 28], 9);
  k.runMark('wall-e', [21, 6.5, -1], [21, 6.5, 22], 9);
  k.runMark('wall-w-low', [-21, 0, 12], [-21, 0, 28], 5.5);
  k.rail('pipe-high', 'z', -31, 31, 0, 22, { pylons: false });
  k.train('flow', [0, 23.3, 31], [0, 23.3, -31], 14, 4, 0.45);
  k.grapple('bridge-high', 0, 10, -6);
  k.grapple('north', -4, 18, -20, k.H - 0.2);
  k.grapple('south', -6, 15, 22, k.H - 0.2);
  k.ice('run-n', -5, -26, 5, -4);
  k.ice('run-s', -5, 8, 5, 26);
  k.vent('a', 0, 0, -20, 'U', 6, 1.5, 0);
  k.vent('b', 3, 0, -9, 'U', 5, 1.5, 0.33);
  k.vent('c', -3, 0, 12, 'U', 6, 1.5, 0.66);
  k.vent('d', 0, 0, 22, 'U', 6, 1.5, 0.2);
  k.tank('tank-n', -8.5, -15, 4, 8);
  k.coverAt(-8.5, -15, 4, 4, 'S');
  k.tank('tank-s', 8.5, 16, 4, 8);
  k.coverAt(8.5, 16, 4, 4, 'N');
  k.pump('pump-1', 0, -14.5, 'x', 'S');
  k.pump('pump-2', 0, 17, 'x', 'N');
  k.pump('pump-3', 7, 4, 'z', 'W');
  k.pump('pump-4', -8, 0, 'z', 'E');
  k.cover('cv-w', -17, -18, 2.4, 1, 1.1, 'S', 6);
  k.cover('cv-e', 17, 6, 2.4, 1, 1.1, 'N', 6);
  k.spawn('north', -8, -28).spawn('north', 7, -28).spawn('west', -17, -24, 6).spawn('west', -17, 4, 6);
  k.spawn('east', 17, -8, 6).spawn('east', 17, 18, 6).spawn('center', -6, -8).spawn('center', 6, 9);
  k.spawn('center', 0, 0).spawn('ledge', 19, -6, 12).spawn('south', 7, 28).spawn('north', 5, -18);
  k.sign('冷凝峽谷', '第二循環・回流段', [0, 18, -30.85], 0, 3, SIGN.main);
  k.sign('−120 °C', '超低溫管段', [-20.85, 16, 14], 90, 2, SIGN.plain);
  k.sign('排放中勿停留', undefined, [20.85, 16, 6], -90, 1.4, SIGN.warn);
  k.zone('balcony-w', '西陽台', [-21, 6, -30], [-14, 10, 30], { pos: [-17.5, 6, -12], yaw: -90 });
  k.zone('bridge-high', '高天橋', [-17, 12, -8], [17, 15, -4], { pos: [0, 12, -6], yaw: -90 });
  applyTheme(k, 'ravine');
  return k.build({ name: p.name, kind: 'largeCombat', tags: ['combat'], floorLevels: [0, 6, 12], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 大型戰鬥「主冷卻機房」：結冰的中央槽道兩側是 3 m 機台，機台側面的噴口橫掃槽道；北側 9 m 夾層（接北門）與長坡道。 */
export function coolReactor(cfg?: RoomKitConfig): RoomModule {
  const p = COOLANT_PARAMS['cool-reactor'];
  const k = coolantKit('cool-reactor', p.size, cfg);
  k.door('s', 'S', 0, 0, 'gate');
  k.door('e', 'E', 0, 0, 'gate');
  k.door('n', 'N', -12, 9);
  k.shell();
  k.terrace('bench-n', -21, -14, 18, -6, 3, { solid: true, edges: ['S', 'N'] });
  k.terrace('bench-s', -21, 6, 18, 14, 3, { solid: true, edges: ['N', 'S'] });
  k.ramp('ramp-s', 'cityTerrace', -16, 17, 4, 3, 6, 'N');
  k.ramp('ramp-n', 'cityTerrace', 16, -17, 4, 3, 6, 'S');
  k.link('drop-n', [0, 3, -6.5], [0, 0, -4], false);
  k.link('drop-s', [8, 3, 6.5], [8, 0, 4], false);
  k.ice('trench', -21, -5.8, 17, 5.8);
  k.vent('n1', 9, 1.1, -6, 'S', 8, 1.2, 0);
  k.vent('s1', -16, 1.1, 6, 'N', 8, 1.2, 0.5);
  // 槽道中央的冷凝筒（可爬上去當高點）。
  k.box('condenser', 'cityTrim', [-12, 0, -1.8], [5, 3.2, 1.8]);
  k.deco('condenser-shell', 'coolTank', [-11.5, 0.5, -1.86], [4.5, 2.6, 1.86]);
  k.deco('condenser-band', 'trimBrass', [-12.02, 1.5, -1.9], [5.02, 1.62, 1.9]);
  k.coverAt(-4, 0, 17, 3.6, 'N');
  k.coverAt(-4, 0, 17, 3.6, 'S');
  k.terrace('mezz', -25, -23, 0, -17, 9, { edges: ['S', 'E'] });
  k.ramp('mezz-ramp', 'cityTerrace', 9, -20, 4, 9, 18, 'W');
  k.railing('mezz-rail', 'x', -25, -2, -17.05, 9);
  for (const x of [-20, -10, -2]) k.cyl(null, 'cityTrim', x, -17.5, 0.6, 0, 8.4, undefined, 12);
  for (const x of [-20, -12, -4, 4, 12, 20]) k.box(`roof-beam-${x}`, 'cityTrim', [x - 0.3, 15.5, -16], [x + 0.3, 16.2, 16]);
  k.deco('roof-glass-a', 'cityGlass', [-20, 16.2, -16], [-4, 16.28, 16]);
  k.deco('roof-glass-b', 'cityGlass', [4, 16.2, -16], [20, 16.28, 16]);
  k.grapple('mezz', -12, 13.5, -12, 15.5);
  k.grapple('center', 0, 12.5, 0, 15.5);
  k.grapple('south', 12, 12.5, 10, 15.5);
  k.runPanel('w', 'W', -16, 16, 3.5, 11);
  k.tank('tank-n', -4, -10, 4, 6, 3);
  k.coverAt(-4, -10, 4, 4, 'S', 3);
  k.tank('tank-s', 8, 10.5, 4, 6, 3);
  k.coverAt(8, 10.5, 4, 4, 'N', 3);
  k.cover('cv-n', 12, -9, 2.4, 0.8, 1, 'N', 3);
  k.cover('cv-s', -10, 9, 2.4, 0.8, 1, 'S', 3);
  k.pump('pump-1', -22, 19.5, 'x', 'S');
  k.pump('pump-2', 17, 20, 'x', 'S');
  k.pump('pump-3', 21.5, 9, 'z', 'E');
  k.spawn('bench-n', -12, -10, 3).spawn('bench-n', 8, -11, 3).spawn('bench-s', -12, 11, 3).spawn('bench-s', 14, 11, 3);
  k.spawn('trench', -19, 0).spawn('trench', 14, 0).spawn('north', -10, -15.5).spawn('mezz', -18, -20, 9);
  k.spawn('mezz', -6, -20, 9).spawn('south', -9, 20).spawn('south', 10, 21);
  k.sign('主冷卻機房', '冷凝筒 01・滿載', [9, 14, -22.85], 0, 2.2, SIGN.main);
  k.sign('側噴口啟用中', undefined, [0, 11, 22.85], 180, 1.5, SIGN.warn);
  k.sign('機台北', undefined, [-24.6, 6, -10], 90, 0.8, SIGN.plain);
  k.sign('機台南', undefined, [-24.6, 6, 10], 90, 0.8, SIGN.plain);
  k.zone('mezz', '北側夾層', [-25, 9, -23], [0, 13, -17], { pos: [-14, 9, -20], yaw: 180 });
  k.zone('bench-s', '南機台', [-21, 3, 6], [18, 7, 14], { pos: [0, 3, 10], yaw: 0 });
  applyTheme(k, 'reactor');
  return k.build({ name: p.name, kind: 'largeCombat', tags: ['combat'], floorLevels: [0, 3, 9], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}
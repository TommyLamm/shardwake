// 穹頂花園（M5-04c）：小型戰鬥 ×3、大型戰鬥 ×3（多層、可跑牆、藤蔓、孢子霧與移動平台）。座標見 RoomFormat.ts（-Z 為北，地面 y = 0）。
// 移動平台與藤蔓都只是捷徑或通往補給的支線：每個門之間都有不靠機關的坡道路線（導航網格驗證）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { SIGN } from '@/world/rooms/RoomKit';
import { GardenKit } from '@/world/rooms/domeGarden/kit';
import { GARDEN_PARAMS } from '@/world/rooms/domeGarden/params';

/** 小型戰鬥「授粉中庭」：中央噴泉與四座溫室艙，東西兩側 3 m 的平台；三個門（南、北、西）。 */
export function domeCourt(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-court'];
  const k = new GardenKit('dome-court', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0);
  k.door('w', 'W', -6);
  k.shell();
  k.dome(15);
  k.pool('fountain', -3, -3, 3, 3);
  k.cyl('fountain-col', 'cityPlanter', 0, 0, 1.2, 0, 1.8, undefined, 16);
  for (const [i, x, z] of [
    [1, -6, -5.5],
    [2, 5.5, -5.5],
    [3, -6, 5.5],
    [4, 5.5, 5.5],
  ] as const) k.pod(`pod-${i}`, x, z, 2.8, 4.5, z < 0 ? 'S' : 'N');
  k.terrace('terrace-e', 9, -13, 15, 12, 3, { edges: ['W'] });
  k.ramp('ramp-e', 'cityTerrace', 6, -10.5, 4, 3, 6, 'E');
  k.railing('rail-e', 'z', -8, 5, 9.05, 3);
  k.link('drop-e', [9.5, 3, 10], [7.5, 0, 10], false);
  k.terrace('terrace-w', -15, 2, -9, 12, 3, { edges: ['E', 'N'] });
  k.ramp('ramp-w', 'cityTerrace', -6, 10, 4, 3, 6, 'W');
  k.link('drop-w', [-9.5, 3, 4], [-7.8, 0, 2.6], false);
  k.vine('w', [-11.5, 0, -11.5], [-12, 3, 5], 1.2);
  k.vine('e', [6.5, 0, 12.4], [12.5, 3, 5], 1);
  k.spores('n', -3.5, -9.5, 2.3);
  k.spores('s', 1.2, 9.2, 2.2);
  k.runPanel('n-w', 'N', -14, -5, 1, 7);
  k.runPanel('s-e', 'S', 5, 14, 3.5, 9);
  k.grapple('center', 0, 11, 0, k.H - 0.2);
  k.grapple('nw', -11, 9, -8, k.H - 0.2);
  k.cover('cv-e', 12, -4, 2, 1, 1.1, 'S', 3);
  k.cover('cv-w', -12, 8.6, 2, 1, 1.1, 'S', 3);
  k.bed('bed-e', 13.4, 6, 14.8, 10.5, 0.7, 'W', 3);
  k.tree('tree-se', 12.8, 14.1, { h: 6, r: 1.7, material: 'gardenBloom' });
  k.tree('tree-sw', -13.4, 14.2, { h: 6.5, r: 1.6 });
  k.fern(-14, -1, 0.9, 0.8).fern(14, -14.2, 0.8, 0.8).fern(8, 14.2, 0.7, 0.7);
  k.hang(0, -14.6, 9.5, 15, 13, 0.3, 14);
  k.spawn('north', -8, -13).spawn('north', 3, -13).spawn('east', 12, -8, 3).spawn('east', 12, 8.5, 3);
  k.spawn('west', -12, 6.6, 3).spawn('center', -9, -3).spawn('center', 7.6, 0).spawn('south', -9, 13.8);
  k.sign('授粉中庭', '蜂群作業中', [0, 9.6, -14.6], 0, 2, SIGN.cyan);
  k.sign('噴泉 A', undefined, [14.85, 8, 0], -90, 1.1, SIGN.white);
  k.zone('terrace-e', '東平台', [9, 3, -13], [15, 7, 12], { pos: [12, 3, 0], yaw: 90 });
  return k.build({ name: p.name, kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 3], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 小型戰鬥「育苗棚架」：三排高育苗架隔出的走道（擋視線），走道裡有孢子霧；西側 4.5 m 的步道，東牆的跑牆面板。 */
export function domeNursery(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-nursery'];
  const k = new GardenKit('dome-nursery', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('e', 'E', -8);
  k.shell();
  k.dome(15, 7);
  k.terrace('gantry', -13, -16, -8, 7, 4.5, { edges: ['E'] });
  for (let z = -14; z <= 6; z += 5) k.cyl(null, 'cityTrim', -8.4, z, 0.6, 0, 3.9, undefined, 12);
  k.ramp('gantry-ramp', 'cityTerrace', -10.5, 11.5, 5, 4.5, 9, 'N');
  k.railing('gantry-rail', 'z', -16, -3, -8.05, 4.5);
  k.link('gantry-drop', [-8.5, 4.5, 3], [-6.5, 0, 3], false);
  [-12, -4, 4].forEach((z, i) => {
    k.shelf(`shelf-${i}-a`, -1.5, z, 5, 1.3, 'S');
    k.shelf(`shelf-${i}-b`, 5.5, z, 4, 1.3, 'N');
    k.sign(`育苗列 ${'ABC'[i]}`, undefined, [-1.5, 3.5, z + 0.75], 0, 0.42, i === 1 ? SIGN.orange : SIGN.cyan);
  });
  k.spores('lane-n', 0.5, -8, 2.3);
  k.spores('lane-s', 4, 0, 2.3);
  k.vine('gantry', [4, 0, 9.5], [-10.5, 4.5, 2], 1.3);
  k.runPanel('e', 'E', -3, 15, 1, 8);
  k.grapple('north', -3, 10, -9, k.H - 0.2);
  k.grapple('south', 3, 10, 12, k.H - 0.2);
  k.bed('bed-1', 9, -15.5, 12.4, -14, 0.8, 'S');
  k.bed('bed-2', -3.5, 11, -1.8, 14, 0.8, 'W');
  // 靠牆放：擺在步道中央時兩側各剩 1.5 m，導航網格被切成兩段，北段的敵人下不來。
  k.cover('cv-1', -12, -8, 2, 1, 1.1, 'S', 4.5);
  k.tree('tree-se', 11.2, 15.4, { h: 5.5, r: 1.5, material: 'gardenLeafLight' });
  k.fern(-5.8, -15.8, 0.9, 0.8).fern(11.5, 9, 0.8, 0.8).fern(-6.5, 15.5, 0.9, 0.8);
  k.hang(0, -16.6, 9, 15, 11, 0.3, 12);
  k.spawn('north', -4, -14.8).spawn('north', 5, -14.8).spawn('west', -10.5, -12, 4.5).spawn('west', -10.5, 5.5, 4.5);
  k.spawn('east', 10, 5).spawn('east', 9.5, 12.5).spawn('center', -3.5, -7);
  k.sign('育苗棚架', '第 12 批・發芽率 99%', [0, 8.6, -16.6], 0, 2, SIGN.cyan);
  k.sign('↑ 觀察步道', undefined, [-12.85, 7.5, -4], 90, 0.9, SIGN.white);
  k.zone('gantry', '觀察步道', [-13, 4.5, -16], [-8, 8, 7], { pos: [-10.5, 4.5, -5], yaw: 0 });
  return k.build({ name: p.name, kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 4.5], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 小型戰鬥「林冠步道」：西門地面、東門高 6 m；高架步道下是蕨類低地，兩座藤蔓分別從西側與低地彈上步道。 */
export function domeCanopy(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-canopy'];
  const k = new GardenKit('dome-canopy', p.size, cfg);
  k.door('w', 'W', 4);
  k.door('e', 'E', -4, 6);
  k.shell();
  k.dome(16, 7);
  k.terrace('deck', 2, -9, 17, 1, 6, { thickness: 0.8, edges: ['S', 'W'] });
  k.ramp('ramp', 'cityPaving', -5, -4, 8, 6, 14, 'E');
  for (const x of [5, 10, 15]) for (const z of [-8, 0]) k.cyl(`col-${x}-${z}`, 'gardenBark', x, z, 1, 0, 5.2, undefined, 16);
  k.box('deck-beam-s', 'cityTrim', [2, 4.6, 0.6], [17, 5.2, 1]);
  k.railing('deck-rail-a', 'x', 5, 9, 0.95, 6);
  k.railing('deck-rail-b', 'x', 13, 17, 0.95, 6);
  k.link('deck-drop', [3.5, 6, 0.5], [3.5, 0, 3], false);
  k.vine('low', [11, 0, 7], [11, 6, -3], 1.3);
  k.vine('west', [-14.4, 0, -3.6], [5, 6, -5.5], 1.45);
  k.spores('low', 5.5, 5.6, 2.4);
  k.spores('west', -7, 6.5, 2.3);
  k.runPanel('s-w', 'S', -16, -2, 1, 8);
  k.runPanel('s-e', 'S', 2, 16, 1, 8);
  k.pod('pod-nw', -14.5, -10, 3, 5, 'S');
  k.grapple('west', -6, 12, 8, k.H - 0.2);
  k.grapple('under', 7.5, 4, -4);
  k.bed('bed-deck', 9, -8.4, 13, -7, 0.8, 'S', 6);
  k.bed('bed-low-1', 7.2, 10.4, 10.8, 11.8, 0.8, 'N');
  k.bed('bed-low-2', -5, 10.4, -1.4, 11.8, 0.8, 'N');
  k.cover('cv-2', 14, -11, 2.4, 1, 1.1, 'S');
  k.tree('tree-ne', 15, -11, { h: 13.5, r: 1.8, d: 0.6 });
  k.tree('tree-sw', -15.2, 11, { h: 5.5, r: 1.6, material: 'gardenBloom' });
  k.fern(15.6, 4, 0.9, 0.9).fern(15.6, 9.5, 0.9, 0.9).fern(2.8, -10.8, 1, 0.9).fern(-9, -11.6, 1, 0.8);
  k.hang(9.5, 1.05, 3.4, 5.2, 7, 0.1, 10);
  k.spawn('deck', 14.5, -2, 6).spawn('deck', 6, -2.5, 6).spawn('lower', 8.5, 8.6).spawn('lower', 14, 4).spawn('lower', -3, 6);
  k.spawn('west', -15.5, -5.8).spawn('west', -10, -11);
  k.sign('林冠步道', '離地 6 m・請扶好', [0, 12, -12.7], 0, 2.2, SIGN.cyan);
  k.sign('↓ 蕨類低地', undefined, [16.85, 9, 6], -90, 0.9, SIGN.white);
  k.zone('deck', '林冠步道', [2, 6, -9], [17, 10, 1], { pos: [8, 6, -4], yaw: 90 });
  return k.build({ name: p.name, kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 6], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 大型戰鬥「大樹穹頂」：中央的巨樹（樹冠在 18 m 以上）；西側 6 m 高台（接西門）、東側 4 m 平台、雙塔與 12 m 天橋；移動平台通往天橋與東南高台。 */
export function domeGrove(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-grove'];
  const k = new GardenKit('dome-grove', p.size, cfg);
  k.door('s', 'S', 0, 0, 'gate');
  k.door('n', 'N', 0, 0, 'gate');
  k.door('e', 'E', 10);
  k.door('w', 'W', -10, 6);
  k.shell();
  k.dome(20, 9);
  // 巨樹：樹幹（可抓鉤的結構環）、樹根花圃。
  k.tree('great', 0, 0, { d: 5, h: 22, r: 8, ch: 7 });
  k.cyl('great-ring', 'cityTrim', 0, 0, 5.8, 11, 11.8, undefined, 24);
  k.cyl(null, 'glowCyan', 0, 0, 5.86, 11.3, 11.4, { noCollide: true }, 24);
  k.coverAt(0, 0, 5, 5, 'S');
  k.coverAt(0, 0, 5, 5, 'N');
  k.bed('root-w', -6.4, -1.5, -4.4, 3, 0.8, 'W');
  k.bed('root-e', 4.4, -3, 6.4, 1.5, 0.8, 'E');
  k.terrace('terrace-w', -27, -22, -16, 16, 6, { solid: true, edges: ['E', 'S'] });
  k.ramp('ramp-w', 'cityTerrace', -10, 12.5, 6, 6, 12, 'W');
  k.link('drop-w', [-16.5, 6, -20], [-14, 0, -21], false);
  k.terrace('terrace-e', 16, -22, 27, -2, 4, { edges: ['W', 'S'] });
  k.ramp('ramp-e', 'cityTerrace', 21, 2, 5, 4, 8, 'N');
  k.link('drop-e', [16.5, 4, -20], [14, 0, -21], false);
  for (const z of [-18, -11, -4]) k.cyl(null, 'cityTrim', 16.6, z, 0.6, 0, 3.4, undefined, 12);
  k.tower('tower-w', -16, -18, -10, -12, 17);
  k.tower('tower-e', 10, -18, 16, -12, 17);
  k.bridge('sky', 'x', -10, 10, -15, 12, 3.2, false);
  k.railing('sky-rail-n', 'x', -10, 10, -16.55, 12);
  k.runMark('tower-w-e', [-9.98, 0, -12.5], [-9.98, 0, -17.5], 11);
  k.runMark('tower-e-w', [9.98, 0, -17.5], [9.98, 0, -12.5], 11);
  k.grapple('bridge', 0, 10, -15);
  k.grapple('sw', -20, 13, 14, k.H - 0.2);
  k.grapple('se', 14, 12, 17, k.H - 0.2);
  // 東南高台（8 m，補給）：移動平台從東平台載過去。
  k.terrace('loft-se', 20.5, 18.4, 27, 26, 8, { edges: ['N', 'W'], glow: 'glowOrange' });
  for (const z of [20, 25]) k.cyl(null, 'cityTrim', 21.2, z, 0.6, 0, 7.4, undefined, 12);
  k.loot('cache-loft', 'cache', [24, 8, 23]);
  k.mover('loft', [25.3, 4, -0.2], [25.3, 8, 16.6], 6, { dwell: 2 });
  // 西高台 → 天橋。
  k.mover('sky', [-14.2, 6, 3], [-7.5, 12, -11.7], 5.5, { dwell: 2, phase: 0.5 });
  k.vine('e', [8, 0, 13], [20, 4, -6], 1.5);
  k.vine('w', [-12, 0, -4], [-21, 6, -7], 1.25);
  k.vine('sky', [2, 0, -8], [2, 12, -15], 1.6);
  k.spores('ne', 10.5, -7, 3);
  k.spores('sw', -9, 6, 3);
  k.spores('s', 7, 19.5, 2.8);
  k.runPanel('s-w', 'S', -26, -6, 1, 9);
  k.runPanel('s-e', 'S', 6, 19, 1, 9);
  k.pool('pond', -17, 18.5, -9.5, 24);
  k.bed('bed-1', 11.5, 10, 15, 11.6, 0.8, 'S');
  k.bed('bed-2', -7.8, -12.8, -4.2, -11.2, 0.8, 'S');
  k.bed('bed-3', -1.6, 14.5, 2, 16.1, 0.8, 'N');
  k.cover('cv-1', -20, 13, 2.4, 1, 1.1, 'S', 6);
  k.cover('cv-2', 17, 14.5, 2.4, 1, 1.1, 'S');
  k.cover('cv-3', -22, -11, 1, 2.4, 1.1, 'E', 6);
  k.cover('cv-4', 22, -12, 1, 2.4, 1.1, 'W', 4);
  k.tree('tree-sw', -23.5, 23, { h: 8, r: 3 });
  k.tree('tree-nw', -23.5, -24.6, { h: 13, r: 2.2, material: 'gardenLeafLight' });
  k.tree('tree-ne', 23.5, -24.6, { h: 12, r: 2.2, material: 'gardenBloom' });
  k.tree('roof-w', -13, -15, { h: 3.4, r: 2.4, y: 17 });
  k.tree('roof-e', 13, -15, { h: 3.4, r: 2.4, y: 17, material: 'gardenLeafLight' });
  k.fern(-25, 14, 1.2, 1, 6).fern(-25.5, -20.5, 1.2, 1, 6).fern(25.5, -20.5, 1.2, 1, 4).fern(25.5, 5, 1.1, 0.9).fern(-8.5, 25.5, 1.1, 1);
  k.hang(0, -15, 9.4, 11.2, 9, 1.4, 14);
  k.spawn('north', -6, -24).spawn('north', 6, -24).spawn('west', -21, -18, 6).spawn('west', -21, 2, 6);
  k.spawn('east', 21, -16, 4).spawn('east', 24, -8, 4).spawn('south', -20, 20).spawn('south', 13, 24);
  k.spawn('center', -13.5, -0.5).spawn('center', 14, 2).spawn('center', 0, 10).spawn('north', 0, -21);
  k.sign('大樹穹頂', '樹齡 212 年・第一株', [0, 17, -26.6], 0, 3.2, SIGN.cyan);
  k.sign('塔 A', '授粉機庫', [-13, 7, -11.9], 0, 1.4, SIGN.white);
  k.sign('塔 B', '授粉機庫', [13, 7, -11.9], 0, 1.4, SIGN.white);
  k.sign('升降平台', undefined, [26.85, 11, 6], -90, 0.8, SIGN.orange);
  k.zone('terrace-w', '西高台', [-27, 6, -22], [-16, 10, 6], { pos: [-21, 6, -8], yaw: -90 });
  k.zone('terrace-e', '東平台', [16, 4, -22], [27, 8, -2], { pos: [21, 4, -8], yaw: 90 });
  k.zone('bridge', '樹冠天橋', [-10, 12, -17], [10, 15, -13], { pos: [0, 12, -15], yaw: 180 });
  return k.build({ name: p.name, kind: 'largeCombat', tags: ['combat'], floorLevels: [0, 4, 6, 8, 12, 17], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 大型戰鬥「蕨谷」：南北向長谷，谷底是溪流與蕨叢。兩側 6 m 陽台（西陽台接西門）、6 m 與 12 m 的橋，加上一座橫越谷地的移動平台。 */
export function domeValley(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-valley'];
  const k = new GardenKit('dome-valley', p.size, cfg);
  k.door('s', 'S', 0, 0, 'gate');
  k.door('n', 'N', 0, 0, 'gate');
  k.door('w', 'W', -12, 6);
  k.shell();
  k.dome(20, 9);
  k.terrace('balcony-w', -21, -30, -14, 30, 6, { edges: ['E'] });
  k.terrace('balcony-e', 14, -24, 21, 24, 6, { edges: ['W'] });
  k.ramp('ramp-w', 'cityTerrace', -11.5, 22, 5, 6, 12, 'N');
  k.ramp('ramp-e', 'cityTerrace', 11.5, -22, 5, 6, 12, 'S');
  k.terrace('landing-w', -14, 10, -9, 16, 6, { edges: ['E', 'S'] });
  k.terrace('landing-e', 9, -16, 14, -10, 6, { edges: ['W', 'N'] });
  k.railing('rail-w', 'z', -30, 4.6, -14.05, 6);
  k.railing('rail-e', 'z', 9, 24, 14.05, 6);
  for (const z of [-26, -16, -6, 4, 14, 24]) k.cyl(null, 'cityTrim', -14.5, z, 0.6, 0, 5.4, undefined, 12);
  for (const z of [-20, -10, 0, 10, 20]) k.cyl(null, 'cityTrim', 14.5, z, 0.6, 0, 5.4, undefined, 12);
  k.link('drop-w', [-14.5, 6, 9], [-12, 0, 9], false);
  k.link('drop-e', [14.5, 6, -8], [12, 0, -8], false);
  k.bridge('bridge-low', 'x', -14, 14, 1, 6, 3.2);
  k.terrace('ledge-w', -21, -8.6, -17, -2, 12, { thickness: 0.5, edges: ['E'] });
  k.terrace('ledge-e', 17, -11, 21, -1, 12, { thickness: 0.5, edges: ['W'] });
  k.bridge('bridge-high', 'x', -17, 17, -6, 12, 3.2);
  k.runMark('wall-w', [-21, 6.5, 6], [-21, 6.5, 28], 9);
  k.runMark('wall-e', [21, 6.5, 0], [21, 6.5, 22], 9);
  k.runMark('wall-w-low', [-21, 0, 12], [-21, 0, 28], 5.5);
  k.grapple('bridge-high', 0, 10, -6);
  k.grapple('north', -4, 18, -20, k.H - 0.2);
  k.grapple('south', -6, 15, 22, k.H - 0.2);
  k.mover('valley', [-12.2, 6, 7], [12.2, 6, 7], 8, { dwell: 2 });
  k.pool('brook-n', -2.6, -25, 2.6, -15);
  k.pool('brook-s', -2.6, 13, 2.6, 23);
  k.vine('w', [-5.5, 0, 25], [-11.5, 6, 13.5], 1.35);
  k.vine('e', [5.5, 0, -26], [11.5, 6, -13], 1.35);
  k.vine('ledge', [17.5, 6, 11], [19, 12, -4], 1.5, 1);
  k.spores('n', -5, -11, 3);
  k.spores('s', 6, 11.5, 2.8);
  k.spores('mid', -7.5, 1.5, 2.6);
  k.pod('pod-n', -9, -18, 3, 5, 'S');
  k.pod('pod-s', 9, 17, 3, 5, 'N');
  k.bed('bed-1', -1.8, -13.4, 1.8, -11.8, 0.8, 'S');
  k.bed('bed-2', -1.8, 9.6, 1.8, 11, 0.8, 'N');
  k.bed('bed-3', 6.2, 2, 7.8, 6, 0.8, 'W');
  k.cover('cv-n', 6.5, -8, 2.4, 1, 1.1, 'S');
  k.cover('cv-w', -17, -18, 2.4, 1, 1.1, 'S', 6);
  k.cover('cv-e', 17, 6, 2.4, 1, 1.1, 'N', 6);
  k.tree('tree-nw', -18.4, -29, { h: 14, r: 2.2 });
  k.tree('tree-se', 18.4, 28.6, { h: 9, r: 2.3, material: 'gardenBloom' });
  k.tree('tree-ne', 18.4, -28.6, { h: 9, r: 2.3, material: 'gardenLeafLight' });
  k.fern(-4, -27, 1.1, 1).fern(3.6, -19, 0.9, 1).fern(-3.6, 17, 0.9, 1).fern(4, 26, 1.1, 1).fern(-12, -4, 1.1, 1).fern(12, 8, 1, 1).fern(-19.5, 26, 1.2, 1, 6).fern(19.5, 21.5, 1.2, 1, 6);
  k.hang(0, -6, 9.2, 11.2, 16, 1.5, 16);
  k.hang(0, 1, 4, 5.2, 13, 1.5, 12);
  k.spawn('north', -8, -28).spawn('north', 8, -29).spawn('west', -17, -24, 6).spawn('west', -17, 3, 6);
  k.spawn('east', 17, -8, 6).spawn('east', 17, 18, 6).spawn('center', -9, -8).spawn('center', 9, 8);
  k.spawn('center', 0, 4.5).spawn('ledge', 19, -8, 12).spawn('south', 7, 28).spawn('north', 5, -16);
  k.sign('蕨谷', '第四溫室・潮濕林床', [0, 17, -30.6], 0, 3, SIGN.cyan);
  k.sign('溫度 24 °C', '相對濕度 86%', [-20.85, 16, 14], 90, 2, SIGN.white);
  k.sign('孢子濃度偏高', undefined, [20.85, 16, 6], -90, 1.4, SIGN.orange);
  k.zone('balcony-w', '西陽台', [-21, 6, -30], [-14, 10, 30], { pos: [-17.5, 6, -12], yaw: -90 });
  k.zone('bridge-high', '高天橋', [-17, 12, -8], [17, 15, -4], { pos: [0, 12, -6], yaw: -90 });
  return k.build({ name: p.name, kind: 'largeCombat', tags: ['combat'], floorLevels: [0, 6, 12], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 大型戰鬥「生態實驗場」：中央的灌溉渠道兩側是 3 m 試驗田，移動平台橫越渠道；北側 9 m 夾層（接北門）與長坡道，南側高台要搭平台上去。 */
export function domeBiolab(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-biolab'];
  const k = new GardenKit('dome-biolab', p.size, cfg);
  k.door('s', 'S', 0, 0, 'gate');
  k.door('e', 'E', 0, 0, 'gate');
  k.door('n', 'N', -12, 9);
  k.shell();
  k.dome(19);
  k.terrace('bench-n', -21, -14, 18, -6, 3, { solid: true, edges: ['S', 'N'] });
  k.terrace('bench-s', -21, 6, 18, 14, 3, { solid: true, edges: ['N', 'S'] });
  k.ramp('ramp-s', 'cityTerrace', -16, 17, 4, 3, 6, 'N');
  k.ramp('ramp-n', 'cityTerrace', 16, -17, 4, 3, 6, 'S');
  k.link('drop-n', [3, 3, -6.5], [3, 0, -4], false);
  k.link('drop-s', [14, 3, 6.5], [14, 0, 4], false);
  // 渠道中央的灌溉機組（可爬上去當高點）。
  k.box('manifold', 'cityTrim', [-10, 0, -1.6], [4, 3, 1.6]);
  k.deco('manifold-tank', 'cityWater', [-9.5, 0.5, -1.7], [3.5, 2.4, 1.7]);
  k.deco('manifold-band', 'glowCyan', [-10.02, 2.6, -1.66], [4.02, 2.72, 1.66]);
  k.coverAt(-3, 0, 14, 3.2, 'N');
  k.coverAt(-3, 0, 14, 3.2, 'S');
  k.terrace('mezz', -25, -23, 0, -17, 9, { edges: ['S', 'E'] });
  k.ramp('mezz-ramp', 'cityTerrace', 9, -20, 4, 9, 18, 'W');
  k.railing('mezz-rail-a', 'x', -25, -18, -17.05, 9);
  k.railing('mezz-rail-b', 'x', -12, -2, -17.05, 9);
  for (const x of [-20, -10, -2]) k.cyl(null, 'cityTrim', x, -17.5, 0.6, 0, 8.4, undefined, 12);
  for (const x of [-20, -8, 4, 16]) k.box(`roof-beam-${x}`, 'cityTrim', [x - 0.3, 15.5, -16], [x + 0.3, 16.2, 16]);
  k.grapple('mezz', -8, 13.5, -12, 15.5);
  k.grapple('center', 4, 12.5, 0, 15.5);
  k.grapple('south', 16, 12.5, 10, 15.5);
  k.runPanel('w', 'W', -16, 16, 3.5, 11);
  k.mover('trench', [9, 3, -4.35], [9, 3, 4.35], 3.4);
  // 南側高台（9 m，補給）。
  k.terrace('loft-s', -6, 18.6, 6, 23, 9, { thickness: 0.5, edges: ['N', 'W'], glow: 'glowOrange' });
  k.loot('cache-loft', 'cache', [2, 9, 21]);
  k.mover('loft', [-11.5, 3, 15.8], [-7.8, 9, 20.8], 4, { dwell: 2, phase: 0.25 });
  k.vine('mezz', [-15, 0, 0], [-15, 9, -20], 1.6);
  k.vine('bench-s', [9.5, 0, 19.5], [4, 3, 10], 1.1);
  k.spores('trench-w', -18, 3, 2.2);
  k.spores('trench-e', 14, -2.8, 2.2);
  k.spores('s', -9.5, 19.2, 2.4);
  k.pod('pod-n', -4, -10, 3, 4.6, 'S', 3);
  k.pod('pod-s', 11, 10.5, 3, 4.6, 'N', 3);
  k.bed('field-n', 5, -11.8, 11, -10.2, 0.7, 'N', 3);
  k.bed('field-s', -12, 9.6, -6, 11.2, 0.7, 'S', 3);
  k.bed('bed-1', -24, 18.6, -20.4, 20.2, 0.8, 'S');
  k.bed('bed-2', 15, 19.2, 18.6, 20.8, 0.8, 'S');
  k.bed('bed-3', 21, 7.2, 22.6, 10.8, 0.8, 'E');
  k.tree('tree-se', 22.6, 20.6, { h: 9, r: 2.2 });
  k.tree('tree-ne', 22.6, -20.8, { h: 13, r: 2.1, material: 'gardenBloom' });
  k.fern(-23.4, 0, 1.2, 1).fern(23.5, -9, 1.2, 1).fern(-19.5, -10, 1, 0.9, 3).fern(-19.5, 12, 1, 0.9, 3).fern(-23.5, -21.5, 1.2, 1, 9);
  k.hang(0, 22.7, 11.5, 17, 22, 0.2, 16);
  k.spawn('bench-n', -12, -10, 3).spawn('bench-n', 9, -8, 3).spawn('bench-s', -14, 12.5, 3).spawn('bench-s', 14.5, 12, 3);
  k.spawn('trench', -13, -3.5).spawn('trench', 16, 1.5).spawn('north', -10, -15.5).spawn('mezz', -20, -20, 9);
  k.spawn('mezz', -6, -20, 9).spawn('south', -14.5, 21.5).spawn('south', 11, 22);
  k.sign('生態實驗場', '灌溉機組 01・全速', [9, 14, -22.6], 0, 2.2, SIGN.cyan);
  k.sign('移動平台運轉中', undefined, [12, 9, 22.7], 180, 1.4, SIGN.orange);
  k.sign('試驗田 北', undefined, [-24.6, 6, -10], 90, 0.8, SIGN.white);
  k.sign('試驗田 南', undefined, [-24.6, 6, 10], 90, 0.8, SIGN.white);
  k.zone('mezz', '北側夾層', [-25, 9, -23], [0, 13, -17], { pos: [-12, 9, -20], yaw: 180 });
  k.zone('bench-s', '南試驗田', [-21, 3, 6], [18, 7, 14], { pos: [0, 3, 10], yaw: 0 });
  return k.build({ name: p.name, kind: 'largeCombat', tags: ['combat'], floorLevels: [0, 3, 9], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

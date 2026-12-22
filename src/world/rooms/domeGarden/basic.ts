// 穹頂花園（M5-04c）：入口、走廊 ×3、寶物房、Boss 前廳。座標見 RoomFormat.ts（-Z 為北，地面 y = 0）。
import type { RoomKitConfig, RoomModule } from '@/world/rooms/RoomFormat';
import { SIGN } from '@/world/rooms/RoomKit';
import { GardenKit } from '@/world/rooms/domeGarden/kit';
import { GARDEN_PARAMS } from '@/world/rooms/domeGarden/params';

/** 入口「迎賓溫室」：南側的抵達平台，北門（主線）、東門（支線）；一座單獨的彈射藤蔓（通往西側步道）與一小片孢子霧讓玩家先認識機關。 */
export function domeEntry(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-entry'];
  const k = new GardenKit('dome-entry', p.size, cfg);
  k.door('n', 'N', 0);
  k.door('e', 'E', -12);
  k.shell();
  k.dome(15);
  k.terrace('pad', -7, 8, 7, 17, 1.5, { solid: true, edges: ['N', 'W', 'E'], glow: 'glowOrange' });
  k.deco('pad-hazard', 'hazard', [-7, 1.5, 8], [7, 1.52, 8.6]);
  k.ramp('pad-ramp', 'cityTerrace', 0, 6, 6, 1.5, 4, 'S');
  // 西側的賞花步道（4.5 m）與坡道；藤蔓是捷徑。
  k.terrace('walk-w', -15, -5, -10, 8, 4.5, { edges: ['E', 'N'] });
  k.ramp('walk-ramp', 'cityTerrace', -12.5, 12.5, 5, 4.5, 9, 'N');
  k.railing('walk-rail', 'z', 2.5, 8, -10.05, 4.5);
  k.link('walk-drop', [-12.5, 4.5, -4.5], [-12.5, 0, -7.5], false);
  for (const z of [-4, 3]) k.cyl(null, 'cityTrim', -10.6, z, 0.5, 0, 3.9, undefined, 12);
  k.vine('demo', [-1, 0, -3], [-12.3, 4.5, -1], 1.15);
  // 東牆跑牆面板 → 高處的隱藏平台（7 m）。
  k.runPanel('e', 'E', -7, 10, 1, 7);
  k.terrace('ledge-e', 12, 8, 15, 12, 7, { thickness: 0.4, edges: ['W'], glow: 'glowOrange' });
  k.loot('secret-ledge', 'secret', [13.5, 7, 10], ['wallrun', 'grapple']);
  k.grapple('pad', 9, 10, 3, k.H - 0.2);
  k.spores('demo', 9.5, 1, 2.4);
  k.pool('basin', 3.5, -10, 9.5, -6);
  k.bed('bed-1', -8.5, -11.5, -4.5, -9.5, 0.8, 'S');
  k.bed('bed-2', -9, 3, -7.5, 6.5, 0.8, 'E');
  k.tree('tree-nw', -12.8, -16.5, { h: 7, r: 2.1 });
  k.tree('tree-sw', -9.6, 16.4, { h: 7.2, r: 1.5, material: 'gardenBloom' });
  k.tree('tree-se', 12.2, 15.8, { h: 5, r: 1.9, material: 'gardenLeafLight' });
  k.fern(13.5, -17, 1.2, 0.9).fern(-13.5, -10, 1, 0.8).fern(11, 14, 1.1, 0.8);
  k.hang(0, 18.4, 11, 17, 12, 0.3, 12);
  k.loot('cache-walk', 'cache', [-12.5, 4.5, 4]);
  k.sign('穹頂花園', '第一溫室・迎賓廳', [0, 12, -18.85], 0, 3, SIGN.cyan);
  k.sign('支線 →', '東側苗圃', [14.85, 7.5, -12], -90, 1.1, SIGN.orange);
  k.sign('彈射藤蔓', '踩上去，落在光圈', [-3.4, 2.4, -4], 45, 0.45, SIGN.magenta);
  k.sign('孢子區', '久待會受傷', [14.7, 3.4, 1], -90, 0.7, SIGN.orange);
  k.zone('pad', '抵達平台', [-7, 1.5, 8], [7, 6, 17], { pos: [0, 1.5, 13], yaw: 0 });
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

/** 走廊「藤蔓拱廊」：南北向窄廊。西側 3 m 的植栽台，兩座藤蔓接力：地面 → 植栽台 → 東側 9 m 的窗台。 */
export function domeArcade(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-arcade'];
  const k = new GardenKit('dome-arcade', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0);
  k.shell();
  k.dome(16, 7);
  k.terrace('bench', -7, -14, -4, 14, 3, { solid: true, edges: ['E'] });
  k.ramp('bench-ramp', 'cityTerrace', -5.5, 17, 3, 3, 6, 'N');
  k.link('bench-drop', [-5.5, 3, -13.5], [-5.5, 0, -17], false);
  k.runPanel('e', 'E', -18, 18, 1, 8);
  // 橫越走廊的花架樑（可站、可抓鉤）與東側窗台。
  k.rail('beam-a', 'x', -7, 7, -8, 9, { pylons: false });
  k.rail('beam-b', 'x', -7, 7, 7, 9, { pylons: false });
  k.terrace('sill-e', 3.5, -7.2, 7, 6.2, 9, { thickness: 0.5, edges: ['W'] });
  k.grapple('mid', 0, 14, 0, k.H - 0.2);
  k.grapple('north', 3, 12, -14, k.H - 0.2);
  k.vine('low', [2, 0, 10], [-5.5, 3, 5], 1);
  k.vine('high', [-5.5, 3, -4], [5.2, 9, -2], 1.3, 1);
  k.spores('lane', 2.8, -7, 2.2);
  k.bed('bed-1', 4, 12, 6.5, 15, 0.8, 'S');
  k.bed('bed-2', -2, -12, 1.5, -10.4, 0.8, 'N');
  k.cover('cv-1', -5.5, 0, 2, 1, 1.1, 'S', 3);
  k.cover('cv-2', 5, -15, 2.4, 1, 1.1, 'S');
  k.cover('cv-3', -1.5, 3, 2.4, 1, 1.1, 'N');
  k.hang(0, -8, 6.6, 8, 3, 0.4, 7);
  k.hang(0, 7, 6.6, 8, 3, 0.4, 7);
  k.fern(-6, -18.5, 1, 0.8).fern(6, 18.8, 0.9, 0.8).fern(6.2, -11, 0.7, 0.7);
  k.loot('cache-sill', 'cache', [5.5, 9, 4]);
  k.spawn('north', 1, -16).spawn('north', 5, -11.5).spawn('west', -5.5, -10, 3).spawn('south', 3, 6);
  k.sign('藤蔓拱廊', '第二溫室', [-6.85, 7, 11], 90, 1.4, SIGN.cyan);
  k.sign('窗台 ↗', undefined, [-6.85, 5.4, -4], 90, 0.6, SIGN.magenta);
  k.sign('灌溉中', undefined, [0, 15, -20.85], 0, 1.2, SIGN.white);
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 3, 9], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 走廊「苗圃轉角」：L 形，南門轉東門。東南角是整座溫室塔（可跑牆），西北角 4 m 的苗圃平台；移動平台從苗圃載到東北角 7 m 的補給台。 */
export function domeBend(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-bend'];
  const k = new GardenKit('dome-bend', p.size, cfg);
  k.door('s', 'S', -6);
  k.door('e', 'E', -6);
  k.shell();
  k.dome(17, 7);
  k.tower('house', -1, -1, 13, 13, 12);
  k.runMark('house-w', [-1.02, 0, 12], [-1.02, 0, -1], 10);
  k.runMark('house-n', [-1, 0, -1.02], [13, 0, -1.02], 10);
  k.tree('roof-tree', 7, 7, { d: 1, h: 4.5, r: 3, ch: 3, y: 12 });
  k.terrace('deck', -13, -13, -5, -5, 4, { edges: ['E', 'S'] });
  k.ramp('deck-ramp', 'cityTerrace', -11.5, -1, 3, 4, 8, 'N');
  k.cyl(null, 'cityTrim', -5.5, -5.5, 0.6, 0, 3.4, undefined, 12);
  k.link('deck-drop', [-6, 4, -7], [-3.5, 0, -7], false);
  k.terrace('ledge-ne', 8.6, -13, 13, -9.8, 7, { thickness: 0.4, edges: ['W', 'S'], glow: 'glowOrange' });
  k.loot('cache-ledge', 'cache', [11.5, 7, -11.5]);
  k.mover('shuttle', [-3.3, 4, -11.4], [6.9, 7, -11.4], 4);
  k.vine('deck', [-4, 0, 4], [-8.5, 4, -8], 1.1);
  k.spores('corner', 3, -5.5, 2.3);
  k.grapple('corner', 2, 11, -6, k.H - 0.2);
  k.bed('bed-1', -10.5, 5, -7, 6.6, 0.8, 'S');
  k.cover('cv-1', 8.5, -6, 1, 2.2, 1.1, 'E');
  k.cover('cv-2', -8, -10.5, 1, 2.2, 1.1, 'S', 4);
  k.bed('bed-2', -3.2, -8, -1.6, -4.6, 0.8, 'E');
  k.fern(-12, 11.8, 1, 0.9).fern(-2, 11.5, 0.8, 0.8).fern(-12, -3, 0.8, 0.8, 0);
  k.hang(-9, -12.7, 9, 14, 3.5, 0.2, 8);
  k.spawn('north', 5, -8.5).spawn('north', 10.5, -4.5).spawn('west', -8, 8.5).spawn('west', -11, 9).spawn('deck', -9, -7.5, 4);
  k.sign('溫室塔 03', '幼苗培育中', [-1.1, 6, 8], -90, 1.4, SIGN.cyan);
  k.sign('→ 授粉中庭', undefined, [6, 7, -1.1], 180, 1.2, SIGN.white);
  k.zone('deck', '苗圃平台', [-13, 4, -13], [-5, 8, -5], { pos: [-9, 4, -7], yaw: 0 });
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 4, 7], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 走廊「階梯水瀑」：南門地面、北門高 6 m。兩側各一條坡道，中央是水瀑與水池；正中的藤蔓越過水瀑直接上到北側平台。 */
export function domeCascade(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-cascade'];
  const k = new GardenKit('dome-cascade', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0, 6);
  k.shell();
  k.dome(20, 7);
  k.terrace('upper', -9, -21, 9, -8, 6, { solid: true, edges: ['S'] });
  k.ramp('ramp-w', 'cityTerrace', -6, 0, 5, 6, 16, 'N');
  k.ramp('ramp-e', 'cityTerrace', 6, 0, 5, 6, 16, 'N');
  // 水瀑：貼在平台正面的水幕與下方水池。
  k.deco('fall', 'cityWater', [-2.6, 0.3, -7.98], [2.6, 6.02, -7.82]);
  k.deco('fall-lip', 'cityWater', [-2.6, 6, -12], [2.6, 6.04, -7.82]);
  k.pool('pool', -3.2, -7.8, 3.2, -1.5);
  k.link('upper-drop', [-3, 6, -8.8], [0, 0, 0.5], false);
  k.vine('fall', [0, 0, 7], [0, 6, -14.5], 1.5);
  k.runPanel('w', 'W', -8, 10, 1, 9);
  k.runPanel('e', 'E', -8, 10, 1, 9);
  k.rail('truss-w', 'z', -21, 21, -6, 13, { pylons: false });
  k.rail('truss-e', 'z', -21, 21, 6, 18, { pylons: false });
  k.grapple('mid', 2.6, 15, 1, k.H - 0.2);
  k.grapple('south', -2.6, 11, 14, k.H - 0.2);
  k.spores('upper', 5.4, -13, 2.2, 6);
  k.cover('cv-1', -7, -13, 2, 1, 1.1, 'N', 6);
  k.cover('cv-2', -4.4, -10.5, 2, 1, 1.1, 'N', 6);
  k.bed('bed-w', -8, 13, -4.5, 14.6, 0.8, 'N');
  k.bed('bed-e', 4.5, 13, 8, 14.6, 0.8, 'N');
  k.tree('tree-se', 7, 19.4, { h: 5, r: 1.6, material: 'gardenBloom' });
  k.fern(-7.6, 19.6, 1, 0.9).fern(-3.8, -1.2, 0.5, 0.6).fern(3.6, -1, 0.5, 0.6);
  k.hang(-6, 0, 10, 12, 0.6, 16, 14);
  k.spawn('upper', -5, -15.5, 6).spawn('upper', 7.5, -18.5, 6).spawn('lower', -7, 11).spawn('lower', 7, 11);
  k.sign('階梯水瀑', '循環灌溉・第三溫室', [0, 15, -20.85], 0, 2.2, SIGN.cyan);
  k.sign('↑ 上層花園', undefined, [-8.7, 10.5, 4], 90, 0.9, SIGN.white);
  k.zone('upper', '水瀑平台', [-9, 6, -21], [9, 10, -8], { pos: [0, 6, -18], yaw: 180 });
  return k.build({ name: p.name, kind: 'corridor', tags: ['corridor'], floorLevels: [0, 6, 13], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** 寶物房「種子庫」：死路。育苗架隔出的展示室；兩個隱藏點：北牆 8 m 高台、西南角的儲藏塔頂。沒有機關。 */
export function domeSeedvault(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-seedvault'];
  const k = new GardenKit('dome-seedvault', p.size, cfg);
  k.door('s', 'S', 0);
  k.shell({ walls: { N: 'cityRunWall' } });
  k.dome(14, 6);
  for (const z of [-9, -3, 3, 9]) k.box(`roof-beam-${z}`, 'cityTrim', [-11, 10, z - 0.25], [11, 10.6, z + 0.25]);
  k.shelf('shelf-e1', 8, -4, 1.2, 6, 'W');
  k.shelf('shelf-e2', 8, 5, 1.2, 5, 'W');
  k.shelf('shelf-w1', -5.5, -3, 1.2, 5, 'E');
  k.terrace('pedestal', -1.5, -8.5, 1.5, -5.5, 0.6, { solid: true, edges: ['N', 'S', 'E', 'W'] });
  k.loot('chest-main', 'chest', [0, 0.6, -7]);
  k.loot('chest-nw', 'chest', [-8.5, 0, -10.5]);
  k.loot('cache-door', 'cache', [8, 0, 10.5]);
  k.terrace('ledge-n', -6, -13, 6, -10.5, 8, { thickness: 0.4, edges: ['S'], glow: 'glowOrange' });
  k.grapple('ledge', 0, 8.8, -6.5, 10);
  k.runPanel('e', 'E', -10, 8, 1, 8);
  k.loot('secret-ledge', 'secret', [3.5, 8, -11.8], ['grapple', 'wallrun']);
  k.tower('store', -11, 6, -6, 13, 6, 0, 'cityRunWall');
  k.runMark('store-e', [-5.98, 0, 6.5], [-5.98, 0, 12.5], 5);
  k.loot('secret-store', 'secret', [-8.5, 6, 9.5], ['wallrun', 'grapple']);
  k.pod('pod-1', 1.5, 2, 2.6, 3.6, 'S');
  k.tree('tree-ne', 9.4, -11.4, { h: 5, r: 1.4, material: 'gardenBloom' });
  k.fern(-9.5, 3.5, 1, 0.8).fern(4.5, 11.5, 1, 0.8);
  k.hang(0, -3, 7.2, 9.8, 5, 0.3, 8);
  k.spawn('north', -5, -8).spawn('north', 5, -8).spawn('center', -2, -2).spawn('center', 5, 1);
  k.sign('種子庫', '收藏 41 萬種・恆溫', [10.7, 9.2, -2], -90, 1.2, SIGN.cyan);
  k.sign('限制區域', '取出種子須經核准', [10.85, 4, 11], -90, 0.7, SIGN.orange);
  k.zone('ledge', '北牆高台', [-6, 8, -13], [6, 11, -10.5], { pos: [0, 8, -11.5], yaw: 180 });
  return k.build({ name: p.name, kind: 'loot', tags: ['loot'], floorLevels: [0, 0.6, 6, 8], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

/** Boss 前廳「根廳」：北側 3 m 平台上的大門通往萌芽主機的競技場，兩側是四棵老樹。補給、檢查點；沒有遭遇戰也沒有機關（Boss 前的喘息）。 */
export function domeAntechamber(cfg?: RoomKitConfig): RoomModule {
  const p = GARDEN_PARAMS['dome-antechamber'];
  const k = new GardenKit('dome-antechamber', p.size, cfg);
  k.door('s', 'S', 0);
  k.door('boss', 'N', 0, 3, 'gate');
  k.shell();
  k.dome(19, 8);
  k.terrace('dais', -14, -19, 14, -8, 3, { solid: true, edges: ['S'], glow: 'glowOrange' });
  k.ramp('dais-ramp', 'cityPaving', 0, -5, 12, 3, 6, 'N');
  k.deco('gate-hazard', 'hazard', [-6, 3, -15], [6, 3.02, -13.6]);
  for (const x of [-11.5, 11.5]) for (const z of [0, 9]) k.tree(`tree-${x}-${z}`, x, z, { d: 2, h: 13, r: 3.6, ch: 5, material: z === 0 ? 'gardenLeaf' : 'gardenLeafLight' });
  k.runPanel('w', 'W', -16, 13, 1, 9);
  k.runPanel('e', 'E', -16, 13, 1, 9);
  k.pool('pool', -4, 2, 4, 8);
  k.grapple('center', 0, 12, 5, k.H - 0.2);
  k.grapple('dais', -12, 10, -12, k.H - 0.2);
  k.cover('cv-1', -6.5, 13, 2.4, 1, 1.1, 'S');
  k.cover('cv-2', 6.5, 13, 2.4, 1, 1.1, 'S');
  k.box('supply-w', 'cityTrim', [-17, 0, 14], [-15, 1.2, 18]);
  k.box('supply-e', 'cityTrim', [15, 0, 14], [17, 1.2, 18]);
  k.deco(null, 'glowCyan', [-15.02, 1.0, 14], [-14.98, 1.1, 18]);
  k.deco(null, 'glowCyan', [14.98, 1.0, 14], [15.02, 1.1, 18]);
  k.loot('cache-w', 'cache', [-13.5, 0, 16]);
  k.loot('cache-e', 'cache', [13.5, 0, 16]);
  k.fern(-15, -5, 1.4, 1).fern(15, -5, 1.4, 1).fern(-12.5, -17.6, 1.1, 0.9, 3).fern(12.5, -17.6, 1.1, 0.9, 3);
  k.hang(0, -18.6, 14, 20, 13, 0.3, 16);
  k.sign('前方：萌芽主機', '生長程序失控・高威脅', [0, 15.5, -18.4], 0, 2.6, SIGN.orange);
  k.sign('補給站', undefined, [-16.6, 3, 16], 90, 0.9, SIGN.cyan);
  k.sign('補給站', undefined, [16.6, 3, 16], -90, 0.9, SIGN.cyan);
  k.zone('dais', '閘門平台', [-14, 3, -19], [14, 8, -8], { pos: [0, 3, -10], yaw: 0 });
  return k.build({ name: p.name, kind: 'antechamber', tags: ['boss'], floorLevels: [0, 3], encounterBudget: p.encounterBudget, flyHeight: p.flyHeight });
}

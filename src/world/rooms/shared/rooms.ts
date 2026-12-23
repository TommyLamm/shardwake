// 共用房型（M6-04）：15 個幾何骨架 × 4 個生態區。骨架決定動線、高低差、連接點與標記，主題（themes.ts）決定外觀與機關。
// 座標見 RoomFormat.ts（-Z 為北，地面 y = 0；可用範圍 = 邊界往內 1 m 牆厚）。坡道坡度都在 27° 以下。
import type { RoomKind, RoomKitConfig, RoomModule, RoomTag } from '@/world/rooms/RoomFormat';
import { SIGN, type RoomKit } from '@/world/rooms/RoomKit';
import { hullMesh } from '@/world/rooms/props';
import { SHARED_PREFIX, SHARED_ROOM_KEYS, SHARED_ROOM_SPECS, type SharedRoomKey } from '@/world/rooms/shared/params';
import { SHARED_THEMES, type SharedTheme } from '@/world/rooms/shared/themes';

interface Extra {
  floorLevels: number[];
  spawn?: { pos: [number, number, number]; yaw: number };
}
type Skeleton = (k: RoomKit, th: SharedTheme, name: readonly [string, string]) => Extra;

const TAG: Record<RoomKind, RoomTag> = { entry: 'entry', corridor: 'corridor', smallCombat: 'combat', largeCombat: 'combat', shaft: 'vertical', loot: 'loot', antechamber: 'boss' };

/** 方柱：可跑牆的柱身、石座與柱頭。 */
function pillar(k: RoomKit, id: string, x: number, z: number, w: number, h: number): void {
  k.box(id, 'cityRunWall', [x - w / 2, 0, z - w / 2], [x + w / 2, h, z + w / 2]);
  k.deco(null, 'trimStone', [x - w / 2 - 0.12, 0, z - w / 2 - 0.12], [x + w / 2 + 0.12, 0.6, z + w / 2 + 0.12]);
  k.box(`${id}-cap`, 'cityTrim', [x - w / 2 - 0.2, h, z - w / 2 - 0.2], [x + w / 2 + 0.2, h + 0.7, z + w / 2 + 0.2]);
  k.deco(null, 'trimBrass', [x - w / 2 - 0.04, h - 0.5, z - w / 2 - 0.04], [x + w / 2 + 0.04, h - 0.3, z + w / 2 + 0.04]);
}

/** 樓板下的圓柱。 */
function columns(k: RoomKit, pts: readonly (readonly [number, number])[], top: number, d = 0.7): void {
  for (const [x, z] of pts) {
    k.cyl(null, 'cityTrim', x, z, d, 0, top - 0.6, undefined, 16);
    k.cyl(null, 'trimStone', x, z, d + 0.3, 0, 0.4, { noCollide: true }, 16);
  }
}

/** 停泊的運輸艇（長 13 m、寬 4.6 m，頂面 3.4 m 可以站）。車頭朝 +X。 */
function lander(k: RoomKit, id: string, x: number, z: number): void {
  k.box(`${id}-body`, 'cityTrim', [x - 6, 0.7, z - 2.2], [x + 6, 3.4, z + 2.2], { noRender: true });
  const at: [number, number, number] = [x, 0, z];
  k.prop('cityTrain', hullMesh([[-6.6, 1.3, 1.5, 2.6], [-5.8, 2.1, 0.95, 3.2], [-1, 2.3, 0.8, 3.4], [3.2, 2.2, 0.8, 3.3], [5.6, 1.6, 1.0, 2.7], [6.8, 0.7, 1.5, 2.1]], 0.45), 'lander', at);
  k.prop('trimDark', hullMesh([[2.6, 1.5, 2.7, 3.45], [4.4, 1.35, 2.5, 3.2], [5.7, 0.9, 2.2, 2.75]], 0.2), 'lander', at);
  k.prop('cityAccent', hullMesh([[-5.4, 2.34, 1.9, 2.2], [-1, 2.36, 1.9, 2.2], [2.8, 2.3, 1.9, 2.2]], 0.05), 'lander', at);
  for (const s of [-1, 1]) {
    k.prop('trimDark', hullMesh([[-6.9, 0.55, 1.5, 2.6], [-3.6, 0.7, 1.3, 2.9], [-2.6, 0.45, 1.6, 2.5]], 0.25), 'lander', [x, 0, z + s * 2.75]);
    k.prop('glowOrange', hullMesh([[-6.96, 0.36, 1.75, 2.35], [-6.88, 0.38, 1.73, 2.37]], 0.15), 'lander', [x, 0, z + s * 2.75]);
    for (const dx of [-3.8, 3.6]) k.box(null, 'trimDark', [x + dx - 0.16, 0, z + s * 1.6 - 0.16], [x + dx + 0.16, 1, z + s * 1.6 + 0.16]);
  }
  k.coverAt(x, z, 12, 4.4, 'S');
  k.coverAt(x, z, 12, 4.4, 'N');
}

const SKELETONS: Record<SharedRoomKey, Skeleton> = {
  /** 入口「機庫」：從南側 3 m 的登機台出發，中央停著運輸艇；三個出口（北、東、西）。 */
  hangar(k, th, [name, sub]) {
    k.door('n', 'N', -10);
    k.door('e', 'E', -8);
    k.door('w', 'W', -8);
    k.shell({ wall: 'cityHall' });
    k.terrace('balcony', -19, 9, 19, 17, 3, { solid: true, edges: ['N'] });
    k.ramp('balcony-ramp-w', 'cityTerrace', -14, 6, 5, 3, 6, 'S');
    k.ramp('balcony-ramp-e', 'cityTerrace', 14, 6, 5, 3, 6, 'S');
    k.railing('balcony-rail-a', 'x', -11, -4, 9.05, 3);
    k.railing('balcony-rail-b', 'x', 4, 11, 9.05, 3);
    k.link('balcony-drop', [0, 3, 9.5], [0, 0, 7], false);
    lander(k, 'ship', 3, -3);
    // 屋架與吊車軌。
    for (const z of [-12, -4, 4, 12]) k.box(`truss-${z}`, 'cityTrim', [-19, 16, z - 0.25], [19, 16.8, z + 0.25]);
    k.rail('crane', 'x', -19, 19, -3, 13, { pylons: false });
    k.runPanel('n', 'N', 0, 17, 1, 7);
    k.terrace('ledge', 9, -17, 16, -14, 9, { thickness: 0.4, edges: ['S'] });
    k.loot('secret-ledge', 'secret', [12.5, 9, -15.5], ['wallrun', 'grapple']);
    k.grapple('ledge', 9, 11, -9, 15.9);
    k.grapple('west', -11, 10, 2, 15.9);
    th.low(k, 'lo-1', -8, -10, 'x', 'S');
    th.low(k, 'lo-2', 11, 3, 'z', 'E');
    th.high(k, 'hi-1', -13, -1, 1.6, 3.4, 'E');
    k.cover('crate-1', -8, 14, 2, 1.4, 1.2, 'N', 3);
    k.cover('crate-2', 8, 15, 1.4, 1.4, 1.4, 'N', 3);
    k.loot('cache-balcony', 'cache', [15, 3, 14]);
    k.sign(name, sub, [3, 12, -16.8], 0, 2.6, SIGN.main);
    k.zone('balcony', '登機台', [-19, 3, 9], [19, 8, 17], { pos: [0, 3, 13], yaw: 0 });
    return { floorLevels: [0, 3, 9], spawn: { pos: [0, 3, 13], yaw: 0 } };
  },

  /** 入口「觀景台」：從 6 m 高的平台俯瞰整間房；坡道下到地面，或走天橋到北側的浮台。出口在地面（北、西）與平台上（東）。 */
  overlook(k, th, [name, sub]) {
    k.door('n', 'N', 0);
    k.door('w', 'W', -6);
    k.door('e', 'E', 10, 6);
    k.shell();
    k.terrace('deck', -17, 5, 17, 15, 6, { edges: ['N'] });
    columns(k, [[-13, 7], [-5, 7], [5, 7], [13, 13], [-13, 13]], 6);
    k.ramp('deck-ramp', 'cityTerrace', 14, -1, 5, 6, 12, 'S');
    k.railing('deck-rail', 'x', -4, 11, 5.05, 6);
    k.bridge('span', 'z', -7, 5, -8, 6, 3.2);
    k.terrace('perch', -12, -13, -4, -7, 6, { edges: ['E', 'W', 'S'] });
    columns(k, [[-11, -12], [-5, -12], [-5, -8], [-11, -8]], 6, 0.6);
    k.link('perch-drop', [-4.5, 6, -10], [-2, 0, -10], false);
    k.link('deck-drop', [1, 6, 5.5], [1, 0, 2.5], false);
    k.runPanel('n', 'N', 5, 15, 1, 8);
    k.terrace('ledge', 9, -15, 15, -12, 10, { thickness: 0.4, edges: ['S'] });
    k.loot('secret-ledge', 'secret', [12, 10, -13.5], ['wallrun', 'grapple']);
    k.loot('cache-perch', 'cache', [-8, 6, -11]);
    k.grapple('mid', 5, 13, -5, k.H - 0.2);
    k.grapple('deck', -10, 14, 3, k.H - 0.2);
    th.landmark(k, 'mark', 3, -4, 3, 7);
    th.low(k, 'lo-1', -9, 1, 'x', 'N');
    th.low(k, 'lo-2', 8, -9, 'x', 'S');
    k.sign(name, sub, [0, 13, -14.8], 0, 2.4, SIGN.main);
    k.zone('deck', '觀景平台', [-17, 6, 5], [17, 11, 15], { pos: [0, 6, 11], yaw: 0 });
    return { floorLevels: [0, 6, 10], spawn: { pos: [0, 6, 11], yaw: 0 } };
  },

  /** 走廊「長廊」：兩排可跑牆的方柱與橫拱；南門地面、北門高 3 m；西側 6 m 的夾層只能抓鉤或跑牆上去。 */
  colonnade(k, th, [name, sub]) {
    k.door('s', 'S', -4);
    k.door('n', 'N', 4, 3);
    k.shell({ wall: 'cityHall' });
    k.terrace('dais', -9, -21, 9, -12, 3, { solid: true, edges: ['S'] });
    k.ramp('dais-ramp', 'cityPaving', 3, -9, 7, 3, 6, 'N');
    k.link('dais-drop', [-5, 3, -12.5], [-5, 0, -9.5], false);
    for (const z of [15, 8, 1, -5]) {
      for (const x of [-5, 5]) if (!(x === 5 && z === -5)) pillar(k, `pil-${x}-${z}`, x, z, 1.4, 11);
      k.box(`arch-${z}`, 'cityTrim', [-9, 11.7, z - 0.5], [9, 12.6, z + 0.5]);
    }
    k.terrace('mezz', -9, -9, -7, 12, 6, { thickness: 0.5, edges: ['E'] });
    k.loot('cache-mezz', 'cache', [-8, 6, 9]);
    k.runPanel('e', 'E', -10, 18, 1, 8);
    k.grapple('mid', 0, 10, 4.5, 11.8);
    k.grapple('north', 0, 13, -10, k.H - 0.2);
    th.hazard(k, 'patch', -2, 3, 3, 7);
    th.low(k, 'lo-1', 0, 11.5, 'x', 'S');
    th.low(k, 'lo-2', -1, -2, 'x', 'N');
    k.cover('cv-1', -5, -16, 2.4, 1, 1.1, 'N', 3);
    k.spawn('north', -5, -18, 3).spawn('north', 3, -15, 3).spawn('south', 7.5, 4).spawn('south', -1, -4.5);
    k.sign(name, sub, [-4, 9, -20.8], 0, 1.8, SIGN.main);
    k.zone('dais', '北側平台', [-9, 3, -21], [9, 7, -12], { pos: [4, 3, -15], yaw: 0 });
    return { floorLevels: [0, 3, 6] };
  },

  /** 走廊「路口」：南北走地面、東西走 6 m 的上層，兩條坡道相連；四個出口。 */
  cross(k, th, [name, sub]) {
    k.door('s', 'S', 0);
    k.door('n', 'N', 0);
    k.door('e', 'E', 0, 6);
    k.door('w', 'W', 0, 6);
    k.shell();
    k.terrace('deck', -15, -4, 15, 4, 6, { edges: ['N', 'S'] });
    k.terrace('land-e', 9, -8, 15, -4, 6, { edges: ['N', 'W'] });
    k.terrace('land-w', -15, 4, -9, 8, 6, { edges: ['S', 'E'] });
    k.ramp('ramp-e', 'cityTerrace', 3, -6, 4, 6, 12, 'E');
    k.ramp('ramp-w', 'cityTerrace', -3, 6, 4, 6, 12, 'W');
    columns(k, [[-12, -3], [-6, -3], [6, 3], [12, 3], [12, -7], [-12, 7]], 6);
    k.railing('rail-n', 'x', -15, 9, -3.95, 6);
    k.railing('rail-s', 'x', -9, 15, 3.95, 6);
    k.runPanel('n', 'N', -14, -5, 1, 8);
    k.runPanel('s', 'S', 5, 14, 1, 8);
    k.grapple('ne', 9, 13, -11, k.H - 0.2);
    k.grapple('sw', -9, 13, 11, k.H - 0.2);
    th.low(k, 'lo-1', -9, -10, 'x', 'N');
    th.low(k, 'lo-2', 9, 10, 'x', 'S');
    k.cover('cv-1', 4, 0, 1, 2.4, 1.1, 'E', 6);
    k.cover('cv-2', -4, 1, 1, 2.4, 1.1, 'W', 6);
    k.spawn('deck', -8, 0, 6).spawn('deck', 8, 0, 6).spawn('north', -11, -12.5).spawn('south', 11, 12.5).spawn('north', 6, -11);
    k.sign(name, sub, [0, 13, -14.8], 0, 1.8, SIGN.main);
    k.zone('deck', '上層', [-15, 6, -4], [15, 10, 4], { pos: [0, 6, 0], yaw: 90 });
    return { floorLevels: [0, 6] };
  },

  /** 走廊「長階」：南門高 9 m、北門地面；兩段折返的坡道，側邊可以直接跳下。 */
  descent(k, th, [name, sub]) {
    k.door('s', 'S', 0, 9);
    k.door('n', 'N', 0);
    k.shell();
    k.terrace('top', -9, 13, 9, 25, 9, { solid: true, edges: ['N'] });
    k.ramp('ramp-1', 'cityPaving', -4.5, 8.5, 9, 4.5, 9, 'S', 4.5);
    k.terrace('mid', -9, -5, 9, 4, 4.5, { solid: true, edges: ['N'] });
    k.terrace('mid-e', 0, 4, 9, 13, 4.5, { solid: true });
    k.ramp('ramp-2', 'cityPaving', 4.5, -9.5, 9, 4.5, 9, 'S', 0);
    k.link('top-drop', [5, 9, 13.5], [5, 4.5, 10.5], false);
    k.link('mid-drop', [-5, 4.5, -4.5], [-5, 0, -7.5], false);
    k.runPanel('w', 'W', -23, -6, 1, 8);
    k.runPanel('e', 'E', -4, 12, 5.5, 12);
    for (const z of [-18, -6, 6, 18]) k.box(`arch-${z}`, 'cityTrim', [-9, 18, z - 0.5], [9, 19, z + 0.5]);
    k.grapple('upper', 0, 15.5, 6, 18.1);
    k.grapple('lower', 0, 12, -14, k.H - 0.2);
    th.low(k, 'lo-1', -4, -17, 'x', 'N');
    th.low(k, 'lo-2', 4, 8, 'x', 'N', 4.5);
    k.cover('cv-1', -5, 17, 2.4, 1, 1.1, 'S', 9);
    k.cover('cv-2', -5, -1, 2.4, 1, 1.1, 'S', 4.5);
    k.spawn('mid', -5, 1, 4.5).spawn('mid', 5, 6, 4.5).spawn('low', -6, -14).spawn('low', 5, -18);
    k.sign(name, sub, [0, 12, -24.8], 0, 2, SIGN.main);
    k.zone('top', '上層', [-9, 9, 13], [9, 13, 25], { pos: [0, 9, 19], yaw: 0 });
    return { floorLevels: [0, 4.5, 9] };
  },

  /** 小型戰鬥「高台」：中央 3 m 的方台是制高點；兩座塔之間有 7.5 m 的天橋。 */
  mound(k, th, [name, sub]) {
    k.door('s', 'S', 0);
    k.door('n', 'N', 0);
    k.door('e', 'E', -10);
    k.shell();
    k.terrace('mound', -6, -6, 6, 6, 3, { solid: true, edges: ['N', 'S', 'E', 'W'] });
    k.ramp('mound-w', 'cityTerrace', -9, 0, 5, 3, 6, 'E');
    k.ramp('mound-e', 'cityTerrace', 9, 0, 5, 3, 6, 'W');
    k.link('mound-n', [0, 3, -5.5], [0, 0, -8], false);
    k.link('mound-s', [0, 3, 5.5], [0, 0, 8], false);
    th.landmark(k, 'mark', 0, 0, 2.6, 5, 3);
    k.tower('tower-w', -14, 9, -10, 13, 7.5);
    k.tower('tower-e', 10, 9, 14, 13, 7.5);
    k.bridge('span', 'x', -10, 10, 11, 7.5, 3);
    k.runMark('tower-w-n', [-13.5, 0, 8.98], [-10.5, 0, 8.98], 7);
    k.tower('tower-nw', -14, -14, -10, -10, 10);
    k.runMark('tower-nw-e', [-9.98, 0, -13.5], [-9.98, 0, -10.5], 9);
    k.runPanel('w', 'W', -8, 8, 1, 8);
    k.runPanel('s', 'S', 5, 16, 1, 6);
    k.grapple('south', 0, 12, 7, k.H - 0.2);
    k.grapple('nw', -7, 12, -11, k.H - 0.2);
    th.low(k, 'lo-1', 6, -11, 'x', 'S');
    th.low(k, 'lo-2', -5, 9, 'x', 'N');
    th.low(k, 'lo-3', 14, 5, 'z', 'E');
    k.cover('cv-1', -3.5, -3.5, 2, 1, 1.1, 'N', 3);
    k.cover('cv-2', 3.5, 3.5, 2, 1, 1.1, 'S', 3);
    th.hazard(k, 'patch', 8, -8, 13, -4);
    k.spawn('north', -6, -15).spawn('north', 7, -15).spawn('center', -3, 3.5, 3).spawn('center', 3, -4, 3);
    k.spawn('west', -15, -3).spawn('west', -15, 4).spawn('east', 15, -2).spawn('south', 7, 15);
    k.sign(name, sub, [0, 11, -16.8], 0, 2.2, SIGN.main);
    k.zone('mound', '中央高台', [-6, 3, -6], [6, 7, 6], { pos: [-4, 3, 3], yaw: 0 });
    return { floorLevels: [0, 3, 7.5] };
  },

  /** 小型戰鬥「斷層」：西半邊地面、東半邊高 3 m，中間的隔牆留兩個坡道缺口。 */
  split(k, th, [name, sub]) {
    k.door('s', 'S', -8);
    k.door('w', 'W', -8);
    k.door('n', 'N', 8, 3);
    k.shell({ walls: { E: 'cityHall', N: 'cityHall' } });
    k.terrace('high', 3, -17, 15, 17, 3, { solid: true, edges: ['W'] });
    k.ramp('ramp-n', 'cityTerrace', 0, -6, 5, 3, 6, 'E');
    k.ramp('ramp-s', 'cityTerrace', 0, 8, 5, 3, 6, 'E');
    k.tower('wall-n', 1, -17, 3, -8.5, 8, 0, 'cityRunWall');
    k.tower('wall-m', 1, -3.5, 3, 5.5, 8, 0, 'cityRunWall');
    k.tower('wall-s', 1, 10.5, 3, 17, 8, 0, 'cityRunWall');
    k.runMark('wall-m-w', [0.98, 0, 5], [0.98, 0, -3], 7);
    k.runMark('wall-n-w', [0.98, 0, -9], [0.98, 0, -16.5], 7);
    k.terrace('balcony', -15, 8, -11, 17, 6, { thickness: 0.5, edges: ['E', 'N'] });
    k.loot('cache-balcony', 'cache', [-13, 6, 14]);
    k.runPanel('w', 'W', -2, 8, 1, 6);
    k.grapple('west', -7, 11, 3, k.H - 0.2);
    k.grapple('east', 9, 13, -2, k.H - 0.2);
    th.high(k, 'hi-1', -6, 1, 3.4, 1.6, 'S');
    th.low(k, 'lo-1', -9, -14, 'x', 'S');
    th.low(k, 'lo-2', -4, 13, 'x', 'N');
    th.low(k, 'lo-3', 9, 3, 'z', 'E', 3);
    th.high(k, 'hi-2', 9, -7, 1.6, 3.4, 'E', 3);
    k.cover('cv-1', 8, 13, 2.4, 1, 1.1, 'S', 3);
    th.hazard(k, 'patch', -8, 5, -4, 9);
    k.spawn('west', -12, -1).spawn('west', -6, -11).spawn('center', -3, 3).spawn('center', -9, 11.5);
    k.spawn('east', 12, 6, 3).spawn('east', 12, -4, 3).spawn('north', 6, -13, 3).spawn('east', 6, 15, 3);
    k.sign(name, sub, [-7, 10, -16.8], 0, 2, SIGN.main);
    k.zone('high', '高側', [3, 3, -17], [15, 7, 17], { pos: [10, 3, 0], yaw: 90 });
    return { floorLevels: [0, 3, 6] };
  },

  /** 小型戰鬥「貨架區」：高掩體排成通道，北側 4.5 m 的貓道伸出一條天橋到中央的瞭望台。 */
  stacks(k, th, [name, sub]) {
    k.door('w', 'W', 0);
    k.door('e', 'E', -6);
    k.door('s', 'S', 11);
    k.shell({ wall: 'cityHall' });
    k.terrace('catwalk', -17, -15, 5, -11, 4.5, { thickness: 0.5, edges: ['S'] });
    columns(k, [[-15, -11.6], [-9, -11.6], [2, -11.6]], 4.5, 0.5);
    k.ramp('catwalk-ramp', 'cityTerrace', 9.5, -13, 4, 4.5, 9, 'W');
    k.bridge('span', 'z', -11, 3, -4, 4.5, 3, true);
    k.terrace('lookout', -7, 3, -1, 8, 4.5, { thickness: 0.5, edges: ['S', 'E', 'W'] });
    columns(k, [[-6.4, 7.4], [-1.6, 7.4]], 4.5, 0.5);
    k.link('lookout-drop', [-4, 4.5, 7.5], [-4, 0, 10], false);
    k.link('catwalk-drop', [-12, 4.5, -11.5], [-12, 0, -9], false);
    th.high(k, 'hi-1', -10, -5, 5, 1.6, 'N');
    th.high(k, 'hi-2', -11, 6, 5, 1.6, 'S');
    th.high(k, 'hi-3', 3, -5, 5, 1.6, 'S');
    th.high(k, 'hi-4', 5, 3, 1.6, 5, 'E');
    th.high(k, 'hi-5', 12, 2, 4, 1.6, 'N');
    th.low(k, 'lo-1', 3, 11, 'x', 'S');
    th.low(k, 'lo-2', -13, 11, 'x', 'N');
    k.cover('cv-1', -10, -14.2, 1, 1.4, 1.1, 'E', 4.5);
    k.runPanel('s', 'S', -15, 5, 1, 7);
    k.runPanel('n', 'N', -15, 3, 5.5, 11);
    k.grapple('c', 3, 11, 0, k.H - 0.2);
    k.grapple('w', -12, 11, 1, k.H - 0.2);
    k.spawn('north', -14, -13, 4.5).spawn('north', 0, -13, 4.5).spawn('center', -4, 5, 4.5).spawn('center', 0, 0);
    k.spawn('west', -14, -8).spawn('east', 9, 7).spawn('south', -7, 13).spawn('east', 9, -3);
    k.sign(name, sub, [-6, 13, -14.8], 0, 2, SIGN.main);
    k.zone('catwalk', '貓道', [-17, 4.5, -15], [5, 8, -11], { pos: [-6, 4.5, -13], yaw: 180 });
    return { floorLevels: [0, 4.5] };
  },

  /** 小型戰鬥「階梯劇場」：從南側 3 m 的看台走下中央走道，北側是舞台；兩側有高處包廂。 */
  theatre(k, th, [name, sub]) {
    k.door('s', 'S', 0, 3);
    k.door('n', 'N', -9);
    k.door('e', 'E', -7);
    k.shell({ wall: 'cityHall' });
    k.terrace('stand', -17, 11, 17, 17, 3, { solid: true, edges: ['N'] });
    k.terrace('tier-w', -17, 6, -3, 11, 1.5, { solid: true, edges: ['N'] });
    k.terrace('tier-e', 3, 6, 17, 11, 1.5, { solid: true, edges: ['N'] });
    k.ramp('aisle', 'cityPaving', 0, 7.5, 6, 3, 7, 'S');
    k.link('tier-w-up', [-10, 1.5, 6.5], [-10, 0, 4.4], true);
    k.link('tier-e-up', [10, 1.5, 6.5], [10, 0, 4.4], true);
    k.link('stand-w', [-10, 3, 11.6], [-10, 1.5, 9.6], true);
    k.link('stand-e', [10, 3, 11.6], [10, 1.5, 9.6], true);
    k.terrace('stage', -3, -17, 12, -11, 1.5, { solid: true, edges: ['S', 'W', 'E'] });
    k.ramp('stage-ramp', 'cityTerrace', 4.5, -9.25, 5, 1.5, 3.5, 'N');
    for (const x of [-2, 11]) pillar(k, `proscenium-${x}`, x, -12, 1.4, 11);
    k.box('proscenium-beam', 'cityTrim', [-2.9, 11.7, -12.8], [11.9, 13, -11.2]);
    k.terrace('box-w', -17, -5, -13.5, 3, 6.5, { thickness: 0.5, edges: ['E'] });
    k.loot('cache-box', 'cache', [-15.2, 6.5, 1]);
    k.runPanel('w', 'W', -14, 4, 1, 5.8);
    k.runPanel('e', 'E', 0, 16, 4, 10);
    k.grapple('stage', 4.5, 10, -8, k.H - 0.2);
    k.grapple('west', -9, 12, 0, k.H - 0.2);
    th.low(k, 'lo-1', -6, 0, 'x', 'S');
    th.low(k, 'lo-2', 6, 0, 'x', 'S');
    th.low(k, 'lo-3', -8, -8, 'z', 'W');
    th.low(k, 'lo-4', -9, 14, 'x', 'S', 3);
    k.cover('cv-1', 1, -14, 2.4, 1, 1.1, 'N', 1.5);
    k.cover('cv-2', 9, 13.5, 2.4, 1, 1.1, 'S', 3);
    th.hazard(k, 'patch', -2, -6, 2, -2);
    k.spawn('stage', 2, -15.5, 1.5).spawn('stage', 8, -14, 1.5).spawn('floor', -10, -4).spawn('floor', 10, -3);
    k.spawn('stand', -13, 8.5, 1.5).spawn('stand', 13, 8.5, 1.5).spawn('floor', 0, 1.5).spawn('stand', 13, 14, 3);
    k.sign(name, sub, [4.5, 6.4, -16.8], 0, 2.8, SIGN.main);
    k.zone('stage', '舞台', [-3, 1.5, -17], [12, 7, -11], { pos: [4, 1.5, -13], yaw: 180 });
    return { floorLevels: [0, 1.5, 3, 6.5] };
  },

  /** 大型戰鬥「塔」：中央高塔外繞 6 m 的環台，東側坡道再往上到 12 m 的塔台；四個出口，東門在 6 m 的高台上。 */
  spire(k, th, [name, sub]) {
    k.door('s', 'S', 0, 0, 'gate');
    k.door('n', 'N', 0, 0, 'gate');
    k.door('w', 'W', -14);
    k.door('e', 'E', 14, 6);
    k.shell();
    k.tower('spire', -6, -6, 6, 6, 25);
    k.runMark('spire-w', [-6.02, 6, 5], [-6.02, 6, -5], 12);
    k.runMark('spire-s', [-5, 6, 6.02], [5, 6, 6.02], 12);
    // 環台（6 m）與塔台（12 m）。
    k.terrace('ring-n', -10, -10, 10, -6, 6, { edges: ['N'] });
    k.terrace('ring-w', -10, -6, -6, 6, 6, { edges: ['W'] });
    k.terrace('ring-s', -10, 6, 10, 10, 6, { edges: ['S'] });
    columns(k, [[-9.3, -9.3], [9.3, -9.3], [-9.3, 9.3], [9.3, 9.3]], 6, 0.9);
    k.ramp('ring-ramp-s', 'cityTerrace', 0, 16, 6, 6, 12, 'N');
    k.ramp('ring-ramp-w', 'cityTerrace', -16, 0, 5, 6, 12, 'E');
    k.ramp('upper-ramp', 'cityTerrace', 8, 0, 4, 6, 12, 'N', 6);
    k.terrace('upper', -6, -10, 10, -6, 12, { edges: ['N', 'W'] });
    k.link('ring-drop-n', [-5, 6, -9.5], [-5, 0, -12.5], false);
    k.link('ring-drop-s', [7, 6, 9.5], [7, 0, 12.5], false);
    // 東高台（6 m，接東門）。
    k.terrace('east', 17, 8, 27, 21, 6, { solid: true, edges: ['W', 'S'] });
    k.ramp('east-ramp', 'cityTerrace', 23, 2, 6, 6, 12, 'S');
    k.link('east-drop', [17.5, 6, 18], [15, 0, 18], false);
    k.tower('tower-ne', 16, -21, 22, -15, 18);
    k.runMark('tower-ne-w', [15.98, 0, -15.5], [15.98, 0, -20.5], 14);
    k.tower('tower-sw', -22, 13, -16, 19, 14);
    k.runMark('tower-sw-e', [-15.98, 0, 18.5], [-15.98, 0, 13.5], 12);
    k.runPanel('s-w', 'S', -26, -7, 1, 9);
    k.runPanel('n-w', 'N', -26, -7, 1, 9);
    k.grapple('n', 0, 17, -15, k.H - 0.2);
    k.grapple('sw', -13, 14, 11, k.H - 0.2);
    k.grapple('ne', 13, 16, -12, k.H - 0.2);
    k.rail('line', 'z', -27, 27, -23, 20, { pylons: false });
    k.train('train', [-23, 21.3, -27], [-23, 21.3, 27], 24, 4, 0.3);
    th.low(k, 'lo-1', -8, -19, 'x', 'N');
    th.low(k, 'lo-2', 9, -17, 'x', 'S');
    th.low(k, 'lo-3', -20, -5, 'z', 'W');
    th.low(k, 'lo-4', 11, 21, 'x', 'S');
    th.high(k, 'hi-1', 15, -5, 1.6, 4, 'E');
    th.high(k, 'hi-2', -10, 19, 4, 1.6, 'N');
    k.cover('cv-1', -5, 8, 2, 1, 1.1, 'S', 6);
    k.cover('cv-2', 5, -8.5, 2, 1, 1.1, 'N', 12);
    k.cover('cv-3', 22, 17, 2.4, 1, 1.1, 'S', 6);
    th.hazard(k, 'patch-1', -17, -14, -12, -9);
    th.hazard(k, 'patch-2', 9, 13, 14, 18);
    k.spawn('north', -10, -23).spawn('north', 8, -23).spawn('west', -23, -8).spawn('west', -22, 8);
    k.spawn('ring', -8, 0, 6).spawn('ring', 5, 8, 6).spawn('ring', -4, -8, 6).spawn('ring', 2, -8, 12);
    k.spawn('east', 21, 12, 6).spawn('east', 24, -8).spawn('south', -12, 23).spawn('south', 12, 24);
    k.loot('chest-top', 'chest', [-3, 12, -8]);
    k.sign(name, sub, [0, 17, 6.4], 0, 2.6, SIGN.main);
    k.sign(name, undefined, [0, 15, -26.8], 0, 2.6, SIGN.plain);
    k.zone('ring', '環台', [-10, 6, 6], [10, 10, 10], { pos: [0, 6, 8], yaw: 180 });
    k.zone('upper', '塔台', [-6, 12, -10], [10, 16, -6], { pos: [4, 12, -8], yaw: 0 });
    return { floorLevels: [0, 6, 12] };
  },

  /** 大型戰鬥「三階」：一路往北升高的三層大台階（0／4.5／9 m），13 m 的天橋橫越中層。 */
  steps(k, th, [name, sub]) {
    k.door('s', 'S', 0, 0, 'gate');
    k.door('n', 'N', 0, 9, 'gate');
    k.door('e', 'E', 20);
    k.door('w', 'W', -20, 9);
    k.shell({ walls: { W: 'cityHall', E: 'cityHall' } });
    k.terrace('mid', -23, -12, 23, 6, 4.5, { solid: true, edges: ['S'] });
    k.terrace('top', -23, -31, 23, -12, 9, { solid: true, edges: ['S'] });
    k.ramp('lower-w', 'cityPaving', -13, 10.5, 7, 4.5, 9, 'N');
    k.ramp('lower-e', 'cityPaving', 13, 10.5, 7, 4.5, 9, 'N');
    k.ramp('upper-c', 'cityPaving', 0, -7.5, 9, 4.5, 9, 'N', 4.5);
    k.link('mid-drop', [0, 4.5, 5.5], [0, 0, 8], false);
    k.link('top-drop-w', [-16, 9, -12.5], [-16, 4.5, -10], false);
    k.link('top-drop-e', [16, 9, -12.5], [16, 4.5, -10], false);
    k.bridge('span', 'x', -23, 23, 1, 13, 3.4);
    k.tower('tower-w', -12, -24, -7, -18, 21, 9);
    k.tower('tower-e', 7, -24, 12, -18, 21, 9);
    k.runMark('tower-w-e', [-6.98, 9, -18.5], [-6.98, 9, -23.5], 9);
    k.runMark('tower-e-w', [6.98, 9, -23.5], [6.98, 9, -18.5], 9);
    k.runPanel('w', 'W', 4, 28, 1, 10);
    k.runPanel('e', 'E', -10, 5, 5.5, 12);
    th.landmark(k, 'mark', 0, 17, 4.4, 9);
    k.grapple('south', 0, 15, 11, k.H - 0.2);
    k.grapple('mid-w', -14, 12, -5, k.H - 0.2);
    k.grapple('north', 0, 18, -16, k.H - 0.2);
    th.low(k, 'lo-1', -8, 22, 'x', 'S');
    th.low(k, 'lo-2', 9, 23, 'x', 'S');
    th.low(k, 'lo-3', -17, 19, 'z', 'W');
    th.high(k, 'hi-1', -13, -3, 4, 1.6, 'N', 4.5);
    th.high(k, 'hi-2', 13, -3, 4, 1.6, 'N', 4.5);
    th.low(k, 'lo-4', 0, 2.5, 'x', 'N', 4.5);
    k.cover('cv-1', -16, -16, 2.4, 1, 1.1, 'N', 9);
    k.cover('cv-2', 16, -16, 2.4, 1, 1.1, 'N', 9);
    k.cover('cv-3', 0, -21, 3, 1, 1.1, 'N', 9);
    th.hazard(k, 'patch-1', -7, 8, -3, 12);
    th.hazard(k, 'patch-2', 4, 26, 8, 29);
    k.spawn('top', -17, -24, 9).spawn('top', 17, -24, 9).spawn('top', 3, -16, 9).spawn('top', -4, -26, 9);
    k.spawn('mid', -18, -6, 4.5).spawn('mid', 18, -6, 4.5).spawn('mid', -6, 2, 4.5).spawn('mid', 8, 3, 4.5);
    k.spawn('low', -19, 12).spawn('low', 19, 13).spawn('low', 6, 13).spawn('low', -14, 26);
    k.sign(name, sub, [0, 20.5, -30.8], 0, 3, SIGN.main);
    k.zone('top', '上層', [-23, 9, -31], [23, 14, -12], { pos: [0, 9, -15], yaw: 180 });
    k.zone('mid', '中層', [-23, 4.5, -12], [23, 8, 6], { pos: [0, 4.5, 0], yaw: 180 });
    return { floorLevels: [0, 4.5, 9, 13] };
  },

  /** 大型戰鬥「雙島」：東西兩座 6 m 的高島以天橋相連（各接一扇高門），中央是南北向的低地通道。 */
  islands(k, th, [name, sub]) {
    k.door('w', 'W', 0, 6);
    k.door('e', 'E', 0, 6);
    k.door('s', 'S', 0, 0, 'gate');
    k.door('n', 'N', 0, 0, 'gate');
    k.shell();
    k.terrace('isle-w', -31, -13, -17, 14, 6, { solid: true, edges: ['E', 'S', 'N'] });
    k.terrace('isle-e', 17, -14, 31, 13, 6, { solid: true, edges: ['W', 'S', 'N'] });
    k.bridge('span', 'x', -17, 17, 0, 6, 4);
    k.ramp('ramp-w', 'cityTerrace', -11, 11, 5, 6, 12, 'W');
    k.ramp('ramp-e', 'cityTerrace', 11, -11, 5, 6, 12, 'E');
    k.link('isle-w-drop', [-17.5, 6, -9], [-14.5, 0, -9], false);
    k.link('isle-e-drop', [17.5, 6, 9], [14.5, 0, 9], false);
    k.tower('tower-nw', -14, -20, -9, -15, 15);
    k.tower('tower-se', 9, 15, 14, 20, 15);
    k.runMark('tower-nw-e', [-8.98, 0, -15.5], [-8.98, 0, -19.5], 13);
    k.runMark('tower-se-w', [8.98, 0, 15.5], [8.98, 0, 19.5], 13);
    k.box('isle-w-run', 'cityRunWall', [-17, 0.8, -12], [-16.75, 5.6, 7]);
    k.runMark('isle-w-e', [-16.75, 0.8, 7], [-16.75, 0.8, -12], 4.8);
    k.box('isle-e-run', 'cityRunWall', [16.75, 0.8, -7], [17, 5.6, 12]);
    k.runMark('isle-e-w', [16.75, 0.8, -7], [16.75, 0.8, 12], 4.8);
    k.bridge('high', 'z', -21, 21, -23, 13, 3);
    k.runPanel('n-e', 'N', 10, 28, 1, 9);
    k.runPanel('s-w', 'S', -28, -10, 1, 9);
    k.grapple('c', 0, 15, 5, k.H - 0.2);
    k.grapple('w', -20, 12, 8, k.H - 0.2);
    k.grapple('e', 22, 13, -8, k.H - 0.2);
    k.rail('line', 'x', -31, 31, -12, 21, { pylons: false });
    k.train('train', [31, 22.3, -12], [-31, 22.3, -12], 26, 5, 0.7);
    th.landmark(k, 'mark-w', -25, 9, 3.4, 5.5, 6);
    th.landmark(k, 'mark-e', 25, -9, 3.4, 5.5, 6);
    th.low(k, 'lo-1', -6, -8, 'x', 'N');
    th.low(k, 'lo-2', 6, 8, 'x', 'S');
    th.low(k, 'lo-3', -20, -5, 'z', 'W', 6);
    th.low(k, 'lo-4', 20, 5, 'z', 'E', 6);
    th.high(k, 'hi-1', -7, 4, 1.6, 4, 'W');
    th.high(k, 'hi-2', 7, -4, 1.6, 4, 'E');
    k.cover('cv-1', -26, -8, 2.4, 1, 1.1, 'N', 6);
    k.cover('cv-2', 26, 8, 2.4, 1, 1.1, 'S', 6);
    th.hazard(k, 'patch-1', 8, 1, 13, 6);
    th.hazard(k, 'patch-2', -14, -5, -10, -1);
    k.spawn('west', -27, 3, 6).spawn('west', -22, -10, 6).spawn('west', -20, 6, 6);
    k.spawn('east', 27, -3, 6).spawn('east', 22, 10, 6).spawn('east', 20, -6, 6);
    k.spawn('north', 5, -17).spawn('north', -5, -14).spawn('north', 25, -18).spawn('south', -5, 17).spawn('south', 5, 14).spawn('south', -25, 18);
    k.sign(name, sub, [0, 14, -20.8], 0, 3, SIGN.main);
    k.zone('isle-w', '西島', [-31, 6, -13], [-17, 11, 14], { pos: [-22, 6, 0], yaw: -90 });
    k.zone('isle-e', '東島', [17, 6, -14], [31, 11, 13], { pos: [22, 6, 0], yaw: 90 });
    return { floorLevels: [0, 6, 13] };
  },

  /** 垂直井「環塔」：坡道繞著中央的實心塔往上，四段到 18 m；塔面可以跑牆抄近路。 */
  coil(k, th, [name, sub]) {
    k.door('s', 'S', 0);
    k.door('e', 'E', 7, 18);
    k.shell({ wall: 'cityHall' });
    k.tower('core', -5.5, -5.5, 5.5, 5.5, 28);
    k.ramp('coil-1', 'cityTerrace', 7.5, 0, 4, 4.5, 11, 'N', 0);
    k.terrace('land-ne', 5.5, -9.5, 9.5, -5.5, 4.5, { edges: ['N', 'E'] });
    k.ramp('coil-2', 'cityTerrace', 0, -7.5, 4, 4.5, 11, 'W', 4.5);
    k.terrace('land-nw', -9.5, -9.5, -5.5, -5.5, 9, { edges: ['N', 'W'] });
    k.ramp('coil-3', 'cityTerrace', -7.5, 0, 4, 4.5, 11, 'S', 9);
    k.terrace('land-sw', -9.5, 5.5, -5.5, 9.5, 13.5, { edges: ['S', 'W'] });
    k.ramp('coil-4', 'cityTerrace', 0, 7.5, 4, 4.5, 11, 'E', 13.5);
    k.terrace('land-se', 5.5, 4, 13, 10, 18, { edges: ['S', 'N'] });
    // 外側的歇腳平台：抓鉤或跳過去。
    k.terrace('nook', -13, -13, -9.5, -5.5, 9, { thickness: 0.5, edges: ['E'] });
    k.loot('cache-nook', 'cache', [-11.4, 9, -11]);
    k.runMark('core-n', [-5, 9, -5.52], [5, 9, -5.52], 10);
    k.runMark('core-e', [5.52, 5, 5], [5.52, 5, -5], 12);
    k.runPanel('w', 'W', -4, 12, 1, 8);
    k.runPanel('n', 'N', -4, 12, 6, 13);
    k.grapple('ne', 11, 13, -11, k.H - 0.2);
    k.grapple('sw', -11, 18, 11, k.H - 0.2);
    k.grapple('se', 11, 25, 8, k.H - 0.2);
    th.low(k, 'lo-1', -9, 11, 'x', 'N');
    th.low(k, 'lo-2', 11.5, -10, 'z', 'W');
    k.spawn('ground', -11, 0).spawn('ground', 2, -11.5).spawn('ledge', 7.5, -7.5, 4.5).spawn('ledge', -7.5, -7.5, 9);
    k.spawn('ledge', -7.5, 7.5, 13.5).spawn('top', 9, 7, 18);
    k.sign(name, sub, [0, 6, 5.9], 0, 1.6, SIGN.main);
    k.zone('top', '頂層出口', [5.5, 18, 4], [13, 22, 10], { pos: [9, 18, 7], yaw: -90 });
    return { floorLevels: [0, 4.5, 9, 13.5, 18] };
  },

  /** 寶物房「金庫」：東北角 3 m 的祭台、東南角 6 m 的塔頂與北牆 9 m 的高台各有一處獎勵。 */
  crypt(k, th, [name, sub]) {
    k.door('s', 'S', -6);
    k.shell({ wall: 'cityHall' });
    k.terrace('altar', 3, -11, 13, -2, 3, { solid: true, edges: ['S', 'W'] });
    k.ramp('altar-ramp', 'cityTerrace', 6, 1, 4, 3, 6, 'N');
    for (const x of [4, 12]) pillar(k, `altar-pil-${x}`, x, -10, 1.2, 9);
    k.loot('chest-main', 'chest', [8, 3, -8.5]);
    k.loot('chest-nw', 'chest', [-10.5, 0, -8.5]);
    k.loot('cache-door', 'cache', [-11, 0, 8]);
    k.terrace('ledge', -9, -11, -1, -8.5, 9, { thickness: 0.4, edges: ['S'] });
    k.loot('secret-ledge', 'secret', [-5, 9, -9.8], ['grapple', 'wallrun']);
    k.tower('vault', 9.5, 5, 13, 11, 6, 0, 'cityRunWall');
    k.runMark('vault-w', [9.48, 0, 10.5], [9.48, 0, 5.5], 5.5);
    k.loot('secret-vault', 'secret', [11.2, 6, 8], ['wallrun', 'grapple']);
    k.runPanel('w', 'W', -9, 9, 1, 8);
    k.grapple('ledge', -5, 11, -4.5, k.H - 0.2);
    k.grapple('vault', 6, 10, 6, k.H - 0.2);
    th.high(k, 'hi-1', -5, -3, 4, 1.6, 'S');
    th.low(k, 'lo-1', 1.5, 8, 'z', 'W');
    th.low(k, 'lo-2', -10, 1, 'z', 'E');
    k.spawn('north', -6, -6).spawn('north', 5, -5, 3).spawn('center', 1, 3).spawn('center', -8, 4);
    k.sign(name, sub, [8, 7.5, -10.8], 0, 1.4, SIGN.main);
    k.zone('altar', '祭台', [3, 3, -11], [13, 7, -2], { pos: [6, 3, -4], yaw: 0 });
    return { floorLevels: [0, 3, 6, 9] };
  },

  /** Boss 前廳「長廊」：三對高柱夾道，盡頭的平台上是大門；兩側有補給。 */
  hall(k, th, [name, sub]) {
    k.door('s', 'S', 0);
    k.door('boss', 'N', 0, 3, 'gate');
    k.shell({ wall: 'cityHall' });
    k.terrace('dais', -15, -23, 15, -12, 3, { solid: true, edges: ['S'] });
    k.ramp('dais-ramp', 'cityPaving', 0, -9, 12, 3, 6, 'N');
    k.link('dais-drop', [-11, 3, -12.5], [-11, 0, -10], false);
    for (const z of [15, 6, -3]) {
      for (const x of [-9, 9]) pillar(k, `pil-${x}-${z}`, x, z, 2, 17);
      k.box(`arch-${z}`, 'cityTrim', [-15, 17.7, z - 0.6], [15, 18.9, z + 0.6]);
    }
    k.deco('runner', 'trimBrass', [-3.2, 0, -6], [3.2, 0.012, 22]);
    k.deco('runner-in', 'cityTerrace', [-3.05, 0, -6], [3.05, 0.02, 22]);
    k.deco('gate-hazard', 'hazard', [-6, 3, -19], [6, 3.02, -17.6]);
    for (const x of [-12, 12]) {
      k.cyl(`brazier-${x}`, 'trimStone', x, -15, 1.6, 3, 4.2, undefined, 16);
      k.cyl(null, 'lampWarm', x, -15, 1.1, 4.2, 4.36, { noCollide: true }, 16);
      k.cyl(null, 'trimBrass', x, -15, 1.7, 4.0, 4.12, { noCollide: true }, 16);
    }
    k.runPanel('w', 'W', -10, 20, 1, 9);
    k.runPanel('e', 'E', -10, 20, 1, 9);
    k.grapple('center', 0, 13, 1.5, k.H - 0.2);
    k.grapple('dais', 11, 11, -14, k.H - 0.2);
    th.low(k, 'lo-1', -5.5, 10.5, 'z', 'W');
    th.low(k, 'lo-2', 5.5, 1.5, 'z', 'E');
    k.box('supply-w', 'cityTrim', [-15, 0, 9], [-13.4, 1.2, 12]);
    k.box('supply-e', 'cityTrim', [13.4, 0, 9], [15, 1.2, 12]);
    k.loot('cache-w', 'cache', [-12.2, 0, 10.5]);
    k.loot('cache-e', 'cache', [12.2, 0, 10.5]);
    k.sign(sub, undefined, [0, 15.5, -22.8], 0, 2.6, SIGN.warn);
    k.sign(name, undefined, [0, 21, -22.8], 0, 1.4, SIGN.main);
    k.zone('dais', '閘門平台', [-15, 3, -23], [15, 8, -12], { pos: [0, 3, -14], yaw: 0 });
    return { floorLevels: [0, 3] };
  },
};

function buildShared<K extends RoomKit>(biome: string, key: SharedRoomKey, th: SharedTheme<K>, cfg?: RoomKitConfig, spec: { encounterBudget: number; flyHeight: readonly [number, number] } = SHARED_ROOM_SPECS[key]): RoomModule {
  const s = SHARED_ROOM_SPECS[key];
  const k = th.make(`${SHARED_PREFIX[biome]}-${key}`, [...s.size], cfg);
  const e = SKELETONS[key](k, th as unknown as SharedTheme, th.names[key]);
  th.dress?.(k, key);
  return k.build({ name: th.names[key][0], kind: s.kind, tags: [TAG[s.kind]], encounterBudget: spec.encounterBudget, flyHeight: spec.flyHeight, floorLevels: e.floorLevels, ...(e.spawn ? { spawn: e.spawn } : {}) });
}

export interface SharedRoomParams {
  name: string;
  size: [number, number, number];
  encounterBudget: number;
  flyHeight: [number, number];
}

/** 一個生態區的共用房型：設定表（可調參）與建構函式，形狀與手工房間的登記表相同。 */
export function sharedRoomSet(biome: keyof typeof SHARED_THEMES): { rooms: Record<string, (cfg?: RoomKitConfig) => RoomModule>; params: Record<string, SharedRoomParams> } {
  const th = SHARED_THEMES[biome];
  const rooms: Record<string, (cfg?: RoomKitConfig) => RoomModule> = {};
  const params: Record<string, SharedRoomParams> = {};
  for (const key of SHARED_ROOM_KEYS) {
    const s = SHARED_ROOM_SPECS[key];
    const id = `${SHARED_PREFIX[biome]}-${key}`;
    const p: SharedRoomParams = { name: th.names[key][0], size: [...s.size] as [number, number, number], encounterBudget: s.encounterBudget, flyHeight: [...s.flyHeight] as [number, number] };
    params[id] = p;
    rooms[id] = (cfg) => buildShared(biome, key, th as unknown as SharedTheme, cfg, p);
  }
  return { rooms, params };
}

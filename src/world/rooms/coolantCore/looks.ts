// 冷卻核心每間房的外觀設定（M7-10）：主角、天際線、地面、立面的順序、冰瀑、長明燈與唯一的一面看板。通則在 theme.ts。
// 主角之間不重複輪廓：巨面、抬棺隊伍、指路的巨像、流淚的眼、四祭司、名冊、沉船、懸棺、半空的冰瀑、圓窗裡的手、下葬的石棺群、升靈井、
// 吊起的棺蓋、封印石門、凍住的運輸艇、立像、燈、冰井、階旁冰瀑、無名棺、裂開的冰板、碑林、聆聽者、合攏的手、壁葬龕、雙棺、睜開的眼、冰窗、柱中守衛。
import { SIGN } from '@/world/rooms/RoomKit';
import type { ConnectorDir } from '@/world/rooms/RoomFormat';
import type { CoolantKit } from '@/world/rooms/coolantCore/kit';
import type { CrownSpec, RoomLook } from '@/world/rooms/dress/theme';

type TombStyle = 'coffin' | 'frozen' | 'relief' | 'names' | 'pipes' | 'plain';

/** 共用的欄位見 RoomLook；這裡是冷卻核心自己的。 */
export interface CoolLook extends RoomLook<CoolantKit> {
  styles: readonly TombStyle[];
  wallStyles?: Partial<Record<ConnectorDir, readonly TombStyle[]>>;
  pier?: 'cluster' | 'plain' | 'live' | 'frozen';
  column?: 'plain' | 'lit' | 'guard';
  cabinets?: readonly ('stele' | 'server')[];
  /** 冷卻槽裡封著什麼（id 或 '*'）；yaw = 正面朝哪裡（0 = 南）。 */
  tanks?: Readonly<Record<string, { content: 'figure' | 'statue' | 'lit'; yaw?: number }>>;
  /** 牆上的冰瀑：y = 上緣（預設簷口下），length = 往下多長。 */
  falls?: readonly { dir: ConnectorDir; u: number; y?: number; width: number; length: number; depth?: number }[];
  /** 門旁以外的長明燈。 */
  lamps?: readonly { dir: ConnectorDir; u: number; y: number; size?: number }[];
  /** 冰下有沉船的冰面（iceZone 的 id）。 */
  wreck?: string;
  /** 碎石、雪堆的倍率。 */
  rubble?: number;
  snow?: number;
}

const c = (kind: 'pipes' | 'stelae' | 'ridge' | 'tower' | 'wall', a: number, b: number, height: number, o: Pick<CrownSpec, 'ruin' | 'size'> = {}): CrownSpec => ({ at: [a, b], kind, height, ...o });

export const COOL_LOOKS: Readonly<Record<string, CoolLook>> = {
  /** 氣閘大廳：北門上方閉著眼的巨面，嘴是氣閘。 */
  entry: {
    styles: ['frozen', 'relief', 'coffin'],
    crown: { N: [c('pipes', -1, -0.5, 9), c('pipes', 0.5, 1, 9)], W: [c('ridge', -0.9, 0.4, 3)], E: [c('stelae', -0.4, 0.95, 5)], S: [c('ridge', -0.8, 0.8, 3)] },
    falls: [{ dir: 'E', u: 13, width: 5, length: 12 }],
    lamps: [{ dir: 'E', u: -2, y: 6.6 }],
    sign: { text: '進來請輕聲', sub: '他們還在睡', pos: [14.8, 3.6, -17], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.onWall('sleeperFace', 'N', 0, 7.1, { width: 11, out: 0.5, mouth: true }, { overhang: 5.9, beam: { length: 24, strength: 1.2 } });
      k.onWall('plaque', 'N', -7.6, 1.7, { size: 2.2 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, -8.4], { width: 5, length: 18, damage: 0.3 });
    },
  },
  /** 冷凝廊道：東牆整面往北走的抬棺隊伍。 */
  gallery: {
    styles: ['plain', 'coffin'],
    wallStyles: { E: ['plain'] },
    crown: { W: [c('pipes', -0.9, 0.2, 7)], E: [c('stelae', -0.95, 0.95, 5)], S: [c('ridge', -0.8, 0.8, 3)], N: [c('pipes', -0.9, 0.9, 6)] },
    falls: [{ dir: 'W', u: 12, width: 5, length: 9 }],
    lamps: [{ dir: 'E', u: -17.6, y: 2.4 }, { dir: 'E', u: 18.4, y: 4.2 }],
    sign: { text: '跟著隊伍走', sub: '不要超前', pos: [-6.8, 3, 19.4], yaw: 90, height: 0.5, color: SIGN.plain },
    hero(k) {
      k.onWall('cortege', 'E', 0, 5.8, { length: 39, height: 5.4, depth: 0.55, dir: -1 }, { overhang: 5.5 });
    },
    ground(k) {
      k.ruin('wayFloor', [-1.5, 0, -14], { width: 4, length: 12, damage: 0.45 });
    },
  },
  /** 冷卻機轉角：半埋在冰裡的守靈巨像，伸手指向東門。 */
  bend: {
    styles: ['frozen', 'coffin', 'relief'],
    wallStyles: { N: ['plain'] },
    bays: { N: 2 },
    main: ['e'],
    crown: { N: [c('ridge', -0.95, 0.95, 4)], W: [c('stelae', -0.95, 0.3, 6)], S: [c('pipes', -0.95, 0, 7)], E: [c('pipes', -0.95, 0, 6)] },
    lamps: [{ dir: 'W', u: 5, y: 2.6 }],
    sign: { text: '靈屋 07', sub: '請勿敲門', pos: [-1.4, 5.4, 9.5], yaw: -90, height: 0.6, color: SIGN.main },
    hero(k) {
      k.onWall('iceNiche', 'N', -0.6, 5.2, { width: 9, height: 16.4, content: 'empty' }, { overhang: 5 });
      k.ruin('vigil', [-0.6, 5, -k.hz + 0.7], { height: 15.5, dia: 5.4, pose: 'stand', plinth: 0.06, arms: 'left' }, { yaw: 8, overhang: 4.8 });
      k.ruin('giantArm', [0.9, 15.3, -k.hz + 1.1], { length: 8.4 }, { rot: [0, 0, -14], overhang: 5 });
      k.onWall('iceFall', 'N', -0.4, 9, { width: 10, length: 4.6, depth: 0.7, free: false }, { overhang: 3.6 });
    },
    ground(k) {
      k.ruin('wayFloor', [9.6, 0, -6], { width: 4, length: 6, damage: 0.35 }, { yaw: 90 });
    },
  },
  /** 洩流閘道：北門上的巨面流著凍住的淚，正面噴口是最低的那隻眼睛。 */
  sluice: {
    styles: ['plain', 'frozen'],
    crown: { N: [c('stelae', -1, 1, 7)], W: [c('pipes', -0.95, 0.4, 8)], E: [c('ridge', -0.5, 0.95, 4)], S: [c('ridge', -0.8, 0.8, 3)] },
    lamps: [{ dir: 'W', u: 15, y: 2.4 }, { dir: 'E', u: 15, y: 2.4 }],
    sign: { text: '眼淚很滑', sub: '走兩側', pos: [-6.4, 3, 20.8], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.onWall('sleepEye', 'N', 0, 20.4, { width: 13, open: 0, tears: 5, depth: 1.6 }, { overhang: 13 });
      for (const s of [-1, 1]) k.onWall('iceFall', 'N', s * 6.6, 25, { width: 2.6, length: 15, depth: 0.7, free: false }, { overhang: 9.5 });
      k.ruin('sleepEye', [0, 4.1, -8], { width: 6, open: 0.3, tears: 0, depth: 0.29 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 17], { width: 5, length: 6, damage: 0.4 });
    },
  },
  /** 循環泵站：四座冷卻槽裡是四尊背對中央的祭司。 */
  pumps: {
    styles: ['coffin', 'frozen', 'relief'],
    main: ['w'],
    crown: { N: [c('pipes', -0.4, 0.4, 9)], W: [c('ridge', -0.9, 0.9, 3.5)], E: [c('stelae', -0.95, 0.95, 5)], S: [c('ridge', -0.9, 0.3, 3)] },
    tanks: { 'tank-1': { content: 'statue', yaw: 225 }, 'tank-2': { content: 'statue', yaw: 135 }, 'tank-3': { content: 'statue', yaw: -45 }, 'tank-4': { content: 'statue', yaw: 45 } },
    falls: [{ dir: 'E', u: 0, width: 7, length: 9 }],
    lamps: [{ dir: 'E', u: 14, y: 2.4 }],
    sign: { text: '祭司不回頭', sub: '別問原因', pos: [-14.8, 5.6, -0.6], yaw: 90, height: 0.6, color: SIGN.plain },
    hero(k) {
      // 四尊祭司圍著的中庭上空：合成穹頂的四道肋與中央的燈。
      k.ruin('ribs', [0, k.H + 0.1, 0], { type: 'radial', radius: 13, rise: 0.55, ribs: 12, ruin: 0.25 }, { beam: { length: 26, strength: 1.2 } });
      k.ruin('lantern', [0, k.H + 5, 0], { drop: 11, size: 1.6 }, { overhang: 13 });
    },
    ground() {},
  },
  /** 資料冷櫃：三排刻滿名字的石碑，北牆頂上還有更大的一塊。 */
  racks: {
    styles: ['names', 'plain'],
    main: ['e'],
    cabinets: ['stele', 'server'],
    crown: { N: [c('stelae', -1, -0.35, 6), c('stelae', 0.35, 1, 6)], W: [c('stelae', -0.95, 0.95, 5)], E: [c('ridge', -0.2, 0.95, 3)], S: [c('pipes', -0.9, 0.9, 6)] },
    lamps: [{ dir: 'N', u: 9.5, y: 2.4 }, { dir: 'S', u: 9, y: 2.4 }],
    sign: { text: '名冊第十二卷', sub: '還有人在念', pos: [12.8, 3, -13.4], yaw: -90, height: 0.55, color: SIGN.main },
    hero(k) {
      k.ruin('nameRack', [0, k.H - 5, -k.hz + 1.4], { width: 7.6, depth: 1, height: 13, style: 'stele' }, { overhang: 18 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 13.4], { width: 5, length: 7, damage: 0.4 });
    },
  },
  /** 高架管廊：冰下與南牆的冰窗裡都是沉船。 */
  catwalk: {
    styles: ['frozen', 'pipes', 'coffin'],
    wallStyles: { S: ['plain'] },
    bays: { S: 1 },
    main: ['e', 'w'],
    column: 'plain',
    crown: { N: [c('pipes', -0.95, 0, 7), c('ridge', 0.1, 0.95, 3)], S: [c('ridge', -0.9, 0.9, 4)], W: [c('stelae', -0.9, 0, 5)], E: [c('stelae', 0.1, 0.9, 5)] },
    tanks: { '*': { content: 'figure' } },
    wreck: 'ice-low',
    lamps: [{ dir: 'N', u: -9.4, y: 2.4 }, { dir: 'N', u: 0, y: 2.4 }],
    sign: { text: '冥河渡口', sub: '船已停駛', pos: [-16.8, 3.2, 9.6], yaw: 90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.onWall('iceWindow', 'S', 2, 10, { radius: 5.2, wide: 1.9, content: 'ship', depth: 0.7 }, { overhang: 8.6 });
    },
    ground() {},
  },
  /** 凍結蓄水池：主槽上浮起的石棺，鎖鏈往上拉住。 */
  basin: {
    styles: ['coffin', 'frozen', 'relief', 'pipes'],
    main: ['e', 'w'],
    crown: {
      N: [c('pipes', -0.45, 0.45, 12), c('stelae', -1, -0.6, 7), c('stelae', 0.6, 1, 7)], W: [c('ridge', -0.9, 0, 5), c('stelae', 0.1, 0.9, 6)],
      E: [c('stelae', -0.9, 0, 7), c('ridge', 0.1, 0.9, 4)], S: [c('pipes', -0.9, -0.2, 8), c('pipes', 0.2, 0.9, 8)],
    },
    tanks: { '*': { content: 'lit' } },
    falls: [{ dir: 'W', u: 21, width: 8, length: 15 }, { dir: 'E', u: 1, width: 7, length: 14 }],
    lamps: [{ dir: 'E', u: 20, y: 2.4 }, { dir: 'S', u: -5.2, y: 2.4 }],
    sign: { text: '水位 0', sub: '冰位 全滿', pos: [26.8, 7.4, -4], yaw: -90, height: 0.8, color: SIGN.main },
    hero(k) {
      k.ruin('casket', [0, 16.6, 0], { length: 11, width: 4.4, height: 3.6, state: 'rest', chain: 14, lit: true }, { overhang: 13.1, beam: { length: 34, strength: 1.3 } });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 18.6], { width: 6, length: 13, damage: 0.4 });
    },
  },
  /** 冷凝峽谷：谷頂一整座凍結的瀑布橫在半空。 */
  ravine: {
    styles: ['coffin', 'relief', 'frozen'],
    main: ['w'],
    crown: {
      N: [c('pipes', -1, -0.4, 9), c('pipes', 0.4, 1, 9)], W: [c('stelae', -0.95, -0.4, 7), c('ridge', 0, 0.9, 5)],
      E: [c('ridge', -0.9, -0.35, 5), c('stelae', 0, 0.9, 7)], S: [c('ridge', -0.9, 0.9, 4)],
    },
    falls: [{ dir: 'E', u: -27, width: 6, length: 17 }],
    lamps: [{ dir: 'N', u: -13, y: 2.4 }, { dir: 'S', u: 13, y: 2.4 }],
    sign: { text: '不要抬頭', sub: '它會聽見', pos: [-20.8, 8.4, 2], yaw: 90, height: 0.7, color: SIGN.warn },
    hero(k) {
      k.arch([0, k.H, -13], { type: 'basket', span: 36, leg: 5, thick: 2.4, depth: 3, stones: 17, state: 'whole' }, {});
      k.ruin('iceFall', [0, k.H + 15.6, -13], { width: 33, length: 14, depth: 2, free: true }, { overhang: 30, beam: { length: 40, strength: 1.3 } });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 2], { width: 5, length: 11, damage: 0.4 });
    },
  },
  /** 主冷卻機房：西牆盡頭的冰封圓窗，巨大的手掌貼著冰。 */
  reactor: {
    styles: ['coffin', 'frozen', 'pipes'],
    wallStyles: { W: ['plain'] },
    bays: { W: 1 },
    main: ['e'],
    crown: { N: [c('stelae', -0.9, 0.2, 7), c('ridge', 0.3, 0.9, 4)], W: [c('pipes', -0.95, -0.45, 9), c('pipes', 0.45, 0.95, 9)], E: [c('ridge', -0.9, 0.9, 4)], S: [c('stelae', -0.9, -0.2, 6), c('pipes', 0, 0.9, 8)] },
    falls: [{ dir: 'S', u: -12, width: 8, length: 12 }],
    lamps: [{ dir: 'S', u: 5, y: 2.4 }, { dir: 'E', u: 14, y: 2.4 }],
    sign: { text: '手還是溫的', sub: '測量員 最後一筆', pos: [24.8, 4.4, -12.6], yaw: -90, height: 0.7, color: SIGN.plain },
    hero(k) {
      k.onWall('iceWindow', 'W', 0, 12.2, { radius: 8, wide: 1, content: 'hand', depth: 0.9 }, { overhang: 10.5 });
      // 槽道中央的冷凝筒：包成一長排石棺（頂面照樣能站）。
      const face = (x: number, z: number, L: number, yaw: number): void => void k.ruin('tombDado', [x, 0, z], { length: L, height: 3.2, panels: Math.max(1, Math.round(L / 4)), ruin: 0.3 }, yaw ? { yaw } : {});
      face(-3.5, 1.8, 17, 0);
      face(-3.5, -1.8, 17, 180);
      face(-12, 0, 3.6, -90);
      face(5, 0, 3.6, 90);
    },
    ground() {},
  },
  /** 螺旋冷卻井：用鎖鏈掛在不同高度的石棺群。 */
  shaft: {
    styles: ['frozen', 'coffin'],
    main: ['e'],
    crown: { N: [c('pipes', -0.9, 0.9, 6)], W: [c('ridge', -0.9, 0.9, 3)], E: [c('ridge', -0.9, 0.9, 3)], S: [c('stelae', -0.9, 0.9, 5)] },
    tanks: { '*': { content: 'lit' } },
    snow: 0.7,
    lamps: [{ dir: 'W', u: 8, y: 2.4 }, { dir: 'N', u: -8, y: 11.4 }, { dir: 'W', u: 7.4, y: 16 }, { dir: 'S', u: 7, y: 20.4 }],
    sign: { text: '下葬請排隊', sub: '一次一具', pos: [-10.8, 3.4, -7.6], yaw: 90, height: 0.6, color: SIGN.plain },
    hero(k) {
      const list: [number, number, number, number, number][] = [[-3.4, 15.4, 2.6, 5.4, 20], [3.4, 18.8, 3, 5, -30], [-3.2, 22, -3.2, 5, 60], [3.6, 24.6, -3.2, 4.6, 110]];
      list.forEach(([x, y, z, L, yaw], i) => k.ruin('casket', [x, y, z], { length: L, width: 1.7, height: 1.25, state: 'hang', chain: k.H + 2 - y - L, lit: i % 2 === 0 }, { yaw, overhang: 13 }));
    },
    ground() {},
  },
  /** 維修升降井：中央柱裡有光往上流。 */
  lift: {
    styles: ['pipes', 'frozen'],
    crown: { N: [c('pipes', -0.9, 0.9, 8)], S: [c('ridge', -0.9, 0.9, 3)], E: [c('stelae', -0.9, 0.5, 5)], W: [c('ridge', -0.8, 0.9, 3)] },
    bareTowers: ['lift'],
    snow: 0.7,
    lamps: [{ dir: 'N', u: -6, y: 8.4 }, { dir: 'N', u: 6, y: 8.4 }, { dir: 'S', u: 5.6, y: 14.4 }, { dir: 'S', u: -5.6, y: 14.4 }, { dir: 'E', u: 10, y: 2.4 }],
    sign: { text: '上去的沒下來', sub: '電梯正常', pos: [8.8, 3, 9.8], yaw: -90, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.ruin('iceNiche', [0, 0, 3], { width: 3.7, height: 14.6, content: 'flue' });
      k.ruin('iceNiche', [0, 0, -1], { width: 3.7, height: 14.6, content: 'flue' }, { yaw: 180 });
      k.ruin('organPost', [0, 20, 1], { height: k.H - 12, dia: 2.6, style: 'lit' }, { overhang: 19, beam: { length: 20, strength: 1.4 } });
    },
    ground() {},
  },
  /** 低溫樣本庫：寶箱在打開的石棺裡，棺蓋吊在上方。 */
  vault: {
    styles: ['names', 'coffin'],
    bays: { N: 3 },
    cabinets: ['server', 'stele', 'server'],
    crown: { N: [c('stelae', -0.9, -0.3, 5), c('stelae', 0.3, 0.9, 5)], W: [c('ridge', -0.9, 0.9, 3)], E: [c('pipes', -0.9, 0, 6)], S: [c('ridge', -0.8, 0.8, 2.6)] },
    bareTowers: ['store'],
    lamps: [{ dir: 'E', u: -9, y: 2.4 }, { dir: 'E', u: 0, y: 2.4 }, { dir: 'W', u: 10.6, y: 2.6 }],
    sign: { text: '陪葬品清單', sub: '缺 3 件', pos: [6.8, 2.6, 12.8], yaw: 180, height: 0.5, color: SIGN.warn },
    hero(k) {
      k.ruin('casket', [0, 4.5, -7.6], { length: 5.4, width: 2.2, height: 1.3, state: 'rest', chain: 4.6, lit: true }, { overhang: 3 });
      // 台座就是石棺的下半。
      for (const [x, z, yaw] of [[0, -5.5, 0], [0, -8.5, 180], [-1.5, -7, -90], [1.5, -7, 90]] as const) k.ruin('tombDado', [x, 0, z], { length: 3, height: 0.6, panels: 1, ruin: 0 }, yaw ? { yaw } : {});
    },
    ground() {},
  },
  /** 霜脈前廳：十三公尺高的石門、六道冰鎖，四尊跪姿的守陵像。 */
  antechamber: {
    styles: ['frozen', 'plain'],
    ruin: 0.3,
    crownRuin: 0.35,
    crown: { N: [c('pipes', -1, -0.45, 12), c('stelae', -0.4, 0.4, 9), c('pipes', 0.45, 1, 12)], W: [c('stelae', -0.9, 0.9, 6)], E: [c('stelae', -0.9, 0.9, 6)], S: [c('ridge', -0.8, 0.8, 3)] },
    tanks: { 'tank--10-0': { content: 'statue', yaw: 90 }, 'tank--10-10': { content: 'statue', yaw: 90 }, 'tank-10-0': { content: 'statue', yaw: -90 }, 'tank-10-10': { content: 'statue', yaw: -90 } },
    rubble: 0.5,
    lamps: [{ dir: 'N', u: -13, y: 5.6, size: 1 }, { dir: 'N', u: 13, y: 5.6, size: 1 }, { dir: 'S', u: -12, y: 2.4 }, { dir: 'S', u: 12, y: 2.4 }, { dir: 'S', u: -8, y: 2.4 }, { dir: 'S', u: 8, y: 2.4 }],
    sign: { text: '別叫醒祂', sub: '最後一次提醒', pos: [-14, 5.6, 18.8], yaw: 180, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.onWall('tombGate', 'N', 0, 3, { open: 10.4, clear: 8.3, height: 13, width: 17, depth: 0.7 }, { overhang: 6, beam: { length: 30, strength: 1.4 } });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 3, -13.4], { width: 7, length: 9, damage: 0.1 });
    },
  },
  /** 低溫機庫：運輸艇凍在碼頭上，背後是凍住的瀑布。 */
  hangar: {
    styles: ['frozen', 'pipes', 'coffin'],
    main: ['e', 'w'],
    wallStyles: { N: ['plain'] },
    crown: { N: [c('ridge', -0.95, 0.95, 5)], S: [c('pipes', -0.8, 0.8, 8)], E: [c('stelae', -0.9, 0.9, 5)], W: [c('ridge', -0.9, 0.9, 3)] },
    lamps: [{ dir: 'W', u: 4, y: 2.6 }, { dir: 'E', u: 4, y: 2.6 }],
    sign: { text: '解凍排程', sub: '第 25,567 天', pos: [-9.6, 1.9, 8.6], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      for (const [x, w, l] of [[-2.6, 7, 11], [4, 9, 15], [16, 5, 11]] as const) k.onWall('iceFall', 'N', x, k.H - 1.4, { width: w, length: l, depth: 1.1, free: false }, { overhang: 7.4 });
      // 船底、兩舷與推進器的冰柱。
      for (const z of [-5.35, -0.65]) k.ruin('icicles', [3, 1.9, z], { length: 11, drop: 1.7, count: 14 });
      for (const x of [-3.2, 0.4, 4, 8]) k.ruin('icicles', [x, 0.86, -3], { length: 3.6, drop: 0.8, count: 9 }, { yaw: 90 });
      for (const x of [-0.6, 3.2, 6.6]) k.ruin('snow', [x, 3.33, -3], { length: 4.2, depth: 3.4, height: 0.1, edge: 'ledge' });
    },
    ground(k) {
      k.ruin('wayFloor', [-10, 0, -12.4], { width: 5, length: 8, damage: 0.4 });
    },
  },
  /** 壓力艙觀景台：北牆裡立著整尊沉眠者，隔著空地面對看台。 */
  overlook: {
    styles: ['frozen', 'coffin'],
    wallStyles: { N: ['plain'] },
    main: ['w', 'e'],
    crown: { N: [c('pipes', -1, -0.5, 10), c('pipes', 0.5, 1, 10)], W: [c('stelae', -0.9, 0.2, 6)], E: [c('ridge', -0.8, 0.3, 4)], S: [c('ridge', -0.9, 0.9, 4)] },
    tanks: { '*': { content: 'lit' } },
    falls: [{ dir: 'W', u: 9, width: 6, length: 11 }],
    lamps: [{ dir: 'S', u: -6, y: 8.4 }, { dir: 'S', u: 6, y: 8.4 }],
    sign: { text: '祂翻身了', sub: '上次：四十年前', pos: [-10, 8.6, 14.8], yaw: 180, height: 0.55, color: SIGN.plain },
    hero(k) {
      k.onWall('iceNiche', 'N', 0, 7.8, { width: 11, height: 20.5, content: 'empty' }, { overhang: 7 });
      k.ruin('vigil', [0, 7.6, -k.hz + 0.4], { height: 21, dia: 8, pose: 'stand', plinth: 0.05 }, { overhang: 7, beam: { length: 30, strength: 1.3 } });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, -9.6], { width: 5, length: 9, damage: 0.35 });
      k.ruin('disc', [0, 6, 9.4], { radius: 3.8, damage: 0.15, live: true });
    },
  },
  /** 導管長廊：束柱長廊的盡頭只有一盞長明燈。 */
  colonnade: {
    styles: ['pipes', 'plain'],
    pier: 'live',
    crown: { W: [c('pipes', -0.95, 0.95, 7)], E: [c('pipes', -0.95, 0.95, 7)], N: [c('stelae', -0.9, 0.9, 6)], S: [c('ridge', -0.9, 0.9, 3)] },
    sign: { text: '燈油自備', sub: '別讓它滅', pos: [-8.8, 2.8, 17.6], yaw: 90, height: 0.55, color: SIGN.accent },
    hero(k) {
      k.onWall('tombLamp', 'N', 4, 11.4, { size: 5.2 }, { beam: { length: 24, strength: 1.6 } });
    },
    ground(k) {
      k.ruin('wayFloor', [-1.2, 0, 14], { width: 4.6, length: 12, damage: 0.3 });
    },
  },
  /** 分流路口：交會處的六角冰井，正上方是倒掛的冰。 */
  cross: {
    styles: ['frozen', 'coffin', 'relief'],
    main: ['e', 'w'],
    crown: { N: [c('stelae', -0.95, -0.3, 6), c('ridge', 0.3, 0.95, 4)], S: [c('ridge', -0.9, 0.1, 3)], E: [c('pipes', -0.9, 0.9, 6)], W: [c('stelae', -0.9, 0.9, 5)] },
    lamps: [{ dir: 'E', u: 10, y: 2.4 }, { dir: 'W', u: -10, y: 2.4 }],
    sign: { text: '井底有回聲', sub: '不是你的', pos: [-14.8, 3, -7.6], yaw: 90, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.ruin('glowWell', [0, 0, 0], { radius: 3.4 });
      k.ruin('glowWell', [0, 5.97, 0], { radius: 2.5 });
      for (const yaw of [0, 60, 120]) k.ruin('iceFall', [0, k.H + 3, 0], { width: 6.4, length: 11.5, depth: 1, free: true }, { yaw, overhang: 14, ...(yaw ? {} : { beam: { length: 26, strength: 1.6 } }) });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 10], { width: 4, length: 9, damage: 0.4 });
    },
  },
  /** 洩洪階：西牆的冰瀑沿著坡道一路凍下來。 */
  descent: {
    styles: ['frozen', 'plain'],
    wallStyles: { W: ['plain'] },
    crown: { W: [c('ridge', -0.95, 0.95, 5)], E: [c('stelae', -0.9, 0.2, 6), c('pipes', 0.3, 0.9, 7)], S: [c('pipes', -0.9, 0.9, 7)], N: [c('ridge', -0.9, 0.9, 4)] },
    lamps: [{ dir: 'E', u: -14, y: 2.4 }, { dir: 'E', u: 20, y: 11.4 }],
    sign: { text: '水還在流', sub: '一年 2 公分', pos: [8.8, 11.2, 16.4], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      for (const [u, w, l] of [[19, 9, 13], [9.4, 11, 17], [-0.6, 10, 21], [-11, 10, 17]] as const) k.onWall('iceFall', 'W', u, k.H - 1.6, { width: w, length: l, depth: 1.2, free: false }, { overhang: k.H - 1.8 - l });
    },
    ground(k) {
      k.ruin('disc', [0, 9, 19.4], { radius: 3.4, damage: 0.2, live: true });
    },
  },
  /** 蓄冷台：方台上懸著一具沒有名字的石棺。 */
  mound: {
    styles: ['relief', 'frozen', 'coffin'],
    main: ['e'],
    crown: { N: [c('pipes', -0.95, -0.3, 8), c('pipes', 0.3, 0.95, 8)], S: [c('ridge', -0.95, 0.9, 3)], E: [c('stelae', -0.95, 0.4, 6)], W: [c('ridge', -0.5, 0.95, 4)] },
    tanks: { '*': { content: 'lit' } },
    falls: [{ dir: 'E', u: 12, width: 5, length: 11 }],
    lamps: [{ dir: 'N', u: 10, y: 2.4 }, { dir: 'S', u: -12, y: 2.4 }],
    sign: { text: '無名氏', sub: '第一位住戶', pos: [-12, 4.4, 8.6], yaw: 180, height: 0.55, color: SIGN.main },
    hero(k) {
      k.ruin('casket', [0, 10.4, 0], { length: 7.6, width: 3, height: 2.4, state: 'rest', chain: 11, lit: true }, { yaw: 90, overhang: 8, beam: { length: 26, strength: 1.5 } });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 12], { width: 4.6, length: 9, damage: 0.4 });
    },
  },
  /** 雙壓艙：隔牆頂上是裂開的巨大冰板。 */
  split: {
    styles: ['frozen', 'pipes', 'relief'],
    main: ['w'],
    crown: { W: [c('ridge', -0.95, 0.4, 4)], E: [c('stelae', -0.9, 0.9, 6)], N: [c('pipes', -0.9, 0.1, 7)], S: [c('ridge', 0, 0.95, 3)] },
    bareTowers: ['wall-n', 'wall-m', 'wall-s'],
    lamps: [{ dir: 'W', u: 14.6, y: 2.4 }, { dir: 'E', u: 9, y: 5.4 }, { dir: 'E', u: -9, y: 5.4 }],
    sign: { text: '高壓側', sub: '耳朵會響', pos: [14.8, 6, 0], yaw: -90, height: 0.6, color: SIGN.warn },
    hero(k) {
      // 倒立的冰瀑 = 從牆頂往上長的冰板，三塊高矮不一。
      for (const [z, w, l] of [[-12.6, 7, 9], [1, 8.6, 12.5], [13.6, 6, 7.5]] as const) k.ruin('iceFall', [2, 7.3, z], { width: w, length: l, depth: 0.9, free: true }, { rot: [180, 90, 0], overhang: 7.4 });
    },
    ground(k) {
      k.ruin('wayFloor', [-8, 0, 12.6], { width: 4, length: 7, damage: 0.4 });
    },
  },
  /** 冷櫃陣列：石碑與機櫃交錯成林，牆頂也站滿了碑。 */
  stacks: {
    styles: ['names', 'plain', 'frozen'],
    main: ['w', 'e'],
    cabinets: ['stele', 'server', 'stele'],
    crown: { N: [c('stelae', -0.98, 0.98, 13, { ruin: -0.2 })], S: [c('ridge', -0.95, 0.5, 3)], E: [c('stelae', 0, 0.95, 7)], W: [c('stelae', -0.9, -0.2, 7)] },
    lamps: [{ dir: 'E', u: 8, y: 2.4 }, { dir: 'S', u: 6.4, y: 2.4 }],
    sign: { text: '名字請唸完', sub: '每日一排', pos: [16.8, 3, 11.8], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      for (const [x, h] of [[-9, 11], [-2.6, 15], [4, 12.4], [10.6, 9.6]] as const) k.ruin('nameRack', [x, k.H - 1, -k.hz + 1.1], { width: 4.6, depth: 1, height: h, style: x < 0 ? 'stele' : 'server' }, { overhang: 22, ...(x === -2.6 ? { beam: { length: 28, strength: 1.3 } } : {}) });
    },
    ground(k) {
      k.ruin('wayFloor', [11, 0, 9.6], { width: 4, length: 8, damage: 0.4 });
    },
  },
  /** 監控講堂：舞台樑上坐著聆聽的像，台下沒有人。 */
  theatre: {
    styles: ['coffin', 'relief', 'plain'],
    main: ['e'],
    crown: { N: [c('pipes', -0.45, 0.95, 11)], S: [c('ridge', -0.9, 0.9, 3)], E: [c('stelae', -0.95, 0.2, 5)], W: [c('ridge', -0.6, 0.95, 4)] },
    lamps: [{ dir: 'N', u: -14, y: 2.4 }, { dir: 'S', u: 9, y: 5.4 }],
    sign: { text: '值班交接', sub: '請小聲說完', pos: [-13.4, 5, -16.8], yaw: 0, height: 0.55, color: SIGN.main },
    hero(k) {
      k.ruin('vigil', [4.5, 12.9, -12], { height: 15, dia: 6, pose: 'sit', plinth: 0.1 }, { overhang: 12, beam: { length: 26, strength: 1.4 } });
    },
    ground(k) {
      k.ruin('disc', [4.5, 1.5, -13.6], { radius: 2.3, damage: 0.1, live: true });
    },
  },
  /** 主冷凝塔：塔頂是合攏的雙手，指尖伸進天空。 */
  spire: {
    styles: ['coffin', 'frozen', 'relief', 'pipes'],
    main: ['w', 'e'],
    crown: { N: [c('pipes', -0.95, -0.35, 10), c('stelae', 0.3, 0.95, 7)], S: [c('ridge', -0.95, -0.3, 4), c('stelae', 0.3, 0.9, 6)], W: [c('stelae', -0.2, 0.9, 7)], E: [c('ridge', -0.95, 0, 5), c('pipes', 0.2, 0.9, 8)] },
    bareTowers: ['spire'],
    falls: [{ dir: 'W', u: 12, width: 8, length: 15 }, { dir: 'E', u: -8, width: 7, length: 13 }],
    lamps: [{ dir: 'W', u: 2, y: 2.4 }, { dir: 'N', u: 14, y: 2.4 }],
    sign: { text: '一起合十', sub: '手會暖一點', pos: [6.8, 2.8, 9.6], yaw: 0, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.ruin('prayHands', [0, 24.4, 0], { height: 26 }, { overhang: 24, beam: { length: 40, strength: 1.4 } });
      for (const s of [-1, 1]) k.ruin('iceFall', [0, 24.6, s * 6], { width: 8.5, length: 5.8, depth: 0.5, free: false }, { yaw: s < 0 ? 180 : 0, overhang: 18.4 });
    },
    ground(k) {
      k.ruin('starFloor', [0, 0, 0], { radius: 22, inner: 12.6, damage: 0.5 });
    },
  },
  /** 三級沉降池：三層壁葬龕，愈高愈華麗。 */
  steps: {
    styles: ['plain', 'frozen', 'pipes'],
    wallStyles: { N: ['plain'] },
    main: ['e', 'w'],
    crown: { N: [c('pipes', -1, -0.3, 11), c('pipes', 0.3, 1, 11)], W: [c('stelae', -0.9, 0.2, 7), c('ridge', 0.3, 0.9, 4)], E: [c('ridge', -0.9, -0.2, 5), c('stelae', 0, 0.8, 6)], S: [c('ridge', -0.9, 0.9, 4)] },
    tanks: { '*': { content: 'figure' } },
    lamps: [{ dir: 'E', u: 10, y: 2.4 }, { dir: 'S', u: 12, y: 2.4 }],
    sign: { text: '往上的貴一點', sub: '先付清', pos: [22.8, 6.8, 2], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      for (const x of [-7.4, -4.4, 4.4, 7.4]) k.ruin('iceNiche', [x, 0.15, 6], { width: 2.1, height: 3.9, content: 'guard' });
      for (const s of [-1, 1]) for (const x of [7.4, 11, 14.6, 18.2]) k.ruin('iceNiche', [s * x, 4.65, -12], { width: 2.6, height: 4.1, content: 'guard' });
      for (const s of [-1, 1]) for (const [x, h, y] of [[10, 15, 12.4], [16.4, 13, 12.4]] as const) k.onWall('iceNiche', 'N', s * x, y, { width: 5, height: h, content: 'guard' }, { overhang: 12 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 9, -22], { width: 7, length: 15, damage: 0.25 });
      k.ruin('wayFloor', [0, 0, 25], { width: 6, length: 9, damage: 0.4 });
    },
  },
  /** 雙泵平台：兩具並排的巨大石棺架在南北牆頂。 */
  islands: {
    styles: ['coffin', 'frozen', 'pipes', 'relief'],
    main: ['w', 'e'],
    crown: { N: [c('pipes', -0.25, 0.25, 12), c('ridge', 0.75, 1, 4)], S: [c('ridge', -0.4, 0.4, 4)], W: [], E: [] },
    tanks: { '*': { content: 'lit' } },
    falls: [{ dir: 'N', u: -24, width: 7, length: 12 }, { dir: 'S', u: 24, width: 8, length: 13 }],
    lamps: [{ dir: 'N', u: 7.6, y: 2.4 }, { dir: 'S', u: -7.6, y: 2.4 }],
    sign: { text: '左邊是哥哥', sub: '右邊也是', pos: [-7.6, 5, -20.8], yaw: 0, height: 0.7, color: SIGN.main },
    hero(k) {
      for (const s of [-1, 1]) k.ruin('casket', [s * (k.hx - 2.6), k.H + 0.2, 0], { length: 40, width: 7.6, height: 6.4, state: 'rest', chain: 0, lit: true }, { yaw: 90, overhang: 29 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 0], { width: 5.6, length: 38, damage: 0.4 });
    },
  },
  /** 螺旋冷井：塔身上的眼睛愈往上愈睜開。 */
  coil: {
    styles: ['pipes', 'frozen'],
    main: ['e'],
    crown: { N: [c('stelae', -0.9, 0.9, 5)], E: [c('ridge', -0.9, 0.9, 3)], S: [c('ridge', -0.9, 0.2, 3)], W: [c('pipes', -0.9, 0.9, 6)] },
    bareTowers: ['core'],
    snow: 0.8,
    lamps: [{ dir: 'E', u: -4, y: 2.4 }, { dir: 'N', u: -9, y: 15 }, { dir: 'S', u: -8, y: 16.6 }],
    sign: { text: '祂在看樓上', sub: '還沒看你', pos: [-12.8, 3, -8.4], yaw: 90, height: 0.55, color: SIGN.warn },
    hero(k) {
      const f = 5.5;
      const eye = (x: number, y: number, z: number, yaw: number, width: number, open: number, tears: number): void => void k.ruin('sleepEye', [x, y, z], { width, open, tears, depth: y > 18 ? 0.9 : 0.3 }, { ...(yaw ? { yaw } : {}), ...(y > 18 ? { overhang: 14 } : {}) });
      eye(0, 6.2, f, 0, 8, 0, 0);
      eye(-f, 6, 0, -90, 7, 0.12, 0);
      eye(f, 21.4, 0, 90, 8.6, 0.35, 1.5);
      eye(0, 23, -f, 180, 8.6, 0.6, 2);
      eye(-f, 22, 0, -90, 8.6, 0.8, 2.4);
      eye(0, 24.4, f, 0, 9.4, 1, 2.6);
    },
    ground() {},
  },
  /** 樣本冷藏庫：祭台後的冰窗裡站著一個人；三處獎勵各一盞燈。 */
  crypt: {
    styles: ['names', 'coffin'],
    cabinets: ['server'],
    bays: { N: 4 },
    crown: { N: [c('ridge', -0.95, -0.1, 3), c('pipes', 0.1, 0.95, 8)], W: [c('stelae', -0.9, 0.9, 5)], E: [c('ridge', -0.9, 0.9, 3)], S: [c('ridge', 0, 0.9, 2.6)] },
    bareTowers: ['vault'],
    lamps: [{ dir: 'E', u: -6.4, y: 5.8, size: 1 }, { dir: 'N', u: -10.5, y: 3.2, size: 1 }, { dir: 'N', u: -5, y: 12.4, size: 1 }, { dir: 'E', u: 8, y: 9.4, size: 1 }, { dir: 'S', u: 5, y: 2.4 }],
    sign: { text: '請勿餵食', sub: '樣本會記得', pos: [3.4, 2.8, 10.8], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.onWall('iceWindow', 'N', 8, 6, { radius: 3.6, wide: 1, content: 'guard', depth: 0.5 }, { overhang: 5.5, beam: { length: 20, strength: 1.4 } });
    },
    ground(k) {
      k.ruin('disc', [-3.6, 0, 5], { radius: 2.4, damage: 0.35, live: false });
    },
  },
  /** 霜柱大廳：六根柱子裡封著六名守衛，全都面向中央的路。 */
  hall: {
    styles: ['frozen', 'coffin'],
    pier: 'plain',
    slim: ['pil--9--3', 'pil-9--3'],
    ruin: 0.3,
    crownRuin: 0.35,
    crown: { N: [c('pipes', -1, -0.4, 13), c('stelae', -0.35, 0.35, 8), c('pipes', 0.4, 1, 13)], W: [c('pipes', -0.9, 0.9, 6)], E: [c('pipes', -0.9, 0.9, 6)], S: [c('ridge', -0.9, 0.9, 3)] },
    rubble: 0.5,
    lamps: [{ dir: 'S', u: -10, y: 2.4 }, { dir: 'S', u: 10, y: 2.4 }, { dir: 'W', u: -17.6, y: 5.6 }, { dir: 'E', u: -17.6, y: 5.6 }],
    sign: { text: '守衛換班', sub: '還要三千年', pos: [-6.6, 4.2, 22.8], yaw: 180, height: 0.55, color: SIGN.plain },
    hero(k) {
      for (const z of [15, 6, -3]) for (const s of [-1, 1]) k.ruin('iceNiche', [s * 8, 0.6, z], { width: 1.9, height: 7.4, content: 'guard' }, { yaw: -s * 90 });
      k.onWall('sleepEye', 'N', 0, 19, { width: 13, open: 0.12, tears: 4, depth: 1.4 }, { overhang: 13, beam: { length: 34, strength: 1.4 } });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 8], { width: 6.4, length: 26, damage: 0.15 });
      k.ruin('disc', [0, 3, -16.4], { radius: 3.6, damage: 0.05, live: true });
    },
  },
};

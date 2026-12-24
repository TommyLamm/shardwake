// 晴空市區每間房的外觀設定（M7-09）：主角、天際線、地面、立面的順序與唯一的一面看板。通則（牆面分格、平台、掩體……）在 theme.ts。
// 一間房只要：hero 放主角、ground 放地面圖案、crown 排出四面牆頂；其餘有預設值。主角之間不重複輪廓：
// 斷拱、巨柱、環鰭、環門、日晷、神龕、拱腹、牆中神像、泊環、渾天儀、裂鐘、星圖、巨門、船塢、牆上的神首、連拱、方位石、隊伍、
// 斷環碑、水閘、貨櫃山、日盤、塔頂環、石足、攀牆的手、盤旋航跡、圓庫門、無頭守衛（天穹廣場 = 斜插的星盤環）。
import type { Vec3Tuple } from '@/world/LevelData';
import type { ConnectorDir } from '@/world/rooms/RoomFormat';
import { SIGN, type RoomKit } from '@/world/rooms/RoomKit';

export interface CrownSpec {
  /** 沿面的範圍（−1…1，佔半長的比例）。 */
  at: readonly [number, number];
  /** wall 斷牆／slab 外露樓板／merlon 城垛／rebar 鋼筋／arcade 連續拱／tower 轉角鐘樓。 */
  kind: 'wall' | 'slab' | 'merlon' | 'rebar' | 'arcade' | 'tower';
  height: number;
  /** 比房間的破碎度多（少）多少。 */
  ruin?: number;
  /** 鐘樓的平面邊長。 */
  size?: number;
}

export interface SkySign {
  text: string;
  sub?: string;
  pos: Vec3Tuple;
  yaw: number;
  height: number;
  color?: number;
}

export interface SkyLook {
  /** 立面的樣式順序（window／relief／patched／lattice／plain）；shift = 從第幾個開始、掩體樣式也跟著錯開。 */
  styles: readonly ('window' | 'relief' | 'patched' | 'lattice' | 'plain')[];
  /** 個別牆面改用自己的樣式（主角掛在那面牆上時留白）。 */
  wallStyles?: Partial<Record<ConnectorDir, SkyLook['styles']>>;
  /** 個別牆面分幾格（主角掛在正中央時要奇數格，束柱才不會穿過去）。 */
  bays?: Partial<Record<ConnectorDir, number>>;
  shift?: number;
  ruin?: number;
  crownRuin?: number;
  crown: Partial<Record<ConnectorDir, readonly CrownSpec[]>>;
  pier?: 'cluster' | 'plain' | 'live';
  column?: 'fluted' | 'poly' | 'cluster';
  /** 門楣整條發亮的連接點（南北門與大門一定亮）。 */
  main?: readonly string[];
  cabinets?: readonly ('shelf' | 'crate')[];
  /** 碎石與草叢的倍率。 */
  rubble?: number;
  grass?: number;
  vines?: readonly { dir: ConnectorDir; u: number; y?: number; width: number; length: number }[];
  /** 外衣要薄一點的方柱（擋到抓鉤點視線的那根）。 */
  slim?: readonly string[];
  /** 頂上不加鐘樓的塔（主角另外放）。 */
  bareTowers?: readonly string[];
  sign?: SkySign;
  hero(k: RoomKit): void;
  ground(k: RoomKit): void;
}

const c = (kind: CrownSpec['kind'], a: number, b: number, height: number, o: Pick<CrownSpec, 'ruin' | 'size'> = {}): CrownSpec => ({ at: [a, b], kind, height, ...o });
/** 放射的裂縫：從 (x, z) 往外 n 條。 */
function cracks(k: RoomKit, x: number, z: number, r: number, n: number, len: number, turn = 0): void {
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * 360;
    const rad = (a * Math.PI) / 180;
    const d = r + len / 2;
    k.ruin('crack', [x + Math.cos(rad) * d, 0.02, z - Math.sin(rad) * d], { length: len, width: 0.24, branches: 3 }, { yaw: a });
  }
}

export const SKY_LOOKS: Readonly<Record<string, SkyLook>> = {
  /** 抵達平台：北門上方的半座斷拱框住持環者（遠景對準這扇門，見 vista/levels.ts）。 */
  entry: {
    styles: ['window', 'relief', 'patched'],
    crown: {
      N: [c('wall', -1, -0.66, 4.5), c('wall', 0.66, 1, 6.5)],
      W: [c('arcade', -0.9, 0.1, 8.5), c('slab', 0.35, 0.95, 5)],
      E: [c('merlon', -0.95, 0.2, 2.4), c('wall', 0.3, 1, 4)],
      S: [c('wall', -0.6, 0.7, 3)],
    },
    grass: 1.2,
    vines: [{ dir: 'W', u: 13.5, width: 5, length: 8 }, { dir: 'E', u: -17, width: 4, length: 7 }],
    sign: { text: '淨水三升', sub: '一人一日・請排隊', pos: [14.85, 3.4, -16.6], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.arch([0, k.H, -k.hz + 1.1], { span: 17, leg: 3.2, thick: 2, depth: 1.9, state: 'broken', gap: 66, stones: 15 }, { beam: { length: 34, strength: 1.3 } });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, -8.4], { width: 6, length: 20, damage: 0.35 });
      k.ruin('disc', [0, 1.5, 12.6], { radius: 3.6, damage: 0.2, live: true });
      cracks(k, -1, 1, 1.4, 3, 6, 20);
    },
  },
  /** 天橋下街道：東側一排只剩半截的巨柱（托在牆上），西側整面留給跑牆。 */
  street: {
    styles: ['plain', 'window', 'plain', 'relief'],
    crown: { W: [c('merlon', -0.9, -0.1, 2.6), c('wall', 0.05, 0.9, 5)], S: [c('rebar', -0.7, 0.7, 2)], N: [c('slab', -0.9, 0.9, 5.5)] },
    rubble: 1.6,
    vines: [{ dir: 'W', u: -19.6, width: 2.4, length: 9 }, { dir: 'W', u: 19.6, width: 2.4, length: 7 }],
    sign: { text: '橋下住戶', sub: '往二樓敲三下', pos: [6.85, 5.2, 11.6], yaw: -90, height: 0.55, color: SIGN.main },
    hero(k) {
      const tall = [22, 15, 24, 12, 19];
      [-17.2, -11, 3.6, 10, 16.6].forEach((z, i) => k.column([5.95, 7.4, z], { height: tall[i]!, dia: 2, state: i === 1 || i === 3 ? 'broken' : 'whole', breakAt: 0.72, taper: 0.06, corbel: true }, { overhang: 5.4 }));
    },
    ground(k) {
      k.ruin('wayFloor', [-1, 0, 0], { width: 4.6, length: 38, damage: 0.55 });
      cracks(k, 0, 7, 1, 3, 6, 50);
    },
  },
  /** 轉角拱廊：半圈石環從轉角的大樓裡伸出來。 */
  bend: {
    styles: ['relief', 'window', 'patched'],
    main: ['e'],
    crown: { N: [c('arcade', -0.55, 0.95, 7)], W: [c('wall', -1, 0.15, 6), c('merlon', 0.25, 0.95, 2.4)], S: [c('wall', -1, 0.1, 4)], E: [c('slab', -0.95, -0.1, 6)] },
    bareTowers: ['block'],
    vines: [{ dir: 'W', u: 9, width: 5, length: 8 }],
    sign: { text: '補鞋・補燈', sub: '拱廊第三格', pos: [4.6, 4.2, -12.85], yaw: 0, height: 0.6, color: SIGN.main },
    hero(k) {
      k.ruin('ring', [-1, 10.6, -1], { radius: 5.2, width: 1.25, depth: 0.95, from: -72, to: 100, ticks: 60 }, { yaw: 135, overhang: 3 });
      k.ruin('spandrel', [6, 3.5, -10.1], { length: 13.6, height: 1.38, bays: 5, depth: 0.3 }, { overhang: 3 });
    },
    ground(k) {
      k.ruin('disc', [-5.4, 0, 0.6], { radius: 3.4, damage: 0.3, live: true });
      k.ruin('wayFloor', [4.2, 0, -5.6], { width: 4, length: 13, damage: 0.4 }, { yaw: 90 });
    },
  },
  /** 懸浮軌道橋：階頂的巨環門框，軌道從環裡穿過去。 */
  railway: {
    styles: ['window', 'plain'],
    shift: 1,
    crown: { N: [c('wall', -1, -0.86, 9), c('wall', 0.86, 1, 7)], W: [c('arcade', -0.35, 0.6, 9)], E: [c('slab', -0.2, 0.75, 6.5)], S: [c('merlon', -0.9, 0.9, 2.6)] },
    vines: [{ dir: 'E', u: 17.6, width: 3.4, length: 10 }],
    sign: { text: '末班車', sub: '已開走', pos: [-8.85, 3.2, 15.2], yaw: 90, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.ruin('ring', [0, 11.2, -k.hz + 1.72], { radius: 7.4, width: 1.6, depth: 1.36, from: 1, to: 179, ticks: 72 }, { overhang: 9 });
      // 坡道上方兩道環：一路套到階頂的門框。
      for (const [z, from, to] of [[-7.4, 8, 180], [6.6, 0, 128]] as const) k.ruin('ring', [0, 9.4, z], { radius: 8, width: 1.3, depth: 1.1, from, to, ticks: 60 }, { overhang: 8 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 14], { width: 6, length: 11, damage: 0.4 });
      k.ruin('wayFloor', [0, 6, -14.4], { width: 6, length: 11, damage: 0.2 });
    },
  },
  /** 噴泉小廣場：中央大日晷，指針斷了一半。 */
  fountain: {
    styles: ['relief', 'window', 'lattice'],
    crown: { N: [c('arcade', -0.95, -0.25, 7.5), c('wall', 0.2, 0.95, 4)], E: [c('wall', -1, 0.2, 5.5), c('rebar', 0.25, 0.9, 2)], S: [c('merlon', -0.9, 0.3, 2.4)], W: [c('slab', -0.1, 0.9, 6)] },
    grass: 1.4,
    vines: [{ dir: 'E', u: 13, width: 3.4, length: 8 }, { dir: 'W', u: 13.6, width: 2.4, length: 6 }],
    sign: { text: '洗衣日', sub: '逢三、逢六', pos: [-8.6, 4.4, 1.86], yaw: 180, height: 0.55, color: SIGN.plain },
    hero(k) {
      k.column([0, 3.2, 0], { height: 2.7, dia: 0.64, patched: false }, { overhang: 3 });
      k.ruin('sundial', [0, 6.5, 0], { radius: 2.8, tilt: 38 }, { overhang: 3 });
    },
    ground(k) {
      k.ruin('starFloor', [0, 0, 0], { radius: 14, inner: 7.4, damage: 0.45 });
      cracks(k, 0, 0, 7.4, 4, 6, 20);
    },
  },
  /** 市集騎樓：每座攤位頂上一座空神龕。 */
  market: {
    styles: ['patched', 'window', 'relief', 'lattice'],
    main: ['e'],
    crown: { E: [c('arcade', -0.2, 0.9, 7)], W: [c('wall', -0.95, -0.2, 4.5), c('slab', 0, 0.8, 7)], N: [c('merlon', -0.95, 0.2, 2.6), c('wall', 0.3, 1, 5)], S: [c('rebar', -0.8, 0.8, 1.8)] },
    rubble: 1.3,
    vines: [{ dir: 'W', u: -13, width: 5, length: 9 }],
    sign: { text: '熱湯麵', sub: '自備碗', pos: [6, 1.75, -0.36], yaw: 0, height: 0.4, color: SIGN.main },
    hero(k) {
      for (const x of [-1, 6]) for (const z of [-10, -1, 8]) {
        // 攤位的柱子上架一根石樑，神龕立在樑上；前後垂著褪色的布幔。
        k.deco(null, 'templeTrim', [x - 1.62, 2.5, z - 0.66], [x + 1.62, 3.04, z - 0.28]);
        // 南邊第一攤的神龕早就倒了（擋到北側抓鉤點的視線）。
        if (x < 0 && z > 0) continue;
        k.ruin('shrine', [x, 3.02, z - 0.47], { width: 2.5, height: 3.5 }, { overhang: 3 });
        k.ruin('banner', [x + (z < 0 ? 0.3 : -0.4), 2.62, z - 0.2], { width: 1.9, length: 0.9, tear: 0.6 }, { minor: z === -1 });
      }
    },
    ground(k) {
      k.ruin('wayFloor', [2.5, 0, 0], { width: 3.4, length: 32, damage: 0.5 });
      cracks(k, 2.5, 3.5, 1.5, 3, 5, 10);
    },
  },
  /** 高架匝道：匝道與車道下方的三連拱；北牆頂是整排水道橋。 */
  overpass: {
    styles: ['window', 'lattice', 'relief'],
    main: ['w', 'e'],
    crown: { N: [c('arcade', -0.97, 0.97, 9.5, { ruin: -0.15 })], S: [c('wall', -0.95, -0.4, 4), c('merlon', 0, 0.9, 2.4)], W: [c('slab', -0.9, 0.2, 5)], E: [c('rebar', 0.1, 0.9, 2)] },
    column: 'cluster',
    vines: [{ dir: 'S', u: 0, width: 3, length: 9 }],
    sign: { text: '橋下有熊', sub: '其實是發電機', pos: [16.85, 2.6, 8.4], yaw: -90, height: 0.5, color: SIGN.warn },
    hero(k) {
      for (const z of [0.8, -8.8]) k.ruin('spandrel', [9.5, 3.5, z], { length: 15, height: 1.68, bays: 3, depth: 0.55 }, { overhang: 3 });
    },
    ground(k) {
      k.ruin('wayFloor', [9.6, 0, -4], { width: 5.6, length: 14, damage: 0.3, style: 'flow' }, { yaw: 90 });
      k.ruin('disc', [-13.6, 0, 4], { radius: 2.8, damage: 0.35, live: false });
      cracks(k, -4, 7, 1, 4, 7, 15);
    },
  },
  /** 玻璃峽谷：谷底盡頭，兩尊神像從北牆裡走出來。 */
  canyon: {
    styles: ['relief', 'lattice', 'relief', 'patched'],
    crown: {
      N: [c('wall', -1, -0.72, 8), c('rebar', -0.3, 0.3, 2), c('wall', 0.72, 1, 6)],
      W: [c('slab', -0.95, -0.45, 9), c('arcade', -0.35, 0.35, 10), c('wall', 0.45, 0.95, 6)],
      E: [c('wall', -0.9, -0.3, 7), c('merlon', -0.2, 0.25, 2.8), c('slab', 0.35, 0.95, 10)],
      S: [c('arcade', -0.95, -0.35, 7), c('wall', 0.4, 1, 5)],
    },
    rubble: 1.2,
    vines: [{ dir: 'W', u: 21, width: 6, length: 9 }, { dir: 'E', u: 27, width: 5, length: 11 }, { dir: 'W', u: -28, width: 4, length: 12 }],
    sign: { text: '橋面勿跳', sub: '第 11 次警告', pos: [-20.85, 8.6, -4], yaw: 90, height: 0.7, color: SIGN.warn },
    hero(k) {
      for (const s of [-1, 1]) k.ruin('wallGod', [s * 10.7, 4.8, -k.hz + 1.02], { size: 25, turn: -s * 25, out: 0.85, detail: 1 }, { overhang: 3 });
    },
    ground(k) {
      k.ruin('wayFloor', [-4.6, 0, 0], { width: 4.4, length: 56, damage: 0.55 });
      k.ruin('wayFloor', [4.6, 0, 2], { width: 4.4, length: 52, damage: 0.7 });
      cracks(k, 0, -17, 1.5, 4, 7, 20);
    },
  },
  /** 環線車站：東端立著泊環，列車從環中穿過；頭頂是塌了一半的筒拱。 */
  station: {
    styles: ['window', 'patched', 'relief'],
    crown: { N: [c('wall', -0.95, -0.55, 6), c('slab', 0.3, 0.95, 7)], S: [c('arcade', -0.95, -0.25, 7), c('wall', 0.35, 0.95, 5)], W: [c('wall', -0.95, -0.4, 8), c('rebar', -0.3, 0.3, 2.2), c('wall', 0.4, 0.95, 5)], E: [c('merlon', -0.95, -0.45, 3), c('wall', 0.5, 0.95, 7)] },
    column: 'poly',
    sign: { text: '請勿在月台煮飯', sub: '站務室', pos: [-24.65, 5.2, 10], yaw: 90, height: 0.6, color: SIGN.main },
    vines: [{ dir: 'S', u: 21, width: 5, length: 11 }, { dir: 'N', u: 12, width: 6, length: 12 }],
    hero(k) {
      k.ruin('ring', [k.hx - 1.76, 5.75, 0], { radius: 7.6, width: 1.6, depth: 1.4, from: -7, to: 187, ticks: 84 }, { yaw: 90, overhang: 3 });
      k.ruinBarrel([-6, k.H + 0.85, 0], { radius: 13, length: 34, ruin: 0.9 }, { yaw: 90, beam: { length: 30, strength: 1.2 } });
    },
    ground(k) {
      k.ruin('disc', [20.4, 0.0, 0], { radius: 3.4, damage: 0.25, live: true });
      k.ruin('wayFloor', [0, 0, 19], { width: 5, length: 40, damage: 0.5 }, { yaw: 90 });
      cracks(k, -20, 0, 0.5, 3, 5, 60);
    },
  },
  /** 中庭垂直井：井中央的渾天儀，內環慢慢轉動；光從頂端的圓孔落下。 */
  atrium: {
    styles: ['window', 'relief'],
    main: ['e'],
    crown: { N: [c('wall', -0.95, 0, 4)], E: [c('merlon', -0.9, 0.9, 2.4)], S: [c('wall', 0, 0.95, 3)], W: [c('slab', -0.6, 0.6, 5)] },
    rubble: 0.6,
    sign: { text: '夜裡看星', sub: '請關手電', pos: [-10.85, 3.4, 6.6], yaw: 90, height: 0.55, color: SIGN.accent },
    hero(k) {
      k.ruin('armillary', [0, 17.2, 0], { radius: 4.3, hang: 0, stem: 0, guy: 10.6 }, { overhang: 11 });
      k.ruinDome([0, k.H + 0.6, 0], { radius: 9.6, rise: 0.75, ribs: 12, gap: 100, face: 150 }, { beam: { length: 34, strength: 1.4 } });
    },
    ground(k) {
      k.ruin('disc', [0, 0, 0], { radius: 5.6, damage: 0.2, live: true });
    },
  },
  /** 塔樓天井：垂吊的巨鐘，鐘身裂開。 */
  well: {
    styles: ['patched', 'window'],
    crown: { N: [c('tower', -1, -0.5, 12, { size: 5.5 })], S: [c('tower', 0.5, 1, 10, { size: 5.5 }), c('wall', -0.9, 0.2, 3.5)], E: [c('wall', -0.9, 0.1, 5)], W: [c('rebar', -0.2, 0.9, 2)] },
    bareTowers: ['core'],
    rubble: 0.8,
    sign: { text: '打鐘的人走了', sub: '別敲', pos: [-8.85, 3.2, 9.6], yaw: 90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.ruin('bell', [0, 20.2, 1], { radius: 2.9, height: 5.2, chain: 9 }, { overhang: 17 });
    },
    ground(k) {
      k.ruin('disc', [0, 0, 7.2], { radius: 3.2, damage: 0.35, live: false });
      cracks(k, 0, 5, 2.4, 4, 3.6, 30);
    },
  },
  /** 樓頂溫室寶庫：北牆的圓形星圖，寶箱就在圖的正前方。 */
  vault: {
    styles: ['window', 'lattice'],
    bays: { N: 3 },
    crown: { N: [c('wall', -0.95, -0.5, 4), c('wall', 0.5, 0.95, 5)], W: [c('merlon', -0.9, 0.9, 2.2)], E: [c('slab', -0.9, 0.2, 4.5)], S: [c('rebar', -0.8, 0.8, 1.6)] },
    grass: 2.2,
    rubble: 1.2,
    bareTowers: ['shed'],
    vines: [{ dir: 'E', u: -8, width: 5, length: 10 }, { dir: 'S', u: 8, width: 4, length: 8 }, { dir: 'N', u: -9, width: 3, length: 8 }],
    sign: { text: '澆水輪值', sub: '今天：沒有人', pos: [-10.6, 3.4, 10.4], yaw: 90, height: 0.5, color: SIGN.main },
    hero(k) {
      k.onWall('starChart', 'N', 0, 3.98, { radius: 3.45, depth: 0.19, live: true });
      k.ruinDome([0, k.H + 0.5, -1], { radius: 9.4, rise: 0.6, ribs: 14, gap: 150, face: 170 }, { beam: { length: 24, strength: 1.5 } });
    },
    ground(k) {
      k.ruin('disc', [0, 0, -1.2], { radius: 2.6, damage: 0.3, live: false });
      k.ruin('wayFloor', [0, 0, 8.4], { width: 3.6, length: 8, damage: 0.45 });
    },
  },
  /** 守門者前廳：十三公尺高的巨門，兩側各一尊持環者的小像。 */
  antechamber: {
    styles: ['relief', 'window'],
    ruin: 0.35,
    crownRuin: 0.4,
    pier: 'live',
    crown: {
      N: [c('tower', -1, -0.6, 15, { size: 7 }), c('arcade', -0.52, 0.52, 8, { ruin: -0.2 }), c('tower', 0.6, 1, 15, { size: 7 })],
      W: [c('arcade', -0.55, 0.9, 7)], E: [c('arcade', -0.55, 0.9, 7)], S: [c('wall', -0.9, 0.9, 3.5)],
    },
    rubble: 0.5,
    grass: 0.4,
    sign: { text: '前面不要去', sub: '真的', pos: [14.2, 2.4, 18.86], yaw: 180, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.onWall('portico', 'N', 0, 3, { width: 13.4, height: 11.2, broken: false });
      k.onWall('starChart', 'N', 0, 22.6, { radius: 3.4, depth: 0.28, live: true, rays: 24 });
      for (const s of [-1, 1]) k.ruin('wallGod', [s * 12.7, 7, -k.hz + 1.02], { size: 13, turn: -s * 15, out: 0.9, detail: 1 }, { overhang: 6 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 8.6], { width: 7, length: 20, damage: 0.15 });
      k.ruin('disc', [0, 3, -13], { radius: 4.2, damage: 0.05, live: true });
    },
  },
  /** 環港機庫：運輸艇停在石造船塢，艇首對著東牆的環門。 */
  hangar: {
    styles: ['patched', 'window', 'lattice'],
    crown: { N: [c('slab', -0.95, -0.3, 6), c('wall', 0, 0.95, 4)], S: [c('arcade', -0.8, 0.8, 7)], E: [c('wall', -1, 0.9, 5)], W: [c('merlon', -0.9, 0.9, 2.6)] },
    main: ['e'],
    sign: { text: '七號泊位', sub: '欠費 6,205 天', pos: [-9.6, 1.9, 8.9], yaw: 180, height: 0.6, color: SIGN.warn },
    vines: [{ dir: 'W', u: 12, width: 5, length: 8 }],
    hero(k) {
      k.ruin('ring', [k.hx - 1.56, 9.6, 1.6], { radius: 5.6, width: 1.25, depth: 1.05, from: 0, to: 360, ticks: 60 }, { yaw: 90, overhang: 3 });
    },
    ground(k) {
      // 船塢的塢線：艇身兩側各一條。
      for (const z of [-7.4, 1.5]) k.ruin('wayFloor', [4, 0, z], { width: 2, length: 22, damage: 0.35 }, { yaw: 90 });
      cracks(k, 3, -3, 5, 3, 6, 200);
    },
  },
  /** 雲梯觀景台：北面的神首從牆裡探出來俯視平台，遠景的持環者在他上方的天空（對準北門）。 */
  overlook: {
    styles: ['window', 'relief'],
    crown: {
      N: [c('tower', -1, -0.7, 13, { size: 6 }), c('tower', 0.7, 1, 11, { size: 6 })],
      W: [c('wall', -0.9, 0.1, 5), c('rebar', 0.2, 0.9, 2)], E: [c('slab', -0.8, 0.1, 6)], S: [c('arcade', -0.9, 0.9, 7.5)],
    },
    vines: [{ dir: 'W', u: 10, width: 4, length: 9 }],
    sign: { text: '看守人：請假', sub: '望遠鏡自行使用', pos: [-6.4, 7.6, 14.86], yaw: 180, height: 0.55, color: SIGN.plain },
    hero(k) {
      // 持環者的頭與肩從北牆裡探出來，隔著空地和看台對望。
      k.ruin('wallGod', [0, 14, -k.hz + 1.02], { size: 10.5, turn: 0, out: 0.8, detail: 1, bust: true }, { overhang: 9 });
      k.ruin('disc', [0, 6, 9.4], { radius: 4.3, damage: 0.15, live: true });
    },
    ground(k) {
      k.ruin('starFloor', [0, 0, -4], { radius: 10.6, inner: 5, damage: 0.5 });
    },
  },
  /** 拱柱長廊：兩排環柱與一道接一道的半圓拱。 */
  colonnade: {
    styles: ['plain', 'relief'],
    pier: 'cluster',
    crown: { W: [c('arcade', -0.95, 0.3, 8), c('wall', 0.4, 0.95, 4)], E: [c('wall', -0.95, -0.35, 5), c('arcade', -0.2, 0.95, 6.5)], N: [c('rebar', -0.9, 0.9, 2)], S: [c('merlon', -0.9, 0.9, 2.4)] },
    rubble: 1.2,
    sign: { text: '安靜', sub: '有人在睡', pos: [-8.85, 2.6, 17.6], yaw: 90, height: 0.6, color: SIGN.accent },
    hero(k) {
      for (const z of [15, 8, 1]) k.ruin('spandrel', [0, 7.05, z], { length: 8.7, height: 4.65, bays: 1, depth: 0.75 }, { overhang: 6.5 });
      for (const z of [15, 8, 1, -5]) for (const s of [-1, 1]) if (!(s > 0 && z === -5)) k.ruin('spandrel', [s * 7.35, 9.6, z], { length: 3.35, height: 2.1, bays: 1, depth: 0.6 }, { overhang: 9 });
      k.arch([4, k.H, -k.hz + 1], { span: 7, leg: 1.6, thick: 1.1, depth: 1.5, state: 'whole' }, { beam: { length: 30, strength: 1.6 } });
    },
    ground(k) {
      k.ruin('wayFloor', [-0.6, 0, 6], { width: 5.6, length: 30, damage: 0.3 });
    },
  },
  /** 雙層路口：交會處上方懸著刻了四方字形的方位石。 */
  cross: {
    styles: ['window', 'patched', 'relief'],
    main: ['e', 'w'],
    crown: { N: [c('wall', -0.95, -0.4, 5), c('tower', 0.55, 1, 11, { size: 5.5 })], S: [c('arcade', -0.9, 0, 6.5)], E: [c('merlon', -0.9, 0.9, 2.4)], W: [c('slab', -0.9, 0.3, 5), c('rebar', 0.35, 0.9, 1.8)] },
    sign: { text: '下層塌了', sub: '走上面', pos: [-11.6, 3, -14.85], yaw: 0, height: 0.6, color: SIGN.warn },
    vines: [{ dir: 'S', u: 9.5, width: 5, length: 7 }],
    hero(k) {
      k.ruin('waystone', [0, 11.6, 0], { radius: 1.8, height: 5.6, chain: 9.6 }, { overhang: 8 });
      for (const s of [-1, 1]) k.ruin('spandrel', [s * 9, 3.52, s * 3.66], { length: 6, height: 2.2, bays: 1, depth: 0.5 }, { overhang: 3 });
    },
    ground(k) {
      k.ruin('disc', [0, 0, 0], { radius: 3.8, damage: 0.35, live: false });
      k.ruin('disc', [0, 6, 0], { radius: 2.6, damage: 0.1, live: true });
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 9.6], { width: 4, length: 10, damage: 0.4 });
    },
  },
  /** 天階：西牆一整面往下走的朝聖隊伍，和玩家同方向。 */
  descent: {
    styles: ['window', 'plain'],
    wallStyles: { W: ['plain'] },
    ruin: 0.4,
    crown: { W: [c('merlon', -0.95, 0.95, 2.6)], E: [c('arcade', -0.9, -0.1, 7), c('wall', 0, 0.9, 5)], S: [c('wall', -0.9, 0.9, 6)], N: [c('slab', -0.9, 0.9, 5)] },
    rubble: 0.8,
    sign: { text: '共 214 階', sub: '膝蓋自負', pos: [8.85, 11.2, 21.6], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.onWall('frieze', 'W', 23.6, 16, { length: 46, height: 8.6, drop: 7.6, steps: 7 });
      for (const [x, y, z] of [[-8.2, 4.5, 3.2], [8.2, 4.5, 12.2]] as const) k.ruin('lantern', [x, y + 7.4, z], {}, { overhang: 6 });
    },
    ground(k) {
      k.ruin('disc', [0, 9, 19.4], { radius: 3.6, damage: 0.2, live: true });
      k.ruin('wayFloor', [1.6, 0, -19.6], { width: 5, length: 9, damage: 0.4 });
    },
  },
  /** 紀念碑廣場：方台上的斷環紀念碑。 */
  mound: {
    styles: ['relief', 'patched', 'window'],
    shift: 1,
    crown: { N: [c('arcade', -0.35, 0.95, 7.5)], S: [c('wall', -0.95, -0.2, 5), c('merlon', 0, 0.9, 2.6)], E: [c('slab', -0.95, 0, 6), c('wall', 0.15, 0.9, 3.5)], W: [c('wall', -0.5, 0.95, 5.5)] },
    grass: 1.4,
    sign: { text: '建城百年', sub: '蛋糕已分完', pos: [-12, 4.4, 8.86], yaw: 180, height: 0.55, color: SIGN.main },
    vines: [{ dir: 'E', u: 12, width: 5, length: 9 }],
    hero(k) {
      k.ruin('ring', [0, 11.2, 0], { radius: 3.3, width: 1, depth: 0.85, from: -15, to: 279, ticks: 48 }, { yaw: 20, overhang: 6 });
    },
    ground(k) {
      k.ruin('starFloor', [0, 0, 0], { radius: 15.4, inner: 9.6, damage: 0.4 });
      cracks(k, 0, 0, 9.4, 4, 6, 45);
    },
  },
  /** 河岸街：西半邊是乾涸的水道，水閘倒在斷裂的堤岸上。 */
  split: {
    styles: ['lattice', 'window', 'relief'],
    crown: { W: [c('wall', -0.95, -0.3, 6), c('rebar', -0.2, 0.3, 2), c('wall', 0.4, 0.95, 4)], E: [c('arcade', -0.9, 0.5, 7)], N: [c('slab', -0.9, 0, 5)], S: [c('wall', 0.1, 0.95, 4)] },
    grass: 1.8,
    sign: { text: '禁止捕魚', sub: '早就沒有魚', pos: [-14.85, 3, 14.4], yaw: 90, height: 0.6, color: SIGN.warn },
    vines: [{ dir: 'E', u: 10, width: 6, length: 9 }],
    hero(k) {
      k.ruin('sluice', [2, 8.1, 1.4], { width: 7, height: 6.4 }, { rot: [0, 90, 24], overhang: 3 });
    },
    ground(k) {
      k.ruin('wayFloor', [-6.6, 0, -0.5], { width: 8, length: 31, damage: 0.35, style: 'flow' });
      cracks(k, -6, 4, 1, 4, 6, 70);
    },
  },
  /** 貨運中轉站：石櫃與貨櫃交錯，北牆頂上堆著一座貨櫃山。 */
  stacks: {
    styles: ['patched', 'lattice', 'window'],
    main: ['w', 'e'],
    cabinets: ['crate', 'shelf'],
    crown: { S: [c('wall', -0.95, 0.2, 4)], E: [c('wall', -0.2, 0.95, 5)], W: [c('merlon', -0.9, 0.9, 2.6)] },
    sign: { text: '貨架勿睡', sub: '夜班組長', pos: [-13.6, 6.4, -14.85], yaw: 0, height: 0.6, color: SIGN.warn },
    hero(k) {
      // 貨櫃山：都在牆頂以上，底層壓著牆、上層往房裡探出來。
      const z = -k.hz + 1.5;
      const S = 1.45;
      const list: [number, number, number, number, 'crate' | 'shelf'][] = [
        [-12.6, 0, 0, 0, 'crate'], [-5.4, 0, 0.15, 2, 'shelf'], [2, 0, 0, -2, 'crate'], [9.4, 0, 0.2, 1, 'crate'],
        [-9.2, 1, 0.5, 4, 'crate'], [-1.6, 1, 0.3, -3, 'crate'], [5.6, 1, 0.6, 5, 'shelf'],
        [-5.2, 2, 0.5, -6, 'crate'], [2.6, 2, 0.8, 8, 'crate'], [-2, 3, 0.7, 14, 'crate'],
      ];
      for (const [x, lv, dz, yaw, style] of list) k.ruin('cabinet', [x, k.H + lv * 2.62 * S, z + dz], { width: 4.8, depth: 1.7, height: 2.6, style }, { yaw, scale: S });
    },
    ground(k) {
      // 編號的停放格。
      for (const [x, z] of [[-10, -1.8], [8.6, -8.6], [-4, 11.4]] as const) k.ruin('wayFloor', [x, 0, z], { width: 3, length: 8, damage: 0.5 }, { yaw: 90 });
      cracks(k, 0, 0, 1, 4, 6, 25);
    },
  },
  /** 露天劇場：舞台後方的半圓背牆與日盤。 */
  theatre: {
    styles: ['relief', 'window', 'plain'],
    main: ['e'],
    crown: { N: [c('arcade', -0.2, 0.75, 9, { ruin: -0.1 })], S: [c('merlon', -0.9, 0.9, 2.8)], E: [c('wall', -0.95, 0.2, 5)], W: [c('wall', -0.6, 0.95, 6.5)] },
    sign: { text: '本日停演', sub: '演員走光了', pos: [-13.4, 3.2, -16.86], yaw: 0, height: 0.6, color: SIGN.main },
    vines: [{ dir: 'E', u: 14, width: 4, length: 9 }],
    hero(k) {
      k.onWall('starChart', 'N', 4.5, 9.3, { radius: 5.2, depth: 0.28, live: true, rays: 28 });
      for (const [x, w] of [[1.6, 2.2], [7.5, 1.8]] as const) k.ruin('banner', [x, 11.65, -12], { width: w, length: 3.6, tear: 0.7 }, { minor: x > 5 });
    },
    ground(k) {
      k.ruin('disc', [2, 0, -2.6], { radius: 5, damage: 0.35, live: false });
      k.ruin('disc', [4.5, 1.5, -14], { radius: 2.4, damage: 0.1, live: true });
    },
  },
  /** 鐘塔廣場：中央高塔繼續往上長，塔頂是一圈斷掉的環。 */
  spire: {
    styles: ['window', 'relief', 'patched', 'lattice'],
    shift: 2,
    crown: {
      N: [c('wall', -0.95, -0.35, 6), c('arcade', 0.3, 0.95, 8)], S: [c('slab', -0.95, -0.4, 7), c('merlon', 0.3, 0.9, 2.8)],
      W: [c('arcade', -0.2, 0.9, 9)], E: [c('wall', -0.95, 0, 7.5), c('rebar', 0.1, 0.8, 2.2)],
    },
    bareTowers: ['spire'],
    vines: [{ dir: 'W', u: 24, width: 5, length: 12 }, { dir: 'E', u: -6, width: 6, length: 11 }, { dir: 'S', u: 21, width: 6, length: 9 }],
    sign: { text: '市政廳搬走了', sub: '沒說搬去哪', pos: [6.4, 2.6, 9.0], yaw: 0, height: 0.7, color: SIGN.main },
    hero(k) {
      k.ruin('gatehead', [0, 25, 0], { size: 11.6, height: 16, open: 9.4, ruin: 0.35 }, { overhang: 25 });
      // 斷環貫穿塔身：兩側從 17 m 高伸出來，塔底與跑牆面照舊。
      k.ruin('ring', [0, 27, 0], { radius: 11.6, width: 2.2, depth: 1.8, from: -128, to: 166, ticks: 84 }, { overhang: 14 });
      // 塔的正反面各一面日盤（可跑的牆面上只凸出 0.18 m）。
      for (const s of [-1, 1]) k.ruin('starChart', [0, 19.6, s * 6], { radius: 3.5, depth: 0.15, live: true, rays: 24 }, { yaw: s < 0 ? 180 : 0 });
      // 環台底下的拱。
      for (const s of [-1, 1]) k.ruin('spandrel', [s * 6.4, 3.52, 9.6], { length: 6.6, height: 2.2, bays: 1, depth: 0.6 }, { overhang: 3 });
      for (const s of [-1, 1]) k.ruin('spandrel', [-9.6, 3.52, s * 6.2], { length: 7, height: 2.2, bays: 1, depth: 0.6 }, { yaw: 90, overhang: 3 });
    },
    ground(k) {
      k.ruin('starFloor', [0, 0, 0], { radius: 24, inner: 12.4, damage: 0.55 });
      cracks(k, 0, 0, 12, 5, 10, 33);
    },
  },
  /** 三階大道：盡頭的兩座塔上是持環者的石足。 */
  steps: {
    styles: ['relief', 'window', 'patched'],
    crown: {
      N: [c('wall', -1, -0.65, 5), c('wall', 0.65, 1, 6.5)], W: [c('arcade', -0.6, 0.15, 9), c('slab', 0.3, 0.9, 7)],
      E: [c('wall', -0.9, -0.3, 7), c('arcade', 0, 0.7, 8)], S: [c('merlon', -0.9, 0.9, 3)],
    },
    bareTowers: ['tower-w', 'tower-e'],
    vines: [{ dir: 'E', u: -8, width: 6, length: 10 }, { dir: 'W', u: -8, width: 5, length: 8 }],
    sign: { text: '排隊由此開始', sub: '隊伍 0 人', pos: [-20.6, 2.4, 30.86], yaw: 180, height: 0.7, color: SIGN.plain },
    hero(k) {
      for (const s of [-1, 1]) k.ruin('stoneFoot', [s * 9.5, 21, -21.2], { height: 14, side: s < 0 ? 'left' : 'right' }, { overhang: 20 });
    },
    ground(k) {
      k.ruin('disc', [0, 0, 17], { radius: 6.4, damage: 0.35, live: true });
      k.ruin('wayFloor', [0, 4.5, 0.2], { width: 7, length: 7, damage: 0.3 });
      k.ruin('wayFloor', [0, 9, -22], { width: 7, length: 15, damage: 0.25 });
      cracks(k, 0, 17, 6, 4, 8, 45);
    },
  },
  /** 雙塔橋：東西兩岸的牆頂各攀著一隻石手，底下是乾掉的河床。 */
  islands: {
    styles: ['window', 'lattice', 'relief', 'patched'],
    shift: 1,
    main: ['w', 'e'],
    crown: {
      N: [c('wall', -1, -0.86, 5), c('arcade', -0.28, 0.28, 8), c('wall', 0.88, 1, 6)], S: [c('slab', -0.95, -0.45, 8), c('merlon', -0.3, 0.3, 3), c('arcade', 0.4, 0.95, 7)],
      W: [c('wall', -0.95, -0.5, 5), c('wall', 0.6, 0.95, 4)], E: [c('wall', -0.95, -0.6, 6), c('rebar', 0.5, 0.95, 2)],
    },
    sign: { text: '兩岸換工', sub: '橋東會修燈', pos: [-30.85, 8.6, 9.4], yaw: 90, height: 0.6, color: SIGN.main },
    vines: [{ dir: 'S', u: 6, width: 6, length: 10 }, { dir: 'W', u: -16, width: 5, length: 11 }],
    hero(k) {
      k.ruin('wallGrip', [k.hx - 0.5, k.H, -2], { width: 21, drop: 14 }, { yaw: -90, overhang: 9, seed: 5 });
      k.ruin('wallGrip', [-k.hx + 0.5, k.H, 3], { width: 19, drop: 13 }, { yaw: 90, overhang: 9, seed: 8 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 0], { width: 11, length: 38, damage: 0.35, style: 'flow' });
      k.ruin('disc', [-24.4, 6, 1], { radius: 4.4, damage: 0.3, live: true });
      k.ruin('disc', [24.4, 6, -1], { radius: 4.4, damage: 0.4, live: false });
    },
  },
  /** 環塔天井：中央實心塔上刻著盤旋的航跡線，愈高愈亮。 */
  coil: {
    styles: ['plain', 'window'],
    main: ['e'],
    crown: { N: [c('wall', -0.9, 0.2, 5)], S: [c('merlon', -0.9, 0.9, 2.6)], W: [c('arcade', -0.8, 0.8, 7)], E: [c('rebar', -0.8, 0.8, 1.8)] },
    bareTowers: ['core'],
    rubble: 0.8,
    sign: { text: '數到四圈', sub: '就到了', pos: [-12.85, 3, 12.2 - 1.6], yaw: 90, height: 0.55, color: SIGN.accent },
    hero(k) {
      k.ruin('spiral', [0, 1.2, 0], { width: 11, height: 22.5, turns: 1.25, band: 1.3 });
      k.ruin('ring', [0, 32.4, 0], { radius: 8, width: 1.3, depth: 1, from: 15, to: 310, ticks: 60 }, { rot: [66, 0, 0], overhang: 28 });
      k.ruin('ring', [0, 34.6, 0], { radius: 5.2, width: 0.9, depth: 0.8, from: 80, to: 400, ticks: 48 }, { rot: [62, 40, 0], overhang: 28 });
    },
    ground(k) {
      k.ruin('starFloor', [0, 0, 0], { radius: 12.6, inner: 9.8, damage: 0.4 });
    },
  },
  /** 市立金庫：祭台後方半開的圓形石門。 */
  crypt: {
    styles: ['relief', 'patched'],
    ruin: 0.35,
    crown: { N: [c('wall', -0.95, 0, 4)], W: [c('slab', -0.8, 0.8, 5)], E: [c('merlon', -0.9, 0.9, 2.4)], S: [c('wall', 0, 0.95, 4)] },
    bareTowers: ['vault'],
    rubble: 0.7,
    sign: { text: '提款請抽號', sub: '目前 0001 號', pos: [2.4, 2.8, 10.86], yaw: 180, height: 0.55, color: SIGN.main },
    hero(k) {
      k.onWall('vaultDoor', 'N', 8, 9.35, { radius: 2.72, open: 58 }, { overhang: 6 });
      k.arch([8, k.H + 0.1, -k.hz + 1.1], { span: 8, leg: 1.5, thick: 1.2, depth: 1.8, state: 'broken', gap: 50 }, { beam: { length: 26, strength: 1.5 } });
    },
    ground(k) {
      k.ruin('disc', [-6.4, 0, 5.4], { radius: 3, damage: 0.25, live: false });
      k.ruin('disc', [8, 3, -5.6], { radius: 2.4, damage: 0.1, live: true });
    },
  },
  /** 守衛長廊：三對高柱之間站著六尊無頭的守衛，盡頭是和守門者前廳同一式的巨門。 */
  hall: {
    styles: ['plain'],
    slim: ['pil-9--3'],
    ruin: 0.35,
    crownRuin: 0.45,
    pier: 'live',
    crown: { N: [c('arcade', -0.9, 0.9, 9, { ruin: -0.2 })], W: [c('wall', -0.9, -0.2, 6), c('slab', 0, 0.9, 5)], E: [c('merlon', -0.9, 0.1, 2.8), c('wall', 0.2, 0.9, 5)], S: [c('tower', -1, -0.5, 12, { size: 6 }), c('tower', 0.5, 1, 12, { size: 6 })] },
    grass: 0.4,
    rubble: 0.6,
    sign: { text: '頭不是我們拿的', pos: [-14.85, 2.8, 21.2], yaw: 90, height: 0.6, color: SIGN.plain },
    hero(k) {
      for (const z of [10.5, 1.5, -7.6]) {
        k.onWall('guard', 'W', z, 11.4, { height: 6.4, held: z > 5 ? 'staff' : 'shield' }, { overhang: 9.6 });
        k.onWall('guard', 'E', z, 11.4, { height: 6.4, held: z > 5 ? 'shield' : 'staff' }, { overhang: 9.6 });
      }
      k.onWall('portico', 'N', 0, 3, { width: 13.4, height: 11.2, broken: true });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 8], { width: 7, length: 28, damage: 0.15 });
      k.ruin('disc', [0, 3, -17], { radius: 3.8, damage: 0.05, live: true });
    },
  },
};

// 穹頂花園每間房的外觀設定（M7-12）：主角、天際線、地面、立面的順序、巨根與唯一的一面看板。通則在 theme.ts。
// 主角之間不重複輪廓：樹拱門、成串的祈願牌、掌心長樹的手、捧水的手、石花噴泉、種子燈、倒下的巨枝、嵌著臉的巨樹、跨谷的肋骨、插滿管子的神像、樹樁上的花、氣根簾、捧寶箱的根、裂開的樹幹大門、
// 種子船、捧樹的育者、交握的枝、裂開的方位石、水幕、年輪發光的樹樁、橫過房間的巨根、紫藤環、被樹取代的講者、絞在一起的樹、育者的膝、捧起橋的手、纏塔的藤、三朵石花、樹幹長廊。
import type { ConnectorDir } from '@/world/rooms/RoomFormat';
import { SIGN } from '@/world/rooms/RoomKit';
import type { GardenKit } from '@/world/rooms/domeGarden/kit';
import type { CrownSpec, RoomLook } from '@/world/rooms/dress/theme';

type GroveStyle = 'rib' | 'relief' | 'niche' | 'root' | 'plain';

/** 共用的欄位見 RoomLook；這裡是穹頂花園自己的。 */
export interface GroveLook extends RoomLook<GardenKit> {
  styles: readonly GroveStyle[];
  wallStyles?: Partial<Record<ConnectorDir, readonly GroveStyle[]>>;
  pier?: 'trunk' | 'plain';
  column?: 'plain' | 'vine' | 'root';
  /** 花台輪流種什麼。 */
  plants?: readonly ('mixed' | 'fern' | 'violet' | 'white')[];
  /** 爬下牆的巨根。 */
  roots?: readonly { dir: ConnectorDir; u: number; y?: number; width: number; height?: number; count?: number; thick?: number; depth?: number; leaf?: number }[];
  /** 垂藤一律用這一種（省略 = 輪流）。 */
  hang?: 'vine' | 'wisteria' | 'moss' | 'tendril';
  /** 由主角自己畫的樹與溫室艙。 */
  bare?: readonly string[];
  /** 不垂藤的牆（主角掛在那裡）。 */
  bareWalls?: readonly ConnectorDir[];
  noVault?: boolean;
  /** 共用房型也加溫室穹頂（起拱高 0.62 H）。 */
  vault?: boolean;
  vaultRuin?: number;
  /** 草、落葉、苔堆、垂藤、碎石的倍率。 */
  grass?: number;
  litter?: number;
  moss?: number;
  ivy?: number;
  rubble?: number;
}

const c = (kind: 'canopy' | 'ribs' | 'roots' | 'tower' | 'wall', a: number, b: number, height: number, o: Pick<CrownSpec, 'ruin' | 'size'> = {}): CrownSpec => ({ at: [a, b], kind, height, ...o });

export const GARDEN_LOOKS: Readonly<Record<string, GroveLook>> = {
  /** 迎賓溫室：北門是兩棵樹長成的拱門，中間提著一顆亮著的種子。 */
  entry: {
    styles: ['rib', 'relief', 'niche'],
    wallStyles: { N: ['plain'] },
    crown: { N: [c('canopy', -1, -0.7, 5), c('canopy', 0.7, 1, 5)], W: [c('ribs', -0.9, 0.3, 5)], E: [c('canopy', -0.3, 0.95, 6)], S: [c('roots', -0.8, 0.8, 3)] },
    bareWalls: ['N'],
    roots: [{ dir: 'S', u: 11, width: 5 }],
    sign: { text: '歡迎光臨', sub: '請勿餵食植物', pos: [-14.8, 2.9, -13.4], yaw: 90, height: 0.6, color: SIGN.main },
    hero(k) {
      k.onWall('treeArch', 'N', 0, 0, { open: 7, clear: 6, height: 16, depth: 1.8, crown: 3 }, { overhang: 3, beam: { length: 24, strength: 1.2 } });
      k.onWall('rootStele', 'N', 9.4, 0, { width: 2.6, height: 4 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, -14.6], { width: 5, length: 6, damage: 0.4 });
    },
  },
  /** 藤蔓拱廊：整條走道的上方掛滿祈願牌，越往北越密。 */
  arcade: {
    styles: ['rib', 'root'],
    crown: { W: [c('canopy', -0.95, 0.4, 5)], E: [c('ribs', -0.9, 0.9, 5)], S: [c('roots', -0.8, 0.8, 3)], N: [c('canopy', -0.9, 0.9, 6)] },
    hang: 'vine',
    sign: { text: '願望請寫小一點', sub: '樹要讀很久', pos: [-6.8, 5.8, 9], yaw: 90, height: 0.5, color: SIGN.plain },
    hero(k) {
      for (const [z, y, L] of [[17, 13, 13], [11.4, 14.4, 13], [3.4, 15.4, 13], [-3.6, 14.8, 13], [-10.4, 13.6, 9], [-16.6, 14.6, 13]] as const) k.ruin('prayers', [z === -10.4 ? -2.2 : 0, y, z], { length: L, count: Math.round(L * 1.25), drop: 3.6 }, { yaw: z % 2 ? 6 : -5 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 16.5], { width: 4, length: 6, damage: 0.45 });
    },
  },
  /** 苗圃轉角：溫室塔的頂上舉著一隻石手，掌心長著一棵樹。 */
  bend: {
    ruin: 0.2,
    styles: ['rib', 'niche', 'root'],
    main: ['e'],
    crown: { N: [c('canopy', -0.95, 0.2, 5)], W: [c('ribs', -0.95, 0.6, 5)], S: [c('roots', -0.9, 0, 3)], E: [c('canopy', -0.95, -0.2, 5)] },
    bareTowers: ['house'],
    bare: ['roof-tree'],
    sign: { text: '手心向上', sub: '它在等下雨', pos: [-1.1, 3.6, 9.4], yaw: -90, height: 0.6, color: SIGN.main },
    hero(k) {
      k.ruin('handTree', [7, 12, 7], { size: 9, from: 'arm', arm: 6.8, trunk: 2.4, crown: 2.5, dia: 1, leaf: 'gold' }, { yaw: -135, overhang: 15, beam: { length: 20, strength: 1.2 } });
    },
    ground(k) {
      k.ruin('wayFloor', [-6, 0, 10.6], { width: 4, length: 4, damage: 0.4 });
    },
  },
  /** 階梯水瀑：北牆一雙捧著水的手，水從指縫落到平台，再從石唇流下水池。 */
  cascade: {
    styles: ['rib', 'root'],
    wallStyles: { N: ['plain'] },
    crown: { N: [c('canopy', -1, 1, 6)], W: [c('ribs', -0.95, 0.2, 5)], E: [c('canopy', -0.4, 0.95, 5)], S: [c('roots', -0.8, 0.8, 3)] },
    bareWalls: ['N'],
    hang: 'moss',
    sign: { text: '水費已逾期', sub: '七十年', pos: [-8.7, 3.4, 16.6], yaw: 90, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.onWall('waterHands', 'N', 0, 18.4, { size: 6.2, fall: 12.4 }, { overhang: 6, beam: { length: 26, strength: 1.3 } });
      k.ruin('waterFall', [0, 5.86, -8], { width: 4.6, length: 5.8, depth: 0.7, strands: 5 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 16.6], { width: 5, length: 6, damage: 0.4 });
      k.ruin('wayFloor', [0, 6, -17], { width: 4.6, length: 5.4, damage: 0.25, style: 'flow' });
    },
  },
  /** 授粉中庭：正中央一朵直徑六公尺的石花噴泉。 */
  court: {
    styles: ['rib', 'relief', 'niche'],
    main: ['w'],
    crown: { N: [c('canopy', -0.95, 0.95, 5)], W: [c('ribs', -0.9, 0.9, 5)], E: [c('canopy', -0.9, 0.4, 6)], S: [c('roots', -0.8, 0.8, 3)] },
    bare: ['fountain-col'],
    plants: ['violet', 'mixed', 'white'],
    roots: [{ dir: 'E', u: 13.4, width: 3, y: 0 }],
    sign: { text: '請排隊授粉', sub: '一次一隻', pos: [14.8, 6, 0], yaw: -90, height: 0.7, color: SIGN.main },
    hero(k) {
      // 花浮在石柱的正上方（3 m 以上），水從花底落到柱頂：柱頂到花之間沒有看起來會擋人的東西。
      const col = k.P.find((q) => q.id === 'fountain-col');
      if (col) col.flags = { ...col.flags, noRender: true };
      k.ruin('grovePost', [0, 0, 0], { height: 1.8, dia: 1.1, style: 'plain' });
      k.ruin('waterFall', [0, 3.5, 0], { width: 0.8, length: 1.69, depth: 0.3, strands: 3 });
      k.ruin('stoneFlower', [0, 3.45, 0], { radius: 3.3, height: 2.1, petals: 9, layers: 3, open: 0.66, stem: 0, stemDia: 0.9, core: 0.26, hang: 15 }, { overhang: 3, beam: { length: 24, strength: 1.4 } });
    },
    ground(k) {
      k.ruin('meadow', [0, 0.02, 0], { width: 6, depth: 6, height: 0.05, dense: 1.6, bloom: 0, kind: 'litter' });
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 12], { width: 4.6, length: 4.6, damage: 0.4 });
    },
  },
  /** 育苗棚架：三排架子的上方各吊著一排種子燈，還有幾盞沒熄。 */
  nursery: {
    styles: ['rib', 'niche'],
    main: ['e'],
    crown: { N: [c('ribs', -0.95, 0.9, 5)], W: [c('canopy', -0.95, 0.6, 5)], E: [c('canopy', -0.2, 0.95, 6)], S: [c('roots', -0.8, 0.8, 3)] },
    hang: 'tendril',
    vaultRuin: 0.6,
    sign: { text: '夜班請關燈', sub: '它們怕亮', pos: [12.8, 4.2, 12], yaw: -90, height: 0.55, color: SIGN.plain },
    hero(k) {
      for (const [z, y, lit] of [[-13.4, 11.4, 0.3], [-4, 12.2, 0.4], [4.4, 11.4, 0.2]] as const) k.ruin('seedLamps', [2, y, z], { length: 16, count: 8, size: 1.7, drop: 3.2, lit });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 14.4], { width: 4.6, length: 4, damage: 0.4 });
    },
  },
  /** 林冠步道：整條步道釘在一根倒下的巨枝上，枝條還活著、繞過橋邊往上長。 */
  canopy: {
    styles: ['rib', 'root', 'relief'],
    main: ['e', 'w'],
    crown: { N: [c('canopy', -0.95, 0.1, 6), c('ribs', 0.2, 0.9, 5)], W: [c('roots', -0.9, 0.9, 3)], E: [c('canopy', -0.9, 0.9, 5)], S: [c('ribs', -0.9, 0.9, 4)] },
    hang: 'moss',
    grass: 1.4,
    sign: { text: '別往下看', sub: '也別往上', pos: [-16.8, 3.2, -8.6], yaw: 90, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.ruin('greatRoot', [9.8, 4.75, 1.7], { length: 14.4, thick: 0.95, rise: 0.3, strands: 1, boughs: 3, up: 7.4, leaf: 'broad' }, { overhang: 3, beam: { length: 22, strength: 1.2 } });
      k.ruin('greatRoot', [9.4, 4.6, -10], { length: 13.4, thick: 0.85, rise: 0.4, strands: 1, boughs: 2, up: 8, leaf: 'fine' }, { yaw: 180, overhang: 3 });
    },
    ground(k) {
      k.ruin('wayFloor', [-13.6, 0, 4], { width: 4, length: 5, damage: 0.4 }, { yaw: 90 });
    },
  },
  /** 大樹穹頂：巨樹的樹幹裡嵌著半張育者的臉，樹冠撐破了穹頂。 */
  grove: {
    styles: ['rib', 'relief', 'niche', 'root'],
    main: ['e', 'w'],
    crown: {
      N: [c('canopy', -0.95, -0.35, 7), c('canopy', 0.35, 0.95, 7)], W: [c('ribs', -0.9, 0, 6), c('canopy', 0.1, 0.9, 5)],
      E: [c('canopy', -0.9, 0.1, 6), c('ribs', 0.2, 0.9, 6)], S: [c('canopy', -0.9, -0.3, 5), c('roots', 0.2, 0.9, 4)],
    },
    bare: ['great'],
    grass: 0.45,
    ivy: 0.35,
    moss: 0.5,
    rubble: 0.15,
    litter: 0.3,
    bays: { N: 1, S: 1, W: 2, E: 2 },
    vaultRuin: 0.75,
    roots: [{ dir: 'N', u: -20, width: 7 }],
    sign: { text: '樹齡：不要問', sub: '她會數給你聽', pos: [26.8, 7.4, 13], yaw: -90, height: 0.8, color: SIGN.plain },
    hero(k) {
      for (const id of ['great', 'great-ring']) {
        const p = k.P.find((q) => q.id === id);
        if (p) p.flags = { ...p.flags, noRender: true };
      }
      k.ruin('worldTree', [0, 0, 0], {}, { overhang: 3, beam: { length: 34, strength: 1.2 } });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 24.6], { width: 6, length: 4.6, damage: 0.4 });
      k.ruin('meadow', [0, 0, 0], { width: 14, depth: 14, height: 0.12, dense: 1, bloom: 0, kind: 'grass' });
    },
  },
  /** 蕨谷：五道巨大的石造肋骨跨過谷地，肋上長滿蕨。 */
  valley: {
    styles: ['root', 'rib', 'relief'],
    main: ['w'],
    crown: {
      N: [c('canopy', -0.95, 0.95, 6)], W: [c('roots', -0.95, -0.2, 4), c('canopy', 0.1, 0.9, 5)],
      E: [c('canopy', -0.9, -0.1, 6), c('ribs', 0.1, 0.9, 5)], S: [c('canopy', -0.9, 0.9, 5)],
    },
    noVault: true,
    hang: 'moss',
    grass: 1.3,
    roots: [{ dir: 'W', u: -22, y: 6, width: 5, height: 22 }],
    sign: { text: '小心牠會翻身', sub: '上一次是三千年前', pos: [-20.8, 9.4, -17.6], yaw: 90, height: 0.8, color: SIGN.warn },
    hero(k) {
      for (const [i, z] of [-25, -14.4, 1.4, 11, 21.6].entries()) k.ruin('giantRib', [0, 16.8, z], { span: 41.6, rise: 9.4 + (i % 2) * 0.9, thick: 1.05, style: 'stone', broken: [0, 0.3, 0, 0.12, 0.42][i]!, ferns: 1.1 }, { overhang: 16, ...(i === 2 ? { beam: { length: 30, strength: 1.2 } } : {}) });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 29], { width: 6, length: 3.6, damage: 0.4 });
      k.ruin('meadow', [0, 0, 5.8], { width: 7, depth: 5, height: 0.12, dense: 1.6, bloom: 0, kind: 'grass' });
    },
  },
  /** 生態實驗場：北牆的育者胸口插滿灌溉管，管子一路拉到機組上。 */
  biolab: {
    styles: ['rib', 'niche', 'root'],
    main: ['e'],
    crown: {
      N: [c('canopy', -0.95, -0.2, 6), c('canopy', 0.75, 1, 5)], W: [c('ribs', -0.9, 0.9, 6)],
      E: [c('canopy', -0.9, 0.2, 5)], S: [c('roots', -0.9, -0.2, 4), c('canopy', 0, 0.9, 5)],
    },
    bareWalls: ['N'],
    noVault: true,
    plants: ['mixed', 'violet', 'fern'],
    sign: { text: '一天兩公升', sub: '她要兩千', pos: [24.8, 6.4, -13], yaw: -90, height: 0.8, color: SIGN.main },
    hero(k) {
      k.onWall('leafHalo', 'N', 9, 12.6, { width: 14, height: 15 }, { overhang: 12 });
      k.ruin('wallGod', [9, 13.4, -k.hz + 1.02], { size: 14, turn: 0, out: 0.85, detail: 1, bust: true }, { overhang: 12, beam: { length: 30, strength: 1.3 } });
      k.onWall('feedPipes', 'N', 9, 17, { dx: -12, dy: -1.6, dz: 14, count: 5, sag: 1.6 }, { overhang: 12 });
      k.onWall('feedPipes', 'N', 9, 17.4, { dx: 7, dy: -2, dz: 26, count: 4, sag: 2.4 }, { overhang: 12, minor: true });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 20.4], { width: 6, length: 4.6, damage: 0.35, style: 'flow' });
    },
  },
  /** 螺旋花梯：中央樹樁的頂上開著一朵巨大的石花，坡道的外緣全是根。 */
  spiral: {
    styles: ['root', 'niche'],
    main: ['w'],
    crown: { N: [c('canopy', -0.9, 0.9, 5)], E: [c('canopy', -0.9, 0.5, 5)], S: [c('roots', -0.9, 0.9, 3)], W: [c('ribs', -0.9, 0.9, 4)] },
    noVault: true,
    hang: 'wisteria',
    sign: { text: '一圈一歲', sub: '頭暈正常', pos: [-10.8, 3, 7.4], yaw: 90, height: 0.55, color: SIGN.plain },
    hero(k) {
      for (const id of ['stump', 'stump-crown']) {
        const p = k.P.find((q) => q.id === id);
        if (p) p.flags = { ...p.flags, noRender: true };
      }
      k.ruin('grovePost', [0, 0, 0], { height: 11.7, dia: 4.5, style: 'root' });
      k.ruin('stoneFlower', [0, 10.95, 0], { radius: 5.2, height: 0.9, petals: 11, layers: 1, open: 1, stem: 0, stemDia: 5.3, core: 0 }, { overhang: 10, beam: { length: 30, strength: 1.4 } });
    },
    ground() {},
  },
  /** 垂直農場：井頂垂下一圈氣根，光從中央落在水耕塔上。 */
  farm: {
    styles: ['rib', 'root'],
    crown: { N: [c('canopy', -0.9, 0.9, 5)], S: [c('ribs', -0.9, 0.9, 4)], E: [c('canopy', -0.9, 0.5, 5)], W: [c('roots', -0.8, 0.9, 3)] },
    bareTowers: ['tower'],
    noVault: true,
    hang: 'tendril',
    sign: { text: '本季收成：樹', sub: '沒種過', pos: [8.8, 2.8, 11], yaw: -90, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.ruin('rootCurtain', [0, k.H + 1.5, 0], { width: 14, depth: 20, drop: 21, count: 34 }, { overhang: 16, beam: { length: 34, strength: 1.5 } });
    },
    ground() {},
  },
  /** 種子庫：寶箱坐在根捧著的石碗裡，上方兩條根提著一顆亮著的種子。 */
  seedvault: {
    styles: ['niche', 'rib'],
    wallStyles: { N: ['plain'] },
    crown: { N: [c('canopy', -0.95, 0.95, 5)], W: [c('ribs', -0.9, 0.9, 4)], E: [c('canopy', -0.9, 0, 5)], S: [c('roots', -0.8, 0.8, 3)] },
    bareTowers: ['store'],
    bareWalls: ['N'],
    hang: 'wisteria',
    sign: { text: '保存期限：永遠', sub: '開封後請儘速種下', pos: [6.8, 2.6, 12.8], yaw: 180, height: 0.5, color: SIGN.main },
    hero(k) {
      k.ruin('rootCradle', [0, 0, -7], { size: 3, height: 0.6, back: 6 }, { overhang: 3, beam: { length: 14, strength: 1.4 } });
    },
    ground() {},
  },
  /** 根廳：大門是一整棵裂開的樹，裂縫裡透著樹心的光；四棵老樹的枝在門前交握。 */
  antechamber: {
    styles: ['niche', 'root'],
    wallStyles: { N: ['plain'] },
    ruin: 0.3,
    crownRuin: 0.3,
    crown: { N: [c('canopy', -1, -0.55, 7), c('canopy', 0.55, 1, 7)], W: [c('canopy', -0.9, 0.9, 5)], E: [c('canopy', -0.9, 0.9, 5)], S: [c('roots', -0.8, 0.8, 3)] },
    bareWalls: ['N'],
    noVault: true,
    hang: 'moss',
    litter: 1.6,
    sign: { text: '她醒著', sub: '請擦鞋', pos: [-13.6, 5.6, 18.8], yaw: 180, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.onWall('trunkGate', 'N', 0, 3, { open: 10.4, clear: 8.3, width: 27, height: 19, depth: 1.7, heart: 'split' }, { overhang: 6, beam: { length: 30, strength: 1.3 } });
      for (const [z, y] of [[0, 15], [9, 14.4]] as const) k.ruin('giantRib', [0, y, z], { span: 22, rise: 5.6, thick: 0.62, style: 'bark', broken: 0, ferns: 1 }, { overhang: 13 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 3, -13.4], { width: 7, length: 9, damage: 0.1 });
      k.ruin('wayFloor', [0, 0, 14.6], { width: 6, length: 7, damage: 0.25 });
    },
  },
  /** 種子船塢：停在這裡的船是一顆種子，船尾已經發芽、根紮進了碼頭。 */
  hangar: {
    styles: ['rib', 'root', 'relief'],
    main: ['e', 'w'],
    crown: { N: [c('canopy', -0.2, 0.95, 6)], S: [c('roots', -0.8, 0.8, 3)], E: [c('ribs', -0.9, 0.9, 5)], W: [c('canopy', -0.9, 0.9, 5)] },
    sign: { text: '延誤：正在生根', sub: '預計起飛 下一個春天', pos: [-9.6, 1.9, 8.6], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.ruin('seedShip', [3, 0, -3], { length: 12, width: 4.4, base: 0.7, height: 3.4, sprout: 8.4 }, { overhang: 3, beam: { length: 22, strength: 1.2 } });
    },
    ground(k) {
      k.ruin('wayFloor', [-10, 0, -12.6], { width: 5, length: 7, damage: 0.4 });
    },
  },
  /** 林冠觀景台：北牆的育者把一棵樹捧到你面前。 */
  overlook: {
    styles: ['rib', 'niche'],
    wallStyles: { N: ['plain'] },
    main: ['w', 'e'],
    crown: { N: [c('canopy', -1, -0.55, 7), c('canopy', 0.6, 1, 6)], W: [c('ribs', -0.9, 0.2, 5)], E: [c('canopy', -0.8, 0.3, 5)], S: [c('roots', -0.9, 0.9, 3)] },
    bareWalls: ['N'],
    bare: ['mark'],
    sign: { text: '請收下', sub: '附贈根系', pos: [-10, 8.6, 14.8], yaw: 180, height: 0.55, color: SIGN.main },
    hero(k) {
      k.onWall('leafHalo', 'N', 0, 12.4, { width: 14, height: 15.4 }, { overhang: 9 });
      k.ruin('wallGod', [0, 14, -k.hz + 1.02], { size: 13, turn: 0, out: 0.9, detail: 1, bust: true }, { overhang: 9, beam: { length: 30, strength: 1.3 } });
      k.ruin('sacredTree', [3, 0, -4], { height: 8.4, dia: 2.85, trunk: 7.4, crown: 2.6, crownHeight: 2.6, leaf: 'gold', root: 0.3 });
    },
    ground(k) {
      k.ruin('disc', [0, 6, 9.4], { radius: 3.8, damage: 0.15, live: true });
    },
  },
  /** 藤廊：兩排石柱長成了樹，枝在頭頂交握成一道道拱。 */
  colonnade: {
    styles: ['rib', 'plain'],
    pier: 'trunk',
    crown: { W: [c('canopy', -0.95, 0.95, 5)], E: [c('ribs', -0.95, 0.95, 5)], N: [c('canopy', -0.9, 0.9, 6)], S: [c('roots', -0.9, 0.9, 3)] },
    hang: 'wisteria',
    ivy: 1.4,
    litter: 1.6,
    sign: { text: '安靜', sub: '柱子在長', pos: [-8.8, 2.8, 17.6], yaw: 90, height: 0.55, color: SIGN.plain },
    hero(k) {
      for (const z of [15, 8, 1]) k.ruin('giantRib', [0, 12.7, z], { span: 10.4, rise: 4.6, thick: 0.62, style: 'bark', broken: 0, ferns: 1.4 }, { overhang: 12 });
      k.ruin('giantRib', [0, 14, -14.6], { span: 18, rise: 6.4, thick: 0.7, style: 'bark', broken: 0, ferns: 1.4 }, { overhang: 12, beam: { length: 22, strength: 1.2 } });
    },
    ground(k) {
      k.ruin('wayFloor', [-1.2, 0, 17], { width: 4.6, length: 7, damage: 0.3 });
    },
  },
  /** 棧橋路口：交會處吊著一塊裂成兩半的方位石，中間長出一棵小樹。 */
  cross: {
    styles: ['rib', 'niche', 'relief'],
    main: ['e', 'w'],
    crown: { N: [c('canopy', -0.95, -0.2, 5), c('ribs', 0.2, 0.95, 5)], S: [c('roots', -0.9, 0.2, 3)], E: [c('canopy', -0.9, 0.9, 5)], W: [c('canopy', -0.9, 0.9, 6)] },
    noVault: true,
    sign: { text: '往北問樹', sub: '往南問根', pos: [-14.8, 3, -7.6], yaw: 90, height: 0.6, color: SIGN.main },
    hero(k) {
      k.ruin('hangingIsle', [0, 14.6, 0], { size: 6.6, hang: 12, leaf: 'gold' }, { overhang: 3, beam: { length: 26, strength: 1.3 } });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 10], { width: 4, length: 9, damage: 0.4 });
    },
  },
  /** 梯田步道：西牆整面水幕，水沿著長階一層層往低地流。 */
  descent: {
    styles: ['root', 'rib'],
    wallStyles: { W: ['plain'] },
    crown: { W: [c('canopy', -0.95, 0.95, 5)], E: [c('ribs', -0.9, 0.2, 5), c('canopy', 0.3, 0.9, 6)], S: [c('canopy', -0.9, 0.9, 6)], N: [c('roots', -0.9, 0.9, 3)] },
    bareWalls: ['W'],
    hang: 'moss',
    moss: 1.6,
    sign: { text: '小心青苔', sub: '它也小心你', pos: [8.8, 11.2, 16.4], yaw: -90, height: 0.6, color: SIGN.warn },
    hero(k) {
      for (const [u, w, l, n, slope] of [[19, 4, 17.6, 4, 0], [8.8, 5, 19.7, 4, -0.5], [0.8, 3.6, 22.1, 3, 0]] as const) k.onWall('waterFall', 'W', u, k.H - 3.4, { width: w, length: l, depth: 0.34, strands: n, slope });
      k.onWall('greatRoot', 'W', 9, k.H - 2.4, { length: 32, thick: 0.9, rise: 0.8, strands: 3, boughs: 0, up: 4 }, { overhang: 20, beam: { length: 24, strength: 1.2 } });
    },
    ground(k) {
      k.ruin('disc', [0, 9, 19.4], { radius: 3.4, damage: 0.2, live: true });
      k.ruin('wayFloor', [-4.6, 0, -20], { width: 4, length: 7, damage: 0.3, style: 'flow' });
    },
  },
  /** 母樹台：方台上的老樹樁被斜斜切開，年輪的中心還亮著。 */
  mound: {
    styles: ['relief', 'rib', 'niche'],
    main: ['e'],
    vault: true,
    crown: { N: [c('canopy', -0.95, 0.95, 5)], S: [c('roots', -0.95, 0.9, 3)], E: [c('ribs', -0.95, 0.4, 5)], W: [c('canopy', -0.5, 0.95, 6)] },
    bare: ['mark'],
    bareWalls: ['N'],
    sign: { text: '請勿數年輪', sub: '她會不好意思', pos: [-12, 4.4, 8.6], yaw: 180, height: 0.55, color: SIGN.main },
    hero(k) {
      k.ruin('ringStump', [0, 3, 0], { dia: 2.6, height: 5, disc: 5.6 }, { overhang: 6.4, beam: { length: 24, strength: 1.4 } });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 12], { width: 4.6, length: 9, damage: 0.4 });
    },
  },
  /** 雙層苗圃：一條巨根橫躺在隔牆上，把房間壓成兩半。 */
  split: {
    styles: ['rib', 'root', 'niche'],
    main: ['w'],
    vault: true,
    crown: { W: [c('canopy', -0.95, 0.4, 5)], E: [c('ribs', -0.9, 0.9, 5)], N: [c('canopy', -0.9, 0.1, 5)], S: [c('roots', 0, 0.95, 3)] },
    bareTowers: ['wall-n', 'wall-m', 'wall-s'],
    sign: { text: '這是牆還是根', sub: '都對', pos: [14.8, 6, 0], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.ruin('greatRoot', [2, 10.6, 0], { length: 33.4, thick: 1.6, rise: 2.4, strands: 3, boughs: 3, up: 6.4, leaf: 'broad' }, { yaw: 90, overhang: 7.4, beam: { length: 26, strength: 1.2 } });
    },
    ground(k) {
      k.ruin('wayFloor', [-8, 0, 14.4], { width: 4, length: 4, damage: 0.4 });
    },
  },
  /** 育苗庫：架子的正上方吊著一圈紫藤，光從環心落下來。 */
  stacks: {
    styles: ['rib', 'plain', 'root'],
    main: ['w', 'e'],
    vault: true,
    crown: { N: [c('ribs', -0.98, 0.3, 5), c('canopy', 0.4, 0.98, 5)], S: [c('roots', -0.95, 0.5, 3)], E: [c('canopy', -0.95, 0.95, 5)], W: [c('canopy', -0.9, -0.2, 4)] },
    hang: 'wisteria',
    plants: ['violet', 'white'],
    vaultRuin: 0.7,
    sign: { text: '架子撐不住了', sub: '花說沒關係', pos: [16.8, 3, 11.8], yaw: -90, height: 0.6, color: SIGN.main },
    hero(k) {
      k.ruin('wisteria', [-4.4, 15.6, 1], { radius: 4.6, drop: 5, hang: 8 }, { beam: { length: 24, strength: 1.5 } });
      k.ruin('wisteria', [8.4, 16.8, -3.4], { radius: 2.6, drop: 4, hang: 7 });
    },
    ground(k) {
      k.ruin('wayFloor', [11, 0, 12], { width: 4, length: 5, damage: 0.4 });
    },
  },
  /** 植物學講堂：舞台後的講者還按著書，領口卻長出一棵樹。 */
  theatre: {
    styles: ['relief', 'niche', 'plain'],
    main: ['e'],
    bays: { N: 3 },
    vault: true,
    crown: { N: [c('canopy', -0.95, -0.4, 5), c('canopy', 0.65, 0.98, 5)], S: [c('roots', -0.9, 0.9, 3)], E: [c('ribs', -0.95, 0.2, 5)], W: [c('canopy', -0.6, 0.95, 5)] },
    bareWalls: ['N'],
    sign: { text: '今日：認識自己', sub: '主講者缺席', pos: [-13.4, 5, -16.8], yaw: 0, height: 0.55, color: SIGN.main },
    hero(k) {
      k.onWall('lecturer', 'N', 4.5, 4.7, { height: 6.6, depth: 1.8 }, { overhang: 4.6, beam: { length: 24, strength: 1.3 } });
    },
    ground(k) {
      k.ruin('disc', [4.5, 1.5, -13.6], { radius: 2.3, damage: 0.1, live: true });
    },
  },
  /** 溫室主塔：三棵樹絞在一起長成塔的上半身，縫裡有光。 */
  spire: {
    styles: ['niche', 'rib', 'root', 'relief'],
    main: ['w', 'e'],
    crown: { N: [c('canopy', -0.95, -0.35, 7), c('ribs', 0.3, 0.95, 6)], S: [c('roots', -0.95, -0.3, 4), c('canopy', 0.3, 0.9, 6)], W: [c('canopy', -0.2, 0.9, 6)], E: [c('ribs', -0.95, 0, 5), c('canopy', 0.2, 0.9, 6)] },
    bareTowers: ['spire'],
    noVault: true,
    sign: { text: '三個和尚', sub: '終於有樹蔭', pos: [6.8, 2.8, 9.6], yaw: 0, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.ruin('treeBraid', [0, 25, 0], { width: 12.6, height: 17, crown: 5.4 }, { overhang: 22, beam: { length: 40, strength: 1.3 } });
    },
    ground(k) {
      k.ruin('starFloor', [0, 0, 0], { radius: 22, inner: 12.6, damage: 0.5 });
    },
  },
  /** 三層梯田：最上層的門開在育者的兩膝之間，膝上的手心都發了芽。 */
  steps: {
    styles: ['rib', 'plain', 'relief'],
    wallStyles: { N: ['plain'] },
    main: ['e', 'w'],
    crown: { N: [c('canopy', -1, -0.45, 7), c('canopy', 0.45, 1, 7)], W: [c('ribs', -0.9, 0.2, 5), c('canopy', 0.3, 0.9, 5)], E: [c('canopy', -0.9, -0.2, 5), c('ribs', 0, 0.8, 5)], S: [c('roots', -0.9, 0.9, 4)] },
    bareWalls: ['N'],
    bare: ['mark'],
    noVault: true,
    sign: { text: '膝蓋以上', sub: '請預約', pos: [22.8, 6.8, 2], yaw: -90, height: 0.6, color: SIGN.main },
    hero(k) {
      k.onWall('growerKnees', 'N', 0, 9, { open: 10.4, clear: 8.3, width: 25, height: 12.4, depth: 2.7 }, { overhang: 12.6, beam: { length: 36, strength: 1.3 } });
      k.ruin('ringStump', [0, 0, 17], { dia: 4.4, height: 4.8, disc: 4.4 }, { yaw: 0, overhang: 6 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 9, -22], { width: 7, length: 15, damage: 0.25 });
      k.ruin('wayFloor', [-8, 0, 25], { width: 5, length: 9, damage: 0.4 });
    },
  },
  /** 雙島花圃：兩隻手從兩端的牆伸出來、各捧著一座島的樹，橋下是相連的巨根。 */
  islands: {
    styles: ['rib', 'niche', 'root', 'relief'],
    wallStyles: { W: ['plain'], E: ['plain'] },
    main: ['w', 'e'],
    crown: { N: [c('canopy', -0.3, 0.3, 7), c('ribs', 0.6, 1, 5)], S: [c('roots', -0.4, 0.4, 4)], W: [c('canopy', -0.8, 0.8, 5)], E: [c('canopy', -0.8, 0.8, 5)] },
    bareWalls: ['W', 'E'],
    noVault: true,
    sign: { text: '左手種因', sub: '右手結果', pos: [-7.6, 5, -20.8], yaw: 0, height: 0.7, color: SIGN.main },
    hero(k) {
      k.onWall('handTree', 'W', 0, 17.4, { size: 8.4, from: 'wall', trunk: 2.6, crown: 3.2, dia: 0.9, leaf: 'gold' }, { overhang: 9.4, beam: { length: 24, strength: 1.2 } });
      k.onWall('handTree', 'E', 0, 17.4, { size: 8.4, from: 'wall', trunk: 2.6, crown: 3.2, dia: 0.9, leaf: 'bloom' }, { overhang: 9.4, beam: { length: 24, strength: 1.2 } });
      k.ruin('greatRoot', [0, 4.6, 0], { length: 31, thick: 0.85, rise: 0.4, strands: 3, boughs: 0, up: 4, leaf: 'broad' }, { overhang: 3 });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 14.6], { width: 5.6, length: 9, damage: 0.4 });
    },
  },
  /** 攀藤天井：一條巨藤繞著塔身往上爬，愈高花愈多。 */
  coil: {
    styles: ['rib', 'root'],
    main: ['e'],
    crown: { N: [c('canopy', -0.9, 0.9, 5)], E: [c('ribs', -0.9, 0.9, 4)], S: [c('roots', -0.9, 0.2, 3)], W: [c('canopy', -0.9, 0.9, 5)] },
    bareTowers: ['core'],
    noVault: true,
    hang: 'wisteria',
    sign: { text: '它先到的', sub: '讓它先走', pos: [-12.8, 3, -8.4], yaw: 90, height: 0.55, color: SIGN.plain },
    hero(k) {
      k.ruin('towerVine', [0, 0, 0], { width: 11, height: 27.4, turns: 2, faces: 'SW' });
      k.ruin('groveCap', [0, 28, 0], { size: 11, height: 14, open: 8, ruin: 0.2 }, { overhang: 27, beam: { length: 34, strength: 1.3 } });
    },
    ground() {},
  },
  /** 種源庫：三處獎勵的後面各開著一朵石花。 */
  crypt: {
    styles: ['niche', 'rib'],
    bays: { N: 4 },
    wallStyles: { N: ['plain'] },
    crown: { N: [c('canopy', -0.95, -0.1, 4), c('canopy', 0.1, 0.95, 6)], W: [c('ribs', -0.9, 0.9, 4)], E: [c('canopy', -0.9, 0.9, 4)], S: [c('roots', 0, 0.9, 3)] },
    bareTowers: ['vault'],
    bareWalls: ['N'],
    sign: { text: '拿走一顆', sub: '種下一顆', pos: [3.4, 2.8, 10.8], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.onWall('stoneFlower', 'N', 8, 8.6, { radius: 3, height: 0.8, petals: 9, layers: 3, open: 0.85, stem: 0, stemDia: 0.6, core: 0.24, wall: true }, { overhang: 5.4, beam: { length: 16, strength: 1.3 } });
      k.onWall('stoneFlower', 'N', -10.5, 4.6, { radius: 1.7, height: 0.4, petals: 8, layers: 2, open: 0.85, stem: 0, stemDia: 0.6, core: 0.26, wall: true }, { overhang: 3 });
      k.onWall('stoneFlower', 'N', -5, 14.4, { radius: 2.4, height: 0.6, petals: 8, layers: 3, open: 0.85, stem: 0, stemDia: 0.6, core: 0.26, wall: true }, { overhang: 11 });
    },
    ground(k) {
      k.ruin('disc', [-3.6, 0, 5], { radius: 2.4, damage: 0.35, live: false });
    },
  },
  /** 神木長廊：三對樹幹夾道，枝在高處交握；盡頭的門是裂開的樹心。 */
  hall: {
    styles: ['niche', 'root'],
    wallStyles: { N: ['plain'] },
    pier: 'trunk',
    slim: ['pil--9--3', 'pil-9--3'],
    ruin: 0.3,
    crownRuin: 0.3,
    crown: { N: [c('canopy', -1, -0.5, 7), c('canopy', 0.5, 1, 7)], W: [c('canopy', -0.9, 0.9, 5)], E: [c('canopy', -0.9, 0.9, 5)], S: [c('roots', -0.9, 0.9, 3)] },
    bareWalls: ['N'],
    hang: 'moss',
    litter: 1.4,
    sign: { text: '下一棵是你', sub: '請站直', pos: [-6.6, 4.2, 22.8], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.onWall('trunkGate', 'N', 0, 3, { open: 10.4, clear: 8.3, width: 23, height: 18.4, depth: 1.5, heart: 'split' }, { overhang: 6, beam: { length: 30, strength: 1.3 } });
      for (const z of [15, 6, -3]) k.ruin('giantRib', [0, 19, z], { span: 18.6, rise: 6, thick: 0.6, style: 'bark', broken: 0, ferns: 1.2 }, { overhang: 17 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 8], { width: 6.4, length: 26, damage: 0.15 });
      k.ruin('disc', [0, 3, -16.4], { radius: 3.6, damage: 0.05, live: true });
    },
  },
};

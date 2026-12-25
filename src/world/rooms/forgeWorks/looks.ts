// 熔爐工區每間房的外觀設定（M7-11）：主角、天際線、地面、立面的順序、熔流與唯一的一面看板。通則在 theme.ts。
// 主角之間不重複輪廓：相碰的雙錘、扛鑄塊的隊伍、風箱、牆上的裂口、握錘的石臂、盔甲空模、吊著的劍、扛鼎的巨像、嵌在牆裡的劍、甲片長帶、爐縫與圓天、
// 巨鏈、插在牆裡的劍、爐膛的臉、吊著的錘、舉錘的鍛者、垂鏈與鐵牌、裂開的砧、熔渣瀑布、倒模裡的手、鍛造盾、巨盔、鐘、往上伸的拳、胸口有爐門的神像、橫放的劍、塔身的爐縫、托火的手、未完成的神像。
import { SIGN } from '@/world/rooms/RoomKit';
import type { ConnectorDir } from '@/world/rooms/RoomFormat';
import type { ForgeKit } from '@/world/rooms/forgeWorks/kit';
import type { CrownSpec, RoomLook } from '@/world/rooms/dress/theme';

type AltarStyle = 'hearth' | 'armor' | 'relief' | 'blades' | 'flue' | 'plain';

/** 共用的欄位見 RoomLook；這裡是熔爐工區自己的。 */
export interface ForgeLook extends RoomLook<ForgeKit> {
  styles: readonly AltarStyle[];
  wallStyles?: Partial<Record<ConnectorDir, readonly AltarStyle[]>>;
  pier?: 'banded' | 'plain' | 'chained';
  column?: 'plain' | 'chain' | 'hearth';
  cabinets?: readonly ('mold' | 'blades')[];
  /** 坩堝的外殼（id 或 '*'）。 */
  vats?: Readonly<Record<string, 'vat' | 'hearth' | 'arm'>>;
  /** 牆上的熔渣流痕：y = 上緣（預設簷口下），length = 往下多長；live = 還在流（碰不到的暗紅）。 */
  falls?: readonly { dir: ConnectorDir; u: number; y?: number; width: number; length: number; depth?: number; live?: boolean }[];
  /** 碎石、灰燼堆的倍率。 */
  rubble?: number;
  ash?: number;
}

const c = (kind: 'flues' | 'anvils' | 'blades' | 'tower' | 'wall', a: number, b: number, height: number, o: Pick<CrownSpec, 'ruin' | 'size'> = {}): CrownSpec => ({ at: [a, b], kind, height, ...o });

export const FORGE_LOOKS: Readonly<Record<string, ForgeLook>> = {
  /** 工區閘口：北門上方兩隻石手，手裡的錘在正中央相碰。 */
  entry: {
    styles: ['hearth', 'relief', 'armor'],
    crown: { N: [c('flues', -1, -0.6, 8), c('flues', 0.6, 1, 8)], W: [c('anvils', -0.9, 0.4, 3.4)], E: [c('blades', -0.4, 0.95, 5)], S: [c('anvils', -0.8, 0.8, 3)] },
    sign: { text: '上工請先鞠躬', sub: '祂在看', pos: [14.8, 3.6, 14.6], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.onWall('crossHammers', 'N', 0, 9.6, { width: 13, height: 12.5, depth: 1.1 }, { overhang: 7.2, beam: { length: 24, strength: 1.2 } });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, -15.8], { width: 5, length: 5, damage: 0.3 });
    },
  },
  /** 進料廊道：西牆整面扛鑄塊的隊伍，和輸送帶同一個方向。 */
  conveyor: {
    styles: ['plain', 'blades'],
    wallStyles: { W: ['plain'] },
    crown: { W: [c('anvils', -0.95, 0.95, 3.4)], E: [c('flues', -0.9, 0.2, 7)], S: [c('anvils', -0.8, 0.8, 3)], N: [c('flues', -0.9, 0.9, 6)] },
    sign: { text: '排隊', sub: '前面還有七十年', pos: [6.8, 3, 20], yaw: -90, height: 0.5, color: SIGN.plain },
    hero(k) {
      k.onWall('bearers', 'W', 0, 10, { length: 38, height: 5.6, depth: 0.55, dir: -1 }, { overhang: 9.2 });
    },
    ground(k) {
      k.ruin('wayFloor', [-1.5, 0, 17.6], { width: 4, length: 5, damage: 0.4 });
    },
  },
  /** 鍋爐轉角：北牆的巨型風箱慢慢開合，噴嘴接進爐口。 */
  bend: {
    styles: ['hearth', 'flue', 'armor'],
    wallStyles: { N: ['plain'] },
    bays: { N: 2 },
    main: ['w'],
    crown: { N: [c('flues', -0.95, 0.95, 6)], W: [c('anvils', -0.95, 0.3, 3.4)], S: [c('flues', 0, 0.95, 7)], E: [c('blades', -0.95, 0.4, 5)] },
    bareTowers: ['boiler'],
    vats: { '*': 'hearth' },
    sign: { text: '它在呼吸', sub: '別堵住風口', pos: [12.8, 3, 11.6], yaw: -90, height: 0.55, color: SIGN.main },
    hero(k) {
      k.onWall('bellows', 'N', -6, 18.9, { length: 10.4, width: 9.4, open: 32 }, { overhang: 3.9 });
    },
    ground(k) {
      k.ruin('wayFloor', [-11.4, 0, -6], { width: 4, length: 3, damage: 0.35 }, { yaw: 90 });
    },
  },
  /** 出渣坡道：北牆上一道長裂口，熔流從兩邊繞過門，再從爐台的正面流進渣槽。 */
  chute: {
    styles: ['plain', 'flue'],
    crown: { N: [c('anvils', -1, 1, 3.4)], W: [c('flues', -0.95, 0.4, 7)], E: [c('blades', -0.5, 0.95, 5)], S: [c('anvils', -0.8, 0.8, 3)] },
    sign: { text: '傷口未癒', sub: '勿碰', pos: [-6.4, 3, 20.8], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.onWall('wound', 'N', 0, 15.4, { width: 4.4, height: 13, depth: 0.8 }, { overhang: 14.4, beam: { length: 24, strength: 1.2 } });
      for (const s of [-1, 1]) k.onWall('lavaFall', 'N', s * 6.4, 16.4, { width: 2.6, length: 10.2, depth: 0.32, live: true });
      k.ruin('lavaFall', [0, 5.9, -8], { width: 5.4, length: 5.8, depth: 0.3, live: true });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 18.2], { width: 5, length: 5, damage: 0.4 });
    },
  },
  /** 鍛壓間：兩隻從天上伸下來的石臂各握一支錘。 */
  stamping: {
    styles: ['armor', 'hearth', 'blades'],
    main: ['e'],
    crown: { N: [c('flues', -0.95, -0.35, 8), c('flues', 0.35, 0.95, 8)], W: [c('anvils', -0.9, 0.9, 3.4)], E: [c('blades', -0.95, 0.95, 5)], S: [c('anvils', -0.9, 0.3, 3)] },
    vats: { '*': 'hearth' },
    sign: { text: '一、二、一、二', sub: '請配合節拍', pos: [-14.8, 5.6, -0.6], yaw: 90, height: 0.6, color: SIGN.plain },
    hero(k) {
      // 手臂由 theme.ts 的 presses() 放；這裡是牽住手腕的鏈。
      for (const p of k.presses) for (const s of [-1, 1]) k.ruin('greatChain', [p.pos[0] + s * 3.4, k.H + 1, p.pos[2]], { length: 11.6, size: 0.9, end: 'hook' }, { overhang: 12 });
    },
    ground() {},
  },
  /** 鑄模工間：北牆三副巨人盔甲的空模。 */
  molds: {
    styles: ['armor', 'plain', 'hearth'],
    wallStyles: { N: ['plain'] },
    bays: { N: 3 },
    main: ['w'],
    cabinets: ['mold'],
    crown: { N: [c('anvils', -1, 1, 3.4)], W: [c('flues', -0.95, 0.5, 7)], E: [c('blades', -0.2, 0.95, 5)], S: [c('anvils', -0.9, 0.9, 3)] },
    sign: { text: '尺寸：神', sub: '不接受退貨', pos: [12.8, 7, 12], yaw: -90, height: 0.55, color: SIGN.main },
    hero(k) {
      for (const [u, y, w, h] of [[-8.6, 3.5, 6.6, 11], [0, 3.5, 7.4, 13], [8.6, 6.4, 6.6, 10]] as const) k.onWall('armorMold', 'N', u, y, { width: w, height: h, depth: 0.8, content: 'full' }, { overhang: 3 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 14.6], { width: 5, length: 4.4, damage: 0.4 });
    },
  },
  /** 吊車橋廊：熔池上方吊著一把十八公尺長、還沒開鋒的劍。 */
  gantry: {
    styles: ['flue', 'hearth', 'blades'],
    main: ['e', 'w'],
    column: 'chain',
    crown: { N: [c('flues', -0.95, 0, 7), c('anvils', 0.1, 0.95, 3.4)], S: [c('anvils', -0.9, 0.9, 3.4)], W: [c('blades', -0.9, 0.9, 5)], E: [c('flues', -0.9, 0.1, 6)] },
    sign: { text: '刀下留人', sub: '起重 80 t', pos: [-16.8, 3.2, 10], yaw: 90, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.ruin('greatSword', [-6.6, 13.6, 5.6], { length: 18, width: 2.6, thick: 0.7, state: 'raw', point: 'edge', chain: 13 }, { overhang: 9.5 });
    },
    ground() {},
  },
  /** 坩堝大廳：三尊跪著的巨像用背扛起主坩堝。 */
  crucible: {
    styles: ['hearth', 'relief', 'armor', 'flue'],
    main: ['e', 'w'],
    crown: {
      N: [c('flues', -0.45, 0.45, 11), c('blades', -1, -0.6, 6), c('blades', 0.6, 1, 6)], W: [c('anvils', -0.9, 0, 4), c('blades', 0.1, 0.9, 6)],
      E: [c('blades', -0.9, 0, 6), c('anvils', 0.1, 0.9, 4)], S: [c('flues', -0.9, -0.2, 8), c('flues', 0.2, 0.9, 8)],
    },
    falls: [{ dir: 'W', u: 21, width: 7, length: 13 }],
    sign: { text: '祂們沒有工會', sub: '七十年未換班', pos: [26.8, 7.6, -4], yaw: -90, height: 0.8, color: SIGN.main },
    hero(k) {
      k.ruin('greatBowl', [0, 12.9, 0], { radius: 6, height: 4.4, foot: 3.05 }, { overhang: 12.8, beam: { length: 34, strength: 1.3 } });
      for (const yaw of [0, 120, 240]) k.ruin('atlas', [0, 5.4, 0], { height: 7.4, core: 3 }, { yaw, overhang: 3.3 });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 25], { width: 6, length: 4, damage: 0.4 });
    },
  },
  /** 澆鑄長廊：兩側牆裡嵌著四把巨劍，劍尖伸出牆頂；中央兩條渣道是劍形的鑄槽。 */
  casting: {
    styles: ['relief', 'hearth', 'blades'],
    main: ['e'],
    crown: {
      N: [c('flues', -1, -0.4, 9), c('flues', 0.4, 1, 9)], W: [c('anvils', -0.95, -0.75, 4), c('blades', -0.3, 0.1, 5), c('anvils', 0.55, 0.95, 4)],
      E: [c('anvils', -0.45, 0.3, 4), c('blades', 0.75, 0.98, 5)], S: [c('anvils', -0.9, 0.9, 3.4)],
    },
    sign: { text: '未完成 × 4', sub: '甲方改了七十次', pos: [-20.8, 8.4, -15], yaw: 90, height: 0.7, color: SIGN.warn },
    hero(k) {
      for (const [d, u, y, L] of [['E', -24, 7.8, 32], ['W', -19.4, 7.8, 32], ['E', 17, 16.3, 24], ['W', 10.5, 16.3, 24]] as const) k.onWall('greatSword', d, u, y, { length: L, width: L * 0.13, thick: 1.1, state: 'raw', point: 'up', chain: 0 }, { overhang: 6.6 });
    },
    ground(k) {
      // 劍形鑄槽：護手在兩端的門那一側，劍尖朝中央。
      k.ruin('castHilt', [0, 0, -25.1], { width: 6 });
      k.ruin('castHilt', [0, 0, 25.1], { width: 6 }, { yaw: 180 });
    },
  },
  /** 軋鋼廠：軋機吐出的甲片長帶升上屋樑，掛滿整片屋頂。 */
  mill: {
    styles: ['armor', 'flue', 'hearth'],
    main: ['w'],
    crown: { N: [c('flues', -0.9, 0.1, 9), c('anvils', 0.4, 0.9, 4)], W: [c('anvils', -0.95, 0.95, 4)], E: [c('blades', -0.9, 0.9, 6)], S: [c('flues', -0.9, -0.3, 8), c('anvils', 0.3, 0.9, 4)] },
    sign: { text: '一件三噸', sub: '均碼', pos: [-24.8, 5, 12], yaw: 90, height: 0.7, color: SIGN.main },
    hero(k) {
      k.ruin('scaleBelt', [4, 16.25, 0], { length: 16, width: 3, spans: 2, sag: 0.9, start: 12.7 }, { overhang: 3.3, beam: { length: 24, strength: 1.2 } });
      k.ruin('scaleBelt', [0, 16.25, 6.6], { length: 40, width: 2.6, spans: 5, sag: 1.3, start: 0 }, { overhang: 11.8 });
      k.ruin('scaleBelt', [0, 16.25, -7.4], { length: 40, width: 2.6, spans: 5, sag: 1.3, start: 0 }, { yaw: 180, overhang: 11.8 });
      const face = (x: number, z: number, L: number, yaw: number): void => void k.ruin('altarDado', [x, 0, z], { length: L, height: 3.2, panels: 1, ruin: 0.3 }, yaw ? { yaw } : {});
      face(0.5, 1.8, 17, 0);
      face(0.5, -1.8, 17, 180);
      face(-8, 0, 3.6, -90);
      face(9, 0, 3.6, 90);
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 18.6], { width: 5, length: 7, damage: 0.4 });
    },
  },
  /** 爐塔螺旋井：爐心四面的直縫透著火，抬頭是收成正圓的天。 */
  stack: {
    styles: ['hearth', 'flue'],
    main: ['w'],
    crown: {},
    falls: [{ dir: 'N', u: 6, y: 34, width: 5, length: 12 }],
    sign: { text: '往上會涼一點', sub: '一點點', pos: [-10.8, 3.4, 9.4], yaw: 90, height: 0.55, color: SIGN.plain },
    hero(k) {
      k.ruin('skyWell', [0, k.H, 0], { size: 24, radius: 8.6, height: 6 }, { beam: { length: 30, strength: 1.4 } });
      for (const yaw of [0, 90, 180, 270]) k.ruin('furnaceSlit', [Math.round(Math.sin((yaw * Math.PI) / 180)) * 2.5, 0.9, Math.round(Math.cos((yaw * Math.PI) / 180)) * 2.5], { width: 0.9, height: 9.4, depth: 0.12, rungs: 5 }, yaw ? { yaw } : {});
    },
    ground() {},
  },
  /** 上料升降井：四條巨鏈貫穿整口井，升降機柱上是鏈輪。 */
  hoist: {
    styles: ['flue', 'plain'],
    crown: { N: [c('flues', -0.9, 0.9, 7)], S: [c('anvils', -0.9, 0.9, 3)], E: [c('blades', -0.9, 0.5, 5)], W: [c('anvils', -0.8, 0.9, 3)] },
    bareTowers: ['lift'],
    sign: { text: '限乘：一件', sub: '不含你', pos: [8.8, 3, 11], yaw: -90, height: 0.55, color: SIGN.warn },
    hero(k) {
      for (const z of [-3.6, 5.6]) {
        for (const s of [-1, 1]) k.ruin('greatChain', [s * 4.4, k.H + 3.4, z], { length: k.H, size: 1.5, end: 'hook' }, { overhang: 3.2 });
        k.ruin('girder', [0, k.H + 3.4, z], { length: 19, width: 1.8, up: 0.6, down: 0.8, ruin: 0.3 });
      }
      for (const [z, yaw] of [[3, 0], [-1, 180]] as const) for (const y of [3.4, 8, 12.2]) k.ruin('chainWheel', [0, y, z], { radius: 1.7, depth: 0.3 }, yaw ? { yaw } : {});
    },
    ground() {},
  },
  /** 特種合金庫：寶箱後方插著一把已經完成的劍。 */
  vault: {
    styles: ['blades', 'hearth'],
    bays: { N: 3 },
    wallStyles: { N: ['plain'] },
    cabinets: ['blades'],
    crown: { N: [c('anvils', -0.95, -0.3, 3.4), c('anvils', 0.3, 0.95, 3.4)], W: [c('anvils', -0.9, 0.9, 3)], E: [c('flues', -0.9, 0, 6)], S: [c('anvils', -0.8, 0.8, 3)] },
    bareTowers: ['store'],
    sign: { text: '唯一合格品', sub: '不要拔', pos: [6.8, 2.6, 12.8], yaw: 180, height: 0.5, color: SIGN.warn },
    hero(k) {
      k.onWall('greatSword', 'N', 0, 8.02, { length: 21, width: 3.6, thick: 0.9, state: 'finished', point: 'down', chain: 0 }, { overhang: 8, beam: { length: 20, strength: 1.4 } });
      for (const [x, z, yaw] of [[0, -5.5, 0], [0, -8.5, 180], [-1.5, -7, -90], [1.5, -7, 90]] as const) k.ruin('altarDado', [x, 0, z], { length: 3, height: 0.6, panels: 1, ruin: 0 }, yaw ? { yaw } : {});
    },
    ground() {},
  },
  /** 鑄核前廳：整面牆是一張爐膛的臉，門就是嘴；四隻手托著火。 */
  antechamber: {
    styles: ['armor', 'plain'],
    wallStyles: { N: ['plain'] },
    ruin: 0.3,
    crownRuin: 0.3,
    crown: { N: [c('flues', -1, -0.5, 12), c('flues', 0.5, 1, 12)], W: [c('blades', -0.9, 0.9, 6)], E: [c('blades', -0.9, 0.9, 6)], S: [c('anvils', -0.8, 0.8, 3)] },
    vats: { '*': 'arm' },
    rubble: 0.5,
    sign: { text: '祂餓了', sub: '別當下一塊料', pos: [-13.6, 5.6, 18.8], yaw: 180, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.onWall('furnaceGate', 'N', 0, 3, { open: 10.4, clear: 8.3, width: 24, height: 17, depth: 1.6 }, { overhang: 5.8, beam: { length: 30, strength: 1.3 } });
      for (const x of [-11, 11]) for (const z of [0, 10]) k.ruin('fireHand', [x, 12.9, z], { size: 6.6, from: 'up' }, { yaw: x < 0 ? 35 : -35, overhang: 12.8 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 3, -13.4], { width: 7, length: 9, damage: 0.1 });
    },
  },
  /** 礦船機庫：礦船架在石砧上，天車吊著一支還沒敲下去的錘。 */
  hangar: {
    styles: ['flue', 'hearth', 'armor'],
    main: ['e', 'w'],
    crown: { N: [c('flues', -0.2, 0.95, 8)], S: [c('anvils', -0.8, 0.8, 3.4)], E: [c('blades', -0.9, 0.9, 5)], W: [c('anvils', -0.9, 0.9, 3)] },
    sign: { text: '整形外科', sub: '敲一敲就好', pos: [-9.6, 1.9, 8.6], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.ruin('greatHammer', [3, 11.9, -3], { length: 6.2, size: 4.4, chain: 0 }, { overhang: 3.6 });
      k.ruin('anvilBlock', [3, 0, -3], { width: 11.6, depth: 4.2, height: 0.68, style: 'anvil' });
    },
    ground(k) {
      k.ruin('wayFloor', [-10, 0, -12.6], { width: 5, length: 7, damage: 0.4 });
    },
  },
  /** 爐頂觀景台：北牆上的鍛者舉起斷了柄的錘。 */
  overlook: {
    styles: ['hearth', 'armor'],
    wallStyles: { N: ['plain'] },
    main: ['w', 'e'],
    crown: { N: [c('flues', -1, -0.55, 9), c('flues', 0.55, 1, 9)], W: [c('anvils', -0.9, 0.2, 4)], E: [c('blades', -0.8, 0.3, 5)], S: [c('anvils', -0.9, 0.9, 3.4)] },
    sign: { text: '柄斷了', sub: '繼續敲', pos: [-10, 8.6, 14.8], yaw: 180, height: 0.55, color: SIGN.plain },
    hero(k) {
      k.ruin('wallGod', [0, 11, -k.hz + 1.02], { size: 12, turn: -20, out: .9, detail: 1, bust: true }, { overhang: 6, beam: { length: 30, strength: 1.3 } });
    },
    ground(k) {
      k.ruin('disc', [0, 6, 9.4], { radius: 3.8, damage: 0.15, live: true });
    },
  },
  /** 耐火長廊：橫過長廊的巨鏈，掛著一塊塊名牌與布幡。 */
  colonnade: {
    styles: ['hearth', 'plain'],
    pier: 'chained',
    crown: { W: [c('flues', -0.95, 0.95, 6)], E: [c('anvils', -0.95, 0.95, 3.4)], N: [c('blades', -0.9, 0.9, 6)], S: [c('anvils', -0.9, 0.9, 3)] },
    sign: { text: '低頭', sub: '或長矮一點', pos: [-8.8, 2.8, 17.6], yaw: 90, height: 0.55, color: SIGN.accent },
    hero(k) {
      for (const [z, sag] of [[11.5, 3], [-13.6, 3.6]] as const) k.ruin('chainSwag', [0, 16.6, z], { length: 17.6, sag, size: 1, tags: 3 }, { overhang: 9 });
      for (const z of [15, 1]) for (const s of [-1, 1]) k.ruin('banner', [s * 2.5, 11.7, z], { width: 1.7, length: 4.4, tear: 0.6 }, { overhang: 7 });
    },
    ground(k) {
      k.ruin('wayFloor', [-1.2, 0, 17], { width: 4.6, length: 7, damage: 0.3 });
    },
  },
  /** 天車路口：交會處吊著一座裂成兩半的鐵砧。 */
  cross: {
    styles: ['hearth', 'armor', 'relief'],
    main: ['e', 'w'],
    crown: { N: [c('blades', -0.95, -0.3, 6), c('anvils', 0.3, 0.95, 4)], S: [c('anvils', -0.9, 0.1, 3)], E: [c('flues', -0.9, 0.9, 6)], W: [c('blades', -0.9, 0.9, 5)] },
    column: 'hearth',
    sign: { text: '敲太大力', sub: '全額賠償', pos: [-14.8, 3, -7.6], yaw: 90, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.ruin('splitAnvil', [0, 13.2, 0], { size: 11, gap: 2, chain: 14 }, { overhang: 10.4, beam: { length: 26, strength: 1.3 } });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 10], { width: 4, length: 9, damage: 0.4 });
    },
  },
  /** 出渣階：西牆整面冷掉的熔渣瀑布，裂紋裡還有暗紅。 */
  descent: {
    styles: ['flue', 'plain'],
    wallStyles: { W: ['plain'] },
    crown: { W: [c('anvils', -0.95, 0.95, 4)], E: [c('blades', -0.9, 0.2, 6), c('flues', 0.3, 0.9, 7)], S: [c('flues', -0.9, 0.9, 7)], N: [c('anvils', -0.9, 0.9, 4)] },
    sign: { text: '摸起來涼的', sub: '騙你的', pos: [8.8, 11.2, 16.4], yaw: -90, height: 0.6, color: SIGN.warn },
    hero(k) {
      for (const [u, w, l] of [[19, 9, 13], [9.4, 11, 17], [-0.4, 10, 20], [-11, 11, 17]] as const) k.onWall('lavaFall', 'W', u, k.H - 1.6, { width: w, length: l, depth: 1.2, live: false }, { overhang: k.H - 1.8 - l });
    },
    ground(k) {
      k.ruin('disc', [0, 9, 19.4], { radius: 3.4, damage: 0.2, live: true });
    },
  },
  /** 澆鑄台：方台上的倒模，一隻石手已經從裡面伸出來。 */
  mound: {
    styles: ['relief', 'hearth', 'armor'],
    main: ['e'],
    crown: { N: [c('flues', -0.95, -0.3, 8), c('flues', 0.3, 0.95, 8)], S: [c('anvils', -0.95, 0.9, 3)], E: [c('blades', -0.95, 0.4, 6)], W: [c('anvils', -0.5, 0.95, 4)] },
    sign: { text: '還沒乾', sub: '它自己說的', pos: [-12, 4.4, 8.6], yaw: 180, height: 0.55, color: SIGN.main },
    hero(k) {
      k.ruin('handMold', [0, 7.95, 0], { size: 7.4, foot: 1.45 }, { yaw: 160, overhang: 6.8, beam: { length: 26, strength: 1.4 } });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 12], { width: 4.6, length: 9, damage: 0.4 });
    },
  },
  /** 雙線工段：隔牆上立著一面還在敲的盾。 */
  split: {
    styles: ['armor', 'flue', 'hearth'],
    main: ['w'],
    crown: { W: [c('anvils', -0.95, 0.4, 4)], E: [c('blades', -0.9, 0.9, 6)], N: [c('flues', -0.9, 0.1, 7)], S: [c('anvils', 0, 0.95, 3)] },
    bareTowers: ['wall-n', 'wall-m', 'wall-s'],
    sign: { text: '還差三千下', sub: '一人一半', pos: [14.8, 6, 0], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.ruin('greatShield', [2, 7.96, 1], { width: 13, height: 14.4, depth: 1 }, { yaw: 90, overhang: 7.4 });
    },
    ground(k) {
      k.ruin('wayFloor', [-8, 0, 14.4], { width: 4, length: 4, damage: 0.4 });
    },
  },
  /** 模具庫：東牆一頂巨盔，底下的石模裡是盔甲的零件。 */
  stacks: {
    styles: ['blades', 'plain', 'hearth'],
    wallStyles: { E: ['plain'] },
    main: ['w', 'e'],
    cabinets: ['mold', 'blades', 'mold'],
    crown: { N: [c('blades', -0.98, 0.3, 7), c('anvils', 0.4, 0.98, 4)], S: [c('anvils', -0.95, 0.5, 3)], E: [c('flues', -0.95, 0.95, 5)], W: [c('anvils', -0.9, -0.2, 4)] },
    sign: { text: '頭大者優先', sub: '試戴自負', pos: [16.8, 3, 11.8], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.onWall('greatHelm', 'E', 4.4, 9.4, { size: 11, depth: 2.6 }, { overhang: 4.8, beam: { length: 24, strength: 1.2 } });
    },
    ground(k) {
      k.ruin('wayFloor', [11, 0, 12], { width: 4, length: 5, damage: 0.4 });
    },
  },
  /** 點工場：舞台上方的大鐘，兩旁是刻滿名字的石板。 */
  theatre: {
    styles: ['relief', 'armor', 'plain'],
    main: ['e'],
    crown: { N: [c('flues', -0.95, -0.5, 7), c('anvils', 0.7, 0.98, 4)], S: [c('anvils', -0.9, 0.9, 3)], E: [c('blades', -0.95, 0.2, 5)], W: [c('anvils', -0.6, 0.95, 4)] },
    sign: { text: '點名', sub: '沒來的請舉手', pos: [-13.4, 5, -16.8], yaw: 0, height: 0.55, color: SIGN.main },
    hero(k) {
      k.ruin('bell', [4.5, 21.6, -12.6], { radius: 3, height: 6, chain: 7 }, { overhang: 12.9, beam: { length: 26, strength: 1.2 } });
      for (const x of [-1.2, 10.2]) k.onWall('nameSlate', 'N', x, 12.6, { width: 3.6, height: 8, depth: 0.5 }, { overhang: 12 });
    },
    ground(k) {
      k.ruin('disc', [4.5, 1.5, -13.6], { radius: 2.3, damage: 0.1, live: true });
    },
  },
  /** 主高爐：塔身是一隻往上伸的拳頭，指縫裡還有火。 */
  spire: {
    styles: ['armor', 'hearth', 'flue', 'relief'],
    main: ['w', 'e'],
    crown: { N: [c('flues', -0.95, -0.35, 9), c('blades', 0.3, 0.95, 6)], S: [c('anvils', -0.95, -0.3, 4), c('blades', 0.3, 0.9, 6)], W: [c('blades', -0.2, 0.9, 6)], E: [c('anvils', -0.95, 0, 4), c('flues', 0.2, 0.9, 8)] },
    bareTowers: ['spire'],
    falls: [{ dir: 'W', u: 12, width: 7, length: 14 }],
    sign: { text: '不服', sub: '一號爐', pos: [6.8, 2.8, 9.6], yaw: 0, height: 0.6, color: SIGN.warn },
    hero(k) {
      k.ruin('titanFist', [0, 24.9, 0], { width: 12.6, height: 18 }, { overhang: 24, beam: { length: 40, strength: 1.3 } });
    },
    ground(k) {
      k.ruin('starFloor', [0, 0, 0], { radius: 22, inner: 12.6, damage: 0.5 });
    },
  },
  /** 三級爐床：最上層的門上方坐著神像，爐門開在胸口。 */
  steps: {
    styles: ['hearth', 'plain', 'relief'],
    wallStyles: { N: ['plain'] },
    main: ['e', 'w'],
    crown: { N: [c('flues', -1, -0.5, 10), c('flues', 0.5, 1, 10)], W: [c('blades', -0.9, 0.2, 6), c('anvils', 0.3, 0.9, 4)], E: [c('anvils', -0.9, -0.2, 4), c('blades', 0, 0.8, 6)], S: [c('anvils', -0.9, 0.9, 4)] },
    vats: { '*': 'hearth' },
    sign: { text: '心火', sub: '終年不熄', pos: [22.8, 6.8, 2], yaw: -90, height: 0.6, color: SIGN.plain },
    hero(k) {
      k.onWall('hearthGod', 'N', 0, 20, { width: 19, height: 19, depth: 2.4 }, { overhang: 15, beam: { length: 36, strength: 1.3 } });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 9, -22], { width: 7, length: 15, damage: 0.25 });
      k.ruin('wayFloor', [-8, 0, 25], { width: 5, length: 9, damage: 0.4 });
    },
  },
  /** 雙爐平台：兩座島是兩塊砧，橋是一把橫放的劍。 */
  islands: {
    styles: ['hearth', 'armor', 'flue', 'relief'],
    main: ['w', 'e'],
    crown: { N: [c('flues', -0.25, 0.25, 11), c('anvils', 0.6, 1, 4)], S: [c('anvils', -0.4, 0.4, 4)], W: [c('flues', -0.8, 0.8, 9)], E: [c('flues', -0.8, 0.8, 9)] },
    falls: [{ dir: 'S', u: 24, width: 7, length: 12 }],
    sign: { text: '別踩刀刃', sub: '走中間', pos: [-7.6, 5, -20.8], yaw: 0, height: 0.7, color: SIGN.main },
    hero(k) {
      k.ruin('greatSword', [-3.3, 5.3, 0], { length: 44.5, width: 3.6, thick: 0.75, state: 'finished', point: 'flat', chain: 0 }, { overhang: 3 });
      for (const s of [-1, 1]) k.ruin('chainSwag', [0, 20, s * 9], { length: 34, sag: 5, size: 1.1, tags: 3 }, { overhang: 11 });
    },
    ground(k) {
      for (const s of [-1, 1]) k.ruin('wayFloor', [0, 0, s * 14.6], { width: 5.6, length: 9, damage: 0.4 });
    },
  },
  /** 煙道天井：塔身南面一整條直立的爐縫，煙一路往上。 */
  coil: {
    styles: ['flue', 'hearth'],
    main: ['e'],
    crown: { N: [c('blades', -0.9, 0.9, 5)], E: [c('anvils', -0.9, 0.9, 3)], S: [c('anvils', -0.9, 0.2, 3)], W: [c('flues', -0.9, 0.9, 6)] },
    sign: { text: '煙往上走', sub: '你也是', pos: [-12.8, 3, -8.4], yaw: 90, height: 0.55, color: SIGN.plain },
    hero(k) {
      k.ruin('furnaceSlit', [0, 0.2, 5.5], { width: 3.4, height: 26, depth: 0.3, rungs: 10 });
      k.ruin('furnaceSlit', [-5.5, 0.2, 0], { width: 3, height: 26, depth: 0.3, rungs: 10 }, { yaw: -90 });
    },
    ground() {},
  },
  /** 合金庫：三處獎勵上方，各有一隻手替你照著火。 */
  crypt: {
    styles: ['blades', 'armor'],
    cabinets: ['blades'],
    bays: { N: 4 },
    crown: { N: [c('anvils', -0.95, -0.1, 3.4), c('flues', 0.1, 0.95, 8)], W: [c('blades', -0.9, 0.9, 5)], E: [c('anvils', -0.9, 0.9, 3)], S: [c('anvils', 0, 0.9, 3)] },
    bareTowers: ['vault'],
    sign: { text: '一人限取一件', sub: '手會記得', pos: [3.4, 2.8, 10.8], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      k.onWall('fireHand', 'N', 8, 8.2, { size: 3.4, from: 'wall' }, { overhang: 4.8, beam: { length: 16, strength: 1.2 } });
      k.onWall('fireHand', 'N', -10.5, 4.8, { size: 2, from: 'wall' }, { overhang: 3 });
      k.onWall('fireHand', 'N', -5, 13.6, { size: 2.6, from: 'wall' }, { overhang: 11 });
    },
    ground(k) {
      k.ruin('disc', [-3.6, 0, 5], { radius: 2.4, damage: 0.35, live: false });
    },
  },
  /** 鑄像長廊：三對神像，越往裡越完整。 */
  hall: {
    styles: ['armor', 'hearth'],
    wallStyles: { W: ['plain'], E: ['plain'] },
    pier: 'plain',
    slim: ['pil--9--3', 'pil-9--3'],
    ruin: 0.3,
    crownRuin: 0.3,
    crown: { N: [c('flues', -1, -0.4, 12), c('anvils', -0.3, 0.3, 5), c('flues', 0.4, 1, 12)], W: [c('anvils', -0.9, 0.9, 4)], E: [c('anvils', -0.9, 0.9, 4)], S: [c('anvils', -0.9, 0.9, 3)] },
    rubble: 0.5,
    sign: { text: '下一尊是你', sub: '請站好', pos: [-6.6, 4.2, 22.8], yaw: 180, height: 0.55, color: SIGN.warn },
    hero(k) {
      for (const [z, finish] of [[10.6, 0.3], [1.6, 0.65], [-7.6, 1]] as const) for (const d of ['W', 'E'] as const) k.onWall('smithStatue', d, z, 12.4, { height: 14.5, finish }, { overhang: 9.6 });
    },
    ground(k) {
      k.ruin('wayFloor', [0, 0, 8], { width: 6.4, length: 26, damage: 0.15 });
      k.ruin('disc', [0, 3, -16.4], { radius: 3.6, damage: 0.05, live: true });
    },
  },
};

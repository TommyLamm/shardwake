// Boss 競技場的外觀（M7-15）：四區共用同一份幾何（src/world/levels/BossArena.ts），這裡只加沒有碰撞的構件。
//   晴空市區  守門者的觀星台：星圖地面、星座浮雕、連續拱與轉角鐘樓；入口對面的牆頂放低，讓牆外的神軀整個露出來
//   冷卻核心  霜脈的陵寢：跑牆柱是直立的石棺、高台由深坑凍上來的冰柱托住、星圖封在冰下、坑底是黑色的水面（PitMist）（M7-16）
//   熔爐工場  鑄核巨像的鑄造場：地面是和澆道對齊的鑄鐵板與導槽、跑牆柱是立起來的鐵砧、高台由牆角的鎖鏈吊著、坑底是結殼的熔流（PitMist）（M7-16）
//   穹頂植物園  樹心：菌蓋托住高台、樹根穿過星圖，跑牆柱上是樹皮與氣根
// 座標是訓練場的座標（BOSS_ARENA）；任務地圖由 dressArena() 依大門的方向轉換。放置規則和房間相同（tests/boss-arena-dress.test.ts）。
import { ARENA_MOUTH, BOSS_ARENA, type MissionArena } from '@/world/levels/BossArena';
import type { DecorItem, Vec3Tuple } from '@/world/LevelData';
import { placeDecor } from '@/world/rooms/RoomFormat';

type Params = NonNullable<DecorItem['params']>;
type Crown = readonly [kind: string, params: Params, height: number];

/** 一區的競技場怎麼蓋。 */
export interface ArenaStyle {
  /** 立面構件與輪流用的樣式。 */
  bay: string;
  styles: readonly string[];
  /** 立面的凸出（省略 = ARENA_DRESS.depth）：有些樣式的浮雕比束柱更凸。 */
  depth?: number;
  portal: string;
  /** 牆頂：側牆中央、側牆兩旁、入口上方、入口對面（要矮，神軀在那後面）。 */
  crown: { side: Crown; wing: Crown; entry: Crown; far: Crown };
  /** 轉角的塔（入口側較高）。 */
  tower: string;
  /** 地面畫星座；封在冰下。 */
  stars: boolean;
  ice?: boolean;
  /** 鑄鐵地面（和澆道對齊）。 */
  iron?: boolean;
  /** 跑牆柱的外衣（arenaPylon 的 style）與托住高台的東西；省略 = 航跡碑、石臂。 */
  pylon?: 'casket' | 'anvil' | 'stump';
  support?: 'arenaIce' | 'arenaChain' | 'arenaCap';
}

const LOW: Crown = ['crown', { type: 'merlon', ruin: 0.55 }, 1.5];

export const ARENA_DRESSES: Readonly<Record<string, ArenaStyle>> = {
  skyCity: {
    bay: 'bay', styles: ['relief', 'patched', 'relief', 'window', 'relief', 'lattice'], portal: 'portal', tower: 'gatehead', stars: true,
    crown: { side: ['arcade', { ruin: 0.35, bays: 4 }, 9], wing: ['crown', { type: 'wall', ruin: 0.6 }, 5], entry: ['arcade', { ruin: 0.5, bays: 3 }, 8], far: LOW },
  },
  coolantCore: {
    bay: 'tombBay', depth: 0.1, styles: ['relief', 'coffin', 'names', 'relief', 'pipes', 'coffin'], portal: 'portal', tower: 'tombCap', stars: false, ice: true, pylon: 'casket', support: 'arenaIce',
    crown: { side: ['tombCrown', { type: 'pipes', ruin: 0.3 }, 8], wing: ['tombCrown', { type: 'stelae', ruin: 0.5 }, 4], entry: ['tombCrown', { type: 'ridge', ruin: 0.3 }, 6], far: LOW },
  },
  forgeWorks: {
    bay: 'altarBay', styles: ['hearth', 'armor', 'relief', 'blades', 'flue', 'armor'], portal: 'altarGate', tower: 'altarCap', stars: false, iron: true, pylon: 'anvil', support: 'arenaChain',
    crown: { side: ['altarCrown', { type: 'flues', ruin: 0.3 }, 8], wing: ['altarCrown', { type: 'blades', ruin: 0.5 }, 4], entry: ['altarCrown', { type: 'anvils', ruin: 0.3 }, 6], far: LOW },
  },
  domeGarden: {
    bay: 'groveBay', styles: ['rib', 'niche', 'relief', 'root', 'rib', 'relief'], portal: 'groveGate', tower: 'groveCap', stars: true, pylon: 'stump', support: 'arenaCap',
    crown: { side: ['arcade', { ruin: 0.5, bays: 4 }, 8], wing: ['crown', { type: 'wall', ruin: 0.6 }, 4], entry: ['arcade', { ruin: 0.6, bays: 3 }, 7], far: LOW },
  },
};

export const ARENA_DRESS = {
  /** 立面從哪個高度開始（坑底以上；任務地圖的坑底在 −9）：柱子從深坑裡長上來。 */
  foot: -9,
  /** 立面的凸出（外牆可以跑，上限 0.2）。 */
  depth: 0.18,
  /** 轉角塔的邊長與高度（入口側、神軀側）。 */
  towerSize: 5.6,
  towerNear: 13,
  towerFar: 6,
};

/** 訓練場座標的裝飾清單；theme 省略 = 關卡自己的生態區。 */
export function arenaDecor(biome: string, o: { theme?: string; room?: number } = {}): DecorItem[] {
  const S = ARENA_DRESSES[biome] ?? ARENA_DRESSES.skyCity!;
  const T = ARENA_DRESS;
  const A = BOSS_ARENA;
  const D: DecorItem[] = [];
  let seed = 7100;
  const add = (kind: string, pos: Vec3Tuple, params: Params = {}, yaw = 0, extra: Partial<DecorItem> = {}): void => {
    D.push({ kind, params, pos, rot: [0, yaw, 0], seed: seed++, ...(o.theme ? { theme: o.theme } : {}), ...(o.room !== undefined ? { room: o.room } : {}), ...extra });
  };
  const [x0, z0] = A.wallMin;
  const [x1, z1] = A.wallMax;
  const [cx, cz] = A.center;
  const [ez0, ez1] = A.entranceZ;
  const H = A.wallHeight;

  // ── 地面、跑牆柱、高台 ──
  add('arenaFloor', [cx, 0.002, cz], { stars: S.stars, ...(S.ice ? { ice: true } : {}), ...(S.iron ? { iron: true } : {}) });
  const [pw, ph, pd] = A.pylonSize;
  A.pylons.forEach(([x, z]) => add('arenaPylon', [x, 0, z], { width: pw, height: ph, depth: pd, ...(S.pylon ? { style: S.pylon } : {}) }, (x - cx) * (z - cz) > 0 ? 45 : -45));
  const under = A.platformTop - A.platformSize[1];
  A.platforms.forEach(([x, z]) => {
    const [kx, kz] = [x < cx ? x0 : x1, z < cz ? z0 : z1];
    const reach = Math.hypot(x - kx, z - kz) - 3.3;
    add(S.support ?? 'arenaArm', [kx, under, kz], S.support ? { reach } : { reach, left: (x - cx) * (z - cz) > 0 }, (Math.atan2(x - kx, z - kz) * 180) / Math.PI, { overhang: 3 });
  });

  // ── 外牆：束柱從深坑裡一路到牆頂 ──
  const height = H - T.foot;
  let styled = 0;
  /** along = 沿面座標的起訖（構件的 +x 方向為正），at = 沿面座標 → 位置。 */
  const wall = (u0: number, u1: number, n: number, yaw: number, at: (u: number) => Vec3Tuple): void => {
    const w = (u1 - u0) / n;
    for (let i = 0; i < n; i++) {
      const k = styled++;
      add(S.bay, at(u0 + w * (i + 0.5)), { style: S.styles[k % S.styles.length]!, width: w, height, base: 0, foot: 0, shafts: i === n - 1 ? 'both' : 'left', depth: S.depth ?? T.depth, low: S.depth ?? T.depth, ruin: 0.45 }, yaw, { cover: true, ...(k % 3 ? { lite: { style: 'plain' } } : {}) });
    }
  };
  // 轉角留空：束柱不伸進隔壁那面牆的跑牆範圍（那裡有從深坑長上來的手臂）。
  const pad = 1.9;
  const half = (x1 - x0) / 2 - pad;
  wall(-half, half, 6, 0, (u) => [cx + u, T.foot, z0]);
  wall(-half, half, 6, 180, (u) => [cx - u, T.foot, z1]);
  wall(-half, half, 6, -90, (u) => [x1, T.foot, cz + u]);
  // 入口的牆：中間讓給石門。yaw 90 的構件 +x 是世界的 −z。
  const gate = 7.6;
  wall(-half, -gate, 2, 90, (u) => [x0, T.foot, cz - u]);
  wall(gate, half, 2, 90, (u) => [x0, T.foot, cz - u]);
  add(S.portal, [x0, 0, cz], { width: ez1 - ez0, height: 8, live: 1, ruin: 0.4, depth: T.depth }, 90);

  // ── 通道：兩側各兩格淺淺的束柱 ──
  const mouth = A.corridorX[0] + 1.6;
  const span = (x0 - 1 - mouth) / 2;
  for (const [z, yaw] of [[ez0, 0], [ez1, 180]] as const) {
    for (const i of [0, 1]) add(S.bay, [mouth + span * (i + 0.5), 0, z], { style: 'plain', width: span - 0.8, height: 6.9, shafts: 'both', depth: 0.18, low: 0.18, ruin: 0.4 }, yaw);
  }

  // ── 牆頂（碰撞高度以上）──
  const t = 0.5;
  const crown = ([kind, params, h]: Crown, pos: Vec3Tuple, length: number, yaw: number): void => add(kind, pos, { ...params, length, height: h, depth: 1 }, yaw);
  for (const [z, yaw] of [[z0 - t, 0], [z1 + t, 180]] as const) {
    crown(S.crown.side, [cx - 4, H, z], 26, yaw);
    crown(S.crown.wing, [cx + 17, H, z], 13, yaw);
    crown(S.crown.wing, [cx - 23, H, z], 9, yaw);
  }
  crown(S.crown.entry, [x0 - t, H, cz], 24, 90);
  for (const s of [-1, 1]) {
    crown(S.crown.wing, [x0 - t, H, cz + s * 19], 12, 90);
    crown(S.crown.far, [x1 + t, H, cz + s * 17], 18, -90);
  }
  const q = T.towerSize / 2 - 0.6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const h = sx < 0 ? T.towerNear : T.towerFar;
    add(S.tower, [sx < 0 ? x0 - q : x1 + q, H, sz < 0 ? z0 - q : z1 + q], { size: T.towerSize, height: h, open: Math.round(h * 5) / 10, ruin: sx < 0 ? 0.35 : 0.7 }, sx < 0 ? 0 : 180);
  }
  return D;
}

/** 任務地圖：同一份裝飾依大門的方向轉換。 */
export function dressArena(arena: MissionArena, biome: string, room: number): DecorItem[] {
  return arenaDecor(biome, { room }).map((d) => placeDecor({ ...d, pos: [d.pos[0] - ARENA_MOUTH[0], d.pos[1] - ARENA_MOUTH[1], d.pos[2] - ARENA_MOUTH[2]] }, arena.transform));
}

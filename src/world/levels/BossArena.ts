// Boss 競技場（M3-04）：訓練場東側的附屬區（M4-05 的 Boss 房間沿用這份幾何與 BOSS_ARENA 參數）。
//
// 配置（地面頂面 y = 0；-Z 為北）：
//   通道        x[82,94]  z[-66,-58]：從訓練場東牆（高塔區）的開口進來，頂上有門楣；戰鬥中入口有能量屏障（BossSystem 建立）。
//   入口橋      x[94,100] z[-66,-58]：跨過墜落區。
//   主地板      x[100,148] z[-86,-38]（48 × 48 m），中心 (124, -62)。
//   墜落區      主地板與外牆之間寬 6 m 的無底深坑（y < -30 回到入口檢查點，戰鬥中扣血）。
//   外牆        x[93,155] z[-93,-31]，高 16 m：可跑牆、不可抓鉤（抓鉤目標集中在柱子與高台）。
//   跑牆柱      4 根，在對角線半徑約 15.6 m 處，長 7 m、厚 2 m、高 10 m，長邊沿切線方向：可跑牆、可抓鉤，頂上有抓鉤柱。
//               也會擋住旋轉雷射牆（柱後是安全區）。
//   高台        4 座懸空平台在四角上空（頂面 y = 12，6 × 6 m）：可抓鉤，第三階段從這裡才有打到核心的角度。
// 所有基本體都標 noNav（地面敵人不進競技場；Boss 的護衛是飛行敵人），導航網格的範圍與建置時間不變。
import type { Checkpoint, KillVolume, LevelLabel, LevelPrimitive, PrimitiveFlags, Vec3Tuple, Zone } from '@/world/LevelData';
import { alignTransform, transformPoint, transformPrimitive, transformSize, type RoomConnector, type RoomTransform, type WorldConnector } from '@/world/rooms/RoomFormat';
import type { LevelMaterialId } from '@/world/MaterialDefs';

export const BOSS_ARENA = {
  id: 'boss-arena',
  center: [124, -62] as const,
  floorY: 0,
  /** 主地板範圍（xz）。 */
  floorMin: [100, -86] as const,
  floorMax: [148, -38] as const,
  /** 外牆內面（xz）與高度。 */
  wallMin: [94, -92] as const,
  wallMax: [154, -32] as const,
  wallHeight: 16,
  /** 入口（通道與橋的 z 範圍）與通道的 x 範圍。 */
  entranceZ: [-66, -58] as const,
  corridorX: [82, 94] as const,
  /** 能量屏障（戰鬥中關閉入口）：中心、大小（入口橋靠競技場側）。 */
  barrier: { pos: [97, 4, -62] as Vec3Tuple, size: [0.6, 8, 8] as Vec3Tuple },
  /** 跑牆柱：中心（xz）、長、厚、高、長邊方向（yaw°）。 */
  pylons: [
    [113, -73],
    [135, -73],
    [113, -51],
    [135, -51],
  ] as readonly (readonly [number, number])[],
  pylonSize: [7, 10, 2] as const,
  /** 高台：中心（xz）、頂面高度、大小。 */
  platforms: [
    [105, -81],
    [143, -81],
    [105, -43],
    [143, -43],
  ] as readonly (readonly [number, number])[],
  platformTop: 12,
  platformSize: [6, 0.6, 6] as const,
  /** 入口檢查點與 Boss 終端（腳底 xyz，yaw°；終端正面朝 +Z）。 */
  spawn: { pos: [102, 0, -62] as Vec3Tuple, yaw: -90 },
  terminal: { pos: [101.4, 0, -67.2] as Vec3Tuple, yaw: 0 },
  /** 區域（傳送、事件）。 */
  zoneId: 'boss',
} as const;

const NAV: PrimitiveFlags = { noNav: true };

function box(id: string, material: LevelMaterialId, min: Vec3Tuple, max: Vec3Tuple, flags: PrimitiveFlags = NAV): LevelPrimitive {
  return {
    id,
    type: 'box',
    material,
    pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    flags: { ...NAV, ...flags },
  };
}

function glow(id: string, material: LevelMaterialId, min: Vec3Tuple, max: Vec3Tuple): LevelPrimitive {
  return box(id, material, min, max, { noCollide: true });
}

/** 跑牆柱的 yaw（長邊沿切線：對角線方向的垂直方向）。 */
export function pylonYaw(x: number, z: number): number {
  const dx = x - BOSS_ARENA.center[0];
  const dz = z - BOSS_ARENA.center[1];
  return dx * dz > 0 ? 45 : -45;
}

export interface ArenaBuildOptions {
  /** 外牆底部的高度（m；訓練場 -26。M4-05 任務地圖 -10：不超出 Boss 預留空間的下緣，坑底另有地板）。 */
  wallBottom?: number;
  /** 坑底地板（任務地圖：坑底以下可能有其他房間，墜落區要有底）。 */
  pitFloor?: boolean;
}

export function bossArenaPrimitives(opts: ArenaBuildOptions = {}): LevelPrimitive[] {
  const A = BOSS_ARENA;
  const wb = opts.wallBottom ?? -26;
  const P: LevelPrimitive[] = [];
  const [ez0, ez1] = A.entranceZ;
  const [fx0, fz0] = A.floorMin;
  const [fx1, fz1] = A.floorMax;
  const [wx0, wz0] = A.wallMin;
  const [wx1, wz1] = A.wallMax;
  const H = A.wallHeight;
  const noGrapple: PrimitiveFlags = { grappleable: false };

  // ── 通道（訓練場東牆開口 → 競技場）──
  P.push(
    box('boss-corridor-floor', 'grate', [A.corridorX[0], -1, ez0], [A.corridorX[1], 0, ez1]),
    box('boss-corridor-wall-n', 'wall', [A.corridorX[0], -1, ez0 - 1], [wx0 - 1, 7, ez0], noGrapple),
    box('boss-corridor-wall-s', 'wall', [A.corridorX[0], -1, ez1], [wx0 - 1, 7, ez1 + 1], noGrapple),
    box('boss-corridor-roof', 'wall', [A.corridorX[0], 7, ez0 - 1], [wx0 - 1, 8, ez1 + 1], noGrapple),
    box('boss-bridge', 'grate', [wx0, -1, ez0], [fx0, 0, ez1]),
  );
  // ── 主地板與墜落區內壁 ──
  P.push(box('boss-floor', 'arena', [fx0, -1, fz0], [fx1, 0, fz1]));
  P.push(
    box('boss-pit-liner-n', 'pit', [fx0, wb + 1, fz0 - 1], [fx1, -1, fz0]),
    box('boss-pit-liner-s', 'pit', [fx0, wb + 1, fz1], [fx1, -1, fz1 + 1]),
    box('boss-pit-liner-w', 'pit', [fx0 - 1, wb + 1, fz0], [fx0, -1, fz1]),
    box('boss-pit-liner-e', 'pit', [fx1, wb + 1, fz0], [fx1 + 1, -1, fz1]),
  );
  if (opts.pitFloor) P.push(box('boss-pit-floor', 'pit', [wx0, wb, wz0], [wx1, wb + 1, wz1]));
  // ── 外牆（入口在西牆；可跑牆、不可抓鉤）──
  P.push(
    box('boss-wall-n', 'wall', [wx0 - 1, wb, wz0 - 1], [wx1 + 1, H, wz0], noGrapple),
    box('boss-wall-s', 'wall', [wx0 - 1, wb, wz1], [wx1 + 1, H, wz1 + 1], noGrapple),
    box('boss-wall-e', 'wall', [wx1, wb, wz0], [wx1 + 1, H, wz1], noGrapple),
    box('boss-wall-w-n', 'wall', [wx0 - 1, wb, wz0], [wx0, H, ez0], noGrapple),
    box('boss-wall-w-s', 'wall', [wx0 - 1, wb, ez1], [wx0, H, wz1], noGrapple),
    box('boss-wall-w-lintel', 'wall', [wx0 - 1, 8, ez0], [wx0, H, ez1], noGrapple),
  );
  // ── 跑牆柱（長邊沿切線）與頂上的抓鉤柱 ──
  const [pl, ph, pt] = A.pylonSize;
  A.pylons.forEach(([x, z], i) => {
    const yaw = pylonYaw(x, z);
    P.push({ id: `boss-pylon-${i}`, type: 'box', material: 'tower', pos: [x, ph / 2, z], size: [pl, ph, pt], rot: [0, yaw, 0], flags: { ...NAV } });
    P.push({ id: `boss-pylon-${i}-anchor`, type: 'cylinder', material: 'grapple', pos: [x, ph + 1, z], size: [0.6, 2, 0.6], flags: { ...NAV } });
    // 頂緣發光條（洋紅：可跑牆）與底座警示（青）。
    P.push({
      id: `glow-boss-pylon-${i}-top`,
      type: 'box',
      material: 'glowMagenta',
      pos: [x, ph - 0.06, z],
      size: [pl + 0.04, 0.12, pt + 0.04],
      rot: [0, yaw, 0],
      flags: { noCollide: true, noNav: true },
    });
    P.push({
      id: `glow-boss-pylon-${i}-base`,
      type: 'box',
      material: 'glowCyan',
      pos: [x, 0.26, z],
      size: [pl + 0.04, 0.08, pt + 0.04],
      rot: [0, yaw, 0],
      flags: { noCollide: true, noNav: true },
    });
  });
  // ── 高台（懸空，可抓鉤）與台上的抓鉤柱 ──
  const [sx, sy, sz] = A.platformSize;
  A.platforms.forEach(([x, z], i) => {
    const top = A.platformTop;
    P.push(box(`boss-platform-${i}`, 'platform', [x - sx / 2, top - sy, z - sz / 2], [x + sx / 2, top, z + sz / 2], { grappleable: true }));
    // 抓鉤柱在靠外角（不擋住朝中心的射擊線）。
    const ox = Math.sign(x - A.center[0]) * (sx / 2 - 0.6);
    const oz = Math.sign(z - A.center[1]) * (sz / 2 - 0.6);
    P.push({ id: `boss-platform-${i}-anchor`, type: 'cylinder', material: 'grapple', pos: [x + ox, top + 1.25, z + oz], size: [0.6, 2.5, 0.6], flags: { ...NAV } });
    // 下緣發光條（洋紅）：從地面看得出高台的輪廓。
    P.push(
      glow(`glow-boss-platform-${i}-n`, 'glowMagenta', [x - sx / 2, top - sy - 0.02, z - sz / 2], [x + sx / 2, top - sy + 0.08, z - sz / 2 + 0.06]),
      glow(`glow-boss-platform-${i}-s`, 'glowMagenta', [x - sx / 2, top - sy - 0.02, z + sz / 2 - 0.06], [x + sx / 2, top - sy + 0.08, z + sz / 2]),
    );
  });
  // ── 坑緣警示條（主地板四邊，入口橋處斷開）──
  const e = 0.6;
  P.push(
    glow('boss-edge-n', 'hazard', [fx0, 0, fz0], [fx1, 0.03, fz0 + e]),
    glow('boss-edge-s', 'hazard', [fx0, 0, fz1 - e], [fx1, 0.03, fz1]),
    glow('boss-edge-e', 'hazard', [fx1 - e, 0, fz0], [fx1, 0.03, fz1]),
    glow('boss-edge-w-n', 'hazard', [fx0, 0, fz0], [fx0 + e, 0.03, ez0]),
    glow('boss-edge-w-s', 'hazard', [fx0, 0, ez1], [fx0 + e, 0.03, fz1]),
  );
  // ── 外牆頂緣（橘）與地板高度的牆腳線（青；標出墜落區的外緣）──
  const t = 0.06;
  for (const [y0, y1, tag, mat] of [
    [H - 0.28, H - 0.1, 'top', 'glowOrange'],
    [0.2, 0.28, 'base', 'glowCyan'],
  ] as const) {
    P.push(
      glow(`glow-boss-wall-n-${tag}`, mat, [wx0, y0, wz0], [wx1, y1, wz0 + t]),
      glow(`glow-boss-wall-s-${tag}`, mat, [wx0, y0, wz1 - t], [wx1, y1, wz1]),
      glow(`glow-boss-wall-e-${tag}`, mat, [wx1 - t, y0, wz0], [wx1, y1, wz1]),
      glow(`glow-boss-wall-w-n-${tag}`, mat, [wx0, y0, wz0], [wx0 + t, y1, ez0]),
      glow(`glow-boss-wall-w-s-${tag}`, mat, [wx0, y0, ez1], [wx0 + t, y1, wz1]),
    );
  }
  // ── 地面的同心圓標線（電弧區域的半徑：10／17 m；無碰撞）──
  const [cx, cz] = A.center;
  for (const r of [10, 17]) {
    const seg = 32;
    for (let i = 0; i < seg; i += 2) {
      const a = ((i + 0.5) / seg) * Math.PI * 2;
      const len = ((2 * Math.PI * r) / seg) * 0.8;
      P.push({
        id: `boss-ring-${r}-${i}`,
        type: 'box',
        material: 'marker',
        pos: [cx + Math.cos(a) * r, 0.015, cz + Math.sin(a) * r],
        size: [0.18, 0.03, len],
        // 線段沿切線：local Z 對齊切線方向。
        rot: [0, (-a * 180) / Math.PI, 0],
        flags: { noCollide: true, noNav: true },
      });
    }
  }
  // ── 通道的入口框（訓練場側，橘色發光）──
  P.push(
    glow('glow-boss-gate-l', 'glowOrange', [A.corridorX[0] - 0.08, 0, ez0 - 0.2], [A.corridorX[0], 7, ez0]),
    glow('glow-boss-gate-r', 'glowOrange', [A.corridorX[0] - 0.08, 0, ez1], [A.corridorX[0], 7, ez1 + 0.2]),
    glow('glow-boss-gate-top', 'glowOrange', [A.corridorX[0] - 0.08, 6.8, ez0], [A.corridorX[0], 7, ez1]),
  );
  return P;
}

export const BOSS_ZONE: Zone = {
  id: BOSS_ARENA.zoneId,
  name: '守門者競技場',
  pos: [124, 12, -62],
  size: [62, 44, 62],
  event: 'boss:enter',
  spawn: { pos: BOSS_ARENA.spawn.pos, yaw: BOSS_ARENA.spawn.yaw },
};

export const BOSS_CHECKPOINT: Checkpoint = { id: 'cp-boss', pos: BOSS_ARENA.spawn.pos, yaw: BOSS_ARENA.spawn.yaw };

export function bossArenaLabels(): LevelLabel[] {
  const A = BOSS_ARENA;
  return [
    // 訓練場側（高塔區東牆）的入口看板，面向西。
    { text: '守門者競技場 ▶', sub: 'Boss 戰：入口終端長按開始', pos: [79.6, 8.6, -62], yaw: -90, height: 1.1, color: 0xffc080 },
    // 競技場內，入口終端上方。
    { text: '守門者', sub: '點按：切換難度・長按：開始／放棄', pos: [A.terminal.pos[0], 3.4, A.terminal.pos[2] - 0.2], yaw: 0, height: 0.5, color: 0xffc080 },
  ];
}

// ── M4-05：任務地圖的 Boss 競技場 ─────────────────────────────
// 同一份幾何（M3-04）接在任務地圖 Boss 前廳的大門外：local 原點 = 通道入口（訓練場座標 ARENA_MOUTH），入口朝 -X（連接點方向 W）；
// 依大門的世界座標與方向對齊（只有 90° 倍數的旋轉），整個競技場（含通道，深 73 m、寬 62 m、外牆 y −10…16）落在 M4-04 的 Boss 預留空間
// （寬 64、深 76、門底下 10 m 到上方 40 m）內。通道的牆與頂（寬 10、高 8）正好填滿大門的門洞；大門的鐵門改成執行期的閘門（任務流程開關）。
// 墜落區有底（坑底地板在 y −10），坑裡 y −9…−5 是 killVolume：掉下去回到競技場入口的檢查點（Boss 戰中另扣墜落傷害）。

/** 通道入口（訓練場座標；任務地圖 local 原點）。 */
export const ARENA_MOUTH: Vec3Tuple = [BOSS_ARENA.corridorX[0], BOSS_ARENA.floorY, (BOSS_ARENA.entranceZ[0] + BOSS_ARENA.entranceZ[1]) / 2];
/** 任務地圖競技場的外牆底部（local y；Boss 預留空間的下緣是門底下 10 m）。 */
export const MISSION_ARENA_BOTTOM = -10;

export interface MissionArenaGeometry {
  readonly id: string;
  readonly center: readonly [number, number];
  readonly floorY: number;
  readonly floorMin: readonly [number, number];
  readonly floorMax: readonly [number, number];
  readonly wallMin: readonly [number, number];
  readonly wallMax: readonly [number, number];
  readonly wallHeight: number;
  readonly barrier: { readonly pos: readonly [number, number, number]; readonly size: readonly [number, number, number] };
  readonly spawn: { readonly pos: readonly [number, number, number]; readonly yaw: number };
}

export interface MissionArena {
  transform: RoomTransform;
  geometry: MissionArenaGeometry;
  primitives: LevelPrimitive[];
  checkpoint: Checkpoint;
  killVolume: KillVolume;
  zone: Zone;
  /** 撤離點（腳底，世界座標）：入口內側、屏障與第一根柱子之間。 */
  extract: Vec3Tuple;
  /** 整個競技場（含通道）的世界 AABB。 */
  bounds: { min: Vec3Tuple; max: Vec3Tuple };
}

/** 訓練場座標 → 任務地圖世界座標。 */
function arenaPoint(p: readonly [number, number, number], t: RoomTransform): Vec3Tuple {
  return transformPoint([p[0] - ARENA_MOUTH[0], p[1] - ARENA_MOUTH[1], p[2] - ARENA_MOUTH[2]], t);
}

function rectXZ(a: readonly [number, number], b: readonly [number, number], t: RoomTransform): { min: [number, number]; max: [number, number] } {
  const p = arenaPoint([a[0], 0, a[1]], t);
  const q = arenaPoint([b[0], 0, b[1]], t);
  return { min: [Math.min(p[0], q[0]), Math.min(p[2], q[2])], max: [Math.max(p[0], q[0]), Math.max(p[2], q[2])] };
}

/** 大門（Boss 前廳的連接點，世界座標）→ 接在門外的競技場。 */
export function missionArena(door: WorldConnector, idPrefix = 'arena-'): MissionArena {
  const A = BOSS_ARENA;
  const moving = { id: 'arena', spec: door.spec, pos: [0, 0, 0], dir: 'W', width: door.width, height: door.height } as unknown as RoomConnector;
  const t = alignTransform(door, moving);
  const dyaw = t.quarter * 90;
  const primitives = bossArenaPrimitives({ wallBottom: MISSION_ARENA_BOTTOM, pitFloor: true }).map((p) =>
    transformPrimitive({ ...p, pos: [p.pos[0] - ARENA_MOUTH[0], p.pos[1] - ARENA_MOUTH[1], p.pos[2] - ARENA_MOUTH[2]] }, t, idPrefix),
  );
  const floor = rectXZ(A.floorMin, A.floorMax, t);
  const wall = rectXZ(A.wallMin, A.wallMax, t);
  const c = arenaPoint([A.center[0], 0, A.center[1]], t);
  const spawnPos = arenaPoint(A.spawn.pos, t);
  const geometry: MissionArenaGeometry = {
    id: `${idPrefix}${A.id}`,
    center: [c[0], c[2]],
    floorY: t.pos[1] + A.floorY,
    floorMin: floor.min,
    floorMax: floor.max,
    wallMin: wall.min,
    wallMax: wall.max,
    wallHeight: A.wallHeight,
    barrier: { pos: arenaPoint(A.barrier.pos, t), size: transformSize(A.barrier.size, t.quarter) },
    spawn: { pos: spawnPos, yaw: A.spawn.yaw + dyaw },
  };
  const checkpoint: Checkpoint = { id: `${idPrefix}cp-boss`, pos: spawnPos, yaw: A.spawn.yaw + dyaw };
  const [wx0, wz0] = A.wallMin;
  const [wx1, wz1] = A.wallMax;
  const kb = MISSION_ARENA_BOTTOM;
  const killVolume: KillVolume = {
    id: `${idPrefix}pit`,
    pos: arenaPoint([(wx0 + wx1) / 2, kb + 3, (wz0 + wz1) / 2], t),
    size: transformSize([wx1 - wx0, 4, wz1 - wz0], t.quarter),
  };
  const zone: Zone = {
    id: `${idPrefix}boss`,
    name: BOSS_ZONE.name,
    pos: arenaPoint([A.center[0], 12, A.center[1]], t),
    size: transformSize([wx1 - wx0, 44, wz1 - wz0], t.quarter),
    event: 'boss:enter',
    spawn: { pos: spawnPos, yaw: A.spawn.yaw + dyaw },
  };
  const extract = arenaPoint([A.floorMin[0] + 5, 0, A.center[1]], t);
  const lo = arenaPoint([A.corridorX[0], MISSION_ARENA_BOTTOM, wz0 - 1], t);
  const hi = arenaPoint([wx1 + 1, A.wallHeight, wz1 + 1], t);
  const bounds = {
    min: [Math.min(lo[0], hi[0]), Math.min(lo[1], hi[1]), Math.min(lo[2], hi[2])] as Vec3Tuple,
    max: [Math.max(lo[0], hi[0]), Math.max(lo[1], hi[1]), Math.max(lo[2], hi[2])] as Vec3Tuple,
  };
  return { transform: t, geometry, primitives, checkpoint, killVolume, zone, extract, bounds };
}

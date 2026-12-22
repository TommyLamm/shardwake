// 穹頂花園的機關標記（M5-04c）：彈射藤蔓（VineMarker）、孢子霧（SporeCloud）、移動平台（MoverMarker）。
// 與 roomHazards.ts 同一套做法：模組（RoomModule）與任務地圖（MissionLevelData）用相同的欄位，拼接時變換到世界座標。
// 規則（彈射、累積、移動）在 VineSystem.ts、SporeSystem.ts、MoverSystem.ts。純資料，可無頭測試。
import type { Vec3Tuple } from '@/world/LevelData';
import { transformPoint, transformSize, type RoomConnector, type RoomTransform } from '@/world/rooms/RoomFormat';

/** 彈射藤蔓：踩上 pos（墊面中心，半徑 radius）就以固定的飛行時間 time（s）彈到 target（落點，腳底）。 */
export interface VineMarker {
  id: string;
  pos: Vec3Tuple;
  radius: number;
  target: Vec3Tuple;
  time: number;
}

/** 孢子霧：直立圓柱，pos = 底面中心。 */
export interface SporeCloud {
  id: string;
  pos: Vec3Tuple;
  radius: number;
  height: number;
}

/** 移動平台：頂面中心在 from ↔ to 之間往返，size = [x 寬, 厚, z 深]。一個週期 = 去 + 停 + 回 + 停。 */
export interface MoverMarker {
  id: string;
  from: Vec3Tuple;
  to: Vec3Tuple;
  size: Vec3Tuple;
  /** 單程時間與兩端停留（s）。 */
  travel: number;
  dwell: number;
  /** 週期相位（0–1）。 */
  phase: number;
}

export interface GardenHazardSource {
  vines?: readonly VineMarker[];
  sporeClouds?: readonly SporeCloud[];
  movers?: readonly MoverMarker[];
}

/** 彈射墊離連接點、檢查點、出生點的最短距離（m，墊緣起算）：進門與重生不會被彈走。 */
export const VINE_SAFE_DISTANCE = 1.5;
/** 落點離模組牆面的最短距離（m）。 */
export const VINE_LANDING_MARGIN = 1.5;
/** 彈射的水平速度上限（m/s；低於空中的軟上限 22，不會被拖慢而偏離落點）。 */
export const VINE_MAX_SPEED = 20;
/** 孢子霧半徑上限（m）：從中心跑出來的時間遠短於累積時間。 */
export const MAX_SPORE_RADIUS = 4;
export const SPORE_SAFE_DISTANCE = 1;
/** 移動平台的平均速度上限（m/s；走路就跟得上）。 */
export const MOVER_MAX_SPEED = 4;

export function transformVine(v: VineMarker, t: RoomTransform, prefix = ''): VineMarker {
  return { ...v, id: `${prefix}${v.id}`, pos: transformPoint(v.pos, t), target: transformPoint(v.target, t) };
}

export function transformSpore(s: SporeCloud, t: RoomTransform, prefix = ''): SporeCloud {
  return { ...s, id: `${prefix}${s.id}`, pos: transformPoint(s.pos, t) };
}

export function transformMover(m: MoverMarker, t: RoomTransform, prefix = ''): MoverMarker {
  return { ...m, id: `${prefix}${m.id}`, from: transformPoint(m.from, t), to: transformPoint(m.to, t), size: transformSize(m.size, t.quarter) };
}

/** 任務地圖組裝（assemble.ts）：逐房間收集，有內容才寫進地圖資料（其他生態區的資料不變）。 */
export class GardenHazardCollector {
  private readonly vines: VineMarker[] = [];
  private readonly spores: SporeCloud[] = [];
  private readonly movers: MoverMarker[] = [];

  add(m: GardenHazardSource, t: RoomTransform, prefix: string): void {
    for (const v of m.vines ?? []) this.vines.push(transformVine(v, t, prefix));
    for (const s of m.sporeClouds ?? []) this.spores.push(transformSpore(s, t, prefix));
    for (const p of m.movers ?? []) this.movers.push(transformMover(p, t, prefix));
  }

  write(data: { vines?: readonly VineMarker[]; sporeClouds?: readonly SporeCloud[]; movers?: readonly MoverMarker[] }): void {
    if (this.vines.length > 0) data.vines = this.vines;
    if (this.spores.length > 0) data.sporeClouds = this.spores;
    if (this.movers.length > 0) data.movers = this.movers;
  }
}

/** 從 from 出發、time 秒後落在 target 的初速（重力 g）。 */
export function launchVelocity(from: { x: number; y: number; z: number }, target: Vec3Tuple, time: number, g: number, out = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
  const t = Math.max(0.1, time);
  out.x = (target[0] - from.x) / t;
  out.y = (target[1] - from.y) / t + (g * t) / 2;
  out.z = (target[2] - from.z) / t;
  return out;
}

interface HazardRoom extends GardenHazardSource {
  floorLevels: readonly number[];
  connectors: readonly RoomConnector[];
  checkpoints: readonly { id: string; pos: Vec3Tuple }[];
  spawnPoints: readonly { id: string; pos: Vec3Tuple }[];
}

/** 檢查模組的機關標記（validateRoomModule 呼叫；沒有機關的模組回傳空陣列）。gravity：玩家重力（算彈道頂點）。 */
export function validateGardenHazards(m: HazardRoom, min: Vec3Tuple, max: Vec3Tuple, eps: number, gravity = 24): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const uniq = (kind: string, id: string): void => {
    if (!id) errors.push(`${kind}：缺少 id`);
    else if (ids.has(id)) errors.push(`${kind}「${id}」重複`);
    ids.add(id);
  };
  const inside = (p: Vec3Tuple, padX: number, padZ = padX): boolean =>
    p[0] - padX >= min[0] - eps && p[0] + padX <= max[0] + eps && p[1] >= min[1] - eps && p[1] <= max[1] + eps && p[2] - padZ >= min[2] - eps && p[2] + padZ <= max[2] + eps;
  const onFloor = (y: number): boolean => m.floorLevels.some((f) => Math.abs(f - y) <= 0.05);
  /** 圓（中心 p、半徑 r）離門洞、檢查點、出生點的距離不足 gap。 */
  const tooClose = (p: Vec3Tuple, r: number, gap: number): string | null => {
    for (const c of m.connectors) {
      if (Math.abs(c.pos[1] - p[1]) > 3) continue;
      const along = c.dir === 'N' || c.dir === 'S';
      const u = along ? p[0] - c.pos[0] : p[2] - c.pos[2];
      const w = along ? p[2] - c.pos[2] : p[0] - c.pos[0];
      const du = Math.max(0, Math.abs(u) - c.width / 2);
      if (Math.hypot(du, w) < r + gap) return `連接點「${c.id}」`;
    }
    for (const list of [m.checkpoints, m.spawnPoints]) for (const c of list) if (Math.abs(c.pos[1] - p[1]) < 3 && Math.hypot(c.pos[0] - p[0], c.pos[2] - p[2]) < r + gap) return `重生點「${c.id}」`;
    return null;
  };
  for (const v of m.vines ?? []) {
    uniq('彈射藤蔓', v.id);
    if (!(v.radius > 0 && v.radius <= 2) || !(v.time > 0.3 && v.time < 3)) errors.push(`彈射藤蔓「${v.id}」：半徑必須在 (0, 2]、飛行時間必須在 (0.3, 3)`);
    if (!inside(v.pos, v.radius) || !inside(v.target, VINE_LANDING_MARGIN + 1)) errors.push(`彈射藤蔓「${v.id}」：墊子或落點在模組邊界外（或太靠近牆）`);
    if (!onFloor(v.pos[1]) || !onFloor(v.target[1])) errors.push(`彈射藤蔓「${v.id}」：墊子與落點必須在樓層高度上`);
    if (Math.hypot(v.target[0] - v.pos[0], v.target[2] - v.pos[2]) / v.time > VINE_MAX_SPEED) errors.push(`彈射藤蔓「${v.id}」：水平速度超過 ${VINE_MAX_SPEED} m/s`);
    const vy = (v.target[1] - v.pos[1]) / v.time + (gravity * v.time) / 2;
    if (v.pos[1] + (vy * vy) / (2 * gravity) + 2 > max[1] - 0.2) errors.push(`彈射藤蔓「${v.id}」：彈道頂點會撞到天頂`);
    const near = tooClose(v.pos, v.radius, VINE_SAFE_DISTANCE);
    if (near) errors.push(`彈射藤蔓「${v.id}」離${near}太近`);
  }
  for (const s of m.sporeClouds ?? []) {
    uniq('孢子霧', s.id);
    if (!(s.radius > 0 && s.radius <= MAX_SPORE_RADIUS) || !(s.height > 0)) errors.push(`孢子霧「${s.id}」：半徑必須在 (0, ${MAX_SPORE_RADIUS}]、高度必須 > 0`);
    if (!inside(s.pos, s.radius)) errors.push(`孢子霧「${s.id}」在模組邊界外`);
    if (!onFloor(s.pos[1])) errors.push(`孢子霧「${s.id}」不在任何樓層高度上`);
    const near = tooClose(s.pos, s.radius, SPORE_SAFE_DISTANCE);
    if (near) errors.push(`孢子霧「${s.id}」離${near}太近`);
  }
  for (const p of m.movers ?? []) {
    uniq('移動平台', p.id);
    if (!(p.size[0] >= 2 && p.size[1] > 0 && p.size[2] >= 2)) errors.push(`移動平台「${p.id}」：寬與深必須 ≥ 2 m`);
    if (!inside(p.from, p.size[0] / 2, p.size[2] / 2) || !inside(p.to, p.size[0] / 2, p.size[2] / 2)) errors.push(`移動平台「${p.id}」在模組邊界外`);
    if (!(p.travel > 0) || !(p.dwell >= 0.5) || !(p.phase >= 0 && p.phase < 1)) errors.push(`移動平台「${p.id}」：時間不合法（兩端至少停 0.5 s、phase 在 [0, 1)）`);
    const len = Math.hypot(p.to[0] - p.from[0], p.to[1] - p.from[1], p.to[2] - p.from[2]);
    if (!(len > 0.5) || len / p.travel > MOVER_MAX_SPEED) errors.push(`移動平台「${p.id}」：平均速度必須在 (0, ${MOVER_MAX_SPEED}] m/s`);
  }
  return errors;
}

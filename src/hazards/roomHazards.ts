// 房間機關的標記（M5-04a）：結冰地面（IceZone）與液氮噴口（VentMarker）。模組（RoomModule）與任務地圖（MissionData）都用同一種格式，
// 拼接時由 transformIce／transformVent 變換到世界座標。規則（摩擦、週期、傷害）在 IceField.ts、VentSystem.ts。純資料，可無頭測試。
import type { Vec3Tuple } from '@/world/LevelData';
import { transformPoint, transformSize, type RoomConnector, type RoomTransform } from '@/world/rooms/RoomFormat';

/** 結冰地面：軸對齊的矩形，pos = 冰面中心（y = 冰面高度），size = [x 寬, 判定高度, z 深]。 */
export interface IceZone {
  id: string;
  pos: Vec3Tuple;
  size: Vec3Tuple;
}

/** 液氮噴口：從 pos（噴嘴口）沿單位向量 dir 噴出長 length、半徑 radius 的膠囊範圍；phase（0–1）錯開週期。 */
export interface VentMarker {
  id: string;
  pos: Vec3Tuple;
  dir: Vec3Tuple;
  length: number;
  radius: number;
  phase: number;
}

export interface HazardSource {
  iceZones?: readonly IceZone[];
  vents?: readonly VentMarker[];
}

/** 噴口半徑上限（m）：站在正中央的玩家在預警時間內跑得出來（tests/coolant-core.test.ts 以移動數值證明）。 */
export const MAX_VENT_RADIUS = 2;
/** 噴流離連接點門洞、出生點與檢查點的最短距離（m）：進門與重生的位置永遠安全。 */
export const VENT_SAFE_DISTANCE = 1.5;

export function transformIce(z: IceZone, t: RoomTransform, prefix = ''): IceZone {
  return { id: `${prefix}${z.id}`, pos: transformPoint(z.pos, t), size: transformSize(z.size, t.quarter) };
}

export function transformVent(v: VentMarker, t: RoomTransform, prefix = ''): VentMarker {
  return { ...v, id: `${prefix}${v.id}`, pos: transformPoint(v.pos, t), dir: transformPoint(v.dir, { pos: [0, 0, 0], quarter: t.quarter }) };
}

/** 點到噴流中心線（線段）的距離（m）。 */
export function ventDistance(v: Readonly<VentMarker>, x: number, y: number, z: number): number {
  const dx = x - v.pos[0];
  const dy = y - v.pos[1];
  const dz = z - v.pos[2];
  const t = Math.min(v.length, Math.max(0, dx * v.dir[0] + dy * v.dir[1] + dz * v.dir[2]));
  return Math.hypot(dx - v.dir[0] * t, dy - v.dir[1] * t, dz - v.dir[2] * t);
}

interface HazardRoom extends HazardSource {
  floorLevels: readonly number[];
  connectors: readonly RoomConnector[];
  checkpoints: readonly { id: string; pos: Vec3Tuple }[];
  spawnPoints: readonly { id: string; pos: Vec3Tuple }[];
}

/** 檢查模組的機關標記（validateRoomModule 呼叫；沒有機關的模組回傳空陣列）。 */
export function validateRoomHazards(m: HazardRoom, min: Vec3Tuple, max: Vec3Tuple, eps: number): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const uniq = (kind: string, id: string): void => {
    if (!id) errors.push(`${kind}：缺少 id`);
    else if (ids.has(id)) errors.push(`${kind}「${id}」重複`);
    ids.add(id);
  };
  const inside = (x: number, y: number, z: number, pad: number): boolean =>
    x - pad >= min[0] - eps && x + pad <= max[0] + eps && y >= min[1] - eps && y <= max[1] + eps && z - pad >= min[2] - eps && z + pad <= max[2] + eps;
  for (const z of m.iceZones ?? []) {
    uniq('結冰地面', z.id);
    if (!(z.size[0] > 0 && z.size[1] > 0 && z.size[2] > 0)) errors.push(`結冰地面「${z.id}」：尺寸必須 > 0`);
    if (!inside(z.pos[0] - z.size[0] / 2, z.pos[1], z.pos[2] - z.size[2] / 2, 0) || !inside(z.pos[0] + z.size[0] / 2, z.pos[1], z.pos[2] + z.size[2] / 2, 0)) errors.push(`結冰地面「${z.id}」在模組邊界外`);
    if (!m.floorLevels.some((y) => Math.abs(y - z.pos[1]) <= 0.05)) errors.push(`結冰地面「${z.id}」不在任何樓層高度上`);
  }
  for (const v of m.vents ?? []) {
    uniq('噴口', v.id);
    if (Math.abs(Math.hypot(v.dir[0], v.dir[1], v.dir[2]) - 1) > 1e-6) errors.push(`噴口「${v.id}」：dir 必須是單位向量`);
    if (!(v.length > 0) || !(v.radius > 0 && v.radius <= MAX_VENT_RADIUS)) errors.push(`噴口「${v.id}」：長度必須 > 0、半徑必須在 (0, ${MAX_VENT_RADIUS}]`);
    if (!(v.phase >= 0 && v.phase < 1)) errors.push(`噴口「${v.id}」：phase 必須在 [0, 1)`);
    const end: Vec3Tuple = [v.pos[0] + v.dir[0] * v.length, v.pos[1] + v.dir[1] * v.length, v.pos[2] + v.dir[2] * v.length];
    if (!inside(v.pos[0], v.pos[1], v.pos[2], 0) || !inside(end[0], end[1], end[2], 0)) errors.push(`噴口「${v.id}」在模組邊界外`);
    const near = (p: Vec3Tuple): boolean => ventDistance(v, p[0], p[1] + 0.9, p[2]) < v.radius + VENT_SAFE_DISTANCE;
    for (const c of m.connectors) {
      const along = c.dir === 'N' || c.dir === 'S';
      for (const f of [-0.4, 0, 0.4]) {
        if (near([c.pos[0] + (along ? f * c.width : 0), c.pos[1], c.pos[2] + (along ? 0 : f * c.width)])) {
          errors.push(`噴口「${v.id}」離連接點「${c.id}」太近`);
          break;
        }
      }
    }
    for (const c of m.checkpoints) if (near(c.pos)) errors.push(`噴口「${v.id}」離檢查點「${c.id}」太近`);
    for (const s of m.spawnPoints) if (near(s.pos)) errors.push(`噴口「${v.id}」離出生點「${s.id}」太近`);
  }
  return errors;
}
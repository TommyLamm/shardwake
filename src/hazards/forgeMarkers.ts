// 熔爐工區的機關標記（M5-04b）：熔融地面（MoltenZone）、輸送帶（BeltZone）、液壓機（PressMarker）。模組（RoomModule）與任務地圖
// （MissionLevelData）都用同一種格式，拼接時變換到世界座標。規則在 ForgeHazards.ts。純資料，可無頭測試。
import type { Vec3Tuple } from '@/world/LevelData';
import { doorwayBox, solidAabbs, transformPoint, transformSize, type RoomConnector, type RoomTransform } from '@/world/rooms/RoomFormat';
import type { LevelPrimitive } from '@/world/LevelData';

/** 熔融地面：軸對齊的矩形，pos = 表面中心（y = 表面高度），size = [x 寬, 判定高度, z 深]。 */
export interface MoltenZone {
  id: string;
  pos: Vec3Tuple;
  size: Vec3Tuple;
}

/** 輸送帶：站上去附加固定的水平速度（dir 單位向量 × speed m/s）。 */
export interface BeltZone {
  id: string;
  pos: Vec3Tuple;
  size: Vec3Tuple;
  dir: Vec3Tuple;
  speed: number;
}

/** 液壓機：壓板停在地面以上 travel 公尺，週期性壓到地面。pos = 壓板正下方的地面中心，size = [x 寬, travel, z 深]。 */
export interface PressMarker {
  id: string;
  pos: Vec3Tuple;
  size: Vec3Tuple;
  phase: number;
}

export interface ForgeHazardSource {
  moltenZones?: readonly MoltenZone[];
  belts?: readonly BeltZone[];
  presses?: readonly PressMarker[];
}

/** 輸送帶速度上限（m/s）：低於蹲走速度，任何姿勢都能逆著走，不會被推進危險區。 */
export const MAX_BELT_SPEED = 3.2;
/** 壓板的最大邊長（m）：從正中央在預警時間內跑得出去（tests/forge-works.test.ts 證明）。 */
export const MAX_PRESS_SIZE = 5;
/** 壓板抬起時的淨高下限（m）：站立（1.8 m）與大型敵人都走得過。 */
export const MIN_PRESS_TRAVEL = 3;
/** 壓板四周（玩家站立高度內）沒有任何碰撞體的寬度（m）：壓下時一定有地方可以站，不會被擠進牆。 */
export const PRESS_CLEARANCE = 1.2;
/** 機關離門洞、出生點與檢查點的最短距離（m）。 */
export const FORGE_SAFE_DISTANCE = 1.5;

const rotateDir = (d: Vec3Tuple, t: RoomTransform): Vec3Tuple => transformPoint(d, { pos: [0, 0, 0], quarter: t.quarter });

export function transformMolten(z: MoltenZone, t: RoomTransform, prefix = ''): MoltenZone {
  return { id: `${prefix}${z.id}`, pos: transformPoint(z.pos, t), size: transformSize(z.size, t.quarter) };
}

export function transformBelt(b: BeltZone, t: RoomTransform, prefix = ''): BeltZone {
  return { ...b, id: `${prefix}${b.id}`, pos: transformPoint(b.pos, t), size: transformSize(b.size, t.quarter), dir: rotateDir(b.dir, t) };
}

export function transformPress(p: PressMarker, t: RoomTransform, prefix = ''): PressMarker {
  return { ...p, id: `${prefix}${p.id}`, pos: transformPoint(p.pos, t), size: transformSize(p.size, t.quarter) };
}

/** 任務地圖：把一間房的熔爐機關變換後加進 out（沒有機關的房間不動作）。 */
export function collectForgeHazards(m: ForgeHazardSource, t: RoomTransform, prefix: string, out: Required<{ [K in keyof ForgeHazardSource]: unknown[] }>): void {
  for (const z of m.moltenZones ?? []) out.moltenZones.push(transformMolten(z, t, prefix));
  for (const b of m.belts ?? []) out.belts.push(transformBelt(b, t, prefix));
  for (const p of m.presses ?? []) out.presses.push(transformPress(p, t, prefix));
}

interface ForgeRoom extends ForgeHazardSource {
  primitives: readonly LevelPrimitive[];
  floorLevels: readonly number[];
  connectors: readonly RoomConnector[];
  checkpoints: readonly { id: string; pos: Vec3Tuple }[];
  spawnPoints: readonly { id: string; pos: Vec3Tuple }[];
  enemySpawns: readonly { group: string; pos: Vec3Tuple }[];
  lootSpots: readonly { id: string; pos: Vec3Tuple }[];
}

/** 點到矩形（xz）的距離（m；在裡面 = 0）。 */
export function rectDistance(z: { pos: Vec3Tuple; size: Vec3Tuple }, x: number, zz: number): number {
  return Math.hypot(Math.max(0, Math.abs(x - z.pos[0]) - z.size[0] / 2), Math.max(0, Math.abs(zz - z.pos[2]) - z.size[2] / 2));
}

/** 檢查模組的熔爐機關（validateRoomModule 呼叫；沒有機關的模組回傳空陣列）。 */
export function validateForgeHazards(m: ForgeRoom, min: Vec3Tuple, max: Vec3Tuple, eps: number): string[] {
  const errors: string[] = [];
  const molten = m.moltenZones ?? [];
  const belts = m.belts ?? [];
  const presses = m.presses ?? [];
  if (molten.length + belts.length + presses.length === 0) return errors;
  const ids = new Set<string>();
  const base = (kind: string, z: { id: string; pos: Vec3Tuple; size: Vec3Tuple }): void => {
    if (!z.id || ids.has(z.id)) errors.push(`${kind}「${z.id}」：缺少 id 或重複`);
    ids.add(z.id);
    if (!(z.size[0] > 0 && z.size[1] > 0 && z.size[2] > 0)) errors.push(`${kind}「${z.id}」：尺寸必須 > 0`);
    if (z.pos[0] - z.size[0] / 2 < min[0] - eps || z.pos[0] + z.size[0] / 2 > max[0] + eps || z.pos[2] - z.size[2] / 2 < min[2] - eps || z.pos[2] + z.size[2] / 2 > max[2] + eps) errors.push(`${kind}「${z.id}」在模組邊界外`);
    if (!m.floorLevels.some((y) => Math.abs(y - z.pos[1]) <= 0.05)) errors.push(`${kind}「${z.id}」不在任何樓層高度上`);
  };
  /** 會造成傷害的機關：離門洞、檢查點、出生點夠遠。 */
  const safe = (kind: string, z: { id: string; pos: Vec3Tuple; size: Vec3Tuple }): void => {
    for (const c of m.connectors) {
      if (Math.abs(c.pos[1] - z.pos[1]) > 2) continue;
      const b = doorwayBox(c, 0.1);
      const dx = Math.max(0, Math.max(b.min[0] - (z.pos[0] + z.size[0] / 2), z.pos[0] - z.size[0] / 2 - b.max[0]));
      const dz = Math.max(0, Math.max(b.min[2] - (z.pos[2] + z.size[2] / 2), z.pos[2] - z.size[2] / 2 - b.max[2]));
      if (Math.hypot(dx, dz) < FORGE_SAFE_DISTANCE) errors.push(`${kind}「${z.id}」離連接點「${c.id}」太近`);
    }
    for (const c of [...m.checkpoints, ...m.spawnPoints]) if (Math.abs(c.pos[1] - z.pos[1]) < 2 && rectDistance(z, c.pos[0], c.pos[2]) < FORGE_SAFE_DISTANCE) errors.push(`${kind}「${z.id}」離「${c.id}」太近`);
  };
  for (const z of molten) {
    base('熔融地面', z);
    safe('熔融地面', z);
    for (const s of m.enemySpawns) if (Math.abs(s.pos[1] - z.pos[1]) < 1 && rectDistance(z, s.pos[0], s.pos[2]) < 0.8) errors.push(`熔融地面「${z.id}」蓋住生成點 ${s.group} (${s.pos.join(',')})`);
    for (const l of m.lootSpots) if (Math.abs(l.pos[1] - z.pos[1]) < 1 && rectDistance(z, l.pos[0], l.pos[2]) < 1) errors.push(`熔融地面「${z.id}」蓋住寶物點「${l.id}」`);
  }
  for (const b of belts) {
    base('輸送帶', b);
    if (Math.abs(Math.hypot(b.dir[0], b.dir[1], b.dir[2]) - 1) > 1e-6 || b.dir[1] !== 0) errors.push(`輸送帶「${b.id}」：dir 必須是水平單位向量`);
    if (!(b.speed > 0 && b.speed <= MAX_BELT_SPEED)) errors.push(`輸送帶「${b.id}」：速度必須在 (0, ${MAX_BELT_SPEED}]`);
    // 站著不動被送到帶尾後不會直接進熔融：帶尾外 1 m 內沒有熔融。
    const ex = b.pos[0] + b.dir[0] * (b.size[0] / 2 + 0.5);
    const ez = b.pos[2] + b.dir[2] * (b.size[2] / 2 + 0.5);
    for (const z of molten) if (Math.abs(z.pos[1] - b.pos[1]) < 1 && rectDistance(z, ex, ez) < 0.5) errors.push(`輸送帶「${b.id}」的帶尾通往熔融地面「${z.id}」`);
  }
  const solids = presses.length > 0 ? solidAabbs({ primitives: [...m.primitives] }) : [];
  for (const p of presses) {
    base('液壓機', p);
    safe('液壓機', p);
    if (p.size[0] > MAX_PRESS_SIZE || p.size[2] > MAX_PRESS_SIZE) errors.push(`液壓機「${p.id}」：邊長必須 ≤ ${MAX_PRESS_SIZE}`);
    if (!(p.size[1] >= MIN_PRESS_TRAVEL)) errors.push(`液壓機「${p.id}」：行程必須 ≥ ${MIN_PRESS_TRAVEL}`);
    if (!(p.phase >= 0 && p.phase < 1)) errors.push(`液壓機「${p.id}」：phase 必須在 [0, 1)`);
    const hx = p.size[0] / 2 + PRESS_CLEARANCE - eps;
    const hz = p.size[2] / 2 + PRESS_CLEARANCE - eps;
    for (const { prim, box } of solids) {
      if (box.max[0] <= p.pos[0] - hx || box.min[0] >= p.pos[0] + hx || box.max[2] <= p.pos[2] - hz || box.min[2] >= p.pos[2] + hz) continue;
      if (box.max[1] <= p.pos[1] + 0.05 || box.min[1] >= p.pos[1] + 2.2) continue;
      errors.push(`液壓機「${p.id}」旁邊 ${PRESS_CLEARANCE} m 內有碰撞體「${prim.id}」`);
    }
    for (const z of molten) if (Math.abs(z.pos[1] - p.pos[1]) < 1 && Math.abs(z.pos[0] - p.pos[0]) < z.size[0] / 2 + hx && Math.abs(z.pos[2] - p.pos[2]) < z.size[2] / 2 + hz) errors.push(`液壓機「${p.id}」旁邊有熔融地面「${z.id}」`);
  }
  return errors;
}

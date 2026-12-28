// 任務目標的擺放（M4-05）：生成的任務地圖（M4-04）+ 任務終端的選擇 → 各目標的房間與位置。純函式、只用 Rng（種子衍生）：
// 相同種子 + 相同目標類型 = 相同擺放，可無頭測試。
//
// - 殲滅：主線上所有有遭遇戰的戰鬥區。
// - 上傳防守：主線最後一個戰鬥區（最後兩個裡優先選大型戰鬥）；上傳信標放在最靠近房間中心的敵人生成點（一定在地面上）。
//   這個房間原本的遭遇戰換成上傳防守的計時波次。
// - 回收晶核：主線上 count 個不同的房間（戰鬥區與過場房間；不足時重複使用房間的另一個生成點），收集器在 Boss 前廳靠近大門的檢查點。
// - 刺殺精英：主線進度 ≥ minProgress 的戰鬥區挑一個；目標在玩家進入房間時生成在最靠近房間中心的生成點。
// - Boss 戰：沒有主要目標的擺放（Boss 大門一開始就開著）。
// - 撤離：競技場入口內側（missionArena 的 extract）。
import { Rng, hashSeed } from '@/core/Rng';
import type { Vec3Tuple } from '@/world/LevelData';
import { transformPoint } from '@/world/rooms/RoomFormat';
import type { MissionArena } from '@/world/levels/BossArena';
import type { Mission, PlacedRoom, RoomLibrary } from '@/missions/generator';
import { biomeLibrary } from '@/missions/generator';
import { MISSION_FLOW_CONFIG, type MissionFlowConfig, type ObjectiveKind } from '@/missions/flow/config';

export interface PlanPoint {
  room: number;
  pos: Vec3Tuple;
}

export interface MissionPlan {
  seed: number;
  objective: ObjectiveKind;
  /** 主線上有遭遇戰的戰鬥區（殲滅的目標；主線順序）。 */
  combatRooms: number[];
  uplink: PlanPoint | null;
  cores: (PlanPoint & { id: string })[];
  collector: Vec3Tuple | null;
  target: PlanPoint | null;
  /** Boss 前廳（房間序號）。 */
  antechamber: number;
  /** 撤離點（腳底）。 */
  extract: Vec3Tuple;
  arena: MissionArena;
  /** 預估擊毀數（任務終端的預估獎勵）。 */
  expectedKills: number;
}

export class MissionPlanError extends Error {}

function center(r: PlacedRoom): [number, number] {
  return [(r.bounds.min[0] + r.bounds.max[0]) / 2, (r.bounds.min[2] + r.bounds.max[2]) / 2];
}

/** 房間的敵人生成點（地面、世界座標）。 */
export function roomGroundPoints(r: PlacedRoom, lib: RoomLibrary): Vec3Tuple[] {
  const m = lib.byId.get(r.moduleId)?.module;
  if (!m) return [];
  return m.enemySpawns.map((s) => transformPoint(s.pos, r.transform));
}

function closestTo(points: readonly Vec3Tuple[], c: readonly [number, number]): Vec3Tuple | null {
  let best: Vec3Tuple | null = null;
  let bd = Infinity;
  for (const p of points) {
    const d = Math.hypot(p[0] - c[0], p[2] - c[1]);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** 威脅值換算預估擊毀數（平均威脅約 2.2）。 */
const AVG_THREAT = 2.2;
export const expectedKills = (budget: number): number => Math.round(budget / AVG_THREAT) + 3;

/** 晶核浮在地面上方。檢查實心掩體與花台，排除不參與碰撞的裝飾。 */
export function coreClear(mission: Mission, [x, y, z]: Vec3Tuple): boolean {
  return !mission.data.primitives.some((p) => {
    if (p.flags?.noCollide || (p.type !== 'box' && p.type !== 'cylinder')) return false;
    if (Math.abs(y + 1.1 - p.pos[1]) > p.size[1] / 2 + 0.3) return false;
    const dx = x - p.pos[0], dz = z - p.pos[2];
    if (p.type === 'cylinder') return Math.hypot(dx, dz) < p.size[0] / 2 + 0.2;
    const a = (p.rot?.[1] ?? 0) * Math.PI / 180;
    return Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) < p.size[0] / 2 + 0.2 &&
      Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) < p.size[2] / 2 + 0.2;
  });
}

export function planMission(mission: Mission, objective: ObjectiveKind, cfg: MissionFlowConfig = MISSION_FLOW_CONFIG, lib: RoomLibrary = biomeLibrary(mission.biome, mission.config)): MissionPlan {
  const L = mission.layout;
  if (!mission.arena) throw new MissionPlanError('任務地圖沒有 Boss 競技場');
  const rng = new Rng((mission.seed ^ hashSeed(`shardwake:objective:${objective}`)) >>> 0);
  const rooms = L.rooms;
  const main = L.mainPath.map((i) => rooms[i]!);
  const encRooms = new Set(mission.content.encounters.map((e) => e.room));
  const combat = main.filter((r) => r.role === 'combat' && encRooms.has(r.index));
  const antechamber = main[main.length - 1]!.index;
  const plan: MissionPlan = {
    seed: mission.seed,
    objective,
    combatRooms: combat.map((r) => r.index),
    uplink: null,
    cores: [],
    collector: null,
    target: null,
    antechamber,
    extract: mission.arena.extract,
    arena: mission.arena,
    expectedKills: expectedKills(mission.content.totalBudget),
  };
  const pointIn = (r: PlacedRoom): Vec3Tuple | null => closestTo(roomGroundPoints(r, lib), center(r));
  switch (objective) {
    case 'exterminate':
      if (combat.length === 0) throw new MissionPlanError('沒有戰鬥區');
      break;
    case 'uplink': {
      if (combat.length === 0) throw new MissionPlanError('沒有戰鬥區');
      const last2 = combat.slice(-2);
      const host = [...last2].reverse().find((r) => r.kind === 'largeCombat') ?? last2[last2.length - 1]!;
      const pos = pointIn(host);
      if (!pos) throw new MissionPlanError('上傳房間沒有生成點');
      plan.uplink = { room: host.index, pos };
      break;
    }
    case 'cores': {
      const hosts = main.filter((r) => r.role === 'combat' || r.role === 'transit');
      const points = new Map(hosts.map((r) => [r.index, roomGroundPoints(r, lib).filter((p) => coreClear(mission, p))]));
      const order = rng.shuffle([...hosts]).filter((r) => points.get(r.index)!.length > 0);
      const used = new Map<number, Vec3Tuple[]>();
      for (let i = 0; i < Math.max(1, Math.round(cfg.cores.count)); i++) {
        const r = order[i % Math.max(1, order.length)];
        if (!r) break;
        const pts = points.get(r.index)!;
        const taken = used.get(r.index) ?? [];
        // 同一個房間的晶核彼此至少隔 4 m。
        const free = pts.filter((p) => taken.every((q) => Math.hypot(p[0] - q[0], p[2] - q[2]) >= 4));
        const pos = rng.pick(free.length > 0 ? free : pts);
        if (!pos) continue;
        taken.push(pos);
        used.set(r.index, taken);
        plan.cores.push({ id: `core-${plan.cores.length}`, room: r.index, pos });
      }
      if (plan.cores.length === 0) throw new MissionPlanError('沒有可以放晶核的房間');
      // 收集器：Boss 前廳靠近大門的檢查點（RoomKit 在每個連接點內側 3 m 放一個）。
      const cpId = `r${antechamber}-cp-${L.bossDoor.connector}`;
      const cp = mission.data.checkpoints.find((c) => c.id === cpId);
      const door = L.bossDoor.world;
      plan.collector = cp ? [...cp.pos] : [door.pos[0], door.pos[1], door.pos[2]];
      break;
    }
    case 'assassinate': {
      const n = combat.length;
      if (n === 0) throw new MissionPlanError('沒有戰鬥區');
      const late = combat.filter((_, i) => (n > 1 ? i / (n - 1) : 1) >= cfg.assassinate.minProgress);
      const host = rng.pick(late.length > 0 ? late : combat)!;
      const pos = pointIn(host);
      if (!pos) throw new MissionPlanError('目標房間沒有生成點');
      plan.target = { room: host.index, pos };
      break;
    }
    case 'boss':
      break;
  }
  return plan;
}

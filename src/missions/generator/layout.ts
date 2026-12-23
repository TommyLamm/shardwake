// 任務地圖的路徑圖與擺放（M4-04）：種子 → 主線（入口 → 3–6 個戰鬥區（中間可插過場房間）→ Boss 前廳 → Boss 預留空間）
// + 0–3 條支線（寶物房、精英房），再把每個房間擺到世界座標。
//
// 擺放：從入口開始，每一間挑一個連接點與前一間開著的連接點配對（規格相同、方向相反：alignTransform），
// 檢查世界 AABB 不和已擺好的房間重疊（相接的面可以貼齊）、地面高度在範圍內；擺不下就換連接點、換模組，
// 都不行就回到上一間換出口（深度優先回溯）。步數超過上限或任務長度不在範圍內時，用衍生的亂數重新規劃整張地圖。
// Boss 前廳的大門外預留競技場的空間（M4-05 接上 M3-04 的競技場），之後擺的房間也不能佔用。
// 只用 Rng（相同種子 + 相同設定 = 相同地圖）；純函式，可無頭測試。
import { Rng } from '@/core/Rng';
import type { Vec3Tuple } from '@/world/LevelData';
import {
  alignTransform,
  connectorWorld,
  connectorsCompatible,
  dirVector,
  oppositeDir,
  worldBounds,
  type ConnectorDir,
  type RoomKind,
  type RoomTransform,
  type WorldConnector,
} from '@/world/rooms/RoomFormat';
import type { MissionGenConfig } from '@/missions/generator/config';
import type { LibraryRoom, RoomLibrary } from '@/missions/generator/library';

/** 軸對齊盒（世界座標）。 */
export interface Box {
  readonly min: Vec3Tuple;
  readonly max: Vec3Tuple;
}

export type MissionRole = 'entry' | 'transit' | 'combat' | 'antechamber' | 'branch';
export type BranchKind = 'loot' | 'elite';

export interface PlacedRoom {
  index: number;
  moduleId: string;
  kind: RoomKind;
  role: MissionRole;
  /** 支線房間：寶物房或精英房（支線的走廊也標上所屬支線的種類）。 */
  branch?: BranchKind;
  transform: RoomTransform;
  bounds: Box;
  /** 從哪一間接過來（入口 null）。 */
  parent: number | null;
  /** 自己接到 parent 的連接點、parent 那邊的連接點。 */
  entryConnector: string | null;
  parentConnector: string | null;
  /** 主線順序（入口 0；支線房間 = 接上的主線房間的順序）。 */
  depth: number;
  /** 戰鬥區編號（第幾個戰鬥區，從 0 起；其他房間 null）。 */
  combatIndex: number | null;
}

export interface MissionConnection {
  a: number;
  aConnector: string;
  b: number;
  bConnector: string;
  /** 門洞底邊中心（世界座標）。 */
  pos: Vec3Tuple;
  /** 從 a 往 b 的方向（a 的連接點朝外的方向）。 */
  dir: ConnectorDir;
  spec: string;
}

export interface SealedConnector {
  room: number;
  connector: string;
}

export interface MissionLayout {
  seed: number;
  /** 第幾次規劃成功（0 起）與總擺放步數。 */
  attempt: number;
  steps: number;
  rooms: PlacedRoom[];
  connections: MissionConnection[];
  /** 主線房間（入口 → Boss 前廳）。 */
  mainPath: number[];
  /** 每條支線的房間（從主線往外）。 */
  branches: { kind: BranchKind; rooms: number[] }[];
  /** 沒用到的連接點（封牆）。Boss 前廳通往競技場的大門不在這裡（見 bossDoor）。 */
  sealed: SealedConnector[];
  bossDoor: { room: number; connector: string; world: WorldConnector };
  /** Boss 競技場的預留空間。 */
  bossReserve: Box;
  /** 所有房間 + 預留空間的範圍。 */
  bounds: Box;
  /** 戰鬥區數量、估計長度（分鐘）。 */
  combatZones: number;
  minutes: number;
}

export class MissionGenError extends Error {
  /** 失敗前用了幾步。 */
  steps = 0;
}

interface Slot {
  role: MissionRole;
  kinds: RoomKind[];
}

const EPS = 1e-6;

function aabbOverlap(a: Box, b: Box, shrink = 0.01): boolean {
  for (let i = 0; i < 3; i++) if (a.max[i]! - shrink <= b.min[i]! || b.max[i]! - shrink <= a.min[i]!) return false;
  return true;
}

/** 大門外的預留空間：沿大門方向往外 depth、寬 width（以門為中心）、從門底往下 10 m 到往上 height。 */
export function bossReserveBox(door: WorldConnector, cfg: Pick<MissionGenConfig, 'bossReserveWidth' | 'bossReserveDepth' | 'bossReserveHeight'>): Box {
  const [dx, dz] = dirVector(door.dir);
  const hw = cfg.bossReserveWidth / 2;
  const d = cfg.bossReserveDepth;
  const [px, py, pz] = door.pos;
  const x0 = dx === 0 ? px - hw : dx > 0 ? px : px - d;
  const x1 = dx === 0 ? px + hw : dx > 0 ? px + d : px;
  const z0 = dz === 0 ? pz - hw : dz > 0 ? pz : pz - d;
  const z1 = dz === 0 ? pz + hw : dz > 0 ? pz + d : pz;
  return { min: [x0, py - 10, z0], max: [x1, py + cfg.bossReserveHeight, z1] };
}

/** 主線的房間格（入口、戰鬥區與過場、前廳）。 */
function planSlots(rng: Rng, cfg: MissionGenConfig): Slot[] {
  const slots: Slot[] = [{ role: 'entry', kinds: ['entry'] }];
  const lo = Math.max(1, Math.round(Math.min(cfg.combatMin, cfg.combatMax)));
  const hi = Math.max(lo, Math.round(Math.max(cfg.combatMin, cfg.combatMax)));
  const combat = rng.int(lo, hi);
  const transit = (): Slot => ({ role: 'transit', kinds: rng.chance(cfg.shaftChance) ? ['shaft', 'corridor'] : ['corridor', 'shaft'] });
  for (let i = 0; i < combat; i++) {
    if (rng.chance(cfg.transitChance)) {
      slots.push(transit());
      if (rng.chance(cfg.doubleTransitChance)) slots.push(transit());
    }
    slots.push({ role: 'combat', kinds: rng.chance(cfg.largeCombatChance) ? ['largeCombat'] : ['smallCombat'] });
  }
  if (rng.chance(cfg.preBossTransitChance)) slots.push(transit());
  slots.push({ role: 'antechamber', kinds: ['antechamber'] });
  return slots;
}

interface State {
  lib: RoomLibrary;
  cfg: MissionGenConfig;
  rng: Rng;
  rooms: PlacedRoom[];
  boxes: Box[];
  used: Map<number, Set<string>>;
  /** 房型（LibraryRoom.base）→ 已用次數；上限 = maxRepeats（重試太多次後放寬）。 */
  uses: Map<string, number>;
  limit: number;
  steps: number;
  reserve: Box | null;
  bossDoor: { room: number; connector: string; world: WorldConnector } | null;
}

function tick(s: State): void {
  if (++s.steps > s.cfg.maxSteps) throw new MissionGenError('擺放步數超過上限');
}

function fits(s: State, box: Box, baseY: number, parentY: number | null): boolean {
  if (baseY < s.cfg.minAltitude - EPS || baseY > s.cfg.maxAltitude + EPS) return false;
  if (parentY !== null && Math.abs(baseY - parentY) > s.cfg.maxStep + EPS) return false;
  for (const b of s.boxes) if (aabbOverlap(b, box)) return false;
  if (s.reserve && aabbOverlap(s.reserve, box)) return false;
  return true;
}

/** 依權重挑模組順序：同類型的模組（含鏡像）洗牌，用過的房型排後面；超過次數上限的不挑。avoid = 前一間的房型。 */
function candidates(s: State, kinds: readonly RoomKind[], avoid: string | null): LibraryRoom[] {
  const out: LibraryRoom[] = [];
  for (const k of kinds) {
    const list = s.rng.shuffle([...s.lib.byKind[k]]).filter((r) => (s.uses.get(r.base) ?? 0) < s.limit && r.base !== avoid);
    list.sort((a, b) => (s.uses.get(a.base) ?? 0) - (s.uses.get(b.base) ?? 0));
    out.push(...list);
  }
  return out;
}

function pushRoom(s: State, room: LibraryRoom, t: RoomTransform, box: Box, role: MissionRole, parent: number | null, entry: string | null, parentConnector: string | null, depth: number, combatIndex: number | null, branch?: BranchKind): PlacedRoom {
  const placed: PlacedRoom = {
    index: s.rooms.length,
    moduleId: room.id,
    kind: room.kind,
    role,
    ...(branch ? { branch } : {}),
    transform: t,
    bounds: box,
    parent,
    entryConnector: entry,
    parentConnector,
    depth,
    combatIndex,
  };
  s.rooms.push(placed);
  s.boxes.push(box);
  s.used.set(placed.index, new Set(entry ? [entry] : []));
  if (parent !== null && parentConnector) s.used.get(parent)!.add(parentConnector);
  s.uses.set(room.base, (s.uses.get(room.base) ?? 0) + 1);
  return placed;
}

function popRoom(s: State): void {
  const r = s.rooms.pop()!;
  s.boxes.pop();
  s.used.delete(r.index);
  if (r.parent !== null && r.parentConnector) s.used.get(r.parent)?.delete(r.parentConnector);
  const base = s.lib.byId.get(r.moduleId)!.base;
  s.uses.set(base, (s.uses.get(base) ?? 1) - 1);
}

/** 主線：把 slots[i] 擺在 parent 的出口 exit（世界座標的連接點）外。 */
function placeMain(s: State, slots: readonly Slot[], i: number, parent: PlacedRoom, exitId: string, exit: WorldConnector, combatCount: number): boolean {
  tick(s);
  const slot = slots[i]!;
  const last = i === slots.length - 1;
  const combatIndex = slot.role === 'combat' ? combatCount : null;
  for (const room of candidates(s, slot.kinds, s.lib.byId.get(parent.moduleId)!.base)) {
    const boss = s.lib.bossConnector(room);
    const entries = s.rng.shuffle(room.module.connectors.filter((c) => connectorsCompatible(c, exit) && c.id !== boss));
    for (const c of entries) {
      tick(s);
      const t = alignTransform(exit, c);
      const box = worldBounds(room.module, t);
      if (!fits(s, box, t.pos[1], parent.transform.pos[1])) continue;
      // 前廳：大門外的預留空間也要放得下。
      let reserve: Box | null = null;
      let bossWorld: WorldConnector | null = null;
      if (slot.role === 'antechamber') {
        const bc = room.module.connectors.find((x) => x.id === boss);
        if (!bc) continue;
        bossWorld = connectorWorld(bc, t);
        reserve = bossReserveBox(bossWorld, s.cfg);
        if (s.boxes.some((b) => aabbOverlap(b, reserve!))) continue;
      }
      const placed = pushRoom(s, room, t, box, slot.role, parent.index, c.id, exitId, i, combatIndex);
      if (last) {
        s.reserve = reserve;
        s.bossDoor = bossWorld && boss ? { room: placed.index, connector: boss, world: bossWorld } : null;
        return true;
      }
      const exits = s.rng.shuffle(room.module.connectors.filter((x) => x.id !== c.id && x.id !== boss));
      for (const e of exits) {
        if (placeMain(s, slots, i + 1, placed, e.id, connectorWorld(e, t), combatCount + (combatIndex !== null ? 1 : 0))) return true;
      }
      popRoom(s);
    }
  }
  return false;
}

/** 支線：從 host 的空連接點往外擺（可選先接一段走廊），盡頭是寶物房或精英房（其他連接點封牆）。 */
function placeBranch(s: State, kind: BranchKind, mainPath: readonly number[]): number[] | null {
  const hosts = s.rng.shuffle(mainPath.filter((i) => s.rooms[i]!.role !== 'antechamber'));
  const endKinds: RoomKind[] = kind === 'loot' ? ['loot'] : ['smallCombat'];
  const corridorFirst = s.rng.chance(s.cfg.branchCorridorChance);
  for (const hi of hosts) {
    const host = s.rooms[hi]!;
    const lib = s.lib.byId.get(host.moduleId)!;
    const free = s.rng.shuffle(lib.module.connectors.filter((c) => !s.used.get(hi)!.has(c.id) && c.id !== s.lib.bossConnector(lib)));
    for (const fc of free) {
      const exit = connectorWorld(fc, host.transform);
      for (const withCorridor of corridorFirst ? [true, false] : [false]) {
        const before = s.rooms.length;
        const placed = tryBranchChain(s, host, fc.id, exit, withCorridor ? ['corridor', ...endKinds] : endKinds, kind);
        if (placed) return placed;
        while (s.rooms.length > before) popRoom(s);
      }
    }
  }
  return null;
}

function tryBranchChain(s: State, parent: PlacedRoom, exitId: string, exit: WorldConnector, chain: readonly RoomKind[], kind: BranchKind): number[] | null {
  tick(s);
  const k = chain[0]!;
  const last = chain.length === 1;
  for (const room of candidates(s, [k], null)) {
    const entries = s.rng.shuffle(room.module.connectors.filter((c) => connectorsCompatible(c, exit)));
    for (const c of entries) {
      tick(s);
      // 支線中間的走廊至少要有另一個連接點。
      if (!last && room.module.connectors.length < 2) continue;
      const t = alignTransform(exit, c);
      const box = worldBounds(room.module, t);
      if (!fits(s, box, t.pos[1], parent.transform.pos[1])) continue;
      const placed = pushRoom(s, room, t, box, 'branch', parent.index, c.id, exitId, parent.depth, null, kind);
      if (last) return [placed.index];
      for (const e of s.rng.shuffle(room.module.connectors.filter((x) => x.id !== c.id))) {
        const rest = tryBranchChain(s, placed, e.id, connectorWorld(e, t), chain.slice(1), kind);
        if (rest) return [placed.index, ...rest];
      }
      popRoom(s);
    }
  }
  return null;
}

/** 估計任務長度（分鐘）：每間房的遊玩時間 + Boss。 */
export function estimateMinutes(rooms: readonly Pick<PlacedRoom, 'kind' | 'role' | 'branch'>[], cfg: Pick<MissionGenConfig, 'minutes'>): number {
  let m = cfg.minutes.boss;
  for (const r of rooms) {
    if (r.role === 'branch' && r.branch === 'elite' && (r.kind === 'smallCombat' || r.kind === 'largeCombat')) m += cfg.minutes.eliteBranch;
    else m += cfg.minutes[r.kind];
  }
  // 去掉浮點誤差（15.000000000000002 → 15）。
  return Math.round(m * 1000) / 1000;
}

function unionBounds(boxes: readonly Box[]): Box {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, b.min[i]!);
      max[i] = Math.max(max[i]!, b.max[i]!);
    }
  }
  return { min, max };
}

/** 一次規劃：成功回傳版面，失敗（擺不下、步數超過、長度不在範圍內）丟出 MissionGenError。 */
function attemptLayout(seed: number, attempt: number, rng: Rng, lib: RoomLibrary, cfg: MissionGenConfig): MissionLayout {
  const s: State = { lib, cfg, rng, rooms: [], boxes: [], used: new Map(), uses: new Map(), limit: cfg.maxRepeats + (attempt >= cfg.relaxRepeatsAfter ? 1 : 0), steps: 0, reserve: null, bossDoor: null };
  try {
    return attemptInner(s, seed, attempt);
  } catch (err) {
    if (err instanceof MissionGenError) err.steps = s.steps;
    throw err;
  }
}

function attemptInner(s: State, seed: number, attempt: number): MissionLayout {
  const { rng, lib, cfg } = s;
  const slots = planSlots(rng, cfg);
  // 入口：原點，隨機朝向。
  const entryLib = rng.pick(candidates(s, ['entry'], null));
  if (!entryLib) throw new MissionGenError('模組庫沒有入口模組');
  const t: RoomTransform = { pos: [0, 0, 0], quarter: rng.int(0, 3) };
  const entry = pushRoom(s, entryLib, t, worldBounds(entryLib.module, t), 'entry', null, null, null, 0, null);
  // 入口的出口：先試出生點面向的連接點（玩家一出生就面向主線；入口的其他連接點留給支線），擺不下再試其他的。
  const spawn = entryLib.module.spawnPoints[0];
  const facing = (c: { pos: Vec3Tuple }): number => {
    if (!spawn) return 0;
    const yaw = (spawn.yaw * Math.PI) / 180;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const dx = c.pos[0] - spawn.pos[0];
    const dz = c.pos[2] - spawn.pos[2];
    return (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1);
  };
  const exits = rng.shuffle([...entryLib.module.connectors]).sort((a, b) => facing(b) - facing(a));
  let ok = false;
  for (const e of exits) {
    if (placeMain(s, slots, 1, entry, e.id, connectorWorld(e, t), 0)) {
      ok = true;
      break;
    }
  }
  if (!ok || !s.bossDoor || !s.reserve) throw new MissionGenError('主線擺不下');
  const mainPath = s.rooms.map((r) => r.index);
  // 支線。
  const branches: { kind: BranchKind; rooms: number[] }[] = [];
  const want: BranchKind[] = [];
  for (let i = 0; i < cfg.branchMax; i++) if (rng.chance(cfg.branchChance)) want.push(rng.chance(cfg.lootBranchChance) ? 'loot' : 'elite');
  for (const kind of want) {
    const rooms = placeBranch(s, kind, mainPath);
    if (rooms) branches.push({ kind, rooms });
  }
  const minutes = estimateMinutes(s.rooms, cfg);
  if (minutes < cfg.minMinutes - EPS || minutes > cfg.maxMinutes + EPS) throw new MissionGenError(`任務長度 ${minutes.toFixed(1)} 分鐘不在範圍內`);
  // 連接與封牆。
  const connections: MissionConnection[] = [];
  for (const r of s.rooms) {
    if (r.parent === null || !r.entryConnector || !r.parentConnector) continue;
    const lr = lib.byId.get(r.moduleId)!;
    const c = lr.module.connectors.find((x) => x.id === r.entryConnector)!;
    const w = connectorWorld(c, r.transform);
    connections.push({ a: r.parent, aConnector: r.parentConnector, b: r.index, bConnector: r.entryConnector, pos: w.pos, dir: oppositeDir(w.dir), spec: c.spec });
  }
  const sealed: SealedConnector[] = [];
  for (const r of s.rooms) {
    const lr = lib.byId.get(r.moduleId)!;
    const used = s.used.get(r.index)!;
    for (const c of lr.module.connectors) {
      if (used.has(c.id)) continue;
      if (s.bossDoor.room === r.index && s.bossDoor.connector === c.id) continue;
      sealed.push({ room: r.index, connector: c.id });
    }
  }
  return {
    seed,
    attempt,
    steps: s.steps,
    rooms: s.rooms,
    connections,
    mainPath,
    branches,
    sealed,
    bossDoor: s.bossDoor,
    bossReserve: s.reserve,
    bounds: unionBounds([...s.boxes, s.reserve]),
    combatZones: s.rooms.filter((r) => r.role === 'combat').length,
    minutes,
  };
}

/** 種子 → 版面（重試 maxAttempts 次；全部失敗丟出 MissionGenError）。 */
export function layoutMission(seed: number, lib: RoomLibrary, cfg: MissionGenConfig): MissionLayout {
  const root = new Rng(seed >>> 0);
  let lastError = '';
  let totalSteps = 0;
  for (let attempt = 0; attempt < Math.max(1, cfg.maxAttempts); attempt++) {
    const rng = root.fork();
    try {
      const layout = attemptLayout(seed >>> 0, attempt, rng, lib, cfg);
      layout.steps += totalSteps;
      return layout;
    } catch (err) {
      if (!(err instanceof MissionGenError)) throw err;
      lastError = err.message;
      totalSteps += err.steps;
    }
  }
  throw new MissionGenError(`種子 ${seed >>> 0} 生成失敗（重試 ${cfg.maxAttempts} 次）：${lastError}`);
}

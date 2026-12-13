// 任務版面的驗證器（M4-04）：生成器每次輸出都跑一次，測試的 1000 個種子也用它。
// - 房間的世界 AABB 兩兩不重疊（相接的面可以貼齊），也不佔用 Boss 競技場的預留空間；
// - 每個連接都是兩個連接點位置重合、方向相反、規格相容；每個連接點不是接上、就是封牆（或是 Boss 大門），沒有遺漏或重複；
// - 地面高度在範圍內、相鄰房間的高度差在上限內；
// - 可達：從入口的出生點經由連接與模組內的可達分組（地面導航，見 library.ts），走得到 Boss 前廳的大門，也走得到每一間房；
// - 主線的結構：入口開頭、Boss 前廳結尾、戰鬥區數量、支線數量與盡頭的類型、任務長度。
import {
  connectorWorld,
  connectorsCompatible,
  oppositeDir,
} from '@/world/rooms/RoomFormat';
import type { MissionGenConfig } from '@/missions/generator/config';
import type { LibraryRoom, RoomLibrary } from '@/missions/generator/library';
import { estimateMinutes, type Box, type MissionLayout } from '@/missions/generator/layout';

const EPS = 1e-6;

export function aabbOverlap(a: Box, b: Box, shrink = 0.01): boolean {
  for (let i = 0; i < 3; i++) if (a.max[i]! - shrink <= b.min[i]! || b.max[i]! - shrink <= a.min[i]!) return false;
  return true;
}

/** 連接點所在的可達分組。 */
function groupOf(room: LibraryRoom, connector: string): number {
  const i = room.reach.findIndex((g) => g.includes(connector));
  return i < 0 ? -1 : i;
}

export interface Reachability {
  /** 走得到 Boss 大門。 */
  boss: boolean;
  /** 每一間房走不走得到（index 對應 rooms）。 */
  rooms: boolean[];
  /** 從入口到 Boss 大門經過的房間（BFS 的最短路徑；走不到時空陣列）。 */
  path: number[];
}

/** 可達性：節點 = （房間, 可達分組），邊 = 連接；起點 = 入口的出生點所在分組（第 0 組）。 */
export function reachability(layout: MissionLayout, lib: RoomLibrary): Reachability {
  const key = (room: number, g: number): string => `${room}:${g}`;
  const adj = new Map<string, string[]>();
  const add = (a: string, b: string): void => {
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
  };
  for (const c of layout.connections) {
    const ra = lib.byId.get(layout.rooms[c.a]!.moduleId)!;
    const rb = lib.byId.get(layout.rooms[c.b]!.moduleId)!;
    const ka = key(c.a, groupOf(ra, c.aConnector));
    const kb = key(c.b, groupOf(rb, c.bConnector));
    add(ka, kb);
    add(kb, ka);
  }
  const start = key(0, 0);
  const prev = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  while (queue.length > 0) {
    const k = queue.shift()!;
    for (const n of adj.get(k) ?? []) {
      if (prev.has(n)) continue;
      prev.set(n, k);
      queue.push(n);
    }
  }
  const rooms = layout.rooms.map((r) => [...prev.keys()].some((k) => k.startsWith(`${r.index}:`)));
  const bossRoom = lib.byId.get(layout.rooms[layout.bossDoor.room]!.moduleId)!;
  const target = key(layout.bossDoor.room, groupOf(bossRoom, layout.bossDoor.connector));
  const boss = prev.has(target);
  const path: number[] = [];
  if (boss) {
    for (let k: string | null = target; k !== null; k = prev.get(k) ?? null) path.unshift(Number(k.split(':')[0]));
  }
  return { boss, rooms, path };
}

/** 檢查版面，回傳錯誤訊息（空陣列 = 合法）。 */
export function validateLayout(layout: MissionLayout, lib: RoomLibrary, cfg: MissionGenConfig): string[] {
  const errors: string[] = [];
  const rooms = layout.rooms;
  if (rooms.length === 0) return ['沒有房間'];
  const libOf = (i: number): LibraryRoom | undefined => lib.byId.get(rooms[i]!.moduleId);
  // 房間與模組。
  rooms.forEach((r, i) => {
    if (r.index !== i) errors.push(`房間 ${i}：index 不一致`);
    const lr = libOf(i);
    if (!lr) {
      errors.push(`房間 ${i}：未知的模組 ${r.moduleId}`);
      return;
    }
    if (r.kind !== lr.kind) errors.push(`房間 ${i}：類型不一致`);
    if (r.transform.pos[1] < cfg.minAltitude - EPS || r.transform.pos[1] > cfg.maxAltitude + EPS) errors.push(`房間 ${i}：高度 ${r.transform.pos[1]} 超出範圍`);
    if (r.parent !== null && Math.abs(r.transform.pos[1] - rooms[r.parent]!.transform.pos[1]) > cfg.maxStep + EPS) errors.push(`房間 ${i}：與上一間的高度差超過 ${cfg.maxStep} m`);
  });
  if (errors.length > 0) return errors;
  // 重疊。
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      if (aabbOverlap(rooms[i]!.bounds, rooms[j]!.bounds)) errors.push(`房間 ${i}（${rooms[i]!.moduleId}）與 ${j}（${rooms[j]!.moduleId}）重疊`);
    }
    if (aabbOverlap(rooms[i]!.bounds, layout.bossReserve)) errors.push(`房間 ${i}（${rooms[i]!.moduleId}）佔用 Boss 預留空間`);
  }
  // 連接：位置重合、方向相反、規格相容。
  const usage = new Map<string, number>();
  const mark = (room: number, c: string): void => {
    const k = `${room}:${c}`;
    usage.set(k, (usage.get(k) ?? 0) + 1);
  };
  for (const c of layout.connections) {
    const ca = libOf(c.a)?.module.connectors.find((x) => x.id === c.aConnector);
    const cb = libOf(c.b)?.module.connectors.find((x) => x.id === c.bConnector);
    if (!ca || !cb) {
      errors.push(`連接 ${c.a}.${c.aConnector} ↔ ${c.b}.${c.bConnector}：連接點不存在`);
      continue;
    }
    const wa = connectorWorld(ca, rooms[c.a]!.transform);
    const wb = connectorWorld(cb, rooms[c.b]!.transform);
    if (Math.hypot(wa.pos[0] - wb.pos[0], wa.pos[1] - wb.pos[1], wa.pos[2] - wb.pos[2]) > 1e-4) errors.push(`連接 ${c.a}.${c.aConnector} ↔ ${c.b}.${c.bConnector}：位置不重合`);
    if (wa.dir !== oppositeDir(wb.dir)) errors.push(`連接 ${c.a}.${c.aConnector} ↔ ${c.b}.${c.bConnector}：方向不相反`);
    if (!connectorsCompatible(ca, cb)) errors.push(`連接 ${c.a}.${c.aConnector} ↔ ${c.b}.${c.bConnector}：規格不相容`);
    mark(c.a, c.aConnector);
    mark(c.b, c.bConnector);
  }
  for (const s of layout.sealed) mark(s.room, s.connector);
  mark(layout.bossDoor.room, layout.bossDoor.connector);
  rooms.forEach((r, i) => {
    for (const c of libOf(i)!.module.connectors) {
      const n = usage.get(`${i}:${c.id}`) ?? 0;
      if (n !== 1) errors.push(`房間 ${i}（${r.moduleId}）的連接點 ${c.id}：${n === 0 ? '沒有接上也沒有封牆' : `用了 ${n} 次`}`);
    }
  });
  // Boss 大門與預留空間。
  const bossRoom = rooms[layout.bossDoor.room]!;
  if (bossRoom.kind !== 'antechamber') errors.push('Boss 大門不在 Boss 前廳');
  if (lib.bossConnector(libOf(layout.bossDoor.room)!) !== layout.bossDoor.connector) errors.push('Boss 大門不是前廳的大門連接點');
  // 結構。
  const main = layout.mainPath.map((i) => rooms[i]!);
  if (main[0]?.role !== 'entry' || main[0]?.kind !== 'entry') errors.push('主線不是從入口開始');
  if (main[main.length - 1]?.kind !== 'antechamber') errors.push('主線不是以 Boss 前廳結尾');
  for (let k = 1; k < main.length; k++) if (main[k]!.parent !== main[k - 1]!.index) errors.push(`主線第 ${k} 間沒有接在上一間`);
  if (layout.combatZones < Math.min(cfg.combatMin, cfg.combatMax) || layout.combatZones > Math.max(cfg.combatMin, cfg.combatMax)) errors.push(`戰鬥區 ${layout.combatZones} 個不在範圍內`);
  if (layout.branches.length > cfg.branchMax) errors.push(`支線 ${layout.branches.length} 條超過上限`);
  for (const b of layout.branches) {
    const end = rooms[b.rooms[b.rooms.length - 1]!]!;
    if (b.kind === 'loot' ? end.kind !== 'loot' : end.kind !== 'smallCombat') errors.push(`支線（${b.kind}）的盡頭是 ${end.kind}`);
    if (b.rooms.some((i) => rooms[i]!.role !== 'branch')) errors.push('支線房間的角色不是 branch');
  }
  const minutes = estimateMinutes(rooms, cfg);
  if (Math.abs(minutes - layout.minutes) > 1e-6) errors.push('任務長度與估計不一致');
  if (minutes < cfg.minMinutes - EPS || minutes > cfg.maxMinutes + EPS) errors.push(`任務長度 ${minutes.toFixed(1)} 分鐘不在範圍內`);
  // 可達。
  const reach = reachability(layout, lib);
  if (!reach.boss) errors.push('從入口走不到 Boss 大門');
  reach.rooms.forEach((ok, i) => {
    if (!ok) errors.push(`房間 ${i}（${rooms[i]!.moduleId}）走不到`);
  });
  return errors;
}

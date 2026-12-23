// 生成器用的模組庫（M4-04）：依類型分組的房間模組、每個模組的碰撞體包圍盒（隱藏平台的淨空檢查）、
// 連接點之間的可達關係，以及預先算好的隱藏平台候選位置（local 座標，與種子無關）。每個模組都附一個左右鏡像（M6-04）。
//
// 可達關係（reach）：同一組內的連接點互相走得到（地面導航，不靠抓鉤或跑牆）。目前所有模組都是單一組——
// tests/missions.test.ts 與 tests/shared-rooms.test.ts 用每個模組的導航網格逐對驗證（任一連接點走得到其他每個連接點，包括 6／9／18 m 高的門）。
// 之後的模組如果有只能靠移動技才到得了的連接點，在 ROOM_REACH_OVERRIDES 分組，生成器的可達性驗證就會照著走。
import {
  ROOM_KIT_CONFIG,
  doorwayBox,
  solidAabbs,
  type Aabb,
  type RoomKind,
  type RoomKitConfig,
  type RoomModule,
} from '@/world/rooms/RoomFormat';
import { ROOM_KINDS } from '@/world/rooms/RoomFormat';
import { buildBiomeRooms } from '@/world/rooms/biomeRooms';
import { baseRoomId, mirrorModule } from '@/world/rooms/mirror';
import { MISSION_GEN_CONFIG, type MissionGenConfig } from '@/missions/generator/config';

/** 隱藏平台候選（local）：平台頂面中心、需要的抓鉤點。 */
export interface HiddenCandidate {
  id: string;
  /** 平台頂面中心（local）。 */
  pos: [number, number, number];
  /** 平台的半寬（m）。 */
  half: number;
  /** 上方用來到達的抓鉤點 id。 */
  anchor: string;
  /** 離附近可站立表面的最小高差（m）。 */
  rise: number;
}

export interface LibraryRoom {
  id: string;
  /** 房型（鏡像 = 原本的模組 id）：重複次數以房型計算（M6-04）。 */
  base: string;
  module: RoomModule;
  kind: RoomKind;
  /** 碰撞體的包圍盒（local）。 */
  solids: Aabb[];
  /** 連接點分組（同組互相走得到）。 */
  reach: string[][];
  /** 生成點群組名稱。 */
  groups: string[];
  hidden: HiddenCandidate[];
}

export interface RoomLibrary {
  biome: string;
  rooms: LibraryRoom[];
  byId: ReadonlyMap<string, LibraryRoom>;
  byKind: Readonly<Record<RoomKind, LibraryRoom[]>>;
  /** Boss 前廳通往競技場的連接點 id（前廳模組的 gate 規格連接點）。 */
  bossConnector: (room: LibraryRoom) => string | null;
  /** 建立時間（ms）。 */
  ms: number;
}

/** 連接點可達分組的覆寫（模組 id → 分組）；沒有列出的模組 = 全部連接點同一組。 */
export const ROOM_REACH_OVERRIDES: Record<string, string[][]> = {};

/**
 * 不提供鏡像的模組（M6-04）：這兩間螺旋井的鏡像在某些朝向下，Recast 會把坡道底的一片細長多邊形接到 18 m 平台的高度，
 * 出口平台有一小條找不到正確的樓層。原版在 20 種對齊方式下都沒有這個問題。
 */
export const NO_MIRROR: ReadonlySet<string> = new Set(['city-atrium', 'cool-shaft']);

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function overlap(a: Aabb, b: Aabb, shrink = 0): boolean {
  for (let i = 0; i < 3; i++) if (a.max[i]! - shrink <= b.min[i]! || b.max[i]! - shrink <= a.min[i]!) return false;
  return true;
}

/**
 * 隱藏平台候選：在每個抓鉤點旁邊（水平 4.5／6 m、8 個方向）、比抓鉤點低 secretDropMin–Max 公尺的位置試 4 × 4 m 的平台，條件：
 * - 平台與頭頂 2.8 m 的空間沒有碰撞體，離模組邊界至少 1.5 m，不在門洞前 5 m 內；
 * - 半徑 secretJumpRadius 內所有可站立的表面（頂面低於天頂、寬深都 ≥ 0.6 m 且面積 ≥ 1.5 m² 的碰撞體）都比平台低至少 secretMinRise——
 *   跳躍 + 二段跳 + 噴射到不了，也不能從更高的平台走過來或跳下來（只能抓鉤旁邊的抓鉤點、放開後落到平台上，或跑牆接蹬牆跳）。
 */
export function hiddenCandidates(m: RoomModule, solids: readonly Aabb[], cfg: MissionGenConfig = MISSION_GEN_CONFIG, kit: RoomKitConfig = ROOM_KIT_CONFIG): HiddenCandidate[] {
  const out: HiddenCandidate[] = [];
  const half = 2;
  const [sx, sy, sz] = m.size;
  const margin = kit.wallThickness + 1.5 + half;
  const doors = m.connectors.map((c) => {
    const b = doorwayBox(c, 5);
    return { min: [b.min[0] - 1, b.min[1] - 2, b.min[2] - 1], max: [b.max[0] + 1, b.max[1] + 2, b.max[2] + 1] } as Aabb;
  });
  const ceiling = sy - 0.75;
  const drops: number[] = [];
  for (let d = cfg.secretDropMin; d <= cfg.secretDropMax + 1e-6; d += 1) drops.push(d);
  // 抓鉤點旁邊（避開吊桿與錨）：半徑 4.5 m 與 6 m、8 個方向。
  const offsets: [number, number][] = [];
  for (const rad of [4.5, 6]) for (let k = 0; k < 8; k++) offsets.push([Math.round(Math.cos((k * Math.PI) / 4) * rad * 2) / 2, Math.round(Math.sin((k * Math.PI) / 4) * rad * 2) / 2]);
  for (const g of m.grappleAnchors) {
    let found = false;
    for (const d of drops) {
      if (found) break;
      for (const [ox, oz] of offsets) {
        const x = g.pos[0] + ox;
        const z = g.pos[2] + oz;
        const top = g.pos[1] - d;
        if (Math.abs(x) > sx / 2 - margin || Math.abs(z) > sz / 2 - margin) continue;
        if (top < cfg.secretMinRise) continue;
        const vol: Aabb = { min: [x - half - 0.3, top - 0.5, z - half - 0.3], max: [x + half + 0.3, top + 2.8, z + half + 0.3] };
        if (solids.some((s) => overlap(s, vol))) continue;
        if (doors.some((b) => overlap(b, vol))) continue;
        const r = cfg.secretJumpRadius + half;
        let minRise = Infinity;
        let ok = true;
        for (const s of solids) {
          if (s.max[0] < x - r || s.min[0] > x + r || s.max[2] < z - r || s.min[2] > z + r) continue;
          if (s.max[1] >= ceiling) continue; // 牆與天頂：頂面在模組頂端，站不上去。
          // 站不上去的細長物件（欄杆、吊桿、抓鉤錨、發光條）不算。
          if (s.max[0] - s.min[0] < 0.6 || s.max[2] - s.min[2] < 0.6 || (s.max[0] - s.min[0]) * (s.max[2] - s.min[2]) < 1.5) continue;
          const rise = top - s.max[1];
          if (rise < cfg.secretMinRise) {
            ok = false;
            break;
          }
          minRise = Math.min(minRise, rise);
        }
        if (!ok) continue;
        out.push({ id: `${g.id}-${d}-${ox}-${oz}`, pos: [x, top, z], half, anchor: g.id, rise: Number.isFinite(minRise) ? minRise : top });
        found = true;
        break;
      }
    }
  }
  return out;
}

export function buildRoomLibrary(modules: readonly RoomModule[], cfg: MissionGenConfig = MISSION_GEN_CONFIG, kit: RoomKitConfig = ROOM_KIT_CONFIG): RoomLibrary {
  const t0 = now();
  const byKind = Object.fromEntries(ROOM_KINDS.map((k) => [k, [] as LibraryRoom[]])) as Record<RoomKind, LibraryRoom[]>;
  const rooms: LibraryRoom[] = [];
  const byId = new Map<string, LibraryRoom>();
  for (const m of modules) {
    const solids = solidAabbs(m).map((s) => s.box);
    const room: LibraryRoom = {
      id: m.id,
      base: baseRoomId(m.id),
      module: m,
      kind: m.kind,
      solids,
      reach: ROOM_REACH_OVERRIDES[baseRoomId(m.id)]?.map((g) => [...g]) ?? [m.connectors.map((c) => c.id)],
      groups: [...new Set(m.enemySpawns.map((s) => s.group))],
      hidden: hiddenCandidates(m, solids, cfg, kit),
    };
    rooms.push(room);
    byId.set(m.id, room);
    byKind[m.kind].push(room);
  }
  return {
    biome: modules[0]?.biome ?? 'skyCity',
    rooms,
    byId,
    byKind,
    bossConnector: (room) => (room.kind === 'antechamber' ? (room.module.connectors.find((c) => c.spec === 'gate')?.id ?? null) : null),
    ms: now() - t0,
  };
}

const cached = new Map<string, { key: string; lib: RoomLibrary }>();

function libraryKey(cfg: MissionGenConfig, kit: RoomKitConfig): string {
  return JSON.stringify([kit, cfg.secretMinRise, cfg.secretJumpRadius, cfg.secretDropMin, cfg.secretDropMax]);
}

/** 生態區的模組庫（每區各自快取；房間模組或隱藏平台的設定改了會自動重建，模組設定表改了用 invalidateRoomLibrary）。 */
export function biomeLibrary(biome: string, cfg: MissionGenConfig = MISSION_GEN_CONFIG, kit: RoomKitConfig = ROOM_KIT_CONFIG): RoomLibrary {
  const key = libraryKey(cfg, kit);
  const hit = cached.get(biome);
  if (hit && hit.key === key) return hit.lib;
  const own = buildBiomeRooms(biome, kit);
  const lib = buildRoomLibrary(own.flatMap((m) => (NO_MIRROR.has(m.id) ? [m] : [m, mirrorModule(m)])), cfg, kit);
  cached.set(biome, { key, lib });
  return lib;
}

/** 晴空市區的模組庫。 */
export function skyCityLibrary(cfg: MissionGenConfig = MISSION_GEN_CONFIG, kit: RoomKitConfig = ROOM_KIT_CONFIG): RoomLibrary {
  return biomeLibrary('skyCity', cfg, kit);
}

export function invalidateRoomLibrary(): void {
  cached.clear();
}

// M6-04 共用房型與鏡像：15 個骨架 × 4 個生態區都通過模組驗證、門與門之間以導航網格走得到、
// 生成點與掩體站位沒有卡在碰撞體裡、寶物點站得到；鏡像兩次等於原本，鏡像本身也通過驗證。
import { beforeAll, describe, expect, it } from 'vitest';
import { NavWorld } from '@/ai/nav/NavMesh';
import { biomeLibrary } from '@/missions/generator';
import { LEVEL_MATERIAL_TABLE } from '@/world/MaterialDefs';
import { buildBiomeRooms, roomParams } from '@/world/rooms/biomeRooms';
import { BIOME_IDS } from '@/world/rooms/biomes';
import { baseRoomId, mirrorId, mirrorModule } from '@/world/rooms/mirror';
import { dirVector, roomPreviewData, solidAabbs, validateRoomModule, type RoomModule } from '@/world/rooms/RoomFormat';
import { SHARED_PREFIX, SHARED_ROOM_KEYS, SHARED_ROOM_SPECS } from '@/world/rooms/shared/params';

const ALL = new Map(BIOME_IDS.map((b) => [b, buildBiomeRooms(b)]));
const sharedOf = (b: string): RoomModule[] => ALL.get(b)!.filter((m) => SHARED_ROOM_KEYS.some((k) => m.id === `${SHARED_PREFIX[b]}-${k}`));

/** 站在 (x, y, z) 的人（半徑 r、高 h）會不會卡進碰撞體。 */
function blocked(m: RoomModule, p: readonly number[], r = 0.35, h = 1.7): string | null {
  const [x, y, z] = p as [number, number, number];
  for (const { prim, box } of solidAabbs(m)) {
    if (prim.type === 'ramp') continue;
    if (box.min[1] < y + h && box.max[1] > y + 0.15 && box.min[0] < x + r && box.max[0] > x - r && box.min[2] < z + r && box.max[2] > z - r) return prim.id ?? '?';
  }
  return null;
}

/** 腳下有沒有站得住的表面（頂面差 ≤ 0.2 m；坡道以包圍盒放寬）。 */
function supported(m: RoomModule, p: readonly number[]): boolean {
  const [x, y, z] = p as [number, number, number];
  return solidAabbs(m).some(({ box }) => Math.abs(box.max[1] - y) <= 0.2 && x >= box.min[0] && x <= box.max[0] && z >= box.min[2] && z <= box.max[2]);
}

describe('共用房型（M6-04）', () => {
  it('每個生態區各 15 間、類型與尺寸依設定表、名稱不重複', () => {
    for (const b of BIOME_IDS) {
      const rooms = sharedOf(b);
      expect(rooms).toHaveLength(SHARED_ROOM_KEYS.length);
      for (const [i, key] of SHARED_ROOM_KEYS.entries()) {
        const m = rooms[i]!;
        expect(m.id).toBe(`${SHARED_PREFIX[b]}-${key}`);
        expect(m.biome).toBe(b);
        expect(m.kind).toBe(SHARED_ROOM_SPECS[key].kind);
        expect(m.size).toEqual(SHARED_ROOM_SPECS[key].size);
      }
      const all = ALL.get(b)!;
      expect(all).toHaveLength(14 + SHARED_ROOM_KEYS.length);
      expect(new Set(all.map((m) => m.name)).size, `${b} 名稱`).toBe(all.length);
      expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
    }
  });

  for (const b of BIOME_IDS) {
    it(`${b}：全部通過模組驗證`, () => {
      const bad: string[] = [];
      for (const m of sharedOf(b)) for (const e of validateRoomModule(m, { materials: LEVEL_MATERIAL_TABLE })) bad.push(`${m.id}: ${e}`);
      expect(bad).toEqual([]);
    });

    it(`${b}：生成點、掩體站位、寶物點與出生點都站得住、沒有卡住`, () => {
      const bad: string[] = [];
      for (const m of sharedOf(b)) {
        const check = (kind: string, p: readonly number[], r?: number): void => {
          const hit = blocked(m, p, r);
          if (hit) bad.push(`${m.id} ${kind} (${p.join(', ')}) 卡在 ${hit}`);
          if (!supported(m, p)) bad.push(`${m.id} ${kind} (${p.join(', ')}) 懸空`);
        };
        for (const s of m.enemySpawns) check(`生成點 ${s.group}`, s.pos, 0.6);
        for (const c of m.coverPoints) check('掩體', c.pos);
        for (const l of m.lootSpots) check(`寶物 ${l.id}`, l.pos, 0.6);
        for (const s of [...m.spawnPoints, ...m.checkpoints]) check(`出生點 ${s.id}`, s.pos);
      }
      expect(bad).toEqual([]);
    });
  }
});

describe('導航（M6-04）', () => {
  beforeAll(async () => {
    await NavWorld.init();
  });

  for (const b of BIOME_IDS) {
    it(`${b}：共用房型與所有鏡像，任一門走得到其他每個門；共用房型的生成點走得到門`, { timeout: 60_000 }, () => {
      const nav = new NavWorld();
      const path: { x: number; y: number; z: number }[] = [];
      const bad: string[] = [];
      const own = new Set(sharedOf(b).map((m) => m.id));
      for (const r of biomeLibrary(b).rooms) {
        const shared = own.has(r.base);
        if (!shared && r.id === r.base) continue; // 手工房間由 missions／coolant-core／forge-works／dome-garden 測試檢查
        const m = r.module;
        expect(nav.build(roomPreviewData(m)).ok, m.id).toBe(true);
        const inner = m.connectors.map((c) => {
          const [dx, dz] = dirVector(c.dir);
          return { id: c.id, p: { x: c.pos[0] - dx * 2.5, y: c.pos[1], z: c.pos[2] - dz * 2.5 } };
        });
        const go = (from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, what: string): void => {
          const n = nav.findPath(from, to, path);
          const last = n > 0 ? path[n - 1]! : null;
          if (!last || Math.hypot(last.x - to.x, last.z - to.z) > 1.5 || Math.abs(last.y - to.y) > 0.8) bad.push(`${m.id}：${what}`);
        };
        for (const a of inner) for (const c of inner) if (a !== c) go(a.p, c.p, `${a.id} → ${c.id}`);
        if (!shared) continue;
        for (const s of m.enemySpawns) {
          const p = { x: s.pos[0], y: s.pos[1], z: s.pos[2] };
          go(p, inner[0]!.p, `生成點 ${s.group}(${s.pos.join(',')}) → ${inner[0]!.id}`);
          go(inner[0]!.p, p, `${inner[0]!.id} → 生成點 ${s.group}(${s.pos.join(',')})`);
        }
      }
      nav.dispose();
      expect(bad).toEqual([]);
    });
  }
});

describe('鏡像（M6-04）', () => {
  it('四個生態區的每一間：鏡像通過驗證、鏡像兩次等於原本', () => {
    const bad: string[] = [];
    for (const b of BIOME_IDS) {
      for (const m of ALL.get(b)!) {
        const r = mirrorModule(m);
        for (const e of validateRoomModule(r, { materials: LEVEL_MATERIAL_TABLE })) bad.push(`${r.id}: ${e}`);
        const back = mirrorModule(r);
        expect(JSON.stringify({ ...back, id: m.id, navLinks: back.navLinks ?? [] })).toBe(JSON.stringify({ ...m, navLinks: m.navLinks ?? [] }));
      }
    }
    expect(bad).toEqual([]);
  });

  it('id 與設定：鏡像對應回原本的房型', () => {
    expect(baseRoomId(mirrorId('city-plaza'))).toBe('city-plaza');
    expect(baseRoomId('city-plaza')).toBe('city-plaza');
    expect(roomParams(mirrorId('city-plaza'))).toBe(roomParams('city-plaza'));
  });
});

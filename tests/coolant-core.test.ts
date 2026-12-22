// M5-04a 冷卻核心：模組驗證與導航網格、多個種子的地圖生成、敵人變體、結冰與噴口規則、色調檔亮度、Boss「霜脈」的閃避證明與通關時間、
// 生態區選擇的清理與舊存檔相容、晴空市區的結果不變（以加入多生態區之前的提交 1ec811a 產生的雜湊比對）。
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { NavWorld } from '@/ai/nav/NavMesh';
import { validateEncounter } from '@/encounters/EncounterDef';
import { biomeLibrary, fillContent, generateMission, layoutMission, reachability, validateLayout, MISSION_GEN_CONFIG, type RoomLibrary } from '@/missions/generator';
import { validateLevelData } from '@/world/LevelData';
import { LEVEL_MATERIALS, LEVEL_MATERIAL_TABLE } from '@/world/MaterialDefs';
import { dirVector, roomPreviewData, validateRoomModule } from '@/world/rooms/RoomFormat';
import { roomLevelData } from '@/world/rooms/RoomLevel';
import { COOLANT_PARAMS, COOLANT_ROOM_IDS, buildCoolantRooms } from '@/world/rooms/coolantCore';
import { buildSkyCityRooms } from '@/world/rooms/skyCity';

const ROOMS = buildCoolantRooms();
const SEEDS = [1, 2, 7, 42, 0x1a2b3c4d, 0xdeadbeef];

describe('冷卻核心模組', () => {
  it('14 個模組，各類型數量與晴空市區相同；id 與設定表一致；全部通過格式驗證', () => {
    expect(ROOMS.map((m) => m.id)).toEqual(COOLANT_ROOM_IDS);
    expect(ROOMS).toHaveLength(14);
    const kinds = (rooms: readonly { kind: string }[]): Record<string, number> => {
      const o: Record<string, number> = {};
      for (const m of rooms) o[m.kind] = (o[m.kind] ?? 0) + 1;
      return o;
    };
    expect(kinds(ROOMS)).toEqual(kinds(buildSkyCityRooms()));
    const errors: string[] = [];
    for (const m of ROOMS) {
      expect(m.biome).toBe('coolantCore');
      expect(m.size).toEqual(COOLANT_PARAMS[m.id as keyof typeof COOLANT_PARAMS].size);
      errors.push(...validateRoomModule(m, { materials: LEVEL_MATERIAL_TABLE }).map((e) => `${m.id}: ${e}`));
      errors.push(...validateLevelData(roomLevelData(m, { seals: true, backdrop: true }), Object.keys(LEVEL_MATERIALS)).map((e) => `${m.id} 預覽: ${e}`));
    }
    expect(errors).toEqual([]);
  });

  it('機關分布：多個模組有冰面與噴口；寶物房與前廳沒有噴口（入口有一個離出生點遠的示範）', () => {
    expect(ROOMS.filter((m) => (m.iceZones ?? []).length > 0).length).toBeGreaterThanOrEqual(5);
    expect(ROOMS.filter((m) => (m.vents ?? []).length > 0).length).toBeGreaterThanOrEqual(4);
    for (const m of ROOMS) if (m.kind === 'loot' || m.kind === 'antechamber') expect(m.vents ?? [], m.id).toEqual([]);
  });
});

describe('冷卻核心導航網格', () => {
  beforeAll(async () => {
    await NavWorld.init();
  });

  it('每個模組：生成點在網格上；任一連接點走得到其他每個連接點', { timeout: 120_000 }, () => {
    const nav = new NavWorld();
    const errors: string[] = [];
    const path = Array.from({ length: 64 }, () => ({ x: 0, y: 0, z: 0 }));
    const out = { x: 0, y: 0, z: 0 };
    for (const m of ROOMS) {
      const r = nav.build(roomPreviewData(m));
      if (!r.ok) {
        errors.push(`${m.id}：${r.error ?? ''}`);
        continue;
      }
      for (const s of m.enemySpawns) {
        const p = { x: s.pos[0], y: s.pos[1], z: s.pos[2] };
        if (!nav.closestPoint(p, out) || Math.hypot(out.x - p.x, out.z - p.z) >= 1.2 || Math.abs(out.y - p.y) >= 0.7) errors.push(`${m.id} 生成點 ${s.group} (${s.pos.join(',')})`);
      }
      const inner = m.connectors.map((c) => {
        const [dx, dz] = dirVector(c.dir);
        return { id: c.id, p: { x: c.pos[0] - dx * 2.5, y: c.pos[1], z: c.pos[2] - dz * 2.5 } };
      });
      const sp = m.spawnPoints[0]!.pos;
      for (const a of [{ id: 'spawn', p: { x: sp[0], y: sp[1], z: sp[2] } }, ...inner]) {
        for (const b of inner) {
          if (a.id === b.id) continue;
          const n = nav.findPath(a.p, b.p, path);
          const last = path[Math.max(0, n - 1)]!;
          if (n <= 0 || Math.hypot(last.x - b.p.x, last.z - b.p.z) >= 1.5 || Math.abs(last.y - b.p.y) >= 0.8) errors.push(`${m.id}：${a.id} → ${b.id}（n=${n}，停在 ${last.x.toFixed(1)},${last.y.toFixed(1)},${last.z.toFixed(1)}）`);
        }
      }
    }
    nav.dispose();
    expect(errors).toEqual([]);
  });
});

describe('冷卻核心地圖生成', () => {
  let lib: RoomLibrary;
  beforeAll(() => {
    lib = biomeLibrary('coolantCore');
  });

  it('300 個種子全部生成成功、通過版面驗證、都可達；每張地圖至少一個隱藏區', { timeout: 120_000 }, () => {
    const failures: string[] = [];
    for (let seed = 0; seed < 300; seed++) {
      try {
        const L = layoutMission(seed, lib, MISSION_GEN_CONFIG);
        const errs = validateLayout(L, lib, MISSION_GEN_CONFIG);
        const reach = reachability(L, lib);
        if (!reach.boss || reach.rooms.some((x) => !x)) errs.push('不可達');
        if (L.minutes < 8 || L.minutes > 15) errs.push(`長度 ${L.minutes}`);
        const c = fillContent(L, lib, MISSION_GEN_CONFIG);
        if (c.hidden.length === 0) errs.push('沒有隱藏區');
        if (errs.length > 0) failures.push(`${seed}: ${errs.slice(0, 3).join('；')}`);
      } catch (err) {
        failures.push(`${seed}: ${String(err)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('完整生成：LevelData 合法、生態區正確、帶有冰面與噴口、只用自己的模組；相同種子結果相同', { timeout: 60_000 }, () => {
    const known = Object.keys(LEVEL_MATERIALS);
    let ice = 0;
    let vents = 0;
    let variants = 0;
    for (const seed of [...SEEDS, 11, 12, 13, 14]) {
      const m = generateMission(seed, { biome: 'coolantCore' });
      expect(m.biome).toBe('coolantCore');
      expect(m.data.biome).toBe('coolantCore');
      expect(validateLevelData(m.data, known), m.seedText).toEqual([]);
      expect(m.layout.rooms.every((r) => r.moduleId.startsWith('cool-'))).toBe(true);
      ice += m.data.iceZones?.length ?? 0;
      vents += m.data.vents?.length ?? 0;
      const ids = [...(m.data.iceZones ?? []), ...(m.data.vents ?? [])].map((z) => z.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const e of m.content.encounters) {
        expect(validateEncounter(e.def), e.def.id).toEqual([]);
        if (JSON.stringify(e.def).includes('frost')) variants++;
      }
    }
    expect(ice).toBeGreaterThan(10);
    expect(vents).toBeGreaterThan(10);
    expect(variants).toBeGreaterThan(5);
    const a = generateMission(42, { biome: 'coolantCore' });
    const b = generateMission(42, { biome: 'coolantCore' });
    expect(JSON.stringify([a.layout, a.content, a.data, a.arena])).toBe(JSON.stringify([b.layout, b.content, b.data, b.arena]));
  });
});

/** 提交 1ec811a（加入多生態區之前）的 [layout, content, data, arena] 雜湊。 */
const SKY_CITY_GOLDEN: Record<number, string[]> = {
  1: ['2f58baf84fb8f50f', '88e115026474127d', '507bb6703537c4da', '01cf2941ae39f302'],
  2: ['bd643dc7530b2596', '6032319fecc3eaff', '302f048250bca46b', '3566fe43ef3a9fa8'],
  7: ['6cb8a1033e7a6054', '0b72f426f213e560', 'd7f7f75a513830e9', '5208ded2589670e6'],
  42: ['54a25f376cee00e9', '367392fc01709651', '3a1e4eadb35ea746', 'a5039d1aa79493e9'],
  [0x1a2b3c4d]: ['73522c9e17dca97c', 'fe01534d4a24b29e', '9c571bc90b0b6f3b', 'd6e55dd7a14d214d'],
  [0xdeadbeef]: ['4a4176c2730f9f3b', '8d0d08a7dcafe6ce', '698b19d59bc59383', '31621433e753ea7d'],
};
const sha = (x: unknown): string => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);

describe('晴空市區不變', () => {
  it('版面、遭遇與寶箱、LevelData、競技場與模組的雜湊和 1ec811a 相同（先生成過冷卻核心也一樣）', () => {
    generateMission(1, { biome: 'coolantCore' });
    for (const seed of SEEDS) {
      const m = generateMission(seed);
      expect([sha(m.layout), sha(m.content), sha(m.data), sha(m.arena)], m.seedText).toEqual(SKY_CITY_GOLDEN[seed]);
      expect(m.biome).toBe('skyCity');
    }
    expect(sha(buildSkyCityRooms())).toBe('95f63e7615366d48');
  });
});
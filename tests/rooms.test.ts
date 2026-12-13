// M4-03 房間模組與第一個生態區：模組格式與驗證（連接點尺寸、方向、模組邊界）、14 個模組都通過驗證、
// 連接點兩兩對齊沒有縫隙、每個模組都能生成導航網格、標記資訊完整、擺放變換、遭遇戰區域、遠景與列車、立面圖樣、貼圖預算。
import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { NavWorld } from '@/ai/nav/NavMesh';
import { resolveQualityPreset } from '@/core/quality';
import { spawnPointY } from '@/encounters/spawnPoints';
import { LEVEL_MATERIALS, LEVEL_MATERIAL_TABLE, PATTERNS, type LevelMaterialDef } from '@/world/MaterialDefs';
import { validateLevelData } from '@/world/LevelData';
import { checkTextureBudget, estimateTextureMemory, generatePacked, hashBytes, type PatternSpec } from '@/world/Textures';
import {
  ROOM_KIT_CONFIG,
  alignTransform,
  connectorWorld,
  connectorsCompatible,
  dirVector,
  dirYaw,
  oppositeDir,
  placeRoom,
  primitiveAabb,
  roomPreviewData,
  roomSpawnArea,
  rotateDir,
  transformPoint,
  validateRoomModule,
  worldBounds,
  type RoomConnector,
  type RoomModule,
  type RoomTransform,
} from '@/world/rooms/RoomFormat';
import { roomLevelData, trainLinesOf } from '@/world/rooms/RoomLevel';
import { roomOverlay, hashValue } from '@/world/rooms/RoomPanel';
import { trainCarSpans } from '@/world/rooms/BiomeSystem';
import { SKY_CITY_TRAINS, biomeOf } from '@/world/rooms/biomes';
import { SKY_CITY_BACKDROP, skyCityBackdrop } from '@/world/rooms/skyCity/backdrop';
import { SKY_CITY_PARAMS, SKY_CITY_ROOM_IDS, SKY_CITY_ROOMS, buildSkyCityRooms } from '@/world/rooms/skyCity';
import { roomOfTarget } from '@/hub/SceneFlow';

const ROOMS = buildSkyCityRooms();
const byId = (id: string): RoomModule => ROOMS.find((m) => m.id === id)!;
const solidsOf = (prims: RoomModule['primitives']) => prims.filter((p) => !p.flags?.noCollide).map((p) => primitiveAabb(p));

/** 測一個模組的副本（改壞一處後驗證）。 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
function mutate(m: RoomModule, fn: (c: Loose) => void): RoomModule {
  const c = structuredClone(m) as Loose;
  fn(c);
  return c as RoomModule;
}

describe('模組格式（M4-03）', () => {
  it('連接點規格：門 6×6、大門 10×8；方向、旋轉與對齊互相一致', () => {
    expect(ROOM_KIT_CONFIG.connectors.door).toEqual({ width: 6, height: 6 });
    expect(ROOM_KIT_CONFIG.connectors.gate).toEqual({ width: 10, height: 8 });
    expect(dirYaw('N')).toBe(0);
    expect(dirYaw('W')).toBe(90);
    expect(rotateDir('N', 1)).toBe('W');
    expect(rotateDir('E', 2)).toBe('W');
    expect(oppositeDir('S')).toBe('N');
    // 旋轉 +90°（向左）：北方的點轉到西方，方向也一樣轉。
    const p = transformPoint([0, 2, -10], { pos: [0, 0, 0], quarter: 1 });
    expect(p[0]).toBeCloseTo(-10, 9);
    expect(p[1]).toBe(2);
    expect(p[2]).toBeCloseTo(0, 9);
    for (const d of ['N', 'E', 'S', 'W'] as const) {
      for (let q = 0; q < 4; q++) {
        const [dx, dz] = dirVector(d);
        const w = transformPoint([dx, 0, dz], { pos: [0, 0, 0], quarter: q });
        const [ex, ez] = dirVector(rotateDir(d, q));
        expect(w[0]).toBeCloseTo(ex, 9);
        expect(w[2]).toBeCloseTo(ez, 9);
      }
    }
  });

  it('14 個模組：入口 1、走廊 3、小型戰鬥 3、大型戰鬥 3、垂直井 2、寶物房 1、Boss 前廳 1；id 與設定表一致', () => {
    expect(ROOMS).toHaveLength(14);
    const count = (k: string) => ROOMS.filter((m) => m.kind === k).length;
    expect([count('entry'), count('corridor'), count('smallCombat'), count('largeCombat'), count('shaft'), count('loot'), count('antechamber')]).toEqual([1, 3, 3, 3, 2, 1, 1]);
    expect(ROOMS.map((m) => m.id)).toEqual(SKY_CITY_ROOM_IDS);
    expect(new Set(ROOMS.map((m) => m.id)).size).toBe(14);
    for (const m of ROOMS) {
      expect(m.biome).toBe('skyCity');
      expect(m.size).toEqual(SKY_CITY_PARAMS[m.id as keyof typeof SKY_CITY_PARAMS].size);
      expect(m.name).toBe(SKY_CITY_PARAMS[m.id as keyof typeof SKY_CITY_PARAMS].name);
    }
  });

  it('所有模組都通過驗證（格式、連接點、標記、門洞淨空、門口地面、邊界面封閉、抓鉤與跑牆幾何）', () => {
    for (const m of ROOMS) expect(validateRoomModule(m, { materials: LEVEL_MATERIAL_TABLE }), m.id).toEqual([]);
  });

  it('預覽關卡資料（封口 + killVolume + 遠景）是合法的 LevelData', () => {
    const known = Object.keys(LEVEL_MATERIALS);
    for (const m of ROOMS) {
      const data = roomLevelData(m, { seals: true, backdrop: true });
      expect(validateLevelData(data, known), m.id).toEqual([]);
      expect(data.killVolumes.some((k) => k.id === 'room-void')).toBe(true);
      expect(data.primitives.filter((p) => p.id?.startsWith('seal-') && p.material === 'hazard')).toHaveLength(m.connectors.length);
      // 模組本身不變（遠景與封口只加在預覽資料上）。
      expect(m.primitives.some((p) => p.id?.startsWith('bd-'))).toBe(false);
    }
  });
});

describe('驗證抓得到錯誤（連接點尺寸、方向、模組邊界）', () => {
  const base = byId('city-fountain');
  const errs = (m: RoomModule) => validateRoomModule(m, { materials: LEVEL_MATERIAL_TABLE });

  it('連接點尺寸與規格不符、未知規格', () => {
    expect(errs(mutate(base, (c) => ((c.connectors[0] as RoomConnector).width = 7))).some((e) => e.includes('連接點') && e.includes('尺寸'))).toBe(true);
    expect(errs(mutate(base, (c) => ((c.connectors[0] as RoomConnector).spec = 'portal'))).some((e) => e.includes('規格'))).toBe(true);
  });

  it('方向與所在的面不符、門洞超出面或重疊、高度不在級距上', () => {
    expect(errs(mutate(base, (c) => ((c.connectors[0] as RoomConnector).dir = 'N'))).length).toBeGreaterThan(0);
    expect(errs(mutate(base, (c) => ((c.connectors[0] as RoomConnector).pos = [14, 0, 16]))).some((e) => e.includes('面'))).toBe(true);
    expect(errs(mutate(base, (c) => ((c.connectors[1] as RoomConnector).pos = [2, 0, -16]))).length).toBeGreaterThan(0);
    const dup = mutate(base, (c) => (c.connectors as RoomConnector[]).push({ ...(c.connectors[0] as RoomConnector), id: 'dup', pos: [3, 0, 16] }));
    expect(errs(dup).some((e) => e.includes('重疊'))).toBe(true);
    expect(errs(mutate(base, (c) => ((c.connectors[0] as RoomConnector).pos = [0, 1, 16]))).some((e) => e.includes('倍數'))).toBe(true);
  });

  it('模組邊界：尺寸不在格點、基本體或標記超出邊界', () => {
    expect(errs(mutate(base, (c) => (c.size = [33, 24, 32]))).some((e) => e.includes('格點') || e.includes('尺寸'))).toBe(true);
    const out = mutate(base, (c) => (c.primitives as unknown[]).push({ id: 'oob', type: 'box', material: 'cityTrim', pos: [17, 2, 0], size: [2, 2, 2] }));
    expect(errs(out).some((e) => e.includes('「oob」超出模組邊界'))).toBe(true);
    expect(errs(mutate(base, (c) => ((c.enemySpawns[0] as { pos: number[] }).pos = [40, 0, 0]))).some((e) => e.includes('邊界外'))).toBe(true);
  });

  it('門洞被擋住、門口沒有地板、牆上有縫', () => {
    const blocked = mutate(base, (c) => (c.primitives as unknown[]).push({ id: 'block', type: 'box', material: 'cityTrim', pos: [0, 1, 15.2], size: [2, 2, 1] }));
    expect(errs(blocked).some((e) => e.includes('門洞內有碰撞體「block」'))).toBe(true);
    const noFloor = mutate(base, (c) => (c.primitives = (c.primitives as { id?: string }[]).filter((p) => p.id !== 'floor')));
    expect(errs(noFloor).some((e) => e.includes('門口地面'))).toBe(true);
    const wallIds = base.primitives.filter((p) => p.id?.startsWith('wall-N')).map((p) => p.id);
    expect(wallIds.length).toBeGreaterThan(0);
    const gap = mutate(base, (c) => (c.primitives = (c.primitives as { id?: string }[]).filter((p) => p.id !== wallIds[0])));
    expect(errs(gap).some((e) => e.includes('縫隙'))).toBe(true);
  });

  it('標記：隱藏點沒寫到達方式、戰鬥模組生成點不夠、沒有抓鉤點或跑牆面、抓鉤點附近沒有可抓的幾何', () => {
    const vault = byId('city-vault');
    expect(errs(mutate(vault, (c) => delete (c.lootSpots.find((l: { kind: string }) => l.kind === 'secret') as { access?: unknown }).access)).some((e) => e.includes('access'))).toBe(true);
    expect(errs(mutate(base, (c) => (c.enemySpawns = c.enemySpawns.slice(0, 3)))).some((e) => e.includes('生成點'))).toBe(true);
    expect(errs(mutate(base, (c) => (c.grappleAnchors = []))).some((e) => e.includes('抓鉤點'))).toBe(true);
    expect(errs(mutate(base, (c) => (c.wallRunSurfaces = []))).some((e) => e.includes('跑牆'))).toBe(true);
    expect(errs(mutate(base, (c) => ((c.grappleAnchors[0] as { pos: number[] }).pos = [8, 20, 8]))).some((e) => e.includes('可抓鉤'))).toBe(true);
  });
});

describe('連接點對齊（M4-04 的拼接）', () => {
  const connectors = ROOMS.flatMap((m) => m.connectors.map((c) => ({ m, c })));

  it('所有相容的連接點兩兩對齊：位置重合、方向相反、兩個模組的邊界面貼齊且不重疊', () => {
    let pairs = 0;
    for (const a of connectors) {
      for (const b of connectors) {
        if (!connectorsCompatible(a.c, b.c)) continue;
        const ta: RoomTransform = { pos: [0, 0, 0], quarter: 0 };
        const wa = connectorWorld(a.c, ta);
        const tb = alignTransform(wa, b.c);
        const wb = connectorWorld(b.c, tb);
        for (let i = 0; i < 3; i++) expect(wb.pos[i]).toBeCloseTo(wa.pos[i]!, 9);
        expect(wb.dir).toBe(oppositeDir(wa.dir));
        // 邊界面貼齊：沿連接方向，兩個模組的邊界在同一個平面相接（沒有縫、沒有重疊）。
        const A = worldBounds(a.m, ta);
        const B = worldBounds(b.m, tb);
        const [dx, dz] = dirVector(wa.dir);
        if (dx !== 0) expect(dx > 0 ? B.min[0] : B.max[0]).toBeCloseTo(dx > 0 ? A.max[0] : A.min[0], 9);
        else expect(dz > 0 ? B.min[2] : B.max[2]).toBeCloseTo(dz > 0 ? A.max[2] : A.min[2], 9);
        pairs++;
      }
    }
    expect(pairs).toBeGreaterThan(100);
  });

  it('實際擺放：每個連接點接上另一個模組的相容連接點後，門口兩側的地板在同一高度連續、門洞兩側淨空', () => {
    for (const a of connectors) {
      const other = connectors.find((b) => b.m !== a.m && connectorsCompatible(a.c, b.c))!;
      expect(other, `${a.m.id}.${a.c.id}`).toBeDefined();
      const ta: RoomTransform = { pos: [0, 0, 0], quarter: 0 };
      const tb = alignTransform(connectorWorld(a.c, ta), other.c);
      const solids = [...solidsOf(placeRoom(a.m, ta).primitives), ...solidsOf(placeRoom(other.m, tb).primitives)];
      const wa = connectorWorld(a.c, ta);
      const [dx, dz] = dirVector(wa.dir);
      const along = dx === 0;
      const t = ROOM_KIT_CONFIG.wallThickness;
      // 從 a 的門口內側 1.5 m 走到 b 的門口內側 1.5 m：每 0.25 m、門寬三個位置都有頂面 = 門口高度的地板，頭頂（門高內）沒有碰撞體。
      for (let s = -1.5; s <= 1.5 + 1e-9; s += 0.25) {
        for (const f of [-0.45, 0, 0.45]) {
          const x = wa.pos[0] + dx * s + (along ? f * a.c.width : 0);
          const z = wa.pos[2] + dz * s + (along ? 0 : f * a.c.width);
          const y = wa.pos[1];
          const floor = solids.some((b) => Math.abs(b.max[1] - y) < 0.04 && x >= b.min[0] - 0.02 && x <= b.max[0] + 0.02 && z >= b.min[2] - 0.02 && z <= b.max[2] + 0.02);
          expect(floor, `${a.m.id}.${a.c.id} ↔ ${other.m.id}.${other.c.id} 地板 s=${s} f=${f}`).toBe(true);
          if (Math.abs(s) <= t + 0.5) {
            for (const h of [0.5, a.c.height / 2, a.c.height - 0.3]) {
              const blocked = solids.some((b) => x > b.min[0] + 0.02 && x < b.max[0] - 0.02 && y + h > b.min[1] + 0.02 && y + h < b.max[1] - 0.02 && z > b.min[2] + 0.02 && z < b.max[2] - 0.02);
              expect(blocked, `${a.m.id}.${a.c.id} ↔ ${other.m.id}.${other.c.id} 門洞 s=${s} h=${h}`).toBe(false);
            }
          }
        }
      }
    }
  });
});

describe('導航網格（每個模組都能生成）', () => {
  const timings: Record<string, { ms: number; tris: number }> = {};

  beforeAll(async () => {
    await NavWorld.init();
  });

  it('14 個模組都能生成導航網格；地面生成點在網格上；從出生點走得到每個連接點', { timeout: 120_000 }, () => {
    const nav = new NavWorld();
    // 第一次（JIT 暖機）。
    nav.build(roomPreviewData(byId('city-entry')));
    for (const m of ROOMS) {
      const data = roomPreviewData(m);
      const r = nav.build(data);
      expect(r.ok, `${m.id}：${r.error ?? ''}`).toBe(true);
      expect(r.navTriangles, m.id).toBeGreaterThan(20);
      timings[m.id] = { ms: Math.round(r.ms), tris: r.navTriangles };
      const out = { x: 0, y: 0, z: 0 };
      for (const s of m.enemySpawns) {
        const p = { x: s.pos[0], y: s.pos[1], z: s.pos[2] };
        expect(nav.closestPoint(p, out), `${m.id} 生成點 ${s.group}`).toBe(true);
        expect(Math.hypot(out.x - p.x, out.z - p.z), `${m.id} 生成點 ${s.group} (${s.pos.join(',')})`).toBeLessThan(1.2);
        expect(Math.abs(out.y - p.y), `${m.id} 生成點 ${s.group} (${s.pos.join(',')}) 高度`).toBeLessThan(0.7);
      }
      const start = m.spawnPoints[0]!.pos;
      for (const c of m.connectors) {
        const [dx, dz] = dirVector(c.dir);
        const end = { x: c.pos[0] - dx * 2.5, y: c.pos[1], z: c.pos[2] - dz * 2.5 };
        const path: { x: number; y: number; z: number }[] = [];
        for (let i = 0; i < 64; i++) path.push({ x: 0, y: 0, z: 0 });
        const n = nav.findPath({ x: start[0], y: start[1], z: start[2] }, end, path);
        expect(n, `${m.id} → ${c.id}`).toBeGreaterThan(0);
        const last = path[n - 1]!;
        expect(Math.hypot(last.x - end.x, last.z - end.z), `${m.id} → ${c.id} 終點`).toBeLessThan(1.5);
        expect(Math.abs(last.y - end.y), `${m.id} → ${c.id} 終點高度`).toBeLessThan(0.8);
      }
    }
    nav.dispose();
    if (process.env.SHARDWAKE_ROOM_REPORT) writeFileSync(process.env.SHARDWAKE_ROOM_REPORT, JSON.stringify(timings, null, 2));
  });
});

describe('標記資訊完整', () => {
  it('每個模組：出生點、每個連接點內側的檢查點、room 區域、尺寸與預算來自設定表、飛行高度、各類標記的欄位', () => {
    for (const m of ROOMS) {
      const p = SKY_CITY_PARAMS[m.id as keyof typeof SKY_CITY_PARAMS];
      expect(m.spawnPoints.length, m.id).toBeGreaterThan(0);
      for (const c of m.connectors) expect(m.checkpoints.some((k) => k.id === `cp-${c.id}`), `${m.id}.${c.id}`).toBe(true);
      expect(m.zones.some((z) => z.id === 'room'), m.id).toBe(true);
      expect(m.encounterBudget).toBe(p.encounterBudget);
      expect(m.flyHeight[0]).toBeLessThan(m.flyHeight[1]);
      expect(m.floorLevels.length).toBeGreaterThan(1);
      expect(m.grappleAnchors.length).toBeGreaterThan(0);
      expect(m.wallRunSurfaces.length).toBeGreaterThan(0);
      for (const w of m.wallRunSurfaces) expect(w.height, `${m.id}.${w.id}`).toBeGreaterThan(3);
      for (const s of m.enemySpawns) expect(typeof s.group === 'string' && s.group.length > 0 && s.pos.every(Number.isFinite), m.id).toBe(true);
      for (const c of m.coverPoints) expect(Number.isFinite(c.yaw) && c.pos.every(Number.isFinite), m.id).toBe(true);
      for (const l of m.lootSpots) {
        expect(['chest', 'cache', 'secret']).toContain(l.kind);
        if (l.kind === 'secret') expect(l.access?.length, `${m.id}.${l.id}`).toBeGreaterThan(0);
      }
      if (m.tags.includes('combat')) {
        expect(m.enemySpawns.length).toBeGreaterThanOrEqual(6);
        expect(new Set(m.enemySpawns.map((s) => s.group)).size).toBeGreaterThanOrEqual(2);
        expect(m.coverPoints.length).toBeGreaterThanOrEqual(4);
      }
      if (m.tags.includes('vertical')) expect(Math.max(...m.connectors.map((c) => c.pos[1])) - Math.min(...m.connectors.map((c) => c.pos[1]))).toBeGreaterThanOrEqual(9);
    }
    // 大型戰鬥模組至少三層、預算最高；入口與 Boss 前廳沒有遭遇戰；Boss 前廳有通往競技場的大門。
    for (const m of ROOMS.filter((r) => r.kind === 'largeCombat')) {
      expect(m.floorLevels.length, m.id).toBeGreaterThanOrEqual(3);
      expect(m.encounterBudget).toBeGreaterThanOrEqual(30);
    }
    expect(byId('city-entry').encounterBudget).toBe(0);
    expect(byId('city-antechamber').connectors.some((c) => c.spec === 'gate' && c.dir === 'N')).toBe(true);
  });

  it('全息招牌：中文或自創字樣（不使用現實品牌），文字不為空', () => {
    const invented = /^(LUMA·RA|QELVO|VEYRA|ORREN|SHARDWAKE|RING LINE|SKY CITY|SKYBRIDGE|FM|CARGO|ST\.|[\s·↑←→\-0-9.]+)/;
    const all = ROOMS.flatMap((m) => m.labels.map((l) => ({ id: m.id, l })));
    all.push(...skyCityBackdrop({ min: [-20, -20], max: [20, 20] }).labels.map((l) => ({ id: 'backdrop', l })));
    for (const { id, l } of all) {
      expect(l.text.trim().length, id).toBeGreaterThan(0);
      for (const text of [l.text, l.sub ?? '']) {
        const latin = text.replace(/[　-鿿＀-￯・]/g, ' ').split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
        for (const w of latin) expect(invented.test(w) || /^[A-Z]+$/.test(w) || /^[0-9.]*(m|km|s)$/.test(w), `${id}：${text}（${w}）`).toBe(true);
      }
    }
  });

  it('遭遇戰區域：生成點帶各自的地面高度，旋轉擺放後跟著變換', () => {
    const m = byId('city-plaza');
    const area = roomSpawnArea(m);
    const pts = Object.values(area.groups).flat();
    expect(pts).toHaveLength(m.enemySpawns.length);
    expect(pts.some((p) => spawnPointY(area, p) > 0)).toBe(true);
    expect(area.flyHeight).toEqual(m.flyHeight);
    const moved = roomSpawnArea(m, { pos: [100, 6, 0], quarter: 1 }, 'x');
    const s0 = m.enemySpawns[0]!;
    const w = transformPoint(s0.pos, { pos: [100, 6, 0], quarter: 1 });
    expect(moved.groups[s0.group]![0]).toEqual([w[0], w[2], w[1]]);
  });

  it('擺放變換：旋轉後的基本體、看板與標記都在世界邊界內，檢查點的面向跟著轉', () => {
    for (const m of ROOMS.slice(0, 5)) {
      for (let q = 0; q < 4; q++) {
        const t: RoomTransform = { pos: [10, 3, -20], quarter: q };
        const placed = placeRoom(m, t, 'a-');
        const B = worldBounds(m, t);
        for (const p of placed.primitives) {
          const b = primitiveAabb(p);
          expect(b.min[0] >= B.min[0] - 0.05 && b.max[0] <= B.max[0] + 0.05 && b.min[2] >= B.min[2] - 0.05 && b.max[2] <= B.max[2] + 0.05, `${m.id} q${q} ${p.id}`).toBe(true);
        }
        expect(placed.checkpoints[0]!.yaw).toBe(m.checkpoints[0]!.yaw + q * 90);
        expect(placed.primitives[0]!.id?.startsWith('a-')).toBe(true);
      }
    }
  });

  it('編輯輔助：疊加線段涵蓋連接點與各種標記；#room=<id> 解析', () => {
    const m = byId('city-station');
    const seg = roomOverlay(m);
    expect(seg.positions.length % 6).toBe(0);
    expect(seg.colors.length).toBe(seg.positions.length);
    expect(seg.labels.filter((l) => l.text.includes('gate') || l.text.includes('door'))).toHaveLength(m.connectors.length);
    expect(roomOverlay(m, { bounds: false, connectors: false, markers: false, labels: false }).positions).toHaveLength(0);
    expect(hashValue('#debug&room=city-plaza', 'room')).toBe('city-plaza');
    expect(hashValue('#room=', 'room')).toBeNull();
    expect(hashValue('#training', 'room')).toBeNull();
    expect(roomOfTarget('room:city-vault')).toBe('city-vault');
    expect(roomOfTarget('hub')).toBeNull();
  });
});

describe('生態區：遠景、列車、立面圖樣、貼圖預算', () => {
  it('遠景：同一個種子結果相同；全部無碰撞且不進導航網格；高樓在關卡範圍外；有列車路線與招牌', () => {
    const area = { min: [-28, -28] as [number, number], max: [28, 28] as [number, number] };
    const a = skyCityBackdrop(area);
    const b = skyCityBackdrop(area);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.stats.towers).toBeGreaterThan(SKY_CITY_BACKDROP.towers * 0.8);
    expect(a.trainLines).toHaveLength(SKY_CITY_BACKDROP.rails);
    expect(a.labels.length).toBe(SKY_CITY_BACKDROP.signs);
    for (const p of a.primitives) {
      expect(p.flags?.noCollide && p.flags?.noNav, p.id).toBe(true);
      const box = primitiveAabb(p);
      const inside = box.max[0] > area.min[0] && box.min[0] < area.max[0] && box.max[2] > area.min[1] && box.min[2] < area.max[1];
      expect(inside, p.id).toBe(false);
    }
    expect(skyCityBackdrop(area, { ...SKY_CITY_BACKDROP, enabled: false }).primitives).toHaveLength(0);
    expect(biomeOf('skyCity')?.look).toBe('skyCity');
    expect(biomeOf('nope')).toBeNull();
  });

  it('列車：車廂截在路線兩端之間；走完後隔 headway 再出現（週期）', () => {
    const line = { speed: 20, cars: 4, phase: 0 };
    const L = 100;
    const cfg = SKY_CITY_TRAINS;
    expect(trainCarSpans(line, L, 0, cfg).every((s) => s === null)).toBe(true);
    const mid = trainCarSpans(line, L, 3, cfg);
    expect(mid.filter(Boolean).length).toBeGreaterThan(0);
    for (const s of mid) if (s) expect(s[0] >= 0 && s[1] <= L && s[1] > s[0]).toBe(true);
    const trainLen = 4 * cfg.carLength + 3 * cfg.carGap;
    const period = (L + trainLen + cfg.headway * 20) / 20;
    expect(trainCarSpans(line, L, 3 + period, cfg)).toEqual(mid.map((s) => (s ? [expect.closeTo(s[0], 6), expect.closeTo(s[1], 6)] : null)));
    // 預覽關卡帶模組與遠景的列車路線。
    expect(trainLinesOf(roomLevelData(byId('city-street'))).length).toBe(1 + SKY_CITY_BACKDROP.rails);
    expect(trainLinesOf(roomLevelData(byId('city-street'), { backdrop: false })).length).toBe(1);
  });

  it('市區圖樣（立面、鋪面、池底磁磚）：種子可重現、換種子不同、左右上下無縫', () => {
    const s = 128;
    for (const id of ['cityFacade', 'cityPaving', 'poolTile'] as const) {
      const spec = PATTERNS[id] as PatternSpec & { seed: number };
      const a = generatePacked(spec, 64, 5);
      expect(hashBytes(a.a), id).toBe(hashBytes(generatePacked(spec, 64, 5).a));
      expect(hashBytes(generatePacked({ ...spec, seed: spec.seed + 1 } as PatternSpec, 64, 5).a), id).not.toBe(hashBytes(a.a));
      const p = generatePacked(spec, s, 5);
      const lum = (x: number, y: number) => p.a[(y * s + x) * 4]!;
      let edge = 0;
      let inner = 0;
      for (let y = 0; y < s; y++) {
        edge += Math.abs(lum(0, y) - lum(s - 1, y));
        inner += Math.abs(lum(s / 2, y) - lum(s / 2 - 1, y));
      }
      for (let x = 0; x < s; x++) {
        edge += Math.abs(lum(x, 0) - lum(x, s - 1));
        inner += Math.abs(lum(x, s / 2) - lum(x, s / 2 - 1));
      }
      expect(edge / (2 * s), id).toBeLessThan(Math.max(14, (inner / (2 * s)) * 3));
    }
  });

  it('貼圖預算：最大的模組（含遠景）用到的圖樣在高畫質預算（512 MiB）內；玻璃與水面粗糙度 ≥ 0.4', () => {
    const p = resolveQualityPreset('high');
    for (const m of ROOMS) {
      const data = roomLevelData(m);
      const used = new Set(data.primitives.filter((q) => !q.flags?.noRender).map((q) => q.material));
      used.add('cityTrain');
      const patterns = new Set([...used].flatMap((id) => ((LEVEL_MATERIALS as Record<string, LevelMaterialDef>)[id]?.pattern ? [(LEVEL_MATERIALS as Record<string, LevelMaterialDef>)[id]!.pattern!] : [])));
      const bytes = estimateTextureMemory({ env: patterns.size * 2, detail: 1, object: 8 }, { env: p.textureSize, detail: p.detailSize, object: p.objectTextureSize });
      const b = checkTextureBudget(bytes, p.textureBudgetMiB);
      expect(b.ok, `${m.id}：${b.mib.toFixed(1)} MiB`).toBe(true);
    }
    for (const id of ['cityGlass', 'cityWater'] as const) expect((LEVEL_MATERIALS[id] as LevelMaterialDef).roughness).toBeGreaterThanOrEqual(0.4);
  });
});

// M4-04 任務地圖生成器：種子格式、模組庫（可達分組以導航網格驗證、隱藏平台候選）、1000 個種子全部生成成功／沒有重疊／都可達、
// 相同種子輸出相同、內容填入（遭遇戰、寶箱、隱藏區）、組成的 LevelData、整張地圖的導航網格可達、俯瞰圖、生成時間。
import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { NavWorld } from '@/ai/nav/NavMesh';
import { validateEncounter } from '@/encounters/EncounterDef';
import { missionOfTarget } from '@/hub/SceneFlow';
import { validateLevelData } from '@/world/LevelData';
import { LEVEL_MATERIAL_TABLE } from '@/world/MaterialDefs';
import { connectorWorld, dirVector, roomPreviewData, type Aabb } from '@/world/rooms/RoomFormat';
import { hashValue } from '@/world/rooms/RoomPanel';
import {
  MISSION_GEN_CONFIG,
  MISSION_GEN_PANEL,
  ROOM_MINUTES_PANEL,
  bossReserveBox,
  cloneGenConfig,
  estimateMinutes,
  fillContent,
  formatSeed,
  generateMission,
  invalidateRoomLibrary,
  layoutMission,
  missionSeedOfLevel,
  nextSeed,
  parseSeed,
  reachability,
  seedKey,
  skyCityLibrary,
  validateLayout,
  type Mission,
  type MissionLayout,
  type RoomLibrary,
} from '@/missions/generator';
import { MissionLevel } from '@/missions/MissionLevel';
import { missionMapShapes } from '@/missions/MissionMap';

const report: Record<string, unknown> = {};
const now = (): number => performance.now();

function overlaps(a: { min: readonly number[]; max: readonly number[] }, b: { min: readonly number[]; max: readonly number[] }): boolean {
  for (let i = 0; i < 3; i++) if (a.max[i]! - 0.01 <= b.min[i]! || b.max[i]! - 0.01 <= a.min[i]!) return false;
  return true;
}

let lib: RoomLibrary;
beforeAll(() => {
  invalidateRoomLibrary();
  const t0 = now();
  lib = skyCityLibrary();
  report.libraryMs = Math.round(now() - t0);
});

describe('種子', () => {
  it('格式化與解析：8 位十六進位、大小寫與連字號都可以；格式錯誤回傳 null', () => {
    expect(formatSeed(0x1a2b3c4d)).toBe('1A2B-3C4D');
    expect(formatSeed(0)).toBe('0000-0000');
    expect(formatSeed(0xffffffff)).toBe('FFFF-FFFF');
    expect(parseSeed('1A2B-3C4D')).toBe(0x1a2b3c4d);
    expect(parseSeed('1a2b3c4d')).toBe(0x1a2b3c4d);
    expect(parseSeed(' ff ')).toBe(255);
    for (const bad of ['', 'xyz', '123456789', '-', '1.5', '%', '0x12', null, undefined]) expect(parseSeed(bad as string)).toBeNull();
    for (const s of [0, 1, 0x7fffffff, 0xdeadbeef, 0xffffffff]) expect(parseSeed(formatSeed(s))).toBe(s);
    expect(seedKey(0xab)).toBe('000000ab');
    expect(missionSeedOfLevel('mission-1a2b3c4d')).toBe(0x1a2b3c4d);
    for (const id of ['hub', 'mission-xyz', 'mission-123', null]) expect(missionSeedOfLevel(id)).toBeNull();
    expect(missionOfTarget('mission:1a2b3c4d')).toBe('1a2b3c4d');
    expect(missionOfTarget('hub')).toBeNull();
  });

  it('#mission= 的解析不讓啟動失敗（百分比編碼錯誤、非十六進位 → null）', () => {
    expect(parseSeed(hashValue('#debug&mission=1A2B-3C4D', 'mission'))).toBe(0x1a2b3c4d);
    expect(parseSeed(hashValue('#mission=%E0%A4%A', 'mission'))).toBeNull();
    expect(parseSeed(hashValue('#mission=%', 'mission'))).toBeNull();
    expect(parseSeed(hashValue('#mission=', 'mission'))).toBeNull();
    expect(parseSeed(hashValue('#mission=nope', 'mission'))).toBeNull();
    expect(parseSeed(hashValue('#training', 'mission'))).toBeNull();
  });

  it('下一個種子由目前種子衍生（可重現）', () => {
    expect(nextSeed(1)).toBe(nextSeed(1));
    expect(nextSeed(1)).not.toBe(nextSeed(2));
    expect(nextSeed(1)).not.toBe(1);
  });
});

describe('模組庫', () => {
  it('29 種房型（14 間手工 + 15 種共用）依類型分組，除了 NO_MIRROR 都有鏡像；可達分組預設全部同一組；Boss 前廳有大門', () => {
    const bases = (list: readonly { base: string }[]): number => new Set(list.map((r) => r.base)).size;
    expect(bases(lib.rooms)).toBe(29);
    expect(lib.rooms.length).toBe(29 * 2 - 1);
    expect(lib.byId.has('city-atrium~m')).toBe(false);
    expect(Object.fromEntries(Object.entries(lib.byKind).map(([k, v]) => [k, bases(v)]))).toEqual({ entry: 3, corridor: 6, smallCombat: 7, largeCombat: 6, shaft: 3, loot: 2, antechamber: 2 });
    for (const r of lib.rooms) {
      expect(r.reach.length, r.id).toBe(1);
      expect(r.reach[0]!.sort()).toEqual(r.module.connectors.map((c) => c.id).sort());
      expect(r.solids.length, r.id).toBeGreaterThan(10);
    }
    expect(lib.bossConnector(lib.byKind.antechamber[0]!)).toBe('boss');
    expect(lib.bossConnector(lib.byKind.entry[0]!)).toBeNull();
  });

  it('隱藏平台候選：在模組內、淨空、附近可站立的表面都低 ≥ 最小高差、抓鉤點在上方', () => {
    const cfg = MISSION_GEN_CONFIG;
    let total = 0;
    for (const r of lib.rooms) {
      for (const c of r.hidden) {
        total++;
        const [x, top, z] = c.pos;
        const g = r.module.grappleAnchors.find((a) => a.id === c.anchor)!;
        expect(g, r.id).toBeTruthy();
        expect(g.pos[1] - top, `${r.id} ${c.id}`).toBeGreaterThanOrEqual(cfg.secretDropMin - 1e-6);
        expect(g.pos[1] - top).toBeLessThanOrEqual(cfg.secretDropMax + 1e-6);
        expect(Math.hypot(g.pos[0] - x, g.pos[2] - z)).toBeLessThanOrEqual(6.01);
        expect(Math.abs(x) + c.half).toBeLessThan(r.module.size[0] / 2);
        expect(Math.abs(z) + c.half).toBeLessThan(r.module.size[2] / 2);
        expect(c.rise).toBeGreaterThanOrEqual(cfg.secretMinRise - 1e-6);
        const vol: Aabb = { min: [x - c.half, top - 0.4, z - c.half], max: [x + c.half, top + 2.6, z + c.half] };
        for (const s of r.solids) expect(overlaps(s, vol), `${r.id} ${c.id} 與碰撞體重疊`).toBe(false);
      }
    }
    expect(total).toBeGreaterThanOrEqual(6);
    report.hiddenCandidates = Object.fromEntries(lib.rooms.map((r) => [r.id, r.hidden.length]));
  });
});

describe('模組內的可達分組（導航網格驗證）', () => {
  beforeAll(async () => {
    await NavWorld.init();
  });

  it('每個模組：任一連接點的門內走得到其他每個連接點的門內（雙向；包括 6／9／18 m 高的門與 Boss 大門）', { timeout: 120_000 }, () => {
    const t0 = now();
    const nav = new NavWorld();
    const path: { x: number; y: number; z: number }[] = [];
    let pairs = 0;
    for (const r of lib.rooms) {
      const res = nav.build(roomPreviewData(r.module));
      expect(res.ok, r.id).toBe(true);
      const inner = r.module.connectors.map((c) => {
        const [dx, dz] = dirVector(c.dir);
        return { id: c.id, p: { x: c.pos[0] - dx * 2.5, y: c.pos[1], z: c.pos[2] - dz * 2.5 } };
      });
      for (const a of inner) {
        for (const b of inner) {
          if (a === b) continue;
          const n = nav.findPath(a.p, b.p, path);
          expect(n, `${r.id}：${a.id} → ${b.id}`).toBeGreaterThan(0);
          const last = path[n - 1]!;
          expect(Math.hypot(last.x - b.p.x, last.z - b.p.z), `${r.id}：${a.id} → ${b.id} 終點`).toBeLessThan(1.5);
          expect(Math.abs(last.y - b.p.y), `${r.id}：${a.id} → ${b.id} 高度`).toBeLessThan(0.8);
          pairs++;
        }
      }
    }
    nav.dispose();
    report.moduleReach = { pairs, ms: Math.round(now() - t0) };
  });
});

/** 獨立於 validateLayout 的檢查：重疊、預留空間、每個連接點只用一次、可達。 */
function independentCheck(L: MissionLayout): string[] {
  const errs: string[] = [];
  for (let i = 0; i < L.rooms.length; i++) {
    for (let j = i + 1; j < L.rooms.length; j++) if (overlaps(L.rooms[i]!.bounds, L.rooms[j]!.bounds)) errs.push(`重疊 ${i}/${j}`);
    if (overlaps(L.rooms[i]!.bounds, L.bossReserve)) errs.push(`預留空間 ${i}`);
  }
  const used = new Map<string, number>();
  const inc = (k: string): void => void used.set(k, (used.get(k) ?? 0) + 1);
  for (const c of L.connections) {
    inc(`${c.a}:${c.aConnector}`);
    inc(`${c.b}:${c.bConnector}`);
  }
  for (const s of L.sealed) inc(`${s.room}:${s.connector}`);
  inc(`${L.bossDoor.room}:${L.bossDoor.connector}`);
  for (const r of L.rooms) for (const c of lib.byId.get(r.moduleId)!.module.connectors) if (used.get(`${r.index}:${c.id}`) !== 1) errs.push(`連接點 ${r.index}.${c.id}`);
  const reach = reachability(L, lib);
  if (!reach.boss) errs.push('Boss 不可達');
  if (reach.rooms.some((x) => !x)) errs.push('有房間不可達');
  return errs;
}

describe('1000 個種子', () => {
  it('全部生成成功、沒有重疊、都可達；戰鬥區 3–6、支線 0–3、長度 8–15 分鐘', { timeout: 120_000 }, () => {
    const cfg = MISSION_GEN_CONFIG;
    const t0 = now();
    const failures: string[] = [];
    const combat: Record<number, number> = {};
    const branches: Record<number, number> = {};
    let rooms = 0;
    let attempts = 0;
    let maxAttempt = 0;
    let minutesMin = Infinity;
    let minutesMax = 0;
    let hidden = 0;
    let encounters = 0;
    let slowest = 0;
    for (let seed = 0; seed < 1000; seed++) {
      const s0 = now();
      try {
        const L = layoutMission(seed, lib, cfg);
        const errs = [...validateLayout(L, lib, cfg), ...independentCheck(L)];
        if (errs.length > 0) failures.push(`${seed}: ${errs.slice(0, 3).join('；')}`);
        const content = fillContent(L, lib, cfg);
        combat[L.combatZones] = (combat[L.combatZones] ?? 0) + 1;
        branches[L.branches.length] = (branches[L.branches.length] ?? 0) + 1;
        rooms += L.rooms.length;
        attempts += L.attempt + 1;
        maxAttempt = Math.max(maxAttempt, L.attempt + 1);
        minutesMin = Math.min(minutesMin, L.minutes);
        minutesMax = Math.max(minutesMax, L.minutes);
        hidden += content.hidden.length;
        encounters += content.encounters.length;
        expect(L.combatZones).toBeGreaterThanOrEqual(3);
        expect(L.combatZones).toBeLessThanOrEqual(6);
        expect(L.branches.length).toBeLessThanOrEqual(3);
        expect(L.minutes).toBeGreaterThanOrEqual(8);
        expect(L.minutes).toBeLessThanOrEqual(15);
      } catch (err) {
        failures.push(`${seed}: ${String(err)}`);
      }
      slowest = Math.max(slowest, now() - s0);
    }
    const ms = now() - t0;
    expect(failures, failures.slice(0, 5).join('\n')).toEqual([]);
    report.seeds1000 = {
      ms: Math.round(ms),
      slowestMs: +slowest.toFixed(1),
      avgRooms: +(rooms / 1000).toFixed(2),
      avgAttempts: +(attempts / 1000).toFixed(2),
      maxAttempt,
      minutes: [+minutesMin.toFixed(1), +minutesMax.toFixed(1)],
      combat,
      branches,
      avgHidden: +(hidden / 1000).toFixed(2),
      avgEncounters: +(encounters / 1000).toFixed(2),
    };
    // 所有戰鬥區數量與支線數量都出現過（分布合理）。
    for (const n of [3, 4, 5, 6]) expect(combat[n] ?? 0, `戰鬥區 ${n}`).toBeGreaterThan(0);
    for (const n of [0, 1, 2, 3]) expect(branches[n] ?? 0, `支線 ${n}`).toBeGreaterThan(0);
  });

  it('每 10 個種子完整生成（100 個）：LevelData 合法、id 不重複、封牆數量正確、出生點在入口', { timeout: 120_000 }, () => {
    const t0 = now();
    let maxMs = 0;
    for (let seed = 0; seed < 1000; seed += 10) {
      const m = generateMission(seed);
      maxMs = Math.max(maxMs, m.ms.total);
      const errs = validateLevelData(m.data, Object.keys(LEVEL_MATERIAL_TABLE));
      expect(errs, `${seed}: ${errs.slice(0, 3).join('；')}`).toEqual([]);
      const seals = m.data.primitives.filter((p) => p.id && /^r\d+-seal-/.test(p.id) && !p.flags?.noCollide); // 橫肋、警示條與燈是無碰撞的飾條
      expect(seals.length, `${seed}`).toBe(m.layout.sealed.length);
      // M4-05：Boss 大門後方接上競技場（不再封門；閘門是執行期的物件），競技場在 Boss 預留空間內。
      expect(m.data.primitives.some((p) => p.id === `r${m.layout.bossDoor.room}-bossdoor-boss`)).toBe(false);
      expect(m.arena).not.toBeNull();
      const ab = m.arena!.bounds;
      const rv = m.layout.bossReserve;
      expect(ab.min[0] >= rv.min[0] - 0.01 && ab.max[0] <= rv.max[0] + 0.01 && ab.min[2] >= rv.min[2] - 0.01 && ab.max[2] <= rv.max[2] + 0.01, `${seed} 競技場超出預留空間`).toBe(true);
      expect(ab.min[1] >= rv.min[1] - 0.01 && ab.max[1] <= rv.max[1] + 0.01, `${seed} 競技場高度`).toBe(true);
      expect(m.data.checkpoints.some((c) => c.id === 'arena-cp-boss')).toBe(true);
      expect(m.data.spawnPoints[0]!.id).toBe('start');
      const entry = m.layout.rooms[0]!;
      const sp = m.data.spawnPoints[0]!.pos;
      expect(sp[0] >= entry.bounds.min[0] && sp[0] <= entry.bounds.max[0] && sp[2] >= entry.bounds.min[2] && sp[2] <= entry.bounds.max[2]).toBe(true);
      expect(m.data.killVolumes.length).toBe(2);
      const lowest = Math.min(...m.layout.rooms.map((r) => r.transform.pos[1]));
      expect(m.data.killVolumes[0]!.pos[1] + m.data.killVolumes[0]!.size[1] / 2).toBeLessThan(lowest - 4);
      expect(m.data.biome).toBe('skyCity');
      expect(m.route[0]).toBe(0);
      expect(m.route[m.route.length - 1]).toBe(m.layout.bossDoor.room);
    }
    report.full100 = { ms: Math.round(now() - t0), maxMs: +maxMs.toFixed(1) };
  });
});

describe('可重現', () => {
  it('相同種子 → 版面、內容與 LevelData 完全相同；不同種子不同', () => {
    for (const seed of [0, 7, 0x1a2b3c4d, 0xffffffff]) {
      const a = generateMission(seed);
      const b = generateMission(seed);
      expect(JSON.stringify(b.layout)).toBe(JSON.stringify(a.layout));
      expect(JSON.stringify(b.content)).toBe(JSON.stringify(a.content));
      expect(JSON.stringify(b.data)).toBe(JSON.stringify(a.data));
    }
    const sig = (m: Mission): string => m.layout.rooms.map((r) => `${r.moduleId}@${r.transform.pos.join(',')}/${r.transform.quarter}`).join('|');
    const set = new Set<string>();
    for (let s = 0; s < 50; s++) set.add(sig(generateMission(s)));
    expect(set.size).toBeGreaterThan(45);
  });

  it('生成不使用 Math.random 或時間', () => {
    const rand = Math.random;
    const dnow = Date.now;
    Math.random = () => {
      throw new Error('Math.random');
    };
    Date.now = () => {
      throw new Error('Date.now');
    };
    try {
      expect(() => generateMission(123)).not.toThrow();
    } finally {
      Math.random = rand;
      Date.now = dnow;
    }
  });

  it('設定改了 → 輸出跟著改（相同種子 + 相同設定才相同）', () => {
    const a = generateMission(42);
    const b = generateMission(42, { config: { combatMin: 5, combatMax: 5, maxMinutes: 30 } });
    expect(b.layout.combatZones).toBe(5);
    expect(JSON.stringify(b.layout)).not.toBe(JSON.stringify(a.layout));
  });
});

describe('擺放與驗證', () => {
  it('連接點兩兩重合、方向相反；高度在範圍內；Boss 預留空間在大門外', () => {
    for (let seed = 100; seed < 140; seed++) {
      const m = generateMission(seed, { backdrop: false });
      const L = m.layout;
      for (const c of L.connections) {
        const ca = lib.byId.get(L.rooms[c.a]!.moduleId)!.module.connectors.find((x) => x.id === c.aConnector)!;
        const cb = lib.byId.get(L.rooms[c.b]!.moduleId)!.module.connectors.find((x) => x.id === c.bConnector)!;
        const wa = connectorWorld(ca, L.rooms[c.a]!.transform);
        const wb = connectorWorld(cb, L.rooms[c.b]!.transform);
        expect(wa.pos).toEqual(wb.pos);
        expect(dirVector(wa.dir)[0] + dirVector(wb.dir)[0]).toBe(0);
        expect(dirVector(wa.dir)[1] + dirVector(wb.dir)[1]).toBe(0);
      }
      for (const r of L.rooms) {
        expect(r.transform.pos[1]).toBeGreaterThanOrEqual(MISSION_GEN_CONFIG.minAltitude);
        expect(r.transform.pos[1]).toBeLessThanOrEqual(MISSION_GEN_CONFIG.maxAltitude);
      }
      expect(L.bossReserve).toEqual(bossReserveBox(L.bossDoor.world, MISSION_GEN_CONFIG));
      expect(L.rooms[L.bossDoor.room]!.kind).toBe('antechamber');
    }
  });

  it('驗證器抓得到錯誤：重疊、連接點不重合、少了封牆、走不到 Boss', () => {
    const L = layoutMission(5, lib, MISSION_GEN_CONFIG);
    expect(validateLayout(L, lib, MISSION_GEN_CONFIG)).toEqual([]);
    const clone = (): MissionLayout => JSON.parse(JSON.stringify(L)) as MissionLayout;
    const a = clone();
    a.rooms[2]!.bounds = a.rooms[1]!.bounds;
    expect(validateLayout(a, lib, MISSION_GEN_CONFIG).some((e) => e.includes('重疊'))).toBe(true);
    const b = clone();
    b.rooms[1]!.transform = { ...b.rooms[1]!.transform, pos: [b.rooms[1]!.transform.pos[0] + 2, b.rooms[1]!.transform.pos[1], b.rooms[1]!.transform.pos[2]] };
    expect(validateLayout(b, lib, MISSION_GEN_CONFIG).some((e) => e.includes('不重合'))).toBe(true);
    const c = clone();
    c.sealed.pop();
    expect(validateLayout(c, lib, MISSION_GEN_CONFIG).some((e) => e.includes('沒有接上也沒有封牆'))).toBe(true);
    const d = clone();
    const cut = d.mainPath.length - 1;
    d.connections = d.connections.filter((x) => x.b !== d.mainPath[cut]);
    expect(validateLayout(d, lib, MISSION_GEN_CONFIG).some((e) => e.includes('走不到 Boss'))).toBe(true);
  });

  it('任務長度估計：每間房的時間 + Boss；設定可以改', () => {
    const cfg = cloneGenConfig();
    const rooms = [{ kind: 'entry', role: 'entry' }, { kind: 'smallCombat', role: 'combat' }, { kind: 'smallCombat', role: 'branch', branch: 'elite' }] as const;
    expect(estimateMinutes(rooms, cfg)).toBeCloseTo(cfg.minutes.boss + cfg.minutes.entry + cfg.minutes.smallCombat + cfg.minutes.eliteBranch);
  });
});

describe('內容填入', () => {
  it('遭遇戰：戰鬥區都有、精英房強制精英、群組都存在、預算隨進度增加；寶箱上限與只開一次；隱藏寶箱獎勵較好', () => {
    const cfg = MISSION_GEN_CONFIG;
    let elites = 0;
    let secrets = 0;
    let rampChecked = 0;
    for (let seed = 0; seed < 200; seed++) {
      const L = layoutMission(seed, lib, cfg);
      const c = fillContent(L, lib, cfg);
      for (const r of L.rooms.filter((x) => x.role === 'combat')) expect(c.encounters.some((e) => e.room === r.index), `${seed} 戰鬥區 ${r.index}`).toBe(true);
      for (const e of c.encounters) {
        const lr = lib.byId.get(L.rooms[e.room]!.moduleId)!;
        expect(validateEncounter(e.def, lr.groups)).toEqual([]);
        expect(e.def.budget).toBeGreaterThan(0);
        expect(Object.keys(e.area.groups).sort()).toEqual([...lr.groups].sort());
        if (e.elite) {
          elites++;
          expect(L.rooms[e.room]!.branch).toBe('elite');
          expect(e.def.waves[e.def.waves.length - 1]!.elites).toBeGreaterThanOrEqual(cfg.eliteBranchElites);
          expect(e.def.rewards.source).toBe('elite');
        }
      }
      const combat = c.encounters.filter((e) => L.rooms[e.room]!.role === 'combat');
      const first = combat.find((e) => L.rooms[e.room]!.combatIndex === 0);
      const last = combat.find((e) => L.rooms[e.room]!.combatIndex === L.combatZones - 1);
      if (first && last && first !== last) {
        // 預算 ÷ 模組的基本預算 = 進度倍率（M6-04：同一張地圖不再出現兩次同一間，改比倍率）。
        const scale = (e: typeof first): number => e.def.budget / lib.byId.get(L.rooms[e.room]!.moduleId)!.module.encounterBudget;
        expect(scale(last)).toBeGreaterThan(scale(first));
        rampChecked++;
      }
      expect(c.chests.length).toBeLessThanOrEqual(Math.min(16, cfg.maxChests));
      for (const ch of c.chests) {
        expect(ch.once).toBe(true);
        if (ch.tier === 'secret') {
          secrets++;
          expect(ch.rolls).toBe(cfg.secretRewardMultiplier);
          expect(ch.levelBonus).toBe(cfg.secretLevelBonus);
          expect(ch.access?.length).toBeGreaterThan(0);
        } else expect(ch.rolls).toBe(1);
      }
      expect(c.hidden.length).toBeLessThanOrEqual(cfg.hiddenMax);
      for (const h of c.hidden) {
        const r = L.rooms[h.room]!;
        expect(h.pos[0] > r.bounds.min[0] && h.pos[0] < r.bounds.max[0] && h.pos[2] > r.bounds.min[2] && h.pos[2] < r.bounds.max[2]).toBe(true);
        expect(h.anchor[1]).toBeGreaterThan(h.pos[1]);
        expect(h.rise).toBeGreaterThanOrEqual(cfg.secretMinRise);
        expect(h.primitives.every((p) => p.flags?.noNav || p.flags?.noCollide)).toBe(true);
        expect(c.chests.some((ch) => ch.secret === h.id)).toBe(true);
      }
    }
    expect(elites).toBeGreaterThan(0);
    expect(secrets).toBeGreaterThan(200);
    expect(rampChecked).toBeGreaterThan(0);
  });

  it('入口的隱藏點一律放隱藏寶箱（每張地圖至少一個隱藏區）', () => {
    for (let seed = 0; seed < 50; seed++) {
      const m = generateMission(seed, { backdrop: false });
      expect(m.content.chests.filter((c) => c.tier === 'secret').length).toBeGreaterThanOrEqual(1);
      expect(m.content.chests.some((c) => c.id === 'r0-secret-ledge')).toBe(true);
    }
  });
});

describe('整張地圖的導航網格', () => {
  beforeAll(async () => {
    await NavWorld.init();
  });

  it('3 個種子：從入口走得到 Boss 大門與每一間房（每個連接跨過門洞、每間房內入口走得到其他連接點）', { timeout: 120_000 }, () => {
    const nav = new NavWorld();
    const path: { x: number; y: number; z: number }[] = [];
    const rows: { seed: string; ms: number; tris: number; rooms: number }[] = [];
    for (const seed of [1, 0x1a2b3c4d, 777]) {
      const m = generateMission(seed);
      const r = nav.build(m.data);
      expect(r.ok, r.error ?? '').toBe(true);
      rows.push({ seed: m.seedText, ms: Math.round(r.ms), tris: r.navTriangles, rooms: m.layout.rooms.length });
      const L = m.layout;
      const reach = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, what: string): void => {
        const n = nav.findPath(a, b, path);
        expect(n, what).toBeGreaterThan(0);
        const last = path[n - 1]!;
        expect(Math.hypot(last.x - b.x, last.z - b.z), `${m.seedText} ${what} 終點`).toBeLessThan(1.5);
        expect(Math.abs(last.y - b.y), `${m.seedText} ${what} 高度`).toBeLessThan(0.8);
      };
      // 每個房間的門內點（世界座標）。
      const inner = (room: number, connector: string): { x: number; y: number; z: number } => {
        const c = lib.byId.get(L.rooms[room]!.moduleId)!.module.connectors.find((x) => x.id === connector)!;
        const w = connectorWorld(c, L.rooms[room]!.transform);
        const [dx, dz] = dirVector(w.dir);
        return { x: w.pos[0] - dx * 2.5, y: w.pos[1], z: w.pos[2] - dz * 2.5 };
      };
      for (const c of L.connections) reach(inner(c.a, c.aConnector), inner(c.b, c.bConnector), `連接 ${c.a}.${c.aConnector} → ${c.b}.${c.bConnector}`);
      for (const room of L.rooms) {
        const used = [
          ...L.connections.filter((c) => c.a === room.index).map((c) => c.aConnector),
          ...L.connections.filter((c) => c.b === room.index).map((c) => c.bConnector),
          ...(L.bossDoor.room === room.index ? [L.bossDoor.connector] : []),
        ];
        const from = room.entryConnector ? inner(room.index, room.entryConnector) : { x: m.data.spawnPoints[0]!.pos[0], y: m.data.spawnPoints[0]!.pos[1], z: m.data.spawnPoints[0]!.pos[2] };
        for (const u of used) if (u !== room.entryConnector) reach(from, inner(room.index, u), `房間 ${room.index}（${room.moduleId}）→ ${u}`);
      }
    }
    nav.dispose();
    report.missionNav = rows;
  });
});

describe('關卡與除錯視圖', () => {
  it('MissionLevel：roomAt 找得到房間、遭遇戰對應；俯瞰圖的路徑從入口到 Boss 大門', () => {
    const lvl = MissionLevel.create(0x5eed0001);
    const L = lvl.mission.layout;
    for (const r of L.rooms) {
      const c = { x: (r.bounds.min[0] + r.bounds.max[0]) / 2, y: r.bounds.min[1] + 1, z: (r.bounds.min[2] + r.bounds.max[2]) / 2 };
      expect(lvl.roomAt(c)?.index).toBe(r.index);
    }
    expect(lvl.roomAt({ x: 1e5, y: 0, z: 0 })).toBeNull();
    const e = lvl.mission.content.encounters[0]!;
    expect(lvl.encounterOf(e.room)).toBe(e);
    const map = missionMapShapes(lvl.mission);
    expect(map.rooms.length).toBe(L.rooms.length);
    expect(map.path.length).toBeGreaterThanOrEqual(L.mainPath.length);
    expect(map.path[map.path.length - 1]).toEqual([L.bossDoor.world.pos[0], L.bossDoor.world.pos[2]]);
    expect(map.sealed.length).toBe(L.sealed.length);
    expect(map.branches.length).toBe(L.branches.length);
    expect(map.rooms.every((r) => r.label.startsWith(`${r.index} `))).toBe(true);
  });

  it('調參面板：預設值都在滑桿範圍內', () => {
    const check = (obj: object, schema: Record<string, { min?: number; max?: number } | undefined>): void => {
      for (const [k, spec] of Object.entries(schema)) {
        const v = (obj as Record<string, unknown>)[k];
        if (typeof v !== 'number' || !spec) continue;
        if (spec.min !== undefined) expect(v, k).toBeGreaterThanOrEqual(spec.min);
        if (spec.max !== undefined) expect(v, k).toBeLessThanOrEqual(spec.max);
      }
    };
    check(MISSION_GEN_CONFIG, MISSION_GEN_PANEL as Record<string, { min?: number; max?: number }>);
    check(MISSION_GEN_CONFIG.minutes, ROOM_MINUTES_PANEL as Record<string, { min?: number; max?: number }>);
  });
});

describe('生成時間', () => {
  it('完整生成到可載入的 Level < 1 s（冷：含模組庫；熱：快取）', () => {
    invalidateRoomLibrary();
    let t0 = now();
    const cold = MissionLevel.create(0xc0ffee);
    const coldMs = now() - t0;
    const warm: number[] = [];
    for (let i = 0; i < 20; i++) {
      t0 = now();
      MissionLevel.create(0xc0ffee + i);
      warm.push(now() - t0);
    }
    warm.sort((a, b) => a - b);
    expect(cold.mission.data.primitives.length).toBeGreaterThan(500);
    expect(coldMs).toBeLessThan(1000);
    expect(warm[warm.length - 1]!).toBeLessThan(1000);
    report.generation = { coldMs: +coldMs.toFixed(1), warmMedianMs: +warm[10]!.toFixed(1), warmMaxMs: +warm[warm.length - 1]!.toFixed(1), stages: cold.mission.ms };
    if (process.env.SHARDWAKE_MISSION_REPORT) writeFileSync(process.env.SHARDWAKE_MISSION_REPORT, JSON.stringify(report, null, 2));
  });
});

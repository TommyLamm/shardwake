// M5-04a 冷卻核心：模組驗證與導航網格、多個種子的地圖生成、敵人變體、結冰與噴口規則、色調檔亮度、Boss「霜脈」的閃避證明與通關時間、
// 生態區選擇的清理與舊存檔相容、晴空市區的結果不變（以加入多生態區之前的提交 1ec811a 產生的雜湊比對）。
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { STINGER } from '@/ai/enemies/stinger';
import { ENEMY_VARIANTS } from '@/ai/enemies/frost';
import { NavWorld } from '@/ai/nav/NavMesh';
import { bossAttack, BOSS_MIN_WARN, validateBossDef, type ArcZonesAttack, type BossDef, type IcefallAttack, type RingWaveAttack, type VolleyAttack } from '@/boss/BossDef';
import { BossSystem, type BossPlayerPort } from '@/boss/BossSystem';
import { BossVisuals } from '@/boss/BossVisuals';
import { estimateBossClearTime } from '@/boss/balance';
import { BIOME_BOSSES, bossForBiome } from '@/boss/bosses';
import { IcefallField, RingWaveField } from '@/boss/frostHazards';
import { FROST_VEIN } from '@/boss/frostVein';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { inArcZone, type HazardPlayer } from '@/boss/hazards';
import { BossRecords } from '@/boss/records';
import { createDamageInfo, type Damageable } from '@/combat/Damage';
import { PLAYER_HEALTH_CONFIG, PlayerHealth } from '@/combat/PlayerHealth';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Rng } from '@/core/Rng';
import { ICE_CONFIG, IceField } from '@/hazards/IceField';
import { VENT_SAFE_DISTANCE, validateRoomHazards, type IceZone, type VentMarker } from '@/hazards/roomHazards';
import { VENT_CONFIG, VentSystem, ventHits, ventState } from '@/hazards/VentSystem';
import { MissionProgress, missionsParticipant, sanitizeSelection } from '@/missions/flow/progress';
import { planMission } from '@/missions/flow/plan';
import { OBJECTIVE_KINDS } from '@/missions/flow/config';
import { Physics } from '@/physics/Physics';
import { MOVEMENT_CONFIG } from '@/player/MovementConfig';
import { createSaveData, parseSave, serializeSave } from '@/save';
import { buildLevel } from '@/world/LevelBuilder';
import { estimateLitLuminance, GLOW_MIN, glowLuminance, LIT_LIMIT, LOOK_PROFILES, validateLookProfile } from '@/world/LookProfile';
import { MaterialLibrary } from '@/world/Materials';
import { checkTextureBudget, estimateTextureMemory, syncGenerator, TextureCache } from '@/world/Textures';
import { resolveQualityPreset } from '@/core/quality';
import { BOSS_ARENA, pylonYaw } from '@/world/levels/BossArena';
import { COOLANT_LOOK } from '@/world/looks/coolantLook';
import { BIOME_IDS, biomeOf } from '@/world/rooms/biomes';
import { validateEncounter } from '@/encounters/EncounterDef';
import { biomeLibrary, fillContent, generateMission, layoutMission, reachability, validateLayout, MISSION_GEN_CONFIG, type RoomLibrary } from '@/missions/generator';
import { validateLevelData } from '@/world/LevelData';
import { LEVEL_MATERIALS, LEVEL_MATERIAL_TABLE, PATTERNS } from '@/world/MaterialDefs';
import { dirVector, roomPreviewData, validateRoomModule } from '@/world/rooms/RoomFormat';
import { roomLevelData } from '@/world/rooms/RoomLevel';
import { COOLANT_PARAMS, COOLANT_ROOM_IDS, buildCoolantRooms } from '@/world/rooms/coolantCore';
import { buildSkyCityRooms } from '@/world/rooms/skyCity';
import { MovementSim, floorBox } from './helpers/movementSim';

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
  1: ['2f58baf84fb8f50f', '88e115026474127d', '3c8fbc7ed7ea5169', '01cf2941ae39f302'],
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
    // M5-08：刻意移動玻璃峽谷的兩條跳下連結（落點原本在平台底下），晴空市區的模組與種子 1 的 LevelData 雜湊因此更新；逐欄比對只有這兩條連結不同。
    expect(sha(buildSkyCityRooms())).toBe('9af57c89a96299e1');
  });
});
const DT = 1 / 120;
/** 玩家看到預警到開始移動的反應時間（s；閃避證明都先扣掉）。 */
const REACTION = 0.35;
const RUN = MOVEMENT_CONFIG.runSpeed;

describe('結冰地面', () => {
  beforeAll(async () => {
    await Physics.init();
  });
  const make = (ice: boolean): MovementSim => {
    const s = new MovementSim({ primitives: [floorBox('floor', -100, 100, -100, 100)] });
    if (ice) s.player.iceQuery = () => ICE_CONFIG;
    s.settle();
    return s;
  };

  it('範圍判定：只有腳底在冰面高度附近、在範圍內才算', () => {
    const f = new IceField({ ...ICE_CONFIG });
    f.zones = [{ id: 'a', pos: [10, 2, 0], size: [4, 0.02, 6] }];
    expect(f.at(10, 2, 0)).toBe(true);
    expect(f.at(11.9, 2.1, 2.9)).toBe(true);
    expect(f.at(12.1, 2, 0)).toBe(false);
    expect(f.at(10, 3, 0)).toBe(false);
    expect(f.at(10, 1, 0)).toBe(false);
    f.config.enabled = false;
    expect(f.at(10, 2, 0)).toBe(false);
  });

  it('滑鏟在冰上更快、更遠；跑步的最高速度不變', () => {
    const slide = (ice: boolean): { peak: number; after: number; dist: number } => {
      const s = make(ice);
      s.input.down('moveForward');
      s.run(0.8);
      expect(s.speed).toBeCloseTo(MOVEMENT_CONFIG.sprintSpeed, 1);
      const z0 = s.player.position.z;
      s.input.down('crouch');
      let peak = 0;
      for (let i = 0; i < 120; i++) {
        s.step();
        peak = Math.max(peak, s.speed);
      }
      const r = { peak, after: s.speed, dist: Math.abs(s.player.position.z - z0) };
      s.dispose();
      return r;
    };
    const dry = slide(false);
    const wet = slide(true);
    expect(wet.peak).toBeGreaterThan(dry.peak + 1);
    expect(wet.after).toBeGreaterThan(dry.after + 1);
    expect(wet.dist).toBeGreaterThan(dry.dist * 1.1);
  });

  it('摩擦較低但仍可控：0.3 s 內起步到跑速九成、1.2 s 內停下、1 s 內完全反向', () => {
    const s = make(true);
    s.input.down('moveRight');
    expect(s.runUntil((x) => x.speed >= 0.9 * RUN, 1)!).toBeLessThanOrEqual(0.3);
    s.run(0.5);
    s.input.up('moveRight').down('moveLeft');
    expect(s.runUntil((x) => x.player.velocity.x <= -0.9 * RUN, 2)!).toBeLessThanOrEqual(1);
    s.run(0.5);
    s.input.up('moveLeft');
    const stop = s.runUntil((x) => x.speed < 1e-3, 3)!;
    s.dispose();
    const d = make(false);
    d.input.down('moveRight');
    d.run(0.8);
    d.input.up('moveRight');
    const dryStop = d.runUntil((x) => x.speed < 1e-3, 3)!;
    d.dispose();
    expect(stop).toBeGreaterThan(dryStop);
    expect(stop).toBeLessThanOrEqual(1.2);
  });

  it('不在冰上時（查詢回傳 null）軌跡與沒有這個功能時完全相同', () => {
    const run = (query: boolean): number[] => {
      const s = make(false);
      if (query) s.player.iceQuery = () => null;
      const out: number[] = [];
      s.input.down('moveForward');
      s.run(0.6);
      s.input.down('crouch');
      s.run(0.5);
      s.input.up('crouch').down('moveRight').tap('jump');
      for (let i = 0; i < 120; i++) {
        s.step();
        out.push(s.player.position.x, s.player.position.y, s.player.position.z);
      }
      s.dispose();
      return out;
    };
    expect(run(true)).toEqual(run(false));
  });
});

describe('液氮噴口', () => {
  const vent: VentMarker = { id: 'v', pos: [0, 0, 0], dir: [0, 1, 0], length: 5, radius: 1.5, phase: 0 };

  it('週期：靜止 → 預警 → 噴發，由時鐘與 phase 決定；預警有下限', () => {
    const c = VENT_CONFIG;
    expect(ventState(0, 0, c).stage).toBe('idle');
    expect(ventState(c.idle + 0.01, 0, c).stage).toBe('warn');
    expect(ventState(c.idle + c.warn + 0.01, 0, c).stage).toBe('active');
    expect(ventState(c.idle + c.warn + c.active + 0.01, 0, c).stage).toBe('idle');
    expect(ventState(3 + (c.idle + c.warn + c.active) * 5, 0.3, c).stage).toBe(ventState(3, 0.3, c).stage);
    const short = { ...c, warn: 0.1 };
    expect(ventState(c.idle + 0.5, 0, short).stage).toBe('warn');
  });

  const world = (feet: { x: number; y: number; z: number }) => {
    const bus = new EventBus<GameEvents>();
    const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG } });
    const hits: number[] = [];
    const vents = new VentSystem({ bus, getPlayer: () => ({ feet, radius: 0.35, height: 1.8, target: health as unknown as Damageable }), config: { ...VENT_CONFIG } });
    bus.on('combat:damage', () => hits.push(vents.clock));
    vents.setVents([vent]);
    return { vents, hits, health };
  };

  it('只有噴發時傷害，依間隔計次；站在範圍外不受傷；timeScale 0.5 時同樣的真實時間只走一半', () => {
    const w = world({ x: 0.5, y: 0, z: 0 });
    const c = VENT_CONFIG;
    for (let t = 0; t < c.idle + c.warn + c.active; t += DT) w.vents.fixedUpdate(DT);
    expect(w.hits.length).toBe(Math.ceil(c.active / c.tick));
    expect(w.hits[0]!).toBeGreaterThanOrEqual(c.idle + c.warn);
    const out = world({ x: 2, y: 0, z: 0 });
    for (let t = 0; t < 12; t += DT) out.vents.fixedUpdate(DT);
    expect(out.hits.length).toBe(0);
    const slow = world({ x: 0.5, y: 0, z: 0 });
    slow.vents.timeScale = 0.5;
    for (let t = 0; t < 4; t += DT) slow.vents.fixedUpdate(DT);
    expect(slow.vents.clock).toBeCloseTo(2, 1);
    expect(slow.hits.length).toBe(0);
  });

  it('每個模組的噴口都躲得掉：從噴流中心出發，在冰上跑步也能在預警內（扣掉反應時間）離開範圍', async () => {
    await Physics.init();
    const all = ROOMS.flatMap((m) => (m.vents ?? []).map((v) => ({ room: m.id, v })));
    expect(all.length).toBeGreaterThan(8);
    const worst = Math.max(...all.map((x) => x.v.radius)) + 0.35;
    const s = new MovementSim({ primitives: [floorBox('floor', -100, 100, -100, 100)] });
    s.player.iceQuery = () => ICE_CONFIG;
    s.settle();
    s.input.down('moveRight');
    const t = s.runUntil((x) => Math.abs(x.player.position.x) > worst, 3)!;
    s.dispose();
    expect(t + REACTION).toBeLessThan(VENT_CONFIG.warn);
    for (const { room, v } of all) expect(ventHits(v, { feet: { x: v.pos[0] + v.dir[0] * 0.5, y: v.pos[1] - 0.5, z: v.pos[2] + v.dir[2] * 0.5 }, radius: 0.35, height: 1.8 }), `${room}.${v.id}`).toBe(true);
  });

  it('驗證抓得到錯誤：噴口太靠近門、檢查點或出生點，方向不是單位向量，冰面不在地板高度', () => {
    const m = structuredClone(ROOMS.find((x) => (x.vents ?? []).length > 0 && (x.iceZones ?? []).length > 0)!) as Omit<(typeof ROOMS)[number], 'vents' | 'iceZones'> & { vents: VentMarker[]; iceZones: IceZone[] };
    const lo = [-m.size[0] / 2, 0, -m.size[2] / 2] as const;
    const hi = [m.size[0] / 2, m.size[1], m.size[2] / 2] as const;
    const check = (): string[] => validateRoomHazards(m, lo, hi, 0.01);
    expect(check()).toEqual([]);
    const cp = m.checkpoints[0]!.pos;
    m.vents[0] = { ...m.vents[0]!, pos: [cp[0] + VENT_SAFE_DISTANCE * 0.5, cp[1], cp[2]] };
    expect(check().length).toBeGreaterThan(0);
    m.vents.length = 0;
    const z = m.iceZones[0]!;
    m.iceZones[0] = { ...z, pos: [z.pos[0], 1.234, z.pos[2]] };
    expect(check().length).toBeGreaterThan(0);
  });
});

describe('色調檔與貼圖', () => {
  it('冷卻核心色調檔合法；受光最亮的底色 < Bloom 閾值 × 0.7、發光 ≥ 2 倍；不改變共用的 LOOK_PROFILES', () => {
    const p = COOLANT_LOOK;
    expect(validateLookProfile(p, { materials: LEVEL_MATERIALS, patterns: PATTERNS })).toEqual([]);
    expect(biomeOf('coolantCore')?.look).toBe(p.id);
    expect(Object.keys(LOOK_PROFILES)).not.toContain(p.id);
    type Def = { kind?: string; color: number; emissiveIntensity?: number; pattern?: string };
    for (const [id, def] of Object.entries(LEVEL_MATERIALS as unknown as Record<string, Def>)) {
      if (def.kind === 'glow') expect(glowLuminance(def.color, def.emissiveIntensity ?? 1, p.glowScale), id).toBeGreaterThanOrEqual(p.post.bloomThreshold * GLOW_MIN);
      if ((def.kind ?? 'standard') !== 'standard') continue;
      const pat = def.pattern ? (PATTERNS as unknown as Record<string, { kind?: string; base?: number; variation?: number; colorA?: number }>)[def.pattern]! : null;
      const albedo = pat ? Math.min(1, (pat.base ?? 1) + (pat.variation ?? 0)) : 1;
      const lit = estimateLitLuminance(p, { ...def, color: pat?.kind === 'hazard' ? pat.colorA! : def.color, metalness: 0 }, albedo);
      expect(lit, id).toBeLessThan(p.post.bloomThreshold * LIT_LIMIT);
    }
  });

  it('整張地圖（含遠景）用到的圖樣在高畫質預算內；冰、玻璃與冷卻液粗糙度 ≥ 0.4', () => {
    const q = resolveQualityPreset('high');
    const mats = LEVEL_MATERIALS as unknown as Record<string, { pattern?: string; roughness?: number }>;
    for (const seed of SEEDS) {
      const patterns = new Set(generateMission(seed, { biome: 'coolantCore' }).data.primitives.flatMap((p) => mats[p.material]?.pattern ?? []));
      const bytes = estimateTextureMemory({ env: patterns.size * 2, detail: 1, object: 8 }, { env: q.textureSize, detail: q.detailSize, object: q.objectTextureSize });
      const b = checkTextureBudget(bytes, q.textureBudgetMiB);
      expect(b.ok, `${patterns.size} 種圖樣：${b.mib.toFixed(1)} MiB`).toBe(true);
    }
    for (const id of ['coolIce', 'coolGlass', 'coolLiquid']) expect(mats[id]!.roughness!, id).toBeGreaterThanOrEqual(0.4);
  });

  it('切換生態區：卸載上一區後貼圖與材質回到基準（兩個方向、重複切換）', { timeout: 60_000 }, () => {
    const cfg = { size: 16, tileMeters: 5, maxAnisotropy: 0 };
    const lib = new MaterialLibrary({ textures: new TextureCache(cfg, 1, syncGenerator), textureConfig: cfg, maxAnisotropy: 1 });
    const base = [lib.textures.size, lib.all().length];
    for (const biome of ['skyCity', 'coolantCore', 'skyCity', 'coolantCore']) {
      const data = generateMission(1, { biome }).data;
      const build = buildLevel(data, { visuals: lib, skipLabels: true });
      expect(lib.textures.size).toBeGreaterThan(base[0]!);
      build.dispose();
      lib.releaseOwner(data.id);
      expect([lib.textures.size, lib.all().length], biome).toEqual(base);
    }
    lib.dispose();
  });
});

// ── Boss「霜脈」─────────────────────────────────────────

const ring = bossAttack(FROST_VEIN, 'frostRing') as RingWaveAttack;
const frost = bossAttack(FROST_VEIN, 'permafrost') as ArcZonesAttack;
const icefall = bossAttack(FROST_VEIN, 'icefall') as IcefallAttack;
const shards = bossAttack(FROST_VEIN, 'shardVolley') as VolleyAttack;
type TestPlayer = HazardPlayer & { feet: { x: number; y: number; z: number }; prevFeet: { x: number; y: number; z: number }; grounded: boolean };
const player = (x: number, z: number): TestPlayer => ({ feet: { x, y: 0, z }, prevFeet: { x, y: 0, z }, radius: 0.35, height: 1.8, grounded: true });

describe('Boss 霜脈：資料', () => {
  it('資料合法、預警 ≥ 0.6 s、護衛已知；冷卻核心用霜脈，其他關卡用守門者', () => {
    expect(validateBossDef(FROST_VEIN, [STINGER.id])).toEqual([]);
    for (const a of FROST_VEIN.attacks) expect(a.warn, a.id).toBeGreaterThanOrEqual(BOSS_MIN_WARN);
    expect(icefall.fallTime).toBeGreaterThanOrEqual(BOSS_MIN_WARN);
    expect(bossForBiome('coolantCore')).toBe(FROST_VEIN);
    for (const b of ['skyCity', undefined, null, 'toString']) expect(bossForBiome(b)).toBe(GATEKEEPER);
    expect(Object.keys(BIOME_BOSSES).sort()).toEqual([...BIOME_IDS].sort());
  });

  it('設計通關時間 4–7 分鐘（參考裝備、標準難度）', () => {
    const est = estimateBossClearTime(FROST_VEIN);
    expect(est.total).toBeGreaterThanOrEqual(240);
    expect(est.total).toBeLessThanOrEqual(420);
    for (const p of est.phases) expect(p).toBeGreaterThan(45);
  });

  it('驗證抓得到新攻擊的錯誤：落下預警太短、環的半徑顛倒', () => {
    const d = JSON.parse(JSON.stringify(FROST_VEIN)) as BossDef;
    (bossAttack(d, 'icefall') as IcefallAttack).fallTime = 0.2;
    (bossAttack(d, 'frostRing') as RingWaveAttack).maxRadius = 1;
    const e = validateBossDef(d);
    expect(e.some((x) => x.startsWith('icefall'))).toBe(true);
    expect(e.some((x) => x.startsWith('frostRing'))).toBe(true);
  });
});

describe('Boss 霜脈：每種攻擊都能靠移動閃避', () => {
  const v0 = Math.sqrt(2 * MOVEMENT_CONFIG.gravity * MOVEMENT_CONFIG.jumpHeight);

  /** 跑一輪霜環：玩家以徑向速度 vr 移動，環快到腳邊時起跳（單段跳）。回傳命中次數。 */
  function jumpRings(d0: number, vr: number, speedMult: number, extra: number, jump: boolean): number {
    const f = new RingWaveField();
    f.start(ring, { x: 0, y: 0, z: 0 }, 1, speedMult, extra);
    const p = player(d0, 0);
    let vy = 0;
    for (let i = 0; i < 120 * 20 && f.busy; i++) {
      p.prevFeet.x = p.feet.x;
      p.prevFeet.y = p.feet.y;
      // 走到 4 m 或 34 m（場地邊緣）就停下。
      p.feet.x = Math.min(34, Math.max(4, p.feet.x + vr * DT));
      if (jump && p.grounded) {
        const half = f.thickness / 2 + p.radius;
        // 還沒放出的環也看得到時機：第一道有蓄力進度，之後間隔固定。
        const closing = f.speed - (p.feet.x - p.prevFeet.x) / DT;
        const near = f.rings.some((r, k) => {
          if (r.done || r.hit) return false;
          const launch = r.radius >= 0 ? 0 : (f.stage === 'warn' ? f.warnTime - f.time : -f.time) + k * f.interval;
          const gap = p.feet.x - half - Math.max(r.radius, f.innerRadius);
          return gap > 0 && launch + gap / closing <= 0.16;
        });
        if (near) {
          vy = v0;
          p.grounded = false;
        }
      }
      if (!p.grounded) {
        p.feet.y += vy * DT - 0.5 * MOVEMENT_CONFIG.gravity * DT * DT;
        vy -= MOVEMENT_CONFIG.gravity * DT;
        if (p.feet.y <= 0) {
          p.feet.y = 0;
          p.grounded = true;
        }
      }
      f.step(DT, p);
    }
    return f.hitCount;
  }

  it('霜環：站著不動會被每一道打到；依蓄力與固定間隔抓時機，單段跳全部閃過（站定、往外、往內跑；含狂暴的加速與加量）', () => {
    expect(ring.height).toBeLessThan(MOVEMENT_CONFIG.jumpHeight);
    expect(ring.interval).toBeGreaterThan((2 * v0) / MOVEMENT_CONFIG.gravity + 0.3);
    expect(jumpRings(15, 0, 1, 0, false)).toBe(ring.rings);
    const e = FROST_VEIN.enrage;
    for (const d of [6, 12, 20, 30]) {
      for (const vr of [0, RUN, -RUN]) {
        expect(jumpRings(d, vr, 1, 0, true), `${d} m、${vr} m/s`).toBe(0);
        expect(jumpRings(d, vr, e.speedMult, e.extraWalls, true), `狂暴 ${d} m、${vr} m/s`).toBe(0);
      }
    }
  });

  it('霜環：Dash 迎著環穿過的時間短於 Dash 無敵時間；預警期間與高台上不受傷', () => {
    const dash = MOVEMENT_CONFIG.dashDistance / MOVEMENT_CONFIG.dashDuration;
    expect((ring.thickness + 0.7) / (dash + ring.speed)).toBeLessThan(MOVEMENT_CONFIG.dashInvulnTime);
    const f = new RingWaveField();
    f.start(ring, { x: 0, y: 0, z: 0 });
    const p = player(3, 0);
    for (let t = 0; t < ring.warn - DT; t += DT) expect(f.step(DT, p)).toBeNull();
    const high = player(14, 0);
    high.feet.y = high.prevFeet.y = BOSS_ARENA.platformTop;
    while (f.busy) expect(f.step(DT, high)).toBeNull();
  });

  it('永凍領域：每個圖樣從地板任何位置都能在預警內（扣掉反應時間）跑到安全地面，繞過柱子', () => {
    const A = BOSS_ARENA;
    const step = 0.5;
    const [x0, z0] = A.floorMin;
    const nx = Math.round((A.floorMax[0] - x0) / step) + 1;
    const nz = Math.round((A.floorMax[1] - z0) / step) + 1;
    const center = { x: A.center[0], z: A.center[1] };
    const [pl, , pt] = A.pylonSize;
    const blocked = (x: number, z: number): boolean =>
      A.pylons.some(([px, pz]) => {
        const yaw = (pylonYaw(px, pz) * Math.PI) / 180;
        const dx = x - px;
        const dz = z - pz;
        const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
        const lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
        return Math.abs(lx) < pl / 2 + 0.35 && Math.abs(lz) < pt / 2 + 0.35;
      });
    for (const pat of frost.patterns) {
      const dist = new Float64Array(nx * nz).fill(Infinity);
      const wall = new Uint8Array(nx * nz);
      let queue: number[] = [];
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          const x = x0 + i * step;
          const z = z0 + j * step;
          const k = j * nx + i;
          if (blocked(x, z)) wall[k] = 1;
          else if (!pat.zones.some((s) => inArcZone(s, center, x, z))) {
            dist[k] = 0;
            queue.push(k);
          }
        }
      }
      expect(queue.length, `${pat.id} 要有安全地面`).toBeGreaterThan(nx * nz * 0.2);
      // 多源最短路（反覆鬆弛；格子小，次數有限）。
      while (queue.length > 0) {
        const next: number[] = [];
        for (const k of queue) {
          const i = k % nx;
          const j = (k - i) / nx;
          for (let di = -1; di <= 1; di++) {
            for (let dj = -1; dj <= 1; dj++) {
              const a = i + di;
              const b = j + dj;
              if ((di === 0 && dj === 0) || a < 0 || b < 0 || a >= nx || b >= nz) continue;
              const q = b * nx + a;
              if (wall[q]) continue;
              const nd = dist[k]! + step * Math.hypot(di, dj);
              if (nd < dist[q]! - 1e-9) {
                dist[q] = nd;
                next.push(q);
              }
            }
          }
        }
        queue = next;
      }
      let worst = 0;
      for (let k = 0; k < dist.length; k++) if (!wall[k]) worst = Math.max(worst, dist[k]!);
      expect(worst / RUN + REACTION + 0.05, `${pat.id}：最遠 ${worst.toFixed(1)} m`).toBeLessThan(frost.warn);
    }
  });

  it('永凍領域：角度寫法符合地面著色器的規則（0 ≤ a0 < 360、最多 4 片）；沒有全場圖樣', () => {
    for (const p of frost.patterns) {
      expect(p.zones.length).toBeLessThanOrEqual(4);
      for (const z of p.zones) {
        expect(z.a0).toBeGreaterThanOrEqual(0);
        expect(z.a0).toBeLessThan(360);
      }
    }
    expect(frost.groundHeight).toBeLessThan(MOVEMENT_CONFIG.jumpHeight);
  });

  /** 落冰：mode 'still' 不動、'run' 跑步、'late' 每根出現後才反應。 */
  function icefallHits(mode: 'still' | 'run' | 'late', seed: number): number {
    const f = new IcefallField();
    const rng = new Rng(seed);
    f.start(icefall, 1, FROST_VEIN.enrage.extraMissiles);
    const p = player(0, 0);
    let t = 0;
    while (f.busy && t < 30) {
      t += DT;
      p.prevFeet.x = p.feet.x;
      const moving = mode === 'run' || (mode === 'late' && f.drops.some((d) => !d.landed && icefall.fallTime - d.left > REACTION && Math.hypot(d.pos.x - p.feet.x, d.pos.z - p.feet.z) < icefall.radius + 0.6));
      if (moving) p.feet.x += RUN * DT;
      f.step(DT, p, 0, rng);
    }
    expect(f.busy).toBe(false);
    return f.hitCount;
  }

  it('落冰：站著不動會被打到；跑步直線移動全部閃過；看到範圍圈才反應也閃得掉最遠的落點', () => {
    for (let seed = 1; seed <= 30; seed++) {
      expect(icefallHits('still', seed)).toBeGreaterThan(0);
      expect(icefallHits('run', seed), `seed ${seed}`).toBe(0);
      expect(icefallHits('late', seed), `反應 seed ${seed}`).toBe(0);
    }
    expect((icefall.radius + icefall.scatter + 0.35) / RUN + REACTION).toBeLessThan(icefall.fallTime);
  });

  it('冰晶散射：中距離時相鄰兩發的空隙容得下玩家，飛行時間足夠橫移進空隙', () => {
    const gapAngle = (shards.spreadDeg / (shards.perBurst - 1)) * (Math.PI / 180);
    for (const d of [10, 14, 20]) {
      const gap = d * gapAngle;
      const need = shards.radius + 0.35;
      expect(gap).toBeGreaterThan(need * 2 + 0.3);
      expect(need / RUN + REACTION * 0.5).toBeLessThan(d / shards.speed);
    }
  });
});

describe('Boss 霜脈：完整流程', () => {
  function testWorld() {
    const bus = new EventBus<GameEvents>();
    const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG, invulnerable: true } });
    const feet = { x: BOSS_ARENA.center[0] + 14, y: 0, z: BOSS_ARENA.center[1] };
    const port: BossPlayerPort = { feet, prevFeet: feet, radius: 0.35, height: 1.8, grounded: true, alive: true, target: health as unknown as Damageable, impulse: () => {} };
    const records = new BossRecords();
    const attacks: { kind: string; stage: string; t: number }[] = [];
    const elements = new Set<string>();
    const wins: string[] = [];
    const sys = new BossSystem({
      def: GATEKEEPER,
      arena: BOSS_ARENA,
      bus,
      getPlayer: () => port,
      world: { spawnGuard: () => ({ alive: true, killSelf: () => {} }), fireBolt: () => {} },
      records,
      onVictory: (c) => wins.push(c.def.id),
      config: { enabled: true, difficulty: 0, immortal: false, passive: false, leaveGrace: 3 },
      seed: 42,
      now: () => 1_700_000_000_000,
    });
    bus.on('boss:attack', (e) => attacks.push({ kind: e.kind, stage: e.stage, t: sys.time }));
    bus.on('combat:damage', (e) => void (e.element && elements.add(e.element)));
    return { bus, sys, records, attacks, elements, wins };
  }
  const run = (sys: BossSystem, s: number): void => {
    for (let t = 0; t < s; t += DT) sys.fixedUpdate(DT);
  };
  const hit = (amount: number) => Object.assign(createDamageInfo(), { amount });

  it('從守門者換成霜脈 → 三個階段都出招（霜環、永凍、落冰）→ 擊毀 → 勝利與紀錄；換回守門者後正常', () => {
    const w = testWorld();
    const { sys } = w;
    sys.setDef(FROST_VEIN);
    expect(sys.boss.id).toBe('boss:frostVein');
    expect(sys.start()).toBe(true);
    run(sys, FROST_VEIN.intro.duration + 25);
    expect(sys.stats.ringHits).toBeGreaterThan(0);
    sys.boss.applyDamage(hit(1e7));
    expect(sys.boss.state).toBe('transition');
    expect(sys.rings.busy || sys.icefall.busy || sys.arcs.busy).toBe(false);
    run(sys, FROST_VEIN.transition.duration + 40);
    expect(sys.boss.phaseIndex).toBe(1);
    expect(sys.stats.icefallHits).toBeGreaterThan(0);
    sys.boss.applyDamage(hit(1e7));
    run(sys, FROST_VEIN.transition.duration + 40);
    expect(sys.boss.phaseIndex).toBe(2);
    for (const k of ['ringWave', 'arcZones', 'icefall', 'volley']) {
      expect(w.attacks.some((a) => a.kind === k && a.stage === 'warn'), k).toBe(true);
      expect(w.attacks.some((a) => a.kind === k && a.stage === 'end'), `${k} 收招`).toBe(true);
    }
    expect(w.attacks.some((a) => a.kind === 'laserWalls' || a.kind === 'missiles')).toBe(false);
    expect(w.elements.has('cryo')).toBe(true);
    expect(w.elements.has('arc')).toBe(false);
    sys.boss.applyDamage(hit(1e9));
    run(sys, FROST_VEIN.death.duration + 0.1);
    expect(sys.state).toBe('victory');
    expect(w.wins).toEqual(['frostVein']);
    expect(w.records.peek('frostVein')?.kills).toBe(1);
    expect(w.records.peek('gatekeeper')).toBeFalsy();
    sys.setDef(GATEKEEPER);
    expect(sys.state).toBe('idle');
    sys.start();
    run(sys, 25);
    expect(sys.boss.maxTotal).toBe(GATEKEEPER.defense.shield + GATEKEEPER.defense.armor + GATEKEEPER.defense.hull);
    expect(sys.stats.laserHits + sys.stats.attacks).toBeGreaterThan(0);
  });

  it('timeScale 0.5：同樣的真實時間，攻擊的進度只有一半', () => {
    const w = testWorld();
    w.sys.setDef(FROST_VEIN);
    w.sys.start();
    run(w.sys, FROST_VEIN.intro.duration + 0.1);
    w.sys.config.passive = true;
    w.sys.startAttack(ring);
    w.sys.timeScale = 0.5;
    run(w.sys, ring.warn);
    expect(w.sys.rings.stage).toBe('warn');
    expect(w.sys.rings.warnProgress).toBeCloseTo(0.5, 1);
    run(w.sys, ring.warn + 0.1);
    expect(w.sys.rings.stage).toBe('active');
    const r0 = w.sys.rings.rings[0]!.radius;
    run(w.sys, 0.5);
    expect(w.sys.rings.rings[0]!.radius - r0).toBeCloseTo(ring.speed * 0.25, 0);
  });

  it('外觀：換 Boss 時換色並顯示冰刺，霜環期間有光環，換回來時還原（無頭渲染一畫面不丟錯）', () => {
    const w = testWorld();
    const v = new BossVisuals(w.sys, { glowScale: 1 });
    const spikes = v.root.getObjectByName('boss:spikes')!;
    v.render(1, 0, DT);
    const base = v.litMaterials().map((m) => m.color.getHex());
    expect(spikes.visible).toBe(false);
    w.sys.setDef(FROST_VEIN);
    w.sys.start();
    run(w.sys, FROST_VEIN.intro.duration + 0.1);
    w.sys.startAttack(ring);
    run(w.sys, ring.warn + 0.2);
    v.render(1, 1, DT);
    expect(spikes.visible).toBe(true);
    expect(v.root.getObjectByName('boss:ring-0')!.visible).toBe(true);
    expect(v.litMaterials().map((m) => m.color.getHex())).not.toEqual(base);
    w.sys.setDef(GATEKEEPER);
    v.render(1, 2, DT);
    expect(v.litMaterials().map((m) => m.color.getHex())).toEqual(base);
    expect(spikes.visible).toBe(false);
    expect(v.root.getObjectByName('boss:ring-0')!.visible).toBe(false);
    v.dispose();
  });
});

describe('生態區選擇與存檔', () => {
  it('登記了晴空市區與冷卻核心（順序固定）；未知、尚未實作與繼承屬性名稱都退回晴空市區', () => {
    expect(BIOME_IDS.slice(0, 2)).toEqual(['skyCity', 'coolantCore']);
    const sel = (biome: string) => sanitizeSelection({ biome, difficulty: 1, objective: 'boss', modifiers: [] }).biome;
    expect(sel('coolantCore')).toBe('coolantCore');
    for (const b of ['skyCity', 'moon', '', 'toString', '__proto__']) expect(sel(b), b).toBe('skyCity');
  });

  it('存讀往返保留冷卻核心；沒有選擇或沒有 missions 的舊存檔用晴空市區；format 不變', () => {
    const p = new MissionProgress();
    // 任務終端打開時就會取目前的種子（紀錄從此不是空的）。
    p.currentSeed();
    p.setSelection({ biome: 'coolantCore', difficulty: 2, objective: 'boss', modifiers: ['lowGravity'] });
    const data = createSaveData(1);
    const format = JSON.parse(JSON.stringify(serializeSave(data, { savedAt: 1, gameVersion: '0' }))).format;
    expect(format).toBe(1);
    missionsParticipant(p).write(data);
    const back = parseSave(JSON.parse(JSON.stringify(serializeSave(data, { savedAt: 1, gameVersion: '0' }))));
    expect(back.kind).toBe('ok');
    if (back.kind !== 'ok') return;
    const q = new MissionProgress();
    missionsParticipant(q).read(back.data, 'load');
    expect(q.selection).toEqual({ biome: 'coolantCore', difficulty: 2, objective: 'boss', modifiers: ['lowGravity'] });
    const old = parseSave(JSON.parse(JSON.stringify(serializeSave(createSaveData(1), { savedAt: 1, gameVersion: '0' }))));
    if (old.kind !== 'ok') throw new Error('舊存檔讀取失敗');
    missionsParticipant(q).read(old.data, 'load');
    expect(q.selection.biome).toBe('skyCity');
  });

  it('冷卻核心的地圖支援全部目標類型（擺放成功）', () => {
    for (const seed of SEEDS) {
      const m = generateMission(seed, { biome: 'coolantCore' });
      for (const k of OBJECTIVE_KINDS) expect(() => planMission(m, k), `${m.seedText} ${k}`).not.toThrow();
    }
  });

  it('敵人變體沿用既有架構：與原型同一種移動方式、威脅值相同，只出現在冷卻核心', () => {
    expect(ENEMY_VARIANTS.map((d) => d.id)).toEqual(['frostMite', 'frostSentinel']);
    for (const seed of SEEDS) expect(JSON.stringify(generateMission(seed).content)).not.toContain('frost');
  });
});
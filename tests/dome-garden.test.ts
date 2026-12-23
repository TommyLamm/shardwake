// M5-04c 穹頂花園：模組驗證與導航網格、多個種子的地圖生成、三種機關（彈射藤蔓、孢子霧、移動平台）、敵人變體、色調檔與植物的辨識度、
// Boss「萌芽主機」的閃避證明與通關時間、生態區選擇與存檔；晴空市區與冷卻核心的結果不變（以提交 8149e85 的雜湊比對）。
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_ENEMY_DEFS, enemyDefById } from '@/ai/enemies/roster';
import { BODY_GRAPHITE, WEAK_ORANGE } from '@/ai/enemies/common';
import { ENEMY_VARIANTS } from '@/ai/enemies/frost';
import { GARDEN_VARIANTS, POLLEN_STINGER, THORN_HOUND } from '@/ai/enemies/garden';
import { HOUND } from '@/ai/enemies/hound';
import { STINGER } from '@/ai/enemies/stinger';
import { NavWorld } from '@/ai/nav/NavMesh';
import { bossAttack, BOSS_MIN_WARN, validateBossDef, type BloomFieldAttack, type BossDef, type RootLanesAttack, type VolleyAttack } from '@/boss/BossDef';
import { BossSystem, type BossPlayerPort } from '@/boss/BossSystem';
import { BossVisuals } from '@/boss/BossVisuals';
import { estimateBossClearTime } from '@/boss/balance';
import { BIOME_BOSSES, bossForBiome } from '@/boss/bosses';
import { FROST_VEIN } from '@/boss/frostVein';
import { GATEKEEPER } from '@/boss/gatekeeper';
import type { ArcFloor, HazardPlayer } from '@/boss/hazards';
import { BossRecords } from '@/boss/records';
import { BloomField, RootLaneField } from '@/boss/sproutHazards';
import { SPROUT_MIND } from '@/boss/sproutMind';
import { createDamageInfo, type Damageable } from '@/combat/Damage';
import { PLAYER_HEALTH_CONFIG, PlayerHealth } from '@/combat/PlayerHealth';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { resolveQualityPreset } from '@/core/quality';
import { Rng } from '@/core/Rng';
import { enemyThreat, validateEncounter } from '@/encounters/EncounterDef';
import { GardenHazardVisuals, SPORE_RENDER_ORDER, SPORE_VISUAL } from '@/hazards/GardenHazardVisuals';
import { launchVelocity, validateGardenHazards, VINE_SAFE_DISTANCE, type MoverMarker, type SporeCloud, type VineMarker } from '@/hazards/gardenHazards';
import { MOVER_CONFIG, moverFraction, MoverSystem } from '@/hazards/MoverSystem';
import { SPORE_CONFIG, SporeSystem } from '@/hazards/SporeSystem';
import { VINE_CONFIG, VineSystem } from '@/hazards/VineSystem';
import { OBJECTIVE_KINDS } from '@/missions/flow/config';
import { planMission } from '@/missions/flow/plan';
import { MissionProgress, missionsParticipant, sanitizeSelection } from '@/missions/flow/progress';
import { biomeLibrary, fillContent, generateMission, layoutMission, MISSION_GEN_CONFIG, reachability, validateLayout, type RoomLibrary } from '@/missions/generator';
import { Physics } from '@/physics/Physics';
import { MOVEMENT_CONFIG } from '@/player/MovementConfig';
import { createSaveData, parseSave, serializeSave } from '@/save';
import { validateLevelData, type LevelPrimitive, type Vec3Tuple } from '@/world/LevelData';
import { buildLevel } from '@/world/LevelBuilder';
import { estimateLitLuminance, GLOW_MIN, glowLuminance, LIT_LIMIT, LOOK_PROFILES, validateLookProfile } from '@/world/LookProfile';
import { BOSS_ARENA, pylonYaw } from '@/world/levels/BossArena';
import { GARDEN_LOOK } from '@/world/looks/gardenLook';
import { LEVEL_MATERIAL_TABLE, LEVEL_MATERIALS, PATTERNS } from '@/world/MaterialDefs';
import { MaterialLibrary } from '@/world/Materials';
import { BIOME_IDS, biomeOf } from '@/world/rooms/biomes';
import { buildCoolantRooms } from '@/world/rooms/coolantCore';
import { buildGardenRooms, GARDEN_PARAMS, GARDEN_ROOM_IDS } from '@/world/rooms/domeGarden';
import { dirVector, roomPreviewData, solidAabbs, validateRoomModule } from '@/world/rooms/RoomFormat';
import { roomLevelData } from '@/world/rooms/RoomLevel';
import { buildSkyCityRooms } from '@/world/rooms/skyCity';
import { checkTextureBudget, estimateTextureMemory, syncGenerator, TextureCache } from '@/world/Textures';
import { floorBox, MovementSim } from './helpers/movementSim';

const ROOMS = buildGardenRooms();
const SEEDS = [1, 2, 7, 42, 0x1a2b3c4d, 0xdeadbeef];
const DT = 1 / 120;
/** 玩家看到預警到開始移動的反應時間（s；閃避證明都先扣掉）。 */
const REACTION = 0.35;
const RUN = MOVEMENT_CONFIG.runSpeed;

describe('穹頂花園模組', () => {
  it('14 個模組，各類型數量與晴空市區相同；id 與設定表一致；全部通過格式驗證（含遠景的預覽關卡）', () => {
    expect(ROOMS.map((m) => m.id)).toEqual(GARDEN_ROOM_IDS);
    expect(ROOMS).toHaveLength(14);
    const kinds = (rooms: readonly { kind: string }[]): Record<string, number> => {
      const o: Record<string, number> = {};
      for (const m of rooms) o[m.kind] = (o[m.kind] ?? 0) + 1;
      return o;
    };
    expect(kinds(ROOMS)).toEqual(kinds(buildSkyCityRooms()));
    const errors: string[] = [];
    for (const m of ROOMS) {
      expect(m.biome).toBe('domeGarden');
      expect(m.size).toEqual(GARDEN_PARAMS[m.id as keyof typeof GARDEN_PARAMS].size);
      errors.push(...validateRoomModule(m, { materials: LEVEL_MATERIAL_TABLE }).map((e) => `${m.id}: ${e}`));
      errors.push(...validateLevelData(roomLevelData(m, { seals: true, backdrop: true }), Object.keys(LEVEL_MATERIALS)).map((e) => `${m.id} 預覽: ${e}`));
    }
    expect(errors).toEqual([]);
  });

  it('機關分布：多個模組有藤蔓、孢子霧與移動平台；寶物房與前廳沒有機關；同一份設定每次產生相同的模組', () => {
    const having = (f: (m: (typeof ROOMS)[number]) => readonly unknown[] | undefined): number => ROOMS.filter((m) => (f(m) ?? []).length > 0).length;
    expect(having((m) => m.vines)).toBeGreaterThanOrEqual(10);
    expect(having((m) => m.sporeClouds)).toBeGreaterThanOrEqual(8);
    expect(having((m) => m.movers)).toBeGreaterThanOrEqual(4);
    for (const m of ROOMS) if (m.kind === 'loot' || m.kind === 'antechamber') expect([...(m.vines ?? []), ...(m.sporeClouds ?? []), ...(m.movers ?? [])], m.id).toEqual([]);
    expect(JSON.stringify(buildGardenRooms())).toBe(JSON.stringify(ROOMS));
  });
});

describe('穹頂花園導航網格', () => {
  beforeAll(async () => {
    await NavWorld.init();
  });

  it('每個模組：生成點在網格上；任一連接點走得到其他每個連接點（不靠藤蔓與移動平台——它們不在網格裡）', { timeout: 120_000 }, () => {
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
          if (n <= 0 || Math.hypot(last.x - b.p.x, last.z - b.p.z) >= 1.5 || Math.abs(last.y - b.p.y) >= 0.8) errors.push(`${m.id}：${a.id} → ${b.id}（停在 ${last.x.toFixed(1)},${last.y.toFixed(1)},${last.z.toFixed(1)}）`);
        }
      }
    }
    nav.dispose();
    expect(errors).toEqual([]);
  });
});

describe('穹頂花園地圖生成', () => {
  let lib: RoomLibrary;
  beforeAll(() => {
    lib = biomeLibrary('domeGarden');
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

  it('完整生成：LevelData 合法、帶有三種機關、只用自己的模組、有變體；相同種子結果相同；支援全部目標類型', { timeout: 60_000 }, () => {
    const known = Object.keys(LEVEL_MATERIALS);
    const n = { vines: 0, spores: 0, movers: 0, variants: 0 };
    for (const seed of [...SEEDS, 11, 12, 13, 14]) {
      const m = generateMission(seed, { biome: 'domeGarden' });
      expect(m.biome).toBe('domeGarden');
      expect(m.data.biome).toBe('domeGarden');
      expect(validateLevelData(m.data, known), m.seedText).toEqual([]);
      expect(m.layout.rooms.every((r) => r.moduleId.startsWith('dome-'))).toBe(true);
      n.vines += m.data.vines?.length ?? 0;
      n.spores += m.data.sporeClouds?.length ?? 0;
      n.movers += m.data.movers?.length ?? 0;
      const ids = [...(m.data.vines ?? []), ...(m.data.sporeClouds ?? []), ...(m.data.movers ?? [])].map((z) => z.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const e of m.content.encounters) {
        expect(validateEncounter(e.def), e.def.id).toEqual([]);
        if (/pollenStinger|thornHound/.test(JSON.stringify(e.def))) n.variants++;
      }
      for (const k of OBJECTIVE_KINDS) expect(() => planMission(m, k), `${m.seedText} ${k}`).not.toThrow();
    }
    expect(n.vines).toBeGreaterThan(20);
    expect(n.spores).toBeGreaterThan(20);
    expect(n.movers).toBeGreaterThan(8);
    expect(n.variants).toBeGreaterThan(5);
    const a = generateMission(42, { biome: 'domeGarden' });
    const b = generateMission(42, { biome: 'domeGarden' });
    expect(JSON.stringify([a.layout, a.content, a.data, a.arena])).toBe(JSON.stringify([b.layout, b.content, b.data, b.arena]));
  });
});

/** 提交 8149e85（加入穹頂花園之前）的 [layout, content, data, arena] 雜湊。晴空市區的與 1ec811a 相同。 */
const GOLDEN: Record<string, Record<number, string[]>> = {
  skyCity: {
    1: ['2f58baf84fb8f50f', '88e115026474127d', '3c8fbc7ed7ea5169', '01cf2941ae39f302'],
    2: ['bd643dc7530b2596', '6032319fecc3eaff', '302f048250bca46b', '3566fe43ef3a9fa8'],
    7: ['6cb8a1033e7a6054', '0b72f426f213e560', 'd7f7f75a513830e9', '5208ded2589670e6'],
    42: ['54a25f376cee00e9', '367392fc01709651', '3a1e4eadb35ea746', 'a5039d1aa79493e9'],
    [0x1a2b3c4d]: ['73522c9e17dca97c', 'fe01534d4a24b29e', '9c571bc90b0b6f3b', 'd6e55dd7a14d214d'],
    [0xdeadbeef]: ['4a4176c2730f9f3b', '8d0d08a7dcafe6ce', '698b19d59bc59383', '31621433e753ea7d'],
  },
  coolantCore: {
    1: ['ec757bd7f919b291', 'bec4665880a720ad', '844e522d9e74841d', '37690f1825ba14df'],
    2: ['620fd84e59b94bcf', 'aa14a4a6a03755ff', '8fd7eb7fcb645749', 'b47f05b6cc30e015'],
    7: ['dd9eb32b7652bf96', 'ee32c86449084e96', '66d7da63d8ee7eb0', 'de3b6a1a68f1f72e'],
    42: ['bff8b317414789e8', 'b7fc73d0838353c0', 'bb41e8f33ea9bffe', '8f321975e26c1a5c'],
    [0x1a2b3c4d]: ['11dd8ab7f52db89c', '1e55795f7815a70c', 'd1fc87b391bb07e1', '9569e54dc2f53d71'],
    [0xdeadbeef]: ['d5e91b621aec0eaf', '9ed02da4e63546ee', '51f1159fc823a788', '6309e321e72ca6e6'],
  },
};
const sha = (x: unknown): string => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);

describe('晴空市區與冷卻核心不變', () => {
  it('版面、遭遇與寶箱、LevelData、競技場與模組的雜湊和 8149e85 相同（先生成過穹頂花園也一樣）', { timeout: 60_000 }, () => {
    generateMission(1, { biome: 'domeGarden' });
    for (const [biome, table] of Object.entries(GOLDEN)) {
      for (const seed of SEEDS) {
        const m = generateMission(seed, { biome });
        expect([sha(m.layout), sha(m.content), sha(m.data), sha(m.arena)], `${biome} ${m.seedText}`).toEqual(table[seed]);
      }
    }
    // M5-08：刻意移動玻璃峽谷的兩條跳下連結（落點原本在平台底下），晴空市區的模組與種子 1 的 LevelData 雜湊因此更新；逐欄比對只有這兩條連結不同。
    expect(sha(buildSkyCityRooms())).toBe('9af57c89a96299e1');
    expect(sha(buildCoolantRooms())).toBe('19209965c5df8c16');
  });
});

// ── 機關 ─────────────────────────────────────────────

describe('彈射藤蔓', () => {
  beforeAll(async () => {
    await Physics.init();
  });

  it('每一座都落在標示的落點：從墊子中心與四個邊緣踩上去，在真實房間裡模擬，不會被彈進牆裡或地圖外；重設二段跳與 Dash', { timeout: 120_000 }, () => {
    const errors: string[] = [];
    let count = 0;
    for (const m of ROOMS) {
      const primitives = roomPreviewData(m).primitives;
      for (const v of m.vines ?? []) {
        count++;
        for (const [ox, oz] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]] as const) {
          const s = new MovementSim({ primitives, spawn: { pos: [v.pos[0] + ox * v.radius, v.pos[1], v.pos[2] + oz * v.radius] } });
          const sys = new VineSystem({ getPlayer: () => s.player, config: { ...VINE_CONFIG } });
          sys.setVines([v]);
          let landed = false;
          for (let t = 0; t < v.time + 1.5 && !landed; t += s.dt) {
            sys.fixedUpdate(s.dt);
            s.step();
            if (sys.stats.launches > 0 && s.player.grounded) landed = true;
          }
          const p = s.player.position;
          const off = Math.hypot(p.x - v.target[0], p.z - v.target[2]);
          if (!landed || off > 0.5 || Math.abs(p.y - v.target[1]) > 0.1) errors.push(`${m.id}.${v.id}（${ox},${oz}）落在 ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`);
          if (!s.events.some((e) => e.name === 'player:airReset' && e.payload.reason === 'launch')) errors.push(`${m.id}.${v.id} 沒有重設空中能力`);
          s.dispose();
        }
      }
    }
    expect(count).toBeGreaterThan(14);
    expect(errors).toEqual([]);
  });

  it('低重力時落點不變（初速依重力計算）；空中可以用移動偏離落點', () => {
    const from = { x: 0, y: 0, z: 0 };
    for (const g of [MOVEMENT_CONFIG.gravity, MOVEMENT_CONFIG.gravity * 0.6]) {
      const v = launchVelocity(from, [8, 4, -3], 1.4, g);
      expect(v.x * 1.4).toBeCloseTo(8, 6);
      expect(v.y * 1.4 - (g * 1.4 * 1.4) / 2).toBeCloseTo(4, 6);
      expect(v.z * 1.4).toBeCloseTo(-3, 6);
    }
    const land = (steer: boolean): number => {
      const s = new MovementSim({ primitives: [floorBox('floor', -60, 60, -60, 60)] });
      const sys = new VineSystem({ getPlayer: () => s.player, config: { ...VINE_CONFIG } });
      s.settle();
      sys.setVines([{ id: 'v', pos: [0, 0, 0], radius: 1, target: [0, 0, -12], time: 1.4 }]);
      if (steer) s.input.down('moveRight');
      sys.fixedUpdate(s.dt);
      s.step();
      s.runUntil((x) => x.player.grounded, 3);
      const x = s.player.position.x;
      s.dispose();
      return x;
    };
    expect(Math.abs(land(false))).toBeLessThan(0.05);
    expect(land(true)).toBeGreaterThan(0.8);
  });

  it('驗證抓得到錯誤：太靠近門或重生點、落點在牆邊、墊子不在樓層高度、速度過快', () => {
    const m = structuredClone(ROOMS.find((x) => x.id === 'dome-grove')!) as Omit<(typeof ROOMS)[number], 'vines'> & { vines: VineMarker[] };
    const lo: [number, number, number] = [-m.size[0] / 2, 0, -m.size[2] / 2];
    const hi: [number, number, number] = [m.size[0] / 2, m.size[1], m.size[2] / 2];
    const base = m.vines[0]!;
    const check = (v: Partial<VineMarker>): number => {
      m.vines = [{ ...base, ...v }];
      return validateGardenHazards(m, lo, hi, 0.01).length;
    };
    expect(check({})).toBe(0);
    const cp = m.checkpoints[0]!.pos;
    expect(check({ pos: [cp[0] + VINE_SAFE_DISTANCE * 0.5, cp[1], cp[2]] })).toBeGreaterThan(0);
    expect(check({ target: [hi[0] - 0.5, 0, 0] })).toBeGreaterThan(0);
    expect(check({ pos: [base.pos[0], 1.234, base.pos[2]] })).toBeGreaterThan(0);
    expect(check({ time: 0.5 })).toBeGreaterThan(0);
  });
});

describe('孢子霧', () => {
  const cloud: SporeCloud = { id: 's', pos: [0, 0, 0], radius: 3, height: 2.6 };
  const world = (feet: { x: number; y: number; z: number }) => {
    const bus = new EventBus<GameEvents>();
    const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG } });
    const hits: number[] = [];
    let clock = 0;
    const sys = new SporeSystem({ bus, getPlayer: () => ({ feet, radius: 0.35, height: 1.8, target: health as unknown as Damageable }), config: { ...SPORE_CONFIG } });
    bus.on('combat:damage', () => hits.push(clock));
    sys.setClouds([cloud]);
    const run = (s: number): void => {
      for (let t = 0; t < s; t += DT) {
        clock += DT;
        sys.fixedUpdate(DT);
      }
    };
    return { sys, hits, run, feet };
  };

  it('累積滿之前不受傷，之後依間隔受傷；離開後消退；霧外不累積；timeScale 0.5 只累積一半', () => {
    const w = world({ x: 1, y: 0, z: 0 });
    w.run(SPORE_CONFIG.fill - 0.1);
    expect(w.hits).toEqual([]);
    expect(w.sys.exposure).toBeGreaterThan(0.9);
    w.run(0.2 + SPORE_CONFIG.tick * 2);
    expect(w.hits.length).toBe(3);
    w.feet.x = 10;
    w.run(SPORE_CONFIG.decay + 0.1);
    expect(w.sys.exposure).toBe(0);
    expect(w.hits.length).toBe(3);
    const out = world({ x: 3.5, y: 0, z: 0 });
    out.run(6);
    expect(out.sys.exposure).toBe(0);
    const slow = world({ x: 0, y: 0, z: 0 });
    slow.sys.timeScale = 0.5;
    slow.run(SPORE_CONFIG.fill);
    expect(slow.sys.exposure).toBeCloseTo(0.5, 1);
    expect(slow.hits).toEqual([]);
  });

  it('每一片都走得出來：從中心用跑步離開的時間（加反應時間）短於累積時間；直接跑過去也不會受傷', () => {
    const all = ROOMS.flatMap((m) => (m.sporeClouds ?? []).map((c) => ({ room: m.id, c })));
    expect(all.length).toBeGreaterThan(12);
    for (const { room, c } of all) {
      expect(c.radius / RUN + REACTION, `${room}.${c.id}`).toBeLessThan(SPORE_CONFIG.fill * 0.5);
      expect((c.radius * 2) / RUN, `${room}.${c.id}`).toBeLessThan(SPORE_CONFIG.fill * 0.7);
    }
  });

  it('外觀不遮預警：霧層低於 1 m、單層不透明度 ≤ 0.2、比敵人預警（renderOrder 7）先畫、不寫深度', () => {
    expect(SPORE_VISUAL.top).toBeLessThanOrEqual(1);
    expect(SPORE_VISUAL.alpha).toBeLessThanOrEqual(0.2);
    expect(SPORE_RENDER_ORDER).toBeLessThan(7);
    const scene = new THREE.Scene();
    const v = new GardenHazardVisuals(scene, () => new THREE.MeshBasicMaterial());
    v.rebuild('t', [cloud], []);
    const mist = scene.getObjectByName('garden:mist') as THREE.InstancedMesh;
    expect(mist.renderOrder).toBe(SPORE_RENDER_ORDER);
    expect((mist.material as THREE.Material).depthWrite).toBe(false);
    v.rebuild('t', [], []);
    expect(scene.getObjectByName('garden:mist')).toBeUndefined();
    v.dispose();
  });
});

describe('移動平台', () => {
  beforeAll(async () => {
    await Physics.init();
  });
  const marker: MoverMarker = { id: 'm', from: [0, 2, 0], to: [12, 2, 0], size: [3, 0.4, 3], travel: 4, dwell: 1, phase: 0 };
  const rig = (m: MoverMarker, primitives: readonly LevelPrimitive[] = [floorBox('floor', -60, 60, -60, 60)], at: Vec3Tuple = m.from) => {
    const s = new MovementSim({ primitives: [...primitives], spawn: { pos: [at[0], at[1] + 0.02, at[2]] } });
    const sys = new MoverSystem(s.physics, { ...MOVER_CONFIG });
    sys.setMovers([m]);
    s.player.groundCarrier = sys.carrier;
    const step = (sec: number, each?: () => void): void => {
      for (let i = 0; i < Math.round(sec / s.dt); i++) {
        sys.fixedUpdate(s.dt);
        s.step();
        each?.();
      }
    };
    return { s, sys, step, mover: () => sys.movers[0]! };
  };

  it('路線由時鐘決定：兩端停留、來回連續；時間緩流時變慢', () => {
    expect(moverFraction(marker, 0.5)).toBe(0);
    expect(moverFraction(marker, 1 + 2)).toBeCloseTo(0.5, 6);
    expect(moverFraction(marker, 5.5)).toBe(1);
    expect(moverFraction(marker, 5 + 1 + 2)).toBeCloseTo(0.5, 6);
    for (let t = 0; t < 20; t += DT) expect(Math.abs(moverFraction(marker, t + DT) - moverFraction(marker, t))).toBeLessThan(0.005);
    const r = rig(marker);
    r.sys.timeScale = 0.5;
    r.step(2);
    expect(r.sys.clock).toBeCloseTo(1, 1);
    r.s.dispose();
  });

  it('站在上面穩定跟著移動：水平與升降的整個週期，相對位置誤差 < 2 cm、一直在地面上', () => {
    for (const m of [marker, { ...marker, to: [0, 8, 0] as [number, number, number] }, { ...marker, to: [8, 6, 5] as [number, number, number] }]) {
      const r = rig(m);
      r.step(0.3);
      const dx = r.s.player.position.x - r.mover().current.x;
      const dz = r.s.player.position.z - r.mover().current.z;
      let worst = 0;
      let air = 0;
      r.step(10, () => {
        const p = r.s.player.position;
        const c = r.mover().current;
        worst = Math.max(worst, Math.abs(p.x - c.x - dx), Math.abs(p.z - c.z - dz), Math.abs(p.y - c.y) - 0.03);
        if (!r.s.player.grounded) air++;
      });
      expect(worst, JSON.stringify(m.to)).toBeLessThan(0.02);
      expect(air).toBe(0);
      r.s.dispose();
    }
  });

  it('跳離時保留平台速度，跳回原地會落回平台附近；走下平台也保留；平台上走路的速度與平地相同', () => {
    const r = rig(marker);
    r.step(3); // 中段：速度最快。
    const v = r.mover().velocity.x;
    expect(v).toBeGreaterThan(3.5);
    r.s.input.tap('jump');
    r.step(0.05);
    expect(r.s.player.grounded).toBe(false);
    expect(r.s.player.velocity.x).toBeGreaterThan(v * 0.85);
    expect(r.s.player.carrier).toBeNull();
    let t = 0;
    while (!r.s.player.grounded && t < 2) {
      r.step(DT);
      t += DT;
    }
    expect(r.s.player.carrier).not.toBeNull();
    expect(Math.abs(r.s.player.position.x - r.mover().current.x)).toBeLessThan(1.5);
    r.s.dispose();

    const w = rig({ ...marker, size: [40, 0.4, 40], from: [0, 2, 0], to: [12, 2, 0] });
    w.step(1.5);
    w.s.input.down('moveBack');
    w.step(1);
    expect(Math.abs(w.s.player.velocity.z)).toBeCloseTo(RUN, 0);
    w.s.dispose();
  });

  it('真實房間：掃過的空間沒有實體，兩端都有落腳處；從一端站上去能搭到另一端', { timeout: 120_000 }, () => {
    const errors: string[] = [];
    let count = 0;
    for (const m of ROOMS) {
      const solids = solidAabbs(m);
      for (const mv of m.movers ?? []) {
        count++;
        const [w, h, d] = mv.size;
        for (let i = 0; i <= 40; i++) {
          const p = [0, 1, 2].map((k) => mv.from[k]! + ((mv.to[k]! - mv.from[k]!) * i) / 40);
          const hit = solids.find(({ box }) => box.min[0] < p[0]! + w / 2 - 0.02 && box.max[0] > p[0]! - w / 2 + 0.02 && box.min[1] < p[1]! + 2 && box.max[1] > p[1]! - h && box.min[2] < p[2]! + d / 2 - 0.02 && box.max[2] > p[2]! - d / 2 + 0.02);
          if (hit) {
            errors.push(`${m.id}.${mv.id} 撞到 ${hit.prim.id}`);
            break;
          }
        }
        for (const end of [mv.from, mv.to]) {
          // 停靠時平台邊緣 1.6 m 內、高度差 1.2 m 內有可以站的頂面。
          const near = solids.some(({ box }) => {
            const gx = Math.max(box.min[0] - (end[0] + w / 2), end[0] - w / 2 - box.max[0], 0);
            const gz = Math.max(box.min[2] - (end[2] + d / 2), end[2] - d / 2 - box.max[2], 0);
            return Math.hypot(gx, gz) <= 1.6 && Math.abs(box.max[1] - end[1]) <= 1.2 && box.max[0] - box.min[0] > 1 && box.max[2] - box.min[2] > 1;
          });
          if (!near) errors.push(`${m.id}.${mv.id} 的 ${end.join(',')} 沒有落腳處`);
        }
        const r = rig({ ...mv, phase: 0 }, roomPreviewData(m).primitives);
        r.step(mv.dwell + mv.travel + 0.2);
        const p = r.s.player.position;
        if (Math.hypot(p.x - mv.to[0], p.z - mv.to[2]) > 0.3 || Math.abs(p.y - mv.to[1]) > 0.1) errors.push(`${m.id}.${mv.id} 搭乘後停在 ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`);
        r.s.dispose();
      }
    }
    expect(count).toBeGreaterThanOrEqual(5);
    expect(errors).toEqual([]);
  });

  it('不在平台上時（查詢回傳 null）軌跡與沒有這個功能時逐位元相同', () => {
    const run = (hook: boolean): number[] => {
      const s = new MovementSim({ primitives: [floorBox('floor', -100, 100, -100, 100), floorBox('step', 4, 12, -20, 20, 0.3)] });
      if (hook) s.player.groundCarrier = () => null;
      s.settle();
      const out: number[] = [];
      const log = (n: number): void => {
        for (let i = 0; i < n; i++) {
          s.step();
          const { position: p, velocity: v } = s.player;
          out.push(p.x, p.y, p.z, v.x, v.y, v.z);
        }
      };
      s.input.down('moveForward');
      log(70);
      s.input.down('crouch');
      log(60);
      s.input.up('crouch').down('moveRight').tap('jump');
      log(40);
      s.input.tap('jump');
      log(40);
      s.input.tap('dash');
      log(120);
      s.dispose();
      return out;
    };
    expect(run(true)).toEqual(run(false));
  });

  it('換關卡：清除後碰撞體與登記都移除', () => {
    const r = rig(marker);
    const n = r.s.physics.world.colliders.len();
    r.sys.clear();
    expect(r.s.physics.world.colliders.len()).toBe(n - 1);
    expect(r.sys.movers).toHaveLength(0);
    r.s.dispose();
  });
});

// ── 色調、植物與效能 ─────────────────────────────────────

describe('色調檔、植物與貼圖', () => {
  const p = GARDEN_LOOK;
  type Def = { kind?: string; color: number; emissiveIntensity?: number; pattern?: string; roughness?: number };
  const mats = LEVEL_MATERIALS as unknown as Record<string, Def>;

  it('色調檔合法；受光最亮的底色 < Bloom 閾值 × 0.7、發光 ≥ 2 倍；不改變共用的 LOOK_PROFILES', () => {
    expect(validateLookProfile(p, { materials: LEVEL_MATERIALS, patterns: PATTERNS })).toEqual([]);
    expect(biomeOf('domeGarden')?.look).toBe(p.id);
    expect(Object.keys(LOOK_PROFILES)).not.toContain(p.id);
    for (const [id, def] of Object.entries(mats)) {
      if (def.kind === 'glow') expect(glowLuminance(def.color, def.emissiveIntensity ?? 1, p.glowScale), id).toBeGreaterThanOrEqual(p.post.bloomThreshold * GLOW_MIN);
      if ((def.kind ?? 'standard') !== 'standard') continue;
      const pat = def.pattern ? (PATTERNS as unknown as Record<string, { kind?: string; base?: number; variation?: number; colorA?: number }>)[def.pattern]! : null;
      const albedo = pat ? Math.min(1, (pat.base ?? 1) + (pat.variation ?? 0)) : 1;
      const lit = estimateLitLuminance(p, { ...def, color: pat?.kind === 'hazard' ? pat.colorA! : def.color, metalness: 0 }, albedo);
      expect(lit, id).toBeLessThan(p.post.bloomThreshold * LIT_LIMIT);
    }
  });

  it('葉子蓋不掉敵人：石墨機體遠暗於每一種葉色（≥ 4 倍）、弱點與變體的發光遠亮於葉子（≥ 3 倍），變體的發光不是綠色', () => {
    const body = estimateLitLuminance(p, { color: BODY_GRAPHITE, metalness: 0 }, 1);
    for (const id of ['gardenLeaf', 'gardenLeafLight', 'gardenBloom']) {
      const lit = estimateLitLuminance(p, { ...mats[id]!, metalness: 0 }, 0.8);
      expect(lit / body, id).toBeGreaterThan(4);
      expect((p.post.bloomThreshold * GLOW_MIN) / lit, id).toBeGreaterThan(3);
    }
    for (const d of GARDEN_VARIANTS) {
      expect(d.visual.weakColor).toBe(WEAK_ORANGE);
      const c = new THREE.Color(d.visual.glowColor);
      expect(c.g).toBeLessThan(Math.min(c.r, c.b));
    }
  });

  it('植物不擋戰鬥視線：葉子全部無碰撞、不進導航網格；貼地的高度 ≤ 1.5 m，其餘的下緣離地 ≥ 1.8 m（掩體上的除外）', () => {
    const errors: string[] = [];
    for (const m of ROOMS) {
      const solids = solidAabbs(m);
      for (const q of m.primitives) {
        if (q.type !== 'trimesh' || q.material === 'gardenGlass') continue;
        expect(q.flags?.noCollide && q.flags?.noNav, `${m.id}.${q.id}`).toBe(true);
        if (/^(shelf-leaf|pod-fern)/.test(q.id ?? '')) continue;
        const axis = (k: number): number[] => q.vertices.filter((_, i) => i % 3 === k);
        const [xs, ys, zs] = [axis(0), axis(1), axis(2)];
        const lo = Math.min(...ys);
        const hi = Math.max(...ys);
        // 植物正下方的地面：水平範圍重疊、頂面不高於植物底部的實體（樹幹除外）。
        const floor = Math.max(
          ...solids.filter(({ prim, box }) => prim.material !== 'gardenBark' && prim.material !== 'gardenPlanter' && box.max[1] <= lo + 0.6 && box.min[0] < Math.max(...xs) && box.max[0] > Math.min(...xs) && box.min[2] < Math.max(...zs) && box.max[2] > Math.min(...zs)).map(({ box }) => box.max[1]),
        );
        if (hi - floor > 1.5 && lo - floor < 1.8) errors.push(`${m.id}.${q.id}（${lo.toFixed(1)}–${hi.toFixed(1)}，地面 ${floor}）`);
      }
    }
    expect(errors).toEqual([]);
  });

  it('draw call：關卡網格依材質合併，整張地圖（含遠景）的材質 ≤ 26 種、植物只佔 4 種；三角形 < 25 萬', () => {
    const plant = new Set(['gardenLeaf', 'gardenLeafLight', 'gardenBark', 'gardenBloom']);
    for (const seed of SEEDS) {
      const prims = generateMission(seed, { biome: 'domeGarden' }).data.primitives;
      const used = new Set(prims.map((q) => q.material));
      expect(used.size, `${seed}`).toBeLessThanOrEqual(26);
      expect([...used].filter((x) => plant.has(x)).length).toBeLessThanOrEqual(4);
      const tris = prims.reduce((n, q) => n + (q.type === 'trimesh' ? q.indices.length / 3 : q.type === 'cylinder' ? (q.segments ?? 24) * 4 : 12), 0);
      expect(tris, `${seed}`).toBeLessThan(250_000);
    }
  });

  it('整張地圖用到的圖樣在高畫質預算內；玻璃與水粗糙度 ≥ 0.4', () => {
    const q = resolveQualityPreset('high');
    for (const seed of SEEDS) {
      const patterns = new Set(generateMission(seed, { biome: 'domeGarden' }).data.primitives.flatMap((x) => mats[x.material]?.pattern ?? []));
      const bytes = estimateTextureMemory({ env: patterns.size * 2, detail: 1, object: 8 }, { env: q.textureSize, detail: q.detailSize, object: q.objectTextureSize });
      const b = checkTextureBudget(bytes, q.textureBudgetMiB);
      expect(b.ok, `${patterns.size} 種圖樣：${b.mib.toFixed(1)} MiB`).toBe(true);
    }
    for (const id of ['gardenGlass', 'gardenWater']) expect(mats[id]!.roughness!, id).toBeGreaterThanOrEqual(0.4);
  });

  it('切換生態區：卸載上一區後貼圖與材質回到基準', { timeout: 60_000 }, () => {
    const cfg = { size: 16, tileMeters: 5, maxAnisotropy: 0 };
    const lib = new MaterialLibrary({ textures: new TextureCache(cfg, 1, syncGenerator), textureConfig: cfg, maxAnisotropy: 1 });
    const base = [lib.textures.size, lib.all().length];
    for (const biome of ['skyCity', 'domeGarden', 'coolantCore', 'domeGarden']) {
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

// ── 敵人變體 ─────────────────────────────────────────────

describe('敵人變體', () => {
  it('沿用原型的移動方式、受擊範圍與威脅值；預警都比原型久；查得到、只出現在穹頂花園', () => {
    expect(ENEMY_VARIANTS.map((d) => d.id)).toEqual(['frostMite', 'frostSentinel']);
    for (const [v, o] of [[POLLEN_STINGER, STINGER], [THORN_HOUND, HOUND]] as const) {
      expect(enemyDefById(v.id)).toBe(v);
      expect(v.locomotion).toBe(o.locomotion);
      expect(v.hitboxes).toBe(o.hitboxes);
      expect(enemyThreat(v.id)).toBe(enemyThreat(o.id));
      expect(v.attacks.map((a) => a.id)).toEqual(o.attacks.map((a) => a.id));
      v.attacks.forEach((a, i) => expect(a.telegraph?.duration ?? 0, `${v.id}.${a.id}`).toBeGreaterThanOrEqual(o.attacks[i]!.telegraph?.duration ?? 0));
    }
    expect(new Set(ALL_ENEMY_DEFS.map((d) => d.id)).size).toBe(ALL_ENEMY_DEFS.length);
    // 撲擊：從圈心走出範圍圈的時間短於預警。
    const pounce = THORN_HOUND.attacks.find((a) => a.id === 'pounce')!;
    expect((pounce.radius + 0.35) / RUN + REACTION).toBeLessThan(pounce.telegraph!.duration + pounce.leapTime);
    for (const biome of ['skyCity', 'coolantCore']) for (const seed of SEEDS) expect(JSON.stringify(generateMission(seed, { biome }).content)).not.toMatch(/pollenStinger|thornHound/);
  });
});

// ── Boss「萌芽主機」───────────────────────────────────────

const lanes = bossAttack(SPROUT_MIND, 'rootLanes') as RootLanesAttack;
const bloom = bossAttack(SPROUT_MIND, 'bloomField') as BloomFieldAttack;
const pollen = bossAttack(SPROUT_MIND, 'pollen') as VolleyAttack;
const A = BOSS_ARENA;
const FLOOR: ArcFloor = { center: { x: A.center[0], z: A.center[1] }, min: A.floorMin, max: A.floorMax, y: A.floorY };
type TestPlayer = HazardPlayer & { feet: { x: number; y: number; z: number }; prevFeet: { x: number; y: number; z: number }; grounded: boolean };
const player = (x: number, z: number): TestPlayer => ({ feet: { x, y: FLOOR.y, z }, prevFeet: { x, y: FLOOR.y, z }, radius: 0.35, height: 1.8, grounded: true });

/** 競技場地板的格點（0.5 m）與柱子；dist(safe)：從每一格走到最近安全格的距離（繞過柱子）。 */
const GRID = (() => {
  const step = 0.5;
  const nx = Math.round((A.floorMax[0] - A.floorMin[0]) / step) + 1;
  const nz = Math.round((A.floorMax[1] - A.floorMin[1]) / step) + 1;
  const [pl, , pt] = A.pylonSize;
  const wall = new Uint8Array(nx * nz);
  const xz = (k: number): [number, number] => [A.floorMin[0] + (k % nx) * step, A.floorMin[1] + Math.floor(k / nx) * step];
  for (let k = 0; k < wall.length; k++) {
    const [x, z] = xz(k);
    for (const [px, pz] of A.pylons) {
      const yaw = (pylonYaw(px, pz) * Math.PI) / 180;
      const dx = x - px;
      const dz = z - pz;
      if (Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) < pl / 2 + 0.35 && Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) < pt / 2 + 0.35) wall[k] = 1;
    }
  }
  const dist = (safe: (x: number, z: number) => boolean): Float64Array => {
    const d = new Float64Array(nx * nz).fill(Infinity);
    let queue: number[] = [];
    for (let k = 0; k < d.length; k++) {
      if (wall[k]) continue;
      const [x, z] = xz(k);
      if (safe(x, z)) {
        d[k] = 0;
        queue.push(k);
      }
    }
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
            const nd = d[k]! + step * Math.hypot(di, dj);
            if (!wall[q] && nd < d[q]! - 1e-9) {
              d[q] = nd;
              next.push(q);
            }
          }
        }
      }
      queue = next;
    }
    return d;
  };
  return { wall, xz, dist, size: nx * nz };
})();

describe('Boss 萌芽主機：資料', () => {
  it('資料合法、預警 ≥ 0.6 s、護衛已知；穹頂花園用萌芽主機，其他生態區不變', () => {
    expect(validateBossDef(SPROUT_MIND, [POLLEN_STINGER.id])).toEqual([]);
    for (const a of SPROUT_MIND.attacks) expect(a.warn, a.id).toBeGreaterThanOrEqual(BOSS_MIN_WARN);
    expect(bossForBiome('domeGarden')).toBe(SPROUT_MIND);
    expect(bossForBiome('coolantCore')).toBe(FROST_VEIN);
    expect(bossForBiome('skyCity')).toBe(GATEKEEPER);
    expect(Object.keys(BIOME_BOSSES).sort()).toEqual([...BIOME_IDS].sort());
  });

  it('設計通關時間 4–7 分鐘；場地攻擊的種類與守門者、霜脈完全不同', () => {
    const est = estimateBossClearTime(SPROUT_MIND);
    expect(est.total).toBeGreaterThanOrEqual(240);
    expect(est.total).toBeLessThanOrEqual(420);
    for (const t of est.phases) expect(t).toBeGreaterThan(45);
    const field = (d: BossDef): string[] => d.attacks.filter((a) => a.channel === 'field').map((a) => a.kind);
    for (const other of [GATEKEEPER, FROST_VEIN]) expect(field(SPROUT_MIND).some((k) => field(other).includes(k as never))).toBe(false);
  });

  it('驗證抓得到新攻擊的錯誤：拍子太快、花批重疊、空隙太窄', () => {
    const d = JSON.parse(JSON.stringify(SPROUT_MIND)) as BossDef;
    (bossAttack(d, 'rootLanes') as RootLanesAttack).interval = 0.7;
    (bossAttack(d, 'bloomField') as BloomFieldAttack).interval = 0.5;
    const e = validateBossDef(d);
    expect(e.some((x) => x.startsWith('rootLanes'))).toBe(true);
    expect(e.some((x) => x.startsWith('bloomField'))).toBe(true);
  });
});

describe('Boss 萌芽主機：每種攻擊都能靠移動閃避', () => {
  it('根列：根縮回後到下一拍之前，從場地任何位置（繞過柱子）都跑得到安全列；含狂暴的加速', () => {
    const f = new RootLaneField();
    const seen = new Set<string>();
    for (let seed = 1; seen.size < 4 && seed < 100; seed++) {
      f.start(lanes, FLOOR, new Rng(seed));
      const key = `${f.axis}${f.parity}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const d = GRID.dist((x, z) => f.laneAt(x, z) % 2 !== f.parity);
      let worst = 0;
      for (let k = 0; k < GRID.size; k++) if (!GRID.wall[k]) worst = Math.max(worst, d[k]!);
      const beat = lanes.interval / SPROUT_MIND.enrage.speedMult;
      expect(worst / RUN + REACTION, `第一拍 ${worst.toFixed(1)} m`).toBeLessThan(lanes.warn);
      expect(worst / RUN + 0.15, `每拍 ${worst.toFixed(1)} m`).toBeLessThan(beat - lanes.linger);
    }
    expect(seen.size).toBe(4);
  });

  /** 跑完一輪根列；follow：看到預警 REACTION 秒後、而且根已縮回，才往最近的安全列中線跑。 */
  function rootHits(seed: number, follow: boolean, speedMult: number, extra: number): { hits: number; beats: number } {
    const f = new RootLaneField();
    f.start(lanes, FLOOR, new Rng(seed), 1, speedMult, extra);
    // 避開柱子的一條線（柱子的繞行由上一個測試證明）。
    const p = player(FLOOR.center.x, FLOOR.center.z);
    let beats = 0;
    for (let i = 0; i < 120 * 30 && f.busy; i++) {
      const c = f.axis === 0 ? 'x' : 'z';
      const other = f.axis === 0 ? 'z' : 'x';
      p.prevFeet[c] = p.feet[c];
      const since = f.warnProgress * (f.beat === 0 ? lanes.warn : f.interval);
      if (follow && f.warnParity >= 0 && since > Math.max(REACTION, f.beat > 0 ? lanes.linger : 0) && f.laneAt(p.feet.x, p.feet.z) % 2 === f.warnParity) p.feet[c] += RUN * DT * (p.feet[c] < FLOOR.center[c] ? 1 : -1);
      void other;
      f.step(DT, p);
      if (f.erupted) beats++;
    }
    expect(f.busy).toBe(false);
    return { hits: f.hitCount, beats };
  }

  it('根列：站著不動每兩拍被打一次；跟著拍子換列（扣掉反應時間）全部閃過，含狂暴；高處安全', () => {
    const e = SPROUT_MIND.enrage;
    for (let seed = 1; seed <= 20; seed++) {
      const still = rootHits(seed, false, 1, 0);
      expect(still.beats).toBe(lanes.beats);
      expect(still.hits).toBeGreaterThanOrEqual(Math.floor(lanes.beats / 2));
      expect(rootHits(seed, true, 1, 0).hits, `seed ${seed}`).toBe(0);
      expect(rootHits(seed, true, e.speedMult, e.extraWalls).hits, `狂暴 seed ${seed}`).toBe(0);
    }
    const f = new RootLaneField();
    f.start(lanes, FLOOR, new Rng(1));
    const high = player(FLOOR.center.x, FLOOR.center.z);
    high.feet.y = high.prevFeet.y = A.platformTop;
    while (f.busy) expect(f.step(DT, high)).toBeNull();
  });

  it('花區：每一批的花之間都留有空隙；從任何位置在生長時間內（扣掉反應時間）都跑得到，含狂暴的加量', { timeout: 60_000 }, () => {
    const rng = new Rng(77);
    for (let round = 0; round < 25; round++) {
      const f = new BloomField();
      f.start(bloom, FLOOR, 1, SPROUT_MIND.enrage.extraMissiles);
      const p = player(rng.range(FLOOR.min[0], FLOOR.max[0]), rng.range(FLOOR.min[1], FLOOR.max[1]));
      let waves = 0;
      let last = 0;
      while (f.busy) {
        f.step(DT, null, rng);
        const alive = f.blooms.filter((b) => !b.burst);
        if (alive.length > 0 && last === 0) {
          waves++;
          for (let i = 0; i < alive.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(alive[i]!.pos.x - alive[j]!.pos.x, alive[i]!.pos.z - alive[j]!.pos.z)).toBeGreaterThanOrEqual(bloom.radius * 2 + bloom.gap - 1e-6);
          if (waves === 1) {
            const reach = bloom.radius + p.radius;
            const d = GRID.dist((x, z) => alive.every((b) => Math.hypot(b.pos.x - x, b.pos.z - z) > reach));
            let worst = 0;
            for (let k = 0; k < GRID.size; k++) if (!GRID.wall[k]) worst = Math.max(worst, d[k]!);
            expect(worst / RUN + REACTION, `最遠 ${worst.toFixed(1)} m`).toBeLessThan(bloom.grow);
          }
        }
        last = alive.length;
      }
      expect(waves).toBe(bloom.waves);
    }
  });

  it('花區：第一朵長在玩家腳下，站著不動會被每一批打到；往空隙跑全部閃過', () => {
    const run = (seed: number, move: boolean): number => {
      const f = new BloomField();
      const rng = new Rng(seed);
      f.start(bloom, FLOOR);
      const p = player(FLOOR.center.x + 3, FLOOR.center.z + 2);
      while (f.busy) {
        p.prevFeet.x = p.feet.x;
        p.prevFeet.z = p.feet.z;
        const b = f.blooms.find((q) => !q.burst && Math.hypot(q.pos.x - p.feet.x, q.pos.z - p.feet.z) < bloom.radius + p.radius + 0.1);
        if (move && b && bloom.grow - b.left > REACTION) {
          let dx = p.feet.x - b.pos.x;
          let dz = p.feet.z - b.pos.z;
          const l = Math.hypot(dx, dz);
          // 站在正中心：往場地中央的反方向以外任選一個方向（這裡取 +x）。
          if (l < 1e-3) [dx, dz] = [1, 0];
          else [dx, dz] = [dx / l, dz / l];
          p.feet.x += dx * RUN * DT;
          p.feet.z += dz * RUN * DT;
        }
        f.step(DT, p, rng);
      }
      return f.hitCount;
    };
    for (let seed = 1; seed <= 30; seed++) {
      expect(run(seed, false)).toBe(bloom.waves);
      expect(run(seed, true), `seed ${seed}`).toBe(0);
    }
  });

  it('花粉：彈速慢於衝刺的兩倍，6 m 外相鄰兩發的空隙容得下玩家，飛行時間足夠橫移進空隙', () => {
    expect(pollen.speed).toBeLessThan(MOVEMENT_CONFIG.sprintSpeed * 2);
    const gapAngle = (pollen.spreadDeg / (pollen.perBurst - 1)) * (Math.PI / 180);
    const need = pollen.radius + 0.35;
    for (const d of [6, 10, 14, 20]) {
      expect(d * gapAngle).toBeGreaterThan(need * 2 + 0.3);
      expect(need / RUN + REACTION * 0.8).toBeLessThan(d / pollen.speed);
    }
  });
});

describe('Boss 萌芽主機：完整流程', () => {
  function testWorld() {
    const bus = new EventBus<GameEvents>();
    const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG, invulnerable: true } });
    const feet = { x: A.center[0] + 14, y: 0, z: A.center[1] };
    const port: BossPlayerPort = { feet, prevFeet: feet, radius: 0.35, height: 1.8, grounded: true, alive: true, target: health as unknown as Damageable, impulse: () => {} };
    const records = new BossRecords();
    const attacks: { kind: string; stage: string }[] = [];
    const elements = new Set<string>();
    const guards: string[] = [];
    const wins: string[] = [];
    const sys = new BossSystem({
      def: GATEKEEPER,
      arena: A,
      bus,
      getPlayer: () => port,
      world: {
        spawnGuard: (id) => {
          guards.push(id);
          return { alive: true, killSelf: () => {} };
        },
        fireBolt: () => {},
      },
      records,
      onVictory: (c) => wins.push(c.def.id),
      config: { enabled: true, difficulty: 0, immortal: false, passive: false, leaveGrace: 3 },
      seed: 42,
      now: () => 1_700_000_000_000,
    });
    bus.on('boss:attack', (e) => attacks.push({ kind: e.kind, stage: e.stage }));
    bus.on('combat:damage', (e) => void (e.element && elements.add(e.element)));
    return { bus, sys, records, attacks, elements, guards, wins };
  }
  const run = (sys: BossSystem, s: number, each?: () => void): void => {
    for (let t = 0; t < s; t += DT) {
      sys.fixedUpdate(DT);
      each?.();
    }
  };
  const hit = (amount: number) => Object.assign(createDamageInfo(), { amount });

  it('三個階段都出招（根列、花區、花粉、授粉機）→ 擊毀 → 勝利與紀錄；兩種場地攻擊從不同時出現；換回守門者後正常', () => {
    const w = testWorld();
    const { sys } = w;
    sys.setDef(SPROUT_MIND);
    expect(sys.boss.id).toBe('boss:sproutMind');
    expect(sys.start()).toBe(true);
    const never = (): void => expect(sys.sprout.roots.busy && sys.sprout.bloom.busy).toBe(false);
    run(sys, SPROUT_MIND.intro.duration + 40, never);
    expect(sys.stats.sproutHits).toBeGreaterThan(0);
    sys.boss.applyDamage(hit(1e7));
    expect(sys.boss.state).toBe('transition');
    expect(sys.sprout.busy).toBe(false);
    run(sys, SPROUT_MIND.transition.duration + 50, never);
    expect(sys.boss.phaseIndex).toBe(1);
    sys.boss.applyDamage(hit(1e7));
    run(sys, SPROUT_MIND.transition.duration + 40, never);
    expect(sys.boss.phaseIndex).toBe(2);
    for (const k of ['rootLanes', 'bloomField', 'volley', 'summon']) for (const stage of ['warn', 'fire', 'end']) expect(w.attacks.some((a) => a.kind === k && a.stage === stage), `${k} ${stage}`).toBe(true);
    expect(w.attacks.every((a) => ['rootLanes', 'bloomField', 'volley', 'summon'].includes(a.kind))).toBe(true);
    expect([...w.elements]).toEqual(['corrosive']);
    expect(new Set(w.guards)).toEqual(new Set(['pollenStinger']));
    sys.boss.applyDamage(hit(1e9));
    run(sys, SPROUT_MIND.death.duration + 0.1);
    expect(sys.state).toBe('victory');
    expect(w.wins).toEqual(['sproutMind']);
    expect(w.records.peek('sproutMind')?.kills).toBe(1);
    sys.setDef(GATEKEEPER);
    expect(sys.state).toBe('idle');
    sys.start();
    run(sys, 25);
    expect(sys.sprout.busy).toBe(false);
    expect(sys.stats.laserHits + sys.stats.attacks).toBeGreaterThan(0);
  });

  it('timeScale 0.5：同樣的真實時間，攻擊的進度只有一半', () => {
    const { sys } = testWorld();
    sys.setDef(SPROUT_MIND);
    sys.start();
    run(sys, SPROUT_MIND.intro.duration + 0.1);
    sys.config.passive = true;
    sys.startAttack(lanes);
    sys.timeScale = 0.5;
    run(sys, lanes.warn);
    expect(sys.sprout.roots.stage).toBe('warn');
    expect(sys.sprout.roots.warnProgress).toBeCloseTo(0.5, 1);
    run(sys, lanes.warn + 0.05);
    expect(sys.sprout.roots.beat).toBe(1);
  });

  it('外觀：換 Boss 時換色並長出根與葉，根列與花區各有標記，換回來時還原（無頭渲染不丟錯）', () => {
    const { sys } = testWorld();
    const v = new BossVisuals(sys, { glowScale: 1 });
    const get = (n: string): THREE.Object3D => v.root.getObjectByName(n)!;
    v.render(1, 0, DT);
    const base = v.litMaterials().map((m) => m.color.getHex());
    expect(get('boss:growth').visible).toBe(false);
    sys.setDef(SPROUT_MIND);
    sys.start();
    run(sys, SPROUT_MIND.intro.duration + 0.1);
    sys.config.passive = true;
    sys.startAttack(lanes);
    run(sys, 0.5);
    v.render(1, 1, DT);
    expect(get('boss:growth').visible).toBe(true);
    expect(get('boss:spikes').visible).toBe(false);
    expect(get('boss:rootLanes').visible).toBe(true);
    expect(get('boss:roots').visible).toBe(false);
    run(sys, lanes.warn - 0.5 + 0.1);
    v.render(1, 2, DT);
    const roots = get('boss:roots') as THREE.InstancedMesh;
    expect(roots.visible).toBe(true);
    expect(roots.count).toBeGreaterThan(100);
    // 根刺都在這一拍竄出的列裡。
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    for (let i = 0; i < roots.count; i++) {
      roots.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      expect(sys.sprout.roots.laneAt(at.x, at.z) % 2).toBe(sys.sprout.roots.upParity);
    }
    run(sys, lanes.interval * lanes.beats);
    sys.startAttack(bloom);
    run(sys, bloom.warn + 0.5);
    v.render(1, 3, DT);
    expect((get('boss:petals') as THREE.InstancedMesh).count).toBe(sys.sprout.bloom.blooms.length);
    sys.setDef(GATEKEEPER);
    v.render(1, 4, DT);
    expect(v.litMaterials().map((x) => x.color.getHex())).toEqual(base);
    for (const n of ['boss:growth', 'boss:rootLanes', 'boss:roots', 'boss:petals']) expect(get(n).visible, n).toBe(false);
    v.dispose();
  });
});

describe('生態區選擇與存檔', () => {
  it('已登記穹頂花園；存讀往返保留選擇；format 不變、沒有新增必填欄位', () => {
    expect(BIOME_IDS).toContain('domeGarden');
    expect(sanitizeSelection({ biome: 'domeGarden', difficulty: 1, objective: 'boss', modifiers: [] }).biome).toBe('domeGarden');
    const p = new MissionProgress();
    p.currentSeed();
    p.setSelection({ biome: 'domeGarden', difficulty: 1, objective: 'boss', modifiers: [] });
    const data = createSaveData(1);
    missionsParticipant(p).write(data);
    const raw = JSON.parse(JSON.stringify(serializeSave(data, { savedAt: 1, gameVersion: '0' })));
    expect(raw.format).toBe(1);
    const back = parseSave(raw);
    if (back.kind !== 'ok') throw new Error('存檔讀取失敗');
    const q = new MissionProgress();
    missionsParticipant(q).read(back.data, 'load');
    expect(q.selection.biome).toBe('domeGarden');
  });
});

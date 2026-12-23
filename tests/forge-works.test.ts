// M5-04b 熔爐工區：模組驗證與導航網格（含「不碰熔融也走得通」）、多個種子的地圖生成、熔融／輸送帶／液壓機的規則與閃避證明、色調檔亮度與貼圖預算、
// 敵人變體、Boss「鑄核巨像」的閃避證明與流程、生態區選擇，以及晴空市區與冷卻核心的結果不變（以本計畫動工前的提交 8149e85 產生的雜湊比對）。
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { BULWARK } from '@/ai/enemies/bulwark';
import { HOUND } from '@/ai/enemies/hound';
import { enemyDefById } from '@/ai/enemies/roster';
import { FORGE_VARIANTS } from '@/ai/enemies/slag';
import { STINGER } from '@/ai/enemies/stinger';
import { NavWorld } from '@/ai/nav/NavMesh';
import { WEAK_ORANGE } from '@/ai/enemies/common';
import { bossAttack, BOSS_MIN_WARN, validateBossDef, type BossDef, type HammerfallAttack, type HeatBurstAttack, type PourLanesAttack, type VolleyAttack } from '@/boss/BossDef';
import { BossSystem, type BossPlayerPort } from '@/boss/BossSystem';
import { BossVisuals } from '@/boss/BossVisuals';
import { estimateBossClearTime } from '@/boss/balance';
import { bossForBiome } from '@/boss/bosses';
import { CAST_COLOSSUS } from '@/boss/castColossus';
import { BurstField, HammerField, PourField } from '@/boss/castHazards';
import { FROST_VEIN } from '@/boss/frostVein';
import { GATEKEEPER } from '@/boss/gatekeeper';
import type { HazardPlayer } from '@/boss/hazards';
import { BossRecords } from '@/boss/records';
import { createDamageInfo, type Damageable } from '@/combat/Damage';
import { PLAYER_HEALTH_CONFIG, PlayerHealth } from '@/combat/PlayerHealth';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { resolveQualityPreset } from '@/core/quality';
import { ENEMY_THREAT, validateEncounter } from '@/encounters/EncounterDef';
import { BELT_CONFIG, ForgeHazards, MOLTEN_CONFIG, PRESS_CONFIG, PRESS_MIN_WARN, pressState } from '@/hazards/ForgeHazards';
import { FORGE_SAFE_DISTANCE, MAX_BELT_SPEED, MAX_PRESS_SIZE, MIN_PRESS_TRAVEL, validateForgeHazards, type BeltZone, type MoltenZone, type PressMarker } from '@/hazards/forgeMarkers';
import { OBJECTIVE_KINDS } from '@/missions/flow/config';
import { planMission } from '@/missions/flow/plan';
import { MissionProgress, missionsParticipant, sanitizeSelection } from '@/missions/flow/progress';
import { biomeLibrary, fillContent, generateMission, layoutMission, MISSION_GEN_CONFIG, reachability, validateLayout, type RoomLibrary } from '@/missions/generator';
import { Physics } from '@/physics/Physics';
import { MOVEMENT_CONFIG } from '@/player/MovementConfig';
import { createSaveData, parseSave, serializeSave } from '@/save';
import { validateLevelData } from '@/world/LevelData';
import { buildLevel } from '@/world/LevelBuilder';
import { BOSS_ARENA, pylonYaw } from '@/world/levels/BossArena';
import { estimateLitLuminance, GLOW_MIN, glowLuminance, LIT_LIMIT, LOOK_PROFILES, validateLookProfile } from '@/world/LookProfile';
import { FORGE_LOOK } from '@/world/looks/forgeLook';
import { LEVEL_MATERIAL_TABLE, LEVEL_MATERIALS, PATTERNS } from '@/world/MaterialDefs';
import { MaterialLibrary } from '@/world/Materials';
import { BIOME_IDS, biomeOf } from '@/world/rooms/biomes';
import { buildCoolantRooms } from '@/world/rooms/coolantCore';
import { buildForgeRooms, FORGE_PARAMS, FORGE_ROOM_IDS } from '@/world/rooms/forgeWorks';
import { dirVector, roomPreviewData, validateRoomModule } from '@/world/rooms/RoomFormat';
import { roomLevelData } from '@/world/rooms/RoomLevel';
import { buildSkyCityRooms } from '@/world/rooms/skyCity';
import { checkTextureBudget, estimateTextureMemory, syncGenerator, TextureCache } from '@/world/Textures';
import { floorBox, MovementSim } from './helpers/movementSim';

const ROOMS = buildForgeRooms();
const SEEDS = [1, 2, 7, 42, 0x1a2b3c4d, 0xdeadbeef];
const DT = 1 / 120;
/** 玩家看到預警到開始移動的反應時間（s；閃避證明都先扣掉）。 */
const REACTION = 0.35;
const RUN = MOVEMENT_CONFIG.runSpeed;

describe('熔爐工區模組', () => {
  it('14 個模組，各類型數量與晴空市區相同；id 與設定表一致；全部通過格式驗證', () => {
    expect(ROOMS.map((m) => m.id)).toEqual(FORGE_ROOM_IDS);
    expect(ROOMS).toHaveLength(14);
    const kinds = (rooms: readonly { kind: string }[]): Record<string, number> => {
      const o: Record<string, number> = {};
      for (const m of rooms) o[m.kind] = (o[m.kind] ?? 0) + 1;
      return o;
    };
    expect(kinds(ROOMS)).toEqual(kinds(buildSkyCityRooms()));
    const errors: string[] = [];
    for (const m of ROOMS) {
      expect(m.biome).toBe('forgeWorks');
      expect(m.size).toEqual(FORGE_PARAMS[m.id as keyof typeof FORGE_PARAMS].size);
      errors.push(...validateRoomModule(m, { materials: LEVEL_MATERIAL_TABLE }).map((e) => `${m.id}: ${e}`));
      errors.push(...validateLevelData(roomLevelData(m, { seals: true, backdrop: true }), Object.keys(LEVEL_MATERIALS)).map((e) => `${m.id} 預覽: ${e}`));
    }
    expect(errors).toEqual([]);
  });

  it('三種機關都出現在多個模組；寶物房與前廳沒有液壓機', () => {
    expect(ROOMS.filter((m) => (m.moltenZones ?? []).length > 0).length).toBeGreaterThanOrEqual(5);
    expect(ROOMS.filter((m) => (m.belts ?? []).length > 0).length).toBeGreaterThanOrEqual(3);
    expect(ROOMS.filter((m) => (m.presses ?? []).length > 0).length).toBeGreaterThanOrEqual(3);
    for (const m of ROOMS) if (m.kind === 'loot' || m.kind === 'antechamber') expect(m.presses ?? [], m.id).toEqual([]);
  });
});

describe('熔爐工區導航網格', () => {
  beforeAll(async () => {
    await NavWorld.init();
  });

  it('生成點在網格上；任一連接點走得到其他連接點——把熔融地面整塊封住後仍然成立（主要路線一定避得開熔融）', { timeout: 120_000 }, () => {
    const nav = new NavWorld();
    const errors: string[] = [];
    const path = Array.from({ length: 64 }, () => ({ x: 0, y: 0, z: 0 }));
    const out = { x: 0, y: 0, z: 0 };
    for (const m of ROOMS) {
      for (const sealed of [false, true]) {
        const zones = m.moltenZones ?? [];
        if (sealed && zones.length === 0) continue;
        const d = roomPreviewData(m);
        const walls = sealed ? zones.map((z, i) => ({ id: `seal-${i}`, type: 'box' as const, material: 'wall', pos: [z.pos[0], z.pos[1] + 1.5, z.pos[2]] as [number, number, number], size: [z.size[0], 3, z.size[2]] as [number, number, number] })) : [];
        const tag = `${m.id}${sealed ? '（封住熔融）' : ''}`;
        const r = nav.build({ ...d, primitives: [...d.primitives, ...walls] });
        if (!r.ok) {
          errors.push(`${tag}：${r.error ?? ''}`);
          continue;
        }
        for (const s of m.enemySpawns) {
          const p = { x: s.pos[0], y: s.pos[1], z: s.pos[2] };
          if (!nav.closestPoint(p, out) || Math.hypot(out.x - p.x, out.z - p.z) >= 1.2 || Math.abs(out.y - p.y) >= 0.7) errors.push(`${tag} 生成點 ${s.group} (${s.pos.join(',')})`);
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
            if (n <= 0 || Math.hypot(last.x - b.p.x, last.z - b.p.z) >= 1.5 || Math.abs(last.y - b.p.y) >= 0.8) errors.push(`${tag}：${a.id} → ${b.id}（n=${n}，停在 ${last.x.toFixed(1)},${last.y.toFixed(1)},${last.z.toFixed(1)}）`);
          }
        }
      }
    }
    nav.dispose();
    expect(errors).toEqual([]);
  });
});

describe('熔爐工區地圖生成', () => {
  let lib: RoomLibrary;
  beforeAll(() => {
    lib = biomeLibrary('forgeWorks');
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
        if (fillContent(L, lib, MISSION_GEN_CONFIG).hidden.length === 0) errs.push('沒有隱藏區');
        if (errs.length > 0) failures.push(`${seed}: ${errs.slice(0, 3).join('；')}`);
      } catch (err) {
        failures.push(`${seed}: ${String(err)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('完整生成：LevelData 合法、帶有三種機關且 id 不重複、只用自己的模組與變體；相同種子結果相同；支援全部目標類型', { timeout: 60_000 }, () => {
    const known = Object.keys(LEVEL_MATERIALS);
    const n = { molten: 0, belts: 0, presses: 0, variants: 0 };
    for (const seed of [...SEEDS, 11, 12, 13, 14]) {
      const m = generateMission(seed, { biome: 'forgeWorks' });
      expect(m.data.biome).toBe('forgeWorks');
      expect(validateLevelData(m.data, known), m.seedText).toEqual([]);
      expect(m.layout.rooms.every((r) => r.moduleId.startsWith('forge-'))).toBe(true);
      const d = m.data;
      n.molten += d.moltenZones?.length ?? 0;
      n.belts += d.belts?.length ?? 0;
      n.presses += d.presses?.length ?? 0;
      const ids = [...(d.moltenZones ?? []), ...(d.belts ?? []), ...(d.presses ?? [])].map((z) => z.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const b of d.belts ?? []) expect(Math.hypot(...b.dir)).toBeCloseTo(1, 6);
      for (const e of m.content.encounters) {
        expect(validateEncounter(e.def), e.def.id).toEqual([]);
        if (JSON.stringify(e.def).includes('slag')) n.variants++;
      }
      expect(JSON.stringify(m.content)).not.toContain('frost');
      for (const k of OBJECTIVE_KINDS) expect(() => planMission(m, k), `${m.seedText} ${k}`).not.toThrow();
    }
    expect(n.molten).toBeGreaterThan(10);
    expect(n.belts).toBeGreaterThan(5);
    expect(n.presses).toBeGreaterThan(5);
    expect(n.variants).toBeGreaterThan(5);
    const a = generateMission(42, { biome: 'forgeWorks' });
    const b = generateMission(42, { biome: 'forgeWorks' });
    expect(JSON.stringify([a.layout, a.content, a.data, a.arena])).toBe(JSON.stringify([b.layout, b.content, b.data, b.arena]));
  });
});

/** 提交 8149e85（本計畫動工前）的 [layout, content, data, arena] 雜湊。 */
const GOLDEN: Record<'skyCity' | 'coolantCore', Record<number, string[]>> = {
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

describe('既有生態區不變', () => {
  it('晴空市區與冷卻核心的版面、遭遇與寶箱、LevelData、競技場與模組的雜湊和 8149e85 相同（先生成過熔爐工區也一樣）', { timeout: 30_000 }, () => {
    generateMission(1, { biome: 'forgeWorks' });
    for (const biome of ['skyCity', 'coolantCore'] as const) {
      for (const seed of SEEDS) {
        const m = generateMission(seed, { biome });
        expect([sha(m.layout), sha(m.content), sha(m.data), sha(m.arena)], `${biome} ${m.seedText}`).toEqual(GOLDEN[biome][seed]);
        expect(JSON.stringify(m.content)).not.toContain('slag');
      }
    }
    // M5-08：刻意移動玻璃峽谷的兩條跳下連結（落點原本在平台底下），晴空市區的模組與種子 1 的 LevelData 雜湊因此更新；逐欄比對只有這兩條連結不同。
    expect(sha(buildSkyCityRooms())).toBe('9af57c89a96299e1');
    expect(sha(buildCoolantRooms())).toBe('19209965c5df8c16');
  });
});

// ── 機關 ─────────────────────────────────────────────

function hazardWorld(src: { moltenZones?: MoltenZone[]; belts?: BeltZone[]; presses?: PressMarker[] }, feet = { x: 0, y: 0, z: 0 }) {
  const bus = new EventBus<GameEvents>();
  const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG } });
  const port = { feet, radius: 0.35, height: 1.8, grounded: true, target: health as unknown as Damageable };
  const hits: { t: number; amount: number; element: string | null }[] = [];
  const cues: string[] = [];
  const sys = new ForgeHazards({ bus, getPlayer: () => port, onCue: (c) => cues.push(c), molten: { ...MOLTEN_CONFIG }, belt: { ...BELT_CONFIG }, press: { ...PRESS_CONFIG } });
  bus.on('combat:damage', (e) => hits.push({ t: sys.clock, amount: e.amount, element: e.element ?? null }));
  sys.setSource(src);
  const run = (s: number): void => {
    for (let i = 0; i < Math.round(s / DT); i++) sys.fixedUpdate(DT);
  };
  return { sys, port, hits, cues, health, run };
}
const PRESS: PressMarker = { id: 'p', pos: [0, 0, 0], size: [4, 3.4, 4], phase: 0 };
const CYCLE = PRESS_CONFIG.idle + PRESS_CONFIG.warn + PRESS_CONFIG.slam + PRESS_CONFIG.hold + PRESS_CONFIG.rise;

describe('熔融地面', () => {
  const zone: MoltenZone = { id: 'm', pos: [0, 0, 0], size: [6, 0.3, 6] };

  it('站上去短暫緩衝後持續受傷（熱能）；空中、範圍外、不同高度不受傷；timeScale 0.5 時傷害減半', () => {
    const w = hazardWorld({ moltenZones: [zone] });
    w.run(MOLTEN_CONFIG.grace - 0.02);
    expect(w.hits).toHaveLength(0);
    w.run(2);
    expect(w.hits.length).toBeGreaterThanOrEqual(4);
    expect(w.hits.length).toBeLessThanOrEqual(6);
    expect(w.hits.every((h) => h.element === 'thermal')).toBe(true);
    expect(w.cues).toEqual(['molten']);
    for (const set of [(p: typeof w.port) => void (p.grounded = false), (p: typeof w.port) => void (p.feet.x = 3.1), (p: typeof w.port) => void (p.feet.y = 1)]) {
      const o = hazardWorld({ moltenZones: [zone] });
      set(o.port);
      o.run(3);
      expect(o.hits).toHaveLength(0);
    }
    const slow = hazardWorld({ moltenZones: [zone] });
    slow.sys.timeScale = 0.5;
    slow.run(4);
    const fast = hazardWorld({ moltenZones: [zone] });
    fast.run(2);
    expect(slow.hits.length).toBe(fast.hits.length);
  });
});

describe('輸送帶', () => {
  const belt: BeltZone = { id: 'b', pos: [0, 0, 0], size: [40, 0.3, 40], dir: [1, 0, 0], speed: 2.5 };
  beforeAll(async () => {
    await Physics.init();
  });
  const make = (query: MovementSim['player']['beltQuery'] | undefined): MovementSim => {
    const s = new MovementSim({ primitives: [floorBox('floor', -60, 60, -60, 60)] });
    if (query !== undefined) s.player.beltQuery = query;
    s.settle();
    return s;
  };

  it('站著不動以帶速移動，玩家的 velocity 不變；離地後沒有帶速', () => {
    const w = hazardWorld({ belts: [belt] });
    const s = make((x, y, z) => w.sys.beltAt(x, y, z));
    const x0 = s.player.position.x;
    s.run(1);
    expect(s.player.position.x - x0).toBeCloseTo(2.5, 1);
    expect(s.speed).toBeLessThan(1e-3);
    s.input.tap('jump');
    s.run(0.1);
    expect(s.player.grounded).toBe(false);
    const x1 = s.player.position.x;
    s.run(0.2);
    expect(s.player.position.x - x1).toBeLessThan(0.02);
    s.dispose();
  });

  it('蹲走也能逆著最快的輸送帶前進（不會被推進危險區）；模組的帶速都不超過上限', () => {
    expect(MAX_BELT_SPEED).toBeLessThan(MOVEMENT_CONFIG.crouchSpeed);
    for (const m of ROOMS) for (const b of m.belts ?? []) expect(b.speed, `${m.id}.${b.id}`).toBeLessThanOrEqual(MAX_BELT_SPEED);
    const s = make(() => ({ x: MAX_BELT_SPEED, z: 0 }));
    s.input.down('crouch', 'moveLeft');
    s.run(0.6);
    const x0 = s.player.position.x;
    s.run(1);
    expect(s.player.position.x).toBeLessThan(x0 - 0.1);
    s.dispose();
  });

  it('不在輸送帶上時（查詢回傳 null）軌跡與沒有這個功能時逐位元相同', () => {
    const track = (query: boolean): number[] => {
      const s = make(query ? () => null : undefined);
      const out: number[] = [];
      s.input.down('moveForward');
      s.run(0.6);
      s.input.down('crouch');
      s.run(0.5);
      s.input.up('crouch').down('moveRight').tap('jump');
      for (let i = 0; i < 180; i++) {
        if (i === 60) s.input.tap('dash');
        s.step();
        out.push(s.player.position.x, s.player.position.y, s.player.position.z, s.player.velocity.x, s.player.velocity.y, s.player.velocity.z);
      }
      s.dispose();
      return out;
    };
    expect(track(true)).toEqual(track(false));
  });
});

describe('液壓機', () => {
  beforeAll(async () => {
    await Physics.init();
  });

  it('週期：抬起 → 預警 → 壓下 → 停住 → 上升，由時鐘與相位決定；預警有下限；預警期間壓板不動', () => {
    const c = PRESS_CONFIG;
    const at = (t: number, cfg = c) => pressState(t, 0, cfg).stage;
    expect(at(0)).toBe('idle');
    expect(pressState(c.idle + c.warn - 0.01, 0, c)).toMatchObject({ stage: 'warn', lift: 1 });
    expect(at(c.idle + c.warn + 0.01)).toBe('slam');
    expect(pressState(c.idle + c.warn + c.slam + 0.01, 0, c)).toMatchObject({ stage: 'hold', lift: 0 });
    expect(at(CYCLE - 0.01)).toBe('rise');
    expect(pressState(3 + CYCLE * 7, 0.3, c).stage).toBe(pressState(3, 0.3, c).stage);
    expect(at(c.idle + PRESS_MIN_WARN - 0.05, { ...c, warn: 0.1 })).toBe('warn');
  });

  it('站在底下每個週期只受一次傷，壓板停在頭頂上；預警內離開就不受傷；timeScale 一起變慢', () => {
    const w = hazardWorld({ presses: [PRESS] });
    w.run(CYCLE - 0.02);
    expect(w.hits).toHaveLength(1);
    expect(w.hits[0]!.t).toBeGreaterThanOrEqual(PRESS_CONFIG.idle + PRESS_CONFIG.warn);
    w.run(CYCLE);
    expect(w.sys.stats.pressHits).toBe(2);
    const low = hazardWorld({ presses: [PRESS] });
    for (let i = 0; i < (CYCLE / DT) * 2; i++) {
      low.sys.fixedUpdate(DT);
      expect(low.sys.presses[0]!.bottom).toBeGreaterThanOrEqual(1.8 + PRESS_CONFIG.headGap - 1e-9);
    }
    const out = hazardWorld({ presses: [PRESS] });
    out.run(PRESS_CONFIG.idle + REACTION);
    out.port.feet.x = 2.5;
    out.run(CYCLE * 2);
    expect(out.hits).toHaveLength(0);
    const slow = hazardWorld({ presses: [PRESS] });
    slow.sys.timeScale = 0.5;
    slow.run(PRESS_CONFIG.idle + PRESS_CONFIG.warn);
    expect(slow.hits).toHaveLength(0);
  });

  it('最大的壓板：從正中央跑步，加上反應時間，在預警內離得開；每台都沒有更大', () => {
    const s = new MovementSim({ primitives: [floorBox('floor', -60, 60, -60, 60)] });
    s.settle();
    s.input.down('moveRight');
    const t = s.runUntil((x) => Math.abs(x.player.position.x) > MAX_PRESS_SIZE / 2 + 0.4, 3)!;
    s.dispose();
    expect(t + REACTION).toBeLessThan(PRESS_CONFIG.warn);
    for (const m of ROOMS) {
      for (const p of m.presses ?? []) {
        expect(Math.max(p.size[0], p.size[2]), `${m.id}.${p.id}`).toBeLessThanOrEqual(MAX_PRESS_SIZE);
        expect(p.size[1]).toBeGreaterThanOrEqual(MIN_PRESS_TRAVEL);
      }
    }
  });

  it('真實碰撞：在壓板下站立、蹲下、跳躍、走動或衝進正在壓下的壓板，都不會被擠進牆或地板、不會卡住，隨時走得出去', { timeout: 30_000 }, () => {
    const act: Record<string, (s: MovementSim, i: number) => void> = {
      stand: () => {},
      crouch: (s, i) => void (i === 0 && s.input.down('crouch')),
      uncrouch: (s, i) => void (i === 0 ? s.input.down('crouch') : i === Math.round((PRESS_CONFIG.idle + PRESS_CONFIG.warn + PRESS_CONFIG.slam + 0.1) / DT) && s.input.up('crouch')),
      jump: (s, i) => void (i % 40 === 0 && s.input.tap('jump')),
      pace: (s, i) => void (i % 90 === 0 ? s.input.up('moveLeft').down('moveRight') : i % 90 === 45 && s.input.up('moveRight').down('moveLeft')),
      dash: (s, i) => void (i % 100 === 0 && s.input.down('moveRight').tap('dash')),
    };
    for (const [name, step] of Object.entries(act)) {
      // 壓板兩側 1.2 m 外就是牆（驗證規則允許的最窄情況）。
      const s = new MovementSim({ primitives: [floorBox('floor', -40, 40, -40, 40), { id: 'w1', type: 'box', material: 'wall', pos: [3.7, 2, 0], size: [1, 4, 12] }, { id: 'w2', type: 'box', material: 'wall', pos: [-3.7, 2, 0], size: [1, 4, 12] }] });
      s.settle();
      const p = s.player;
      const bus = new EventBus<GameEvents>();
      const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG, invulnerable: true } });
      const port = { feet: p.position, radius: p.config.radius, height: p.height, grounded: true, target: health as unknown as Damageable };
      const sys = new ForgeHazards({
        physics: s.physics,
        getPlayer: () => {
          port.height = p.height;
          port.grounded = p.grounded;
          return port;
        },
        press: { ...PRESS_CONFIG },
      });
      sys.setSource({ presses: [PRESS] });
      for (let i = 0; i < Math.round((CYCLE * 2) / DT); i++) {
        step(s, i);
        s.step();
        sys.fixedUpdate(DT);
        const inside = Math.abs(p.position.x) < 2 && Math.abs(p.position.z) < 2;
        if (inside) expect(sys.presses[0]!.bottom, `${name} 第 ${i} 步頭頂`).toBeGreaterThanOrEqual(p.position.y + p.height - 0.02);
        expect(p.position.y, `${name} 第 ${i} 步沒有陷進地板`).toBeGreaterThan(-0.05);
        expect(Math.abs(p.position.x), `${name} 第 ${i} 步沒有進牆`).toBeLessThan(3.2 - p.config.radius + 0.05);
      }
      // 壓板停在底下的時候也走得出去。
      s.input.releaseAll();
      p.teleport({ x: 0, y: 0.02, z: 0 }, 0, 0);
      sys.setSource({ presses: [PRESS] });
      const until = (stage: string): void => {
        for (let i = 0; i < 2000 && sys.presses[0]!.state.stage !== stage; i++) {
          s.step();
          sys.fixedUpdate(DT);
        }
      };
      until('hold');
      s.input.down('moveForward');
      let t = 0;
      while (Math.abs(p.position.z) < 2.5 && t < 1.5) {
        s.step();
        sys.fixedUpdate(DT);
        t += DT;
      }
      expect(t, `${name} 走出壓板`).toBeLessThan(1);
      sys.dispose();
      s.dispose();
    }
  });

  it('驗證抓得到錯誤：壓板太大、太靠近出生點、輸送帶太快、熔融蓋住檢查點', () => {
    const base = structuredClone(ROOMS.find((x) => (x.presses ?? []).length > 0)!) as unknown as Parameters<typeof validateForgeHazards>[0] & { size: [number, number, number]; presses: PressMarker[]; belts: BeltZone[]; moltenZones: MoltenZone[] };
    const lo: [number, number, number] = [-base.size[0] / 2, 0, -base.size[2] / 2];
    const hi: [number, number, number] = [base.size[0] / 2, base.size[1], base.size[2] / 2];
    const check = (over: object): number => validateForgeHazards({ ...base, ...over }, lo, hi, 0.01).length;
    expect(check({})).toBe(0);
    const p = base.presses[0]!;
    expect(check({ presses: [{ ...p, size: [MAX_PRESS_SIZE + 1, p.size[1], 4] }] })).toBeGreaterThan(0);
    const sp = base.spawnPoints[0]!.pos;
    expect(check({ presses: [{ ...p, pos: [sp[0] + FORGE_SAFE_DISTANCE * 0.5, sp[1], sp[2]] }] })).toBeGreaterThan(0);
    expect(check({ belts: [{ id: 'x', pos: [p.pos[0], p.pos[1], p.pos[2]], size: [2, 0.3, 2], dir: [1, 0, 0], speed: MAX_BELT_SPEED + 1 }] })).toBeGreaterThan(0);
    const cp = base.checkpoints[0]!.pos;
    expect(check({ moltenZones: [{ id: 'x', pos: [cp[0], cp[1], cp[2]], size: [2, 0.3, 2] }] })).toBeGreaterThan(0);
  });
});

// ── 色調檔與貼圖 ─────────────────────────────────────

const hue = (hex: number): number => {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  const d = Math.max(r, g, b) - Math.min(r, g, b);
  return r >= g && r >= b ? ((((g - b) / d) * 60) + 360) % 360 : 999;
};

describe('色調檔與貼圖', () => {
  it('色調檔合法；受光最亮的底色 < Bloom 閾值 × 0.7、發光 ≥ 2 倍；不改變共用的 LOOK_PROFILES', () => {
    const p = FORGE_LOOK;
    expect(validateLookProfile(p, { materials: LEVEL_MATERIALS, patterns: PATTERNS })).toEqual([]);
    expect(biomeOf('forgeWorks')?.look).toBe(p.id);
    expect(Object.keys(LOOK_PROFILES)).not.toContain(p.id);
    type Def = { kind?: string; color: number; emissiveIntensity?: number; pattern?: string };
    for (const [id, def] of Object.entries(LEVEL_MATERIALS as unknown as Record<string, Def>)) {
      if (def.kind === 'glow') expect(glowLuminance(def.color, def.emissiveIntensity ?? 1, p.glowScale), id).toBeGreaterThanOrEqual(p.post.bloomThreshold * GLOW_MIN);
      if ((def.kind ?? 'standard') !== 'standard') continue;
      const pat = def.pattern ? (PATTERNS as unknown as Record<string, { kind?: string; base?: number; variation?: number; colorA?: number }>)[def.pattern]! : null;
      const albedo = pat ? Math.min(1, (pat.base ?? 1) + (pat.variation ?? 0)) : 1;
      expect(estimateLitLuminance(p, { ...def, color: pat?.kind === 'hazard' ? pat.colorA! : def.color, metalness: 0 }, albedo), id).toBeLessThan(p.post.bloomThreshold * LIT_LIMIT);
    }
  });

  it('熔融的橘光比弱點的暖橘色更紅（色相差 ≥ 12°）；敵人變體與 Boss 的發光也是', () => {
    const mats = LEVEL_MATERIALS as unknown as Record<string, { color: number; emissive?: number }>;
    const molten = [mats.glowMolten!.color, mats.forgeMolten!.emissive!, ...FORGE_VARIANTS.map((d) => d.visual.glowColor), ...CAST_COLOSSUS.attacks.filter((a) => a.kind === 'pourLanes' || a.kind === 'heatBurst').map((a) => a.color)];
    for (const c of molten) expect(hue(WEAK_ORANGE) - hue(c), c.toString(16)).toBeGreaterThanOrEqual(12);
  });

  it('整張地圖（含遠景）用到的圖樣在高畫質預算內；玻璃與熔融粗糙度 ≥ 0.4', () => {
    const q = resolveQualityPreset('high');
    const mats = LEVEL_MATERIALS as unknown as Record<string, { pattern?: string; roughness?: number }>;
    for (const seed of SEEDS) {
      const patterns = new Set(generateMission(seed, { biome: 'forgeWorks' }).data.primitives.flatMap((p) => mats[p.material]?.pattern ?? []));
      const bytes = estimateTextureMemory({ env: patterns.size * 2, detail: 1, object: 8 }, { env: q.textureSize, detail: q.detailSize, object: q.objectTextureSize });
      const b = checkTextureBudget(bytes, q.textureBudgetMiB);
      expect(b.ok, `${patterns.size} 種圖樣（${[...patterns].join('、')}）：${b.mib.toFixed(1)} MiB`).toBe(true);
    }
    for (const id of ['forgeGlass', 'forgeMolten']) expect(mats[id]!.roughness!, id).toBeGreaterThanOrEqual(0.4);
  });

  it('切換生態區：卸載上一區後貼圖與材質回到基準', { timeout: 60_000 }, () => {
    const cfg = { size: 16, tileMeters: 5, maxAnisotropy: 0 };
    const lib = new MaterialLibrary({ textures: new TextureCache(cfg, 1, syncGenerator), textureConfig: cfg, maxAnisotropy: 1 });
    const base = [lib.textures.size, lib.all().length];
    for (const biome of ['forgeWorks', 'skyCity', 'forgeWorks', 'coolantCore']) {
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

describe('敵人變體', () => {
  it('沿用原型的移動方式與受擊範圍、威脅值相同、可由 id 找到；改過的預警都不比原型短', () => {
    expect(FORGE_VARIANTS.map((d) => d.id)).toEqual(['slagHound', 'slagBulwark']);
    [HOUND, BULWARK].forEach((o, i) => {
      const v = FORGE_VARIANTS[i]!;
      expect(enemyDefById(v.id)).toBe(v);
      expect(v.hitboxes).toEqual(o.hitboxes);
      expect(v.attacks.map((a) => a.id)).toEqual(o.attacks.map((a) => a.id));
      v.attacks.forEach((a, k) => {
        const w = o.attacks[k]!.telegraph;
        if (w) expect(a.telegraph!.duration, `${v.id}.${a.id}`).toBeGreaterThanOrEqual(w.duration);
      });
      expect(ENEMY_THREAT[v.id]).toBe(ENEMY_THREAT[o.id]);
    });
  });
});

// ── Boss「鑄核巨像」──────────────────────────────────

const pour = bossAttack(CAST_COLOSSUS, 'pourLanes') as PourLanesAttack;
const hammer = bossAttack(CAST_COLOSSUS, 'hammerfall') as HammerfallAttack;
const burst = bossAttack(CAST_COLOSSUS, 'heatBurst') as HeatBurstAttack;
const slag = bossAttack(CAST_COLOSSUS, 'slagVolley') as VolleyAttack;
const A = BOSS_ARENA;
const ARENA_FLOOR = { y: A.floorY, min: A.floorMin, max: A.floorMax, center: { x: A.center[0], z: A.center[1] } };
type TestPlayer = HazardPlayer & { feet: { x: number; y: number; z: number }; prevFeet: { x: number; y: number; z: number }; grounded: boolean };
const player = (x: number, z: number, y = 0): TestPlayer => ({ feet: { x, y, z }, prevFeet: { x, y, z }, radius: 0.35, height: 1.8, grounded: true });

/** 柱子的本地座標（長邊為 u、厚度為 v）。 */
function pylonLocal(px: number, pz: number, x: number, z: number): [number, number] {
  const yaw = (pylonYaw(px, pz) * Math.PI) / 180;
  const dx = x - px;
  const dz = z - pz;
  return [dx * Math.cos(yaw) - dz * Math.sin(yaw), dx * Math.sin(yaw) + dz * Math.cos(yaw)];
}

/** 主地板的格子（0.5 m）與「到最近安全格」的步行距離（繞過柱子）。 */
const STEP = 0.5;
const NX = Math.round((A.floorMax[0] - A.floorMin[0]) / STEP) + 1;
const NZ = Math.round((A.floorMax[1] - A.floorMin[1]) / STEP) + 1;
const cell = (k: number): [number, number] => [A.floorMin[0] + (k % NX) * STEP, A.floorMin[1] + Math.floor(k / NX) * STEP];
const WALL = Array.from({ length: NX * NZ }, (_, k) => {
  const [x, z] = cell(k);
  return A.pylons.some(([px, pz]) => {
    const [u, v] = pylonLocal(px, pz, x, z);
    return Math.abs(u) < A.pylonSize[0] / 2 + 0.35 && Math.abs(v) < A.pylonSize[2] / 2 + 0.35;
  });
});
/** near：只搜尋 (x, z) 附近 r 公尺內的格子（走不出這個範圍，結果只會偏大）。 */
function walkDistance(safe: (x: number, z: number) => boolean, near?: readonly [number, number, number]): { dist: Float64Array; safeShare: number } {
  const dist = new Float64Array(NX * NZ).fill(Infinity);
  let queue: number[] = [];
  const out = (i: number, j: number): boolean => near !== undefined && Math.max(Math.abs(A.floorMin[0] + i * STEP - near[0]), Math.abs(A.floorMin[1] + j * STEP - near[1])) > near[2];
  for (let k = 0; k < dist.length; k++) {
    if (WALL[k] || out(k % NX, Math.floor(k / NX)) || !safe(...cell(k))) continue;
    dist[k] = 0;
    queue.push(k);
  }
  const safeShare = queue.length / dist.length;
  while (queue.length > 0) {
    const next: number[] = [];
    for (const k of queue) {
      const i = k % NX;
      const j = (k - i) / NX;
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          const a = i + di;
          const b = j + dj;
          if ((di === 0 && dj === 0) || a < 0 || b < 0 || a >= NX || b >= NZ || out(a, b)) continue;
          const q = b * NX + a;
          if (WALL[q]) continue;
          const nd = dist[k]! + STEP * Math.hypot(di, dj);
          if (nd < dist[q]! - 1e-9) {
            dist[q] = nd;
            next.push(q);
          }
        }
      }
    }
    queue = next;
  }
  return { dist, safeShare };
}
const farthest = (dist: Float64Array): number => dist.reduce((m, d, k) => (WALL[k] ? m : Math.max(m, d)), 0);

/** 線段（爐心 → 身體中心）有沒有穿過柱子（實體 7 × 10 × 2 m）。 */
function pylonCovers(from: { x: number; y: number; z: number }, x: number, y: number, z: number): boolean {
  return A.pylons.some(([px, pz]) => {
    const [u0, v0] = pylonLocal(px, pz, from.x, from.z);
    const [u1, v1] = pylonLocal(px, pz, x, z);
    let lo = 0;
    let hi = 1;
    for (const [a, b, h] of [[u0, u1, A.pylonSize[0] / 2], [v0, v1, A.pylonSize[2] / 2], [from.y - A.pylonSize[1] / 2, y - A.pylonSize[1] / 2, A.pylonSize[1] / 2]] as const) {
      const d = b - a;
      if (Math.abs(d) < 1e-9) {
        if (Math.abs(a) > h) return false;
        continue;
      }
      const t0 = (-h - a) / d;
      const t1 = (h - a) / d;
      lo = Math.max(lo, Math.min(t0, t1));
      hi = Math.min(hi, Math.max(t0, t1));
    }
    return lo < hi;
  });
}

describe('Boss 鑄核巨像：資料', () => {
  it('資料合法、預警 ≥ 0.6 s；熔爐工區用鑄核巨像，前兩區的 Boss 不變；攻擊組合與前兩個 Boss 不同', () => {
    expect(validateBossDef(CAST_COLOSSUS, [STINGER.id])).toEqual([]);
    for (const a of CAST_COLOSSUS.attacks) expect(a.warn, a.id).toBeGreaterThanOrEqual(BOSS_MIN_WARN);
    expect(bossForBiome('forgeWorks')).toBe(CAST_COLOSSUS);
    expect(bossForBiome('skyCity')).toBe(GATEKEEPER);
    expect(bossForBiome('coolantCore')).toBe(FROST_VEIN);
    const own = ['pourLanes', 'hammerfall', 'heatBurst'];
    for (const d of [GATEKEEPER, FROST_VEIN]) expect(d.attacks.some((a) => own.includes(a.kind))).toBe(false);
    expect(CAST_COLOSSUS.attacks.map((a) => a.kind)).toEqual([...own, 'volley', 'summon']);
  });

  it('設計通關時間 4–7 分鐘（參考裝備、標準難度），每個階段都超過 45 s', () => {
    const est = estimateBossClearTime(CAST_COLOSSUS);
    expect(est.total).toBeGreaterThanOrEqual(240);
    expect(est.total).toBeLessThanOrEqual(420);
    for (const p of est.phases) expect(p).toBeGreaterThan(45);
  });

  it('驗證抓得到新攻擊的錯誤：每拍太短、落下預警太短、外圈比圓小', () => {
    const d = JSON.parse(JSON.stringify(CAST_COLOSSUS)) as BossDef;
    (bossAttack(d, 'pourLanes') as PourLanesAttack).interval = 0.5;
    (bossAttack(d, 'hammerfall') as HammerfallAttack).fallTime = 0.2;
    (bossAttack(d, 'hammerfall') as HammerfallAttack).ringRadius = 1;
    const e = validateBossDef(d);
    expect(e.filter((x) => x.startsWith('pourLanes')).length).toBeGreaterThan(0);
    expect(e.filter((x) => x.startsWith('hammerfall')).length).toBeGreaterThanOrEqual(2);
  });
});

describe('Boss 鑄核巨像：每種攻擊都能靠移動閃避', () => {
  it('交替澆注：從地板任何位置（繞過柱子），第一拍在預警內、之後每一拍在澆注停止到下一拍之間，都跑得到安全的道', () => {
    const f = new PourField(() => ARENA_FLOOR);
    for (const axis of ['x', 'z'] as const) {
      for (const parity of [0, 1]) {
        f.start(pour, axis, 0);
        const { dist, safeShare } = walkDistance((x, z) => f.laneAt(x, z) % 2 === parity);
        expect(safeShare).toBeGreaterThan(0.3);
        const t = farthest(dist) / RUN + REACTION;
        expect(t, `${axis} ${parity} 第一拍`).toBeLessThan(pour.warn);
        expect(t, `${axis} ${parity} 換邊`).toBeLessThan(pour.interval - pour.active);
      }
    }
  });

  it('交替澆注：站著不動會被燙到；每拍換邊完全不受傷（含狂暴加拍）；空中與高台不受傷；每一拍開始前都有完整的預警', () => {
    for (const extra of [0, CAST_COLOSSUS.enrage.extraWalls]) {
      for (const offset of [0, 1]) {
        const still = new PourField(() => ARENA_FLOOR);
        still.start(pour, 'x', offset, 1, extra);
        const p = player(A.floorMin[0] + 3, A.center[1]);
        while (still.busy) still.step(DT, p);
        expect(still.hitCount).toBeGreaterThan(0);

        const f = new PourField(() => ARENA_FLOOR);
        f.start(pour, 'x', offset, 1, extra);
        const q = player(A.floorMin[0] + 3, A.center[1]);
        const warned = [0, 0];
        while (f.busy) {
          // 目標：下一拍（或進行中這一拍）不會澆到的那一組道；澆注停止加上反應時間後才起跑。
          const k = Math.max(0, Math.ceil((f.time - pour.warn - pour.active - REACTION) / pour.interval));
          const bad = (k + offset) & 1;
          const target = A.floorMin[0] + (bad === 0 ? 9 : 3);
          const d = target - q.feet.x;
          if (f.time > REACTION) q.feet.x += Math.sign(d) * Math.min(Math.abs(d), RUN * DT);
          for (const par of [0, 1]) {
            const v = f.view(par);
            if (v.mode === 'warn') warned[par]! += DT;
          }
          const before = f.started;
          expect(f.step(DT, q), `offset ${offset} t=${f.time.toFixed(2)}`).toBeNull();
          if (f.started >= 0 && f.started !== before) {
            const par = (f.started + offset) & 1;
            expect(warned[par]!, `第 ${f.started} 拍的預警`).toBeGreaterThan(BOSS_MIN_WARN);
            warned[par] = 0;
          }
        }
        expect(f.hitCount).toBe(0);
      }
    }
    for (const set of [(p: TestPlayer) => void (p.grounded = false), (p: TestPlayer) => void (p.feet.y = A.platformTop)]) {
      const f = new PourField(() => ARENA_FLOOR);
      f.start(pour, 'z', 0);
      const p = player(A.center[0], A.center[1]);
      set(p);
      while (f.busy) f.step(DT, p);
      expect(f.hitCount).toBe(0);
    }
  });

  /** mode：still 不動、out 只離開、dance 離開再回來、jump 離開後跳過震波。dir = 逃離方向。 */
  function hammerHits(mode: 'still' | 'out' | 'dance' | 'jump', dir: number, extra = 0): number {
    const f = new HammerField();
    f.start(hammer, 1, extra);
    const p = player(0, 0);
    let vy = 0;
    while (f.busy) {
      const core = f.progress('core') >= 0;
      const ring = !core && f.progress('ring') >= 0;
      const since = core ? f.setTime : f.setTime - hammer.fallTime;
      let vx = 0;
      const dx = p.feet.x - f.pos.x;
      if (mode !== 'still' && since > REACTION) {
        if (core && Math.abs(dx) < hammer.radius + 0.6) vx = dir;
        if (mode === 'dance' && ring && Math.abs(dx) > hammer.radius - 0.4) vx = -Math.sign(dx);
      }
      p.feet.x += vx * RUN * DT;
      if (mode === 'jump' && ring && p.grounded && hammer.fallTime + hammer.ringDelay - f.setTime < 0.25) {
        vy = Math.sqrt(2 * MOVEMENT_CONFIG.gravity * MOVEMENT_CONFIG.jumpHeight);
        p.grounded = false;
      }
      if (!p.grounded) {
        p.feet.y += vy * DT - 0.5 * MOVEMENT_CONFIG.gravity * DT * DT;
        vy -= MOVEMENT_CONFIG.gravity * DT;
        if (p.feet.y <= 0) {
          p.feet.y = 0;
          p.grounded = true;
        }
      }
      f.step(DT, p, 0);
    }
    return f.hitCount;
  }

  it('鍛擊：不動會被圓打到、只往外跑會被震波打到；離開再回到圈內、或跳過震波，都完全閃過（含狂暴加組）', () => {
    expect(hammer.ringHeight).toBeLessThan(MOVEMENT_CONFIG.jumpHeight);
    expect((hammer.radius + 0.35) / RUN + REACTION).toBeLessThan(hammer.fallTime);
    expect(hammerHits('still', 1)).toBe(hammer.sets);
    expect(hammerHits('out', 1)).toBeGreaterThan(0);
    for (const dir of [1, -1]) {
      for (const extra of [0, CAST_COLOSSUS.enrage.extraMissiles]) {
        expect(hammerHits('dance', dir, extra)).toBe(0);
        expect(hammerHits('jump', dir, extra)).toBe(0);
      }
    }
  });

  it('鍛擊：鎖定地板任何位置（含牆角、柱子旁），都能在預警內繞過柱子跑出圓圈，而且外面就有回得來的路', () => {
    let worst = 0;
    for (let k = 0; k < NX * NZ; k += 7) {
      if (WALL[k]) continue;
      const [cx, cz] = cell(k);
      const { dist } = walkDistance((x, z) => Math.hypot(x - cx, z - cz) > hammer.radius + 0.35, [cx, cz, 8]);
      worst = Math.max(worst, dist[k]!);
    }
    expect(worst / RUN + REACTION, `最遠 ${worst.toFixed(1)} m`).toBeLessThan(hammer.fallTime);
    // 高台（6 × 6 m）：往任何方向直線跑下去，水平距離一樣離得開。
    expect(A.platformSize[0] / 2).toBeLessThan(hammer.radius);
  });

  it('爐心爆燃：機體在漂移範圍的任何位置，從地板任何地方都能在預警內跑到柱子後面', () => {
    let worst = 0;
    for (const ph of CAST_COLOSSUS.phases) {
      if (!ph.attacks.some((a) => a.id === 'heatBurst')) continue;
      for (const r of [0, ph.hover.radius]) {
        for (let i = 0; i < (r === 0 ? 1 : 8); i++) {
          const a = (i / 8) * Math.PI * 2;
          const from = { x: A.center[0] + Math.cos(a) * r, y: ph.hover.height + 0.2, z: A.center[1] + Math.sin(a) * r };
          // 身體左右各留 0.35 m：整個人都在柱影裡才算安全。
          const { dist, safeShare } = walkDistance((x, z) => [-0.35, 0.35].every((o) => pylonCovers(from, x + o, 0.9, z) && pylonCovers(from, x, 0.9, z + o)));
          expect(safeShare).toBeGreaterThan(0.08);
          worst = Math.max(worst, farthest(dist));
        }
      }
    }
    expect(worst / RUN + REACTION + 0.05, `最遠 ${worst.toFixed(1)} m`).toBeLessThan(burst.warn);
  });

  it('爐心爆燃：有掩體不受傷、沒有掩體只受一次傷；預警期間不受傷，並持續回報有沒有躲好', () => {
    const o = { x: 0, y: 7, z: 0 };
    for (const covered of [true, false]) {
      const f = new BurstField();
      f.start(burst, o);
      const p = player(15, 0);
      let hits = 0;
      let first = -1;
      let t = 0;
      while (f.busy) {
        t += DT;
        if (f.step(DT, p, o, () => (covered ? 5 : null))) {
          hits++;
          first = t;
        }
        if (f.stage === 'warn') expect(f.exposed).toBe(!covered);
      }
      expect(hits).toBe(covered ? 0 : 1);
      if (!covered) expect(first).toBeGreaterThanOrEqual(burst.warn - DT * 2);
    }
  });

  it('澆注、鍛擊、爆燃同一個頻道，不會同時要求兩個站位；熔珠齊射中距離的空隙容得下玩家，也來得及橫移', () => {
    for (const a of [pour, hammer, burst]) expect(a.channel).toBe('field');
    const gapAngle = (slag.spreadDeg / (slag.perBurst - 1)) * (Math.PI / 180);
    for (const d of [10, 14, 20]) {
      const need = slag.radius + 0.35;
      expect(d * gapAngle).toBeGreaterThan(need * 2 + 0.3);
      expect(need / RUN + REACTION * 0.5).toBeLessThan(d / slag.speed);
    }
  });
});

describe('Boss 鑄核巨像：完整流程', () => {
  function testWorld() {
    const bus = new EventBus<GameEvents>();
    const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG, invulnerable: true } });
    const feet = { x: A.center[0] + 14, y: 0, z: A.center[1] };
    const port: BossPlayerPort = { feet, prevFeet: feet, radius: 0.35, height: 1.8, grounded: true, alive: true, target: health as unknown as Damageable, impulse: () => {} };
    const records = new BossRecords();
    const attacks: { kind: string; stage: string; exposed: boolean }[] = [];
    const elements = new Set<string>();
    const wins: string[] = [];
    const sys = new BossSystem({
      def: GATEKEEPER,
      arena: A,
      bus,
      getPlayer: () => port,
      world: { spawnGuard: () => ({ alive: true, killSelf: () => {} }), fireBolt: () => {} },
      records,
      onVictory: (c) => wins.push(c.def.id),
      config: { enabled: true, difficulty: 0, immortal: false, passive: false, leaveGrace: 3 },
      seed: 42,
      now: () => 1_700_000_000_000,
    });
    bus.on('boss:attack', (e) => attacks.push({ kind: e.kind, stage: e.stage, exposed: sys.boss.phase.coreCycle !== null && sys.boss.core !== 'closed' }));
    bus.on('combat:damage', (e) => void (e.element && elements.add(e.element)));
    return { sys, records, attacks, elements, wins };
  }
  const run = (sys: BossSystem, s: number): void => {
    for (let t = 0; t < s; t += DT) sys.fixedUpdate(DT);
  };
  const hit = (amount: number) => Object.assign(createDamageInfo(), { amount });

  it('三個階段都出招 → 轉換時清掉進行中的攻擊 → 擊毀 → 勝利與紀錄；鍛擊與爆燃不在晶核暴露時出手；換回守門者後正常', () => {
    const w = testWorld();
    const { sys } = w;
    sys.setDef(CAST_COLOSSUS);
    expect(sys.start()).toBe(true);
    run(sys, CAST_COLOSSUS.intro.duration + 45);
    expect(sys.stats.pourHits).toBeGreaterThan(0);
    expect(sys.stats.hammerHits).toBeGreaterThan(0);
    sys.boss.applyDamage(hit(1e7));
    expect(sys.boss.state).toBe('transition');
    expect(sys.pour.busy || sys.hammer.busy || sys.burst.busy).toBe(false);
    run(sys, CAST_COLOSSUS.transition.duration + 70);
    expect(sys.boss.phaseIndex).toBe(1);
    expect(sys.stats.burstHits).toBeGreaterThan(0);
    sys.boss.applyDamage(hit(1e7));
    run(sys, CAST_COLOSSUS.transition.duration + 120);
    expect(sys.boss.phaseIndex).toBe(2);
    for (const k of ['pourLanes', 'hammerfall', 'heatBurst', 'volley']) {
      expect(w.attacks.some((a) => a.kind === k && a.stage === 'warn'), k).toBe(true);
      expect(w.attacks.some((a) => a.kind === k && a.stage === 'end'), `${k} 收招`).toBe(true);
    }
    expect(w.attacks.some((a) => a.stage === 'warn' && a.exposed && (a.kind === 'hammerfall' || a.kind === 'heatBurst'))).toBe(false);
    expect(w.attacks.some((a) => ['laserWalls', 'missiles', 'ringWave', 'icefall', 'arcZones'].includes(a.kind))).toBe(false);
    expect([...w.elements]).toEqual(['thermal']);
    sys.boss.applyDamage(hit(1e9));
    run(sys, CAST_COLOSSUS.death.duration + 0.1);
    expect(sys.state).toBe('victory');
    expect(w.wins).toEqual(['castColossus']);
    expect(w.records.peek('castColossus')?.kills).toBe(1);
    sys.setDef(GATEKEEPER);
    sys.start();
    run(sys, 25);
    expect(sys.boss.maxTotal).toBe(GATEKEEPER.defense.shield + GATEKEEPER.defense.armor + GATEKEEPER.defense.hull);
  });

  it('timeScale 0.5：同樣的真實時間，三種攻擊的進度只有一半；預警期間機體停在原地', () => {
    const w = testWorld();
    w.sys.setDef(CAST_COLOSSUS);
    w.sys.start();
    run(w.sys, CAST_COLOSSUS.intro.duration + 0.1);
    w.sys.config.passive = true;
    w.sys['clearAttacks']();
    w.sys.startAttack(burst);
    w.sys.timeScale = 0.5;
    run(w.sys, burst.warn);
    expect(w.sys.burst.warnProgress).toBeCloseTo(0.5, 1);
    const x = w.sys.boss.position.x;
    run(w.sys, 1);
    expect(Math.abs(w.sys.boss.position.x - x)).toBeLessThan(0.3);
    w.sys['clearAttacks']();
    expect(w.sys.burst.busy).toBe(false);
    w.sys.startAttack(pour);
    run(w.sys, 1);
    expect(w.sys.pour.time).toBeCloseTo(0.5, 1);
    w.sys['clearAttacks']();
    w.sys.startAttack(hammer);
    run(w.sys, 1);
    expect(w.sys.hammer.time).toBeCloseTo(0.5, 1);
  });

  it('外觀：換 Boss 時換色並顯示鑄錠；澆道、外圈與熱浪在對應階段出現，結束後消失；換回來時還原（無頭渲染不丟錯）', () => {
    const w = testWorld();
    const v = new BossVisuals(w.sys, { glowScale: 1 });
    const marks: string[] = [];
    const tg = { ground: () => marks.push('ground'), laser: () => marks.push('laser'), charge: () => marks.push('charge') } as unknown as Parameters<BossVisuals['telegraph']>[0];
    const vis = (name: string): boolean => v.root.getObjectByName(name)!.visible;
    v.render(1, 0, DT);
    const base = v.litMaterials().map((m) => m.color.getHex());
    w.sys.setDef(CAST_COLOSSUS);
    w.sys.start();
    run(w.sys, CAST_COLOSSUS.intro.duration + 0.1);
    w.sys.config.passive = true;
    w.sys['clearAttacks']();
    const draw = (): void => {
      marks.length = 0;
      v.render(1, 1, DT);
      v.telegraph(tg, 1, 1);
    };
    w.sys.startAttack(pour);
    run(w.sys, 0.5);
    draw();
    expect(vis('boss:ingots')).toBe(true);
    expect(vis('boss:lane-0') || vis('boss:lane-1')).toBe(true);
    expect(marks).toContain('charge');
    w.sys['clearAttacks']();
    w.sys.startAttack(hammer);
    run(w.sys, hammer.warn + 0.4);
    draw();
    expect(vis('boss:lane-0')).toBe(false);
    expect(vis('boss:hammerRing')).toBe(true);
    expect(marks).toContain('ground');
    w.sys['clearAttacks']();
    w.sys.startAttack(burst);
    run(w.sys, 1);
    draw();
    expect(marks).toContain('laser');
    run(w.sys, burst.warn - 1 + 0.1);
    draw();
    expect(vis('boss:burst')).toBe(true);
    w.sys.setDef(GATEKEEPER);
    draw();
    expect(v.litMaterials().map((m) => m.color.getHex())).toEqual(base);
    for (const n of ['boss:ingots', 'boss:burst', 'boss:hammerRing', 'boss:laneEdges']) expect(vis(n), n).toBe(false);
    v.dispose();
  });
});

describe('生態區選擇與存檔', () => {
  it('熔爐工區已登記並可選；存讀往返保留選擇，format 不變', () => {
    expect(BIOME_IDS).toContain('forgeWorks');
    expect(sanitizeSelection({ biome: 'forgeWorks', difficulty: 1, objective: 'boss', modifiers: [] }).biome).toBe('forgeWorks');
    const p = new MissionProgress();
    p.currentSeed();
    p.setSelection({ biome: 'forgeWorks', difficulty: 2, objective: 'boss', modifiers: ['lowGravity'] });
    const data = createSaveData(1);
    missionsParticipant(p).write(data);
    const raw = JSON.parse(JSON.stringify(serializeSave(data, { savedAt: 1, gameVersion: '0' })));
    expect(raw.format).toBe(1);
    const back = parseSave(raw);
    if (back.kind !== 'ok') throw new Error('讀取失敗');
    const q = new MissionProgress();
    missionsParticipant(q).read(back.data, 'load');
    expect(q.selection).toEqual({ biome: 'forgeWorks', difficulty: 2, objective: 'boss', modifiers: ['lowGravity'] });
  });
});

// M3-03 遭遇戰導演與精英：預算分配（比例、固定成員、精英升級、種子重現）、波次觸發、導演節奏與壓力上限、
// 安全生成點（視線外、≥ 3 m、可見備案的距離）、精英詞綴（組合合法、排除、數值經 StatAggregator）、行為型詞綴
// （狂暴、再生、反射護盾、死亡爆炸、分裂、傳送）、掉落加成、電磁脈衝（Dash 停止回充）、色環亮度定標，
// 以及 EncounterSystem 在訓練場跑完一整場遭遇戰。後半需要 Rapier、recast 與訓練場幾何。
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_CONFIG } from '@/ai/AiConfig';
import { ENEMY_DIFFICULTY, difficultyTier } from '@/ai/difficulty';
import { EnemyManager, type EnemyLootContext } from '@/ai/EnemyManager';
import { enemyDefById } from '@/ai/enemies/roster';
import { HOUND } from '@/ai/enemies/hound';
import { MITE } from '@/ai/enemies/mite';
import { SENTINEL } from '@/ai/enemies/sentinel';
import { BULWARK } from '@/ai/enemies/bulwark';
import { STINGER } from '@/ai/enemies/stinger';
import { WEAVER_TURRET } from '@/ai/enemies/weaver';
import { FlyGraph } from '@/ai/nav/FlyGraph';
import { NavWorld } from '@/ai/nav/NavMesh';
import { createDamageInfo, type DamageInfo } from '@/combat/Damage';
import { PlayerHealth, defaultPlayerHealthConfig } from '@/combat/PlayerHealth';
import type { TargetPlayerInfo } from '@/combat/targets/TargetManager';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Rng } from '@/core/Rng';
import type { DropSource } from '@/loot/LootTables';
import RAPIER from '@dimforge/rapier3d-compat';
import { COLLISION_PRESETS, QueryMask } from '@/physics/groups';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { ChargeTimer } from '@/player/Abilities';
import { defaultMovementConfig } from '@/player/MovementConfig';
import { createPlayerStats } from '@/stats/PlayerStats';
import { LevelManager } from '@/world/Level';
import { AI_TEST_AREA, ENCOUNTER_TERMINALS, TRAINING_ENCOUNTER_AREA, TrainingGround, createTrainingGroundData } from '@/world/levels/TrainingGround';
import { DAYLIGHT_LOOK, GLOW_TARGET, NIGHT_LOOK, calibratedGlow, glowLuminance } from '@/world/LookProfile';
import {
  ELITE_AFFIXES,
  ELITE_AFFIX_IDS,
  ELITE_BEHAVIOR,
  ELITE_CONFIG,
  affixAllowed,
  eliteCostMult,
  eliteEligible,
  eliteLootRolls,
  rollEliteAffixes,
  validAffixSet,
  type EliteAffixId,
} from '@/elites/EliteAffixes';
import { EliteEffects, EMP_SOURCE } from '@/elites/EliteEffects';
import { ELITE_VISUAL_STYLE } from '@/elites/EliteVisuals';
import { planEncounter, waveShares } from '@/encounters/budget';
import { Director, type DirectorHost, type DirectorSpawn } from '@/encounters/Director';
import { ENEMY_THREAT, enemyThreat, validateEncounter, type EncounterDef } from '@/encounters/EncounterDef';
import { DIRECTOR_PROFILES, ENCOUNTERS, SPAWN_RULES, encounterById } from '@/encounters/encounters';
import { EncounterSystem } from '@/encounters/EncounterSystem';
import { areaPoints, inPlayerView, pickSpawnPoint, type SpawnArea, type SpawnEnv, type SpawnViewer } from '@/encounters/spawnPoints';

const v = (x: number, y: number, z: number): Vec3Like => ({ x, y, z });
const GROUPS = Object.keys(TRAINING_ENCOUNTER_AREA.groups);

// ── 預算分配 ───────────────────────────────────────────

describe('遭遇戰資料與預算分配', () => {
  it('5 場遭遇戰都合法、涵蓋三種強度；生成點群組都存在；最大規模是堡壘圍攻', () => {
    expect(ENCOUNTERS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(ENCOUNTERS.map((e) => e.id)).size).toBe(ENCOUNTERS.length);
    expect(new Set(ENCOUNTERS.map((e) => e.intensity))).toEqual(new Set(['low', 'mid', 'high']));
    for (const e of ENCOUNTERS) expect(validateEncounter(e, GROUPS), e.id).toEqual([]);
    const biggest = [...ENCOUNTERS].sort((a, b) => b.budget - a.budget)[0]!;
    expect(biggest.id).toBe('siege');
    expect(encounterById('siege')).toBe(biggest);
    expect(encounterById('nope')).toBeNull();
    // 驗證能抓到錯誤。
    const bad: EncounterDef = {
      ...biggest,
      id: 'bad',
      budget: 0,
      waves: [{ composition: { pool: [['nobody', 1]] }, trigger: 'killPercent', value: 2, spawnPoints: ['mars'], method: 'warp', share: 1.5 }],
    };
    const errors = validateEncounter(bad, GROUPS);
    expect(errors.length).toBeGreaterThanOrEqual(5);
  });

  it('各波比例：指定的照用、沒有指定的平分剩下的、總和 > 1 時等比縮小', () => {
    expect(waveShares([{ share: 0.5 }, {}, {}])).toEqual([0.5, 0.25, 0.25]);
    expect(waveShares([{}, {}])).toEqual([0.5, 0.5]);
    const s = waveShares([{ share: 0.8 }, { share: 0.8 }]);
    expect(s[0]).toBeCloseTo(0.5, 9);
    expect(s[1]).toBeCloseTo(0.5, 9);
    expect(waveShares([{ share: 1 }, {}])).toEqual([1, 0]);
  });

  it('預算：固定成員一定在；pool 只在預算內填入；總預算隨難度增加；精英成本 = 威脅 × 精英倍率', () => {
    for (const def of ENCOUNTERS) {
      for (let d = 0; d < ENEMY_DIFFICULTY.tiers.length; d++) {
        for (let seed = 1; seed <= 12; seed++) {
          const plan = planEncounter(def, d, seed);
          expect(plan.budget).toBeCloseTo(def.budget * ENEMY_DIFFICULTY.tiers[d]!.budget, 9);
          let total = 0;
          for (const w of plan.waves) {
            expect(w.spawns.length, `${def.id} 第 ${w.index + 1} 波`).toBeGreaterThan(0);
            // 固定成員都在。
            for (const [id, n] of w.def.composition.members ?? []) expect(w.spawns.filter((s) => s.defId === id && s.from === 'members').length).toBe(n);
            const members = w.spawns.filter((s) => s.from === 'members').reduce((a, s) => a + enemyThreat(s.defId), 0);
            const forced = w.def.elites ?? 0;
            // 沒有固定成員與強制精英時不超支；有的話只有它們能超支。
            if (members === 0 && forced === 0) expect(w.cost).toBeLessThanOrEqual(w.budget + 1e-6);
            for (const s of w.spawns) {
              const base = enemyThreat(s.defId);
              if (s.elite) expect(s.cost).toBeCloseTo(base * eliteCostMult(s.elite.length), 9);
              else expect(s.cost).toBe(base);
            }
            const cost = w.spawns.reduce((a, s) => a + s.cost, 0);
            expect(cost).toBeCloseTo(w.cost, 6);
            total += cost;
          }
          expect(plan.totalCost).toBeCloseTo(total, 6);
          expect(plan.enemies).toBe(plan.waves.reduce((a, w) => a + w.spawns.length, 0));
        }
      }
    }
    // 難度越高總威脅越高（精英較貴，敵人數不一定更多）。
    const cost = (d: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 40; seed++) n += planEncounter(encounterById('swarm')!, d, seed).totalCost;
      return n;
    };
    expect(cost(3)).toBeGreaterThan(cost(0) * 1.3);
  });

  it('精英：強制精英數一定達到；詞綴數在難度表範圍內、組合合法；蟎雷與砲台不會成為精英；難度越高精英越多', () => {
    for (const def of ENCOUNTERS) {
      for (let d = 0; d < ENEMY_DIFFICULTY.tiers.length; d++) {
        const tier = ENEMY_DIFFICULTY.tiers[d]!;
        for (let seed = 1; seed <= 10; seed++) {
          const plan = planEncounter(def, d, seed);
          for (const w of plan.waves) {
            const elites = w.spawns.filter((s) => s.elite);
            expect(elites.length, `${def.id} d${d} s${seed} 第 ${w.index + 1} 波`).toBeGreaterThanOrEqual(Math.min(w.def.elites ?? 0, w.spawns.filter((s) => eliteEligible(enemyDefById(s.defId)!)).length));
            for (const s of elites) {
              const ed = enemyDefById(s.defId)!;
              expect(eliteEligible(ed)).toBe(true);
              expect(s.elite!.length).toBeGreaterThanOrEqual(Math.min(tier.eliteAffixMin, 3));
              expect(s.elite!.length).toBeLessThanOrEqual(tier.eliteAffixMax);
              expect(validAffixSet(s.elite!, ed), `${s.defId} ${s.elite!.join(',')}`).toBe(true);
            }
          }
        }
      }
    }
    const elites = (d: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 60; seed++) n += planEncounter(encounterById('outpost')!, d, seed).elites;
      return n;
    };
    expect(elites(3)).toBeGreaterThan(elites(0) * 2);
    expect(eliteEligible(MITE)).toBe(false);
    expect(eliteEligible(WEAVER_TURRET)).toBe(false);
  });

  it('種子重現：同樣的遭遇戰、難度、種子 → 完全相同的分配；不同種子通常不同', () => {
    for (const def of ENCOUNTERS) {
      const a = planEncounter(def, 2, 777);
      const b = planEncounter(def, 2, 777);
      expect(JSON.stringify(a.waves.map((w) => w.spawns))).toBe(JSON.stringify(b.waves.map((w) => w.spawns)));
    }
    const sig = (seed: number): string => JSON.stringify(planEncounter(encounterById('swarm')!, 1, seed).waves.map((w) => w.spawns));
    const distinct = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(sig));
    expect(distinct.size).toBeGreaterThan(4);
  });
});

// ── 導演 ───────────────────────────────────────────────

interface SimResult {
  director: Director;
  releases: { t: number; phase: string }[];
  waves: { index: number; t: number }[];
  phases: { phase: string; t: number }[];
  kills: { t: number; wave: number }[];
  cleared: number;
  maxOverCap: number;
}

/** 假的生成器：預警 1 s 後出現；每 killEvery 秒擊毀最早出現的敵人（killFrom 秒後才開始）；玩家每秒受傷 dps。 */
function simulate(def: EncounterDef, seconds: number, o: { difficulty?: number; seed?: number; killEvery?: number; killFrom?: number; dps?: number; failFirst?: number } = {}): SimResult {
  const plan = planEncounter(def, o.difficulty ?? 0, o.seed ?? 5);
  const pending: { s: DirectorSpawn; t: number }[] = [];
  const alive: DirectorSpawn[] = [];
  const r: SimResult = { director: null as unknown as Director, releases: [], waves: [], phases: [], kills: [], cleared: -1, maxOverCap: 0 };
  let fails = o.failFirst ?? 0;
  let id = 0;
  const host: DirectorHost = {
    release: (s) => {
      if (fails > 0) {
        fails--;
        return false;
      }
      pending.push({ s, t: 1 });
      r.releases.push({ t: d.time, phase: d.phase });
      return true;
    },
    onWave: (index) => r.waves.push({ index, t: d.time }),
    onPhase: (phase) => r.phases.push({ phase, t: d.time }),
    onCleared: () => (r.cleared = d.time),
  };
  const d = new Director(plan, host);
  r.director = d;
  const dt = 1 / 30;
  let killTimer = o.killFrom ?? 0;
  for (let i = 0; i < seconds / dt && r.cleared < 0; i++) {
    for (let k = pending.length - 1; k >= 0; k--) {
      const p = pending[k]!;
      p.t -= dt;
      if (p.t > 0) continue;
      pending.splice(k, 1);
      d.onSpawned(p.s, `e${id++}`);
      alive.push(p.s);
    }
    if (o.killEvery !== undefined) {
      killTimer -= dt;
      if (killTimer <= 0 && alive.length > 0) {
        const s = alive.shift()!;
        d.onKilled(s.enemyId);
        r.kills.push({ t: d.time, wave: s.wave });
        killTimer = o.killEvery;
      }
    }
    if (o.dps) d.onPlayerDamaged(o.dps * dt);
    d.update(dt);
    // 壓力上限：超過上限只可能是「場上只有一個」的情況。
    const active = d.spawns.filter((s) => s.state === 'released' || s.state === 'alive').length;
    if (active > 1) r.maxOverCap = Math.max(r.maxOverCap, d.pressure - d.cap);
  }
  return r;
}

const testDef = (intensity: 'low' | 'mid' | 'high', waves: EncounterDef['waves'], budget = 20): EncounterDef => ({
  id: `test-${intensity}`,
  name: '測試',
  description: '',
  intensity,
  budget,
  waves,
  rewards: { source: 'enemy', rolls: 1 },
});

describe('遭遇戰導演', () => {
  it('波次觸發：start 立即、timer 在上一波開始後 value 秒、killPercent 等之前各波擊毀到比例（且清空一波後先喘息）', () => {
    const def = testDef('low', [
      { composition: { members: [['stinger', 2]] }, trigger: 'start', value: 0, spawnPoints: [], method: 'warp', share: 0.3 },
      { composition: { members: [['stinger', 1]] }, trigger: 'timer', value: 5, spawnPoints: [], method: 'pod', share: 0.3 },
      { composition: { members: [['stinger', 1]] }, trigger: 'killPercent', value: 1, spawnPoints: [], method: 'warp', share: 0.4 },
    ]);
    // 不擊毀：第 3 波永遠不開始。
    const idle = simulate(def, 30);
    expect(idle.waves.map((w) => w.index)).toEqual([0, 1]);
    expect(idle.waves[0]!.t).toBeLessThan(0.1);
    expect(idle.waves[1]!.t).toBeGreaterThanOrEqual(5 - 1e-6);
    expect(idle.waves[1]!.t).toBeLessThan(5.2);
    expect(idle.cleared).toBe(-1);
    // 7 秒後開始每 0.5 秒擊毀一個：前兩波清空後喘息 ≥ waveRest 秒，才開始第 3 波。
    const run = simulate(def, 60, { killEvery: 0.5, killFrom: 7 });
    expect(run.waves.map((w) => w.index)).toEqual([0, 1, 2]);
    const lastEarly = Math.max(...run.kills.filter((k) => k.wave < 2).map((k) => k.t));
    expect(run.waves[2]!.t - lastEarly).toBeGreaterThanOrEqual(DIRECTOR_PROFILES.low.waveRest - 1e-6);
    expect(run.phases.some((p) => p.phase === 'relax')).toBe(true);
    expect(run.cleared).toBeGreaterThan(0);
    expect(run.director.stats.killed).toBe(4);
  });

  it('壓力上限：場上 + 預警中的威脅值不超過上限（只有場上沒有敵人時才放行一個超過上限的）', () => {
    for (const k of ['low', 'mid', 'high'] as const) {
      const def = testDef(k, [{ composition: { members: [['bulwark', 1]], pool: [['sentinel', 2], ['stinger', 2], ['hound', 1]] }, trigger: 'start', value: 0, spawnPoints: [], method: 'warp' }], 60);
      const r = simulate(def, 200, { killEvery: 1.2, dps: 5 });
      expect(r.maxOverCap, k).toBeLessThanOrEqual(1e-6);
      expect(r.director.stats.maxPressure).toBeLessThanOrEqual(r.director.cap + 1e-6);
      expect(r.cleared, k).toBeGreaterThan(0);
    }
  });

  it('三種強度的節奏不同：高強度同時的敵人更多、喘息更短；持續受傷時進入高峰 → 喘息（喘息中不放出新的敵人）', () => {
    const results = (['low', 'mid', 'high'] as const).map((k) => {
      const def = testDef(k, [{ composition: { pool: [['stinger', 1]] }, trigger: 'start', value: 0, spawnPoints: [], method: 'warp' }], 50);
      return simulate(def, 400, { killEvery: 1.5, dps: 20 });
    });
    const [low, mid, high] = results as [SimResult, SimResult, SimResult];
    expect(high.director.stats.maxAlive).toBeGreaterThan(mid.director.stats.maxAlive);
    expect(mid.director.stats.maxAlive).toBeGreaterThan(low.director.stats.maxAlive);
    for (const r of results) {
      expect(r.director.stats.peaks).toBeGreaterThanOrEqual(1);
      expect(r.director.stats.rests).toBeGreaterThanOrEqual(1);
      // 每次放出時都不在喘息中。
      expect(r.releases.every((x) => x.phase !== 'relax')).toBe(true);
      // 喘息至少 minRest 秒。
      const pr = r.director.profile;
      for (let i = 0; i < r.phases.length; i++) {
        if (r.phases[i]!.phase !== 'relax') continue;
        const next = r.phases.slice(i + 1).find((p) => p.phase !== 'relax');
        if (next) expect(next.t - r.phases[i]!.t).toBeGreaterThanOrEqual(Math.min(pr.minRest, pr.maxRest) - 0.05);
      }
      expect(r.cleared).toBeGreaterThan(0);
    }
    // 高強度比低強度更快打完同樣的預算。
    expect(high.cleared).toBeLessThan(low.cleared);
    // 強度歷史在 0..1。
    for (const r of results) for (const h of r.director.history) expect(h.intensity).toBeGreaterThanOrEqual(0), expect(h.intensity).toBeLessThanOrEqual(1);
  });

  it('生成被拒絕時稍後再試；分裂子體計入壓力、擊毀前不算完成；同一個種子節奏完全相同', () => {
    const def = testDef('mid', [{ composition: { members: [['sentinel', 2]] }, trigger: 'start', value: 0, spawnPoints: [], method: 'warp' }], 4);
    const r = simulate(def, 30, { failFirst: 5, killEvery: 1 });
    expect(r.director.stats.failed).toBe(5);
    expect(r.cleared).toBeGreaterThan(0);
    // 分裂子體。
    const plan = planEncounter(def, 0, 1);
    const host: DirectorHost = { release: () => true };
    const d = new Director(plan, host);
    d.update(0.1);
    const first = d.spawns.find((s) => s.state === 'released')!;
    d.onSpawned(first, 'a');
    const before = d.pressure;
    d.addExtra('child', enemyThreat('sentinel'));
    expect(d.pressure).toBeCloseTo(before + enemyThreat('sentinel') * 0.5, 9);
    expect(d.owns('child')).toBe(true);
    expect(d.remaining).toBeGreaterThanOrEqual(2);
    // 同一個種子 → 同樣的節奏。
    const a = simulate(encounterById('assault')!, 120, { seed: 9, killEvery: 0.9, dps: 8 });
    const b = simulate(encounterById('assault')!, 120, { seed: 9, killEvery: 0.9, dps: 8 });
    expect(JSON.stringify(a.director.history)).toBe(JSON.stringify(b.director.history));
    expect(a.releases).toEqual(b.releases);
  });
});

// ── 安全生成點（純函式） ───────────────────────────────

describe('安全生成點', () => {
  const area: SpawnArea = { id: 't', y: 0, flyHeight: [6, 8], center: [0, 0], groups: { front: [[0, -10]], far: [[0, -30]], behind: [[0, 10]], close: [[0, 2]] } };
  const player: SpawnViewer = { eye: v(0, 1.6, 0), feet: v(0, 0, 0), yaw: 0 };
  const rules = { ...SPAWN_RULES, jitter: 0 };
  const env = (los: boolean): SpawnEnv => ({ player, lineOfSight: () => los, snapGround: () => true, clearAir: () => true, reserved: [] });

  it('視野內（看得到）的點不用；背後的點可以；離玩家 < 3 m 的點不用', () => {
    const out = v(0, 0, 0);
    const rng = new Rng(1);
    expect(pickSpawnPoint(rng, area, ['front'], false, 0.5, env(true), rules, false, out)).toBeNull();
    expect(pickSpawnPoint(rng, area, ['behind'], false, 0.5, env(true), rules, false, out)).toBe('hidden');
    expect(out.z).toBeCloseTo(10, 6);
    expect(pickSpawnPoint(rng, area, ['close'], false, 0.5, env(true), rules, true, out)).toBeNull();
    // 被牆擋住的前方點 = 看不見。
    expect(pickSpawnPoint(rng, area, ['front'], false, 0.5, env(false), rules, false, out)).toBe('hidden');
    // 視野判斷：視角 110°。
    expect(inPlayerView(player, v(0, 0, -10), 110, () => true)).toBe(true);
    expect(inPlayerView(player, v(10, 0, -5), 110, () => true)).toBe(false);
    expect(inPlayerView(player, v(0, 0, -10), 110, () => false)).toBe(false);
  });

  it('可見備案：只有允許時、且至少 visibleMinDistance 外；預警中的點彼此保持距離；空群組 = 全部', () => {
    const out = v(0, 0, 0);
    const rng = new Rng(2);
    expect(pickSpawnPoint(rng, area, ['front'], false, 0.5, env(true), rules, true, out)).toBeNull(); // 10 m < 18 m
    expect(pickSpawnPoint(rng, area, ['far'], false, 0.5, env(true), rules, false, out)).toBeNull();
    expect(pickSpawnPoint(rng, area, ['far'], false, 0.5, env(true), rules, true, out)).toBe('visible');
    const e = env(true);
    e.reserved = [v(0, 0, 10)];
    expect(pickSpawnPoint(rng, area, ['behind'], false, 0.5, e, rules, false, out)).toBeNull();
    expect(areaPoints(area, []).length).toBe(4);
    expect(areaPoints(area, ['nope']).length).toBe(4);
    // 飛行：高度在飛行範圍內。
    expect(pickSpawnPoint(rng, area, ['behind'], true, 0.5, env(true), rules, false, out)).toBe('hidden');
    expect(out.y).toBeGreaterThanOrEqual(6);
    expect(out.y).toBeLessThanOrEqual(8);
  });
});

// ── 精英詞綴（純資料） ─────────────────────────────────

describe('精英詞綴', () => {
  it('9 種詞綴；抽 1–3 個不重複、適用；傳送只給地面敵人、堡壘不分裂不傳送；同一個亂數 → 同一組', () => {
    expect(ELITE_AFFIX_IDS).toHaveLength(9);
    const rng = new Rng(42);
    for (const def of [SENTINEL, HOUND, STINGER, BULWARK]) {
      for (let i = 0; i < 300; i++) {
        const n = rng.int(1, 3);
        const set = rollEliteAffixes(rng, def, n);
        expect(set.length).toBe(n);
        expect(validAffixSet(set, def), `${def.id} ${set.join(',')}`).toBe(true);
      }
    }
    expect(affixAllowed('blink', STINGER)).toBe(false);
    expect(affixAllowed('blink', HOUND)).toBe(true);
    expect(affixAllowed('splitter', BULWARK)).toBe(false);
    expect(affixAllowed('blink', BULWARK)).toBe(false);
    expect(validAffixSet(['swift', 'swift'], SENTINEL)).toBe(false);
    expect(validAffixSet([], SENTINEL)).toBe(false);
    expect(validAffixSet(['swift', 'armored', 'regen', 'emp'], SENTINEL)).toBe(false);
    expect(rollEliteAffixes(new Rng(7), SENTINEL, 3)).toEqual(rollEliteAffixes(new Rng(7), SENTINEL, 3));
    // 詞綴越多成本越高。
    expect(eliteCostMult(3)).toBeGreaterThan(eliteCostMult(1));
  });

  it('精英掉落次數：1 個詞綴固定 1 次；3 個詞綴 1–3 次、平均約 1 + 2 × 機率', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 50; i++) expect(eliteLootRolls(rng, 1)).toBe(1);
    let sum = 0;
    for (let i = 0; i < 4000; i++) {
      const n = eliteLootRolls(rng, 3);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(3);
      sum += n;
    }
    expect(sum / 4000).toBeCloseTo(1 + 2 * ELITE_CONFIG.extraRollChancePerAffix, 1);
  });

  it('色環亮度定標（M2-00）：每個詞綴色 ≥ GLOW_TARGET；深色外緣夠暗；顏色彼此分得開（色相差 ≥ 18° 或飽和度差 ≥ 0.3）', () => {
    for (const id of ELITE_AFFIX_IDS) {
      const c = ELITE_AFFIXES[id].color;
      expect(glowLuminance(c, calibratedGlow(c, ELITE_VISUAL_STYLE.intensity)), id).toBeGreaterThanOrEqual(GLOW_TARGET - 1e-6);
    }
    for (const profile of [DAYLIGHT_LOOK, NIGHT_LOOK]) expect(glowLuminance(ELITE_VISUAL_STYLE.rimColor, 1)).toBeLessThan(profile.post.bloomThreshold * 0.1);
    expect(ELITE_VISUAL_STYLE.rimAlpha).toBeGreaterThanOrEqual(0.6);
    const hsl = ELITE_AFFIX_IDS.map((id) => new THREE.Color(ELITE_AFFIXES[id].color).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace));
    for (let i = 0; i < hsl.length; i++) {
      for (let j = i + 1; j < hsl.length; j++) {
        let dh = Math.abs(hsl[i]!.h - hsl[j]!.h) * 360;
        dh = Math.min(dh, 360 - dh);
        const ds = Math.abs(hsl[i]!.s - hsl[j]!.s);
        expect(dh >= 18 || ds >= 0.3, `${ELITE_AFFIX_IDS[i]} / ${ELITE_AFFIX_IDS[j]}`).toBe(true);
      }
    }
  });

  it('難度表：等級加成、精英比例、詞綴數、預算與壓力倍率都隨階級遞增', () => {
    const t = ENEMY_DIFFICULTY.tiers;
    for (let i = 1; i < t.length; i++) {
      expect(t[i]!.levelBonus).toBeGreaterThan(t[i - 1]!.levelBonus);
      expect(t[i]!.eliteChance).toBeGreaterThan(t[i - 1]!.eliteChance);
      expect(t[i]!.eliteAffixMax).toBeGreaterThanOrEqual(t[i - 1]!.eliteAffixMax);
      expect(t[i]!.budget).toBeGreaterThan(t[i - 1]!.budget);
      expect(t[i]!.pressure).toBeGreaterThan(t[i - 1]!.pressure);
    }
    expect(difficultyTier(99)).toBe(t[t.length - 1]);
    expect(difficultyTier(-1)).toBe(t[0]);
  });
});

// ── 電磁脈衝 ───────────────────────────────────────────

describe('電磁脈衝（Dash 停止回充）', () => {
  it('被帶電磁脈衝的精英打到 → dashRechargeRate × 0（玩家數值 buff 層）2 秒；反射與死亡爆炸、被擋下的不觸發', () => {
    const bus = new EventBus<GameEvents>();
    const stats = createPlayerStats({ movement: defaultMovementConfig() });
    const elites = new Map<string, EliteAffixId[]>([['enemy-1', ['emp']], ['enemy-2', ['swift']]]);
    const manager = {
      get: (id: string) => {
        const a = elites.get(id);
        return a ? { elite: { has: (x: EliteAffixId) => a.includes(x) } } : null;
      },
      onEliteEvent: () => {},
    } as unknown as EnemyManager;
    const fx = new EliteEffects({ bus, manager, stats });
    const empEvents: number[] = [];
    bus.on('player:emp', (e) => empEvents.push(e.duration));
    const hit = (source: string, weaponId: string, blocked = false): void => {
      bus.emit('player:damaged', { amount: 10, shieldDamage: 10, healthDamage: 0, shield: 50, health: 100, shieldBroken: false, blocked, dir: v(0, 0, 1), sourcePos: v(0, 0, 0), source, weaponId });
    };
    expect(stats.get('dashRechargeRate')).toBe(1);
    hit('enemy-2', 'sentinel:rifle');
    hit('enemy-1', 'sentinel:reflect');
    hit('enemy-1', 'sentinel:volatile');
    hit('enemy-1', 'sentinel:rifle', true);
    expect(stats.get('dashRechargeRate')).toBe(1);
    hit('enemy-1', 'sentinel:rifle');
    expect(stats.get('dashRechargeRate')).toBe(0);
    expect(stats.hasSource(EMP_SOURCE)).toBe(true);
    expect(empEvents).toEqual([ELITE_BEHAVIOR.emp.duration]);
    // Dash 的回充計時器停住。
    const timer = new ChargeTimer(() => 2, () => 1, () => stats.get('dashRechargeRate'));
    timer.use();
    for (let i = 0; i < 120; i++) {
      timer.update(1 / 120);
      fx.fixedUpdate(1 / 120);
    }
    expect(timer.charges).toBe(1);
    expect(timer.elapsed).toBeCloseTo(0, 6);
    for (let i = 0; i < 150; i++) {
      timer.update(1 / 120);
      fx.fixedUpdate(1 / 120);
    }
    expect(stats.get('dashRechargeRate')).toBe(1);
    expect(timer.elapsed).toBeGreaterThan(0);
    fx.dispose();
  });
});

// ── 需要物理與導航 ────────────────────────────────────

let physics: Physics;
let levels: LevelManager;
let nav: NavWorld;
const scene = new THREE.Scene();

beforeAll(async () => {
  await Physics.init();
  await NavWorld.init();
  physics = new Physics({ bus: new EventBus<GameEvents>() });
  levels = new LevelManager({ physics, scene, bus: new EventBus<GameEvents>() });
  await levels.load(new TrainingGround());
  nav = new NavWorld();
  nav.build(createTrainingGroundData());
});

afterAll(() => {
  nav.dispose();
  levels.dispose();
  physics.dispose();
});

type FakePlayer = TargetPlayerInfo & { feet: Vec3Like; center: Vec3Like; eye: Vec3Like };

function playerAt(x: number, y: number, z: number): FakePlayer {
  return { feet: v(x, y, z), center: v(x, y + 0.9, z), eye: v(x, y + 1.6, z), height: 1.8, radius: 0.4 };
}

function makeManager(o: { player?: FakePlayer | null; invulnerable?: boolean; seed?: number } = {}) {
  const b = new EventBus<GameEvents>();
  const health = new PlayerHealth({ bus: b, config: { ...defaultPlayerHealthConfig(), invulnerable: o.invulnerable ?? true } });
  const state = { player: o.player ?? null };
  const graph = new FlyGraph();
  graph.build(physics, AI_TEST_AREA.min, AI_TEST_AREA.max, 0);
  const loot: { source: DropSource; ctx: EnemyLootContext }[] = [];
  const m = new EnemyManager({
    physics,
    bus: b,
    nav,
    flyGraph: graph,
    getPlayer: () => state.player,
    getPlayerVelocity: () => v(0, 0, 0),
    getPlayerTarget: () => health,
    isPlayerEvading: () => health.evading,
    onDodge: (source, weaponId) => health.dodge(source, weaponId),
    onLoot: (source, _at, ctx) => loot.push({ source, ctx: { ...ctx } }),
    config: { ...AI_CONFIG },
    seed: o.seed ?? 21,
  });
  return { m, b, health, state, loot };
}

function run(m: EnemyManager, seconds: number, each?: (t: number) => void): void {
  const dt = 1 / 120;
  const n = Math.round(seconds * 120);
  for (let i = 0; i < n; i++) {
    m.fixedUpdate(dt);
    physics.step(dt);
    each?.((i + 1) * dt);
  }
}

function shot(amount: number, from: Vec3Like, to: Vec3Like): DamageInfo {
  const info = createDamageInfo();
  info.amount = amount;
  info.source = 'player';
  info.weaponId = 'test';
  info.kind = 'hitscan';
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const l = Math.hypot(dx, dy, dz) || 1;
  info.dir.x = dx / l;
  info.dir.y = dy / l;
  info.dir.z = dz / l;
  info.distance = l;
  info.point.x = to.x;
  info.point.y = to.y;
  info.point.z = to.z;
  return info;
}

describe('訓練場的遭遇戰區域', () => {
  it('所有生成點都在導航網格上（水平誤差 ≤ 1.2 m、地面高度）；終端在 AI 測試區的地板上', () => {
    const out = v(0, 0, 0);
    for (const [g, pts] of Object.entries(TRAINING_ENCOUNTER_AREA.groups)) {
      for (const [x, z] of pts) {
        expect(nav.closestPoint(v(x, g === 'ledge' ? 2.2 : 0, z), out), `${g} (${x}, ${z})`).toBe(true);
        expect(Math.hypot(out.x - x, out.z - z), `${g} (${x}, ${z})`).toBeLessThanOrEqual(1.2);
        expect(Math.abs(out.y - nav.config.cellHeight - (g === 'ledge' ? 2.2 : 0)), `${g} 高度`).toBeLessThan(0.6);
      }
    }
    for (const t of Object.values(ENCOUNTER_TERMINALS)) {
      expect(t.pos[0]).toBeGreaterThan(AI_TEST_AREA.min[0]);
      expect(t.pos[0]).toBeLessThan(AI_TEST_AREA.max[0]);
    }
  });
});

describe('精英（敵人數值與行為）', () => {
  it('數值經 StatAggregator：血量 × 2.4（護盾、機體都乘）、堅甲把機體的一部分轉成護甲、迅捷加速與縮短冷卻、體型變大', () => {
    const { m } = makeManager();
    const base = m.spawn(SENTINEL, v(50, 0, -5), { difficulty: 0 })!;
    const armored = m.spawn(SENTINEL, v(54, 0, -5), { difficulty: 0, elite: ['armored'] })!;
    const swift = m.spawn(HOUND, v(46, 0, -5), { difficulty: 0, elite: ['swift'] })!;
    const hound = m.spawn(HOUND, v(42, 0, -5), { difficulty: 0 })!;
    expect(armored.isElite).toBe(true);
    expect(armored.maxHull).toBeCloseTo(base.maxHull * ELITE_CONFIG.healthMult, 6);
    expect(armored.defense.maxShield).toBeCloseTo(base.defense.maxShield * ELITE_CONFIG.healthMult, 6);
    expect(armored.defense.maxArmor).toBeCloseTo(base.defense.maxArmor * ELITE_CONFIG.healthMult + armored.maxHull * 0.8, 6);
    expect(armored.scale.damage).toBeCloseTo(base.scale.damage * ELITE_CONFIG.damageMult, 6);
    expect(armored.sizeScale).toBeCloseTo(ELITE_CONFIG.sizeScale, 6);
    expect(base.sizeScale).toBe(1);
    expect(armored.getCenter(v(0, 0, 0)).y).toBeGreaterThan(base.getCenter(v(0, 0, 0)).y + 0.05);
    expect(swift.scale.speed).toBeCloseTo(hound.scale.speed * 1.3, 6);
    expect(swift.cooldownScale).toBeCloseTo(hound.cooldownScale * 0.8, 6);
    expect(swift.scale.reaction).toBeLessThan(hound.scale.reaction);
    // 移除來源 → 回到原值（StatAggregator）。
    swift.stats.removeSource('elite:swift');
    expect(swift.scale.speed).toBeCloseTo(hound.scale.speed, 6);
    m.clear();
  });

  it('狂暴：機體 ≤ 50% 時（只一次）傷害、速度提高、冷卻縮短並發出事件', () => {
    const { m, b } = makeManager();
    const e = m.spawn(SENTINEL, v(50, 0, -5), { difficulty: 0, elite: ['berserk'] })!;
    const events: string[] = [];
    b.on('elite:affix', (x) => events.push(`${x.kind}:${x.phase}`));
    const dmg0 = e.scale.damage;
    const c = e.getCenter(v(0, 0, 0));
    e.applyDamage(shot(e.defense.maxShield + e.maxHull * 0.3, v(50, 1, 10), c));
    expect(e.elite!.berserk).toBe(false);
    e.applyDamage(shot(e.maxHull * 0.25, v(50, 1, 10), c));
    expect(e.healthFraction).toBeLessThanOrEqual(0.5);
    expect(e.elite!.berserk).toBe(true);
    expect(e.scale.damage).toBeCloseTo(dmg0 * ELITE_BEHAVIOR.berserk.damageMult, 6);
    e.applyDamage(shot(1, v(50, 1, 10), c));
    expect(events.filter((x) => x === 'berserk:start')).toHaveLength(1);
    m.clear();
  });

  it('再生：停止受傷 delay 秒後回復機體', () => {
    const { m } = makeManager();
    const e = m.spawn(SENTINEL, v(50, 0, -5), { difficulty: 0, elite: ['regen'] })!;
    const c = e.getCenter(v(0, 0, 0));
    e.applyDamage(shot(e.defense.maxShield + e.maxHull * 0.5, v(50, 1, 10), c));
    const hull = e.hull;
    run(m, ELITE_BEHAVIOR.regen.delay - 0.3);
    expect(e.hull).toBeCloseTo(hull, 6);
    run(m, 1.3);
    expect(e.hull).toBeGreaterThan(hull + e.maxHull * ELITE_BEHAVIOR.regen.rate * 0.8);
    m.clear();
  });

  it('反射護盾：展開時受到的傷害 × 0.3，並把 30% 的原始傷害反射給玩家（狀態類傷害，不被 Dash 閃避）', () => {
    const player = playerAt(50, 0, 10);
    const { m, health } = makeManager({ player, invulnerable: false });
    const e = m.spawn(SENTINEL, v(50, 0, -5), { difficulty: 0, elite: ['reflect'] })!;
    run(m, 0.05);
    e.elite!.reflect = 'on';
    e.elite!.reflectTimer = 5;
    const before = health.state.shield + health.state.health;
    const shield = e.defense.shield;
    e.applyDamage(shot(40, player.eye, e.getCenter(v(0, 0, 0))));
    expect(shield - e.defense.shield).toBeCloseTo(40 * ELITE_BEHAVIOR.reflect.damageMult, 4);
    expect(before - (health.state.shield + health.state.health)).toBeCloseTo(40 * ELITE_BEHAVIOR.reflect.fraction, 4);
    expect(m.stats.reflected).toBeCloseTo(12, 4);
    // 收起時正常受傷。
    e.elite!.reflect = 'off';
    const s2 = e.defense.shield;
    e.applyDamage(shot(10, player.eye, e.getCenter(v(0, 0, 0))));
    expect(s2 - e.defense.shield).toBeCloseTo(10, 4);
    m.clear();
  });

  it('反射護盾循環：交戰中 off → warn（預警 ≥ 0.5 s）→ on → off', () => {
    const player = playerAt(50, 0, 6);
    const { m, b } = makeManager({ player });
    const e = m.spawn(SENTINEL, v(50, 0, -6), { difficulty: 0, elite: ['reflect'] })!;
    const log: { phase: string; t: number }[] = [];
    let now = 0;
    b.on('elite:affix', (x) => {
      if (x.kind === 'reflect') log.push({ phase: x.phase, t: now });
    });
    run(m, 16, (t) => {
      now = t;
    });
    const warn = log.find((x) => x.phase === 'warn');
    const start = log.find((x) => x.phase === 'start');
    expect(warn, `log ${JSON.stringify(log)} detected=${e.perception.detected}`).toBeDefined();
    expect(start).toBeDefined();
    expect(start!.t - warn!.t).toBeGreaterThanOrEqual(0.5);
    expect(log.some((x) => x.phase === 'end')).toBe(true);
    m.clear();
  });

  it('飛行菁英靠牆分裂，子體不能卡進實心幾何或穿過薄牆', () => {
    const { m } = makeManager();
    const p = v(56, 70, -5);
    const walls = [-1, 1].map(sign => physics.createStaticCollider(
      RAPIER.ColliderDesc.cuboid(0.2, 3, 4).setTranslation(p.x + sign, p.y, p.z).setCollisionGroups(COLLISION_PRESETS.world)));
    try {
      const enemy = m.spawn(STINGER, p, { difficulty: 2, elite: ['splitter'], tag: 'enc' })!;
      enemy.applyDamage(shot(1e6, v(56, 70, 0), enemy.getCenter(v(0, 0, 0))));
      const children = m.enemies.filter(c => c.splitChild);
      expect(children).toHaveLength(ELITE_BEHAVIOR.splitter.count);
      for (const child of children) {
        expect(Math.abs(child.position.x - p.x)).toBeLessThan(0.8);
        expect(physics.overlap(new RAPIER.Ball(STINGER.movement.radius), child.position, QueryMask.world)).toBe(0);
      }
    } finally {
      m.clear();
      for (const wall of walls) physics.removeCollider(wall);
    }
  });

  it('死亡爆炸：擊毀後在原地留下有地面標記的爆炸（引信 ≥ 0.45 s）；分裂：擊毀後出現 2 個較小、不掉落、不再分裂的子體', () => {
    const { m, b, loot } = makeManager();
    const events: string[] = [];
    b.on('elite:affix', (x) => events.push(`${x.kind}:${x.phase}`));
    const ord: { phase: string; t: number; weaponId: string }[] = [];
    let now = 0;
    b.on('enemy:ordnance', (x) => ord.push({ phase: x.phase, t: now, weaponId: x.weaponId }));
    const vol = m.spawn(SENTINEL, v(50, 0, -5), { difficulty: 0, elite: ['volatile'], tag: 'enc' })!;
    vol.applyDamage(shot(1e6, v(50, 1, 10), vol.getCenter(v(0, 0, 0))));
    expect(m.ordnance.activeCount).toBe(1);
    expect(events).toContain('volatile:warn');
    expect(ord[0]?.weaponId).toBe('sentinel:volatile');
    run(m, 2, (t) => {
      now = t;
    });
    const boom = ord.find((x) => x.phase !== 'launch');
    expect(boom).toBeDefined();
    expect(boom!.t).toBeGreaterThanOrEqual(0.45);
    const sp = m.spawn(SENTINEL, v(56, 0, -5), { difficulty: 0, elite: ['splitter'], tag: 'enc' })!;
    const normal = m.spawn(SENTINEL, v(40, 0, -10), { difficulty: 0 })!;
    const count0 = m.count;
    const loot0 = loot.length;
    sp.applyDamage(shot(1e6, v(56, 1, 10), sp.getCenter(v(0, 0, 0))));
    const children = m.enemies.filter((x) => x.splitChild);
    expect(children).toHaveLength(ELITE_BEHAVIOR.splitter.count);
    expect(m.count).toBe(count0 + children.length);
    for (const c of children) {
      expect(c.isElite).toBe(false);
      expect(c.lootEnabled).toBe(false);
      expect(c.tag).toBe('enc');
      expect(c.maxHull).toBeCloseTo(normal.maxHull * ELITE_BEHAVIOR.splitter.healthMult, 6);
      expect(c.sizeScale).toBeCloseTo(ELITE_BEHAVIOR.splitter.sizeScale, 6);
    }
    expect(events).toContain('split:start');
    const lootAfterSplit = loot.length;
    expect(lootAfterSplit).toBeGreaterThan(loot0); // 主體（精英）掉落
    for (const c of children) c.applyDamage(shot(1e6, v(56, 1, 10), c.getCenter(v(0, 0, 0))));
    expect(m.enemies.filter((x) => x.splitChild && x.alive)).toHaveLength(0);
    expect(loot.length).toBe(lootAfterSplit); // 子體不掉落
    expect(m.enemies.filter((x) => x.alive).length).toBe(1); // 只剩一般哨兵
    m.clear();
  });

  it('傳送：落點在導航網格上、看得到玩家、離玩家 ≥ 5 m；交戰中會先預警再傳送', () => {
    const player = playerAt(50, 0, 8);
    const { m, b } = makeManager({ player });
    const e = m.spawn(HOUND, v(50, 0, -8), { difficulty: 0, elite: ['blink'] })!;
    run(m, 0.05);
    const out = v(0, 0, 0);
    let ok = 0;
    for (let i = 0; i < 20; i++) {
      if (!e.elite!.pickBlinkTarget(out)) continue;
      ok++;
      const d = Math.hypot(out.x - player.feet.x, out.z - player.feet.z);
      expect(d).toBeGreaterThanOrEqual(ELITE_BEHAVIOR.blink.minPlayerDistance - 1e-6);
      expect(d).toBeLessThanOrEqual(ELITE_BEHAVIOR.blink.distMax + 1.6);
      expect(m.lineOfSight(v(out.x, out.y + HOUND.perception.eyeHeight * e.sizeScale, out.z), player.eye)).toBe(true);
      const snap = v(0, 0, 0);
      expect(nav.closestPoint(out, snap)).toBe(true);
      expect(Math.hypot(snap.x - out.x, snap.z - out.z)).toBeLessThan(0.3);
    }
    expect(ok).toBeGreaterThan(10);
    const log: { phase: string; t: number }[] = [];
    let now = 0;
    b.on('elite:affix', (x) => {
      if (x.kind === 'blink') log.push({ phase: x.phase, t: now });
    });
    run(m, 14, (t) => {
      now = t;
    });
    const warn = log.find((x) => x.phase === 'warn');
    const start = log.find((x) => x.phase === 'start');
    expect(warn, JSON.stringify(log)).toBeDefined();
    expect(start).toBeDefined();
    expect(start!.t - warn!.t).toBeGreaterThanOrEqual(ELITE_BEHAVIOR.blink.warnTime - 0.02);
    expect(m.stats.blinks).toBeGreaterThanOrEqual(1);
    m.clear();
  });

  it('掉落加成：精英固定用「精英」來源（每多一個詞綴可能多一次）；掉落帶難度與等級加成；一般敵人用自己的來源', () => {
    const { m, loot } = makeManager();
    const e = m.spawn(SENTINEL, v(50, 0, -5), { difficulty: 2, elite: ['swift', 'armored', 'regen'] })!;
    e.applyDamage(shot(1e6, v(50, 1, 10), e.getCenter(v(0, 0, 0))));
    expect(loot.length).toBeGreaterThanOrEqual(1);
    expect(loot.length).toBeLessThanOrEqual(3);
    for (const l of loot) {
      expect(l.source).toBe('elite');
      expect(l.ctx.elite).toBe(true);
      expect(l.ctx.difficulty).toBe(2);
      expect(l.ctx.levelBonus).toBe(ENEMY_DIFFICULTY.tiers[2]!.levelBonus);
    }
    loot.length = 0;
    const n = m.spawn(SENTINEL, v(54, 0, -5), { difficulty: 0 })!;
    n.applyDamage(shot(1e6, v(54, 1, 10), n.getCenter(v(0, 0, 0))));
    for (const l of loot) {
      expect(l.source).toBe(SENTINEL.loot);
      expect(l.ctx.elite).toBe(false);
      expect(l.ctx.levelBonus).toBe(0);
    }
    m.clear();
  });
});

describe('EncounterSystem（訓練場跑完一整場）', () => {
  it('生成都有 ≥ 1 秒預警、離玩家 ≥ 3 m、不在視線內（可見備案 ≥ 18 m）；全部擊毀後發放獎勵；強度事件結束時歸零', () => {
    const player = playerAt(50, 0, 21);
    const { m, b } = makeManager({ player, seed: 5 });
    const viewer = { eye: player.eye, feet: player.feet, yaw: 0 };
    const rewards: { rolls: number; difficulty: number }[] = [];
    const sys = new EncounterSystem({
      manager: m,
      bus: b,
      physics,
      getPlayer: () => viewer,
      getArea: () => TRAINING_ENCOUNTER_AREA,
      onReward: (r, _at, ctx) => rewards.push({ rolls: r.rolls, difficulty: ctx.difficulty }),
    });
    let now = 0;
    const warns: { t: number; p: Vec3Like; seen: boolean; dist: number }[] = [];
    const spawns: { t: number; p: Vec3Like }[] = [];
    const intensity: number[] = [];
    const ends: string[] = [];
    b.on('encounter:spawnWarn', (e) => {
      const p = { ...e.position };
      warns.push({ t: now, p, seen: inPlayerView(viewer, p, SPAWN_RULES.viewFovDeg, m.lineOfSight), dist: Math.hypot(p.x - player.feet.x, p.z - player.feet.z) });
    });
    b.on('encounter:spawn', (e) => spawns.push({ t: now, p: { ...e.position } }));
    b.on('encounter:intensity', (e) => intensity.push(e.intensity));
    b.on('encounter:end', (e) => ends.push(e.result));
    const plan = sys.start(encounterById('outpost')!, 1, 4242)!;
    expect(plan).not.toBeNull();
    expect(sys.active).toBe(true);
    const dt = 1 / 120;
    let killTimer = 2;
    for (let i = 0; i < 180 * 120 && sys.active; i++) {
      now = (i + 1) * dt;
      // 玩家慢慢轉頭（30°/s），讓「看不見的點」輪流出現。
      viewer.yaw = (now * Math.PI) / 6;
      sys.fixedUpdate(dt);
      m.fixedUpdate(dt);
      physics.step(dt);
      killTimer -= dt;
      if (killTimer <= 0) {
        killTimer = 0.6;
        const target = m.enemies.find((e) => e.alive && e.tag !== '');
        if (target) target.applyDamage(shot(1e6, player.eye, target.getCenter(v(0, 0, 0))));
      }
    }
    expect(ends).toEqual(['cleared']);
    expect(sys.active).toBe(false);
    expect(rewards).toEqual([{ rolls: encounterById('outpost')!.rewards.rolls, difficulty: 1 }]);
    expect(spawns.length).toBeGreaterThanOrEqual(plan.enemies);
    expect(warns.length).toBe(spawns.length);
    for (let i = 0; i < spawns.length; i++) {
      expect(spawns[i]!.t - warns[i]!.t, `第 ${i} 個`).toBeGreaterThanOrEqual(SPAWN_RULES.warnTime - 1e-6);
      expect(warns[i]!.dist).toBeGreaterThanOrEqual(SPAWN_RULES.minPlayerDistance);
      if (warns[i]!.seen) expect(warns[i]!.dist).toBeGreaterThanOrEqual(SPAWN_RULES.visibleMinDistance - 1e-6);
    }
    expect(sys.stats.hiddenSpawns).toBeGreaterThan(0);
    expect(intensity.length).toBeGreaterThan(10);
    expect(intensity.some((x) => x > 0.2)).toBe(true);
    expect(intensity[intensity.length - 1]).toBe(0);
    expect(sys.last?.kills).toBeGreaterThanOrEqual(plan.enemies);
    sys.dispose();
    m.clear();
  });

  it('停止：移除這場的敵人與預警、不給獎勵；區域不存在時不能開始', () => {
    const player = playerAt(50, 0, 21);
    const { m, b } = makeManager({ player });
    let area: SpawnArea | null = TRAINING_ENCOUNTER_AREA;
    let rewarded = 0;
    const sys = new EncounterSystem({ manager: m, bus: b, physics, getPlayer: () => ({ eye: player.eye, feet: player.feet, yaw: Math.PI }), getArea: () => area, onReward: () => rewarded++ });
    const other = m.spawn(SENTINEL, v(30, 0, -20), { difficulty: 0 })!;
    sys.start(encounterById('siege')!, 3, 1);
    for (let i = 0; i < 6 * 120; i++) {
      sys.fixedUpdate(1 / 120);
      m.fixedUpdate(1 / 120);
      physics.step(1 / 120);
    }
    expect(m.enemies.filter((e) => e.tag !== '').length).toBeGreaterThan(0);
    sys.stop();
    expect(m.enemies.filter((e) => e.tag !== '')).toHaveLength(0);
    expect(m.enemies).toContain(other);
    expect(sys.pending).toHaveLength(0);
    expect(rewarded).toBe(0);
    expect(sys.last?.result).toBe('stopped');
    area = null;
    expect(sys.start(encounterById('outpost')!, 0, 1)).toBeNull();
    sys.dispose();
    m.clear();
  });
});

// 未使用的匯入保護（威脅表包含所有正式敵人）。
describe('威脅表', () => {
  it('每種正式敵人都有威脅值，堡壘最高、蟎雷最低', () => {
    for (const id of ['stinger', 'mite', 'sentinel', 'hound', 'longsight', 'weaver', 'bulwark']) expect(ENEMY_THREAT[id], id).toBeGreaterThan(0);
    expect(Math.max(...Object.values(ENEMY_THREAT))).toBe(ENEMY_THREAT.bulwark);
    expect(Math.min(...Object.values(ENEMY_THREAT))).toBe(ENEMY_THREAT.mite);
  });
});

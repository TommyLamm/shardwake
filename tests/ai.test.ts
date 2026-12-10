// M3-01 AI 框架與導航：狀態機、感知、效用評分、A*、敵人資料驗證（純邏輯）；
// 導航網格（recast-navigation，不需要 SharedArrayBuffer）、地面繞路與跳躍連結、飛行不穿牆、預警時序（60／120／240 Hz）、
// Dash 無敵、敵人受擊與擊毀、思考分頻與活躍上限、決策狀態轉換（需要 Rapier 與訓練場幾何）。
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_CONFIG, AI_PANEL, type AiConfig } from '@/ai/AiConfig';
import { ATTACK_CONFIG, AttackRunner, applySpread, slamFalloff, type AttackEnv, type AttackHost } from '@/ai/attacks';
import { HStateMachine } from '@/ai/brain/StateMachine';
import { flankAngleDeg, rangeFitness, scorePosition, utilityWeights, type PositionFeatures } from '@/ai/brain/utility';
import { attack, validateEnemyDef, type EnemyDef } from '@/ai/EnemyDef';
import { EnemyManager } from '@/ai/EnemyManager';
import { TEST_BRUTE, TEST_ENEMIES, TEST_SKIMMER, TEST_TROOPER } from '@/ai/enemies/testEnemies';
import { FlyingLocomotion, GroundLocomotion, LOCOMOTION_CONFIG } from '@/ai/locomotion';
import { AStar, buildGraph } from '@/ai/nav/astar';
import { FlyGraph } from '@/ai/nav/FlyGraph';
import { NavWorld, type NavBuildReport } from '@/ai/nav/NavMesh';
import { Perception, inViewCone, reactionTimeAt } from '@/ai/perception';
import { spawnInArea } from '@/ai/AiPanel';
import RAPIER from '@dimforge/rapier3d-compat';
import { createDamageInfo, hitboxOf } from '@/combat/Damage';
import { HostileBolts } from '@/combat/HostileBolts';
import { PlayerHealth, defaultPlayerHealthConfig } from '@/combat/PlayerHealth';
import type { TargetPlayerInfo } from '@/combat/targets/TargetManager';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Rng } from '@/core/Rng';
import { MOVEMENT_CONFIG, MOVEMENT_PANEL } from '@/player/MovementConfig';
import { QueryMask } from '@/physics/groups';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { LevelManager } from '@/world/Level';
import { AI_TEST_AREA, TrainingGround, createTrainingGroundData } from '@/world/levels/TrainingGround';

const v = (x: number, y: number, z: number): Vec3Like => ({ x, y, z });

// ── 純邏輯 ─────────────────────────────────────────────

describe('分層狀態機', () => {
  it('轉換時從葉往上 exit 到共同祖先、再往下 enter；update 由根到葉，轉換後不再執行較深的 update', () => {
    const log: string[] = [];
    const ctx = { n: 0 };
    const fsm = new HStateMachine(ctx, [
      { id: 'a', enter: () => log.push('enter a'), exit: () => log.push('exit a'), update: () => log.push('upd a') },
      { id: 'a.1', parent: 'a', enter: () => log.push('enter a.1'), exit: () => log.push('exit a.1'), update: () => log.push('upd a.1') },
      { id: 'a.2', parent: 'a', enter: () => log.push('enter a.2'), exit: () => log.push('exit a.2') },
      { id: 'b', enter: () => log.push('enter b'), update: (c) => c.n++ },
    ]);
    fsm.go('a.1');
    expect(log).toEqual(['enter a', 'enter a.1']);
    log.length = 0;
    fsm.go('a.2');
    expect(log).toEqual(['exit a.1', 'enter a.2']);
    expect(fsm.isIn('a')).toBe(true);
    log.length = 0;
    fsm.go('b');
    expect(log).toEqual(['exit a.2', 'exit a', 'enter b']);
    log.length = 0;
    fsm.go('a.1');
    log.length = 0;
    fsm.update(0.1);
    expect(log).toEqual(['upd a', 'upd a.1']);
    // 父層在 update 中轉換：子層這一輪不執行。
    const fsm2 = new HStateMachine({}, [
      { id: 'p', update: () => fsm2.go('q') },
      { id: 'p.c', parent: 'p', update: () => log.push('不該執行') },
      { id: 'q' },
    ]);
    fsm2.go('p.c');
    log.length = 0;
    fsm2.update(0.1);
    expect(log).toEqual([]);
    expect(fsm2.current).toBe('q');
    expect(() => new HStateMachine({}, [{ id: 'x', parent: 'nope' }])).toThrow();
  });
});

describe('感知', () => {
  const def = TEST_TROOPER.perception;
  it('視野錐：前方在內、背後不在、近距離不論方向；垂直視野', () => {
    const eye = v(0, 1.6, 0);
    expect(inViewCone(eye, 0, v(0, 1.6, -20), def)).toBe(1);
    expect(inViewCone(eye, 0, v(0, 1.6, 20), def)).toBe(0);
    expect(inViewCone(eye, 0, v(0, 1.6, 3), def)).toBe(2);
    expect(inViewCone(eye, 0, v(0, 1.6, -100), def)).toBe(0);
    // yaw = 90°（面向 -X）。
    expect(inViewCone(eye, Math.PI / 2, v(-20, 1.6, 0), def)).toBe(1);
    // 正上方很高：超出垂直視野。
    expect(inViewCone(eye, 0, v(0, 40, -8), def)).toBe(0);
  });

  it('反應時間：近距離 reactionTime、視野邊緣 × farReactionMult；確認時間與思考頻率無關', () => {
    expect(reactionTimeAt(def.closeRange, def)).toBeCloseTo(def.reactionTime, 6);
    expect(reactionTimeAt(def.sightRange, def)).toBeCloseTo(def.reactionTime * def.farReactionMult, 6);
    const times: number[] = [];
    for (const hz of [10, 30]) {
      const p = new Perception(def);
      const senses = { eye: v(0, 1.6, 0), yaw: 0, playerEye: v(0, 1.6, -4), playerCenter: v(0, 0.9, -4), lineOfSight: () => true };
      let t = 0;
      while (!p.detected && t < 5) {
        p.update(1 / hz, senses);
        t += 1 / hz;
      }
      times.push(t);
    }
    for (const t of times) expect(t).toBeGreaterThanOrEqual(def.reactionTime - 1e-6);
    expect(Math.abs(times[0]! - times[1]!)).toBeLessThanOrEqual(0.1 + 1e-6);
  });

  it('沒有視線看不到；記憶到期回到可疑；聽覺；受傷與同伴警報立即確認', () => {
    const p = new Perception(def);
    const blocked = { eye: v(0, 1.6, 0), yaw: 0, playerEye: v(0, 1.6, -10), playerCenter: v(0, 0.9, -10), lineOfSight: () => false };
    for (let i = 0; i < 60; i++) p.update(1 / 30, blocked);
    expect(p.canSee).toBe(false);
    expect(p.detected).toBe(false);
    p.onDamaged(v(3, 1.6, -12));
    expect(p.detected).toBe(true);
    expect(p.lastKnown).toMatchObject({ x: 3, z: -12 });
    let t = 0;
    while (p.detected && t < 30) {
      p.update(0.1, blocked);
      t += 0.1;
    }
    expect(t).toBeGreaterThan(def.memoryTime - 0.11);
    expect(t).toBeLessThan(def.memoryTime + 0.25);
    expect(p.awareness).toBeGreaterThan(0.5);
    const q = new Perception(def);
    expect(q.hear(v(30, 0, 0), 20, v(0, 0, 0))).toBe(false);
    expect(q.hear(v(15, 0, 0), 20, v(0, 0, 0))).toBe(true);
    expect(q.hasHeard).toBe(true);
    expect(q.detected).toBe(false);
    q.shareAlert(v(1, 1, 1));
    expect(q.detected).toBe(true);
  });
});

describe('位置效用評分', () => {
  const base: PositionFeatures = { distToTarget: 15, hasLos: true, covered: false, flankDeg: 0, travel: 5, nearestAlly: 99 };
  it('距離適合度、視線、掩體、側翼、擁擠', () => {
    expect(rangeFitness(15, 10, 20)).toBe(1);
    expect(rangeFitness(5, 10, 20)).toBeCloseTo(0.5, 6);
    expect(rangeFitness(60, 10, 20)).toBe(0);
    const w = utilityWeights('attack', TEST_TROOPER.brain);
    expect(scorePosition(base, w)).toBeGreaterThan(scorePosition({ ...base, distToTarget: 40 }, w));
    expect(scorePosition(base, w)).toBeGreaterThan(scorePosition({ ...base, hasLos: false }, w));
    expect(scorePosition({ ...base, flankDeg: 120 }, w)).toBeGreaterThan(scorePosition(base, w));
    expect(scorePosition({ ...base, nearestAlly: 0.5 }, w)).toBeLessThan(scorePosition(base, w));
    const c = utilityWeights('cover', TEST_TROOPER.brain);
    expect(scorePosition({ ...base, covered: true, hasLos: false }, c)).toBeGreaterThan(scorePosition(base, c));
    const r = utilityWeights('retreat', TEST_TROOPER.brain);
    expect(scorePosition({ ...base, distToTarget: 35, covered: true }, r)).toBeGreaterThan(scorePosition({ ...base, distToTarget: 8 }, r));
    expect(flankAngleDeg(0, 0, 0, 0, -10)).toBeCloseTo(0, 6);
    expect(flankAngleDeg(0, 0, 0, 0, 10)).toBeCloseTo(180, 6);
    expect(flankAngleDeg(0, 0, 0, 10, 0)).toBeCloseTo(90, 6);
  });
});

describe('A* 路點圖', () => {
  it('格狀圖最短路徑；不連通時回傳 0', () => {
    // 5×5 格，中間一行（x = 2）除了 z = 4 都斷開。
    const pos: number[] = [];
    const idx = (x: number, z: number): number => z * 5 + x;
    for (let z = 0; z < 5; z++) for (let x = 0; x < 5; x++) pos.push(x, 0, z);
    const edges: number[] = [];
    for (let z = 0; z < 5; z++)
      for (let x = 0; x < 5; x++) {
        if (x < 4 && !((x === 1 || x === 2) && z < 4)) edges.push(idx(x, z), idx(x + 1, z));
        if (z < 4) edges.push(idx(x, z), idx(x, z + 1));
      }
    const g = buildGraph(new Float32Array(pos), 25, edges);
    const a = new AStar(g);
    const out: number[] = [];
    const n = a.search(idx(0, 0), idx(4, 0), out);
    expect(n).toBe(13); // 往上繞到 z = 4 再下來：4 + 4 + 4 步 + 起點
    expect(out[0]).toBe(idx(0, 0));
    expect(out[n - 1]).toBe(idx(4, 0));
    const g2 = buildGraph(new Float32Array([0, 0, 0, 1, 0, 0, 5, 0, 0]), 3, [0, 1]);
    expect(new AStar(g2).search(0, 2, out)).toBe(0);
  });
});

describe('敵人資料', () => {
  it('測試敵人全部合法；強力攻擊沒有預警或預警太短、雷射鎖定時間不合法時報錯', () => {
    for (const d of TEST_ENEMIES) expect(validateEnemyDef(d, AI_CONFIG), d.id).toEqual([]);
    const bad: EnemyDef = {
      ...TEST_TROOPER,
      id: 'bad',
      attacks: [
        attack({ id: 'big', name: 'big', kind: 'projectile', damage: 40 }),
        attack({ id: 'quick', name: 'quick', kind: 'projectile', damage: 40, telegraph: { kind: 'charge', duration: 0.1, lockTime: 0, color: 0 } }),
        attack({ id: 'laser', name: 'laser', kind: 'projectile', damage: 5, telegraph: { kind: 'laser', duration: 0.5, lockTime: 0.8, color: 0 } }),
        attack({ id: 'slam', name: 'slam', kind: 'slam', damage: 5, radius: 3, telegraph: { kind: 'charge', duration: 0.5, lockTime: 0, color: 0 } }),
      ],
    };
    const errors = validateEnemyDef(bad, AI_CONFIG);
    expect(errors.some((e) => e.includes('big') && e.includes('沒有預警'))).toBe(true);
    expect(errors.some((e) => e.includes('quick') && e.includes('短於'))).toBe(true);
    expect(errors.some((e) => e.includes('laser') && e.includes('鎖定'))).toBe(true);
    expect(errors.some((e) => e.includes('slam') && e.includes('地面'))).toBe(true);
    // 連發的總傷害也算：7 × 3 = 21 < 25（步兵不需要預警）。
    expect(TEST_TROOPER.attacks[0]!.telegraph).toBeNull();
  });

  it('重擊衰減、散布在圓錐內；AI 設定與 Dash 無敵時間在調參面板', () => {
    expect(slamFalloff(0, 5, 0.5)).toBe(1);
    expect(slamFalloff(5, 5, 0.5)).toBeCloseTo(0.5, 6);
    expect(slamFalloff(2.5, 5, 0.5)).toBeCloseTo(0.75, 6);
    const rng = new Rng(3);
    for (let i = 0; i < 200; i++) {
      const d = v(0, 0, -1);
      applySpread(d, 3, rng);
      expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 6);
      expect(Math.acos(-d.z) * (180 / Math.PI)).toBeLessThanOrEqual(3 + 1e-6);
    }
    expect(MOVEMENT_CONFIG.dashInvulnTime).toBe(0.1);
    const dash = MOVEMENT_PANEL.find((f) => f.folder === '移動/Dash');
    expect(dash?.schema).toHaveProperty('dashInvulnTime');
    for (const k of Object.keys(AI_CONFIG) as (keyof AiConfig)[]) expect(AI_PANEL[k], k).toBeDefined();
    expect(AI_CONFIG.nearHz).toBe(30);
    expect(AI_CONFIG.farHz).toBe(10);
  });
});

// ── 需要 Rapier 與訓練場 ────────────────────────────────

let physics: Physics;
let levels: LevelManager;
let nav: NavWorld;
let report: NavBuildReport;
let initWithoutSab = false;
const bus = new EventBus<GameEvents>();
const scene = new THREE.Scene();

beforeAll(async () => {
  await Physics.init();
  // recast-navigation 在沒有 SharedArrayBuffer 的環境也要能初始化（平台 iframe 沒有 cross-origin isolation）。
  const g = globalThis as Record<string, unknown>;
  const sab = g.SharedArrayBuffer;
  delete g.SharedArrayBuffer;
  try {
    await NavWorld.init();
    initWithoutSab = NavWorld.ready && typeof (globalThis as Record<string, unknown>).SharedArrayBuffer === 'undefined';
  } finally {
    g.SharedArrayBuffer = sab;
  }
  physics = new Physics({ bus });
  levels = new LevelManager({ physics, scene, bus });
  await levels.load(new TrainingGround());
  nav = new NavWorld();
  nav.build(createTrainingGroundData()); // 第一次（JIT 暖機）
  report = nav.build(createTrainingGroundData());
});

afterAll(() => {
  nav.dispose();
  levels.dispose();
  physics.dispose();
});

/** 兩點之間（離地 h）沒有世界幾何。 */
function clearLine(a: Vec3Like, b: Vec3Like, h = 0.6): boolean {
  const from = v(a.x, a.y + h, a.z);
  const d = v(b.x - a.x, b.y - a.y, b.z - a.z);
  const len = Math.hypot(d.x, d.y, d.z);
  return len < 1e-4 || physics.raycast(from, d, len, QueryMask.world) === null;
}

describe('導航網格（recast-navigation）', () => {
  it('不需要 SharedArrayBuffer；訓練場生成 < 300 ms 的目標（測試環境上限放寬）、含兩條跳躍連結', () => {
    expect(initWithoutSab).toBe(true);
    expect(report.ok).toBe(true);
    console.info(`[M3-01] 訓練場導航網格：${report.ms.toFixed(0)} ms、輸入 ${report.inputTriangles} 三角形 → ${report.navTriangles} 個導航三角形`);
    // 時間上限放寬到 1.5 s：機器忙碌（例如同時跑 perf）時 Node 的生成時間會倍增；< 300 ms 由 check:browser 的 ai 情境檢查。
    expect(report.ms).toBeLessThan(1500);
    expect(report.navTriangles).toBeGreaterThan(100);
    expect(report.links).toBe(2);
    expect(nav.navMesh!.getTile(0).header()!.offMeshConCount()).toBe(2);
  });

  it('路徑繞過戰區牆，每段都不穿過幾何', () => {
    const out: Vec3Like[] = [];
    const n = nav.findPath(v(52, 0, -26), v(52, 0, -33), out);
    expect(n).toBeGreaterThanOrEqual(3);
    const end = out[n - 1]!;
    expect(Math.hypot(end.x - 52, end.z + 33)).toBeLessThan(0.6);
    for (let i = 1; i < n; i++) expect(clearLine(out[i - 1]!, out[i]!), `段 ${i}`).toBe(true);
  });

  it('跳台頂端只能經由跳躍連結到達（路徑經過連結兩端）', () => {
    const out: Vec3Like[] = [];
    const n = nav.findPath(v(63, 0, -8), v(63, 2.2, -15), out);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(out[n - 1]!.y).toBeGreaterThan(2);
    const usesLink = out.slice(0, n).some((p) => Math.abs(p.z + 10.6) < 0.3) && out.slice(0, n).some((p) => Math.abs(p.z + 12.8) < 0.3);
    expect(usesLink).toBe(true);
  });
});

describe('移動', () => {
  it('地面：5 個代理同時繞過牆走到對面，沒有卡住', () => {
    const agents: GroundLocomotion[] = [];
    for (let i = 0; i < 5; i++) {
      const g = new GroundLocomotion(nav, { radius: 0.45, height: 1.85, acceleration: 16, separationWeight: 2, avoidanceQuality: 2 }, LOCOMOTION_CONFIG);
      expect(g.spawn(v(48 + i * 1.5, 0, -25))).toBe(true);
      expect(g.moveTo(v(50 + i, 0, -33), 4)).toBe(true);
      agents.push(g);
    }
    const dt = 1 / 120;
    for (let s = 0; s < 120 * 12; s++) {
      for (const a of agents) a.preStep();
      nav.crowd!.update(dt);
      for (const a of agents) a.postStep(dt);
    }
    for (const a of agents) {
      expect(a.arrived).toBe(true);
      expect(a.stuck).toBe(false);
      expect(a.position.z).toBeLessThan(-31);
      a.dispose();
    }
  });

  it('地面：經由跳躍連結跳上跳台（有拋物線高度）', () => {
    const g = new GroundLocomotion(nav, { radius: 0.45, height: 1.85, acceleration: 16, separationWeight: 2, avoidanceQuality: 2 }, LOCOMOTION_CONFIG);
    expect(g.spawn(v(63, 0, -7))).toBe(true);
    expect(g.moveTo(v(63, 2.2, -15), 4)).toBe(true);
    let maxArc = 0;
    let onLink = false;
    const dt = 1 / 120;
    for (let s = 0; s < 120 * 8; s++) {
      g.preStep();
      nav.crowd!.update(dt);
      g.postStep(dt);
      maxArc = Math.max(maxArc, g.arcY);
      onLink ||= g.onLink;
    }
    expect(onLink).toBe(true);
    expect(maxArc).toBeGreaterThan(0.5);
    expect(g.position.y).toBeGreaterThan(2.1);
    expect(g.arrived).toBe(true);
    g.dispose();
  });

  it('飛行：路點圖繞過高牆，球形掃掠絕不穿牆', () => {
    const graph = new FlyGraph();
    const r = graph.build(physics, AI_TEST_AREA.min, AI_TEST_AREA.max, 0);
    console.info(`[M3-01] 飛行路點圖：${r.ms.toFixed(0)} ms、${r.nodes} 個路點、${r.edges} 條邊`);
    expect(r.nodes).toBeGreaterThan(50);
    const fly = new FlyingLocomotion({ radius: 0.6, acceleration: 14, flyHeightMin: 1.5, flyHeightMax: 3 }, LOCOMOTION_CONFIG);
    // 牆（高 4 m）前後，飛行高度 2 m：直線被擋，必須繞。
    fly.spawn(v(52, 2, -26));
    const ctx = { physics, graph, flyers: [fly], time: 0 };
    fly.refine(physics);
    expect(fly.moveToWith(ctx, v(52, 2, -33), 9)).toBe(true);
    const ball = new RAPIER.Ball(0.55);
    const dt = 1 / 120;
    let inside = 0;
    for (let s = 0; s < 120 * 15 && !fly.arrived; s++) {
      if (s % 4 === 0) fly.refine(physics);
      fly.step(dt, ctx);
      if (physics.overlap(ball, fly.position, QueryMask.world, undefined, null, 1) > 0) inside++;
      // 這一步的位移線段不穿過幾何。
      expect(clearLine(fly.previous, fly.position, 0)).toBe(true);
    }
    expect(inside).toBe(0);
    expect(fly.arrived).toBe(true);
    expect(fly.position.z).toBeLessThan(-31);
  });
});

// ── 預警時序 ───────────────────────────────────────────

interface FakeHostState {
  canStart: boolean;
  cancel: boolean;
}

function makeHost(def: EnemyDef, pos: Vec3Like, st: FakeHostState, rng = new Rng(7)): AttackHost {
  return {
    id: 'e1',
    def,
    rng,
    position: pos,
    get canStartAttack() {
      return st.canStart;
    },
    get mustCancel() {
      return st.cancel;
    },
    targetDistance: 3,
    muzzle: (a, out) => {
      out.x = pos.x + a.muzzle[0];
      out.y = pos.y + a.muzzle[1];
      out.z = pos.z + a.muzzle[2];
      return out;
    },
    facingError: () => 0,
  };
}

function makeEnv(feet: Vec3Like, target: PlayerHealth | null, bolts: HostileBolts, b: EventBus<GameEvents>): AttackEnv {
  return {
    physics,
    bolts,
    bus: b,
    player: { feet, center: v(feet.x, feet.y + 0.9, feet.z), velocity: v(0, 0, 0), target },
    config: ATTACK_CONFIG,
  };
}

describe('預警時序（與更新率無關）', () => {
  const slamOnly: EnemyDef = { ...TEST_BRUTE, attacks: [TEST_BRUTE.attacks[0]!] };
  const laserOnly: EnemyDef = { ...TEST_BRUTE, attacks: [{ ...TEST_BRUTE.attacks[1]!, rangeMin: 0 }] };
  const slam = slamOnly.attacks[0]!;

  for (const hz of [60, 120, 240]) {
    it(`${hz} Hz：地面重擊在預警 ${slam.telegraph!.duration} s 後出手；範圍內受傷、跳起躲過`, () => {
      const b = new EventBus<GameEvents>();
      const events: { phase: string; t: number }[] = [];
      let time = 0;
      b.on('enemy:telegraph', (e) => events.push({ phase: e.phase, t: time }));
      const health = new PlayerHealth({ bus: b, config: defaultPlayerHealthConfig() });
      const bolts = new HostileBolts({ physics, bus: b });
      const pos = v(40, 0, -12);
      const st = { canStart: true, cancel: false };
      const host = makeHost(slamOnly, pos, st);
      const runner = new AttackRunner(slamOnly);
      const feet = v(42, 0, -12);
      const env = makeEnv(feet, health, bolts, b);
      const dt = 1 / hz;
      const before = health.state.shield + health.state.health;
      while (runner.stats.released === 0 && time < 3) {
        runner.step(dt, host, env);
        time += dt;
        if (runner.phase === 'windup') st.canStart = false;
      }
      const start = events.find((e) => e.phase === 'start')!;
      const release = events.find((e) => e.phase === 'release')!;
      expect(release.t - start.t).toBeGreaterThanOrEqual(slam.telegraph!.duration - 1e-9);
      expect(release.t - start.t).toBeLessThanOrEqual(slam.telegraph!.duration + dt + 1e-9);
      const dealt = before - (health.state.shield + health.state.health);
      expect(dealt).toBeCloseTo(slam.damage * slamFalloff(2, slam.radius, slam.edgeMult), 4);
      // 冷卻好之後再來一次，這次玩家在空中（腳底 1.5 m）：躲過。
      const runner2 = new AttackRunner(slamOnly);
      st.canStart = true;
      feet.y = 1.5;
      const hp = health.state.shield + health.state.health;
      for (let s = 0; s < hz * 2 && runner2.stats.released === 0; s++) runner2.step(dt, host, env);
      expect(runner2.stats.released).toBe(1);
      expect(runner2.stats.slamHits).toBe(0);
      expect(health.state.shield + health.state.health).toBe(hp);
    });
  }

  it('雷射：在出手前 lockTime 秒鎖定，之後不再追蹤；凍結或死亡中止預警（不出手）', () => {
    const b = new EventBus<GameEvents>();
    const phases: { phase: string; t: number }[] = [];
    let time = 0;
    b.on('enemy:telegraph', (e) => phases.push({ phase: e.phase, t: time }));
    const bolts = new HostileBolts({ physics, bus: b });
    const st = { canStart: true, cancel: false };
    const host = makeHost(laserOnly, v(40, 0, -12), st);
    const runner = new AttackRunner(laserOnly);
    const feet = v(40, 0, -20);
    const env = makeEnv(feet, null, bolts, b);
    const dt = 1 / 120;
    let lockAim = 0;
    while (runner.stats.released === 0 && time < 3) {
      runner.step(dt, host, env);
      time += dt;
      if (runner.phase === 'windup') st.canStart = false;
      if (runner.locked && lockAim === 0) lockAim = runner.aim.x;
      // 玩家一直往右移動：鎖定後瞄準點不跟。
      feet.x += 6 * dt;
      (env.player!.center as Vec3Like).x = feet.x;
    }
    const t = laserOnly.attacks[0]!.telegraph!;
    const lock = phases.find((p) => p.phase === 'lock')!;
    const release = phases.find((p) => p.phase === 'release')!;
    expect(release.t - lock.t).toBeGreaterThanOrEqual(t.lockTime - dt - 1e-9);
    expect(release.t - lock.t).toBeLessThanOrEqual(t.lockTime + dt + 1e-9);
    expect(runner.aim.x).toBeCloseTo(lockAim, 6);
    expect(bolts.stats.spawned).toBe(1);
    // 中止：預警中凍結。
    const r2 = new AttackRunner(laserOnly);
    st.canStart = true;
    for (let s = 0; s < 30; s++) {
      r2.step(dt, host, env);
      if (r2.phase === 'windup') st.canStart = false;
    }
    expect(r2.phase).toBe('windup');
    st.cancel = true;
    r2.step(dt, host, env);
    expect(r2.phase).toBe('idle');
    expect(r2.stats.cancelled).toBe(1);
    expect(r2.stats.released).toBe(0);
    expect(phases.some((p) => p.phase === 'cancel')).toBe(true);
  });

  it('蓄能彈：蓄力 0.4 s 後射出投射物', () => {
    const b = new EventBus<GameEvents>();
    const bolts = new HostileBolts({ physics, bus: b });
    const st = { canStart: true, cancel: false };
    const host = makeHost(TEST_SKIMMER, v(40, 6, -12), st);
    const runner = new AttackRunner(TEST_SKIMMER);
    const env = makeEnv(v(40, 0, -30), null, bolts, b);
    const dt = 1 / 120;
    let steps = 0;
    while (bolts.stats.spawned === 0 && steps < 240) {
      runner.step(dt, host, env);
      steps++;
    }
    expect(steps * dt).toBeGreaterThanOrEqual(0.4 - 1e-9);
    expect(steps * dt).toBeLessThanOrEqual(0.4 + dt * 2);
  });
});

describe('Dash 無敵', () => {
  it('閃避中投射物與範圍傷害躲過（發 player:dodged），時間到後恢復受傷；投射物穿過玩家', () => {
    const b = new EventBus<GameEvents>();
    let dodged = 0;
    b.on('player:dodged', () => dodged++);
    const health = new PlayerHealth({ bus: b, config: defaultPlayerHealthConfig() });
    const info = createDamageInfo();
    info.amount = 20;
    info.kind = 'projectile';
    info.source = 'enemy-1';
    health.startEvade(0.1);
    expect(health.evading).toBe(true);
    expect(health.applyDamage(info).dealt).toBe(0);
    expect(dodged).toBe(1);
    // 自傷（source = player）不算閃避。
    info.source = 'player';
    info.kind = 'splash';
    expect(health.applyDamage(info).dealt).toBeGreaterThan(0);
    for (let i = 0; i < 13; i++) health.step(1 / 120);
    expect(health.evading).toBe(false);
    info.source = 'enemy-1';
    expect(health.applyDamage(info).dealt).toBeGreaterThan(0);
    // 投射物：閃避中穿過，每顆只算一次。
    let evading = true;
    let bolted = 0;
    const capsule = { a: v(40, 0.4, -20), b: v(40, 1.4, -20), radius: 0.4 };
    const bolts = new HostileBolts({
      physics,
      bus: b,
      getPlayerCapsule: () => capsule,
      getPlayerTarget: () => health,
      isPlayerEvading: () => evading,
      onDodge: () => bolted++,
    });
    bolts.spawn('enemy-1', v(40, 1, -12), v(0, 0, -1), 30, 10, 0.2, 2);
    for (let i = 0; i < 60; i++) bolts.step(1 / 120);
    expect(bolts.stats.hitPlayer).toBe(0);
    expect(bolted).toBe(1);
    evading = false;
    bolts.clear();
    bolts.spawn('enemy-1', v(40, 1, -12), v(0, 0, -1), 30, 10, 0.2, 2);
    for (let i = 0; i < 60; i++) bolts.step(1 / 120);
    expect(bolts.stats.hitPlayer).toBe(1);
  });
});

// ── 敵人管理 ───────────────────────────────────────────

function playerAt(x: number, y: number, z: number): TargetPlayerInfo & { feet: Vec3Like; center: Vec3Like; eye: Vec3Like } {
  return { feet: v(x, y, z), center: v(x, y + 0.9, z), eye: v(x, y + 1.6, z), height: 1.8, radius: 0.4 };
}

function makeManager(opts: { player?: ReturnType<typeof playerAt> | null; config?: Partial<AiConfig>; onLoot?: () => void } = {}) {
  const b = new EventBus<GameEvents>();
  const health = new PlayerHealth({ bus: b, config: { ...defaultPlayerHealthConfig(), invulnerable: true } });
  const state: { player: ReturnType<typeof playerAt> | null } = { player: opts.player ?? null };
  const graph = new FlyGraph();
  graph.build(physics, AI_TEST_AREA.min, AI_TEST_AREA.max, 0);
  const m = new EnemyManager({
    physics,
    bus: b,
    nav,
    flyGraph: graph,
    getPlayer: () => state.player,
    getPlayerTarget: () => health,
    config: { ...AI_CONFIG, ...opts.config },
    ...(opts.onLoot ? { onLoot: opts.onLoot } : {}),
    seed: 11,
  });
  return { m, b, health, state };
}

function run(m: EnemyManager, seconds: number, hz = 120): void {
  const dt = 1 / hz;
  for (let i = 0; i < Math.round(seconds * hz); i++) {
    m.fixedUpdate(dt);
    physics.step(dt);
  }
}

describe('敵人管理', () => {
  it('受擊範圍：爆頭部位、防禦層（護盾 → 機體）、擊毀事件與掉落、屍體移除', () => {
    let loot = 0;
    const { m, b } = makeManager({ onLoot: () => loot++ });
    const events: string[] = [];
    b.on('target:killed', (e) => events.push(`killed:${e.kind}`));
    b.on('enemy:killed', (e) => events.push(`enemy:killed:${e.defId}`));
    b.on('enemy:removed', () => events.push('removed'));
    const e = m.spawn(TEST_TROOPER, v(40, 0, -12))!;
    expect(e).not.toBeNull();
    m.config.enabled = false;
    run(m, 0.05);
    // 從前方朝感測器（頭部發光條）射線。
    const sensor = e.localToWorld([0, 1.7, 0], v(0, 0, 0));
    const from = v(sensor.x + Math.sin(e.yaw) * -5, sensor.y, sensor.z + Math.cos(e.yaw) * -5);
    const dir = v(sensor.x - from.x, sensor.y - from.y, sensor.z - from.z);
    const hit = physics.raycast(from, dir, 10, QueryMask.hitscan);
    expect(hit).not.toBeNull();
    expect(hitboxOf(physics, hit!.collider.handle)?.zone).toBe('crit');
    const info = createDamageInfo();
    info.amount = 50;
    info.source = 'player';
    info.distance = 5;
    info.dir.z = -1;
    const o1 = e.applyDamage(info);
    expect(o1.layer).toBe('shield');
    expect(e.hull).toBe(TEST_TROOPER.defense.hull);
    expect(e.perception.detected).toBe(true);
    info.amount = 1000;
    const o2 = e.applyDamage(info);
    expect(o2.killed).toBe(true);
    expect(events).toContain('killed:enemy');
    expect(events).toContain('enemy:killed:test-trooper');
    expect(loot).toBe(1);
    run(m, m.config.corpseTime + 0.05);
    expect(events).toContain('removed');
    expect(m.count).toBe(0);
    m.dispose();
  });

  it('活躍上限；思考分頻：近處 30 Hz、遠處 10 Hz', () => {
    const { m } = makeManager({ player: playerAt(40, 0, -12), config: { maxActive: 2 } });
    const near = m.spawn(TEST_TROOPER, v(40, 0, -4))!;
    const far = m.spawn(TEST_TROOPER, v(74, 0, -12))!;
    expect(m.spawn(TEST_TROOPER, v(44, 0, -22))).toBeNull();
    expect(m.stats.rejected).toBe(1);
    m.config.enabled = false; // 不移動，只看思考次數
    const n0 = near.thinks;
    const f0 = far.thinks;
    run(m, 2);
    expect(near.thinks - n0).toBeGreaterThanOrEqual(58);
    expect(near.thinks - n0).toBeLessThanOrEqual(62);
    expect(far.thinks - f0).toBeGreaterThanOrEqual(19);
    expect(far.thinks - f0).toBeLessThanOrEqual(21);
    m.dispose();
  });

  it('決策：發現玩家 → 交戰並開火；玩家消失 → 記憶到期回到警戒 → 搜尋後回到巡邏', () => {
    const { m, b, state } = makeManager({ player: playerAt(40, 0, -2) });
    const states: string[] = [];
    let alerts = 0;
    b.on('enemy:state', (e) => states.push(e.to));
    b.on('enemy:alert', () => alerts++);
    const e = m.spawn(TEST_TROOPER, v(40, 0, -14))!;
    e.yaw = Math.PI; // 面向 +Z（玩家方向）
    run(m, 2);
    expect(e.perception.detected).toBe(true);
    expect(states).toContain('combat.engage');
    expect(alerts).toBe(1);
    run(m, 3);
    expect(m.bolts.stats.spawned).toBeGreaterThan(0);
    state.player = null;
    run(m, TEST_TROOPER.perception.memoryTime + 0.5);
    expect(states).toContain('calm.alert');
    run(m, TEST_TROOPER.brain.searchTime + 12);
    expect(states[states.length - 1]).toBe('calm.patrol');
    expect(e.loco.stuckCount).toBeLessThanOrEqual(1);
    m.dispose();
  });

  it('聽到槍聲 → 警戒並前往聲音位置；同伴警報分享', () => {
    const { m, b } = makeManager({ player: null });
    const a = m.spawn(TEST_TROOPER, v(30, 0, -26))!;
    const c = m.spawn(TEST_TROOPER, v(34, 0, -26))!;
    run(m, 0.2);
    b.emit('weapon:fire', {
      weaponId: 'x', slot: 0, shotId: 1, time: 0, origin: v(44, 1.6, -10), dir: v(0, 0, -1), pellets: 1, ammo: 1, mag: 1,
      spread: 0, ads: 0, mode: 'auto', firstShot: true, recoilPitch: 0, recoilYaw: 0,
    });
    run(m, 0.2);
    expect(a.brain.state).toBe('calm.alert');
    expect(a.loco.hasTarget).toBe(true);
    // 分享：c 被打到 → 確認，a 在分享半徑內也確認。
    const info = createDamageInfo();
    info.amount = 1;
    info.source = 'player';
    info.distance = 10;
    info.dir.z = -1;
    info.point.x = 34;
    info.point.z = -26;
    m.config.alertShareRadius = 14;
    c.applyDamage(info);
    run(m, 0.2);
    expect(a.perception.detected).toBe(true);
    m.dispose();
  });

  it('護盾被打破 → 找掩體（步兵）', () => {
    const { m } = makeManager({ player: playerAt(40, 0, 0) });
    const e = m.spawn(TEST_TROOPER, v(40, 0, -14))!;
    e.yaw = Math.PI;
    run(m, 2);
    expect(e.brain.machine.isIn('combat')).toBe(true);
    const info = createDamageInfo();
    info.amount = TEST_TROOPER.defense.shield + 1;
    info.source = 'player';
    info.distance = 14;
    info.dir.z = -1;
    e.applyDamage(info);
    run(m, 0.2);
    expect(e.brain.state).toBe('combat.cover');
    m.dispose();
  });

  it(`30 個混合敵人：AI 每步耗時（無頭參考）`, () => {
    const { m } = makeManager({ player: playerAt(50, 0, 0) });
    const made = spawnInArea(m, TEST_ENEMIES, 30, { ground: AI_TEST_AREA.groundSpawns, y: 0, flyHeight: AI_TEST_AREA.flyHeight }, new Rng(5));
    expect(made).toBe(30);
    run(m, 1);
    let total = 0;
    let worst = 0;
    const steps = 120 * 4;
    for (let i = 0; i < steps; i++) {
      m.fixedUpdate(1 / 120);
      total += m.stats.stepMs;
      worst = Math.max(worst, m.stats.stepMs);
      physics.step(1 / 120);
    }
    const mean = total / steps;
    console.info(`[M3-01] 30 個敵人：AI 每固定步平均 ${mean.toFixed(3)} ms、最差 ${worst.toFixed(2)} ms（Node，120 Hz）`);
    expect(mean).toBeLessThan(4);
    let stuck = 0;
    for (const e of m.enemies) stuck += e.loco.stuckCount;
    expect(stuck).toBeLessThanOrEqual(6);
    m.dispose();
  });
});

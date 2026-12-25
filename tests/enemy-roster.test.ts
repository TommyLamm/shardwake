// M3-02 敵人陣容：7 種敵人與砲台的資料（合法、亮度定標、弱點、預警）、難度倍率、拋射物（弧線不穿牆、閃避）、
// 各敵人的行為（蜂刺繞飛與俯衝、哨兵手雷與掩體、獵犬跳撲、堡壘正面能量盾與震地、長眼雷射與換位、織網者護盾與砲台、蟎雷自爆）、
// 掉落機率、混合戰鬥（地面敵人留在導航網格、飛行敵人不與幾何重疊、沒有卡住）。需要 Rapier、recast 與訓練場幾何。
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_CONFIG, type AiConfig } from '@/ai/AiConfig';
import { ATTACK_CONFIG } from '@/ai/attacks';
import { difficultyScale, ENEMY_DIFFICULTY } from '@/ai/difficulty';
import { attackTotalDamage, validateEnemyDef, type EnemyDef } from '@/ai/EnemyDef';
import { EnemyManager } from '@/ai/EnemyManager';
import { ENEMY_VISUAL_STYLE } from '@/ai/EnemyVisuals';
import { ALL_ENEMY_DEFS, ENEMY_ROSTER, ENEMY_SQUADS, spawnSquad, squadDefs, STRESS_MIX } from '@/ai/enemies/roster';
import { BULWARK } from '@/ai/enemies/bulwark';
import { HOUND } from '@/ai/enemies/hound';
import { LONGSIGHT } from '@/ai/enemies/longsight';
import { MITE } from '@/ai/enemies/mite';
import { SENTINEL } from '@/ai/enemies/sentinel';
import { STINGER } from '@/ai/enemies/stinger';
import { WEAVER, WEAVER_TURRET } from '@/ai/enemies/weaver';
import { FlyingLocomotion, GroundLocomotion } from '@/ai/locomotion';
import { FlyGraph } from '@/ai/nav/FlyGraph';
import { NavWorld } from '@/ai/nav/NavMesh';
import { Ordnance } from '@/ai/Ordnance';
import { createDamageInfo, hitboxOf, type DamageInfo } from '@/combat/Damage';
import { PlayerHealth, defaultPlayerHealthConfig } from '@/combat/PlayerHealth';
import type { TargetPlayerInfo } from '@/combat/targets/TargetManager';
import { EventBus } from '@/core/EventBus';
import { roleHex } from '@/fx/language/VisualLanguage';
import type { GameEvents } from '@/core/events';
import { Rng } from '@/core/Rng';
import { QueryMask } from '@/physics/groups';
import { lookOf } from '@/ai/warden/WardenMesh';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { LevelManager } from '@/world/Level';
import { AI_TEST_AREA, TrainingGround, createTrainingGroundData } from '@/world/levels/TrainingGround';
import { DAYLIGHT_LOOK, GLOW_TARGET, NIGHT_LOOK, calibratedGlow, estimateLitLuminance, glowLuminance } from '@/world/LookProfile';

const v = (x: number, y: number, z: number): Vec3Like => ({ x, y, z });

// ── 純資料 ─────────────────────────────────────────────

describe('敵人陣容資料', () => {
  it('7 種敵人 + 砲台全部合法、id 不重複；每種都有弱點受擊範圍；戰鬥組合的成員都存在', () => {
    expect(ENEMY_ROSTER).toHaveLength(7);
    const ids = new Set(ALL_ENEMY_DEFS.map((d) => d.id));
    expect(ids.size).toBe(ALL_ENEMY_DEFS.length);
    for (const def of ALL_ENEMY_DEFS) {
      expect(validateEnemyDef(def, AI_CONFIG), def.id).toEqual([]);
      expect(def.hitboxes.some((h) => h.zone === 'crit'), `${def.id} 弱點`).toBe(true);
      expect(def.visual.parts.length).toBeGreaterThan(4);
    }
    for (const q of ENEMY_SQUADS) {
      const defs = squadDefs(q);
      expect(defs.length, q.id).toBe(q.members.reduce((s, [, n]) => s + n, 0));
    }
    // 壓力測試的混合包含全部 7 種。
    expect(new Set(STRESS_MIX.map((d) => d.id)).size).toBe(7);
    // 部署的砲台不掉落；織網者部署的就是它。
    expect(WEAVER_TURRET.loot).toBeNull();
    expect(WEAVER.attacks.find((a) => a.kind === 'deploy')?.deployDef).toBe(WEAVER_TURRET);
  });

  it('亮度定標（M2-00）：受光機體 < Bloom 閾值 70%，發光與弱點 ≥ 閾值 2 倍；弱點一律暖色', () => {
    for (const profile of [DAYLIGHT_LOOK, NIGHT_LOOK]) {
      const limit = profile.post.bloomThreshold * 0.7;
      for (const def of ALL_ENEMY_DEFS) {
        // M7-14：一種敵人有好幾種受光材質，逐個部件用自己的顏色與金屬度算。
        for (const p of def.visual.parts) {
          if (!['body', 'trim', 'plate', 'mask', 'cloth', 'crystal'].includes(p.material)) continue;
          const look = lookOf(def.visual, p.material);
          const color = p.color ?? look.color;
          const lit = estimateLitLuminance(profile, { color, metalness: p.metalness ?? look.metal, envIntensity: 1 }) * (p.shade ?? 1);
          expect(lit, `${profile.id} ${def.id} ${p.material} #${color.toString(16)}`).toBeLessThan(limit);
        }
      }
    }
    for (const def of ALL_ENEMY_DEFS) {
      // M7-14：眼縫與弱點的顏色一律來自視覺語言，敵人資料不能另外指定；每種敵人都有眼縫與弱點部件。
      expect('glowColor' in def.visual || 'weakColor' in def.visual, def.id).toBe(false);
      expect(def.visual.parts.some((p) => p.material === 'eye'), `${def.id} 眼縫`).toBe(true);
      expect(def.visual.parts.some((p) => p.material === 'weak'), `${def.id} 弱點`).toBe(true);
    }
    const eye = roleHex('threat');
    const weakHex = roleHex('weak');
    expect(glowLuminance(eye, calibratedGlow(eye, ENEMY_VISUAL_STYLE.glowIntensity))).toBeGreaterThanOrEqual(GLOW_TARGET - 1e-6);
    expect(glowLuminance(weakHex, calibratedGlow(weakHex, ENEMY_VISUAL_STYLE.weakIntensity))).toBeGreaterThanOrEqual(GLOW_TARGET - 1e-6);
    const c = new THREE.Color(weakHex);
    expect(c.r, '弱點暖色').toBeGreaterThan(c.b + 0.5);
  });

  it('預警：所有強力攻擊都有足夠的預警；範圍攻擊都是地面預警；狙擊有鎖定；手雷火箭的飛行 + 引信夠閃', () => {
    const minT = AI_CONFIG.minTelegraphTime;
    for (const def of ENEMY_ROSTER) {
      for (const a of def.attacks) {
        const total = attackTotalDamage(a);
        if (a.kind === 'slam' || a.kind === 'leap') {
          expect(a.telegraph?.kind, `${def.id}.${a.id}`).toBe('ground');
          expect(a.telegraph!.duration).toBeGreaterThanOrEqual(0.35);
        }
        if (a.kind === 'dive') expect(a.telegraph?.duration ?? 0, `${def.id}.${a.id}`).toBeGreaterThanOrEqual(0.45);
        if (a.kind === 'lob') expect(a.lobTime + a.fuse + (a.telegraph?.duration ?? 0), `${def.id}.${a.id}`).toBeGreaterThanOrEqual(1);
        if (total >= AI_CONFIG.strongAttackDamage && a.kind !== 'lob') expect(a.telegraph?.duration ?? 0, `${def.id}.${a.id}`).toBeGreaterThanOrEqual(minT);
      }
    }
    const rail = LONGSIGHT.attacks[0]!;
    expect(rail.telegraph?.kind).toBe('laser');
    expect(rail.telegraph!.duration).toBeGreaterThanOrEqual(1.2);
    expect(rail.telegraph!.lockTime).toBeGreaterThan(0.2);
    // 蟎雷：引爆預警有專屬的嗶聲。
    expect(MITE.attacks[0]!.telegraph?.sound).toBe('enemy.arm');
  });

  it('移動速度：獵犬、蟎雷追得上跑步但追不上衝刺；堡壘很慢、轉向很慢', () => {
    expect(HOUND.movement.combatSpeed).toBeGreaterThan(7.5);
    expect(HOUND.movement.combatSpeed).toBeLessThan(10.5);
    expect(MITE.movement.combatSpeed).toBeLessThan(10.5);
    expect(BULWARK.movement.combatSpeed).toBeLessThan(3.5);
    expect(BULWARK.movement.turnRate).toBeLessThan(100);
  });

  it('難度倍率：階級越高血量、傷害越高，反應時間與散布越小；超出範圍時夾住', () => {
    const tiers = ENEMY_DIFFICULTY.tiers;
    for (let i = 1; i < tiers.length; i++) {
      const a = difficultyScale(i - 1);
      const b = difficultyScale(i);
      expect(b.health).toBeGreaterThan(a.health);
      expect(b.damage).toBeGreaterThan(a.damage);
      expect(b.reaction).toBeLessThan(a.reaction);
      expect(b.spread).toBeLessThan(a.spread);
    }
    expect(difficultyScale(-3)).toEqual(difficultyScale(0));
    expect(difficultyScale(99)).toEqual(difficultyScale(tiers.length - 1));
    expect(difficultyScale(Number.NaN)).toEqual(difficultyScale(0));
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

function movePlayer(p: FakePlayer, x: number, y: number, z: number): void {
  p.feet.x = x;
  p.feet.y = y;
  p.feet.z = z;
  p.center.x = x;
  p.center.y = y + 0.9;
  p.center.z = z;
  p.eye.x = x;
  p.eye.y = y + 1.6;
  p.eye.z = z;
}

interface ManagerOpts {
  player?: FakePlayer | null;
  config?: Partial<AiConfig>;
  invulnerable?: boolean;
  seed?: number;
}

function makeManager(opts: ManagerOpts = {}) {
  const b = new EventBus<GameEvents>();
  const health = new PlayerHealth({ bus: b, config: { ...defaultPlayerHealthConfig(), invulnerable: opts.invulnerable ?? true } });
  const state: { player: FakePlayer | null; velocity: Vec3Like } = { player: opts.player ?? null, velocity: v(0, 0, 0) };
  const graph = new FlyGraph();
  graph.build(physics, AI_TEST_AREA.min, AI_TEST_AREA.max, 0);
  let loot = 0;
  const m = new EnemyManager({
    physics,
    bus: b,
    nav,
    flyGraph: graph,
    getPlayer: () => state.player,
    getPlayerVelocity: () => state.velocity,
    getPlayerTarget: () => health,
    isPlayerEvading: () => health.evading,
    onDodge: (source, weaponId) => health.dodge(source, weaponId),
    onLoot: () => loot++,
    config: { ...AI_CONFIG, ...opts.config },
    seed: opts.seed ?? 11,
  });
  return { m, b, health, state, loot: () => loot };
}

function run(m: EnemyManager, seconds: number, hz = 120, each?: (t: number) => void): void {
  const dt = 1 / hz;
  const n = Math.round(seconds * hz);
  for (let i = 0; i < n; i++) {
    m.fixedUpdate(dt);
    physics.step(dt);
    each?.((i + 1) * dt);
  }
}

/** 玩家射出的子彈（dir = 攻擊方向）。 */
function shot(amount: number, dir: Vec3Like, kind: DamageInfo['kind'] = 'hitscan'): DamageInfo {
  const info = createDamageInfo();
  info.amount = amount;
  info.source = 'player';
  info.weaponId = 'test';
  info.distance = 10;
  info.kind = kind;
  const l = Math.hypot(dir.x, dir.y, dir.z) || 1;
  info.dir.x = dir.x / l;
  info.dir.y = dir.y / l;
  info.dir.z = dir.z / l;
  return info;
}

/** 面向玩家（yaw：前方 = (−sin, −cos)）。 */
function face(e: { yaw: number; position: Readonly<Vec3Like> }, p: Readonly<Vec3Like>): void {
  e.yaw = Math.atan2(-(p.x - e.position.x), -(p.z - e.position.z));
}

describe('拋射物（手雷、火箭）', () => {
  it('弧線分段射線：牆擋住時提早落在牆前（絕不穿牆）；落點 = 發射時決定的位置', () => {
    const b = new EventBus<GameEvents>();
    const o = new Ordnance({ physics, bus: b, getPlayer: () => null });
    const launches: Vec3Like[] = [];
    b.on('enemy:ordnance', (e) => {
      if (e.phase === 'launch') launches.push({ ...e.landing });
    });
    // 戰區牆（高 4 m）在 z ≈ −29.5；低弧線打不過去。
    const s = o.launch({ source: 'x', weaponId: 'g', from: v(52, 1.5, -24), to: v(52, 0, -36), flightTime: 0.8, fuse: 0.2, damage: 30, radius: 3, edgeMult: 0.5, color: 0xff8a1a, size: 0.15, trail: 1 })!;
    expect(s).not.toBeNull();
    expect(o.stats.early).toBe(1);
    expect(s.landing.z).toBeGreaterThan(-30);
    expect(launches[0]!.z).toBeCloseTo(s.landing.z, 5);
    // 每一步的位置都在牆前（牆面 z = −29.5），且不在幾何內。
    const tiny = new RAPIER.Ball(0.04);
    for (let i = 0; i < 240 && o.activeCount > 0; i++) {
      o.step(1 / 120);
      if (o.activeCount === 0) break;
      expect(s.position.z).toBeGreaterThan(-29.5 - 1e-3);
      if (s.landed) expect(physics.overlap(tiny, s.position, QueryMask.world, undefined, null, 1)).toBe(0);
    }
    expect(o.stats.detonated).toBe(1);
    // 高弧線越過牆，落在牆後。
    const s2 = o.launch({ source: 'x', weaponId: 'g', from: v(52, 1.5, -24), to: v(52, 0, -36), flightTime: 1.8, fuse: 0.2, damage: 30, radius: 3, edgeMult: 0.5, color: 0xff8a1a, size: 0.15, trail: 1 })!;
    expect(s2.landing.z).toBeLessThan(-34);
    o.clear();
  });

  it('爆炸傷害有衰減；看到落點後離開、或跳起高於範圍就躲過', () => {
    const b = new EventBus<GameEvents>();
    const health = new PlayerHealth({ bus: b, config: defaultPlayerHealthConfig() });
    const player = playerAt(40, 0, -6);
    const o = new Ordnance({ physics, bus: b, getPlayer: () => ({ center: player.center, radius: player.radius, target: health }) });
    const params = { source: 'x', weaponId: 'g', from: v(40, 1.5, 4), to: v(40, 0, -6), flightTime: 1, fuse: 0.3, damage: 30, radius: 3, edgeMult: 0.4, color: 0xff8a1a, size: 0.15, trail: 1 };
    const total = (): number => health.state.health + health.state.shield;
    const flight = (): void => {
      for (let i = 0; i < 200 && o.activeCount > 0; i++) o.step(1 / 120);
    };
    // 站在落點：吃到傷害。
    let before = total();
    o.launch(params);
    flight();
    expect(before - total()).toBeGreaterThan(20);
    // 離開 4 m：沒事。
    health.reset();
    before = total();
    o.launch(params);
    for (let i = 0; i < 60; i++) o.step(1 / 120);
    movePlayer(player, 44.5, 0, -6);
    flight();
    expect(total()).toBe(before);
    // 二段跳（腳底 3 m）：沒事。
    movePlayer(player, 40, 0, -6);
    o.launch(params);
    for (let i = 0; i < 100; i++) o.step(1 / 120);
    movePlayer(player, 40, 3, -6);
    flight();
    expect(total()).toBe(before);
    // 邊緣：傷害較小。
    movePlayer(player, 42.3, 0, -6);
    o.launch(params);
    flight();
    const edge = before - total();
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(25);
  });
});

describe('各敵人行為', () => {
  it('蜂刺：繞著玩家飛（左右方向固定）並掃射；俯衝前蓄力 ≥ 0.45 s，命中一次；Dash 中俯衝躲過', () => {
    const player = playerAt(50, 0, -2);
    const { m, b, health } = makeManager({ player, invulnerable: false });
    const tele: Record<string, number> = {};
    let diveStart = -1;
    let diveHit = 0;
    let t = 0;
    b.on('enemy:telegraph', (e) => {
      if (e.phase === 'start' && e.attackId === 'dive') tele[e.id] = t;
    });
    b.on('enemy:dive', (e) => {
      if (e.phase === 'start' && diveStart < 0) diveStart = t - (tele[e.id] ?? 0);
      if (e.phase === 'hit') diveHit++;
    });
    const s = m.spawn(STINGER, v(50, 5, -14))!;
    face(s, player.feet);
    let angle0 = Number.NaN;
    let swept = 0;
    let prevAng = 0;
    run(m, 14, 120, (tt) => {
      t = tt;
      const a = Math.atan2(s.position.z - player.feet.z, s.position.x - player.feet.x);
      if (Number.isNaN(angle0)) angle0 = a;
      else {
        let d = a - prevAng;
        if (d > Math.PI) d -= Math.PI * 2;
        if (d < -Math.PI) d += Math.PI * 2;
        swept += d;
      }
      prevAng = a;
      health.reset();
    });
    expect(s.brain.machine.isIn('combat')).toBe(true);
    expect(m.bolts.stats.spawned).toBeGreaterThan(4);
    expect(Math.abs(swept)).toBeGreaterThan(Math.PI / 3);
    expect(diveStart).toBeGreaterThanOrEqual(0.45);
    expect(m.stats.dives).toBeGreaterThan(0);
    expect(diveHit).toBeLessThanOrEqual(m.stats.dives);
    m.dispose();

    // Dash 中：俯衝接觸不受傷（player:dodged）。
    const p2 = playerAt(50, 0, -2);
    const r2 = makeManager({ player: p2, invulnerable: false, seed: 5 });
    const s2 = r2.m.spawn({ ...STINGER, attacks: [STINGER.attacks[1]!] }, v(50, 4, -10))!;
    face(s2, p2.feet);
    let dodged = 0;
    let damaged = 0;
    r2.b.on('player:dodged', () => dodged++);
    r2.b.on('player:damaged', () => damaged++);
    r2.b.on('enemy:dive', (e) => {
      if (e.phase === 'start') r2.health.startEvade(1.2);
    });
    run(r2.m, 8);
    expect(r2.m.stats.dives).toBeGreaterThan(0);
    expect(damaged).toBe(0);
    if (r2.m.stats.diveHits > 0) expect(dodged).toBeGreaterThan(0);
    r2.m.dispose();
  });

  it('哨兵：中距離丟手雷（落點在玩家附近、預警 + 飛行 ≥ 1 s）、點射；護盾破 → 找掩體', () => {
    const player = playerAt(40, 0, 0);
    const { m, b } = makeManager({ player });
    let launches = 0;
    let land: Vec3Like | null = null;
    b.on('enemy:ordnance', (e) => {
      if (e.phase === 'launch') {
        launches++;
        land ??= { ...e.landing };
      }
    });
    const e = m.spawn(SENTINEL, v(40, 0, -14))!;
    face(e, player.feet);
    run(m, 12);
    expect(launches).toBeGreaterThan(0);
    expect(Math.hypot(land!.x - 40, land!.z - 0)).toBeLessThan(4);
    expect(m.bolts.stats.spawned).toBeGreaterThan(2);
    e.applyDamage(shot(SENTINEL.defense.shield + 1, v(0, 0, -1)));
    run(m, 0.2);
    expect(e.brain.state).toBe('combat.cover');
    m.dispose();
  });

  it('獵犬：高速追擊；地面預警 ≥ 0.6 s 後跳撲，落點在導航網格上、不在玩家身上；跳撲中不會卡住', () => {
    const player = playerAt(40, 0, 2);
    const { m, b } = makeManager({ player });
    let tStart = -1;
    let tLeap = -1;
    let t = 0;
    let landing: Vec3Like | null = null;
    b.on('enemy:telegraph', (e) => {
      if (e.phase === 'start' && e.attackId === 'pounce' && tStart < 0) tStart = t;
    });
    b.on('enemy:leap', (e) => {
      if (tLeap < 0) {
        tLeap = t;
        landing = { ...e.target };
      }
    });
    const h = m.spawn(HOUND, v(40, 0, -16))!;
    face(h, player.feet);
    let maxArc = 0;
    run(m, 6, 120, (tt) => {
      t = tt;
      if (h.loco instanceof GroundLocomotion && h.loco.leaping) maxArc = Math.max(maxArc, h.loco.position.y);
    });
    expect(tLeap).toBeGreaterThan(0);
    expect(tLeap - tStart).toBeGreaterThanOrEqual(HOUND.attacks[0]!.telegraph!.duration - 1e-6);
    expect(maxArc).toBeGreaterThan(0.6);
    const l = landing!;
    expect(Math.hypot(l.x - player.feet.x, l.z - player.feet.z)).toBeGreaterThan(HOUND.movement.radius + player.radius);
    expect(nav.closestPoint(l, v(0, 0, 0))).toBe(true);
    expect(h.loco.stuckCount).toBeLessThanOrEqual(1);
    expect(m.stats.leaps).toBeGreaterThan(0);
    m.dispose();
  });

  it('堡壘：正面能量盾減傷（側面與背面全額、狀態傷害照算），震地預警到收招期間盾放下；背部核心是弱點', () => {
    const { m, b } = makeManager({ player: null });
    let blocked = 0;
    b.on('enemy:blocked', () => blocked++);
    const e = m.spawn(BULWARK, v(40, 0, -12))!;
    m.config.enabled = false;
    run(m, 0.05);
    e.yaw = 0; // 面向 −Z
    const armor0 = e.defense.armor;
    // 從前方打（玩家在 −Z 方向，子彈往 +Z 飛）。
    e.applyDamage(shot(100, v(0, 0, 1)));
    const front = armor0 - e.defense.armor;
    expect(blocked).toBe(1);
    const a1 = e.defense.armor;
    // 從背後打（子彈往 −Z 飛）。
    e.applyDamage(shot(100, v(0, 0, -1)));
    const back = a1 - e.defense.armor;
    expect(back).toBeGreaterThan(front * 5);
    // 從側面打（子彈往 +X 飛）。
    const a2 = e.defense.armor;
    e.applyDamage(shot(100, v(1, 0, 0)));
    expect(a2 - e.defense.armor).toBeCloseTo(back, 3);
    // 狀態傷害不擋。
    const a3 = e.defense.armor;
    e.applyDamage(shot(20, v(0, 0, 1), 'status'));
    expect(a3 - e.defense.armor).toBeGreaterThan(5);
    expect(blocked).toBe(1);
    // 弱點：背部核心。
    const core = BULWARK.hitboxes.find((h) => h.zone === 'crit')!;
    expect(core.offset[2]).toBeGreaterThan(0.3);
    m.dispose();

    // 近距離：震地預警期間 shieldUp = false。
    const player = playerAt(40, 0, -7);
    const r = makeManager({ player });
    const bw = r.m.spawn(BULWARK, v(40, 0, -12))!;
    face(bw, player.feet);
    let dropped = false;
    let quake = 0;
    r.b.on('enemy:slam', (ev) => {
      if (ev.attackId === 'quake') quake++;
    });
    run(r.m, 10, 120, () => {
      if (bw.attacks.current?.id === 'quake' && bw.attacks.phase === 'windup') dropped ||= !bw.shieldUp;
    });
    expect(quake).toBeGreaterThan(0);
    expect(dropped).toBe(true);
    r.m.dispose();
  });

  it('長眼：雷射瞄準 ≥ 1.2 s 後出手（高速彈）；射擊後換位；玩家逼近就後退', () => {
    const player = playerAt(40, 0, 10);
    const { m, b } = makeManager({ player });
    let t = 0;
    let tTele = -1;
    let tFire = -1;
    b.on('enemy:telegraph', (e) => {
      if (e.phase === 'start' && tTele < 0) tTele = t;
    });
    b.on('enemy:fire', (e) => {
      if (tFire < 0) {
        tFire = t;
        expect(e.speed).toBeGreaterThan(100);
        expect(e.sound).toBe('enemy.rail');
      }
    });
    const e = m.spawn(LONGSIGHT, v(40, 0, -22))!;
    face(e, player.feet);
    let p0: Vec3Like | null = null;
    let moved = 0;
    run(m, 10, 120, (tt) => {
      t = tt;
      if (tFire > 0 && !p0) p0 = { ...e.position };
      if (p0) moved = Math.max(moved, Math.hypot(e.position.x - p0.x, e.position.z - p0.z));
    });
    expect(tFire - tTele).toBeGreaterThanOrEqual(1.2 - 1e-6);
    expect(moved).toBeGreaterThan(2);
    // 逼近到 8 m：後退。
    movePlayer(player, e.position.x, 0, e.position.z + 8);
    const d0 = Math.hypot(e.position.x - player.feet.x, e.position.z - player.feet.z);
    run(m, 4);
    const d1 = Math.hypot(e.position.x - player.feet.x, e.position.z - player.feet.z);
    expect(d1).toBeGreaterThan(d0 + 1);
    m.dispose();
  });

  it('織網者：替範圍內同伴加護盾（上限暫時提高）、部署砲台（有上限）；織網者被擊毀 → 護盾消失、砲台停機、不掉落', () => {
    const player = playerAt(40, 0, 6);
    const { m, b, loot } = makeManager({ player });
    let wards = 0;
    let deploys = 0;
    const killed: { defId: string; byPlayer: boolean }[] = [];
    b.on('enemy:ability', (e) => (e.kind === 'ward' ? (wards += e.count) : deploys++));
    b.on('enemy:killed', (e) => killed.push({ defId: e.defId, byPlayer: e.byPlayer }));
    const w = m.spawn(WEAVER, v(40, 5, -18))!;
    const s1 = m.spawn(SENTINEL, v(38, 0, -10))!;
    const s2 = m.spawn(SENTINEL, v(42, 0, -10))!;
    face(w, player.feet);
    face(s1, player.feet);
    face(s2, player.feet);
    const max0 = s1.defense.maxShield;
    run(m, 14);
    expect(wards).toBeGreaterThan(0);
    expect(deploys).toBeGreaterThan(0);
    const turrets = m.enemies.filter((e) => e.def.id === WEAVER_TURRET.id && e.alive);
    expect(turrets.length).toBeGreaterThan(0);
    expect(turrets.length).toBeLessThanOrEqual(WEAVER.attacks.find((a) => a.kind === 'deploy')!.deployMax);
    for (const tr of turrets) expect(tr.owner).toBe(w);
    const warded = [s1, s2].filter((s) => s.wardBonus > 0);
    expect(warded.length).toBeGreaterThan(0);
    for (const s of warded) expect(s.defense.maxShield).toBeGreaterThan(max0);
    // 擊毀織網者。
    const lootBefore = loot();
    w.applyDamage(shot(1e6, v(0, 0, -1)));
    run(m, 0.05);
    for (const s of [s1, s2]) {
      expect(s.wardBonus).toBe(0);
      expect(s.defense.maxShield).toBe(max0);
    }
    for (const tr of turrets) expect(tr.alive).toBe(false);
    expect(killed.filter((k) => k.defId === WEAVER_TURRET.id).every((k) => !k.byPlayer)).toBe(true);
    // 只有織網者本身掉落（lootChance 1）。
    expect(loot() - lootBefore).toBe(1);
    m.dispose();
  });

  it('蟎雷：衝向玩家，地面預警（嗶聲）後爆炸並自毀；不算玩家擊殺、不掉落；跳起高於範圍可躲過', () => {
    const player = playerAt(40, 0, 2);
    const { m, b, health, loot } = makeManager({ player, invulnerable: false });
    let t = 0;
    let tArm = -1;
    let tBoom = -1;
    let targetKilled = 0;
    const killed: boolean[] = [];
    b.on('enemy:telegraph', (e) => {
      if (e.phase === 'start' && tArm < 0) {
        tArm = t;
        expect(e.sound).toBe('enemy.arm');
      }
    });
    b.on('enemy:slam', () => {
      if (tBoom < 0) tBoom = t;
    });
    b.on('target:killed', () => targetKilled++);
    b.on('enemy:killed', (e) => killed.push(e.byPlayer));
    const e = m.spawn(MITE, v(40, 0, -12))!;
    face(e, player.feet);
    const hp0 = health.state.health + health.state.shield;
    run(m, 6, 120, (tt) => (t = tt));
    expect(tBoom - tArm).toBeGreaterThanOrEqual(MITE.attacks[0]!.telegraph!.duration - 1e-6);
    expect(e.alive).toBe(false);
    expect(killed).toEqual([false]);
    expect(targetKilled).toBe(0);
    expect(loot()).toBe(0);
    expect(health.state.health + health.state.shield).toBeLessThan(hp0);
    m.dispose();

    // 跳起躲過：預警開始時玩家跳到 2 m 高。
    const p2 = playerAt(40, 0, 2);
    const r = makeManager({ player: p2, invulnerable: false });
    let damaged = 0;
    r.b.on('player:damaged', () => damaged++);
    r.b.on('enemy:telegraph', (ev) => {
      if (ev.phase === 'start') movePlayer(p2, p2.feet.x, 2, p2.feet.z);
    });
    const e2 = r.m.spawn(MITE, v(40, 0, -12))!;
    face(e2, p2.feet);
    run(r.m, 6);
    expect(e2.alive).toBe(false);
    expect(damaged).toBe(0);
    r.m.dispose();
  });
});

describe('受擊範圍、掉落與難度', () => {
  it('每種敵人的弱點受擊範圍回報爆頭（isCrit 由 zone = crit 決定）', () => {
    const { m } = makeManager({ player: null });
    m.config.enabled = false;
    let x = 30;
    for (const def of ALL_ENEMY_DEFS) {
      const e = m.spawn(def, def.locomotion === 'flying' ? v(x, 5, -2) : v(x, 0, -2))!;
      expect(e, def.id).not.toBeNull();
      x += 3.5;
    }
    run(m, 0.05);
    for (const e of m.enemies) {
      const crit = e.def.hitboxes.find((h) => h.zone === 'crit')!;
      const at = e.localToWorld(crit.offset, v(0, 0, 0));
      const hits: string[] = [];
      physics.overlap(new RAPIER.Ball(0.02), at, QueryMask.hitscan);
      for (const c of physics.overlapResults) {
        const hb = hitboxOf(physics, c.handle);
        if (hb) hits.push(hb.zone);
      }
      expect(hits, e.def.id).toContain('crit');
    }
    m.dispose();
  });

  it('掉落機率：lootChance 0 不掉、1 一定掉；蜂刺大約 lootChance 比例', () => {
    const { m, loot } = makeManager({ player: null, seed: 3 });
    m.config.enabled = false;
    const never: EnemyDef = { ...SENTINEL, id: 'never', lootChance: 0 };
    for (let i = 0; i < 5; i++) m.spawn(never, v(30 + i * 3, 0, -2))!.applyDamage(shot(1e6, v(0, 0, -1)));
    expect(loot()).toBe(0);
    for (let i = 0; i < 5; i++) m.spawn(SENTINEL, v(30 + i * 3, 0, 4))!.applyDamage(shot(1e6, v(0, 0, -1)));
    expect(loot()).toBeGreaterThanOrEqual(3);
    const before = loot();
    const always: EnemyDef = { ...SENTINEL, id: 'always', lootChance: 1 };
    for (let i = 0; i < 5; i++) m.spawn(always, v(30 + i * 3, 0, 10))!.applyDamage(shot(1e6, v(0, 0, -1)));
    expect(loot() - before).toBe(5);
    run(m, m.config.corpseTime + 0.1);
    // 蜂刺：200 次的掉落比例接近 lootChance。
    let n = 0;
    const b2 = loot();
    for (let i = 0; i < 200; i++) {
      const s = m.spawn(STINGER, v(30 + (i % 10) * 3, 5, -2 + Math.floor(i / 10) % 4 * 3));
      if (!s) {
        run(m, m.config.corpseTime + 0.1);
        continue;
      }
      s.applyDamage(shot(1e6, v(0, 0, -1)));
      n++;
      if (m.count >= 30) run(m, m.config.corpseTime + 0.1);
    }
    const ratio = (loot() - b2) / n;
    expect(ratio).toBeGreaterThan(STINGER.lootChance! - 0.15);
    expect(ratio).toBeLessThan(STINGER.lootChance! + 0.15);
    m.dispose();
  });

  it('難度：生成時的血量（護盾、裝甲、機體）× 倍率；傷害 × 倍率；預警時間不變', () => {
    const { m } = makeManager({ player: null });
    m.config.enabled = false;
    const e0 = m.spawn(BULWARK, v(40, 0, -12), { difficulty: 0 })!;
    const e3 = m.spawn(BULWARK, v(48, 0, -12), { difficulty: 3 })!;
    const s = difficultyScale(3);
    expect(e3.maxHull).toBeCloseTo(e0.maxHull * s.health, 3);
    expect(e3.defense.maxArmor).toBeCloseTo(e0.defense.maxArmor * s.health, 3);
    expect(e3.damageScale).toBeCloseTo(s.damage, 5);
    expect(e3.perception.reactionMult).toBeCloseTo(s.reaction, 5);
    expect(e0.damageScale).toBe(1);
    m.dispose();
  });
});

describe('混合戰鬥', () => {
  it('全陣容 + 混戰：20 秒內地面敵人留在導航網格、飛行敵人不與幾何重疊、沒有卡住、都進入交戰', () => {
    const player = playerAt(50, 0, 14);
    const { m, health } = makeManager({ player, invulnerable: true });
    const area = { ground: AI_TEST_AREA.groundSpawns, y: 0, flyHeight: AI_TEST_AREA.flyHeight };
    const rng = new Rng(9);
    const made = spawnSquad(m, squadDefs(ENEMY_SQUADS[0]!), area, rng, player.feet) + spawnSquad(m, squadDefs(ENEMY_SQUADS.find((q) => q.id === 'gauntlet')!), area, rng, player.feet);
    expect(made).toBe(7 + 11);
    const ball = new RAPIER.Ball(0.3);
    let overlap = 0;
    let offMesh = 0;
    let worst = 0;
    let total = 0;
    let steps = 0;
    const tmp = v(0, 0, 0);
    run(m, 20, 120, () => {
      total += m.stats.stepMs;
      worst = Math.max(worst, m.stats.stepMs);
      steps++;
      if (steps % 12 !== 0) return;
      for (const e of m.enemies) {
        if (!e.alive) continue;
        if (e.loco instanceof FlyingLocomotion) {
          if (physics.overlap(ball, e.loco.position, QueryMask.world, undefined, null, 1) > 0) overlap++;
        } else if (e.loco instanceof GroundLocomotion && !e.loco.leaping && !e.loco.onLink) {
          const ok = nav.closestPoint(e.loco.position, tmp);
          if (!ok || Math.hypot(tmp.x - e.loco.position.x, tmp.z - e.loco.position.z) > 0.6) offMesh++;
        }
      }
    });
    console.info(`[M3-02] 18 個混合敵人：AI 每固定步平均 ${(total / steps).toFixed(3)} ms、最差 ${worst.toFixed(2)} ms（Node，120 Hz）`);
    expect(overlap).toBe(0);
    expect(offMesh).toBe(0);
    let stuck = 0;
    for (const e of m.enemies) stuck += e.loco.stuckCount;
    expect(stuck).toBeLessThanOrEqual(6);
    const alive = m.enemies.filter((e) => e.alive && e.def.id !== WEAVER_TURRET.id);
    const engaged = alive.filter((e) => e.brain.machine.isIn('combat')).length;
    expect(engaged).toBeGreaterThanOrEqual(Math.ceil(alive.length * 0.6));
    expect(health.alive).toBe(true);
    expect(total / steps).toBeLessThan(4);
    m.dispose();
  });

  it('攻擊時序設定與更新率無關：同一場戰鬥在 60 Hz 與 240 Hz 下的預警時長一致', () => {
    const durations = (hz: number): number[] => {
      const player = playerAt(40, 0, 2);
      const { m, b } = makeManager({ player });
      const start: Record<string, number> = {};
      const out: number[] = [];
      let t = 0;
      b.on('enemy:telegraph', (e) => {
        if (e.phase === 'start') start[e.id] = t;
        if (e.phase === 'release' && start[e.id] !== undefined) out.push(+(t - start[e.id]!).toFixed(2));
      });
      const h = m.spawn(HOUND, v(40, 0, -10))!;
      face(h, player.feet);
      run(m, 3, hz, (tt) => (t = tt));
      m.dispose();
      return out;
    };
    const a = durations(60);
    const c = durations(240);
    expect(a.length).toBeGreaterThan(0);
    const d0 = a[0]!;
    const want = HOUND.attacks.map((x) => x.telegraph!.duration);
    expect(want.some((w) => Math.abs(w - d0) <= 1 / 60 + 1e-6)).toBe(true);
    expect(Math.abs(c[0]! - d0)).toBeLessThanOrEqual(1 / 60 + 1e-6);
    void ATTACK_CONFIG;
  });
});

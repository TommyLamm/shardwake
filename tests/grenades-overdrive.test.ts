// M5-02 手雷與超載：軌跡預覽與實際一致、可重現、不穿牆；每種手雷的效果；充能、取消與輸入；奇點的界線（導航網格、抗性、Boss）；
// 超載充能（不自我循環）、三種核心、緩流的範圍與還原、玩家逐步結果不變；擊殺歸屬只算一次；模組生成與詞綴；存檔；第 31、32 個輸入位元；
// 技能新節點；平衡表。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import RAPIER from '@dimforge/rapier3d-compat';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_CONFIG } from '@/ai/AiConfig';
import { ELITE_DRAG_MULT } from '@/ai/Enemy';
import type { EnemyDef } from '@/ai/EnemyDef';
import { EnemyManager } from '@/ai/EnemyManager';
import { BULWARK } from '@/ai/enemies/bulwark';
import { HOUND } from '@/ai/enemies/hound';
import { STINGER } from '@/ai/enemies/stinger';
import { FlyGraph } from '@/ai/nav/FlyGraph';
import { NavWorld } from '@/ai/nav/NavMesh';
import * as bossModule from '@/boss/Boss';
import { createDamageInfo, type Damageable, type DamageInfo } from '@/combat/Damage';
import { PlayerHealth, defaultPlayerHealthConfig } from '@/combat/PlayerHealth';
import { StatusEffects } from '@/combat/StatusEffects';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { GearSystem } from '@/gear/GearSystem';
import type { GearHost } from '@/gear/GearPerks';
import { generateModule, moduleEffects, summarizeModule } from '@/gear/ModuleGenerator';
import { parseModule, serializeModule, type ModuleItem } from '@/gear/ModuleItem';
import { MODULE_AFFIXES, MODULE_TYPES, SUPPORT_SLOT_IDS, moduleVariant, type ModuleSlotId } from '@/gear/ModuleTables';
import { GRENADE_CONFIG, GRENADE_TYPES, grenadeType } from '@/grenades/GrenadeConfig';
import { GrenadeSystem, type Grenade } from '@/grenades/GrenadeSystem';
import { createFlightState, createPreview, launch, previewTrajectory, stepFlight } from '@/grenades/flight';
import { ACTIONS, ACTION_BIT, type Action } from '@/input/Actions';
import { DEFAULT_BINDINGS, parseBindings } from '@/input/Bindings';
import { createInputFrame, isHeld, wasPressed, wasReleased } from '@/input/InputFrame';
import { Backpack } from '@/loot/Backpack';
import { levelScale } from '@/loot/tables/config';
import { supportMarkdown, evaluateSupport } from '@/overdrive/balance';
import { OVERDRIVE_CONFIG, OVERDRIVE_TYPES, overdriveType } from '@/overdrive/OverdriveConfig';
import { OverdriveSystem } from '@/overdrive/OverdriveSystem';
import { COLLISION_PRESETS } from '@/physics/groups';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { SKILL_NODES } from '@/progression/skills';
import { applySkillStats } from '@/progression/SkillSystem';
import { createSaveData, parseSave, serializeSave } from '@/save';
import { createPlayerStats, type PlayerStats } from '@/stats/PlayerStats';
import { defaultMovementConfig } from '@/player/MovementConfig';
import { Ballistics } from '@/weapons/Ballistics';
import { createArchetype, defaultLoadout } from '@/weapons/archetypes';
import { createWeaponMods } from '@/weapons/Weapon';
import { MovementSim, ScriptedInput, boxMinMax, floorBox } from './helpers/movementSim';
import { TestTarget, WeaponSim, addTargetBall, addWall } from './helpers/weaponSim';

const DT = 1 / 120;
const v = (x = 0, y = 0, z = 0): Vec3Like => ({ x, y, z });
const dist = (a: Readonly<Vec3Like>, b: Readonly<Vec3Like>): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const stats0 = (): PlayerStats => createPlayerStats({ movement: defaultMovementConfig(), health: defaultPlayerHealthConfig() });
const module = (slot: 'grenade' | 'overdrive', variant: string, level = 1, affixes: string[] = []): ModuleItem => {
  const m = generateModule({ level, seed: 5, slot, variant, rarity: 'common' });
  m.affixes = affixes.map((id) => ({ kind: 'normal' as const, id, tier: 2, roll: 0.5 }));
  return m;
};

beforeAll(async () => {
  await Physics.init();
});

/** 平地 + 牆 + 兩個系統 + 腳本輸入（玩家在原點、朝 −z）。 */
function rig(opts: { grenade?: ModuleItem | null; overdrive?: ModuleItem | null; wall?: boolean } = {}) {
  const physics = new Physics();
  const bus = new EventBus<GameEvents>();
  addWall(physics, v(0, -0.5, 0), v(60, 0.5, 60));
  if (opts.wall) addWall(physics, v(0, 2, -8), v(6, 2, 0.1));
  const status = new StatusEffects({ bus });
  const health = new PlayerHealth({ bus, config: { ...defaultPlayerHealthConfig() } });
  const eye = v(0, 1.65, 0);
  const impulses: number[] = [];
  const ballistics = new Ballistics({
    physics,
    bus,
    onWeaponDamage: (info, raw, element) => void status.onWeaponDamage(info, raw, element),
    getPlayerCenter: (out) => Object.assign(out, { x: eye.x, y: eye.y - 0.75, z: eye.z }),
    applyPlayerImpulse: (dv) => void impulses.push(Math.hypot(dv.x, dv.y, dv.z)),
    getSelfTarget: () => health,
  });
  physics.syncQueries();
  const stats = stats0();
  const input = new ScriptedInput();
  let frame = input.build();
  const state = { grenade: opts.grenade ?? null, overdrive: opts.overdrive ?? null, present: true, weaponLevel: 1 };
  const player = { eye, velocity: v() };
  const world = [{ timeScale: 1 }, { timeScale: 1 }];
  const grenades = new GrenadeSystem({ physics, ballistics, stats, bus, getFrame: () => frame, getPlayer: () => (state.present && health.alive ? player : null), getItem: () => state.grenade });
  const overdrive = new OverdriveSystem({
    physics,
    ballistics,
    stats,
    bus,
    getFrame: () => frame,
    getEye: () => (state.present && health.alive ? eye : null),
    getItem: () => state.overdrive,
    weaponLevel: () => state.weaponLevel,
    grenadeLevel: () => state.grenade?.itemLevel ?? 1,
    getSelf: () => health,
    setTimeScale: (s) => {
      for (const w of world) w.timeScale = s;
    },
  });
  const events: string[] = [];
  bus.on('player:grenade', (e) => events.push(`g:${e.phase}`));
  bus.on('player:overdrive', (e) => events.push(`o:${e.phase}${e.phase === 'end' ? `:${e.natural}` : ''}`));
  const damage: { weaponId: string; amount: number; target: Damageable; isKill: boolean }[] = [];
  bus.on('combat:damage', (d) => damage.push({ weaponId: d.weaponId, amount: d.amount, target: d.target!, isKill: d.isKill }));
  const step = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      frame = input.build();
      overdrive.step(DT);
      grenades.step(DT);
    }
  };
  const target = (at: Vec3Like, hp = 1e9, id = `t${at.x},${at.z}`): TestTarget => {
    const t = new TestTarget(id, at, hp);
    addTargetBall(physics, t, at, 0.5);
    physics.syncQueries();
    return t;
  };
  const active = (): Grenade | null => {
    let out: Grenade | null = null;
    grenades.pool.forEachActive((g) => void (out ??= g));
    return out;
  };
  return { physics, bus, status, health, ballistics, stats, input, state, eye, player, world, grenades, overdrive, events, damage, impulses, step, target, active };
}

// ── 飛行 ───────────────────────────────────────────────

describe('手雷飛行', () => {
  it('預覽的終點與時間與實際投擲逐位相同（5 種 × 多個角度、含移動中投擲），而且可重現', () => {
    const r = rig({ wall: true });
    r.target(v(3, 1, -7));
    const s = createFlightState();
    for (const type of Object.values(GRENADE_TYPES)) {
      for (const [yaw, pitch, vx] of [[0, 0, 0], [0.4, 0.5, 6], [-0.4, -0.3, -10], [1.2, 1.2, 0], [-0.41, 0, 0]] as const) {
        const t = { eye: r.eye, yaw, pitch, velocity: v(vx, 0, 2) };
        const p = previewTrajectory(r.physics, GRENADE_CONFIG, type, t, DT, createPreview());
        const run = (): string => {
          launch(r.physics, GRENADE_CONFIG, t, s);
          for (let i = 0; i < 2000; i++) {
            const e = stepFlight(r.physics, GRENADE_CONFIG, type, s, DT);
            if (e === 'contact' || e === 'fuse') break;
          }
          return JSON.stringify([s.position, s.age]);
        };
        const first = run();
        expect(first).toBe(JSON.stringify([p.end, p.time]));
        expect(run()).toBe(first);
        expect(p.count).toBeGreaterThan(0);
      }
    }
  });

  it('不穿牆：對薄牆、地面與貼牆投擲，任何一步都留在同一側；反彈型最後停在地面上', () => {
    const r = rig({ wall: true });
    const s = createFlightState();
    for (const type of Object.values(GRENADE_TYPES)) {
      for (const z of [0, -7.75]) {
        launch(r.physics, { ...GRENADE_CONFIG, throwSpeed: 60 }, { eye: v(0, 1.65, z), yaw: 0, pitch: 0, velocity: v() }, s);
        for (let i = 0; i < 600; i++) {
          const e = stepFlight(r.physics, GRENADE_CONFIG, type, s, DT);
          expect(s.position.z).toBeGreaterThan(-7.9);
          expect(s.position.y).toBeGreaterThan(0);
          if (e === 'contact' || e === 'fuse') break;
        }
      }
    }
    const long = { ...GRENADE_TYPES.frag!, fuse: 8 };
    launch(r.physics, GRENADE_CONFIG, { eye: r.eye, yaw: Math.PI, pitch: 0, velocity: v() }, s);
    for (let i = 0; i < 900; i++) stepFlight(r.physics, GRENADE_CONFIG, long, s, DT);
    expect(s.rest).toBe(true);
    expect(s.position.y).toBeLessThan(0.2);
  });

  it('系統實際投擲落在瞄準時預覽的位置', () => {
    const r = rig({ grenade: module('grenade', 'arc') });
    r.input.setPitch(0.2);
    r.input.down('grenade');
    r.step(10);
    expect(r.grenades.aiming).toBe(true);
    const end = { ...r.grenades.updatePreview()!.end };
    let at: Vec3Like | null = null;
    r.bus.on('player:grenade', (e) => {
      if (e.phase === 'detonate') at = { ...e.position };
    });
    r.input.up('grenade');
    r.step(300);
    expect(at).toEqual(end);
  });
});

// ── 輸入與充能 ─────────────────────────────────────────

describe('手雷的操作與充能', () => {
  it('按住不投、放開投出；點按立即投出；開鏡與換武器取消且不消耗；失去按住（暫停）視為取消', () => {
    const r = rig();
    r.input.down('grenade');
    r.step(60);
    expect(r.grenades.stats.thrown).toBe(0);
    r.input.up('grenade');
    r.step();
    expect([r.grenades.stats.thrown, r.grenades.charges]).toEqual([1, 1]);
    r.step(60);
    for (const cancel of ['ads', 'weaponNext', 'weapon2'] as Action[]) {
      r.input.down('grenade');
      r.step(3);
      r.input.tap(cancel);
      r.step();
      expect(r.grenades.aiming).toBe(false);
      r.input.up('grenade');
      r.step(2);
    }
    expect(r.grenades.stats.thrown).toBe(1);
    // 按住狀態在沒有 released 邊緣的情況下消失（輸入重設）：取消。
    r.input.down('grenade');
    r.step(2);
    r.input.up('grenade');
    r.input.build();
    r.step();
    expect([r.grenades.aiming, r.grenades.stats.thrown]).toEqual([false, 1]);
    r.input.tap('grenade');
    r.step();
    expect(r.grenades.stats.thrown).toBe(2);
  });

  it('每 14 s 回充一枚、不超過上限；沒有數量時提示而不投出；間隔限制', () => {
    const r = rig();
    expect(r.grenades.throwNow()).toBe(true);
    expect(r.grenades.throwNow()).toBe(false);
    r.step(60);
    expect(r.grenades.throwNow()).toBe(true);
    r.step(60);
    r.input.tap('grenade');
    r.step();
    expect(r.grenades.deniedAt).toBe(r.grenades.time);
    expect(r.grenades.stats.thrown).toBe(2);
    const ready: number[] = [];
    r.bus.on('player:grenadeReady', (e) => ready.push(e.charges));
    r.step(Math.round(GRENADE_CONFIG.rechargeTime * 120 * 2));
    expect(ready).toEqual([1, 2]);
    r.step(3000);
    expect([r.grenades.charges, r.grenades.progress]).toEqual([2, 0]);
    r.grenades.throwNow();
    r.grenades.addCharge(0.5);
    r.grenades.addCharge(5);
    expect([r.grenades.charges, r.grenades.progress]).toEqual([2, 0]);
  });

  it('死亡取消瞄準但飛行中的照常；換關卡清空並在載入後充滿', () => {
    const r = rig();
    r.grenades.throwNow();
    r.step(60);
    r.input.down('grenade');
    r.step(2);
    r.bus.emit('player:died', { source: 'x', weaponId: '', deaths: 1 });
    expect(r.grenades.aiming).toBe(false);
    expect(r.grenades.pool.activeCount).toBe(1);
    r.bus.emit('level:unloaded', { id: 'a' });
    expect(r.grenades.pool.activeCount).toBe(0);
    r.bus.emit('level:loaded', { id: 'b', name: '' });
    expect(r.grenades.charges).toBe(2);
  });
});

// ── 5 種手雷 ───────────────────────────────────────────

describe('手雷效果', () => {
  const blast = (r: ReturnType<typeof rig>, pitch = -0.35, steps = 420): void => {
    r.input.setPitch(pitch);
    r.step();
    expect(r.grenades.throwNow()).toBe(true);
    r.step(steps);
  };

  it('碎裂：引信燒完爆炸、距離衰減、牆後不受傷；等級與加成提高傷害', () => {
    const r = rig({ wall: true });
    const near = r.target(v(1.5, 0.8, -6));
    const far = r.target(v(-4.5, 0.8, -6));
    const behind = r.target(v(0, 0.8, -9.5));
    blast(r);
    expect(r.events.filter((e) => e === 'g:detonate').length).toBe(1);
    expect(near.total).toBeGreaterThan(0);
    expect(behind.total).toBe(0);
    if (far.total > 0) expect(near.total).toBeGreaterThan(far.total);
    const base = r.grenades.damageOf();
    expect(base).toBe(GRENADE_TYPES.frag!.damage);
    r.state.grenade = module('grenade', 'frag', 20);
    expect(r.grenades.damageOf()).toBeCloseTo(base * levelScale(20) * r.stats.get('grenadeDamage'), 6);
  });

  it('電弧：碰到就爆並感電；冷凍：範圍內立刻凍結', () => {
    const arc = rig({ grenade: module('grenade', 'arc') });
    const a = arc.target(v(1, 0.8, -5));
    blast(arc, -0.3, 120);
    expect(a.total).toBeGreaterThan(0);
    expect(arc.status.peek(a)?.active).toBe(true);
    const cryo = rig({ grenade: module('grenade', 'cryo') });
    const c = cryo.target(v(1, 0.8, -5));
    const d = cryo.target(v(-1.5, 0.8, -6));
    blast(cryo, -0.3, 120);
    expect(cryo.status.peek(c)?.frozen).toBe(true);
    expect(cryo.status.peek(d)?.frozen).toBe(true);
  });

  it('黏性：黏在敵人身上會跟著移動，1.1 s 後引爆且傷害更高；黏在牆上也會引爆', () => {
    const r = rig({ grenade: module('grenade', 'sticky'), wall: true });
    const t = r.target(v(0, 1.65, -5));
    r.input.setPitch(0);
    r.step();
    r.grenades.throwNow();
    for (let i = 0; i < 120 && r.active()?.state !== 'stuck'; i++) r.step();
    const g = r.active()!;
    expect(g.state).toBe('stuck');
    expect(g.target).toBe(t);
    const z = g.position.z;
    t.center.z += 1;
    r.step();
    expect(g.position.z).toBeCloseTo(z + 1, 5);
    t.center.z -= 1;
    expect(t.total).toBe(0);
    r.step(140);
    expect(t.hits.length).toBe(1);
    const sticky = GRENADE_TYPES.sticky!;
    expect(t.total).toBeGreaterThan(sticky.damage * sticky.minMult * sticky.stuckMult!);
    const wall = rig({ grenade: module('grenade', 'sticky'), wall: true });
    blast(wall, 0, 60);
    expect(wall.active()?.state).toBe('stuck');
    expect(wall.active()?.target).toBeNull();
    wall.step(140);
    expect(wall.events).toContain('g:detonate');
  });

  it('奇點：持續拉扯有 drag 的目標（牆後不拉），結束時爆炸；沒有 drag 的目標只受爆炸傷害', () => {
    const r = rig({ grenade: module('grenade', 'singularity'), wall: true });
    const pulled = r.target(v(3, 0.8, -5)) as TestTarget & Damageable;
    const hidden = r.target(v(0, 0.8, -11)) as TestTarget & Damageable;
    const calls = { pulled: 0, hidden: 0 };
    pulled.drag = (_c, speed, dt) => {
      expect([speed, dt]).toEqual([GRENADE_TYPES.singularity!.field!.speed, DT]);
      calls.pulled++;
      return true;
    };
    hidden.drag = () => (calls.hidden++, true);
    const boss = r.target(v(-2, 0.8, -5));
    r.input.setPitch(-0.3);
    r.step();
    r.grenades.throwNow();
    r.step(60);
    expect(r.active()?.state).toBe('field');
    expect(boss.total).toBe(0);
    r.step(400);
    expect(calls.pulled).toBeGreaterThan(200);
    expect(calls.hidden).toBe(0);
    expect(boss.total).toBeGreaterThan(0);
    expect(r.grenades.pool.activeCount).toBe(0);
  });

  it('自傷：基礎傷害的 35% × 衰減，與物品等級無關；有擊退；自傷不充能', () => {
    const hurt = (level: number): number => {
      const r = rig({ grenade: module('grenade', 'arc', level) });
      r.input.setPitch(-1.4);
      r.step();
      r.grenades.throwNow();
      r.step(60);
      expect(r.impulses.length).toBe(1);
      const self = r.damage.filter((d) => d.target === (r.health as Damageable));
      expect(self.length).toBe(1);
      expect(r.overdrive.charge).toBe(0);
      return self[0]!.amount;
    };
    const a = hurt(1);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThanOrEqual(GRENADE_TYPES.arc!.damage * GRENADE_CONFIG.selfDamageMult + 1e-6);
    expect(hurt(30)).toBeCloseTo(a, 5);
  });

  it('不認得的類型以碎裂手雷運作', () => {
    expect(grenadeType('future').id).toBe('frag');
    expect(grenadeType('toString').id).toBe('frag');
    expect(overdriveType('__proto__').id).toBe('overclock');
  });
});

// ── 奇點 × 真的敵人 ─────────────────────────────────────

describe('奇點的界線（導航網格）', () => {
  let physics: Physics;
  let nav: NavWorld;
  let manager: EnemyManager;
  const data = {
    id: 'pit',
    name: '',
    version: 1,
    primitives: [
      boxMinMax('floor', [-12, -0.5, -12], [12, 0, 12], 'floor'),
      boxMinMax('wall', [4, 0, -6], [4.5, 4, 6]),
    ],
    spawnPoints: [{ id: 's', pos: [0, 0, 0] as [number, number, number], yaw: 0 }],
    checkpoints: [],
    killVolumes: [],
    zones: [],
    labels: [],
  };
  beforeAll(async () => {
    await NavWorld.init();
    physics = new Physics();
    for (const [c, h] of [[v(0, -0.25, 0), v(12, 0.25, 12)], [v(4.25, 2, 0), v(0.25, 2, 6)]] as const) {
      physics.createStaticCollider(RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(c.x, c.y, c.z).setCollisionGroups(COLLISION_PRESETS.world));
    }
    physics.syncQueries();
    nav = new NavWorld();
    nav.build(data as never);
    expect(nav.available).toBe(true);
    const graph = new FlyGraph();
    graph.build(physics, [-12, 0, -12] as never, [12, 10, 12] as never, 0);
    manager = new EnemyManager({ physics, bus: new EventBus<GameEvents>(), nav, flyGraph: graph, getPlayer: () => null, getPlayerTarget: () => null, config: { ...AI_CONFIG, enabled: false }, seed: 1 });
  });
  afterAll(() => {
    manager.dispose?.();
    nav.dispose();
  });
  const pull = (def: EnemyDef, at: Vec3Like, to: Vec3Like, seconds = 2.4) => {
    const e = manager.spawn(def, at, { difficulty: 0 })!;
    manager.fixedUpdate(DT);
    const c = v();
    const start = dist(e.getCenter(v()), to);
    for (let i = 0; i < seconds * 120; i++) {
      e.drag(to, 7, DT);
      manager.fixedUpdate(DT);
      physics.step(DT);
      e.getCenter(c);
      expect(Math.abs(c.x)).toBeLessThan(12.1);
      expect(c.y).toBeGreaterThan(0);
    }
    const end = dist(c, to);
    e.applyDamage(Object.assign(createDamageInfo(), { amount: 1e9, target: e, source: 'player', weaponId: 'x' }));
    for (let i = 0; i < 600; i++) manager.fixedUpdate(DT);
    return { moved: start - end, at: { ...c }, e };
  };

  it('地面敵人被拉近；重型明顯較慢；不會被拉進牆裡或拉出地圖', () => {
    const light = pull(HOUND, v(-8, 0, 0), v(0, 0.3, 0), 0.6);
    const heavy = pull(BULWARK, v(-8, 0, 0), v(0, 0.3, 0), 0.6);
    expect(light.moved).toBeGreaterThan(2.5);
    expect(heavy.moved).toBeGreaterThan(0.2);
    expect(heavy.moved).toBeLessThan(light.moved * 0.5);
    // 牆在中間：停在牆前。
    const blocked = pull(HOUND, v(0, 0, 0), v(9, 0.3, 0));
    expect(blocked.at.x).toBeLessThan(4);
    // 中心在平台外：停在邊緣內。
    const edge = pull(HOUND, v(-9, 0, 8), v(-20, 0.3, 8));
    expect(edge.at.x).toBeGreaterThan(-12);
    expect(ELITE_DRAG_MULT).toBeLessThan(1);
  });

  it('飛行敵人被拉向中心且不穿牆；Boss 與固定目標不受拉扯', () => {
    const fly = pull(STINGER, v(-4, 3, 0), v(0, 0.3, 0), 1.5);
    expect(fly.moved).toBeGreaterThan(1);
    const wall = pull(STINGER, v(0, 2, 0), v(9, 2, 0));
    expect(wall.at.x).toBeLessThan(4);
    for (const x of Object.values(bossModule)) if (typeof x === 'function' && x.prototype) expect('drag' in x.prototype).toBe(false);
    const fixed = pull({ ...HOUND, id: 'fixed', stationary: true } as EnemyDef, v(-8, 0, 4), v(0, 0.3, 4), 0.5);
    expect(Math.abs(fixed.moved)).toBeLessThan(0.05);
  });
});

// ── 超載充能 ───────────────────────────────────────────

const dmg = (amount: number, weaponId: string, target: Damageable, source: 'player' | 'other' = 'player'): DamageInfo => Object.assign(createDamageInfo(), { amount, weaponId, target, source });

describe('超載充能', () => {
  it('依傷害與武器等級充能、單次上限、手雷折半；自傷、敵方與超載傷害為 0；充滿只通知一次', () => {
    const r = rig();
    const t = new TestTarget('a', v());
    const o = r.overdrive;
    const unit = OVERDRIVE_CONFIG.chargeDamage;
    expect(o.gainOf(dmg(unit * 0.01, 'rifle', t))).toBeCloseTo(0.01, 9);
    r.state.weaponLevel = 20;
    expect(o.gainOf(dmg(unit * 0.01 * levelScale(20), 'rifle', t))).toBeCloseTo(0.01, 9);
    expect(o.gainOf(dmg(1e9, 'rifle', t))).toBe(OVERDRIVE_CONFIG.maxGainPerHit);
    expect(o.gainOf(dmg(unit * 0.01, 'grenade:frag', t))).toBeCloseTo(0.01 * OVERDRIVE_CONFIG.grenadeMult, 9);
    expect(o.gainOf(dmg(1000, 'overdrive:orbital', t))).toBe(0);
    expect(o.gainOf(dmg(1000, 'rifle', r.health))).toBe(0);
    expect(o.gainOf(dmg(1000, 'rifle', t, 'other'))).toBe(0);
    for (let i = 0; i < 40; i++) r.bus.emit('combat:damage', dmg(1e9, 'rifle', t));
    expect(o.charge).toBe(1);
    expect(r.events.filter((e) => e === 'o:ready').length).toBe(1);
  });

  it('未充滿時提示並不啟動；生效期間任何傷害都不充能，結束後才重新累積', () => {
    const r = rig();
    const t = new TestTarget('a', v());
    r.input.tap('overdrive');
    r.step();
    expect(r.events).toEqual(['o:denied']);
    r.overdrive.addCharge(1);
    r.input.tap('overdrive');
    r.step();
    expect(r.overdrive.active).toBe(true);
    for (let i = 0; i < 50; i++) r.bus.emit('combat:damage', dmg(1e9, 'rifle', t));
    r.overdrive.addCharge(0.5);
    expect(r.overdrive.charge).toBe(0);
    r.step(Math.ceil(OVERDRIVE_TYPES.overclock!.duration * 120) + 1);
    expect(r.overdrive.active).toBe(false);
    expect(r.overdrive.charge).toBe(0);
    r.bus.emit('combat:damage', dmg(1e9, 'rifle', t));
    expect(r.overdrive.charge).toBeGreaterThan(0);
  });
});

// ── 三種核心 ───────────────────────────────────────────

describe('時間緩流', () => {
  const slow = () => rig({ overdrive: module('overdrive', 'timeslow') });
  const start = (r: ReturnType<typeof rig>): void => {
    r.overdrive.addCharge(1);
    expect(r.overdrive.activate()).toBe(true);
  };

  it('世界倍率 0.3、持續 4 s（物品數值會延長），結束後還原', () => {
    const r = slow();
    start(r);
    expect(r.world.map((w) => w.timeScale)).toEqual([r.overdrive.timeScale, r.overdrive.timeScale]);
    expect(r.overdrive.timeScale).toBeCloseTo(0.3 / r.stats.get('overdrivePower'), 9);
    r.step(Math.round(r.overdrive.duration * 120) - 2);
    expect(r.overdrive.active).toBe(true);
    r.step(4);
    expect(r.world[0]!.timeScale).toBe(1);
    expect(r.events.at(-1)).toBe('o:end:true');
  });

  it('死亡、換關卡、返回標題、中斷與重設都還原為 1', () => {
    const cuts: ((r: ReturnType<typeof rig>) => void)[] = [
      (r) => r.bus.emit('player:died', { source: 'x', weaponId: '', deaths: 1 }),
      (r) => r.bus.emit('level:unloaded', { id: 'a' }),
      (r) => r.bus.emit('game:mode', { from: 'paused', to: 'title' } as GameEvents['game:mode']),
      (r) => r.overdrive.cancel(),
      (r) => r.overdrive.reset(),
      (r) => r.overdrive.dispose(),
    ];
    for (const cut of cuts) {
      const r = slow();
      start(r);
      r.step(30);
      expect(r.world[0]!.timeScale).toBeLessThan(1);
      cut(r);
      expect(r.world.map((w) => w.timeScale)).toEqual([1, 1]);
      expect(r.overdrive.active).toBe(false);
      expect(r.events).toContain('o:end:false');
    }
  });

  it('狀態效果的時間跟著變慢；固定步長不變', () => {
    const r = slow();
    const a = new StatusEffects({});
    const b = new StatusEffects({});
    b.timeScale = 0.3;
    const ta = new TestTarget('a', v());
    const tb = new TestTarget('b', v());
    for (const [s, t] of [[a, ta], [b, tb]] as const) s.onWeaponDamage(dmg(100, 'w', t), 100, { type: 'thermal', chance: 1, potency: 1 });
    // 0.3 倍的世界時間走 400 步 = 正常走 120 步。
    for (let i = 0; i < 120; i++) a.fixedUpdate(DT);
    for (let i = 0; i < 120; i++) b.fixedUpdate(DT);
    expect(tb.total).toBeLessThan(ta.total);
    for (let i = 0; i < 280; i++) b.fixedUpdate(DT);
    expect(ta.total).toBeGreaterThan(0);
    expect(tb.hits.length).toBe(ta.hits.length);
    expect(tb.total).toBeCloseTo(ta.total, 4);
    expect(r.overdrive.config).toBe(OVERDRIVE_CONFIG);
  });

  it('玩家移動與射擊在緩流前後逐步完全相同（同一份輸入）', () => {
    const run = (withSlow: boolean): string => {
      const sim = new MovementSim({ primitives: [floorBox('f', -80, 80, -80, 80), boxMinMax('w', [6, 0, -20], [7, 6, 20])] });
      const ballistics = new Ballistics({ physics: sim.physics, bus: sim.bus });
      const weapons = new WeaponSim({ bus: sim.bus, ballistics, player: sim.player, loadout: defaultLoadout(), seed: 3 });
      const status = new StatusEffects({ bus: sim.bus });
      const world = [status];
      const stats = stats0();
      const od = new OverdriveSystem({
        physics: sim.physics,
        ballistics,
        stats,
        getFrame: () => createInputFrame(),
        getEye: () => v(0, 1.6, 0),
        getItem: () => ({ variant: 'timeslow', itemLevel: 1 }),
        weaponLevel: () => 1,
        grenadeLevel: () => 1,
        setTimeScale: (s) => {
          for (const w of world) w.timeScale = s;
        },
      });
      const log: number[] = [];
      for (let i = 0; i < 720; i++) {
        if (i === 100 && withSlow) {
          od.addCharge(1);
          expect(od.activate()).toBe(true);
        }
        if (i === 0) sim.input.down('moveForward');
        if (i === 60) sim.input.down('moveRight');
        if (i % 90 === 30) sim.input.tap('jump');
        if (i === 200) sim.input.tap('dash');
        if (i === 120) weapons.input.down('fire');
        if (i === 420) weapons.input.up('fire').tap('reload');
        sim.input.setYaw(Math.sin(i / 50));
        weapons.view.yaw = sim.input.yaw;
        od.step(DT);
        sim.step();
        weapons.step();
        status.fixedUpdate(DT);
        if (withSlow && i === 300) expect(status.timeScale).toBeLessThan(1);
        const p = sim.player.position;
        log.push(p.x, p.y, p.z, sim.player.velocity.x, sim.player.velocity.y, weapons.manager.active?.ammo ?? -1, weapons.count('weapon:fire'), weapons.view.pitch);
      }
      expect(weapons.count('weapon:fire')).toBeGreaterThan(10);
      return JSON.stringify(log);
    };
    expect(run(true)).toBe(run(false));
  });
});

describe('武器超頻', () => {
  it('射速 +50%、不消耗彈匣；結束後彈匣與備彈就是啟動前的值，射速還原', () => {
    const r = rig();
    const def = createArchetype('assault_rifle')!;
    const sim = new WeaponSim({
      loadout: [def],
      perkHost: { weaponMods: (_d: unknown, out: ReturnType<typeof createWeaponMods>) => (Object.assign(out, createWeaponMods()), r.overdrive.applyWeaponMods(out)) } as never,
    });
    sim.run(1.5);
    const shots = (seconds: number): number => {
      const n = sim.count('weapon:fire');
      sim.run(seconds);
      return sim.count('weapon:fire') - n;
    };
    sim.input.down('fire');
    const normal = shots(1);
    sim.input.up('fire');
    sim.run(0.3);
    const w = sim.manager.active!;
    const before = [w.ammo, w.reserve];
    r.overdrive.addCharge(1);
    r.overdrive.activate();
    sim.input.down('fire');
    const fast = shots(6);
    expect([w.ammo, w.reserve]).toEqual(before);
    expect(fast / 6 / normal).toBeGreaterThan(1.4);
    expect(fast / 6 / normal).toBeLessThan(1.6);
    if (def.ammo.type === 'mag') expect(fast).toBeGreaterThan(def.ammo.mag);
    sim.input.up('fire');
    sim.run(0.3);
    r.overdrive.cancel();
    sim.step();
    expect([w.ammo, w.reserve]).toEqual(before);
    sim.input.down('fire');
    expect(Math.abs(shots(1) - normal)).toBeLessThanOrEqual(1);
    expect(w.ammo).toBeLessThan(before[0]!);
  });

  it('空彈匣與換彈中都能立刻開火；過熱式武器不再升溫、過熱中也能射擊，結束後維持原本的熱量', () => {
    const mods = createWeaponMods();
    const host = { weaponMods: (_d: unknown, out: ReturnType<typeof createWeaponMods>) => void Object.assign(out, mods) } as never;
    const sim = new WeaponSim({ loadout: [createArchetype('assault_rifle')!], perkHost: host });
    sim.run(1.5);
    const w = sim.manager.active!;
    w.ammo = 0;
    sim.input.tap('reload');
    sim.run(0.2);
    const n = sim.count('weapon:fire');
    Object.assign(mods, { freeAmmo: true, rate: 1.5 });
    sim.input.down('fire');
    sim.run(0.3);
    expect(sim.count('weapon:fire')).toBeGreaterThan(n);
    expect(w.ammo).toBe(0);
    Object.assign(mods, createWeaponMods());
    sim.run(0.1);
    const stop = sim.count('weapon:fire');
    sim.run(0.2);
    expect(sim.count('weapon:fire')).toBe(stop);
    const heat = createArchetype('beam_gun')!;
    const hs = new WeaponSim({ loadout: [heat], perkHost: host });
    hs.run(1.5);
    Object.assign(mods, { freeAmmo: true, rate: 1.5 });
    hs.input.down('fire');
    hs.run(3);
    expect(hs.manager.active!.heat).toBe(0);
    expect(hs.manager.active!.overheated).toBe(false);
  });
});

describe('軌道打擊', () => {
  it('標記瞄準的地面，預警 1.4 s 後依序落下 8 發；落點可重現、在範圍內、不穿牆；不充能', () => {
    const run = () => {
      const r = rig({ overdrive: module('overdrive', 'orbital'), wall: true });
      const t = r.target(v(0, 0.8, -5));
      r.input.setPitch(-0.32);
      r.overdrive.addCharge(1);
      r.input.tap('overdrive');
      r.step();
      const s = r.overdrive.strike;
      expect(s.center.y).toBeCloseTo(0, 3);
      const shells = r.overdrive.shells.slice(0, r.overdrive.shellCount).map((x) => ({ ...x.position }));
      for (const p of shells) {
        expect(dist(p, s.center)).toBeLessThanOrEqual(OVERDRIVE_TYPES.orbital!.strike!.spread + 1e-6);
        expect(p.z).toBeGreaterThan(-7.9);
      }
      r.step(Math.round(1.35 * 120));
      expect(r.overdrive.stats.shells).toBe(0);
      r.step(600);
      expect(r.overdrive.stats.shells).toBe(shells.length);
      expect(shells.length).toBe(Math.round(8 * r.stats.get('overdriveDuration')));
      expect(t.total).toBeGreaterThan(0);
      expect(r.overdrive.charge).toBe(0);
      expect(r.world[0]!.timeScale).toBe(1);
      return JSON.stringify([shells, t.hits.map((h) => h.amount)]);
    };
    expect(run()).toBe(run());
  });

  it('看不到地面時不啟動、不消耗；死亡中斷後不再落下', () => {
    const r = rig({ overdrive: module('overdrive', 'orbital') });
    r.overdrive.addCharge(1);
    r.eye.x = 500;
    r.step();
    expect(r.overdrive.activate()).toBe(false);
    expect(r.overdrive.charge).toBe(1);
    r.eye.x = 0;
    r.input.setPitch(-0.5);
    r.step();
    expect(r.overdrive.activate()).toBe(true);
    r.step(60);
    r.bus.emit('player:died', { source: 'x', weaponId: '', deaths: 1 });
    r.step(600);
    expect(r.overdrive.stats.shells).toBe(0);
  });
});

// ── 擊殺歸屬 ───────────────────────────────────────────

class Host implements GearHost {
  restored = 0;
  grenade = 0;
  extra: number[] = [];
  charge = 0;
  shield() {
    return { alive: true, shield: 0, maxShield: 100 };
  }
  restoreShield(a: number) {
    this.restored += a;
    return a;
  }
  shockwave() {
    return true;
  }
  impulse() {}
  viewDir(out: Vec3Like) {
    return out;
  }
  yank() {
    return false;
  }
  grappleRange() {
    return 30;
  }
  speed() {
    return 0;
  }
  refreshMobility() {}
  grenadeCharge(n: number) {
    this.grenade += n;
  }
  extraGrenade(m: number) {
    this.extra.push(m);
  }
  overdriveCharge(f: number) {
    this.charge += f;
  }
}

describe('擊殺歸屬與詞綴', () => {
  it('手雷與砲彈的擊殺各只算一次、來源是玩家；同一枚手雷對同一目標只有一筆傷害', () => {
    const r = rig({ grenade: module('grenade', 'arc'), overdrive: module('overdrive', 'orbital') });
    const a = r.target(v(0.8, 0.8, -5), 10, 'a');
    const b = r.target(v(-0.8, 0.8, -5), 1e6, 'b');
    const sources = new Set<string>();
    r.bus.on('combat:damage', (d) => sources.add(d.source));
    r.input.setPitch(-0.35);
    r.step();
    r.grenades.throwNow();
    r.step(120);
    expect(r.damage.filter((d) => d.target === (a as Damageable) && d.isKill).length).toBe(1);
    expect(r.damage.filter((d) => d.target === (b as Damageable) && d.weaponId.startsWith('grenade:')).length).toBeGreaterThanOrEqual(1);
    const c = r.target(v(0.5, 0.8, -4.5), 10, 'c');
    r.overdrive.addCharge(1);
    expect(r.overdrive.activate()).toBe(true);
    r.step(600);
    expect(r.damage.filter((d) => d.target === (c as Damageable) && d.isKill).length).toBe(1);
    expect([...sources]).toEqual(['player']);
  });

  it('每個手雷與超載詞綴都有實際效果', () => {
    for (const affix of Object.values(MODULE_AFFIXES).filter((a) => SUPPORT_SLOT_IDS.includes(a.slot))) {
      const bus = new EventBus<GameEvents>();
      const stats = stats0();
      const host = new Host();
      const backpack = new Backpack(5);
      const gear = new GearSystem({ stats, bus, host, getModules: () => backpack.modules });
      const read = (): string =>
        JSON.stringify([stats.get('grenadeCharges'), stats.get('grenadeDamage'), stats.get('grenadeRadius'), stats.get('overdriveCharge'), stats.get('overdriveDuration'), stats.get('overdrivePower'), stats.get('weaponDamage'), stats.get('moveSpeed'), host.restored, host.grenade, host.extra, host.charge]);
      const play = (): string => {
        const ev = { type: 'frag', extra: false, position: v(), radius: 1 };
        const od = { type: 'overclock', reason: '' as const, position: v() };
        const out = [read()];
        bus.emit('player:grenade', { phase: 'throw', ...ev });
        bus.emit('player:grenade', { phase: 'throw', ...ev, extra: true });
        bus.emit('target:killed', { id: 'x', kind: 'dummy', weaponId: 'rifle', point: v() } as never);
        bus.emit('player:overdrive', { phase: 'start', natural: false, ...od });
        out.push(read());
        bus.emit('player:overdrive', { phase: 'end', natural: true, ...od });
        return [...out, read()].join('|');
      };
      const slot = affix.slot as 'grenade' | 'overdrive';
      const m = module(slot, slot === 'grenade' ? 'frag' : 'overclock');
      backpack.setModule(slot, m);
      gear.sync(true);
      const before = play();
      host.restored = host.grenade = host.charge = 0;
      host.extra = [];
      gear.resetEffects();
      backpack.setModule(slot, { ...m, uid: 'with', affixes: [{ kind: affix.kind, id: affix.id, tier: 2, roll: 0.5 }] });
      gear.sync(true);
      expect(play(), affix.id).not.toBe(before);
      // 額外投出的手雷不會再觸發（不連鎖）。
      expect(host.extra.length).toBeLessThanOrEqual(1);
      // 回充與保留的充能都小於一次的消耗。
      expect(host.grenade).toBeLessThan(1);
      expect(host.charge).toBeLessThan(0.5);
    }
  });
});

// ── 模組生成 ───────────────────────────────────────────

describe('手雷模組與超載核心的生成', () => {
  it('同一種子完全相同；約三分之一的模組是新欄位；每種類型都會出現；類型不改變其他擲值', () => {
    const seen = new Map<string, number>();
    let support = 0;
    const N = 1500;
    for (let seed = 1; seed <= N; seed++) {
      const m = generateModule({ level: 12, seed });
      if (seed <= 100) expect(JSON.stringify(generateModule({ level: 12, seed }))).toBe(JSON.stringify(m));
      if (SUPPORT_SLOT_IDS.includes(m.slot)) {
        support++;
        expect(m.variant).toBeTruthy();
        seen.set(m.variant!, (seen.get(m.variant!) ?? 0) + 1);
      } else expect(m.variant).toBeUndefined();
    }
    expect(support / N).toBeGreaterThan(0.27);
    expect(support / N).toBeLessThan(0.4);
    expect([...seen.keys()].sort()).toEqual([...Object.keys(GRENADE_TYPES), ...Object.keys(OVERDRIVE_TYPES)].sort());
    const a = generateModule({ level: 12, seed: 8, slot: 'grenade', variant: 'frag' });
    const b = generateModule({ level: 12, seed: 8, slot: 'grenade', variant: 'cryo' });
    expect({ ...a, variant: '', name: '' }).toEqual({ ...b, variant: '', name: '' });
  });

  it('物品卡資料列出類型與數字；效果含全部基礎數值', () => {
    for (const slot of SUPPORT_SLOT_IDS) {
      for (const id of Object.keys(MODULE_TYPES[slot].variants!)) {
        const m = generateModule({ level: 10, seed: 4, slot, variant: id });
        const s = summarizeModule(m);
        expect(s.variant?.name).toBe(moduleVariant(slot, id)!.name);
        expect(s.variant?.numbers).toMatch(/\d/);
        const fx = moduleEffects(m);
        for (const st of MODULE_TYPES[slot].stats) expect(fx.mods.some((x) => x.stat === st.stat)).toBe(true);
      }
    }
  });
});

// ── 存檔 ───────────────────────────────────────────────

describe('存檔（格式 1，相容新增）', () => {
  const round = (d: ReturnType<typeof createSaveData>) => {
    const json = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 2, gameVersion: '0.1.0' })));
    const r = parseSave(json);
    if (r.kind !== 'ok') throw new Error(r.kind);
    return { json, data: r.data };
  };

  it('往返：裝備、背包與倉庫裡的新模組完整保留；格式仍為 1', () => {
    const d = createSaveData(1, 5);
    const g = generateModule({ level: 9, seed: 21, slot: 'grenade', variant: 'singularity' });
    const o = generateModule({ level: 9, seed: 22, slot: 'overdrive', variant: 'orbital' });
    d.equipped.modules.grenade = g;
    d.equipped.modules.overdrive = o;
    d.inventory.push(generateModule({ level: 9, seed: 23, slot: 'grenade', variant: 'arc' }));
    const { json, data } = round(d);
    expect(json.format).toBe(1);
    expect(data.equipped.modules.grenade).toEqual(g);
    expect(data.equipped.modules.overdrive).toEqual(o);
    expect((data.inventory[0] as ModuleItem).variant).toBe('arc');
  });

  it('舊存檔沒有新欄位：讀成空欄，制式手雷與制式超頻可用', () => {
    const { json } = round(createSaveData(1, 5));
    delete json.equipped.modules.grenade;
    delete json.equipped.modules.overdrive;
    const r = parseSave(json);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect([r.data.equipped.modules.grenade, r.data.equipped.modules.overdrive]).toEqual([null, null]);
    const sys = rig();
    expect([sys.grenades.type.id, sys.overdrive.type.id, sys.grenades.charges]).toEqual(['frag', 'overclock', 2]);
  });

  it('不認得的類型原樣保留並以預設類型運作；損壞的類型整件原樣保留，不影響讀取', () => {
    const m = generateModule({ level: 9, seed: 21, slot: 'grenade', variant: 'frag' });
    const s = JSON.parse(JSON.stringify(serializeModule(m)));
    const future = parseModule({ ...s, variant: 'black-hole-mk2' })!;
    expect(future.variant).toBe('black-hole-mk2');
    expect(JSON.parse(JSON.stringify(serializeModule(future))).variant).toBe('black-hole-mk2');
    expect(summarizeModule(future).variant?.name).toBe(GRENADE_TYPES.frag!.name);
    for (const bad of [5, '', null, {}, 'x'.repeat(200)]) {
      const broken = { ...s, uid: 'bad', variant: bad };
      const { json } = round(createSaveData(1, 5));
      json.inventory.push(broken);
      json.equipped.modules.grenade = broken;
      const r = parseSave(json);
      expect(r.kind).toBe('ok');
      if (r.kind !== 'ok') return;
      expect(r.data.equipped.modules.grenade).toBeNull();
      expect(JSON.stringify(serializeSave(r.data, { savedAt: 3, gameVersion: '0.1.0' }))).toContain(JSON.stringify(broken));
    }
    // 沒有類型的舊欄位不寫出 variant。
    expect('variant' in (serializeModule(generateModule({ level: 3, seed: 2, slot: 'shield' })) as object)).toBe(false);
  });
});

// ── 輸入位元 ───────────────────────────────────────────

describe('第 31、32 個輸入位元', () => {
  it('手雷與超載在尾端；held、pressed、released 的判斷正確（1 << 31 為負數也一樣）', () => {
    expect(ACTIONS.length).toBe(32);
    expect(ACTIONS.slice(-2)).toEqual(['grenade', 'overdrive']);
    expect(ACTION_BIT.overdrive >>> 0).toBe(2 ** 31);
    for (const a of ['grenade', 'overdrive'] as const) {
      const input = new ScriptedInput();
      input.down(a);
      const f = input.build();
      expect([isHeld(f, a), wasPressed(f, a), wasReleased(f, a)]).toEqual([true, true, false]);
      expect(f.held).toBeGreaterThan(0);
      for (const other of ACTIONS) if (other !== a) expect(isHeld(f, other)).toBe(false);
      input.up(a);
      const g = input.build();
      expect([isHeld(g, a), wasReleased(g, a)]).toEqual([false, true]);
    }
  });

  it('預設鍵 G 與 X；舊設定補上預設值，已被綁走的鍵不搶走', () => {
    expect(DEFAULT_BINDINGS.grenade).toEqual(['KeyG']);
    expect(DEFAULT_BINDINGS.overdrive).toEqual(['KeyX']);
    const old: Record<string, readonly string[]> = { ...DEFAULT_BINDINGS };
    delete old.grenade;
    delete old.overdrive;
    const filled = parseBindings({ version: 1, values: old });
    expect([filled.map.grenade, filled.map.overdrive]).toEqual([['KeyG'], ['KeyX']]);
    const taken = parseBindings({ version: 1, values: { ...old, melee: ['KeyG'] } });
    expect(taken.map.melee).toEqual(['KeyG']);
    expect(taken.map.grenade).toEqual([]);
    expect(taken.map.overdrive).toEqual(['KeyX']);
  });
});

// ── 技能與平衡 ─────────────────────────────────────────

describe('技能節點與平衡', () => {
  it('科技樹的兩個新節點改變實際數值', () => {
    for (const [id, stat, better] of [['tech.ordnance', 'grenadeRechargeTime', -1], ['tech.capacitor', 'overdriveCharge', 1]] as const) {
      const node = SKILL_NODES.find((n) => n.id === id)!;
      const s = stats0();
      const base = s.get(stat);
      let last = base;
      for (let rank = 1; rank <= node.maxRank; rank++) {
        applySkillStats(s, SKILL_NODES, (x) => (x === id ? rank : 0));
        expect((s.get(stat) - last) * better).toBeGreaterThan(0);
        last = s.get(stat);
      }
      const r = rig();
      applySkillStats(r.stats, SKILL_NODES, (x) => (x === id ? node.maxRank : 0));
      if (stat === 'grenadeRechargeTime') expect(r.grenades.rechargeTime).toBeLessThan(GRENADE_CONFIG.rechargeTime);
      else expect(r.overdrive.gainOf(dmg(10, 'rifle', new TestTarget('a', v())))).toBeGreaterThan(10 / OVERDRIVE_CONFIG.chargeDamage);
    }
  });

  it('平衡：每場 2–10 次超載、手雷占比 5–45%、超載占比 ≤ 35%；計畫文件的表與程式一致', () => {
    for (const d of [0, 1, 2, 3]) {
      for (const g of Object.values(GRENADE_TYPES)) {
        for (const c of Object.values(OVERDRIVE_TYPES)) {
          const e = evaluateSupport(g, c, d);
          expect(e.overdrives).toBeGreaterThan(1.5);
          expect(e.overdrives).toBeLessThan(10);
          expect(e.grenadeShare).toBeGreaterThan(0.05);
          expect(e.grenadeShare).toBeLessThan(0.45);
          expect(e.overdriveShare).toBeLessThan(0.35);
        }
      }
    }
    const doc = readFileSync(join(process.cwd(), 'docs/plans/M5-02-grenades-overdrive.md'), 'utf8').replace(/\r\n/g, '\n');
    expect(doc).toContain(supportMarkdown());
  });
});

const _slots: readonly ModuleSlotId[] = SUPPORT_SLOT_IDS;
void _slots;

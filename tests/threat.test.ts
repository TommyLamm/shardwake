// M7-19 敵方預警：形狀 = 判定（每一種敵人攻擊、Boss 攻擊與機關）、填滿 = 生效、排序與限量、畫面外指示、不配置記憶體。
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Enemy } from '@/ai/Enemy';
import type { AttackDef, EnemyDef } from '@/ai/EnemyDef';
import { ALL_ENEMY_DEFS } from '@/ai/enemies/roster';
import { ATTACK_CONFIG, AttackRunner, type AttackEnv, type AttackHost } from '@/ai/attacks';
import { Ordnance } from '@/ai/Ordnance';
import type { BossAttackDef, BossDef } from '@/boss/BossDef';
import { BIOME_BOSSES } from '@/boss/bosses';
import { HIT_PAD, LATER_DIM } from '@/boss/visuals/LightConstruct';
import { StageBody } from '@/boss/visuals/StageBody';
import type { HazardPlayer } from '@/boss/hazards';
import type { Damageable } from '@/combat/Damage';
import { HostileBolts } from '@/combat/HostileBolts';
import { sweepSphereCapsule } from '@/combat/sweep';
import { Rng } from '@/core/Rng';
import { defaultSettings, parseSettings } from '@/core/Settings';
import { fxBindings, unconvertedBindings } from '@/fx/language/bindings';
import { RESPONSE_IDS } from '@/fx/language/VisualLanguage';
import { arenaPit } from '@/fx/threat/adapters/boss';
import { EnemyThreats, type EnemyThreatSource } from '@/fx/threat/adapters/enemies';
import { drawPress, drawSpore, drawVent, moltenEdges } from '@/fx/threat/adapters/hazards';
import { STANDING } from '@/fx/threat/footprints';
import { enemyResponse } from '@/fx/threat/responses';
import { inShape, type ShapeDraw } from '@/fx/threat/ThreatShapes';
import { THREAT_STYLE } from '@/fx/threat/ThreatStyle';
import { INDICATOR, ThreatSystem, type Threat } from '@/fx/threat/ThreatSystem';
import { ForgeHazards, PRESS_CONFIG, pressState, type PressRuntime } from '@/hazards/ForgeHazards';
import type { MoltenZone, PressMarker } from '@/hazards/forgeMarkers';
import type { VentMarker } from '@/hazards/roomHazards';
import { inSpores, SPORE_CONFIG } from '@/hazards/SporeSystem';
import { VENT_CONFIG, ventHits, ventState } from '@/hazards/VentSystem';
import type { Vec3Like } from '@/physics/Physics';
import { BOSS_ARENA } from '@/world/levels/BossArena';
import { bossVisualRig, CX, CZ, DT, list, painted, uniform } from './helpers/bossVisualRig';
import { checkThreatCoverage, COVERAGE_LIMIT, samples, type Coverage } from './helpers/threatCoverage';

const v = (x: number, y: number, z: number): Vec3Like => ({ x, y, z });
const TARGET = { alive: true, applyDamage: () => ({ dealt: 1, killed: false }) } as unknown as Damageable;

function check(c: Coverage): void {
  expect(c.points, c.id).toBeGreaterThanOrEqual(2000);
  expect(c.hits, `${c.id}：取樣要涵蓋到判定範圍`).toBeGreaterThan(50);
  expect(c.missing, `${c.id}：會被打到卻沒畫`).toBe(0);
  expect(c.extra / c.points, `${c.id}：畫得比判定大`).toBeLessThanOrEqual(COVERAGE_LIMIT);
}

// ── 小兵 ─────────────────────────────────────────────

/** 一個站在原點、對著 +z 6 m 外玩家出手的假敵人；判定、時間與拋射物都是遊戲本身的程式。 */
function enemyRig(def: EnemyDef, a: AttackDef) {
  const flying = def.locomotion === 'flying';
  const start = v(0, flying ? 4 : 0, 0);
  const player = { feet: v(0, 0, 6), center: v(0, 0.9, 6), radius: 0.35, velocity: v(0, 0, 0), target: TARGET };
  const one: EnemyDef = { ...def, attacks: [a] };
  const runner = new AttackRunner(one);
  const ordnance = new Ordnance({ getPlayer: () => player });
  const bolts = new HostileBolts({ getPlayerCapsule: () => null } as unknown as ConstructorParameters<typeof HostileBolts>[0]);
  let motion = 0;
  const muzzle = (_a: AttackDef, out: Vec3Like): Vec3Like => Object.assign(out, v(start.x, start.y + (flying ? 0 : 1.2), start.z));
  const host = {
    id: 'e',
    def: one,
    rng: new Rng(3),
    position: start,
    canStartAttack: true,
    canStartAbility: true,
    mustCancel: false,
    targetDistance: Math.max(a.rangeMin, Math.min(6, a.rangeMax)),
    muzzle,
    facingError: () => 0,
    prepareLeap: () => true,
    beginMotion: () => ((motion = a.kind === 'leap' ? a.leapTime : a.diveTime), true),
    get motionBusy() {
      return motion > 1e-9;
    },
    performAbility: () => undefined,
  } as unknown as AttackHost;
  const env = { physics: null, bolts, bus: undefined, player, config: ATTACK_CONFIG, ordnance } as unknown as AttackEnv;
  const enemy = { alive: true, def: one, attacks: runner, loco: { position: start, previous: start }, yaw: 0, scale: { speed: 1 }, localToWorld: (_m: Vec3Like, out: Vec3Like) => muzzle(a, out) } as unknown as Enemy;
  const tg = new ThreatSystem();
  const adapter = new EnemyThreats();
  const src: EnemyThreatSource = { enemies: [enemy], bolts, ordnance, physics: null, player };
  let time = 0;
  const step = (): void => {
    time += DT;
    if (motion > 0) {
      motion = Math.max(0, motion - DT);
      if (motion <= 1e-9 && a.kind === 'leap') Object.assign(start, runner.origin);
    }
    runner.step(DT, host, env);
    ordnance.step(DT);
  };
  const draw = (): Threat[] => {
    tg.begin(time, player);
    adapter.draw(tg, src, 1);
    const out: Threat[] = [];
    tg.each((t) => out.push({ ...t, draw: { ...t.draw } }));
    tg.end();
    return out;
  };
  return { runner, host, env, player, ordnance, step, draw, start, tg };
}
const AREA = ['slam', 'leap', 'lob', 'dive'];
const attacks = ALL_ENEMY_DEFS.flatMap((d) => d.attacks.map((a) => [`${d.id}.${a.id}`, d, a] as const));
const main = (t: readonly Threat[]): Threat | undefined => t.find((x) => x.main && x.draw.role === 'threat');

describe('小兵：畫出來的範圍 = 判定（2,000 點）', () => {
  it.each(attacks.filter(([, , a]) => AREA.includes(a.kind)))('%s', (id, def, a) => {
    const r = enemyRig(def, a);
    let shape: ShapeDraw | null = null;
    for (let i = 0; i < 1200; i++) {
      r.step();
      const t = main(r.draw());
      if (t) shape = t.draw;
      if (a.kind === 'dive' ? r.runner.phase === 'firing' : r.runner.stats.released > 0 && (a.kind !== 'lob' || r.ordnance.activeCount > 0) && a.kind !== 'leap') break;
      if (a.kind === 'leap' && r.runner.phase === 'recover') break;
    }
    expect(shape, '沒有畫出範圍').not.toBeNull();
    const s = shape!;
    const p = r.player;
    const place = (x: number, z: number): void => {
      Object.assign(p.feet, { x, y: 0, z });
      Object.assign(p.center, { x, y: 0.9, z });
    };
    let hit: (x: number, z: number) => boolean;
    if (a.kind === 'lob') {
      let shell: unknown = null;
      r.ordnance.pool.forEachActive((q) => (shell ??= q));
      const o = r.ordnance as unknown as { detonate(q: unknown): void; stats: { hitPlayer: number } };
      hit = (x, z) => {
        place(x, z);
        const n = o.stats.hitPlayer;
        o.detonate(shell);
        return o.stats.hitPlayer > n;
      };
    } else if (a.kind === 'dive') {
      // 和 EnemyManager.contactPlayer 相同：身體沿瞄準線掃過玩家的膠囊；離地一個身體半徑就會碰到地面停下。
      const from = r.runner.origin;
      const aim = r.runner.aim;
      const [dx, dy, dz] = [aim.x - from.x, aim.y - from.y, aim.z - from.z];
      const d = Math.hypot(dx, dy, dz);
      const len = Math.min(a.diveSpeed * Math.min(a.diveTime, (d + 4) / a.diveSpeed), (from.y - def.movement.radius) / Math.max(1e-6, -dy / d));
      const seg = v((dx / d) * len, (dy / d) * len, (dz / d) * len);
      hit = (x, z) => sweepSphereCapsule(from, seg, a.radius, v(x, 0.35, z), v(x, 1.45, z), 0.35) !== null;
    } else {
      const k = r.runner as unknown as { slam(h: unknown, e: unknown, a: AttackDef): void; stats: { slamHits: number } };
      hit = (x, z) => {
        place(x, z);
        const n = k.stats.slamHits;
        k.slam(r.host, r.env, a);
        return k.stats.slamHits > n;
      };
    }
    const reach = s.form === 'lane' ? s.b + Math.max(s.c, s.d) + 1 : s.a * 1.3;
    check(checkThreatCoverage(id, samples(s.x, s.z, s.form === 'lane' ? s.a * 2.2 : reach, reach), hit, (x, z) => inShape(s, x, z)));
  });

  it('沒有範圍的攻擊：蓄力光、瞄準線或（不是紅色的）連線與召喚圈；應對形狀都合法', () => {
    for (const [id, def, a] of attacks) {
      expect(RESPONSE_IDS, id).toContain(enemyResponse(a));
      if (AREA.includes(a.kind) || !a.telegraph) continue;
      const r = enemyRig(def, a);
      const forms = new Set<string>();
      const red = new Set<string>();
      for (let i = 0; i < 60; i++) {
        r.step();
        for (const t of r.draw()) {
          forms.add(t.draw.form);
          if (t.draw.role === 'threat') red.add(t.draw.form);
        }
      }
      if (a.kind === 'deploy') expect([[...forms], red.size], id).toEqual([['circle'], 0]);
      else if (a.kind === 'ward') expect(red.size, id).toBe(0);
      else expect(red.has('charge'), id).toBe(true);
      if (a.telegraph.kind === 'laser') expect(red.has('beam'), id).toBe(true);
    }
  });

  it('震地的波牆 = 要跳過的高度；狙擊鎖定後線變粗、出現 X、不再跟著玩家', () => {
    for (const [id, def, a] of attacks.filter(([, , x]) => enemyResponse(x) === 'jump')) {
      const r = enemyRig(def, a);
      for (let i = 0; i < 30; i++) r.step();
      expect(main(r.draw())!.wall, id).toBe(a.jumpClear);
    }
    const [, def, a] = attacks.find(([, , x]) => x.telegraph?.kind === 'laser')!;
    const r = enemyRig(def, a);
    const at = (s: number): Threat[] => {
      while (r.runner.phaseTime < s || r.runner.phase !== 'windup') r.step();
      return r.draw();
    };
    const t = a.telegraph!;
    const early = at(t.duration - t.lockTime - 0.1);
    const late = at(t.duration - t.lockTime + 0.05);
    const beam = (l: Threat[]): ShapeDraw => l.find((x) => x.draw.form === 'beam')!.draw;
    expect(beam(early).beam).toBe('track');
    expect(beam(late).beam).toBe('lock');
    expect(beam(late).a).toBeGreaterThan(beam(early).a * 2);
    expect([early, late].map((l) => l.some((x) => x.draw.form === 'cross'))).toEqual([false, true]);
    const end = { ...beam(late) };
    r.player.center.x = 5;
    r.step();
    expect(beam(r.draw()).tx).toBeCloseTo(end.tx, 6);
  });
});

describe('填滿到 100% 和生效相差 ≤ 1 個模擬步', () => {
  it.each(attacks.filter(([, , a]) => AREA.includes(a.kind)))('%s', (id, def, a) => {
    const r = enemyRig(def, a);
    let [full, effect, last] = [-1, -1, 0];
    const target = main;
    const done = (): boolean => (a.kind === 'lob' ? r.ordnance.stats.detonated > 0 : a.kind === 'leap' ? r.runner.phase === 'recover' : r.runner.stats.released > 0);
    for (let i = 0; i < 1200 && effect < 0; i++) {
      r.step();
      if (done()) effect = i;
      const t = target(r.draw());
      if (t && effect < 0) {
        expect(t.draw.fill, id).toBeGreaterThanOrEqual(last - 1e-9);
        last = t.draw.fill;
        if (full < 0 && t.draw.fill >= 1 - 1e-6) full = i;
        // 還沒填滿的最後一格：離生效的時間就是剩下的。
        if (t.remaining <= DT * 1.001 && full < 0) full = i + 1;
      }
    }
    expect(effect, id).toBeGreaterThan(0);
    expect(Math.abs((full < 0 ? 1e9 : full) - effect), `${id}：填滿在第 ${full} 步、生效在第 ${effect} 步`).toBeLessThanOrEqual(1);
  });

  it('噴口、液壓機、孢子霧', () => {
    const tg = new ThreatSystem();
    const vent: VentMarker = { id: 'v', pos: [0, 0, 0], dir: [0, 1, 0], length: 4, radius: 0.9, phase: 0 };
    let first = -1;
    for (let i = 0; i < 1000 && first < 0; i++) {
      const s = ventState(i * DT, 0, VENT_CONFIG);
      if (s.stage === 'idle') continue;
      tg.begin(0, null);
      drawVent(tg, vent, s, VENT_CONFIG, VENT_CONFIG.warn, STANDING);
      let fill = 0;
      tg.each((t) => t.main && (fill = t.draw.fill));
      if (fill >= 1 - 1e-6) first = i;
    }
    expect(Math.abs(first * DT - VENT_CONFIG.idle - VENT_CONFIG.warn)).toBeLessThanOrEqual(DT * 1.01);

    // 液壓機：真的站一個人在下面，量他第一次被壓到的時間。
    const press: PressMarker = { id: 'p', pos: [0, 0, 0], size: [4, 3.4, 4], phase: 0 };
    let hurt = -1;
    const target = { alive: true, applyDamage: () => ((hurt = hurt < 0 ? sys.clock : hurt), { dealt: 1, killed: false }) } as unknown as Damageable;
    const sys: ForgeHazards = new ForgeHazards({ getPlayer: () => ({ feet: v(0, 0, 0), radius: 0.35, height: 1.8, grounded: true, target }) } as unknown as ConstructorParameters<typeof ForgeHazards>[0]);
    sys.setSource({ presses: [press] });
    first = -1;
    for (let i = 0; i < 1200 && hurt < 0; i++) {
      sys.fixedUpdate(DT);
      tg.begin(0, { feet: v(0, 0, 0) });
      sys.telegraph(tg);
      tg.each((t) => {
        if (t.main && t.draw.fill >= 1 - 1e-6 && first < 0) first = sys.clock;
      });
    }
    expect(hurt).toBeGreaterThan(0);
    expect(Math.abs((first < 0 ? sys.clock + DT : first) - hurt)).toBeLessThanOrEqual(DT * 1.01);
  });
});

// ── 機關 ─────────────────────────────────────────────

describe('機關：畫出來的範圍 = 判定（2,000 點）', () => {
  const only = (draw: (tg: ThreatSystem) => void): ShapeDraw => {
    const tg = new ThreatSystem();
    tg.begin(0, null);
    draw(tg);
    let out: ShapeDraw | null = null;
    tg.each((t) => (t.draw.form === 'circle' || t.draw.form === 'lane') && (out ??= { ...t.draw }));
    return out!;
  };
  it('液氮噴口：往上的與水平的', () => {
    const list: VentMarker[] = [
      { id: 'up', pos: [2, 0.1, -3], dir: [0, 1, 0], length: 4, radius: 1.1, phase: 0 },
      { id: 'x', pos: [0, 1.1, 0], dir: [1, 0, 0], length: 7, radius: 0.7, phase: 0 },
      { id: 'z', pos: [5, 1.2, 5], dir: [0, 0, -1], length: 5, radius: 0.5, phase: 0 },
    ];
    for (const m of list) {
      const s = only((tg) => drawVent(tg, m, { stage: 'warn', progress: 0.5 }, VENT_CONFIG, VENT_CONFIG.warn, STANDING));
      const half = m.length;
      const up = m.dir[1] > 0.5;
      const y = up ? m.pos[1] : s.y;
      check(
        checkThreatCoverage(`vent.${m.id}`, samples(m.pos[0] + (up ? 0 : m.dir[0] * half * 0.5), m.pos[2] + (up ? 0 : m.dir[2] * half * 0.5), half * (up ? 0.5 : 0.8), half * (up ? 0.5 : 0.8)), (x, z) => ventHits(m, { feet: v(x, y, z), radius: 0.35, height: 1.8 }), (x, z) => inShape(s, x, z)),
      );
      expect(s.dashed).toBe(true);
    }
  });

  it('液壓機', () => {
    const m: PressMarker = { id: 'p', pos: [3, 0, 2], size: [4, 3.4, 5], phase: 0 };
    const r = { marker: m, state: pressState(PRESS_CONFIG.idle + 0.5, 0, PRESS_CONFIG) } as unknown as PressRuntime;
    const s = only((tg) => drawPress(tg, r, PRESS_CONFIG, PRESS_CONFIG.warn, 0.06));
    const under = (ForgeHazards.prototype as unknown as { under(r: PressRuntime, p: unknown): boolean }).under;
    check(checkThreatCoverage('press', samples(3, 2, 3.4, 3.8), (x, z) => under.call(null, r, { feet: v(x, 0, z), radius: 0.35 }), (x, z) => inShape(s, x, z)));
  });

  it('孢子霧', () => {
    const c = { id: 's', pos: [1, 0, 4], radius: 3.4, height: 2, phase: 0 } as unknown as Parameters<typeof drawSpore>[1];
    const s = only((tg) => drawSpore(tg, c, false));
    check(checkThreatCoverage('spore', samples(1, 4, 4.4, 4.4), (x, z) => inSpores(c, { feet: v(x, 0, z) }), (x, z) => inShape(s, x, z)));
    expect(SPORE_CONFIG.fill).toBeGreaterThan(0);
  });

  /** 邊線：危險在局部 −z 那一側；一點是危險 = 在每一段相鄰的邊的危險側（凸的形狀）。 */
  it('熔融地面：邊線剛好在判定的邊上，危險的那一側朝裡面；相連的區塊中間沒有線', () => {
    const zones: MoltenZone[] = [
      { id: 'a', pos: [0, 0, 0], size: [6, 0.3, 4] },
      { id: 'b', pos: [5, 0, 0], size: [4, 0.3, 4] },
    ];
    const sys = new ForgeHazards({ getPlayer: () => null } as unknown as ConstructorParameters<typeof ForgeHazards>[0]);
    sys.setSource({ moltenZones: zones });
    const edges = moltenEdges(zones);
    expect(edges).toHaveLength(6);
    for (const e of edges)
      for (let i = 0; i < 400; i++) {
        const u = ((i + 0.5) / 400) * 2 - 1;
        const at = (n: number): boolean => sys.moltenAt(e.x + Math.cos(e.yaw) * u * e.half + Math.sin(e.yaw) * n, 0, e.z - Math.sin(e.yaw) * u * e.half + Math.cos(e.yaw) * n) !== null;
        expect([at(-0.02), at(0.02)]).toEqual([true, false]);
      }
  });

  it('墜落區：主地板的四邊，入口的橋留空；沒有坑的場地不畫', () => {
    const g = BOSS_ARENA as unknown as Parameters<typeof arenaPit>[0];
    const edges = arenaPit(g);
    expect(edges.length).toBe(5);
    for (const e of edges) {
      const out = [e.x - Math.sin(e.yaw) * 0.1, e.z - Math.cos(e.yaw) * 0.1] as const;
      expect(out[0] < g.floorMin[0] || out[0] > g.floorMax[0] || out[1] < g.floorMin[1] || out[1] > g.floorMax[1]).toBe(true);
    }
    const length = edges.reduce((s, e) => s + e.half * 2, 0);
    const round = 2 * (g.floorMax[0] - g.floorMin[0] + g.floorMax[1] - g.floorMin[1]);
    expect(round - length).toBeCloseTo(BOSS_ARENA.entranceZ[1] - BOSS_ARENA.entranceZ[0], 1);
    expect(arenaPit({ ...g, wallMin: g.floorMin })).toEqual([]);
  });
});

// ── Boss ─────────────────────────────────────────────

describe('Boss：畫出來的範圍 = 判定（2,000 點）', () => {
  const bosses = Object.values(BIOME_BOSSES) as BossDef[];
  beforeAll(() => RAPIER.init());
  const pad = (feet: Vec3Like): HazardPlayer => ({ feet, prevFeet: feet, radius: 0.35, height: 1.8, grounded: true });
  type R = ReturnType<typeof bossVisualRig<StageBody>>;
  const cast = (def: BossDef, a: BossAttackDef, until: (r: R) => boolean): R => {
    const r = bossVisualRig<StageBody>(def);
    r.sys.start();
    r.run(def.intro.duration + 0.2);
    r.sys.startAttack(a);
    for (let i = 0; i < 1500 && !until(r); i++) r.run(DT * 2);
    expect(until(r), `${def.id}.${a.id}`).toBe(true);
    return r;
  };
  const spotsOf = (r: R): { x: number; z: number; r: number; k: number; first: boolean }[] => {
    const L = r.body().light;
    const b = list(L.spots, 'uItemB');
    return list(L.spots, 'uItem').map((q, i) => ({ x: q.x, z: q.z, r: q.w + HIT_PAD, k: b[i]!.x, on: b[i]!.y > 0, first: b[i]!.z === 0 })).filter((q) => q.on);
  };
  /** 判定用的一根冰柱、一朵花：放進真的 Field，剩一步落地，問站在這裡的人有沒有受傷。 */
  const oneShot = (field: { stage: string; time: number; step: (...a: never[]) => unknown }, items: { left: number }[], item: () => { left: number }, extra: unknown[]) => (x: number, z: number): boolean => {
    items.length = 0;
    items.push(item());
    field.stage = 'active';
    return (field.step as (...a: unknown[]) => unknown)(DT, pad(v(x, 0, z)), ...extra) !== null;
  };

  const RUN: Partial<Record<BossAttackDef['kind'], (def: BossDef, a: BossAttackDef) => Coverage[]>> = {
    laserWalls(def, a) {
      const r = cast(def, a, (q) => q.sys.lasers.stage === 'active' && q.sys.lasers.time > 0.3);
      const f = r.sys.lasers;
      const u = uniform(r.body().light.walls, 'uParam');
      const walls = list(r.body().light.walls, 'uItem').filter((w) => w.w > 0);
      f.prevAngle = f.angle;
      const g = f as unknown as { lastHit: number[]; hits: unknown[]; testPlayer(p: HazardPlayer, now: number): void };
      // 光牆是看得到的實體：玩家的身體（半徑 0.35）碰到畫出來的牆就算。
      const shown = (x: number, z: number): boolean => walls.some((w) => {
        const [dx, dz] = [x - f.origin.x, z - f.origin.z];
        const t = dx * w.x + dz * w.y;
        const n = Math.abs(dz * w.x - dx * w.y);
        return t > 0 && Math.hypot(dx, dz) >= u.x - 0.35 && Math.hypot(dx, dz) <= w.z + 0.35 && n <= u.z / 2 + 0.35;
      });
      return [checkThreatCoverage(a.id, samples(CX, CZ, 20, 20, 6000), (x, z) => {
        g.lastHit.fill(-1e9);
        g.hits.length = 0;
        g.testPlayer(pad(v(x, 0, z)), 0);
        return g.hits.length > 0;
      }, shown)];
    },
    arcZones(def, a) {
      const seen = new Map<string, Coverage>();
      const all = (a as Extract<BossAttackDef, { kind: 'arcZones' }>).patterns.length;
      for (let i = 0; i < 40 && seen.size < all; i++) {
        const r = cast(def, a, (q) => q.sys.arcs.stage === 'warn' && q.sys.arcs.time > 0.1);
        const f = r.sys.arcs;
        // 每次隨機挑一種圖樣；直接換成還沒看過的。
        f.pattern = (a as Extract<BossAttackDef, { kind: 'arcZones' }>).patterns[seen.size]!;
        r.run(DT * 2);
        const floor = r.body().light.floor;
        seen.set(f.pattern!.id, checkThreatCoverage(`${a.id}.${f.pattern!.id}`, samples(CX, CZ, 23, 23), (x, z) => f.contains(x, z), (x, z) => painted(floor, x, z)));
      }
      return [...seen.values()];
    },
    ringWave(def, a) {
      const r = cast(def, a, (q) => (q.sys.rings.rings[0]?.radius ?? -1) > 8);
      const f = r.sys.rings;
      const w = f.rings[0]!;
      w.prevRadius = w.radius;
      r.vis.render(1, 0, DT);
      const m = r.body().light.waves!;
      const [u, it] = [uniform(m, 'uParam'), list(m, 'uItem')[0]!];
      expect(u.x).toBe(f.height);
      const touches = (f as unknown as { touches(x: unknown, p: HazardPlayer): boolean }).touches.bind(f);
      return [checkThreatCoverage(a.id, samples(CX, CZ, 14, 14), (x, z) => touches(w, pad(v(x, 0, z))), (x, z) => Math.abs(Math.hypot(x - f.origin.x, z - f.origin.z) - it.x) <= u.y / 2 + 0.35)];
    },
    icefall(def, a) {
      const r = cast(def, a, (q) => spotsOf(q).length > 0);
      const s = spotsOf(r)[0]!;
      const f = r.sys.icefall;
      return [checkThreatCoverage(a.id, samples(s.x, s.z, s.r * 1.3, s.r * 1.3), oneShot(f, f.drops, () => ({ pos: v(s.x, 0, s.z), left: DT / 2, age: 0, landed: false }) as never, [0, new Rng(1)]), (x, z) => Math.hypot(x - s.x, z - s.z) <= s.r)];
    },
    hammerfall(def, a) {
      const h = a as Extract<BossAttackDef, { kind: 'hammerfall' }>;
      const r = cast(def, a, (q) => q.sys.hammer.progress('core') > 0.5);
      const s = spotsOf(r)[0]!;
      const f = r.sys.hammer as unknown as { test(p: HazardPlayer, r0: number, r1: number, height: number, d: number): unknown };
      const core = checkThreatCoverage(`${a.id}.core`, samples(s.x, s.z, s.r * 1.3, s.r * 1.3), (x, z) => f.test(pad(v(x, 0, z)), 0, h.radius, h.height, 1) !== null, (x, z) => Math.hypot(x - s.x, z - s.z) <= s.r);
      while (r.sys.hammer.progress('core') >= 0) r.run(DT * 2);
      r.run(0.1);
      const zone = list(r.body().light.floor, 'uItem')[0]!;
      const c = uniform(r.body().light.floor, 'uFloor');
      const ring = checkThreatCoverage(`${a.id}.ring`, samples(s.x, s.z, 9, 9), (x, z) => f.test(pad(v(x, 0, z)), h.radius, h.ringRadius, h.ringHeight, 1) !== null, (x, z) => {
        const d = Math.hypot(x - c.x, z - c.z);
        return d >= zone.x && d <= zone.y + HIT_PAD;
      });
      return [core, ring];
    },
    pourLanes(def, a) {
      const r = cast(def, a, (q) => q.sys.pour.time > 0.3);
      const f = r.sys.pour;
      const m = r.body().light.forge!;
      const [it, u] = [list(m, 'uItem'), uniform(m, 'uFloor')];
      const warm = f.view(0).mode === 'warn' ? 0 : 1;
      return [checkThreatCoverage(a.id, samples(CX, CZ, 23, 23), (x, z) => f.laneAt(x, z) >= 0 && f.laneAt(x, z) % 2 === warm, (x, z) => lane(it, u, x, z))];
    },
    rootLanes(def, a) {
      const r = cast(def, a, (q) => q.sys.sprout.roots.time > 0.3);
      const f = r.sys.sprout.roots;
      const m = r.body().light.forge!;
      const [it, u] = [list(m, 'uItem'), uniform(m, 'uFloor')];
      return [checkThreatCoverage(a.id, samples(CX, CZ, 23, 23), (x, z) => f.laneAt(x, z) >= 0 && f.laneAt(x, z) % 2 === f.warnParity, (x, z) => lane(it, u, x, z))];
    },
    bloomField(def, a) {
      const r = cast(def, a, (q) => q.sys.sprout.bloom.blooms.length > 0 && q.body().light.flowers!.visible);
      const m = r.body().light.flowers!;
      const [q, R] = [list(m, 'uItem')[0]!, uniform(m, 'uParam').x + HIT_PAD];
      const [x0, z0] = [q.x, q.y];
      const f = r.sys.sprout.bloom;
      return [checkThreatCoverage(a.id, samples(x0, z0, R * 1.3, R * 1.3), oneShot(f, f.blooms, () => ({ pos: v(x0, 0, z0), left: DT / 2, age: 0, burst: false }) as never, [new Rng(1)]), (x, z) => Math.hypot(x - x0, z - z0) <= R)];
    },
    missiles(def, a) {
      // 近炸發生在玩家身體中心的高度：爆點的水平距離 − 玩家半徑 ≤ 爆炸半徑（BossSystem.applyMissile）。
      const h = a as Extract<BossAttackDef, { kind: 'missiles' }>;
      const r = cast(def, a, (q) => spotsOf(q).length > 0);
      const s = spotsOf(r)[0]!;
      return [checkThreatCoverage(a.id, samples(s.x, s.z, s.r * 1.3, s.r * 1.3), (x, z) => Math.hypot(x - s.x, z - s.z) - 0.35 <= h.radius, (x, z) => Math.hypot(x - s.x, z - s.z) <= s.r)];
    },
  };
  /** 和著色器相同：點在第幾道、那一組道是不是危險。 */
  function lane(it: readonly THREE.Vector4[], u: THREE.Vector4, x: number, z: number): boolean {
    if (x < u.x || x > u.z || z < u.y || z > u.w) return false;
    const k = Math.min(it[0]!.y - 1, Math.floor((it[0]!.z < 0.5 ? x - u.x : z - u.y) / it[0]!.x));
    return (k % 2 === 0 ? it[1]!.x : it[1]!.z) > 0.5;
  }

  // 散射（彈道）與召喚（不傷人）沒有地面範圍；爆燃的陰影扇形和柱子的射線比對在 boss-cast-visuals.test.ts。
  const RANGED = ['volley', 'summon', 'heatBurst'];
  it.each(bosses.flatMap((d) => d.attacks.map((a) => [`${d.id}.${a.id}`, d, a] as const)))('%s', (_id, def, a) => {
    if (RANGED.includes(a.kind)) return;
    const run = RUN[a.kind];
    expect(run, `${a.kind} 沒有比對`).toBeDefined();
    for (const c of run!(def, a)) check(c);
  }, 30_000);

  it('落冰：最先落地的一根最亮，其餘較暗', () => {
    const def = bosses.find((d) => d.attacks.some((a) => a.kind === 'icefall'))!;
    const r = cast(def, def.attacks.find((a) => a.kind === 'icefall')!, (q) => spotsOf(q).length >= 2);
    const s = spotsOf(r);
    expect(s.filter((q) => q.first)).toHaveLength(1);
    expect(s.find((q) => q.first)!.k).toBe(Math.max(...s.map((q) => q.k)));
    expect(LATER_DIM).toBeGreaterThan(0.3);
  });

  it('背後的 Boss 攻擊會在畫面邊緣提示', () => {
    const def = bosses.find((d) => d.attacks.some((a) => a.kind === 'icefall'))!;
    const r = cast(def, def.attacks.find((a) => a.kind === 'icefall')!, (q) => spotsOf(q).length >= 1);
    const tg = new ThreatSystem();
    tg.camera = cameraAt(r.feet.x, 1.6, r.feet.z, 0, Math.PI / 2 - 0.05);
    tg.begin(0, { feet: r.feet });
    r.vis.telegraph(tg);
    tg.end();
    expect(tg.indicators.some((q) => q.active)).toBe(true);
  });
});

// ── 系統 ─────────────────────────────────────────────

function cameraAt(x: number, y: number, z: number, yaw: number, pitch = 0): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(80, 16 / 9, 0.05, 500);
  c.position.set(x, y, z);
  c.rotation.set(pitch, yaw, 0, 'YXZ');
  c.updateMatrixWorld(true);
  return c;
}

describe('排序、限量與畫面外', () => {
  const tg = new ThreatSystem();
  const feet = v(0, 0, 0);
  const frame = (fn: () => void): Threat[] => {
    tg.begin(0, { feet });
    fn();
    tg.end();
    const out: Threat[] = [];
    tg.each((t) => out.push({ ...t, draw: { ...t.draw } }));
    return out;
  };

  it('最先生效的最亮，其餘較暗；差不到 0.12 s 算同一批', () => {
    const l = frame(() => {
      for (const e of [0.5, 0.1, 0.45]) tg.ground(v(3, 0, 0), 2, e, 1);
    });
    expect(l[1]!.draw.bright).toBeCloseTo(l[0]!.draw.bright * THREAT_STYLE.laterDim, 6);
    expect(l[2]!.draw.bright).toBe(l[0]!.draw.bright);
  });

  it('同時最多 48 個，先省略最遠的（40 m 以外的一定先省略）', () => {
    const l = frame(() => {
      for (let i = 0; i < 70; i++) tg.ground(v(i, 0, 0), 2, 0.5, 1);
    });
    expect([tg.count, tg.stats.culled]).toEqual([THREAT_STYLE.maxThreats, 22]);
    expect(l.filter((t) => t.skip).every((t) => t.draw.x >= THREAT_STYLE.maxThreats)).toBe(true);
    expect(l.filter((t) => t.draw.x > 48).every((t) => t.skip)).toBe(true);
  });

  it('畫面外：背後與左右的方向正確、最多 4 個、30° 內合併、看得到的與太遠的不提示；關掉鏡頭就不算', () => {
    tg.camera = cameraAt(0, 1.6, 0, 0);
    const on = (): number[] => tg.indicators.filter((q) => q.active).map((q) => q.angle);
    frame(() => tg.ground(v(0, 0, 6), 2, 0.5, 1));
    expect(Math.abs(on()[0]!)).toBeCloseTo(Math.PI, 3);
    frame(() => tg.ground(v(6, 0, 0.01), 2, 0.5, 1));
    expect(on()[0]!).toBeCloseTo(Math.PI / 2, 1);
    frame(() => tg.ground(v(-6, 0, 0.01), 2, 0.5, 1));
    expect(on()[0]!).toBeCloseTo(-Math.PI / 2, 1);
    frame(() => tg.ground(v(0, 1.6, -8), 2, 0.5, 1));
    expect(on()).toHaveLength(0);
    frame(() => tg.ground(v(0, 0, 30), 2, 0.5, 1));
    expect(on(), '太遠').toHaveLength(0);
    frame(() => tg.ground(v(0, 0, 6), 2, 0.1, INDICATOR.lead + 1));
    expect(on(), '還太早').toHaveLength(0);
    frame(() => {
      tg.ground(v(0, 0, 6), 2, 0.2, 1);
      tg.ground(v(1, 0, 6), 2, 0.8, 1);
    });
    expect(on(), '合併').toHaveLength(1);
    expect(tg.indicators[0]!.urgency).toBeCloseTo(1 - 0.2 / INDICATOR.lead, 6);
    frame(() => {
      for (let i = 0; i < 12; i++) tg.ground(v(Math.sin(i * 0.5236) * 6, 0, Math.cos(i * 0.5236) * 6), 1, 0.5, 1);
    });
    expect(on().length).toBeLessThanOrEqual(INDICATOR.slots);
    tg.camera = null;
    frame(() => tg.ground(v(0, 0, 6), 2, 0.5, 1));
    expect(on()).toHaveLength(0);
  });

  it('減少閃光：亮度不跳，臨界改成邊框加粗', () => {
    const s = new ThreatSystem({ ...THREAT_STYLE, flashFraction: 0 });
    const at = (e: number): Threat => {
      s.begin(0, null);
      s.ground(v(0, 0, 0), 2, e, 1);
      let t: Threat | null = null;
      s.each((x) => (t = x));
      return t!;
    };
    expect([at(0.5).draw.bright, at(0.9).draw.bright]).toEqual([1, 1]);
    expect(at(0.9).draw.frameScale).toBeGreaterThan(at(0.5).draw.frameScale);
  });

  it('容量滿了也不會出錯，不增加物件；繪製實例不超過容量', () => {
    const big = (): void => void frame(() => {
      for (let i = 0; i < 400; i++) tg.ground(v(i % 20, 0, 0), 2, 0.5, 1, { jump: 1 });
    });
    big();
    const n = tg.gfx.mesh.geometry;
    big();
    expect(tg.gfx.mesh.geometry).toBe(n);
    expect((n as THREE.InstancedBufferGeometry).instanceCount).toBeLessThanOrEqual(512);
  });
});

describe('設定與對照表', () => {
  it('畫面外預警預設開；舊的設定沒有這一項時補上預設值，其他值保留；關掉後存得住', () => {
    expect(defaultSettings().threatIndicators).toBe(true);
    const old = parseSettings({ version: 1, values: { sensitivity: 1.5, hitMarkers: false } }).settings;
    expect([old.threatIndicators, old.sensitivity, old.hitMarkers]).toEqual([true, 1.5, false]);
    expect(parseSettings({ version: 1, values: { threatIndicators: false } }).settings.threatIndicators).toBe(false);
  });

  it('M7-19 的項目全部轉換完成', () => {
    expect(unconvertedBindings(fxBindings()).filter((b) => b.plan === 'M7-19').map((b) => b.id)).toEqual([]);
  });
});

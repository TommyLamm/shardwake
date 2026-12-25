// 守門者的外觀（M7-15）：玩法不變、外觀與受擊體一致、預警範圍等於判定、晶核看得到、神軀只擋打空的子彈、預算與減少閃光。
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BossSystem } from '@/boss/BossSystem';
import { BOSS_BODIES, BossVisuals } from '@/boss/BossVisuals';
import { FROST_VEIN } from '@/boss/frostVein';
import { GATEKEEPER } from '@/boss/gatekeeper';
import type { BossDef } from '@/boss/BossDef';
import { CORE_GUARD, SPIKE_HEIGHT } from '@/boss/visuals/LightConstruct';
import { GATE_LIGHT_RINGS, GatekeeperBody } from '@/boss/visuals/gatekeeper/GatekeeperBody';
import { GATE_BONES } from '@/boss/visuals/gatekeeper/gatekeeperModel';
import RAPIER from '@dimforge/rapier3d-compat';
import { WARDEN_BONES } from '@/boss/visuals/WardenPuppet';
import type { BossVisualSettings } from '@/boss/visuals/BossBody';
import { BOSS_VISUAL_STYLE } from '@/boss/visuals/style';
import { COLLISION_PRESETS } from '@/physics/groups';
import { TIMING } from '@/fx/language/VisualLanguage';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { ARCHETYPES } from '@/weapons/archetypes';
import { Ballistics } from '@/weapons/Ballistics';
import { BOSS_ARENA, bossArenaPrimitives } from '@/world/levels/BossArena';
import { bossTrace } from './helpers/bossTrace';

const DT = 1 / 120;
const [CX, CZ] = BOSS_ARENA.center;

function rig(def: BossDef = GATEKEEPER, settings?: Partial<BossVisualSettings>, physics?: Physics) {
  const bus = new EventBus<GameEvents>();
  const feet = { x: CX - 14, y: 0, z: CZ + 3 };
  const set: BossVisualSettings = { quality: 'high', reduceMotion: false, reduceFlash: false, ...settings };
  const sys = new BossSystem({
    def,
    arena: BOSS_ARENA,
    bus,
    ...(physics ? { physics } : {}),
    getPlayer: () => ({ feet, prevFeet: feet, radius: 0.35, height: 1.8, grounded: true, alive: true, target: null, impulse: () => undefined }),
    config: { enabled: true, difficulty: 0, immortal: false, passive: true, leaveGrace: 3 },
    seed: 7,
    now: () => 1_700_000_000_000,
  });
  const played: string[] = [];
  const vis = new BossVisuals(sys, { glowScale: 1 }, { settings: () => set, viewer: () => ({ x: feet.x, y: 1.6, z: feet.z }), play: (id) => void played.push(id) });
  let time = 0;
  /** 跑 s 秒；每兩步畫一次。 */
  const run = (s: number, frame?: () => void): void => {
    for (let i = Math.round(s / DT); i > 0; i--) {
      sys.fixedUpdate(DT);
      time += DT;
      if (i % 2 === 1) {
        vis.render(1, time, DT * 2);
        frame?.();
      }
    }
  };
  const phase = (n: number): void => {
    sys.start();
    run(def.intro.duration + 0.2);
    for (let i = 0; i < n; i++) {
      sys.boss.forcePhaseClear();
      run(def.transition.duration + 0.2);
    }
  };
  return { sys, vis, run, phase, feet, set, played, body: () => vis.current as GatekeeperBody, time: () => time };
}

const uniform = (m: THREE.Mesh, k: string): THREE.Vector4 => (m.material as THREE.ShaderMaterial).uniforms[k]!.value as THREE.Vector4;
const list = (m: THREE.Mesh, k: string): THREE.Vector4[] => (m.material as THREE.ShaderMaterial).uniforms[k]!.value as THREE.Vector4[];

let physics: Physics;
beforeAll(async () => {
  await Physics.init();
  physics = new Physics();
});

describe('外觀不碰玩法', () => {
  it('有沒有外觀（含換畫質、減少動態）跑同一場守門者，每一步的玩法狀態相同', () => {
    const bare = bossTrace(GATEKEEPER, 11, {}, 14);
    const set = { quality: 'high' as const, reduceMotion: false, reduceFlash: false };
    let vis: BossVisuals | null = null;
    let frames = 0;
    const dressed = bossTrace(GATEKEEPER, 11, {
      setup: (sys) => {
        vis = new BossVisuals(sys, { glowScale: 1 }, { settings: () => set, viewer: () => ({ x: CX, y: 2, z: CZ }) });
        vis.warmup({ x: CX, y: 2, z: CZ });
        vis.endWarmup();
      },
      frame: (_sys, time, dt) => {
        if (++frames === 900) set.reduceMotion = true;
        vis!.render(0.5, time, dt);
        vis!.backdrop({ x: CX, y: 2, z: CZ }, { x: 0.8, y: 0.6, z: 0 }, 300, { x: 0, y: 0, z: 0 });
      },
    }, 14);
    expect(frames).toBeGreaterThan(3000);
    expect(dressed).toEqual(bare);
    vis!.dispose();
  }, 60_000);

  it('換 Boss 時整份換掉，舊的物件不留下；換畫質等戰鬥結束才重建', () => {
    const r = rig();
    expect(Object.keys(BOSS_BODIES)).toContain(GATEKEEPER.id);
    expect(r.vis.root.getObjectByName('boss:tower')).toBeDefined();
    r.sys.setDef(FROST_VEIN);
    r.vis.render(1, 0, DT);
    expect(r.vis.root.getObjectByName('boss:tower')).toBeUndefined();
    r.sys.setDef(GATEKEEPER);
    r.vis.render(1, 0, DT);
    const first = r.vis.current;
    r.sys.start();
    r.run(0.1);
    (r.set as { quality: string }).quality = 'low';
    r.run(0.1);
    expect(r.vis.current).toBe(first);
    r.sys.reset();
    r.run(0.1);
    expect(r.vis.current).not.toBe(first);
    r.vis.dispose();
  });

  it('沒有 Boss 的關卡釋放外觀，回到有 Boss 的關卡再建立', () => {
    const r = rig();
    let absent = false;
    const vis = new BossVisuals(r.sys, { glowScale: 1 }, { absent: () => absent });
    expect(vis.root.getObjectByName('boss:tower')).toBeDefined();
    absent = true;
    vis.render(1, 0, DT);
    expect(vis.root.getObjectByName('boss:tower')).toBeUndefined();
    expect(vis.root.getObjectByName('boss:titan')).toBeUndefined();
    expect(vis.backdrop({ x: CX, y: 2, z: CZ }, { x: 0.8, y: 0.6, z: 0 }, 300, { x: 0, y: 0, z: 0 })).toBeNull();
    absent = false;
    vis.warmup({ x: CX, y: 2, z: CZ });
    vis.endWarmup();
    expect(vis.root.getObjectByName('boss:tower')).toBeDefined();
    vis.dispose();
    r.vis.dispose();
  });

  it('戰鬥中換畫質只換石塔的網格', () => {
    const r = rig();
    r.sys.start();
    r.run(0.1);
    const tris = (): number => (r.vis.root.getObjectByName('boss:tower') as THREE.Mesh).geometry.index!.count / 3;
    const high = tris();
    (r.set as { quality: string }).quality = 'low';
    r.run(0.1);
    expect(tris()).toBeLessThan(high / 2);
    expect(r.vis.root.getObjectsByProperty('name', 'boss:tower')).toHaveLength(1);
    r.vis.dispose();
  });
});

// ── 外觀與受擊體 ─────────────────────────────────────────

interface Shape {
  kind: string;
  c: THREE.Vector3;
  q: THREE.Quaternion;
  half: THREE.Vector3 | null;
  r: number;
}

function shapesOf(sys: BossSystem): Shape[] {
  const parts = (sys.boss as unknown as { parts: { kind: string; collider: import('@dimforge/rapier3d-compat').Collider }[] }).parts;
  return parts.filter((p) => p.collider.isEnabled()).map((p) => {
    const t = p.collider.translation();
    const q = p.collider.rotation();
    const h = (p.collider.shape as unknown as { halfExtents?: Vec3Like }).halfExtents;
    return { kind: p.kind, c: new THREE.Vector3(t.x, t.y, t.z), q: new THREE.Quaternion(q.x, q.y, q.z, q.w), half: h ? new THREE.Vector3(h.x, h.y, h.z) : null, r: h ? 0 : p.collider.radius() };
  });
}

/** 射線有沒有打到放大（或縮小）grow 公尺的受擊體。 */
function hitsShape(s: Shape, o: THREE.Vector3, d: THREE.Vector3, grow: number): boolean {
  const p = o.clone().sub(s.c);
  if (!s.half) {
    const r = s.r + grow;
    const b = p.dot(d);
    return b * b - p.lengthSq() + r * r >= 0;
  }
  const inv = s.q.clone().invert();
  p.applyQuaternion(inv);
  const e = d.clone().applyQuaternion(inv);
  let [t0, t1] = [-Infinity, Infinity];
  for (const k of ['x', 'y', 'z'] as const) {
    const h = s.half[k] + grow;
    if (h <= 0) return false;
    if (Math.abs(e[k]) < 1e-9) {
      if (Math.abs(p[k]) > h) return false;
      continue;
    }
    const a = (-h - p[k]) / e[k];
    const b = (h - p[k]) / e[k];
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return t1 >= t0;
}

/** 核心機體目前的三角形（世界座標；和頂點著色器同一個算法），只取 keep 的骨頭。 */
function towerTriangles(body: GatekeeperBody, keep: (bone: string) => boolean): THREE.Triangle[] {
  const g = body.tower.geometry;
  const data = body.tower.rows.data;
  const row = body.tower.row * (body.tower.rows.texture.image.width as number) * 4;
  const m = new THREE.Matrix4();
  body.tower.mesh.getMatrixAt(0, m);
  const at = (i: number): THREE.Vector3 => {
    const b = g.part[i * 4]! * 8 + row;
    return new THREE.Vector3(g.position[i * 3]!, g.position[i * 3 + 1]!, g.position[i * 3 + 2]!)
      .multiplyScalar(data[b + 7]!)
      .applyQuaternion(new THREE.Quaternion(data[b]!, data[b + 1]!, data[b + 2]!, data[b + 3]!))
      .add(new THREE.Vector3(data[b + 4]!, data[b + 5]!, data[b + 6]!))
      .applyMatrix4(m);
  };
  const out: THREE.Triangle[] = [];
  for (let t = 0; t < g.triangles; t++) {
    const i = g.index[t * 3]!;
    if (!keep(WARDEN_BONES[g.part[i * 4]!]!)) continue;
    const tri = new THREE.Triangle(at(i), at(g.index[t * 3 + 1]!), at(g.index[t * 3 + 2]!));
    if (tri.getArea() > 1e-6) out.push(tri);
  }
  return out;
}

const RINGS: readonly string[] = [GATE_BONES.equator, GATE_BONES.gimbalA, GATE_BONES.gimbalB];

describe('外觀與受擊體', () => {
  it.each([
    ['第一階段（發射器）', 0, false],
    ['第三階段（晶核打開）', 2, true],
  ] as const)('%s：輪廓與受擊體相差 ≤ 0.1 m', (_n, phase, open) => {
    const r = rig(GATEKEEPER, {}, physics);
    r.phase(phase);
    if (open) for (let i = 0; i < 200 && r.sys.boss.core !== 'open'; i++) r.run(0.1);
    r.run(0.5);
    const shapes = shapesOf(r.sys);
    const tris = towerTriangles(r.body(), (b) => !RINGS.includes(b));
    let seed = 1;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const c = r.sys.boss.position;
    let [n, extra, missing] = [0, 0, 0];
    const o = new THREE.Vector3();
    const v = new THREE.Vector3();
    const worst = new Map<string, number>();
    for (let i = 0; i < 6000; i++) {
      const a = rnd() * Math.PI * 2;
      const h = rnd() * 2 - 1;
      o.set(Math.cos(a) * Math.sqrt(1 - h * h), h, Math.sin(a) * Math.sqrt(1 - h * h)).multiplyScalar(14).add(c);
      const d = new THREE.Vector3(rnd() * 7 - 3.5, rnd() * 5.5 - 3, rnd() * 7 - 3.5).add(c).sub(o).normalize();
      const ray = new THREE.Ray(o, d);
      const seen = tris.some((t) => ray.intersectTriangle(t.a, t.b, t.c, false, v) !== null);
      n++;
      if (seen && !shapes.some((s) => hitsShape(s, o, d, 0.1))) extra++;
      if (!seen) {
        const s = shapes.find((x) => hitsShape(x, o, d, -0.1));
        if (s) {
          missing++;
          worst.set(s.kind, (worst.get(s.kind) ?? 0) + 1);
        }
      }
    }
    // 打在縮小 0.1 m 的受擊體上一定看得到機體；看得到機體卻連放大 0.1 m 的受擊體都打不到的，只有冠頂細針的尖端。
    expect(missing, [...worst].join(' ')).toBe(0);
    expect(extra / n).toBeLessThan(0.005);
    r.vis.dispose();
  });
});

// ── 預警範圍 = 判定 ───────────────────────────────────────

const attack = (kind: string) => GATEKEEPER.attacks.find((a) => a.kind === kind)!;

/** 和著色器（LightConstruct 的 zoneAt）同一個算法：這一點有沒有畫成危險。 */
function painted(floor: THREE.Mesh, x: number, z: number): boolean {
  const c = uniform(floor, 'uFloor');
  const [dx, dz] = [x - c.x, z - c.z];
  if (Math.max(Math.abs(x - floor.position.x) * 2 - floor.scale.x, Math.abs(z - floor.position.z) * 2 - floor.scale.z) > 0) return false;
  const r = Math.hypot(dx, dz);
  const a = Math.atan2(dz, dx);
  for (const s of list(floor, 'uItem').slice(0, 4)) {
    if (s.y <= 0) break;
    let aa = a;
    if (aa < s.z - 1e-4) aa += Math.PI * 2;
    if (aa < s.z - 1e-4) aa += Math.PI * 2;
    if (r >= s.x && r <= s.y && (s.w - s.z > 6.28 || aa <= s.w)) return true;
  }
  return false;
}

describe('預警範圍和判定相差 ≤ 0.1 m', () => {
  it('旋轉雷射牆：畫出來的內外半徑、高度、厚度與角度就是判定值；上緣 = 要跳過的高度', () => {
    const r = rig();
    r.phase(0);
    r.sys.startAttack(attack('laserWalls'));
    for (let k = 0; k < 40; k++) {
      r.run(0.1);
      const f = r.sys.lasers;
      const m = r.body().light.walls;
      if (f.stage !== 'warn' && f.stage !== 'active') break;
      expect(m.visible).toBe(true);
      const u = uniform(m, 'uParam');
      expect([u.x, u.y, u.z]).toEqual([f.innerRadius, f.height, f.thickness]);
      const o = uniform(m, 'uFloor');
      expect([o.x, o.y, o.z]).toEqual([f.origin.x, f.origin.y, f.origin.z]);
      const it = list(m, 'uItem');
      for (let i = 0; i < f.walls; i++) {
        const a = f.wallAngle(i);
        expect(Math.hypot(it[i]!.x * it[i]!.z - Math.cos(a) * f.lengths[i]!, it[i]!.y * it[i]!.z - Math.sin(a) * f.lengths[i]!)).toBeLessThan(0.01);
        expect(it[i]!.w).toBe(1);
      }
      expect(it.slice(f.walls, 6).every((x) => x.w === 0)).toBe(true);
    }
    r.vis.dispose();
  });

  it('地面電弧：每種圖樣逐點比對，畫的範圍和判定相差 ≤ 0.1 m；短刺不超過 0.4 m', () => {
    expect(SPIKE_HEIGHT).toBeLessThanOrEqual(0.4);
    const r = rig();
    r.phase(1);
    const arcs = r.sys.arcs;
    const seen = new Set<unknown>();
    let points = 0;
    for (let n = 0; n < 60 && seen.size < (attack('arcZones') as { patterns: unknown[] }).patterns.length; n++) {
      r.sys.startAttack(attack('arcZones'));
      r.run(0.3);
      if (!seen.has(arcs.pattern)) {
        seen.add(arcs.pattern);
        const floor = r.body().light.floor;
        for (let x = CX - 25; x <= CX + 25; x += 0.37) for (let z = CZ - 25; z <= CZ + 25; z += 0.41) {
          points++;
          const real = arcs.contains(x, z);
          if (painted(floor, x, z) === real) continue;
          // 不同的點只能在邊界 0.1 m 以內。
          const near = [[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]].some(([a, b]) => arcs.contains(x + a!, z + b!) !== real);
          expect(near, `${x},${z}`).toBe(true);
        }
      }
      r.run(8);
    }
    expect(seen.size).toBe((attack('arcZones') as { patterns: unknown[] }).patterns.length);
    expect(points).toBeGreaterThan(10_000);
    r.vis.dispose();
  }, 60_000);

  it('追蹤飛彈：落點圓的半徑 = 爆炸半徑，爆炸前一刻圓心就在爆炸點底下', () => {
    const r = rig();
    r.phase(0);
    r.sys.startAttack(attack('missiles'));
    let last: { x: number; z: number; r: number }[] = [];
    let blasts = 0;
    let worst = 0;
    const alive = new Set<{ alive: boolean; position: Vec3Like }>();
    r.run(9, () => {
      const field = r.sys.missiles.missiles;
      for (const m of alive) {
        if (m.alive) continue;
        alive.delete(m);
        // 這個測試沒有世界碰撞體：掉到地板以下的不算。
        if (m.position.y < 0) continue;
        blasts++;
        const best = Math.min(...last.map((s) => Math.hypot(s.x - m.position.x, s.z - m.position.z)));
        worst = Math.max(worst, best);
      }
      for (const m of field) if (m.alive && m.age > m.homingDelay) alive.add(m);
      const spots = r.body().light.spots;
      const a = list(spots, 'uItemB');
      last = list(spots, 'uItem').filter((_v, i) => a[i]!.y > 0).map((v) => ({ x: v.x, z: v.z, r: v.w }));
      for (const s of last) expect(s.r).toBe((attack('missiles') as { radius: number }).radius);
    });
    expect(blasts).toBeGreaterThanOrEqual(4);
    // 最後一個畫面（1/60 秒前）的預測；玩家站著不動。
    expect(worst).toBeLessThan(0.1);
    r.vis.dispose();
  });
});

// ── 晶核看得到、神軀只擋打空的子彈 ─────────────────────────

/** 場內可站的位置（眼睛高度）：主地板與四座高台。 */
function stands(): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const [x0, z0] = BOSS_ARENA.floorMin;
  const [x1, z1] = BOSS_ARENA.floorMax;
  for (let x = x0 + 1; x < x1; x += 5.7) for (let z = z0 + 1; z < z1; z += 5.7) out.push(new THREE.Vector3(x, 1.62, z));
  for (const [x, z] of BOSS_ARENA.platforms) out.push(new THREE.Vector3(x, BOSS_ARENA.platformTop + 1.62, z));
  return out;
}

const SEGMENTS: readonly { name: string; phase: number; cast?: string }[] = [
  { name: '第一階段', phase: 0 }, { name: '雷射牆', phase: 0, cast: 'laserWalls' }, { name: '齊射', phase: 0, cast: 'volley' }, { name: '飛彈', phase: 0, cast: 'missiles' },
  { name: '第二階段', phase: 1 }, { name: '電弧', phase: 1, cast: 'arcZones' }, { name: '召喚', phase: 1, cast: 'summon' }, { name: '第三階段', phase: 2 },
];

describe('神軀與光環不擋視線', () => {
  it('任何可站位置、任何姿勢：神軀都不在玩家與場內的敵人、核心、平台、拾取物之間', () => {
    const at = stands();
    const targets = [...at.map((p) => p.clone().setY(p.y - 0.8)), ...BOSS_ARENA.pylons.map(([x, z]) => new THREE.Vector3(x, BOSS_ARENA.pylonSize[1] + 1, z))];
    const d = new THREE.Vector3();
    const n = new THREE.Vector3();
    let rays = 0;
    let sky = 0;
    for (const s of SEGMENTS) {
      const r = rig();
      r.phase(s.phase);
      if (s.cast) r.sys.startAttack(attack(s.cast));
      for (let k = 0; k < 4; k++) {
        r.run(0.7);
        const all = [...targets, new THREE.Vector3().copy(r.sys.boss.position as THREE.Vector3), new THREE.Vector3().copy(r.sys.boss.coreCenter({ x: 0, y: 0, z: 0 }) as THREE.Vector3)];
        for (const o of at) {
          for (const t of all) {
            const l = d.subVectors(t, o).length();
            if (l < 0.5) continue;
            d.divideScalar(l);
            rays++;
            expect(r.vis.backdrop(o, d, l, n), s.name).toBeNull();
          }
          // 往神軀的方向抬頭：真的會打到它（測試不是空的）。
          d.set(1, 0.55, 0).normalize();
          if (r.vis.backdrop(o, d, 400, n) !== null) sky++;
        }
      }
      r.vis.dispose();
    }
    expect(rays).toBeGreaterThan(100_000);
    expect(sky).toBeGreaterThan(50);
  }, 60_000);

  it('準星對著晶核時，每道光環的不透明度 ≤ 20%；兩道重疊也不超過', () => {
    const r = rig();
    r.phase(2);
    let peak = 0;
    r.run(30, () => {
      const L = r.body().light;
      const core = uniform(L.rings[0]!, 'uCore');
      const c = r.sys.boss.coreCenter({ x: 0, y: 0, z: 0 });
      expect(Math.hypot(core.x - c.x, core.y - c.y, core.z - c.z)).toBeLessThan(0.35);
      const on = L.rings.slice(0, 3).filter((m) => m.visible).map((m) => uniform(m, 'uParam').y * CORE_GUARD.cap);
      peak = Math.max(peak, 1 - on.reduce((a, x) => a * (1 - x), 1));
    });
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(0.2);
    r.vis.dispose();
  });
});

describe('神軀只擋打空的子彈', () => {
  const shot = (def: (typeof ARCHETYPES)[number]) => ({ shotId: 1, weaponId: def.id, source: 'player', def, perks: [], perkCtx: null });

  function range() {
    const ph = new Physics();
    for (const p of bossArenaPrimitives()) {
      if (p.flags?.noCollide) continue;
      const d = p.type === 'cylinder' ? RAPIER.ColliderDesc.cylinder(p.size![1] / 2, p.size![0] / 2) : RAPIER.ColliderDesc.cuboid(p.size![0] / 2, p.size![1] / 2, p.size![2] / 2);
      d.setTranslation(...(p.pos as [number, number, number])).setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(...((p.rot ?? [0, 0, 0]).map((x) => (x * Math.PI) / 180) as [number, number, number]))));
      d.setCollisionGroups(COLLISION_PRESETS.world);
      ph.createStaticCollider(d);
    }
    const r = rig(GATEKEEPER, {}, ph);
    r.phase(0);
    const bus = new EventBus<GameEvents>();
    const bal = new Ballistics({ physics: ph, bus });
    const seen: Vec3Like[] = [];
    const ends: Vec3Like[] = [];
    bus.on('weapon:backdrop', (e) => seen.push({ ...e.point }));
    bus.on('weapon:hitscan', (e) => ends.push({ ...e.end }));
    return { ph, r, bal, seen, ends };
  }

  it('命中結果和沒有神軀時完全相同；只有什麼都沒打到的子彈會停在神軀上；設定可以關掉', () => {
    const { r, bal, seen, ends } = range();
    const rifle = ARCHETYPES.find((a) => a.id === 'assault_rifle')!;
    const fire = (o: THREE.Vector3, d: THREE.Vector3): string => {
      const x = bal.hitscan(o, d, shot(rifle));
      return JSON.stringify([x.hitWorld, x.targetCount, x.distance, x.end, x.normal, x.surface, x.targets.slice(0, x.targetCount).map((t) => [t.zone, t.distance])]);
    };
    const back = (o: Readonly<Vec3Like>, d: Readonly<Vec3Like>, max: number, n: Vec3Like): number | null => r.vis.backdrop(o, d, max, n);
    let seed = 3;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const d = new THREE.Vector3();
    let [stopped, open, boss] = [0, 0, 0];
    for (const o of stands()) for (let k = 0; k < 60; k++) {
      if (k < 6) d.copy(r.sys.boss.position as THREE.Vector3).sub(o).normalize();
      else d.set(rnd() * 2 - 1, rnd() * 1.4 - 0.4, rnd() * 2 - 1).normalize();
      bal.backdrop = null;
      const a = fire(o, d);
      r.sys.boss.hull = r.sys.boss.maxHull;
      bal.backdrop = back;
      const before = seen.length;
      const b = fire(o, d);
      expect(b).toBe(a);
      const [hitWorld, targets] = JSON.parse(a) as [boolean, number];
      if (targets > 0) boss++;
      if (seen.length > before) {
        stopped++;
        expect(hitWorld || targets > 0).toBe(false);
        expect(ends[ends.length - 1]).toEqual(seen[seen.length - 1]);
      } else if (!hitWorld && targets === 0) open++;
    }
    expect(boss).toBeGreaterThan(100);
    expect(stopped).toBeGreaterThan(50);
    expect(open).toBeGreaterThan(50);
    const n = seen.length;
    r.body().style.titanBlocks = false;
    for (const o of stands()) fire(o, d.set(1, 0.55, 0).normalize());
    expect(seen.length).toBe(n);
    BOSS_VISUAL_STYLE.titanBlocks = true;
    r.vis.dispose();
  });

  it('投射物：飛行、壽命與爆炸不變，打進神軀時只提示一次', () => {
    const { r, bal, seen } = range();
    const rocket = ARCHETYPES.find((a) => a.projectile)!;
    // 找一個真的會打到神軀的位置。
    const dir = new THREE.Vector3(1, 0.55, 0).normalize();
    bal.backdrop = (o, d, max, n) => r.vis.backdrop(o, d, max, n);
    const from = stands().find((o) => (bal.hitscan(o, dir, shot(rocket)), seen.length > 0))!;
    seen.length = 0;
    bal.backdrop = null;
    const fly = (): string => {
      const out: number[] = [];
      const p = bal.spawnProjectile(from, dir, shot(rocket), 0)!;
      for (let i = 0; i < 1200 && bal.projectiles.activeCount > 0; i++) {
        bal.step(DT);
        out.push(p.position.x, p.position.y, p.position.z);
      }
      return JSON.stringify(out);
    };
    const bare = fly();
    expect(JSON.parse(bare).length).toBeGreaterThan(300);
    bal.backdrop = (o, d, max, n) => r.vis.backdrop(o, d, max, n);
    expect(fly()).toBe(bare);
    expect(seen.length).toBe(1);
    r.vis.dispose();
  });
});

// ── 演出、無障礙與預算 ─────────────────────────────────────

describe('演出與預算', () => {
  it('登場壓暗後恢復；落定、轉階段、死亡的特效各一次；死後神軀留在原地、再開戰時復原', () => {
    const r = rig();
    r.sys.start();
    let dim = 0;
    r.run(GATEKEEPER.intro.duration, () => (dim = Math.max(dim, r.vis.dim)));
    expect(dim).toBeGreaterThan(0.3);
    r.run(0.1);
    expect(r.vis.dim).toBe(0);
    expect(r.played.filter((x) => x === 'boss.gate.land').length).toBe(1);
    for (let i = 0; i < 2; i++) {
      r.sys.boss.forcePhaseClear();
      r.run(GATEKEEPER.transition.duration + 0.1);
    }
    expect(r.played.filter((x) => x === 'boss.gate.shatter').length).toBe(2);
    expect(r.body().titan.lostArm).toBe('R');
    r.sys.boss.applyDamage(Object.assign({ amount: 1e9, isCrit: false, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: 1 }, source: 'player', weaponId: '', isKill: false, target: null, zone: 'crit', kind: 'hitscan', shotId: 1, distance: 1, element: null }) as never);
    if (r.sys.boss.state !== 'dying') r.sys.boss.setState('dying');
    r.run(GATEKEEPER.death.duration + 1);
    expect(r.played.filter((x) => x === 'boss.gate.fall').length).toBe(1);
    expect(r.body().tower.mesh.visible).toBe(false);
    expect(r.body().titan.root.visible).toBe(true);
    r.sys.reset();
    r.sys.start();
    r.run(0.5);
    expect(r.body().titan.lostArm).toBeNull();
    r.vis.dispose();
  });

  it('減少閃光：光牆預警的最後不變亮、出手不閃', () => {
    const swing = (reduceFlash: boolean): number => {
      const r = rig(GATEKEEPER, { reduceFlash });
      r.phase(0);
      const a = attack('laserWalls');
      r.sys.startAttack(a);
      r.run(0.4);
      const v: number[] = [];
      r.run(a.warn, () => v.push(uniform(r.body().light.walls, 'uCore').w));
      r.vis.dispose();
      return Math.max(...v) - Math.min(...v);
    };
    expect(swing(false)).toBeGreaterThan(TIMING.criticalBrightness - 1 - 1e-6);
    expect(swing(true)).toBeLessThan(1e-6);
  });

  it('低畫質：戰鬥中神軀是靜態的剪影', () => {
    const pose = (quality: 'low' | 'high'): boolean => {
      const r = rig(GATEKEEPER, { quality });
      r.phase(0);
      r.sys.startAttack(attack('laserWalls'));
      r.run(0.2);
      const a = r.body().titan.bone('handL').elements.join();
      r.run(1);
      const b = r.body().titan.bone('handL').elements.join();
      expect(r.body().titan.root.visible).toBe(true);
      r.vis.dispose();
      return a !== b;
    };
    expect(pose('low')).toBe(false);
    expect(pose('high')).toBe(true);
  });

  it('預算：神軀 1 個 draw call、高 ≤ 12 萬三角形；全部光構同一支著色器', () => {
    const r = rig();
    const b = r.body();
    let meshes = 0;
    b.titan.root.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes++));
    expect(meshes).toBe(1);
    expect(b.titan.triangles).toBeLessThanOrEqual(120_000);
    expect(b.titan.triangles).toBeGreaterThan(5_000);
    const src = new Set<string>();
    for (const m of [...b.light.rings, b.light.walls, b.light.floor, b.light.spikes, b.light.spots, b.light.beams, r.vis.barrier.mesh, r.vis.mist.mesh]) src.add((m.material as THREE.ShaderMaterial).fragmentShader);
    expect(src.size).toBe(1);
    expect(GATE_LIGHT_RINGS.slice(0, 3).map((x) => x.radius * 2)).toEqual([9, 12, 15]);
    r.vis.dispose();
  });
});

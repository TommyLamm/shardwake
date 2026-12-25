// 四個 Boss 的外觀測試共用（M7-15、M7-16）：假玩家＋BossSystem＋BossVisuals 的一套，以及把外觀和判定拿來逐點比對的工具。
import * as THREE from 'three';
import type { BossDef } from '@/boss/BossDef';
import { BossSystem } from '@/boss/BossSystem';
import { BossVisuals } from '@/boss/BossVisuals';
import type { BossVisualSettings } from '@/boss/visuals/BossBody';
import type { StageBody } from '@/boss/visuals/StageBody';
import { WARDEN_BONES } from '@/boss/visuals/WardenPuppet';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { BOSS_ARENA } from '@/world/levels/BossArena';

export const DT = 1 / 120;
export const [CX, CZ] = BOSS_ARENA.center;

export function bossVisualRig<B extends StageBody>(def: BossDef, settings?: Partial<BossVisualSettings>, physics?: Physics) {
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
  return { sys, vis, run, phase, feet, set, played, body: () => vis.current as unknown as B, time: () => time };
}

export const uniform = (m: THREE.Mesh, k: string): THREE.Vector4 => (m.material as THREE.ShaderMaterial).uniforms[k]!.value as THREE.Vector4;
export const list = (m: THREE.Mesh, k: string): THREE.Vector4[] => (m.material as THREE.ShaderMaterial).uniforms[k]!.value as THREE.Vector4[];

interface Shape {
  kind: string;
  c: THREE.Vector3;
  q: THREE.Quaternion;
  half: THREE.Vector3 | null;
  r: number;
}

export function shapesOf(sys: BossSystem): Shape[] {
  const parts = (sys.boss as unknown as { parts: { kind: string; collider: import('@dimforge/rapier3d-compat').Collider }[] }).parts;
  return parts.filter((p) => p.collider.isEnabled()).map((p) => {
    const t = p.collider.translation();
    const q = p.collider.rotation();
    const h = (p.collider.shape as unknown as { halfExtents?: Vec3Like }).halfExtents;
    return { kind: p.kind, c: new THREE.Vector3(t.x, t.y, t.z), q: new THREE.Quaternion(q.x, q.y, q.z, q.w), half: h ? new THREE.Vector3(h.x, h.y, h.z) : null, r: h ? 0 : p.collider.radius() };
  });
}

/** 射線有沒有打到放大（或縮小）grow 公尺的受擊體。 */
export function hitsShape(s: Shape, o: THREE.Vector3, d: THREE.Vector3, grow: number): boolean {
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
export function towerTriangles(body: StageBody, keep: (bone: string) => boolean): THREE.Triangle[] {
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

/** 從四面八方打 6000 條射線：extra = 看得到機體、但離受擊體超過 0.1 m；missing = 受擊體裡面 0.1 m 看不到機體。 */
export function silhouette(sys: BossSystem, body: StageBody, keep: (bone: string) => boolean): { n: number; extra: number; missing: number; worst: Map<string, number> } {
  const shapes = shapesOf(sys);
  const tris = towerTriangles(body, keep);
  let seed = 1;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const c = sys.boss.position;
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
  return { n, extra, missing, worst };
}

/** 和著色器（LightConstruct 的 zoneAt）同一個算法：這一點有沒有畫成危險。 */
export function painted(floor: THREE.Mesh, x: number, z: number): boolean {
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

/** 場內可站的位置（眼睛高度）：主地板與四座高台。 */
export function stands(): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const [x0, z0] = BOSS_ARENA.floorMin;
  const [x1, z1] = BOSS_ARENA.floorMax;
  for (let x = x0 + 1; x < x1; x += 5.7) for (let z = z0 + 1; z < z1; z += 5.7) out.push(new THREE.Vector3(x, 1.62, z));
  for (const [x, z] of BOSS_ARENA.platforms) out.push(new THREE.Vector3(x, BOSS_ARENA.platformTop + 1.62, z));
  return out;
}

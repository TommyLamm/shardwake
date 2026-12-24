// 遠景神像的動態（M7-05）：環繞神像的機械鳥群（一個 InstancedMesh，≤ 40 隻）與每 60–120 秒一次的碎石掉落。
// - 只看關卡資料裡 far 的 colossus：沒有神像的關卡什麼都不做，所以任何生態區放了遠景神像就會有（M7-08 起由 vista/levels.ts 的 mainDecor 放，方位隨任務改變）。
// - 純裝飾：沒有碰撞、不用玩法的亂數；減少動態與低畫質時鳥群收起、碎石不畫，只剩遠遠的聲音。
// - 每畫面不配置記憶體；沒有東西在動時不送出 draw call。
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { LevelData } from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import { addEdgeAttributes } from '@/world/SurfaceShader';

export const LANDMARK_LIFE = {
  enabled: true,
  /** 鳥群數量、翼展（m）、繞行半徑與高度（占神像高的比例）、速度（m/s）、拍翅頻率（Hz）。 */
  birds: 32,
  wingspan: 3.2,
  radiusMin: 0.16,
  radiusMax: 0.42,
  heightMin: 0.62,
  heightMax: 1.12,
  speed: 9,
  flap: 1.6,
  /** 碎石：間隔（s）、一次幾塊、大小（m）。 */
  fallMin: 60,
  fallMax: 120,
  rocks: 7,
  rockSize: 2.2,
  fallTime: 6,
};

const MAX_BIRDS = 40;
const MAX_ROCKS = 12;
const MATERIALS: { bird: LevelMaterialId; rock: LevelMaterialId } = { bird: 'ruinShade', rock: 'ruinFarSky' };

export interface LandmarkLifeOptions {
  scene: THREE.Object3D;
  bus: EventBus<GameEvents>;
  getLevel: () => LevelData | null;
  material: (id: string, owner: string) => THREE.Material;
  audio?: { play(id: string, opts?: { position?: { x: number; y: number; z: number }; gainDb?: number }): boolean } | undefined;
  /** 模擬時間倍率（暫停時 0）。 */
  timeScale?: () => number;
  reduceMotion?: () => boolean;
  /** 要不要畫鳥群與碎石（低畫質不畫）。 */
  visible?: () => boolean;
  /** 每畫面呼叫一次（組裝端更新相關的設定、轉動渾天儀）；step = 模擬時間，暫停與減少動態時是 0。 */
  onFrame?: (step: number) => void;
}

/** 一隻鳥：身體在原點、朝 +z 飛，兩翼往上揚成 V 字；y 縮放由正到負就是拍翅。雙面都有三角形。 */
function birdGeometry(): THREE.BufferGeometry {
  const tri = (a: number[], b: number[], c: number[]): number[] => [...a, ...b, ...c, ...a, ...c, ...b];
  const nose = [0, 0, 0.34];
  const tail = [0, 0, -0.3];
  const p = [...tri(nose, tail, [0.5, 0.22, -0.12]), ...tri(nose, [-0.5, 0.22, -0.12], tail)];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(p.flatMap((_, i) => (i % 3 === 0 ? [p[i]!, p[i + 2]!] : [])), 2));
  g.computeVertexNormals();
  return addEdgeAttributes(g, { type: 'none' });
}

function rockGeometry(): THREE.BufferGeometry {
  return addEdgeAttributes(new THREE.IcosahedronGeometry(0.5, 0), { type: 'none' });
}

export class LandmarkLife implements GameSystem {
  readonly name = 'landmarkLife';
  readonly order = SystemOrder.world + 7;
  private birds: THREE.InstancedMesh | null = null;
  private rocks: THREE.InstancedMesh | null = null;
  private readonly center = new THREE.Vector3();
  private size = 0;
  /** 神像的正面與左手邊（水平單位向量）。 */
  private readonly front = new THREE.Vector2(0, 1);
  private time = 0;
  private fallIn = 0;
  private fallAge = -1;
  private readonly rng = new Rng(0xfa11);
  /** 每隻：半徑、高度、起始角、速度倍率、拍翅相位、上下起伏。 */
  private readonly bird = new Float32Array(MAX_BIRDS * 6);
  /** 每塊：x、y、z、水平速度 x、z、大小、延遲、旋轉速度。 */
  private readonly rock = new Float32Array(MAX_ROCKS * 8);
  private readonly offs: (() => void)[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  readonly stats = { birds: 0, falls: 0 };

  constructor(private readonly o: LandmarkLifeOptions) {
    this.offs.push(
      o.bus.on('level:loaded', () => this.attach()),
      o.bus.on('level:unloaded', () => this.detach()),
    );
  }

  attach(): void {
    this.detach();
    const data = this.o.getLevel();
    const god = data?.decor?.find((d) => d.far && d.kind === 'colossus');
    if (!data || !god || !LANDMARK_LIFE.enabled) return;
    const c = LANDMARK_LIFE;
    this.size = Number(god.params?.size ?? 100) * (god.scale ?? 1);
    this.center.set(...god.pos);
    const yaw = THREE.MathUtils.degToRad(god.rot?.[1] ?? 0);
    this.front.set(Math.sin(yaw), Math.cos(yaw));
    const n = Math.min(MAX_BIRDS, Math.max(0, Math.round(c.birds)));
    // 固定的種子：同一尊神像的鳥群每次都一樣（截圖可重現）。
    const rng = new Rng(0xb12d);
    for (let i = 0; i < MAX_BIRDS; i++) {
      // 三小群，各自聚在一段弧上。
      const flock = i % 3;
      this.bird.set([
        rng.range(c.radiusMin, c.radiusMax) * this.size,
        (c.heightMin + (c.heightMax - c.heightMin) * ((flock + rng.range(0.1, 0.7)) / 3)) * this.size,
        flock * 2.2 + rng.range(-0.55, 0.55),
        (flock === 1 ? -1 : 1) * rng.range(0.9, 1.1),
        rng.range(0, 6.28),
        rng.range(1.5, 4),
      ], i * 6);
    }
    this.birds = this.add(birdGeometry(), MATERIALS.bird, n, data.id, 'landmark:birds');
    this.rocks = this.add(rockGeometry(), MATERIALS.rock, MAX_ROCKS, data.id, 'landmark:rocks');
    this.rocks.visible = false;
    this.stats.birds = n;
    this.fallAge = -1;
    this.fallIn = this.rng.range(c.fallMin, c.fallMax) * 0.5;
    this.place();
  }

  private add(geo: THREE.BufferGeometry, material: LevelMaterialId, count: number, owner: string, name: string): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, this.o.material(material, owner), Math.max(1, count));
    mesh.count = count;
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.o.scene.add(mesh);
    return mesh;
  }

  detach(): void {
    for (const mesh of [this.birds, this.rocks]) {
      if (!mesh) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.birds = null;
    this.rocks = null;
    this.stats.birds = 0;
  }

  /** 立刻掉一次碎石（調參面板、檢查用）。 */
  drop(): void {
    if (!this.rocks) return;
    const c = LANDMARK_LIFE;
    const n = Math.min(MAX_ROCKS, Math.max(1, Math.round(c.rocks)));
    // 從肩膀到手臂的高度剝落，落點在神像正面。
    const side = this.rng.sign();
    for (let i = 0; i < MAX_ROCKS; i++) {
      const [fx, fz] = [this.front.x, this.front.y];
      const across = side * this.size * this.rng.range(0.1, 0.2);
      const y = this.center.y + this.size * this.rng.range(0.7, 0.78);
      const ahead = this.size * this.rng.range(0.08, 0.14);
      const va = side * this.rng.range(0.5, 3);
      const vf = this.rng.range(0.5, 2.5);
      this.rock.set([
        this.center.x + across * fz + ahead * fx,
        y,
        this.center.z - across * fx + ahead * fz,
        va * fz + vf * fx,
        -va * fx + vf * fz,
        i < n ? c.rockSize * this.rng.range(0.35, 1) : 0,
        i * this.rng.range(0.05, 0.22),
        this.rng.range(0.6, 2.4),
      ], i * 8);
    }
    this.fallAge = 0;
    this.stats.falls++;
    this.o.audio?.play('amb.city.fall', { position: this.p.set(this.center.x + this.front.x * this.size * 0.4, 30, this.center.z + this.front.y * this.size * 0.4) });
  }

  update(dt: number): void {
    const step = Math.min(0.1, Math.max(0, dt)) * (this.o.timeScale?.() ?? 1);
    this.o.onFrame?.(this.o.reduceMotion?.() ? 0 : step);
    if (!this.birds || !this.rocks) return;
    if (step > 0) {
      this.time += step;
      this.fallIn -= step;
      if (this.fallAge >= 0) this.fallAge += step;
      if (this.fallAge > LANDMARK_LIFE.fallTime) this.fallAge = -1;
      if (this.fallIn <= 0) {
        this.fallIn = this.rng.range(LANDMARK_LIFE.fallMin, Math.max(LANDMARK_LIFE.fallMin, LANDMARK_LIFE.fallMax));
        this.drop();
      }
    }
    const still = (this.o.reduceMotion?.() ?? false) || !(this.o.visible?.() ?? true);
    this.birds.visible = !still && this.birds.count > 0;
    this.rocks.visible = !still && this.fallAge >= 0;
    if (!still && step > 0) this.place();
  }

  private place(): void {
    const { birds, rocks } = this;
    if (!birds || !rocks) return;
    const c = LANDMARK_LIFE;
    const B = this.bird;
    for (let i = 0; i < birds.count; i++) {
      const o = i * 6;
      const r = B[o]!;
      const dir = B[o + 3]!;
      const a = B[o + 2]! + ((this.time * c.speed) / r) * dir;
      const t = this.time * 0.4 + B[o + 4]!;
      this.p.set(this.center.x + Math.cos(a) * r, this.center.y + B[o + 1]! + Math.sin(t) * B[o + 5]!, this.center.z + Math.sin(a) * r);
      // 朝切線方向，向圓心傾斜。
      this.e.set(0, dir > 0 ? -a : Math.PI - a, dir * 0.35);
      this.q.setFromEuler(this.e);
      const beat = Math.sin(this.time * c.flap * 6.283 + B[o + 4]! * 3);
      // 每隔一段時間滑翔：翅膀停在上揚的位置。
      const glide = Math.min(1, Math.max(0, Math.sin(t * 0.8) * 2));
      this.s.set(c.wingspan, c.wingspan * (beat * (1 - glide) + 0.7 * glide || 0.01), c.wingspan);
      birds.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    }
    birds.instanceMatrix.needsUpdate = true;
    if (this.fallAge < 0) return;
    const R = this.rock;
    for (let i = 0; i < MAX_ROCKS; i++) {
      const o = i * 8;
      const t = Math.max(0, this.fallAge - R[o + 6]!);
      this.p.set(R[o]! + R[o + 3]! * t, R[o + 1]! - 4.9 * t * t, R[o + 2]! + R[o + 4]! * t);
      this.e.set(t * R[o + 7]!, t * R[o + 7]! * 0.6, 0);
      this.q.setFromEuler(this.e);
      this.s.setScalar(t > 0 ? Math.max(1e-3, R[o + 5]!) : 1e-3);
      rocks.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    }
    rocks.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.detach();
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}

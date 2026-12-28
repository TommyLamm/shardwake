// 萌芽主機的立體部分（M5-04c、M7-16 改版）：根刺、花瓣、果瓣（枯落的苞片、裂開的果實、死亡時的種子）與機體上的根葉。
// 地面的範圍（根列、花區的圓）由 LightConstruct 畫（roots、blooms），這裡只放會動的實體；每種一個 InstancedMesh、一個 draw call。
// 位置都直接讀判定（RootLaneField、BloomField）或由編號算出來，不用亂數、每畫面不配置記憶體。
import * as THREE from 'three';
import type { BossSystem } from '@/boss/BossSystem';
import { capFog } from '@/world/Atmosphere';

const TAU = Math.PI * 2;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

/** 根刺的數量（高、極致／中／低）。 */
export const ROOT_COUNT = { ultra: 384, high: 384, medium: 300, low: 240 } as const;
export const PETALS = 64;
export const HUSKS = 64;
/** 預警到幾成時尖端先露出來，露到多高（m）。 */
export const ROOT_TIP = { from: 0.42, height: 0.4 };
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** 附在機體上的根與葉（本地座標；避開杯口上方與左右發射器）。合併成一個網格。 */
export function sproutGrowth(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, dir: THREE.Vector3): void => {
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.normalize()));
    g.translate(x, y, z);
    out.push(g);
  };
  for (let i = 0; i < 14; i++) {
    const a = ((i + 0.5) / 14) * TAU;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // 垂下的根：兩節，往外再往下。
    const len = i % 2 === 0 ? 1.7 : 1.1;
    add(new THREE.CylinderGeometry(0.06, 0.15, 0.8, 6).translate(0, 0.4, 0).toNonIndexed(), c * 1.5, -1.15, s * 1.5, new THREE.Vector3(c, -0.7, s));
    add(new THREE.ConeGeometry(0.09, len, 6).translate(0, len / 2, 0).toNonIndexed(), c * 2.05, -1.5, s * 2.05, new THREE.Vector3(c * 0.15, -1, s * 0.15));
    // 葉：壓扁的錐，向外斜伸；發射器（±X）附近不放。
    if (Math.abs(c) < 0.88) add(new THREE.ConeGeometry(0.42, 1.5, 6).scale(1, 1, 0.16).translate(0, 0.75, 0).rotateY(-a + Math.PI / 2).toNonIndexed(), c * 2.2, 0.45, s * 2.2, new THREE.Vector3(c, 0.35, s));
  }
  return out;
}

/** 彎曲的根刺：五邊、三節，高 1、底半徑 0.24，尖端偏一點。 */
function thorn(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.0001, 0.24, 1, 5, 3, true).translate(0, 0.5, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - 0.25 * Math.sin(y * Math.PI)) + 0.22 * y * y);
  }
  g.computeVertexNormals();
  return g;
}

/** 一朵花：六片往外張開的花瓣，尖端在半徑 1、中段鼓起；頂點色由花心往尖端變亮。 */
function flower(): THREE.BufferGeometry {
  const v: number[] = [];
  const c: number[] = [];
  const put = (r: number, a: number, y: number, k: number): void => {
    v.push(Math.cos(a) * r, y, Math.sin(a) * r);
    c.push(k, k, k);
  };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    for (const s of [-1, 1]) {
      // 基部 → 中段 → 尖端；中線比兩側低，像一道溝。
      const [B, M, E, T] = [[0.08, a, 0.02, 0.35], [0.5, a, 0.05, 0.6], [0.6, a + s * 0.42, 0.13, 0.78], [1, a, 0.3, 1]] as const;
      for (const [r, w, y, k] of s > 0 ? [B, E, M, M, E, T] : [B, M, E, M, T, E]) put(r, w, y, k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

/** 果瓣：從基部（原點）往 +y 長 1、往 +z 鼓起，寬 1；苞片、果實與種子共用。 */
function husk(): THREE.BufferGeometry {
  const v: number[] = [];
  const N = 4;
  const at = (i: number, s: number): readonly [number, number, number] => {
    const y = i / N;
    const w = 0.5 * Math.sin(Math.PI * (0.06 + 0.94 * y)) ** 0.8;
    return [s * w, y, Math.sin(Math.PI * y) * (s === 0 ? 1 : 0.8)];
  };
  for (let i = 0; i < N; i++) for (const s of [-1, 1]) {
    const [a, b, c, d] = [at(i, 0), at(i, s), at(i + 1, s), at(i + 1, 0)];
    for (const q of s > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) v.push(...q);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

export class SproutVisuals {
  readonly root = new THREE.Group();
  readonly roots: THREE.InstancedMesh;
  readonly petals: THREE.InstancedMesh;
  readonly husks: THREE.InstancedMesh;
  readonly huskMat = new THREE.MeshStandardMaterial({ name: 'boss:husk', roughness: 0.8, side: THREE.DoubleSide });
  private readonly petalMat = capFog(new THREE.MeshBasicMaterial({ name: 'boss:petals', side: THREE.DoubleSide, vertexColors: true }));
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  private readonly c = new THREE.Color();
  private readonly c2 = new THREE.Color();
  private huskCount = 0;

  /** rootMaterial：機體的樹皮（根刺共用）；count：根刺最多幾根（依畫質）。 */
  constructor(
    private readonly sys: BossSystem,
    rootMaterial: THREE.Material,
    private readonly count: number,
  ) {
    this.root.name = 'boss:sprout';
    this.roots = new THREE.InstancedMesh(thorn(), rootMaterial, count);
    this.roots.name = 'boss:roots';
    this.petals = new THREE.InstancedMesh(flower(), this.petalMat, PETALS);
    this.petals.name = 'boss:petals';
    this.husks = new THREE.InstancedMesh(husk(), this.huskMat, HUSKS);
    this.husks.name = 'boss:husks';
    this.husks.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(HUSKS * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    for (const mesh of [this.roots, this.petals, this.husks]) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(mesh);
    }
  }

  /** 每畫面開始：清掉果瓣。 */
  begin(): void {
    this.huskCount = 0;
  }

  /** 每畫面結束；warming = 載入時預熱（三個網格各畫一次）。 */
  end(glowScale: number, warming: boolean): void {
    this.thorns(warming);
    this.blooms(glowScale, warming);
    if (warming && this.huskCount === 0) this.husk(this.p.set(0, 0, 0), this.q.identity(), 0.1, 0.1, 0.1, 0xffffff);
    this.husks.count = this.huskCount;
    this.husks.visible = this.huskCount > 0;
    if (this.huskCount > 0) {
      this.husks.instanceMatrix.needsUpdate = true;
      this.husks.instanceColor!.needsUpdate = true;
    }
  }

  /** 加一片果瓣：基部的位置、朝向、寬、長、鼓起多少；顏色由 from 往 to 變（k）。 */
  husk(at: Readonly<THREE.Vector3>, q: Readonly<THREE.Quaternion>, w: number, len: number, bulge: number, from: number, to = from, k = 0): void {
    if (this.huskCount >= HUSKS || w <= 0) return;
    const i = this.huskCount++;
    this.husks.setMatrixAt(i, this.m.compose(at, q, this.s.set(w, len, bulge)));
    this.c.setHex(from);
    if (k > 0) {
      this.c.lerp(this.c2.setHex(to), k);
    }
    this.husks.setColorAt(i, this.c);
  }

  /** 根刺：竄出的列整排頂到判定的高度；預警的列後半段先露出尖端。位置依列與編號固定，每拍換一組。 */
  private thorns(warming: boolean): void {
    const f = this.sys.sprout.roots;
    const a = f.attack;
    const fl = f.floor ?? this.sys.arcs.floor;
    let k = 0;
    if (a && f.busy) {
      const up = f.upTime;
      if (up >= 0) k = this.row(k, f.upParity, f.beat, a.height * Math.min(1, up / 0.05) * Math.min(1, Math.max(0, a.linger - up) / 0.12 + 0.05));
      const tip = clamp01((f.warnProgress - ROOT_TIP.from) / (1 - ROOT_TIP.from));
      if (f.warnParity >= 0 && tip > 0) k = this.row(k, f.warnParity, f.beat + 1, ROOT_TIP.height * tip);
    } else if (warming) this.roots.setMatrixAt(k++, this.m.makeTranslation(fl.min[0], fl.y, fl.min[1]));
    this.roots.count = k;
    this.roots.visible = k > 0;
    if (k > 0) this.roots.instanceMatrix.needsUpdate = true;
  }

  /** 一組（奇或偶）的列；回傳用到第幾根。 */
  private row(from: number, parity: number, beat: number, height: number): number {
    const f = this.sys.sprout.roots;
    const fl = f.floor!;
    const lane = f.attack!.laneWidth;
    const n = f.laneCount;
    const len = fl.max[1 - f.axis]! - fl.min[1 - f.axis]!;
    const per = Math.max(1, Math.floor(this.count / 2 / Math.max(1, Math.ceil((n - parity) / 2))));
    let k = from;
    for (let i = parity; i < n; i += 2) {
      for (let j = 0; j < per && k < this.count; j++, k++) {
        const h = hash(i * 31 + j * 7 + beat * 53);
        const c = fl.min[f.axis]! + (i + 0.14 + 0.72 * ((j % 4) / 3) + (h - 0.5) * 0.12) * lane;
        const t = fl.min[1 - f.axis]! + ((j + 0.5) / per) * len;
        this.p.set(f.axis === 0 ? c : t, fl.y - 0.02, f.axis === 0 ? t : c);
        this.q.setFromEuler(this.e.set((h - 0.5) * 0.4, h * TAU, (0.5 - h) * 0.3));
        const s = 0.8 + h * 0.7;
        this.roots.setMatrixAt(k, this.m.compose(this.p, this.q, this.s.set(s, height * (0.62 + h * 0.38), s)));
      }
    }
    if (k === from) this.roots.setMatrixAt(k++, HIDDEN);
    return k;
  }

  /** 花：登場的嫩葉、花區的花瓣、死亡時的白花（後兩者共用一份網格，演出期間沒有任何判定）。 */
  private blooms(gs: number, warming: boolean): void {
    const f = this.sys.sprout.bloom;
    const a = f.attack;
    const boss = this.sys.boss;
    let k = 0;
    if (boss.state === 'dying' || boss.state === 'intro') {
      const dying = boss.state === 'dying';
      const { center, floorY } = this.sys.arenaGeometry;
      this.petalMat.color.setHex(dying ? 0xf3ead2 : 0x86b85e).multiplyScalar((dying ? 0.86 : 0.7) * gs);
      for (let i = 0; i < PETALS; i++) {
        const d = Math.sqrt(i / PETALS);
        // 第一片在正中央；0.5 秒後整座場地幾乎同時長出來，由中央往外差 0.4 秒。
        const t = boss.stateTime - (i === 0 ? 0 : 0.5 + d * 0.4);
        if (t <= 0) continue;
        const grow = 1 - (1 - Math.min(1, t * 1.8)) ** 3;
        const size = grow * (dying ? 1 : 1 - clamp01((boss.stateTime - 3.1) / 0.8));
        const angle = i * 2.39996;
        // 圓往方形撐開，鋪到地板的邊；不進深坑。
        const x = Math.cos(angle);
        const z = Math.sin(angle);
        const reach = (d * 21.5) / Math.max(Math.abs(x), Math.abs(z), 0.76);
        const h = hash(i);
        this.p.set(center[0] + x * reach, floorY + 0.03, center[1] + z * reach);
        this.q.setFromEuler(this.e.set(0, angle, 0));
        const r = size * (0.5 + 0.55 * h) * (i === 0 ? 1.3 : 1);
        this.petals.setMatrixAt(k++, this.m.compose(this.p, this.q, this.s.set(r, size * (dying ? 0.95 : 1.6 + 1.6 * h), r)));
      }
    } else if (a) {
      this.petalMat.color.setHex(0xa85a78).multiplyScalar(0.62 * gs);
      for (const b of f.blooms) {
        if (k >= PETALS) break;
        // 花瓣的尖端在爆發的瞬間抵達判定半徑；綻放時往上翻起來，再收回。
        const g = 1 - b.left / Math.max(0.05, a.grow);
        const r = b.burst ? a.radius : 0.25 + (a.radius - 0.25) * g;
        const y = b.burst ? 4.5 * Math.sin(Math.PI * clamp01(b.age / 0.35)) : 1.6 * (1.25 - g);
        this.p.set(b.pos.x, b.pos.y + 0.05, b.pos.z);
        this.q.setFromEuler(this.e.set(0, b.pos.x, 0));
        this.petals.setMatrixAt(k++, this.m.compose(this.p, this.q, this.s.set(r, Math.max(0.1, y), r)));
      }
    }
    if (warming && k === 0) this.petals.setMatrixAt(k++, this.m.makeTranslation(0, 0, 0));
    this.petals.count = k;
    this.petals.visible = k > 0;
    if (k > 0) this.petals.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.roots, this.petals, this.husks]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.petalMat.dispose();
    this.huskMat.dispose();
  }
}

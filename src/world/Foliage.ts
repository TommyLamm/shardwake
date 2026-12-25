// 葉片（M7-12 聖林）：樹冠的葉叢、草、蕨、花、垂藤與貼牆的藤葉，全部是共用幾何的實例——
// - 葉片只有四種形狀（SPRIG_SHAPES 的前四種，每種 2–6 個三角形）、一張圖集（foliagePattern.ts）、一個材質（groveFoliage）：一間房最多多四次繪製、全區只多一支著色器程式。
// - 構件函式用 RuinMesh.sprig() 放一片，RuinDecor 依房間收集後交給 foliageMeshes()。沒有碰撞、不投影（樹冠的影子由實心的核心投）。
// - 落下的水（fall 水幕、foam 水花）用同一種實例資料與同一支程式，材質是 groveFall；用 RuinMesh.fall()／foam() 放，低畫質也畫。
// - 風、玩家走過與爆炸的推擠（LeafPush，最多四個點）、遠處收掉小草都在頂點著色器（SurfaceShader 的 SW_LEAF）。
import * as THREE from 'three';
import { SURFACE_SHARED } from '@/world/SurfaceShader';
import { SPRIG_SHAPES, SPRIG_STRIDE, type SprigShape } from '@/world/ruins/mesh';

/** 一張面片：四個角（構件自己的座標，寬與長都是 1）、法線、內側的陰影、離根部多遠（0–1）。 */
interface Card {
  corners: readonly (readonly [number, number, number])[];
  normal: (p: readonly [number, number, number]) => readonly [number, number, number];
  shade: (p: readonly [number, number, number]) => number;
  flex: (p: readonly [number, number, number]) => number;
}

const UV: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [1, 1], [0, 1]];

function cards(shape: SprigShape): Card[] {
  const out: Card[] = [];
  if (shape === 'clump') {
    // 三片各往外斜 48°：從哪一面看都不會只剩一條線；法線以葉叢中心往外鼓。
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const [t, u] = [Math.cos(0.84), Math.sin(0.84)];
      // 面內的兩個軸：切線方向，與「往外 + 往上」。
      const ex = [-s, 0, c] as const;
      const ey = [c * t, u, s * t] as const;
      const corners = UV.map(([p, q]): [number, number, number] => [ex[0] * (p - 0.5) + ey[0] * (q - 0.5), ey[1] * (q - 0.5), ex[2] * (p - 0.5) + ey[2] * (q - 0.5)]);
      out.push({ corners, normal: ([x, y, z]) => [x * 0.9, 0.75 + y * 0.5, z * 0.9], shade: ([, y]) => 0.86 + 0.24 * y, flex: () => 0.6 });
    }
  } else if (shape === 'tuft') {
    for (let i = 0; i < 2; i++) {
      const a = (i / 2) * Math.PI;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      out.push({ corners: UV.map(([p, q]): [number, number, number] => [c * (p - 0.5), q, s * (p - 0.5)]), normal: ([x, , z]) => [x * 0.5, 1, z * 0.5], shade: ([, y]) => 0.62 + 0.42 * y, flex: ([, y]) => y });
    }
  } else if (shape === 'strand') {
    for (let i = 0; i < 2; i++) {
      const a = (i / 2) * Math.PI + 0.4;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      out.push({ corners: UV.map(([p, q]): [number, number, number] => [c * (p - 0.5), q - 1, s * (p - 0.5)]), normal: ([x, , z]) => [x * 1.4, 0.55, z * 1.4 + 0.3], shade: ([, y]) => 0.98 + 0.2 * y, flex: ([, y]) => -y });
    }
  } else out.push({ corners: UV.map(([p, q]): [number, number, number] => [p - 0.5, 0, 0.5 - q]), normal: () => [0, 1, 0], shade: () => 0.95, flex: () => 0 });
  return out;
}

/** 水幕的分段（橫、直）。 */
const FALL_GRID = [4, 6] as const;

/** 落下的水：寬與長是 1、往外拋的距離是 1；swBox ＝ (橫 −1–1, 直 0–1, 擺動)，swHalf.z ＝ 1 水幕、2 水花。 */
function waterGeometry(shape: 'fall' | 'foam'): THREE.InstancedBufferGeometry {
  const [cols, rows] = shape === 'fall' ? FALL_GRID : [1, 1];
  const [position, normal, uv, box, half, index]: number[][] = [[], [], [], [], [], []];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const u = (i / cols) * 2 - 1;
    const t = (j / rows) ** 1.5;
    if (shape === 'fall') {
      // 從石縫裡（−0.4）出來、很快拋到外面；中間比兩側凸，落下時稍微散開。
      position!.push(u * 0.5 * (0.86 + 0.24 * t), -t, -0.4 + (1.4 - 0.5 * u * u) * (1 - Math.exp(-7 * t)));
      const n = new THREE.Vector3(u * 0.55, 0.3, 1).normalize();
      normal!.push(n.x, n.y, n.z);
      box!.push(u, t, t);
      half!.push(0, 0, 1);
    } else {
      position!.push(u * 0.5, 0, 0.5 - (j / rows));
      normal!.push(0, 1, 0);
      box!.push(u, (j / rows) * 2 - 1, 0);
      half!.push(0, 0, 2);
    }
    uv!.push(i / cols, j / rows);
    if (i < cols && j < rows) {
      const o = j * (cols + 1) + i;
      if (shape === 'fall') index!.push(o, o + cols + 1, o + 1, o + 1, o + cols + 1, o + cols + 2);
      else index!.push(o, o + 1, o + cols + 2, o, o + cols + 2, o + cols + 1);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position!, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal!, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv!, 2));
  g.setAttribute('swBox', new THREE.Float32BufferAttribute(box!, 3));
  g.setAttribute('swHalf', new THREE.Float32BufferAttribute(half!, 3));
  g.setIndex(index!);
  return g;
}

function sprigGeometry(shape: SprigShape): THREE.InstancedBufferGeometry {
  if (shape === 'fall' || shape === 'foam') return waterGeometry(shape);
  const list = cards(shape);
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const box: number[] = [];
  const index: number[] = [];
  for (const c of list) {
    const o = position.length / 3;
    c.corners.forEach((p, i) => {
      position.push(...p);
      const n = new THREE.Vector3(...c.normal(p)).normalize();
      normal.push(n.x, n.y, n.z);
      uv.push(...UV[i]!);
      box.push(c.shade(p), 0, c.flex(p));
    });
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('swBox', new THREE.Float32BufferAttribute(box, 3));
  g.setAttribute('swHalf', new THREE.Float32BufferAttribute(new Float32Array(position.length), 3));
  g.setIndex(index);
  return g;
}

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _q = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** 一批葉片（多件構件、各自的位置）→ 每種形狀一個 InstancedMesh。幾何由呼叫端釋放。 */
export function foliageMeshes(list: readonly { sprigs: Float32Array; matrix: THREE.Matrix4 }[], material: THREE.Material): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  const counts = SPRIG_SHAPES.map(() => 0);
  for (const { sprigs } of list) for (let i = 0; i < sprigs.length; i += SPRIG_STRIDE) counts[sprigs[i]!]!++;
  SPRIG_SHAPES.forEach((shape, id) => {
    const count = counts[id]!;
    if (count === 0) return;
    const geo = sprigGeometry(shape);
    const leaf = new Float32Array(count * 4);
    const mesh = new THREE.InstancedMesh(geo, material, count);
    const e = mesh.instanceMatrix.array as Float32Array;
    let k = 0;
    for (const { sprigs, matrix } of list) for (let i = 0; i < sprigs.length; i += SPRIG_STRIDE) {
      if (sprigs[i] !== id) continue;
      const s = sprigs.subarray(i, i + SPRIG_STRIDE);
      if (shape === 'fall') {
        // 直的面：x = 橫向、y = 上、z = 往外拋的方向（s[8] = 拋多遠）。
        _z.set(s[5]!, 0, s[7]!).normalize();
        _x.set(_z.z, 0, -_z.x);
        _m.makeBasis(_x.multiplyScalar(s[9]!), _y.set(0, s[10]!, 0), _z.multiplyScalar(Math.max(0.01, s[8]!))).setPosition(s[2]!, s[3]!, s[4]!).premultiply(matrix);
        _m.toArray(e, k * 16);
        leaf.set([s[1]!, s[11]!, s[12]!, s[13]!], k * 4);
        k++;
        continue;
      }
      _y.set(s[5]!, s[6]!, s[7]!);
      // −z 軸朝世界的上方（貼牆的藤葉尖端才會朝下）；水平的面任選一個方向。
      _z.set(0, -1, 0).addScaledVector(_y, _y.y);
      if (_z.lengthSq() < 0.02) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
      if (shape === 'foam') _z.set(0, 0, 1);
      _z.normalize();
      _x.crossVectors(_y, _z);
      const [c, n] = [Math.cos(s[8]!), Math.sin(s[8]!)];
      _q.copy(_x).multiplyScalar(c).addScaledVector(_z, -n);
      _z.multiplyScalar(c).addScaledVector(_x, n);
      const flat = shape === 'pad' || shape === 'foam';
      const deep = flat ? s[10]! : s[9]!;
      _m.makeBasis(_q.multiplyScalar(s[9]!), _y.multiplyScalar(flat ? s[9]! : s[10]!), _z.multiplyScalar(deep)).setPosition(s[2]!, s[3]!, s[4]!).premultiply(matrix);
      _m.toArray(e, k * 16);
      leaf.set([s[1]!, s[11]!, s[12]!, s[13]!], k * 4);
      k++;
    }
    geo.setAttribute('swLeaf', new THREE.InstancedBufferAttribute(leaf, 4));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    out.push(mesh);
  });
  return out;
}

/** 葉片的擾動：第 0 個點跟著玩家，其餘三個給爆炸與衝擊（輪流使用，慢慢彈回來）。不配置記憶體。 */
export class LeafPush {
  private next = 0;
  private readonly life = [0, 0, 0];
  private readonly radius = [0, 0, 0];
  readonly config = { player: 0.9, burst: 1.5, recover: 1.1 };

  /** 一次衝擊（位置、作用半徑 m）。 */
  burst(x: number, y: number, z: number, radius: number): void {
    const i = this.next;
    this.next = (i + 1) % 3;
    this.life[i] = this.config.recover;
    this.radius[i] = Math.min(8, Math.max(0.5, radius * this.config.burst));
    SURFACE_SHARED.swPush.value[i + 1]!.set(x, y, z, this.radius[i]!);
  }

  /** 每畫面：玩家的腳底（null = 沒有玩家）。 */
  update(dt: number, feet: Readonly<{ x: number; y: number; z: number }> | null): void {
    const list = SURFACE_SHARED.swPush.value;
    if (feet) list[0]!.set(feet.x, feet.y, feet.z, this.config.player);
    else list[0]!.w = 0;
    for (let i = 0; i < 3; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i]! -= dt;
      const k = Math.max(0, this.life[i]! / this.config.recover);
      list[i + 1]!.w = this.radius[i]! * k * k * (3 - 2 * k);
    }
  }

  clear(): void {
    this.life.fill(0);
    for (const p of SURFACE_SHARED.swPush.value) p.w = 0;
  }
}

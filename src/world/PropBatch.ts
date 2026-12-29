// 會動的小物件（M7-20：拾取物、寶箱、任務物件）：用遺跡的網格工具捏出外型，烘成頂點色，
// 一組物件只有兩個 draw call——受光的一批（和地面槍模同一種著色器變體，不多一支程式）與發光的一批（每個實例自己的顏色）。
// 沒有任何實例、或全部在視野外時整組不畫（cullProps，每畫面繪製前一次）；每個實例只改矩陣與顏色，沒變就不重傳，不配置記憶體。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RuinMesh, type RuinSlot } from '@/world/ruins/mesh';

/** 各材質槽的顏色（sRGB；受光面守 Bloom 閾值的 70%）。 */
export const PROP_COLORS: Readonly<Partial<Record<RuinSlot, number>>> = {
  stone: 0x8f8472, core: 0xb0a591, brass: 0x94774c, steel: 0x4b535c, plate: 0x6d747a, shade: 0x23252a, bark: 0x5b4a36, ice: 0x7fa3b0, leaf: 0x6b8a48, snow: 0xb9b3a4,
};

/** 發光的材質槽：頂點色是亮度倍率（molten = 1、lamp = 0.55），再乘上實例的顏色。 */
const GLOW_LEVEL: Readonly<Partial<Record<RuinSlot, number>>> = { molten: 1, lamp: 0.55 };

export type PropShape = (m: RuinMesh) => void;

export interface PropGeometry {
  lit: THREE.BufferGeometry | null;
  glow: THREE.BufferGeometry | null;
}

/**
 * 捏好的網格 → 受光與發光兩份非索引幾何（position、normal、color）。
 * grime（m）：離底部這麼高以內漸漸變暗的積灰，朝下的面也暗一些；0 = 沒有。每個三角形的底色另外有一點點深淺，不會像一塊塑膠。
 */
export function propGeometry(shape: PropShape, colors: Readonly<Partial<Record<RuinSlot, number>>> = {}, grime = 0): PropGeometry {
  const m = new RuinMesh();
  m.bare = true;
  shape(m);
  const parts = m.bake();
  const c = new THREE.Color();
  const pack = (glow: boolean): THREE.BufferGeometry | null => {
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    for (const part of parts) {
      const level = GLOW_LEVEL[part.slot];
      if ((level !== undefined) !== glow) continue;
      if (level !== undefined) c.setRGB(level, level, level);
      else c.setHex(colors[part.slot] ?? PROP_COLORS[part.slot] ?? 0x888888);
      let n = 0;
      let tone = 1;
      for (const i of part.index) {
        if (!glow && grime > 0) {
          if (n++ % 6 === 0) tone = 0.92 + 0.13 * noise(part.position[i * 3]! + part.position[i * 3 + 2]! * 1.7, part.position[i * 3 + 1]!);
          const up = Math.min(1, Math.max(0, part.position[i * 3 + 1]! / grime));
          const k = tone * (0.6 + 0.4 * up * (2 - up)) * (part.normal[i * 3 + 1]! < -0.3 ? 0.7 : 1);
          pos.push(part.position[i * 3]!, part.position[i * 3 + 1]!, part.position[i * 3 + 2]!);
          nor.push(part.normal[i * 3]!, part.normal[i * 3 + 1]!, part.normal[i * 3 + 2]!);
          col.push(c.r * k, c.g * k, c.b * k);
          continue;
        }
        pos.push(part.position[i * 3]!, part.position[i * 3 + 1]!, part.position[i * 3 + 2]!);
        nor.push(part.normal[i * 3]!, part.normal[i * 3 + 1]!, part.normal[i * 3 + 2]!);
        // 發光面依朝向略有明暗：晶體看得出稜面，不會糊成一片亮色。
        const k = glow ? 0.72 + 0.28 * Math.max(0, part.normal[i * 3]! * 0.35 + part.normal[i * 3 + 1]! * 0.55 + part.normal[i * 3 + 2]! * 0.76) : 1;
        col.push(c.r * k, c.g * k, c.b * k);
      }
    }
    if (pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
  };
  return { lit: pack(false), glow: pack(true) };
}

const noise = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** 發光的一批共用的材質（頂點亮度 × 實例顏色，不經色調映射）。 */
export function propGlowMaterial(name: string): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true });
  m.name = name;
  return m;
}

interface Slot {
  shape: string;
  lit: number;
  glow: number;
  /** 目前的矩陣與顏色（相同就不寫，貼圖不用重傳）。 */
  matrix: THREE.Matrix4;
  color: THREE.Color;
  /** 世界座標的外接球；半徑 0 = 收起來。 */
  sphere: THREE.Sphere;
  /** 這兩批目前各自要不要畫。 */
  litOn: boolean;
  glowOn: boolean;
  /** scatter 的整群範圍。 */
  herd?: THREE.Sphere;
}

/** 視野外這麼近的仍然要畫（m）：會投影的一批算上影子伸進畫面的距離；其他只留一點餘裕，轉頭時不用一直改清單。 */
const SHADOW_REACH = 6;
const VIEW_REACH = 1.5;
/** 半徑 ÷ 距離小於這個就不畫（1080p 約 4 個像素）：每個實例在驅動程式裡都是一次獨立的繪製，遠處的鎖與長明燈省下來。 */
export const PROP_MIN_ANGLE = 0.005;

/** 自己決定看不看得到的東西（用 watchProps 登記，釋放時取消）。 */
export interface Cullable {
  /** 剛有變動，這個畫面就要算（不等輪到）。 */
  readonly fresh?: boolean;
  cull(frustum: THREE.Frustum, x: number, y: number, z: number): void;
}

const live = new Set<Cullable>();
let tick = 0;
const _frustum = new THREE.Frustum();
const _view = new THREE.Matrix4();
const _sphere = new THREE.Sphere();

/** 登記；回傳取消的函式。 */
export function watchProps(c: Cullable): () => void {
  live.add(c);
  return () => void live.delete(c);
}

/** 每畫面繪製之前：整組都在視野外的不畫。 */
export function cullProps(camera: THREE.Camera): void {
  camera.updateMatrixWorld();
  _frustum.setFromProjectionMatrix(_view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const e = camera.matrixWorld.elements;
  // 兩個畫面輪一次（視野外留的餘裕夠大，看不出來）；剛放進新東西的立刻算。
  let i = tick++ & 1;
  for (const b of live) if ((i++ & 1) === 0 || b.fresh) b.cull(_frustum, e[12]!, e[13]!, e[14]!);
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const BLACK = new THREE.Color(0, 0, 0);

/** 兩份幾何合起來的外接球。 */
function boundsOf(g: Readonly<PropGeometry>): THREE.Sphere {
  const box = new THREE.Box3();
  for (const x of [g.lit, g.glow]) {
    if (!x) continue;
    x.computeBoundingBox();
    box.union(x.boundingBox!);
  }
  return box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 0) : box.getBoundingSphere(new THREE.Sphere());
}

export class PropBatch<K extends string = string> {
  readonly root = new THREE.Group();
  readonly lit: THREE.BatchedMesh;
  readonly glow: THREE.BatchedMesh;
  /** 每個形狀的三角形數。 */
  readonly triangles = {} as Record<K, number>;
  private readonly ids = {} as Record<K, { lit: number; glow: number }>;
  private readonly slots: (Slot | null)[] = [];
  private readonly glowMaterial: THREE.MeshBasicMaterial;
  private readonly bounds = {} as Record<K, THREE.Sphere>;
  private live = 0;
  private warming = false;
  /** 剔除時：單獨擺放的（不算 scatter 的整群）有沒有任何一個要畫。 */
  active = true;
  fresh = false;
  private litSeen = true;
  private glowSeen = true;

  /** 可以成群合併的形狀（scatter）：原本的幾何與保留的份數。 */
  private readonly herds: Partial<Record<K, { source: PropGeometry; most: number; ids: { lit: number; glow: number } }>> = {};

  /** herds：哪些形狀會在整張圖裡擺很多個不動的（最多幾個）；scatter 把它們併成一個實例。 */
  constructor(name: string, litMaterial: THREE.Material, shapes: Readonly<Record<K, PropGeometry>>, private readonly capacity: number, herds?: Readonly<Partial<Record<K, number>>>) {
    const keys = Object.keys(shapes) as K[];
    const count = (g: THREE.BufferGeometry | null): number => g?.getAttribute('position').count ?? 0;
    const total = (k: 'lit' | 'glow'): number => Math.max(3, keys.reduce((n, s) => n + count(shapes[s][k]) * (1 + (herds?.[s] ?? 0)), 0));
    this.root.name = name;
    this.glowMaterial = propGlowMaterial(`${name}:glow`);
    this.lit = new THREE.BatchedMesh(capacity, total('lit'), 0, litMaterial);
    this.glow = new THREE.BatchedMesh(capacity, total('glow'), 0, this.glowMaterial);
    this.lit.name = `${name}:lit`;
    this.glow.name = `${name}:glow`;
    this.lit.castShadow = true;
    this.lit.receiveShadow = true;
    for (const b of [this.lit, this.glow]) {
      b.frustumCulled = false;
      // 剔除由 cull() 做，只在可見性改變時重算繪製清單；three 自己做的話每畫面每一趟（含陰影）都要重傳一張貼圖。
      b.perObjectFrustumCulled = false;
      b.sortObjects = false;
      b.visible = false;
    }
    for (const k of keys) {
      const g = shapes[k];
      this.bounds[k] = boundsOf(g);
      this.ids[k] = { lit: g.lit ? this.lit.addGeometry(g.lit) : -1, glow: g.glow ? this.glow.addGeometry(g.glow) : -1 };
      this.triangles[k] = (count(g.lit) + count(g.glow)) / 3;
      const most = herds?.[k];
      if (most) {
        const reserve = (b: THREE.BatchedMesh, x: THREE.BufferGeometry | null): number => (x ? b.addGeometry(x, count(x) * most) : -1);
        this.herds[k] = { source: g, most, ids: { lit: reserve(this.lit, g.lit), glow: reserve(this.glow, g.glow) } };
      }
      g.lit?.dispose();
      g.glow?.dispose();
    }
    // 著色器變體（實例顏色）在預熱時就要存在。
    const seed = keys.find((k) => this.ids[k].glow >= 0);
    if (seed) {
      const i = this.glow.addInstance(this.ids[seed].glow);
      this.glow.setColorAt(i, BLACK);
      this.glow.deleteInstance(i);
    }
    this.root.add(this.lit, this.glow);
    live.add(this);
  }

  get count(): number {
    return this.live;
  }

  add(shape: K): number {
    return this.insert(shape, this.ids[shape]);
  }

  /**
   * 不動的一群：每個位置一份，頂點直接寫進同一塊幾何，只算一個實例（一次繪製）。發光的部分共用一個顏色。
   * 每個形狀同時只有一群（再呼叫就換掉內容）；超過保留份數的不放，回傳放了幾個。
   */
  scatter(shape: K, at: readonly Readonly<THREE.Matrix4>[]): { id: number; placed: number } {
    const herd = this.herds[shape];
    const placed = Math.min(at.length, herd?.most ?? 0);
    if (!herd || placed === 0) return { id: -1, placed: 0 };
    const box = new THREE.Box3();
    for (const k of ['lit', 'glow'] as const) {
      const src = herd.source[k];
      if (!src) continue;
      const parts = at.slice(0, placed).map((m) => src.clone().applyMatrix4(m as THREE.Matrix4));
      const merged = mergeGeometries(parts)!;
      this[k].setGeometryAt(herd.ids[k], merged);
      merged.computeBoundingBox();
      box.union(merged.boundingBox!);
      for (const p of parts) p.dispose();
      merged.dispose();
    }
    const id = this.insert(shape, herd.ids);
    const s = this.slots[id];
    if (!s) return { id: -1, placed: 0 };
    s.herd = box.getBoundingSphere(new THREE.Sphere());
    this.transform(id, _view.identity());
    return { id, placed };
  }

  private insert(shape: K, id: { lit: number; glow: number }): number {
    // 滿了就不畫（-1 傳回其他方法都是空操作），不丟例外。
    if (this.live >= this.capacity) return -1;
    const s: Slot = { shape, lit: id.lit >= 0 ? this.lit.addInstance(id.lit) : -1, glow: id.glow >= 0 ? this.glow.addInstance(id.glow) : -1, matrix: new THREE.Matrix4(), color: new THREE.Color(-1, -1, -1), sphere: new THREE.Sphere(undefined, 0), litOn: true, glowOn: true };
    let i = this.slots.indexOf(null);
    if (i < 0) i = this.slots.push(s) - 1;
    else this.slots[i] = s;
    this.live++;
    this.fresh = this.active = true;
    this.litSeen = this.glowSeen = true;
    this.setVisible();
    this.transform(i, HIDDEN);
    this.color(i, BLACK);
    return i;
  }

  remove(i: number): void {
    const s = this.slots[i];
    if (!s) return;
    if (s.lit >= 0) this.lit.deleteInstance(s.lit);
    if (s.glow >= 0) this.glow.deleteInstance(s.glow);
    this.slots[i] = null;
    this.live--;
    this.setVisible();
  }

  transform(i: number, m: THREE.Matrix4): void {
    const s = this.slots[i];
    if (!s || s.matrix.equals(m)) return;
    s.matrix.copy(m);
    s.sphere.copy(s.herd ?? this.bounds[s.shape as K]).applyMatrix4(m);
    if (s.lit >= 0) this.lit.setMatrixAt(s.lit, m);
    if (s.glow >= 0) this.glow.setMatrixAt(s.glow, m);
  }

  hide(i: number): void {
    this.transform(i, HIDDEN);
  }

  /** 發光的顏色（線性 HDR）。 */
  color(i: number, c: THREE.Color): void {
    const s = this.slots[i];
    if (!s || s.glow < 0 || s.color.equals(c)) return;
    s.color.copy(c);
    this.glow.setColorAt(s.glow, c);
  }

  clear(): void {
    for (let i = 0; i < this.slots.length; i++) this.remove(i);
    this.slots.length = 0;
  }

  /** 預熱：沒有實例也讓兩批都走到繪製。 */
  warm(on: boolean): void {
    this.warming = on;
    // 一定要真的送出繪製（不論擺在哪裡），驅動程式才會在這時候建立管線。
    if (on) for (const s of this.slots) if (s) this.show(s, true, true);
    this.setVisible();
  }

  private show(s: Slot, lit: boolean, glow: boolean): void {
    if (s.lit >= 0 && lit !== s.litOn) this.lit.setVisibleAt(s.lit, (s.litOn = lit));
    if (s.glow >= 0 && glow !== s.glowOn) this.glow.setVisibleAt(s.glow, (s.glowOn = glow));
  }

  /** 逐個決定要不要畫（太小或在視野外的不畫），再決定整批要不要畫。 */
  cull(frustum: THREE.Frustum, x: number, y: number, z: number): void {
    this.fresh = false;
    if (this.warming) return;
    if (this.live === 0) {
      this.active = false;
      return;
    }
    let lit = false;
    let glow = false;
    let active = false;
    const reach = this.lit.castShadow ? SHADOW_REACH : VIEW_REACH;
    for (const s of this.slots) {
      if (!s) continue;
      const c = s.sphere.center;
      const r = s.sphere.radius;
      const big = r > PROP_MIN_ANGLE * Math.hypot(c.x - x, c.y - y, c.z - z);
      if (s.lit >= 0) {
        _sphere.copy(s.sphere).radius = r + reach;
        const on = big && frustum.intersectsSphere(_sphere);
        this.show(s, on, s.glowOn);
        lit ||= on;
      }
      if (s.glow >= 0) {
        _sphere.copy(s.sphere).radius = r + VIEW_REACH;
        const on = big && frustum.intersectsSphere(_sphere);
        this.show(s, s.litOn, on);
        glow ||= on;
      }
      if (!s.herd && (s.litOn || s.glowOn) && r > 0 && big) active = true;
    }
    this.active = active;
    this.litSeen = lit;
    this.glowSeen = glow;
    this.setVisible();
  }

  private setVisible(): void {
    this.lit.visible = (this.live > 0 && this.litSeen) || this.warming;
    this.glow.visible = (this.live > 0 && this.glowSeen) || this.warming;
  }

  dispose(): void {
    live.delete(this);
    this.root.removeFromParent();
    this.lit.dispose();
    this.glow.dispose();
    this.glowMaterial.dispose();
  }
}

let stone: THREE.MeshStandardMaterial | null = null;
/** 石頭、舊金屬的小物件共用的材質（寶箱、任務物件）；整個遊戲只有一份，不釋放。 */
export function propMaterial(): THREE.MeshStandardMaterial {
  if (!stone) {
    stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.18 });
    stone.name = 'prop:lit';
  }
  return stone;
}

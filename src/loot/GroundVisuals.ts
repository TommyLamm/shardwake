// 地面掉落物的繪製（M2-03）：
// - 武器：M2-01 的低細節槍模（單一網格、頂點色、共用材質 factory.lowMaterial）全部放進一個 BatchedMesh，
//   以 multi-draw 一次畫完（陰影 pass 也是一次）。幾何依槍模描述鍵快取，每個幾何槽位預留固定的頂點數，
//   槽位沒有掉落物使用時可以直接用 setGeometryAt 覆寫（不會產生碎片）。幾何先移到包圍盒中心並放大 modelScale，
//   實例矩陣就是剛體的位置與旋轉。
// - 彈藥盒、晶幣、修復球：兩個 InstancedMesh（發光的菱形芯 + 深色環框），一共 2 個 draw call。
//   芯用 MeshBasicMaterial（toneMapped: false）× 實例色（線性 HDR，亮度依 M2-00 定標 ≥ Bloom 閾值 × 2）；環框是受光的深色材質。
// 全部在建構時加入場景（frustumCulled = false），由載入預熱與預熱後的第一個畫面編譯主 pass 與陰影 pass 的著色器，
// 第一次掉落時不會編譯新的著色器。
import * as THREE from 'three';
import type { Vec3Like, QuatLike } from '@/physics/Physics';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';
import { weaponModelKey, type WeaponModelFactory } from '@/weapons/WeaponModelFactory';
import type { WeaponModelDef } from '@/weapons/WeaponDef';

/** 每個幾何槽位預留的頂點數（低細節槍模預算 1,500 個三角形；實測最多約 870 個 = 2,610 個頂點）。 */
export const GEOMETRY_SLOT_VERTICES = 3072;

export interface GroundVisualsConfig {
  /** 地面武器的放大倍率（實際比例的槍放在地上偏小，放大一點比較好認）。 */
  modelScale: number;
  /** 拾取物（彈藥、晶幣、修復球）的上下浮動幅度（m）與速度（Hz）、自轉速度（rad/s）。 */
  bobHeight: number;
  bobRate: number;
  spinRate: number;
}

export const GROUND_VISUALS_CONFIG: GroundVisualsConfig = {
  modelScale: 1.35,
  bobHeight: 0.06,
  bobRate: 0.8,
  spinRate: 2.2,
};

/** 快取的地面槍模幾何。 */
export interface GroundGeometry {
  key: string;
  /** BatchedMesh 的幾何 id。 */
  id: number;
  refs: number;
  reserved: number;
  /** 半邊長（已乘 modelScale；碰撞體用）。 */
  halfExtents: THREE.Vector3;
  triangles: number;
}

export type PickupShape = 'ammo' | 'credits' | 'orb';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _e = new THREE.Euler();
const _box = new THREE.Box3();
const _ctr = new THREE.Vector3();
const _size = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** 拾取物的發光色（線性 HDR）。 */
export function pickupGlow(hex: string | number, out = new THREE.Color()): THREE.Color {
  out.set(hex);
  return out.multiplyScalar(calibratedGlow(out.getHex(), 0, GLOW_TARGET * 1.05));
}

export class GroundVisuals {
  readonly root = new THREE.Group();
  readonly batch: THREE.BatchedMesh;
  readonly pickupCore: THREE.InstancedMesh;
  readonly pickupFrame: THREE.InstancedMesh;
  readonly config: GroundVisualsConfig;
  readonly geometries = new Map<string, GroundGeometry>();
  private readonly slots: GroundGeometry[] = [];
  private readonly pickupFree: number[] = [];
  private pickupHigh = 0;
  private readonly coreMaterial: THREE.MeshBasicMaterial;
  private readonly frameMaterial: THREE.MeshStandardMaterial;

  constructor(
    private readonly factory: WeaponModelFactory,
    readonly maxWeapons: number,
    readonly maxGeometries: number,
    readonly maxPickups: number,
    config: GroundVisualsConfig = GROUND_VISUALS_CONFIG,
  ) {
    this.config = config;
    this.root.name = 'loot:ground';
    this.batch = new THREE.BatchedMesh(maxWeapons, maxGeometries * GEOMETRY_SLOT_VERTICES, 0, factory.lowMaterial);
    this.batch.name = 'loot:weapons';
    this.batch.castShadow = true;
    this.batch.receiveShadow = true;
    // 整體不做視錐剔除（陰影與預熱要走到它）；每個實例各自剔除。
    this.batch.frustumCulled = false;
    this.batch.perObjectFrustumCulled = true;
    this.batch.sortObjects = false;
    // 先放一個佔位幾何（屬性與實際槍模相同），讓預熱時的著色器變體與實際使用時一致；這個槽位之後會被覆寫使用。
    const placeholder = new THREE.BufferGeometry();
    placeholder.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    placeholder.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    placeholder.setAttribute('color', new THREE.BufferAttribute(new Float32Array(9).fill(0.5), 3));
    const id = this.batch.addGeometry(placeholder, GEOMETRY_SLOT_VERTICES);
    placeholder.dispose();
    this.slots.push({ key: '', id, refs: 0, reserved: GEOMETRY_SLOT_VERTICES, halfExtents: new THREE.Vector3(), triangles: 0 });

    this.coreMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.coreMaterial.name = 'loot:pickupCore';
    this.frameMaterial = new THREE.MeshStandardMaterial({ color: 0x1a222c, roughness: 0.55, metalness: 0.5 });
    this.frameMaterial.name = 'loot:pickupFrame';
    this.pickupCore = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), this.coreMaterial, maxPickups);
    this.pickupFrame = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.2, 6, 18), this.frameMaterial, maxPickups);
    this.pickupCore.name = 'loot:pickupCore';
    this.pickupFrame.name = 'loot:pickupFrame';
    for (const m of [this.pickupCore, this.pickupFrame]) {
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    // 先建立實例色（著色器變體 USE_INSTANCING_COLOR 在預熱時就要存在）。
    this.pickupCore.setColorAt(0, _c.setRGB(1, 1, 1));
    this.pickupCore.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.batch, this.pickupFrame, this.pickupCore);
  }

  // ── 武器 ───────────────────────────────────────────────

  /** 取得（必要時建立）槍模的地面幾何；槽位用完時回傳 null。 */
  acquireGeometry(model: Readonly<WeaponModelDef>): GroundGeometry | null {
    const key = weaponModelKey(model, { detail: 'low', arms: false });
    let g = this.geometries.get(key);
    if (g) {
      g.refs++;
      return g;
    }
    const built = this.factory.create(model, { detail: 'low', arms: false });
    const mesh = built.root.children[0] as THREE.Mesh | undefined;
    if (!mesh) {
      built.dispose();
      return null;
    }
    const geom = mesh.geometry.clone();
    built.dispose();
    return this.place(key, geom);
  }

  /**
   * 取得（必要時建立）自訂的地面幾何（M2-06 的模組）：build 回傳非索引、含 position／normal／color 的幾何
   * （與低細節槍模相同的屬性，共用 BatchedMesh 與材質）。
   */
  acquireCustomGeometry(key: string, build: () => THREE.BufferGeometry): GroundGeometry | null {
    const g = this.geometries.get(key);
    if (g) {
      g.refs++;
      return g;
    }
    return this.place(key, build());
  }

  /** 把幾何放進槽位（置中、放大 modelScale）；用完 geom 會被釋放。 */
  private place(key: string, geom: THREE.BufferGeometry): GroundGeometry | null {
    let g: GroundGeometry | undefined;
    geom.computeBoundingBox();
    _box.copy(geom.boundingBox!);
    _box.getCenter(_ctr);
    _box.getSize(_size);
    const s = this.config.modelScale;
    geom.translate(-_ctr.x, -_ctr.y, -_ctr.z);
    geom.scale(s, s, s);
    const count = geom.getAttribute('position').count;
    // 找一個沒有在用、空間夠的槽位覆寫；沒有就新增。
    let slot = this.slots.find((x) => x.refs <= 0 && x.reserved >= count) ?? null;
    try {
      if (slot) {
        if (slot.key) this.geometries.delete(slot.key);
        this.batch.setGeometryAt(slot.id, geom);
      } else if (this.slots.length < this.maxGeometries) {
        const reserved = Math.max(GEOMETRY_SLOT_VERTICES, count);
        const id = this.batch.addGeometry(geom, reserved);
        slot = { key: '', id, refs: 0, reserved, halfExtents: new THREE.Vector3(), triangles: 0 };
        this.slots.push(slot);
      }
    } catch (err) {
      console.warn('[shardwake] 地面槍模幾何放不下', err);
      slot = null;
    }
    geom.dispose();
    if (!slot) return null;
    slot.key = key;
    slot.refs = 1;
    slot.halfExtents.set(Math.max(0.02, (_size.x * s) / 2), Math.max(0.02, (_size.y * s) / 2), Math.max(0.02, (_size.z * s) / 2));
    slot.triangles = count / 3;
    this.geometries.set(key, slot);
    g = slot;
    return g;
  }

  releaseGeometry(g: GroundGeometry): void {
    g.refs = Math.max(0, g.refs - 1);
  }

  /** 新增武器實例；失敗回傳 -1。 */
  addWeapon(g: GroundGeometry): number {
    try {
      return this.batch.addInstance(g.id);
    } catch (err) {
      console.warn('[shardwake] 地面武器實例已滿', err);
      return -1;
    }
  }

  removeWeapon(instance: number): void {
    if (instance >= 0) this.batch.deleteInstance(instance);
  }

  setWeaponTransform(instance: number, p: Readonly<Vec3Like>, q: Readonly<QuatLike>): void {
    if (instance < 0) return;
    _p.set(p.x, p.y, p.z);
    _q.set(q.x, q.y, q.z, q.w);
    _s.set(1, 1, 1);
    this.batch.setMatrixAt(instance, _m.compose(_p, _q, _s));
  }

  /** 使用中的幾何槽位數（refs > 0）。 */
  get geometriesInUse(): number {
    let n = 0;
    for (const s of this.slots) if (s.refs > 0) n++;
    return n;
  }

  // ── 拾取物 ─────────────────────────────────────────────

  addPickup(): number {
    let i: number;
    if (this.pickupFree.length > 0) i = this.pickupFree.pop()!;
    else if (this.pickupHigh < this.maxPickups) i = this.pickupHigh++;
    else return -1;
    this.pickupCore.count = this.pickupHigh;
    this.pickupFrame.count = this.pickupHigh;
    return i;
  }

  removePickup(i: number): void {
    if (i < 0) return;
    this.pickupCore.setMatrixAt(i, ZERO);
    this.pickupFrame.setMatrixAt(i, ZERO);
    this.pickupCore.instanceMatrix.needsUpdate = true;
    this.pickupFrame.instanceMatrix.needsUpdate = true;
    this.pickupFree.push(i);
  }

  setPickupColor(i: number, hex: string | number): void {
    if (i < 0) return;
    this.pickupCore.setColorAt(i, pickupGlow(hex, _c));
    this.pickupCore.instanceColor!.needsUpdate = true;
  }

  /** 拾取物的姿態：shape 決定芯的比例；phase 讓每個拾取物的浮動不同步。 */
  setPickupTransform(i: number, p: Readonly<Vec3Like>, shape: PickupShape, time: number, phase: number): void {
    if (i < 0) return;
    const cfg = this.config;
    const bob = Math.sin((time * cfg.bobRate + phase) * Math.PI * 2) * cfg.bobHeight;
    const yaw = time * cfg.spinRate + phase * 6.283;
    _p.set(p.x, p.y + bob, p.z);
    _q.setFromEuler(_e.set(0, yaw, 0));
    if (shape === 'ammo') _s.set(0.11, 0.17, 0.11);
    else if (shape === 'credits') _s.set(0.085, 0.11, 0.085);
    else _s.set(0.15, 0.15, 0.15);
    this.pickupCore.setMatrixAt(i, _m.compose(_p, _q, _s));
    // 環框：繞芯傾斜轉動。
    _q.setFromEuler(_e.set(Math.PI / 2 + 0.35 * Math.sin(time * 1.3 + phase * 4), yaw * 0.6, 0));
    const r = shape === 'orb' ? 0.2 : shape === 'ammo' ? 0.17 : 0.13;
    _s.set(r, r, r);
    this.pickupFrame.setMatrixAt(i, _m.compose(_p, _q, _s));
  }

  /** 每畫面：標記拾取物的矩陣需要上傳（有拾取物時）。 */
  flushPickups(active: number): void {
    if (active <= 0 && this.pickupHigh === 0) return;
    this.pickupCore.instanceMatrix.needsUpdate = true;
    this.pickupFrame.instanceMatrix.needsUpdate = true;
    if (active === 0 && this.pickupFree.length === this.pickupHigh) {
      this.pickupFree.length = 0;
      this.pickupHigh = 0;
      this.pickupCore.count = 0;
      this.pickupFrame.count = 0;
    }
  }

  clear(): void {
    // 刪除所有實例（幾何保留在快取中，refs 歸零可被覆寫）。
    for (const s of this.slots) s.refs = 0;
    const info = (this.batch as unknown as { _instanceInfo: { active: boolean }[] })._instanceInfo;
    for (let i = 0; i < info.length; i++) if (info[i]!.active) this.batch.deleteInstance(i);
    this.pickupFree.length = 0;
    this.pickupHigh = 0;
    this.pickupCore.count = 0;
    this.pickupFrame.count = 0;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.batch.dispose();
    this.pickupCore.geometry.dispose();
    this.pickupFrame.geometry.dispose();
    this.coreMaterial.dispose();
    this.frameMaterial.dispose();
  }
}

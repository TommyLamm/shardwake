// 寶箱（M2-03 的訓練場測試寶箱；M4 的關卡寶箱沿用）：按互動鍵打開箱蓋、依「寶箱」來源掉落，resetTime 秒後關上可再開。
// 繪製：箱身、箱蓋、發光飾條各一個 InstancedMesh（不論幾個寶箱都是 3 個 draw call）；飾條未開時亮（稀有度中性的青色），
// 開過後變暗，重置倒數完再亮。碰撞：箱身一個靜態長方體（WORLD），關卡載入時建立、卸載時移除。
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { t } from '@/i18n';
import type { Interactable, InteractionSystem } from '@/interaction';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';
import type { DropSource } from '@/loot/LootTables';

/** 寶箱的擺放（關卡資料）。yaw：正面朝向（度；0 = 正面朝 +Z，-90 = 朝 -X）。 */
export interface ChestDef {
  id: string;
  pos: readonly [number, number, number];
  yaw: number;
  /** M4-04：任務地圖的寶箱——掉落來源（預設 chest）、擲幾次（預設 1）、等級加成（隱藏區的寶箱較好）、種類。 */
  source?: DropSource;
  rolls?: number;
  levelBonus?: number;
  tier?: 'chest' | 'cache' | 'secret';
  /** 只能開一次（任務地圖的寶箱；預設依 resetTime 重置）。 */
  once?: boolean;
}

export interface ChestConfig {
  /** 開啟後多久重置（s；0 = 不重置）。 */
  resetTime: number;
  /** 箱蓋打開的時間（s）與角度（度）。 */
  openTime: number;
  openAngle: number;
  /** 掉落點在正面前方多遠（m）。 */
  dropForward: number;
}

export const CHEST_CONFIG: ChestConfig = { resetTime: 20, openTime: 0.45, openAngle: 105, dropForward: 0.9 };

/** 箱身尺寸（m）：寬（左右）、高、深（前後）。 */
const SIZE = { w: 1.2, h: 0.62, d: 0.72, lid: 0.16 };

interface ChestState {
  def: ChestDef;
  opened: boolean;
  /** 開啟後經過的時間（s）。 */
  sinceOpen: number;
  collider: RAPIER.Collider | null;
  generation: number;
  interactable: Interactable;
  unregister: (() => void) | null;
}

export interface ChestsOptions {
  physics: Physics;
  parent: THREE.Object3D;
  interaction: InteractionSystem;
  bus?: EventBus<GameEvents>;
  /** 掉落（世界座標）。 */
  onOpen: (def: ChestDef, dropAt: Vec3Like) => void;
  config?: ChestConfig;
}

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();
const AXIS_Y = new THREE.Vector3(0, 1, 0);

export class Chests implements GameSystem {
  readonly name = 'chests';
  readonly order = SystemOrder.world + 6;
  readonly config: ChestConfig;
  readonly root = new THREE.Group();
  readonly body: THREE.InstancedMesh;
  readonly lid: THREE.InstancedMesh;
  readonly trim: THREE.InstancedMesh;
  readonly chests: ChestState[] = [];
  private readonly glowOn = new THREE.Color();
  private readonly glowOff = new THREE.Color();
  private dirty = true;
  static readonly MAX = 16;

  constructor(private readonly options: ChestsOptions) {
    this.config = options.config ?? CHEST_CONFIG;
    this.root.name = 'loot:chests';
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x55636f, roughness: 0.5, metalness: 0.35 });
    bodyMat.name = 'loot:chestBody';
    const lidMat = new THREE.MeshStandardMaterial({ color: 0x6b7a88, roughness: 0.45, metalness: 0.4 });
    lidMat.name = 'loot:chestLid';
    const trimMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    trimMat.name = 'loot:chestTrim';
    // 箱身：原點在底面中心。箱蓋：原點在後緣的鉸鏈（局部 -Z 為正面方向的相反……見 lidMatrix）。
    const bodyGeom = new THREE.BoxGeometry(SIZE.w, SIZE.h, SIZE.d).translate(0, SIZE.h / 2, 0);
    const lidGeom = new THREE.BoxGeometry(SIZE.w + 0.04, SIZE.lid, SIZE.d + 0.04).translate(0, SIZE.lid / 2, (SIZE.d + 0.04) / 2);
    // 飾條：正面的一條水平光帶 + 兩側直條。
    const front = new THREE.BoxGeometry(SIZE.w * 0.8, 0.07, 0.02).translate(0, SIZE.h * 0.62, SIZE.d / 2 + 0.01);
    const sideL = new THREE.BoxGeometry(0.05, SIZE.h * 0.7, 0.02).translate(-SIZE.w * 0.44, SIZE.h * 0.4, SIZE.d / 2 + 0.01);
    const sideR = sideL.clone().translate(SIZE.w * 0.88, 0, 0);
    const trimGeom = mergeBoxes([front, sideL, sideR]);
    front.dispose();
    sideL.dispose();
    sideR.dispose();
    this.body = new THREE.InstancedMesh(bodyGeom, bodyMat, Chests.MAX);
    this.lid = new THREE.InstancedMesh(lidGeom, lidMat, Chests.MAX);
    this.trim = new THREE.InstancedMesh(trimGeom, trimMat, Chests.MAX);
    this.body.name = 'loot:chestBody';
    this.lid.name = 'loot:chestLid';
    this.trim.name = 'loot:chestTrim';
    for (const m of [this.body, this.lid, this.trim]) {
      m.count = 0;
      m.frustumCulled = false;
    }
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.lid.castShadow = true;
    // three 的陰影共用一個深度材質，「實例化、無貼圖」這個變體編譯的時機取決於繪製順序；寶箱用自己的，載入預熱時就固定編好。
    this.body.customDepthMaterial = this.lid.customDepthMaterial = new THREE.MeshDepthMaterial();
    this.trim.setColorAt(0, _c.setRGB(1, 1, 1));
    this.glowOn.set('#39e6ff');
    this.glowOn.multiplyScalar(calibratedGlow(this.glowOn.getHex(), 0, GLOW_TARGET * 1.05));
    this.glowOff.set('#39e6ff').multiplyScalar(0.12);
    this.root.add(this.body, this.lid, this.trim);
    options.parent.add(this.root);
  }

  /** 換一組寶箱（關卡載入；空陣列 = 移除全部）。 */
  setChests(defs: readonly ChestDef[]): void {
    this.clear();
    for (const def of defs.slice(0, Chests.MAX)) {
      const st: ChestState = {
        def,
        opened: false,
        sinceOpen: 0,
        collider: null,
        generation: -1,
        interactable: null as unknown as Interactable,
        unregister: null,
      };
      const fwd = this.forward(def);
      st.interactable = {
        kind: 'chest',
        radius: 0.55,
        holdTime: null,
        useRange: 2.8,
        getPosition: (out) => {
          out.x = def.pos[0] + fwd.x * 0.1;
          out.y = def.pos[1] + SIZE.h * 0.6;
          out.z = def.pos[2] + fwd.z * 0.1;
          return out;
        },
        enabled: () => !st.opened,
        prompt: () => ({ press: t('loot.open') }),
        onPress: () => this.open(st),
      };
      st.unregister = this.options.interaction.register(st.interactable);
      this.chests.push(st);
      this.buildCollider(st);
    }
    this.body.count = this.chests.length;
    this.lid.count = this.chests.length;
    this.trim.count = this.chests.length;
    this.dirty = true;
  }

  /** 載入時在出生點前方畫一個寶箱，讓陰影深度的著色器先編譯（否則第一次進入有寶箱的地圖時才編譯）。 */
  warmup(at: Readonly<{ x: number; y: number; z: number }>): void {
    _m.makeTranslation(at.x, at.y, at.z);
    for (const m of [this.body, this.lid, this.trim]) {
      m.setMatrixAt(0, _m);
      m.instanceMatrix.needsUpdate = true;
      m.count = Math.max(1, m.count);
    }
  }

  endWarmup(): void {
    for (const m of [this.body, this.lid, this.trim]) m.count = this.chests.length;
    this.dirty = true;
  }

  private forward(def: ChestDef): { x: number; z: number } {
    const yaw = (def.yaw * Math.PI) / 180;
    return { x: Math.sin(yaw), z: Math.cos(yaw) };
  }

  private buildCollider(st: ChestState): void {
    const physics = this.options.physics;
    const def = st.def;
    const yaw = (def.yaw * Math.PI) / 180;
    _q.setFromAxisAngle(AXIS_Y, yaw);
    const desc = RAPIER.ColliderDesc.cuboid(SIZE.w / 2, SIZE.h / 2, SIZE.d / 2)
      .setTranslation(def.pos[0], def.pos[1] + SIZE.h / 2, def.pos[2])
      .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
    st.collider = physics.createStaticCollider(desc, { surface: 'metal', wallRunnable: false, grappleable: false, owner: st });
    st.generation = physics.generation;
  }

  /** 打開寶箱（互動系統呼叫；測試也可直接呼叫）。 */
  open(st: ChestState): void {
    if (st.opened) return;
    st.opened = true;
    st.sinceOpen = 0;
    this.dirty = true;
    const fwd = this.forward(st.def);
    const f = this.config.dropForward;
    const at = { x: st.def.pos[0] + fwd.x * f, y: st.def.pos[1] + SIZE.h + 0.3, z: st.def.pos[2] + fwd.z * f };
    this.options.bus?.emit('chest:open', { id: st.def.id, position: { x: st.def.pos[0], y: st.def.pos[1] + SIZE.h, z: st.def.pos[2] } });
    this.options.onOpen(st.def, at);
  }

  /** 依 id 打開（面板、測試）。 */
  openById(id: string): boolean {
    const st = this.chests.find((c) => c.def.id === id);
    if (!st || st.opened) return false;
    this.open(st);
    return true;
  }

  fixedUpdate(dt: number): void {
    const reset = this.config.resetTime;
    for (const st of this.chests) {
      if (!st.opened) continue;
      const before = st.sinceOpen;
      st.sinceOpen += dt;
      if (before < this.config.openTime + 0.05) this.dirty = true;
      if (reset > 0 && !st.def.once && st.sinceOpen >= reset) {
        st.opened = false;
        st.sinceOpen = 0;
        this.dirty = true;
      }
    }
  }

  render(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const cfg = this.config;
    for (let i = 0; i < this.chests.length; i++) {
      const st = this.chests[i]!;
      const def = st.def;
      const yaw = (def.yaw * Math.PI) / 180;
      _q.setFromAxisAngle(AXIS_Y, yaw);
      _p.set(def.pos[0], def.pos[1], def.pos[2]);
      _m.compose(_p, _q, _s);
      this.body.setMatrixAt(i, _m);
      this.trim.setMatrixAt(i, _m);
      // 箱蓋：鉸鏈在後緣（局部 z = -d/2）上方；打開時繞局部 x 軸往後轉。
      const k = st.opened ? Math.min(1, st.sinceOpen / Math.max(0.01, cfg.openTime)) : 0;
      const ease = 1 - (1 - k) * (1 - k);
      const ang = (-cfg.openAngle * Math.PI * ease) / 180;
      _m2.makeTranslation(0, SIZE.h, -SIZE.d / 2 - 0.02);
      _m2.multiply(new THREE.Matrix4().makeRotationX(ang));
      this.lid.setMatrixAt(i, _m.clone().multiply(_m2));
      this.trim.setColorAt(i, st.opened ? this.glowOff : this.glowOn);
    }
    this.body.instanceMatrix.needsUpdate = true;
    this.lid.instanceMatrix.needsUpdate = true;
    this.trim.instanceMatrix.needsUpdate = true;
    if (this.trim.instanceColor) this.trim.instanceColor.needsUpdate = true;
    this.body.computeBoundingSphere();
  }

  clear(): void {
    const physics = this.options.physics;
    for (const st of this.chests) {
      st.unregister?.();
      if (st.collider) physics.removeCollider(st.collider, st.generation);
    }
    this.chests.length = 0;
    this.body.count = 0;
    this.lid.count = 0;
    this.trim.count = 0;
  }

  dispose(): void {
    this.body.customDepthMaterial?.dispose();
    this.clear();
    this.root.removeFromParent();
    for (const m of [this.body, this.lid, this.trim]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}

/** 合併幾個 BoxGeometry（都是有索引、同樣屬性）。 */
function mergeBoxes(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (const g of list) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    const index = g.getIndex();
    if (index) for (let i = 0; i < index.count; i++) idx.push(index.getX(i) + base);
    base += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

// 敵人外觀（M3-01）：程序生成。每種敵人（EnemyDef.visual.parts）依「動畫群組 × 材質」合併成幾個 InstancedMesh，
// 同種敵人共用（每個群組一個 draw call，與數量無關）。受光部位共用一個 MeshStandardMaterial（instanceColor 上色、命中閃光、狀態染色），
// 發光部位用 MaterialLibrary 的發光材質（眼睛、弱點橘色）。敵方投射物用 PlasmaBolts、預警用 TelegraphVisuals（各一個 draw call）。
//
// 程序動畫：腿（legL／legR）依移動距離擺動、上半身（bob）起伏、旋轉環（spin）；飛行敵人浮動並依速度前傾。
// 超過 AI_CONFIG.animLodDistance 的敵人只畫靜態姿勢（簡化遠處動畫）。死亡時閃白、縮小、下沉後消失。
// 著色器預熱：warmupPose() 在載入時每個網格放一個實例（main 在 runWarmup 前呼叫，之後 endWarmup()），
// 第一次生成敵人時不會再編譯著色器（含陰影深度）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { EnemyDef, PartAnim, PartMaterial, VisualPart } from '@/ai/EnemyDef';
import type { Enemy } from '@/ai/Enemy';
import { FlyingLocomotion } from '@/ai/locomotion';
import { PlasmaBolts } from '@/fx/PlasmaBolts';
import { TelegraphVisuals } from '@/ai/Telegraphs';
import type { Vec3Like } from '@/physics/Physics';

export interface GlowProvider {
  glowMaterial(color: number, intensity: number): THREE.MeshBasicMaterial;
}

export interface EnemyVisualStyle {
  roughness: number;
  metalness: number;
  glowIntensity: number;
  weakIntensity: number;
  flashColor: number;
  frozenTint: number;
  tintStrength: number;
  /** 走路步幅（m／週期，乘上身高 / 1.85）與腿擺角度（度）。 */
  strideLength: number;
  legSwingDeg: number;
  bobHeight: number;
  spinSpeed: number;
  /** 飛行前傾（度，滿速時）。 */
  flyLeanDeg: number;
}

export const ENEMY_VISUAL_STYLE: EnemyVisualStyle = {
  roughness: 0.5,
  metalness: 0.55,
  glowIntensity: 2.4,
  weakIntensity: 2.6,
  flashColor: 0xfff0a0,
  frozenTint: 0x9fd8ff,
  tintStrength: 0.55,
  strideLength: 1.7,
  legSwingDeg: 28,
  bobHeight: 0.05,
  spinSpeed: 4,
  flyLeanDeg: 14,
};

interface PartGroup {
  readonly anim: PartAnim;
  readonly material: PartMaterial;
  readonly mesh: THREE.InstancedMesh;
  readonly pivot: THREE.Vector3;
  readonly baseColor: THREE.Color;
}

interface KindMeshes {
  readonly def: EnemyDef;
  readonly groups: PartGroup[];
  count: number;
}

const _m = new THREE.Matrix4();
const _a = new THREE.Matrix4();
const _b = new THREE.Matrix4();
const _c = new THREE.Color();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

export class EnemyVisuals {
  readonly root = new THREE.Group();
  readonly bolts: PlasmaBolts;
  readonly telegraphs: TelegraphVisuals;
  readonly lit: THREE.MeshStandardMaterial;
  private readonly kinds = new Map<string, KindMeshes>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private warmup = false;

  constructor(
    private readonly glow: GlowProvider,
    readonly style: EnemyVisualStyle = ENEMY_VISUAL_STYLE,
    readonly capacityPerKind = 48,
    boltCapacity = 128,
  ) {
    this.root.name = 'enemies';
    this.lit = new THREE.MeshStandardMaterial({ name: 'enemy:lit', color: 0xffffff, roughness: style.roughness, metalness: style.metalness });
    this.bolts = new PlasmaBolts(boltCapacity);
    this.bolts.mesh.name = 'enemy:bolts';
    this.root.add(this.bolts.mesh);
    this.telegraphs = new TelegraphVisuals();
    this.root.add(this.telegraphs.mesh);
  }

  /** 已登記的種類。 */
  has(defId: string): boolean {
    return this.kinds.has(defId);
  }

  /** 登記一種敵人（建立合併幾何與 InstancedMesh）。 */
  register(def: EnemyDef): void {
    if (this.kinds.has(def.id)) return;
    const buckets = new Map<string, { anim: PartAnim; material: PartMaterial; parts: VisualPart[] }>();
    for (const p of def.visual.parts) {
      const anim = p.anim ?? 'none';
      const key = `${anim}|${p.material}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { anim, material: p.material, parts: [] }));
      b.parts.push(p);
    }
    const groups: PartGroup[] = [];
    for (const b of buckets.values()) {
      const pivot = pivotOf(b.anim, def.visual.parts.filter((p) => (p.anim ?? 'none') === b.anim));
      const geos = b.parts.map((p) => partGeometry(p, pivot));
      const geo = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!geo) continue;
      this.geometries.push(geo);
      const lit = b.material === 'body' || b.material === 'trim';
      const material = lit
        ? this.lit
        : b.material === 'weak'
          ? this.glow.glowMaterial(def.visual.weakColor, this.style.weakIntensity)
          : this.glow.glowMaterial(def.visual.glowColor, this.style.glowIntensity);
      const mesh = new THREE.InstancedMesh(geo, material, this.capacityPerKind);
      mesh.name = `enemy:${def.id}:${b.anim}:${b.material}`;
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = lit;
      mesh.receiveShadow = lit;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const baseColor = new THREE.Color(b.material === 'trim' ? def.visual.trimColor : def.visual.bodyColor);
      if (lit) {
        // 先建立 instanceColor（編譯時就帶 USE_INSTANCING_COLOR，之後不會換著色器）。
        for (let i = 0; i < this.capacityPerKind; i++) mesh.setColorAt(i, baseColor);
        mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      }
      this.root.add(mesh);
      groups.push({ anim: b.anim, material: b.material, mesh, pivot, baseColor });
    }
    this.kinds.set(def.id, { def, groups, count: 0 });
  }

  /** 預熱：每個網格放一個實例在 at 附近（載入時；之後 endWarmup）。 */
  warmupPose(at: Readonly<Vec3Like>): void {
    this.warmup = true;
    let k = 0;
    for (const kind of this.kinds.values()) {
      const x = at.x + (k++ - 1) * 2.5;
      for (const g of kind.groups) {
        _m.makeTranslation(x + g.pivot.x, at.y + g.pivot.y + (kind.def.locomotion === 'flying' ? 2 : 0), at.z + g.pivot.z);
        g.mesh.setMatrixAt(0, _m);
        g.mesh.count = 1;
        g.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  endWarmup(): void {
    this.warmup = false;
    for (const kind of this.kinds.values()) for (const g of kind.groups) g.mesh.count = 0;
  }

  /** 畫面更新：依敵人的插值位置與動畫寫入實例。 */
  render(enemies: readonly Enemy[], alpha: number, time: number, camera: Readonly<Vec3Like>, animLodDistance: number, corpseTime: number): void {
    if (this.warmup) return;
    for (const kind of this.kinds.values()) kind.count = 0;
    const st = this.style;
    for (const e of enemies) {
      if (e.life === 'dead') continue;
      const kind = this.kinds.get(e.def.id);
      if (!kind || kind.count >= this.capacityPerKind) continue;
      const i = kind.count++;
      const lp = e.loco.previous;
      const p = e.loco.position;
      const x = lp.x + (p.x - lp.x) * alpha;
      let y = lp.y + (p.y - lp.y) * alpha;
      const z = lp.z + (p.z - lp.z) * alpha;
      const yaw = lerpAngle(e.prevYaw, e.yaw, alpha);
      const far = Math.hypot(camera.x - x, camera.z - z) > animLodDistance;
      const flying = e.loco instanceof FlyingLocomotion;
      // 死亡：縮小、下沉。
      let scale = 1;
      if (e.life === 'dying') {
        const t = Math.min(1, e.deadTime / Math.max(1e-3, corpseTime));
        scale = Math.max(0.01, 1 - t * t);
        y -= t * (flying ? 1.2 : 0.4);
      }
      const speed = e.loco.horizontalSpeed;
      const moving = Math.min(1, speed / Math.max(0.5, e.def.movement.speed));
      const strideLen = st.strideLength * (e.def.movement.height / 1.85);
      const phase = (e.stride / Math.max(0.1, strideLen)) * Math.PI * 2 + e.animPhase;
      let bob = 0;
      let pitch = 0;
      if (!far) {
        if (flying) {
          bob = Math.sin(time * Math.PI * 2 * 0.7 + e.animPhase) * 0.18;
          pitch = -moving * st.flyLeanDeg * (Math.PI / 180);
        } else bob = Math.abs(Math.sin(phase)) * st.bobHeight * moving;
      }
      // 本體矩陣：T(pos) · Ry(yaw) · Rx(pitch) · S(scale)
      _q.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ'));
      _a.compose(_v.set(x, y, z), _q, _s.set(scale, scale, scale));
      // 顏色：閃光、凍結染色。
      const flash = e.life === 'dying' ? Math.max(e.flash, 1 - Math.min(1, e.deadTime / 0.15)) : e.flash;
      const frozen = e.frozen;
      for (const g of kind.groups) {
        let rx = 0;
        let ry = 0;
        let dy = 0;
        if (!far && e.life === 'alive') {
          switch (g.anim) {
            case 'legL':
              rx = Math.sin(phase) * st.legSwingDeg * (Math.PI / 180) * moving;
              break;
            case 'legR':
              rx = -Math.sin(phase) * st.legSwingDeg * (Math.PI / 180) * moving;
              break;
            case 'bob':
            case 'head':
              dy = bob;
              break;
            case 'spin':
              ry = time * st.spinSpeed;
              dy = bob;
              break;
          }
        } else if (g.anim === 'bob' || g.anim === 'head' || g.anim === 'spin') dy = bob;
        // 群組矩陣：本體 · T(pivot + dy) · R(rx, ry)
        _q.setFromEuler(_e.set(rx, ry, 0, 'YXZ'));
        _b.compose(_v.set(g.pivot.x, g.pivot.y + dy, g.pivot.z), _q, _s.set(1, 1, 1));
        _m.multiplyMatrices(_a, _b);
        g.mesh.setMatrixAt(i, _m);
        if (g.mesh.instanceColor) {
          _c.copy(g.baseColor);
          if (frozen) _c.lerp(_tint.setHex(st.frozenTint), st.tintStrength);
          if (flash > 0) _c.lerp(_tint.setHex(st.flashColor), Math.min(1, flash));
          g.mesh.setColorAt(i, _c);
        }
      }
    }
    for (const kind of this.kinds.values()) {
      for (const g of kind.groups) {
        g.mesh.count = kind.count;
        if (kind.count > 0) {
          g.mesh.instanceMatrix.clearUpdateRanges();
          g.mesh.instanceMatrix.addUpdateRange(0, kind.count * 16);
          g.mesh.instanceMatrix.needsUpdate = true;
          if (g.mesh.instanceColor) {
            g.mesh.instanceColor.clearUpdateRanges();
            g.mesh.instanceColor.addUpdateRange(0, kind.count * 3);
            g.mesh.instanceColor.needsUpdate = true;
          }
        }
      }
    }
  }

  /** 目前畫出的實例數（監看）。 */
  get drawn(): number {
    let n = 0;
    for (const k of this.kinds.values()) n += k.count;
    return n;
  }

  /** 網格數（draw call 上限估計）。 */
  get meshCount(): number {
    let n = 0;
    for (const k of this.kinds.values()) n += k.groups.length;
    return n;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.lit.dispose();
    this.bolts.dispose();
    this.telegraphs.dispose();
    this.root.removeFromParent();
  }
}

const _tint = new THREE.Color();

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** 動畫群組的樞紐點：腿在臀部（第一個部件的頂端）、頭與旋轉環在部件中心、其他在原點。 */
function pivotOf(anim: PartAnim, parts: readonly VisualPart[]): THREE.Vector3 {
  const p = parts[0];
  if (!p) return new THREE.Vector3();
  switch (anim) {
    case 'legL':
    case 'legR':
      return new THREE.Vector3(p.offset[0], p.offset[1] + p.size[1] / 2, p.offset[2]);
    case 'head':
    case 'spin':
      return new THREE.Vector3(p.offset[0], p.offset[1], p.offset[2]);
    default:
      return new THREE.Vector3();
  }
}

function partGeometry(p: VisualPart, pivot: THREE.Vector3): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  const [sx, sy, sz] = p.size;
  switch (p.shape) {
    case 'sphere':
      g = new THREE.SphereGeometry(0.5, 14, 10);
      g.scale(sx, sy, sz);
      break;
    case 'cylinder':
      g = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
      g.scale(sx, sy, sz);
      break;
    case 'cone':
      g = new THREE.ConeGeometry(0.5, 1, 12);
      g.scale(sx, sy, sz);
      break;
    default:
      g = new THREE.BoxGeometry(sx, sy, sz);
  }
  if (p.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...p.rot.map((d) => (d * Math.PI) / 180) as [number, number, number])));
  g.translate(p.offset[0] - pivot.x, p.offset[1] - pivot.y, p.offset[2] - pivot.z);
  return g;
}

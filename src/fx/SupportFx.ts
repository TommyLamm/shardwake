// 手雷與超載的畫面（M5-02）：拋物線預覽與落點、手雷本體、奇點、軌道打擊的光柱。
//
// - 全部是固定容量的 InstancedMesh／共用網格（沒有東西時隱藏），每畫面只改矩陣，不配置記憶體；材質是 MeshBasicMaterial（加入預熱）。
// - 範圍不只靠顏色區分：落點是「圓環 + 十字」，直接命中敵人時換成菱形框；奇點是往內收縮的環；
//   軌道打擊另有敵人預警系統的地面圓圈（進度填滿）與垂直光柱。
// - 低畫質：預覽點減半、奇點少一圈環。爆炸的火花、光源與鏡頭震動沿用 weapon:explosion（WeaponFx、CameraRig 的強度設定）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import type { Grenade, GrenadeSystem } from '@/grenades/GrenadeSystem';
import { PREVIEW_POINTS } from '@/grenades/flight';
import type { OverdriveSystem } from '@/overdrive/OverdriveSystem';

export interface SupportFxOptions {
  scene: THREE.Scene;
  grenades: GrenadeSystem;
  overdrive: OverdriveSystem;
  getQuality: () => string;
}

/** 軌道打擊落下瞬間光柱的亮度倍率（減少閃光時改成 1，見 ui/a11y/AccessibilityVisuals.ts）。 */
export const SUPPORT_FX_STYLE = { beamFlash: 2.2 };

const BODIES = 16;
const FIELDS = 4;
const RINGS_PER_FIELD = 3;
const BEAMS = 26;
/** 光柱高度與每發的顯示時間。 */
const BEAM_HEIGHT = 60;
const BEAM_LIFE = 0.3;
const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();

function flat(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.rotateX(-Math.PI / 2);
}

/** 單位落點圈：圓環 + 中央十字（半徑 1，躺在 XZ 平面）。 */
function landingGeometry(): THREE.BufferGeometry {
  const parts = [flat(new THREE.RingGeometry(0.955, 1, 56)), flat(new THREE.PlaneGeometry(0.16, 0.018)), flat(new THREE.PlaneGeometry(0.018, 0.16))];
  for (let i = 0; i < 4; i++) parts.push(flat(new THREE.PlaneGeometry(0.012, 0.1)).translate(0, 0, 0.9).rotateY((i * Math.PI) / 2));
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return g;
}

export class SupportFx implements GameSystem {
  readonly name = 'supportFx';
  readonly order = SystemOrder.fx + 5;
  readonly root = new THREE.Group();
  private readonly dots: THREE.InstancedMesh;
  private readonly landing: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly lock: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly bodies: THREE.InstancedMesh;
  private readonly cores: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  private readonly beams: THREE.InstancedMesh;
  private readonly materials: THREE.Material[] = [];
  private time = 0;
  private alpha = 0;
  private bodyCount = 0;
  private fieldCount = 0;
  private ringCount = 0;

  constructor(private readonly options: SupportFxOptions) {
    this.root.name = 'supportFx';
    const line = this.material({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
    this.dots = this.instanced(new THREE.OctahedronGeometry(0.05), line, PREVIEW_POINTS);
    const ringMat = this.material({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    this.landing = new THREE.Mesh(landingGeometry(), ringMat);
    this.lock = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 4), this.material({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
    this.bodies = this.instanced(new THREE.IcosahedronGeometry(0.1, 1), this.material({ color: 0xffffff }), BODIES);
    this.cores = this.instanced(new THREE.SphereGeometry(0.55, 20, 14), this.material({ color: 0x080410 }), FIELDS);
    this.rings = this.instanced(new THREE.TorusGeometry(1, 0.012, 6, 56), this.material({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }), FIELDS * RINGS_PER_FIELD);
    this.beams = this.instanced(
      new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0),
      this.material({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
      BEAMS,
    );
    for (const m of [this.landing, this.lock]) {
      m.visible = false;
      m.frustumCulled = false;
      this.root.add(m);
    }
    options.scene.add(this.root);
  }

  private material(p: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ ...p, fog: false });
    this.materials.push(m);
    return m;
  }

  private instanced(g: THREE.BufferGeometry, m: THREE.Material, n: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(g, m, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) {
      mesh.setMatrixAt(i, _m.identity());
      mesh.setColorAt(i, _c.set(0xffffff));
    }
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    this.root.add(mesh);
    return mesh;
  }

  private finish(mesh: THREE.InstancedMesh, n: number): void {
    mesh.count = n;
    mesh.visible = n > 0;
    if (n === 0) return;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }

  render(alpha: number, frame: Readonly<FrameInfo>): void {
    this.time += frame.dt;
    this.renderPreview();
    this.alpha = alpha;
    this.bodyCount = 0;
    this.fieldCount = 0;
    this.ringCount = 0;
    this.options.grenades.pool.forEachActive(this.addGrenade);
    this.finish(this.bodies, this.bodyCount);
    this.finish(this.cores, this.fieldCount);
    this.finish(this.rings, this.ringCount);
    this.renderBeams();
  }

  private renderPreview(): void {
    const g = this.options.grenades;
    const p = g.updatePreview();
    this.landing.visible = p !== null;
    this.lock.visible = p !== null && p.onTarget;
    if (!p) {
      this.finish(this.dots, 0);
      return;
    }
    const color = _c.set(g.type.color);
    const every = this.options.getQuality() === 'low' ? 2 : 1;
    let n = 0;
    for (let i = 0; i < p.count; i += every) {
      const o = i * 3;
      // 近的點小、遠的點大：在畫面上看起來差不多大，遠處仍看得到。
      const away = Math.hypot(p.points[o]! - p.points[0]!, p.points[o + 1]! - p.points[1]!, p.points[o + 2]! - p.points[2]!);
      const k = 0.5 + Math.min(3, away * 0.09);
      _m.compose(_p.set(p.points[o]!, p.points[o + 1]!, p.points[o + 2]!), _q.identity(), _s.setScalar(k));
      this.dots.setMatrixAt(n, _m);
      this.dots.setColorAt(n, color);
      n++;
    }
    this.finish(this.dots, n);
    const l = this.landing;
    l.material.color.copy(color);
    // 反彈型在空中或地上引爆：範圍圈固定水平；其餘貼在命中的表面上。
    if (g.type.behavior === 'bounce') _n.copy(UP);
    else _n.set(p.normal.x, p.normal.y, p.normal.z);
    l.position.set(p.end.x, p.end.y, p.end.z).addScaledVector(_n, -0.04);
    l.quaternion.setFromUnitVectors(UP, _n);
    l.scale.setScalar(Math.max(0.1, g.previewRadius));
    if (p.onTarget) {
      this.lock.material.color.copy(color);
      this.lock.position.set(p.end.x, p.end.y, p.end.z);
      this.lock.rotation.set(0, Math.atan2(p.normal.x, p.normal.z), 0);
    }
  }

  private readonly addGrenade = (g: Grenade): void => {
    const a = this.alpha;
    _p.set(
      g.previousPosition.x + (g.position.x - g.previousPosition.x) * a,
      g.previousPosition.y + (g.position.y - g.previousPosition.y) * a,
      g.previousPosition.z + (g.position.z - g.previousPosition.z) * a,
    );
    if (g.state === 'field') {
      if (this.fieldCount >= FIELDS) return;
      const total = g.type.field?.duration ?? 1;
      const t = Math.max(0, Math.min(1, 1 - g.timer / total));
      const pulse = (0.6 + 0.4 * Math.min(1, t * 6)) * (1 + 0.08 * Math.sin(this.time * 18)) * (t > 0.88 ? 1 - ((t - 0.88) / 0.12) * 0.7 : 1);
      _p.y += 0.55;
      _m.compose(_p, _q.identity(), _s.setScalar(pulse));
      this.cores.setMatrixAt(this.fieldCount, _m);
      this.cores.setColorAt(this.fieldCount++, _c.set(0xffffff));
      const rings = this.options.getQuality() === 'low' ? 1 : RINGS_PER_FIELD;
      for (let i = 0; i < rings; i++) {
        // 往內收縮的環：表示方向是「拉進來」。
        const u = (this.time * 0.9 + i / rings) % 1;
        const r = 0.6 + (g.fieldRadius - 0.6) * (1 - u) * (1 - u);
        _q.setFromAxisAngle(UP, this.time + i);
        _q2.setFromAxisAngle(_n.set(1, 0, 0), Math.PI / 2 + (i - 1) * 0.28);
        _m.compose(_p, _q.multiply(_q2), _s.setScalar(r));
        this.rings.setMatrixAt(this.ringCount, _m);
        this.rings.setColorAt(this.ringCount++, _c.set(g.type.color).multiplyScalar(0.4 + u * 1.6));
      }
      return;
    }
    if (this.bodyCount >= BODIES) return;
    // 剛出手時在鏡頭前：先縮小，避免擋住畫面。黏住後以脈動提示即將引爆（不是只靠顏色）。
    const blink = g.state === 'stuck' ? 1 + 0.45 * Math.abs(Math.sin((g.type.fuse - g.timer) * (g.type.fuse - g.timer) * 9)) : 1;
    _m.compose(_p, _q.setFromAxisAngle(_n.set(0.6, 0.8, 0).normalize(), g.age * 14), _s.setScalar(Math.min(1, 0.25 + g.age * 6) * blink));
    this.bodies.setMatrixAt(this.bodyCount, _m);
    this.bodies.setColorAt(this.bodyCount++, _c.set(g.type.color).multiplyScalar(1.6));
  };

  private renderBeams(): void {
    const o = this.options.overdrive;
    let n = 0;
    if (o.active && o.current.strike) {
      const color = _c.set(o.current.color);
      // 標記柱：細、持續整個預警與轟炸。
      const c = o.strike.center;
      _m.compose(_p.set(c.x, c.y, c.z), _q.identity(), _s.set(0.09, BEAM_HEIGHT, 0.09));
      this.beams.setMatrixAt(n, _m);
      this.beams.setColorAt(n++, color);
      for (let i = 0; i < o.shellCount && n < BEAMS; i++) {
        const shell = o.shells[i]!;
        const t = o.elapsed - shell.at;
        // 落下前 0.18 s 開始變粗，落下後淡出。
        if (t < -0.18 || t > BEAM_LIFE) continue;
        const w = t < 0 ? 0.08 + (0.18 + t) * 1.2 : 0.75 * (1 - t / BEAM_LIFE);
        _m.compose(_p.set(shell.position.x, shell.position.y, shell.position.z), _q.identity(), _s.set(Math.max(0.02, w), BEAM_HEIGHT, Math.max(0.02, w)));
        this.beams.setMatrixAt(n, _m);
        this.beams.setColorAt(n++, _n2.copy(color).multiplyScalar(t < 0 ? 1 : SUPPORT_FX_STYLE.beamFlash));
      }
    }
    this.finish(this.beams, n);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}

const _n2 = new THREE.Color();

// 錨點站的動態裝飾（M4-02）：中央全息桌上的星系投影（緩慢自轉的氣態巨星線框、傾斜的碎晶航跡環、閃爍的碎片點），
// 以及觀景窗外漂浮的碎晶（實例化的多面體，慢速翻轉；少數有發光的核心）。
// - 建構一次、放在世界場景（啟動時一起預熱著色器），只在錨點站顯示（setVisible）；不碰物理、不佔關卡材質（不影響 releaseOwner）。
// - 亮度：碎晶外殼是受光材質（底色低於 Bloom 閾值的 70%）；投影與發光核心用 calibratedGlow 定標（≥ 閾值的 2 倍）。
// - draw call：投影 3 個、碎晶 2 個（外殼、核心各一個 InstancedMesh）。
import * as THREE from 'three';
import { Rng } from '@/core/Rng';
import { HUB_HOLO_TABLE, HUB_SHARD_FIELD } from '@/world/levels/Hub';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';

const HOLO = 0x39e6ff;
const BELT = 0xff9cf4;
const CORE = 0x9ff4ff;

export class HubDecor {
  readonly root = new THREE.Group();
  private readonly holo = new THREE.Group();
  private readonly planet: THREE.LineSegments;
  private readonly ring: THREE.Points;
  private readonly shards: THREE.InstancedMesh;
  private readonly cores: THREE.InstancedMesh;
  private readonly spin: { axis: THREE.Vector3; speed: number; base: THREE.Quaternion; pos: THREE.Vector3; scale: number; bob: number }[] = [];
  private readonly disposables: { dispose(): void }[] = [];
  private time = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor() {
    this.root.name = 'hub:decor';
    this.root.visible = false;
    // ── 全息桌投影 ──
    const T = HUB_HOLO_TABLE;
    this.holo.position.set(T.center[0], T.height + 1.45, T.center[2]);
    const sphere = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.85, 2));
    const holoMat = new THREE.LineBasicMaterial({ color: new THREE.Color(HOLO).multiplyScalar(calibratedGlow(HOLO, 0, GLOW_TARGET * 0.75)), transparent: true, opacity: 0.55, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
    this.planet = new THREE.LineSegments(sphere, holoMat);
    this.planet.rotation.z = 0.3;
    // 碎晶航跡環：傾斜的點環。
    const rng = new Rng(0x4010);
    const pts: number[] = [];
    for (let i = 0; i < 260; i++) {
      const a = rng.float() * Math.PI * 2;
      const r = 1.25 + rng.float() * 0.55;
      pts.push(Math.cos(a) * r, (rng.float() - 0.5) * 0.06, Math.sin(a) * r);
    }
    const ringGeom = new THREE.BufferGeometry();
    ringGeom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const ringMat = new THREE.PointsMaterial({ color: new THREE.Color(BELT).multiplyScalar(calibratedGlow(BELT, 0, GLOW_TARGET)), size: 0.045, sizeAttenuation: true, toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    this.ring = new THREE.Points(ringGeom, ringMat);
    this.ring.rotation.set(0.38, 0, 0.12);
    // 桌面上的光錐（底部亮、往上淡出的圓柱外殼）。
    const coneGeom = new THREE.CylinderGeometry(1.9, 2.2, 1.4, 32, 1, true);
    const coneMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(HOLO).multiplyScalar(0.5), transparent: true, opacity: 0.12, side: THREE.DoubleSide, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
    const cone = new THREE.Mesh(coneGeom, coneMat);
    cone.position.y = -0.75;
    this.holo.add(this.planet, this.ring, cone);
    this.root.add(this.holo);
    this.disposables.push(sphere, holoMat, ringGeom, ringMat, coneGeom, coneMat);

    // ── 窗外碎晶 ──
    const F = HUB_SHARD_FIELD;
    const shardGeom = new THREE.OctahedronGeometry(1, 0);
    shardGeom.scale(0.55, 1.6, 0.4);
    const shardMat = new THREE.MeshStandardMaterial({ color: 0x8fa6ba, roughness: 0.68, metalness: 0.35, emissive: 0x39e6ff, emissiveIntensity: 0.06, flatShading: true });
    const coreGeom = new THREE.OctahedronGeometry(0.32, 0);
    coreGeom.scale(0.6, 1.5, 0.6);
    const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(CORE).multiplyScalar(calibratedGlow(CORE, 0, GLOW_TARGET)), toneMapped: false });
    this.shards = new THREE.InstancedMesh(shardGeom, shardMat, F.count);
    this.cores = new THREE.InstancedMesh(coreGeom, coreMat, F.count);
    this.shards.name = 'hub:shards';
    this.shards.frustumCulled = false;
    this.cores.frustumCulled = false;
    this.shards.castShadow = false;
    this.shards.receiveShadow = false;
    const srng = new Rng(F.seed);
    for (let i = 0; i < F.count; i++) {
      // 遠的大、近的小；離窗至少 30 m（不和停泊臂穿插）。
      const z = F.center[2] - F.size[2] / 2 + srng.float() * F.size[2];
      const x = F.center[0] + (srng.float() - 0.5) * F.size[0] * (0.4 + 0.6 * Math.min(1, -z / 150));
      const y = F.center[1] + (srng.float() - 0.5) * F.size[1];
      const dist = Math.hypot(x, y, z);
      const scale = (0.6 + srng.float() * 1.6) * (0.5 + dist / 70);
      const axis = new THREE.Vector3(srng.float() - 0.5, srng.float() - 0.5, srng.float() - 0.5).normalize();
      const base = new THREE.Quaternion().setFromEuler(new THREE.Euler(srng.float() * 6.28, srng.float() * 6.28, srng.float() * 6.28));
      this.spin.push({ axis, speed: 0.04 + srng.float() * 0.16, base, pos: new THREE.Vector3(x, y, Math.min(z, -70)), scale, bob: srng.float() * 6.28 });
    }
    this.root.add(this.shards, this.cores);
    this.disposables.push(shardGeom, shardMat, coreGeom, coreMat);
    this.writeInstances();
  }

  setVisible(on: boolean): void {
    this.root.visible = on;
  }

  get visible(): boolean {
    return this.root.visible;
  }

  /** 每畫面（真實時間）：投影自轉、碎晶翻轉。看不到時不更新。 */
  update(realDt: number): void {
    if (!this.root.visible) return;
    this.time += Math.min(0.1, Math.max(0, realDt));
    this.planet.rotation.y = this.time * 0.25;
    this.ring.rotation.y = -this.time * 0.08;
    this.holo.position.y = HUB_HOLO_TABLE.height + 1.45 + Math.sin(this.time * 0.9) * 0.04;
    this.writeInstances();
  }

  private writeInstances(): void {
    const t = this.time;
    for (let i = 0; i < this.spin.length; i++) {
      const s = this.spin[i]!;
      this.q2.setFromAxisAngle(s.axis, t * s.speed);
      this.q.copy(s.base).multiply(this.q2);
      this.p.copy(s.pos);
      this.p.y += Math.sin(t * 0.15 + s.bob) * 0.6;
      this.s.setScalar(s.scale);
      this.m.compose(this.p, this.q, this.s);
      this.shards.setMatrixAt(i, this.m);
      // 核心：每 3 顆有 1 顆（其他縮到 0）。
      if (i % 3 !== 0) this.s.setScalar(0);
      this.m.compose(this.p, this.q, this.s);
      this.cores.setMatrixAt(i, this.m);
    }
    this.shards.instanceMatrix.needsUpdate = true;
    this.cores.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.shards.dispose();
    this.cores.dispose();
  }
}

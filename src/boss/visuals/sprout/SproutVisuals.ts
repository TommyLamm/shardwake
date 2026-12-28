// Boss「萌芽主機」的攻擊外觀（M5-04c）：根列的地面標記（一個平面、一個 draw call）、竄出的根刺（InstancedMesh）、綻放的花瓣（InstancedMesh），
// 以及附在機體上的根與葉。花區的範圍圈與蓄力光沿用敵人的 TelegraphVisuals。BossVisuals 建立並呼叫 render／telegraph／dispose。
import { capFog } from '@/world/Atmosphere';
import * as THREE from 'three';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import type { BossSystem } from '@/boss/BossSystem';
import { FX_LOOK_UNIFORMS, GLSL_FX_RIM } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';
import { calibratedGlow } from '@/world/LookProfile';

const LANE_VS = /* glsl */ `
varying vec2 vUvM;
uniform vec2 uSize;
void main() {
  vUvM = uv * uSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const LANE_FS = /* glsl */ `
uniform vec3 uColor;
uniform vec2 uSize;
uniform float uLane;
uniform float uAxis;
uniform float uWarn;
uniform float uProgress;
uniform float uUp;
uniform float uUpAlpha;
uniform float uTime;
varying vec2 vUvM;
${GLSL_FX_RIM}
void main() {
  float c = uAxis < 0.5 ? vUvM.x : vUvM.y;
  float l = uAxis < 0.5 ? vUvM.y : vUvM.x;
  float lane = floor(c / uLane);
  float par = mod(lane, 2.0);
  float f = fract(c / uLane) * uLane;
  float edge = 1.0 - smoothstep(0.06, 0.3, min(f, uLane - f));
  float core = 0.0;
  if (abs(par - uWarn) < 0.5) {
    // 預警：外框、往中線收攏的填色（收攏到中線 = 竄出）、沿列方向移動的人字紋；最後 20% 閃爍。
    float d = abs(f / uLane - 0.5) * 2.0;
    float fill = step(1.0 - uProgress, d);
    float chev = step(0.62, fract(l * 0.4 + d * 0.5 - uTime * 1.1));
    float blink = uProgress > 0.8 ? fxFlicker(0.6 + 0.4 * sin(uTime * 36.0)) : 1.0;
    core = clamp(edge * 0.95 + (fill * 0.2 + chev * 0.14 * uProgress) * blink, 0.0, 1.0);
  }
  if (abs(par - uUp) < 0.5) core = max(core, uUpAlpha * (0.45 + edge * 0.5));
  // 象牙白虛線指向安全列中心，避開相鄰危險列的外框。
  if (uWarn >= 0.0 && abs(par - uWarn) > 0.5 && abs(par - uUp) > 0.5) {
    float dash = step(0.36, fract(l * 0.55)) * (1.0 - smoothstep(0.045, 0.105, abs(f - uLane * 0.5)));
    if (dash > 0.0) { gl_FragColor = vec4(1.0, 0.94, 0.76, dash * 0.84); return; }
  }
  if (core < 0.02) discard;
  gl_FragColor = fxRim(uColor, core, min(1.0, core + 0.2));
}
`;

const ROOTS = 260;
const PETALS = 64;
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** 附在機體上的根與葉（本地座標；避開杯口上方與左右發射器）。由 BossVisuals 合併成一個網格。 */
export function sproutGrowth(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, dir: THREE.Vector3): void => {
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.normalize()));
    g.translate(x, y, z);
    out.push(g);
  };
  for (let i = 0; i < 14; i++) {
    const a = ((i + 0.5) / 14) * Math.PI * 2;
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

export class SproutVisuals {
  readonly root = new THREE.Group();
  private readonly lanes: THREE.Mesh;
  private readonly laneMat: THREE.ShaderMaterial;
  private readonly roots: THREE.InstancedMesh;
  private readonly petals: THREE.InstancedMesh;
  private readonly petalMat = capFog(new THREE.MeshBasicMaterial({ name: 'boss:petals', side: THREE.DoubleSide }));
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  private readonly tmp: Vec3Like = { x: 0, y: 0, z: 0 };

  /** rootMaterial：機體飾條的受光材質（根刺共用，不新增著色器變體以外的材質）。 */
  constructor(
    private readonly sys: BossSystem,
    rootMaterial: THREE.Material,
  ) {
    this.root.name = 'boss:sprout';
    const pg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    // uv 對齊世界座標：u = +x、v = +z。
    const uv = pg.getAttribute('uv') as THREE.BufferAttribute;
    const pos = pg.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) + 0.5, pos.getZ(i) + 0.5);
    this.laneMat = new THREE.ShaderMaterial({
      name: 'boss:rootLanes',
      vertexShader: LANE_VS,
      fragmentShader: LANE_FS,
      uniforms: {
        ...FX_LOOK_UNIFORMS,
        uColor: { value: new THREE.Color() },
        uSize: { value: new THREE.Vector2(1, 1) },
        uLane: { value: 4 },
        uAxis: { value: 0 },
        uWarn: { value: -1 },
        uProgress: { value: 0 },
        uUp: { value: -1 },
        uUpAlpha: { value: 0 },
        uTime: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.lanes = new THREE.Mesh(pg, this.laneMat);
    this.lanes.name = 'boss:rootLanes';
    this.lanes.renderOrder = 4;
    this.lanes.visible = false;
    this.roots = new THREE.InstancedMesh(new THREE.ConeGeometry(0.24, 1, 6).translate(0, 0.5, 0), rootMaterial, ROOTS);
    this.roots.name = 'boss:roots';
    // 花瓣：6 片往外斜的三角葉，合成一個幾何。
    const v: number[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const w = 0.42;
      v.push(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12, Math.cos(a - w) * 0.6, 0.16, Math.sin(a - w) * 0.6, Math.cos(a) * 1, 0.3, Math.sin(a));
      v.push(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12, Math.cos(a) * 1, 0.3, Math.sin(a), Math.cos(a + w) * 0.6, 0.16, Math.sin(a + w) * 0.6);
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    this.petals = new THREE.InstancedMesh(fg, this.petalMat, PETALS);
    this.petals.name = 'boss:petals';
    for (const mesh of [this.roots, this.petals]) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    this.root.add(this.lanes, this.roots, this.petals);
  }

  /** warming：載入時預熱著色器（三個網格各畫一次）。 */
  render(time: number, glowScale: number, warming: boolean): void {
    this.renderLanes(time, glowScale, warming);
    this.renderBlooms(glowScale, warming);
  }

  private renderLanes(time: number, gs: number, warming: boolean): void {
    const f = this.sys.sprout.roots;
    const a = f.attack;
    const fl = f.floor ?? this.sys.arcs.floor;
    this.lanes.visible = (f.busy && a !== null) || warming;
    if (this.lanes.visible) {
      const w = fl.max[0] - fl.min[0];
      const d = fl.max[1] - fl.min[1];
      this.lanes.position.set((fl.min[0] + fl.max[0]) / 2, fl.y + 0.036, (fl.min[1] + fl.max[1]) / 2);
      this.lanes.scale.set(w, 1, d);
      const u = this.laneMat.uniforms;
      const color = a?.color ?? 0xff5a30;
      (u.uColor!.value as THREE.Color).setHex(color).multiplyScalar(calibratedGlow(color, 1.8) * gs);
      (u.uSize!.value as THREE.Vector2).set(w, d);
      u.uLane!.value = a?.laneWidth ?? 4;
      u.uAxis!.value = f.axis;
      u.uWarn!.value = f.warnParity;
      u.uProgress!.value = f.warnProgress;
      u.uUp!.value = f.upParity;
      u.uUpAlpha!.value = a && f.upTime >= 0 ? 1 - f.upTime / Math.max(0.05, a.linger) : 0;
      u.uTime!.value = time;
    }
    // 根刺：竄出時依列與拍子固定的位置排一次，之後只改高度。
    const up = f.upTime;
    const on = (a !== null && up >= 0) || warming;
    this.roots.visible = on;
    if (!on) {
      this.roots.count = 0;
      return;
    }
    const lane = a?.laneWidth ?? 4;
    const linger = a?.linger ?? 0.3;
    const h = (a?.height ?? 2) * (warming ? 1 : Math.min(1, up / 0.05) * Math.min(1, (linger - up) / 0.12 + 0.05));
    const n = f.laneCount;
    const len = fl.max[1 - f.axis]! - fl.min[1 - f.axis]!;
    const laneTotal = Math.max(1, Math.ceil((n - Math.max(0, f.upParity)) / 2));
    const per = Math.max(1, Math.floor(ROOTS / laneTotal));
    let k = 0;
    for (let i = Math.max(0, f.upParity); i < n && k < ROOTS; i += 2) {
      for (let j = 0; j < per && k < ROOTS; j++, k++) {
        const hash = Math.abs(Math.sin((i * 31.7 + j * 12.9 + f.beat * 5.3) * 43.7));
        const c = fl.min[f.axis]! + (i + 0.18 + 0.64 * ((j % 3) / 2) + (hash - 0.5) * 0.12) * lane;
        const t = fl.min[1 - f.axis]! + ((j + 0.5) / per) * len;
        this.p.set(f.axis === 0 ? c : t, fl.y - 0.02, f.axis === 0 ? t : c);
        this.q.setFromEuler(this.e.set((hash - 0.5) * 0.5, hash * 6.28, (0.5 - hash) * 0.4));
        const s = 0.8 + hash * 0.7;
        this.roots.setMatrixAt(k, this.m.compose(this.p, this.q, this.s.set(s, h * (0.6 + hash * 0.4), s)));
      }
    }
    if (k === 0) this.roots.setMatrixAt(k++, HIDDEN);
    this.roots.count = k;
    this.roots.instanceMatrix.needsUpdate = true;
  }

  private renderBlooms(gs: number, warming: boolean): void {
    const f = this.sys.sprout.bloom;
    const a = f.attack;
    const color = a?.color ?? 0xc78cff;
    this.petalMat.color.setHex(color).multiplyScalar(calibratedGlow(color, 1.6) * gs);
    let k = 0;
    const boss = this.sys.boss;
    if (boss.state === 'dying' || boss.state === 'intro') {
      // 只在無攻擊判定的演出期間重用花區網格。避開外圈的深坑。
      const dying = boss.state === 'dying';
      const { center, floorY } = this.sys.arenaGeometry;
      this.petalMat.color.setHex(dying ? 0xfff8df : 0x9dda7c).multiplyScalar(gs);
      for (let i = 0; i < PETALS; i++) {
        const d = Math.sqrt(i / PETALS);
        const t = boss.stateTime - (i === 0 ? 0 : 0.5 + d * 1.1);
        if (t <= 0) continue;
        const scale = Math.min(1, t * 2.5) * (dying ? 1 : Math.min(1, Math.max(0, 3 - boss.stateTime)));
        const angle = i * 2.39996;
        this.p.set(center[0] + Math.cos(angle) * d * 13, floorY + 0.04, center[1] + Math.sin(angle) * d * 13);
        this.q.setFromEuler(this.e.set(0, angle, 0));
        const radius = scale * (0.6 + 0.17 * Math.sin(i * 17));
        this.petals.setMatrixAt(k++, this.m.compose(this.p, this.q, this.s.set(radius, scale * (dying ? 0.8 : 2), radius)));
      }
    } else if (a) {
      for (const b of f.blooms) {
        if (k >= PETALS) break;
        // 花瓣的尖端在爆發前抵達判定半徑，配合地面預警圈。
        const g = 1 - b.left / Math.max(0.05, a.grow);
        const r = b.burst ? a.radius : 0.25 + (a.radius - 0.25) * g;
        const y = b.burst ? 1.4 * (1 - Math.min(1, b.age / 0.35)) : 0.9 * (1.3 - g);
        this.p.set(b.pos.x, b.pos.y + 0.06, b.pos.z);
        this.q.setFromEuler(this.e.set(0, b.pos.x + g * 0.8, 0));
        this.petals.setMatrixAt(k++, this.m.compose(this.p, this.q, this.s.set(r, Math.max(0.05, y * 2), r)));
      }
    }
    if (warming && k === 0) this.petals.setMatrixAt(k++, this.m.makeTranslation(0, 0, 0));
    this.petals.count = k;
    this.petals.visible = k > 0;
    if (k > 0) this.petals.instanceMatrix.needsUpdate = true;
  }

  /** 蓄力光與花區的範圍圈（和敵人預警同一個 draw call）。base：機體目前的位置。 */
  telegraph(tg: TelegraphVisuals, time: number, base: Readonly<Vec3Like>): void {
    const { roots, bloom } = this.sys.sprout;
    const t = this.tmp;
    t.x = base.x;
    t.y = base.y - 2.2;
    t.z = base.z;
    if (roots.attack && roots.stage === 'warn') tg.charge(t, roots.warnProgress, roots.attack.color, time, 2.6);
    const a = bloom.attack;
    if (!a) return;
    if (bloom.stage === 'warn') tg.charge(t, bloom.warnProgress, a.color, time, 2.6);
    for (const b of bloom.blooms) if (!b.burst) tg.ground(b.pos, a.radius, 1 - b.left / Math.max(0.05, a.grow), a.color, time);
  }

  dispose(): void {
    this.lanes.geometry.dispose();
    this.roots.geometry.dispose();
    this.petals.geometry.dispose();
    this.roots.dispose();
    this.petals.dispose();
    this.laneMat.dispose();
    this.petalMat.dispose();
  }
}

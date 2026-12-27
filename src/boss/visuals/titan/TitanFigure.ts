// 神軀（M7-15）：站在競技場牆外的巨大神像。每個 Boss 一份 TitanSpec（網格、關節、姿勢），骨架、逆運動學、裂縫、石化與擋子彈的形狀共用。
//
// - 座標：神軀座標的原點在競技場中央的地板，+z 朝入口（玩家進場的方向），x 是左右；公尺。
// - 一個網格、一個材質、一個 draw call；不投影、不加碰撞體。12 根骨頭都是剛體，關節藏在肩甲、護臂與袖子裡。
// - 動作只是演出：姿勢是一組數字（TitanPose），每畫面朝目標靠近；手的位置用兩段逆運動學算手肘。
// - 每畫面不配置記憶體。
import * as THREE from 'three';
import { TITAN_BONES, TITAN_BONE_COUNT, type TitanBone, type TitanMeshData } from '@/boss/visuals/titan/titanMesh';
import { TITAN_FRAGMENT, TITAN_VERTEX } from '@/boss/visuals/titan/titanShader';

export type P3 = readonly [number, number, number];

/** 姿勢的欄位（度、公尺；都是相對於靜止姿勢的位移，除了 dial 是累積角度）。 */
export const TITAN_CHANNELS = [
  'chestX', 'chestY', 'chestZ', 'chestPitch', 'chestYaw', 'chestRoll',
  'headPitch', 'headYaw', 'headRoll',
  'handLX', 'handLY', 'handLZ', 'handLPitch', 'handLYaw', 'handLRoll',
  'handRX', 'handRY', 'handRZ', 'handRPitch', 'handRYaw', 'handRRoll',
  'dialTilt',
] as const;
export type TitanChannel = (typeof TITAN_CHANNELS)[number];
export type TitanPose = Partial<Record<TitanChannel, number>>;
const CH = Object.fromEntries(TITAN_CHANNELS.map((c, i) => [c, i])) as Record<TitanChannel, number>;

export interface TitanJoints {
  chest: P3;
  head: P3;
  dial: P3;
  shoulderL: P3;
  elbowL: P3;
  wristL: P3;
  shoulderR: P3;
  elbowR: P3;
  wristR: P3;
}

/** 擋子彈的形狀：膠囊（a → b，半徑 r），綁在骨頭上。 */
export interface TitanCapsule {
  bone: TitanBone;
  a: P3;
  b: P3;
  r: number;
}

export interface TitanSpec {
  id: string;
  /** detail：1 高畫質以下、2 極致。 */
  mesh(detail: 1 | 2): TitanMeshData;
  joints: TitanJoints;
  capsules: readonly TitanCapsule[];
  /** 星盤（dial）刻度光的顏色；省略 = 和眼縫相同的紅。 */
  dialColor?: readonly [number, number, number];
  /** 受傷裂縫的光：石色或屬性色的暗光，不用訊號紅（那是「危險」），也不用弱點的亮琥珀。 */
  crackColor: readonly [number, number, number];
  /** 整尊的範圍（視錐剔除）：中心與半徑。 */
  bounds: { center: P3; radius: number };
}

/** 外觀的可調數值。 */
export const TITAN_LOOK = {
  /** 平常往天空的顏色混多少；攻擊期間再多混（神軀的對比低於核心）。 */
  mute: 0.22,
  muteAttack: 0.2,
  /** 登場前（沉睡）的明暗。 */
  asleep: 0.62,
  /** 眼縫、裂縫、星盤刻度的亮度（Bloom 閾值的倍數）。 */
  eye: 2.4,
  /** 沒有攻擊時眼縫的亮度剩幾成：只有預警與生效才亮成訊號紅。 */
  eyeCalm: 0.22,
  crack: 1.05,
  dial: 0.85,
};

type Uniforms = Record<string, THREE.IUniform>;

/** 沒有遠景可以共用時（測試、展示台）的光照。 */
function standaloneUniforms(): Uniforms {
  const c = (hex: number): THREE.IUniform => ({ value: new THREE.Color(hex) });
  return {
    uZenith: c(0x3a5a8a), uHorizon: c(0xc8b090), uGround: c(0x6a5a50), uBand: c(0xffd0a0), uPower: { value: 0.6 }, uBandStrength: { value: 0.3 }, uBandSharpness: { value: 8 }, uIntensity: { value: 0.5 }, uSunDir: { value: new THREE.Vector3(0.4, 0.5, 0.75).normalize() }, uDetail: { value: 1 },
    uTime: { value: 0 }, uSun: c(0xffffff), uHemiSky: c(0x8899bb), uHemiGround: c(0x665544), uTint: c(0xffffff), uHaze: { value: new THREE.Vector4(0.1, 0.1, 300, 400) }, uSea: { value: new THREE.Vector4(-999, 1, 0, 0) }, uSeaTone: c(0x888888), uGlow: { value: new THREE.Vector4(1, 1, 1, 1) }, uLimit: { value: 0.7 }, uMote: { value: new THREE.Vector4() }, uProps: { value: new THREE.Vector2(1, 1) },
  };
}

const RAD = Math.PI / 180;

export class TitanFigure {
  readonly root = new THREE.Group();
  readonly material: THREE.ShaderMaterial;
  /** 目前的姿勢與目標（TITAN_CHANNELS 的順序）。 */
  private readonly now = new Float32Array(TITAN_CHANNELS.length);
  private readonly goal = new Float32Array(TITAN_CHANNELS.length);
  private readonly bones: THREE.Matrix4[] = Array.from({ length: TITAN_BONE_COUNT }, () => new THREE.Matrix4());
  private mesh: THREE.Mesh | null = null;
  private detail: 1 | 2 = 1;
  private readonly titan = new THREE.Vector4(0, 0, 0, 1);
  private readonly live = new THREE.Vector3();
  readonly liveColor = new THREE.Color(1, 0.1, 0.12);
  /** 星盤的轉角（弧度，累積；內圈反向）。 */
  dialAngle = 0;
  /** 斷掉的手臂：掉落的秒數（< 0 = 還在）與哪一隻。 */
  lostArm: 'L' | 'R' | null = null;
  lostTime = -1;
  // 逆運動學用的暫存。
  private readonly v = Array.from({ length: 10 }, () => new THREE.Vector3());
  private readonly q = Array.from({ length: 4 }, () => new THREE.Quaternion());
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly inv = new THREE.Matrix4();

  constructor(
    readonly spec: TitanSpec,
    shared: Uniforms | null = null,
  ) {
    this.root.name = 'boss:titan';
    const own: Uniforms = {
      uBones: { value: this.bones },
      uTitan: { value: this.titan },
      uLive: { value: this.live },
      uLiveColor: { value: this.liveColor },
      uDialColor: { value: spec.dialColor ? new THREE.Color(...spec.dialColor) : this.liveColor },
      uCrackColor: { value: new THREE.Color(...spec.crackColor) },
      // 神軀在牆外不遠處：不沉進雲海。
      uSea: { value: new THREE.Vector4(-999, 1, 0, 0) },
    };
    this.material = new THREE.ShaderMaterial({ name: 'boss:titan', vertexShader: TITAN_VERTEX, fragmentShader: TITAN_FRAGMENT, uniforms: { ...(shared ?? standaloneUniforms()), ...own } });
    (this.material as unknown as { defaultAttributeValues: Record<string, number[]> }).defaultAttributeValues = { aPivot: [0, 0, 0, 0], aSpin: [0, 0, 0, 0], uv: [0, 0] };
    this.solve();
  }

  /** 建立網格（細節變了才重建）。 */
  build(detail: 1 | 2): void {
    if (this.mesh && this.detail === detail) return;
    this.detail = detail;
    const d = this.spec.mesh(detail);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
    g.setAttribute('aSurf', new THREE.BufferAttribute(d.surf, 4, true));
    g.setAttribute('aBone', new THREE.BufferAttribute(d.bone, 2));
    g.setIndex(new THREE.BufferAttribute(d.position.length / 3 > 65535 ? d.index : new Uint16Array(d.index), 1));
    const b = this.spec.bounds;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...b.center), b.radius);
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = g;
    } else {
      this.mesh = new THREE.Mesh(g, this.material);
      this.mesh.name = 'boss:titan';
      // 遠景之後、場景之後畫：被牆擋住的部分不算片段。
      this.mesh.renderOrder = 1;
      this.root.add(this.mesh);
    }
  }

  get triangles(): number {
    const i = this.mesh?.geometry.index;
    return i ? i.count / 3 : 0;
  }

  /** 目標姿勢；沒寫到的欄位回到 0。 */
  setGoal(p: Readonly<TitanPose>, weight = 1): void {
    for (let i = 0; i < TITAN_CHANNELS.length; i++) {
      const v = p[TITAN_CHANNELS[i]!] ?? 0;
      this.goal[i] = this.goal[i]! + (v - this.goal[i]!) * weight;
    }
  }

  /** 在目標上再疊一層（攻擊動作疊在平常的呼吸上）。 */
  addGoal(p: Readonly<TitanPose>, k: number): void {
    for (const c in p) this.goal[CH[c as TitanChannel]]! += p[c as TitanChannel]! * k;
  }

  /** 立刻到達目標（開場、換關卡、低畫質的靜態姿勢）。 */
  snap(): void {
    this.now.set(this.goal);
    this.solve();
  }

  /** 朝目標靠近：rate 越大越快（1/s）。 */
  update(dt: number, rate: number): void {
    const k = 1 - Math.exp(-Math.max(0, dt) * rate);
    for (let i = 0; i < this.now.length; i++) this.now[i]! += (this.goal[i]! - this.now[i]!) * k;
    if (this.lostTime >= 0) this.lostTime += dt;
    this.solve();
  }

  /** 外觀：裂縫批數、石化（0–1）、往天空混多少、明暗；眼縫、裂縫、星盤的亮度（已乘 Bloom 閾值）。 */
  setLook(wound: number, petrify: number, mute: number, value: number, eye: number, crack: number, dial: number): void {
    this.titan.set(wound, petrify, mute, value);
    this.live.set(eye, crack, dial);
  }

  /** 接上斷臂（重新開始）。 */
  mend(): void {
    this.lostArm = null;
    this.lostTime = -1;
  }

  breakArm(side: 'L' | 'R'): void {
    if (this.lostArm) return;
    this.lostArm = side;
    this.lostTime = 0;
  }

  bone(name: TitanBone): THREE.Matrix4 {
    return this.bones[TITAN_BONES.indexOf(name)]!;
  }

  /** 骨頭上的一點 → 世界座標。 */
  point(name: TitanBone, p: P3, out: THREE.Vector3): THREE.Vector3 {
    return out.set(p[0], p[1], p[2]).applyMatrix4(this.bone(name)).applyMatrix4(this.root.matrixWorld);
  }

  private rigid(out: THREE.Matrix4, pivot: P3, at: THREE.Vector3, q: THREE.Quaternion): void {
    // T(at) · R(q) · T(−pivot)
    out.makeRotationFromQuaternion(q);
    const e = out.elements;
    e[12] = at.x - (e[0]! * pivot[0] + e[4]! * pivot[1] + e[8]! * pivot[2]);
    e[13] = at.y - (e[1]! * pivot[0] + e[5]! * pivot[1] + e[9]! * pivot[2]);
    e[14] = at.z - (e[2]! * pivot[0] + e[6]! * pivot[1] + e[10]! * pivot[2]);
  }

  private solve(): void {
    const j = this.spec.joints;
    const n = this.now;
    const a = this.v[0]!;
    const [qc, qh] = this.q as [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
    this.bone('root').identity();
    // 胸。
    qc.setFromEuler(this.e.set(n[CH.chestPitch]! * RAD, n[CH.chestYaw]! * RAD, n[CH.chestRoll]! * RAD));
    a.set(j.chest[0] + n[CH.chestX]!, j.chest[1] + n[CH.chestY]!, j.chest[2] + n[CH.chestZ]!);
    const chest = this.bone('chest');
    this.rigid(chest, j.chest, a, qc);
    // 頭。
    a.set(...j.head).applyMatrix4(chest);
    qh.setFromEuler(this.e.set(n[CH.headPitch]! * RAD, n[CH.headYaw]! * RAD, n[CH.headRoll]! * RAD)).premultiply(qc);
    this.rigid(this.bone('head'), j.head, a, qh);
    // 星盤：跟著胸，繞自己的軸轉。
    a.set(...j.dial).applyMatrix4(chest);
    qh.setFromEuler(this.e.set(n[CH.dialTilt]! * RAD, 0, this.dialAngle)).premultiply(qc);
    this.rigid(this.bone('dial'), j.dial, a, qh);
    qh.setFromEuler(this.e.set(n[CH.dialTilt]! * RAD, 0, -this.dialAngle * 1.7)).premultiply(qc);
    this.rigid(this.bone('dialIn'), j.dial, a, qh);
    this.arm('L', chest, qc);
    this.arm('R', chest, qc);
  }

  /** 一節手臂：胸的旋轉之後，再把靜止方向轉到新方向（from → to 變成 at → end）。 */
  private seg(out: THREE.Matrix4, from: P3, to: P3, at: THREE.Vector3, end: THREE.Vector3, qc: THREE.Quaternion): void {
    const rest = this.v[8]!;
    const dir = this.v[9]!;
    const q = this.q[2]!;
    rest.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize().applyQuaternion(qc);
    dir.subVectors(end, at).normalize();
    q.setFromUnitVectors(rest, dir).multiply(qc);
    this.rigid(out, from, at, q);
  }

  private arm(side: 'L' | 'R', chest: THREE.Matrix4, qc: THREE.Quaternion): void {
    const L = side === 'L';
    const j = this.spec.joints;
    const n = this.now;
    const sh = L ? j.shoulderL : j.shoulderR;
    const el = L ? j.elbowL : j.elbowR;
    const wr = L ? j.wristL : j.wristR;
    const c0 = L ? CH.handLX : CH.handRX;
    const [, s, h, tmp, dir, pole, elbow] = this.v as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const [, , q, qd] = this.q as [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
    s.set(...sh).applyMatrix4(chest);
    h.set(wr[0] + n[c0]!, wr[1] + n[c0 + 1]!, wr[2] + n[c0 + 2]!);
    const la = Math.hypot(el[0] - sh[0], el[1] - sh[1], el[2] - sh[2]);
    const lb = Math.hypot(wr[0] - el[0], wr[1] - el[1], wr[2] - el[2]);
    dir.subVectors(h, s);
    const d = Math.min(Math.max(dir.length(), Math.abs(la - lb) + 0.01), (la + lb) * 0.999);
    dir.normalize();
    h.copy(s).addScaledVector(dir, d);
    // 手肘往靜止姿勢的方向彎。
    const cosA = (la * la + d * d - lb * lb) / (2 * la * d);
    pole.set(...el).applyMatrix4(chest).sub(s);
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-6) pole.set(L ? 1 : -1, 0.3, 0);
    pole.normalize();
    elbow.copy(s).addScaledVector(dir, la * cosA).addScaledVector(pole, la * Math.sqrt(Math.max(0, 1 - cosA * cosA)));
    const upper = this.bone(L ? 'upperL' : 'upperR');
    const fore = this.bone(L ? 'foreL' : 'foreR');
    const hand = this.bone(L ? 'handL' : 'handR');
    this.seg(upper, sh, el, s, elbow, qc);
    this.seg(fore, el, wr, elbow, h, qc);
    qd.setFromEuler(this.e.set(n[c0 + 3]! * RAD, n[c0 + 4]! * RAD, n[c0 + 5]! * RAD));
    this.rigid(hand, wr, h, qd);
    if (this.lostArm === side && this.lostTime >= 0) {
      // 前臂與手一起掉：先鬆開、往外翻，再往下落，6 秒後在牆後看不見的地方。
      const t = this.lostTime;
      const drop = 0.5 * 9.8 * Math.max(0, t - 0.25) ** 2 * 1.6;
      const turn = Math.min(1.6, t * t * 0.5);
      q.setFromEuler(this.e.set(turn * 0.4, 0, (L ? -1 : 1) * turn));
      tmp.copy(elbow);
      const m = this.inv.makeRotationFromQuaternion(q);
      const e = m.elements;
      const [x, y, z] = [tmp.x, tmp.y, tmp.z];
      e[12] = x - (e[0]! * x + e[4]! * y + e[8]! * z) + (L ? 1 : -1) * t * 2;
      e[13] = y - (e[1]! * x + e[5]! * y + e[9]! * z) - drop;
      e[14] = z - (e[2]! * x + e[6]! * y + e[10]! * z) - t * 2;
      fore.premultiply(m);
      hand.premultiply(m);
    }
  }

  // ── 擋子彈（只算外觀，沒有碰撞體）──

  private readonly n = new THREE.Vector3();

  /** 世界座標的射線打到神軀的距離（沒有 = null）；法線寫進 out。 */
  raycast(from: Readonly<{ x: number; y: number; z: number }>, dir: Readonly<{ x: number; y: number; z: number }>, max: number, out: { x: number; y: number; z: number }): number | null {
    if (!this.root.visible) return null;
    const [o, d, a, b] = this.v as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    this.inv.copy(this.root.matrixWorld).invert();
    o.set(from.x, from.y, from.z).applyMatrix4(this.inv);
    d.set(dir.x, dir.y, dir.z).transformDirection(this.inv);
    let best = max;
    let found = false;
    for (const c of this.spec.capsules) {
      if (this.lostArm && this.lostTime > 1.5 && (c.bone === `fore${this.lostArm}` || c.bone === `hand${this.lostArm}`)) continue;
      const m = this.bone(c.bone);
      a.set(...c.a).applyMatrix4(m);
      b.set(...c.b).applyMatrix4(m);
      const t = rayCapsule(o, d, a, b, c.r);
      if (t === null || t >= best) continue;
      best = t;
      found = true;
      // 法線：命中點到軸線的方向。
      const [hx, hy, hz] = [o.x + d.x * t, o.y + d.y * t, o.z + d.z * t];
      const [bx, by, bz] = [b.x - a.x, b.y - a.y, b.z - a.z];
      const k = Math.min(1, Math.max(0, ((hx - a.x) * bx + (hy - a.y) * by + (hz - a.z) * bz) / Math.max(1e-6, bx * bx + by * by + bz * bz)));
      this.n.set(hx - a.x - bx * k, hy - a.y - by * k, hz - a.z - bz * k);
    }
    if (!found) return null;
    this.n.normalize().transformDirection(this.root.matrixWorld);
    out.x = this.n.x;
    out.y = this.n.y;
    out.z = this.n.z;
    return best;
  }

  dispose(): void {
    this.mesh?.geometry.dispose();
    this.material.dispose();
    this.root.removeFromParent();
  }
}

type XYZ = Readonly<{ x: number; y: number; z: number }>;

/** 射線與膠囊（a–b、半徑 r）的第一個交點距離；從裡面開始或沒打到 = null。 */
export function rayCapsule(o: XYZ, d: XYZ, a: XYZ, b: XYZ, r: number): number | null {
  const [bx, by, bz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const [ox, oy, oz] = [o.x - a.x, o.y - a.y, o.z - a.z];
  const bb = bx * bx + by * by + bz * bz;
  const bd = bx * d.x + by * d.y + bz * d.z;
  const bo = bx * ox + by * oy + bz * oz;
  const od = ox * d.x + oy * d.y + oz * d.z;
  const oo = ox * ox + oy * oy + oz * oz;
  const k2 = bb - bd * bd;
  const k1 = bb * od - bo * bd;
  const k0 = bb * oo - bo * bo - r * r * bb;
  if (bb > 1e-9 && k2 > 1e-9) {
    const h = k1 * k1 - k2 * k0;
    if (h >= 0) {
      const t = (-k1 - Math.sqrt(h)) / k2;
      const y = bo + t * bd;
      if (y > 0 && y < bb) return t > 0 ? t : null;
    }
  }
  let best: number | null = null;
  for (let i = 0; i < 2; i++) {
    const [cx, cy, cz] = i ? [ox - bx, oy - by, oz - bz] : [ox, oy, oz];
    const p = cx * d.x + cy * d.y + cz * d.z;
    const h = p * p - (cx * cx + cy * cy + cz * cz - r * r);
    if (h < 0) continue;
    const t = -p - Math.sqrt(h);
    if (t > 0 && (best === null || t < best)) best = t;
  }
  return best;
}

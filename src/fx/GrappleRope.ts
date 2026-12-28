// 抓鉤繩索視覺（M1-07）：從手部（相機右下方）連到鉤爪。
//   發射中：沿線的正弦波，隨飛行時間逐漸拉直（straightenTime 內振幅降到 0）。
//   附著後：整條繩子做衰減的彈性抖動（駐波，jitterFrequency／jitterDecay）。
//   收回中：鬆弛的波形跟著鉤爪飛回。
// 只讀 player.abilities.hook（鉤爪位置、階段、階段時間），不影響模擬；鉤爪位置在固定步之間插值。
// M7-18：繩索是兩股互相纏繞的光（一股象牙白、一股色調檔的顏色），張力越大纏得越緊、越直、越亮；鉤爪是展開的碎晶。
// 形狀由頂點著色器算（和 ropePoints 同一個公式），每畫面只更新 uniform。
import * as THREE from 'three';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { damp } from '@/core/math';
import type { DebugPanel } from '@/debug/DebugPanel';
import type { GrapplePhase } from '@/player/Grapple';
import type { PlayerController } from '@/player/PlayerController';

export interface GrappleRopeConfig {
  /** 繩索分段數。 */
  segments: number;
  /** 顏色（0xRRGGBB）。 */
  color: number;
  /** 手部位置（相機座標：右、下、前，m）。 */
  handRight: number;
  handDown: number;
  handForward: number;
  /** 發射時的波形振幅（m）與沿線波數。 */
  waveAmplitude: number;
  waveCount: number;
  /** 發射後多久拉直（s）。 */
  straightenTime: number;
  /** 附著後的彈性抖動：振幅（m）、頻率（Hz）、衰減（1/s）。 */
  jitterAmplitude: number;
  jitterFrequency: number;
  jitterDecay: number;
  /** 收回時的鬆弛振幅（m）。 */
  retractAmplitude: number;
  /** 兩股光（M7-18）：寬度（m）、鬆與緊時離中心多遠（m）、每公尺纏幾圈、亮度（× Bloom 閾值）。 */
  strandWidth: number;
  twistLoose: number;
  twistTight: number;
  twistPerMeter: number;
  glow: number;
}

export const GRAPPLE_ROPE_CONFIG: GrappleRopeConfig = {
  segments: 40,
  // 晴空色調檔的顏色（M2-00；夜間為 0x66f0ff），切換色調檔時由 LookController 改寫。
  color: 0x0f88b0,
  handRight: 0.22,
  handDown: 0.26,
  handForward: 0.35,
  waveAmplitude: 0.45,
  waveCount: 3.5,
  straightenTime: 0.22,
  jitterAmplitude: 0.15,
  jitterFrequency: 8,
  jitterDecay: 6,
  retractAmplitude: 0.25,
  strandWidth: 0.022,
  twistLoose: 0.055,
  twistTight: 0.014,
  twistPerMeter: 0.75,
  glow: 1.1,
};

/** 繩索偏移的形狀參數：amplitude（m）、waves（0 = 單一弧形的駐波）、phase（弧度）。 */
export interface RopeShape {
  amplitude: number;
  waves: number;
  phase: number;
}

/** 依鉤爪階段與階段時間（s）算出繩索形狀（純函式）。 */
export function ropeShape(phase: GrapplePhase, phaseTime: number, cfg: GrappleRopeConfig, out: RopeShape): RopeShape {
  out.phase = 0;
  out.waves = cfg.waveCount;
  switch (phase) {
    case 'flying': {
      const k = cfg.straightenTime > 0 ? Math.max(0, 1 - phaseTime / cfg.straightenTime) : 0;
      out.amplitude = cfg.waveAmplitude * k * k;
      // 波往鉤爪方向前進。
      out.phase = -phaseTime * 40;
      break;
    }
    case 'attached':
      out.waves = 0;
      out.amplitude = cfg.jitterAmplitude * Math.exp(-cfg.jitterDecay * phaseTime) * Math.sin(2 * Math.PI * cfg.jitterFrequency * phaseTime);
      break;
    case 'retracting':
      out.amplitude = cfg.retractAmplitude;
      out.phase = phaseTime * 30;
      break;
    default:
      out.amplitude = 0;
  }
  return out;
}

const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _forward = new THREE.Vector3(0, 0, 1);

/**
 * 在 a→b 之間填入 segments + 1 個點（純函式）：直線 ＋ side 方向的偏移
 * amplitude × sin(πt) × (waves > 0 ? sin(2π waves t + phase) : 1)。兩端點不偏移。
 */
export function ropePoints(
  out: Float32Array,
  segments: number,
  a: Readonly<THREE.Vector3>,
  b: Readonly<THREE.Vector3>,
  shape: Readonly<RopeShape>,
): void {
  _dir.subVectors(b, a);
  _side.crossVectors(_dir, _up);
  if (_side.lengthSq() < 1e-8) _side.set(1, 0, 0);
  else _side.normalize();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const env = Math.sin(Math.PI * t);
    const wave = shape.waves > 0 ? Math.sin(2 * Math.PI * shape.waves * t + shape.phase) : 1;
    const off = shape.amplitude * env * wave;
    out[i * 3] = a.x + _dir.x * t + _side.x * off;
    out[i * 3 + 1] = a.y + _dir.y * t + _side.y * off;
    out[i * 3 + 2] = a.z + _dir.z * t + _side.z * off;
  }
}

const ROPE_VERTEX = /* glsl */ `
uniform vec3 uA;
uniform vec3 uB;
uniform vec4 uShape; // 振幅、波數、相位、張力
uniform vec4 uTwist; // 鬆、緊、每公尺圈數、寬度
uniform float uTime;
attribute vec3 aRope; // 沿線 0..1、哪一股（0、1）、哪一邊（-1、1）
varying vec4 vRope;
varying float vCalm;
const float PI = 3.14159265359;
vec3 perp(vec3 v, vec3 fallback) {
  float l = length(v);
  return l > 1e-4 ? v / l : fallback;
}
void main() {
  vec3 d = uB - uA;
  float len = max(length(d), 1e-3);
  vec3 dir = d / len;
  vec3 side = perp(cross(d, vec3(0.0, 1.0, 0.0)), vec3(1.0, 0.0, 0.0));
  vec3 up = cross(side, dir);
  float t = aRope.x;
  float env = sin(PI * t);
  float wave = uShape.y > 0.0 ? sin(2.0 * PI * uShape.y * t + uShape.z) : 1.0;
  vec3 p = uA + d * t + side * (uShape.x * env * wave);
  // 兩端收成一點：手上與鉤爪上是同一個接點。
  float ends = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.97, 1.0, t));
  float a = 2.0 * PI * (t * len * uTwist.z - uTime * 0.8) + aRope.y * PI;
  p += (side * cos(a) + up * sin(a)) * mix(uTwist.x, uTwist.y, uShape.w) * ends;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vec3 vd = (viewMatrix * vec4(dir, 0.0)).xyz;
  // 手邊不要粗到擋畫面，遠處至少一個像素寬。
  float w = clamp(uTwist.w, max(0.0, -mv.z) * 0.0016, max(0.004, -mv.z * 0.012)) * 0.5;
  // 畫面中央 16° 內收成很淡的一條細線：鉤爪一定在準星附近，繩索不能讓中央變亮。
  float off = degrees(atan(length(mv.xy), max(1e-3, -mv.z)));
  vCalm = smoothstep(16.0, 27.0, off);
  w *= mix(0.4, 1.0, vCalm);
  mv.xyz += perp(cross(vd, mv.xyz), vec3(0.0, 1.0, 0.0)) * aRope.z * w;
  vRope = vec4(t, aRope.y, aRope.z, t * len);
  gl_Position = projectionMatrix * mv;
}
`;

const ROPE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uCore;
uniform vec4 uShape;
uniform float uTime;
uniform float uGlow;
varying vec4 vRope;
varying float vCalm;
void main() {
  float y = abs(vRope.z);
  // 光往鉤爪流；拉緊時整條一起亮。
  float flow = 0.72 + 0.28 * sin(vRope.w * 3.0 - uTime * 16.0 + vRope.y * 3.14159);
  vec3 c = mix(uColor, uCore, clamp((1.0 - vRope.y) * 0.85 + (1.0 - smoothstep(0.0, 0.7, y)) * 0.35, 0.0, 1.0));
  float k = uGlow * mix(0.75, 1.9, uShape.w) * mix(flow, 1.0, uShape.w);
  gl_FragColor = vec4(c * mix(min(k, 0.22), k, vCalm), (1.0 - smoothstep(0.55, 1.0, y)) * mix(0.32, 1.0, vCalm));
  #include <colorspace_fragment>
}
`;

const CLAW_VERTEX = /* glsl */ `
uniform float uOpen;
attribute vec4 aClaw; // 這一片的方向（xyz）與大小
varying vec3 vN;
void main() {
  // 每一片碎晶沿自己的方向伸長：收合時併成一束往前，展開時往外抓。
  float k = aClaw.w;
  vec3 fwd = vec3(0.0, 0.0, 1.0);
  vec3 axis = normalize(mix(fwd * 1.4 + aClaw.xyz * 0.35, aClaw.xyz * 1.3 - fwd * 0.55, uOpen) + vec3(1e-4, 0.0, 0.0));
  vec3 s = cross(axis, vec3(0.13, 0.97, 0.21));
  s = s / max(length(s), 1e-4);
  vec3 u = cross(axis, s);
  vec3 q = position * vec3(0.05, 0.05, 0.17) * k;
  vec3 p = s * q.x + u * q.y + axis * (q.z + 0.13 * k);
  vN = normalize((modelViewMatrix * vec4(s * normal.x + u * normal.y + axis * normal.z * 0.3, 0.0)).xyz + vec3(0.0, 0.0, 1e-4));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const CLAW_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uCore;
uniform float uGlow;
varying vec3 vN;
void main() {
  float f = clamp(vN.z, 0.0, 1.0);
  gl_FragColor = vec4(mix(uColor * 0.5, uCore, f * f) * uGlow * 0.4, 1.0);
  #include <colorspace_fragment>
}
`;

function ropeGeometry(segments: number): THREE.BufferGeometry {
  const n = segments + 1;
  const a = new Float32Array(n * 4 * 3);
  const idx: number[] = [];
  let o = 0;
  for (let strand = 0; strand < 2; strand++) {
    for (let i = 0; i < n; i++) {
      for (let s = -1; s <= 1; s += 2) {
        a[o++] = i / segments;
        a[o++] = strand;
        a[o++] = s;
      }
      if (i === segments) continue;
      const k = (strand * n + i) * 2;
      idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('aRope', new THREE.BufferAttribute(a, 3));
  // three 需要 position 決定頂點數；實際位置在著色器裡算。
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 4 * 3), 3));
  g.setIndex(idx);
  return g;
}

/** 五片展開的碎晶（一片往前、四片往外），合併成一個幾何。 */
function clawGeometry(): THREE.BufferGeometry {
  const shard = new THREE.OctahedronGeometry(1);
  const p = shard.getAttribute('position');
  const nm = shard.getAttribute('normal');
  const dirs: readonly (readonly [number, number, number, number])[] = [
    [0, 0, 1, 1.15],
    [0.9, 0.35, 0.2, 1],
    [-0.75, 0.6, 0.2, 0.9],
    [-0.45, -0.85, 0.2, 1.05],
    [0.6, -0.7, 0.2, 0.85],
  ];
  const n = p.count;
  const pos = new Float32Array(n * dirs.length * 3);
  const nor = new Float32Array(n * dirs.length * 3);
  const claw = new Float32Array(n * dirs.length * 4);
  dirs.forEach((d, j) => {
    pos.set(p.array as Float32Array, j * n * 3);
    nor.set(nm.array as Float32Array, j * n * 3);
    for (let i = 0; i < n; i++) claw.set(d, (j * n + i) * 4);
  });
  shard.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aClaw', new THREE.BufferAttribute(claw, 4));
  return g;
}

export interface GrappleRopeOptions {
  scene: THREE.Object3D;
  player: PlayerController;
  /** 手部位置依相機方向計算（相機位置與旋轉在 fx 階段之前已更新）。 */
  camera: THREE.Camera;
  panel?: DebugPanel;
  config?: GrappleRopeConfig;
  getBloomThreshold?: () => number;
}

export class GrappleRope implements GameSystem {
  readonly name = 'grappleRope';
  readonly order = SystemOrder.fx;
  readonly config: GrappleRopeConfig;
  readonly line: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly head: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** 張力 0..1（平滑後）。 */
  tension = 0;
  private points: Float32Array;
  private readonly hand = new THREE.Vector3();
  private readonly hook = new THREE.Vector3();
  private readonly shape: RopeShape = { amplitude: 0, waves: 0, phase: 0 };
  private readonly color = { value: new THREE.Color() };
  private readonly core = { value: new THREE.Color(0xfff3d0) };
  private readonly time = { value: 0 };
  private readonly glow = { value: 1 };
  private open = 0;

  constructor(private readonly options: GrappleRopeOptions) {
    this.config = options.config ?? GRAPPLE_ROPE_CONFIG;
    this.points = new Float32Array((this.config.segments + 1) * 3);
    this.color.value.setHex(this.config.color);
    const shared = { uColor: this.color, uCore: this.core, uGlow: this.glow, uTime: this.time };
    this.line = new THREE.Mesh(
      ropeGeometry(this.config.segments),
      new THREE.ShaderMaterial({
        ...{ name: 'fx:rope', vertexShader: ROPE_VERTEX, fragmentShader: ROPE_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false },
        uniforms: { ...shared, uA: { value: this.hand }, uB: { value: this.hook }, uShape: { value: new THREE.Vector4() }, uTwist: { value: new THREE.Vector4() } },
      }),
    );
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.line.name = 'grapple-rope';
    this.head = new THREE.Mesh(
      clawGeometry(),
      new THREE.ShaderMaterial({ ...{ name: 'fx:claw', vertexShader: CLAW_VERTEX, fragmentShader: CLAW_FRAGMENT, toneMapped: false }, uniforms: { ...shared, uOpen: { value: 0 } } }),
    );
    this.head.visible = false;
    this.head.frustumCulled = false;
    this.head.name = 'grapple-hook';
    options.scene.add(this.line, this.head);
    options.panel?.bindConfig(
      '移動/抓鉤繩索（視覺）',
      this.config,
      {
        segments: { label: '分段數', min: 4, max: 128, step: 1 },
        color: { label: '顏色', params: { view: 'color' } },
        handRight: { label: '手部 右', min: -1, max: 1, step: 0.01, description: 'm（相機座標）' },
        handDown: { label: '手部 下', min: -1, max: 1, step: 0.01 },
        handForward: { label: '手部 前', min: 0, max: 2, step: 0.01 },
        waveAmplitude: { label: '發射波振幅', min: 0, max: 2, step: 0.01, description: 'm' },
        waveCount: { label: '波數', min: 0, max: 12, step: 0.5 },
        straightenTime: { label: '拉直時間', min: 0, max: 1, step: 0.01, description: 's' },
        jitterAmplitude: { label: '抖動振幅', min: 0, max: 1, step: 0.01, description: 'm' },
        jitterFrequency: { label: '抖動頻率', min: 0, max: 30, step: 0.5, description: 'Hz' },
        jitterDecay: { label: '抖動衰減', min: 0, max: 30, step: 0.5, description: '1/s' },
        retractAmplitude: { label: '收回振幅', min: 0, max: 2, step: 0.01, description: 'm' },
        strandWidth: { label: '每股寬度', min: 0.005, max: 0.1, step: 0.001, description: 'm' },
        twistLoose: { label: '鬆弛時的纏繞半徑', min: 0, max: 0.3, step: 0.005, description: 'm' },
        twistTight: { label: '拉緊時的纏繞半徑', min: 0, max: 0.1, step: 0.002, description: 'm' },
        twistPerMeter: { label: '每公尺纏幾圈', min: 0, max: 4, step: 0.05 },
        glow: { label: '亮度', min: 0, max: 4, step: 0.05, description: '× Bloom 閾值' },
      },
      { onChange: (key) => this.applyConfig(key) },
    );
  }

  /** 繩索目前是否顯示（測試用）。 */
  get visible(): boolean {
    return this.line.visible;
  }

  /** 中心線的第 i 個點（測試用；和著色器同一個公式）。 */
  point(i: number, out: THREE.Vector3): THREE.Vector3 {
    ropePoints(this.points, this.config.segments, this.hand, this.hook, this.shape);
    return out.set(this.points[i * 3]!, this.points[i * 3 + 1]!, this.points[i * 3 + 2]!);
  }

  render(alpha: number, frame?: Readonly<FrameInfo>): void {
    const hook = this.options.player.abilities.hook;
    const show = hook.phase !== 'idle' && this.options.player.enabled;
    this.line.visible = show;
    this.head.visible = show;
    if (!show) {
      this.tension = 0;
      this.open = 0;
      return;
    }
    const cfg = this.config;
    const cam = this.options.camera;
    cam.updateMatrixWorld();
    this.hand.set(cfg.handRight, -cfg.handDown, -cfg.handForward);
    cam.localToWorld(this.hand);
    if (hook.phase === 'attached') this.hook.copy(hook.anchor);
    else this.hook.lerpVectors(hook.prevPosition, hook.position, alpha);
    ropeShape(hook.phase, hook.phaseTime, cfg, this.shape);
    const dt = frame?.dt ?? 0;
    this.time.value = (this.time.value + dt) % 1000;
    // 張力：離錨點的距離接近繩長時拉緊（飛行中半緊、收回時全鬆）。
    let want = hook.phase === 'flying' ? 0.35 : 0;
    if (hook.phase === 'attached') {
      const d = this.options.player.position.distanceTo(hook.anchor);
      want = 0.45 + 0.55 * Math.min(1, Math.max(0, (d / Math.max(0.5, hook.ropeLength) - 0.8) / 0.2));
    }
    this.tension = damp(this.tension, want, 14, dt);
    this.open = damp(this.open, hook.phase === 'attached' ? 1 : 0.12, 22, dt);
    const u = this.line.material.uniforms;
    // 剛射出時繩索很短、鉤爪就在鏡頭前：波幅與鉤爪大小隨距離放大，不蓋住畫面中央。
    const out = Math.min(1, this.hook.distanceTo(this.hand) / 9);
    (u.uShape!.value as THREE.Vector4).set(this.shape.amplitude * out, this.shape.waves, this.shape.phase, this.tension);
    (u.uTwist!.value as THREE.Vector4).set(cfg.twistLoose, cfg.twistTight, cfg.twistPerMeter, cfg.strandWidth);
    this.glow.value = cfg.glow * (this.options.getBloomThreshold?.() ?? 1);
    this.head.material.uniforms.uOpen!.value = this.open;
    this.head.position.copy(this.hook);
    this.head.scale.setScalar(Math.max(0.12, out));
    // 鉤爪的 +Z 朝飛行方向；附著時朝牆內。
    _dir.subVectors(this.hook, this.hand);
    if (hook.phase === 'attached') _dir.copy(hook.anchorNormal).negate();
    if (_dir.lengthSq() > 1e-8) this.head.quaternion.setFromUnitVectors(_forward, _dir.normalize());
  }

  dispose(): void {
    this.line.removeFromParent();
    this.head.removeFromParent();
    this.line.geometry.dispose();
    this.head.geometry.dispose();
    this.line.material.dispose();
    this.head.material.dispose();
  }

  /** 設定繩索與鉤爪顏色（色調檔 fx.ropeColor；晴空用較深的青色，在白牆與天空前看得到）。 */
  setColor(color: number): void {
    this.config.color = color;
    this.applyConfig('color');
  }

  private applyConfig(key: keyof GrappleRopeConfig): void {
    if (key === 'color') this.color.value.setHex(this.config.color);
    if (key === 'segments') {
      this.config.segments = Math.max(1, Math.round(this.config.segments));
      this.points = new Float32Array((this.config.segments + 1) * 3);
      this.line.geometry.dispose();
      this.line.geometry = ropeGeometry(this.config.segments);
    }
  }
}

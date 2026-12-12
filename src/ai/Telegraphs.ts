// 攻擊預警的外觀（M3-01）：一個 draw call 畫三種預警（GPU 實例化四邊形 + ShaderMaterial，正常混合 + 深色外緣，亮背景也看得清楚）。
//   ground  地面範圍標記：外圈 + 由中心向外填滿的進度圈（填滿 = 出手），貼地（略高於地面）。
//   charge  蓄力光：槍口的發光球，隨進度變大變亮，最後 20% 閃爍。
//   laser   雷射瞄準線：槍口 → 瞄準點的細光束；鎖定後變粗、變亮並閃爍（提示「現在閃」）。
// 每畫面由 EnemyManager 依各敵人 AttackRunner 的狀態重寫（插值後的位置），CPU 只寫有預警的實例。
// 顏色與大小在 TELEGRAPH_STYLE（調參面板「AI/預警外觀」）。
import * as THREE from 'three';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { FX_LOOK_UNIFORMS, GLSL_FX_RIM, InstancedAttributes, createQuadGeometry, writeColor } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';

export interface TelegraphStyle {
  /** 地面標記：外圈寬度（m）、底色不透明度、發光強度、離地高度（m）。 */
  groundRingWidth: number;
  groundFillAlpha: number;
  groundIntensity: number;
  groundLift: number;
  /** 蓄力光：最大半徑（m）與發光強度。 */
  chargeRadius: number;
  chargeIntensity: number;
  /** 雷射：寬度（m；鎖定後 × lockWidthMult）、發光強度、最長距離（m）。 */
  laserWidth: number;
  laserLockWidthMult: number;
  laserIntensity: number;
  laserRange: number;
  /** 最後這段比例閃爍（0 = 不閃）。 */
  flashFraction: number;
}

export const TELEGRAPH_STYLE: TelegraphStyle = {
  groundRingWidth: 0.22,
  groundFillAlpha: 0.22,
  groundIntensity: 2.2,
  groundLift: 0.04,
  chargeRadius: 0.55,
  chargeIntensity: 3,
  laserWidth: 0.05,
  laserLockWidthMult: 2.4,
  laserIntensity: 3.2,
  laserRange: 80,
  flashFraction: 0.2,
};

export const TELEGRAPH_PANEL: ConfigSchema<TelegraphStyle> = {
  groundRingWidth: { label: '地面外圈寬 m', min: 0.02, max: 1, step: 0.01 },
  groundFillAlpha: { label: '地面底色不透明度', min: 0, max: 1, step: 0.01 },
  groundIntensity: { label: '地面發光', min: 0, max: 8, step: 0.1 },
  groundLift: { label: '離地高度 m', min: 0, max: 0.3, step: 0.01 },
  chargeRadius: { label: '蓄力光半徑 m', min: 0.05, max: 2, step: 0.01 },
  chargeIntensity: { label: '蓄力光發光', min: 0, max: 10, step: 0.1 },
  laserWidth: { label: '雷射寬 m', min: 0.005, max: 0.5, step: 0.005 },
  laserLockWidthMult: { label: '鎖定後寬度倍率', min: 1, max: 6, step: 0.1 },
  laserIntensity: { label: '雷射發光', min: 0, max: 10, step: 0.1 },
  laserRange: { label: '雷射最長 m', min: 5, max: 200, step: 1 },
  flashFraction: { label: '最後閃爍比例', min: 0, max: 0.8, step: 0.01 },
};

const vertexShader = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
attribute vec4 aParams; // 模式（0 地面、1 蓄力光、2 雷射）、半徑或寬度、進度、閃爍
attribute vec3 aColor;
varying vec2 vUv;
varying vec4 vParams;
varying vec3 vColor;
void main() {
  vParams = aParams;
  vColor = aColor;
  vUv = position.xy;
  float mode = aParams.x;
  float r = aParams.y;
  if (mode < 0.5) {
    vec3 world = aA + vec3(position.x * r, 0.0, position.y * r);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  } else if (mode < 1.5) {
    vec4 mv = viewMatrix * vec4(aA, 1.0);
    mv.xy += position.xy * r;
    gl_Position = projectionMatrix * mv;
  } else {
    vec4 a = viewMatrix * vec4(aA, 1.0);
    vec4 b = viewMatrix * vec4(aB, 1.0);
    // 相機後方的端點拉回近平面前（避免投影翻轉）。
    if (a.z > -0.05) a.xyz = mix(a.xyz, b.xyz, clamp((a.z + 0.05) / max(a.z - b.z, 1e-4), 0.0, 1.0));
    if (b.z > -0.05) b.xyz = mix(b.xyz, a.xyz, clamp((b.z + 0.05) / max(b.z - a.z, 1e-4), 0.0, 1.0));
    float t = position.y * 0.5 + 0.5;
    vec4 p = mix(a, b, t);
    vec3 axis = b.xyz - a.xyz;
    vec3 side = normalize(cross(axis, -p.xyz));
    if (!(length(side) > 0.0)) side = vec3(1.0, 0.0, 0.0);
    p.xyz += side * position.x * r;
    gl_Position = projectionMatrix * p;
  }
}
`;

const fragmentShader = /* glsl */ `
varying vec2 vUv;
varying vec4 vParams;
varying vec3 vColor;
uniform float uRingWidth;
uniform float uFillAlpha;
${GLSL_FX_RIM}
void main() {
  float mode = vParams.x;
  float progress = vParams.z;
  float flash = vParams.w;
  vec3 hot = vColor * (1.0 + flash * 1.5);
  if (mode < 0.5) {
    float r = vParams.y;
    float d = length(vUv);
    if (d > 1.0) discard;
    float w = uRingWidth / max(r, 1e-3);
    float ring = smoothstep(1.0 - w, 1.0 - w * 0.5, d) * (1.0 - smoothstep(1.0 - w * 0.2, 1.0, d));
    float fill = d < progress ? uFillAlpha + 0.25 * smoothstep(progress - w, progress, d) : uFillAlpha * 0.35;
    float core = clamp(ring + fill, 0.0, 1.0);
    float rim = smoothstep(1.0 - w * 2.2, 1.0 - w, d) * (1.0 - smoothstep(0.98, 1.0, d));
    gl_FragColor = fxRim(hot, core, max(rim, core));
  } else if (mode < 1.5) {
    float d2 = dot(vUv, vUv);
    if (d2 > 1.0) discard;
    float core = exp(-d2 * 7.0) * (0.6 + progress) + exp(-d2 * 2.5) * 0.45;
    float rim = exp(-d2 * 1.4) * 0.9;
    gl_FragColor = fxRim(hot * (1.0 + exp(-d2 * 18.0) * 1.5), min(1.0, core), min(1.0, rim));
  } else {
    float x = abs(vUv.x);
    float core = exp(-x * x * 10.0) * (0.55 + 0.45 * progress);
    float rim = exp(-x * x * 2.5) * 0.8;
    gl_FragColor = fxRim(hot, min(1.0, core), min(1.0, rim));
  }
}
`;

const _c = new THREE.Color();

export class TelegraphVisuals {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly attrs: InstancedAttributes;
  count = 0;

  constructor(
    readonly capacity = 96,
    readonly style: TelegraphStyle = TELEGRAPH_STYLE,
  ) {
    const geometry = createQuadGeometry(false);
    this.attrs = new InstancedAttributes(geometry, capacity, { aA: 3, aB: 3, aParams: 4, aColor: 3 });
    this.material = new THREE.ShaderMaterial({
      name: 'ai:telegraph',
      vertexShader,
      fragmentShader,
      uniforms: { ...FX_LOOK_UNIFORMS, uRingWidth: { value: style.groundRingWidth }, uFillAlpha: { value: style.groundFillAlpha } },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'ai:telegraphs';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 7;
  }

  begin(): void {
    this.count = 0;
    this.material.uniforms.uRingWidth!.value = this.style.groundRingWidth;
    this.material.uniforms.uFillAlpha!.value = this.style.groundFillAlpha;
  }

  /** 閃爍值：最後 flashFraction 的進度以 12 Hz 閃。 */
  flashAt(progress: number, time: number): number {
    const f = this.style.flashFraction;
    if (!(f > 0) || progress < 1 - f) return 0;
    return Math.sin(time * Math.PI * 2 * 12) > 0 ? 1 : 0;
  }

  private write(mode: number, a: Readonly<Vec3Like>, b: Readonly<Vec3Like> | null, size: number, progress: number, flash: number, color: number, intensity: number): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    const A = this.attrs.array('aA');
    const B = this.attrs.array('aB');
    const P = this.attrs.array('aParams');
    const C = this.attrs.array('aColor');
    A[i * 3] = a.x;
    A[i * 3 + 1] = a.y;
    A[i * 3 + 2] = a.z;
    B[i * 3] = b ? b.x : a.x;
    B[i * 3 + 1] = b ? b.y : a.y;
    B[i * 3 + 2] = b ? b.z : a.z;
    P[i * 4] = mode;
    P[i * 4 + 1] = size;
    P[i * 4 + 2] = progress;
    P[i * 4 + 3] = flash;
    _c.setHex(color);
    writeColor(C, i * 3, _c, intensity);
    this.attrs.touch(i);
  }

  /** 地面範圍標記（center 為地面高度）。 */
  ground(center: Readonly<Vec3Like>, radius: number, progress: number, color: number, time: number): void {
    const c = this.tmp;
    c.x = center.x;
    c.y = center.y + this.style.groundLift;
    c.z = center.z;
    this.write(0, c, null, radius, progress, this.flashAt(progress, time), color, this.style.groundIntensity);
  }
  private readonly tmp: Vec3Like = { x: 0, y: 0, z: 0 };

  /** 蓄力光。 */
  charge(pos: Readonly<Vec3Like>, progress: number, color: number, time: number, scale = 1): void {
    const r = this.style.chargeRadius * scale * (0.35 + 0.65 * progress);
    this.write(1, pos, null, r, progress, this.flashAt(progress, time), color, this.style.chargeIntensity);
  }

  /** 雷射瞄準線（widthMult：遭遇戰的生成光柱較粗，M3-03）。 */
  laser(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, progress: number, locked: boolean, color: number, time: number, widthMult = 1): void {
    const s = this.style;
    const w = s.laserWidth * (locked ? s.laserLockWidthMult : 1) * widthMult;
    this.write(2, from, to, w, progress, locked ? this.flashAt(1, time) : 0, color, s.laserIntensity * (locked ? 1.4 : 1));
  }

  end(): void {
    this.attrs.flush();
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.count;
    this.mesh.visible = this.count > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

// 精英的外觀（M3-03）：一個 draw call（實例化四邊形 + ShaderMaterial，正常混合）畫兩種東西：
//   ring   色環：面向相機、圍住身體的圓環，依詞綴分成 1–3 段（每段一個詞綴色、段間留缺口），內外都有深色外緣
//          （亮背景、白牆與天空前也看得出輪廓）；緩慢旋轉。狂暴時脈動、反射護盾展開前閃爍。
//   shell  反射護盾：展開中畫一個面向相機的「球殼」圓盤（邊緣亮、內部淡、六角格），展開前預警時淡淡閃爍。
// 發光色的強度依 M2-00 定標（calibratedGlow：亮度 ≥ GLOW_TARGET = Bloom 閾值 2 倍）；深色外緣 alpha 固定，夜間也有。
// 名牌在 elites/EliteNameplates.ts（DOM）。
import * as THREE from 'three';
import type { Enemy } from '@/ai/Enemy';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { FX_LOOK_UNIFORMS, InstancedAttributes, createQuadGeometry, writeColor } from '@/fx/instanced';
import { calibratedGlow } from '@/world/LookProfile';
import { ELITE_AFFIXES } from '@/elites/EliteAffixes';
import type { Vec3Like } from '@/physics/Physics';

export interface EliteVisualStyle {
  /** 色環半徑 = 身體半徑 × radiusMult + radiusAdd（m）。 */
  radiusMult: number;
  radiusAdd: number;
  /** 環寬（佔半徑的比例）、深色外緣寬（比例）、段間缺口（比例 0..0.5）。 */
  width: number;
  rimWidth: number;
  gap: number;
  /** 發光強度下限（實際 = max(這個值, 定標強度)）。 */
  intensity: number;
  /** 深色外緣的顏色與不透明度。 */
  rimColor: number;
  rimAlpha: number;
  /** 旋轉速度（圈／秒）。 */
  spin: number;
  /** 反射護盾的不透明度。 */
  shellOpacity: number;
  /** 超過這個距離不畫（m）。 */
  maxDistance: number;
}

export const ELITE_VISUAL_STYLE: EliteVisualStyle = {
  radiusMult: 1.05,
  radiusAdd: 0.45,
  width: 0.13,
  rimWidth: 0.07,
  gap: 0.06,
  intensity: 2.4,
  rimColor: 0x0b1118,
  rimAlpha: 0.9,
  spin: 0.08,
  shellOpacity: 0.55,
  maxDistance: 90,
};

export const ELITE_VISUAL_PANEL: ConfigSchema<EliteVisualStyle> = {
  radiusMult: { label: '色環半徑（× 身體半徑）', min: 0.5, max: 4, step: 0.05 },
  radiusAdd: { label: '色環半徑加值 m', min: 0, max: 3, step: 0.05 },
  width: { label: '環寬比例', min: 0.02, max: 0.4, step: 0.01 },
  rimWidth: { label: '深色外緣寬', min: 0, max: 0.3, step: 0.01 },
  gap: { label: '段間缺口', min: 0, max: 0.4, step: 0.01 },
  intensity: { label: '發光強度下限', min: 0, max: 10, step: 0.1 },
  rimAlpha: { label: '深色外緣不透明度', min: 0, max: 1, step: 0.01 },
  spin: { label: '旋轉（圈／秒）', min: 0, max: 1, step: 0.01 },
  shellOpacity: { label: '反射護盾不透明度', min: 0, max: 1, step: 0.01 },
  maxDistance: { label: '最遠顯示距離 m', min: 10, max: 300, step: 5 },
};

const vertexShader = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aParams; // 半徑、段數（+10 = 反射護盾）、脈動、閃爍
attribute vec3 aColA;
attribute vec3 aColB;
attribute vec3 aColC;
varying vec2 vUv;
varying vec4 vParams;
varying vec3 vA;
varying vec3 vB;
varying vec3 vC;
void main() {
  vUv = position.xy;
  vParams = aParams;
  vA = aColA;
  vB = aColB;
  vC = aColC;
  vec4 mv = viewMatrix * vec4(aCenter, 1.0);
  mv.xy += position.xy * aParams.x;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
uniform float uWidth;
uniform float uRimWidth;
uniform float uGap;
uniform vec3 uRimColor;
uniform float uRimAlpha;
uniform float uTime;
uniform float uSpin;
uniform float uShellOpacity;
varying vec2 vUv;
varying vec4 vParams;
varying vec3 vA;
varying vec3 vB;
varying vec3 vC;
void main() {
  float d = length(vUv);
  if (d > 1.0) discard;
  float mode = vParams.y;
  float pulse = vParams.z;
  float flash = vParams.w;
  if (mode >= 9.5) {
    // 反射護盾：邊緣亮、內部淡；六角格（三組平行線）緩慢流動。
    float rim = smoothstep(0.55, 0.97, d) * (1.0 - smoothstep(0.97, 1.0, d));
    vec2 p = vUv * 6.0;
    float l1 = abs(fract(p.x + uTime * 0.2) - 0.5);
    float l2 = abs(fract(dot(p, vec2(0.5, 0.866)) - uTime * 0.15) - 0.5);
    float l3 = abs(fract(dot(p, vec2(-0.5, 0.866))) - 0.5);
    float hex = smoothstep(0.44, 0.5, max(l1, max(l2, l3)));
    float a = clamp(rim * 0.9 + hex * 0.22 + 0.05, 0.0, 1.0) * uShellOpacity * (0.4 + 0.6 * pulse);
    float darkEdge = smoothstep(0.93, 0.98, d) * (1.0 - smoothstep(0.99, 1.0, d));
    vec3 col = mix(vA * 0.3, vA * (1.0 + flash), clamp(rim + hex * 0.5, 0.0, 1.0));
    col = mix(col, uRimColor, darkEdge * 0.8);
    gl_FragColor = vec4(col, max(a, darkEdge * uRimAlpha * 0.7 * pulse));
    return;
  }
  float n = max(1.0, mode);
  float outer = 1.0 - uRimWidth;
  float inner = outer - uWidth;
  float core = smoothstep(inner - 0.015, inner + 0.015, d) * (1.0 - smoothstep(outer - 0.015, outer + 0.015, d));
  float band = smoothstep(inner - uRimWidth - 0.01, inner - uRimWidth + 0.01, d) * (1.0 - smoothstep(1.0 - 0.02, 1.0, d));
  float ang = fract(atan(vUv.y, vUv.x) / 6.2831853 + 0.25 + uTime * uSpin);
  float s = ang * n;
  float seg = floor(s);
  float f = fract(s);
  float gapMask = smoothstep(0.0, uGap * 0.5, f) * (1.0 - smoothstep(1.0 - uGap * 0.5, 1.0, f));
  if (n < 1.5) gapMask = 1.0;
  core *= gapMask;
  vec3 col = seg < 0.5 ? vA : (seg < 1.5 ? vB : vC);
  vec3 hot = col * pulse * (1.0 + flash * 1.2);
  float a = max(core, band * uRimAlpha);
  float k = a > 1e-4 ? clamp(core / a, 0.0, 1.0) : 0.0;
  gl_FragColor = vec4(mix(uRimColor, hot, k), a);
}
`;

const _c = new THREE.Color();
const ZERO: Vec3Like = { x: 0, y: 0, z: 0 };

export class EliteVisuals {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly attrs: InstancedAttributes;
  count = 0;
  /** 監看：畫了幾個色環、幾個反射護盾。 */
  readonly drawn = { rings: 0, shells: 0 };
  private readonly center: Vec3Like = { x: 0, y: 0, z: 0 };

  constructor(
    readonly capacity = 64,
    readonly style: EliteVisualStyle = ELITE_VISUAL_STYLE,
  ) {
    const geometry = createQuadGeometry(false);
    this.attrs = new InstancedAttributes(geometry, capacity, { aCenter: 3, aParams: 4, aColA: 3, aColB: 3, aColC: 3 });
    this.material = new THREE.ShaderMaterial({
      name: 'elite:ring',
      vertexShader,
      fragmentShader,
      uniforms: {
        uWidth: { value: style.width },
        uRimWidth: { value: style.rimWidth },
        uGap: { value: style.gap },
        uRimColor: { value: new THREE.Color(style.rimColor) },
        uRimAlpha: { value: style.rimAlpha },
        uTime: { value: 0 },
        uSpin: { value: style.spin },
        uShellOpacity: { value: style.shellOpacity },
      },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'elite:rings';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
  }

  /** 預熱：畫一個實例（載入時，讓著色器先編譯）。 */
  warmup(at: Readonly<Vec3Like>): void {
    this.count = 0;
    this.writeRing(at, 1, 1, 1, 0, 0xffffff, 0xffffff, 0xffffff);
    this.end();
  }

  endWarmup(): void {
    this.count = 0;
    this.end();
  }

  /** 每畫面：依插值位置寫入所有存活精英的色環與反射護盾。 */
  render(enemies: readonly Enemy[], alpha: number, time: number, camera: Readonly<Vec3Like> = ZERO): void {
    const st = this.style;
    const u = this.material.uniforms;
    u.uWidth!.value = st.width;
    u.uRimWidth!.value = st.rimWidth;
    u.uGap!.value = st.gap;
    (u.uRimColor!.value as THREE.Color).setHex(st.rimColor);
    u.uRimAlpha!.value = st.rimAlpha;
    u.uTime!.value = time;
    u.uSpin!.value = st.spin;
    u.uShellOpacity!.value = st.shellOpacity;
    this.count = 0;
    this.drawn.rings = 0;
    this.drawn.shells = 0;
    for (const e of enemies) {
      const el = e.elite;
      if (!el || !e.alive) continue;
      const lp = e.loco.previous;
      const p = e.loco.position;
      const c = this.center;
      c.x = lp.x + (p.x - lp.x) * alpha;
      c.y = lp.y + (p.y - lp.y) * alpha + e.def.movement.centerY * e.sizeScale;
      c.z = lp.z + (p.z - lp.z) * alpha;
      if (Math.hypot(c.x - camera.x, c.z - camera.z) > st.maxDistance) continue;
      const m = e.def.movement;
      const body = e.flying ? m.radius * 1.2 : Math.max(m.radius, m.height * 0.55);
      const radius = (body * st.radiusMult + st.radiusAdd) * e.sizeScale;
      const ids = el.affixes;
      const a = ELITE_AFFIXES[ids[0]!].color;
      const b = ids[1] ? ELITE_AFFIXES[ids[1]].color : a;
      const cc = ids[2] ? ELITE_AFFIXES[ids[2]].color : b;
      let pulse = 1;
      if (el.berserk) pulse = 1.15 + 0.35 * Math.sin(time * Math.PI * 2 * 3);
      const flash = el.reflect === 'warn' ? (FX_LOOK_UNIFORMS.uFlicker.value < 1 || Math.sin(time * Math.PI * 2 * 10) > 0 ? 1 : 0) : 0;
      this.writeRing(c, radius, ids.length, pulse, flash, a, b, cc);
      this.drawn.rings++;
      if (el.reflect === 'on' || el.reflect === 'warn') {
        const col = ELITE_AFFIXES.reflect.color;
        const shellR = radius * 0.92;
        const k = el.reflect === 'on' ? 1 : 0.35 + 0.3 * flash;
        this.writeShell(c, shellR, k, el.reflect === 'on' ? 0.3 : 0, col);
        this.drawn.shells++;
      }
    }
    this.end();
  }

  private writeRing(c: Readonly<Vec3Like>, radius: number, n: number, pulse: number, flash: number, a: number, b: number, cc: number): void {
    this.write(c, radius, Math.max(1, Math.min(3, n)), pulse, flash, a, b, cc);
  }

  private writeShell(c: Readonly<Vec3Like>, radius: number, pulse: number, flash: number, color: number): void {
    this.write(c, radius, 10, pulse, flash, color, color, color);
  }

  private write(c: Readonly<Vec3Like>, radius: number, mode: number, pulse: number, flash: number, a: number, b: number, cc: number): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    const C = this.attrs.array('aCenter');
    const P = this.attrs.array('aParams');
    C[i * 3] = c.x;
    C[i * 3 + 1] = c.y;
    C[i * 3 + 2] = c.z;
    P[i * 4] = radius;
    P[i * 4 + 1] = mode;
    P[i * 4 + 2] = pulse;
    P[i * 4 + 3] = flash;
    const k = this.style.intensity;
    _c.setHex(a);
    writeColor(this.attrs.array('aColA'), i * 3, _c, calibratedGlow(a, k));
    _c.setHex(b);
    writeColor(this.attrs.array('aColB'), i * 3, _c, calibratedGlow(b, k));
    _c.setHex(cc);
    writeColor(this.attrs.array('aColC'), i * 3, _c, calibratedGlow(cc, k));
    this.attrs.touch(i);
  }

  private end(): void {
    this.attrs.flush();
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.count;
    this.mesh.visible = this.count > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

// 扭曲（M7-03，高與極致）：技能與熱源把「往哪個方向推、推多少」畫進一張低解析度緩衝，合成時偏移取樣（WorldEffects）。
// - 緩衝：RG = 畫面方向（128 = 不動）、B = 敵方預警的範圍（扭曲在這裡歸零，也不能把預警的像素拉到別處，P0 的位置永遠正確）。
// - 兩種寫法：pulse() 是會自己結束的衝擊環（爆炸、Boss 轉階段）；addSource() 註冊的函式每畫面以 lens()／heat()／border() 寫入
//   持續中的來源（奇點、熔融表面、時間緩流）。固定容量，超過的略過；沒有任何來源時整個步驟不執行。
// - 「減少動態」開啟時由 WorldEffects 關閉。
import * as THREE from 'three';
import { createQuadGeometry, InstancedAttributes } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';

export const DISTORTION_CAPACITY = 48;
const PULSES = 24;

/** 衝擊環 0、透鏡（往中心吸）1、熱氣 2、畫面邊緣 3。 */
type Kind = 0 | 1 | 2 | 3;

const VERTEX = /* glsl */ `
attribute vec4 aPos;    // 中心、種類
attribute vec4 aShape;  // 半寬、半高、強度、進度
varying vec2 vLocal;
varying vec4 vShape;
varying float vKind;
varying float vDist;
void main() {
  vLocal = position.xy;
  vShape = aShape;
  vKind = aPos.w;
  if ( aPos.w > 2.5 ) {
    vDist = 0.0;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
    return;
  }
  vec4 mv = viewMatrix * vec4( aPos.xyz, 1.0 );
  if ( aPos.w > 1.5 ) {
    // 熱氣：直立的面，只繞垂直軸轉向鏡頭。
    vec3 up = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
    vec3 side = normalize( cross( up, - mv.xyz ) );
    mv.xyz += side * position.x * aShape.x + up * ( position.y * 0.5 + 0.5 ) * aShape.y;
  } else {
    mv.xy += position.xy * aShape.xy;
    // 往鏡頭移半個半徑，貼著牆或地面的爆炸不會被切掉一半。
    mv.z += min( aShape.x * 0.5, max( 0.0, - mv.z - 0.5 ) );
  }
  vDist = - mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
varying vec2 vLocal;
varying vec4 vShape;
varying float vKind;
varying float vDist;
uniform highp sampler2D tLinear;
uniform float uTime;
uniform vec2 uBuffer;
void main() {
  vec2 dir = vec2( 0.0 );
  float r = length( vLocal );
  vec2 n = r > 1e-3 ? vLocal / r : vec2( 0.0 );
  if ( vKind < 0.5 ) {
    float t = vShape.w;
    float front = 0.25 + 0.72 * ( 1.0 - ( 1.0 - t ) * ( 1.0 - t ) );
    float ring = ( r - front ) / 0.16;
    dir = - n * exp( - ring * ring ) * ( 1.0 - t );
  } else if ( vKind < 1.5 ) {
    dir = n * smoothstep( 1.0, 0.25, r ) * smoothstep( 0.0, 0.18, r );
  } else if ( vKind < 2.5 ) {
    float h = vLocal.y * 0.5 + 0.5;
    float fade = ( 1.0 - h ) * smoothstep( 0.0, 0.08, h ) * ( 1.0 - vLocal.x * vLocal.x );
    float x = vLocal.x * vShape.x;
    float y = h * vShape.y;
    dir = vec2( sin( x * 5.0 + y * 7.0 - uTime * 6.0 ) + sin( x * 11.0 - y * 9.0 + uTime * 4.3 ), cos( x * 7.0 - y * 5.0 + uTime * 5.1 ) ) * 0.45 * fade;
  } else {
    float edge = smoothstep( 0.72, 1.25, r );
    dir = n * edge * ( 0.75 + 0.25 * sin( atan( vLocal.y, vLocal.x ) * 9.0 + uTime * 2.4 ) );
  }
  if ( vKind < 2.5 ) {
    float scene = textureLod( tLinear, gl_FragCoord.xy / uBuffer, 0.0 ).r;
    dir *= clamp( ( scene - vDist ) * 2.0 + 0.5, 0.0, 1.0 ) * smoothstep( 0.3, 1.5, vDist );
  }
  dir *= vShape.z;
  float a = clamp( length( dir ), 0.0, 1.0 );
  if ( a < 0.01 ) discard;
  // 以覆蓋率混合：重疊的來源取較強的，不會加到超過上限。
  gl_FragColor = vec4( ( dir / a * 127.0 + 128.0 ) / 255.0, 0.0, a );
}
`;

const MASK_FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying vec4 vParams;
void main() {
  if ( vParams.x < 1.5 && dot( vUv, vUv ) > 1.0 ) discard;
  gl_FragColor = vec4( 128.0 / 255.0, 128.0 / 255.0, 1.0, 1.0 );
}
`;

interface Pulse {
  x: number;
  y: number;
  z: number;
  radius: number;
  strength: number;
  age: number;
  life: number;
}

/** 每畫面寫入持續中的來源。 */
export type DistortionSource = (field: DistortionField) => void;

export class DistortionField {
  readonly scene = new THREE.Scene();
  /** 敵方預警的遮罩（與預警共用幾何，畫在扭曲之後）。 */
  readonly maskScene = new THREE.Scene();
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  count = 0;
  time = 0;
  private readonly attrs: InstancedAttributes;
  private readonly pulses: Pulse[] = [];
  private readonly sources: DistortionSource[] = [];
  private readonly masks: { mesh: THREE.Mesh; source: THREE.Mesh }[] = [];

  constructor(readonly capacity = DISTORTION_CAPACITY) {
    const geo = createQuadGeometry(false);
    this.attrs = new InstancedAttributes(geo, capacity, { aPos: 4, aShape: 4 });
    const material = new THREE.ShaderMaterial({
      name: 'fx:distortion',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { tLinear: { value: null }, uTime: { value: 0 }, uBuffer: { value: new THREE.Vector2(1, 1) } },
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'fx:distortion';
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    for (let i = 0; i < PULSES; i++) this.pulses.push({ x: 0, y: 0, z: 0, radius: 0, strength: 0, age: 1, life: 0 });
  }

  /** 註冊每畫面的來源；回傳取消函式。 */
  addSource(fn: DistortionSource): () => void {
    this.sources.push(fn);
    return () => {
      const i = this.sources.indexOf(fn);
      if (i >= 0) this.sources.splice(i, 1);
    };
  }

  /**
   * 註冊敵方預警的網格（實例化四邊形，頂點著色器要輸出 vUv 與 vParams，例如 ai/Telegraphs.ts）：
   * 用同一份幾何與頂點著色器另畫一次到遮罩通道。
   */
  protect(source: THREE.Mesh): void {
    const src = source.material as THREE.ShaderMaterial;
    const material = new THREE.ShaderMaterial({
      name: 'fx:distortionMask',
      vertexShader: src.vertexShader,
      fragmentShader: MASK_FRAGMENT,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const mesh = new THREE.Mesh(source.geometry, material);
    mesh.name = 'fx:distortionMask';
    mesh.frustumCulled = false;
    this.maskScene.add(mesh);
    this.masks.push({ mesh, source });
  }

  /** 衝擊環：由中心往外擴散，life 秒後結束。滿了時取代剩下最少的。 */
  pulse(p: Readonly<Vec3Like>, radius: number, strength = 1, life = 0.45): void {
    if (!(radius > 0) || !(life > 0)) return;
    let slot = this.pulses[0]!;
    for (const q of this.pulses) if (q.life - q.age < slot.life - slot.age) slot = q;
    Object.assign(slot, { x: p.x, y: p.y, z: p.z, radius, strength, life, age: 0 });
  }

  private write(kind: Kind, p: Readonly<Vec3Like>, w: number, h: number, strength: number, t = 0): void {
    if (this.count >= this.capacity || !(strength > 0)) return;
    const i = this.count++;
    const P = this.attrs.array('aPos');
    const S = this.attrs.array('aShape');
    P[i * 4] = p.x;
    P[i * 4 + 1] = p.y;
    P[i * 4 + 2] = p.z;
    P[i * 4 + 3] = kind;
    S[i * 4] = w;
    S[i * 4 + 1] = h;
    S[i * 4 + 2] = Math.min(1, strength);
    S[i * 4 + 3] = t;
    this.attrs.touch(i);
  }

  /** 透鏡：半徑內的背景往中心彎（奇點）。只在 addSource 的函式裡呼叫。 */
  lens(center: Readonly<Vec3Like>, radius: number, strength: number): void {
    this.write(1, center, radius, radius, strength);
  }

  /** 熱氣：以 base 為底邊中心、寬 2 × halfWidth、高 height 的直立區域。 */
  heat(base: Readonly<Vec3Like>, halfWidth: number, height: number, strength: number): void {
    this.write(2, base, halfWidth, height, strength);
  }

  /** 畫面邊緣（時間緩流）。 */
  border(strength: number): void {
    this.write(3, ORIGIN, 1, 1, strength);
  }

  /** 收集這一畫面的來源；回傳數量（0 = 不用畫）。 */
  update(dt: number): number {
    this.time += Math.max(0, dt);
    this.count = 0;
    for (const p of this.pulses) {
      if (p.age >= p.life) continue;
      p.age += Math.max(0, dt);
      if (p.age < p.life) this.write(0, p, p.radius, p.radius, p.strength, p.age / p.life);
    }
    for (const s of this.sources) s(this);
    this.attrs.flush();
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.material.uniforms.uTime!.value = this.time % 600;
    let any = false;
    for (const m of this.masks) {
      m.mesh.visible = m.source.visible;
      any ||= m.mesh.visible;
    }
    this.maskScene.visible = any;
    return this.count;
  }

  clear(): void {
    for (const p of this.pulses) p.age = p.life;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    for (const m of this.masks) (m.mesh.material as THREE.Material).dispose();
  }
}

const ORIGIN: Vec3Like = { x: 0, y: 0, z: 0 };

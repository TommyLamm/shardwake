// 光束面片（M7-03，高畫質；M7-04 起極致也疊在光線步進上）：在關卡標記的開口（LevelData.lightGaps，M7-04 的構件會輸出）放 2–4 片沿太陽光方向交叉的漸層面片，
// 畫進半解析度的光照緩衝（WorldEffects 的 G 通道），合成時和極致的光線步進走同一條路。
// - 寬度 = 開口在垂直光線方向上的投影，方向跟著太陽；貼近表面、貼近鏡頭與側面對著鏡頭時淡出。
// - 固定容量的實例化網格，一個 draw call；沒有開口時不畫。
import * as THREE from 'three';
import { InstancedAttributes } from '@/fx/instanced';
import type { LightGap } from '@/world/LevelData';

const VERTEX = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aGap;   // 半寬、半深、水平旋轉 cos、sin
attribute vec4 aBeam;  // 面片角度、長度、強度、亂數
uniform vec3 uSunRay;
varying vec2 vBeam;
varying float vStrength;
varying float vDist;
varying float vSeed;
varying float vLen;
void main() {
  vec3 L = uSunRay;
  vec3 U = normalize( cross( L, abs( L.y ) > 0.99 ? vec3( 1.0, 0.0, 0.0 ) : vec3( 0.0, 1.0, 0.0 ) ) );
  vec3 V = cross( U, L );
  vec3 S = cos( aBeam.x ) * U + sin( aBeam.x ) * V;
  vec3 gx = vec3( aGap.z, 0.0, - aGap.w );
  vec3 gz = vec3( aGap.w, 0.0, aGap.z );
  float w = abs( dot( S, gx ) ) * aGap.x + abs( dot( S, gz ) ) * aGap.y;
  float t = position.y * 0.5 + 0.5;
  vec3 p = aPos + L * ( t * aBeam.y ) + S * ( position.x * w * ( 1.0 + 0.12 * t ) );
  vec3 N = cross( S, L );
  float facing = abs( dot( normalize( p - cameraPosition ), N ) );
  vBeam = vec2( position.x, t );
  vStrength = aBeam.z * smoothstep( 0.08, 0.55, facing );
  vSeed = aBeam.w;
  vLen = aBeam.y;
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  vDist = - mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
varying vec2 vBeam;
varying float vStrength;
varying float vDist;
varying float vSeed;
varying float vLen;
uniform highp sampler2D tLinear;
uniform vec4 uBeam; // 強度、柔邊距離、時間、浮塵（0 = 沒有，交戰中減半）
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
// 緩慢往上飄的浮塵：每格最多一顆，亮度忽明忽暗；太遠時小於一個像素，直接淡掉。
float motes( vec2 p, float dist ) {
  float fade = smoothstep( 30.0, 8.0, dist );
  if ( uBeam.w * fade <= 0.0 ) return 0.0;
  p.y += uBeam.z * 0.12;
  vec2 c = floor( p );
  float h = hash( c + vSeed * 31.0 );
  if ( h > 0.3 ) return 0.0;
  vec2 o = 0.5 + 0.3 * sin( vec2( h * 91.0, h * 57.0 ) + uBeam.z * vec2( 0.5, 0.37 ) );
  float d = length( ( fract( p ) - o ) * vec2( 1.0, 0.8 ) );
  return uBeam.w * fade * smoothstep( 0.075, 0.02, d ) * ( 0.55 + 0.45 * sin( uBeam.z * 1.3 + h * 200.0 ) );
}
void main() {
  float x = vBeam.x;
  float edge = 1.0 - x * x;
  edge *= edge;
  // 沿光線方向的細條與緩慢飄動的塵粒。
  float streak = 0.72 + 0.28 * sin( x * 9.0 + vSeed * 6.28 + sin( x * 23.0 + vSeed * 17.0 ) * 1.3 );
  float dust = 0.86 + 0.14 * sin( vBeam.y * vLen * 0.55 - uBeam.z * 0.25 + x * 4.0 + vSeed * 9.0 );
  float along = smoothstep( 0.0, 0.05, vBeam.y ) * pow( 1.0 - vBeam.y, 0.8 );
  float scene = texelFetch( tLinear, ivec2( gl_FragCoord.xy ), 0 ).r;
  float soft = clamp( ( scene - vDist ) / max( 0.05, uBeam.y ), 0.0, 1.0 );
  float near = smoothstep( 0.4, 3.0, vDist );
  float mote = motes( vec2( x * 7.0, vBeam.y * vLen * 1.6 ), vDist );
  gl_FragColor = vec4( 0.0, vStrength * uBeam.x * edge * ( streak * dust + mote * 2.2 ) * along * soft * near, 0.0, 1.0 );
}
`;

export const MAX_BEAM_PLANES = 192;

/** 一個開口放幾片：越大越多（2–4）。 */
export function beamPlanes(gap: Pick<LightGap, 'size'>): number {
  const s = Math.max(gap.size[0], gap.size[1]);
  return s < 1.5 ? 2 : s < 5 ? 3 : 4;
}

export class LightBeams {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly scene = new THREE.Scene();
  private readonly attrs: InstancedAttributes;
  count = 0;

  constructor(readonly capacity = MAX_BEAM_PLANES) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.attrs = new InstancedAttributes(geo, capacity, { aPos: 3, aGap: 4, aBeam: 4 });
    const material = new THREE.ShaderMaterial({
      name: 'fx:beams',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uSunRay: { value: new THREE.Vector3(0, -1, 0) }, tLinear: { value: null }, uBeam: { value: new THREE.Vector4() } },
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'fx:beams';
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    geo.instanceCount = 0;
  }

  /** 換關卡時設定全部開口（超過容量的不畫）。 */
  setGaps(gaps: readonly LightGap[]): void {
    this.count = 0;
    const P = this.attrs.array('aPos');
    const G = this.attrs.array('aGap');
    const B = this.attrs.array('aBeam');
    gaps.forEach((g, gi) => {
      const n = beamPlanes(g);
      if (this.count + n > this.capacity) return;
      const yaw = THREE.MathUtils.degToRad(g.yaw ?? 0);
      for (let k = 0; k < n; k++) {
        const i = this.count++;
        P.set(g.pos, i * 3);
        G.set([g.size[0] / 2, g.size[1] / 2, Math.cos(yaw), Math.sin(yaw)], i * 4);
        B.set([(k * Math.PI) / n, g.length ?? 12, (g.strength ?? 1) / Math.sqrt(n), ((gi * 7 + k * 3) % 11) / 11], i * 4);
        this.attrs.touch(i);
      }
    });
    this.attrs.flush();
    this.mesh.geometry.instanceCount = this.count;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

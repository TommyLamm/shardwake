// 分劃鏡片材質（M6-02）：半透明鍍膜玻璃 + 準直分劃。
//
// 分劃以「視線方向與槍的前方的夾角（度）」計算，不是貼在鏡片表面：槍身擺動時分劃跟著槍口方向移動，眼睛偏移時不會有視差。
// 所有樣式共用同一個著色器程式（uStyle 選樣式），不增加著色器編譯。顏色為 HDR（強度 > 1 → 微量泛光），外圍加一圈暗邊，
// 在亮的天空或地板前也看得到。
import * as THREE from 'three';
import { RETICLE_STYLES, type ReticleDef } from '@/weapons/weaponOptics';

export interface ReticleConfig {
  /** 分劃亮度。 */
  intensity: number;
  /** 鏡片鍍膜的不透明度與邊緣加深。 */
  tint: number;
  edgeTint: number;
  /** 分劃整體大小倍率。 */
  scale: number;
}

export const RETICLE_CONFIG: ReticleConfig = { intensity: 1.35, tint: 0.05, edgeTint: 0.3, scale: 1 };

const VERTEX = /* glsl */ `
varying vec2 vPane;
varying vec3 vRay;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vFwd;
void main() {
  vPane = uv;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vRay = mv.xyz;
  vRight = normalize( ( modelViewMatrix * vec4( 1.0, 0.0, 0.0, 0.0 ) ).xyz );
  vUp = normalize( ( modelViewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
  vFwd = normalize( ( modelViewMatrix * vec4( 0.0, 0.0, -1.0, 0.0 ) ).xyz );
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
uniform int uStyle;
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTint;
uniform float uEdgeTint;
uniform float uScale;
varying vec2 vPane;
varying vec3 vRay;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vFwd;

float seg( vec2 p, vec2 a, vec2 b ) {
  vec2 pa = p - a, ba = b - a;
  return length( pa - ba * clamp( dot( pa, ba ) / dot( ba, ba ), 0.0, 1.0 ) );
}
// 圓弧：以 dir 為中心、半張角 half 的弧段（gap 之外回傳大值）。
float arcs( vec2 p, float r, float count, float phase, float fill ) {
  float a = atan( p.y, p.x ) / 6.2831853 * count + phase;
  float k = abs( fract( a ) - 0.5 ) * 2.0;
  float d = abs( length( p ) - r );
  return k < fill ? d : 1e3;
}
float sdf( vec2 p ) {
  vec2 q = vec2( abs( p.x ), p.y );
  float dotD = length( p );
  if ( uStyle == 0 ) {
    float d = min( dotD - 0.155, arcs( p, 1.55, 4.0, 0.0, 0.76 ) - 0.085 );
    d = min( d, seg( q, vec2( 1.55, 0.0 ), vec2( 2.0, 0.0 ) ) - 0.085 );
    return min( d, seg( p, vec2( 0.0, -1.55 ), vec2( 0.0, -2.0 ) ) - 0.085 );
  }
  if ( uStyle == 1 ) {
    float d = min( dotD - 0.202, arcs( p, 3.4, 4.0, 0.5, 0.72 ) - 0.139 );
    return min( d, seg( q, vec2( 2.5, 0.0 ), vec2( 3.1, 0.0 ) ) - 0.093 );
  }
  if ( uStyle == 2 ) {
    float d = seg( q, vec2( 0.0, 0.0 ), vec2( 0.62, -1.05 ) ) - 0.132;
    d = min( d, seg( q, vec2( 0.2, -1.05 ), vec2( 0.62, -1.05 ) ) - 0.132 );
    return min( d, dotD - 0.186 );
  }
  if ( uStyle == 3 ) {
    float d = min( dotD - 0.232, seg( q, vec2( 1.0, 0.0 ), vec2( 1.8, 0.0 ) ) - 0.093 );
    return min( d, seg( p, vec2( 0.0, -1.0 ), vec2( 0.0, -1.8 ) ) - 0.093 );
  }
  if ( uStyle == 4 ) {
    float d = seg( q, vec2( 0.0, 0.0 ), vec2( 0.42, -0.6 ) ) - 0.124;
    d = min( d, seg( p, vec2( 0.0, -0.95 ), vec2( 0.0, -3.0 ) ) - 0.046 );
    d = min( d, seg( q, vec2( 0.0, -1.35 ), vec2( 0.5, -1.35 ) ) - 0.054 );
    d = min( d, seg( q, vec2( 0.0, -2.0 ), vec2( 0.38, -2.0 ) ) - 0.054 );
    d = min( d, seg( q, vec2( 0.0, -2.6 ), vec2( 0.26, -2.6 ) ) - 0.054 );
    return min( d, arcs( p, 3.6, 2.0, 0.5, 0.3 ) - 0.07 );
  }
  if ( uStyle == 5 ) {
    float d = min( dotD - 0.186, seg( q, vec2( 0.5, 0.0 ), vec2( 1.7, 0.0 ) ) - 0.093 );
    d = min( d, seg( q, vec2( 0.35, -1.5 ), vec2( 1.35, -1.5 ) ) - 0.078 );
    d = min( d, seg( q, vec2( 0.3, -3.0 ), vec2( 1.05, -3.0 ) ) - 0.078 );
    d = min( d, seg( q, vec2( 0.25, -4.5 ), vec2( 0.75, -4.5 ) ) - 0.078 );
    return min( d, seg( p, vec2( 0.0, -0.5 ), vec2( 0.0, -5.4 ) ) - 0.046 );
  }
  if ( uStyle == 6 ) {
    float d = min( dotD - 0.139, abs( dotD - 0.651 ) - 0.054 );
    d = min( d, arcs( p, 2.0, 3.0, 0.25, 0.52 ) - 0.101 );
    return min( d, arcs( p, 2.45, 3.0, 0.25, 0.2 ) - 0.078 );
  }
  float d = min( dotD - 0.202, abs( dotD - 1.472 ) - 0.085 );
  d = min( d, seg( q, vec2( 1.35, 0.0 ), vec2( 3.9, 0.0 ) ) - 0.109 );
  d = min( d, seg( q, vec2( 3.9, 0.28 ), vec2( 3.9, -0.28 ) ) - 0.078 );
  return min( d, seg( p, vec2( 0.0, -1.35 ), vec2( 0.0, -2.4 ) ) - 0.093 );
}
void main() {
  vec3 ray = normalize( vRay );
  float f = max( 1e-3, dot( ray, vFwd ) );
  vec2 ang = degrees( atan( vec2( dot( ray, vRight ), dot( ray, vUp ) ) / f ) ) / uScale;
  float d = sdf( ang );
  float aa = max( 1e-4, length( vec2( dFdx( ang.x ), dFdy( ang.y ) ) ) * 0.75 );
  float shape = 1.0 - smoothstep( - aa, aa, d );
  float halo = ( 1.0 - smoothstep( 0.0, 0.2 + aa, d ) ) * 0.55;
  float edge = smoothstep( 0.72, 1.0, max( length( vPane ) * 0.86, max( abs( vPane.x ), abs( vPane.y ) ) ) );
  float glass = uTint + edge * uEdgeTint;
  // 鍍膜：上緣偏藍、下緣偏琥珀的微弱反光。
  vec3 coat = mix( vec3( 0.16, 0.1, 0.05 ), vec3( 0.04, 0.1, 0.17 ), vPane.y * 0.5 + 0.5 );
  float a = max( glass, halo );
  vec3 col = mix( coat, coat * 0.2, halo );
  col = mix( col, uColor * uIntensity, shape );
  a = max( a, shape );
  gl_FragColor = vec4( col, a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createReticleMaterial(def: Readonly<ReticleDef>, cfg: Readonly<ReticleConfig> = RETICLE_CONFIG): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      uStyle: { value: Math.max(0, RETICLE_STYLES.indexOf(def.style)) },
      uColor: { value: new THREE.Color(def.color) },
      uIntensity: { value: cfg.intensity },
      uTint: { value: cfg.tint },
      uEdgeTint: { value: cfg.edgeTint },
      uScale: { value: cfg.scale },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  m.toneMapped = false;
  m.name = `vm:reticle:${def.style}`;
  return m;
}

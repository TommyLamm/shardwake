// 鏡頭光暈（M7-03，高與極致）：太陽在畫面裡而且沒有被擋住時，三個淡的光斑加一道水平光。
// - 在主合成裡相加（Bloom 之後、色調映射之前），不另開 pass。太陽有沒有被擋住由頂點著色器對半解析度深度取 9 個樣本判斷。
// - 準星 10° 內不畫，不影響瞄準；「減少閃光」開啟時關閉。強度很低：整個畫面平均亮度增加不超過 4%。
import * as THREE from 'three';
import { BlendFunction, Effect } from 'postprocessing';

const VERTEX = /* glsl */ `
uniform highp sampler2D tDepthHalf;
uniform vec4 uSun; // 太陽的畫面座標 xy、強度、判定為天空的距離
varying float vVisible;
void mainSupport( const in vec2 uv ) {
  vVisible = 0.0;
  if ( uSun.z > 0.0 ) {
    for ( int i = 0; i < 9; i ++ ) {
      vec2 p = uSun.xy + vec2( float( i % 3 ) - 1.0, float( i / 3 ) - 1.0 ) * vec2( 0.006, 0.01 );
      bool inside = p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0;
      if ( inside && textureLod( tDepthHalf, p, 0.0 ).r > uSun.w ) vVisible += 1.0 / 9.0;
    }
    vec2 e = smoothstep( vec2( 0.0 ), vec2( 0.06 ), uSun.xy ) * smoothstep( vec2( 0.0 ), vec2( 0.06 ), 1.0 - uSun.xy );
    vVisible *= e.x * e.y * uSun.z;
  }
}
`;

const FRAGMENT = /* glsl */ `
uniform vec4 uSun;
uniform vec3 uColor;
uniform vec2 uView; // 寬高比、準星淡出的半徑（畫面高度的比例）
varying float vVisible;
float disc( vec2 p, vec2 c, float r ) {
  float d = length( p - c ) / r;
  return smoothstep( 1.0, 0.55, d ) * ( 0.45 + 0.55 * smoothstep( 0.2, 0.95, d ) );
}
void mainImage( const in vec4 inputColor, const in vec2 uv, out vec4 outputColor ) {
  outputColor = vec4( 0.0 );
  if ( vVisible <= 0.0 ) return;
  vec2 a = vec2( uView.x, 1.0 );
  vec2 p = ( uv - 0.5 ) * a;
  vec2 s = ( uSun.xy - 0.5 ) * a;
  vec3 c = uColor * vec3( 1.0, 0.86, 0.7 ) * disc( p, s * 0.42, 0.045 ) * 0.05;
  c += uColor * vec3( 0.7, 0.95, 1.0 ) * disc( p, s * - 0.38, 0.1 ) * 0.03;
  c += uColor * vec3( 1.0, 0.8, 0.85 ) * disc( p, s * - 0.85, 0.06 ) * 0.04;
  vec2 d = p - s;
  c += uColor * exp( - abs( d.y ) * 190.0 ) * exp( - abs( d.x ) * 2.6 ) * 0.09;
  float clear = smoothstep( uView.y * 0.8, uView.y * 1.25, length( p ) );
  outputColor = vec4( c * 1.5 * vVisible * clear, 0.0 );
}
`;

const _v = new THREE.Vector3();

export class LensFlareEffect extends Effect {
  constructor() {
    super('LensFlareEffect', FRAGMENT, {
      blendFunction: BlendFunction.ADD,
      vertexShader: VERTEX,
      uniforms: new Map<string, THREE.Uniform>([
        ['tDepthHalf', new THREE.Uniform(null)],
        ['uSun', new THREE.Uniform(new THREE.Vector4())],
        ['uColor', new THREE.Uniform(new THREE.Color(1, 1, 1))],
        ['uView', new THREE.Uniform(new THREE.Vector2(16 / 9, 0.1))],
      ]),
    });
  }

  /** 每畫面：太陽方向（從場景指向太陽）、顏色、強度（0 = 關）與準星的淡出角度。 */
  updateSun(camera: THREE.PerspectiveCamera, sunDir: Readonly<THREE.Vector3>, color: Readonly<THREE.Color>, strength: number, clearDeg: number, depth: THREE.Texture | null): void {
    const sun = this.uniforms.get('uSun')!.value as THREE.Vector4;
    this.uniforms.get('tDepthHalf')!.value = depth;
    _v.copy(sunDir as THREE.Vector3).transformDirection(camera.matrixWorldInverse);
    const front = _v.z < -0.05;
    if (!front || !depth || !(strength > 0)) {
      sun.z = 0;
      return;
    }
    const e = camera.projectionMatrix.elements;
    sun.set(((_v.x / -_v.z) * e[0]!) * 0.5 + 0.5, ((_v.y / -_v.z) * e[5]!) * 0.5 + 0.5, strength, camera.far * 0.6);
    (this.uniforms.get('uColor')!.value as THREE.Color).copy(color as THREE.Color);
    (this.uniforms.get('uView')!.value as THREE.Vector2).set(e[5]! / e[0]!, Math.tan(THREE.MathUtils.degToRad(clearDeg)) * e[5]! * 0.5);
  }
}

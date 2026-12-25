// Boss 的光構（M7-15）：刻度環、光牆、地面扇區與短刺、落點圓、連結與導引線、入口閘門。全部用同一段著色器（uMode 分支），只算一支程式。
//
// 形狀照視覺語言（fx/language/VisualLanguage.ts）：
//   光牆 = 跳過：低牆、上緣亮線就是判定高度、牆面朝上的箭紋；長度、厚度、高度直接用 LaserWallField 的判定值
//   扇區 = 離地：貼地的網格加朝上的短刺；範圍直接用 ArcPattern 的極座標
//   落點圓 = 離開：圓形、外緣一圈朝外的箭齒；半徑 = 爆炸半徑
// 敵方的邊一律訊號紅加黑邊（fxRim）；屬性色（電弧紫）只在邊框以內。環只是演出：弱點方向會讓開，不透明度有上限（CORE_GUARD）。
// 位置都在 uniform 裡，每畫面不配置記憶體、不改頂點緩衝。
import * as THREE from 'three';
import type { ArcField, LaserWallField } from '@/boss/hazards';
import { FX_LOOK_UNIFORMS, GLSL_FX_RIM } from '@/fx/instanced';
import { roleHex } from '@/fx/language/VisualLanguage';
import { calibratedGlow } from '@/world/LookProfile';

export const LIGHT_MODE = { ring: 0, wall: 1, floor: 2, spike: 3, spot: 4, beam: 5, gate: 6, mist: 7 } as const;
export const MAX_WALL = 6;
export const MAX_SPOT = 10;
export const MAX_BEAM = 10;
const MAX_ZONE = 4;
/** 電弧短刺的高度（m；視覺語言「離地」的高度）與一邊幾格。 */
export const SPIKE_HEIGHT = 0.4;
const SPIKE_GRID = 30;
/** 晶核周圍（視線離晶核幾公尺以內）光構的不透明度上限：準星對著晶核時，環不會蓋住它。 */
export const CORE_GUARD = { inner: 1.5, outer: 2.8, cap: 0.12 } as const;

export const BEAM_STYLE = { chain: 0, guide: 1, ray: 2 } as const;

const VS = /* glsl */ `
uniform int uMode;
uniform float uTime;
uniform vec4 uItem[ ${MAX_BEAM} ];
uniform vec4 uItemB[ ${MAX_BEAM} ];
uniform vec4 uItemC[ ${MAX_BEAM} ];
uniform vec4 uParam;
uniform vec4 uFloor;
attribute float aIdx;
varying vec3 vP;
varying vec3 vW;
varying vec3 vN2;
flat varying vec4 vI;
float hash11( float p ) { return fract( sin( p * 127.1 ) * 43758.5453 ); }
float zoneAt( vec2 d ) {
  float r = length( d );
  float a = atan( d.y, d.x );
  float on = 0.0;
  for ( int i = 0; i < ${MAX_ZONE}; i ++ ) {
    vec4 z = uItem[ i ];
    if ( z.y <= 0.0 ) break;
    float aa = a;
    if ( aa < z.z - 1e-4 ) aa += 6.2831853;
    if ( aa < z.z - 1e-4 ) aa += 6.2831853;
    if ( r >= z.x && r <= z.y && ( z.w - z.z > 6.28 || aa <= z.w ) ) on = 1.0;
  }
  return on;
}
void main() {
  vP = position;
  vN2 = normal;
  vI = vec4( 0.0 );
  vec4 w;
  if ( uMode == ${LIGHT_MODE.wall} ) {
    // 光牆：x = 沿半徑 0–1，y = 0–1，z = −0.5–0.5。uItem = (cos, sin, 長度, 有沒有)。
    vec4 q = uItem[ int( aIdx + 0.5 ) ];
    float along = mix( uParam.x, q.z, position.x );
    w = vec4( uFloor.xyz + vec3( q.x * along - q.y * position.z * uParam.z, position.y * uParam.y, q.y * along + q.x * position.z * uParam.z ), 1.0 );
    if ( q.w < 0.5 ) w.xyz = vec3( 0.0, - 1e4, 0.0 );
    vP = vec3( along, position.y * uParam.y, position.z );
    vI = vec4( q.z, 0.0, 0.0, 0.0 );
  } else if ( uMode == ${LIGHT_MODE.spike} ) {
    // 短刺：每格一根，兩片交叉的三角形；不在扇區內就收掉。uFloor = 中心與半邊長。
    float h1 = hash11( aIdx + 1.0 );
    float h2 = hash11( aIdx * 1.7 + 3.0 );
    vec2 cell = ( vec2( mod( aIdx, ${SPIKE_GRID}.0 ), floor( aIdx / ${SPIKE_GRID}.0 ) ) + 0.15 + 0.7 * vec2( h1, h2 ) ) / ${SPIKE_GRID}.0 * 2.0 - 1.0;
    vec2 d = cell * uFloor.w;
    float on = zoneAt( d );
    // 預兆：刺尖從地面慢慢冒出來；作用：一格一格竄高。
    float beat = 0.45 + 0.55 * abs( sin( uTime * ( 9.0 + 8.0 * h1 ) + h2 * 40.0 ) );
    float hgt = ${SPIKE_HEIGHT.toFixed(2)} * ( uParam.x < 0.5 ? 0.45 * smoothstep( 0.25 * h1, 1.0, uParam.y ) : ( uParam.x < 1.5 ? mix( 0.85, beat, FLICK ) : 1.0 - uParam.y ) );
    w = vec4( uFloor.x + d.x + position.x * 0.13, uFloor.y + position.y * hgt, uFloor.z + d.y + position.z * 0.13, 1.0 );
    if ( on < 0.5 || hgt < 0.01 ) w.xyz = vec3( 0.0, - 1e4, 0.0 );
  } else if ( uMode == ${LIGHT_MODE.spot} ) {
    vec4 q = uItem[ int( aIdx + 0.5 ) ];
    vI = uItemB[ int( aIdx + 0.5 ) ];
    vP = position * q.w;
    w = vec4( q.xyz + vec3( vP.x, 0.0, vP.y ), 1.0 );
    vI.z = q.w;
  } else if ( uMode == ${LIGHT_MODE.beam} ) {
    vec4 a = uItem[ int( aIdx + 0.5 ) ];
    vec4 b = uItemB[ int( aIdx + 0.5 ) ];
    vI = uItemC[ int( aIdx + 0.5 ) ];
    vec3 dir = b.xyz - a.xyz;
    float len = max( length( dir ), 1e-3 );
    vec3 p = mix( a.xyz, b.xyz, position.x );
    vec3 side = cross( dir / len, normalize( cameraPosition - p + vec3( 0.0, 1e-4, 0.0 ) ) );
    // 遠處至少約 2 像素寬。
    float wid = max( a.w, distance( cameraPosition, p ) * 0.0016 );
    p += side / max( length( side ), 1e-3 ) * position.y * wid * 0.5;
    w = vec4( p, 1.0 );
    if ( b.w <= 0.0 ) w.xyz = vec3( 0.0, - 1e4, 0.0 );
    vP = vec3( position.x * len, position.y, len );
    vN2 = vec3( b.w, a.w, 0.0 );
  } else if ( uMode == ${LIGHT_MODE.mist} ) {
    // 坑裡的霧：uFloor = 中心、最高一層的高度、層距；uParam.xy = 長寬。
    w = vec4( uFloor.xyz + vec3( position.x * uParam.x, - aIdx * uFloor.w, position.z * uParam.y ), 1.0 );
    vI.x = aIdx;
  } else {
    w = modelMatrix * vec4( position, 1.0 );
  }
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`.replace('FLICK', 'uFlickerV');

const FS = /* glsl */ `
uniform int uMode;
uniform float uTime;
uniform vec4 uItem[ ${MAX_BEAM} ];
uniform vec4 uParam;
uniform vec4 uFloor;
uniform vec3 uThreat;
uniform vec3 uFill;
uniform vec3 uWeakC;
uniform vec4 uCore;
varying vec3 vP;
varying vec3 vW;
varying vec3 vN2;
flat varying vec4 vI;
${GLSL_FX_RIM}
const float TAU = 6.2831853;
float band( float x, float c, float w ) { float f = max( fwidth( x ), 1e-5 ); return 1.0 - smoothstep( w * 0.5, w * 0.5 + f, abs( x - c ) ); }
float hash21( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float vnoise( vec2 p ) {
  vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash21( i ), hash21( i + vec2( 1, 0 ) ), f.x ), mix( hash21( i + vec2( 0, 1 ) ), hash21( i + vec2( 1, 1 ) ), f.x ), f.y );
}
/** 晶核附近讓開。 */
float guard() {
  vec3 ray = normalize( vW - cameraPosition );
  vec3 c = uCore.xyz - cameraPosition;
  float d = length( c - ray * dot( c, ray ) );
  return mix( ${CORE_GUARD.cap}, 1.0, smoothstep( ${CORE_GUARD.inner}, ${CORE_GUARD.outer}, d ) );
}
void main() {
  vec4 o = vec4( 0.0 );
  if ( uMode == ${LIGHT_MODE.ring} ) {
    // 刻度環：uParam = 外半徑 m、不透明度、轉角、亮度；uFloor = 缺口半角、刻度數、碎裂 0–1、帶寬 m。
    float r = length( vP.xy ) * uParam.x;
    float a = atan( vP.y, vP.x ) - uParam.z;
    float t = fract( a / TAU );
    float R = uParam.x - 0.05;
    float bw = uFloor.w;
    float outer = band( r, R - 0.05, 0.1 );
    float inner = band( r, R - bw, 0.05 );
    float n = uFloor.y;
    float k = t * n;
    float major = step( mod( floor( k + 0.5 ), 6.0 ), 0.5 );
    float x = abs( fract( k + 0.5 ) - 0.5 ) / n * TAU * r;
    float len = mix( 0.3, 0.86, major ) * bw;
    float tick = ( 1.0 - smoothstep( 0.03 + 0.03 * major, 0.05 + 0.03 * major + fwidth( r ), x ) ) * step( R - len, r ) * step( r, R );
    // 每六格一段實心的小塊，看得出在轉。
    float seg = floor( t * n / 6.0 );
    float blk = step( uParam.x, 12.0 ) * step( 0.72, fract( t * n / 6.0 ) ) * step( R - bw * 0.62, r ) * step( r, R - bw * 0.3 ) * step( 0.4, hash21( vec2( seg, uFloor.y ) ) );
    float gap = smoothstep( uFloor.x, uFloor.x + 0.02, abs( fract( t + 0.5 ) - 0.5 ) * TAU );
    float broken = step( uFloor.z, hash21( vec2( floor( t * 24.0 ), 7.0 ) ) );
    float core = max( max( outer, inner * 0.7 ), max( tick * 0.85, blk * 0.8 ) ) * gap * broken;
    float al = uParam.y * guard();
    o = fxRim( uThreat * uParam.w, core * al, min( 1.0, core * 1.3 ) * al );
  } else if ( uMode == ${LIGHT_MODE.wall} ) {
    // 光牆：uParam = 內半徑、高、厚、預警進度（1 = 作用中，> 1 = 淡出）；uCore.w = 時間語法的亮度。
    float y = vP.y;
    float h = uParam.y;
    float px = fwidth( y ) + 1e-4;
    float top = 1.0 - smoothstep( 0.05, 0.07 + px, h - y );
    float low = 1.0 - smoothstep( 0.03, 0.05 + px, y );
    float ends = band( vP.x, vI.x, 0.1 ) + band( vP.x, uParam.x, 0.1 );
    float q = min( uParam.w, 1.0 );
    float lit = step( vP.x, mix( uParam.x, vI.x, q ) );
    // 朝上的箭紋。
    float u = abs( fract( vP.x / 1.2 ) - 0.5 ) * 1.2;
    float v = y / h + u * 0.85;
    float arrow = step( u, 0.34 ) * step( 0.5, fract( v * 1.6 - uTime * 0.9 ) );
    float tick = band( fract( vP.x + 0.5 ), 0.5, 0.05 ) * step( y, 0.18 );
    float body = uParam.w < 1.0 ? mix( 0.12, 0.4, lit ) : 0.62;
    if ( abs( vN2.y ) > 0.5 ) { top = smoothstep( 0.3, 0.36, abs( vP.z ) ); arrow = 0.0; low = 0.0; tick = 0.0; }
    float line = clamp( max( top, max( max( low * 0.7, ends ), tick ) ), 0.0, 1.0 );
    float core = clamp( max( line, body * 0.3 + arrow * mix( 0.1, 0.42, lit ) ), 0.0, 1.0 );
    float f = uParam.w > 1.0 ? max( 0.0, 2.0 - uParam.w ) : 1.0;
    o = fxRim( uThreat * ( 0.3 + 0.7 * line ) * uCore.w, core * f, min( 1.0, body + 0.25 ) * f );
  } else if ( uMode == ${LIGHT_MODE.floor} ) {
    // 扇區：uItem = (r0, r1, a0, a1)；uParam = 階段、進度、亮度。
    vec2 d = vW.xz - uFloor.xz;
    float r = length( d );
    float a = atan( d.y, d.x );
    float inside = 0.0;
    float edge = 1e3;
    float fill = 0.0;
    for ( int i = 0; i < ${MAX_ZONE}; i ++ ) {
      vec4 z = uItem[ i ];
      if ( z.y <= 0.0 ) break;
      float full = step( 6.28, z.w - z.z );
      float aa = a;
      if ( aa < z.z - 1e-4 ) aa += TAU;
      if ( aa < z.z - 1e-4 ) aa += TAU;
      float zin = max( full, step( aa, z.w ) ) * step( z.x, r ) * step( r, z.y );
      if ( zin < 0.5 ) continue;
      inside = 1.0;
      float er = min( z.x < 0.01 ? 1e3 : r - z.x, z.y - r );
      float ea = full > 0.5 ? 1e3 : min( aa - z.z, z.w - aa ) * max( r, 0.5 );
      edge = min( edge, min( er, ea ) );
      // 依刻度一格一格往外填。
      float span = min( z.y, uFloor.w * 1.3 ) - z.x;
      fill = max( fill, step( ( floor( ( r - z.x ) / 1.5 ) + 0.5 ) * 1.5, uParam.y * span + 0.4 ) );
    }
    if ( inside < 0.5 ) discard;
    // 主地板的外緣也是邊。
    vec2 rim = uFloor.w - abs( d );
    edge = min( edge, min( rim.x, rim.y ) );
    float fr = 1.0 - smoothstep( 0.2, 0.2 + fwidth( r ) + fwidth( edge ), edge );
    float black = 1.0 - smoothstep( 0.45, 0.6, edge );
    float g = max( band( fract( d.x / 1.5 ), 0.5, 0.045 ), band( fract( d.y / 1.5 ), 0.5, 0.045 ) );
    float teeth = step( edge - 0.2, 0.55 * abs( fract( ( r + a * 6.0 ) * 0.8 ) - 0.5 ) * 2.0 ) * step( 0.2, edge );
    float n1 = vnoise( vW.xz * 0.6 + uTime * 1.3 );
    float n2 = vnoise( vW.xz * 1.3 - uTime * 1.7 );
    float bolt = 1.0 - smoothstep( 0.0, 0.07, abs( n1 - n2 ) );
    float live = step( 0.5, uParam.x ) * ( uParam.x > 1.5 ? 1.0 - uParam.y : 1.0 );
    float warn = 1.0 - step( 0.5, uParam.x );
    float body = warn * ( 0.05 + 0.12 * fill + g * ( 0.2 + 0.4 * fill ) ) + live * ( 0.16 + 0.45 * g + 0.8 * bolt * fxFlicker( 0.7 + 0.3 * sin( uTime * 31.0 + r ) ) );
    float show = max( warn, live );
    vec3 col = mix( uFill * ( 0.16 + 0.4 * g + 0.9 * bolt * live ), uThreat * 0.8, max( fr, teeth * 0.9 ) ) * uParam.z;
    o = fxRim( col, clamp( max( max( fr, teeth * 0.7 ), body ), 0.0, 1.0 ) * show, max( black * 0.8, 0.42 * ( warn * fill + live ) ) * show );
  } else if ( uMode == ${LIGHT_MODE.spike} ) {
    float y = clamp( vP.y, 0.0, 1.0 );
    o = fxRim( mix( uFill, uThreat, 1.0 - y ) * uParam.z, 0.95, 1.0 );
  } else if ( uMode == ${LIGHT_MODE.spot} ) {
    // 落點圓：vI = 進度、不透明度、半徑、鎖定。
    float R = vI.z;
    float r = length( vP.xy );
    if ( vI.y <= 0.0 || r > R ) discard;
    float a = atan( vP.y, vP.x );
    float px = fwidth( r );
    float fr = 1.0 - smoothstep( 0.1, 0.1 + px, R - r );
    float k = fract( a / TAU * 12.0 ) - 0.5;
    // 箭齒尖端朝外、剛好碰到邊。
    float arrow = step( abs( k ) * 1.5, ( R - r ) * 1.1 ) * step( R - 0.62, r ) * step( ( R - r ) * 1.1 - 0.34, abs( k ) * 1.5 );
    float fill = 1.0 - smoothstep( vI.x * R - px, vI.x * R + px, r );
    float core = max( max( fr, arrow ), fill * 0.22 );
    o = fxRim( uThreat, core * vI.y, max( 0.5 * ( 1.0 - smoothstep( 0.6, 0.9, R - r ) ), 0.25 * fill ) * vI.y );
  } else if ( uMode == ${LIGHT_MODE.beam} ) {
    // vP = (公尺, −1–1, 全長)；vI = 樣式、進度、亮度、相位。
    float s = abs( vP.y );
    float al = vN2.x;
    if ( vI.x < 0.5 ) {
      // 鎖鏈：一節一節的環，光從神軀往核心流。
      float c = vP.x / 1.25;
      float odd = step( 0.5, fract( c * 0.5 ) );
      vec2 e = vec2( ( fract( c ) - 0.5 ) * 1.25, vP.y * vN2.y * 0.5 ) / vec2( 0.74, vN2.y * 0.44 );
      float d = length( e );
      float fw = fwidth( vP.y ) * 1.5;
      // 一節正面（橢圓環）、一節側面（一條線）；遠到看不清楚時變成細線。
      float link = mix( 1.0 - smoothstep( 0.2, 0.28 + fw, abs( d - 0.82 ) ), ( 1.0 - smoothstep( 0.16, 0.24 + fw, s ) ) * step( abs( e.x ), 0.95 ), odd );
      float run = pow( 0.5 + 0.5 * sin( vP.x * 0.35 - uTime * 3.2 + vI.w ), 6.0 );
      float ends = smoothstep( 0.0, 4.0, vP.x ) * smoothstep( 0.0, 3.0, vP.z - vP.x );
      o = fxRim( uThreat * vI.z * ( 0.7 + 1.3 * run ), link * al * ends * guard(), 0.35 * link * al * ends * guard() );
    } else if ( vI.x < 1.5 ) {
      // 導引線：琥珀色虛線，往晶核流。
      float c = fract( vP.x / 1.4 - uTime * 0.8 );
      float dash = step( s, 0.85 * ( 1.0 - c / 0.5 ) ) * step( c, 0.5 );
      float ends = smoothstep( 3.0, 7.0, vP.x ) * smoothstep( 2.0, 4.0, vP.z - vP.x );
      o = vec4( uWeakC * vI.z, dash * al * ends );
    } else {
      float line = 1.0 - smoothstep( 0.25, 1.0, s );
      float run = step( vP.x / vP.z, vI.y );
      o = fxRim( uThreat * vI.z, line * al * run, step( s, 0.95 ) * 0.5 * al * run );
    }
  } else if ( uMode == ${LIGHT_MODE.mist} ) {
    vec2 q = vW.xz * 0.22 + vec2( uTime * 0.05, - uTime * 0.035 ) * ( 1.0 + vI.x ) + vI.x * 7.3;
    float n = vnoise( q ) * 0.65 + vnoise( q * 2.7 + 3.1 ) * 0.35;
    // 靠外牆的一側淡掉，不在牆面留下一條水線。
    vec2 e = uParam.xy * 0.5 - abs( vW.xz - uFloor.xz );
    float rim = smoothstep( 0.0, 2.2 - 0.5 * vI.x, min( e.x, e.y ) );
    o = vec4( uItem[ 0 ].rgb * ( 0.6 + 0.8 * n ), uItem[ 0 ].w * rim * smoothstep( 0.2, 0.95, n + vI.x * 0.26 ) );
  } else {
    // 閘門：斜格石欄的光、中央敵方的尖齒輪與眼縫；uParam = 寬、高、不透明度。
    vec2 p = ( vP.xy ) * uParam.xy;
    vec2 g = abs( fract( vec2( p.x + p.y, p.x - p.y ) / 1.1 ) - 0.5 );
    float lat = 1.0 - smoothstep( 0.03, 0.05, min( g.x, g.y ) );
    float node = step( max( g.x, g.y ), 0.1 );
    vec2 e = uParam.xy * 0.5 - abs( p );
    float frame = 1.0 - smoothstep( 0.12, 0.16, min( e.x, e.y ) );
    vec2 c = p - vec2( 0.0, 0.0 );
    float r = length( c );
    float a = atan( c.y, c.x );
    float disc = 1.0 - step( 1.55, r );
    float tooth = 1.32 + 0.24 * ( 1.0 - abs( fract( a / TAU * 16.0 ) - 0.5 ) * 2.0 );
    float sign_ = max( band( r, tooth, 0.12 ), band( r, 0.95, 0.07 ) );
    float slit = step( abs( c.y ), 0.09 * ( 1.0 - abs( c.x ) / 0.75 ) + 0.02 ) * step( abs( c.x ), 0.75 );
    float core = max( frame, mix( max( lat * 0.55, node * 0.8 ), max( sign_, slit ), disc ) );
    float scan = 0.8 + 0.2 * sin( p.y * 5.0 - uTime * 2.5 );
    o = fxRim( uThreat, core * scan * uParam.z, max( core, 0.35 + 0.35 * disc ) * uParam.z );
  }
  gl_FragColor = o;
}
`;

const shared = {
  uTime: { value: 0 },
  uThreat: { value: new THREE.Color() },
  uFill: { value: new THREE.Color() },
  uWeakC: { value: new THREE.Color() },
};

const items = (n = MAX_BEAM): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());

/** 光構材質：同一段原始碼，各自的 uniform。 */
export function lightMaterial(mode: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'boss:light',
    vertexShader: VS.replace('uniform float uTime;', 'uniform float uTime;\nuniform float uFlicker;').replace(/uFlickerV/g, 'uFlicker'),
    fragmentShader: FS,
    uniforms: {
      ...FX_LOOK_UNIFORMS,
      ...shared,
      uMode: { value: mode },
      uItem: { value: items() },
      uItemB: { value: items() },
      uItemC: { value: items() },
      uParam: { value: new THREE.Vector4() },
      uFloor: { value: new THREE.Vector4() },
      uCore: { value: new THREE.Vector4(0, -1e4, 0, 1) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: mode === LIGHT_MODE.floor || mode === LIGHT_MODE.spot,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/** 光構共用的顏色：訊號紅、電弧、弱點（每畫面一次；色盲模式與發光倍率會改變它們）。 */
export function tintLight(glowScale: number): void {
  for (const [u, role] of [[shared.uThreat, 'threat'], [shared.uFill, 'arc'], [shared.uWeakC, 'weak']] as const) {
    const c = roleHex(role);
    u.value.setHex(c).multiplyScalar(calibratedGlow(c, 1) * glowScale);
  }
}

/** 光構共用的時間（死亡演出會停住）。 */
export function setLightTime(time: number): void {
  shared.uTime.value = time;
}

/** 同一個形狀重複 n 次，第幾個寫在 aIdx。 */
export function repeated(base: THREE.BufferGeometry, n: number): THREE.BufferGeometry {
  const src = base.index ? base.toNonIndexed() : base;
  const p = src.getAttribute('position');
  const q = src.getAttribute('normal');
  const pos = new Float32Array(p.count * n * 3);
  const nrm = new Float32Array(p.count * n * 3);
  const idx = new Float32Array(p.count * n);
  for (let k = 0; k < n; k++) for (let i = 0; i < p.count; i++) {
    const o = (k * p.count + i) * 3;
    for (let c = 0; c < 3; c++) {
      pos[o + c] = p.getComponent(i, c);
      nrm[o + c] = q.getComponent(i, c);
    }
    idx[k * p.count + i] = k;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('aIdx', new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  base.dispose();
  return g;
}

function lightMesh(name: string, geo: THREE.BufferGeometry, mode: number, order: number): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const m = new THREE.Mesh(geo, lightMaterial(mode));
  m.name = name;
  m.frustumCulled = false;
  m.renderOrder = order;
  m.visible = false;
  return m;
}

const spikeGeometry = (): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0, 1, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(18).fill(0), 3));
  return repeated(g, SPIKE_GRID * SPIKE_GRID);
};

/** 一道刻度環的外觀。 */
export interface RingLook {
  /** 外半徑（m）、帶寬、刻度數、缺口半角（rad）。 */
  readonly radius: number;
  readonly band: number;
  readonly ticks: number;
  readonly gap: number;
}

type LightMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
const V = (m: LightMesh, k: string): THREE.Vector4 => m.material.uniforms[k]!.value as THREE.Vector4;
const L = (m: LightMesh, k: string): THREE.Vector4[] => m.material.uniforms[k]!.value as THREE.Vector4[];

export class LightConstruct {
  readonly root = new THREE.Group();
  readonly rings: LightMesh[];
  readonly walls = lightMesh('boss:light:walls', repeated(new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0), MAX_WALL), LIGHT_MODE.wall, 30);
  readonly floor = lightMesh('boss:light:floor', repeated(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), 1), LIGHT_MODE.floor, 28);
  readonly spikes = lightMesh('boss:light:spikes', spikeGeometry(), LIGHT_MODE.spike, 29);
  readonly spots = lightMesh('boss:light:spots', repeated(new THREE.PlaneGeometry(2, 2), MAX_SPOT), LIGHT_MODE.spot, 29);
  readonly beams = lightMesh('boss:light:beams', repeated(new THREE.PlaneGeometry(1, 2).translate(0.5, 0, 0), MAX_BEAM), LIGHT_MODE.beam, 27);
  private spotCount = 0;
  private beamCount = 0;

  constructor(readonly looks: readonly RingLook[]) {
    this.root.name = 'boss:light';
    this.rings = looks.map((r, i) => {
      const inner = 1 - (r.band + 0.25) / r.radius;
      const m = lightMesh(`boss:light:ring-${i}`, repeated(new THREE.RingGeometry(inner, 1, 72, 1), 1), LIGHT_MODE.ring, 26);
      m.scale.setScalar(r.radius);
      V(m, 'uFloor').set(r.gap, r.ticks, 0, r.band);
      V(m, 'uParam').set(r.radius, 0, 0, 1);
      return m;
    });
    this.root.add(...this.rings, this.walls, this.floor, this.spikes, this.spots, this.beams);
  }

  /** 每畫面開始：清掉落點圓與光束。core = 晶核位置（讓開用）。 */
  begin(core: Readonly<THREE.Vector3>): void {
    this.spotCount = 0;
    this.beamCount = 0;
    for (const r of this.rings) V(r, 'uCore').set(core.x, core.y, core.z, 1);
    V(this.beams, 'uCore').set(core.x, core.y, core.z, 1);
  }

  /** 第 i 道環：不透明度、轉角、亮度、碎裂 0–1（位置與朝向由呼叫端寫在 rings[i]）。 */
  ring(i: number, alpha: number, angle: number, glow: number, broken = 0): void {
    const m = this.rings[i]!;
    m.visible = alpha > 0.005 && broken < 1;
    const p = V(m, 'uParam');
    p.y = alpha;
    p.z = angle;
    p.w = glow;
    V(m, 'uFloor').z = broken;
  }

  /** 光牆：直接用判定的角度、長度、高、厚。bright = 時間語法的亮度。 */
  wall(f: Readonly<LaserWallField>, alpha: number, bright: number): void {
    const on = f.stage !== 'idle';
    this.walls.visible = on;
    if (!on) return;
    const a = f.prevAngle + (f.angle - f.prevAngle) * (f.stage === 'active' ? alpha : 1);
    const list = L(this.walls, 'uItem');
    for (let i = 0; i < MAX_WALL; i++) {
      const w = f.wallAngle(i, a);
      list[i]!.set(Math.cos(w), Math.sin(w), f.lengths[i] ?? 0, i < f.walls ? 1 : 0);
    }
    V(this.walls, 'uFloor').set(f.origin.x, f.origin.y, f.origin.z, 0);
    V(this.walls, 'uParam').set(f.innerRadius, f.height, f.thickness, f.stage === 'warn' ? Math.min(0.999, f.warnProgress) : f.stage === 'active' ? 1 : 1 + Math.min(1, f.time / 0.35));
    V(this.walls, 'uCore').w = bright;
  }

  /** 地面扇區與短刺。 */
  arcs(f: Readonly<ArcField>, bright: number, spikes = true): void {
    const on = f.stage !== 'idle' && f.pattern !== null;
    this.floor.visible = on;
    this.spikes.visible = on && spikes;
    if (!on) return;
    const z = f.pattern!.zones;
    const r = f.floor;
    const hx = (r.max[0] - r.min[0]) / 2;
    const hz = (r.max[1] - r.min[1]) / 2;
    const stage = f.stage === 'warn' ? 0 : f.stage === 'active' ? 1 : 2;
    const k = f.stage === 'warn' ? f.warnProgress : f.stage === 'fade' ? f.fadeProgress : 0;
    this.floor.position.set((r.min[0] + r.max[0]) / 2, r.y + 0.035, (r.min[1] + r.max[1]) / 2);
    this.floor.scale.set(hx * 2, 1, hz * 2);
    for (const m of [this.floor, this.spikes]) {
      const list = L(m, 'uItem');
      for (let i = 0; i < MAX_ZONE; i++) {
        const s = z[i];
        if (s) list[i]!.set(s.r0, s.r1, (s.a0 * Math.PI) / 180, (s.a1 * Math.PI) / 180);
        else list[i]!.set(0, 0, 0, 0);
      }
      V(m, 'uParam').set(stage, k, bright, 0);
      V(m, 'uFloor').set(r.center.x, r.y, r.center.z, Math.max(hx, hz));
    }
  }

  /** 落點圓（每畫面加）。progress = 填滿的比例。 */
  spot(x: number, y: number, z: number, radius: number, progress: number, alpha: number): void {
    if (this.spotCount >= MAX_SPOT) return;
    const i = this.spotCount++;
    L(this.spots, 'uItem')[i]!.set(x, y, z, radius);
    L(this.spots, 'uItemB')[i]!.set(progress, alpha, 0, 0);
  }

  /** 光束（每畫面加）：style = BEAM_STYLE；reach = 畫到全長的幾成。 */
  beam(style: number, a: Readonly<{ x: number; y: number; z: number }>, b: Readonly<{ x: number; y: number; z: number }>, width: number, alpha: number, glow: number, phase = 0, reach = 1): void {
    if (this.beamCount >= MAX_BEAM || alpha <= 0) return;
    const i = this.beamCount++;
    L(this.beams, 'uItem')[i]!.set(a.x, a.y, a.z, width);
    L(this.beams, 'uItemB')[i]!.set(b.x, b.y, b.z, alpha);
    L(this.beams, 'uItemC')[i]!.set(style, reach, glow, phase);
  }

  end(): void {
    for (let i = this.spotCount; i < MAX_SPOT; i++) L(this.spots, 'uItemB')[i]!.y = 0;
    for (let i = this.beamCount; i < MAX_BEAM; i++) L(this.beams, 'uItemB')[i]!.w = 0;
    this.spots.visible = this.spotCount > 0;
    this.beams.visible = this.beamCount > 0;
  }

  dispose(): void {
    for (const m of [...this.rings, this.walls, this.floor, this.spikes, this.spots, this.beams]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

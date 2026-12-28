// 敵方預警的形狀（M7-19）：九種應對形狀共用一個實例化網格與一個著色器，一個 draw call 畫完。
//   地面  圓、環、扇形、帶圓角的長條、方框、邊線 → 高畫質投影到地形（用半解析度深度），低、中畫質是貼地的平面
//   空間  波牆（標出要跳的高度）、射線與連線、蓄力光、鎖定的 X、擦身的環
// 語法（VisualLanguage）：黑芯＋訊號紅外緣＋朝內的尖齒 = 敵方；斷續 = 環境機關；沒有尖齒的淺色單線 = 召喚（不會傷人）。
//   填滿 = 生效，前緣是亮線。形狀的大小全部由呼叫端依判定算好傳進來，這裡不另外放大；深色墊底畫在判定範圍之外。
// inShape() 是著色器裡同一套距離式的 JS 版本，checkThreatCoverage() 拿它和實際的判定比對。
import * as THREE from 'three';
import { InstancedAttributes } from '@/fx/instanced';
import { COMBAT_ROLE_IDS, FRAME_MIN_PIXELS, type CombatRole } from '@/fx/language/VisualLanguage';
import { THREAT_STYLE, type ThreatStyle } from '@/fx/threat/ThreatStyle';
import { GLSL_COLOR, GLSL_FRAGMENT } from '@/fx/vfx/glsl';

/** 形狀的編號（著色器用）。0–2 貼地；其餘是面向鏡頭或直立的四邊形。 */
export const FORM = { circle: 0, lane: 1, edge: 2, beam: 4, wall: 5, charge: 6, cross: 7, graze: 8 } as const;
export type ThreatForm = keyof typeof FORM;
/** 填滿的方向：由中心往外、沿著長軸、由邊緣往內。 */
export const FILL = { out: 0, along: 1, inward: 2 } as const;
export type FillMode = keyof typeof FILL;
/** 內部的圖案（應對方式）。 */
export const GLYPH = { none: 0, leave: 1, lane: 2, jump: 3, air: 4, summon: 5, spots: 6 } as const;
export type GlyphId = keyof typeof GLYPH;
/** 射線的樣式：虛線追蹤、實線鎖定、拋物線、連線（箭頭往另一端走）、落下的光柱。 */
export const BEAM = { track: 0, lock: 1, path: 2, link: 3, column: 4 } as const;
export type BeamStyle = keyof typeof BEAM;

const FLAG_DASHED = 1;
const FLAG_NEUTRAL = 2;
const FLAG_HOLLOW = 4;

/** 一筆要畫的形狀（ThreatSystem 重複使用同一個物件）。 */
export interface ShapeDraw {
  form: ThreatForm;
  x: number;
  y: number;
  z: number;
  /** 射線、波牆的另一端；地面形狀不用。 */
  tx: number;
  ty: number;
  tz: number;
  /** 地面形狀的朝向（繞 y；0 = 局部 +z 朝世界 +z）。 */
  yaw: number;
  /**
   * circle：a = 外徑、b = 內徑、c = 半角（≥ π = 整圈，中心在局部 +z）。
   * lane：a = 半寬、b = 直段的半長、c／d = 起點與終點的圓角長度（m；0 = 平的）。edge：a = 半長、b = 帶寬。
   * beam：a = 寬。wall：a = 高。charge／cross／graze：a = 半徑。
   */
  a: number;
  b: number;
  c: number;
  d: number;
  fill: number;
  frame: number;
  frameScale: number;
  bright: number;
  /** 邊線的顏色；填色的屬性（kinetic = 沒有）。 */
  role: CombatRole;
  element: CombatRole;
  dashed: boolean;
  /** 不會傷人（召喚、連線）：沒有尖齒。 */
  neutral: boolean;
  /** 只有邊線，內部不墊底（常駐的機關、互動的記號）。 */
  hollow: boolean;
  fillMode: FillMode;
  glyph: GlyphId;
  beam: BeamStyle;
}

export function createShapeDraw(): ShapeDraw {
  return resetShapeDraw({} as ShapeDraw);
}

export function resetShapeDraw(s: ShapeDraw): ShapeDraw {
  s.form = 'circle';
  s.x = s.y = s.z = s.tx = s.ty = s.tz = 0;
  s.yaw = 0;
  s.a = 1;
  s.b = 0;
  s.c = Math.PI;
  s.d = 0;
  s.fill = 0;
  s.frame = 1;
  s.frameScale = 1;
  s.bright = 1;
  s.role = 'threat';
  s.element = 'kinetic';
  s.dashed = false;
  s.neutral = false;
  s.hollow = false;
  s.fillMode = 'out';
  s.glyph = 'none';
  s.beam = 'track';
  return s;
}

/** 世界座標 (x, z) 是否在貼地形狀的範圍內（和著色器的距離式相同；0.02 m 的容許 = 外緣線的抗鋸齒）。 */
export function inShape(s: Readonly<ShapeDraw>, x: number, z: number, pad = 0): boolean {
  const dx = x - s.x;
  const dz = z - s.z;
  const sn = Math.sin(s.yaw);
  const cs = Math.cos(s.yaw);
  const lx = dx * cs - dz * sn;
  const lz = dx * sn + dz * cs;
  if (s.form === 'circle') {
    const r = Math.hypot(lx, lz);
    if (r > s.a + pad || r < s.b - pad) return false;
    return s.c >= Math.PI || Math.abs(Math.atan2(lx, lz)) <= s.c;
  }
  if (s.form === 'lane') {
    const over = Math.abs(lz) - s.b;
    const cap = lz < 0 ? s.c : s.d;
    if (over <= 0) return Math.abs(lx) <= s.a + pad;
    if (cap <= 1e-4 || over > cap + pad) return over <= pad && Math.abs(lx) <= s.a + pad;
    return Math.abs(lx) <= s.a * Math.sqrt(Math.max(0, 1 - (over / cap) ** 2)) + pad;
  }
  if (s.form === 'edge') return Math.abs(lx) <= s.a && Math.abs(lz) <= s.b;
  return false;
}

const VERTEX = /* glsl */ `
attribute float aFace;   // 1 = 四邊形用的兩面（正反各一面，恰好一面朝向鏡頭）
attribute vec4 iA;       // 位置、形狀
attribute vec4 iB;       // 另一端（地面：sin、cos、0）、a
attribute vec4 iC;       // b、c、d、填滿
attribute vec4 iD;       // 邊框不透明度、邊框寬度倍率、亮度、旗標
attribute vec4 iE;       // 邊線的角色、屬性的角色、圖案（或射線樣式）、填滿方向
uniform float uDepthOn;
uniform vec4 uRes;
uniform vec2 uProjInv;
uniform float uMinPx;
uniform float uLift;
uniform float uUnderlay;
varying float vGuard;
varying vec2 vUv;        // 遮罩（扭曲）用
varying vec4 vParams;
varying vec3 vPos;       // 地面：局部座標；射線與牆：沿長度的公尺數、離中線的公尺數、高度
varying vec3 vRay;
flat varying vec4 fA;
flat varying vec4 fB;
flat varying vec4 fC;
flat varying vec4 fD;
flat varying vec4 fE;
#define CULL { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
// 投影模式的深度測試是「≥ 場景」（VfxSystem.setDepthMode）：直立的形狀一律通過，遮擋由片段的 softFade 處理。
#define FAR_DEPTH if ( uDepthOn > 0.5 ) gl_Position.z = gl_Position.w * 0.999999;
float pxAt( float depth ) { return max( depth, 0.05 ) * uProjInv.y * 2.0 * uRes.w; }
void main() {
  fA = iA; fB = iB; fC = iC; fD = iD; fE = iE;
  vGuard = 0.0;
  vUv = vec2( 0.0 );
  vParams = vec4( 2.0, 0.0, 0.0, 0.0 );
  vPos = vec3( 0.0 );
  vRay = vec3( 0.0, 0.0, -1.0 );
  float form = iA.w;
  if ( iD.x < 0.004 ) CULL
  vec3 world;
  if ( form < 3.5 ) {
    // 貼地：高畫質是一個盒子（片段用深度還原地面），低、中畫質壓成平面。
    float pad = uUnderlay + 0.06;
    vec2 half_ = form < 0.5 ? vec2( iB.w + pad ) : form < 1.5 ? vec2( iB.w + pad, iC.x + max( iC.y, iC.z ) + pad ) : vec2( iB.w, iC.x + pad );
    vec2 l = position.xz * half_;
    float lift = uDepthOn > 0.5 ? position.y * 0.9 : uLift;
    world = iA.xyz + vec3( l.x * iB.y + l.y * iB.x, lift, - l.x * iB.x + l.y * iB.y );
    vPos = vec3( l.x, 0.0, l.y );
    vRay = world - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
    return;
  }
  if ( aFace < 0.5 ) CULL
  vec2 q = position.xy;
  if ( form < 4.5 ) {
    vec4 a = viewMatrix * vec4( iA.xyz, 1.0 );
    vec4 b = viewMatrix * vec4( iB.xyz, 1.0 );
    float len = max( length( b.xyz - a.xyz ), 1e-3 );
    if ( a.z > -0.1 && b.z > -0.1 ) CULL
    // 相機後方的端點拉回近平面前（避免投影翻轉）。
    float t0 = a.z > -0.1 ? clamp( ( a.z + 0.1 ) / max( a.z - b.z, 1e-4 ), 0.0, 1.0 ) : 0.0;
    float t1 = b.z > -0.1 ? 1.0 - clamp( ( b.z + 0.1 ) / max( b.z - a.z, 1e-4 ), 0.0, 1.0 ) : 1.0;
    float t = mix( t0, t1, q.y * 0.5 + 0.5 );
    vec3 p = mix( a.xyz, b.xyz, t );
    vec3 side = cross( ( b.xyz - a.xyz ) / len, - p );
    float sl = length( side );
    side = sl > 1e-5 ? side / sl : vec3( 1.0, 0.0, 0.0 );
    float px = pxAt( - p.z );
    // 貼近鏡頭的那一段不超過固定的畫素寬（瞄準自己的線不會變成一大片楔形）。
    // 鎖定後（1）在畫面上至少粗一倍，遠處的狙擊手也分得出來。
    float w = clamp( iB.w, uMinPx * ( abs( iE.z - 1.0 ) < 0.5 ? 1.6 : 0.7 ) * px, uMinPx * 2.4 * px ) * iD.y;
    float outer = w * 1.35 + px * 1.5;
    p += side * q.x * outer;
    // 兩端寬度差很多：內插公尺數，到片段才除以寬度（先除會讓線往鏡頭端縮細）。
    vPos = vec3( t * len, q.x * outer, len );
    vRay.x = px;
    vRay.z = w;
    vRay.y = - p.z;
    gl_Position = projectionMatrix * vec4( p, 1.0 );
    FAR_DEPTH
    return;
  }
  if ( form < 5.5 ) {
    float t = q.x * 0.5 + 0.5;
    float h = iB.w;
    world = mix( iA.xyz, iB.xyz, t );
    float px = pxAt( - ( viewMatrix * vec4( world, 1.0 ) ).z );
    float top = h + max( 0.03, px * 2.0 );
    world.y += ( q.y * 0.5 + 0.5 ) * top;
    vPos = vec3( iC.x + t * length( iB.xyz - iA.xyz ), ( q.y * 0.5 + 0.5 ) * top, h );
    vRay.x = px;
    gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
    FAR_DEPTH
    return;
  }
  vec4 mv = viewMatrix * vec4( iA.xyz, 1.0 );
  float px = pxAt( - mv.z );
  float r = max( iB.w, uMinPx * ( form < 6.5 ? 3.0 : 4.0 ) * px );
  // 擦身的環越過鏡頭時不蓋住準星：畫面上有上限。
  if ( form > 7.5 ) r = min( r, uMinPx * 13.0 * px );
  mv.xy += q * r;
  vPos = vec3( q, 0.0 );
  vRay.x = px / r;
  vRay.y = - mv.z;
  vUv = q;
  vParams.x = 1.0;
  gl_Position = projectionMatrix * mv;
  FAR_DEPTH
}
`;

const FRAGMENT = /* glsl */ `
${GLSL_COLOR}
${GLSL_FRAGMENT}
uniform sampler2D tNoise;
uniform mat4 uCamWorld;
uniform float uMinPx;
uniform float uTime;
uniform float uDetail;     // 0 = 低畫質：只有外框與填滿
uniform float uUnderlay;
uniform vec4 uThreat;      // 齒框寬 m、深色底、填滿、邊線亮度
varying vec3 vPos;
varying vec3 vRay;
flat varying vec4 fA;
flat varying vec4 fB;
flat varying vec4 fC;
flat varying vec4 fD;
flat varying vec4 fE;
const vec3 BLACK = vec3( 0.0021, 0.0024, 0.0033 );
bool flagged( float f ) { return mod( floor( fD.w / f ), 2.0 ) > 0.5; }
float inside( float x, float w ) { return smoothstep( - w, w, x ); }
/** 箭頭：u 沿著寬度、v 沿著方向（尖端 = tip）。 */
float chevron( float u, float v, float tip, float half_, float thick, float aa ) {
  float d = abs( v + abs( u ) * 0.8 - tip ) - thick;
  return ( 1.0 - smoothstep( - aa, aa, d ) ) * ( 1.0 - smoothstep( half_ - aa, half_ + aa, abs( u ) ) );
}
void over( inout vec4 o, vec4 c ) { o = c + o * ( 1.0 - c.a ); }
void main() {
  float form = fA.w;
  int role = int( fE.x + 0.5 );
  int element = int( fE.y + 0.5 );
  bool dashed = flagged( ${FLAG_DASHED}.0 );
  bool neutral = flagged( ${FLAG_NEUTRAL}.0 );
  float fill = clamp( fC.w, 0.0, 1.0 );
  // 飽和的紅太亮會被色調映射洗成粉紅：大面積壓暗，只有細線接近全亮。
  vec3 red = flatColor( role ) * ( role == 0 ? 0.54 : 1.0 );
  vec3 glow = glowOf( role, uThreat.w * fD.z * 0.5 );
  vec4 o = vec4( 0.0 );
  if ( form < 3.5 ) {
    vec2 p = vPos.xz;
    float cover = 1.0;
    float dist = viewDepth();
    if ( uDepthOn > 0.5 ) {
      // 投影盒的大部分像素落在形狀外面（後方的地面、牆）：先用一個深度樣本剔除，留下的才算法線與內插。
      vec3 q = cameraPosition + vRay * ( texelFetch( tLinear, ivec2( gl_FragCoord.xy * 0.5 ), 0 ).r / viewDepth() ) - fA.xyz;
      float slack = 0.5 + 0.004 * dot( q + fA.xyz - cameraPosition, q + fA.xyz - cameraPosition ) / max( abs( cameraPosition.y - fA.y ), 0.5 );
      float far_ = form < 0.5 ? fB.w : length( vec2( fB.w, fC.x + max( fC.y, fC.z ) ) );
      if ( abs( q.y ) > 0.9 + slack || dot( q.xz, q.xz ) > ( far_ + slack ) * ( far_ + slack ) ) discard;
      vec3 n = vec3( 0.0 );
      dist = sceneDepth( n );
      vec3 d = cameraPosition + vRay * ( dist / viewDepth() ) - fA.xyz;
      if ( abs( d.y ) > 0.9 ) discard;
      cover = smoothstep( 0.3, 0.6, ( mat3( uCamWorld ) * n ).y ) * smoothstep( 0.9, 0.63, abs( d.y ) );
      p = vec2( d.x * fB.y - d.z * fB.x, d.x * fB.x + d.z * fB.y );
      if ( cover < 0.01 ) discard;
    }
    // 一個像素在這個方向上多寬（m）：斜看時沿視線的方向被拉長。
    float px = dist * uProjInv.y * 2.0 * uRes.w;
    float slant = 1.0 / max( 0.08, abs( vRay.y ) / max( length( vRay ), 1e-3 ) );
    vec2 vd = vec2( vRay.x * fB.y - vRay.z * fB.x, vRay.x * fB.x + vRay.z * fB.y );
    vd /= max( length( vd ), 1e-3 );
    // e = 離邊緣多遠（往內為正）、s = 沿著邊緣的公尺數、dir = 邊緣的法線、f = 填滿的座標 0–1。
    float e; float s; vec2 dir; float f; float perimeter = 0.0; float reach;
    float rm = length( p );
    float ang = rm > 1e-4 ? atan( p.x, p.y ) : 0.0;
    if ( form < 0.5 ) {
      dir = p / max( rm, 1e-3 );
      e = fB.w - rm;
      reach = fB.w;
      s = ang * fB.w;
      perimeter = 6.2831853 * fB.w;
      f = clamp( ( rm - fC.x ) / max( fB.w - fC.x, 1e-3 ), 0.0, 1.0 );
      if ( fC.x > 0.0 && rm - fC.x < e ) { e = rm - fC.x; s = ang * fC.x; perimeter = 6.2831853 * fC.x; }
      if ( fC.y < 3.14 ) {
        // 扇形的兩側直邊。
        float side = rm * sin( clamp( fC.y - abs( ang ), -1.5, 1.5 ) );
        if ( side < e ) { e = side; s = rm; perimeter = 0.0; dir = vec2( cos( ang ), - sin( ang ) ); }
      }
    } else if ( form < 1.5 ) {
      float over_ = abs( p.y ) - fC.x;
      float cap = p.y < 0.0 ? fC.y : fC.z;
      float hx = fB.w;
      if ( over_ > 0.0 && cap > 1e-3 ) hx *= sqrt( max( 0.0, 1.0 - ( over_ / cap ) * ( over_ / cap ) ) );
      float ex = hx - abs( p.x );
      float ey = cap - over_;
      e = min( ex, ey );
      s = ex < ey ? p.y : p.x;
      dir = ex < ey ? vec2( 1.0, 0.0 ) : vec2( 0.0, 1.0 );
      reach = fB.w;
      float total = 2.0 * fC.x + fC.y + fC.z;
      f = fE.w < 1.5 ? clamp( ( p.y + fC.x + fC.y ) / max( total, 1e-3 ), 0.0, 1.0 ) : clamp( e / max( min( fB.w, fC.x ), 1e-3 ), 0.0, 1.0 );
    } else {
      // 邊線：局部 −z 是危險的那一側，0 是判定的邊。
      e = - p.y;
      s = p.x;
      dir = vec2( 0.0, 1.0 );
      reach = 1e3;
      f = 1.0;
      if ( abs( p.x ) > fB.w ) discard;
    }
    float a2 = abs( dot( dir, vd ) );
    float pr = px * mix( 1.0, slant, a2 );
    float pt = px * mix( 1.0, slant, sqrt( max( 0.0, 1.0 - a2 * a2 ) ) );
    float aa = max( pr * 0.7, 0.004 );
    // 小圈、窄道的齒框不能吃掉內部。
    float w = min( max( uThreat.x, uMinPx * 1.6 * pr ), max( reach * 0.42, uMinPx * pr ) ) * fD.y;
    float under = max( uUnderlay, 2.0 * pr );
    if ( e < - under - aa ) discard;
    float in_ = inside( e, aa );
    float line = max( min( w * 0.22, 0.07 ) * fD.y, uMinPx * 0.5 * pr );
    if ( form < 1.5 ) {
      // 深色底、填滿、前緣的亮線。
      float later = fD.z;
      float base = flagged( ${FLAG_HOLLOW}.0 ) ? 0.0 : uThreat.y;
      over( o, vec4( BLACK * base, base ) * in_ );
      float span = form < 0.5 ? max( fB.w - fC.x, 1e-3 ) : fE.w < 1.5 ? max( 2.0 * fC.x + fC.y + fC.z, 1e-3 ) : max( min( fB.w, fC.x ), 1e-3 );
      float faa = max( ( form < 0.5 ? pr : px * mix( 1.0, slant, fE.w < 1.5 ? abs( vd.y ) : a2 ) ) / span, 1e-4 );
      float filled = 1.0 - smoothstep( fill - faa, fill + faa, f );
      vec3 tint = red;
      float dens = uThreat.z;
      if ( neutral ) dens *= 0.45;
      else if ( uDetail > 0.5 && element != 8 ) {
        // 屬性只在內部：直角的冰紋、往外的火舌、電的折線。
        vec3 el = flatColor( element );
        float m;
        if ( element == 7 ) { vec2 g = abs( fract( p * 1.3 + floor( p.yx * 1.3 ) * 0.37 ) - 0.5 ); m = 1.0 - smoothstep( 0.04, 0.09 + px * slant, min( g.x, g.y ) ); }
        else { vec4 n = textureLod( tNoise, vec2( s * 0.17, rm * 0.09 - uTime * 0.12 ), 1.0 ); m = smoothstep( 0.5, 0.72, element == 5 ? 1.0 - abs( n.r - 0.5 ) * 6.0 : n.r ); }
        tint = mix( red, el * 0.7, 0.55 * m );
        dens *= 0.8 + 0.5 * m;
      }
      float body = filled * min( 0.85, dens * ( 0.55 + 0.45 * later ) ) * in_;
      over( o, vec4( tint * body, body ) );
      float lipW = max( line, 1.6 * faa * span ) / span;
      float lip = step( 0.015, fill ) * step( fill, 0.995 ) * smoothstep( fill - lipW - faa, fill - lipW, f ) * filled * in_;
      over( o, vec4( mix( red, glow, 0.7 ), 1.0 ) * lip );
      int glyph = int( fE.z + 0.5 );
      if ( uDetail > 0.5 && glyph > 0 ) {
        float g = 0.0;
        if ( glyph == 1 && reach > 1.0 ) {
          // 往外的箭頭：走出去。
          float n = max( 6.0, floor( 6.2831853 * fB.w * 0.62 / 1.5 ) );
          float u = ( fract( ang / 6.2831853 * n + 0.5 ) - 0.5 ) * 6.2831853 * rm / n;
          float size = min( 0.42, fB.w * 0.14 );
          float slide = fract( uTime * 0.7 ) * 0.12 * fB.w;
          g = chevron( u, rm, fB.w * 0.58 + slide, size, size * 0.26, pr ) * ( 1.0 - 0.6 * fract( uTime * 0.7 ) );
        } else if ( glyph == 2 ) {
          float size = min( 0.6, fB.w * 0.5 );
          float period = max( 1.2, size * 2.6 );
          float v = mod( p.y - uTime * 3.0, period );
          g = chevron( p.x, v, size * 1.5, size, size * 0.24, max( pr, pt ) );
        } else if ( glyph == 5 ) {
          // 召喚：往中心收的四個角。
          vec2 c = abs( p ) / max( fB.w, 1e-3 );
          float k = 0.62 - 0.3 * fill;
          float t = max( 0.05, 1.4 * pr / max( fB.w, 1e-3 ) );
          float box_ = max( c.x, c.y );
          g = ( 1.0 - smoothstep( t, t * 1.5, abs( box_ - k ) ) ) * step( k * 0.45, min( c.x, c.y ) );
        }
        over( o, vec4( mix( red * 1.25, glow, 0.25 ), 1.0 ) * clamp( g, 0.0, 1.0 ) * 0.85 * in_ );
      }
    }
    // 外框：外側深色墊底、黑芯、紅線、朝內的尖齒；內部的像素不用算。
    if ( e < w + aa ) {
      float n = perimeter > 0.0 ? max( 8.0, floor( perimeter / ( w * 0.95 ) ) ) / perimeter : 1.0 / ( w * 0.95 );
      float u = s * n;
      float gate = 1.0;
      if ( dashed ) {
        float c = perimeter > 0.0 ? max( 3.0, floor( perimeter / 1.6 ) ) / perimeter : 0.625;
        float g = abs( fract( s * c ) - 0.5 );
        gate = smoothstep( 0.0, max( 0.03, pt * c ), 0.5 - g - 0.17 );
      }
      float outside = ( 1.0 - in_ ) * inside( e + under, aa );
      float band_ = in_ * ( 1.0 - inside( e - w, aa ) );
      float outer = in_ * ( 1.0 - inside( e - line, aa ) );
      float core = outer;
      if ( ! neutral ) {
        float d = e / w;
        float tooth = smoothstep( - aa / w, aa / w, ( 1.0 - 2.0 * abs( fract( u ) - 0.5 ) ) * 0.94 - d ) * in_;
        // 遠到看不出齒的時候只留外線。
        core = max( outer, tooth * smoothstep( 1.0, 0.45, pt * n ) );
      }
      float black = max( band_ * ( neutral ? 0.5 : 0.88 ), outside * 0.62 ) * gate;
      over( o, vec4( BLACK, 1.0 ) * black * ( 1.0 - core ) );
      over( o, vec4( mix( red, glow, 0.35 + 0.5 * outer ), 1.0 ) * core * gate );
    }
    o *= cover;
  } else if ( form < 4.5 ) {
    float style = fE.z;
    float wide = max( vRay.z, 1e-6 );
    float x = abs( vPos.y ) / wide;
    float aa = max( vRay.x / wide, 0.02 );
    float m = vPos.x;
    float len = vPos.z;
    float gate = 1.0;
    float width = 0.62;
    float strength = 1.0;
    if ( style < 0.5 ) gate = smoothstep( 0.0, 0.06, 0.32 + 0.16 * fill - abs( fract( m * 0.9 - uTime * 1.5 ) - 0.5 ) );
    else if ( style > 1.5 && style < 2.5 ) { gate = smoothstep( 0.0, 0.08, 0.3 - abs( fract( m * 1.1 ) - 0.5 ) ); strength = 0.5 * smoothstep( 2.0, 6.0, vRay.y ); }
    else if ( style > 2.5 && style < 3.5 ) {
      // 連線：細線上有往另一端走的箭頭。
      float v = mod( m - uTime * 5.0, 1.6 );
      float head = 1.0 - smoothstep( 0.0, 0.12, abs( v - 0.75 + x * 0.5 ) - 0.16 );
      width = mix( 0.16, 1.0, head );
    } else if ( style > 3.5 ) { gate = smoothstep( 0.0, 1.0, 1.0 - m / max( len, 1e-3 ) ) * 0.8 + 0.2; width = 0.3 + 0.25 * fill; }
    float core = ( 1.0 - smoothstep( width - aa, width + aa, x ) ) * gate * strength;
    float rim = ( 1.0 - smoothstep( width + 0.35, width + 0.35 + aa * 2.0, x ) ) * mix( 0.35, 1.0, gate ) * strength * 0.8;
    o = vec4( BLACK, 1.0 ) * rim * ( 1.0 - core );
    o += vec4( mix( red * 1.15, glow, 0.25 ), 1.0 ) * core;
    if ( uDepthOn > 0.5 ) o *= softFade( 1e3, 0.08 );
  } else if ( form < 5.5 ) {
    // 波牆：上緣亮線 = 要跳過的高度，牆面是往上的箭頭。
    float h = vPos.z;
    float y = vPos.y;
    float px = vRay.x;
    float top = max( 0.05, uMinPx * 0.8 * px );
    float edge = inside( y - h + top, px ) * ( 1.0 - inside( y - h, px ) );
    float over_ = inside( y - h, px );
    float wall_ = ( 1.0 - over_ ) * mix( 0.42, 0.16, y / max( h, 1e-3 ) ) * ( 0.55 + 0.75 * fill );
    float u = ( fract( vPos.x / 1.3 ) - 0.5 ) * 1.3;
    float arrow = uDetail > 0.5 ? chevron( u, y, h * ( 0.55 + 0.25 * fract( uTime * 0.9 ) ), 0.3, 0.07, px ) : 0.0;
    o = vec4( red * wall_, wall_ );
    over( o, vec4( BLACK, 1.0 ) * 0.7 * ( 1.0 - over_ ) * inside( y - h + top * 2.4, px ) );
    over( o, vec4( BLACK, 1.0 ) * 0.6 * over_ );
    over( o, vec4( red * 1.2, 1.0 ) * arrow * 0.9 );
    over( o, vec4( mix( red, glow, 0.8 ), 1.0 ) * edge );
    if ( uDepthOn > 0.5 ) o *= softFade( 1e3, 0.05 );
  } else {
    vec2 p = vPos.xy;
    float r = length( p );
    if ( r > 1.0 ) discard;
    float aa = max( vRay.x * 0.8, 0.01 );
    float core = 0.0;
    float dark = 0.0;
    if ( form < 6.5 ) {
      // 蓄力：黑芯、往內收的三角、越來越緊的環。
      float a = r > 1e-4 ? atan( p.y, p.x ) + uTime * 0.6 : 0.0;
      float tight = mix( 0.86, 0.4, fill );
      float ring_ = 1.0 - smoothstep( 0.05, 0.05 + aa * 1.5, abs( r - tight ) );
      float u = abs( fract( a / 6.2831853 * 4.0 ) - 0.5 ) * 2.0;
      float d = ( r - tight * 0.42 ) / max( tight * 0.58, 1e-3 );
      float tooth = step( 0.0, d ) * step( r, tight ) * smoothstep( - aa * 2.0, aa * 2.0, d * 0.5 - u );
      core = max( ring_, tooth );
      dark = ( 1.0 - smoothstep( tight * 0.95, tight * 1.15 + aa, r ) ) * ( 0.55 + 0.4 * fill );
      float dot_ = 1.0 - smoothstep( 0.12 * fill, 0.12 * fill + aa * 2.0, r );
      core = max( core, dot_ * step( 0.02, fill ) );
    } else if ( form < 7.5 ) {
      vec2 q = abs( p );
      float d = abs( q.x - q.y ) * 0.7071;
      core = ( 1.0 - smoothstep( 0.09, 0.09 + aa, d ) ) * ( 1.0 - smoothstep( 0.8, 0.8 + aa, max( q.x, q.y ) * 1.2 ) );
      dark = ( 1.0 - smoothstep( 0.2, 0.2 + aa, d ) ) * ( 1.0 - smoothstep( 0.9, 0.9 + aa, max( q.x, q.y ) * 1.12 ) );
    } else {
      core = 1.0 - smoothstep( 0.035, 0.035 + aa, abs( r - 0.84 ) );
      dark = ( 1.0 - smoothstep( 0.1, 0.1 + aa, abs( r - 0.84 ) ) ) * 0.7;
      float near_ = smoothstep( 0.5, 1.3, vRay.y );
      core *= near_;
      dark *= near_;
    }
    o = vec4( BLACK, 1.0 ) * dark * ( 1.0 - core );
    o += vec4( mix( red, glow, 0.65 ), 1.0 ) * core;
    if ( uDepthOn > 0.5 ) o *= softFade( 1e3, 0.1 );
  }
  o *= clamp( fD.x, 0.0, 1.0 );
  if ( o.a < 0.004 ) discard;
  gl_FragColor = o;
}
`;

/** 單位方塊（−1–1）；aFace = 前後兩面（四邊形用）。 */
function threatGeometry(): THREE.InstancedBufferGeometry {
  const box = new THREE.BoxGeometry(2, 2, 2);
  const g = new THREE.InstancedBufferGeometry();
  const pos = box.getAttribute('position');
  const nor = box.getAttribute('normal');
  g.setAttribute('position', pos);
  const face = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) face[i] = Math.abs(nor.getZ(i)) > 0.5 ? 1 : 0;
  g.setAttribute('aFace', new THREE.BufferAttribute(face, 1));
  g.setIndex(box.getIndex());
  g.instanceCount = 0;
  box.dispose();
  return g;
}

/** 角色在 uPal 裡的位置（VfxSystem 依 COMBAT_ROLE_IDS 的順序上傳）。 */
const roleIndex = Object.fromEntries(COMBAT_ROLE_IDS.map((r, i) => [r, i])) as Record<CombatRole, number>;

export class ThreatMesh {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly material: THREE.ShaderMaterial;
  count = 0;
  private readonly attrs: InstancedAttributes;
  private readonly arrays: readonly Float32Array[];

  constructor(
    readonly capacity: number,
    readonly style: ThreatStyle = THREAT_STYLE,
  ) {
    const geometry = threatGeometry();
    this.attrs = new InstancedAttributes(geometry, capacity, { iA: 4, iB: 4, iC: 4, iD: 4, iE: 4 });
    this.arrays = ['iA', 'iB', 'iC', 'iD', 'iE'].map((n) => this.attrs.array(n));
    // 共用的 uniform（深度、鏡頭、角色色）由 VfxSystem.share() 換成特效系統的；沒有特效系統的測試用這裡的預設值。
    this.material = new THREE.ShaderMaterial({
      name: 'fx:threat',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uLift: { value: style.lift },
        uUnderlay: { value: style.underlay },
        uThreat: { value: new THREE.Vector4() },
        uTime: { value: 0 },
        uDetail: { value: 1 },
        uMinPx: { value: FRAME_MIN_PIXELS },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'fx:threats';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  begin(time: number, detail: boolean): void {
    this.count = 0;
    const u = this.material.uniforms;
    const s = this.style;
    u.uLift!.value = s.lift;
    u.uUnderlay!.value = s.underlay;
    (u.uThreat!.value as THREE.Vector4).set(s.frameWidth, s.baseAlpha, s.fillAlpha, s.glow);
    u.uTime!.value = time % 600;
    u.uDetail!.value = detail ? 1 : 0;
  }

  write(s: Readonly<ShapeDraw>): void {
    if (this.count >= this.capacity || !(s.a > 0)) return;
    const slot = this.count++;
    const i = slot * 4;
    const [A, B, C, D, E] = this.arrays as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array];
    const flat = FORM[s.form] < 3.5;
    A[i] = s.x;
    A[i + 1] = s.y;
    A[i + 2] = s.z;
    A[i + 3] = FORM[s.form];
    B[i] = flat ? Math.sin(s.yaw) : s.tx;
    B[i + 1] = flat ? Math.cos(s.yaw) : s.ty;
    B[i + 2] = flat ? 0 : s.tz;
    B[i + 3] = s.a;
    C[i] = s.b;
    C[i + 1] = s.c;
    C[i + 2] = s.d;
    C[i + 3] = s.fill;
    D[i] = s.frame;
    D[i + 1] = s.frameScale;
    D[i + 2] = s.bright;
    D[i + 3] = (s.dashed ? FLAG_DASHED : 0) + (s.neutral ? FLAG_NEUTRAL : 0) + (s.hollow ? FLAG_HOLLOW : 0);
    E[i] = roleIndex[s.role];
    E[i + 1] = roleIndex[s.element];
    E[i + 2] = s.form === 'beam' ? BEAM[s.beam] : GLYPH[s.glyph];
    E[i + 3] = FILL[s.fillMode];
    this.attrs.touch(slot);
  }

  end(): void {
    this.attrs.flush();
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

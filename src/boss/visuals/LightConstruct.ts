// Boss 的光構（M7-15、M7-16）：刻度環、光牆、地面扇區與短刺、落點圓、連結與導引線、入口閘門、波牆、晶針、召喚的門。
// 全部用同一段著色器（uMode 分支），只算一支程式。平常的裝飾一律調淡、不用滿版的訊號紅；出招時才亮。
//
// 形狀照視覺語言（fx/language/VisualLanguage.ts）：
//   波牆 = 跳過：往外擴散的低牆，上緣亮線就是判定高度，半徑與厚度直接用 RingWaveField
//   換位 = 扇區畫滿，安全區只有象牙白虛線（FLOOR_STYLE.ice）
//   召喚 = 直立的門：第一個畫面就是完整的門框，和投射物的蓄力光不會混淆；不會傷人，所以是骨白、沒有朝內的尖齒（M7-19）
//   光牆 = 跳過：低牆、上緣亮線就是判定高度、牆面朝上的箭紋；長度、厚度、高度直接用 LaserWallField 的判定值
//   扇區 = 離地：貼地的網格加朝上的短刺；範圍直接用 ArcPattern 的極座標
//   澆道 = 換位：整條道畫滿、熔流由中央的溝往兩側漲，漲到邊就是生效；安全的道只有象牙白虛線（道寬與節拍直接用 PourField）
//   爆燃 = 躲到掩體後：照得到的地面發熱，柱子後的扇形是暗的、鑲象牙白虛線（柱子的輪廓點由呼叫端用判定的爐心位置算）
//   根列 = 換位：和澆道同一個畫法，中間換成從中線往兩側裂開的地縫，裂到邊就是竄出（RootLaneField）
//   花區 = 走進空隙：花瓣長到外緣就是綻放，外緣 = 判定半徑；圈外一道象牙白虛線（BloomField）
//   落點圓 = 離開：圓形、外緣一圈朝外的箭齒；半徑 = 爆炸半徑 + 玩家的半徑（腳底站在圈裡就會被打到）；最先落地的框較粗，其餘較暗
// 敵方的邊一律訊號紅加黑邊（fxRim）；屬性色（電弧紫）只在邊框以內。環只是演出：弱點方向會讓開，不透明度有上限（CORE_GUARD）。
// 位置都在 uniform 裡，每畫面不配置記憶體、不改頂點緩衝。
import * as THREE from 'three';
import type { RingWaveField } from '@/boss/frostHazards';
import type { BurstField, LaneView, PourField } from '@/boss/castHazards';
import type { BloomField, RootLaneField } from '@/boss/sproutHazards';
import type { ArcField, ArcFloor, LaserWallField } from '@/boss/hazards';
import { FX_LOOK_UNIFORMS, GLSL_FX_RIM } from '@/fx/instanced';
import { roleHex, type CombatRole } from '@/fx/language/VisualLanguage';
import { calibratedGlow } from '@/world/LookProfile';

export const LIGHT_MODE = { ring: 0, wall: 1, floor: 2, spike: 3, spot: 4, beam: 5, gate: 6, mist: 7, wave: 8, needle: 9, mark: 10, forge: 11, hand: 12, flower: 13 } as const;
export const MAX_WALL = 6;
export const MAX_SPOT = 10;
export const MAX_BEAM = 14;
export const MAX_WAVE = 5;
export const MAX_MARK = 4;
/** 花：一批最多 14 朵（狂暴），前一批綻放的瞬間下一批已經長出來。 */
export const MAX_FLOWER = MAX_BEAM * 2;
/** 花的外緣往外多遠是象牙白虛線（m；花與花至少隔 1.4 m，不會畫進隔壁）。 */
export const FLOWER_SAFE = 0.42;
/** 波牆前方先結霜的地面（m）。 */
export const WAVE_FROST = 1;
const MAX_ZONE = 4;
/** 電弧短刺的高度（m；視覺語言「離地」的高度）與一邊幾格。 */
export const SPIKE_HEIGHT = 0.4;
const SPIKE_GRID = 30;
/** 地面扇區的畫法：arc 電弧（離地）、ice 結冰（換位：安全區有象牙白虛線）。 */
export const FLOOR_STYLE = { arc: 0, ice: 1, quake: 2 } as const;
/** 整片地面的畫法：pour 澆道、blaze 爆燃、root 根列。 */
export const FORGE_STYLE = { pour: 0, blaze: 1, root: 2 } as const;
/** 光構巨手：21 個關節（手腕、五指各四個），23 段。 */
export const HAND_JOINTS = 21;
/** 爆燃安全區往內縮多少（m）：畫面只會比判定小，站在虛線裡一定安全。 */
export const BLAZE_MARGIN = 0.12;
/** 晶核周圍（視線離晶核幾公尺以內）光構的不透明度上限：準星對著晶核時，環不會蓋住它。 */
export const CORE_GUARD = { inner: 1.5, outer: 2.8, cap: 0.12 } as const;

export const BEAM_STYLE = { chain: 0, guide: 1, ray: 2, vein: 3, iron: 4, call: 5 } as const;
/** 判定是「玩家的膠囊碰到」的圓（冰柱、鍛擊、花、飛彈落點）：畫面往外多畫一個玩家半徑（m），腳底站在圈裡 = 會被打到。 */
export const HIT_PAD = 0.35;
/** 訊號紅的亮度倍率（uThreat = 剛好會泛光的亮度）。 */
export const THREAT_LEVEL = 0.15;
/** 後面才生效的落點圓調暗多少。 */
export const LATER_DIM = 0.55;

const VS = /* glsl */ `
uniform int uMode;
uniform float uTime;
uniform vec4 uItem[ ${MAX_BEAM} ];
uniform vec4 uItemB[ ${MAX_BEAM} ];
uniform vec4 uItemC[ ${MAX_BEAM} ];
uniform vec4 uParam;
uniform vec4 uFloor;
uniform vec4 uCore;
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
    if ( uParam.w > 0.5 ) beat = 1.0;
    float hgt = mix( ${SPIKE_HEIGHT.toFixed(2)}, uCore.w, step( 0.5, uParam.w ) ) * ( uParam.x < 0.5 ? 0.45 * smoothstep( 0.25 * h1, 1.0, uParam.y ) : ( uParam.x < 1.5 ? mix( 0.85, beat, FLICK ) : 1.0 - uParam.y ) );
    w = vec4( uFloor.x + d.x + position.x * 0.13, uFloor.y + position.y * hgt, uFloor.z + d.y + position.z * 0.13, 1.0 );
    if ( on < 0.5 || hgt < 0.01 ) w.xyz = vec3( 0.0, - 1e4, 0.0 );
  } else if ( uMode == ${LIGHT_MODE.spot} ) {
    vec4 q = uItem[ int( aIdx + 0.5 ) ];
    vI = uItemB[ int( aIdx + 0.5 ) ];
    float R = q.w + ${HIT_PAD.toFixed(2)};
    vP = position * R;
    w = vec4( q.xyz + vec3( vP.x, 0.0, vP.y ), 1.0 );
    // 亮度併進不透明度；x 的整數部分 = 是不是最先落地的那一個。
    vI.y *= 1.0 - vI.z;
    vI.x = min( vI.x, 0.999 ) + ( vI.z > 0.0 ? 0.0 : 1.0 );
    vI.z = R;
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
  } else if ( uMode == ${LIGHT_MODE.wave} ) {
    // 波牆：position = (一圈的比例, 半徑代號 −1 內面／1 外面／2 前方結霜的外緣, 高度 0–1)、normal.x = 哪一面。
    // uItem = 半徑、立起的比例、不透明度、種子；uParam = 高、厚、結霜寬、亮度；uFloor = 原點。
    vec4 q = uItem[ int( aIdx + 0.5 ) ];
    float r = max( 0.0, q.x + ( position.y > 1.5 ? uParam.y * 0.5 + uParam.z : position.y * uParam.y * 0.5 ) );
    float a = position.x * 6.2831853;
    float y = position.z * uParam.x * q.y;
    w = vec4( uFloor.xyz + vec3( cos( a ) * r, y + 0.03, sin( a ) * r ), 1.0 );
    if ( q.z <= 0.0 ) w.xyz = vec3( 0.0, - 1e4, 0.0 );
    vP = vec3( position.x, y, position.y - 1.0 );
    vI = q;
  } else if ( uMode == ${LIGHT_MODE.needle} ) {
    // 晶針：uFloor = 中心、轉角；uParam = 半徑、不透明度、熱度、亮著幾根；uItem0 = 指向與轉過去的比例；
    // uItem1 = 長、粗、高度、外傾；uItem2 = 散開 m、墜落 m、長出來 0–1、根數；uItem3 = 冠（1）或排（0）。
    vec4 L = uItem[ 1 ];
    vec4 S = uItem[ 2 ];
    float crown = uItem[ 3 ].x;
    float h1 = hash11( aIdx + 5.0 );
    float h2 = hash11( aIdx * 2.3 + 9.0 );
    float a = uFloor.w + aIdx / max( S.w, 1.0 ) * 6.2831853 + ( h1 - 0.5 ) * 0.16 * crown;
    vec3 rad = vec3( cos( a ), 0.0, sin( a ) );
    float g = clamp( S.z * 1.7 - h2 * 0.7, 0.0, 1.0 );
    float len = L.x * g * mix( 0.9 + 0.2 * h1, mix( 0.34 + 0.36 * h1, 1.0, step( mod( aIdx, 4.0 ), 0.5 ) ), crown );
    vec3 rest = normalize( vec3( 0.0, 1.0, 0.0 ) + rad * L.w * ( 0.6 + 0.8 * h2 ) );
    vec3 ax = normalize( mix( rest, uItem[ 0 ].xyz + rad * 0.02, uItem[ 0 ].w ) + vec3( 1e-4, 0.0, 0.0 ) );
    // 碎開的先往外彈、各自歪一點，再往下掉。
    ax = normalize( ax + vec3( h1 - 0.5, h2 - 0.5, h1 - h2 ) * min( S.x * 0.5, 1.2 ) + vec3( 0.0, 1e-4, 0.0 ) );
    vec3 c = uFloor.xyz + rad * ( uParam.x + S.x * ( 0.6 + 1.4 * h2 ) ) + vec3( 0.0, L.z + ( h2 - 0.5 ) * 0.5 * ( 1.0 - crown ) - S.y * ( 0.7 + 0.6 * h1 ), 0.0 ) + ax * len * 0.5 * crown;
    vec3 sx = normalize( cross( ax, abs( ax.y ) < 0.9 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 ) ) );
    vec3 sz = cross( sx, ax );
    float wid = L.y * g * ( 0.7 + 0.6 * h1 );
    w = vec4( c + ax * position.y * len + ( sx * position.x + sz * position.z ) * wid, 1.0 );
    vN2 = sx * normal.x + ax * normal.y * 0.15 + sz * normal.z;
    vI = vec4( step( aIdx + 0.5, uParam.w ), h1, 0.0, 0.0 );
    if ( g <= 0.0 || vI.x < 0.5 || aIdx > S.w - 0.5 ) w.xyz = vec3( 0.0, - 1e4, 0.0 );
  } else if ( uMode == ${LIGHT_MODE.hand} ) {
    // 巨手：normal = (起點關節, 終點關節, 粗細 m)；關節在 uItem 0–13、uItemB 0–6。
    int ja = int( normal.x + 0.5 );
    int jb = int( normal.y + 0.5 );
    vec3 a = ja < ${MAX_BEAM} ? uItem[ ja ].xyz : uItemB[ ja - ${MAX_BEAM} ].xyz;
    vec3 b = jb < ${MAX_BEAM} ? uItem[ jb ].xyz : uItemB[ jb - ${MAX_BEAM} ].xyz;
    float wid = normal.z * uParam.x;
    // 掌骨從手腕外面一點開始，不擠成一個點。
    if ( ja == 0 ) a = mix( a, b, 0.24 );
    vec3 dir = b - a;
    float len = max( length( dir ), 1e-3 );
    dir /= len;
    vec3 p = mix( a, b, position.x ) + dir * ( position.x * 2.0 - 1.0 ) * wid * 0.5;
    vec3 side = cross( dir, normalize( cameraPosition - p + vec3( 0.0, 1e-4, 0.0 ) ) );
    p += side / max( length( side ), 1e-3 ) * position.y * wid * 0.5;
    w = vec4( p, 1.0 );
    vP = vec3( mix( - wid * 0.5, len + wid * 0.5, position.x ), position.y * wid * 0.5, len );
    vI = vec4( wid * 0.5, aIdx, 0.0, 0.0 );
    vN2 = vec3( step( normal.x, 0.5 ), 0.0, 0.0 );
  } else if ( uMode == ${LIGHT_MODE.flower} ) {
    // 花：uItem／uItemB = (x, z, 長大 0–1、綻放後 0–1（−1 = 還沒）)；uParam.x = 半徑；uFloor.y = 地板。
    int n = int( aIdx + 0.5 );
    vec4 q = n < ${MAX_BEAM} ? uItem[ n ] : uItemB[ n - ${MAX_BEAM} ];
    vP = position * ( uParam.x + 0.85 );
    vI = vec4( q.z, q.w, q.x, 0.0 );
    w = vec4( q.x + vP.x, uFloor.y, q.y + vP.y, 1.0 );
    if ( q.z < 0.0 ) w.xyz = vec3( 0.0, - 1e4, 0.0 );
  } else if ( uMode == ${LIGHT_MODE.mark} ) {
    // 召喚的門：直立、只繞 y 軸面向鏡頭。uItem = 位置、不透明度；uItemB.x = 進度。
    vec4 q = uItem[ int( aIdx + 0.5 ) ];
    vI = vec4( q.w, uItemB[ int( aIdx + 0.5 ) ].x, 0.0, 0.0 );
    vec2 f = cameraPosition.xz - q.xz + vec2( 1e-3, 0.0 );
    f /= max( length( f ), 1e-3 );
    vP = position * vec3( 1.25, 2.0, 1.0 );
    w = vec4( q.xyz + vec3( f.y, 0.0, - f.x ) * vP.x + vec3( 0.0, vP.y, 0.0 ), 1.0 );
    if ( q.w <= 0.0 ) w.xyz = vec3( 0.0, - 1e4, 0.0 );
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
// 太亮的紅會被色調映射洗成粉紅、分不出是不是敵方：壓到仍然飽和的亮度（M7-19）。
#define THREAT ( uThreat * ${THREAT_LEVEL.toFixed(2)} )
uniform vec3 uFill;
uniform vec3 uWeakC;
uniform vec3 uSafe;
uniform vec3 uCalm;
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
    o = fxRim( THREAT * uParam.w, core * al, min( 1.0, core * 1.3 ) * al );
  } else if ( uMode == ${LIGHT_MODE.wall} ) {
    // 光牆：uParam = 內半徑、高、厚、預警進度（1 = 作用中，> 1 = 淡出）；uCore.w = 時間語法的亮度。
    float y = vP.y;
    float h = uParam.y;
    float px = fwidth( y ) + 1e-4;
    // 上緣亮線 = 要跳過的高度，遠處至少約 3 像素。
    float tw = max( 0.075, 2.0 * px );
    float top = 1.0 - smoothstep( tw, tw + 0.02 + px, h - y );
    float low = 1.0 - smoothstep( 0.03, 0.05 + px, y );
    float ends = band( vP.x, vI.x, 0.1 ) + band( vP.x, uParam.x, 0.1 );
    float q = min( uParam.w, 1.0 );
    float lit = step( vP.x, mix( uParam.x, vI.x, q ) );
    // 朝上的箭紋。
    float u = abs( fract( vP.x / 1.2 ) - 0.5 ) * 1.2;
    float v = y / h + u * 0.85;
    float arrow = step( u, 0.34 ) * step( 0.5, fract( v * 1.6 - uTime * 0.9 ) );
    float tick = band( fract( vP.x + 0.5 ), 0.5, 0.05 ) * step( y, 0.18 );
    float body = uParam.w < 1.0 ? mix( 0.12, 0.72, lit ) : 0.95;
    if ( abs( vN2.y ) > 0.5 ) { top = smoothstep( 0.3, 0.36, abs( vP.z ) ); arrow = 0.0; low = 0.0; tick = 0.0; }
    float line = clamp( max( top, max( max( low * 0.7, ends ), tick ) ), 0.0, 1.0 );
    float core = clamp( max( line, body * 1.02 + arrow * mix( 0.1, 0.42, lit ) ), 0.0, 1.0 );
    float f = uParam.w > 1.0 ? max( 0.0, 2.0 - uParam.w ) : 1.0;
    o = fxRim( THREAT * ( 0.24 + 0.3 * arrow * lit + 0.76 * line + 0.6 * top ) * max( uCore.w, 2.4 * top ), core * f, min( 1.0, body + 0.3 ) * f );
  } else if ( uMode == ${LIGHT_MODE.floor} ) {
    // 扇區：uItem = (r0, r1, a0, a1)；uParam = 階段、進度、亮度。
    vec2 d = vW.xz - uFloor.xz;
    float r = length( d );
    float a = atan( d.y, d.x );
    float inside = 0.0;
    float edge = 1e3;
    float fill = 0.0;
    float away = 1e3;
    float run = 0.0;
    for ( int i = 0; i < ${MAX_ZONE}; i ++ ) {
      vec4 z = uItem[ i ];
      if ( z.y <= 0.0 ) break;
      // 震波：外緣是膠囊碰到就中（內緣是腳底站回圈內）。
      if ( uParam.w > 1.5 ) z.y += ${HIT_PAD.toFixed(2)};
      float full = step( 6.28, z.w - z.z );
      float aa = a;
      if ( aa < z.z - 1e-4 ) aa += TAU;
      if ( aa < z.z - 1e-4 ) aa += TAU;
      // 在扇區外面：離邊界多遠（安全區的虛線用）。
      float dr = max( z.x - r, r - z.y );
      float da = full > 0.5 || aa <= z.w ? - 1e3 : r * sin( min( min( aa - z.w, z.z + TAU - aa ), 1.57 ) );
      float od = max( dr, da );
      if ( od < away ) { away = od; run = da > dr ? r : a * r; }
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
    float ice = uParam.w;
    if ( uParam.x < - 0.5 ) {
      // 下一段的提示：只有外緣淡淡一條線。
      o = fxRim( THREAT * uParam.z, inside * ( 1.0 - smoothstep( 0.07, 0.07 + fwidth( r ), edge ) ), 0.0 );
      gl_FragColor = o;
      return;
    }
    if ( inside < 0.5 && ( ice < 0.5 || away > 1.2 ) ) discard;
    // 主地板的外緣也是邊。
    vec2 rim = uFloor.w - abs( d );
    edge = min( edge, min( rim.x, rim.y ) );
    // 遠處至少約 3 px；紅線內側留一段乾淨的黑，不混進電弧的紫。
    float lw = max( 0.2, 2.4 * fwidth( edge ) );
    float fr = 1.0 - smoothstep( lw, lw + fwidth( r ) + fwidth( edge ), edge );
    float black = 1.0 - smoothstep( lw * 2.25, lw * 3.0, edge );
    float g = max( band( fract( d.x / 1.5 ), 0.5, 0.045 ), band( fract( d.y / 1.5 ), 0.5, 0.045 ) );
    float teeth = step( edge - 0.2, 0.55 * abs( fract( ( r + a * 6.0 ) * 0.8 ) - 0.5 ) * 2.0 ) * step( 0.2, edge );
    float live = step( 0.5, uParam.x ) * ( uParam.x > 1.5 ? 1.0 - uParam.y : 1.0 );
    // 電流只有放電時才看得到：預警期間不算噪聲（整片地板都是這個著色器）。
    float bolt = live > 0.0 ? 1.0 - smoothstep( 0.0, 0.07, abs( vnoise( vW.xz * 0.6 + uTime * 1.3 ) - vnoise( vW.xz * 1.3 - uTime * 1.7 ) ) ) : 0.0;
    float warn = 1.0 - step( 0.5, uParam.x );
    float body = warn * ( 0.05 + 0.12 * fill + g * ( 0.2 + 0.4 * fill ) ) + live * ( 0.16 + 0.45 * g + 0.8 * bolt * fxFlicker( 0.7 + 0.3 * sin( uTime * 31.0 + r ) ) );
    body *= smoothstep( lw * 1.4, lw * 3.0, edge );
    float show = max( warn, live );
    vec3 col = mix( uFill * ( 0.16 + 0.4 * g + 0.9 * bolt * live ), THREAT * 0.6, max( fr, teeth * 0.9 ) ) * uParam.z;
    o = fxRim( col, clamp( max( max( fr, teeth * 0.7 ), body ), 0.0, 1.0 ) * show, max( black * 0.8, 0.42 * ( warn * fill + live ) ) * show );
    if ( inside < 0.5 ) {
      // 安全區：貼著邊界的象牙白虛線，裡面保持乾燥（什麼都不畫）。
      float dash = step( 0.38, fract( run / 1.5 ) );
      float w1 = band( away, 0.6, 0.17 ) * dash;
      o = fxRim( uSafe * 0.8, w1 * show, band( away, 0.6, 0.36 ) * dash * 0.8 * show );
    } else if ( ice > 1.5 ) {
      // 震波要掃過的地面：石板從內往外一格一格變紅，填滿 = 掃過。
      float hotp = max( fill * warn, live );
      float seam = max( g, 1.0 - smoothstep( 0.0, 0.05, abs( vnoise( vW.xz * 0.6 + uTime * 1.3 ) - 0.5 ) ) );
      float ln = max( fr, teeth * 0.85 );
      o = fxRim( mix( uFill * ( 0.05 + 0.34 * seam ) * ( 0.35 + 0.65 * hotp ), THREAT * 0.65, ln ) * uParam.z, clamp( max( ln, 0.1 + 0.42 * hotp + 0.25 * seam * hotp ), 0.0, 1.0 ) * show, max( black * 0.8, 0.3 + 0.2 * hotp ) * show );
    } else if ( ice > 0.5 ) {
      // 結冰：從邊緣往內長，長滿 = 生效。冰面的裂紋是兩層雜訊的交線。
      float reach = warn > 0.5 ? uParam.y * 13.5 : 99.0;
      float d1 = reach - edge - ( vnoise( vW.xz * 0.9 ) - 0.5 ) * 2.2;
      float iced = smoothstep( 0.0, 0.35, d1 );
      float front_ = iced * ( 1.0 - smoothstep( 0.35, 1.0, d1 ) ) * warn;
      float c1 = abs( vnoise( vW.xz * 0.8 + 3.0 ) - vnoise( vW.xz * 0.8 + 41.0 ) );
      float crack = 1.0 - smoothstep( 0.0, 0.05, c1 );
      float cell = vnoise( vW.xz * 2.3 );
      vec3 ic = uFill * ( 0.16 + 0.12 * cell + 0.3 * crack + 0.5 * front_ + 0.12 * live );
      float ia = iced * ( 0.42 + 0.16 * cell + 0.3 * crack + 0.3 * front_ + 0.2 * live );
      float ln = max( fr, teeth * 0.85 );
      o = fxRim( mix( ic, THREAT * 0.85, ln ) * uParam.z, clamp( max( ln, ia ), 0.0, 1.0 ) * show, max( black * 0.8, 0.16 ) * show );
    }
  } else if ( uMode == ${LIGHT_MODE.spike} ) {
    float y = clamp( vP.y, 0.0, 1.0 );
    o = fxRim( mix( uFill, THREAT, 1.0 - y ) * uParam.z, 0.95, 1.0 );
  } else if ( uMode == ${LIGHT_MODE.spot} ) {
    // 落點圓：vI = 進度、不透明度、半徑、鎖定。
    float R = vI.z;
    float r = length( vP.xy );
    if ( ( vI.y <= 0.0 && vI.w <= 0.0 ) || r > R ) discard;
    float first = step( 1.0, vI.x );
    float k_ = fract( vI.x );
    float a = atan( vP.y, vP.x );
    float px = fwidth( r );
    // 最先落地的框較粗；遠處至少約 3 像素。
    float fw = max( mix( 0.09, 0.17, first ), 2.2 * px );
    float fr = 1.0 - smoothstep( fw, fw + px, R - r );
    float k = fract( a / TAU * 12.0 ) - 0.5;
    // 箭齒尖端朝外、剛好碰到邊。
    float arrow = step( abs( k ) * 1.5, ( R - r ) * 1.1 ) * step( R - 0.62, r ) * step( ( R - r ) * 1.1 - 0.34, abs( k ) * 1.5 );
    float fill = 1.0 - smoothstep( k_ * R - px, k_ * R + px, r );
    float lead = fill * smoothstep( k_ * R - 0.1 - px, k_ * R - 0.1, r );
    // 大的圓（鍛擊）填滿的部分以深色為主，看得到地面。
    float big = smoothstep( 2.75, 3.75, R );
    // 影子（vI.w）：比紅圈早出現，越接近落地越小越黑。
    float shade = vI.w * ( 1.0 - smoothstep( 0.15, 1.0, r / ( R * ( 1.15 - 0.5 * k_ ) ) ) ) * ( 0.55 + 0.35 * k_ );
    // 由下往上疊：深色墊底與黑色齒帶、暗紅的填滿、亮的外框與前緣。
    float dark = max( shade, uRim * vI.y * max( 0.8 * ( 1.0 - smoothstep( 0.6, 0.72, R - r ) ), 0.22 ) );
    float body = fill * mix( 0.4, 0.22, big ) * vI.y;
    float line = max( max( fr, arrow ), lead * 0.85 ) * vI.y;
    vec4 c = vec4( uRimColor * dark, dark );
    c = vec4( THREAT * 0.55 * body, body ) + c * ( 1.0 - body );
    c = vec4( THREAT * line, line ) + c * ( 1.0 - line );
    o = vec4( c.rgb / max( c.a, 1e-3 ), c.a );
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
      o = fxRim( THREAT * vI.z * ( 0.7 + 1.3 * run ), link * al * ends * guard(), 0.35 * link * al * ends * guard() );
    } else if ( vI.x < 1.5 ) {
      // 導引線：琥珀色虛線，往晶核流。
      float c = fract( vP.x / 1.4 - uTime * 0.8 );
      float dash = step( s, 0.85 * ( 1.0 - c / 0.5 ) ) * step( c, 0.5 );
      float ends = smoothstep( 3.0, 7.0, vP.x ) * smoothstep( 2.0, 4.0, vP.z - vP.x );
      o = vec4( uWeakC * vI.z, dash * al * ends );
    } else if ( vI.x > 4.5 ) {
      // 召喚：骨白的虛線，一節一節往門走（不會傷人，不是瞄準線）。
      float c = fract( vP.x / 1.1 - uTime * 1.6 );
      float bead = 1.0 - smoothstep( 0.55, 0.8, length( vec2( ( c - 0.5 ) * 2.4, s ) ) );
      float run = step( vP.x / vP.z, vI.y );
      o = fxRim( uCalm * vI.z, bead * al * run, bead * 0.4 * al * run );
    } else if ( vI.x > 3.5 ) {
      // 鐵鏈：深色的鏈環、邊緣一點熔金；繃緊時（進度）越來越亮。
      float c = vP.x / 1.7;
      float odd = step( 0.5, fract( c * 0.5 ) );
      vec2 e = vec2( ( fract( c ) - 0.5 ) * 1.7, vP.y * vN2.y * 0.5 ) / vec2( 1.05, vN2.y * 0.48 );
      float d = length( e );
      float fw = fwidth( vP.y ) * 1.5;
      float link = mix( 1.0 - smoothstep( 0.24, 0.3 + fw, abs( d - 0.72 ) ), ( 1.0 - smoothstep( 0.3, 0.36 + fw, s ) ) * step( abs( e.x ), 0.98 ), odd );
      float lit = mix( 1.0 - smoothstep( 0.02, 0.1 + fw, abs( d - 0.56 ) ), 1.0 - smoothstep( 0.02, 0.07 + fw, s ), odd );
      o = vec4( mix( vec3( 0.03, 0.026, 0.024 ), uFill * vI.z, lit * ( 0.06 + 0.7 * vI.y * vI.y ) ), link * al * step( vP.x, vP.z ) );
    } else if ( vI.x > 2.5 ) {
      // 脈：細細的冷光，一下一下往核心流（平常的連結，不用訊號紅）。
      float beat = pow( 0.5 + 0.5 * sin( vP.x * 0.2 - uTime * 2.1 + vI.w ), 8.0 );
      float ends = smoothstep( 0.0, 4.0, vP.x ) * smoothstep( 0.0, 3.0, vP.z - vP.x );
      o = vec4( uFill * vI.z * ( 0.5 + 1.1 * beat ), ( 1.0 - smoothstep( 0.1, 1.0, s ) ) * al * ends * guard() * ( 0.45 + 0.55 * beat ) );
    } else {
      float line = 1.0 - smoothstep( 0.25, 1.0, s );
      float run = step( vP.x / vP.z, vI.y );
      o = fxRim( THREAT * vI.z, line * al * run, step( s, 0.95 ) * 0.5 * al * run );
    }
  } else if ( uMode == ${LIGHT_MODE.mist} ) {
    vec2 q = vW.xz * 0.22 + vec2( uTime * 0.05, - uTime * 0.035 ) * ( 1.0 + vI.x ) + vI.x * 7.3;
    float n = vnoise( q ) * 0.65 + vnoise( q * 2.7 + 3.1 ) * 0.35;
    // 靠外牆的一側淡掉，不在牆面留下一條水線。
    vec2 e = uParam.xy * 0.5 - abs( vW.xz - uFloor.xz );
    float rim = smoothstep( 0.0, 2.2 - 0.5 * vI.x, min( e.x, e.y ) );
    o = vec4( uItem[ 0 ].rgb * ( 0.6 + 0.8 * n ), uItem[ 0 ].w * rim * smoothstep( 0.2, 0.95, n + vI.x * 0.26 ) );
    if ( uItem[ 1 ].x > 2.5 && vI.x > 1.5 ) {
      // 深坑下的根網。只在最下層發光，以免和場地上的預警混在一起。
      vec2 st = vW.xz * 0.25;
      float root = 1.0 - smoothstep(0.0, 0.055, abs(vnoise(st + n * 0.55) - 0.52));
      float sap = 0.5 + 0.5 * sin(st.x + st.y - uTime * 0.8);
      o = vec4(vec3(0.03, 0.065, 0.046) + vec3(0.26, 0.42, 0.12) * root * (0.6 + 0.4 * sap), 0.9 * rim);
    } else if ( uItem[ 1 ].x > 1.5 && vI.x > 1.5 ) {
      // 熔爐的坑底：慢慢流動的熔流，大半結了黑殼（整面的亮度壓在 Bloom 閾值以下，只有裂縫亮）。
      vec2 f = vW.xz * 0.28 + vec2( uTime * 0.05, uTime * 0.03 );
      float c0 = vnoise( f + n * 0.7 );
      float c1 = 1.0 - smoothstep( 0.0, 0.09, abs( c0 - 0.5 ) );
      o = vec4( vec3( 0.03, 0.014, 0.01 ) + uItem[ 0 ].rgb * ( 0.07 + 1.3 * c1 * ( 0.5 + 0.5 * n ) ), 0.97 );
    } else if ( uItem[ 1 ].x > 0.5 && vI.x > 1.5 ) {
      // 最底層是黑色的水面：幾乎不透明，慢慢漂的細亮紋。
      float r1 = abs( vnoise( vW.xz * vec2( 0.5, 0.9 ) + uTime * 0.07 ) - vnoise( vW.xz * vec2( 0.55, 0.8 ) - uTime * 0.05 + 9.0 ) );
      o = vec4( vec3( 0.012, 0.022, 0.03 ) + uItem[ 0 ].rgb * 0.7 * ( 1.0 - smoothstep( 0.0, 0.05, r1 ) ), 0.97 );
    }
  } else if ( uMode == ${LIGHT_MODE.wave} ) {
    // 波牆：外面與內面是一排冰刺、頂上一條亮線（要跳過的高度）、前方的地面先結霜。
    float al = vI.z;
    float h = max( uParam.x * vI.y, 1e-3 );
    float cells = 40.0 * exp2( clamp( floor( log2( max( vI.x, 1.0 ) / 5.0 ) ), 0.0, 3.0 ) );
    if ( vN2.x < 0.5 ) {
      float k = clamp( vP.z, 0.0, 1.0 );
      float n = vnoise( vW.xz * 2.6 ) * 0.6 + vnoise( vW.xz * 7.0 ) * 0.4;
      float f = ( 1.0 - k ) * smoothstep( k * 0.7, 0.3 + k * 0.7, n );
      o = vec4( uFill * 0.3 * uParam.w, f * 0.75 * al );
    } else {
      float y = vP.y;
      float px = fwidth( y ) + 1e-4;
      float top = 1.0 - smoothstep( 0.06, 0.08 + px, h - y );
      float low = 1.0 - smoothstep( 0.03, 0.05 + px, y );
      float core = 0.0;
      float line = 0.0;
      for ( int k = 0; k < 2; k ++ ) {
        float c = vP.x * cells + float( k ) * 0.5;
        float id = mod( floor( c ), cells );
        float u = abs( fract( c ) - 0.5 ) * 2.0;
        float hh = h * ( 0.55 + 0.38 * hash21( vec2( id, vI.w + float( k ) * 7.0 ) ) ) * ( 1.0 - u );
        float in_ = 1.0 - smoothstep( 0.0, px, y - hh );
        core = max( core, in_ * ( k == 0 ? 0.55 : 0.8 ) );
        line = max( line, in_ * ( 1.0 - smoothstep( 0.03, 0.06 + px, hh - y ) ) );
      }
      line = max( max( top, low * 0.8 ), line * 0.75 );
      if ( vN2.x > 1.5 && vN2.x < 2.5 ) { line = smoothstep( 0.55, 0.8, abs( vP.z + 1.0 ) ); core = 0.25; }
      vec3 col = mix( uFill * ( 0.18 + 0.4 * y / h ), THREAT, line );
      o = fxRim( col * uParam.w, max( line, core * 0.8 ) * al, 0.6 * al );
    }
  } else if ( uMode == ${LIGHT_MODE.needle} ) {
    // 晶針：平常是很淡的冰，邊緣亮；熱度越高越接近黑芯紅緣。
    vec3 v = normalize( cameraPosition - vW );
    vec3 n = vN2 / max( length( vN2 ), 1e-4 );
    float f = 1.0 - abs( dot( n, v ) );
    float edge = smoothstep( 0.35, 0.95, f );
    float facet = 0.5 + 0.5 * dot( n, vec3( 0.3, 0.75, 0.59 ) );
    float tip = smoothstep( 0.1, 0.48, abs( vP.y ) );
    float hot = uParam.z;
    vec3 cold = uFill * ( 0.1 + 0.22 * facet + 0.24 * edge );
    float a = uParam.y * guard();
    float body = mix( 0.4 + 0.4 * edge + 0.14 * facet, 0.35 + 0.65 * max( edge, tip ), hot );
    o = fxRim( mix( cold, THREAT * ( 0.45 + 0.75 * max( edge, tip ) ), hot ), body * a, hot * a );
  } else if ( uMode == ${LIGHT_MODE.forge} && abs( uParam.w - 1.0 ) > 0.5 ) {
    // 澆道、根列：uFloor = 地板 (minX, minZ, maxX, maxZ)；uItem0 = (道寬, 道數, 沿哪個軸)；uItem1 = 偶數道、奇數道的 (狀態, 進度)；uParam.xy = 兩組的亮度。
    bool ax = uItem[ 0 ].z < 0.5;
    float c = ax ? vW.x - uFloor.x : vW.z - uFloor.y;
    float s = ax ? vW.z - uFloor.y : vW.x - uFloor.x;
    float C = ax ? uFloor.z - uFloor.x : uFloor.w - uFloor.y;
    float S = ax ? uFloor.w - uFloor.y : uFloor.z - uFloor.x;
    float k = clamp( floor( c / uItem[ 0 ].x ), 0.0, uItem[ 0 ].y - 1.0 );
    float lw = min( uItem[ 0 ].x, C - k * uItem[ 0 ].x );
    float u = c - k * uItem[ 0 ].x;
    float e = min( u, lw - u );
    float edge = min( e, min( s, S - s ) );
    bool even = mod( k, 2.0 ) < 0.5;
    vec2 st = even ? uItem[ 1 ].xy : uItem[ 1 ].zw;
    float br = even ? uParam.x : uParam.y;
    float px = fwidth( c ) + fwidth( s );
    if ( st.x < 0.5 ) {
      float dash = step( 0.38, fract( s / 1.5 ) );
      o = fxRim( uSafe * 0.85, band( e, 0.62, 0.19 ) * dash, band( e, 0.62, 0.4 ) * dash * 0.85 );
    } else {
      float fr = 1.0 - smoothstep( 0.17, 0.17 + px, edge );
      float teeth = step( 0.17, edge ) * step( edge - 0.17, 0.5 * ( 1.0 - abs( fract( s * 0.9 ) - 0.5 ) * 2.0 ) );
      float ln = max( fr, teeth * 0.9 );
      float half_ = lw * 0.5;
      float dc = half_ - e;
      if ( uParam.w > 1.5 ) {
        // 根列：中線一道彎曲的地縫，旁枝往兩側裂；裂到邊就是竄出。
        float mid = abs( u - lw * 0.5 - ( vnoise( vec2( s * 0.55, k * 3.1 ) ) - 0.5 ) * 1.1 );
        float grow = st.x < 1.5 ? st.y : 1.0;
        float trunk = 1.0 - smoothstep( 0.05 + 0.1 * grow, 0.09 + 0.12 * grow, mid );
        float twig = 1.0 - smoothstep( 0.015, 0.05, abs( vnoise( vW.xz * 0.95 + 5.0 ) - 0.5 ) );
        float w2 = 0.1 + grow * ( half_ - 0.1 );
        float inr = 1.0 - smoothstep( w2 - 0.05, w2 + px, dc );
        float tipr = inr * smoothstep( w2 - 0.32, w2 - 0.06, dc ) * step( st.x, 1.5 );
        float fade = st.x < 1.5 ? 1.0 : 1.0 - 0.7 * st.y;
        vec3 rc = uFill * ( 0.02 + 0.1 * twig * inr + 0.13 * trunk + 0.2 * tipr );
        o = fxRim( mix( rc, THREAT * 0.65, ln ) * br, max( ln, max( trunk * 0.6, inr * ( 0.44 + 0.2 * twig + 0.2 * tipr ) ) ) * fade, max( 0.4 * inr, 0.3 * ln ) * fade );
        gl_FragColor = o;
        return;
      }
      // 往下流的紋路（從高的一端往低的一端）。
      float n1 = vnoise( vec2( c * 1.1, s * 0.34 - uTime * 1.6 ) );
      float vein = 1.0 - smoothstep( 0.0, 0.13, abs( n1 - 0.5 ) );
      if ( st.x < 1.5 ) {
        // 預警：黑底；熔流從中央的溝漲開，前緣亮。
        float w_ = 0.16 + st.y * ( half_ - 0.16 );
        float in_ = 1.0 - smoothstep( w_ - 0.04, w_ + px, dc );
        float front_ = in_ * smoothstep( w_ - 0.3, w_ - 0.05, dc );
        vec3 col = uFill * ( 0.05 + 0.24 * vein + 0.6 * front_ );
        o = fxRim( mix( col, THREAT * 0.65, ln ) * br, max( ln, in_ * ( 0.5 + 0.25 * vein + 0.25 * front_ ) ), 0.42 );
      } else {
        // 澆注中：整條道都是熔流，漂著黑色的渣殼。
        float n2 = vnoise( vec2( c * 0.55 + 7.0, s * 0.2 - uTime * 0.9 ) );
        float crust = smoothstep( 0.46, 0.6, n2 );
        vec3 col = uFill * mix( 0.13 + 0.3 * vein, 0.02 + 0.16 * vein, crust );
        float cool = 1.0 - 0.45 * smoothstep( 0.75, 1.0, st.y );
        o = fxRim( mix( col, THREAT * 0.5, ln ) * br * cool, 0.96, 0.96 );
      }
    }
  } else if ( uMode == ${LIGHT_MODE.forge} ) {
    // 爆燃：uItem0–3 = 每根柱子的兩個輪廓點（相對爐心，由 L 到 R 逆時針）；uItem4 = (爐心 x, z, 進度, 階段 0 預警／1 放出)；uParam = 亮度、放出的閃光、內縮。
    vec2 p = vW.xz - uItem[ 4 ].xy;
    float r = length( p );
    float sd = - 1e3;
    for ( int i = 0; i < 4; i ++ ) {
      vec2 l = uItem[ i ].xy;
      vec2 q = uItem[ i ].zw;
      vec2 ln = l / max( length( l ), 1e-3 );
      vec2 qn = q / max( length( q ), 1e-3 );
      vec2 b = normalize( q - l + vec2( 1e-5, 0.0 ) );
      sd = max( sd, min( min( ln.x * p.y - ln.y * p.x, p.x * qn.y - p.y * qn.x ), ( p.x - l.x ) * b.y - ( p.y - l.y ) * b.x ) );
    }
    sd -= uParam.z;
    float a = atan( p.y, p.x );
    float pr = uItem[ 4 ].z;
    float act = step( 0.5, uItem[ 4 ].w );
    float dash = step( 0.38, fract( r / 1.5 ) );
    if ( sd > 0.0 ) {
      float w1 = band( sd, 0.42, 0.18 ) * dash;
      o = fxRim( uSafe * 0.85, w1, max( 0.34, band( sd, 0.42, 0.38 ) * dash * 0.85 ) );
    } else {
      float px = fwidth( sd );
      float fr = 1.0 - smoothstep( 0.17, 0.17 + px, - sd );
      float teeth = step( sd, - 0.17 ) * step( - sd - 0.17, 0.5 * ( 1.0 - abs( fract( r * 0.9 ) - 0.5 ) * 2.0 ) );
      float ln = max( fr, teeth * 0.9 );
      // 熱從爐心往外推：推到場邊就是放出。放射的紋路看得出光從哪裡來。
      float reach = pr * 36.0;
      float in_ = max( act, 1.0 - smoothstep( reach - 0.1, reach + 0.1, r ) );
      float front_ = in_ * smoothstep( reach - 1.4, reach, r ) * ( 1.0 - act );
      float ray = smoothstep( 0.52, 0.8, vnoise( vec2( a * 9.0 + 40.0, r * 0.16 - uTime * 1.5 ) ) );
      vec3 col = uFill * ( 0.05 + 0.2 * ray * ( 0.3 + 0.7 * in_ ) + 0.05 * in_ + 0.5 * front_ + uParam.y * ( 0.5 + 0.3 * ray ) );
      o = fxRim( mix( col, THREAT * 0.65, ln ) * uParam.x, max( ln, 0.14 + 0.2 * in_ + 0.3 * ray * in_ + 0.5 * front_ + 0.6 * uParam.y ), max( ln * 0.6, 0.3 * in_ ) );
    }
  } else if ( uMode == ${LIGHT_MODE.hand} ) {
    // 巨手：每一節是一片削角的甲片（線框、中線、很淡的填色），節與節之間留一條縫；靠近鏡頭淡掉。uParam = 倍率、不透明度、熱度、亮度。
    float R = vI.x;
    float L_ = vP.z;
    float palm = step( 3.0, vP.z / max( R, 1e-3 ) ) * vN2.x;
    float t = clamp( vP.x / max( L_, 1e-3 ), 0.0, 1.0 );
    float hw = R * mix( mix( 0.9, 0.76, t ), mix( 0.42, 0.95, t ), palm );
    float gap = 0.1 * R;
    float hl = 0.5 * L_ - gap;
    vec2 q = abs( vec2( vP.x - 0.5 * L_, vP.y ) ) - vec2( hl, hw );
    // 削角的長方形：到邊的距離（內部為正）。
    float d = min( min( - q.x, - q.y ), ( - q.x - q.y - 0.42 * R ) * 0.7071 );
    if ( d < 0.0 ) discard;
    float px = fwidth( d ) + 1e-4;
    float lw = max( 0.13 * R, px * 1.3 );
    float line = 1.0 - smoothstep( lw, lw + px, d );
    float mid = ( 1.0 - smoothstep( 0.03, 0.05 + px, abs( vP.y ) ) ) * step( 0.3 * R, d );
    float run = pow( 0.5 + 0.5 * sin( vP.x * 1.3 - uTime * 2.6 + vI.y ), 6.0 );
    float near = smoothstep( 4.0, 8.5, length( vW - cameraPosition ) );
    float al = uParam.y * near * guard();
    vec3 col = mix( uFill * ( 0.7 + 0.6 * run ), THREAT, uParam.z ) * uParam.w;
    float core = max( line, max( mid * 0.55, 0.1 ) );
    o = fxRim( col, core * al, max( line * 0.3, 0.45 * uParam.z ) * al );
  } else if ( uMode == ${LIGHT_MODE.flower} ) {
    // 花：六片花瓣從花心往外長，長到外緣就是綻放；綻放後整圈亮一下、很快淡掉。
    float R = uParam.x + ${HIT_PAD.toFixed(2)};
    float r = length( vP.xy );
    float a = atan( vP.y, vP.x );
    float px = fwidth( r );
    float hot = step( 0.0, vI.y );
    float fade = hot > 0.5 ? 1.0 - vI.y : smoothstep( 0.0, 0.06, vI.x );
    if ( r > R ) {
      float dash = step( 0.4, fract( a / TAU * 16.0 ) );
      float od = r - uParam.x;
      o = fxRim( uSafe * 0.7, band( od, ${FLOWER_SAFE}, 0.14 ) * dash * fade, band( od, ${FLOWER_SAFE}, 0.32 ) * dash * 0.75 * fade );
    } else {
      float e = R - r;
      float fr = 1.0 - smoothstep( 0.15, 0.15 + px, e );
      float teeth = step( 0.15, e ) * step( e - 0.15, 0.42 * ( 1.0 - abs( fract( a / TAU * 24.0 ) - 0.5 ) * 2.0 ) );
      float ln = max( fr, teeth * 0.9 );
      float u = abs( fract( ( a + vI.z ) / TAU * 6.0 + 0.5 ) - 0.5 ) * 2.0;
      float tip = R * ( 1.0 - 0.42 * pow( u, 1.6 ) ) * mix( 0.12 + 0.88 * vI.x, 1.0, hot );
      float petal = 1.0 - smoothstep( tip - 0.03, tip + px, r );
      float lip = petal * smoothstep( tip - 0.34, tip - 0.06, r );
      float rib = petal * ( 1.0 - smoothstep( 0.03, 0.05 + px, u * r * 0.52 ) );
      vec3 fc = uFill * ( 0.03 + 0.05 * petal * ( r / R ) + 0.17 * lip + 0.1 * rib + 0.12 * hot );
      // 最後兩成：花瓣的尖端轉紅。綻放（造成傷害）的瞬間：整圈訊號紅、一道環由內往外衝到邊，和還在長的花完全不同。
      float late = ( 1.0 - hot ) * smoothstep( 0.8, 0.95, vI.x );
      fc = mix( fc, THREAT * 0.55, max( late * lip, hot * ( 0.55 + 0.45 * petal ) ) );
      float shock_ = hot * ( 1.0 - smoothstep( 0.0, 0.3, abs( r - R * min( 1.0, 0.35 + vI.y * 1.6 ) ) ) );
      fc += THREAT * 0.5 * shock_;
      o = fxRim( mix( fc, THREAT * 0.8, ln ) * uParam.y, max( ln, max( petal * ( 0.4 + 0.3 * lip + 0.25 * rib ) + 0.06, hot * 0.62 ) ) * fade, max( max( 0.3 * petal, 0.3 * ln ), hot * 0.4 ) * fade );
    }
  } else if ( uMode == ${LIGHT_MODE.mark} ) {
    // 召喚的門：六角的棺形門框；門從中央往兩側打開，裡面是冷光與一道眼縫。不會傷人：骨白，沒有尖齒。
    vec2 p = vP.xy;
    float wy = p.y > 0.75 ? mix( 1.0, 0.6, ( p.y - 0.75 ) / 1.1 ) : mix( 0.5, 1.0, ( p.y + 1.85 ) / 2.6 );
    float e = min( ( wy - abs( p.x ) ) * 0.92, 1.85 - abs( p.y ) );
    if ( e < 0.0 ) discard;
    float px = fwidth( p.y ) + 1e-4;
    float fr = 1.0 - smoothstep( 0.09, 0.1 + px, e );
    float inner = band( e, 0.2, 0.035 );
    float gapw = wy * ( 0.05 + 0.72 * vI.y );
    float open_ = 1.0 - smoothstep( gapw - 0.03, gapw + px, abs( p.x ) );
    float lip = band( abs( p.x ), gapw, 0.06 );
    float eye = open_ * step( abs( p.y - 0.5 ), 0.1 * ( 1.0 - abs( p.x ) / max( gapw, 0.05 ) ) + 0.02 );
    float ray = 0.5 + 0.5 * vnoise( vec2( p.x * 6.0, p.y * 1.3 - uTime * 2.0 ) );
    float core = max( max( fr, inner * 0.8 ), max( lip * 0.8, max( open_ * 0.2 * ray, eye ) ) );
    o = fxRim( uCalm * ( 0.55 + 0.5 * eye ), core * vI.x, 0.9 * vI.x );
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
    o = fxRim( THREAT, core * scan * uParam.z, max( core, 0.35 + 0.35 * disc ) * uParam.z );
  }
  gl_FragColor = o;
}
`;

const shared = {
  uTime: { value: 0 },
  uThreat: { value: new THREE.Color() },
  uFill: { value: new THREE.Color() },
  uWeakC: { value: new THREE.Color() },
  uSafe: { value: new THREE.Color() },
  uCalm: { value: new THREE.Color() },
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
    polygonOffset: mode === LIGHT_MODE.floor || mode === LIGHT_MODE.forge || mode === LIGHT_MODE.spot || mode === LIGHT_MODE.wave || mode === LIGHT_MODE.flower,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

const tint = (u: THREE.IUniform<THREE.Color>, role: CombatRole, glowScale: number): void => {
  const c = roleHex(role);
  u.value.setHex(c).multiplyScalar(calibratedGlow(c, 1) * glowScale);
};

/** 光構共用的顏色：訊號紅、這個 Boss 的屬性、弱點、安全區（每畫面一次；色盲模式與發光倍率會改變它們）。 */
export function tintLight(glowScale: number, fill: CombatRole = 'arc'): void {
  tint(shared.uThreat, 'threat', glowScale);
  tint(shared.uFill, fill, glowScale);
  tint(shared.uWeakC, 'weak', glowScale);
  tint(shared.uSafe, 'aegis', glowScale);
  tint(shared.uCalm, 'kinetic', glowScale);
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

/** 波牆的一圈：前方地面、外面、頂、內面四條帶子。 */
const waveGeometry = (): THREE.BufferGeometry => {
  const SEG = 96;
  const pos: number[] = [];
  const nrm: number[] = [];
  const strip = (id: number, a: readonly [number, number], b: readonly [number, number]): void => {
    for (let i = 0; i < SEG; i++) {
      const [t0, t1] = [i / SEG, (i + 1) / SEG];
      for (const [t, e] of [[t0, a], [t1, a], [t1, b], [t0, a], [t1, b], [t0, b]] as const) {
        pos.push(t, e[0], e[1]);
        nrm.push(id, 0, 0);
      }
    }
  };
  strip(0, [2, 0], [1, 0]);
  strip(1, [1, 0], [1, 1]);
  strip(2, [1, 1], [-1, 1]);
  strip(3, [-1, 1], [-1, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return repeated(g, MAX_WAVE);
};

/** 一根晶針：六角柱，兩端收成尖（y −0.5–0.5、半徑 1）；一面一面的法線。 */
const needleGeometry = (n: number): THREE.BufferGeometry => {
  const g = new THREE.LatheGeometry([new THREE.Vector2(0, -0.5), new THREE.Vector2(1, -0.22), new THREE.Vector2(0.72, 0.2), new THREE.Vector2(0, 0.5)], 5).toNonIndexed();
  g.computeVertexNormals();
  return repeated(g, n);
};

/** 巨手的 23 段：掌骨五根、指根橫檔三段、每根手指三節（position = 沿長度 0–1、左右 ±1；normal = 起點、終點關節、粗細）。 */
const handGeometry = (): THREE.BufferGeometry => {
  const seg: (readonly [number, number, number])[] = [];
  for (let f = 0; f < 5; f++) {
    const k = 1 + f * 4;
    const w = f === 0 ? 1.15 : f === 4 ? 0.9 : 1.05;
    seg.push([0, k, f === 0 ? 1.5 : 1.3], [k, k + 1, w], [k + 1, k + 2, w * 0.92], [k + 2, k + 3, w * 0.82]);
    if (f > 0 && f < 4) seg.push([k, k + 4, 1.1]);
  }
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  seg.forEach(([a, b, w], i) => {
    for (const [x, y] of [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]] as const) {
      pos.push(x, y, 0);
      nrm.push(a, b, w);
      idx.push(i);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aIdx', new THREE.Float32BufferAttribute(idx, 1));
  return g;
};

/** 一組晶針的外觀：crown = 從根部往上長的冠，否則是繞著核心的一排。 */
export interface NeedleLook {
  readonly count: number;
  readonly radius: number;
  readonly length: number;
  readonly width: number;
  /** 相對於 Boss 位置的高度（冠 = 根部，排 = 中心）與外傾。 */
  readonly y: number;
  readonly tilt: number;
  readonly crown: boolean;
}

/** 晶針這一畫面的姿勢（省略的 = 靜止）。 */
export interface NeedlePose {
  alpha: number;
  angle: number;
  /** 0 = 平常的淡冰、1 = 黑芯紅緣。 */
  hot: number;
  /** 指向（單位向量）與轉過去的比例。 */
  dir: THREE.Vector3;
  aim: number;
  /** 長出來 0–1、散開（m）、墜落（m）、亮著幾根。 */
  grow: number;
  scatter: number;
  fall: number;
  lit: number;
  /** 半徑、外傾與長度的倍率、高度的位移（m）。 */
  spread: number;
  tilt: number;
  stretch: number;
  lift: number;
}
export const needlePose = (): NeedlePose => ({ alpha: 0, angle: 0, hot: 0, dir: new THREE.Vector3(0, 1, 0), aim: 0, grow: 1, scatter: 0, fall: 0, lit: 99, spread: 1, tilt: 1, stretch: 1, lift: 0 });

/** 一道刻度環的外觀。 */
export interface RingLook {
  /** 外半徑（m）、帶寬、刻度數、缺口半角（rad）。 */
  readonly radius: number;
  readonly band: number;
  readonly ticks: number;
  readonly gap: number;
}

const LANE_STATE = { off: 0, warn: 1, hot: 2 } as const;

type LightMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
const V = (m: LightMesh, k: string): THREE.Vector4 => m.material.uniforms[k]!.value as THREE.Vector4;
const L = (m: LightMesh, k: string): THREE.Vector4[] => m.material.uniforms[k]!.value as THREE.Vector4[];

export class LightConstruct {
  readonly root = new THREE.Group();
  readonly rings: LightMesh[];
  /** 會傷到玩家的那幾個（可以整組移到特效之上，見 BossVisualsOptions.overlay）。 */
  readonly danger = new THREE.Group();
  readonly walls = lightMesh('boss:light:walls', repeated(new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0), MAX_WALL), LIGHT_MODE.wall, 30);
  readonly floor = lightMesh('boss:light:floor', repeated(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), 1), LIGHT_MODE.floor, 28);
  readonly spikes = lightMesh('boss:light:spikes', spikeGeometry(), LIGHT_MODE.spike, 29);
  readonly spots = lightMesh('boss:light:spots', repeated(new THREE.PlaneGeometry(2, 2), MAX_SPOT), LIGHT_MODE.spot, 29);
  readonly beams = lightMesh('boss:light:beams', repeated(new THREE.PlaneGeometry(1, 2).translate(0.5, 0, 0), MAX_BEAM), LIGHT_MODE.beam, 27);
  /** 召喚的門（四個 Boss 共用）。 */
  readonly marks = lightMesh('boss:light:marks', repeated(new THREE.PlaneGeometry(2, 2), MAX_MARK), LIGHT_MODE.mark, 31);
  /** 晶針與波牆：有用到的 Boss 才建立。 */
  readonly needles: LightMesh[];
  readonly waves: LightMesh | null;
  /** 整片地面（熔爐的澆道與爆燃、花園的根列）、兩隻巨手、花區。 */
  readonly forge: LightMesh | null;
  readonly hands: LightMesh[];
  readonly flowers: LightMesh | null;
  private spotCount = 0;
  private beamCount = 0;
  private markCount = 0;

  constructor(
    readonly looks: readonly RingLook[],
    readonly extra: { readonly needles?: readonly NeedleLook[]; readonly waves?: boolean; readonly forge?: boolean; readonly grove?: boolean } = {},
  ) {
    this.root.name = 'boss:light';
    this.rings = looks.map((r, i) => {
      const inner = 1 - (r.band + 0.25) / r.radius;
      const m = lightMesh(`boss:light:ring-${i}`, repeated(new THREE.RingGeometry(inner, 1, 72, 1), 1), LIGHT_MODE.ring, 26);
      m.scale.setScalar(r.radius);
      V(m, 'uFloor').set(r.gap, r.ticks, 0, r.band);
      V(m, 'uParam').set(r.radius, 0, 0, 1);
      return m;
    });
    this.needles = (extra.needles ?? []).map((n, i) => {
      const m = lightMesh(`boss:light:needles-${i}`, needleGeometry(n.count), LIGHT_MODE.needle, 26);
      L(m, 'uItem')[3]!.x = n.crown ? 1 : 0;
      return m;
    });
    this.waves = extra.waves ? lightMesh('boss:light:waves', waveGeometry(), LIGHT_MODE.wave, 30) : null;
    this.forge = extra.forge || extra.grove ? lightMesh(extra.grove ? 'boss:rootLanes' : 'boss:light:forge', repeated(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), 1), LIGHT_MODE.forge, 28) : null;
    this.hands = extra.forge ? [0, 1].map((i) => lightMesh(`boss:light:hand-${i}`, handGeometry(), LIGHT_MODE.hand, 26)) : [];
    this.flowers = extra.grove ? lightMesh('boss:light:flowers', repeated(new THREE.PlaneGeometry(2, 2), MAX_FLOWER), LIGHT_MODE.flower, 29) : null;
    const danger = this.dangers();
    this.danger.name = 'boss:light:danger';
    this.danger.add(...danger);
    this.root.add(...this.all().filter((m) => !danger.includes(m)), this.danger);
  }

  /** 會傷到玩家的場地攻擊。 */
  private dangers(): LightMesh[] {
    return [this.walls, this.floor, this.spots, ...(this.waves ? [this.waves] : []), ...(this.forge ? [this.forge] : []), ...(this.flowers ? [this.flowers] : [])];
  }

  private all(): LightMesh[] {
    return [...this.rings, ...this.needles, ...(this.waves ? [this.waves] : []), ...(this.forge ? [this.forge] : []), ...(this.flowers ? [this.flowers] : []), ...this.hands, this.walls, this.floor, this.spikes, this.spots, this.beams, this.marks];
  }

  /** 每畫面開始：清掉落點圓與光束。core = 晶核位置（讓開用）。 */
  begin(core: Readonly<THREE.Vector3>): void {
    this.spotCount = 0;
    this.beamCount = 0;
    this.markCount = 0;
    for (const r of this.rings) V(r, 'uCore').set(core.x, core.y, core.z, 1);
    for (const r of this.needles) V(r, 'uCore').set(core.x, core.y, core.z, 1);
    for (const r of this.hands) V(r, 'uCore').set(core.x, core.y, core.z, 1);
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

  /** 第 i 組晶針：at = Boss 的位置。 */
  needle(i: number, at: Readonly<THREE.Vector3>, p: Readonly<NeedlePose>): void {
    const m = this.needles[i]!;
    const n = this.extra.needles![i]!;
    m.visible = p.alpha > 0.005 && p.grow > 0 && p.lit > 0;
    if (!m.visible) return;
    V(m, 'uFloor').set(at.x, at.y, at.z, p.angle);
    V(m, 'uParam').set(n.radius * p.spread, p.alpha, p.hot, p.lit);
    const it = L(m, 'uItem');
    it[0]!.set(p.dir.x, p.dir.y, p.dir.z, p.aim);
    it[1]!.set(n.length * p.stretch, n.width, n.y + p.lift, n.tilt * p.tilt);
    it[2]!.set(p.scatter, p.fall, p.grow, n.count);
  }

  /** 霜環（波牆）：半徑、高、厚直接用判定值。預警時在起始半徑慢慢立起來。 */
  wave(f: Readonly<RingWaveField>, alpha: number, bright: number): void {
    const m = this.waves!;
    m.visible = f.stage !== 'idle';
    if (!m.visible) return;
    V(m, 'uFloor').set(f.origin.x, f.origin.y, f.origin.z, 0);
    V(m, 'uParam').set(f.height, f.thickness, WAVE_FROST * (f.stage === 'warn' ? 2.5 * f.warnProgress : 1), bright);
    const list = L(m, 'uItem');
    for (let i = 0; i < MAX_WAVE; i++) {
      const r = f.rings[i];
      const q = list[i]!;
      if (f.stage === 'warn') q.set(f.innerRadius, 0.15 + 0.85 * f.warnProgress, i === 0 ? 1 : 0, i);
      else if (r && !r.done && r.radius >= 0) q.set(r.prevRadius + (r.radius - r.prevRadius) * alpha, 1, 1, i);
      else q.set(0, 0, 0, 0);
    }
  }

  /** 一道低矮的波牆：半徑、立起的比例（鍛擊的震波；高 = 判定高度）。alpha 0 = 沒有。 */
  shock(at: Readonly<{ x: number; y: number; z: number }>, radius: number, rise: number, height: number, thick: number, alpha: number, bright: number): void {
    const m = this.waves!;
    m.visible = alpha > 0;
    if (!m.visible) return;
    V(m, 'uFloor').set(at.x, at.y, at.z, 0);
    V(m, 'uParam').set(height, thick, 0.4, bright);
    const list = L(m, 'uItem');
    for (let i = 0; i < MAX_WAVE; i++) list[i]!.set(i === 0 ? radius : 0, i === 0 ? rise : 0, i === 0 ? alpha : 0, i);
  }

  /** 環形的地面預警（震波）：r0–r1 危險、r0 以內安全（象牙白虛線）。stage −1 只有外緣的淡線、0 預警、1 生效、2 淡出。 */
  annulus(at: Readonly<{ x: number; y: number; z: number }>, r0: number, r1: number, clip: Readonly<{ min: readonly [number, number]; max: readonly [number, number] }>, stage: number, k: number, bright: number): void {
    const m = this.floor;
    m.visible = true;
    // 場地中切出這個環：四邊形剛好蓋住環，超出地板的部分不畫。
    const R = r1 + HIT_PAD;
    const x0 = Math.max(clip.min[0], at.x - R);
    const x1 = Math.min(clip.max[0], at.x + R);
    const z0 = Math.max(clip.min[1], at.z - R);
    const z1 = Math.min(clip.max[1], at.z + R);
    m.position.set((x0 + x1) / 2, at.y + 0.035, (z0 + z1) / 2);
    m.scale.set(Math.max(0.01, x1 - x0), 1, Math.max(0.01, z1 - z0));
    const list = L(m, 'uItem');
    list[0]!.set(r0, r1, 0, Math.PI * 2);
    for (let i = 1; i < MAX_ZONE; i++) list[i]!.set(0, 0, 0, 0);
    V(m, 'uParam').set(stage, k, bright, FLOOR_STYLE.quake);
    V(m, 'uFloor').set(at.x, at.y, at.z, 999);
  }

  /** 澆道：道寬、軸、兩組道的狀態直接讀判定。 */
  pour(f: Readonly<PourField>, brightEven: number, brightOdd: number): void {
    const m = this.forge!;
    m.visible = f.busy;
    if (!m.visible) return;
    const r = f.floor;
    this.forgeQuad(r);
    const it = L(m, 'uItem');
    it[0]!.set(f.attack!.laneWidth, f.laneCount, f.axis === 'x' ? 0 : 1, 0);
    const v = this.laneView;
    f.view(0, v);
    const [m0, p0] = [v.mode, v.progress];
    f.view(1, v);
    it[1]!.set(LANE_STATE[m0], p0, LANE_STATE[v.mode], v.progress);
    V(m, 'uFloor').set(r.min[0], r.min[1], r.max[0], r.max[1]);
    V(m, 'uParam').set(brightEven, brightOdd, 0, FORGE_STYLE.pour);
  }
  private readonly laneView: LaneView = { mode: 'off', progress: 0 };

  /** 根列：和澆道同一個畫法，列寬、軸、兩組列的狀態直接讀判定（生效 = 根還在地面上）。 */
  roots(f: Readonly<RootLaneField>, brightEven: number, brightOdd: number): void {
    const m = this.forge!;
    const r = f.floor;
    m.visible = f.busy && r !== null;
    if (!m.visible) return;
    const a = f.attack!;
    this.forgeQuad(r!);
    const it = L(m, 'uItem');
    it[0]!.set(a.laneWidth, f.laneCount, f.axis, 0);
    const w = f.warnParity;
    const u = f.upParity;
    const kw = f.warnProgress;
    const ku = Math.max(0, f.upTime) / Math.max(0.05, a.linger);
    it[1]!.set(u === 0 ? 2 : w === 0 ? 1 : 0, u === 0 ? ku : kw, u === 1 ? 2 : w === 1 ? 1 : 0, u === 1 ? ku : kw);
    V(m, 'uFloor').set(r!.min[0], r!.min[1], r!.max[0], r!.max[1]);
    V(m, 'uParam').set(brightEven, brightOdd, 0, FORGE_STYLE.root);
  }

  /** 花區：每朵花的位置、長大的比例、綻放後的時間直接讀判定；花瓣長到外緣 = 綻放。 */
  blooms(f: Readonly<BloomField>, fadeTime: number, bright: number): void {
    const m = this.flowers!;
    const a = f.attack;
    const n = a ? Math.min(MAX_FLOWER, f.blooms.length) : 0;
    m.visible = n > 0;
    if (!a || n === 0) return;
    const p = L(m, 'uItem');
    const q = L(m, 'uItemB');
    for (let i = 0; i < MAX_FLOWER; i++) {
      const v = i < MAX_BEAM ? p[i]! : q[i - MAX_BEAM]!;
      const b = i < n ? f.blooms[i]! : null;
      if (b) v.set(b.pos.x, b.pos.z, b.burst ? 1 : 1 - b.left / Math.max(0.05, a.grow), b.burst ? Math.min(1, b.age / fadeTime) : -1);
      else v.set(0, 0, -1, -1);
    }
    V(m, 'uFloor').y = f.blooms[0]!.pos.y + 0.035;
    V(m, 'uParam').set(a.radius, bright, 0, 0);
  }

  /** 爆燃：shade = 每根柱子的兩個輪廓點（相對爐心；見 blazeShade）。flash = 放出瞬間的亮度。 */
  blaze(f: Readonly<BurstField>, floor: Readonly<ArcFloor>, shade: readonly THREE.Vector4[], bright: number, flash: number): void {
    const m = this.forge!;
    m.visible = f.busy;
    if (!m.visible) return;
    this.forgeQuad(floor);
    const it = L(m, 'uItem');
    for (let i = 0; i < 4; i++) it[i]!.copy(shade[i]!);
    it[4]!.set(f.origin.x, f.origin.z, f.stage === 'warn' ? f.warnProgress : 1, f.stage === 'active' ? 1 : 0);
    V(m, 'uParam').set(bright, flash, BLAZE_MARGIN, FORGE_STYLE.blaze);
  }

  private forgeQuad(r: Readonly<ArcFloor>): void {
    const m = this.forge!;
    m.position.set((r.min[0] + r.max[0]) / 2, r.y + 0.035, (r.min[1] + r.max[1]) / 2);
    m.scale.set(r.max[0] - r.min[0], 1, r.max[1] - r.min[1]);
  }

  /** 第 i 隻巨手：21 個關節的世界座標。hot 0 = 熔金的淡線、1 = 訊號紅。 */
  hand(i: number, joints: readonly Readonly<THREE.Vector3>[], scale: number, alpha: number, hot: number, glow: number): void {
    const m = this.hands[i]!;
    m.visible = alpha > 0.005;
    if (!m.visible) return;
    const a = L(m, 'uItem');
    const b = L(m, 'uItemB');
    for (let k = 0; k < HAND_JOINTS; k++) {
      const p = joints[k]!;
      (k < MAX_BEAM ? a[k]! : b[k - MAX_BEAM]!).set(p.x, p.y, p.z, 0);
    }
    V(m, 'uParam').set(scale, alpha, hot, glow);
  }

  /** 召喚的門（每畫面加）：progress = 打開多少。 */
  mark(at: Readonly<{ x: number; y: number; z: number }>, progress: number, alpha: number): void {
    if (this.markCount >= MAX_MARK) return;
    const i = this.markCount++;
    L(this.marks, 'uItem')[i]!.set(at.x, at.y, at.z, alpha);
    L(this.marks, 'uItemB')[i]!.x = progress;
  }

  /** 地面扇區與短刺（style = FLOOR_STYLE）。 */
  arcs(f: Readonly<ArcField>, bright: number, spikes = true, style = 0): void {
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
      V(m, 'uParam').set(stage, k, bright, style);
      // 結冰的短刺不超過判定的高度。
      V(m, 'uCore').w = f.groundHeight;
      V(m, 'uFloor').set(r.center.x, r.y, r.center.z, Math.max(hx, hz));
    }
  }

  /** 落點圓（每畫面加）。progress = 填滿的比例；shadow = 影子的濃度（從天上掉下來的東西）；later = 後面還有更先落地的（調暗）。 */
  spot(x: number, y: number, z: number, radius: number, progress: number, alpha: number, shadow = 0, later = false): void {
    if (this.spotCount >= MAX_SPOT) return;
    const i = this.spotCount++;
    L(this.spots, 'uItem')[i]!.set(x, y, z, radius);
    L(this.spots, 'uItemB')[i]!.set(progress, alpha, later ? LATER_DIM : 0, shadow);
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
    for (let i = this.spotCount; i < MAX_SPOT; i++) L(this.spots, 'uItemB')[i]!.set(0, 0, 0, 0);
    for (let i = this.markCount; i < MAX_MARK; i++) L(this.marks, 'uItem')[i]!.w = 0;
    this.marks.visible = this.markCount > 0;
    for (let i = this.beamCount; i < MAX_BEAM; i++) L(this.beams, 'uItemB')[i]!.w = 0;
    this.spots.visible = this.spotCount > 0;
    this.beams.visible = this.beamCount > 0;
  }

  dispose(): void {
    this.danger.removeFromParent();
    for (const m of this.all()) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

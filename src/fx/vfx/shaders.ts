// 五支特效著色器（M7-06）：煙火、碎片、彩帶、體積（殼與光柱）、標記（環與地面貼花）。九種圖層共用這五支，
// 程式數才留得住餘裕（切換過四種畫質後高、極致各 89／95）。樣式是實例的參數，不是編譯變體。
import { GLSL_COLOR, GLSL_FRAGMENT, GLSL_VERTEX, FLAG } from '@/fx/vfx/glsl';
import { RIBBON_SEGMENTS } from '@/fx/vfx/VfxConfig';
import { SHEET_CELLS, SHEET_FRAMES } from '@/fx/vfx/sheets';

// ── 煙火 ─────────────────────────────────────────────────
// aA 序列圖、出生大小、結束大小、循環的起始相位（不循環時 = 幾秒內移動完，0 = 整個存在時間）   aB 起點（半徑倍數）、發光   aD 位移（半徑倍數）、旋轉
// 旗標 loop = 循環（life 是一次循環）；a = 直立（火、霧）；b = 每次循環從起點重生（霧）

export const FLIPBOOK_VERTEX = /* glsl */ `
${GLSL_VERTEX}
varying vec4 vUv;     // 兩格的位置
varying vec4 vInfo;   // 兩格的混合、第幾張、離地高度、不透明度
varying vec4 vLight;  // 光在面片座標的方向、太陽可見度
varying vec4 vGlow;   // 發光、熱的倍率、照亮煙底的光、相位
flat varying vec3 vIds;
void main() {
  Handle h; float age; float t; float fade;
  if ( ! begin( h, age, t, fade ) ) CULL
  bool loop = flag( ${FLAG.loop}.0 );
  bool upright = flag( ${FLAG.a}.0 );
  bool rebirth = flag( ${FLAG.b}.0 );
  float cycle = age / abs( aRef.z ) + aA.w;
  float gone = ease( aA.w > 0.0 ? age / aA.w : t );
  float move = loop ? ( rebirth ? fract( cycle ) : 0.0 ) : gone;
  float size = mix( aA.y, aA.z, loop ? ( rebirth ? fract( cycle ) : 1.0 ) : gone ) * h.radius;
  vec3 local = aB.xyz + aD.xyz * move;
  vec3 world = h.pos + qRot( h.q, local * h.radius );
  vec3 toCam = cameraPosition - world;
  float dist = length( toCam );
  toCam /= max( dist, 1e-3 );
  float limit = uStyle.x * dist * uProjInv.y;
  size = min( size, limit );
  vec3 camUp = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
  vec3 up = upright ? normalize( mix( camUp, vec3( 0.0, 1.0, 0.0 ), 0.75 ) ) : camUp;
  vec3 right = normalize( cross( up, toCam ) );
  up = cross( toCam, right );
  float rot = upright ? 0.0 : aD.w + ( hash( 3.0 ) - 0.5 ) * 0.35 * age;
  float c = cos( rot ); float s = sin( rot );
  vec3 rx = right * c + up * s;
  vec3 ry = up * c - right * s;
  float mirror = hash( 5.0 ) < 0.5 ? -1.0 : 1.0;
  // 往鏡頭移一點：貼地的煙不會被地面切掉半顆。
  // 火舌隨目標的移動往後拖：越高偏越多。
  vec3 drag = upright ? texelFetch( tHandle, ivec2( 5, int( mod( aRef.x, 128.0 ) + 0.5 ) ), 0 ).xyz * max( 0.0, position.y * 0.5 + 0.5 ) * size : vec3( 0.0 );
  vec3 p = world + drag + ( rx * position.x + ry * position.y ) * size + toCam * min( size * 0.3, max( 0.0, dist - 0.6 ) * 0.5 );
  float frame = ( loop ? fract( rebirth ? age * 0.22 + aA.w * 3.7 : cycle ) : t ) * ${SHEET_FRAMES - 1}.0;
  float f0 = floor( frame );
  float f1 = loop ? mod( f0 + 1.0, ${SHEET_FRAMES}.0 ) : min( f0 + 1.0, ${SHEET_FRAMES - 1}.0 );
  vec2 uv = vec2( position.x * mirror, position.y ) * 0.5 + 0.5;
  const float N = ${SHEET_CELLS}.0;
  vUv = vec4( ( uv + vec2( mod( f0, N ), floor( f0 / N ) ) ) / N, ( uv + vec2( mod( f1, N ), floor( f1 / N ) ) ) / N );
  float a = aC.w * fade * smoothstep( uStyle.y, uStyle.z, dist );
  if ( loop ) a *= smoothstep( 0.0, 0.25, age ) * ( rebirth ? smoothstep( 0.0, 0.25, fract( cycle ) ) * smoothstep( 1.0, 0.65, fract( cycle ) ) : 1.0 );
  vInfo = vec4( frame - f0, aA.x, dot( p - h.pos, qRot( h.q, vec3( 0.0, 1.0, 0.0 ) ) ), a );
  vLight = vec4( dot( uSunDirV, rx ) * mirror, dot( uSunDirV, ry ), dot( uSunDirV, toCam ), h.sun );
  float under = aA.x < 1.5 ? 0.0 : aB.w * exp( - age * 3.5 );
  vGlow = vec4( aB.w * h.bright, aA.x < 1.5 ? 1.0 : 0.0, under, 0.0 );
  vIds = vec3( aC.x, aC.y, aA.x );
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}
`.replace('void main() {', 'uniform vec3 uSunDirV;\nvoid main() {');

export const FLIPBOOK_FRAGMENT = /* glsl */ `
${GLSL_COLOR}
${GLSL_FRAGMENT}
uniform sampler2DArray tSheets;
varying vec4 vUv;
varying vec4 vInfo;
varying vec4 vLight;
varying vec4 vGlow;
flat varying vec3 vIds;
void main() {
  vec4 a = texture( tSheets, vec3( vUv.xy, vInfo.y ) );
  vec4 b = texture( tSheets, vec3( vUv.zw, vInfo.y ) );
  float alpha = mix( a.a, b.a, vInfo.x );
  float k = vInfo.w * guard();
  if ( alpha * k < 0.004 ) discard;
  vec3 s = mix( a.rgb * a.a, b.rgb * b.a, vInfo.x ) / max( alpha, 1e-4 );
  k *= softFade( vInfo.z, uSoft );
  // 六向打光的簡化版：左 = 1 − 右、下 = 1 − 上；背光時薄的地方透光。
  vec3 w = vLight.xyz * vLight.xyz;
  float lit = ( vLight.x > 0.0 ? s.r : 1.0 - s.r ) * w.x + ( vLight.y > 0.0 ? s.g : 1.0 - s.g ) * w.y + ( vLight.z > 0.0 ? 0.35 + 0.5 * ( s.r + s.g ) * 0.65 : 0.25 + 0.6 * ( 1.0 - alpha ) ) * w.z;
  vec3 light = uSunCol * lit * vLight.w + mix( uGroundCol, uSkyCol, s.g ) * ( 0.45 + 0.55 * s.g );
  int role = int( vIds.x + 0.5 );
  // 水氣幾乎是白的，不染上太陽的黃與地面的橘。
  if ( vIds.y > 2.5 && vIds.y < 3.5 ) light = mix( light, vec3( dot( light, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.75 );
  vec3 albedo = uPal[ 12 + int( max( vIds.y, 0.0 ) + 0.5 ) ];
  vec3 c = litClamp( albedo * light );
  // 特效自己的光從下面照亮煙：屬性色只出現在受光面。
  c += glowOf( role, vGlow.z ) * albedo * ( 1.0 - s.g ) * 0.35;
  float cover = alpha;
  vec3 hot = vec3( 0.0 );
  if ( vGlow.y > 0.5 ) {
    // 熱：暗紅的邊、角色色的中段、接近白的核心。
    float e = s.b;
    hot = heatColor( role, e ) * glowLevel( vGlow.x ) * ( 0.2 * smoothstep( 0.02, 0.3, e ) + 0.95 * e * e );
    if ( vIds.z > 0.5 ) cover *= 0.4; // 火舌：幾乎只有光
    else c *= 1.0 - 0.85 * smoothstep( 0.1, 0.6, e );
  }
  gl_FragColor = vec4( c * cover + hot * alpha, cover ) * k;
  if ( vIds.z > 0.5 && vIds.z < 1.5 ) gl_FragColor.rgb = hot * alpha * k + uRimColor * uBloom.z * cover * k * 0.4;
}
`;

// ── 碎片 ─────────────────────────────────────────────────
// aA 樣式、大小 m、旗標用的角度、反彈（1 = 有）   aB 初速 m/s（區域座標）、發光   aD 起點（半徑倍數）、轉速
// 旗標 a = 尖柱（從地面長出來；aB.xyz = 朝向）
// 旗標 b = 被吸進去：aA.zw 起點離中心多遠、終點高度（半徑倍數），aB.xy 角度、繞幾弧度，aB.z 相位；|aRef.z| = 一趟的秒數

export const SHARD_VERTEX = /* glsl */ `
${GLSL_VERTEX}
varying vec3 vWorld;
varying vec3 vRound;  // 液滴的圓滑法線
varying vec4 vLook;   // 發光、不透明度、太陽可見度、高度 0–1
flat varying vec3 vIds;
vec3 axisRot( vec3 v, vec3 k, float a ) { return v * cos( a ) + cross( k, v ) * sin( a ) + k * dot( k, v ) * ( 1.0 - cos( a ) ); }
void main() {
  Handle h; float age; float t; float fade;
  if ( ! begin( h, age, t, fade ) ) CULL
  bool spike = flag( ${FLAG.a}.0 );
  float id = float( gl_VertexID );
  vec3 v = position * ( 0.72 + 0.56 * hash( id + 11.0 ) );
  float style = aA.x;
  bool wet = style > 3.5 && style < 4.5;
  vec3 shape = style < 0.5 ? vec3( 1.0, 0.72, 0.86 ) : style < 1.5 ? vec3( 1.0, 0.16, 0.62 ) : style < 2.5 ? vec3( 0.42, 1.0, 0.42 ) : style < 3.5 ? vec3( 0.4, 1.05, 0.36 ) : vec3( 0.75 );
  if ( style > 4.5 ) {
    // 六角薄片：每個頂點吸到最近的角。
    float ha = floor( atan( position.z, position.x + 1e-4 ) / 1.0471976 + 0.5 ) * 1.0471976;
    float hr = min( 1.0, length( position.xz ) * 1.15 );
    v = vec3( cos( ha ) * hr, position.y * 0.07, sin( ha ) * hr );
    shape = vec3( 1.0 );
  }
  vec3 up = qRot( h.q, vec3( 0.0, 1.0, 0.0 ) );
  vec3 base = h.pos + qRot( h.q, aD.xyz * h.radius );
  vec3 p;
  // 貼著鏡頭的碎片與冰柱縮小：人站在特效裡時不擋視線。
  float near = smoothstep( 0.8, 3.8, distance( base, cameraPosition ) );
  float high = position.y * 0.5 + 0.5;
  // 結束前縮小；hold 的在特效結束時縮回地面。
  float out_ = aRef.z < 0.0 ? fade : 1.0 - smoothstep( 0.78, 1.0, t );
  if ( spike ) {
    vec3 dir = qRot( h.q, normalize( aB.xyz ) );
    vec3 sx = normalize( cross( dir, abs( dir.y ) < 0.9 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 ) ) );
    vec3 sz = cross( sx, dir );
    // 瞬間長出、略為衝過頭再回來。
    float g = age / 0.09;
    float grow = min( 1.0, g ) * ( 1.0 + 0.22 * exp( - max( 0.0, g - 1.0 ) * 1.3 ) ) * out_ * near;
    float taper = mix( 1.0, 0.12, smoothstep( 0.1, 1.0, high ) );
    float len = aA.y * grow;
    p = base + sx * position.x * aA.y * 0.21 * taper * ( 0.8 + 0.5 * hash( id ) ) * min( near, g ) + sz * position.z * aA.y * 0.21 * taper * min( near, g ) + dir * ( ( high * 1.12 - 0.12 ) * len );
  } else if ( flag( ${FLAG.c}.0 ) ) {
    // 液滴：掛著長大、拉長，掉下來落在地面攤平，再從別的地方長出來。
    float run = age / abs( aRef.z ) - aB.y;
    if ( run < 0.0 ) CULL
    float q = fract( run );
    float n = floor( run );
    float a = aB.x + n * 2.4;
    float hang = smoothstep( 0.0, 0.5, q );
    float ft = max( 0.0, q - 0.5 ) * abs( aRef.z );
    float y0 = aA.w * h.radius * ( 0.75 + 0.35 * hash( n + 2.0 ) );
    float y = y0 - 0.14 * hang - 7.5 * ft * ft;
    float flat_ = smoothstep( 0.03, -0.02, y );
    vec3 at = aD.xyz * h.radius + vec3( cos( a ) * aA.z * h.radius, max( y, 0.02 ), sin( a ) * aA.z * h.radius );
    float s = aA.y * ( 0.35 + 0.65 * hang ) * fade * ( 1.0 - smoothstep( 0.92, 1.0, q ) );
    float slim = mix( 1.0, 0.3, smoothstep( 0.35, 1.0, high ) );
    vec3 d = vec3( position.x * slim, position.y * ( 1.0 + 1.3 * hang * ( 1.0 - flat_ ) ), position.z * slim ) * s;
    p = h.pos + qRot( h.q, at + mix( d, vec3( position.x * 1.9, position.y * 0.16, position.z * 1.9 ) * s, flat_ ) );
    p = mix( h.pos + qRot( h.q, at ), p, smoothstep( 0.4, 1.6, distance( p, cameraPosition ) ) );
  } else if ( flag( ${FLAG.b}.0 ) ) {
    // 沿弧線越來越快地被吸進中心；到了中心縮小消失，再從外圈重來。
    float run = age / abs( aRef.z ) - aB.z;
    if ( run < 0.0 ) CULL
    float q = fract( run );
    float a = aB.x + aB.y * pow( q, 1.6 ) + floor( run ) * 2.4;
    float d = aA.z * ( 1.0 - pow( q, 2.2 ) );
    vec3 at = aD.xyz + vec3( cos( a ) * d, mix( 0.03 + 0.05 * hash( 4.0 ), aA.w, q * q ), sin( a ) * d );
    float s = aA.y * smoothstep( 0.0, 0.12, q ) * ( 1.0 - 0.85 * smoothstep( 0.6, 1.0, q ) ) * fade;
    s *= smoothstep( 0.8, 3.8, distance( h.pos + qRot( h.q, at * h.radius ), cameraPosition ) );
    vec3 k = normalize( vec3( hash( 1.0 ), hash( 2.0 ), hash( 3.0 ) ) - 0.5 );
    p = h.pos + qRot( h.q, at * h.radius ) + axisRot( v * shape * s, k, aD.w * age );
  } else {
    vec3 k = normalize( vec3( hash( 1.0 ), hash( 2.0 ), hash( 3.0 ) ) - 0.5 );
    vec3 vel = qRot( h.q, aB.xyz );
    const float G = 15.0;
    // 落在特效所在的平面：地面朝上時才有地板；一次反彈後躺平。
    float floorOn = step( 0.7, up.y );
    float rest = aA.y * 0.35;
    float y0 = dot( base - h.pos, up ) - rest;
    float vy = vel.y;
    float hit = floorOn > 0.5 ? ( vy + sqrt( max( 0.0, vy * vy + 2.0 * G * max( 0.0, y0 ) ) ) ) / G : 1e3;
    float spinT = min( age, hit );
    float t1 = min( age, hit );
    p = base + vel * t1 - vec3( 0.0, 0.5 * G * t1 * t1, 0.0 );
    if ( age > hit ) {
      float vy2 = ( G * hit - vy ) * 0.36 * aA.w;
      float hop = 2.0 * vy2 / G;
      float t2 = min( age - hit, hop );
      p += vec3( vel.x, 0.0, vel.z ) * 0.5 * aA.w * t2 + vec3( 0.0, vy2 * t2 - 0.5 * G * t2 * t2, 0.0 );
      spinT += t2 * 0.6;
    }
    vec3 q = axisRot( v * shape * aA.y * out_, k, aD.w * spinT + aRef.w * 6.28 );
    if ( wet ) {
      // 飛行中順著速度拉成淚滴，落地後攤平。
      vec3 go = age < hit ? vel - vec3( 0.0, G * age, 0.0 ) : vec3( 0.0, 1e-3, 0.0 );
      go /= max( length( go ), 1e-4 );
      float along = dot( position, go );
      vec3 side = position - go * along;
      q = age < hit ? ( side * mix( 0.62, 0.16, smoothstep( 0.1, -1.0, along ) ) + go * along * ( along < 0.0 ? 1.5 : 0.7 ) ) : position * vec3( 1.1, 0.2, 1.1 );
      q *= aA.y * out_;
    }
    p += q * smoothstep( 0.8, 3.8, distance( p, cameraPosition ) );
  }
  vWorld = p;
  vRound = position;
  float cool = spike || flag( ${FLAG.b}.0 ) || flag( ${FLAG.c}.0 ) ? 1.0 : exp( - age * 2.6 );
  vLook = vec4( aB.w * h.bright * ( style > 2.5 ? 1.0 : cool ), aC.w * h.alpha, h.sun, high );
  vIds = vec3( aC.x, aC.y, style );
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}
`;

export const SHARD_FRAGMENT = /* glsl */ `
${GLSL_COLOR}
${GLSL_FRAGMENT}
varying vec3 vWorld;
varying vec3 vRound;
varying vec4 vLook;
flat varying vec3 vIds;
void main() {
  vec3 n = cross( dFdx( vWorld ), dFdy( vWorld ) );
  n *= inversesqrt( max( dot( n, n ), 1e-24 ) );
  vec3 v = normalize( cameraPosition - vWorld );
  if ( vIds.z > 3.5 && vIds.z < 4.5 ) n = normalize( vRound + vec3( 0.0, 1e-4, 0.0 ) );
  if ( dot( n, v ) < 0.0 ) n = - n;
  float ndl = max( 0.0, dot( n, uSunDir ) );
  vec3 light = uSunCol * ndl * vLook.z + mix( uGroundCol, uSkyCol, n.y * 0.5 + 0.5 );
  int role = int( vIds.x + 0.5 );
  vec3 albedo = uPal[ 12 + int( max( vIds.y, 0.0 ) + 0.5 ) ];
  float rim = pow( max( 0.0, 1.0 - abs( dot( n, v ) ) ), 3.0 );
  vec3 r = reflect( - uSunDir, n );
  float spec = pow( max( 0.0, dot( r, v ) ), vIds.z < 0.5 ? 6.0 : 40.0 );
  vec3 c = albedo * light;
  if ( vIds.z > 1.5 ) {
    // 冰與晶：裡面透光，尖端亮、根部深，稜邊有反光。
    c = albedo * ( light * 0.62 + uSkyCol * 0.5 * vLook.w + uSunCol * vLook.z * 0.22 ) + uSkyCol * rim * 0.6;
    c = mix( c * vec3( 0.42, 0.62, 0.8 ), c, smoothstep( 0.0, 0.75, vLook.w ) );
  }
  c = litClamp( c + uSunCol * vLook.z * spec * ( vIds.z < 0.5 ? 0.04 : 0.5 ) );
  vec3 g = glowOf( role, vLook.x );
  if ( vIds.z > 3.5 && vIds.z < 4.5 ) {
    // 液滴：深色的外緣、偏亮的芯、一點反光。glow = 0 時整顆是黑油。
    float nv = min( 1.0, abs( dot( n, v ) ) );
    c = litClamp( albedo * light * 0.8 + uSunCol * vLook.z * spec * 0.5 + uSkyCol * rim * 0.25 ) + g * smoothstep( 0.35, 0.95, nv );
  } else if ( vIds.z > 4.5 ) c = litClamp( c * 0.4 ) + g * ( 0.25 + 0.75 * rim + 0.4 * spec );
  else if ( vIds.z > 2.5 ) c = c * 0.35 + g * ( 0.35 + 0.65 * abs( dot( n, normalize( vec3( 0.4, 0.8, 0.45 ) ) ) ) );
  else c += g * ( vIds.z > 1.5 ? 0.12 + 0.5 * rim : 0.6 );
  gl_FragColor = vec4( c, 1.0 );
}
`;

// ── 彩帶 ─────────────────────────────────────────────────
// aA 樣式、寬度 m、長出秒數、尾巴長度   aB 抖動（半徑倍數）、路徑列、0、發光
// 路徑（區域座標，半徑倍數）在 tPath，每列 RIBBON_SEGMENTS + 1 點，w = 寬度倍率。

export const RIBBON_VERTEX = /* glsl */ `
${GLSL_VERTEX}
uniform highp sampler2D tPath;
uniform float uFlicker;
varying vec4 vRib;    // 沿長度 0–1、橫向 −1..1、可見度、不透明度
varying vec2 vGlowW;  // 發光、寬度（像素）
flat varying vec2 vIds;
vec3 point( int i, float step_, float amp ) {
  vec4 q = texelFetch( tPath, ivec2( clamp( i, 0, ${RIBBON_SEGMENTS} ), int( aB.y + 0.5 ) ), 0 );
  float f = float( i );
  vec3 j = vec3( hash( f + step_ * 31.0 ), hash( f * 1.7 + step_ * 17.0 + 5.0 ), hash( f * 2.3 + step_ * 23.0 + 9.0 ) ) - 0.5;
  float e = sin( clamp( f / ${RIBBON_SEGMENTS}.0, 0.0, 1.0 ) * 3.14159 );
  return q.xyz + j * amp * ( 0.35 + 0.65 * e );
}
void main() {
  Handle h; float age; float t; float fade;
  if ( ! begin( h, age, t, fade ) ) CULL
  float style = aA.x;
  int i = int( position.x * ${RIBBON_SEGMENTS}.0 + 0.5 );
  // 電弧每秒換 18 次形狀；減少閃光時固定。
  float step_ = style < 0.5 ? floor( age * 18.0 * uFlicker ) : 0.0;
  float amp = aB.x;
  vec3 a = point( i, step_, amp );
  vec3 d = point( min( i + 1, ${RIBBON_SEGMENTS} ), step_, amp ) - point( max( i - 1, 0 ), step_, amp );
  vec3 world = h.pos + qRot( h.q, a * h.radius );
  vec3 dir = qRot( h.q, d );
  dir /= max( length( dir ), 1e-4 );
  vec3 toCam = cameraPosition - world;
  float dist = length( toCam );
  vec3 side = cross( toCam / dist, dir );
  side /= max( length( side ), 1e-3 );
  float k = texelFetch( tPath, ivec2( i, int( aB.y + 0.5 ) ), 0 ).w;
  float w = aA.y * k;
  // 至少 1.5 px 寬，遠處變淡而不是消失。
  float px = dist * uProjInv.y * 2.0 * uPixel;
  float wide = max( w, px * 1.5 );
  float u = position.x;
  float head = aA.z > 0.0 ? age / aA.z : 2.0;
  float tail = aA.w;
  float vis = 1.0;
  if ( aA.z > 0.0 ) vis = smoothstep( 0.0, 0.04, head - u ) * ( tail < 1.0 ? smoothstep( 0.0, tail, u - ( head - tail ) ) : 1.0 );
  float life = aRef.z < 0.0 ? smoothstep( 0.0, 0.08, age ) : pow( 1.0 - t, style > 2.5 ? 0.6 : 1.4 );
  vRib = vec4( u, position.y, vis, aC.w * fade * life * min( 1.0, w / px ) );
  vGlowW = vec2( aB.w * h.bright, wide / px );
  vIds = vec2( aC.x, style );
  world += side * position.y * wide * 1.7;
  gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
}
`.replace('uniform float uFlicker;', 'uniform float uFlicker;\nuniform float uPixel;');

export const RIBBON_FRAGMENT = /* glsl */ `
${GLSL_COLOR}
${GLSL_FRAGMENT}
uniform sampler2D tNoise;
varying vec4 vRib;
varying vec2 vGlowW;
flat varying vec2 vIds;
void main() {
  float y = abs( vRib.y ) * 1.7;
  int role = int( vIds.x + 0.5 );
  float core;
  float halo;
  if ( vIds.y > 1.5 && vIds.y < 2.5 ) {
    // 刀光：外緣銳利、內側漸淡，帶著沿長度的紋理。
    float n = textureLod( tNoise, vec2( vRib.x * 0.7, vRib.y * 0.12 ), 0.0 ).r;
    core = smoothstep( 1.0, 0.86, vRib.y ) * smoothstep( -1.0, 0.95, vRib.y ) * ( 0.55 + 0.6 * n );
    halo = core;
  } else {
    core = 1.0 - smoothstep( 0.35, 1.0, y );
    halo = 1.0 - smoothstep( 0.55, 1.7, y );
  }
  float a = vRib.z * vRib.w * guard();
  if ( a * halo < 0.004 ) discard;
  vec3 g = glowOf( role, vGlowW.x );
  // 中心接近白、外圍是角色色。
  vec3 hot = mix( g * 0.7, heatColor( role, 0.85 ) * glowLevel( vGlowW.x ) * 1.15, pow( core, 3.0 ) );
  gl_FragColor = inkGlow( hot, core, halo ) * a;
}
`;

// ── 體積（殼與光柱）──────────────────────────────────────
// aA 形狀（0 球、1 半球、2 圓柱、3 光柱、4 錐、5 光矛）、起始半徑、結束半徑、長成秒數
//    6 黑球、7 吸積盤（aB.x = 黑球半徑，aD.w = 傾斜）；兩者隨句柄的進度縮成一點
// aB 高度（半徑倍數）、紋樣（0 素、1 六角、2 流動）、溶解（1 = 用噪聲）、發光   aD 位移、0

export const VOLUME_VERTEX = /* glsl */ `
${GLSL_VERTEX}
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vUvh;    // 紋理座標、沿高度 0–1、離地高度
varying vec4 vLook;   // 發光、不透明度、溶解進度、亂數
flat varying vec4 vIds;
flat varying vec4 vHole;  // 黑球的中心、半徑（m）
void main() {
  Handle h; float age; float t; float fade;
  if ( ! begin( h, age, t, fade ) ) CULL
  float kind = aA.x;
  float r = mix( aA.y, aA.z, ease( age / max( aA.w, 1e-3 ) ) ) * h.radius;
  bool well = kind > 5.5;
  if ( well ) r *= mix( 1.0, 0.05, h.progress );
  vHole = vec4( h.pos + qRot( h.q, aD.xyz * h.radius ), aB.x * h.radius * mix( 1.0, 0.05, h.progress ) * ease( age / max( aA.w, 1e-3 ) ) );
  float a = position.x * 6.2831853;
  float v = position.y;
  vec3 ring = vec3( cos( a ), 0.0, sin( a ) );
  vec3 p; vec3 n; vec2 uv;
  float height = aB.x * h.radius;
  if ( kind > 6.5 ) {
    float d = mix( vHole.w * 1.2, r, v );
    float tc = cos( 0.36 ); float ts = sin( 0.36 );
    float turn = age * 0.5;
    p = ring * d;
    p = vec3( p.x, - p.z * ts, p.z * tc );
    n = vec3( 0.0, tc, ts );
    p = vec3( p.x * cos( turn ) + p.z * sin( turn ), p.y, p.z * cos( turn ) - p.x * sin( turn ) );
    n = vec3( n.x * cos( turn ) + n.z * sin( turn ), n.y, n.z * cos( turn ) - n.x * sin( turn ) );
    uv = vec2( position.x, v );
  } else if ( kind < 1.5 || well ) {
    float e = kind < 0.5 || well ? ( v - 0.5 ) * 3.14159265 : v * 1.5707963;
    n = ring * cos( e ) + vec3( 0.0, sin( e ), 0.0 );
    p = n * r;
    uv = n.xz / ( 1.0 + abs( n.y ) ) * 5.0;
  } else {
    float flare = kind > 3.5 && kind < 4.5 ? mix( 0.35, 1.0, v ) : kind > 2.5 ? 1.0 - 0.25 * v : 1.0;
    p = ring * r * flare + vec3( 0.0, v * height, 0.0 );
    n = ring;
    uv = vec2( position.x * max( 3.0, floor( 6.2831 * r / 0.6 ) ), v * height / 0.6 );
  }
  p += aD.xyz * h.radius;
  vWorld = h.pos + qRot( h.q, p );
  vNormalW = qRot( h.q, n );
  vUvh = vec4( uv, v, p.y );
  float end_ = aRef.z < 0.0 ? 1.0 - fade : smoothstep( 0.55, 1.0, t );
  float alpha = aC.w * h.alpha * ( aB.z > 0.5 ? 1.0 : 1.0 - end_ ) * smoothstep( 0.0, 0.05, age + 0.02 );
  vLook = vec4( aB.w * h.bright, alpha, aB.z > 0.5 ? end_ : 0.0, aRef.w );
  vIds = vec4( aC.x, kind, aB.y, age );
  gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
}
`;

export const VOLUME_FRAGMENT = /* glsl */ `
${GLSL_COLOR}
${GLSL_FRAGMENT}
uniform sampler2D tNoise;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vUvh;
varying vec4 vLook;
flat varying vec4 vIds;
flat varying vec4 vHole;
void main() {
  vec3 v = normalize( cameraPosition - vWorld );
  // 夾在 0–1：內插誤差讓它略大於 1 時 pow() 會得到 NaN，經過 Bloom 整個畫面變黑（人站在光柱裡，M7-10）。
  float nv = min( 1.0, abs( dot( normalize( vNormalW + vec3( 1e-6, 0.0, 0.0 ) ), v ) ) );
  int role = int( vIds.x + 0.5 );
  float age = vIds.w;
  if ( vIds.y > 5.5 ) {
    vec3 g = glowOf( role, vLook.x );
    if ( vIds.y < 6.5 ) {
      // 黑球：完全不透光，只有最外緣一圈光。
      if ( dot( vNormalW, v ) < 0.0 ) discard;
      gl_FragColor = vec4( uRimColor * 0.15 + g * smoothstep( 0.42, 0.1, nv ) * 0.9, 1.0 ) * vLook.y * guard();
      return;
    }
    // 吸積盤：越靠近黑球轉得越快、越亮；被黑球擋住的部分不畫。
    vec3 oc = vHole.xyz - cameraPosition;
    float b = dot( oc, - v );
    if ( dot( oc, oc ) - b * b < vHole.w * vHole.w && length( vWorld - cameraPosition ) > b ) discard;
    float d = vUvh.y;
    float s = textureLod( tNoise, vec2( vUvh.x * 2.0 + age * 0.5 / ( 0.35 + d ), d * 0.55 + age * 0.35 + vUvh.x ), 0.5 ).r;
    float ring_ = smoothstep( 0.0, 0.05, d ) * pow( max( 0.0, 1.0 - d ), 1.5 );
    float body = ring_ * ( 0.12 + 2.0 * s * s ) + ( 1.0 - smoothstep( 0.0, 0.05, abs( d - 0.07 ) ) ) * 0.8;
    float ink = uBloom.z * clamp( ring_ * 1.4, 0.0, 0.75 ) * clamp( 1.0 - body, 0.0, 1.0 );
    gl_FragColor = vec4( g * body + uRimColor * ink, clamp( body * 0.5 + ink, 0.0, 1.0 ) ) * vLook.y * guard();
    return;
  }
  float beam = step( 2.5, vIds.y );
  float n = textureLod( tNoise, vUvh.xy * vec2( 0.13, 0.09 ) - vec2( vLook.w, age * ( beam > 0.5 ? 0.5 : 0.12 ) ), 0.0 ).r;
  float edge = pow( 1.0 - nv, 2.6 );
  // 與場景（或地面）的交線發亮。
  float near_ = abs( vUvh.w );
  vec3 sn = vec3( 0.0 );
  if ( uDepthOn > 0.5 ) near_ = abs( sceneDepth( sn ) - viewDepth() );
  float touch = 1.0 - smoothstep( 0.0, 0.32, near_ );
  float body;
  float a;
  if ( beam > 0.5 ) {
    // 光柱：中間亮、邊緣淡（看起來有厚度），往上漸淡，紋理往上流。
    float core = pow( nv, vIds.y > 4.5 ? 6.0 : 2.2 );
    float up = pow( max( 0.0, 1.0 - vUvh.z ), vIds.y > 4.5 ? 0.6 : 1.5 ) * smoothstep( 0.0, 0.03, vUvh.z + 0.02 );
    body = core * up * ( 0.45 + 0.75 * n );
    a = body;
  } else {
    float wall = vIds.y > 1.5 ? pow( max( 0.0, 1.0 - vUvh.z ), 1.6 ) : 1.0;
    body = ( 0.05 + 0.95 * edge ) * wall;
    if ( vIds.z > 0.5 && vIds.z < 1.5 ) {
      vec3 hx = hexCell( vUvh.xy );
      float line = 1.0 - smoothstep( 0.02, 0.07, hx.x );
      float cell = hash2( hx.yz );
      body += ( line * 0.5 + 0.1 * step( 0.8, fract( cell + age * 0.35 ) ) ) * ( 0.3 + 0.7 * edge ) * wall;
    } else if ( vIds.z > 1.5 ) body += smoothstep( 0.5, 0.85, n ) * 0.45 * wall;
    body += touch * 0.75;
    a = body * 0.4;
  }
  float k = vLook.y * guard();
  float burn = 0.0;
  if ( vLook.z > 0.0 ) {
    float q = n * 0.75 + 0.125 - vLook.z * 1.1 + 0.1;
    if ( q < 0.0 ) discard;
    burn = 1.0 - smoothstep( 0.0, 0.03, q );
    body = body * ( 1.0 - vLook.z * 0.6 ) + burn * 0.7;
  }
  vec3 g = glowOf( role, vLook.x );
  k *= smoothstep( 0.25, 1.2, viewDepth() );
  // 亮背景：交線與邊緣墊一層深色。
  float ink = uBloom.z * ( edge * 0.35 + touch * 0.3 ) * ( 1.0 - beam );
  gl_FragColor = vec4( g * body + uRimColor * ink, clamp( a * 0.35 + ink, 0.0, 1.0 ) ) * k;
}
`;

// ── 標記（環與地面貼花）──────────────────────────────────
// aA 樣式、起始半徑、結束半徑、長成秒數   aB 帶寬 m、外圈轉速、內圈轉速、發光   aD 四個字形的編號
// 樣式 環 0 glyph、1 teeth、2 shock、3 dial、4 line、5 dash、6 lock、7 fuse、8 hex、9 ward
//      地面 10 fill、11 scorch、12 frost、13 etch、14 crack、15 dust、16 web、17 dent、18 hand
// 旗標 frame = 邊框（跟著時間語法）、a = 面向鏡頭、b = 斷續（環境機關）、c = 懸空（不投影）
// aC.y = 離地高度（半徑的倍數；只有面向鏡頭與懸空的環）
// 有深度貼圖（高、極致）：畫一個方盒的背面，由深度還原位置再投影，階梯與坡道都貼得住。沒有時：貼地的平面。

export const MARK_VERTEX = /* glsl */ `
${GLSL_VERTEX}
varying vec2 vPlane;
varying vec3 vRay;
flat varying vec4 vPos;    // 句柄位置、目前半徑 m
flat varying vec4 vQ;
flat varying vec4 vMark;   // 樣式、帶寬 m、轉角外、轉角內
flat varying vec4 vLook;   // 發光、不透明度、填滿、年齡
flat varying vec4 vMore;   // 進度、太陽可見度、邊框寬度倍率、亂數
flat varying vec4 vGlyph;
flat varying vec4 vIds;    // 角色色、旗標（1 = 面向鏡頭、2 = 斷續、4 = 懸空）、長成比例、存在進度
void main() {
  Handle h; float age; float t; float fade;
  if ( ! begin( h, age, t, fade ) ) CULL
  bool frame = flag( ${FLAG.frame}.0 );
  bool facing = flag( ${FLAG.a}.0 );
  bool air = flag( ${FLAG.c}.0 );
  if ( frame && h.frame < 0.004 ) CULL
  float grown = aA.w > 0.0 ? ease( age / aA.w ) : 1.0;
  float r = mix( aA.y, aA.z, grown ) * h.radius;
  if ( air && aA.x < 0.5 ) r *= 1.0 + 0.45 * h.progress;
  float ext = r * 1.02 + 0.08;
  vec4 q = h.q;
  vec3 world;
  vec3 mid = h.pos + ( facing || air ? qRot( q, vec3( 0.0, aC.y * h.radius, 0.0 ) ) : vec3( 0.0 ) );
  if ( facing ) {
    vec3 back = normalize( cameraPosition - mid );
    vec3 right = normalize( cross( vec3( 0.0, 1.0, 0.0 ), back ) );
    world = mid + ( right * position.x - cross( back, right ) * position.z ) * ext;
    q = vec4( 0.0, 0.0, 0.0, 1.0 );
  } else {
    float lift = air ? 0.0 : uDepthOn > 0.5 ? position.y * uStyle.w : ( aA.x > 9.5 ? 0.03 : 0.045 );
    world = mid + qRot( q, vec3( position.x * ext, lift, position.z * ext ) );
  }
  vPlane = position.xz * ext;
  vRay = world - cameraPosition;
  vPos = vec4( mid, r );
  vQ = q;
  vMark = vec4( aA.x, aB.x, aB.y * age, aB.z * age );
  // 邊框的亮度與不透明度跟著時間語法；其他標記依自己的存在時間淡出。
  float a = aC.w * h.alpha * ( frame ? h.frame : fade * ( aRef.z < 0.0 ? 1.0 : 1.0 - smoothstep( 0.6, 1.0, t ) ) );
  // 接在預兆後面的邊框：字形已經亮過，不重新出現。
  vLook = vec4( aB.w * ( frame || aA.x < 10.5 ? h.bright : 1.0 ), a, h.fill, frame && aRef.y > 0.01 ? age + 1.0 : age );
  vMore = vec4( h.progress, h.sun, frame ? h.frameScale : 1.0, aRef.w );
  vGlyph = aD;
  vIds = vec4( aC.x, ( facing ? 1.0 : 0.0 ) + ( flag( ${FLAG.b}.0 ) ? 2.0 : 0.0 ) + ( air ? 4.0 : 0.0 ), grown, t );
  gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
}
`;

export const MARK_FRAGMENT = /* glsl */ `
${GLSL_COLOR}
${GLSL_FRAGMENT}
uniform sampler2D tNoise;
uniform sampler2D tGlyph;
uniform mat4 uCamWorld;
uniform vec4 uStyle;
uniform float uMinPx;
varying vec2 vPlane;
varying vec3 vRay;
flat varying vec4 vPos;
flat varying vec4 vQ;
flat varying vec4 vMark;
flat varying vec4 vLook;
flat varying vec4 vMore;
flat varying vec4 vGlyph;
flat varying vec4 vIds;
vec3 qRot( vec4 q, vec3 v ) { return v + 2.0 * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
float band( float x, float a, float b, float w ) { return smoothstep( a - w, a + w, x ) * ( 1.0 - smoothstep( b - w, b + w, x ) ); }
float glyph( float id, vec2 uv ) {
  vec2 c = vec2( mod( id, 5.0 ), floor( id / 5.0 ) );
  return textureLod( tGlyph, ( c + clamp( uv, 0.0, 1.0 ) ) / 5.0, 0.0 ).r;
}
void main() {
  vec2 p = vPlane;
  float cover = 1.0;
  bool facing = mod( vIds.y, 2.0 ) > 0.5;
  bool dashed = mod( floor( vIds.y * 0.5 ), 2.0 ) > 0.5;
  bool air = vIds.y > 3.5;
  float dist = viewDepth();
  vec3 up = qRot( vQ, vec3( 0.0, 1.0, 0.0 ) );
  if ( facing || air ) cover = softFade( 1e3, 0.25 );
  else if ( uDepthOn > 0.5 ) {
    vec3 n;
    dist = sceneDepth( n );
    vec3 world = cameraPosition + vRay * ( dist / viewDepth() );
    vec3 l = qRot( vec4( - vQ.xyz, vQ.w ), world - vPos.xyz );
    if ( abs( l.y ) > uStyle.w ) discard;
    // 牆面不貼（否則會拉成一條）；離平面太遠的地方淡出。
    cover = smoothstep( 0.3, 0.6, dot( mat3( uCamWorld ) * n, up ) ) * smoothstep( uStyle.w, uStyle.w * 0.7, abs( l.y ) );
    p = l.xz;
  }
  float R = vPos.w;
  float rm = length( p );
  if ( rm > R + 0.08 || cover < 0.01 ) discard;
  // 一個像素在徑向上多寬（m）：斜看時沿視線的方向被拉長。
  float px = dist * uProjInv.y * 2.0 * uRes.w;
  float slant = facing ? 1.0 : max( 0.08, abs( dot( normalize( vRay ), up ) ) );
  vec3 vl = qRot( vec4( - vQ.xyz, vQ.w ), vRay );
  vec2 vd = normalize( vl.xz + 1e-4 );
  float along = abs( dot( p / max( rm, 1e-3 ), vd ) );
  float pr = px * mix( 1.0, 1.0 / slant, facing ? 0.0 : along );
  float pt = px * mix( 1.0, 1.0 / slant, facing ? 0.0 : sqrt( max( 0.0, 1.0 - along * along ) ) );
  float aa = max( pr * 0.7, 0.004 );
  float ang = atan( p.y, p.x );
  float style = vMark.x;
  int role = int( vIds.x + 0.5 );
  float age = vLook.w;
  vec3 glow = glowOf( role, vLook.x );
  float lum = dot( glow, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec4 o = vec4( 0.0 );
  float w = max( vMark.y, uMinPx * pr ) * vMore.z;
  float line = max( min( w * 0.14, 0.07 ) * vMore.z, uMinPx * 0.5 * pr );
  float lod = log2( max( 1.0, max( pr, pt ) * 256.0 * 0.22 ) );
  if ( style < 0.5 ) {
    // 己方的晶紋環：外緣亮線、中間一圈字形、內側細線與刻點。
    float outer = band( rm, R - line, R, aa );
    float inner = band( rm, R - w, R - w + line * 0.6, aa );
    float cells = max( 8.0, floor( 6.2831853 * R / ( w * 1.02 ) / 4.0 ) * 4.0 );
    float u = fract( ( ang + vMark.z ) / 6.2831853 + 1.0 ) * cells;
    float i = floor( u );
    vec2 g = vec2( 1.0 - fract( u ), ( rm - ( R - w + line * 0.6 ) ) / max( 1e-3, w - line * 1.6 ) );
    float id = i - 4.0 * floor( i / 4.0 );
    float gi = id < 0.5 ? vGlyph.x : id < 1.5 ? vGlyph.y : id < 2.5 ? vGlyph.z : vGlyph.w;
    float sd = g.y > 0.0 && g.y < 1.0 ? glyph( gi, g ) : 0.0;
    float cellPx = w / max( pr, pt );
    float soft = clamp( 1.7 / cellPx, 0.04, 0.45 );
    float letters = smoothstep( 0.44 - soft, 0.44 + soft, sd ) * smoothstep( 5.0, 11.0, cellPx );
    // 逐字亮起。
    letters *= smoothstep( 0.0, 0.08, age - 0.05 - 0.2 * fract( i / cells ) );
    float tick = fract( ( ang - vMark.w ) / 6.2831853 + 1.0 ) * cells * 3.0;
    float dots = band( rm, R - w * 1.42, R - w * 1.22, aa ) * ( 1.0 - smoothstep( 0.1, 0.1 + 0.4 * clamp( pt * cells * 3.0 / ( 6.2831853 * R ), 0.05, 1.0 ), abs( fract( tick ) - 0.5 ) ) );
    float core = max( max( outer, inner * 0.8 ), max( letters * 0.9, dots * 0.6 ) );
    float body = band( rm, R - w, R, aa );
    vec3 hot = mix( glow, vec3( lum ), 0.15 ) * ( 0.7 + 0.3 * outer );
    o = inkGlow( hot, core, max( body * 0.8, band( rm, R - w * 1.5, R, aa * 2.0 ) * 0.35 ) );
  } else if ( style < 1.5 ) {
    // 敵方：黑芯、外緣紅線、朝內的尖齒。
    float n = max( 12.0, floor( 6.2831853 * R / ( w * 0.95 ) ) );
    float u = fract( ang / 6.2831853 + 1.0 ) * n;
    float gate = dashed ? smoothstep( 0.0, 0.06, 0.5 - abs( fract( u / 6.0 ) - 0.5 ) - 0.14 ) : 1.0;
    float d = ( R - rm ) / w;
    float outer = band( rm, R - line * 1.3, R, aa );
    float tooth = smoothstep( - aa / w, aa / w, ( 1.0 - 2.0 * abs( fract( u ) - 0.5 ) ) * 0.92 - d ) * step( rm, R );
    float body = band( rm, R - w, R, aa );
    float core = max( outer, tooth ) * gate;
    o = vec4( mix( flatColor( role ), glow * 0.7, outer ) * core, core );
    float black = body * 0.86 * gate * ( 1.0 - core );
    o += vec4( vec3( 0.0021, 0.0024, 0.0033 ) * black, black );
  } else if ( style < 2.5 ) {
    // 衝擊環：外緣銳利、尾巴帶著放射紋。
    float n = textureLod( tNoise, vec2( ang * 1.9099, vMore.w + age * 0.2 ), 0.0 ).r;
    float thick = w * ( 0.7 + 0.9 * n );
    float d = ( R - rm ) / thick;
    float ring = ( 1.0 - smoothstep( R - aa, R + aa, rm ) ) * exp( - max( 0.0, d ) * 3.4 );
    float lip = band( rm, R - line, R, aa );
    float k = ( 1.0 - vIds.z );
    o = inkGlow( glow, ring * k * ( 0.2 + 0.6 * n ) + lip * sqrt( k ), max( ring, lip ) * sqrt( k ) * 0.7 );
  } else if ( style < 3.5 ) {
    // 刻度盤：隨進度依序點亮。
    const float N = 48.0;
    float a01 = fract( 0.25 - ang / 6.2831853 + 1.0 );
    float u = a01 * N;
    float big = step( mod( floor( u ) + 0.5, 12.0 ), 1.0 );
    float tick = 1.0 - smoothstep( 0.24, 0.24 + max( 0.04, pt * N / ( 6.2831853 * rm + 0.01 ) ), abs( fract( u ) - 0.5 ) );
    float body = band( rm, R - w * mix( 0.62, 1.0, big ), R - line * 1.8, aa ) * tick;
    float on = step( ( floor( u ) + 0.5 ) / N, vMore.x / max( vGlyph.x, 1e-3 ) );
    float lipA = band( rm, R - line, R, aa );
    o = inkGlow( glow, body * mix( 0.16, 1.0, on ) + lipA * 0.8, max( body, lipA ) );
  } else if ( style > 4.5 && style < 5.5 ) {
    // 斷續的粗線：範圍內會傷到自己。
    float n = max( 12.0, floor( 6.2831853 * R / 1.3 ) );
    float u = abs( fract( ang / 6.2831853 * n + 1.0 ) - 0.5 );
    float e = pt * n / ( 6.2831853 * R );
    float gate = 1.0 - smoothstep( 0.27, 0.27 + max( e, 0.02 ), u );
    float core = band( rm, R - w, R, aa ) * gate;
    float under = band( rm, R - w * 1.3, R + 0.04, aa ) * ( 1.0 - smoothstep( 0.32, 0.36 + e, u ) );
    o = vec4( flatColor( role ) * 1.25 * core, core );
    o += vec4( uRimColor, 1.0 ) * max( 0.0, under * 0.7 - core );
  } else if ( style > 5.5 && style < 6.5 ) {
    // 菱形框：四個尖角、中間斷開。
    vec2 q = abs( p );
    float dm = q.x + q.y;
    float gate = smoothstep( 0.6, 0.64, max( q.x, q.y ) / R );
    float core = band( dm, R - w * 1.4, R, aa ) * gate;
    o = inkGlow( glow, core, band( dm, R - w * 2.4, R + 0.03, aa ) * smoothstep( 0.54, 0.6, max( q.x, q.y ) / R ) );
  } else if ( style > 6.5 && style < 7.5 ) {
    // 引信：三段環，隨進度依序燒掉。
    float u = fract( 0.25 - ang / 6.2831853 + 1.0 ) * 3.0;
    float gate = 1.0 - smoothstep( 0.42, 0.42 + max( 0.02, pt * 3.0 / ( 6.2831853 * R ) ), abs( fract( u ) - 0.5 ) );
    float left = step( vMore.x * 3.0, u );
    float body = band( rm, R - w, R, aa ) * gate;
    o = inkGlow( glow, body * mix( 0.12, 1.0, left ), band( rm, R - w * 1.35, R + w * 0.2, aa ) * 0.8 * gate );
  } else if ( style > 7.5 && style < 8.5 ) {
    // 六角漣漪：格線只在往外走的波前亮起，中心的幾格填滿一下。
    vec3 h = hexCell( p / max( vMark.y, 0.02 ) );
    float e = px / max( vMark.y, 0.02 ) / slant;
    float lines = 1.0 - smoothstep( 0.06, 0.09 + e, h.x );
    float d = rm / R;
    float wave = smoothstep( 0.25, 0.85, d ) * ( 1.0 - smoothstep( 0.88, 1.0, d ) );
    float cell = step( 0.62, hash2( h.yz + vMore.w * 13.0 ) ) * ( 1.0 - smoothstep( 0.2, 0.75, d ) );
    o = inkGlow( glow, clamp( lines * ( 0.25 + wave ) + wave * 0.18 + cell * 0.5, 0.0, 1.0 ), ( wave * 0.55 + cell * 0.4 ) * ( 1.0 - d * d ) );
  } else if ( style > 8.5 && style < 9.5 ) {
    // 盾形：平的上緣、尖的下端，中間一道橫紋。
    vec2 q = vec2( abs( p.x ), - p.y ) / R;
    float w0 = q.y > -0.05 ? 0.66 : 0.66 * sqrt( max( 0.0, 1.0 - pow( ( - 0.05 - q.y ) / 0.85, 2.0 ) ) );
    float sd = max( q.x - w0, q.y - 0.72 );
    if ( q.y < -0.9 ) sd = 1.0;
    float t = max( vMark.y / R, uMinPx * px / R );
    float a1 = max( px / R, 0.01 );
    float edge = smoothstep( - t - a1, - t, sd ) * ( 1.0 - smoothstep( 0.0, a1, sd ) );
    float bar = ( 1.0 - smoothstep( t * 0.45, t * 0.45 + a1, abs( q.y - 0.28 ) ) ) * step( sd, 0.0 );
    o = inkGlow( glow, max( edge, bar * 0.8 ), smoothstep( t * 0.8, 0.0, sd ) * 0.55 );
  } else if ( style < 4.5 ) {
    float l = band( rm, R - max( min( w, 0.08 ), uMinPx * 0.6 * pr ), R, aa );
    o = inkGlow( glow, l, band( rm, R - max( w * 0.5, 0.12 ), R, aa * 2.0 ) * 0.5 );
  } else if ( style < 10.5 ) {
    // 預兆的填滿：由中心往外，前緣亮。
    float f = R * clamp( vLook.z, 0.0, 1.0 );
    float inside = 1.0 - smoothstep( f - aa, f + aa, rm );
    float n = textureLod( tNoise, p * 0.11 + vec2( age * 0.05, vMore.w ), lod ).r;
    float body = inside * ( 0.3 + 0.8 * n * smoothstep( 0.2, 1.0, rm / max( f, 0.1 ) ) );
    float lip = band( rm, f - line * 0.9, f, aa ) * step( 0.02, vLook.z );
    vec3 flat_ = flatColor( role );
    float sat = smoothstep( 0.45, 0.9, 1.0 - min( flat_.r, min( flat_.g, flat_.b ) ) / 0.75 );
    // 淺色疊加發光，飽和的顏色改成蓋上去的純色（否則在白石地面上會變成粉紅）。
    vec4 light_ = inkGlow( glow, body * 0.55 + lip * 0.9, inside * 0.32 + lip * 0.5 );
    float cov = clamp( inside * 0.34 + body * 0.3, 0.0, 0.72 );
    vec4 solid = vec4( flat_ * cov * ( 1.0 - lip ) + glow * lip * 0.6, max( cov, lip ) );
    o = mix( light_, solid, sat );
  } else {
    // 殘留：受光的貼花（不泛光），邊緣由噪聲決定。
    vec2 q = p + vMore.w * 37.0;
    vec4 n = textureLod( tNoise, q * 0.16, lod );
    vec4 m = textureLod( tNoise, q * 0.43 + 0.37, lod + 1.4 );
    float d = rm / R;
    vec3 light = uSunCol * max( 0.0, dot( up, uSunDir ) ) * vMore.y + uSkyCol;
    if ( style < 11.5 ) {
      // 焦痕：中央最深，往外成放射狀的條紋；裂縫裡的餘燼慢慢熄滅。
      float ray = textureLod( tNoise, vec2( ang * 1.4324 + vMore.w * 5.0, d * 0.22 ), 1.0 ).r;
      float e = d + ( n.r - 0.5 ) * 0.5 + ( ray - 0.5 ) * 0.75 * smoothstep( 0.2, 1.0, d );
      float a = ( 1.0 - smoothstep( 0.35, 0.92, e ) ) * ( 0.72 + 0.28 * m.b );
      float ember = smoothstep( 0.8, 0.97, n.g ) * ( 1.0 - smoothstep( 0.25, 0.72, e ) ) * exp( - age * 1.1 ) * smoothstep( 0.35, 0.75, m.r );
      o = vec4( uPal[ 12 ] * light * 0.55 * a, a * 0.86 );
      o.rgb += glow * ember;
    } else if ( style < 12.5 ) {
      // 霜：以晶格為單位往外長，邊緣是有稜角的。薄的一層白，外圈較厚；細裂紋發亮，斜看有碎光。
      float e = d + ( n.a - 0.5 ) * 0.3 + ( m.a - 0.5 ) * 0.12;
      float a = ( 1.0 - smoothstep( 0.8, 0.84, e ) ) * step( d, 1.0 );
      vec4 fine = textureLod( tNoise, q * 1.1 + n.rb * 0.08, lod + 2.7 );
      float hair = 1.0 - smoothstep( 0.0, 0.016 + pr, ( 1.0 - m.g ) * 0.137 - 0.004 );
      float seam = 1.0 - smoothstep( 0.0, 0.02 + pr, ( 1.0 - n.g ) * 0.37 - 0.02 );
      float hair2 = ( 1.0 - smoothstep( 0.0, 0.007 + pr, ( 1.0 - fine.g ) * 0.053 - 0.002 ) ) * smoothstep( 2.2, 0.6, lod );
      float thick = 0.2 + 0.42 * smoothstep( 0.15, 0.95, d + ( n.r - 0.5 ) * 0.5 ) + 0.16 * ( n.a - 0.5 ) + 0.14 * ( fine.r - 0.5 );
      float cov = a * clamp( thick + 0.3 * hair + 0.35 * seam + 0.16 * hair2, 0.0, 0.94 );
      float l = dot( light, vec3( 0.2126, 0.7152, 0.0722 ) );
      vec3 ice = mix( uPal[ 18 ] * vec3( 0.72, 0.86, 0.98 ), vec3( 0.95 ), clamp( 0.25 + 0.5 * hair + 0.6 * seam + 0.45 * ( fine.b - 0.4 ) + 0.4 * ( m.a - 0.5 ), 0.0, 1.0 ) ) * mix( light, vec3( l ), 0.7 );
      o = vec4( litClamp( ice ) * cov, cov );
      vec2 gp = floor( p * 26.0 );
      float glint = step( 0.96, hash2( gp ) ) * pow( max( 0.0, sin( hash2( gp + 3.0 ) * 40.0 + dot( vRay, vec3( 1.7, 2.3, 1.1 ) ) ) ), 8.0 ) * smoothstep( 1.4, 0.2, lod );
      o.rgb += glow * ( glint * 0.6 + seam * 0.05 ) * a;
      // 白石地面也看得到：外緣墊一圈深色。
      float ink = uBloom.z * band( e, 0.83, 0.93, 0.03 ) * 0.35;
      o += vec4( uRimColor * ink, ink ) * ( 1.0 - cov );
    } else if ( style < 13.5 ) {
      // 蝕斑：大小不一的孔洞，孔緣發亮。
      float e = d + ( n.r - 0.5 ) * 0.6;
      float hole = smoothstep( 0.42, 0.56, 1.0 - n.g + ( m.r - 0.5 ) * 0.5 ) * ( 1.0 - smoothstep( 0.6, 0.95, e ) );
      float rimE = band( hole, 0.2, 0.7, 0.15 );
      o = vec4( uPal[ 12 ] * light * 0.5 * hole, hole * 0.85 );
      o.rgb += glow * rimE * 0.35 * exp( - age * 0.6 );
      o.a = max( o.a, rimE * 0.4 );
      // 冒泡：一個個小圈長大、破掉（減少閃光時一樣，沒有閃爍）。
      vec2 bg = p * 7.0;
      vec2 bi = floor( bg );
      float bt = fract( hash2( bi + vMore.w * 31.0 ) + age * ( 0.5 + hash2( bi + 5.0 ) ) );
      float bd = length( fract( bg ) - 0.5 - 0.25 * ( vec2( hash2( bi + 2.0 ), hash2( bi + 9.0 ) ) - 0.5 ) );
      float bub = ( 1.0 - smoothstep( 0.0, 0.05 + px * 7.0, abs( bd - 0.3 * bt ) ) ) * step( 0.55, hash2( bi + 13.0 ) ) * hole * ( 1.0 - bt );
      o.rgb += glow * bub * 0.45;
    } else if ( style < 14.5 ) {
      // 裂縫：由中心往外的放射裂紋，發光後冷卻成深色的縫。
      // 極座標的格子：越外圈越大塊，接縫多半朝外（撞擊的裂法）。gap = 到格線的距離（m）。
      float cell = max( rm, 0.35 ) * 0.42;
      vec4 f = textureLod( tNoise, vec2( ang * 0.15915494 * 2.0 + vMore.w, log( max( d, 0.03 ) ) * 0.42 + vMore.w * 3.0 ), log2( max( 1.0, pr / cell * 28.0 ) ) );
      float gap = max( 0.0, ( 1.0 - f.g ) * 0.53 * cell - 0.03 * cell );
      float width = min( mix( 0.06, 0.012, smoothstep( 0.1, 0.9, d ) ) * ( 0.5 + m.r ), cell * 0.07 );
      float c = ( 1.0 - smoothstep( width, width + max( pr, 0.012 ), gap ) ) * ( 1.0 - smoothstep( 0.72, 1.0, d + ( m.r - 0.5 ) * 0.5 ) ) * step( d, vIds.z + 0.05 );
      float heat = exp( - age * 7.0 ) * ( 1.0 - 0.6 * d );
      o = vec4( uPal[ 12 ] * light * 0.35 * c, c * 0.9 );
      o.rgb += glow * c * heat;
      // 打碎的石板：每塊深淺不一，中央有一層粉塵。
      float chip = ( 1.0 - smoothstep( 0.45, 0.9, d + ( n.r - 0.5 ) * 0.5 ) ) * ( 0.1 + 0.45 * f.a );
      o += vec4( uPal[ 16 ] * light * 0.42, 1.0 ) * chip * ( 1.0 - o.a );
    } else if ( style > 15.5 && style < 16.5 ) {
      // 電紋：細胞的接縫就是折線；每秒換 12 次位置（減少閃光時固定），只有一部分亮著。
      float hop = uBloom.w > 0.0 ? 0.0 : floor( age * 12.0 );
      vec2 g = q + vec2( hash2( vec2( hop, 1.0 ) ), hash2( vec2( hop, 7.0 ) ) ) * 9.0;
      vec4 c = textureLod( tNoise, g * 0.17, lod );
      float gap = max( 0.0, ( 1.0 - c.g ) * 0.37 - 0.02 );
      float gate = smoothstep( 0.52, 0.68, textureLod( tNoise, g * 0.09 + 0.5, lod ).r + 0.18 * exp( - age * 9.0 ) ) * ( 1.0 - smoothstep( 0.55, 1.0, d ) );
      float wide = max( 0.022, pr * 1.2 );
      o = inkGlow( glow, ( 1.0 - smoothstep( wide * 0.4, wide * 1.6, gap ) ) * gate, ( 1.0 - smoothstep( wide, wide * 4.0, gap ) ) * gate * 0.7 );
    } else if ( style > 16.5 && style < 17.5 ) {
      // 凹痕：中央壓黑，邊緣紅熱、慢慢冷卻。
      float e = d + ( n.r - 0.5 ) * 0.28 + ( m.r - 0.5 ) * 0.12;
      float pit = 1.0 - smoothstep( 0.56, 0.66, e );
      float hot = band( e, 0.5, 0.7, 0.07 ) * exp( - age * 1.3 );
      o = vec4( uPal[ 12 ] * light * mix( 0.25, 0.7, smoothstep( 0.1, 0.6, d ) ) * pit, pit * 0.92 );
      o.rgb += glow * hot * ( 0.35 + 0.65 * m.b );
      o.a = max( o.a, hot * 0.6 );
    } else if ( style > 17.5 ) {
      // 日晷指針：由中心指向目前刻度的影子，邊緣一條亮線。
      float th = ( 0.25 - vMore.x ) * 6.2831853;
      vec2 dir = vec2( cos( th ), sin( th ) );
      float s = dot( p, dir );
      float across = abs( p.x * dir.y - p.y * dir.x );
      float half_ = mix( 0.05, 0.004, clamp( s / R, 0.0, 1.0 ) ) * R;
      float inside = step( 0.0, s ) * ( 1.0 - smoothstep( 0.985, 1.0, d ) );
      float shade = ( 1.0 - smoothstep( half_, half_ + aa * 2.0, across ) ) * inside;
      float lip = band( across, half_, half_ + max( 0.03, pt ), aa ) * inside;
      o = vec4( uRimColor * shade * 0.62, shade * 0.62 ) + inkGlow( glow, lip, lip ) * ( 1.0 - shade * 0.62 );
    } else {
      float a = band( d + ( n.r - 0.5 ) * 0.3, 0.3, 0.86, 0.14 ) * ( 0.25 + 0.4 * m.b );
      o = vec4( litClamp( uPal[ 14 ] * light ) * a, a );
    }
  }
  gl_FragColor = o * ( vLook.y * cover * guard() );
}
`;

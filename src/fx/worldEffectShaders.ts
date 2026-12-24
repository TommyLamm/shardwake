// 世界效果（M7-03）的著色器碼：線性深度、近距遮蔽與光線步進、雙邊模糊、濕地反射、合成。流程見 WorldEffects.ts。
import { GLSL_SLOW } from '@/fx/slowLook';
import { HEIGHT_FOG_GLSL } from '@/world/Atmosphere';

export const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4( position.xy, 1.0, 1.0 );
}
`;

/** 全解析度深度 → 半解析度的線性距離（m）。固定取左下角那一個像素：混用遠近會讓斜面高低不平，由深度重建的法線就全是雜訊。 */
export const LINEAR_DEPTH_FRAGMENT = /* glsl */ `
uniform highp sampler2D tDepth;
uniform vec2 uClip; // near, far
void main() {
  float d = texelFetch( tDepth, min( ivec2( gl_FragCoord.xy ) * 2, textureSize( tDepth, 0 ) - 1 ), 0 ).r;
  gl_FragColor = vec4( uClip.x * uClip.y / ( uClip.y - d * ( uClip.y - uClip.x ) ), 0.0, 0.0, 1.0 );
}
`;

const NOISE = /* glsl */ `
// 交錯梯度雜訊：相鄰像素分佈均勻，4 × 4 的模糊就能抹平。
float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
`;

/** R = 近距遮蔽（1 = 沒有遮蔽）、G = 沿視線累積的太陽光。AO_SLICES／AO_STEPS、RAYMARCH 由畫質決定。 */
export const HALF_FRAGMENT = /* glsl */ `
#define PI 3.14159265
varying vec2 vUv;
uniform highp sampler2D tLinear;
uniform vec2 uProj;  // 1 / projection[0][0], 1 / projection[1][1]
uniform vec4 uAo;    // 半徑 m、淡出終點 m、開關、光線步進比例
${NOISE}
vec3 viewPos( vec2 uv ) {
  float z = textureLod( tLinear, uv, 0.0 ).r;
  return vec3( ( uv * 2.0 - 1.0 ) * uProj * z, - z );
}
#ifdef AO_SLICES
float contact( vec3 P, float noise ) {
  vec2 px = 1.0 / vec2( textureSize( tLinear, 0 ) );
  // 由深度重建法線：左右、上下各取深度變化較小的一側，邊緣才不會糊在一起。
  vec3 l = P - viewPos( vUv - vec2( px.x, 0.0 ) );
  vec3 r = viewPos( vUv + vec2( px.x, 0.0 ) ) - P;
  vec3 b = P - viewPos( vUv - vec2( 0.0, px.y ) );
  vec3 t = viewPos( vUv + vec2( 0.0, px.y ) ) - P;
  vec3 N = normalize( cross( abs( l.z ) < abs( r.z ) ? l : r, abs( b.z ) < abs( t.z ) ? b : t ) );
  vec3 V = normalize( - P );
  float z = - P.z;
  // 半徑換成畫面比例；太近時夾住，避免取樣點散得太開。
  vec2 rad = min( uAo.x / ( z * uProj ) * 0.5, vec2( 0.16 ) );
  float vis = 0.0;
  for ( int i = 0; i < AO_SLICES; i ++ ) {
    float phi = ( float( i ) + noise ) * PI / float( AO_SLICES );
    vec2 om = vec2( cos( phi ), sin( phi ) );
    vec3 D = vec3( om, 0.0 );
    vec3 O = D - dot( D, V ) * V;
    vec3 A = normalize( cross( D, V ) );
    vec3 Np = N - A * dot( N, A );
    float len = max( length( Np ), 1e-4 );
    float cosN = clamp( dot( Np, V ) / len, 0.0, 1.0 );
    float n = sign( dot( O, Np ) ) * acos( cosN );
    float low0 = cos( n + PI * 0.5 );
    float low1 = cos( n - PI * 0.5 );
    float h0 = low0;
    float h1 = low1;
    for ( int j = 0; j < AO_STEPS; j ++ ) {
      float s = ( float( j ) + fract( noise * 7.13 + float( i ) * 0.37 ) + 0.15 ) / float( AO_STEPS );
      vec2 o = om * rad * s * s + om * px * 1.5;
      vec3 d0 = viewPos( vUv + o ) - P;
      vec3 d1 = viewPos( vUv - o ) - P;
      float l0 = length( d0 );
      float l1 = length( d1 );
      float w0 = clamp( 2.0 - 2.0 * l0 / uAo.x, 0.0, 1.0 );
      float w1 = clamp( 2.0 - 2.0 * l1 / uAo.x, 0.0, 1.0 );
      h0 = max( h0, mix( low0, dot( d0, V ) / max( l0, 1e-4 ), w0 ) );
      h1 = max( h1, mix( low1, dot( d1, V ) / max( l1, 1e-4 ), w1 ) );
    }
    float a0 = - acos( clamp( h1, - 1.0, 1.0 ) );
    float a1 = acos( clamp( h0, - 1.0, 1.0 ) );
    a0 = n + clamp( a0 - n, - PI * 0.5, PI * 0.5 );
    a1 = n + clamp( a1 - n, - PI * 0.5, PI * 0.5 );
    float sn = sin( n );
    vis += len * 0.25 * ( ( cosN + 2.0 * a0 * sn - cos( 2.0 * a0 - n ) ) + ( cosN + 2.0 * a1 * sn - cos( 2.0 * a1 - n ) ) );
  }
  return clamp( vis / float( AO_SLICES ), 0.0, 1.0 );
}
#endif
#ifdef RAYMARCH
uniform mat4 uCamWorld;
uniform highp sampler2DShadow tNear;
uniform highp sampler2DShadow tFar;
uniform mat4 uNearMat;
uniform mat4 uFarMat;
uniform vec4 uMarch; // 最遠距離、近距陰影邊長 ÷ 混合距離、近距陰影開關、遠距陰影開關
${HEIGHT_FOG_GLSL}
float sunLit( vec3 p ) {
  float near = 1.0;
  float w = 0.0;
  if ( uMarch.z > 0.5 ) {
    vec3 c = ( uNearMat * vec4( p, 1.0 ) ).xyz;
    vec2 e = 0.5 - abs( c.xy - 0.5 );
    w = clamp( min( e.x, e.y ) * uMarch.y, 0.0, 1.0 );
    if ( w > 0.0 && c.z < 1.0 ) near = texture( tNear, vec3( c.xy, c.z - 0.0004 ) );
  }
  if ( w >= 1.0 || uMarch.w < 0.5 ) return near;
  vec3 f = ( uFarMat * vec4( p, 1.0 ) ).xyz;
  float far = f.x <= 0.0 || f.x >= 1.0 || f.y <= 0.0 || f.y >= 1.0 || f.z >= 1.0 ? 1.0 : texture( tFar, f );
  return mix( far, near, w );
}
float shafts( float z, float noise ) {
  vec3 ray = mat3( uCamWorld ) * vec3( ( vUv * 2.0 - 1.0 ) * uProj, - 1.0 );
  float stretch = length( ray );
  float end = min( z, uMarch.x );
  float sum = 0.0;
  float prev = 0.0;
  for ( int i = 0; i < 24; i ++ ) {
    float s = ( float( i ) + 1.0 ) / 24.0;
    float t1 = end * s * sqrt( s );
    float t = mix( prev, t1, noise );
    vec3 p = cameraPosition + ray * t;
    // 塵粒：霧底以下固定，往上遞減，但高處仍留一些（穹頂開口的光束要看得到上半截）。
    float h = p.y - swAtmo[ 0 ].x;
    float dens = max( swAtmo[ 0 ].z, 0.003 ) * ( 0.35 + 0.65 * ( h > 0.0 ? exp( - h * swAtmo[ 0 ].y ) : 1.0 ) );
    sum += sunLit( p ) * dens * ( t1 - prev ) * stretch * exp( - t * 0.012 );
    prev = t1;
  }
  return sum;
}
#endif
void main() {
  float noise = ign( gl_FragCoord.xy );
  vec3 P = viewPos( vUv );
  float ao = 1.0;
  float light = 0.0;
  #ifdef AO_SLICES
  if ( uAo.z > 0.5 && - P.z < uAo.y ) ao = contact( P, noise );
  #endif
  #ifdef RAYMARCH
  light = shafts( - P.z, noise ) * uAo.w;
  #endif
  gl_FragColor = vec4( ao, light, 0.0, 1.0 );
}
`;

/** 雙邊模糊（水平、垂直各一次）：深度差太大的樣本不算。 */
export const BLUR_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tInput;
uniform highp sampler2D tLinear;
uniform vec2 uStep;
void main() {
  float z = textureLod( tLinear, vUv, 0.0 ).r;
  vec2 sum = textureLod( tInput, vUv, 0.0 ).rg;
  float total = 1.0;
  for ( int i = 1; i <= 3; i ++ ) {
    float g = exp( - float( i * i ) * 0.16 );
    for ( int s = - 1; s <= 1; s += 2 ) {
      vec2 uv = vUv + uStep * float( i * s );
      float w = g * exp( - abs( textureLod( tLinear, uv, 0.0 ).r - z ) / ( 0.025 * z + 0.02 ) );
      sum += textureLod( tInput, uv, 0.0 ).rg * w;
      total += w;
    }
  }
  gl_FragColor = vec4( sum / total, 0.0, 1.0 );
}
`;

/** 濕地反射：半解析度，只算標記成濕潤（alpha < 0.46）而且朝上的表面；24 步，畫面邊緣與太遠時淡出（留下原本的環境反射）。 */
export const REFLECTION_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform highp sampler2D tLinear;
uniform vec2 uProj;
uniform mat4 uCamWorld;
uniform vec4 uSsr; // 強度、最遠距離、厚度、時間
${NOISE}
vec3 viewPos( vec2 uv ) {
  float z = textureLod( tLinear, uv, 0.0 ).r;
  return vec3( ( uv * 2.0 - 1.0 ) * uProj * z, - z );
}
void main() {
  gl_FragColor = vec4( 0.0 );
  float mask = texelFetch( tColor, ivec2( gl_FragCoord.xy ) * 2, 0 ).a;
  if ( mask > 0.46 || uSsr.x <= 0.0 ) return;
  vec3 P = viewPos( vUv );
  vec2 px = 1.0 / vec2( textureSize( tLinear, 0 ) );
  vec3 l = P - viewPos( vUv - vec2( px.x, 0.0 ) );
  vec3 r = viewPos( vUv + vec2( px.x, 0.0 ) ) - P;
  vec3 b = P - viewPos( vUv - vec2( 0.0, px.y ) );
  vec3 t = viewPos( vUv + vec2( 0.0, px.y ) ) - P;
  mat3 toWorld = mat3( uCamWorld );
  vec3 Nw = toWorld * normalize( cross( abs( l.z ) < abs( r.z ) ? l : r, abs( b.z ) < abs( t.z ) ? b : t ) );
  if ( Nw.y < 0.7 ) return;
  vec3 world = cameraPosition + toWorld * P;
  // 水面（mask = 0）有細小的波紋，濕地只有一點點。
  float ripple = mix( 0.022, 0.006, smoothstep( 0.0, 0.05, mask ) );
  vec2 wv = vec2( sin( world.x * 2.3 + world.z * 1.1 + uSsr.w * 1.3 ) + sin( world.z * 5.1 - uSsr.w * 1.9 ), cos( world.z * 2.7 - world.x * 0.9 + uSsr.w * 1.1 ) + sin( world.x * 4.3 + uSsr.w * 1.7 ) );
  vec3 N = normalize( vec3( wv.x * ripple, 1.0, wv.y * ripple ) ) * toWorld; // 轉回相機座標
  vec3 V = normalize( P );
  vec3 R = reflect( V, N );
  float fresnel = 0.08 + 0.92 * pow( 1.0 - max( dot( - V, N ), 0.0 ), 4.0 );
  float wet = 1.0 - mask / 0.45;
  float jitter = ign( gl_FragCoord.xy );
  float prev = 0.0;
  for ( int i = 0; i < 24; i ++ ) {
    float s = ( float( i ) + jitter ) / 24.0;
    float d = 0.15 + uSsr.y * s * s;
    vec3 Q = P + R * d;
    if ( Q.z > - 0.1 ) break;
    vec2 uv = Q.xy / ( - Q.z * uProj ) * 0.5 + 0.5;
    if ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) break;
    float gap = - Q.z - textureLod( tLinear, uv, 0.0 ).r;
    // 打到的那一點仍在同一個水平面上（貼著水面看時的誤差）：不算命中。
    float rise = ( toWorld * ( viewPos( uv ) - P ) ).y;
    if ( gap > 0.0 && rise > 0.06 && gap < uSsr.z + ( d - prev ) ) {
      // 二分四次，找到比較準的交點。
      float a = prev;
      float e = d;
      for ( int k = 0; k < 4; k ++ ) {
        float m = 0.5 * ( a + e );
        vec3 M = P + R * m;
        uv = M.xy / ( - M.z * uProj ) * 0.5 + 0.5;
        if ( - M.z > textureLod( tLinear, uv, 0.0 ).r ) e = m; else a = m;
      }
      vec2 edge = smoothstep( 0.0, 0.12, uv ) * smoothstep( 0.0, 0.12, 1.0 - uv );
      float fade = edge.x * edge.y * ( 1.0 - s * s );
      gl_FragColor = vec4( min( textureLod( tColor, uv, 0.0 ).rgb, vec3( 4.0 ) ), clamp( fresnel * wet * fade * uSsr.x, 0.0, 1.0 ) );
      return;
    }
    prev = d;
  }
}
`;

/** 合成：扭曲偏移 → 遮蔽 → 反射 → 光束。每一項沒有開啟時整段不編譯。 */
export const COMPOSITE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform highp sampler2D tDepth;
uniform vec2 uClip;
uniform vec2 uProj;
uniform mat4 uCamWorld;
uniform int uView;
uniform vec4 uSlow;     // 時間緩流：強度、波前半徑、波前亮度、發光閾值
uniform vec3 uSlowPos;
${GLSL_SLOW}
#ifdef USE_HALF
uniform sampler2D tHalf;
uniform highp sampler2D tLinear;
uniform vec4 uAo;       // 強度、淡出起點、淡出終點、發光閾值
uniform vec4 uLight;    // 太陽色 × 強度 rgb、亮度上限
uniform vec4 uLightDir; // 朝向太陽的方向、散射集中度
uniform float uFogCap;  // 敵人的光束上限（比例）
#endif
#ifdef USE_REFLECTION
uniform sampler2D tReflection;
#endif
#ifdef USE_DISTORTION
uniform sampler2D tDistortion;
uniform vec2 uDistortion;
#endif
float lin( float d ) { return uClip.x * uClip.y / ( uClip.y - d * ( uClip.y - uClip.x ) ); }
void main() {
  vec2 uv = vUv;
  #ifdef USE_DISTORTION
  if ( uDistortion.x > 0.0 ) {
    vec4 d = texture2D( tDistortion, uv );
    // 藍色 = 敵方預警的範圍：自己不位移，旁邊的像素也不能把預警拉過來。
    if ( d.b < 0.25 ) {
      vec2 o = ( d.rg * 255.0 - 128.0 ) / 127.0;
      vec2 p = clamp( uv + o * uDistortion, vec2( 0.001 ), vec2( 0.999 ) );
      if ( texture2D( tDistortion, p ).b < 0.25 ) uv = p;
    }
  }
  #endif
  vec4 c = texture2D( tColor, uv );
  #if defined( USE_HALF ) || defined( USE_REFLECTION )
  float z = lin( texture2D( tDepth, uv ).r );
  // 半解析度 → 全解析度：四個樣本依深度差加權，細物邊緣不漏光。
  vec2 size = vec2( textureSize( tLinear, 0 ) );
  vec2 hp = uv * size - 0.5;
  ivec2 ib = ivec2( floor( hp ) );
  vec2 f = fract( hp );
  ivec2 lim = ivec2( size ) - 1;
  vec2 h = vec2( 0.0 );
  vec4 refl = vec4( 0.0 );
  float total = 0.0;
  for ( int i = 0; i < 4; i ++ ) {
    ivec2 k = ivec2( i & 1, i >> 1 );
    ivec2 q = clamp( ib + k, ivec2( 0 ), lim );
    vec2 bw = mix( 1.0 - f, f, vec2( k ) );
    float w = ( bw.x * bw.y + 0.01 ) / ( 0.004 + abs( texelFetch( tLinear, q, 0 ).r - z ) / z );
    #ifdef USE_HALF
    h += texelFetch( tHalf, q, 0 ).rg * w;
    #endif
    #ifdef USE_REFLECTION
    refl += texelFetch( tReflection, q, 0 ) * w;
    #endif
    total += w;
  }
  h /= total;
  refl /= total;
  #endif
  bool object = c.a > 0.47 && c.a < 0.75;
  #ifdef USE_HALF
  // 遮蔽：遠處淡出；發光的像素（特效、燈）不變髒；物件減半，敵人輪廓不變暗。
  float fade = 1.0 - smoothstep( uAo.y, uAo.z, z );
  float lum = dot( c.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  // 特效畫過的像素 alpha > 1（VfxSystem 的混合方式）：煙後面的地面有遮蔽，煙沒有。
  float over = clamp( c.a - 1.0, 0.0, 1.0 );
  float ao = 1.0 - uAo.x * ( 1.0 - h.r ) * fade * ( 1.0 - smoothstep( uAo.w * 0.7, uAo.w, lum ) ) * ( object ? 0.5 : 1.0 ) * ( 1.0 - over );
  c.rgb *= ao;
  #endif
  #ifdef USE_REFLECTION
  if ( c.a < 0.46 ) c.rgb = mix( c.rgb, refl.rgb, refl.a );
  #endif
  #ifdef USE_HALF
  vec3 dir = normalize( mat3( uCamWorld ) * vec3( ( uv * 2.0 - 1.0 ) * uProj, - 1.0 ) );
  float g = uLightDir.w;
  float cs = dot( dir, uLightDir.xyz );
  float phase = 0.35 + 0.65 * ( 1.0 - g ) * ( 1.0 - g ) / pow( 1.0 + g * g - 2.0 * g * cs, 1.5 );
  float amount = h.g * phase;
  amount = uLight.w * ( 1.0 - exp( - amount / max( uLight.w, 1e-3 ) ) ) * ( object ? uFogCap : 1.0 );
  c.rgb += uLight.rgb * amount;
  #endif
  if ( uSlow.x > 0.0 ) {
    #ifdef USE_HALF
    // 波前以內退成灰階；物件（敵人、互動物）、特效畫過的像素與飽和的發光維持原色。
    vec3 at = cameraPosition + mat3( uCamWorld ) * vec3( ( uv * 2.0 - 1.0 ) * uProj, - 1.0 ) * z - uSlowPos;
    float away = length( at );
    float inside = 1.0 - smoothstep( uSlow.y * 0.94, uSlow.y, away );
    float keep = max( object ? 1.0 : 0.0, max( clamp( over * 1.6, 0.0, 1.0 ), slowKeep( c.rgb, uSlow.w ) ) );
    c.rgb = slowTone( c.rgb, uSlow.x * inside, keep );
    // 波前掃過牆面的一條亮線（60 m 以外不畫）。
    float edge = exp( - pow( ( away - uSlow.y ) / ( 0.12 + 0.012 * away ), 2.0 ) ) * ( 1.0 - smoothstep( 34.0, 60.0, uSlow.y ) );
    c.rgb += SLOW_WARM * edge * uSlow.z * uSlow.w * 0.9;
    #endif
  }
  if ( uView > 0 ) {
    #ifdef USE_HALF
    if ( uView == 1 ) c.rgb = vec3( 0.3 * z / ( z + 30.0 ) );
    if ( uView == 2 ) c.rgb = vec3( h.r * h.r * 0.3 );
    if ( uView == 3 ) c.rgb = uLight.rgb * amount * 3.0;
    #endif
    #ifdef USE_REFLECTION
    if ( uView == 4 ) c.rgb = refl.rgb * refl.a;
    #endif
    #ifdef USE_DISTORTION
    if ( uView == 5 ) c.rgb = texture2D( tDistortion, vUv ).rgb;
    #endif
  }
  gl_FragColor = vec4( c.rgb, 1.0 );
}
`;

// 特效圖層共用的 GLSL（M7-06）：句柄表、時間、顏色、受光、軟粒子、準星保護。
//
// 每個實例都有同樣的五個 vec4（VfxPool）：
//   aRef  句柄編號（slot + 世代 × 128）、出生（句柄時間，s）、存在時間（s，< 0 = 直到特效結束，絕對值 = 循環秒數）、亂數 0–1
//   aA    圖層自己的參數
//   aB    圖層自己的參數；w = 發光（Bloom 閾值的倍數，0 = 不發光）
//   aC    角色色編號、物質編號（−1 = 沒有）、旗標、不透明度
//   aD    圖層自己的參數
// 句柄（位置、旋轉、半徑、時間、邊框狀態、拖曳的方向）在一張 6 × 128 的浮點貼圖，所以移動一個特效只要改一列，不必改實例。
// 輸出一律預乘 alpha：rgb = 受光 × 覆蓋率 + 發光、a = 覆蓋率；發光可以在幾乎沒有覆蓋率的地方疊加。
import { FX_LOOK_UNIFORMS } from '@/fx/instanced';
import { VFX_HANDLES } from '@/fx/vfx/VfxConfig';

export const HANDLE_TEXELS = 6;

export const FLAG = { frame: 1, guard: 2, secondary: 4, loop: 8, a: 16, b: 32, c: 64 } as const;

/** 結束階段開始後，hold 的圖層幾秒淡完。 */
export const HOLD_FADE = 0.35;

export const GLSL_VERTEX = /* glsl */ `
attribute vec4 aRef;
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
attribute vec4 aD;
uniform highp sampler2D tHandle;
uniform vec4 uGuard;    // 角度（度）、開始時間、上限、0
uniform vec2 uProjInv;  // 1 / projection[0][0]、1 / projection[1][1]
uniform vec4 uStyle;    // 單一粒子上限、近處淡出起點、終點、投影高度
uniform float uDepthOn;
varying float vGuard;
struct Handle { vec3 pos; float radius; vec4 q; float alpha; float age; float since; float fill; float frame; float frameScale; float bright; float sun; float progress; float thin; };
vec3 qRot( vec4 q, vec3 v ) { return v + 2.0 * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
bool flag( float f ) { return mod( floor( aC.z / f ), 2.0 ) > 0.5; }
float ease( float x ) { x = clamp( x, 0.0, 1.0 ); return 1.0 - ( 1.0 - x ) * ( 1.0 - x ) * ( 1.0 - x ); }
float hash( float n ) { return fract( sin( n * 91.3458 + aRef.w * 47.853 ) * 47453.5453 ); }
/** 讀句柄；false = 這個實例已經結束。age = 實例的年齡、t = 進度 0–1（hold 為 0）、fade = 淡入淡出。 */
bool begin( out Handle h, out float age, out float t, out float fade ) {
  float slot = mod( aRef.x, ${VFX_HANDLES}.0 );
  int y = int( slot + 0.5 );
  vec4 c = texelFetch( tHandle, ivec2( 2, y ), 0 );
  if ( abs( c.x - floor( aRef.x / ${VFX_HANDLES}.0 ) ) > 0.5 ) return false;
  age = c.z - aRef.y;
  if ( age < 0.0 ) return false;
  vec4 a = texelFetch( tHandle, ivec2( 0, y ), 0 );
  vec4 d = texelFetch( tHandle, ivec2( 3, y ), 0 );
  vec4 e = texelFetch( tHandle, ivec2( 4, y ), 0 );
  h = Handle( a.xyz, a.w, texelFetch( tHandle, ivec2( 1, y ), 0 ), c.y, c.z, c.z - c.w, d.x, d.y, d.z, d.w, e.x, e.z, e.w );
  if ( aRef.z < 0.0 ) {
    if ( h.since > ${HOLD_FADE} ) return false;
    t = 0.0;
    fade = 1.0 - smoothstep( 0.0, ${HOLD_FADE}, h.since );
  } else {
    if ( age >= aRef.z ) return false;
    t = age / aRef.z;
    fade = 1.0;
  }
  if ( flag( ${FLAG.secondary}.0 ) && fract( aRef.w * 7.31 ) > h.thin ) return false;
  fade *= h.alpha;
  vGuard = flag( ${FLAG.guard}.0 ) ? smoothstep( uGuard.y, uGuard.y + 0.12, age ) : 0.0;
  return true;
}
#define CULL { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
`;

/** 顏色與受光：頂點與片段共用。 */
export const GLSL_COLOR = /* glsl */ `
uniform vec3 uPal[ 21 ];  // 0–11 角色色（亮度 = 1）、12–20 物質的反照率
uniform vec4 uBloom;      // Bloom 閾值、受光的亮度上限、深色外緣、減少閃光時的發光上限（0 = 不限）
uniform vec3 uRimColor;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyCol;
uniform vec3 uGroundCol;
/** 發光：glow = Bloom 閾值的倍數。 */
vec3 glowOf( int role, float glow ) {
  float g = uBloom.w > 0.0 ? min( glow, uBloom.w ) : glow;
  return uPal[ role ] * g * uBloom.x;
}
/** 越熱越往白色偏，但沿著色相走（橘 → 黃 → 暖白），不是直接加白（會變粉紅）。heat 0–1。 */
vec3 heatColor( int role, float heat ) {
  vec3 c = uPal[ role ];
  c /= max( c.r, max( c.g, c.b ) );
  return pow( max( c, vec3( 1e-3 ) ), vec3( mix( 0.85, 0.22, heat ) ) );
}
/** 不發光的純色（最亮的頻道 = 0.75）：飽和的顏色（威脅紅）太亮會被色調映射洗成粉紅，大面積的填色用這個。 */
vec3 flatColor( int role ) {
  vec3 c = uPal[ role ];
  return c * ( 0.75 / max( c.r, max( c.g, c.b ) ) );
}
float glowLevel( float glow ) { return ( uBloom.w > 0.0 ? min( glow, uBloom.w ) : glow ) * uBloom.x; }
/** 受光表面的亮度不超過上限（不能泛光）。 */
vec3 litClamp( vec3 c ) {
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  return l > uBloom.y ? c * ( uBloom.y / l ) : c;
}
`;

export const GLSL_FRAGMENT = /* glsl */ `
uniform highp sampler2D tLinear;
uniform float uDepthOn;
uniform vec4 uRes;       // 繪製尺寸 px、1 / 尺寸
uniform vec2 uProjInv;
uniform vec4 uGuard;
uniform float uSoft;
varying float vGuard;
float hash2( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
/** 世界的線性深度（m）：半解析度的四個樣本；同一個平面用 1/z 內插（沒有鋸齒），遇到邊緣取最近的樣本。n = 表面的朝向（視空間）。 */
float sceneDepth( out vec3 n ) {
  vec2 p = ( gl_FragCoord.xy - 0.5 ) * 0.5;
  ivec2 i = ivec2( floor( p ) );
  vec2 f = fract( p );
  ivec2 m = textureSize( tLinear, 0 ) - 1;
  ivec2 i1 = min( i + 1, m );
  i = min( i, m );
  float a = texelFetch( tLinear, i, 0 ).r;
  float b = texelFetch( tLinear, ivec2( i1.x, i.y ), 0 ).r;
  float c = texelFetch( tLinear, ivec2( i.x, i1.y ), 0 ).r;
  float d = texelFetch( tLinear, i1, 0 ).r;
  vec2 k = uProjInv * 2.0 * uRes.zw;
  vec2 o = ( vec2( i * 2 ) + 0.5 - uRes.xy * 0.5 ) * k;
  vec2 o1 = o + 2.0 * k;
  vec3 A = vec3( o, -1.0 ) * a;
  n = normalize( cross( vec3( o1.x, o.y, -1.0 ) * b - A, vec3( o.x, o1.y, -1.0 ) * c - A ) );
  float lo = min( min( a, b ), min( c, d ) );
  float hi = max( max( a, b ), max( c, d ) );
  if ( hi < lo * 1.12 ) return 1.0 / mix( mix( 1.0 / a, 1.0 / b, f.x ), mix( 1.0 / c, 1.0 / d, f.x ), f.y );
  return f.x < 0.5 ? ( f.y < 0.5 ? a : c ) : ( f.y < 0.5 ? b : d );
}
// 到最近六角格邊界的距離（0 = 邊界）與格子編號。
vec3 hexCell( vec2 p ) {
  const vec2 s = vec2( 1.0, 1.7320508 );
  vec4 c = floor( vec4( p, p - vec2( 0.5, 1.0 ) ) / s.xyxy ) + 0.5;
  vec4 d = vec4( p - c.xy * s, p - ( c.zw + 0.5 ) * s );
  vec4 r = dot( d.xy, d.xy ) < dot( d.zw, d.zw ) ? vec4( d.xy, c.xy ) : vec4( d.zw, c.zw + 0.5 );
  vec2 q = abs( r.xy );
  return vec3( 0.5 - max( dot( q, s * 0.5 ), q.x ), r.zw );
}
float viewDepth() { return 1.0 / gl_FragCoord.w; }
/** 軟粒子：離場景表面多近就多淡；沒有深度貼圖時用離地高度。 */
float softFade( float above, float softness ) {
  float gap = above;
  if ( uDepthOn > 0.5 ) {
    vec3 n = vec3( 0.0 );
    gap = sceneDepth( n ) - viewDepth();
  }
  return clamp( gap / softness, 0.0, 1.0 );
}
/** 準星保護：中央 6° 內、超過 0.25 s 的 P2 壓到 35%。 */
float guard() {
  if ( vGuard <= 0.0 ) return 1.0;
  vec2 a = ( gl_FragCoord.xy * uRes.zw * 2.0 - 1.0 ) * uProjInv;
  float deg = degrees( atan( length( a ) ) );
  return mix( 1.0, uGuard.z, vGuard * ( 1.0 - smoothstep( uGuard.x, uGuard.x * 1.35, deg ) ) );
}
/** 發光的線條加深色外緣（亮背景也看得到）：core、rim = 覆蓋率。 */
vec4 inkGlow( vec3 hot, float core, float rim ) {
  float r = max( 0.0, rim * uBloom.z - core );
  return vec4( hot * core + uRimColor * r, core + r );
}
`;

/** 所有圖層共用的 uniform（每畫面由 VfxSystem 更新一次）。 */
export interface VfxUniforms {
  [name: string]: { value: unknown };
}

export const SHARED_LOOK = { uRimColor: FX_LOOK_UNIFORMS.uRimColor, uFlicker: FX_LOOK_UNIFORMS.uFlicker };

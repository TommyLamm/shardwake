// 表面著色器擴充（M4-01）：在 MeshStandardMaterial 上以 onBeforeCompile 加入打包貼圖、細節層、大尺度變化、磨損與髒污、
// 濕潤度與發光遮罩動畫。
// - 變體固定：所有套用的材質共用同一段著色器碼（customProgramCacheKey = `sw-surface:v5`），參數全部是 uniform，不用 define。
//   細節層開關（低畫質關閉）是共用 uniform swDetailOn 控制的分支（uniform 分支，關閉時不取樣），切換畫質不增加著色器程式。
// - 貼圖：material.map = 打包 A（albedo RGB + 粗糙度 alpha）、material.normalMap = 打包 B（法線 XY + 金屬度 + 發光遮罩），
//   roughnessMap／metalnessMap／emissiveMap 不設（由這裡讀對應通道），每個材質 2 次取樣 + 細節層 1 次。
// - 幾何邊緣與高度：關卡與槍模的幾何帶 swBox（基本體自己座標系內的位置，m）與 swHalf（半尺寸）兩個頂點屬性，
//   片段著色器算出「到最近邊緣的距離」（磨損、邊緣污漬）與「離基本體底部的高度」（牆腳髒污）；沒有屬性的幾何（敵人）不套用。
// - 隨風擺動（M7-05）：swHalf 全 0（沒有邊緣資訊）的頂點，swBox.z 改當擺幅（m）——破旗與垂藤由 RuinDecor 寫入，其他幾何是 0，不受影響。
//   只在頂點著色器位移，減少動態時共用 uniform swWind.x = 0；陰影不跟著動（擺幅 ≤ 0.3 m 看不出來）。
// - 發光遮罩在 B 的 alpha 以線性儲存（生成時已從 sRGB 解碼），過濾在線性空間，與舊版 sRGB 發光貼圖的遠處亮度一致。
// - UV：關卡用網格的世界 UV（每 5 m 一張）；物件（槍模、敵人、掉落物）用物件座標的盒狀投影（swUv.x = 1，swUv.y = 1 / tile m）。
// - 太陽光（M7-03）：關卡表面在近距陰影的邊緣換成整張地圖的遠距陰影（world/FarShadow.ts），再乘上緩慢移動的雲影；敵人、槍模不取樣。
// - 冰與積霜（M7-10，uniform 分支）：冰是不透明的，沿折射方向往裡 0.45 m 取樣程序霧斑與裂紋，走動時內部會動（極致再加 1.3 m 深的一層，低畫質只有底色）；
//   積霜把朝上的面與高處牆腳的顏色拉向霜白，牆腳（敵人背後）因此最亮。發光的冰用內部的霧斑當發光遮罩。
//   極致另有浮雕視差（swReliefMap，只有寫了 relief 的材質）與背光穿透（transmission：冰、葉片、布料）。關閉時走 uniform 分支，不增加程式。
// - 輸出的 alpha（M7-03，不透明的材質）：1 = 一般、0.5 = 物件（敵人；光束與霧的上限）、0–0.45 = 濕潤的地面（越小越濕，給反射用）。
// - 亮度定標（M2-00）：磨損只把顏色拉向 wearColor（比白色面板暗的拋光鋼），髒污與濕潤只會變暗；發光動畫只會讓發光 ≤ 原值。
import * as THREE from 'three';
import '@/world/Atmosphere';

/** 細節層開（full）或關（lite，低畫質）；只改共用 uniform，不重新編譯。 */
export type SurfaceVariant = 'full' | 'lite';

/** 表面參數（材質表與物件表面的資料；全部是 uniform，可在調參面板即時調整）。 */
export interface SurfaceFinish {
  /** 細節層強度（0–2；法線與粗糙度變化）。 */
  detail: number;
  /** 細節層一張代表幾公尺（物件用較小的值）。 */
  detailMeters: number;
  /** 大尺度明暗變化（±，世界座標雜訊，打破 5 m 重複感）。 */
  variation: number;
  /** 大尺度變化的尺寸（m）。 */
  variationMeters: number;
  /** 大尺度粗糙度變化（±，比例）。 */
  roughVariation: number;
  /** 邊緣磨損（0–1；拉向 wearColor、粗糙度降低、金屬度提高）。 */
  wear: number;
  /** 邊緣磨損寬度（m）。 */
  wearWidth: number;
  /** 磨損露出的顏色（拋光金屬，sRGB）。 */
  wearColor: number;
  /** 細刮痕（細節層的刮痕遮罩，0–1）。 */
  scratches: number;
  /** 牆腳髒污（0–1）與高度（m）。 */
  grime: number;
  grimeHeight: number;
  /** 邊緣污漬（0–1）。 */
  edgeGrime: number;
  /** 髒污顏色（sRGB，乘在底色上）。 */
  grimeColor: number;
  /** 濕潤度（0–1：顏色變深、粗糙度降低；水景、冷凝表面）。 */
  wetness: number;
  /** 濕潤時的暗化比例與粗糙度。 */
  wetDarken: number;
  wetRoughness: number;
  /** 發光流動：比例（0–1）、速度（tile/s）、頻率（每 tile 幾道）。 */
  glowFlow: number;
  glowFlowSpeed: number;
  glowFlowFreq: number;
  /** 發光脈衝：幅度（0–1）與頻率（Hz）。 */
  glowPulse: number;
  glowPulseRate: number;
  /** 浮雕視差的深度（m；0 = 沒有；M7-03，極致才有作用）。 */
  relief: number;
  /** 背光穿透（0–1：太陽從背面照過來時透出多少；冰、葉片、布料；M7-03，極致才有作用）。 */
  transmission: number;
  /** 冰（0–1）：內部的霧斑與裂紋有多明顯（M7-10）。 */
  ice: number;
  /** 積霜（0–1）：朝上的面與牆腳 2 m 變成霜白（M7-10）。 */
  frost: number;
  /** 積霜的顏色（sRGB）：冷卻核心是霜、熔爐工區是灰燼（M7-11）。 */
  frostColor: number;
  /** 熔融的黑色結殼（0–1，M7-11；和 ice 二選一）：1 = 碰得到的熔融（裂縫是白黃芯、橘紅外緣），0.5 以下 = 遠處與牆上碰不到的（只有暗紅，沒有白黃芯與亮邊）。 */
  crust: number;
}

export const SURFACE_FINISH_DEFAULTS: Readonly<SurfaceFinish> = {
  detail: 1,
  detailMeters: 1,
  variation: 0.04,
  variationMeters: 9,
  roughVariation: 0.12,
  wear: 0.35,
  wearWidth: 0.05,
  wearColor: 0xb4bcc6,
  scratches: 0.25,
  grime: 0.16,
  grimeHeight: 0.5,
  edgeGrime: 0.08,
  grimeColor: 0x7a7066,
  wetness: 0,
  wetDarken: 0.35,
  wetRoughness: 0.12,
  glowFlow: 0,
  glowFlowSpeed: 0.5,
  glowFlowFreq: 2,
  glowPulse: 0,
  glowPulseRate: 0.6,
  relief: 0,
  transmission: 0,
  ice: 0,
  frost: 0,
  frostColor: 0xaab5bc,
  crust: 0,
};

/** 物件表面的投影：mesh = 網格 UV（關卡世界 UV）；object = 物件座標盒狀投影。 */
export type SurfaceProjection = 'mesh' | 'object';

export interface SurfaceUniforms {
  swDetail: THREE.IUniform<THREE.Vector4>;
  swVar: THREE.IUniform<THREE.Vector4>;
  swWear: THREE.IUniform<THREE.Vector4>;
  swWearColor: THREE.IUniform<THREE.Color>;
  swGrime: THREE.IUniform<THREE.Vector4>;
  swGrimeColor: THREE.IUniform<THREE.Color>;
  swWet: THREE.IUniform<THREE.Vector4>;
  swGlow: THREE.IUniform<THREE.Vector4>;
  swUv: THREE.IUniform<THREE.Vector4>;
  /** 浮雕深度（m）、背光穿透、冰（> 0）或熔融結殼（< 0）、積霜。 */
  swExtra: THREE.IUniform<THREE.Vector4>;
  swFrostColor: THREE.IUniform<THREE.Color>;
  /** 浮雕高度圖（沒有時為 null）。 */
  swReliefMap: THREE.IUniform<THREE.Texture | null>;
}

/** 所有表面材質共用的 uniform（時間、細節層貼圖）。 */
export const SURFACE_SHARED = {
  swTime: { value: 0 } as THREE.IUniform<number>,
  /** 風（M7-05）：(擺幅倍率，0 = 不動；水平方向 x、z)。 */
  swWind: { value: new THREE.Vector3(1, 0.8, 0.6) } as THREE.IUniform<THREE.Vector3>,
  swDetailMap: { value: null } as THREE.IUniform<THREE.Texture | null>,
  /** 1 = 取樣細節層；0 = 省略（低畫質）。 */
  swDetailOn: { value: 1 } as THREE.IUniform<number>,
  /** 環境光遮蔽（M6-03，world/OcclusionVolume.ts）：開闊度體積、原點、1 / 尺寸、(強度, 沿法線取樣距離 m, 最暗值, 0)。 */
  swAoMap: { value: null } as THREE.IUniform<THREE.Data3DTexture | null>,
  swAoMin: { value: new THREE.Vector3() } as THREE.IUniform<THREE.Vector3>,
  swAoInv: { value: new THREE.Vector3(1, 1, 1) } as THREE.IUniform<THREE.Vector3>,
  swAo: { value: new THREE.Vector4(0, 0.7, 0.22, 0) } as THREE.IUniform<THREE.Vector4>,
  /** 熱光（M7-11，world/HeatVolume.ts）：照度（0 = 關，體積沒有熱光時也是 0）與顏色。 */
  swHeat: { value: 0 } as THREE.IUniform<number>,
  swHeatColor: { value: new THREE.Color(0xff9a62) } as THREE.IUniform<THREE.Color>,
  /** 遠距陰影（M7-03，world/FarShadow.ts）：深度貼圖、世界座標 → 貼圖座標、(開關, 近距陰影邊長 ÷ 混合距離, 雲影強度, 除錯)、(1 / 貼圖邊長, 沿法線偏移 m)。 */
  swFarMap: { value: null } as THREE.IUniform<THREE.DepthTexture | null>,
  swFarMat: { value: new THREE.Matrix4() } as THREE.IUniform<THREE.Matrix4>,
  swSunFx: { value: new THREE.Vector4() } as THREE.IUniform<THREE.Vector4>,
  swFarTexel: { value: new THREE.Vector2(1 / 1024, 0.1) } as THREE.IUniform<THREE.Vector2>,
  /** 雲影：雲圖、(1 / 邊長, 移動 x, 移動 z, 太陽斜率)。 */
  swCloudMap: { value: null } as THREE.IUniform<THREE.Texture | null>,
  swCloud: { value: new THREE.Vector4(1 / 190, 0, 0, 0) } as THREE.IUniform<THREE.Vector4>,
  /** 太陽的水平方向（單位向量 × cot 仰角；雲影沿光線投影用）。 */
  swCloudDir: { value: new THREE.Vector2() } as THREE.IUniform<THREE.Vector2>,
  /** 日蝕的星盤影子（M7-08）：位移（格）、環的半徑（m）、強度（0 = 沒有）。 */
  swRing: { value: new THREE.Vector4(0, 0, 26, 0) } as THREE.IUniform<THREE.Vector4>,
  /** 場景表面鏡面反光的上限（線性亮度；RenderFx 依 Bloom 閾值設定）。M7-08 起太陽在主角側後方，玩家常逆光看金屬邊。 */
  swSpecMax: { value: 0.2 } as THREE.IUniform<number>,
  /** 極致的表面效果：(浮雕倍率, 1 / 淡出距離, 背光穿透倍率, 0)；全 0 = 關。 */
  swSurfFx: { value: new THREE.Vector4() } as THREE.IUniform<THREE.Vector4>,
};

/** 沒有遮蔽資料時的 1 × 1 × 1 全開體積（取樣結果 = 1）。 */
function openVolume(): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(new Uint8Array([255]), 1, 1, 1);
  t.format = THREE.RedFormat;
  t.needsUpdate = true;
  return t;
}
SURFACE_SHARED.swAoMap.value = openVolume();

export function createSurfaceUniforms(): SurfaceUniforms {
  return {
    swDetail: { value: new THREE.Vector4() },
    swVar: { value: new THREE.Vector4() },
    swWear: { value: new THREE.Vector4() },
    swWearColor: { value: new THREE.Color() },
    swGrime: { value: new THREE.Vector4() },
    swGrimeColor: { value: new THREE.Color() },
    swWet: { value: new THREE.Vector4() },
    swGlow: { value: new THREE.Vector4() },
    swUv: { value: new THREE.Vector4() },
    swExtra: { value: new THREE.Vector4() },
    swFrostColor: { value: new THREE.Color() },
    swReliefMap: { value: null },
  };
}

export interface SurfaceUniformOptions {
  projection: SurfaceProjection;
  /** 圖樣一張代表的公尺（關卡 = 圖樣的 tile；物件 = 物件圖樣的 tile）。 */
  uvMeters: number;
  /** 關卡網格 UV 每單位代表的公尺（tileMeters；和 uvMeters 不同時在頂點著色器縮放）。 */
  meshMeters?: number;
  /** 是否用貼圖的發光遮罩（關卡材質 = 是；物件 = 否，emissive 整面作用，例如 Boss 受擊閃光）。 */
  glowMask: boolean;
  /** 全域發光強度倍率之外，表面參數的總強度倍率（色調檔或畫質可降低）。 */
  strength?: number;
}

/** 依表面參數寫入 uniform（數值夾在合法範圍）。 */
export function writeSurfaceUniforms(u: SurfaceUniforms, f: Readonly<SurfaceFinish>, o: SurfaceUniformOptions): void {
  const s = o.strength ?? 1;
  const c = (x: number, lo: number, hi: number): number => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo);
  u.swDetail.value.set(o.uvMeters / Math.max(0.01, f.detailMeters), c(f.detail, 0, 2) * 0.35 * s, c(f.detail, 0, 2) * 0.5 * s, 0);
  u.swVar.value.set(1 / Math.max(0.1, f.variationMeters), c(f.variation, 0, 0.5) * s, c(f.roughVariation, 0, 1) * s, 0);
  u.swWear.value.set(Math.max(1e-4, f.wearWidth), c(f.wear, 0, 1) * s, c(f.scratches, 0, 1) * s, 0);
  u.swWearColor.value.setHex(f.wearColor);
  u.swGrime.value.set(Math.max(1e-3, f.grimeHeight), c(f.grime, 0, 1) * s, c(f.edgeGrime, 0, 1) * s, 0);
  u.swGrimeColor.value.setHex(f.grimeColor);
  u.swWet.value.set(c(f.wetness, 0, 1), c(f.wetDarken, 0, 0.9), c(f.wetRoughness, 0.02, 1), 0);
  u.swGlow.value.set(f.glowFlowSpeed, Math.max(0, f.glowFlowFreq), c(f.glowFlow, 0, 1), c(f.glowPulse, 0, 1));
  u.swExtra.value.set(c(f.relief, 0, 0.2) * s, c(f.transmission, 0, 1), f.crust > 0 ? -c(f.crust, 0, 1) : c(f.ice, 0, 1), c(f.frost, 0, 1) * s);
  u.swFrostColor.value.setHex(f.frostColor);
  const object = o.projection === 'object';
  // object：1 / tile；mesh：網格 UV → 圖樣 UV 的倍率。
  const scale = object ? 1 / Math.max(1e-4, o.uvMeters) : (o.meshMeters ?? o.uvMeters) / Math.max(1e-4, o.uvMeters);
  u.swUv.value.set(object ? 1 : 0, scale, Math.max(0, f.glowPulseRate), o.glowMask ? 1 : 0);
}

/** 合併表面參數（預設 ⊕ 覆寫）。 */
export function resolveFinish(...layers: (Partial<SurfaceFinish> | undefined)[]): SurfaceFinish {
  const out: SurfaceFinish = { ...SURFACE_FINISH_DEFAULTS };
  for (const l of layers) {
    if (!l) continue;
    for (const k of Object.keys(l) as (keyof SurfaceFinish)[]) {
      const v = l[k];
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
  }
  return out;
}

// ── GLSL ───────────────────────────────────────────────

const VERTEX_PARS = /* glsl */ `
attribute vec3 swBox;
attribute vec3 swHalf;
uniform vec4 swUv;
uniform float swTime;
uniform vec3 swWind;
varying vec3 vSwBox;
varying vec3 vSwHalf;
varying vec3 vSwPos;
`;

const VERTEX_SWAY = /* glsl */ `
if ( swHalf.x + swHalf.y + swHalf.z < 1e-4 && swBox.z * swWind.x > 0.0 ) {
  vec3 swAt = position;
  #ifdef USE_INSTANCING
  swAt += instanceMatrix[ 3 ].xyz;
  #endif
  float swPh = dot( swAt.xz, vec2( 0.41, 0.33 ) );
  float swGust = 0.6 + 0.4 * sin( swTime * 0.37 + swPh * 0.3 );
  float swSlow = sin( swTime * 1.1 + swPh + swAt.y * 0.35 );
  float swFast = sin( swTime * 2.9 + swPh * 2.0 + swAt.y * 1.7 );
  transformed.xz += swBox.z * swWind.x * swGust * ( swWind.yz * swSlow * 0.75 + vec2( - swWind.z, swWind.y ) * swFast * 0.25 );
}
`;

const VERTEX_UV = /* glsl */ `
vSwBox = swBox;
vSwHalf = swHalf;
#ifdef USE_MAP
if ( swUv.x > 0.5 ) {
  vec3 swAn = abs( objectNormal );
  vec2 swP = ( swAn.y >= swAn.x && swAn.y >= swAn.z ) ? position.xz : ( ( swAn.x >= swAn.z ) ? position.zy : position.xy );
  swP *= swUv.y;
  vMapUv = swP;
  #ifdef USE_NORMALMAP
  vNormalMapUv = swP;
  #endif
} else {
  vMapUv *= swUv.y;
  #ifdef USE_NORMALMAP
  vNormalMapUv *= swUv.y;
  #endif
}
#endif
`;

const VERTEX_POS = /* glsl */ `
vec4 swWorld = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  swWorld = instanceMatrix * swWorld;
#endif
vSwPos = swUv.x > 0.5 ? position : ( modelMatrix * swWorld ).xyz;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform vec4 swDetail;
uniform vec4 swVar;
uniform vec4 swWear;
uniform vec3 swWearColor;
uniform vec4 swGrime;
uniform vec3 swGrimeColor;
uniform vec4 swWet;
uniform vec4 swGlow;
uniform vec4 swUv;
uniform vec4 swExtra;
uniform vec3 swFrostColor;
uniform float swHeat;
uniform vec3 swHeatColor;
uniform sampler2D swReliefMap;
uniform vec4 swSurfFx;
uniform highp sampler2DShadow swFarMap;
uniform mat4 swFarMat;
uniform vec4 swSunFx;
uniform vec2 swFarTexel;
uniform sampler2D swCloudMap;
uniform vec4 swCloud;
uniform vec2 swCloudDir;
uniform vec4 swRing;
uniform float swSpecMax;
uniform float swTime;
uniform float swDetailOn;
uniform sampler2D swDetailMap;
uniform highp sampler3D swAoMap;
uniform vec3 swAoMin;
uniform vec3 swAoInv;
uniform vec4 swAo;
varying vec3 vSwBox;
varying vec3 vSwHalf;
varying vec3 vSwPos;
float swHash( vec3 p ) {
  p = fract( p * 0.3183099 + vec3( 0.71, 0.113, 0.419 ) );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float swNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( swHash( i ), swHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ), mix( swHash( i + vec3( 0.0, 1.0, 0.0 ) ), swHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),
    mix( mix( swHash( i + vec3( 0.0, 0.0, 1.0 ) ), swHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ), mix( swHash( i + vec3( 0.0, 1.0, 1.0 ) ), swHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ),
    f.z );
}
// 霧量上限（M7-03）：物件（敵人）不會整個沉進霧裡。
#define SW_SURFACE
#define SW_FOG_CAP ( swUv.x > 0.5 ? swAtmo[ 2 ].w : 1.0 )
// 遠距陰影：整張地圖的靜態幾何，四次硬體比較取樣；貼圖範圍外 = 受光。
float swFarShadow( vec3 p ) {
  vec3 c = ( swFarMat * vec4( p, 1.0 ) ).xyz;
  if ( c.x <= 0.0 || c.x >= 1.0 || c.y <= 0.0 || c.y >= 1.0 || c.z >= 1.0 ) return 1.0;
  vec2 o = swFarTexel.x * vec2( 0.75, 0.3 );
  return 0.25 * ( texture( swFarMap, vec3( c.xy + o, c.z ) ) + texture( swFarMap, vec3( c.xy - o, c.z ) )
    + texture( swFarMap, vec3( c.xy + vec2( - o.y, o.x ), c.z ) ) + texture( swFarMap, vec3( c.xy + vec2( o.y, - o.x ), c.z ) ) );
}
// 日蝕時持環者的星盤影子：兩圈環加三根輻條，每 170 公尺一個，慢慢掃過去。q = 投影到高度 0 的位置（公尺）。
float swRingShade( vec2 q ) {
  vec2 c = ( fract( q / 170.0 - swRing.xy ) - 0.5 ) * 170.0;
  float r = length( c );
  float w = swRing.z * 0.055;
  float s = max( smoothstep( w + 0.9, w - 0.5, abs( r - swRing.z ) ), smoothstep( w * 0.7 + 0.9, w * 0.7 - 0.5, abs( r - swRing.z * 0.62 ) ) );
  float a = min( min( abs( c.x ), abs( c.x * 0.5 + c.y * 0.866 ) ), abs( c.x * 0.5 - c.y * 0.866 ) );
  s = max( s, smoothstep( 1.5, 0.2, a ) * smoothstep( swRing.z + 0.6, swRing.z - 0.6, r ) );
  return swRing.w * s;
}
// 雲影：沿太陽光投影到高度 0 的位置取樣（牆面上的雲影才會跟地面接起來）。
float swCloudLight( vec3 p ) {
  vec2 q = ( p.xz - swCloudDir * p.y ) * swCloud.x;
  float n = texture2D( swCloudMap, q + swCloud.yz ).r * 0.65 + texture2D( swCloudMap, q * 2.7 - swCloud.zy ).r * 0.35;
  float light = 1.0 - swSunFx.z * smoothstep( 0.42, 0.62, n );
  if ( swRing.w > 0.0 ) light *= 1.0 - swRingShade( p.xz - swCloudDir * p.y );
  return light;
}
vec3 swBackLight = vec3( 0.0 );
// 熔融的結殼（M7-11）：會慢慢漂的黑色板塊，回傳 (到裂縫的距離, 板塊的亂數)。
vec2 swPlates( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  float a = 8.0;
  float b = 8.0;
  float id = 0.0;
  for ( int y = - 1; y <= 1; y ++ ) for ( int x = - 1; x <= 1; x ++ ) {
    vec2 g = vec2( float( x ), float( y ) );
    float h = swHash( vec3( i + g, 3.7 ) );
    vec2 o = 0.5 + 0.36 * sin( swTime * 0.16 + 6.2831853 * vec2( h, fract( h * 57.31 ) ) ) + g - f;
    float d = dot( o, o );
    if ( d < a ) { b = a; a = d; id = h; } else b = min( b, d );
  }
  return vec2( sqrt( b ) - sqrt( a ), id );
}
`;

const FRAGMENT_MAP = /* glsl */ `
vec4 swA = texture2D( map, vMapUv );
vec4 swB = texture2D( normalMap, vNormalMapUv );
vec4 swD = vec4( 0.5, 0.5, 0.5, 0.0 );
// 浮雕視差（M7-03，極致）：沿視線在高度圖裡步進 8–16 次，近處 12 m 內才做。
if ( swSurfFx.x > 0.0 && swExtra.x > 0.0 && swUv.x < 0.5 ) {
  vec3 swVv = cameraPosition - vSwPos;
  float swVd = length( swVv );
  float swRf = 1.0 - smoothstep( 0.6, 1.0, swVd * swSurfFx.y );
  vec2 swDu = dFdx( vMapUv );
  vec2 swDv = dFdy( vMapUv );
  vec3 swQ0 = dFdx( vSwPos );
  vec3 swQ1 = dFdy( vSwPos );
  vec3 swFn = normalize( cross( swQ0, swQ1 ) );
  if ( swRf > 0.0 ) {
    swVv /= swVd;
    // 表面切線方向走 1 m 時，貼圖座標改變多少（由螢幕微分解出，不需要切線屬性）。
    vec3 swP0 = cross( swFn, swQ0 );
    vec3 swP1 = cross( swQ1, swFn );
    float swDet = dot( swQ0, swP1 );
    vec3 swGu = ( swP1 * swDu.x + swP0 * swDv.x ) / swDet;
    vec3 swGv = ( swP1 * swDu.y + swP0 * swDv.y ) / swDet;
    float swNv = max( abs( dot( swVv, swFn ) ), 0.2 );
    vec2 swShift = - vec2( dot( swGu, swVv ), dot( swGv, swVv ) ) * swExtra.x * swSurfFx.x * swRf / swNv;
    float swSteps = floor( mix( 16.0, 8.0, swNv ) );
    float swLayer = 1.0 / swSteps;
    float swCur = 0.0;
    float swPrevD = 0.0;
    float swPrevH = 0.0;
    vec2 swUvM = vMapUv;
    for ( int i = 0; i < 16; i ++ ) {
      float swH = 1.0 - textureGrad( swReliefMap, swUvM, swDu, swDv ).r;
      if ( swCur >= swH || swCur >= 1.0 ) {
        float swK = ( swCur - swH ) / max( 1e-4, ( swCur - swH ) + ( swPrevH - swPrevD ) );
        swUvM -= swShift * swLayer * clamp( swK, 0.0, 1.0 );
        break;
      }
      swPrevD = swCur;
      swPrevH = swH;
      swCur += swLayer;
      swUvM += swShift * swLayer;
    }
    swA = textureGrad( map, swUvM, swDu, swDv );
    swB = textureGrad( normalMap, swUvM, swDu, swDv );
  }
}
if ( swDetailOn > 0.5 ) swD = texture2D( swDetailMap, vMapUv * swDetail.x );
// 幾何邊緣（到最近邊的距離）與離底部的高度（側面）。
float swEdge = 1e3;
float swHeight = 1e3;
if ( vSwHalf.x + vSwHalf.y + vSwHalf.z > 1e-4 ) {
  vec3 swDd = vSwHalf - abs( vSwBox );
  float swMn = min( swDd.x, min( swDd.y, swDd.z ) );
  float swMx = max( swDd.x, max( swDd.y, swDd.z ) );
  swEdge = max( 0.0, swDd.x + swDd.y + swDd.z - swMn - swMx );
  if ( swDd.y > swMn + 1e-3 ) swHeight = vSwBox.y + vSwHalf.y;
}
float swN1 = swNoise( vSwPos * swVar.x );
float swN2 = swNoise( vSwPos * swVar.x * 4.13 + 17.0 );
float swEdgeMask = 1.0 - smoothstep( 0.0, swWear.x, swEdge );
float swWearMask = swEdgeMask * smoothstep( 0.3, 0.7, swN2 * 0.6 + swD.b * 0.5 + 0.1 );
swWearMask = clamp( swWearMask * swWear.y + swD.a * swWear.z, 0.0, 1.0 );
float swGrimeMask = exp( - max( swHeight, 0.0 ) / swGrime.x ) * swGrime.y * ( 0.55 + 0.45 * swN2 );
swGrimeMask += ( 1.0 - smoothstep( 0.0, swWear.x * 2.5, swEdge ) ) * swGrime.z * ( 1.0 - swN2 );
swGrimeMask = clamp( swGrimeMask, 0.0, 1.0 );
float swWetAmt = swWet.x * ( 0.75 + 0.25 * swN1 );
vec3 swCol = diffuseColor.rgb * swA.rgb * ( 1.0 + ( swN1 - 0.5 ) * 2.0 * swVar.y );
swCol = mix( swCol, swWearColor, swWearMask * 0.6 );
swCol *= mix( vec3( 1.0 ), swGrimeColor, swGrimeMask );
swCol *= 1.0 - swWetAmt * swWet.y;
float swIceGlow = 1.0;
float swFrost = 0.0;
vec2 swLava = vec2( 0.0 );
if ( ( swExtra.z != 0.0 || swExtra.w > 0.0 ) && swUv.x < 0.5 ) {
  // 三角形極小或正好側對鏡頭時外積是 0：直接 normalize 會得到 NaN，經過 Bloom 整個畫面變黑。
  vec3 swWfn = cross( dFdx( vSwPos ), dFdy( vSwPos ) );
  swWfn *= inversesqrt( max( dot( swWfn, swWfn ), 1e-24 ) );
  if ( swExtra.z > 0.0 ) {
    swIceGlow = 0.55;
    if ( swDetailOn > 0.5 ) {
      // 往冰裡走 0.45 m：霧斑與裂紋跟著視線移動。
      vec3 swRay = refract( normalize( vSwPos - cameraPosition ), swWfn, 0.76 );
      vec3 swQ = vSwPos + swRay * 0.45;
      float swMilk = swNoise( swQ * vec3( 0.8, 0.45, 0.8 ) ) * 0.65 + swNoise( swQ * 2.3 + 7.0 ) * 0.35;
      float swVein = swNoise( swQ * vec3( 0.62, 0.4, 0.62 ) + 31.0 );
      float swLine = 1.0 - smoothstep( 0.0, 0.016 + fwidth( swVein ) * 1.2, abs( swVein - 0.5 ) );
      vec3 swIn = swCol * mix( 0.5, 1.22, smoothstep( 0.3, 0.72, swMilk ) );
      if ( swSurfFx.x > 0.0 ) {
        swQ = vSwPos + swRay * 1.3;
        float swDeep = swNoise( swQ * vec3( 0.5, 0.3, 0.5 ) + 53.0 );
        float swVein2 = swNoise( swQ * 0.45 + 71.0 );
        swIn *= mix( 0.72, 1.1, smoothstep( 0.32, 0.7, swDeep ) );
        swLine = max( swLine, 0.5 * ( 1.0 - smoothstep( 0.0, 0.02 + fwidth( swVein2 ) * 1.2, abs( swVein2 - 0.5 ) ) ) );
      }
      swIn += swCol * swLine * 0.55;
      swCol = mix( swCol, swIn, swExtra.z );
      swIceGlow = 0.16 + 0.84 * smoothstep( 0.34, 0.76, swMilk ) + swLine * 0.35;
    }
  }
  if ( swExtra.z < 0.0 ) {
    vec3 swLn = abs( swWfn );
    // 地面往一個方向漂；牆上的往下流。
    vec2 swLp = swLn.y > 0.6 ? vSwPos.xz * 0.8 + swTime * vec2( 0.05, 0.03 ) : vec2( swLn.x > swLn.z ? vSwPos.z : vSwPos.x, vSwPos.y * 0.55 + swTime * 0.2 );
    swLp += ( vec2( swN2, swNoise( vSwPos * 1.7 + 41.0 ) ) - 0.5 ) * 0.9;
    vec2 swPl = swPlates( swLp );
    float swW = mix( 0.13, 0.36, swN1 );
    float swHot = 1.0 - smoothstep( 0.0, swW, swPl.x );
    // 碰得到的熔融：外緣一圈亮的，剛好是判定範圍。
    float swRim = 1.0 - smoothstep( 0.05, 0.2 + 0.24 * swN2, swEdge );
    float swFull = smoothstep( 0.5, 0.9, - swExtra.z );
    swHot = max( swHot, swRim * 0.72 * swFull );
    swLava = vec2( swHot * swHot * ( 0.75 + 0.5 * swPl.y ), smoothstep( 0.62, 0.95, swHot ) * swFull );
    swCol = mix( vec3( 0.011, 0.010, 0.010 ) * ( 0.7 + 0.9 * swPl.y + swD.b * 0.6 ), swCol, smoothstep( 0.1, 0.7, swHot ) );
  }
  if ( swExtra.w > 0.0 ) {
    float swUp = smoothstep( 0.35, 0.8, swWfn.y );
    float swLow = vSwHalf.y > 2.0 ? exp( - max( swHeight, 0.0 ) * 0.55 ) : 0.0;
    swFrost = swExtra.w * clamp( max( swUp * 0.85, swLow ) * ( 0.45 + 0.9 * swN2 ) + ( swN1 - 0.62 ) * 0.5 * swLow, 0.0, 1.0 );
    swCol = mix( swCol, swFrostColor, swFrost );
  }
}
diffuseColor.rgb = swCol;
`;

const FRAGMENT_ROUGHNESS = /* glsl */ `
float roughnessFactor = roughness * swA.a;
roughnessFactor *= 1.0 + ( swN2 - 0.5 ) * 2.0 * swVar.z + ( swD.b - 0.5 ) * swDetail.z;
roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.6, swWearMask );
roughnessFactor = mix( roughnessFactor, min( 1.0, roughnessFactor + 0.25 ), swGrimeMask );
roughnessFactor = mix( roughnessFactor, swWet.z, swWetAmt );
roughnessFactor = mix( roughnessFactor, 0.95, swFrost );
roughnessFactor = clamp( roughnessFactor, 0.04, 1.0 );
`;

const FRAGMENT_METALNESS = /* glsl */ `
float metalnessFactor = metalness * swB.b;
metalnessFactor = mix( metalnessFactor, max( metalnessFactor, 0.55 ), swWearMask * 0.6 );
`;

const FRAGMENT_NORMAL = /* glsl */ `
vec2 swNxy = swB.rg * 2.0 - 1.0;
vec3 mapN = vec3( swNxy * normalScale, sqrt( saturate( 1.0 - dot( swNxy, swNxy ) ) ) );
mapN.xy += ( swD.rg * 2.0 - 1.0 ) * swDetail.y;
normal = normalize( tbn * mapN );
`;

const FRAGMENT_EMISSIVE = /* glsl */ `
float swG = swExtra.z > 0.0 ? swIceGlow : ( swUv.w > 0.5 ? swB.a : 1.0 );
float swFlow = 0.5 + 0.5 * sin( 6.2831853 * ( vMapUv.x * swGlow.y - swTime * swGlow.x ) );
float swPulse = 0.5 + 0.5 * sin( 6.2831853 * swTime * swUv.z );
swG *= mix( 1.0, swFlow, swGlow.z ) * ( 1.0 - swGlow.w * ( 1.0 - swPulse ) );
if ( swExtra.z < 0.0 ) {
  // 橘紅的底色＋白黃的芯（芯的亮度跟著材質的發光強度）。
  float swEm = dot( totalEmissiveRadiance, vec3( 1.0 ) );
  totalEmissiveRadiance = ( totalEmissiveRadiance * swLava.x + swEm * vec3( 1.0, 0.66, 0.24 ) * swLava.y ) * ( 0.94 + 0.06 * swPulse );
} else totalEmissiveRadiance *= swG;
`;

// 環境光遮蔽（M6-03）：只乘在間接光（半球光與環境反射），太陽光由陰影處理。物件（槍模、敵人）不套用，輪廓維持清楚。
const FRAGMENT_AO = /* glsl */ `
if ( swUv.x < 0.5 ) {
  // 逆光的金屬邊與濕地：鏡面反光平滑地收在上限以下，受光表面不會越過 Bloom 閾值（M7-08）。
  reflectedLight.directSpecular /= 1.0 + dot( reflectedLight.directSpecular, vec3( 0.2126, 0.7152, 0.0722 ) ) / swSpecMax;
}
if ( swUv.x < 0.5 && swAo.x > 0.0 ) {
  vec3 swWn = inverseTransformDirection( normalize( vNormal ), viewMatrix );
  #ifdef FLIP_SIDED
  swWn = - swWn;
  #endif
  vec4 swVol = texture( swAoMap, ( vSwPos + swWn * swAo.y - swAoMin ) * swAoInv );
  float swOpen = swVol.r;
  // 背光穿透（M7-03）：太陽從背面照來時透出底色；被建築包住的地方透不出來。
  reflectedLight.directDiffuse += swBackLight * swOpen;
  float swAoF = mix( 1.0, mix( swAo.z, 1.0, swOpen ), swAo.x );
  reflectedLight.indirectDiffuse *= swAoF;
  reflectedLight.indirectSpecular *= swAoF;
  if ( swHeat > 0.0 ) {
    // 熱光（M7-11）：體積裡的方向 × 強度，沒有光的格子長度是 0，先夾住再除。
    vec3 swHv = swVol.gba * 2.007874 - 1.007874;
    float swHs = length( swHv );
    float swHk = dot( swHv, swWn ) / max( swHs, 1e-3 );
    reflectedLight.indirectDiffuse += diffuseColor.rgb * RECIPROCAL_PI * swHeatColor * swHeat * max( 0.0, swHs - 0.012 ) * clamp( 0.3 + 0.7 * swHk, 0.0, 1.0 );
  }
}
`;

// 輸出遮罩（M7-03）：不透明的材質把 alpha 用來分辨物件與濕潤的地面（世界效果讀它；畫面本身不使用 alpha）。
const FRAGMENT_MASK = /* glsl */ `
#ifdef OPAQUE
gl_FragColor.a = swUv.x > 0.5 ? 0.5 : ( swWetAmt > 0.6 ? 0.45 * ( 1.0 - swWetAmt ) : 1.0 );
#endif
`;

/** 太陽光的迴圈（three 的 lights_fragment_begin）：近距陰影 → 遠距陰影 → 雲影；沒有照到的點光源跳過計算。 */
const SUN_SHADOW_FIND = 'directionalLightShadow = directionalLightShadows[ i ];';
const FRAGMENT_SUN = /* glsl */ `
    if ( swUv.x < 0.5 ) {
      float swNear = 1.0;
      float swNearW = 0.0;
      #if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
      {
        directionalLightShadow = directionalLightShadows[ i ];
        swNear = receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
        vec2 swEdgeD = 0.5 - abs( vDirectionalShadowCoord[ i ].xy - 0.5 );
        swNearW = clamp( min( swEdgeD.x, swEdgeD.y ) * swSunFx.y, 0.0, 1.0 );
      }
      #endif
      if ( swSunFx.x > 0.5 && receiveShadow ) {
        vec3 swSn = inverseTransformDirection( normalize( vNormal ), viewMatrix );
        #ifdef FLIP_SIDED
        swSn = - swSn;
        #endif
        // 除錯：整個畫面只用遠距陰影。
        swNearW *= 1.0 - swSunFx.w;
        if ( swNearW < 1.0 ) swNear = mix( swFarShadow( vSwPos + swSn * swFarTexel.y ), swNear, swNearW );
      }
      if ( swSurfFx.z * swExtra.y > 0.0 ) {
        float swBk = saturate( - dot( geometryNormal, directLight.direction ) );
        float swThru = pow( saturate( - dot( geometryViewDir, directLight.direction ) ), 3.0 );
        swBackLight = directLight.color * diffuseColor.rgb * RECIPROCAL_PI * swExtra.y * swSurfFx.z * swBk * ( 0.45 + 0.9 * swThru );
      }
      if ( swSunFx.z > 0.0 ) swNear *= swCloudLight( vSwPos );
      directLight.color *= swNear;
    }
    #if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
    else {
`;

/** 改寫 three 的燈光迴圈（字串處理；three 改版而找不到標記時丟出錯誤）。 */
export function patchLights(src: string): string {
  const dirStart = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const dirEnd = src.indexOf('#pragma unroll_loop_end', dirStart);
  if (dirStart < 0 || dirEnd < 0) throw new Error('表面著色器：找不到方向光迴圈（lights_fragment_begin）');
  let head = src.slice(0, dirStart);
  let dir = src.slice(dirStart, dirEnd);
  const guard = '#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )';
  dir = replaceOnce(dir, guard, FRAGMENT_SUN, 'lights_fragment_begin');
  const at = dir.lastIndexOf(SUN_SHADOW_FIND);
  const end = dir.indexOf('#endif', at);
  if (at < 0 || end < 0) throw new Error('表面著色器：找不到方向光陰影（lights_fragment_begin）');
  dir = `${dir.slice(0, end)}}\n\t\t${dir.slice(end)}`;
  const point = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  head = replaceOnce(head, point, `if ( directLight.visible ) { ${point} }`, 'lights_fragment_begin');
  return head + dir + src.slice(dirEnd);
}

/** 程式快取鍵（所有表面材質共用）。 */
export function surfaceCacheKey(): string {
  return 'sw-surface:v6';
}

/** 細節層開關（共用 uniform；不重新編譯）。 */
export function setSurfaceVariant(variant: SurfaceVariant): void {
  SURFACE_SHARED.swDetailOn.value = variant === 'full' ? 1 : 0;
}

function replaceOnce(src: string, find: string, replacement: string, where: string): string {
  if (!src.includes(find)) throw new Error(`表面著色器：找不到 ${find}（${where}）`);
  return src.replace(find, replacement);
}

/** 改寫 MeshStandardMaterial 的著色器原始碼（純字串處理，可測試）。 */
export function patchSurfaceShader(vertex: string, fragment: string): { vertex: string; fragment: string } {
  let v = vertex;
  v = replaceOnce(v, 'void main() {', `${VERTEX_PARS}\nvoid main() {`, 'vertex');
  v = replaceOnce(v, '#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${VERTEX_UV}`, 'vertex');
  v = replaceOnce(v, '#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_SWAY}`, 'vertex');
  v = replaceOnce(v, '#include <worldpos_vertex>', `#include <worldpos_vertex>\n${VERTEX_POS}`, 'vertex');
  let f = fragment;
  f = replaceOnce(f, 'void main() {', `${FRAGMENT_PARS}\nvoid main() {`, 'fragment');
  f = replaceOnce(f, '#include <map_fragment>', FRAGMENT_MAP, 'fragment');
  f = replaceOnce(f, '#include <roughnessmap_fragment>', FRAGMENT_ROUGHNESS, 'fragment');
  f = replaceOnce(f, '#include <metalnessmap_fragment>', FRAGMENT_METALNESS, 'fragment');
  f = replaceOnce(f, '#include <normal_fragment_maps>', FRAGMENT_NORMAL, 'fragment');
  f = replaceOnce(f, '#include <emissivemap_fragment>', FRAGMENT_EMISSIVE, 'fragment');
  f = replaceOnce(f, '#include <lights_fragment_begin>', patchLights(THREE.ShaderChunk.lights_fragment_begin), 'fragment');
  f = replaceOnce(f, '#include <aomap_fragment>', FRAGMENT_AO, 'fragment');
  f = replaceOnce(f, '#include <opaque_fragment>', `#include <opaque_fragment>\n${FRAGMENT_MASK}`, 'fragment');
  return { vertex: v, fragment: f };
}

/** 已套用表面著色器的材質資料（material.userData.swSurface）。 */
export interface SurfaceState {
  uniforms: SurfaceUniforms;
}

export function surfaceState(m: THREE.Material): SurfaceState | null {
  return (m.userData.swSurface as SurfaceState | undefined) ?? null;
}

/** 把表面著色器套到材質上（map 與 normalMap 必須是打包貼圖）。同一個材質重複呼叫且 uniform 物件相同時不做事。 */
export function applySurfaceShader(m: THREE.MeshStandardMaterial, uniforms: SurfaceUniforms): void {
  const prev = surfaceState(m);
  if (prev) {
    if (prev.uniforms !== uniforms) {
      prev.uniforms = uniforms;
      m.needsUpdate = true;
    }
    return;
  }
  const state: SurfaceState = { uniforms };
  m.userData.swSurface = state;
  m.onBeforeCompile = (shader) => {
    const st = surfaceState(m) ?? state;
    Object.assign(shader.uniforms, st.uniforms, SURFACE_SHARED);
    const out = patchSurfaceShader(shader.vertexShader, shader.fragmentShader);
    shader.vertexShader = out.vertex;
    shader.fragmentShader = out.fragment;
  };
  m.customProgramCacheKey = surfaceCacheKey;
  m.needsUpdate = true;
}

// ── 幾何屬性 ───────────────────────────────────────────

/** 無邊緣資訊時的半尺寸（片段著色器據此停用邊緣與高度效果）。 */
export const NO_EDGE = 0;
const FAR = 1e4;

/**
 * 依基本體的本地幾何寫入 swBox／swHalf（在任何變換之前呼叫）。
 * box：位置與半尺寸；cylinder（軸 = local Y）：x = 到軸的距離、y = 高度，側面 half.x = 該點半徑（d.x = 0 → 側面）、
 * 端面 half.x = 端面半徑；none：全部 0（沒有邊緣效果）。
 */
export function addEdgeAttributes(
  geo: THREE.BufferGeometry,
  shape: { type: 'box'; half: readonly [number, number, number] } | { type: 'cylinder'; halfHeight: number; radiusTop: number; radiusBottom: number } | { type: 'none' },
): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const box = new Float32Array(pos.count * 3);
  const half = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const o = i * 3;
    if (shape.type === 'box') {
      box[o] = x;
      box[o + 1] = y;
      box[o + 2] = z;
      half[o] = shape.half[0];
      half[o + 1] = shape.half[1];
      half[o + 2] = shape.half[2];
    } else if (shape.type === 'cylinder') {
      const r = Math.hypot(x, z);
      const ny = nrm ? Math.abs(nrm.getY(i)) : 0;
      box[o] = r;
      box[o + 1] = y;
      box[o + 2] = 0;
      half[o] = ny > 0.5 ? (y > 0 ? shape.radiusTop : shape.radiusBottom) : r;
      half[o + 1] = shape.halfHeight;
      half[o + 2] = FAR;
    }
  }
  geo.setAttribute('swBox', new THREE.BufferAttribute(box, 3));
  geo.setAttribute('swHalf', new THREE.BufferAttribute(half, 3));
  return geo;
}

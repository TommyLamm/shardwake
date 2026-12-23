// 表面著色器擴充（M4-01）：在 MeshStandardMaterial 上以 onBeforeCompile 加入打包貼圖、細節層、大尺度變化、磨損與髒污、
// 濕潤度與發光遮罩動畫。
// - 變體固定：所有套用的材質共用同一段著色器碼（customProgramCacheKey = `sw-surface:v2`），參數全部是 uniform，不用 define。
//   細節層開關（低畫質關閉）是共用 uniform swDetailOn 控制的分支（uniform 分支，關閉時不取樣），切換畫質不增加著色器程式。
// - 貼圖：material.map = 打包 A（albedo RGB + 粗糙度 alpha）、material.normalMap = 打包 B（法線 XY + 金屬度 + 發光遮罩），
//   roughnessMap／metalnessMap／emissiveMap 不設（由這裡讀對應通道），每個材質 2 次取樣 + 細節層 1 次。
// - 幾何邊緣與高度：關卡與槍模的幾何帶 swBox（基本體自己座標系內的位置，m）與 swHalf（半尺寸）兩個頂點屬性，
//   片段著色器算出「到最近邊緣的距離」（磨損、邊緣污漬）與「離基本體底部的高度」（牆腳髒污）；沒有屬性的幾何（敵人）不套用。
// - 發光遮罩在 B 的 alpha 以線性儲存（生成時已從 sRGB 解碼），過濾在線性空間，與舊版 sRGB 發光貼圖的遠處亮度一致。
// - UV：關卡用網格的世界 UV（每 5 m 一張）；物件（槍模、敵人、掉落物）用物件座標的盒狀投影（swUv.x = 1，swUv.y = 1 / tile m）。
// - 亮度定標（M2-00）：磨損只把顏色拉向 wearColor（比白色面板暗的拋光鋼），髒污與濕潤只會變暗；發光動畫只會讓發光 ≤ 原值。
import * as THREE from 'three';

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
}

/** 所有表面材質共用的 uniform（時間、細節層貼圖）。 */
export const SURFACE_SHARED = {
  swTime: { value: 0 } as THREE.IUniform<number>,
  swDetailMap: { value: null } as THREE.IUniform<THREE.Texture | null>,
  /** 1 = 取樣細節層；0 = 省略（低畫質）。 */
  swDetailOn: { value: 1 } as THREE.IUniform<number>,
  /** 環境光遮蔽（M6-03，world/OcclusionVolume.ts）：開闊度體積、原點、1 / 尺寸、(強度, 沿法線取樣距離 m, 最暗值, 0)。 */
  swAoMap: { value: null } as THREE.IUniform<THREE.Data3DTexture | null>,
  swAoMin: { value: new THREE.Vector3() } as THREE.IUniform<THREE.Vector3>,
  swAoInv: { value: new THREE.Vector3(1, 1, 1) } as THREE.IUniform<THREE.Vector3>,
  swAo: { value: new THREE.Vector4(0, 0.7, 0.22, 0) } as THREE.IUniform<THREE.Vector4>,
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
varying vec3 vSwBox;
varying vec3 vSwHalf;
varying vec3 vSwPos;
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
vSwPos = swUv.x > 0.5 ? position : ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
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

`;

const FRAGMENT_MAP = /* glsl */ `
vec4 swA = texture2D( map, vMapUv );
vec4 swB = texture2D( normalMap, vNormalMapUv );
vec4 swD = vec4( 0.5, 0.5, 0.5, 0.0 );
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
diffuseColor.rgb = swCol;
`;

const FRAGMENT_ROUGHNESS = /* glsl */ `
float roughnessFactor = roughness * swA.a;
roughnessFactor *= 1.0 + ( swN2 - 0.5 ) * 2.0 * swVar.z + ( swD.b - 0.5 ) * swDetail.z;
roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.6, swWearMask );
roughnessFactor = mix( roughnessFactor, min( 1.0, roughnessFactor + 0.25 ), swGrimeMask );
roughnessFactor = mix( roughnessFactor, swWet.z, swWetAmt );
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
float swG = swUv.w > 0.5 ? swB.a : 1.0;
float swFlow = 0.5 + 0.5 * sin( 6.2831853 * ( vMapUv.x * swGlow.y - swTime * swGlow.x ) );
float swPulse = 0.5 + 0.5 * sin( 6.2831853 * swTime * swUv.z );
swG *= mix( 1.0, swFlow, swGlow.z ) * ( 1.0 - swGlow.w * ( 1.0 - swPulse ) );
totalEmissiveRadiance *= swG;
`;

// 環境光遮蔽（M6-03）：只乘在間接光（半球光與環境反射），太陽光由陰影處理。物件（槍模、敵人）不套用，輪廓維持清楚。
const FRAGMENT_AO = /* glsl */ `
if ( swUv.x < 0.5 && swAo.x > 0.0 ) {
  vec3 swWn = inverseTransformDirection( normalize( vNormal ), viewMatrix );
  #ifdef FLIP_SIDED
  swWn = - swWn;
  #endif
  float swOpen = texture( swAoMap, ( vSwPos + swWn * swAo.y - swAoMin ) * swAoInv ).r;
  float swAoF = mix( 1.0, mix( swAo.z, 1.0, swOpen ), swAo.x );
  reflectedLight.indirectDiffuse *= swAoF;
  reflectedLight.indirectSpecular *= swAoF;
}
`;

/** 程式快取鍵（所有表面材質共用）。 */
export function surfaceCacheKey(): string {
  return 'sw-surface:v2';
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
  v = replaceOnce(v, '#include <worldpos_vertex>', `#include <worldpos_vertex>\n${VERTEX_POS}`, 'vertex');
  let f = fragment;
  f = replaceOnce(f, 'void main() {', `${FRAGMENT_PARS}\nvoid main() {`, 'fragment');
  f = replaceOnce(f, '#include <map_fragment>', FRAGMENT_MAP, 'fragment');
  f = replaceOnce(f, '#include <roughnessmap_fragment>', FRAGMENT_ROUGHNESS, 'fragment');
  f = replaceOnce(f, '#include <metalnessmap_fragment>', FRAGMENT_METALNESS, 'fragment');
  f = replaceOnce(f, '#include <normal_fragment_maps>', FRAGMENT_NORMAL, 'fragment');
  f = replaceOnce(f, '#include <emissivemap_fragment>', FRAGMENT_EMISSIVE, 'fragment');
  f = replaceOnce(f, '#include <aomap_fragment>', FRAGMENT_AO, 'fragment');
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

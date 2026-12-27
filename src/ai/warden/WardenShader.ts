// 守陵者的著色器與狀態貼圖（M7-14）。
//
// 每隻敵人在狀態貼圖佔一列：17 根骨頭（四元數 + 位移與縮放，各兩格）與 4 格狀態。頂點著色器用 texelFetch 取自己的骨頭，
// 所以一種敵人的一級細節只要一個 draw call，部件怎麼動都不用拆網格。第 0 列固定是「不動、沒有染色」，碎片用它。
// 受光部分沿用 world/SurfaceShader.ts（物件投影、霧量上限、世界效果的遮罩），這裡只在它後面再接一段：
//   外甲與機體的底色、頂點遮蔽、深色描邊；眼縫（由中央往外張開）、縫隙（蓄力往武器集中）、弱點（1 Hz 呼吸）、爐火；
//   精英面具的金色裂紋、低血量燒焦的布、從石板升起時的石化；細節切換與消失用抖動丟像素。
// 全部是同一支程式（所有敵人、變體、碎片），陰影另有一支。眼縫、弱點的顏色每次換色盲模式時從 VisualLanguage 更新。
import * as THREE from 'three';
import { ROLE_PALETTE, roleHex } from '@/fx/language/VisualLanguage';
import { FX_LOOK_UNIFORMS } from '@/fx/instanced';
import { calibratedGlow } from '@/world/LookProfile';
import { SURFACE_SHARED } from '@/world/SurfaceShader';
import { BONE_COUNT, CROWN_KEY, WARDEN_MAT } from '@/ai/warden/WardenMesh';

export const ROW_TEXELS = 40;
export const STATE_AT = BONE_COUNT * 2;
/** 蓄力時縫隙亮度、平常縫隙亮度、巡邏時眼縫張開的程度與亮度。 */
export const WARDEN_LOOK = {
  /** 平常縫隙的亮度（0–1）。 */
  seamIdle: 0.34,
  /** 巡邏時眼縫張開的比例與亮度。 */
  eyeIdle: 0.5,
  eyeDim: 0.55,
  /** 輪廓壓暗（0–1）與上緣亮邊。 */
  outline: 0.75,
  rim: 0.16,
  /** 外甲、面具的明度倍率。 */
  plate: 1,
  /** 機體的明度倍率。 */
  body: 1,
  /** 頂點遮蔽最暗。 */
  aoFloor: 0.3,
};
export type WardenLook = typeof WARDEN_LOOK;

/**
 * 各生態區的調整（乘在 WARDEN_LOOK 上；描邊是直接取代）。熔爐工區又暗又暖，石白外甲與深色機體平均起來剛好等於牆的明度，
 * 所以守陵者在那裡燻黑：外甲與機體都暗一些、亮邊幾乎關掉、描邊加深。
 */
export interface WardenTone {
  readonly outline: number;
  readonly rim: number;
  readonly plate: number;
  readonly body: number;
}
const PLAIN: WardenTone = { outline: 0, rim: 1, plate: 1, body: 1 };
export const WARDEN_TONES: Readonly<Record<string, WardenTone>> = {
  forgeWorks: { outline: 0.9, rim: 0.3, plate: 0.65, body: 0.75 },
};
let tone: WardenTone = PLAIN;
/** 色調檔改變時呼叫；天候變體（forgeWorks:ashfall）用生態區的那一組。 */
export function setWardenTone(profileId: string): void {
  tone = WARDEN_TONES[profileId.split(':')[0]!] ?? PLAIN;
}

export const WARDEN_UNIFORMS = {
  uRows: { value: null as THREE.DataTexture | null },
  /** 時間、閃爍開關、布的風、細部雜訊開關（低畫質 = 0）。 */
  uWTime: { value: new THREE.Vector4(0, 1, 1, 1) },
  uWEye: { value: new THREE.Color() },
  uWWeak: { value: new THREE.Color() },
  uWEmber: { value: new THREE.Color() },
  /** 縫隙平常亮度、眼縫平常張開、眼縫平常亮度、遮蔽最暗。 */
  uWLook: { value: new THREE.Vector4() },
  /** 描邊、上緣亮邊、外甲明度、機體明度。 */
  uWEdge: { value: new THREE.Vector4() },
};

const EMBER = 0xff5a1e;
let seen = -1;
let seenScale = NaN;

/** 顏色與外觀參數寫進 uniform（每幀呼叫；顏色只在色盲模式或亮度倍率改變時重算）。 */
export function updateWardenUniforms(time: number, glowScale: number, eyeMin: number, weakMin: number, grain = true): void {
  const u = WARDEN_UNIFORMS;
  u.uWTime.value.set(time, FX_LOOK_UNIFORMS.uFlicker.value, SURFACE_SHARED.swWind.value.x > 0 ? 1 : 0.35, grain ? 1 : 0);
  const L = WARDEN_LOOK;
  u.uWLook.value.set(L.seamIdle, L.eyeIdle, L.eyeDim, L.aoFloor);
  u.uWEdge.value.set(Math.max(L.outline, tone.outline), L.rim * tone.rim, L.plate * tone.plate, L.body * tone.body);
  if (seen === ROLE_PALETTE.version && seenScale === glowScale) return;
  seen = ROLE_PALETTE.version;
  seenScale = glowScale;
  const eye = roleHex('threat');
  const weak = roleHex('weak');
  u.uWEye.value.setHex(eye).multiplyScalar(calibratedGlow(eye, eyeMin) * glowScale);
  u.uWWeak.value.setHex(weak).multiplyScalar(calibratedGlow(weak, weakMin) * glowScale);
  u.uWEmber.value.setHex(EMBER).multiplyScalar(calibratedGlow(EMBER, 1.2) * 0.8 * glowScale);
}

/** 狀態貼圖。 */
export class WardenRows {
  readonly data: Float32Array;
  readonly texture: THREE.DataTexture;
  private readonly free: number[] = [];

  constructor(readonly rows = 128) {
    this.data = new Float32Array(rows * ROW_TEXELS * 4);
    this.texture = new THREE.DataTexture(this.data, ROW_TEXELS, rows, THREE.RGBAFormat, THREE.FloatType);
    this.texture.name = 'enemy:rows';
    for (let r = 0; r < rows; r++) this.neutral(r);
    for (let r = rows - 1; r >= 1; r--) this.free.push(r);
    this.texture.needsUpdate = true;
    WARDEN_UNIFORMS.uRows.value = this.texture;
  }

  alloc(): number {
    return this.free.pop() ?? 0;
  }

  release(r: number): void {
    if (r > 0) this.free.push(r);
  }

  /** 還沒用掉的列數。 */
  get available(): number {
    return this.free.length;
  }

  neutral(r: number): void {
    const d = this.data;
    const o = r * ROW_TEXELS * 4;
    d.fill(0, o, o + ROW_TEXELS * 4);
    for (let b = 0; b < BONE_COUNT; b++) {
      d[o + b * 8 + 3] = 1;
      d[o + b * 8 + 7] = 1;
    }
    this.state(r, 1, 1, 0, 0);
  }

  bone(r: number, b: number, qx: number, qy: number, qz: number, qw: number, x: number, y: number, z: number, s: number): void {
    const d = this.data;
    const o = (r * ROW_TEXELS + b * 2) * 4;
    d[o] = qx;
    d[o + 1] = qy;
    d[o + 2] = qz;
    d[o + 3] = qw;
    d[o + 4] = x;
    d[o + 5] = y;
    d[o + 6] = z;
    d[o + 7] = s;
  }

  /** 染色（線性）與程度。 */
  tint(r: number, red: number, green: number, blue: number, amount: number): void {
    this.put(r, 0, red, green, blue, amount);
  }
  /** 發光倍率、眼縫張開（0–1）、蓄力（0–1）、外甲震動（m）。 */
  state(r: number, glow: number, eye: number, windup: number, shake: number): void {
    this.put(r, 1, glow, eye, windup, shake);
  }
  /** 掉了哪幾片外甲（位元）、低血量（0–1）、精英詞綴數、石化（0–1）。 */
  wear(r: number, shed: number, low: number, tier: number, stone: number): void {
    this.put(r, 2, shed, low, tier, stone);
  }
  /** 本地座標的速度（布往後飄）、布的硬度（0–1）。 */
  cloth(r: number, x: number, y: number, z: number, stiff: number): void {
    this.put(r, 3, x, y, z, stiff);
  }
  private put(r: number, k: number, x: number, y: number, z: number, w: number): void {
    const o = (r * ROW_TEXELS + STATE_AT + k) * 4;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = w;
  }

  /** 整張上傳（128 列約 80 KB；沒有敵人時不用呼叫）。three 的 updateRanges 一段只更新一列，逐列登記反而要配置物件。 */
  upload(): void {
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

// ── GLSL ───────────────────────────────────────────────

const VERTEX_COMMON = /* glsl */ `
attribute vec4 aPart;
attribute vec4 aMask;
attribute vec2 aRow;
uniform highp sampler2D uRows;
uniform vec4 uWTime;
vec4 wTexel( int c ) { return texelFetch( uRows, ivec2( c, int( aRow.x + 0.5 ) ), 0 ); }
vec3 wTurn( vec4 q, vec3 v ) { return v + 2.0 * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
`;

/** 位移：骨頭 → 布的擺動 → 外甲震動；掉了的外甲與沒有的冠冕收成一點。 */
const VERTEX_MOVE = /* glsl */ `
{
  int wB = int( aPart.x + 0.5 ) * 2;
  vec4 wQ = wTexel( wB );
  vec4 wT = wTexel( wB + 1 );
  vec4 wS1 = wTexel( ${STATE_AT + 1} );
  vec4 wS2 = wTexel( ${STATE_AT + 2} );
  float wK = aPart.z;
  bool wHide = wK > ${CROWN_KEY - 0.5} ? abs( wK - ${CROWN_KEY}.0 - wS2.z ) > 0.5 : wK > 0.5 && mod( floor( wS2.x / exp2( wK - 1.0 ) + 0.001 ), 2.0 ) > 0.5;
  if ( wHide ) transformed = vec3( 0.0 );
  if ( abs( aPart.y - ${WARDEN_MAT.plate}.0 ) < 0.5 ) transformed += normal * wS1.w * ( 0.5 + 0.5 * sin( uWTime.x * 90.0 + wK * 2.4 ) );
  transformed = wTurn( wQ, transformed * wT.w ) + wT.xyz;
  if ( abs( aPart.y - ${WARDEN_MAT.cloth}.0 ) < 0.5 && ! wHide ) {
    vec4 wS3 = wTexel( ${STATE_AT + 3} );
    float wW = aMask.x * uWTime.z;
    float wSoft = 1.0 - wS3.w;
    transformed -= wS3.xyz * wW * 0.055 * wSoft;
    transformed.y -= wW * wS2.z * 0.09;
    float wP = uWTime.x * 2.3 + aRow.x * 1.7;
    transformed.x += wW * wSoft * 0.05 * sin( wP + position.y * 4.0 );
    transformed.z += wW * wSoft * 0.07 * sin( wP * 0.8 + position.x * 5.0 + position.y * 3.0 );
  }
}
`;

const VERTEX_PARS = /* glsl */ `
attribute vec4 aTint;
flat varying vec4 vWA;
varying vec4 vWB;
flat varying vec4 vWC;
flat varying vec4 vWD;
flat varying vec4 vWE;
`;

const VERTEX_LOOK = /* glsl */ `
objectNormal = wTurn( wTexel( int( aPart.x + 0.5 ) * 2 ), objectNormal );
{
  vec2 wUv = aPart.w > 1.5 ? position.xy : ( aPart.w > 0.5 ? position.xz : position.zy );
  vMapUv = wUv * swUv.y;
  vNormalMapUv = vMapUv;
}
vWA = aTint;
vWB = vec4( aMask.xy, 0.0, 0.0 );
vWC = vec4( aMask.zw, aPart.y, aRow.y );
vWD = wTexel( ${STATE_AT + 1} );
vWE = wTexel( ${STATE_AT + 2} );
vWTone = wTexel( ${STATE_AT} );
`;

const FRAGMENT_PARS = /* glsl */ `
flat varying vec4 vWA;
varying vec4 vWB;
flat varying vec4 vWC;
flat varying vec4 vWD;
flat varying vec4 vWE;
flat varying vec4 vWTone;
uniform vec4 uWTime;
uniform vec3 uWEye;
uniform vec3 uWWeak;
uniform vec3 uWEmber;
uniform vec4 uWLook;
uniform vec4 uWEdge;
float wBayer( vec2 p ) {
  ivec2 q = ivec2( p ) & 3;
  int a = q.x ^ q.y;
  int v = ( ( a & 1 ) << 3 ) | ( ( q.y & 1 ) << 2 ) | ( ( a & 2 ) ) | ( ( q.y & 2 ) >> 1 );
  return ( float( v ) + 0.5 ) / 16.0;
}
vec3 wGlow = vec3( 0.0 );
float wCrack = 0.0;
`;

/** 顏色：接在表面著色器算好的圖樣之後（圖樣是接近白的明暗，乘上自己的底色）。 */
const FRAGMENT_COLOR = /* glsl */ `
int wMat = int( vWC.z + 0.5 );
{
  // 細節切換與消失：正 = 露出的比例，負 = 另一級露出後剩下的。
  float wF = vWC.w;
  if ( wF < 0.999 ) {
    float wD0 = wBayer( gl_FragCoord.xy );
    if ( wF >= 0.0 ? wD0 >= wF : wD0 < 1.0 + wF ) discard;
  }
  vec3 wBase = vWA.rgb * vWA.rgb;
  float wAo = mix( uWLook.w, 1.0, vWB.y );
  // 低畫質（uWTime.w = 0）不算斑駁。
  float wGrain = uWTime.w > 0.5 ? swNoise( vSwPos * 11.0 ) * 0.6 + swNoise( vSwPos * 37.0 ) * 0.4 : 0.55;
  vec3 wCol = diffuseColor.rgb;
  if ( wMat == ${WARDEN_MAT.plate} || wMat == ${WARDEN_MAT.mask} ) {
    // 石甲：斑駁的明暗，上緣亮、下緣積灰。
    wCol = mix( wCol, vec3( 1.0 ), 0.5 ) * wBase * uWEdge.z * mix( 0.72, 1.12, wGrain ) * ( 0.9 + 0.2 * vWC.y );
    if ( wMat == ${WARDEN_MAT.mask} && vWE.z > 0.5 ) {
      float wV = swNoise( vSwPos * 9.0 + 5.0 ) - 0.5;
      wCrack = 1.0 - smoothstep( 0.0, 0.035, abs( wV ) );
      wCol = mix( wCol, vec3( 0.78, 0.5, 0.16 ), wCrack );
    }
  } else if ( wMat == ${WARDEN_MAT.cloth} ) {
    // 布：直向的織紋；低血量時下半截燒焦、破洞。
    wCol = wBase * ( 0.72 + 0.5 * wGrain ) * ( gl_FrontFacing ? 1.0 : 0.6 );
    float wBurn = smoothstep( 1.0 - vWE.y * 0.9, 1.15 - vWE.y * 0.9, vWB.x + ( wGrain - 0.5 ) * 0.5 );
    if ( vWE.y > 0.0 && vWB.x + ( wGrain - 0.5 ) * 0.7 > 1.12 - vWE.y * 0.5 ) discard;
    wCol *= 1.0 - 0.85 * wBurn * step( 0.001, vWE.y );
  } else if ( wMat == ${WARDEN_MAT.crystal} ) wCol = wBase * ( 0.6 + 0.7 * wGrain );
  else wCol *= wBase * uWEdge.w * ( 0.86 + 0.28 * vWC.y );
  wCol *= wAo;
  // 從石板升起：還是一塊石頭。
  wCol = mix( wCol, vec3( 0.13, 0.125, 0.115 ) * ( 0.6 + 0.8 * wGrain ) * wAo, vWE.w );
  diffuseColor.rgb = mix( wCol, vWTone.rgb, vWTone.a );
}
`;

const FRAGMENT_FINISH = /* glsl */ `
roughnessFactor = clamp( mix( roughnessFactor * vWA.a * 1.15, 0.9, vWE.w ), 0.08, 1.0 );
metalnessFactor = metalnessFactor * vWC.x * ( 1.0 - vWE.w );
if ( wMat == ${WARDEN_MAT.mask} ) metalnessFactor = max( metalnessFactor, wCrack * 0.8 );
`;

const FRAGMENT_GLOW = /* glsl */ `
{
  float wOn = 1.0 - vWE.w;
  float wLow = vWE.y;
  // 低血量：眼縫忽明忽暗（減少閃光時只變暗）。
  float wFl = wLow > 0.0 ? mix( 1.0, uWTime.y < 1.0 ? 0.6 : 0.35 + 0.65 * step( 0.4, fract( sin( floor( uWTime.x * 11.0 ) * 91.7 + vWC.y * 50.0 ) * 437.5 ) ), wLow ) : 1.0;
  float wW = vWD.z;
  if ( wMat == ${WARDEN_MAT.eye} ) {
    float wO = mix( uWLook.y, 1.06, vWD.y );
    float wL = 1.0 - smoothstep( wO - 0.1, wO, abs( vWB.x * 2.0 - 1.0 ) );
    wGlow = uWEye * wL * mix( uWLook.z, 1.0, vWD.y ) * vWD.x * wFl;
  } else if ( wMat == ${WARDEN_MAT.seam} ) {
    // 蓄力：光從全身往武器收，武器附近越來越亮。
    float wFront = 1.0 - wW;
    float wBand = exp( - pow( abs( vWB.x - wFront ) * 5.0, 2.0 ) ) * smoothstep( 0.0, 0.08, wW );
    float wNear = ( 1.0 - smoothstep( 0.12, 0.45, vWB.x ) ) * wW;
    wGlow = uWEye * ( uWLook.x * mix( 0.55, 1.0, vWD.y ) * ( 1.0 - 0.75 * wW ) + max( wBand, wNear ) ) * mix( 1.0, vWD.x, 0.5 ) * wFl;
  } else if ( wMat == ${WARDEN_MAT.ember} ) {
    float wE = swNoise( vSwPos * 14.0 + vec3( 0.0, - uWTime.x * 0.9, 0.0 ) );
    wGlow = uWEmber * ( 0.35 + 0.75 * wE ) * ( 1.0 + wW ) * min( 1.0, vWD.x );
    // 鑄核巨像的爐火（metalness = 1）：偏熔金，和柵後的眼（訊號紅）分得開。
    if ( vWC.x > 0.9 ) wGlow *= vec3( 0.8, 1.75, 0.6 );
  } else if ( wMat == ${WARDEN_MAT.weak} ) {
    wGlow = uWWeak * ( 0.86 + 0.14 * sin( 6.2831853 * uWTime.x ) ) * vWD.x;
    // Boss 的晶核（metalness = 1）：切面有明暗，看得出是切割過的晶體而不是一顆光球。
    if ( vWC.x > 0.5 ) wGlow *= 0.55 + 0.7 * saturate( dot( normal, vec3( -0.355, 0.609, 0.71 ) ) );
  }
  wGlow *= wOn;
  if ( wMat >= ${WARDEN_MAT.eye} ) wGlow *= step( 0.001, vWD.x );
  totalEmissiveRadiance += wGlow;
}
`;

/** 輪廓：側對鏡頭的邊壓暗（亮的背景前看得出形狀），朝上的邊留一點亮（暗的背景前也是）。 */
const FRAGMENT_EDGE = /* glsl */ `
{
  float wNv = saturate( dot( normal, normalize( vViewPosition ) ) );
  float wE = smoothstep( 0.55, 0.05, wNv );
  float wUp = saturate( inverseTransformDirection( normal, viewMatrix ).y );
  vec3 wLit = outgoingLight - totalEmissiveRadiance;
  // 頂點遮蔽也壓住凹處的反光。
  wLit *= mix( 0.45, 1.0, vWB.y ) * ( 1.0 - uWEdge.x * wE * ( 1.0 - 0.6 * wUp ) );
  wLit += diffuseColor.rgb * uWEdge.y * wE * wUp;
  if ( wMat == ${WARDEN_MAT.crystal} ) wLit += vWA.rgb * vWA.rgb * 0.35 * smoothstep( 0.8, 0.1, wNv ) * ( 1.0 - vWE.w );
  // 黃銅與冰的反光不越過 Bloom 閾值的 70%（0.8 × 0.7），只有發光的部分會泛光。
  wLit *= min( 1.0, 0.55 / max( dot( wLit, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 ) );
  outgoingLight = wLit + totalEmissiveRadiance;
}
`;

function put(src: string, find: string, code: string, where: string): string {
  if (!src.includes(find)) throw new Error(`守陵者著色器：找不到 ${find}（${where}）`);
  return src.replace(find, code);
}

/** 接在表面著色器後面改寫（純字串處理；three 或 SurfaceShader 改版而找不到標記時丟出錯誤）。 */
export function patchWardenShader(vertex: string, fragment: string): { vertex: string; fragment: string } {
  let v = vertex;
  v = put(v, 'void main() {', `${VERTEX_COMMON}${VERTEX_PARS}flat varying vec4 vWTone;\nvoid main() {`, 'vertex');
  v = put(v, '#include <defaultnormal_vertex>', `${VERTEX_LOOK}\n#include <defaultnormal_vertex>`, 'vertex');
  v = put(v, '#include <project_vertex>', `${VERTEX_MOVE}\n#include <project_vertex>`, 'vertex');
  let f = fragment;
  f = put(f, 'void main() {', `${FRAGMENT_PARS}\nvoid main() {`, 'fragment');
  f = put(f, '#include <color_fragment>', `#include <color_fragment>\n${FRAGMENT_COLOR}`, 'fragment');
  f = put(f, '#include <normal_fragment_begin>', `${FRAGMENT_FINISH}\n#include <normal_fragment_begin>`, 'fragment');
  f = put(f, '#include <lights_physical_fragment>', `${FRAGMENT_GLOW}\n#include <lights_physical_fragment>`, 'fragment');
  f = put(f, '#include <opaque_fragment>', `${FRAGMENT_EDGE}\n#include <opaque_fragment>`, 'fragment');
  return { vertex: v, fragment: f };
}

/**
 * 套到已經有表面著色器的材質上（library.decorate 之後呼叫；沒有 decorate 的環境——單元測試——也能呼叫，只是不會真的編譯）。
 * 所有敵人共用這一個材質 = 一支程式。
 */
export function applyWardenShader(m: THREE.MeshStandardMaterial): void {
  if (m.userData.swWarden) return;
  m.userData.swWarden = true;
  const base = m.onBeforeCompile;
  const key = m.customProgramCacheKey;
  m.onBeforeCompile = (shader, renderer) => {
    base.call(m, shader, renderer);
    Object.assign(shader.uniforms, WARDEN_UNIFORMS);
    const out = patchWardenShader(shader.vertexShader, shader.fragmentShader);
    shader.vertexShader = out.vertex;
    shader.fragmentShader = out.fragment;
  };
  m.customProgramCacheKey = () => `${key.call(m)}|warden:v1`;
  m.needsUpdate = true;
}

/** 陰影用的深度材質：同一組骨頭與狀態。 */
export function wardenDepthMaterial(): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial();
  m.name = 'enemy:depth';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, WARDEN_UNIFORMS);
    shader.vertexShader = put(put(shader.vertexShader, 'void main() {', `${VERTEX_COMMON}\nvoid main() {`, 'depth'), '#include <project_vertex>', `${VERTEX_MOVE}\n#include <project_vertex>`, 'depth');
  };
  m.customProgramCacheKey = () => 'warden-depth:v1';
  return m;
}

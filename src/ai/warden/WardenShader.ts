// 守陵者的著色器與狀態貼圖（M7-14）。
//
// 每隻敵人在狀態貼圖佔一列：17 根骨頭（四元數 + 位移與縮放，各兩格）與 4 格狀態。頂點著色器用 texelFetch 取自己的骨頭，
// 所以一種敵人的一級細節只要一個 draw call，部件怎麼動都不用拆網格。第 0 列固定是「不動、沒有染色」，碎片用它。
// 受光部分沿用 world/SurfaceShader.ts（物件投影、霧量上限、世界效果的遮罩），這裡只在它後面再接一段：
//   外甲與機體的底色、頂點遮蔽、深色描邊；眼縫（由中央往外張開）、縫隙（蓄力往武器集中）、弱點（1 Hz 呼吸）、爐火；
//   精英面具的金色裂紋、低血量燒焦的布、從石板升起時的石化；細節切換與消失用抖動丟像素。
// 元素與死亡（M7-17）：狀態貼圖最後兩格是「燃燒、腐蝕、寒氣與凍結、電擊」與「命中點、冰殼厚度或死法」。沒有狀態時整段跳過；
//   燒黑與紅熱、蝕孔與往下流的酸液、霜、表面跳電、冰殼（同一份網格往外推，不多一個 draw call）；死法：燒成灰、負片、融化、冰塊。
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

/** 死法（寫進狀態貼圖；一般、弱點、近戰的外觀不變，只有骨頭的動作不同）。 */
export const DEATH_LOOK = { none: 0, thermal: 1, arc: 2, corrosive: 3, cryo: 4 } as const;
/** 冰殼往外推多少（m）。 */
export const ICE_SHELL = 0.06;

export const WARDEN_UNIFORMS = {
  uRows: { value: null as THREE.DataTexture | null },
  /** 時間、閃爍開關、布的風、細部雜訊開關（低畫質 = 0）。 */
  uWTime: { value: new THREE.Vector4(0, 1, 1, 1) },
  uWEye: { value: new THREE.Color() },
  uWWeak: { value: new THREE.Color() },
  uWEmber: { value: new THREE.Color() },
  /** 元素的發光（熱能、電弧、腐蝕、冷凍）。 */
  uWFx: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()] },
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
  (['thermal', 'arc', 'corrosive', 'cryo'] as const).forEach((r, i) => {
    const hex = roleHex(r);
    u.uWFx.value[i]!.setHex(hex).multiplyScalar(calibratedGlow(hex, 1) * glowScale);
  });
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
  /** 燃燒 0–1、腐蝕 0–1、寒氣 0–1（凍結 = 1 + 裂紋 0–1）、電擊 0–1（甲片鬆動時 + 2）。 */
  status(r: number, burn: number, corrode: number, cold: number, shock: number): void {
    this.put(r, 4, burn, corrode, cold, shock);
  }
  /** 活著：元素命中點（本地座標）、冰殼厚度 0–0.99。死亡：地面高度、身高、亂數、死法（DEATH_LOOK）+ 進度 0–0.99。 */
  mark(r: number, x: number, y: number, z: number, w: number): void {
    this.put(r, 5, x, y, z, w);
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
attribute vec4 aOut;
attribute vec2 aRow;
uniform highp sampler2D uRows;
uniform vec4 uWTime;
vec4 wTexel( int c ) { return texelFetch( uRows, ivec2( c, int( aRow.x + 0.5 ) ), 0 ); }
float wHash( vec3 p ) { return fract( sin( dot( floor( p * 40.0 + 0.5 ), vec3( 12.99, 78.23, 37.72 ) ) ) * 4375.85 ); }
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
  vec4 wS4 = wTexel( ${STATE_AT + 4} );
  vec4 wS5 = wTexel( ${STATE_AT + 5} );
  // 快要破的裝甲：甲片鬆開翹起，各晃各的。
  if ( wS4.w > 1.5 && abs( aPart.y - ${WARDEN_MAT.plate}.0 ) < 0.5 ) transformed += normal * ( 0.03 + 0.018 * sin( uWTime.x * ( 9.0 + mod( wK, 5.0 ) ) + wK * 2.1 ) );
  // 冰殼：整個外形往外推，厚薄不一（低面數的冰）。
  if ( wS4.z > 1.0 ) transformed += aOut.xyz * ( ${ICE_SHELL.toFixed(3)} * ( 0.55 + 0.9 * wHash( position ) ) * min( 1.0, wS5.w < 1.0 ? wS5.w * 1.02 : 1.0 ) );
  transformed = wTurn( wQ, transformed * wT.w ) + wT.xyz;
  if ( wS5.w >= 1.0 ) {
    float wMode = floor( wS5.w );
    float wP = wS5.w - wMode;
    if ( wMode > 2.5 && wMode < 3.5 && abs( aPart.y - ${WARDEN_MAT.mask}.0 ) > 0.5 ) {
      // 融化：由上往下垂落、攤平。
      float wM = clamp( wP * 2.2 - 0.35 * wHash( vec3( transformed.xz * 0.12, 1.0 ) ), 0.0, 1.0 );
      wM *= wM;
      transformed.y = wS5.x + 0.02 + ( transformed.y - wS5.x ) * ( 1.0 - 0.97 * wM );
      transformed.xz *= 1.0 + 0.55 * wM;
    } else if ( wMode > 1.5 && wMode < 2.5 ) {
      // 電弧：一層一層橫向錯開。
      float wSl = floor( transformed.y * 9.0 );
      transformed.x += ( wHash( vec3( wSl, floor( uWTime.x * 24.0 * uWTime.y ), 3.0 ) / 40.0 ) - 0.5 ) * 0.5 * wP;
    }
  }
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
flat varying vec4 vWS;
flat varying vec4 vWH;
varying vec3 vWL;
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
vWS = wTexel( ${STATE_AT + 4} );
vWH = wTexel( ${STATE_AT + 5} );
`;

const FRAGMENT_PARS = /* glsl */ `
flat varying vec4 vWA;
varying vec4 vWB;
flat varying vec4 vWC;
flat varying vec4 vWD;
flat varying vec4 vWE;
flat varying vec4 vWTone;
flat varying vec4 vWS;
flat varying vec4 vWH;
varying vec3 vWL;
uniform vec3 uWFx[ 4 ];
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
vec3 wFxGlow = vec3( 0.0 );
float wIce = 0.0;
float wCrack = 0.0;
`;

/** 元素狀態與死法（只在有狀態時執行）。wD = 離命中點多遠：從命中的地方往外蔓延。 */
const FRAGMENT_STATUS = /* glsl */ `
  float wMode = vWH.w >= 1.0 ? floor( vWH.w ) : 0.0;
  float wP = vWH.w - wMode;
  float wN1 = swNoise( vWL * 5.0 + 3.0 );
  float wN2 = swNoise( vWL * 13.0 + 11.0 );
  float wD = wMode > 0.5 ? 0.0 : length( vWL - vWH.xyz );
  if ( vWS.x > 0.0 ) {
    // 熱能：燒黑，黑色的表面裡有紅熱的裂紋。
    float wR = 0.2 + vWS.x * 1.7;
    float wK = smoothstep( wR, wR * 0.35, wD + ( wN1 - 0.5 ) * 0.6 ) * min( 1.0, vWS.x * 4.0 );
    wCol *= 1.0 - 0.8 * wK;
    wFxGlow += uWFx[ 0 ] * wK * ( 0.008 + 0.75 * ( 1.0 - smoothstep( 0.0, 0.05, abs( wN2 - 0.5 ) ) ) * smoothstep( 0.4, 0.6, wN1 ) * ( 0.75 + 0.25 * sin( uWTime.x * 7.0 + vWL.y * 6.0 ) ) );
  }
  if ( vWS.y > 0.0 ) {
    // 腐蝕：蝕孔越來越大、孔緣發亮，酸液順著表面往下流。
    float wR = 0.2 + vWS.y * 1.7;
    float wK = smoothstep( wR, wR * 0.35, wD + ( wN1 - 0.5 ) * 0.6 ) * min( 1.0, vWS.y * 4.0 );
    float wO = 0.7 - 0.14 * vWS.y;
    float wV = swNoise( vWL * 8.0 + 29.0 );
    float wHole = smoothstep( wO, wO + 0.05, wV ) * wK;
    float wEdge = smoothstep( wO - 0.05, wO, wV ) * ( 1.0 - smoothstep( wO, wO + 0.035, wV ) ) * wK;
    float wRun = smoothstep( 0.6, 0.7, swNoise( vec3( vWL.x * 11.0, vWL.y * 1.7 + uWTime.x * 0.7, vWL.z * 11.0 ) ) ) * wK;
    wCol = mix( wCol * mix( vec3( 1.0 ), vec3( 0.62, 0.7, 0.3 ), wK ), vec3( 0.014, 0.018, 0.006 ), max( wHole, wRun * 0.75 ) );
    wFxGlow += uWFx[ 2 ] * ( wEdge * 0.6 + wRun * 0.22 * wN2 );
  }
  if ( vWS.z > 0.0 ) {
    float wUp = inverseTransformDirection( normalize( vNormal ), viewMatrix ).y;
    if ( vWS.z <= 1.0 ) {
      // 寒氣：霜從命中處往外爬，朝上的面（肩頭）先白。
      float wCov = smoothstep( 0.0, 0.16, vWS.z * 1.5 - wD * 0.55 - wN1 * 0.45 + wUp * 0.3 - 0.08 ) * min( 1.0, vWS.z * 5.0 );
      wCol = mix( wCol, vec3( 0.62, 0.76, 0.86 ) * ( 0.75 + 0.5 * wN2 ), wCov * 0.9 );
    } else {
      // 冰殼：深藍的芯、淺色的稜面；裂紋隨剩餘時間變多。
      wIce = wMat == ${WARDEN_MAT.weak} ? 0.0 : wMode > 0.5 ? 1.0 : smoothstep( 0.0, 0.6, vWH.w );
      float wC = vWS.z - 1.0;
      float wL1 = 1.0 - smoothstep( 0.0, 0.03 + 0.03 * wC, abs( swNoise( vWL * 3.4 + 51.0 ) - 0.5 ) );
      float wL2 = 1.0 - smoothstep( 0.0, 0.05, abs( swNoise( vWL * 7.7 + 71.0 ) - 0.5 ) );
      float wCr = max( wL1 * smoothstep( 0.05, 0.3, wC ), wL2 * smoothstep( 0.45, 0.95, wC ) );
      vec3 wI = mix( vec3( 0.1, 0.27, 0.42 ), vec3( 0.55, 0.78, 0.9 ), clamp( 0.18 + 0.5 * wN1 + 0.35 * wUp, 0.0, 1.0 ) );
      wCol = mix( wCol, mix( wI, vec3( 0.93, 0.97, 1.0 ), wCr ), wIce * 0.94 );
      wFxGlow += uWFx[ 3 ] * wCr * 0.1 * wIce;
    }
  }
  float wSh = vWS.w > 1.5 ? vWS.w - 2.0 : vWS.w;
  if ( wSh > 0.0 ) {
    // 電弧：折線在表面跳（每秒 14 次；減少閃光時固定），越來越密。
    float wJ = floor( uWTime.x * 14.0 * uWTime.y );
    float wLn = 1.0 - smoothstep( 0.0, 0.055, abs( swNoise( vWL * 6.0 + wJ * 3.7 ) - 0.5 ) );
    float wG = smoothstep( 0.62 - 0.3 * wSh, 0.72 - 0.3 * wSh, swNoise( vWL * 2.6 + wJ * 5.3 ) );
    wFxGlow += uWFx[ 1 ] * wLn * wG * ( uWTime.y < 1.0 ? 0.5 : 1.1 );
  }
  if ( wMode > 0.5 ) {
    float wY = ( vWL.y - vWH.x ) / max( vWH.y, 0.1 );
    if ( wMode < 1.5 ) {
      // 燒成灰：由下往上變成灰，灰燼保持輪廓，之後從上面崩落。
      float wF = wP * 5.2 - 0.15 + ( wN1 - 0.5 ) * 0.3;
      float wA = smoothstep( wF + 0.02, wF - 0.05, wY );
      wCol = mix( wCol, vec3( 0.06, 0.055, 0.05 ) * ( 0.5 + wN2 ), wA );
      wFxGlow += uWFx[ 0 ] * ( smoothstep( 0.12, 0.0, abs( wY - wF ) ) + wA * 0.35 * smoothstep( 0.66, 0.75, wN2 ) * ( 1.0 - wP ) );
      if ( wP > 0.34 && wN1 * 0.55 + wN2 * 0.15 + ( 1.0 - wY ) * 0.3 < ( wP - 0.34 ) * 1.75 ) discard;
      if ( wMat == ${WARDEN_MAT.eye} || wMat == ${WARDEN_MAT.seam} ) wCol *= 1.0 - wA;
    } else if ( wMode < 2.5 ) {
      // 負片：亮處變黑、暗處發亮，閃一下就變成黑色剪影，一層層散掉。減少閃光時直接是剪影。
      float wNeg = wP < 0.09 && uWTime.y >= 1.0 ? 1.0 : 0.0;
      float wLum = clamp( dot( wCol, vec3( 0.2126, 0.7152, 0.0722 ) ) * 3.0, 0.0, 1.0 );
      wFxGlow += uWFx[ 1 ] * wNeg * ( 1.0 - wLum ) * 0.9;
      wCol = vec3( 0.012, 0.01, 0.018 );
      float wJ = floor( uWTime.x * 14.0 * uWTime.y );
      wFxGlow += uWFx[ 1 ] * ( 1.0 - wNeg ) * ( 1.0 - smoothstep( 0.0, 0.06, abs( swNoise( vWL * 6.0 + wJ * 3.7 ) - 0.5 ) ) ) * ( 1.0 - wP );
      if ( wP > 0.09 && fract( vWL.y * 9.0 ) * 0.5 + wN1 * 0.6 < ( wP - 0.09 ) * 2.6 ) discard;
    } else if ( wMode < 3.5 && wMat != ${WARDEN_MAT.mask} ) {
      // 融化：深色的黏液、發亮的邊。
      float wV = swNoise( vec3( vWL.x * 8.0, vWL.y * 2.0 + uWTime.x, vWL.z * 8.0 ) );
      float wK = clamp( wP * 6.0, 0.0, 1.0 );
      wCol = mix( wCol, vec3( 0.03, 0.04, 0.008 ), wK * 0.9 );
      wFxGlow += uWFx[ 2 ] * wK * ( 1.0 - smoothstep( 0.0, 0.1, abs( wV - 0.55 ) ) ) * 0.6 * ( 1.0 - wP );
    }
  }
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
  if ( vWS.x + vWS.y + vWS.z + vWS.w > 0.002 || vWH.w >= 1.0 ) { ${FRAGMENT_STATUS} }
  diffuseColor.rgb = mix( wCol, vWTone.rgb, vWTone.a );
}
`;

const FRAGMENT_FINISH = /* glsl */ `
roughnessFactor = mix( roughnessFactor, 0.16, wIce );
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
    wGlow = uWEye * ( uWLook.x * mix( 0.55, 1.0, vWD.y ) * ( 1.0 - 0.75 * wW ) + max( wBand, wNear ) ) * ( vWD.x < 0.001 ? 0.1 : mix( 1.0, vWD.x, 0.5 ) ) * wFl;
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
  // 冰殼裡的眼縫變暗；弱點照常亮（凍結時打弱點有加成）。
  if ( wMat != ${WARDEN_MAT.weak} ) wGlow *= 1.0 - 0.8 * wIce;
  totalEmissiveRadiance += wGlow + wFxGlow;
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
  // 冰殼：側面透出冷光，邊緣是亮的。
  wLit += wIce * ( vec3( 0.05, 0.13, 0.2 ) + vec3( 0.32, 0.46, 0.55 ) * wE );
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
  v = put(v, '#include <project_vertex>', `${VERTEX_MOVE}\nvWL = transformed;\n#include <project_vertex>`, 'vertex');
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
  m.customProgramCacheKey = () => `${key.call(m)}|warden:v2`;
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
  m.customProgramCacheKey = () => 'warden-depth:v2';
  return m;
}

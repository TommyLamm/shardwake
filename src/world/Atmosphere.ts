// 大氣（M7-03）：解析式高度霧。中以上的畫質使用；不需要額外的 pass，直接算在每個有霧的材質與天空裡。
//
// - 作法：霧的濃度在 fogBase 以下固定，往上以指數遞減，到 fogTop 只剩約 5%。沿視線積分有封閉解，每個像素只多幾個指令。
//   離相機 fogStart 以內不算霧，近處的敵人與掩體維持原本的對比；越遠、越低的地方越沉在霧裡，高處露出來。
// - 接法：three 內建材質的霧（ShaderChunk.fog_*）換成「原本的指數霧 + 高度霧」。參數放在一個共用的 Float32Array
//   （ATMOSPHERE_UNIFORM），所有材質的 uniform 都指向它，每畫面改一次就全部生效，不必逐一找材質。
//   濃度 0（低畫質）時走捷徑，結果與原本的指數霧相同。
// - 可讀性：敵人與敵方預警的總霧量有上限（FOG_CAP）。物件表面（SurfaceShader）用 swUv.x 判斷；其他材質呼叫 capFog(material)。
// - 室內（相機所在位置的開闊度低）自動降低霧底色的比重、提高光束對比。
import * as THREE from 'three';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import type { QualityPreset } from '@/core/quality';
import { DAYLIGHT_LOOK, type LookAtmosphere, type LookSky } from '@/world/LookProfile';
import { skyDirection } from '@/world/skyDirection';

export interface AtmosphereConfig extends LookAtmosphere {
  /** 高度霧的整體強度（調參面板；0 = 關）。 */
  fogAmount: number;
  /** 高度霧最多蓋掉多少（遠處仍留一點輪廓）。 */
  fogMax: number;
  /** 敵人與敵方預警的霧量上限。 */
  fogCap: number;
  /** 敵人與敵方預警吃到的高度霧比例。 */
  fogObject: number;
  /** 室內判斷：開闊度低於 indoorOpen 視為室內，高於 outdoorOpen 視為室外，中間漸變；回應時間（s）。 */
  indoorOpen: number;
  outdoorOpen: number;
  indoorTime: number;
  /** 室內：霧濃度與霧底色的倍率、光束強度的倍率。 */
  indoorFog: number;
  indoorBeam: number;
  /** 除錯：只看高度霧的霧量。 */
  showFog: boolean;
}

export const ATMOSPHERE_CONFIG: AtmosphereConfig = {
  ...DAYLIGHT_LOOK.atmosphere,
  fogAmount: 1,
  fogMax: 0.9,
  fogCap: 0.4,
  fogObject: 0.3,
  indoorOpen: 0.3,
  outdoorOpen: 0.5,
  indoorTime: 0.8,
  indoorFog: 0.6,
  indoorBeam: 1.5,
  showFog: false,
};

/**
 * 全部材質共用的參數（5 個 vec4）：
 *   [0] 霧底高度、1 / 遞減高度、濃度（0 = 關）、最大霧量
 *   [1] 散射色 rgb、起始距離
 *   [2] 太陽方向 xyz、敵人的霧量上限
 *   [3] 朝向太陽時加上的顏色 rgb、除錯（1 = 只看霧量）
 *   [4] 敵人與敵方預警吃到的高度霧比例、（未使用）
 */
export const ATMOSPHERE_UNIFORM = new Float32Array(20);
ATMOSPHERE_UNIFORM[11] = 1;

/** 霧頂的剩餘濃度 e^-3 ≈ 5%。 */
const TOP_FALLOFF = 3;

/** 高度霧的 GLSL：swHeightFog(相機到這一點的世界向量, 相機高度) = (霧色, 霧量)。 */
export const HEIGHT_FOG_GLSL = /* glsl */ `
uniform vec4 swAtmo[ 5 ];
float swFogIntegral( float h ) {
  return h > 0.0 ? ( 1.0 - exp( - h * swAtmo[ 0 ].y ) ) / swAtmo[ 0 ].y : h;
}
vec4 swHeightFog( vec3 ray, float camY ) {
  if ( swAtmo[ 0 ].z <= 0.0 ) return vec4( 0.0 );
  float len = max( length( ray ), 1e-3 );
  float used = max( len - swAtmo[ 1 ].w, 0.0 );
  float h1 = camY + ray.y - swAtmo[ 0 ].x;
  float h0 = h1 - ray.y * used / len;
  float dh = h1 - h0;
  float mean = abs( dh ) < 0.02 ? ( h1 > 0.0 ? exp( - h1 * swAtmo[ 0 ].y ) : 1.0 ) : ( swFogIntegral( h1 ) - swFogIntegral( h0 ) ) / dh;
  float amount = ( 1.0 - exp( - swAtmo[ 0 ].z * used * mean ) ) * swAtmo[ 0 ].w;
  float toSun = max( dot( ray / len, swAtmo[ 2 ].xyz ), 0.0 );
  toSun *= toSun;
  return vec4( swAtmo[ 1 ].rgb + swAtmo[ 3 ].rgb * toSun * toSun, amount );
}
`;

const FOG_PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vSwRay;
#endif
`;

// mvPosition 是相機座標；乘上 viewMatrix 的轉置（= 反旋轉）就是相機到頂點的世界向量。
const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
  vSwRay = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;
#endif
`;

const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vSwRay;
  ${HEIGHT_FOG_GLSL}
#endif
`;

// SW_HEIGHT_FOG_ONLY：遠景巨構自己做指數霧的顏色，只疊高度霧。SW_FOG_CAP：霧量上限（敵人與敵方預警）。
const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  #ifdef SW_HEIGHT_FOG_ONLY
    float fogFactor = 0.0;
  #elif defined( FOG_EXP2 )
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  vec4 swHaze = swHeightFog( vSwRay, cameraPosition.y );
  #ifdef SW_FOG_CAP
    // 敵人與敵方預警只吃一部分高度霧：深色的輪廓不會被霧提亮、融進背景。
    if ( SW_FOG_CAP < 0.999 ) swHaze.a *= swAtmo[ 4 ].x;
    float swFogTotal = 1.0 - ( 1.0 - fogFactor ) * ( 1.0 - swHaze.a );
    float swFogKeep = SW_FOG_CAP;
    float swFogScale = swFogTotal > swFogKeep ? swFogKeep / swFogTotal : 1.0;
    fogFactor *= swFogScale;
    swHaze.a *= swFogScale;
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, swHaze.rgb, swHaze.a );
  if ( swAtmo[ 3 ].w > 0.5 ) gl_FragColor.rgb = vec3( swHaze.a );
#endif
`;

let installed = false;

/** 把高度霧接進 three 的霧（模組載入時執行一次；要在任何材質編譯之前）。 */
export function installHeightFog(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
  chunk.fog_pars_vertex += FOG_PARS_VERTEX;
  chunk.fog_vertex += FOG_VERTEX;
  chunk.fog_pars_fragment += FOG_PARS_FRAGMENT;
  chunk.fog_fragment = FOG_FRAGMENT;
  // uniform 複製時，Float32Array 以參考傳遞（不是 three 的物件，也不是一般陣列），所以每個材質都指向同一份資料。
  (THREE.UniformsLib.fog as unknown as Record<string, THREE.IUniform>).swAtmo = { value: ATMOSPHERE_UNIFORM };
  for (const lib of Object.values(THREE.ShaderLib) as { uniforms?: Record<string, THREE.IUniform> }[]) {
    if (lib.uniforms?.fogColor) lib.uniforms.swAtmo = { value: ATMOSPHERE_UNIFORM };
  }
}
installHeightFog();

/** 這個材質的霧量有上限（敵人、Boss、敵方預警）；建立材質後、第一次編譯前呼叫。 */
export function capFog<T extends THREE.Material>(material: T): T {
  material.defines = { ...material.defines, SW_FOG_CAP: 'swAtmo[ 2 ].w' };
  return material;
}

/** 高度 h（相對霧底）以下的濃度積分（與 GLSL 相同）。 */
function fogIntegral(h: number, k: number): number {
  return h > 0 ? (1 - Math.exp(-h * k)) / k : h;
}

/** 高度霧的霧量（純函式，與著色器相同；驗證與測試用）：相機高度 y0、目標高度 y1、直線距離 distance。 */
export function heightFogAmount(a: Readonly<LookAtmosphere>, y0: number, y1: number, distance: number, max = ATMOSPHERE_CONFIG.fogMax): number {
  if (!(a.fogDensity > 0)) return 0;
  const k = TOP_FALLOFF / Math.max(0.5, a.fogTop - a.fogBase);
  const used = Math.max(0, distance - a.fogStart);
  const h1 = y1 - a.fogBase;
  const h0 = h1 - ((y1 - y0) * used) / Math.max(1e-3, distance);
  const dh = h1 - h0;
  const mean = Math.abs(dh) < 0.02 ? (h1 > 0 ? Math.exp(-h1 * k) : 1) : (fogIntegral(h1, k) - fogIntegral(h0, k)) / dh;
  return (1 - Math.exp(-a.fogDensity * used * mean)) * max;
}

/** 指數霧（FogExp2）的霧量。 */
export function expFogAmount(density: number, distance: number): number {
  return 1 - Math.exp(-((density * distance) ** 2));
}

/** 指數霧與高度霧合起來的霧量（敵人在同一個高度平視，最壞情況 = 貼著霧底）。 */
export function totalFogAmount(sky: Pick<LookSky, 'fogDensity'>, a: Readonly<LookAtmosphere>, distance: number, y = a.fogBase): number {
  return 1 - (1 - expFogAmount(sky.fogDensity, distance)) * (1 - heightFogAmount(a, y, y, distance));
}

const _c = new THREE.Color();

export interface AtmosphereOptions {
  camera: THREE.Camera;
  /** 方向光（方位、仰角、顏色、強度）；與恆星光盤同一個來源。 */
  sun: { readonly sunAzimuth: number; readonly sunElevation: number; readonly sunColor: number };
  /** 某個位置的開闊度（0 = 被包住、1 = 四周無遮蔽）；沒有資料時回傳 1。 */
  openness?: (p: Readonly<THREE.Vector3>) => number;
  config?: AtmosphereConfig;
}

export class Atmosphere implements GameSystem {
  readonly name = 'atmosphere';
  readonly order = SystemOrder.fx;
  readonly config: AtmosphereConfig;
  /** 太陽方向（從場景指向太陽，單位向量）。 */
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  /** 0 = 室外、1 = 室內（平滑後）。 */
  indoor = 0;
  /** 目前畫質有沒有高度霧。 */
  enabled = false;
  private settled = false;

  constructor(private readonly options: AtmosphereOptions) {
    this.config = options.config ?? ATMOSPHERE_CONFIG;
    this.apply();
  }

  applyQuality(q: Pick<QualityPreset, 'volumetric'>): void {
    this.enabled = q.volumetric !== 'off';
    this.apply();
  }

  /** 光束的強度倍率（色調檔 × 室內加強）。 */
  get beamStrength(): number {
    return this.config.beamStrength * (1 + (this.config.indoorBeam - 1) * this.indoor);
  }

  /** 換關卡後的第一個畫面直接用目標值，不從前一個關卡漸變。 */
  resetIndoor(): void {
    this.settled = false;
  }

  /** 把設定寫進共用的 uniform（切換色調檔、畫質、調參面板）。 */
  apply(): void {
    const c = this.config;
    const u = ATMOSPHERE_UNIFORM;
    skyDirection(this.options.sun.sunAzimuth, this.options.sun.sunElevation, this.sunDir);
    const fog = 1 + (c.indoorFog - 1) * this.indoor;
    u[0] = c.fogBase;
    u[1] = TOP_FALLOFF / Math.max(0.5, c.fogTop - c.fogBase);
    u[2] = this.enabled ? Math.max(0, c.fogDensity * c.fogAmount * fog) : 0;
    u[3] = c.fogMax;
    _c.setHex(c.scatterColor).multiplyScalar(c.scatterLevel * fog);
    u[4] = _c.r;
    u[5] = _c.g;
    u[6] = _c.b;
    u[7] = Math.max(0, c.fogStart);
    u[8] = this.sunDir.x;
    u[9] = this.sunDir.y;
    u[10] = this.sunDir.z;
    u[11] = this.enabled ? c.fogCap : 1;
    _c.setHex(this.options.sun.sunColor).multiplyScalar(c.sunBoost);
    u[12] = _c.r;
    u[13] = _c.g;
    u[14] = _c.b;
    u[16] = c.fogObject;
    u[15] = this.enabled && c.showFog ? 1 : 0;
  }

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    const c = this.config;
    const open = this.options.openness?.(this.options.camera.position) ?? 1;
    const target = 1 - Math.min(1, Math.max(0, (open - c.indoorOpen) / Math.max(1e-3, c.outdoorOpen - c.indoorOpen)));
    this.indoor = this.settled ? this.indoor + (target - this.indoor) * (1 - Math.exp(-Math.max(0, frame.dt) / Math.max(0.01, c.indoorTime))) : target;
    this.settled = true;
    this.apply();
  }
}

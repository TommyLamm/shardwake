// 天空與霧（M1-09；M2-00 起顏色來自色調檔；M7-08 改版）：一個跟著相機的天空球 + 星點（只在夜間顯示）+ 指數霧。
// - 天空球的著色器在 skyShader.ts：漸層、碎晶環、氣態巨星、極光、兩層雲、雲海、恆星與日冕，強度 0 時跳過。
// - 天空球與星點輸出 z = w（畫在遠裁切面上），最後畫（renderOrder 大），被遮住的像素由深度測試略過。
// - 遠景（神像、高樓、碎晶、裂紋）是網格，由 world/vista 負責，共用這裡的漸層 uniform 算大氣的顏色。
// - generateStars() 是純函式（固定種子，可測試、結果可重現）。
import * as THREE from 'three';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import { LIGHTING_CONFIG } from '@/world/Lighting';
import { ATMOSPHERE_UNIFORM } from '@/world/Atmosphere';
import { DAYLIGHT_LOOK, type LookSky } from '@/world/LookProfile';
import { skyDirection } from '@/world/skyDirection';
import { SKY_FRAGMENT, SKY_VERTEX } from '@/world/skyShader';

const _worldUp = new THREE.Vector3(0, 1, 0);

/** 天空設定 = 色調檔的天空欄位（LookSky）+ 星點數量與種子（幾何，不隨色調檔改變）。 */
export interface SkyConfig extends LookSky {
  starCount: number;
  seed: number;
}

export const SKY_CONFIG: SkyConfig = {
  // 顏色、霧、遠景、恆星光盤、氣態巨星與碎片帶來自「晴空」色調檔（M2-00）；切換色調檔時由 LookController 改寫。
  ...DAYLIGHT_LOOK.sky,
  starCount: 1600,
  seed: 0x5ca1ab1e,
};

export { skyDirection };

/** 碎片帶所在大圓的法線：升交點在 azimuth 方向的地平線上，對地平線傾斜 tilt 度。 */
export function beltNormal(azimuthDeg: number, tiltDeg: number, out: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 {
  const node = skyDirection(azimuthDeg, 0, new THREE.Vector3());
  const across = skyDirection(azimuthDeg + 90, 0, new THREE.Vector3());
  const t = THREE.MathUtils.degToRad(tiltDeg);
  const inPlane = across.multiplyScalar(Math.cos(t)).add(new THREE.Vector3(0, Math.sin(t), 0));
  return out.crossVectors(node, inPlane).normalize();
}

/** 碎晶環缺口的中心（環面上的單位方向）：環離巨星最近的那一點，再往旁邊挪半個巨星，缺口才不會整個躲在巨星後面。 */
export function beltGapDir(cfg: Pick<LookSky, 'beltAzimuth' | 'beltTilt' | 'planetAzimuth' | 'planetElevation' | 'planetRadius'>, out: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 {
  const n = beltNormal(cfg.beltAzimuth, cfg.beltTilt, new THREE.Vector3());
  skyDirection(cfg.planetAzimuth, cfg.planetElevation, out);
  out.addScaledVector(n, -out.dot(n)).normalize();
  // 往升高的一側挪。
  const side = new THREE.Vector3().crossVectors(n, out);
  if (side.y < 0) side.negate();
  const a = THREE.MathUtils.degToRad(cfg.planetRadius * 0.9);
  return out.multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)).normalize();
}

export interface StarData {
  /** 單位方向（xyz 攤平）。 */
  dirs: Float32Array;
  /** 大小倍率 0.5–1.5。 */
  sizes: Float32Array;
  /** 亮度 0.2–1，少數亮星 > 1。 */
  brightness: Float32Array;
  /** 閃爍相位。 */
  phase: Float32Array;
}

/** 產生星點（上半球為主，最低到地平線下 5°）。 */
export function generateStars(count: number, seed: number): StarData {
  const rng = new Rng(seed);
  const n = Math.max(0, Math.floor(count));
  const dirs = new Float32Array(n * 3);
  const sizes = new Float32Array(n);
  const brightness = new Float32Array(n);
  const phase = new Float32Array(n);
  const minY = Math.sin((-5 * Math.PI) / 180);
  for (let i = 0; i < n; i++) {
    // 均勻分布在球帶 y ∈ [minY, 1]。
    const y = minY + (1 - minY) * rng.float();
    const a = rng.float() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    dirs[i * 3] = Math.cos(a) * r;
    dirs[i * 3 + 1] = y;
    dirs[i * 3 + 2] = Math.sin(a) * r;
    const t = rng.float();
    sizes[i] = 0.5 + t * t;
    brightness[i] = rng.float() < 0.04 ? 1.2 + rng.float() * 1.2 : 0.2 + rng.float() * 0.8;
    phase[i] = rng.float() * Math.PI * 2;
  }
  return { dirs, sizes, brightness, phase };
}

const STAR_VERTEX = /* glsl */ `
attribute float aSize;
attribute float aBright;
attribute float aPhase;
uniform float uSize;
uniform float uTime;
uniform float uTwinkle;
uniform float uPixelRatio;
varying float vBright;
void main() {
  vBright = aBright * (1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * (1.3 + aPhase) + aPhase * 7.0)));
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position * 400.0, 1.0);
  gl_Position = p.xyww;
  gl_PointSize = max(1.0, uSize * aSize * uPixelRatio);
}
`;

const STAR_FRAGMENT = /* glsl */ `
uniform float uBrightness;
varying float vBright;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(c));
  vec3 col = vec3(0.75, 0.85, 1.0) * vBright * uBrightness * a;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export interface SkyOptions {
  scene: THREE.Scene;
  camera: THREE.Camera;
  config?: SkyConfig;
  /** 方向光的方位與仰角（恆星光盤畫在同一個方向）；省略時用 LIGHTING_CONFIG。 */
  sun?: { readonly sunAzimuth: number; readonly sunElevation: number; readonly sunColor: number };
  /** 像素比（星點大小），預設 1。 */
  getPixelRatio?: () => number;
  /** 場景緩衝的高度（像素）：環與裂紋的邊緣依一個像素的張角柔化；預設 1080。 */
  getRenderHeight?: () => number;
}

export class Sky implements GameSystem {
  readonly name = 'sky';
  readonly order = SystemOrder.fx;
  readonly config: SkyConfig;
  /** 跟著相機的群組（天空球、星點）。 */
  readonly follow = new THREE.Group();
  readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly stars: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly stats: { stars: number };
  private readonly fog: THREE.FogExp2;
  private time = 0;
  /** 雲已經飄了多遠（uv）：依 cloudSpeed 累加，換色調檔時雲不會跳位置。 */
  private readonly drift = new THREE.Vector2();
  /** 全域發光倍率（色調檔；遠景的燈與窗也乘它）。 */
  glowScale = 1;
  /** 雲與巨星的動態停住（減少動態）。 */
  still = false;
  /** 巨星抬高幾度（Vista 依關卡設定）：任務地圖的神像看起來比較高，巨星跟著抬到神像背後，從牆內也看得到。 */
  planetLift = 0;

  constructor(private readonly options: SkyOptions) {
    const cfg = (this.config = options.config ?? SKY_CONFIG);
    this.follow.name = 'sky:follow';
    const domeMat = new THREE.ShaderMaterial({
      name: 'sky:dome',
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() },
        uBand: { value: new THREE.Color() },
        uPower: { value: 1 },
        uBandStrength: { value: 0 },
        uBandSharpness: { value: 1 },
        uIntensity: { value: 1 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
        uSunCos: { value: 1 },
        uSunDisc: { value: 0 },
        uSunGlow: { value: 0 },
        uSunGlowPower: { value: 8 },
        uPlanetDir: { value: new THREE.Vector3(0, 0, -1) },
        uPlanetRight: { value: new THREE.Vector3(1, 0, 0) },
        uPlanetUp: { value: new THREE.Vector3(0, 1, 0) },
        uPlanetSin: { value: 0.2 },
        uPlanetA: { value: new THREE.Color() },
        uPlanetB: { value: new THREE.Color() },
        uPlanetStrength: { value: 0 },
        uPlanetBands: { value: 8 },
        uPlanetHaze: { value: 0 },
        uBeltNormal: { value: new THREE.Vector3(0, 1, 0) },
        uBeltColor: { value: new THREE.Color() },
        uBeltStrength: { value: 0 },
        uBeltSin: { value: 0.05 },
        uBeltSparkle: { value: 0 },
        uBeltGap: { value: new THREE.Vector3(1, 0, 0) },
        uBeltGapHalf: { value: 0.3 },
        uPlanetFx: { value: new THREE.Vector4() },
        uCloudCover: { value: 0 },
        uCloudSoft: { value: 0.3 },
        uCloudScale: { value: 1 },
        uCloudColor: { value: new THREE.Color() },
        uCloudShade: { value: new THREE.Color() },
        uCloudOffset: { value: this.drift },
        uCirrus: { value: 0 },
        uSea: { value: new THREE.Vector4(0, 90, 0.0042, 0) },
        uSeaColor: { value: new THREE.Color() },
        uSeaShade: { value: new THREE.Color() },
        uAurora: { value: 0 },
        uAuroraA: { value: new THREE.Color() },
        uAuroraB: { value: new THREE.Color() },
        uTime: { value: 0 },
        uDetail: { value: 2 },
        uPx: { value: 0.001 },
        swAtmo: { value: ATMOSPHERE_UNIFORM },
      },
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), domeMat);
    this.dome.name = 'sky:dome';
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 1000;

    const starData = generateStars(cfg.starCount, cfg.seed);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(starData.dirs, 3));
    sg.setAttribute('aSize', new THREE.BufferAttribute(starData.sizes, 1));
    sg.setAttribute('aBright', new THREE.BufferAttribute(starData.brightness, 1));
    sg.setAttribute('aPhase', new THREE.BufferAttribute(starData.phase, 1));
    const starMat = new THREE.ShaderMaterial({
      name: 'sky:stars',
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      uniforms: {
        uSize: { value: 2 },
        uTime: { value: 0 },
        uTwinkle: { value: 0 },
        uPixelRatio: { value: 1 },
        uBrightness: { value: 1 },
      },
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: false,
    });
    this.stars = new THREE.Points(sg, starMat);
    this.stars.name = 'sky:stars';
    this.stars.frustumCulled = false;
    this.stars.renderOrder = 1001;
    this.follow.add(this.dome, this.stars);

    this.stats = { stars: starData.sizes.length };

    this.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);
    options.scene.add(this.follow);
    this.apply();
  }

  /** 把設定套用到 uniform、霧、剪影顏色（調參面板 onChange 呼叫；每畫面也會更新便宜的部分）。 */
  apply(): void {
    const cfg = this.config;
    const u = this.dome.material.uniforms;
    (u.uZenith!.value as THREE.Color).setHex(cfg.zenith);
    (u.uHorizon!.value as THREE.Color).setHex(cfg.horizon);
    (u.uGround!.value as THREE.Color).setHex(cfg.ground);
    (u.uBand!.value as THREE.Color).setHex(cfg.bandColor);
    u.uPower!.value = cfg.gradientPower;
    u.uBandStrength!.value = cfg.bandStrength;
    u.uBandSharpness!.value = cfg.bandSharpness;
    u.uIntensity!.value = cfg.intensity;
    const sun = this.options.sun ?? LIGHTING_CONFIG;
    skyDirection(sun.sunAzimuth, sun.sunElevation, u.uSunDir!.value as THREE.Vector3);
    (u.uSunColor!.value as THREE.Color).setHex(sun.sunColor);
    u.uSunCos!.value = Math.cos(THREE.MathUtils.degToRad(cfg.sunDiscSize));
    u.uSunDisc!.value = cfg.sunDiscIntensity;
    u.uSunGlow!.value = cfg.sunGlow;
    u.uSunGlowPower!.value = cfg.sunGlowPower;
    // 日蝕時巨星要正好擋住太陽，不抬高。
    const lift = cfg.planetCorona > 0 ? 0 : this.planetLift;
    const pd = skyDirection(cfg.planetAzimuth, Math.min(70, cfg.planetElevation + lift), u.uPlanetDir!.value as THREE.Vector3);
    const right = (u.uPlanetRight!.value as THREE.Vector3).crossVectors(pd, _worldUp);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    (u.uPlanetUp!.value as THREE.Vector3).crossVectors(right, pd).normalize();
    u.uPlanetSin!.value = Math.sin(THREE.MathUtils.degToRad(cfg.planetRadius));
    (u.uPlanetA!.value as THREE.Color).setHex(cfg.planetColorA);
    (u.uPlanetB!.value as THREE.Color).setHex(cfg.planetColorB);
    u.uPlanetStrength!.value = cfg.planetStrength;
    u.uPlanetBands!.value = cfg.planetBands;
    u.uPlanetHaze!.value = cfg.planetHaze;
    beltNormal(cfg.beltAzimuth, cfg.beltTilt, u.uBeltNormal!.value as THREE.Vector3);
    (u.uBeltColor!.value as THREE.Color).setHex(cfg.beltColor);
    u.uBeltStrength!.value = cfg.beltStrength;
    u.uBeltSin!.value = Math.sin(THREE.MathUtils.degToRad(cfg.beltWidth));
    u.uBeltSparkle!.value = cfg.beltSparkle;
    u.uCloudCover!.value = cfg.cloudCover;
    u.uCloudSoft!.value = Math.max(0.02, cfg.cloudSoftness);
    u.uCloudScale!.value = cfg.cloudScale;
    (u.uCloudColor!.value as THREE.Color).setHex(cfg.cloudColor);
    (u.uCloudShade!.value as THREE.Color).setHex(cfg.cloudShade);
    (u.uPlanetFx!.value as THREE.Vector4).set(cfg.planetPhase, cfg.planetStorm, cfg.planetRim, cfg.planetCorona);
    beltGapDir(lift ? { ...cfg, planetElevation: cfg.planetElevation + lift } : cfg, u.uBeltGap!.value as THREE.Vector3);
    u.uBeltGapHalf!.value = THREE.MathUtils.degToRad(Math.max(0.1, cfg.beltGap));
    u.uCirrus!.value = cfg.cirrusCover;
    (u.uSea!.value as THREE.Vector4).x = cfg.seaCover;
    (u.uSeaColor!.value as THREE.Color).setHex(cfg.seaColor);
    (u.uSeaShade!.value as THREE.Color).setHex(cfg.seaShadeColor);
    u.uAurora!.value = cfg.auroraStrength;
    (u.uAuroraA!.value as THREE.Color).setHex(cfg.auroraColorA);
    (u.uAuroraB!.value as THREE.Color).setHex(cfg.auroraColorB);
    const su = this.stars.material.uniforms;
    su.uSize!.value = cfg.starSize;
    su.uTwinkle!.value = cfg.starTwinkle;
    su.uBrightness!.value = cfg.starBrightness;
    // 星點只在亮度 > 0 時畫（晴空隱藏，不佔 draw call）。
    this.stars.visible = cfg.starBrightness > 0;
    this.fog.color.setHex(cfg.fogColor);
    this.fog.density = cfg.fogDensity;
    const scene = this.options.scene;
    scene.fog = this.fog;
    if (!(scene.background instanceof THREE.Color)) scene.background = new THREE.Color();
    (scene.background as THREE.Color).setHex(cfg.horizon).multiplyScalar(cfg.intensity);
  }

  /** 天空著色器的細節（0 低、1 中、2 高、3 極致）。 */
  setDetail(level: number): void {
    this.dome.material.uniforms.uDetail!.value = level;
  }

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    this.time += frame.realDt;
    this.follow.position.copy(this.options.camera.position);
    const su = this.stars.material.uniforms;
    su.uTime!.value = this.time % 1000;
    const u = this.dome.material.uniforms;
    if (!this.still) {
      // 和地上的雲影（FarShadow）同一個風向。
      const step = frame.realDt * this.config.cloudSpeed;
      this.drift.set((this.drift.x + step * 0.86) % 1000, (this.drift.y + step * 0.51) % 1000);
      u.uTime!.value = this.time % 3600;
    }
    const cam = this.options.camera as THREE.PerspectiveCamera;
    u.uPx!.value = THREE.MathUtils.degToRad(cam.isPerspectiveCamera ? cam.fov : 75) / Math.max(120, this.options.getRenderHeight?.() ?? 1080);
    su.uPixelRatio!.value = this.options.getPixelRatio?.() ?? 1;
  }

  /** 所有材質（預熱用）。 */
  materials(): THREE.Material[] {
    return [this.dome.material, this.stars.material];
  }

  dispose(): void {
    this.follow.removeFromParent();
    for (const o of [this.dome, this.stars]) {
      o.geometry.dispose();
      o.material.dispose();
    }
    if (this.options.scene.fog === this.fog) this.options.scene.fog = null;
  }
}

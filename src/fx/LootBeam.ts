// 掉落物的稀有度光柱與地面光圈（M2-03）：兩個網格共用一份實例化四邊形（InstancedBufferGeometry），各一個 draw call，
// 不論地上有幾個掉落物。每個掉落物占一個槽位（位置、顏色、高度、寬度、出現時間、光圈半徑）。
//
// 明亮場景的可讀性（M2-00 的規則）：
// - 光柱由內到外三層：細的發光芯（稀有度色 × 定標強度，亮度 ≥ Bloom 閾值 × 2，會 Bloom 出同色的光暈）、
//   飽和的「色帶」（亮度低於 Bloom 閾值，經色調映射後仍保留色相——只靠高強度的芯會被映射成偏白，藍與紫分不出來）、
//   最外圈的深色外緣（正常混合，白牆與天空前也有輪廓）。普通（灰白）靠深色外緣在白牆前顯形。
// - 地面光圈：發光環 + 內外兩圈深色描邊，中間淡淡的色帶填色；稀有度越高半徑越大、外擴的波紋越明顯。
// - 稀有度越高，光柱越高、越寬、芯的流動條紋越快越密（色盲時也能從高度與條紋分辨，形狀標記另見 M5-07）。
// - 遠處淡出（fadeNear → fadeFar），最小螢幕寬度 minAngular 讓遠處的光柱不會細到消失；太近（站在上面）時淡出，不遮畫面。
// 著色器在建構時就加入場景（預熱編譯）；切換顯示或稀有度只改實例屬性，不會重新編譯。
import * as THREE from 'three';
import { GLSL_CULL, InstancedAttributes, createQuadGeometry } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';

export interface LootBeamConfig {
  /** 各稀有度階級（0 普通 … 5 原型）的光柱高度（m）。 */
  heights: number[];
  /** 各階級的光柱寬度（半寬，m）。 */
  widths: number[];
  /** 各階級的地面光圈半徑（m）。 */
  ringRadii: number[];
  /** 發光芯的亮度目標倍率（× GLOW_TARGET = 1.76；≥ 1 才符合「≥ Bloom 閾值 × 2」）。 */
  coreGlow: number;
  /** 色帶的亮度（線性；低於 Bloom 閾值 0.8，保留色相）。 */
  bodyLuminance: number;
  /** 芯與色帶占寬度的比例（0..1）。 */
  coreFrac: number;
  bodyFrac: number;
  /** 深色外緣的不透明度與顏色（sRGB hex）。 */
  rimAlpha: number;
  rimColor: number;
  /** 遠處淡出的距離（m）。 */
  fadeNear: number;
  fadeFar: number;
  /** 最小螢幕寬度（弧度，半寬 = max(寬度, 距離 × minAngular)）。 */
  minAngular: number;
  /** 太近時淡出（水平距離 m：near 以內看不到、far 以外完整）。 */
  nearFadeFrom: number;
  nearFadeTo: number;
  /** 長出的時間（s）。 */
  growTime: number;
  /** 光圈中央的稀有度形狀（M5-07 無障礙設定；0 = 關）：圓環、三角、菱形、五邊形、星形、六邊形，與介面的形狀標記相同。 */
  shapes: number;
}

export const LOOT_BEAM_CONFIG: LootBeamConfig = {
  heights: [1.4, 2.2, 3.2, 4.6, 6.4, 8.4],
  widths: [0.07, 0.08, 0.095, 0.11, 0.13, 0.15],
  ringRadii: [0.42, 0.48, 0.55, 0.64, 0.74, 0.84],
  coreGlow: 1.15,
  bodyLuminance: 0.32,
  coreFrac: 0.28,
  bodyFrac: 0.68,
  rimAlpha: 0.85,
  rimColor: 0x0b1118,
  fadeNear: 55,
  fadeFar: 85,
  minAngular: 0.0035,
  nearFadeFrom: 1.1,
  nearFadeTo: 3.2,
  growTime: 0.45,
  shapes: 0,
};

/** 各階級的值（超出範圍時取最後一個）。 */
export function tierValue(list: readonly number[], tier: number): number {
  if (list.length === 0) return 0;
  return list[Math.min(list.length - 1, Math.max(0, Math.floor(tier)))]!;
}

const _lin = new THREE.Color();

/** 稀有度色的發光芯（線性 HDR）：亮度 = GLOW_TARGET × coreGlow。 */
export function beamHotColor(hex: string | number, cfg: Readonly<LootBeamConfig> = LOOT_BEAM_CONFIG, out = new THREE.Color()): THREE.Color {
  _lin.set(hex);
  const k = calibratedGlow(_lin.getHex(), 0, GLOW_TARGET * cfg.coreGlow);
  return out.copy(_lin).multiplyScalar(k);
}

/** 色帶顏色（線性）：亮度固定為 bodyLuminance（色相與飽和度不變）。 */
export function beamBodyColor(hex: string | number, cfg: Readonly<LootBeamConfig> = LOOT_BEAM_CONFIG, out = new THREE.Color()): THREE.Color {
  _lin.set(hex);
  const l = 0.2126 * _lin.r + 0.7152 * _lin.g + 0.0722 * _lin.b;
  return out.copy(_lin).multiplyScalar(l > 1e-4 ? cfg.bodyLuminance / l : 1);
}

const beamVertex = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iHot;
attribute vec3 iBody;
attribute vec4 iParams; // 高度、半寬、出現時間、光柱不透明度（0 = 隱藏）
attribute vec4 iRing;   // 光圈半徑、光圈不透明度、稀有度階級、未用
uniform float uTime;
uniform float uGrow;
uniform float uFadeNear;
uniform float uFadeFar;
uniform float uMinAngular;
uniform vec2 uNearFade;
varying vec2 vUv;
varying vec3 vHot;
varying vec3 vBody;
varying float vAlpha;
varying float vTier;
varying float vHeight;
void main() {
  float a = iParams.w;
  if (a <= 0.001) { ${GLSL_CULL} }
  vec3 toCam = cameraPosition - iPos;
  float dist = length(toCam);
  float distXZ = length(toCam.xz);
  float fade = (1.0 - smoothstep(uFadeNear, uFadeFar, dist)) * smoothstep(uNearFade.x, uNearFade.y, distXZ);
  vAlpha = a * fade;
  if (vAlpha <= 0.002) { ${GLSL_CULL} }
  float g = clamp((uTime - iParams.z) / max(uGrow, 1e-3), 0.0, 1.0);
  g = g * g * (3.0 - 2.0 * g);
  vec3 side = distXZ > 1e-4 ? vec3(toCam.z, 0.0, -toCam.x) / distXZ : vec3(1.0, 0.0, 0.0);
  float w = max(iParams.y, dist * uMinAngular);
  float h = iParams.x * g;
  float y01 = position.y * 0.5 + 0.5;
  vec3 world = iPos + side * (position.x * w) + vec3(0.0, y01 * h, 0.0);
  vUv = vec2(position.x, y01);
  vHot = iHot;
  vBody = iBody;
  vTier = iRing.z;
  vHeight = h;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const beamFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uRimColor;
uniform float uRimAlpha;
uniform float uCore;
uniform float uBody;
varying vec2 vUv;
varying vec3 vHot;
varying vec3 vBody;
varying float vAlpha;
varying float vTier;
varying float vHeight;
void main() {
  float u = abs(vUv.x);
  float y = vUv.y;
  float vertical = (1.0 - smoothstep(0.42, 1.0, y)) * smoothstep(0.0, 0.03, y);
  // 芯的流動條紋：稀有度越高越密越快（亮度只往上加，維持 ≥ 定標下限）。
  float freq = 1.1 + vTier * 0.35;
  float stripes = 0.5 + 0.5 * sin((y * vHeight * freq - uTime * (1.2 + vTier * 0.45)) * 6.2831853);
  float core = 1.0 - smoothstep(uCore * 0.7, uCore, u);
  float body = 1.0 - smoothstep(uBody * 0.88, uBody, u);
  float rim = 1.0 - smoothstep(0.82, 1.0, u);
  vec3 col = uRimColor;
  float a = rim * uRimAlpha;
  col = mix(col, vBody, body);
  a = max(a, body * 0.92);
  col = mix(col, vHot * (1.0 + 0.35 * stripes), core);
  a = max(a, core);
  a *= vertical * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
}
`;

const ringVertex = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iHot;
attribute vec3 iBody;
attribute vec4 iParams;
attribute vec4 iRing;
uniform float uFadeNear;
uniform float uFadeFar;
varying vec2 vUv;
varying vec3 vHot;
varying vec3 vBody;
varying float vAlpha;
varying float vTier;
void main() {
  float a = iRing.y;
  if (a <= 0.001) { ${GLSL_CULL} }
  float dist = length(cameraPosition - iPos);
  vAlpha = a * (1.0 - smoothstep(uFadeNear * 0.5, uFadeFar * 0.5, dist));
  if (vAlpha <= 0.002) { ${GLSL_CULL} }
  vec3 world = iPos + vec3(position.x * iRing.x, 0.025, position.y * iRing.x);
  vUv = position.xy;
  vHot = iHot;
  vBody = iBody;
  vTier = iRing.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const ringFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uRimColor;
uniform float uRimAlpha;
varying vec2 vUv;
varying vec3 vHot;
varying vec3 vBody;
varying float vAlpha;
varying float vTier;
uniform float uShapes;
// 正 n 邊形：到邊的比例距離（< R 為內部）。
float ngon(vec2 p, float n) {
  float seg = 6.2831853 / n;
  float ang = atan(p.x, -p.y);
  return cos(floor(0.5 + ang / seg) * seg - ang) * length(p);
}
// 稀有度形狀的內部（1）與外部（0），grow 為外擴量（描邊用）。
float shapeMask(vec2 p, float tier, float grow) {
  float d;
  if (tier < 0.5) d = abs(length(p) - 0.27) + 0.2;
  else if (tier < 1.5) d = ngon(p, 3.0) * 1.35;
  else if (tier < 2.5) d = (abs(p.x) + abs(p.y)) * 0.72;
  else if (tier < 3.5) d = ngon(p, 5.0) * 0.95;
  else if (tier < 4.5) {
    float seg = 6.2831853 / 5.0;
    float ang = abs(mod(atan(p.x, -p.y) + seg * 0.5, seg) - seg * 0.5) / (seg * 0.5);
    d = length(p) / mix(1.45, 0.62, ang);
  } else d = ngon(p, 6.0) * 0.95;
  return 1.0 - smoothstep(0.27 + grow - 0.02, 0.27 + grow, d);
}
float band(float r, float a, float b, float soft) {
  return smoothstep(a - soft, a, r) * (1.0 - smoothstep(b, b + soft, r));
}
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float s = 0.025;
  float outer = band(r, 0.84, 0.98, s);
  float inner = band(r, 0.56, 0.63, s);
  float glow = band(r, 0.64, 0.83, s);
  float fill = 1.0 - smoothstep(0.5, 0.56, r);
  // 外擴波紋（稀有度越高越明顯）。
  float wave = fract(uTime * 0.6 + vTier * 0.13);
  float ripple = band(r, wave * 0.55, wave * 0.55 + 0.06, 0.03) * (1.0 - wave) * (0.25 + vTier * 0.12);
  vec3 col = vBody;
  float a = fill * 0.28 + ripple;
  col = mix(col, uRimColor, max(outer, inner));
  a = max(a, max(outer, inner) * uRimAlpha);
  col = mix(col, vHot, glow);
  a = max(a, glow);
  if (uShapes > 0.5) {
    float edge = shapeMask(vUv, vTier, 0.07);
    float shape = shapeMask(vUv, vTier, 0.0);
    col = mix(col, uRimColor, edge);
    a = max(a, edge * uRimAlpha);
    col = mix(col, vHot, shape);
    a = max(a, shape);
  }
  a *= vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
}
`;

/** 槽位的資料（寫入實例屬性的值）。 */
export interface BeamSlotData {
  position: Readonly<Vec3Like>;
  /** 稀有度色（sRGB hex 字串或數字）。 */
  color: string | number;
  tier: number;
  /** 光柱不透明度（0 = 隱藏光柱）與光圈不透明度。 */
  beamAlpha: number;
  ringAlpha: number;
  /** 光柱開始長出的時間（uTime 的時鐘）。 */
  start: number;
}

export class LootBeams {
  readonly root = new THREE.Group();
  readonly beamMesh: THREE.Mesh;
  readonly ringMesh: THREE.Mesh;
  readonly beamMaterial: THREE.ShaderMaterial;
  readonly ringMaterial: THREE.ShaderMaterial;
  readonly attrs: InstancedAttributes;
  readonly config: LootBeamConfig;
  private readonly free: number[] = [];
  private highWater = 0;
  private readonly used: boolean[];
  private readonly tmpHot = new THREE.Color();
  private readonly tmpBody = new THREE.Color();

  constructor(readonly capacity: number, config: LootBeamConfig = LOOT_BEAM_CONFIG) {
    this.config = config;
    this.root.name = 'loot:beams';
    const geometry = createQuadGeometry(false);
    this.attrs = new InstancedAttributes(geometry, capacity, { iPos: 3, iHot: 3, iBody: 3, iParams: 4, iRing: 4 });
    this.used = Array.from({ length: capacity }, () => false);
    const shared = {
      uTime: { value: 0 },
      uFadeNear: { value: config.fadeNear },
      uFadeFar: { value: config.fadeFar },
      uRimColor: { value: new THREE.Color(config.rimColor) },
      uRimAlpha: { value: config.rimAlpha },
    };
    this.beamMaterial = new THREE.ShaderMaterial({
      name: 'loot:beam',
      vertexShader: beamVertex,
      fragmentShader: beamFragment,
      uniforms: {
        ...shared,
        uGrow: { value: config.growTime },
        uMinAngular: { value: config.minAngular },
        uNearFade: { value: new THREE.Vector2(config.nearFadeFrom, config.nearFadeTo) },
        uCore: { value: config.coreFrac },
        uBody: { value: config.bodyFrac },
      },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ringMaterial = new THREE.ShaderMaterial({
      name: 'loot:ring',
      vertexShader: ringVertex,
      fragmentShader: ringFragment,
      uniforms: { ...shared, uShapes: { value: config.shapes } },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.beamMesh = new THREE.Mesh(geometry, this.beamMaterial);
    this.beamMesh.name = 'loot:beam';
    this.ringMesh = new THREE.Mesh(geometry, this.ringMaterial);
    this.ringMesh.name = 'loot:ring';
    for (const m of [this.beamMesh, this.ringMesh]) {
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
    }
    // 光圈先畫（貼地），光柱後畫。
    this.ringMesh.renderOrder = 4;
    this.beamMesh.renderOrder = 6;
    this.root.add(this.ringMesh, this.beamMesh);
  }

  /** 使用中的槽位數。 */
  get count(): number {
    return this.highWater - this.free.length;
  }

  /** 配置一個槽位（滿了回傳 -1）。 */
  alloc(): number {
    let i: number;
    if (this.free.length > 0) i = this.free.pop()!;
    else if (this.highWater < this.capacity) i = this.highWater++;
    else return -1;
    this.used[i] = true;
    return i;
  }

  /** 釋放槽位（隱藏）。 */
  release(i: number): void {
    if (i < 0 || i >= this.capacity || !this.used[i]) return;
    this.used[i] = false;
    const par = this.attrs.array('iParams');
    const ring = this.attrs.array('iRing');
    par[i * 4 + 3] = 0;
    ring[i * 4 + 1] = 0;
    this.attrs.touch(i);
    this.free.push(i);
  }

  /** 寫入整個槽位。 */
  set(i: number, d: Readonly<BeamSlotData>): void {
    if (i < 0 || i >= this.capacity) return;
    const cfg = this.config;
    const hot = beamHotColor(d.color, cfg, this.tmpHot);
    const body = beamBodyColor(d.color, cfg, this.tmpBody);
    const a = this.attrs;
    const pos = a.array('iPos');
    const h = a.array('iHot');
    const b = a.array('iBody');
    const par = a.array('iParams');
    const ring = a.array('iRing');
    pos[i * 3] = d.position.x;
    pos[i * 3 + 1] = d.position.y;
    pos[i * 3 + 2] = d.position.z;
    h[i * 3] = hot.r;
    h[i * 3 + 1] = hot.g;
    h[i * 3 + 2] = hot.b;
    b[i * 3] = body.r;
    b[i * 3 + 1] = body.g;
    b[i * 3 + 2] = body.b;
    par[i * 4] = tierValue(cfg.heights, d.tier);
    par[i * 4 + 1] = tierValue(cfg.widths, d.tier);
    par[i * 4 + 2] = d.start;
    par[i * 4 + 3] = Math.max(0, d.beamAlpha);
    ring[i * 4] = tierValue(cfg.ringRadii, d.tier);
    ring[i * 4 + 1] = Math.max(0, d.ringAlpha);
    ring[i * 4 + 2] = d.tier;
    ring[i * 4 + 3] = 0;
    a.touch(i);
  }

  /** 只更新位置（飛行中的掉落物）。 */
  setPosition(i: number, p: Readonly<Vec3Like>): void {
    if (i < 0 || i >= this.capacity) return;
    const pos = this.attrs.array('iPos');
    if (pos[i * 3] === p.x && pos[i * 3 + 1] === p.y && pos[i * 3 + 2] === p.z) return;
    pos[i * 3] = p.x;
    pos[i * 3 + 1] = p.y;
    pos[i * 3 + 2] = p.z;
    this.attrs.touch(i);
  }

  /** 只更新不透明度（設定改變、光圈淡入）。 */
  setAlpha(i: number, beamAlpha: number, ringAlpha: number): void {
    if (i < 0 || i >= this.capacity) return;
    const par = this.attrs.array('iParams');
    const ring = this.attrs.array('iRing');
    if (par[i * 4 + 3] === beamAlpha && ring[i * 4 + 1] === ringAlpha) return;
    par[i * 4 + 3] = beamAlpha;
    ring[i * 4 + 1] = ringAlpha;
    this.attrs.touch(i);
  }

  /** 每畫面：時間與設定 uniform、上傳改過的槽位。 */
  update(time: number): void {
    const cfg = this.config;
    const bu = this.beamMaterial.uniforms;
    bu.uTime!.value = time;
    bu.uFadeNear!.value = cfg.fadeNear;
    bu.uFadeFar!.value = Math.max(cfg.fadeNear + 0.01, cfg.fadeFar);
    bu.uRimAlpha!.value = cfg.rimAlpha;
    (bu.uRimColor!.value as THREE.Color).setHex(cfg.rimColor);
    bu.uGrow!.value = cfg.growTime;
    bu.uMinAngular!.value = cfg.minAngular;
    (bu.uNearFade!.value as THREE.Vector2).set(cfg.nearFadeFrom, Math.max(cfg.nearFadeFrom + 0.01, cfg.nearFadeTo));
    bu.uCore!.value = cfg.coreFrac;
    bu.uBody!.value = Math.max(cfg.coreFrac + 0.01, cfg.bodyFrac);
    this.ringMaterial.uniforms.uShapes!.value = cfg.shapes;
    this.attrs.flush();
    (this.beamMesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.highWater;
  }

  clear(): void {
    for (let i = 0; i < this.highWater; i++) if (this.used[i]) this.release(i);
    this.free.length = 0;
    this.highWater = 0;
    this.attrs.flush();
    (this.beamMesh.geometry as THREE.InstancedBufferGeometry).instanceCount = 0;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.beamMesh.geometry.dispose();
    this.beamMaterial.dispose();
    this.ringMaterial.dispose();
  }
}

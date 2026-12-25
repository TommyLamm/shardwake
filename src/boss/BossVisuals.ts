// Boss 的外觀（M3-04）：守門者的程序化模型（杯體、裝甲板、蓋瓣、雷射發射器、晶核、護盾泡）與攻擊特效
// （旋轉雷射牆、地面電弧、追蹤飛彈、入口屏障）。預警的光束、蓄力光與地面標記借用敵人的 TelegraphVisuals（同一個 draw call）。
//
// 亮度（M2-00）：機體石墨、飾條中灰（受光亮度遠低於 Bloom 閾值的 70%）；發光部件以 calibratedGlow 定標（≥ 閾值 2 倍）。
// 顏色語言：Boss 主色紅橘（機體縫隙）、弱點熱橘（發射器、晶核）、裝甲層黃、護盾層藍、雷射牆紅、電弧紫、飛彈橘。
// 著色器都在載入時預熱（物件一直在場景內；warmup() 讓模型在出生點前方畫一個畫面，含陰影深度）。
// draw call：模型約 20、特效 6（雷射牆、電弧、飛彈本體 ×2、飛彈尾焰、屏障）。
import { capFog } from '@/world/Atmosphere';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOSS_SHAPE, petalTransform } from '@/boss/Boss';
import type { BossSystem } from '@/boss/BossSystem';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import { BOSS_SKINS, iceSpikes } from '@/boss/skins';
import { CastVisuals, castIngots } from '@/boss/CastVisuals';
import { SproutVisuals, sproutGrowth } from '@/boss/SproutVisuals';
import { BODY_GRAPHITE, TRIM_GREY, TRIM_STEEL } from '@/ai/enemies/common';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { FX_LOOK_UNIFORMS, GLSL_FX_RIM, flicker } from '@/fx/instanced';
import { roleHex } from '@/fx/language/VisualLanguage';
import { PlasmaBolts } from '@/fx/PlasmaBolts';
import type { Vec3Like } from '@/physics/Physics';
import { calibratedGlow } from '@/world/LookProfile';

export interface BossVisualStyle {
  /** 機體縫隙、裝甲縫、護盾、晶核、雷射牆、電弧、屏障的顏色（sRGB）。 */
  glowColor: number;
  enrageColor: number;
  armorColor: number;
  shieldColor: number;
  immuneColor: number;
  coreColor: number;
  barrierColor: number;
  /** 發光的最低強度（實際 = max(這個值, 定標強度)）。 */
  glowIntensity: number;
  coreIntensity: number;
  laserIntensity: number;
  arcIntensity: number;
  shieldOpacity: number;
  /** 地面電弧預警的底色不透明度、通電時的不透明度。 */
  arcWarnAlpha: number;
  arcActiveAlpha: number;
  /** 飛彈尾焰長度（m）與粗細（m）。 */
  missileTrail: number;
  missileRadius: number;
  /** 命中閃光強度（機體自發光的倍率）。 */
  flashIntensity: number;
}

export const BOSS_VISUAL_STYLE: BossVisualStyle = {
  glowColor: 0xff4a24,
  enrageColor: 0xff1830,
  armorColor: 0xffc63a,
  shieldColor: 0x4fa8ff,
  immuneColor: 0xd8ecff,
  coreColor: 0xffa040,
  barrierColor: 0xff5a2a,
  glowIntensity: 2.4,
  coreIntensity: 4,
  laserIntensity: 3.6,
  arcIntensity: 3.2,
  shieldOpacity: 0.55,
  arcWarnAlpha: 0.22,
  arcActiveAlpha: 0.75,
  missileTrail: 2.6,
  missileRadius: 0.32,
  flashIntensity: 0.6,
};

export const BOSS_VISUAL_PANEL: ConfigSchema<BossVisualStyle> = {
  glowColor: { label: '機體發光色', params: { view: 'color' } },
  enrageColor: { label: '狂暴發光色', params: { view: 'color' } },
  armorColor: { label: '裝甲縫發光色', params: { view: 'color' } },
  shieldColor: { label: '護盾色', params: { view: 'color' } },
  immuneColor: { label: '無敵外殼色', params: { view: 'color' } },
  coreColor: { label: '晶核色', params: { view: 'color' } },
  barrierColor: { label: '屏障色', params: { view: 'color' } },
  glowIntensity: { label: '發光強度（下限）', min: 0, max: 10, step: 0.1 },
  coreIntensity: { label: '晶核強度', min: 0, max: 12, step: 0.1 },
  laserIntensity: { label: '雷射牆強度', min: 0, max: 12, step: 0.1 },
  arcIntensity: { label: '電弧強度', min: 0, max: 12, step: 0.1 },
  shieldOpacity: { label: '護盾不透明度', min: 0, max: 1, step: 0.01 },
  arcWarnAlpha: { label: '電弧預警底色', min: 0, max: 1, step: 0.01 },
  arcActiveAlpha: { label: '電弧通電不透明度', min: 0, max: 1, step: 0.01 },
  missileTrail: { label: '飛彈尾焰 m', min: 0, max: 8, step: 0.1 },
  missileRadius: { label: '飛彈尾焰粗 m', min: 0.05, max: 1, step: 0.01 },
  flashIntensity: { label: '命中閃光', min: 0, max: 3, step: 0.05 },
};

export interface GlowScaleSource {
  readonly glowScale: number;
}

export interface BossVisualsOptions {
  /** 死亡演出的爆炸（main 交給 WeaponFx）：big = 最後的大爆炸。 */
  onExplosion?: (point: Readonly<Vec3Like>, radius: number, big: boolean) => void;
  style?: BossVisualStyle;
}

const MAX_WALLS = 6;
const MAX_RINGS = 7;
const MISSILE_CAP = 40;

// ── 著色器 ─────────────────────────────────────────────

const CORE_VS = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
void main() {
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const CORE_FS = /* glsl */ `
uniform vec3 uHot;
uniform vec3 uDeep;
uniform float uTime;
uniform float uOpen;
uniform float uFlash;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float noise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float n000 = hash(i), n100 = hash(i + vec3(1,0,0)), n010 = hash(i + vec3(0,1,0)), n110 = hash(i + vec3(1,1,0));
  float n001 = hash(i + vec3(0,0,1)), n101 = hash(i + vec3(1,0,1)), n011 = hash(i + vec3(0,1,1)), n111 = hash(i + vec3(1,1,1));
  return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
}
void main() {
  float fres = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 2.0);
  vec3 q = vP * 2.2 + vec3(0.0, uTime * 0.9, uTime * 0.4);
  float n = noise(q) * 0.6 + noise(q * 2.3 - uTime * 0.7) * 0.4;
  float veins = smoothstep(0.55, 0.62, n) * (1.0 - smoothstep(0.62, 0.7, n));
  float pulse = 0.75 + 0.25 * sin(uTime * (3.0 + uOpen * 5.0));
  vec3 col = mix(uDeep, uHot, clamp(n * 0.8 + fres * 0.6 + veins, 0.0, 1.0));
  col *= (0.55 + 0.45 * uOpen) * pulse + veins * 0.8;
  col += uHot * uFlash * 1.5;
  gl_FragColor = vec4(col, 1.0);
}
`;

const SHIELD_VS = CORE_VS;

const SHIELD_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uTime;
uniform float uFlash;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
${GLSL_FX_RIM}
void main() {
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5);
  // 六角格（球面上以經緯近似）。
  vec3 d = normalize(vP);
  vec2 uv = vec2(atan(d.z, d.x) * 3.8197, asin(clamp(d.y, -1.0, 1.0)) * 3.8197) * 2.0;
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(uv, r) - h;
  vec2 b = mod(uv - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  vec2 ag = abs(g);
  float edge = max(dot(ag, normalize(vec2(1.0, 1.7320508))), ag.x);
  float hex = smoothstep(0.42, 0.48, edge);
  float scan = 0.5 + 0.5 * sin(d.y * 14.0 - uTime * 3.0);
  float core = clamp((fres * 0.9 + hex * (0.25 + 0.2 * scan) + uFlash * 0.6) * uAlpha, 0.0, 1.0);
  gl_FragColor = fxRim(uColor * (1.0 + uFlash), core, core * 0.6);
}
`;

const WALL_VS = /* glsl */ `
attribute vec2 aUv;
attribute float aMode;
varying vec2 vUv;
varying float vMode;
void main() {
  vUv = aUv;
  vMode = aMode;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WALL_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uWarn;
uniform float uAlpha;
varying vec2 vUv;
varying float vMode;
${GLSL_FX_RIM}
void main() {
  if (vMode < 0.5) {
    // 光牆：上緣與下緣最亮，中間是往外流動的掃描紋。
    float y = vUv.y;
    float edge = exp(-pow((1.0 - y) * 9.0, 2.0)) + exp(-pow(y * 12.0, 2.0)) * 0.7;
    float flow = 0.5 + 0.5 * sin(vUv.x * 2.4 - uTime * 14.0);
    float body = 0.35 + 0.25 * flow;
    float core = clamp((edge + body) * uAlpha, 0.0, 1.0);
    gl_FragColor = fxRim(uColor * (1.0 + edge * 0.8), core, min(1.0, core + 0.35 * uAlpha));
  } else {
    // 預警：地面的細線，進度從內往外填滿，最後 20% 閃爍。
    float x = abs(vUv.y * 2.0 - 1.0);
    float line = exp(-x * x * 6.0);
    float fill = step(vUv.x, uWarn);
    float blink = uWarn > 0.8 ? fxFlicker(0.55 + 0.45 * sin(uTime * 40.0)) : 1.0;
    float core = clamp(line * (0.35 + 0.65 * fill) * blink * uAlpha, 0.0, 1.0);
    gl_FragColor = fxRim(uColor, core, min(1.0, line * 0.9 * uAlpha));
  }
}
`;

const ARC_VS = /* glsl */ `
varying vec2 vXZ;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vXZ = w.xz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const ARC_FS = /* glsl */ `
uniform vec3 uColor;
uniform vec2 uCenter;
uniform vec4 uZones[4];
uniform int uCount;
uniform float uStage;
uniform float uProgress;
uniform float uTime;
uniform float uWarnAlpha;
uniform float uActiveAlpha;
varying vec2 vXZ;
${GLSL_FX_RIM}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 d = vXZ - uCenter;
  float r = length(d);
  float a = atan(d.y, d.x);
  if (a < 0.0) a += 6.2831853;
  float inside = 0.0;
  float edge = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= uCount) break;
    vec4 z = uZones[i];
    float full = step(6.28, z.w - z.z);
    float aa = a;
    if (aa < z.z) aa += 6.2831853;
    float inA = full > 0.5 ? 1.0 : step(aa, z.w);
    float inR = step(z.x, r) * step(r, z.y);
    float zin = inA * inR;
    inside = max(inside, zin);
    // 邊界（半徑邊與角度邊）的距離（公尺）。
    float er = min(abs(r - z.x) + (z.x < 0.01 ? 1e3 : 0.0), abs(r - z.y));
    float ea = full > 0.5 ? 1e3 : min(abs(aa - z.z), abs(z.w - aa)) * max(r, 0.5);
    edge = max(edge, zin * (1.0 - smoothstep(0.08, 0.5, min(er, ea))));
  }
  if (inside < 0.5) discard;
  float core;
  float boost = 1.0;
  if (uStage < 0.5) {
    // 預警：外框 + 斜紋往內移動 + 底色隨進度變濃；最後 20% 閃爍。
    float stripes = step(0.5, fract((d.x + d.y) * 0.35 + uTime * 1.2));
    float blink = uProgress > 0.8 ? fxFlicker(0.5 + 0.5 * sin(uTime * 36.0)) : 1.0;
    core = clamp(edge * 0.95 + (uWarnAlpha * (0.4 + uProgress) + stripes * 0.12 * uProgress) * blink, 0.0, 1.0);
  } else {
    // 通電：流動的電弧紋（兩層雜訊的等值線）。
    vec2 p = vXZ * 0.45;
    float n1 = vnoise(p + vec2(uTime * 1.7, -uTime * 1.1));
    float n2 = vnoise(p * 2.1 - vec2(uTime * 2.3, uTime * 0.9));
    float bolt = 1.0 - smoothstep(0.0, 0.07, abs(n1 - n2));
    float flick = fxFlicker(0.75 + 0.25 * sin(uTime * 53.0 + r));
    float fade = uStage > 1.5 ? 1.0 - uProgress : 1.0;
    core = clamp((edge * 0.9 + uActiveAlpha * 0.45 + bolt * uActiveAlpha) * flick * fade, 0.0, 1.0);
    boost = 1.0 + bolt * 1.4;
  }
  gl_FragColor = fxRim(uColor * boost, core, min(1.0, core + 0.25));
}
`;

const BARRIER_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uTime;
varying vec2 vUv;
${GLSL_FX_RIM}
void main() {
  vec2 uv = vUv * vec2(8.0, 8.0);
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(uv, r) - h;
  vec2 b = mod(uv - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  vec2 ag = abs(g);
  float edge = max(dot(ag, normalize(vec2(1.0, 1.7320508))), ag.x);
  float hex = smoothstep(0.4, 0.48, edge);
  float scan = 0.5 + 0.5 * sin(vUv.y * 20.0 - uTime * 4.0);
  float frame = 1.0 - smoothstep(0.0, 0.04, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
  float core = clamp((hex * (0.35 + 0.25 * scan) + frame + 0.08) * uAlpha, 0.0, 1.0);
  gl_FragColor = fxRim(uColor, core, core * 0.5);
}
`;

const BARRIER_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// ── 幾何 ───────────────────────────────────────────────

function tagged(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  // mergeGeometries 需要相同的屬性：統一成非索引 + position／normal（去掉 uv）。
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

function placed(geo: THREE.BufferGeometry, pos: [number, number, number], rotY = 0, rotX = 0, rotZ = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ, 'YXZ'));
  m.setPosition(pos[0], pos[1], pos[2]);
  return tagged(geo).applyMatrix4(m);
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('BossVisuals：合併幾何失敗');
  for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  return g;
}

/** 杯體外殼（旋轉剖面）。 */
function cupGeometry(): THREE.BufferGeometry {
  const s = BOSS_SHAPE;
  const pts = [
    [0.01, -1.42],
    [0.7, -1.4],
    [1.45, -1.32],
    [1.9, -1.0],
    [2.15, -0.45],
    [2.24, 0.2],
    [2.26, 0.95],
    [2.22, s.rimY],
    [s.innerRadius, s.rimY],
    [1.66, 0.7],
    [1.42, -0.1],
    [1.0, -0.45],
    [0.01, -0.55],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 48);
}

/** 蓋瓣：90° 的扇形板（本地 +X 為徑向，原點 = 碰撞箱中心：徑向 0.95 m 處）。 */
function petalGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const R = BOSS_SHAPE.hingeRadius + 0.05;
  const half = Math.PI / 4 - 0.02;
  shape.moveTo(0.08, 0);
  const seg = 12;
  for (let i = 0; i <= seg; i++) {
    const a = -half + (i / seg) * half * 2;
    shape.lineTo(Math.cos(a) * R, Math.sin(a) * R);
  }
  shape.lineTo(0.08, 0);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1, curveSegments: 4 });
  // 擠出方向（+Z）改成 +Y，平移到碰撞箱中心。
  g.rotateX(-Math.PI / 2);
  g.translate(-BOSS_SHAPE.petalHalf[0], -0.08, 0);
  return g;
}

export class BossVisuals {
  readonly root = new THREE.Group();
  /** 目前的外觀（守門者 = 調參面板的物件；其他 Boss = 疊在同一個物件上的覆寫，換 Boss 時更新）。 */
  style: BossVisualStyle;
  private readonly baseStyle: BossVisualStyle;
  private skinId = '';
  private readonly spikes: THREE.Mesh;
  /** 鑄錠與鑄核巨像的攻擊外觀（M5-04b）。 */
  private readonly ingots: THREE.Mesh;
  private readonly cast: CastVisuals;
  /** 萌芽主機（M5-04c）：機體上的根與葉、根列與花區。 */
  private readonly growth: THREE.Mesh;
  private readonly sprout: SproutVisuals;
  /** 霜環（M5-04a）：直立的光環，與雷射牆同一個著色器。 */
  private readonly rings: THREE.Mesh[] = [];
  private readonly ringMat: THREE.ShaderMaterial;
  private readonly body = new THREE.Group();
  private readonly matBody: THREE.MeshStandardMaterial;
  private readonly matTrim: THREE.MeshStandardMaterial;
  private readonly matArmor: THREE.MeshStandardMaterial;
  private readonly matGlow = capFog(new THREE.MeshBasicMaterial({ name: 'boss:glow' }));
  private readonly matArmorGlow = capFog(new THREE.MeshBasicMaterial({ name: 'boss:armorGlow' }));

  /** 受光的機體材質（M4-01：main.ts 套用物件表面 bossHull）。 */
  litMaterials(): THREE.MeshStandardMaterial[] {
    return [this.matBody, this.matTrim, this.matArmor];
  }
  private readonly matWeak = capFog(new THREE.MeshBasicMaterial({ name: 'boss:weak' }));
  private readonly armor: THREE.Group;
  private readonly arms: THREE.Group[] = [];
  private readonly petals: THREE.Group[] = [];
  private readonly core: THREE.Mesh;
  private readonly coreRings: THREE.Mesh[] = [];
  private readonly coreMat: THREE.ShaderMaterial;
  private readonly shield: THREE.Mesh;
  private readonly shieldMat: THREE.ShaderMaterial;
  private readonly walls: THREE.Mesh;
  private readonly wallMat: THREE.ShaderMaterial;
  private readonly wallPos: Float32Array;
  private readonly arc: THREE.Mesh;
  private arcSize: [number, number] = [1, 1];
  private arenaVersion = -1;
  private readonly arcMat: THREE.ShaderMaterial;
  private readonly missileBody: THREE.InstancedMesh;
  private readonly missileTip: THREE.InstancedMesh;
  private readonly plumes: PlasmaBolts;
  private readonly barrier: THREE.Mesh;
  private readonly barrierMat: THREE.ShaderMaterial;
  private barrierAlpha = 0;
  private warming = false;
  private wasState = '';
  private explodeTimer = 0;
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpS = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly color = new THREE.Color();
  private readonly color2 = new THREE.Color();
  private readonly p = { x: 0, y: 0, z: 0 };
  private readonly q = { x: 0, y: 0, z: 0 };
  private readonly r = { x: 0, y: 0, z: 0 };

  constructor(
    private readonly sys: BossSystem,
    private readonly glow: GlowScaleSource,
    private readonly options: BossVisualsOptions = {},
  ) {
    this.baseStyle = options.style ?? BOSS_VISUAL_STYLE;
    this.style = this.baseStyle;
    this.root.name = 'boss';
    const s = BOSS_SHAPE;
    this.matBody = new THREE.MeshStandardMaterial({ name: 'boss:body', color: BODY_GRAPHITE, roughness: 0.42, metalness: 0.62 });
    this.matTrim = new THREE.MeshStandardMaterial({ name: 'boss:trim', color: TRIM_STEEL, roughness: 0.38, metalness: 0.7 });
    this.matArmor = new THREE.MeshStandardMaterial({ name: 'boss:armor', color: TRIM_GREY, roughness: 0.5, metalness: 0.55 });

    // ── 杯體（自轉）──
    this.body.name = 'boss:body';
    this.root.add(this.body);
    const hull = merge([
      tagged(cupGeometry()),
      // 底座與龍骨。
      placed(new THREE.CylinderGeometry(1.5, 1.2, 0.5, 32), [0, s.baseY, 0]),
      placed(new THREE.ConeGeometry(0.85, 1.5, 24), [0, s.keelY - 0.35, 0], 0, Math.PI),
      // 杯口內的晶核座。
      placed(new THREE.TorusGeometry(1.15, 0.12, 8, 36), [0, -0.35, 0], 0, Math.PI / 2),
    ]);
    const hullMesh = new THREE.Mesh(hull, this.matBody);
    const trimParts: THREE.BufferGeometry[] = [placed(new THREE.TorusGeometry(1.96, 0.13, 10, 64), [0, s.rimY, 0], 0, Math.PI / 2)];
    // 龍骨鰭（3 片）與底座環。
    for (let i = 0; i < 3; i++) trimParts.push(placed(new THREE.BoxGeometry(0.12, 1.3, 0.9), [Math.cos((i * Math.PI * 2) / 3) * 0.55, s.keelY - 0.15, Math.sin((i * Math.PI * 2) / 3) * 0.55], -(i * Math.PI * 2) / 3 + Math.PI / 2));
    trimParts.push(placed(new THREE.TorusGeometry(1.62, 0.09, 8, 48), [0, -1.25, 0], 0, Math.PI / 2));
    // 杯口外緣的 8 個卡榫（蓋瓣鉸鏈）。
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      trimParts.push(placed(new THREE.BoxGeometry(0.42, 0.3, 0.7), [Math.cos(a) * 2.05, s.rimY + 0.02, Math.sin(a) * 2.05], -a));
    }
    const trimMesh = new THREE.Mesh(merge(trimParts), this.matTrim);
    // 機體縫隙發光：杯口內緣、裝甲板之間的直縫、底座環、龍骨尖端。
    const glowParts: THREE.BufferGeometry[] = [
      placed(new THREE.TorusGeometry(1.7, 0.035, 6, 64), [0, s.rimY - 0.12, 0], 0, Math.PI / 2),
      placed(new THREE.TorusGeometry(1.55, 0.04, 6, 48), [0, -1.33, 0], 0, Math.PI / 2),
      placed(new THREE.SphereGeometry(0.16, 12, 8), [0, s.keelY - 1.05, 0]),
    ];
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      glowParts.push(placed(new THREE.BoxGeometry(0.05, 1.5, 0.05), [Math.cos(a) * 2.27, 0.25, Math.sin(a) * 2.27], -a));
    }
    const glowMesh = new THREE.Mesh(merge(glowParts), this.matGlow);
    this.body.add(hullMesh, trimMesh, glowMesh);

    // ── 裝甲板（8 片；第三階段被打掉）──
    this.armor = new THREE.Group();
    this.armor.name = 'boss:armor';
    const plateParts: THREE.BufferGeometry[] = [];
    const armorGlowParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x = Math.cos(a);
      const z = Math.sin(a);
      plateParts.push(placed(new THREE.BoxGeometry(0.22, 1.25, 1.25), [x * 2.38, 0.3, z * 2.38], -a));
      plateParts.push(placed(new THREE.BoxGeometry(0.16, 0.5, 0.9), [x * 2.38, -0.62, z * 2.38], -a, 0, -0.35));
      armorGlowParts.push(placed(new THREE.BoxGeometry(0.04, 0.08, 0.9), [x * 2.5, 0.62, z * 2.5], -a));
      armorGlowParts.push(placed(new THREE.BoxGeometry(0.04, 0.08, 0.9), [x * 2.5, -0.02, z * 2.5], -a));
    }
    this.armor.add(new THREE.Mesh(merge(plateParts), this.matArmor), new THREE.Mesh(merge(armorGlowParts), this.matArmorGlow));
    this.body.add(this.armor);
    this.spikes = new THREE.Mesh(merge(iceSpikes().map((g) => tagged(g))), this.matArmor);
    this.spikes.name = 'boss:spikes';
    this.spikes.visible = false;
    this.body.add(this.spikes);
    this.ingots = new THREE.Mesh(merge(castIngots().map((g) => tagged(g))), this.matArmor);
    this.ingots.name = 'boss:ingots';
    this.ingots.visible = false;
    this.body.add(this.ingots);
    this.cast = new CastVisuals(sys);
    this.root.add(this.cast.root);
    this.growth = new THREE.Mesh(merge(sproutGrowth().map((g) => tagged(g))), this.matTrim);
    this.growth.name = 'boss:growth';
    this.growth.visible = false;
    this.body.add(this.growth);
    this.sprout = new SproutVisuals(sys, this.matTrim);
    this.root.add(this.sprout.root);

    // ── 雷射發射器（左右兩臂）──
    const armGeo = merge([
      placed(new THREE.BoxGeometry(1.4, 0.32, 0.5), [-0.7, 0, 0]),
      placed(new THREE.BoxGeometry(0.9, 0.18, 0.7), [-0.5, 0.25, 0]),
    ]);
    const headGeo = merge([placed(new THREE.CylinderGeometry(0.42, 0.5, 0.75, 20), [0, 0, 0], 0, 0, Math.PI / 2), placed(new THREE.TorusGeometry(0.46, 0.06, 6, 24), [0.3, 0, 0], Math.PI / 2)]);
    const lensGeo = new THREE.SphereGeometry(0.3, 18, 12);
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group();
      g.name = `boss:arm-${i}`;
      const arm = new THREE.Mesh(armGeo, this.matTrim);
      const head = new THREE.Mesh(headGeo, this.matBody);
      const lens = new THREE.Mesh(lensGeo, this.matWeak);
      lens.position.x = 0.3;
      g.add(arm, head, lens);
      if (i === 1) g.rotation.y = Math.PI;
      this.arms.push(g);
      this.body.add(g);
    }

    // ── 蓋瓣（4 片）──
    const petalGeo = petalGeometry();
    const petalGlowGeo = merge([placed(new THREE.BoxGeometry(1.5, 0.04, 0.06), [0.1, 0.13, 0])]);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.name = `boss:petal-${i}`;
      g.add(new THREE.Mesh(petalGeo, this.matTrim), new THREE.Mesh(petalGlowGeo, this.matGlow));
      this.petals.push(g);
      this.body.add(g);
    }

    // ── 晶核與約束環（不自轉；環另外轉）──
    this.coreMat = new THREE.ShaderMaterial({
      name: 'boss:core',
      vertexShader: CORE_VS,
      fragmentShader: CORE_FS,
      uniforms: {
        uHot: { value: new THREE.Color() },
        uDeep: { value: new THREE.Color() },
        uTime: { value: 0 },
        uOpen: { value: 0 },
        uFlash: { value: 0 },
      },
    });
    this.core = new THREE.Mesh(new THREE.SphereGeometry(s.coreRadius, 48, 32), this.coreMat);
    this.core.name = 'boss:core';
    this.root.add(this.core);
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(s.coreRadius + 0.22 + i * 0.12, 0.03, 6, 64), this.matWeak);
      this.coreRings.push(ring);
      this.root.add(ring);
    }

    // ── 護盾泡（第一階段）與無敵外殼（開場、轉換）──
    this.shieldMat = new THREE.ShaderMaterial({
      name: 'boss:shield',
      vertexShader: SHIELD_VS,
      fragmentShader: SHIELD_FS,
      uniforms: { ...FX_LOOK_UNIFORMS, uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(3.7, 48, 32), this.shieldMat);
    this.shield.name = 'boss:shield';
    this.shield.renderOrder = 5;
    this.root.add(this.shield);

    for (const o of [hullMesh, trimMesh]) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
    this.armor.children[0]!.castShadow = true;
    for (const g of [...this.arms, ...this.petals]) g.children[0]!.castShadow = true;

    // ── 旋轉雷射牆（動態幾何：每道牆一個直立四邊形 + 一條地面預警線）──
    const quads = MAX_WALLS * 2;
    const wg = new THREE.BufferGeometry();
    this.wallPos = new Float32Array(quads * 4 * 3);
    const uv = new Float32Array(quads * 4 * 2);
    const mode = new Float32Array(quads * 4);
    const idx: number[] = [];
    for (let q = 0; q < quads; q++) {
      const b = q * 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      const m = q < MAX_WALLS ? 0 : 1;
      for (let k = 0; k < 4; k++) mode[b + k] = m;
    }
    wg.setAttribute('position', new THREE.BufferAttribute(this.wallPos, 3).setUsage(THREE.DynamicDrawUsage));
    wg.setAttribute('aUv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage));
    wg.setAttribute('aMode', new THREE.BufferAttribute(mode, 1));
    wg.setIndex(idx);
    wg.setDrawRange(0, 0);
    this.wallMat = new THREE.ShaderMaterial({
      name: 'boss:laserWalls',
      vertexShader: WALL_VS,
      fragmentShader: WALL_FS,
      uniforms: { ...FX_LOOK_UNIFORMS, uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uWarn: { value: 0 }, uAlpha: { value: 1 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.walls = new THREE.Mesh(wg, this.wallMat);
    this.walls.name = 'boss:laserWalls';
    this.walls.frustumCulled = false;
    this.walls.renderOrder = 6;
    this.root.add(this.walls);

    // ── 霜環（M5-04a）：半徑 1、高 1 的開口圓筒，每畫面縮放；u 是弧長方向（流動紋的整數倍，接縫不斷）──
    const rg = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0);
    const ruv = rg.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < ruv.count; i++) ruv.setX(i, (ruv.getX(i) * Math.PI * 2 * 40) / 2.4);
    rg.setAttribute('aUv', ruv);
    rg.setAttribute('aMode', new THREE.BufferAttribute(new Float32Array(ruv.count), 1));
    this.ringMat = this.wallMat.clone();
    for (const k of Object.keys(FX_LOOK_UNIFORMS)) this.ringMat.uniforms[k] = this.wallMat.uniforms[k]!;
    for (let i = 0; i < MAX_RINGS; i++) {
      const m = new THREE.Mesh(rg, this.ringMat);
      m.name = `boss:ring-${i}`;
      m.renderOrder = 6;
      m.visible = false;
      this.rings.push(m);
      this.root.add(m);
    }

    // ── 地面電弧（覆蓋主地板的平面，片段著色器依極座標畫區域）──
    const a = sys.arcs.floor;
    const w = a.max[0] - a.min[0];
    const d = a.max[1] - a.min[1];
    const pg = new THREE.PlaneGeometry(w, d, 1, 1);
    pg.rotateX(-Math.PI / 2);
    this.arcSize = [w, d];
    this.arcMat = new THREE.ShaderMaterial({
      name: 'boss:arcZones',
      vertexShader: ARC_VS,
      fragmentShader: ARC_FS,
      uniforms: {
        ...FX_LOOK_UNIFORMS,
        uColor: { value: new THREE.Color() },
        uCenter: { value: new THREE.Vector2(a.center.x, a.center.z) },
        uZones: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
        uCount: { value: 0 },
        uStage: { value: 0 },
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uWarnAlpha: { value: 0.2 },
        uActiveAlpha: { value: 0.7 },
      },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.arc = new THREE.Mesh(pg, this.arcMat);
    this.arc.name = 'boss:arcZones';
    this.arc.position.set((a.min[0] + a.max[0]) / 2, a.y + 0.035, (a.min[1] + a.max[1]) / 2);
    this.arc.renderOrder = 4;
    this.arc.visible = false;
    this.root.add(this.arc);

    // ── 追蹤飛彈（本體、彈頭發光、尾焰）──
    const mBody = merge([
      placed(new THREE.CylinderGeometry(0.11, 0.13, 0.75, 10), [0, 0, 0], 0, Math.PI / 2),
      placed(new THREE.BoxGeometry(0.42, 0.04, 0.16), [0, 0, 0.28]),
      placed(new THREE.BoxGeometry(0.04, 0.42, 0.16), [0, 0, 0.28]),
    ]);
    this.missileBody = new THREE.InstancedMesh(mBody, this.matBody, MISSILE_CAP);
    this.missileTip = new THREE.InstancedMesh(new THREE.ConeGeometry(0.11, 0.26, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.5), this.matWeak, MISSILE_CAP);
    for (const m of [this.missileBody, this.missileTip]) {
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(m);
    }
    this.missileBody.castShadow = true;
    this.plumes = new PlasmaBolts(MISSILE_CAP);
    this.root.add(this.plumes.mesh);

    // ── 入口屏障 ──
    this.barrierMat = new THREE.ShaderMaterial({
      name: 'boss:barrier',
      vertexShader: BARRIER_VS,
      fragmentShader: BARRIER_FS,
      uniforms: { ...FX_LOOK_UNIFORMS, uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.barrier = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.barrierMat);
    this.barrier.name = 'boss:barrier';
    this.barrier.renderOrder = 5;
    this.barrier.visible = false;
    this.root.add(this.barrier);
    this.syncArena();
    this.setBodyVisible(false);
  }

  /** 依目前的競技場擺放入口屏障與地面電弧平面（M4-05：任務地圖的競技場可能旋轉 90° 的倍數）。 */
  syncArena(): void {
    const sys = this.sys;
    this.arenaVersion = sys.arenaVersion;
    const b = sys.arenaGeometry.barrier;
    // 屏障是薄板：薄的方向是 x（入口朝 ±x）時平面轉 90°，寬度取 z；否則不轉，寬度取 x。
    const thinX = b.size[0] <= b.size[2];
    this.barrier.scale.set(thinX ? b.size[2] : b.size[0], b.size[1], 1);
    this.barrier.rotation.y = thinX ? Math.PI / 2 : 0;
    this.barrier.position.set(b.pos[0], b.pos[1], b.pos[2]);
    const a = sys.arcs.floor;
    this.arc.position.set((a.min[0] + a.max[0]) / 2, a.y + 0.035, (a.min[1] + a.max[1]) / 2);
    this.arc.scale.set((a.max[0] - a.min[0]) / this.arcSize[0], 1, (a.max[1] - a.min[1]) / this.arcSize[1]);
    (this.arcMat.uniforms.uCenter!.value as THREE.Vector2).set(a.center.x, a.center.z);
  }

  /** 換 Boss 時換色（M5-04a）：材質物件不變，只改顏色，不會重新編譯著色器。 */
  private syncSkin(): void {
    this.skinId = this.sys.def.id;
    const skin = BOSS_SKINS[this.skinId];
    // 沒有覆寫的欄位即時讀取 baseStyle：調參面板與「減少閃光」（M5-07）在換色的 Boss 也立即生效。
    this.style = skin ? (Object.assign(Object.create(this.baseStyle), skin.style) as BossVisualStyle) : this.baseStyle;
    this.matBody.color.setHex(skin?.body ?? BODY_GRAPHITE);
    this.matTrim.color.setHex(skin?.trim ?? TRIM_STEEL);
    this.matArmor.color.setHex(skin?.armor ?? TRIM_GREY);
    this.spikes.visible = skin?.spikes ?? false;
    this.ingots.visible = skin?.ingots ?? false;
    this.growth.visible = skin?.growth ?? false;
  }

  private renderRings(alpha: number, time: number, gs: number): void {
    const f = this.sys.rings;
    const u = this.ringMat.uniforms;
    const color = this.sys.def.attacks.find((a) => a.kind === 'ringWave')?.color ?? 0x5fd4ff;
    (u.uColor!.value as THREE.Color).setHex(color).multiplyScalar(calibratedGlow(color, this.style.laserIntensity) * gs);
    u.uTime!.value = time;
    u.uWarn!.value = 1;
    u.uAlpha!.value = 1;
    for (let i = 0; i < MAX_RINGS; i++) {
      const m = this.rings[i]!;
      const r = f.rings[i];
      const on = f.stage === 'active' && r !== undefined && !r.done && r.radius >= 0;
      m.visible = on;
      if (!on) continue;
      const rad = r.prevRadius + (r.radius - r.prevRadius) * alpha;
      m.position.set(f.origin.x, f.origin.y, f.origin.z);
      m.scale.set(rad, f.height, rad);
    }
  }

  // ── 每畫面 ─────────────────────────────────────────────

  render(alpha: number, time: number, dt: number): void {
    const sys = this.sys;
    if (sys.arenaVersion !== this.arenaVersion) this.syncArena();
    if (sys.def.id !== this.skinId) this.syncSkin();
    const b = sys.boss;
    const st = this.style;
    const gs = this.glow.glowScale;
    // 死亡演出的爆炸與最後的大爆炸。
    if (!this.warming) {
      if (b.state === 'dying') {
        this.explodeTimer -= dt;
        if (this.explodeTimer <= 0) {
          this.explodeTimer = 0.28;
          const ang = Math.random() * Math.PI * 2;
          this.p.x = b.position.x + Math.cos(ang) * 1.8;
          this.p.y = b.position.y + (Math.random() - 0.4) * 2.4;
          this.p.z = b.position.z + Math.sin(ang) * 1.8;
          this.options.onExplosion?.(this.p, 1.6 + Math.random(), false);
        }
      }
      if (this.wasState === 'dying' && b.state === 'dead') {
        b.getCenter(this.p);
        this.options.onExplosion?.(this.p, 6, true);
      }
      this.wasState = b.state;
    }
    const visible = this.warming || (b.state !== 'idle' && b.state !== 'dead');
    this.setBodyVisible(visible);
    // 發光顏色（狂暴時偏紅並脈動、轉換時閃爍）。
    const enr = b.enraged ? 0.5 + 0.5 * Math.sin(time * 9) : 0;
    this.color.setHex(st.glowColor).lerp(this.color2.setHex(st.enrageColor), b.enraged ? 0.75 : 0);
    let gi = calibratedGlow(st.glowColor, st.glowIntensity) * (1 + enr * 0.6);
    if (b.state === 'transition') gi *= flicker(0.7 + 0.6 * Math.abs(Math.sin(time * 14)));
    if (b.state === 'dying') gi *= flicker(Math.random() < 0.3 ? 0.2 : 1);
    if (b.phaseIndex >= 2 && b.state !== 'transition') gi *= 1.25;
    this.matGlow.color.copy(this.color).multiplyScalar(gi * gs);
    this.matArmorGlow.color.setHex(st.armorColor).multiplyScalar(calibratedGlow(st.armorColor, st.glowIntensity) * gs);
    const weakOn = b.weakExposed && b.state === 'fight';
    this.matWeak.color.setHex(roleHex('weak')).multiplyScalar(calibratedGlow(roleHex('weak'), st.glowIntensity) * (weakOn ? 1.25 + 0.25 * Math.sin(time * 8) : 0.6) * gs);
    const fl = Math.max(0, b.flash) * st.flashIntensity;
    this.matBody.emissive.setRGB(fl * 0.35, fl * 0.18, fl * 0.12);
    this.matTrim.emissive.setRGB(fl * 0.25, fl * 0.12, fl * 0.08);
    if (!visible) {
      this.renderEffects(alpha, time, gs);
      return;
    }
    // 位置、自轉。
    const px = b.prevPosition.x + (b.position.x - b.prevPosition.x) * alpha;
    const py = b.prevPosition.y + (b.position.y - b.prevPosition.y) * alpha;
    const pz = b.prevPosition.z + (b.position.z - b.prevPosition.z) * alpha;
    const spin = b.prevSpin + (b.spin - b.prevSpin) * alpha;
    const open = b.prevOpen01 + (b.open01 - b.prevOpen01) * alpha;
    const emit = b.prevEmitters01 + (b.emitters01 - b.prevEmitters01) * alpha;
    if (!this.warming) {
      this.body.position.set(px, py, pz);
      this.body.rotation.set(0, spin, 0);
    }
    // 死亡時傾斜晃動。
    if (b.state === 'dying') this.body.rotation.set(Math.sin(time * 23) * 0.06, spin, Math.cos(time * 19) * 0.08 + Math.min(0.5, b.stateTime * 0.12));
    // 裝甲板：裝甲層打光後消失（第三階段）。
    this.armor.visible = this.warming || b.defense.armor > 0 || b.defense.maxArmor <= 0;
    // 發射器：伸出／收回。
    const s = BOSS_SHAPE;
    for (let i = 0; i < 2; i++) {
      const g = this.arms[i]!;
      const r = s.emitterIn + (s.emitterOut - s.emitterIn) * emit;
      g.position.set(i === 0 ? r : -r, s.emitterY, 0);
      g.scale.setScalar(0.35 + 0.65 * emit);
      g.visible = emit > 0.02 || this.warming;
    }
    // 蓋瓣。
    for (let i = 0; i < 4; i++) {
      const g = this.petals[i]!;
      petalTransform(i, open, this.tmpV, this.tmpQ);
      g.position.copy(this.tmpV);
      g.quaternion.copy(this.tmpQ);
    }
    // 晶核：升起、亮度隨開合。
    const coreY = py + s.coreY + s.coreRise * open;
    this.core.position.set(this.body.position.x, this.body.position.y - py + coreY, this.body.position.z);
    const cu = this.coreMat.uniforms;
    const coreHot = b.enraged ? st.enrageColor : st.coreColor;
    (cu.uHot!.value as THREE.Color).setHex(coreHot).multiplyScalar(calibratedGlow(coreHot, st.coreIntensity) * gs);
    (cu.uDeep!.value as THREE.Color).setHex(st.glowColor).multiplyScalar(0.6 * gs);
    cu.uTime!.value = time;
    cu.uOpen!.value = open;
    cu.uFlash!.value = b.state === 'fight' && b.phase.weak === 'core' ? Math.max(0, b.flash) : 0;
    for (let i = 0; i < 2; i++) {
      const ring = this.coreRings[i]!;
      ring.position.copy(this.core.position);
      ring.rotation.set(time * (0.9 + i * 0.6) + i, time * (1.3 - i * 0.4), i * 0.7);
      ring.visible = open > 0.05 || this.warming;
    }
    // 護盾泡：第一階段（護盾 > 0）；開場與轉換時是淡白色的無敵外殼。
    const su = this.shieldMat.uniforms;
    const immune = b.state === 'intro' || b.state === 'transition';
    const shieldFrac = b.defense.maxShield > 0 ? b.defense.shield / b.defense.maxShield : 0;
    let sa = 0;
    if (immune) sa = st.shieldOpacity * (0.6 + 0.25 * Math.sin(time * 6));
    else if (b.state === 'fight' && shieldFrac > 0) sa = st.shieldOpacity * (0.35 + 0.65 * shieldFrac);
    if (this.warming) sa = st.shieldOpacity;
    const sc = immune ? st.immuneColor : st.shieldColor;
    (su.uColor!.value as THREE.Color).setHex(sc).multiplyScalar(calibratedGlow(sc, 1.6) * gs);
    su.uAlpha!.value = sa;
    su.uTime!.value = time;
    su.uFlash!.value = Math.max(b.immuneFlash * 0.8, shieldFrac > 0 ? b.flash * 0.5 : 0);
    this.shield.visible = sa > 0.01;
    this.shield.position.set(this.body.position.x, this.body.position.y + 0.1, this.body.position.z);
    this.renderEffects(alpha, time, gs);
  }

  private setBodyVisible(on: boolean): void {
    if (this.body.visible === on && this.core.visible === on) return;
    this.body.visible = on;
    this.core.visible = on;
    for (const r of this.coreRings) r.visible = on;
    if (!on) this.shield.visible = false;
  }

  private renderEffects(alpha: number, time: number, gs: number): void {
    const sys = this.sys;
    const st = this.style;
    this.renderRings(alpha, time, gs);
    this.cast.render(gs, this.warming);
    this.sprout.render(time, gs, this.warming);
    // ── 雷射牆 ──
    const f = sys.lasers;
    const wg = this.walls.geometry;
    const uvAttr = wg.getAttribute('aUv') as THREE.BufferAttribute;
    const uv = uvAttr.array as Float32Array;
    const pos = this.wallPos;
    let quads = 0;
    const wu = this.wallMat.uniforms;
    if (f.busy || this.warming) {
      const n = Math.min(MAX_WALLS, this.warming ? 3 : f.walls);
      const ang = f.prevAngle + (f.angle - f.prevAngle) * (f.stage === 'active' ? alpha : 1);
      const o = this.warming ? this.body.position : f.origin;
      const showWall = f.stage === 'active' || f.stage === 'fade' || this.warming;
      for (let i = 0; i < n; i++) {
        const a = ang + (i * Math.PI * 2) / Math.max(1, f.walls || 3);
        const cx = Math.cos(a);
        const cz = Math.sin(a);
        const r0 = f.innerRadius;
        const r1 = this.warming ? 6 : (f.lengths[i] ?? f.outerRadius);
        if (showWall) {
          // 直立的光牆（高 f.height）。
          const q = quads++;
          writeQuad(pos, uv, q, o.x + cx * r0, o.y, o.z + cz * r0, o.x + cx * r1, o.y, o.z + cz * r1, f.height || 1, r1 - r0);
        }
        // 地面預警線（預警中；寬 0.5 m）。
        if (f.stage === 'warn' || this.warming) {
          const q = MAX_WALLS + i;
          const sx = -cz * 0.25;
          const sz = cx * 0.25;
          const b = q * 12;
          const y = o.y + 0.05;
          const ax = o.x + cx * r0;
          const az = o.z + cz * r0;
          const bx = o.x + cx * r1;
          const bz = o.z + cz * r1;
          pos[b] = ax - sx;
          pos[b + 1] = y;
          pos[b + 2] = az - sz;
          pos[b + 3] = bx - sx;
          pos[b + 4] = y;
          pos[b + 5] = bz - sz;
          pos[b + 6] = bx + sx;
          pos[b + 7] = y;
          pos[b + 8] = bz + sz;
          pos[b + 9] = ax + sx;
          pos[b + 10] = y;
          pos[b + 11] = az + sz;
          const u = q * 8;
          uv[u] = 0;
          uv[u + 1] = 0;
          uv[u + 2] = 1;
          uv[u + 3] = 0;
          uv[u + 4] = 1;
          uv[u + 5] = 1;
          uv[u + 6] = 0;
          uv[u + 7] = 1;
        }
      }
      // 沒用到的直立牆槽位清空（退化）。
      for (let q = quads; q < MAX_WALLS; q++) writeQuad(pos, uv, q, 0, -1000, 0, 0, -1000, 0, 0, 0);
      if (!(f.stage === 'warn' || this.warming)) for (let q = MAX_WALLS; q < MAX_WALLS * 2; q++) writeQuad(pos, uv, q, 0, -1000, 0, 0, -1000, 0, 0, 0);
      (wg.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      uvAttr.needsUpdate = true;
      wg.setDrawRange(0, MAX_WALLS * 2 * 6);
      this.walls.visible = true;
      const color = sys.def.attacks.find((x) => x.kind === 'laserWalls')?.color ?? 0xff3a2a;
      (wu.uColor!.value as THREE.Color).setHex(color).multiplyScalar(calibratedGlow(color, st.laserIntensity) * gs);
      wu.uTime!.value = time;
      wu.uWarn!.value = this.warming ? 0.5 : f.warnProgress;
      wu.uAlpha!.value = f.stage === 'fade' ? Math.max(0, 1 - f.time / 0.35) : 1;
    } else this.walls.visible = false;

    // ── 地面電弧 ──
    const arcs = sys.arcs;
    const au = this.arcMat.uniforms;
    if ((arcs.busy && arcs.pattern) || this.warming) {
      const zones = this.warming ? [{ r0: 0, r1: 10, a0: 0, a1: 360 }] : arcs.pattern!.zones;
      const n = Math.min(4, zones.length);
      const arr = au.uZones!.value as THREE.Vector4[];
      for (let i = 0; i < n; i++) {
        const z = zones[i]!;
        arr[i]!.set(z.r0, z.r1, (z.a0 * Math.PI) / 180, (z.a1 * Math.PI) / 180);
      }
      au.uCount!.value = n;
      au.uStage!.value = arcs.stage === 'warn' ? 0 : arcs.stage === 'active' ? 1 : 2;
      au.uProgress!.value = arcs.stage === 'warn' ? arcs.warnProgress : arcs.stage === 'fade' ? arcs.fadeProgress : 0;
      au.uTime!.value = time;
      au.uWarnAlpha!.value = st.arcWarnAlpha;
      au.uActiveAlpha!.value = st.arcActiveAlpha;
      const color = sys.def.attacks.find((x) => x.kind === 'arcZones')?.color ?? 0x8a5cff;
      (au.uColor!.value as THREE.Color).setHex(color).multiplyScalar(calibratedGlow(color, st.arcIntensity) * gs);
      this.arc.visible = true;
    } else this.arc.visible = false;

    // ── 追蹤飛彈 ──
    let k = 0;
    this.plumes.begin();
    const missileColor = sys.def.attacks.find((x) => x.kind === 'missiles')?.color ?? 0xff7a1a;
    const plumeI = calibratedGlow(missileColor, 2.6) * gs;
    for (const m of sys.missiles.missiles) {
      if (!m.alive || k >= MISSILE_CAP) continue;
      const x = m.previousPosition.x + (m.position.x - m.previousPosition.x) * alpha;
      const y = m.previousPosition.y + (m.position.y - m.previousPosition.y) * alpha;
      const z = m.previousPosition.z + (m.position.z - m.previousPosition.z) * alpha;
      const v = m.velocity;
      const l = Math.hypot(v.x, v.y, v.z) || 1;
      // 本地 -Z（彈頭）對齊速度。
      this.tmpV.set(v.x / l, v.y / l, v.z / l);
      this.tmpQ.setFromUnitVectors(FORWARD_Z, this.tmpV);
      this.tmpM.compose(this.vec(x, y, z), this.tmpQ, this.tmpS);
      this.missileBody.setMatrixAt(k, this.tmpM);
      this.missileTip.setMatrixAt(k, this.tmpM);
      this.plumes.add(m, alpha, st.missileRadius, st.missileTrail, missileColor, plumeI);
      k++;
    }
    if (this.warming && k === 0) {
      this.tmpM.makeTranslation(this.body.position.x + 3, this.body.position.y, this.body.position.z);
      this.missileBody.setMatrixAt(0, this.tmpM);
      this.missileTip.setMatrixAt(0, this.tmpM);
      k = 1;
    }
    this.missileBody.count = k;
    this.missileTip.count = k;
    this.missileBody.visible = k > 0;
    this.missileTip.visible = k > 0;
    if (k > 0) {
      this.missileBody.instanceMatrix.needsUpdate = true;
      this.missileTip.instanceMatrix.needsUpdate = true;
    }
    this.plumes.end();

    // ── 入口屏障（淡入淡出）──
    const target = sys.barrierClosed || this.warming ? 1 : 0;
    this.barrierAlpha += (target - this.barrierAlpha) * 0.12;
    if (Math.abs(this.barrierAlpha - target) < 0.01) this.barrierAlpha = target;
    const bu = this.barrierMat.uniforms;
    (bu.uColor!.value as THREE.Color).setHex(st.barrierColor).multiplyScalar(calibratedGlow(st.barrierColor, 2) * gs);
    bu.uAlpha!.value = this.barrierAlpha * 0.9;
    bu.uTime!.value = time;
    this.barrier.visible = this.barrierAlpha > 0.01;
  }

  private readonly vtmp = new THREE.Vector3();
  private vec(x: number, y: number, z: number): THREE.Vector3 {
    return this.vtmp.set(x, y, z);
  }

  /** 預警外觀（掛在 EnemyManager.telegraphHooks；和敵人的預警同一個 draw call）。 */
  telegraph(tg: TelegraphVisuals, time: number, alpha: number): void {
    const sys = this.sys;
    const b = sys.boss;
    if (b.state === 'idle' || b.state === 'dead') return;
    const px = b.prevPosition.x + (b.position.x - b.prevPosition.x) * alpha;
    const py = b.prevPosition.y + (b.position.y - b.prevPosition.y) * alpha;
    const pz = b.prevPosition.z + (b.position.z - b.prevPosition.z) * alpha;
    const base = this.q;
    base.x = px;
    base.y = py;
    base.z = pz;
    const spin = b.prevSpin + (b.spin - b.prevSpin) * alpha;
    // 雷射牆：發射器 → 原點的直光束（預警時細、作用時鎖定變粗）。
    const f = sys.lasers;
    if (f.busy && f.stage !== 'fade') {
      const color = sys.def.attacks.find((x) => x.kind === 'laserWalls')?.color ?? 0xff3a2a;
      for (let i = 0; i < 2; i++) {
        const e = b.emitterCenter(i, this.p, spin, base);
        this.r.x = f.origin.x;
        this.r.y = f.origin.y + 0.05;
        this.r.z = f.origin.z;
        tg.laser(e, this.r, f.warnProgress, f.stage === 'active', color, time, 1.6);
        tg.charge(e, f.stage === 'warn' ? f.warnProgress : 1, color, time, 1.4);
      }
      if (f.stage === 'warn') tg.ground(f.origin, f.innerRadius, f.warnProgress, color, time);
    }
    // 霜環（M5-04a）：機體 → 地面的蓄力光束與起始範圍；放出後由光環顯示。
    const rf = sys.rings;
    if (rf.stage === 'warn') {
      const color = sys.def.attacks.find((x) => x.kind === 'ringWave')?.color ?? 0x5fd4ff;
      this.r.x = rf.origin.x;
      this.r.y = rf.origin.y + 0.05;
      this.r.z = rf.origin.z;
      tg.laser(base, this.r, rf.warnProgress, false, color, time, 6);
      tg.charge(this.r, rf.warnProgress, color, time, 2.5);
      tg.ground(rf.origin, rf.innerRadius + 2.5, rf.warnProgress, color, time);
    }
    // 落冰（M5-04a）：範圍圈（進度 = 落地倒數）與落下的冰柱；落地瞬間的閃光。
    const ic = sys.icefall;
    const ia = ic.attack;
    if (ic.busy && ia) {
      if (ic.stage === 'warn') {
        this.r.x = px;
        this.r.y = py + BOSS_SHAPE.rimY + 0.6;
        this.r.z = pz;
        tg.charge(this.r, ic.warnProgress, ia.color, time, 2.4);
      }
      for (const d of ic.drops) {
        if (d.landed) {
          if (d.age < 0.15) tg.charge(d.pos, 1, ia.color, time, 3);
          continue;
        }
        const k = 1 - d.left / Math.max(0.05, ia.fallTime);
        tg.ground(d.pos, ia.radius, k, ia.color, time);
        // 最後 0.35 s 才從 16 m 高處落下。
        const fall = Math.min(1, d.left / 0.35);
        this.p.x = this.r.x = d.pos.x;
        this.p.z = this.r.z = d.pos.z;
        this.r.y = d.pos.y + fall * 16;
        this.p.y = this.r.y + 2.6;
        tg.laser(this.p, this.r, 1, true, ia.color, time, 4);
      }
    }
    this.cast.telegraph(tg, time, base);
    // 根列與花區（M5-04c）。
    this.sprout.telegraph(tg, time, base);
    // 投射物：飛彈的鎖定線（Boss → 玩家）與發射口的蓄力光；能量彈的蓄力光。
    const pr = sys.projectile;
    if (pr && !pr.firing) {
      const prog = Math.min(1, pr.time / Math.max(0.05, pr.attack.warn));
      b.getCenter(this.p);
      this.p.x = px;
      this.p.y = py + 1.6;
      this.p.z = pz;
      if (pr.attack.kind === 'missiles') {
        tg.laser(this.p, sys.aim, prog, prog > 0.6, pr.attack.color, time, 1.3);
        for (let i = 0; i < 4; i++) {
          const ang = spin + (i / 4) * Math.PI * 2;
          this.r.x = px + Math.cos(ang) * 1.6;
          this.r.y = py + 1.6;
          this.r.z = pz - Math.sin(ang) * 1.6;
          tg.charge(this.r, prog, pr.attack.color, time, 0.9);
        }
      } else {
        const dx = sys.aim.x - px;
        const dy = sys.aim.y - py;
        const dz = sys.aim.z - pz;
        const l = Math.hypot(dx, dy, dz) || 1;
        this.r.x = px + (dx / l) * 2.6;
        this.r.y = py + (dy / l) * 2.6;
        this.r.z = pz + (dz / l) * 2.6;
        tg.charge(this.r, prog, pr.attack.color, time, 2);
      }
    }
    // 召喚：生成點的蓄力光。
    const sm = sys.summon;
    if (sm) {
      const prog = Math.min(1, sm.time / Math.max(0.05, sm.attack.warn));
      for (const p of sm.points) tg.charge(p, prog, sm.attack.color, time, 2.2);
    }
    // 晶核開啟預警：晶核上方的大蓄力光。
    if (b.core === 'opening') {
      const c = b.phase.coreCycle;
      const prog = c ? Math.min(1, b.coreTime / Math.max(0.05, c.opening)) : 1;
      this.r.x = px;
      this.r.y = py + BOSS_SHAPE.rimY + 0.6;
      this.r.z = pz;
      tg.charge(this.r, prog, roleHex('weak'), time, 3);
    }
  }

  // ── 預熱 ───────────────────────────────────────────────

  /** 載入時把模型與特效放在 at（讓受光、陰影深度、特效的著色器在載入時編譯）；之後 endWarmup。 */
  warmup(at: Readonly<Vec3Like>): void {
    this.warming = true;
    this.body.position.set(at.x, at.y + 3, at.z);
    this.render(1, 0, 0);
  }

  endWarmup(): void {
    this.warming = false;
    this.render(1, 0, 0);
  }

  dispose(): void {
    this.sprout.dispose();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const m of [this.matBody, this.matTrim, this.matArmor, this.matGlow, this.matArmorGlow, this.matWeak, this.coreMat, this.shieldMat, this.wallMat, this.arcMat, this.barrierMat]) m.dispose();
    this.cast.dispose();
    this.plumes.material.dispose();
    this.root.removeFromParent();
  }
}

const FORWARD_Z = new THREE.Vector3(0, 0, -1);

/** 寫一個直立四邊形（a → b 的底邊，高 h）；u 沿長度（公尺），v 沿高度。 */
function writeQuad(pos: Float32Array, uv: Float32Array, q: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, h: number, len: number): void {
  const o = q * 12;
  pos[o] = ax;
  pos[o + 1] = ay;
  pos[o + 2] = az;
  pos[o + 3] = bx;
  pos[o + 4] = by;
  pos[o + 5] = bz;
  pos[o + 6] = bx;
  pos[o + 7] = by + h;
  pos[o + 8] = bz;
  pos[o + 9] = ax;
  pos[o + 10] = ay + h;
  pos[o + 11] = az;
  const u = q * 8;
  uv[u] = 0;
  uv[u + 1] = 0;
  uv[u + 2] = len;
  uv[u + 3] = 0;
  uv[u + 4] = len;
  uv[u + 5] = 1;
  uv[u + 6] = 0;
  uv[u + 7] = 1;
}

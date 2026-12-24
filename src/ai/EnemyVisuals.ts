// 敵人外觀（M3-01；M3-02 擴充）：程序生成。每種敵人（EnemyDef.visual.parts）依「動畫群組 × 材質」合併成幾個 InstancedMesh，
// 同種敵人共用（每個群組一個 draw call，與數量無關；沒有實例時整個網格不畫）。受光部位共用一個 MeshStandardMaterial
// （instanceColor 上色、命中閃光、狀態染色），發光部位用 MaterialLibrary 的發光材質（亮度依 M2-00 定標：顏色 × 強度 ≥ GLOW_TARGET），
// 發光部位也有 instanceColor（亮度倍率：預警時眼睛變亮、蟎雷引爆前閃爍、受擊閃一下）。
// 敵方投射物用 PlasmaBolts、預警用 TelegraphVisuals（各一個 draw call）。
//
// 程序動畫：腿（legL／legR 雙足；legFL／legFR／legBL／legBR 四足對角步態）依移動距離擺動、上半身（bob）起伏、旋轉環（spin）、
// 履帶輪（wheel）、翅膀拍動（flapL／flapR）；飛行敵人浮動並依速度前傾；預警跳撲與重擊時身體下蹲；受擊時抖動。
// 超過 AI_CONFIG.animLodDistance 的敵人只畫靜態姿勢（簡化遠處動畫）。
// M3-02：正面能量盾（shield 材質，半透明；盾放下時隱藏、擋下傷害時閃亮）、織網者護盾泡泡（fresnel，一個 draw call）、
// 死亡碎片（shatter：機體與發光碎塊受重力彈跳後縮小消失，兩個 draw call）；死亡時本體閃白後立即碎裂。
// 著色器預熱：warmupPose() 在載入時每個網格放一個實例（main 在 runWarmup 前呼叫，之後 endWarmup()），
// 第一次生成敵人時不會再編譯著色器（含陰影深度）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { EnemyDef, PartAnim, PartMaterial, VisualPart } from '@/ai/EnemyDef';
import type { Enemy } from '@/ai/Enemy';
import { FlyingLocomotion } from '@/ai/locomotion';
import { FX_LOOK_UNIFORMS } from '@/fx/instanced';
import { PlasmaBolts } from '@/fx/PlasmaBolts';
import { TelegraphVisuals } from '@/ai/Telegraphs';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { calibratedGlow } from '@/world/LookProfile';
import type { Vec3Like } from '@/physics/Physics';

export interface GlowProvider {
  glowMaterial(color: number, intensity: number): THREE.MeshBasicMaterial;
}

export interface EnemyVisualStyle {
  roughness: number;
  metalness: number;
  /** 發光與弱點的最低強度（實際強度 = max(這個值, 定標強度)，亮度至少 GLOW_TARGET）。 */
  glowIntensity: number;
  weakIntensity: number;
  flashColor: number;
  frozenTint: number;
  tintStrength: number;
  /** 走路步幅（m／週期，乘上身高 / 1.85）與腿擺角度（度）。 */
  strideLength: number;
  legSwingDeg: number;
  bobHeight: number;
  spinSpeed: number;
  /** 飛行前傾（度，滿速時）。 */
  flyLeanDeg: number;
  /** 翅膀拍動頻率（Hz）與角度（度）。 */
  flapHz: number;
  flapDeg: number;
  /** 預警跳撲與重擊時的下蹲（× 身高）。 */
  windupCrouch: number;
  /** 預警時發光部位的亮度增加（倍率 1 + 這個值 × 進度）。 */
  windupGlow: number;
  /** 受擊抖動幅度（m，乘上命中閃光）。 */
  hitShake: number;
  /** 正面能量盾：不透明度、擋下時的閃亮倍率。 */
  shieldOpacity: number;
  shieldFlash: number;
  /** 護盾泡泡：顏色、不透明度、大小倍率。 */
  bubbleColor: number;
  bubbleOpacity: number;
  bubbleScale: number;
  /** 死亡：本體閃白後多久碎裂（s）、碎片數（基礎 + 每公尺身高）、碎片壽命（s）、爆開速度（m/s）、重力、彈性。 */
  shatterDelay: number;
  debrisBase: number;
  debrisPerMeter: number;
  debrisGlow: number;
  debrisLife: number;
  debrisSpeed: number;
  debrisGravity: number;
  debrisBounce: number;
}

export const ENEMY_VISUAL_STYLE: EnemyVisualStyle = {
  roughness: 0.5,
  metalness: 0.55,
  glowIntensity: 2.4,
  weakIntensity: 2.6,
  flashColor: 0xfff0a0,
  frozenTint: 0x9fd8ff,
  tintStrength: 0.55,
  strideLength: 1.7,
  legSwingDeg: 28,
  bobHeight: 0.05,
  spinSpeed: 4,
  flyLeanDeg: 14,
  flapHz: 16,
  flapDeg: 28,
  windupCrouch: 0.07,
  windupGlow: 0.9,
  hitShake: 0.05,
  shieldOpacity: 0.5,
  shieldFlash: 2.5,
  bubbleColor: 0x2dffb0,
  bubbleOpacity: 0.55,
  bubbleScale: 1,
  shatterDelay: 0.08,
  debrisBase: 6,
  debrisPerMeter: 5,
  debrisGlow: 3,
  debrisLife: 1.6,
  debrisSpeed: 5.5,
  debrisGravity: 16,
  debrisBounce: 0.35,
};

export const ENEMY_VISUAL_PANEL: ConfigSchema<EnemyVisualStyle> = {
  legSwingDeg: { label: '腿擺角度°', min: 0, max: 60, step: 1 },
  strideLength: { label: '步幅 m', min: 0.3, max: 4, step: 0.05 },
  flapHz: { label: '翅膀拍動 Hz', min: 0, max: 40, step: 0.5 },
  flapDeg: { label: '翅膀角度°', min: 0, max: 60, step: 1 },
  windupCrouch: { label: '預警下蹲（× 身高）', min: 0, max: 0.3, step: 0.005 },
  windupGlow: { label: '預警發光增加', min: 0, max: 3, step: 0.05 },
  hitShake: { label: '受擊抖動 m', min: 0, max: 0.3, step: 0.005 },
  shieldOpacity: { label: '能量盾不透明度', min: 0, max: 1, step: 0.01 },
  shieldFlash: { label: '能量盾擋下閃亮', min: 0, max: 6, step: 0.1 },
  bubbleOpacity: { label: '護盾泡泡不透明度', min: 0, max: 1, step: 0.01 },
  bubbleScale: { label: '護盾泡泡大小', min: 0.5, max: 2, step: 0.05 },
  shatterDelay: { label: '碎裂延遲 s', min: 0, max: 0.5, step: 0.01 },
  debrisBase: { label: '碎片基礎數', min: 0, max: 30, step: 1 },
  debrisPerMeter: { label: '碎片／公尺身高', min: 0, max: 20, step: 0.5 },
  debrisGlow: { label: '發光碎片數', min: 0, max: 10, step: 1 },
  debrisLife: { label: '碎片壽命 s', min: 0.2, max: 5, step: 0.1 },
  debrisSpeed: { label: '碎片速度 m/s', min: 0, max: 20, step: 0.1 },
  debrisGravity: { label: '碎片重力', min: 0, max: 40, step: 0.5 },
  debrisBounce: { label: '碎片彈性', min: 0, max: 0.9, step: 0.01 },
};

interface PartGroup {
  readonly anim: PartAnim;
  readonly material: PartMaterial;
  readonly mesh: THREE.InstancedMesh;
  readonly pivot: THREE.Vector3;
  readonly baseColor: THREE.Color;
  /** 履帶輪半徑（wheel）。 */
  readonly wheelRadius: number;
}

interface KindMeshes {
  readonly def: EnemyDef;
  readonly groups: PartGroup[];
  count: number;
}

/** 死亡碎片。 */
interface Chunk {
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
  wx: number;
  wy: number;
  wz: number;
  size: number;
  age: number;
  life: number;
  floor: number;
  glow: boolean;
  readonly color: THREE.Color;
}

const _m = new THREE.Matrix4();
const _a = new THREE.Matrix4();
const _b = new THREE.Matrix4();
const _c = new THREE.Color();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _white = new THREE.Color(1, 1, 1);

/** 正腿相位（legL、legFL、legBR）與反相（legR、legFR、legBL）。 */
const LEG_SIGN: Partial<Record<PartAnim, number>> = { legL: 1, legFL: 1, legBR: 1, legR: -1, legFR: -1, legBL: -1 };

const bubbleVertex = /* glsl */ `
varying vec3 vNormalV;
varying vec3 vViewDir;
void main() {
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;
const bubbleFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec3 vNormalV;
varying vec3 vViewDir;
void main() {
  float f = 1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir)));
  float rim = pow(f, 2.2);
  // 六角格的掃描線（緩慢上移）。
  float scan = 0.5 + 0.5 * sin(vNormalV.y * 22.0 - uTime * 3.0);
  float a = clamp(rim * 0.95 + 0.06 + scan * 0.05, 0.0, 1.0) * uOpacity;
  // 深色內緣（亮背景上看得出邊界），外緣飽和亮色。
  vec3 col = mix(uColor * 0.25, uColor * 2.2, smoothstep(0.35, 0.85, f));
  gl_FragColor = vec4(col, a);
}
`;

// 正面能量盾（堡壘）：深色半透明的面板 + 飽和色的外框與緩慢上移的格線（白牆前看得出邊界、暗處也不刺眼）。
// instanceColor.r = 1 + 擋下閃亮（被打到時整片亮起來）。
const shieldVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vLocal;
varying float vFlash;
void main() {
  vUv = uv;
  vLocal = position;
  vFlash = 0.0;
#ifdef USE_INSTANCING_COLOR
  vFlash = instanceColor.r - 1.0;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;
const shieldFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
varying vec3 vLocal;
varying float vFlash;
void main() {
  vec2 c = abs(vUv - 0.5) * 2.0;
  float edge = max(c.x, c.y);
  float frame = smoothstep(0.86, 0.97, edge);
  // 菱形格線（緩慢上移）。
  vec2 g = vec2(vLocal.x * 3.2 + vLocal.y * 1.85, -vLocal.x * 3.2 + vLocal.y * 1.85) + uTime * 0.35;
  vec2 f = abs(fract(g) - 0.5);
  float line = smoothstep(0.43, 0.49, max(f.x, f.y));
  float flash = clamp(vFlash, 0.0, 4.0);
  float a = clamp((0.22 + line * 0.35 + frame * 1.6) * uOpacity + flash * 0.12, 0.0, 0.9);
  vec3 col = mix(uColor * 0.18, uColor * 2.2, clamp(frame + line * 0.35, 0.0, 1.0)) * (1.0 + flash * 0.6);
  gl_FragColor = vec4(col, a);
}
`;

export class EnemyVisuals {
  readonly root = new THREE.Group();
  readonly bolts: PlasmaBolts;
  readonly telegraphs: TelegraphVisuals;
  readonly lit: THREE.MeshStandardMaterial;
  /** 護盾泡泡、死亡碎片（M3-02）。 */
  readonly bubbles: THREE.InstancedMesh;
  readonly bubbleMaterial: THREE.ShaderMaterial;
  readonly debrisLit: THREE.InstancedMesh;
  readonly debrisGlow: THREE.InstancedMesh;
  private readonly kinds = new Map<string, KindMeshes>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly shieldMaterials = new Map<number, THREE.ShaderMaterial>();
  private readonly chunks: Chunk[] = [];
  private chunkCount = 0;
  private lastTime = NaN;
  private warmup = false;
  /** 累計（監看、測試）。 */
  readonly stats = { shattered: 0, debris: 0 };

  constructor(
    private readonly glow: GlowProvider,
    readonly style: EnemyVisualStyle = ENEMY_VISUAL_STYLE,
    readonly capacityPerKind = 48,
    boltCapacity = 128,
    readonly debrisCapacity = 360,
    readonly bubbleCapacity = 48,
  ) {
    this.root.name = 'enemies';
    this.lit = new THREE.MeshStandardMaterial({ name: 'enemy:lit', color: 0xffffff, roughness: style.roughness, metalness: style.metalness });
    this.bolts = new PlasmaBolts(boltCapacity);
    this.bolts.mesh.name = 'enemy:bolts';
    this.root.add(this.bolts.mesh);
    this.telegraphs = new TelegraphVisuals();
    this.root.add(this.telegraphs.mesh);
    // 護盾泡泡。
    const sphere = new THREE.SphereGeometry(1, 24, 16);
    this.geometries.push(sphere);
    this.bubbleMaterial = new THREE.ShaderMaterial({
      name: 'enemy:bubble',
      vertexShader: bubbleVertex,
      fragmentShader: bubbleFragment,
      uniforms: { uColor: { value: new THREE.Color(style.bubbleColor) }, uOpacity: { value: style.bubbleOpacity }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.bubbles = new THREE.InstancedMesh(sphere, this.bubbleMaterial, bubbleCapacity);
    this.bubbles.name = 'enemy:bubbles';
    this.bubbles.count = 0;
    this.bubbles.visible = false;
    this.bubbles.frustumCulled = false;
    this.bubbles.renderOrder = 5;
    this.bubbles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.bubbles);
    // 死亡碎片：受光（機體色）與發光（眼睛、弱點色）。
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.geometries.push(box);
    this.debrisLit = new THREE.InstancedMesh(box, this.lit, debrisCapacity);
    this.debrisGlow = new THREE.InstancedMesh(box, this.glow.glowMaterial(0xffffff, 1), Math.max(8, Math.floor(debrisCapacity / 4)));
    for (const m of [this.debrisLit, this.debrisGlow]) {
      m.name = m === this.debrisLit ? 'enemy:debris' : 'enemy:debris-glow';
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < m.instanceMatrix.count; i++) m.setColorAt(i, _white);
      m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      this.root.add(m);
    }
    this.debrisLit.castShadow = true;
    for (let i = 0; i < debrisCapacity; i++) {
      this.chunks.push({ px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, wx: 0, wy: 0, wz: 0, size: 0.1, age: 0, life: 1, floor: 0, glow: false, color: new THREE.Color() });
    }
  }

  /** 已登記的種類。 */
  has(defId: string): boolean {
    return this.kinds.has(defId);
  }

  /** 登記一種敵人（建立合併幾何與 InstancedMesh；部署的敵人一併登記）。 */
  register(def: EnemyDef): void {
    if (this.kinds.has(def.id)) return;
    const buckets = new Map<string, { anim: PartAnim; material: PartMaterial; parts: VisualPart[] }>();
    for (const p of def.visual.parts) {
      const anim = p.anim ?? 'none';
      const key = `${anim}|${p.material}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { anim, material: p.material, parts: [] }));
      b.parts.push(p);
    }
    const groups: PartGroup[] = [];
    for (const b of buckets.values()) {
      const animParts = def.visual.parts.filter((p) => (p.anim ?? 'none') === b.anim);
      const pivot = pivotOf(b.anim, animParts);
      const geos = b.parts.map((p) => partGeometry(p, pivot));
      const geo = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!geo) continue;
      this.geometries.push(geo);
      const lit = b.material === 'body' || b.material === 'trim';
      const material = lit
        ? this.lit
        : b.material === 'shield'
          ? this.shieldMaterial(def.visual.shieldColor ?? def.visual.glowColor)
          : b.material === 'weak'
            ? this.glow.glowMaterial(def.visual.weakColor, calibratedGlow(def.visual.weakColor, this.style.weakIntensity))
            : this.glow.glowMaterial(def.visual.glowColor, calibratedGlow(def.visual.glowColor, this.style.glowIntensity));
      const mesh = new THREE.InstancedMesh(geo, material, this.capacityPerKind);
      mesh.name = `enemy:${def.id}:${b.anim}:${b.material}`;
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = lit;
      mesh.receiveShadow = lit;
      if (b.material === 'shield') mesh.renderOrder = 4;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const baseColor = lit ? new THREE.Color(b.material === 'trim' ? def.visual.trimColor : def.visual.bodyColor) : new THREE.Color(1, 1, 1);
      // 先建立 instanceColor（編譯時就帶 USE_INSTANCING_COLOR，之後不會換著色器）。
      for (let i = 0; i < this.capacityPerKind; i++) mesh.setColorAt(i, baseColor);
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      this.root.add(mesh);
      const first = animParts[0];
      groups.push({ anim: b.anim, material: b.material, mesh, pivot, baseColor, wheelRadius: first ? Math.max(0.05, Math.max(first.size[0], first.size[2]) / 2) : 0.3 });
    }
    this.kinds.set(def.id, { def, groups, count: 0 });
    for (const a of def.attacks) if (a.deployDef) this.register(a.deployDef);
  }

  private shieldMaterial(color: number): THREE.ShaderMaterial {
    let m = this.shieldMaterials.get(color);
    if (!m) {
      m = new THREE.ShaderMaterial({
        name: `enemy:shield:${color.toString(16)}`,
        vertexShader: shieldVertex,
        fragmentShader: shieldFragment,
        uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: this.style.shieldOpacity }, uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.NormalBlending,
      });
      this.shieldMaterials.set(color, m);
    }
    return m;
  }

  /** 預熱：每個網格放一個實例在 at 附近（載入時；之後 endWarmup）。 */
  warmupPose(at: Readonly<Vec3Like>): void {
    this.warmup = true;
    let k = 0;
    for (const kind of this.kinds.values()) {
      const x = at.x + (k++ - 1) * 2.5;
      for (const g of kind.groups) {
        _m.makeTranslation(x + g.pivot.x, at.y + g.pivot.y + (kind.def.locomotion === 'flying' ? 2 : 0), at.z + g.pivot.z);
        g.mesh.setMatrixAt(0, _m);
        g.mesh.count = 1;
        g.mesh.visible = true;
        g.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    for (const m of [this.bubbles, this.debrisLit, this.debrisGlow]) {
      _m.makeTranslation(at.x, at.y + 1, at.z);
      m.setMatrixAt(0, _m);
      m.count = 1;
      m.visible = true;
      m.instanceMatrix.needsUpdate = true;
    }
  }

  endWarmup(): void {
    this.warmup = false;
    for (const kind of this.kinds.values()) {
      for (const g of kind.groups) {
        g.mesh.count = 0;
        g.mesh.visible = false;
      }
    }
    for (const m of [this.bubbles, this.debrisLit, this.debrisGlow]) {
      m.count = 0;
      m.visible = false;
    }
  }

  /** 死亡碎裂：在敵人身體的範圍內生成碎片（往外、往上爆開）。 */
  shatter(e: Enemy): void {
    const st = this.style;
    const def = e.def;
    const m = def.movement;
    const p = e.loco.position;
    const flying = e.loco instanceof FlyingLocomotion;
    const floor = flying ? (e.loco as FlyingLocomotion).floorY : p.y;
    const baseY = flying ? p.y - m.radius : p.y;
    const h = flying ? Math.max(0.4, m.radius * 2) : m.height;
    const n = Math.max(0, Math.round(st.debrisBase + st.debrisPerMeter * h));
    const glowN = Math.max(0, Math.round(st.debrisGlow));
    const rng = e.rng;
    for (let i = 0; i < n + glowN; i++) {
      const c = this.allocChunk();
      if (!c) break;
      const glow = i >= n;
      const ang = rng.range(0, Math.PI * 2);
      const rr = m.radius * Math.sqrt(rng.float());
      c.px = p.x + Math.cos(ang) * rr;
      c.pz = p.z + Math.sin(ang) * rr;
      c.py = baseY + rng.range(0.15, 0.95) * h;
      const sp = st.debrisSpeed * rng.range(0.5, 1.2);
      c.vx = Math.cos(ang) * sp + e.loco.velocity.x * 0.5;
      c.vz = Math.sin(ang) * sp + e.loco.velocity.z * 0.5;
      c.vy = rng.range(0.4, 1.1) * sp;
      c.ax = rng.range(0, 6);
      c.ay = rng.range(0, 6);
      c.az = rng.range(0, 6);
      c.wx = rng.range(-14, 14);
      c.wy = rng.range(-14, 14);
      c.wz = rng.range(-14, 14);
      c.size = Math.max(0.05, h * rng.range(0.06, 0.16) * (glow ? 0.7 : 1));
      c.age = 0;
      c.life = st.debrisLife * rng.range(0.75, 1.25);
      c.floor = floor;
      c.glow = glow;
      if (glow) {
        const col = i % 2 === 0 ? def.visual.glowColor : def.visual.weakColor;
        c.color.setHex(col).multiplyScalar(calibratedGlow(col, st.glowIntensity));
      } else c.color.setHex(rng.float() < 0.65 ? def.visual.bodyColor : def.visual.trimColor);
    }
    this.stats.shattered++;
  }

  private allocChunk(): Chunk | null {
    if (this.chunkCount >= this.chunks.length) {
      // 滿了：回收最舊的（陣列前段）。
      const old = this.chunks.shift()!;
      this.chunks.push(old);
      this.chunkCount = this.chunks.length;
      this.stats.debris++;
      return old;
    }
    this.stats.debris++;
    return this.chunks[this.chunkCount++]!;
  }

  /** 存活中的碎片數。 */
  get debrisCount(): number {
    return this.chunkCount;
  }

  /** 立刻清掉所有碎片（特效展示台重播時）。 */
  clearDebris(): void {
    this.chunkCount = 0;
  }

  /** 畫面更新：依敵人的插值位置與動畫寫入實例。 */
  render(enemies: readonly Enemy[], alpha: number, time: number, camera: Readonly<Vec3Like>, animLodDistance: number, _corpseTime?: number): void {
    if (this.warmup) return;
    const dt = Number.isFinite(this.lastTime) ? Math.min(0.1, Math.max(0, time - this.lastTime)) : 0;
    this.lastTime = time;
    for (const kind of this.kinds.values()) kind.count = 0;
    const st = this.style;
    let bubbles = 0;
    for (const e of enemies) {
      if (e.life === 'dead') continue;
      // 死亡：閃白 shatterDelay 秒後碎裂（本體不再畫）。
      if (e.life === 'dying' && e.deadTime > st.shatterDelay) continue;
      const kind = this.kinds.get(e.def.id);
      if (!kind || kind.count >= this.capacityPerKind) continue;
      const i = kind.count++;
      const lp = e.loco.previous;
      const p = e.loco.position;
      let x = lp.x + (p.x - lp.x) * alpha;
      let y = lp.y + (p.y - lp.y) * alpha;
      let z = lp.z + (p.z - lp.z) * alpha;
      const yaw = lerpAngle(e.prevYaw, e.yaw, alpha);
      const far = Math.hypot(camera.x - x, camera.z - z) > animLodDistance;
      const flying = e.loco instanceof FlyingLocomotion;
      const speed = e.loco.horizontalSpeed;
      const moving = Math.min(1, speed / Math.max(0.5, e.def.movement.speed));
      const strideLen = st.strideLength * (e.def.movement.height / 1.85);
      const phase = (e.stride / Math.max(0.1, strideLen)) * Math.PI * 2 + e.animPhase;
      let bob = 0;
      let pitch = 0;
      const r = e.attacks;
      const windup = r.phase === 'windup' ? r.windupProgress : 0;
      const crouchKind = r.phase === 'windup' && (r.current?.kind === 'leap' || r.current?.kind === 'slam');
      if (!far) {
        if (flying) {
          bob = (e.loco as FlyingLocomotion).dashing ? 0 : Math.sin(time * Math.PI * 2 * 0.7 + e.animPhase) * 0.18;
          pitch = -moving * st.flyLeanDeg * (Math.PI / 180);
        } else bob = Math.abs(Math.sin(phase)) * st.bobHeight * moving;
        if (crouchKind) bob -= windup * st.windupCrouch * e.def.movement.height;
        // 受擊抖動。
        if (e.flash > 0 && e.life === 'alive') {
          const k = st.hitShake * e.flash;
          x += Math.sin(time * 83 + e.animPhase) * k;
          z += Math.cos(time * 71 + e.animPhase * 2) * k;
          y += Math.sin(time * 97) * k * 0.5;
        }
      }
      // 本體矩陣：T(pos) · Ry(yaw) · Rx(pitch) · S(scale)；精英與分裂子體的體型倍率（M3-03，Enemy.sizeScale）。
      _q.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ'));
      const ks = e.sizeScale;
      _a.compose(_v.set(x, y, z), _q, _s.set(ks, ks, ks));
      // 顏色：閃光、凍結染色。
      const flash = e.life === 'dying' ? 1 : e.flash;
      const frozen = e.frozen;
      // 發光亮度：預警時變亮；自爆（蟎雷）的預警閃爍越來越快；受擊時閃一下。
      let glowK = 1 + windup * st.windupGlow + flash * 0.6;
      if (r.phase === 'windup' && r.current?.selfDestruct) {
        const hz = 4 + 14 * windup;
        // 減少閃光：不閃，改成越接近引爆越亮。
        glowK = FX_LOOK_UNIFORMS.uFlicker.value < 1 || Math.sin(time * Math.PI * 2 * hz) > 0 ? 1.8 + windup : 0.35;
      }
      const shieldUp = e.shieldUp;
      const shieldK = 1 + e.shieldFlash * st.shieldFlash;
      for (const g of kind.groups) {
        let rx = 0;
        let ry = 0;
        let rz = 0;
        let dy = 0;
        const legSign = LEG_SIGN[g.anim];
        if (!far && e.life === 'alive') {
          if (legSign !== undefined) rx = legSign * Math.sin(phase) * st.legSwingDeg * (Math.PI / 180) * moving;
          else {
            switch (g.anim) {
              case 'bob':
              case 'head':
                dy = bob;
                break;
              case 'spin':
                ry = time * st.spinSpeed;
                dy = bob;
                break;
              case 'wheel':
                rx = -e.stride / g.wheelRadius;
                break;
              case 'flapL':
              case 'flapR':
                rz = (g.anim === 'flapL' ? 1 : -1) * Math.sin(time * Math.PI * 2 * st.flapHz + e.animPhase) * st.flapDeg * (Math.PI / 180);
                dy = bob;
                break;
            }
          }
        } else if (g.anim === 'bob' || g.anim === 'head' || g.anim === 'spin' || g.anim === 'flapL' || g.anim === 'flapR') dy = bob;
        // 群組矩陣：本體 · T(pivot + dy) · R(rx, ry, rz)
        _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
        const gs = g.material === 'shield' && !shieldUp ? 0.0001 : 1;
        _b.compose(_v.set(g.pivot.x, g.pivot.y + dy, g.pivot.z), _q, _s.set(gs, gs, gs));
        _m.multiplyMatrices(_a, _b);
        g.mesh.setMatrixAt(i, _m);
        if (g.material === 'body' || g.material === 'trim') {
          _c.copy(g.baseColor);
          if (frozen) _c.lerp(_tint.setHex(st.frozenTint), st.tintStrength);
          if (flash > 0) _c.lerp(_tint.setHex(st.flashColor), Math.min(1, flash));
        } else if (g.material === 'shield') _c.setScalar(shieldK);
        else _c.setScalar(glowK);
        g.mesh.setColorAt(i, _c);
      }
      // 護盾泡泡（被織網者保護中）。
      if (e.warded && e.life === 'alive' && bubbles < this.bubbleCapacity) {
        const m = e.def.movement;
        const rad = Math.max(m.radius * 1.5, (flying ? m.radius * 2 : m.height) * 0.62) * st.bubbleScale;
        const cy = flying ? y : y + m.centerY;
        _m.makeScale(rad, rad, rad).setPosition(x, cy, z);
        this.bubbles.setMatrixAt(bubbles++, _m);
      }
    }
    for (const kind of this.kinds.values()) {
      for (const g of kind.groups) {
        g.mesh.count = kind.count;
        g.mesh.visible = kind.count > 0;
        if (kind.count > 0) {
          g.mesh.instanceMatrix.clearUpdateRanges();
          g.mesh.instanceMatrix.addUpdateRange(0, kind.count * 16);
          g.mesh.instanceMatrix.needsUpdate = true;
          const ic = g.mesh.instanceColor!;
          ic.clearUpdateRanges();
          ic.addUpdateRange(0, kind.count * 3);
          ic.needsUpdate = true;
        }
      }
    }
    this.bubbles.count = bubbles;
    this.bubbles.visible = bubbles > 0;
    this.bubbleMaterial.uniforms.uTime!.value = time;
    this.bubbleMaterial.uniforms.uOpacity!.value = st.bubbleOpacity;
    if (bubbles > 0) this.bubbles.instanceMatrix.needsUpdate = true;
    for (const m of this.shieldMaterials.values()) {
      m.uniforms.uOpacity!.value = st.shieldOpacity;
      m.uniforms.uTime!.value = time;
    }
    this.renderDebris(dt);
  }

  /** 碎片：重力、地面彈跳、旋轉；最後 30% 的壽命縮小。 */
  private renderDebris(dt: number): void {
    const st = this.style;
    let nl = 0;
    let ng = 0;
    const capGlow = this.debrisGlow.instanceMatrix.count;
    let w = 0;
    for (let i = 0; i < this.chunkCount; i++) {
      const c = this.chunks[i]!;
      c.age += dt;
      if (c.age >= c.life) continue;
      // 保留：搬到前面（陣列保持緊密）。
      if (w !== i) {
        this.chunks[i] = this.chunks[w]!;
        this.chunks[w] = c;
      }
      w++;
      c.vy -= st.debrisGravity * dt;
      c.px += c.vx * dt;
      c.py += c.vy * dt;
      c.pz += c.vz * dt;
      c.ax += c.wx * dt;
      c.ay += c.wy * dt;
      c.az += c.wz * dt;
      const half = c.size / 2;
      if (c.py - half < c.floor) {
        c.py = c.floor + half;
        if (c.vy < 0) c.vy = -c.vy * st.debrisBounce;
        c.vx *= 0.6;
        c.vz *= 0.6;
        c.wx *= 0.6;
        c.wy *= 0.6;
        c.wz *= 0.6;
      }
      const t = c.age / c.life;
      const s = c.size * (t > 0.7 ? Math.max(0.01, 1 - (t - 0.7) / 0.3) : 1);
      _q.setFromEuler(_e.set(c.ax, c.ay, c.az));
      _m.compose(_v.set(c.px, c.py, c.pz), _q, _s.set(s, s, s));
      if (c.glow) {
        if (ng < capGlow) {
          this.debrisGlow.setMatrixAt(ng, _m);
          this.debrisGlow.setColorAt(ng, c.color);
          ng++;
        }
      } else {
        this.debrisLit.setMatrixAt(nl, _m);
        this.debrisLit.setColorAt(nl, c.color);
        nl++;
      }
    }
    this.chunkCount = w;
    for (const [m, n] of [
      [this.debrisLit, nl],
      [this.debrisGlow, ng],
    ] as const) {
      m.count = n;
      m.visible = n > 0;
      if (n > 0) {
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.needsUpdate = true;
      }
    }
  }

  /** 目前畫出的實例數（監看）。 */
  get drawn(): number {
    let n = 0;
    for (const k of this.kinds.values()) n += k.count;
    return n;
  }

  /** 網格數（draw call 上限估計）。 */
  get meshCount(): number {
    let n = 0;
    for (const k of this.kinds.values()) n += k.groups.length;
    return n;
  }

  /** 每種敵人的網格數（文件、測試）。 */
  meshCountOf(defId: string): number {
    return this.kinds.get(defId)?.groups.length ?? 0;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.lit.dispose();
    this.bubbleMaterial.dispose();
    for (const m of this.shieldMaterials.values()) m.dispose();
    this.bolts.dispose();
    this.telegraphs.dispose();
    this.root.removeFromParent();
  }
}

const _tint = new THREE.Color();

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/**
 * 動畫群組的樞紐點（取群組第一個部件）：腿在臀部（頂端）、翅膀在靠近身體的一側、頭／旋轉環／履帶輪在部件中心、其他在原點。
 */
function pivotOf(anim: PartAnim, parts: readonly VisualPart[]): THREE.Vector3 {
  const p = parts[0];
  if (!p) return new THREE.Vector3();
  switch (anim) {
    case 'legL':
    case 'legR':
    case 'legFL':
    case 'legFR':
    case 'legBL':
    case 'legBR':
      return new THREE.Vector3(p.offset[0], p.offset[1] + p.size[1] / 2, p.offset[2]);
    case 'flapL':
      return new THREE.Vector3(p.offset[0] + p.size[0] / 2, p.offset[1], p.offset[2]);
    case 'flapR':
      return new THREE.Vector3(p.offset[0] - p.size[0] / 2, p.offset[1], p.offset[2]);
    case 'head':
    case 'spin':
    case 'wheel':
      return new THREE.Vector3(p.offset[0], p.offset[1], p.offset[2]);
    default:
      return new THREE.Vector3();
  }
}

function partGeometry(p: VisualPart, pivot: THREE.Vector3): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  const [sx, sy, sz] = p.size;
  switch (p.shape) {
    case 'sphere':
      g = new THREE.SphereGeometry(0.5, 14, 10);
      g.scale(sx, sy, sz);
      break;
    case 'cylinder':
      g = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
      g.scale(sx, sy, sz);
      break;
    case 'cone':
      g = new THREE.ConeGeometry(0.5, 1, 12);
      g.scale(sx, sy, sz);
      break;
    case 'torus': {
      // 外徑 sx、管徑 sy；環面在 XZ 平面。
      const tube = Math.max(0.005, sy / 2);
      const radius = Math.max(tube, sx / 2 - tube);
      g = new THREE.TorusGeometry(radius, tube, 8, 24);
      g.rotateX(Math.PI / 2);
      g.scale(1, 1, sz / Math.max(1e-3, sx));
      break;
    }
    default:
      g = new THREE.BoxGeometry(sx, sy, sz);
  }
  if (p.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(p.rot.map((d) => (d * Math.PI) / 180) as [number, number, number]))));
  g.translate(p.offset[0] - pivot.x, p.offset[1] - pivot.y, p.offset[2] - pivot.z);
  return g;
}

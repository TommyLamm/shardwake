// 遠景的執行期（M7-08）：關卡載入時依規格（LevelData.vista；沒有的關卡用預設）建立整組網格，之後只改 uniform。
// - 全部的東西共用一個材質、一個著色器程式；換天候、換關卡都不會編譯新的著色器，也不用貼圖。
// - 網格名稱以 `sky:vista:` 開頭：環境貼圖拍攝時和天空一起留下；不投影、不收影、沒有碰撞、不進導航。
// - 主角由 LevelData.decor 裡標記 far 的巨像代表（RuinDecor 不畫它，LandmarkLife 的鳥群與碎石以它定位）。
// - 減少動態：旋轉與擺動停住、粒子不畫。低畫質不畫粒子。
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { ATMOSPHERE_UNIFORM } from '@/world/Atmosphere';
import type { LevelData } from '@/world/LevelData';
import { LIT_LIMIT } from '@/world/LookProfile';
import type { SceneLighting } from '@/world/Lighting';
import { beltNormal, type Sky } from '@/world/Sky';
import { skyDirection } from '@/world/skyDirection';
import { VISTA_QUALITY, composeVista, type VistaPlan, type VistaQuality } from '@/world/vista/compose';
import { VISTA_GROUND } from '@/world/vista/palette';
import { levelVista } from '@/world/vista/levels';
import { VISTA_CONFIG } from '@/world/vista/spec';
import { VISTA_GROUND_DROP, beltShardBatch, buildVistaMeshes, crackBatch, moteBatch, type VistaBatch } from '@/world/vista/vistaMesh';
import { VISTA_FRAGMENT, VISTA_VERTEX } from '@/world/vista/vistaShader';

export type VistaLevel = keyof typeof VISTA_QUALITY;

/** 看得到的效果的調校值（調參面板「遠景/外觀」）。 */
export const VISTA_LOOK = {
  /** 遠景燈火、熔流、眼縫、冰光的亮度（乘色調檔的燈火強度與全域發光倍率；× Bloom 閾值）。 */
  lamp: 1.2,
  molten: 0.95,
  seam: 2.4,
  ice: 0.5,
  /** 任務地圖裡巨星抬高幾度（神像看起來也比較高）。 */
  planetLift: 16,
  /** 大氣：在這個距離（m）達到色調檔的霧化值；超過 fadeStart 之後再加快。 */
  hazeRef: 440,
  fadeStart: 430,
  /** 雲海平面在觀看點下方幾公尺、交界的柔和度。 */
  seaDrop: 88,
  seaSoft: 26,
  /** 粒子的方盒（m）與亮度（× Bloom 閾值）。 */
  moteBox: 34,
  moteLevel: 0.42,
  embers: 420,
  pollen: 520,
};

export interface VistaOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sky: Sky;
  lighting: Pick<SceneLighting, 'config'>;
  /** 氣氛粒子的量（色調檔的大氣）。 */
  atmosphere: { config: { emberAmount: number; pollenAmount: number } };
  getBloomThreshold: () => number;
  bus?: EventBus<GameEvents>;
  getLevel: () => LevelData | null;
  reduceMotion?: () => boolean;
  /** 模擬時間倍率（暫停時 0）。 */
  timeScale?: () => number;
}

const FLAT = [0, 0, 0, 0];
const VISTA_RENDER_ORDER = 500;

export class Vista implements GameSystem {
  readonly name = 'vista';
  readonly order = SystemOrder.fx;
  readonly root = new THREE.Group();
  readonly material: THREE.ShaderMaterial;
  plan: VistaPlan | null = null;
  stats = { items: 0, triangles: 0, draws: 0, composeMs: 0, meshMs: 0 };
  /** 主角的網格（遠距陰影）。 */
  main: THREE.Mesh | null = null;
  private quality: VistaQuality = VISTA_QUALITY.high;
  private particles = true;
  private readonly level = new THREE.Group();
  private readonly props = new THREE.Group();
  private shards: THREE.Mesh | null = null;
  private readonly crack: THREE.Mesh;
  private readonly ember: THREE.Mesh;
  private readonly pollen: THREE.Mesh;
  private time = 0;
  private seaY = -VISTA_LOOK.seaDrop;
  private groundCover = 1;
  /** 調參面板的預覽：指定方位、當成史詩天候。 */
  readonly preview: { heading: number | null; epic: boolean } = { heading: null, epic: false };
  private epic = 0;
  /** Boss 狂暴：天空的裂紋更亮（0–1；M7-15）。 */
  rage = 0;

  /** 天空裂紋的亮度：色調檔的值，狂暴時加強。 */
  private get crackGlow(): number {
    return this.o.sky.config.crackStrength * (1 + this.rage) + this.rage * 0.35;
  }
  private readonly glass: THREE.ShaderMaterial;
  private shardKey = '';
  private readonly basis = new THREE.Matrix4();
  private readonly v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly o: VistaOptions) {
    const s = o.sky.dome.material.uniforms;
    this.material = new THREE.ShaderMaterial({
      name: 'sky:vista',
      vertexShader: VISTA_VERTEX,
      fragmentShader: VISTA_FRAGMENT,
      uniforms: {
        // 漸層與太陽方向直接共用天空的 uniform 物件：色調檔只要寫一次。
        ...Object.fromEntries(['uZenith', 'uHorizon', 'uGround', 'uBand', 'uPower', 'uBandStrength', 'uBandSharpness', 'uIntensity', 'uSunDir', 'uDetail'].map((k) => [k, s[k]!])),
        uTime: { value: 0 },
        uSun: { value: new THREE.Color() },
        uHemiSky: { value: new THREE.Color() },
        uHemiGround: { value: new THREE.Color() },
        uTint: { value: new THREE.Color(1, 1, 1) },
        uHaze: { value: new THREE.Vector4() },
        uSea: { value: new THREE.Vector4() },
        uSeaTone: { value: new THREE.Color() },
        uGlow: { value: new THREE.Vector4() },
        uLimit: { value: 0.5 },
        uMote: { value: new THREE.Vector4() },
        uProps: { value: new THREE.Vector2() },
        uMoteBox: { value: new THREE.Vector3() },
        uAspect: { value: 1 },
        swAtmo: { value: ATMOSPHERE_UNIFORM },
      },
    });
    // 不會動的網格沒有 aPivot、aSpin：用常數 0。
    (this.material as unknown as { defaultAttributeValues: Record<string, number[]> }).defaultAttributeValues = { aPivot: FLAT, aSpin: FLAT, uv: [0, 0] };
    this.root.name = 'sky:vista';
    this.level.name = 'sky:vista:level';
    this.props.name = 'sky:vista:props';
    this.crack = this.mesh(crackBatch(), 'crack');
    // 裂紋疊在天空上：同一段著色器、共用 uniform，只改成半透明；目標的 alpha（場景表面標記）維持不變。
    const glass = this.material.clone();
    glass.uniforms = this.material.uniforms;
    glass.transparent = true;
    glass.depthWrite = false;
    glass.blending = THREE.CustomBlending;
    glass.blendSrc = THREE.SrcAlphaFactor;
    glass.blendDst = THREE.OneMinusSrcAlphaFactor;
    glass.blendSrcAlpha = THREE.ZeroFactor;
    glass.blendDstAlpha = THREE.OneFactor;
    (glass as unknown as { defaultAttributeValues: Record<string, number[]> }).defaultAttributeValues = { aPivot: FLAT, aSpin: FLAT, uv: [0, 0] };
    this.crack.material = this.glass = glass;
    // 半透明的東西裡最先畫：特效要疊在裂紋前面。
    this.crack.renderOrder = -10;
    this.ember = this.mesh(moteBatch('ember', VISTA_LOOK.embers), 'embers');
    this.pollen = this.mesh(moteBatch('pollen', VISTA_LOOK.pollen), 'pollen');
    for (const m of [this.crack, this.ember, this.pollen]) m.frustumCulled = false;
    this.ember.visible = this.pollen.visible = false;
    // 粒子的位置在頂點著色器裡算（世界座標），不跟著 props 移動。
    this.props.add(this.crack);
    this.root.add(this.level, this.props, this.ember, this.pollen);
    o.scene.add(this.root);
    const { bus } = o;
    if (bus) {
      this.offs.push(
        bus.on('level:loaded', () => this.attach()),
        bus.on('level:unloaded', () => this.clear()),
      );
    }
  }

  private mesh(b: VistaBatch, name: string): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(b.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(b.normal, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(b.uv, 2));
    g.setAttribute('aSurf', new THREE.BufferAttribute(b.surf, 4, true));
    if (b.pivot && b.spin) {
      g.setAttribute('aPivot', new THREE.BufferAttribute(b.pivot, 4));
      g.setAttribute('aSpin', new THREE.BufferAttribute(b.spin, 4));
    }
    const count = b.position.length / 3;
    g.setIndex(new THREE.BufferAttribute(count > 65535 ? b.index : new Uint16Array(b.index), 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.material);
    m.name = `sky:vista:${name}`;
    m.matrixAutoUpdate = false;
    // 關卡之後、天空（1000）之前畫：房間擋住的部分由深度測試略過，不必先算一遍遠景再被牆蓋掉。
    m.renderOrder = VISTA_RENDER_ORDER;
    return m;
  }

  /** 主角與繞著它的星盤、船顯不顯示：Boss 的神軀在場時藏起來，不會同時看到兩尊（M7-15）。 */
  setMainVisible(on: boolean): void {
    for (const m of this.level.children) if (m === this.main || m.name === 'sky:vista:moving') m.visible = on;
  }

  /** 主角的方位（度）；沒有遠景的關卡是 0（色調檔的方位角照原值）。 */
  get heading(): number {
    return this.plan?.spec.heading ?? 0;
  }

  /** 套用畫質（回傳有沒有改變）；改變時重建目前的遠景。 */
  applyQuality(level: VistaLevel): boolean {
    const q = VISTA_QUALITY[level];
    this.particles = level !== 'low';
    this.o.sky.setDetail(q.sky);
    if (q === this.quality) return false;
    this.quality = q;
    this.attach();
    return true;
  }

  /** 依目前的關卡建立（level:loaded、畫質或構圖設定改變時）。 */
  attach(): void {
    this.clear();
    const data = this.o.getLevel();
    let spec = levelVista(data);
    if (spec && this.preview.heading !== null) spec = { ...spec, heading: this.preview.heading, gate: false };
    this.root.visible = spec !== null;
    this.o.sky.planetLift = 0;
    if (!spec) return;
    this.epic = data?.epic || this.preview.epic ? 1 : 0;
    const t0 = performance.now();
    const plan = composeVista(spec, this.quality);
    const t1 = performance.now();
    const built = buildVistaMeshes(plan);
    this.plan = plan;
    for (const b of built.batches) {
      const m = this.mesh(b, b.name);
      // 會動的那批（船繞著主角飛）的包圍球要含整個軌道；直接不剔除。
      if (b.pivot) m.frustumCulled = false;
      if (b.name === 'main') this.main = m;
      this.level.add(m);
    }
    this.o.sky.planetLift = spec.eye && !spec.gate && plan.main ? VISTA_LOOK.planetLift : 0;
    this.seaY = spec.focus[1] - VISTA_LOOK.seaDrop;
    this.groundCover = Object.hasOwn(VISTA_GROUND, spec.biome) ? 0.55 : 1;
    if (this.groundCover < 1) this.seaY = spec.focus[1] - VISTA_GROUND_DROP;
    this.stats = { items: plan.items.length, triangles: built.triangles, draws: built.batches.length, composeMs: +(t1 - t0).toFixed(1), meshMs: +(performance.now() - t1).toFixed(1) };
    this.root.updateMatrixWorld(true);
  }

  private clear(): void {
    for (const c of this.level.children) (c as THREE.Mesh).geometry.dispose();
    this.level.clear();
    this.plan = null;
    this.main = null;
  }

  /** 碎晶的數量依畫質與色調檔；環的寬度或缺口改變時重建。 */
  private placeShards(): void {
    const c = this.o.sky.config;
    const n = Math.round(this.quality.shards * Math.min(2, c.beltShards));
    const key = `${n}:${c.beltWidth}:${c.beltGap}`;
    if (key === this.shardKey) return;
    this.shardKey = key;
    if (this.shards) {
      this.shards.removeFromParent();
      this.shards.geometry.dispose();
      this.shards = null;
    }
    const b = n > 0 ? beltShardBatch(n, c.beltWidth, c.beltGap) : null;
    if (!b) return;
    this.shards = this.mesh(b, 'shards');
    this.shards.frustumCulled = false;
    this.props.add(this.shards);
  }

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    const { sky, lighting, camera } = this.o;
    const c = sky.config;
    const L = lighting.config;
    const u = this.material.uniforms;
    const still = this.o.reduceMotion?.() ?? false;
    if (!still) this.time += frame.realDt * (this.o.timeScale?.() ?? 1) * VISTA_CONFIG.motion;
    u.uTime!.value = this.time;
    (u.uSun!.value as THREE.Color).setHex(L.sunColor).multiplyScalar(L.sunIntensity);
    (u.uHemiSky!.value as THREE.Color).setHex(L.hemiSky).multiplyScalar(L.hemiIntensity);
    (u.uHemiGround!.value as THREE.Color).setHex(L.hemiGround).multiplyScalar(L.hemiIntensity);
    const tint = (u.uTint!.value as THREE.Color).setHex(c.structureColor);
    tint.multiplyScalar(1 / Math.max(0.02, tint.r * 0.2126 + tint.g * 0.7152 + tint.b * 0.0722));
    const k = VISTA_LOOK;
    (u.uHaze!.value as THREE.Vector4).set(c.structureHazeLow, c.structureHazeHigh, k.hazeRef, k.fadeStart);
    (u.uSea!.value as THREE.Vector4).set(this.seaY, k.seaSoft, c.seaCover * this.groundCover, 0);
    (u.uSeaTone!.value as THREE.Color).setHex(c.seaColor).lerp(_c.setHex(c.seaShadeColor), 0.35);
    const bloom = this.o.getBloomThreshold();
    const glow = bloom * sky.glowScale;
    (u.uGlow!.value as THREE.Vector4).set(k.lamp * glow * Math.min(2, 0.4 + c.windowIntensity), k.molten * glow, k.seam * glow * this.epic * VISTA_CONFIG.epicGlow, k.ice * glow);
    u.uLimit!.value = bloom * LIT_LIMIT * 0.94;
    const a = this.o.atmosphere.config;
    const on = this.particles && !still && this.root.visible;
    (u.uMote!.value as THREE.Vector4).set(a.emberAmount, a.pollenAmount, bloom * k.moteLevel, 0);
    (u.uMoteBox!.value as THREE.Vector3).set(k.moteBox, k.moteBox * 0.6, k.moteBox);
    u.uAspect!.value = camera.aspect;
    this.ember.visible = on && a.emberAmount > 0;
    this.pollen.visible = on && a.pollenAmount > 0;
    (u.uProps!.value as THREE.Vector2).set(Math.min(1, c.beltStrength * 1.2), this.crackGlow);
    this.placeShards();
    this.placeProps();
  }

  /** 碎晶與裂紋跟著相機（方向由色調檔決定）。 */
  private placeProps(): void {
    const { sky, camera } = this.o;
    const c = sky.config;
    this.props.position.copy(camera.position);
    const [x, y, z] = this.v;
    if (this.shards) {
      this.shards.visible = c.beltStrength > 0.02;
      beltNormal(c.beltAzimuth, c.beltTilt, y);
      x.copy(sky.dome.material.uniforms.uBeltGap!.value as THREE.Vector3);
      this.shards.matrix.copy(this.basis.makeBasis(x, y, z.crossVectors(x, y)));
    }
    this.crack.visible = this.crackGlow > 0.02;
    if (this.crack.visible) {
      skyDirection(c.crackAzimuth, c.crackElevation, y);
      const r = THREE.MathUtils.degToRad(c.crackRoll);
      // 天頂方向投影到切面，再轉 crackRoll。
      x.set(0, 1, 0).addScaledVector(y, -y.y);
      if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
      x.normalize();
      z.crossVectors(x, y);
      x.multiplyScalar(Math.cos(r)).addScaledVector(z, Math.sin(r));
      this.crack.matrix.copy(this.basis.makeBasis(x, y, z.crossVectors(x, y)));
    }
    this.props.updateMatrixWorld(true);
  }

  /** 所有會畫的物件（定標量測時隱藏）。 */
  objects(): THREE.Object3D[] {
    return [this.root];
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.clear();
    for (const m of [this.shards, this.crack, this.ember, this.pollen]) m?.geometry.dispose();
    this.material.dispose();
    this.glass.dispose();
    this.root.removeFromParent();
  }
}

const _c = new THREE.Color();

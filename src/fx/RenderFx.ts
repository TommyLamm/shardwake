// 渲染升級的組裝（M7-03）：遠距陰影、雲影、世界效果（遮蔽、光束、反射、扭曲）、特效光源池、關卡環境貼圖、鏡頭光暈。
// main.ts 只建立一個 RenderFx、在切換畫質與載入關卡時通知它。
// - 需要「拍一張」的東西（遠距陰影、環境貼圖）在關卡、色調檔、畫質改變或 WebGL 環境恢復後標成過期（invalidate），
//   由預熱流程在著色器與貼圖都準備好之後呼叫 capture()；沒有預熱時（調參面板切換）約半秒後自己補拍。
// - 順序在燈光、天空之後，渲染之前。
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import type { QualityPreset } from '@/core/quality';
import { FxLightPool } from '@/fx/FxLightPool';
import type { PostFX } from '@/fx/PostFX';
import { RENDER_FX_CONFIG, type RenderFxConfig } from '@/fx/RenderFxConfig';
import { registerWarmup } from '@/fx/Warmup';
import { WorldEffects } from '@/fx/WorldEffects';
import { isSupportWeapon } from '@/overdrive/OverdriveConfig';
import type { Atmosphere } from '@/world/Atmosphere';
import { EnvProbes, largestArea, probeHeight } from '@/world/EnvProbes';
import { FarShadow } from '@/world/FarShadow';
import type { LevelData, LightGap } from '@/world/LevelData';
import { decorGaps } from '@/world/ruins/RuinDecor';
import type { SceneLighting } from '@/world/Lighting';
import type { Sky } from '@/world/Sky';
import { SURFACE_SHARED } from '@/world/SurfaceShader';

/** 環境貼圖的邊長：高 128、極致 256（其他畫質沒有）。 */
export function envProbeSize(q: Pick<QualityPreset, 'volumetric'>): number {
  return q.volumetric === 'raymarch' ? 256 : q.volumetric === 'beams' ? 128 : 0;
}

export interface RenderFxLevel {
  data: LevelData;
  /** 關卡網格的根節點。 */
  root: THREE.Object3D;
}

export interface RenderFxOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  postfx: PostFX;
  lighting: SceneLighting;
  sky: Sky;
  atmosphere: Atmosphere;
  /** 目前的關卡（尚未載入時為 null）。 */
  getLevel: () => RenderFxLevel | null;
  /** 遠景主角的網格（M7-08）：影子落得到地圖時參加遠距陰影。 */
  getBackdropCaster?: () => THREE.Mesh | null;
  /** 某個位置的開闊度（MaterialLibrary.openness）。 */
  openness: (p: Readonly<THREE.Vector3>) => number;
  bus?: EventBus<GameEvents>;
  config?: RenderFxConfig;
}

export class RenderFx implements GameSystem {
  readonly name = 'renderFx';
  readonly order = SystemOrder.fx + 20;
  readonly config: RenderFxConfig;
  readonly farShadow: FarShadow;
  readonly world: WorldEffects;
  readonly lights = new FxLightPool();
  readonly probes: EnvProbes;
  /** 「減少閃光」：關閉鏡頭光暈。 */
  reduceFlashes = false;
  /** 最近一次拍攝（毫秒）。 */
  readonly stats = { captures: 0, farShadowMs: 0, envMs: 0, totalMs: 0 };
  private dirty = true;
  private dirtyTime = 0;
  private room: THREE.Texture | null;
  private shadows = false;
  private transmission = false;
  private relief = false;
  private extraGaps: LightGap[] = [];

  constructor(private readonly o: RenderFxOptions) {
    this.config = o.config ?? RENDER_FX_CONFIG;
    this.room = o.scene.environment;
    this.farShadow = new FarShadow(o.renderer, this.config);
    this.world = new WorldEffects({
      camera: o.camera,
      atmosphere: o.atmosphere,
      farShadow: this.farShadow,
      lighting: o.lighting,
      getBloomThreshold: () => o.postfx.config.bloomThreshold,
      config: this.config,
    });
    this.probes = new EnvProbes({ renderer: o.renderer, scene: o.scene, prepare: () => this.prepareProbe(), place: (p) => void o.sky.follow.position.copy(p as THREE.Vector3) });
    o.postfx.setWorldEffects(this.world);
    registerWarmup(this.world.warmScene);
    registerWarmup(this.probes.warmScene);
    const { bus } = o;
    const field = this.world.distortionField;
    // 手雷與超載的扭曲寫在特效配方裡。
    bus?.on('weapon:explosion', (e) => {
      if (!isSupportWeapon(e.weaponId)) field.pulse(e.point, e.radius * 1.3, 0.75, 0.4);
    });
    bus?.on('enemy:ordnance', (e) => {
      if (e.phase === 'detonate') field.pulse(e.position, e.radius * 1.3, 0.7, 0.4);
    });
    bus?.on('boss:missile', (e) => {
      if (e.stage === 'blast') field.pulse(e.position, e.radius * 1.3, 0.7, 0.4);
    });
    bus?.on('boss:phase', (e) => field.pulse(e.position, 14, e.stage === 'transition' ? 1 : 0.6, 0.9));
    bus?.on('level:unloaded', () => {
      field.clear();
      this.invalidate();
    });
  }

  get camera(): THREE.PerspectiveCamera {
    return this.o.camera;
  }

  /** 套用畫質；之後呼叫端要重新預熱（世界效果的著色器）。回傳光源數或陰影有沒有改變（全部材質都要重新編譯）。 */
  applyQuality(q: QualityPreset): boolean {
    const lights = this.lights.count;
    const { shadows } = this;
    this.shadows = q.shadows;
    this.farShadow.applyQuality(q);
    this.lights.setCount(q.fxLights);
    this.o.atmosphere.applyQuality(q);
    // 背光穿透與浮雕同屬極致的表面效果。
    this.relief = q.reliefDepth;
    this.transmission = q.reliefDepth;
    this.probes.setSize(envProbeSize(q));
    if (!this.probes.ready) this.o.scene.environment = this.room;
    this.invalidate();
    return this.lights.count !== lights || q.shadows !== shadows;
  }

  /** 共用的室內環境換了（WebGL 環境恢復後重建）。 */
  contextRestored(room: THREE.Texture | null): void {
    this.room = room;
    this.probes.invalidate();
    this.o.scene.environment = room;
    this.invalidate();
  }

  /** 遠距陰影與環境貼圖過期。 */
  invalidate(): void {
    this.dirty = true;
    this.dirtyTime = 0;
  }

  get pending(): boolean {
    return this.dirty;
  }

  /** 除錯：在關卡的開口之外另外加光束（M7-04 之前的場景沒有標記）。 */
  setExtraGaps(gaps: readonly LightGap[]): void {
    this.extraGaps = [...gaps];
    this.updateGaps();
  }

  private updateGaps(): void {
    const data = this.o.getLevel()?.data;
    this.world.beams.setGaps([...(data?.lightGaps ?? []), ...decorGaps(data?.decor), ...this.extraGaps]);
  }

  /** 拍環境貼圖時只留下關卡、天空與燈光，恆星光盤不拍；近距陰影跟著玩家，這時一律用遠距陰影。 */
  private prepareProbe(): () => void {
    const { scene, sky } = this.o;
    const hidden: THREE.Object3D[] = [];
    for (const c of scene.children) {
      const keep = (c as THREE.Light).isLight || c.name.startsWith('levelRoot') || c.name.startsWith('sky:') || c.name.startsWith('light:');
      if (keep || !c.visible) continue;
      // 特效光源不能跟著隱藏（光源數改變會重新編譯），所以只藏會畫出來的子物件。
      c.traverseVisible((o) => {
        if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) hidden.push(o);
      });
    }
    const masks = hidden.map((o) => o.layers.mask);
    for (const o of hidden) o.layers.mask = 0;
    const disc = sky.dome.material.uniforms.uSunDisc!;
    const discValue = disc.value as number;
    disc.value = 0;
    const fx = SURFACE_SHARED.swSunFx.value;
    const near = fx.y;
    if (fx.x > 0.5) fx.y = 0;
    const at = sky.follow.position.clone();
    return () => {
      hidden.forEach((o, i) => (o.layers.mask = masks[i]!));
      disc.value = discValue;
      fx.y = near;
      sky.follow.position.copy(at);
    };
  }

  /** 重拍過期的東西（著色器與貼圖準備好之後呼叫）。 */
  capture(): void {
    if (!this.dirty) return;
    const { lighting, camera, openness } = this.o;
    const level = this.o.getLevel();
    this.dirty = false;
    this.updateGaps();
    this.stats.farShadowMs = this.farShadow.capture(level?.root ?? null, lighting.direction, this.o.getBackdropCaster?.() ?? null);
    this.updateShared(0);
    this.stats.envMs = 0;
    if (this.probes.size > 0 && level && this.room) {
      const s = level.data.spawnPoints[0];
      const a = probeHeight(s ? new THREE.Vector3(...s.pos) : camera.position, openness);
      const ground = largestArea(level.data.zones);
      const b = ground ? probeHeight(ground, openness) : null;
      this.stats.envMs = this.probes.capture(this.room, a, b);
      const t0 = performance.now();
      this.probes.update(camera.position, true);
      this.stats.envMs += performance.now() - t0;
    }
    this.o.scene.environment = this.environment;
    this.stats.captures++;
    this.stats.totalMs = this.stats.farShadowMs + this.stats.envMs;
  }

  private get environment(): THREE.Texture | null {
    return (this.config.levelEnv ? this.probes.texture : null) ?? this.room;
  }

  private updateShared(dt: number): void {
    const { lighting, atmosphere } = this.o;
    const c = this.config;
    this.farShadow.update(dt, lighting.config.shadowExtent, atmosphere.config.cloudShadow, atmosphere.sunDir, atmosphere.config.ringShadow);
    SURFACE_SHARED.swSunFx.value.w = c.view === 'farShadow' ? 1 : 0;
    SURFACE_SHARED.swSurfFx.value.set(this.relief && c.relief ? c.reliefAmount : 0, 1 / Math.max(1, c.reliefFade), this.transmission ? c.transmission : 0, atmosphere.config.leafShadow);
    // 漫射最亮到閾值的 70%（LIT_LIMIT），鏡面反光最多再加 28%。
    SURFACE_SHARED.swSpecMax.value = this.o.postfx.config.bloomThreshold * 0.28;
    this.lights.scale = c.fxLight;
  }

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    const { camera, postfx, lighting, atmosphere, scene } = this.o;
    if (this.dirty) {
      this.dirtyTime += Math.max(0, frame.realDt);
      if (this.dirtyTime > 0.5 && !postfx.holdFrames) this.capture();
    }
    this.updateShared(frame.dt);
    // 不送出的畫面（展示台、效能測試快轉）仍然要讓衝擊環變老，否則恢復時會留在畫面上。
    if (postfx.holdFrames) this.world.distortionField.update(frame.dt);
    if (!postfx.holdFrames) this.probes.update(camera.position);
    const env = this.environment;
    if (scene.environment !== env) scene.environment = env;
    postfx.flare?.updateSun(camera, atmosphere.sunDir, lighting.sun.color, this.reduceFlashes ? 0 : this.config.flare, this.config.flareClearDeg, this.world.linearDepth);
  }

  /** 離屏緩衝統計要算進去的東西（遠距陰影、環境貼圖）。 */
  get targets(): readonly unknown[] {
    return [this.farShadow.target, this.probes];
  }

  dispose(): void {
    this.farShadow.dispose();
    this.probes.dispose();
    this.lights.dispose();
  }
}

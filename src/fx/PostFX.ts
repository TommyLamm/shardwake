// 後處理管線（M1-09，pmndrs postprocessing）：
//   RenderPass（主場景；高與極致同時輸出深度貼圖）
//   → [世界效果：M7-03 的 WorldEffects——近距遮蔽、光束、濕地反射、扭曲；需要深度，所以在槍模清掉深度之前]
//   → [viewmodel 插入點：M1-11 用 addViewmodelPass() 在這裡加「清深度 + 第二個 RenderPass」]
//   → 定標監看（M2-00：LuminanceProbePass，只在 #debug 要求時讀回 HDR 緩衝，不畫任何東西）
//   → 主合成 EffectPass：色差 → Bloom（mipmap blur、亮度閾值約 0.8，只抓發光處）→ 鏡頭光暈（高、極致）→ 色調映射（M2-00 起 Neutral，全部色調檔共用）→ 暗角
//   → SMAA EffectPass（在色調映射之後的 LDR 畫面上偵測邊緣）
// - 內部 buffer 用 HalfFloat（HDR，發光材質強度 > 1 才有意義）；顯示卡不支援時退回 8 位元。
// - renderer 本身不做色調映射（NoToneMapping），由 ToneMappingEffect 執行；曝光沿用 renderer.toneMappingExposure
//   （= 色調檔的曝光 × 玩家「畫面亮度」的 2^EV）。Bloom 閾值比較的是曝光前的值，所以調曝光不影響 Bloom 抓到哪些像素。
// - 色差預設 0，Dash、受擊時以 pulseAberration() 脈衝（PulseEnvelope，純邏輯可測試）。色差在主合成 pass 內，
//   偏移為 0 時著色器跳過額外取樣，不需要切換 pass（切換會讓著色器重新編譯）。
// - 畫質：Bloom、SMAA 的開關改變時重建效果 pass（只在切換畫質時發生，會重新編譯後處理著色器）。
// - renderer.info 的 draw call 統計改為每畫面手動重設（autoReset = false），才會包含所有 pass。
import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  ChromaticAberrationEffect,
  ClearPass,
  EffectComposer,
  EffectPass,
  type Pass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import type { QualityPreset, SmaaQuality } from '@/core/quality';
import { LuminanceProbePass } from '@/fx/LuminanceProbe';
import { GradeEffect } from '@/fx/GradeEffect';
import { GpuTimer } from '@/fx/GpuTimer';
import { LensFlareEffect } from '@/fx/LensFlareEffect';
import { describeWorldEffects, type WorldEffects, type WorldVfx } from '@/fx/WorldEffects';
import { offscreenUsage, type OffscreenUsage } from '@/fx/renderTargets';
import { DAYLIGHT_LOOK } from '@/world/LookProfile';

const TONE_MAPPING_MODES: Record<ToneMappingId, ToneMappingMode> = {
  agx: ToneMappingMode.AGX,
  neutral: ToneMappingMode.NEUTRAL,
};

/** 畫面亮度（EV，玩家設定）→ 曝光倍率。 */
export function exposureFromEv(ev: number): number {
  return Math.pow(2, Number.isFinite(ev) ? ev : 0);
}

/** 色調映射模式（全部色調檔共用；改變會重新編譯合成著色器，只在調參面板比較時切換）。 */
export type ToneMappingId = 'agx' | 'neutral';

export interface PostFxConfig {
  /** 曝光（renderer.toneMappingExposure；玩家的「畫面亮度」再乘 2^EV）。 */
  exposure: number;
  /** 色調映射模式（M2-00 比較後選定，見計畫的實作紀錄）。 */
  toneMapping: ToneMappingId;
  bloomIntensity: number;
  /** 亮度閾值（線性 HDR 亮度）：一般受光表面低於此值，只有發光處會泛光。 */
  bloomThreshold: number;
  bloomSmoothing: number;
  bloomRadius: number;
  /** mipmap blur 層數（變更後下次重建 pass 生效）。 */
  bloomLevels: number;
  vignetteOffset: number;
  vignetteDarkness: number;
  /** 調色（M6-03，見 GradeEffect.ts）。 */
  gradeContrast: number;
  gradeSaturation: number;
  gradeShadow: number;
  gradeHighlight: number;
  gradeAmount: number;
  gradeBalance: number;
  /** 色差最大偏移（畫面寬度比例）與中心不受影響的半徑（radial modulation）。 */
  aberrationMax: number;
  aberrationCenter: number;
  /** Dash 觸發的色差脈衝（0–1）與時長（s）。 */
  dashAberration: number;
  dashAberrationTime: number;
}

export const POSTFX_CONFIG: PostFxConfig = {
  // 曝光、Bloom、暗角來自「晴空」色調檔（M2-00）。
  ...DAYLIGHT_LOOK.post,
  toneMapping: 'neutral',
  bloomLevels: 7,
  aberrationMax: 0.006,
  aberrationCenter: 0.18,
  dashAberration: 0.55,
  dashAberrationTime: 0.28,
};

/**
 * 色差脈衝包絡：最多 capacity 個同時存在的脈衝，值 = max(強度 × (1 − 經過時間 / 時長)²)，0..1。
 * 固定容量、不配置記憶體；滿了時取代剩餘值最小的脈衝。
 */
export class PulseEnvelope {
  private readonly strength: Float32Array;
  private readonly duration: Float32Array;
  private readonly age: Float32Array;

  constructor(readonly capacity = 4) {
    this.strength = new Float32Array(capacity);
    this.duration = new Float32Array(capacity);
    this.age = new Float32Array(capacity);
  }

  private valueAt(i: number): number {
    const d = this.duration[i]!;
    if (d <= 0) return 0;
    const t = 1 - this.age[i]! / d;
    return t <= 0 ? 0 : this.strength[i]! * t * t;
  }

  /** 加入脈衝（強度夾在 0..1，時長 > 0）。 */
  add(strength: number, duration: number): void {
    const s = Math.min(1, Math.max(0, strength));
    if (s <= 0 || !(duration > 0)) return;
    let slot = 0;
    let lowest = Infinity;
    for (let i = 0; i < this.capacity; i++) {
      const v = this.valueAt(i);
      if (v < lowest) {
        lowest = v;
        slot = i;
      }
    }
    this.strength[slot] = s;
    this.duration[slot] = duration;
    this.age[slot] = 0;
  }

  advance(dt: number): void {
    if (!(dt > 0)) return;
    for (let i = 0; i < this.capacity; i++) {
      if (this.duration[i]! <= 0) continue;
      this.age[i] = this.age[i]! + dt;
      if (this.age[i]! >= this.duration[i]!) this.duration[i] = 0;
    }
  }

  get value(): number {
    let v = 0;
    for (let i = 0; i < this.capacity; i++) v = Math.max(v, this.valueAt(i));
    return v;
  }

  clear(): void {
    this.duration.fill(0);
  }
}

const SMAA_PRESETS: Record<SmaaQuality, SMAAPreset> = {
  low: SMAAPreset.LOW,
  medium: SMAAPreset.MEDIUM,
  high: SMAAPreset.HIGH,
  ultra: SMAAPreset.ULTRA,
};

/** 鏡頭光暈：有光束的畫質（高、極致）才有。 */
function hasFlare(q: Pick<QualityPreset, 'volumetric'>): boolean {
  return q.volumetric === 'beams' || q.volumetric === 'raymarch';
}

/** 依畫質列出效果 pass 的組成（純函式，給測試與除錯顯示）。 */
export function describePasses(q: Pick<QualityPreset, 'bloom' | 'smaa' | 'contactAo' | 'volumetric' | 'distortion' | 'reflection'>): string[] {
  const main = ['chromaticAberration', ...(q.bloom ? ['bloom'] : []), ...(hasFlare(q) ? ['flare'] : []), 'toneMapping', 'grade', 'vignette'];
  const world = describeWorldEffects(q);
  return ['render', ...(world.length > 0 ? [`world(${world.join('+')})`] : []), 'viewmodel*', 'probe', `effects(${main.join('+')})`, ...(q.smaa ? ['smaa'] : [])];
}

export interface ViewmodelPassHandle {
  readonly clear: ClearPass;
  readonly pass: RenderPass;
  /** 從管線移除並釋放。 */
  dispose(): void;
}

export interface PostFxOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  quality: QualityPreset;
  config?: PostFxConfig;
}

export class PostFX implements GameSystem {
  readonly name = 'render';
  readonly order = SystemOrder.render;
  readonly config: PostFxConfig;
  readonly composer: EffectComposer;
  readonly renderPass: RenderPass;
  readonly aberration = new PulseEnvelope();
  /** 整條管線（陰影、場景、槍模、後處理）的 GPU 時間；預設關閉，動態解析度與效能測試使用時才開（M7-02）。 */
  readonly gpuTimer: GpuTimer;
  /** 實際使用的 buffer 類型（HalfFloat 或退回 8 位元）。 */
  readonly frameBufferType: THREE.TextureDataType;
  /** 設定「畫面色差」。 */
  aberrationEnabled = true;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.Camera;
  private readonly viewmodelPasses: Pass[] = [];
  /** 定標監看的讀回 pass（場景與 viewmodel 之後、效果之前）。 */
  readonly probe: LuminanceProbePass;
  /** 玩家設定「畫面亮度」（EV，−1～+1）。 */
  private exposureEv = 0;
  private dim = 0;
  private effectPasses: EffectPass[] = [];
  private bloom: BloomEffect | null = null;
  private ca!: ChromaticAberrationEffect;
  private toneMapping!: ToneMappingEffect;
  private grade!: GradeEffect;
  /** 鏡頭光暈（高、極致；每畫面由 RenderFx 更新）。 */
  flare: LensFlareEffect | null = null;
  /** 世界效果（M7-03）；沒有註冊時為 null。 */
  world: WorldEffects | null = null;
  private readonly mainScene: THREE.Scene;
  private vfx: WorldVfx | null = null;
  private vfxPass: Pass | null = null;
  private profileTimer: GpuTimer | null = null;
  private readonly profileNames: string[] = [];
  /** 每個 pass 的 GPU 時間（ms，平滑後；setProfiling(true) 時才更新）。 */
  readonly passTimes = new Map<string, number>();
  private vignette!: VignetteEffect;
  private quality: QualityPreset;
  private readonly caOffset = new THREE.Vector2();
  /** 重建效果 pass 的次數（除錯用）。 */
  rebuildCount = 0;

  constructor(options: PostFxOptions) {
    this.renderer = options.renderer;
    this.camera = options.camera;
    this.config = options.config ?? POSTFX_CONFIG;
    this.quality = { ...options.quality };
    const r = this.renderer;
    r.toneMapping = THREE.NoToneMapping;
    r.info.autoReset = false;
    this.gpuTimer = new GpuTimer(r.getContext() as WebGL2RenderingContext);
    const halfFloatOk = r.extensions.has('EXT_color_buffer_half_float') || r.extensions.has('EXT_color_buffer_float');
    this.frameBufferType = halfFloatOk ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.composer = new EffectComposer(r, { frameBufferType: this.frameBufferType, multisampling: 0, stencilBuffer: false });
    this.mainScene = options.scene;
    this.renderPass = new RenderPass(options.scene, options.camera);
    this.composer.addPass(this.renderPass);
    this.probe = new LuminanceProbePass();
    this.composer.addPass(this.probe);
    this.buildEffectPasses();
  }

  /** 場景畫進的 buffer（預熱時以它為 render target，讓著色器參數與實際渲染相同）。 */
  get inputBuffer(): THREE.WebGLRenderTarget {
    return this.composer.inputBuffer;
  }

  /** 目前管線的 pass 名稱（除錯用）。 */
  get passNames(): string[] {
    return this.composer.passes.map((p) => p.name);
  }

  private buildEffectPasses(): void {
    for (const p of this.effectPasses) {
      this.composer.removePass(p);
      p.dispose();
    }
    this.effectPasses = [];
    const cfg = this.config;
    const q = this.quality;
    this.ca = new ChromaticAberrationEffect({
      offset: this.caOffset,
      radialModulation: true,
      modulationOffset: cfg.aberrationCenter,
    });
    this.bloom = q.bloom
      ? new BloomEffect({
          blendFunction: BlendFunction.ADD,
          mipmapBlur: true,
          luminanceThreshold: cfg.bloomThreshold,
          luminanceSmoothing: cfg.bloomSmoothing,
          intensity: cfg.bloomIntensity,
          radius: cfg.bloomRadius,
          levels: Math.max(1, Math.round(cfg.bloomLevels)),
        })
      : null;
    this.toneMapping = new ToneMappingEffect({ mode: TONE_MAPPING_MODES[cfg.toneMapping] ?? ToneMappingMode.NEUTRAL });
    this.grade = new GradeEffect();
    this.vignette = new VignetteEffect({ offset: cfg.vignetteOffset, darkness: cfg.vignetteDarkness });
    this.flare = hasFlare(q) ? new LensFlareEffect() : null;
    const effects = [this.ca, ...(this.bloom ? [this.bloom] : []), ...(this.flare ? [this.flare] : []), this.toneMapping, this.grade, this.vignette];
    const main = new EffectPass(this.camera, ...effects);
    main.name = 'effects';
    this.effectPasses.push(main);
    if (q.smaa) {
      const smaa = new EffectPass(this.camera, new SMAAEffect({ preset: SMAA_PRESETS[q.smaaQuality] }));
      smaa.name = 'smaa';
      this.effectPasses.push(smaa);
    }
    for (const p of this.effectPasses) this.composer.addPass(p);
    this.rebuildCount++;
    this.applyConfig();
  }

  /** 套用畫質；Bloom／SMAA 改變時重建效果 pass。回傳是否重建。 */
  applyQuality(q: QualityPreset): boolean {
    const changed = q.bloom !== this.quality.bloom || q.smaa !== this.quality.smaa || q.smaaQuality !== this.quality.smaaQuality || hasFlare(q) !== hasFlare(this.quality);
    this.quality = { ...q };
    this.applyWorldQuality();
    if (changed) this.buildEffectPasses();
    return changed;
  }

  /**
   * 世界效果的插入點（M7-03）：緊接在主場景之後、槍模之前（槍模會清掉深度，也不能被霧與扭曲蓋到）。只能有一個。
   */
  setWorldEffects(fx: WorldEffects): void {
    if (this.world) throw new Error('世界效果已經註冊過');
    this.world = fx;
    this.composer.addPass(fx, this.composer.passes.indexOf(this.renderPass) + 1);
    this.applyWorldQuality();
  }

  /**
   * 特效工具箱（M7-06）：高、極致在世界效果裡畫（vfx 交給 world.vfx），低、中用這個 pass。
   * 緊接在主場景之後；enabled 每畫面由 draw() 決定，沒有特效時不執行。
   */
  setVfx(pass: Pass, vfx: WorldVfx): void {
    if (this.vfx) throw new Error('特效已經註冊過');
    this.vfx = vfx;
    this.vfxPass = pass;
    if (this.world) this.world.vfx = vfx;
    this.composer.addPass(pass, this.composer.passes.indexOf(this.renderPass) + 1);
  }

  /** 世界效果需要主場景的深度：開啟時把緩衝的深度換成可以讀取的貼圖，關閉時換回來。 */
  private applyWorldQuality(): void {
    const fx = this.world;
    if (!fx) return;
    fx.applyQuality(this.quality);
    const rt = this.composer.inputBuffer;
    if (fx.active === (rt.depthTexture !== null)) return;
    rt.dispose();
    rt.depthTexture?.dispose();
    if (fx.active) {
      const depth = new THREE.DepthTexture(rt.width, rt.height, THREE.UnsignedIntType);
      depth.name = 'world:depth';
      rt.depthTexture = depth;
    } else rt.depthTexture = null;
  }

  /** 逐一量每個 pass 的 GPU 時間（調參面板）；開啟時整條管線的計時暫停（計時查詢不能巢狀）。 */
  setProfiling(on: boolean): void {
    if (on === (this.profileTimer !== null)) return;
    this.passTimes.clear();
    this.profileNames.length = 0;
    if (on) {
      this.profileTimer = new GpuTimer(this.renderer.getContext() as WebGL2RenderingContext, 96);
      this.profileTimer.enabled = true;
      if (this.world) this.world.timer = (name, run) => this.timed(name, run);
    } else {
      this.profileTimer!.dispose();
      this.profileTimer = null;
      if (this.world) this.world.timer = (_n, run) => run();
    }
  }

  get profiling(): boolean {
    return this.profileTimer !== null;
  }

  private timed(name: string, run: () => void): void {
    const t = this.profileTimer;
    if (!t) return run();
    let tag = this.profileNames.indexOf(name);
    if (tag < 0) tag = this.profileNames.push(name) - 1;
    t.begin(tag);
    run();
    t.end();
  }

  /** 量測用的一個畫面：把每個 pass 各自包起來（世界效果自己分成幾步）。 */
  private renderProfiled(dt: number): void {
    const t = this.profileTimer!;
    t.poll((ms, tag) => {
      const name = this.profileNames[tag]!;
      const prev = this.passTimes.get(name);
      this.passTimes.set(name, prev === undefined ? ms : prev + (ms - prev) * 0.1);
    });
    const wrapped: Pass[] = [];
    for (const p of this.composer.passes) {
      if (p === this.world || !p.enabled) continue;
      const orig = p.render;
      p.render = (...a) => this.timed(p === this.renderPass ? '陰影＋場景' : p.name, () => orig.apply(p, a));
      wrapped.push(p);
    }
    try {
      this.composer.render(dt);
    } finally {
      // 還原成原型上的方法。
      for (const p of wrapped) delete (p as { render?: unknown }).render;
    }
  }

  /** 把設定寫入效果（調參面板 onChange；bloomLevels 需要 rebuild()）。 */
  applyConfig(): void {
    const cfg = this.config;
    this.renderer.toneMappingExposure = this.effectiveExposure;
    const mode = TONE_MAPPING_MODES[cfg.toneMapping] ?? ToneMappingMode.NEUTRAL;
    // 改變色調映射模式會重新編譯合成著色器（只在調參面板比較時發生）。
    if (this.toneMapping.mode !== mode) this.toneMapping.mode = mode;
    if (this.bloom) {
      this.bloom.intensity = cfg.bloomIntensity;
      this.bloom.luminanceMaterial.threshold = cfg.bloomThreshold;
      this.bloom.luminanceMaterial.smoothing = cfg.bloomSmoothing;
      this.bloom.mipmapBlurPass.radius = cfg.bloomRadius;
    }
    this.grade.apply(cfg);
    this.vignette.offset = cfg.vignetteOffset;
    this.vignette.darkness = cfg.vignetteDarkness;
    this.ca.modulationOffset = cfg.aberrationCenter;
  }

  /** 玩家設定「畫面亮度」（EV，夾在 −1～+1）。 */
  setExposureEv(ev: number): void {
    this.exposureEv = Math.min(1, Math.max(-1, Number.isFinite(ev) ? ev : 0));
    this.renderer.toneMappingExposure = this.effectiveExposure;
  }

  /** 演出時的壓暗（0–0.9；Boss 登場，M7-15）。只改曝光，不重建任何東西。 */
  setDim(k: number): void {
    const v = Math.min(0.9, Math.max(0, k));
    if (v === this.dim) return;
    this.dim = v;
    this.renderer.toneMappingExposure = this.effectiveExposure;
  }

  /** 目前的曝光倍率（色調檔 × 畫面亮度）。 */
  get effectiveExposure(): number {
    return this.config.exposure * exposureFromEv(this.exposureEv) * (1 - this.dim);
  }

  /** 重建效果 pass（例如改了 bloomLevels）。 */
  rebuild(): void {
    this.buildEffectPasses();
  }

  /**
   * M1-11 的 viewmodel 插入點：在主場景之後、效果之前加「清除深度 + RenderPass(scene, camera)」。
   * viewmodel 不會被世界遮住，仍然經過 Bloom、色調映射、SMAA。可加多個（依加入順序畫）。
   */
  addViewmodelPass(scene: THREE.Scene, camera: THREE.Camera): ViewmodelPassHandle {
    const clear = new ClearPass(false, true, false);
    clear.name = 'viewmodel:clearDepth';
    const pass = new RenderPass(scene, camera);
    pass.name = 'viewmodel';
    pass.clear = false;
    pass.ignoreBackground = true;
    pass.skipShadowMapUpdate = true;
    // 主場景與世界效果之後（不要寫死位置：世界效果可能先註冊，也可能後註冊）。
    const index = this.composer.passes.indexOf(this.world ?? this.renderPass) + 1 + this.viewmodelPasses.length;
    this.composer.addPass(clear, index);
    this.composer.addPass(pass, index + 1);
    this.viewmodelPasses.push(clear, pass);
    return {
      clear,
      pass,
      dispose: () => {
        for (const p of [clear, pass]) {
          const i = this.viewmodelPasses.indexOf(p);
          if (i >= 0) this.viewmodelPasses.splice(i, 1);
          this.composer.removePass(p);
          p.dispose();
        }
      },
    };
  }

  /** 色差脈衝（Dash、受擊；M1-12 受擊時呼叫）。strength 0..1（乘 aberrationMax），duration 秒。設定關閉時忽略。 */
  pulseAberration(strength: number, duration: number): void {
    if (!this.aberrationEnabled) return;
    this.aberration.add(strength, duration);
  }

  /** 離屏緩衝的數量與記憶體估計；extra：管線以外的緩衝（例如陰影貼圖）。 */
  offscreen(extra: readonly unknown[] = []): OffscreenUsage {
    return offscreenUsage([this.composer, ...extra]);
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height, false);
  }

  /** 推進色差包絡（模擬 dt）並畫一個畫面。 */
  draw(dt: number): void {
    if (this.vfxPass) {
      const flat = !this.world?.active;
      const { width, height } = this.composer.inputBuffer;
      this.vfx!.lend?.(flat ? this.mainScene : null, width, height);
      this.vfxPass.enabled = flat && this.vfx!.active;
    }
    this.aberration.advance(dt);
    const a = this.aberrationEnabled ? this.aberration.value * this.config.aberrationMax : 0;
    this.caOffset.set(a, a);
    this.ca.offset = this.caOffset;
    this.renderer.info.reset();
    if (this.profileTimer) {
      this.renderProfiled(dt);
      return;
    }
    this.gpuTimer.begin();
    this.composer.render(dt);
    this.gpuTimer.end();
  }

  /**
   * 暫停畫面（M4-01）：著色器預熱編譯期間不畫新畫面（畫布保留上一個畫面），避免用到還在平行編譯的著色器而同步卡住。
   * 由預熱流程設定與解除；不影響後處理的內容。
   */
  holdFrames = false;

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    if (this.holdFrames) return;
    this.draw(frame.dt);
  }

  dispose(): void {
    this.gpuTimer.dispose();
    this.profileTimer?.dispose();
    this.composer.inputBuffer.depthTexture?.dispose();
    this.composer.dispose();
  }
}

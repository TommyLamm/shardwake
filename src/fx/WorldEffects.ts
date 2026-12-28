// 世界效果（M7-03，高與極致）：主場景之後、槍模之前的一個 pass，需要深度的效果都在這裡。
//   場景（顏色 + 深度貼圖）
//   → 半解析度線性深度
//   → 近距遮蔽（R）與光線步進（G，極致）→ 雙邊模糊兩次 → 光束面片（高，疊進 G）
//   → 濕地反射（極致）→ 扭曲緩衝（技能與熱源）
//   → 合成到下一個緩衝（槍模畫在它上面，所以不受影響）
// - 半解析度的緩衝共用：遮蔽與光照放在同一張 RG 的兩個通道，模糊只需要一張暫存。
// - 低、中不執行，也不建立任何緩衝與深度貼圖（管線與 M7-02 相同）。切換畫質時才重建；遊玩中只改 uniform。
// - 著色器變體由畫質決定（材質的 defines），全部放在 warmScene 裡，隨 registerWarmup 預先編譯。
import * as THREE from 'three';
import { Pass } from 'postprocessing';
import type { QualityPreset } from '@/core/quality';
import { DistortionField } from '@/fx/Distortion';
import { LightBeams } from '@/fx/LightBeams';
import { RENDER_FX_CONFIG, RENDER_FX_VIEWS, type RenderFxConfig } from '@/fx/RenderFxConfig';
import { SLOW_LOOK } from '@/fx/slowLook';
import { BLUR_FRAGMENT, COMPOSITE_FRAGMENT, FULLSCREEN_VERTEX, HALF_FRAGMENT, LINEAR_DEPTH_FRAGMENT, REFLECTION_FRAGMENT } from '@/fx/worldEffectShaders';
import type { Atmosphere } from '@/world/Atmosphere';
import { ATMOSPHERE_UNIFORM } from '@/world/Atmosphere';
import type { FarShadow } from '@/world/FarShadow';
import type { SceneLighting } from '@/world/Lighting';
import { SURFACE_SHARED } from '@/world/SurfaceShader';

type EffectQuality = Pick<QualityPreset, 'contactAo' | 'volumetric' | 'distortion' | 'reflection'>;

/** 這個畫質有哪些世界效果（純函式；管線說明與測試用）。空陣列 = 不執行。 */
export function describeWorldEffects(q: EffectQuality): string[] {
  const out: string[] = [];
  if (q.contactAo !== 'off') out.push('contactAo');
  if (q.volumetric === 'beams' || q.volumetric === 'raymarch') out.push(q.volumetric);
  if (q.reflection > 0) out.push('reflection');
  if (q.distortion > 0) out.push('distortion');
  return out;
}

/** 近距遮蔽：方向數（一片切面 = 兩個方向）與每個方向的步數。 */
export const AO_QUALITY = { half: { slices: 2, steps: 4 }, halfFine: { slices: 3, steps: 6 } } as const;

export interface WorldEffectsOptions {
  camera: THREE.PerspectiveCamera;
  atmosphere: Atmosphere;
  farShadow: FarShadow;
  lighting: SceneLighting;
  /** Bloom 閾值（發光的像素不套遮蔽）。 */
  getBloomThreshold: () => number;
  config?: RenderFxConfig;
}

/** 在世界效果裡畫的特效（M7-06）：有半解析度深度之後、反射與扭曲之前。 */
export interface WorldVfx {
  readonly active: boolean;
  /** 畫主場景之前呼叫：沒有別的特效時，敵方預警併入主場景（main = null 時不併）。 */
  lend?(main: THREE.Scene | null, width?: number, height?: number): void;
  draw(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, linear: THREE.Texture | null): void;
}

/** 一個步驟的計時（調參面板開啟時由 PostFX 提供）。 */
export type StepTimer = (name: string, run: () => void) => void;
const NO_TIMER: StepTimer = (_n, run) => run();

/** 蓋滿畫面的大三角形。 */
const FULLSCREEN = new THREE.BufferGeometry();
FULLSCREEN.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));

function material(name: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ name, vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
}

const u = <T>(value: T): THREE.IUniform<T> => ({ value });

export class WorldEffects extends Pass {
  readonly config: RenderFxConfig;
  readonly beams = new LightBeams();
  readonly distortionField = new DistortionField();
  /** 預熱用（沒有燈光的場景，與實際畫的狀態相同）。 */
  readonly warmScene = new THREE.Scene();
  /** 「減少動態」：關閉扭曲。 */
  reduceMotion = false;
  /** 光束裡的浮塵（M7-05）：1 = 平常、0.5 = 交戰中；減少動態時沒有。 */
  dust = 1;
  /** 世界的深度貼圖（由 composer 的輸入緩衝持有）。 */
  depth: THREE.DepthTexture | null = null;
  timer: StepTimer = NO_TIMER;
  /** 特效工具箱（M7-06）；沒有註冊時為 null。 */
  vfx: WorldVfx | null = null;
  /** 這一畫面實際執行的步驟數（除錯）。 */
  steps = 0;
  private quality: EffectQuality = { contactAo: 'off', volumetric: 'off', distortion: 0, reflection: 0 };
  private width = 1;
  private height = 1;
  private floatDepth = true;
  private linear: THREE.WebGLRenderTarget | null = null;
  private halfA: THREE.WebGLRenderTarget | null = null;
  private halfB: THREE.WebGLRenderTarget | null = null;
  private reflectionTarget: THREE.WebGLRenderTarget | null = null;
  private distortionTarget: THREE.WebGLRenderTarget | null = null;
  private readonly fsScene = new THREE.Scene();
  private readonly fsCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly fsMesh: THREE.Mesh;
  private readonly proj = u(new THREE.Vector2());
  private readonly clip = u(new THREE.Vector2());
  private readonly camWorld = u(new THREE.Matrix4());
  private readonly tLinear = u<THREE.Texture | null>(null);
  private readonly mLinear: THREE.ShaderMaterial;
  private readonly mHalf: THREE.ShaderMaterial;
  private readonly mBlur: THREE.ShaderMaterial;
  private readonly mReflection: THREE.ShaderMaterial;
  private readonly mComposite: THREE.ShaderMaterial;
  private readonly warmMeshes: { mesh: THREE.Mesh; when: () => boolean }[] = [];
  private readonly clearColor = new THREE.Color();
  private time = 0;

  constructor(private readonly o: WorldEffectsOptions) {
    super('worldEffects');
    this.config = o.config ?? RENDER_FX_CONFIG;
    this.needsSwap = true;
    this.enabled = false;
    const { proj, clip, camWorld, tLinear } = this;
    this.mLinear = material('fx:linearDepth', LINEAR_DEPTH_FRAGMENT, { tDepth: u(null), uClip: clip });
    this.mHalf = material('fx:half', HALF_FRAGMENT, {
      tLinear,
      uProj: proj,
      uAo: u(new THREE.Vector4()),
      uCamWorld: camWorld,
      tNear: u(null),
      tFar: SURFACE_SHARED.swFarMap,
      uNearMat: u(new THREE.Matrix4()),
      uFarMat: SURFACE_SHARED.swFarMat,
      uMarch: u(new THREE.Vector4()),
      swAtmo: { value: ATMOSPHERE_UNIFORM },
    });
    this.mBlur = material('fx:blur', BLUR_FRAGMENT, { tInput: u(null), tLinear, uStep: u(new THREE.Vector2()) });
    this.mReflection = material('fx:reflection', REFLECTION_FRAGMENT, { tColor: u(null), tLinear, uProj: proj, uCamWorld: camWorld, uSsr: u(new THREE.Vector4()) });
    this.mComposite = material('fx:worldComposite', COMPOSITE_FRAGMENT, {
      tColor: u(null),
      tDepth: u(null),
      tLinear,
      tHalf: u(null),
      tReflection: u(null),
      tDistortion: u(null),
      uClip: clip,
      uProj: proj,
      uCamWorld: camWorld,
      uView: u(0),
      uAo: u(new THREE.Vector4()),
      uLight: u(new THREE.Vector4()),
      uLightDir: u(new THREE.Vector4()),
      uFogCap: u(1),
      uDistortion: u(new THREE.Vector2()),
      uSlow: SLOW_LOOK.uSlow,
      uSlowPos: SLOW_LOOK.uSlowPos,
    });
    this.beams.mesh.material.uniforms.tLinear = tLinear;
    this.distortionField.mesh.material.uniforms.tLinear = tLinear;
    this.fsMesh = new THREE.Mesh(FULLSCREEN, this.mLinear);
    this.fsMesh.frustumCulled = false;
    this.fsScene.add(this.fsMesh);
    this.warmScene.name = 'fx:worldEffects';
    const q = (): EffectQuality => this.quality;
    this.warm(new THREE.Mesh(FULLSCREEN, this.mLinear), () => this.active);
    this.warm(new THREE.Mesh(FULLSCREEN, this.mHalf), () => this.needsHalf);
    this.warm(new THREE.Mesh(FULLSCREEN, this.mBlur), () => this.needsHalf);
    this.warm(new THREE.Mesh(FULLSCREEN, this.mReflection), () => q().reflection > 0);
    this.warm(new THREE.Mesh(FULLSCREEN, this.mComposite), () => this.active);
    this.warm(new THREE.Mesh(this.beams.mesh.geometry, this.beams.mesh.material), () => q().volumetric === 'beams' || q().volumetric === 'raymarch');
    this.warm(new THREE.Mesh(this.distortionField.mesh.geometry, this.distortionField.mesh.material), () => q().distortion > 0);
  }

  private warm(mesh: THREE.Mesh, when: () => boolean): void {
    mesh.frustumCulled = false;
    this.warmMeshes.push({ mesh, when });
  }

  /** 敵方預警的網格：扭曲不會移動它們。 */
  protect(source: THREE.Mesh): void {
    this.distortionField.protect(source);
    const m = this.distortionField.maskScene.children.at(-1) as THREE.Mesh;
    this.warm(new THREE.Mesh(m.geometry, m.material as THREE.Material), () => this.quality.distortion > 0);
    this.refreshWarm();
  }

  private refreshWarm(): void {
    this.warmScene.clear();
    for (const w of this.warmMeshes) {
      if (w.when()) this.warmScene.add(w.mesh);
      // 這個畫質用不到：釋放著色器程式（再切回來時由預熱重新編譯）。
      else (w.mesh.material as THREE.Material).dispose();
    }
  }

  get active(): boolean {
    return describeWorldEffects(this.quality).length > 0;
  }

  /** 遮蔽或光束：需要半解析度的 RG 緩衝。 */
  private get needsHalf(): boolean {
    const q = this.quality;
    return q.contactAo !== 'off' || q.volumetric === 'beams' || q.volumetric === 'raymarch';
  }

  /** 太陽可見度用的半解析度深度（鏡頭光暈；沒有時為 null）。 */
  get linearDepth(): THREE.Texture | null {
    return this.linear?.texture ?? null;
  }

  applyQuality(q: EffectQuality): boolean {
    const p = this.quality;
    const changed = p.contactAo !== q.contactAo || p.volumetric !== q.volumetric || p.distortion !== q.distortion || p.reflection !== q.reflection;
    if (!changed) return false;
    this.quality = { contactAo: q.contactAo, volumetric: q.volumetric, distortion: q.distortion, reflection: q.reflection };
    this.enabled = this.active;
    const half: Record<string, number | string> = {};
    if (q.contactAo !== 'off') {
      half.AO_SLICES = AO_QUALITY[q.contactAo].slices;
      half.AO_STEPS = AO_QUALITY[q.contactAo].steps;
    }
    if (q.volumetric === 'raymarch') half.RAYMARCH = '';
    const comp: Record<string, string> = {};
    if (this.needsHalf) comp.USE_HALF = '';
    if (q.reflection > 0) comp.USE_REFLECTION = '';
    if (q.distortion > 0) comp.USE_DISTORTION = '';
    for (const [m, d] of [[this.mHalf, half], [this.mComposite, comp]] as const) {
      m.defines = d;
      m.needsUpdate = true;
    }
    this.allocate();
    this.refreshWarm();
    return true;
  }

  override initialize(renderer: THREE.WebGLRenderer): void {
    this.floatDepth = renderer.extensions.has('EXT_color_buffer_float');
  }

  override setSize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.resize();
  }

  /** 依畫質配置緩衝；用不到的釋放。 */
  private allocate(): void {
    const rt = (name: string, format: THREE.PixelFormat, type: THREE.TextureDataType, filter: THREE.MagnificationTextureFilter): THREE.WebGLRenderTarget => {
      const t = new THREE.WebGLRenderTarget(1, 1, { format, type, minFilter: filter, magFilter: filter, depthBuffer: false, stencilBuffer: false });
      t.texture.name = name;
      return t;
    };
    const keep = (cur: THREE.WebGLRenderTarget | null, need: boolean, make: () => THREE.WebGLRenderTarget): THREE.WebGLRenderTarget | null => {
      if (need) return cur ?? make();
      cur?.dispose();
      return null;
    };
    const q = this.quality;
    this.linear = keep(this.linear, this.active, () => rt('fx:linearDepth', THREE.RedFormat, this.floatDepth ? THREE.FloatType : THREE.HalfFloatType, THREE.NearestFilter));
    this.halfA = keep(this.halfA, this.needsHalf, () => rt('fx:halfA', THREE.RGFormat, THREE.HalfFloatType, THREE.LinearFilter));
    this.halfB = keep(this.halfB, this.needsHalf, () => rt('fx:halfB', THREE.RGFormat, THREE.HalfFloatType, THREE.LinearFilter));
    this.reflectionTarget = keep(this.reflectionTarget, q.reflection > 0, () => rt('fx:reflection', THREE.RGBAFormat, THREE.HalfFloatType, THREE.LinearFilter));
    this.distortionTarget = keep(this.distortionTarget, q.distortion > 0, () => rt('fx:distortion', THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter));
    this.resize();
  }

  private resize(): void {
    const { width: w, height: h } = this;
    const hw = Math.max(1, Math.floor(w / 2));
    const hh = Math.max(1, Math.floor(h / 2));
    for (const t of [this.linear, this.halfA, this.halfB, this.reflectionTarget]) t?.setSize(hw, hh);
    const d = this.quality.distortion || 0.25;
    this.distortionTarget?.setSize(Math.max(1, Math.floor(w * d)), Math.max(1, Math.floor(h * d)));
  }

  private full(renderer: THREE.WebGLRenderer, m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.fsMesh.material = m;
    renderer.setRenderTarget(target);
    renderer.render(this.fsScene, this.fsCamera);
    this.steps++;
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, outputBuffer: THREE.WebGLRenderTarget, dt = 0): void {
    const c = this.config;
    const q = this.quality;
    const { camera, atmosphere, lighting, farShadow } = this.o;
    const depth = inputBuffer.depthTexture;
    this.steps = 0;
    this.time = (this.time + Math.max(0, dt)) % 600;
    const e = camera.projectionMatrix.elements;
    this.proj.value.set(1 / e[0]!, 1 / e[5]!);
    this.clip.value.set(camera.near, camera.far);
    this.camWorld.value.copy(camera.matrixWorld);
    this.tLinear.value = this.linear?.texture ?? null;
    const T = this.timer;

    T('線性深度', () => {
      this.mLinear.uniforms.tDepth!.value = depth;
      this.full(renderer, this.mLinear, this.linear);
    });

    // 特效畫進主場景的緩衝（硬體深度測試用全解析度深度，軟粒子與投影讀上面的半解析度深度），所以會被反射、扭曲與光束蓋到。
    const { vfx } = this;
    if (vfx?.active) T('特效', () => vfx.draw(renderer, inputBuffer, this.linear?.texture ?? null));

    const beamsOn = c.beams && (q.volumetric === 'beams' || q.volumetric === 'raymarch');
    if (this.needsHalf) {
      const h = this.mHalf.uniforms;
      const map = lighting.sun.shadow.map;
      (h.uAo!.value as THREE.Vector4).set(Math.max(0.05, c.aoRadius), c.aoFadeFar, c.contactAo ? 1 : 0, atmosphere.config.marchStrength);
      h.tNear!.value = map?.depthTexture ?? null;
      (h.uNearMat!.value as THREE.Matrix4).copy(lighting.sun.shadow.matrix);
      (h.uMarch!.value as THREE.Vector4).set(
        c.beamDistance,
        (lighting.config.shadowExtent * 2) / Math.max(0.1, c.farBlend),
        lighting.shadowsEnabled && map ? 1 : 0,
        farShadow.ready && c.farShadow ? 1 : 0,
      );
      T(q.volumetric === 'raymarch' ? '遮蔽＋光線步進' : '遮蔽', () => this.full(renderer, this.mHalf, this.halfA));
      T('模糊', () => {
        const step = this.mBlur.uniforms.uStep!.value as THREE.Vector2;
        const a = this.halfA!;
        this.mBlur.uniforms.tInput!.value = a.texture;
        this.full(renderer, this.mBlur, (step.set(1 / a.width, 0), this.halfB));
        this.mBlur.uniforms.tInput!.value = this.halfB!.texture;
        this.full(renderer, this.mBlur, (step.set(0, 1 / a.height), a));
      });
      // 極致也疊上面片（M7-04）：步進的塵粒密度要顧到開闊場景不泛白，在室內累積十幾公尺只有薄薄一層；
      // 有標記開口的地方由面片補足對比，步進負責真實的遮擋形狀。
      if (beamsOn && this.beams.count > 0) {
        T('光束', () => {
          const b = this.beams.mesh.material.uniforms;
          (b.uSunRay!.value as THREE.Vector3).copy(lighting.direction);
          (b.uBeam!.value as THREE.Vector4).set(q.volumetric === 'raymarch' ? 0.3 : 0.34, c.beamSoftness, this.time, this.reduceMotion ? 0 : this.dust);
          renderer.setRenderTarget(this.halfA);
          renderer.render(this.beams.scene, camera);
          this.steps++;
        });
      }
    }

    if (this.reflectionTarget) {
      T('反射', () => {
        this.mReflection.uniforms.tColor!.value = inputBuffer.texture;
        (this.mReflection.uniforms.uSsr!.value as THREE.Vector4).set(c.reflection ? c.reflectionStrength : 0, c.reflectionDistance, c.reflectionThickness, this.time);
        this.full(renderer, this.mReflection, this.reflectionTarget);
      });
    }

    let distort = 0;
    const field = this.distortionField;
    const count = field.update(dt);
    if (this.distortionTarget && c.distortion && !this.reduceMotion && count > 0) {
      distort = c.distortionMax;
      T('扭曲', () => {
        const t = this.distortionTarget!;
        (field.mesh.material.uniforms.uBuffer!.value as THREE.Vector2).set(t.width, t.height);
        renderer.getClearColor(this.clearColor);
        const alpha = renderer.getClearAlpha();
        renderer.setRenderTarget(t);
        renderer.setClearColor(NEUTRAL, 1);
        renderer.clear(true, false, false);
        renderer.setClearColor(this.clearColor, alpha);
        renderer.render(field.scene, camera);
        if (field.maskScene.visible) renderer.render(field.maskScene, camera);
        this.steps++;
      });
    }

    const k = this.mComposite.uniforms;
    k.tColor!.value = inputBuffer.texture;
    k.tDepth!.value = depth;
    k.tHalf!.value = this.halfA?.texture ?? null;
    k.tReflection!.value = this.reflectionTarget?.texture ?? null;
    k.tDistortion!.value = this.distortionTarget?.texture ?? null;
    k.uView!.value = distort > 0 || c.view !== 'distortion' ? Math.max(0, RENDER_FX_VIEWS.indexOf(c.view)) : 0;
    (k.uAo!.value as THREE.Vector4).set(c.contactAo ? Math.min(0.6, c.aoStrength) : 0, c.aoFadeNear, c.aoFadeFar, this.o.getBloomThreshold() * 0.5);
    const sun = lighting.sun.color;
    const amount = beamsOn ? atmosphere.beamStrength * c.beamAmount * Math.min(1.5, lighting.config.sunIntensity / 3) : 0;
    (k.uLight!.value as THREE.Vector4).set(sun.r * amount, sun.g * amount, sun.b * amount, Math.max(0.01, c.beamMax));
    (k.uLightDir!.value as THREE.Vector4).set(atmosphere.sunDir.x, atmosphere.sunDir.y, atmosphere.sunDir.z, Math.min(0.9, Math.max(0, c.beamPhase)));
    k.uFogCap!.value = atmosphere.config.fogCap;
    (k.uDistortion!.value as THREE.Vector2).set(distort, distort * (this.width / this.height));
    T('合成', () => this.full(renderer, this.mComposite, this.renderToScreen ? null : outputBuffer));
    // 用完就放掉別人的深度貼圖：換畫質時它們會被釋放並換新，留著舊的引用會讓預熱把已釋放的貼圖又上傳一次（每次切換多 2 張）。
    this.mLinear.uniforms.tDepth!.value = null;
    this.mHalf.uniforms.tNear!.value = null;
    k.tDepth!.value = null;
  }

  override dispose(): void {
    for (const t of [this.linear, this.halfA, this.halfB, this.reflectionTarget, this.distortionTarget]) t?.dispose();
    for (const m of [this.mLinear, this.mHalf, this.mBlur, this.mReflection, this.mComposite]) m.dispose();
    this.beams.dispose();
    this.distortionField.dispose();
  }
}

/** 扭曲緩衝的零點：8 位元的 128（清除色依輸出色彩空間換算，線性緩衝原樣寫入）。 */
const NEUTRAL = new THREE.Color().setRGB(128 / 255, 128 / 255, 0, THREE.LinearSRGBColorSpace);

// 材質庫（M1-09；M4-01 加上打包貼圖、表面著色器、各畫質的貼圖設定與關卡資源釋放）：LevelBuilder 的正式外觀來源。
// - material(id, owner)：依 LEVEL_MATERIALS 建立並快取材質（同一個 id 永遠是同一個物件，直到沒有使用者被釋放）。
//   standard + 圖樣 = MeshStandardMaterial + 表面著色器（world/SurfaceShader.ts：打包貼圖、細節層、大尺度變化、磨損、髒污、
//   濕潤度、發光動畫，參數來自材質表）；所有環境材質共用同一個著色器變體（參數是 uniform）。
//   glow = MeshBasicMaterial，顏色 × 強度 > 1（Bloom 只抓這些與發光線）；glass = 半透明、強環境反射。
// - 使用者（M4-01）：LevelBuilder 以關卡 id 當 owner；releaseOwner(關卡 id) 時，沒有其他使用者的材質與它的圖樣貼圖立即釋放，
//   共用的（'shared'、其他關卡、物件表面、細節層）保留。LevelManager 卸載關卡時呼叫。
// - 物件表面（M4-01）：decorate(material, finishId, overrides) 給槍模、敵人、Boss、掉落物套用 OBJECT_FINISHES 的圖樣與表面參數
//   （物件座標盒狀投影），同一個 finish 共用一組貼圖。
// - 畫質（M4-01）：applyQuality(q) 設定貼圖解析度、anisotropy 與細節層（低畫質關閉細節層取樣，共用 uniform），以新解析度在 Worker 重新生成；
//   呼叫端等 whenReady() 後重新預熱。stats() 給調參面板與探針（貼圖數、估計記憶體與預算、生成時間）。
// - 環境反射：RoomEnvironment 經 PMREM 產生 scene.environment（setupEnvironment）。
// - labels()：全息看板（HoloBoards）；共用 uniform 在 update() 更新（時間、閃爍、掃描線、表面著色器的時間）。
// - 全域發光倍率（M2-00）：setGlowScale() 乘在 glow 材質的顏色、standard 的 emissiveIntensity 與全息看板的強度上，不會重新編譯。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { QualityPreset } from '@/core/quality';
import { roleHex, ROLE_PALETTE } from '@/fx/language/VisualLanguage';
import type { LevelVisuals } from '@/world/Greybox';
import {
  applyHoloUniforms,
  buildHoloBoards,
  createHoloUniforms,
  HOLO_CONFIG,
  type HoloConfig,
  type HoloUniforms,
} from '@/world/HoloBoards';
import type { LevelData, LevelLabel } from '@/world/LevelData';
import {
  DETAIL_PATTERN,
  LEVEL_MATERIALS,
  MATERIAL_DEFAULTS,
  OBJECT_FINISHES,
  OBJECT_PATTERNS,
  PATTERNS,
  materialShadowFlags,
  type LevelMaterialDef,
  type ObjectFinishDef,
  type ObjectFinishId,
  type PatternId,
} from '@/world/MaterialDefs';
import {
  applySurfaceShader,
  createSurfaceUniforms,
  resolveFinish,
  SURFACE_FINISH_DEFAULTS,
  SURFACE_SHARED,
  setSurfaceVariant,
  surfaceState,
  writeSurfaceUniforms,
  type SurfaceFinish,
  type SurfaceUniforms,
  type SurfaceVariant,
} from '@/world/SurfaceShader';
import { HEAT_CONFIG, HEAT_LOOKS, heatKey, heatSources } from '@/world/HeatVolume';
import { buildOcclusionVolume, OCCLUSION_CONFIG, sampleOpenness, type OcclusionVolume } from '@/world/OcclusionVolume';
import { decorGlows, decorSolids } from '@/world/ruins/RuinDecor';
import { patternTile, type PatternSpec } from '@/world/patterns';
import { checkTextureBudget, sizeClassOf, TEXTURE_CONFIG, TextureCache, type PackedTextures, type TextureConfig, type TextureStats } from '@/world/Textures';

export interface EnvironmentConfig {
  /** scene.environmentIntensity（環境反射整體強度）。 */
  intensity: number;
  /** RoomEnvironment 的 PMREM sigma。 */
  blur: number;
}

export const ENVIRONMENT_CONFIG: EnvironmentConfig = {
  intensity: 0.35,
  blur: 0.04,
};

/** 以 RoomEnvironment + PMREM 產生環境貼圖並設為 scene.environment；回傳貼圖（卸載時 dispose）。 */
export function setupEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  cfg: EnvironmentConfig = ENVIRONMENT_CONFIG,
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const rt = pmrem.fromScene(room, cfg.blur);
  room.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) mat.dispose();
    }
  });
  pmrem.dispose();
  scene.environment = rt.texture;
  scene.environmentIntensity = cfg.intensity;
  return rt.texture;
}

export interface MaterialLibraryOptions {
  table?: Record<string, LevelMaterialDef>;
  textures?: TextureCache;
  textureConfig?: TextureConfig;
  holo?: HoloConfig;
  /** 顯示卡最大 anisotropy。 */
  maxAnisotropy?: number;
}

interface MaterialEntry {
  material: THREE.Material;
  owners: Set<string>;
  tex: PackedTextures | null;
  uniforms: SurfaceUniforms | null;
}

interface DecoratedEntry {
  finishId: ObjectFinishId;
  overrides: Partial<SurfaceFinish> | undefined;
  uniforms: SurfaceUniforms;
  tex: PackedTextures;
}

/** 材質庫統計（面板監看、探針）。 */
export interface MaterialLibraryStats extends TextureStats {
  materials: number;
  decorated: number;
  variant: SurfaceVariant;
  budgetMiB: number;
  withinBudget: boolean;
}

/** 物件表面的使用介面（槍模工廠、敵人與 Boss 外觀；結構型別，方便測試）。 */
export interface SurfaceDecorator {
  decorate(material: THREE.MeshStandardMaterial, finishId: ObjectFinishId, overrides?: Partial<SurfaceFinish>): void;
  undecorate(material: THREE.Material): void;
}

export class MaterialLibrary implements LevelVisuals, SurfaceDecorator {
  readonly uvTileMeters: number;
  readonly table: Record<string, LevelMaterialDef>;
  readonly objectFinishes: Record<string, ObjectFinishDef> = OBJECT_FINISHES;
  /** 表面參數的預設值。 */
  readonly finishDefaults: Readonly<SurfaceFinish> = SURFACE_FINISH_DEFAULTS;

  /** 預設 ⊕ 覆寫後的完整表面參數（調參面板顯示用）。 */
  resolveFinish(over: Partial<SurfaceFinish> | undefined): SurfaceFinish {
    return resolveFinish(over);
  }
  readonly textures: TextureCache;
  readonly holo: HoloConfig;
  readonly holoUniforms: HoloUniforms = createHoloUniforms();
  /** 細節層貼圖（所有表面材質共用）。 */
  readonly detail: PackedTextures;
  private readonly materials = new Map<string, MaterialEntry>();
  private readonly glowMaterials = new Map<string, { material: THREE.MeshBasicMaterial; color: number; intensity: number }>();
  private readonly decorated = new Map<THREE.MeshStandardMaterial, DecoratedEntry>();
  private readonly anisotropy: number;
  private variant: SurfaceVariant = 'full';
  private budgetMiB = 512;
  private time = 0;
  private roleVersion = ROLE_PALETTE.version;
  private glowScaleValue = 1;
  private aoTexture: THREE.Data3DTexture | null = null;
  private reliefOn = false;
  private aoVolume: OcclusionVolume | null = null;
  /** 這一關的熱光照度（0 = 沒有）。 */
  private heatIntensity = 0;

  constructor(options: MaterialLibraryOptions = {}) {
    this.table = options.table ?? LEVEL_MATERIALS;
    const texCfg = options.textureConfig ?? TEXTURE_CONFIG;
    this.textures = options.textures ?? new TextureCache(texCfg);
    this.anisotropy = Math.max(1, options.maxAnisotropy ?? 1);
    this.textures.setMaxAnisotropy(this.anisotropy);
    this.textures.onRelief = () => this.refresh();
    this.uvTileMeters = texCfg.tileMeters;
    this.holo = options.holo ?? HOLO_CONFIG;
    applyHoloUniforms(this.holoUniforms, this.holo, 0);
    this.detail = this.textures.acquire(DETAIL_PATTERN, 'detail', 'detail');
    SURFACE_SHARED.swDetailMap.value = this.detail.a;
  }

  /** 已建立的材質（預熱、除錯用）。 */
  all(): THREE.Material[] {
    return [...[...this.materials.values()].map((e) => e.material), ...[...this.glowMaterials.values()].map((g) => g.material)];
  }

  /** 目前的著色器變體（full = 含細節層；lite = 低畫質）。 */
  get surfaceVariant(): SurfaceVariant {
    return this.variant;
  }

  /** 全域發光倍率（色調檔；0 = 只看受光表面）。 */
  get glowScale(): number {
    return this.glowScaleValue;
  }

  setGlowScale(scale: number): void {
    const s = Math.max(0, Number.isFinite(scale) ? scale : 1);
    if (s === this.glowScaleValue) return;
    this.glowScaleValue = s;
    for (const [id, e] of this.materials) this.applyDef(id, e, this.table[id]);
    for (const g of this.glowMaterials.values()) g.material.color.setHex(g.color).multiplyScalar(g.intensity * s);
    applyHoloUniforms(this.holoUniforms, this.holo, this.time, s);
  }

  /** 取得材質；owner = 使用者（關卡 id；省略 = 'shared'，永遠保留）。 */
  material(id: string, owner = 'shared'): THREE.Material {
    let e = this.materials.get(id);
    if (!e) {
      const def = this.table[id];
      const kind = def?.kind ?? 'standard';
      const material = kind === 'glow' ? new THREE.MeshBasicMaterial({ name: id }) : new THREE.MeshStandardMaterial({ name: id });
      e = { material, owners: new Set(), tex: null, uniforms: null };
      this.materials.set(id, e);
      this.applyDef(id, e, def);
    }
    e.owners.add(owner);
    return e.material;
  }

  /** 材質的使用者（除錯、測試）。 */
  materialOwners(id: string): string[] {
    return [...(this.materials.get(id)?.owners ?? [])];
  }

  /**
   * 移除使用者（例如卸載的關卡 id）：沒有其他使用者的材質 dispose 並釋放它的圖樣貼圖（共用的保留）。
   * 回傳釋放的材質數。
   */
  releaseOwner(owner: string): number {
    let n = 0;
    for (const [id, e] of this.materials) {
      if (!e.owners.delete(owner) || e.owners.size > 0) continue;
      this.textures.release(`mat:${id}`);
      e.material.dispose();
      this.materials.delete(id);
      n++;
    }
    return n;
  }

  shadowFlags(id: string): { cast: boolean; receive: boolean } {
    return materialShadowFlags(this.table[id]);
  }

  drawOrder(id: string): number {
    return this.table[id]?.drawOrder ?? 0;
  }

  /** 倒角（M6-03）：實體表面的盒子邊緣倒圓；玻璃、發光條與遠景保持簡單的盒子。 */
  bevel(id: string): boolean {
    const def = this.table[id];
    return (def?.kind ?? 'standard') === 'standard' && def?.castShadow !== false;
  }

  /** 環境光遮蔽（M6-03）：由關卡的實體幾何算出開闊度體積，寫進表面著色器的共用 uniform。null = 全開。 */
  occlusion(data: LevelData | null): void {
    this.aoTexture?.dispose();
    this.aoTexture = null;
    const blocks = (id: string): boolean => (this.table[id]?.kind ?? 'standard') === 'standard' && this.table[id]?.castShadow !== false;
    const heat = data && HEAT_CONFIG.strength > 0 ? heatSources(data, HEAT_LOOKS[heatKey(data)] ? decorGlows(data, undefined, HEAT_LOOKS[heatKey(data)]!.slots) : []) : [];
    const v = data ? buildOcclusionVolume(data.primitives, blocks, OCCLUSION_CONFIG, decorSolids(data), heat) : null;
    const look = v?.stride === 4 ? HEAT_LOOKS[heatKey(data)] : undefined;
    this.heatIntensity = look?.intensity ?? 0;
    if (look) SURFACE_SHARED.swHeatColor.value.setHex(look.color);
    SURFACE_SHARED.swHeat.value = this.heatIntensity * HEAT_CONFIG.strength;
    this.aoVolume = v;
    if (!v) {
      SURFACE_SHARED.swAo.value.x = 0;
      return;
    }
    const t = new THREE.Data3DTexture(v.data, v.nx, v.ny, v.nz);
    t.format = v.stride === 4 ? THREE.RGBAFormat : THREE.RedFormat;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    this.aoTexture = t;
    SURFACE_SHARED.swAoMap.value = t;
    SURFACE_SHARED.swAoMin.value.set(...v.min);
    SURFACE_SHARED.swAoInv.value.set(1 / (v.nx * v.cell[0]), 1 / (v.ny * v.cell[1]), 1 / (v.nz * v.cell[2]));
    SURFACE_SHARED.swAo.value.set(OCCLUSION_CONFIG.strength, OCCLUSION_CONFIG.normalOffset, OCCLUSION_CONFIG.floor, 0);
  }

  /** 某個位置的開闊度（0 = 被包住、1 = 四周無遮蔽；M7-03：室內的霧與光束、環境貼圖的位置）。 */
  openness(p: Readonly<{ x: number; y: number; z: number }>): number {
    return this.aoVolume ? sampleOpenness(this.aoVolume, p) : 1;
  }

  /** 共用的不受光發光材質（M1-11 的特效、viewmodel 細節可用）；顏色 × 強度。 */
  glowMaterial(color: number, intensity: number): THREE.MeshBasicMaterial {
    const key = `${color.toString(16)}:${intensity}`;
    let g = this.glowMaterials.get(key);
    if (!g) {
      const m = new THREE.MeshBasicMaterial({ name: `glow:${key}` });
      m.color.setHex(color).multiplyScalar(intensity * this.glowScaleValue);
      g = { material: m, color, intensity };
      this.glowMaterials.set(key, g);
    }
    return g.material;
  }

  private applyDef(id: string, e: MaterialEntry, def: LevelMaterialDef | undefined): void {
    const m = e.material;
    const kind = def?.kind ?? 'standard';
    if (kind === 'glow') {
      const b = m as THREE.MeshBasicMaterial;
      b.color.setHex(def?.emissiveRole ? roleHex(def.emissiveRole) : (def?.color ?? 0xff00ff)).multiplyScalar((def?.emissiveIntensity ?? 1) * this.glowScaleValue);
      return;
    }
    const s = m as THREE.MeshStandardMaterial;
    s.color.setHex(def?.color ?? 0xff00ff);
    s.roughness = def?.roughness ?? MATERIAL_DEFAULTS.roughness;
    s.metalness = def?.metalness ?? MATERIAL_DEFAULTS.metalness;
    s.envMapIntensity = def?.envIntensity ?? MATERIAL_DEFAULTS.envIntensity;
    // 圖樣：規格改變（調參面板、色調檔）時取得新的貼圖、釋放舊的。
    const spec: PatternSpec | undefined = def?.pattern ? PATTERNS[def.pattern as PatternId] : undefined;
    const owner = `mat:${id}`;
    if (spec) {
      const tex = this.textures.acquire(spec, owner, sizeClassOf(spec), this.reliefOn && (def?.relief ?? 0) > 0);
      if (e.tex && e.tex !== tex) this.textures.release(owner, e.tex);
      e.tex = tex;
    } else if (e.tex) {
      this.textures.release(owner, e.tex);
      e.tex = null;
    }
    s.map = e.tex?.a ?? null;
    s.normalMap = e.tex?.b ?? null;
    s.roughnessMap = null;
    s.metalnessMap = null;
    s.emissiveMap = null;
    const ns = def?.normalScale ?? MATERIAL_DEFAULTS.normalScale;
    s.normalScale.set(ns, ns);
    const emissive = def?.emissiveRole ? roleHex(def.emissiveRole) : def?.emissive;
    if (emissive !== undefined) {
      s.emissive.setHex(emissive);
      // 表面著色器乘上貼圖的發光遮罩（沒有發光像素的圖樣自然不發光）。沒有圖樣時整面發光。
      s.emissiveIntensity = Math.max(0, def?.emissiveIntensity ?? 1) * this.glowScaleValue;
    } else {
      s.emissive.setHex(0x000000);
      s.emissiveIntensity = 0;
    }
    const opacity = def?.opacity ?? 1;
    s.transparent = kind === 'glass' || opacity < 1;
    if (def?.water) {
      // 水面（M7-03）：顏色照一般混合，alpha 寫 0 標成最濕的表面，極致的反射才知道哪裡是水。
      s.blending = THREE.CustomBlending;
      s.blendSrcAlpha = THREE.ZeroFactor;
      s.blendDstAlpha = THREE.ZeroFactor;
    }
    s.opacity = opacity;
    // 水面在極致要寫深度：反射與遮蔽才會從水面算，不是從池底。
    s.depthWrite = !s.transparent || (def?.water === true && this.reliefOn);
    if (e.tex) {
      e.uniforms ??= createSurfaceUniforms();
      writeSurfaceUniforms(e.uniforms, resolveFinish(def), { projection: 'mesh', uvMeters: spec ? patternTile(spec, this.uvTileMeters) : this.uvTileMeters, meshMeters: this.uvTileMeters, glowMask: true });
      applySurfaceShader(s, e.uniforms);
      // 浮雕視差（M7-03）：只有寫了 relief 的材質，而且畫質開啟時才生成高度圖。
      if ((def?.relief ?? 0) > 0) this.textures.setRelief(e.tex, this.reliefOn);
      e.uniforms.swReliefMap.value = (def?.relief ?? 0) > 0 ? e.tex.h : null;
      if (!e.uniforms.swReliefMap.value) e.uniforms.swExtra.value.x = 0;
    }
    if (def?.cutout) {
      s.side = THREE.DoubleSide;
      s.defines = { ...s.defines, SW_LEAF: '' };
      if (def.falls && e.uniforms) e.uniforms.swUv.value.x = -1;
    }
    // 只有貼圖有無或透明改變時才需要 needsUpdate（重新選擇著色器變體）；其他數值是 uniform。
    const sig = `${s.map ? 1 : 0}|${s.normalMap ? 1 : 0}|${s.transparent ? 1 : 0}`;
    if (s.userData.sig !== sig) {
      s.userData.sig = sig;
      s.needsUpdate = true;
    }
  }

  /**
   * 物件表面（槍模、敵人、Boss、掉落物）：套用 OBJECT_FINISHES 的圖樣（物件座標盒狀投影）與表面參數；
   * overrides 疊在表面表之上（例如廠商的塗裝磨損）。同一個材質重複呼叫會更新參數。
   */
  decorate(material: THREE.MeshStandardMaterial, finishId: ObjectFinishId, overrides?: Partial<SurfaceFinish>): void {
    const def = this.objectFinishes[finishId];
    if (!def) return;
    const spec = OBJECT_PATTERNS[def.pattern];
    const prev = this.decorated.get(material);
    const tex = this.textures.acquire(spec, `obj:${finishId}`, 'object');
    const entry: DecoratedEntry = prev ?? { finishId, overrides, uniforms: createSurfaceUniforms(), tex };
    entry.finishId = finishId;
    entry.overrides = overrides;
    entry.tex = tex;
    this.decorated.set(material, entry);
    const hadMap = material.map !== null;
    material.map = tex.a;
    material.normalMap = tex.b;
    this.writeDecorated(material, entry);
    applySurfaceShader(material, entry.uniforms);
    if (!hadMap) material.needsUpdate = true;
  }

  /** 移除物件表面的追蹤（材質 dispose 前呼叫；貼圖由 finish 共用，保留）。 */
  undecorate(material: THREE.Material): void {
    this.decorated.delete(material as THREE.MeshStandardMaterial);
  }

  private writeDecorated(m: THREE.MeshStandardMaterial, e: DecoratedEntry): void {
    const def = this.objectFinishes[e.finishId]!;
    const spec = OBJECT_PATTERNS[def.pattern];
    writeSurfaceUniforms(e.uniforms, resolveFinish(def, e.overrides), { projection: 'object', uvMeters: spec.tile ?? 1, glowMask: false });
    void m;
  }

  /**
   * 畫質的貼圖設定（M4-01）：解析度、anisotropy、細節層。解析度改變時以新尺寸重新生成（非同步，whenReady() 等待）；
   * 細節層開關只改共用 uniform（不重新編譯）。回傳是否有改變。
   */
  applyQuality(q: Pick<QualityPreset, 'textureSize' | 'detailSize' | 'objectTextureSize' | 'anisotropy' | 'detailLayer' | 'textureBudgetMiB'> & Partial<Pick<QualityPreset, 'reliefDepth'>>): boolean {
    this.budgetMiB = q.textureBudgetMiB;
    // 沒有使用者的貼圖留一部分（M7-04）：回到去過的生態區不必重新生成。
    this.textures.setKeep(q.textureBudgetMiB * (this.textures.config.keepRatio ?? 0), q.textureBudgetMiB);
    let changed = this.textures.setQuality({ env: q.textureSize, detail: q.detailSize, object: q.objectTextureSize, anisotropy: q.anisotropy });
    if (q.reliefDepth !== undefined && q.reliefDepth !== this.reliefOn) {
      this.reliefOn = q.reliefDepth;
      this.refresh();
      changed = true;
    }
    const variant: SurfaceVariant = q.detailLayer ? 'full' : 'lite';
    if (variant !== this.variant) {
      this.variant = variant;
      changed = true;
    }
    setSurfaceVariant(variant);
    return changed;
  }

  /** 等待所有程序貼圖生成完成。 */
  whenReady(): Promise<void> {
    return this.textures.whenReady();
  }

  /** 統計（貼圖數、估計記憶體與預算、生成時間、材質數）。 */
  stats(): MaterialLibraryStats {
    const t = this.textures.stats();
    const b = checkTextureBudget(t.bytes, this.budgetMiB);
    return { ...t, materials: this.materials.size, decorated: this.decorated.size, variant: this.variant, budgetMiB: this.budgetMiB, withinBudget: b.ok };
  }

  /**
   * 調參面板改了材質表、表面參數或圖樣後套用（圖樣規格改變時自動取得新貼圖、釋放舊的）。
   * rebuildPatterns 保留給舊呼叫端（M1-09），現在由規格 key 自動判斷。
   */
  refresh(_rebuildPatterns = false): void {
    for (const [id, e] of this.materials) this.applyDef(id, e, this.table[id]);
    for (const [m, d] of this.decorated) this.writeDecorated(m, d);
  }

  labels(labels: readonly LevelLabel[]): THREE.Object3D | null {
    const built = buildHoloBoards(labels, this.holoUniforms, this.holo, this.anisotropy);
    return built?.mesh ?? null;
  }

  /** 每畫面更新全息看板與表面著色器的共用 uniform（dt 為秒）。 */
  update(dt: number): void {
    this.time += Math.max(0, dt);
    // 色盲模式改寫了角色色：發光晶紋跟著換。
    if (ROLE_PALETTE.version !== this.roleVersion) {
      this.roleVersion = ROLE_PALETTE.version;
      for (const [id, e] of this.materials) if (this.table[id]?.emissiveRole) this.applyDef(id, e, this.table[id]);
    }
    SURFACE_SHARED.swTime.value = this.time % 3600;
    // 熱光緩慢地忽明忽暗（兩個不成倍數的頻率）。
    if (this.heatIntensity > 0) {
      const w = this.time * Math.PI * 2 * HEAT_CONFIG.flickerRate;
      SURFACE_SHARED.swHeat.value = this.heatIntensity * HEAT_CONFIG.strength * (1 + HEAT_CONFIG.flicker * (0.6 * Math.sin(w) + 0.4 * Math.sin(w * 2.37 + 1.3)));
    } else SURFACE_SHARED.swHeat.value = 0;
    applyHoloUniforms(this.holoUniforms, this.holo, this.time, this.glowScaleValue);
  }

  /** 材質是否已套用表面著色器（測試、除錯）。 */
  static hasSurface(m: THREE.Material): boolean {
    return surfaceState(m) !== null;
  }

  dispose(): void {
    this.occlusion(null);
    for (const e of this.materials.values()) e.material.dispose();
    for (const g of this.glowMaterials.values()) g.material.dispose();
    this.materials.clear();
    this.glowMaterials.clear();
    this.decorated.clear();
    this.textures.dispose();
  }
}

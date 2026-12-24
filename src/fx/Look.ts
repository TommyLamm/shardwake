// 色調檔的套用與亮度定標監看（M2-00）：LookController 把 LookProfile（world/LookProfile.ts）寫進各系統的設定物件，
// 再呼叫各自的 apply()。只改 uniform、數值與貼圖內容（程序圖樣換規格時重新生成貼圖），不改燈光數量、霧的種類、
// 色調映射模式與貼圖有無，所以切換色調檔不會觸發新的著色器編譯（調參面板「視覺/色調檔」切換後可在監看確認程式數）。
//
// 材質與圖樣：建構時記下材質表與圖樣表的基準值（= 晴空），套用時 = 基準值 ⊕ 色調檔的覆寫。調參面板改過的材質數值在
// 切換色調檔時會被重設。
//
// 定標監看（#debug）：measure({ glow: 0, hideSky: true }) 把全域發光倍率設為 0、隱藏不受光的物件（發光條、特效、
// 槍模發光、計時賽環等）與天空，畫一個畫面並讀回 HDR 緩衝（PostFX.probe），回傳超過 Bloom 閾值的像素比例與最亮值；
// 量完立即還原。之後的計畫用 `npm run look -- --calibrate` 或面板按鈕檢查新內容。
import * as THREE from 'three';
import type { LuminanceStats } from '@/fx/LuminanceProbe';
import { setFxRim } from '@/fx/instanced';
import type { PostFX } from '@/fx/PostFX';
import type { SceneLighting } from '@/world/Lighting';
import {
  DAYLIGHT_LOOK,
  LIT_LIMIT,
  LOOK_PROFILES,
  HEADING_KEYS,
  turnAzimuth,
  validateLookProfile,
  type LookAtmosphere,
  type LookProfile,
  type MaterialLook,
} from '@/world/LookProfile';
import { PATTERNS, type LevelMaterialDef, type PatternId } from '@/world/MaterialDefs';
import type { EnvironmentConfig, MaterialLibrary } from '@/world/Materials';
import type { Sky } from '@/world/Sky';

/** LookController 需要的系統（結構型別，方便測試）。 */
export interface LookTargets {
  scene: THREE.Scene;
  lighting: Pick<SceneLighting, 'config' | 'apply'>;
  sky: Pick<Sky, 'config' | 'apply' | 'glowScale' | 'follow'>;
  /** 遠景的網格（M7-08）：定標量測時和天空一起隱藏。 */
  vista?: () => readonly THREE.Object3D[];
  postfx: Pick<PostFX, 'config' | 'applyConfig' | 'probe' | 'draw'>;
  library: Pick<MaterialLibrary, 'table' | 'holo' | 'refresh' | 'setGlowScale' | 'glowScale'>;
  environment: EnvironmentConfig;
  /** 大氣（M7-03）：高度霧、光束與雲影。 */
  atmosphere: { config: LookAtmosphere; apply(): void };
  /** 速度線設定（顏色、深色邊、不透明度）。 */
  speedLines?: { config: { color: number; edge: number; edgeColor: number; maxOpacity: number } };
  rope?: { setColor(color: number): void };
  targets?: { setFlashColor(color: number): void } | null;
  viewmodel?: { config: { hemiScale: number; sunScale: number }; scene: THREE.Scene };
  /** 換了程序圖樣（貼圖內容）之後：重新上傳貼圖（main.ts 的預熱）。 */
  onTexturesChanged?: () => void;
  /** 套用完成（M7-03：太陽方向與天空變了，遠距陰影與環境貼圖要重拍）。 */
  onApplied?: () => void;
}

const LOOK_KEYS = ['color', 'emissive', 'emissiveIntensity', 'roughness', 'metalness', 'envIntensity'] as const;

function pickLook(def: LevelMaterialDef): MaterialLook {
  const out: MaterialLook = {};
  for (const k of LOOK_KEYS) if (def[k] !== undefined) out[k] = def[k];
  return out;
}

/** 方位角的欄位加上 heading 度（其他欄位不變）。 */
function turned<T extends object>(src: T, keys: readonly string[], heading: number): T {
  if (heading === 0) return src;
  const out = { ...src } as Record<string, unknown>;
  // 四捨五入到 0.01 度：匯出再載入時數值不會越轉越多小數。
  for (const k of keys) out[k] = Math.round(turnAzimuth(out[k] as number, heading) * 100) / 100;
  return out as T;
}

export interface MeasureOptions {
  /** 全域發光倍率（省略 = 目前值）；0 時也隱藏不受光的物件。 */
  glow?: number;
  /** 隱藏天空、遠景巨構，背景改為黑色（只看場景表面）。 */
  hideSky?: boolean;
}

const LIT_MATERIALS = new Set(['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshLambertMaterial', 'MeshPhongMaterial', 'MeshToonMaterial']);

export class LookController {
  readonly profiles: Record<string, LookProfile> = { ...LOOK_PROFILES };
  private currentId = 'daylight';
  private glow = DAYLIGHT_LOOK.glowScale;
  private readonly baseMaterials = new Map<string, MaterialLook>();
  private readonly basePatterns = new Map<PatternId, Record<string, unknown>>();
  /** 最近一次量測（面板監看）。 */
  lastLit: LuminanceStats | null = null;
  lastFull: LuminanceStats | null = null;
  /** 遠景主角的方位（度；M7-08）：色調檔的方位角都以主角在正北為準，套用時加上它。 */
  heading = 0;
  /** 套用次數（除錯）。 */
  applyCount = 0;

  constructor(private readonly t: LookTargets) {
    for (const [id, def] of Object.entries(t.library.table)) this.baseMaterials.set(id, pickLook(def));
    for (const id of Object.keys(PATTERNS) as PatternId[]) this.basePatterns.set(id, { ...PATTERNS[id] });
  }

  get profileId(): string {
    return this.currentId;
  }

  get profile(): LookProfile {
    return this.profiles[this.currentId] ?? DAYLIGHT_LOOK;
  }

  /** 目前的全域發光倍率。 */
  get glowScale(): number {
    return this.glow;
  }

  /** 註冊色調檔（之後的關卡、生態區）；驗證失敗時丟出錯誤。 */
  register(profile: LookProfile): void {
    const errors = validateLookProfile(profile, { materials: this.t.library.table, patterns: PATTERNS });
    if (errors.length > 0) throw new Error(`色調檔 ${profile.id} 不合法：${errors.join('；')}`);
    this.profiles[profile.id] = profile;
  }

  /** 切換色調檔（未知 id 時忽略並回傳 false）；heading = 遠景主角的方位（省略時沿用目前的）。 */
  setProfile(id: string, heading = this.heading): boolean {
    const p = this.profiles[id];
    if (!p) return false;
    this.heading = heading;
    this.currentId = id;
    this.apply(p);
    return true;
  }

  /** 把色調檔寫進各系統（只改數值與貼圖內容）。 */
  apply(p: LookProfile = this.profile): void {
    const t = this.t;
    Object.assign(t.lighting.config, turned(p.lighting, HEADING_KEYS.lighting, this.heading));
    t.lighting.apply();
    t.environment.intensity = p.environment.intensity;
    t.scene.environmentIntensity = p.environment.intensity;
    Object.assign(t.sky.config, turned(p.sky, HEADING_KEYS.sky, this.heading));
    // 太陽的方向與顏色來自 lighting，所以在它之後。
    Object.assign(t.atmosphere.config, p.atmosphere);
    t.atmosphere.apply();
    Object.assign(t.postfx.config, p.post);
    t.postfx.applyConfig();
    Object.assign(t.library.holo, p.holo);
    // 材質 = 基準值 ⊕ 覆寫；圖樣 = 基準值 ⊕ 覆寫（規格改變 → 貼圖快取取得新的貼圖）。
    for (const [id, def] of Object.entries(t.library.table)) {
      Object.assign(def, this.baseMaterials.get(id) ?? {}, p.materials[id] ?? {});
    }
    let patternsChanged = false;
    for (const [id, base] of this.basePatterns) {
      const spec = PATTERNS[id] as unknown as Record<string, unknown>;
      const next = { ...base, ...(p.patterns[id] ?? {}) };
      for (const [k, v] of Object.entries(next)) {
        if (spec[k] !== v) {
          spec[k] = v;
          patternsChanged = true;
        }
      }
    }
    t.library.refresh(false);
    this.glow = p.glowScale;
    this.applyGlow();
    setFxRim(p.fx.rim, p.fx.rimColor);
    if (t.speedLines) {
      const c = t.speedLines.config;
      c.color = p.fx.speedLineColor;
      c.edge = p.fx.speedLineEdge;
      c.edgeColor = p.fx.speedLineEdgeColor;
      c.maxOpacity = p.fx.speedLineOpacity;
    }
    t.rope?.setColor(p.fx.ropeColor);
    t.targets?.setFlashColor(p.fx.hitFlashColor);
    if (t.viewmodel) {
      t.viewmodel.config.hemiScale = p.viewmodel.hemiScale;
      t.viewmodel.config.sunScale = p.viewmodel.sunScale;
    }
    this.applyCount++;
    t.onApplied?.();
    if (patternsChanged) t.onTexturesChanged?.();
  }

  /** 設定全域發光倍率（不改色調檔本身；切換色調檔時重設）。 */
  setGlowScale(scale: number): void {
    this.glow = Math.max(0, Number.isFinite(scale) ? scale : 1);
    this.applyGlow();
  }

  private applyGlow(): void {
    this.t.library.setGlowScale(this.glow);
    this.t.sky.glowScale = this.glow;
    this.t.sky.apply();
  }

  /** 目前色調檔（含面板改過的數值）匯出成 JSON（材質與圖樣只列與基準值不同的欄位）。 */
  exportCurrent(): LookProfile {
    const t = this.t;
    const p = this.profile;
    const materials: Record<string, MaterialLook> = {};
    for (const [id, def] of Object.entries(t.library.table)) {
      const base = this.baseMaterials.get(id) ?? {};
      const look = pickLook(def);
      const diff: MaterialLook = {};
      for (const k of LOOK_KEYS) if (look[k] !== undefined && look[k] !== base[k]) diff[k] = look[k];
      if (Object.keys(diff).length > 0) materials[id] = diff;
    }
    const patterns: Record<string, Record<string, number>> = {};
    for (const [id, base] of this.basePatterns) {
      const spec = PATTERNS[id] as unknown as Record<string, unknown>;
      const diff: Record<string, number> = {};
      for (const [k, v] of Object.entries(spec)) if (typeof v === 'number' && v !== base[k]) diff[k] = v;
      if (Object.keys(diff).length > 0) patterns[id] = diff;
    }
    const pick = <T extends object>(src: object, template: T): T => {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(template)) out[k] = (src as Record<string, unknown>)[k];
      return out as T;
    };
    return {
      id: p.id,
      label: p.label,
      lighting: turned(pick(t.lighting.config, p.lighting), HEADING_KEYS.lighting, -this.heading),
      environment: { intensity: t.environment.intensity },
      sky: turned(pick(t.sky.config, p.sky), HEADING_KEYS.sky, -this.heading),
      atmosphere: pick(t.atmosphere.config, p.atmosphere),
      post: pick(t.postfx.config, p.post),
      glowScale: this.glow,
      holo: pick(t.library.holo, p.holo),
      fx: { ...p.fx },
      viewmodel: t.viewmodel ? { hemiScale: t.viewmodel.config.hemiScale, sunScale: t.viewmodel.config.sunScale } : { ...p.viewmodel },
      materials,
      patterns,
    };
  }

  /**
   * 定標監看：依選項畫一個畫面並讀回 HDR 緩衝，回傳亮度統計（讀不到時為 null）；量完立即還原。
   * 只在 #debug（調參面板、`npm run look -- --calibrate`）使用。
   */
  measure(options: MeasureOptions = {}): LuminanceStats | null {
    const t = this.t;
    const prevGlow = this.glow;
    const hidden: THREE.Object3D[] = [];
    const skyObjects: THREE.Object3D[] = [t.sky.follow, ...(t.vista?.() ?? [])];
    const skyVisible = skyObjects.map((o) => o.visible);
    const bg = t.scene.background instanceof THREE.Color ? t.scene.background.clone() : null;
    const glowOff = options.glow !== undefined && options.glow <= 0;
    if (options.glow !== undefined) this.setGlowScale(options.glow);
    if (glowOff) {
      const hideUnlit = (root: THREE.Object3D): void => {
        root.traverse((o) => {
          if (!o.visible || skyObjects.includes(o)) return;
          const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
          if (!mat) return;
          const m = Array.isArray(mat) ? mat[0] : mat;
          // 全息看板保留（底板是深色、文字強度已乘 0）。
          if (!m || LIT_MATERIALS.has(m.type) || m.name === 'holo') return;
          o.visible = false;
          hidden.push(o);
        });
      };
      hideUnlit(t.scene);
      if (t.viewmodel) hideUnlit(t.viewmodel.scene);
    }
    if (options.hideSky) {
      for (const o of skyObjects) o.visible = false;
      if (t.scene.background instanceof THREE.Color) t.scene.background.setRGB(0, 0, 0);
    }
    let stats: LuminanceStats | null = null;
    t.postfx.probe.request(t.postfx.config.bloomThreshold, LIT_LIMIT, (s) => (stats = s));
    t.postfx.draw(0);
    for (const o of hidden) o.visible = true;
    skyObjects.forEach((o, i) => (o.visible = skyVisible[i]!));
    if (bg && t.scene.background instanceof THREE.Color) t.scene.background.copy(bg);
    if (options.glow !== undefined) this.setGlowScale(prevGlow);
    if (glowOff && options.hideSky) this.lastLit = stats;
    else this.lastFull = stats;
    return stats;
  }
}

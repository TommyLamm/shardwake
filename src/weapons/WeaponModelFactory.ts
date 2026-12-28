// 程序槍模工廠（M1-11；M2-01 九種原型 × 五家廠商；M6-02 換成倒角與輪廓擠出的幾何、每種原型一具瞄具）：不使用外部素材。
//
// 分工：
// - modelParts.ts：部件描述、幾何產生器（倒角方塊、側面輪廓擠出、車削、框、鏡片）與建構器 PartList。
// - modelStyles.ts：廠商風格。weaponLayout.ts：排版（純函式）。weaponOptics.ts：瞄具與分劃；reticleMaterial.ts：分劃鏡片材質。
// - 本檔：把部件依「群組 × 材質」合併成網格。靜態部件每種材質一個網格；彈匣（magazine）、泵動護木（pump）、旋轉槍管（spin）
//   各自獨立，可以被動畫移動。full（viewmodel）的網格與三角形上限見 MODEL_BUDGET；low（地面物品）是 1 個網格（頂點色、共用材質）。
// - 材質共用：同顏色、同參數的材質只建立一次（WeaponModelFactory.materials）；發光條與散熱鰭片的材質每把槍一份
//   （稀有度色、開火暗下、熱量發光都只改顏色 uniform，不重新編譯著色器）。
// - 發光定標（M2-00）：發光條的亮度 = 顏色 × 強度，強度至少讓亮度 ≥ WEAPON_MODEL_CONFIG.minGlowLuminance（Bloom 閾值 × 2 再留餘量）。
// - 新材質要預熱：viewmodel 場景整個加入 registerWarmup（見 weapons/Viewmodel.ts）；低細節的共用材質用 factory.lowMaterial 加入。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { partGeometry, triangleCount, type ModelMaterialKey, type ModelPartGroup } from '@/weapons/modelParts';
import { modelStyle, type ModelStyle } from '@/weapons/modelStyles';
import { applyOverclockGlow, createEngraving, createGloveGlyphs } from '@/weapons/overclockGlow';
import { createReticleMaterial } from '@/weapons/reticleMaterial';
import type { WeaponModelDef } from '@/weapons/WeaponDef';
import { buildWeaponLayout, type ModelLayout } from '@/weapons/weaponLayout';
import type { ObjectFinishId } from '@/world/MaterialDefs';

export { lookRotation, partGeometry, type ModelMaterialKey, type ModelPart, type ModelPartGroup } from '@/weapons/modelParts';
export { MODEL_STYLES, modelStyle, type GlowPlacement, type ModelKit, type ModelStyle } from '@/weapons/modelStyles';
export type { ModelLayout } from '@/weapons/weaponLayout';

export type ModelDetail = 'full' | 'low';

/** 物件表面的套用介面（M4-01；MaterialLibrary 實作）。 */
export interface ModelSurfaceProvider {
  decorate(material: THREE.MeshStandardMaterial, finishId: ObjectFinishId, overrides?: { wear?: number; scratches?: number }): void;
  undecorate(material: THREE.Material): void;
}

/** 稀有度 → 細節量（0..5）；未知或省略為 0。 */
export const MODEL_RARITY_DETAIL: Record<string, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, prototype: 5 };

export function rarityDetail(rarity?: string): number {
  return (rarity ? MODEL_RARITY_DETAIL[rarity] : undefined) ?? 0;
}

/** 槍模的共用數值（調參面板「武器表現/槍模材質」）。 */
export interface WeaponModelConfig {
  /** 發光條的最低線性亮度（M2-00 定標：Bloom 閾值 0.8 × 2 = 1.6，留 10% 餘量）。 */
  minGlowLuminance: number;
  /** 散熱鰭片：發光色與滿熱量時的發光強度。 */
  heatColor: string;
  heatGlow: number;
  /** 散熱鰭片的底色。 */
  finColor: string;
  /** 圓柱分段：full、low。 */
  fullSegments: number;
  lowSegments: number;
}

export const WEAPON_MODEL_CONFIG: WeaponModelConfig = {
  minGlowLuminance: 1.76,
  heatColor: '#ff5a1a',
  heatGlow: 7,
  finColor: '#3b4048',
  fullSegments: 28,
  lowSegments: 8,
};

/** 槍模預算（M2-01；M6-02 調高：畫面上同時只有一把 full；測試檢查）。 */
export const MODEL_BUDGET = { fullMeshes: 18, fullTriangles: 16000, lowMeshes: 1, lowTriangles: 2400 } as const;

/** 依 WeaponModelDef 排出部件（純函式）。 */
export function layoutWeaponModel(
  m: Readonly<WeaponModelDef>,
  style: Readonly<ModelStyle> = modelStyle(m.manufacturer),
  detailLevel: number = rarityDetail(m.rarity),
): ModelLayout {
  return buildWeaponLayout(m, style, detailLevel);
}

// ── Three.js 組裝 ────────────────────────────────────────

/** 建好的槍模。 */
export interface WeaponModel {
  /** 槍模根節點（viewmodel 動畫套在它的父節點上）。 */
  readonly root: THREE.Group;
  readonly detail: ModelDetail;
  /** 可拆的彈匣（沒有時為 null）；本地位置 0 = 裝好。 */
  readonly magazine: THREE.Group | null;
  /** 泵動護木（霰彈槍；沒有時為 null）。 */
  readonly pump: THREE.Group | null;
  /** 旋轉槍管（機槍；沒有時為 null），繞本地 Z 軸旋轉。 */
  readonly spin: THREE.Group | null;
  readonly layout: ModelLayout;
  readonly muzzle: THREE.Vector3;
  readonly sight: THREE.Vector3;
  /** 這把槍自己的發光材質（稀有度色；低細節版為 null）。 */
  readonly glowMaterial: THREE.MeshBasicMaterial | null;
  /** 散熱鰭片材質（過熱式；沒有時為 null）。 */
  readonly heatMaterial: THREE.MeshStandardMaterial | null;
  /** 網格數與三角形數（預算檢查）。 */
  readonly meshes: number;
  readonly triangles: number;
  /** 建立用的 model 描述鍵（描述改變時重建）。 */
  readonly key: string;
  /** 發光條顏色（sRGB hex）與亮度倍率（開火後的充能效果用）。 */
  setGlowColor(color: THREE.ColorRepresentation): void;
  setGlowLevel(level: number): void;
  /** 散熱鰭片的熱量 0..1（發光強度）。 */
  setHeat(heat: number): void;
  dispose(): void;
}

export interface WeaponModelOptions {
  /** 廠商（M2-01）；省略時用 model.manufacturer 或 default。 */
  manufacturer?: string;
  /** 覆寫發光色（省略時用 model.colors.glow，生成器寫入稀有度色）。 */
  glowColor?: string;
  /** full（viewmodel，預設）或 low（單一網格，M2-03 的地面物品）。 */
  detail?: ModelDetail;
  /** false = 不畫手套與前臂（槍模展示、地面物品）；預設依風格（viewmodel 畫）。 */
  arms?: boolean;
}

/**
 * 描述鍵：同樣的 model 描述與選項得到同樣的鍵。數值取到 1e-6（調參面板綁定時會依步進改寫成
 * 0.39999999999999997 這類值，不應因此重建槍模）。
 */
export function weaponModelKey(m: Readonly<WeaponModelDef>, options: WeaponModelOptions = {}): string {
  return JSON.stringify([m, options.manufacturer ?? null, options.glowColor ?? null, options.detail ?? 'full', options.arms ?? null], (_k, v: unknown) =>
    typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v,
  );
}

/** 線性亮度（Rec. 709）。 */
function linearLuminance(c: THREE.Color): number {
  return 0.2126729 * c.r + 0.7151522 * c.g + 0.072175 * c.b;
}

/** 發光條的實際強度：至少讓亮度 ≥ minGlowLuminance（M2-00 定標）。 */
export function glowIntensityFor(color: THREE.ColorRepresentation, style: Readonly<ModelStyle>, cfg: Readonly<WeaponModelConfig> = WEAPON_MODEL_CONFIG): number {
  const lum = linearLuminance(new THREE.Color(color));
  return Math.max(style.glowIntensity, lum > 1e-4 ? cfg.minGlowLuminance / lum : style.glowIntensity);
}

/** 固定材質參數（body、accent 的粗糙度與金屬度由廠商風格決定；wear、scratches 乘在 OBJECT_FINISHES 上）。 */
const SURFACES: Partial<Record<ModelMaterialKey, { roughness: number; metalness: number; finish?: ObjectFinishId; wear: number; scratches: number }>> = {
  body: { roughness: 0.5, metalness: 0.5, finish: 'gunBody', wear: 0.6, scratches: 1 },
  accent: { roughness: 0.4, metalness: 0.6, finish: 'gunBody', wear: 0.75, scratches: 1 },
  metal: { roughness: 0.54, metalness: 0.6, finish: 'gunBody', wear: 0.9, scratches: 1 },
  trim: { roughness: 0.5, metalness: 0.8, finish: 'gunBody', wear: 0.2, scratches: 0.3 },
  dark: { roughness: 0.62, metalness: 0.1, finish: 'gunBody', wear: 0.12, scratches: 0.12 },
  grip: { roughness: 0.82, metalness: 0.05, finish: 'gunGrip', wear: 0.15, scratches: 0.1 },
  suit: { roughness: 0.88, metalness: 0, finish: 'gunGrip', wear: 0, scratches: 0 },
  armor: { roughness: 0.46, metalness: 0.55, finish: 'gunBody', wear: 0.45, scratches: 0.4 },
};

export class WeaponModelFactory {
  /** 共用材質（顏色 + 種類 → 材質）。 */
  readonly materials = new Map<string, THREE.Material>();
  /** 建立過的槍模數（除錯）。 */
  created = 0;
  readonly config: WeaponModelConfig;
  private _lowMaterial: THREE.MeshStandardMaterial | null = null;
  private surfaces: ModelSurfaceProvider | null = null;
  /** 共用材質的表面設定（M4-01：材質 → finish 與覆寫）。 */
  private readonly finishes = new Map<THREE.Material, { finish: ObjectFinishId; overrides?: { wear?: number; scratches?: number } }>();

  constructor(config: WeaponModelConfig = WEAPON_MODEL_CONFIG) {
    this.config = config;
  }

  /**
   * 物件表面（M4-01）：設定後，槍身、配件、握把與低細節材質套用近距離細節貼圖（拉絲、刮痕、刻字、滾花）與塗裝磨損。
   * 已建立的共用材質也會一併更新（同一個材質物件，不用重建槍模）。
   */
  setSurfaceProvider(provider: ModelSurfaceProvider | null): void {
    this.surfaces = provider;
    if (!provider) return;
    for (const [m, f] of this.finishes) provider.decorate(m as THREE.MeshStandardMaterial, f.finish, f.overrides);
  }

  private registerFinish(m: THREE.MeshStandardMaterial, finish: ObjectFinishId, overrides?: { wear?: number; scratches?: number }): void {
    this.finishes.set(m, { finish, ...(overrides ? { overrides } : {}) });
    this.surfaces?.decorate(m, finish, overrides);
  }

  /** 低細節槍模共用的材質（頂點色）；M2-03 的地面物品要把它加入預熱。 */
  get lowMaterial(): THREE.MeshStandardMaterial {
    if (!this._lowMaterial) {
      this._lowMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.45 });
      this._lowMaterial.name = 'vm:low';
      this.registerFinish(this._lowMaterial, 'gunLow');
    }
    return this._lowMaterial;
  }

  /** 取得共用材質（同參數同物件）。 */
  sharedMaterial(key: ModelMaterialKey, color: string, style: Readonly<ModelStyle>, tag = ''): THREE.Material {
    const s = SURFACES[key];
    const roughness = key === 'body' ? style.bodyRoughness : key === 'accent' ? style.accentRoughness : (s?.roughness ?? 0.7);
    const metalness = key === 'body' ? style.bodyMetalness : key === 'accent' ? style.accentMetalness : (s?.metalness ?? 0);
    // 塗裝與槍鋼的磨損依廠商；聚合物、握把與手套固定。
    const worn = key === 'body' || key === 'accent' || key === 'metal';
    const wear = s ? s.wear * (worn ? style.paintWear : 1) : 0;
    const scratches = s ? s.scratches * (worn ? style.scratches : 1) : 0;
    const id = `${key}:${color}:${roughness}/${metalness}/${wear.toFixed(3)}/${scratches.toFixed(3)}${tag && `:${tag}`}`;
    let mat = this.materials.get(id);
    if (mat) return mat;
    mat =
      key === 'lens'
        ? new THREE.MeshStandardMaterial({ color, roughness: 0.05, metalness: 1, emissive: new THREE.Color(color), emissiveIntensity: 0.35 })
        : new THREE.MeshStandardMaterial({ color, roughness, metalness });
    mat.name = `vm:${id}`;
    if (tag) mat.userData.vmPart = tag;
    this.materials.set(id, mat);
    // M4-01：拉絲、刮痕、刻字與塗裝磨損；握把 = 滾花。
    if (s?.finish) this.registerFinish(mat as THREE.MeshStandardMaterial, s.finish, { wear, scratches });
    return mat;
  }

  /** 分劃鏡片材質（同樣式、同顏色共用）。 */
  private reticleMaterial(layout: Readonly<ModelLayout>): THREE.Material {
    const def = layout.reticle!;
    const id = `reticle:${def.style}:${def.color}`;
    let mat = this.materials.get(id);
    if (!mat) this.materials.set(id, (mat = createReticleMaterial(def)));
    return mat;
  }

  /** 材質的底色（sRGB hex）。 */
  colorOf(k: ModelMaterialKey, def: Readonly<WeaponModelDef>, style: Readonly<ModelStyle>, glowHex: string): string {
    switch (k) {
      case 'body':
        return def.colors.body;
      case 'accent':
        return def.colors.accent;
      case 'metal':
        return style.metalColor;
      case 'trim':
        return style.trimColor;
      case 'lens':
      case 'reticle':
        return '#0b2a3a';
      case 'suit':
        return style.suitColor;
      case 'armor':
        return style.armorColor;
      case 'glow':
        return glowHex;
      case 'heat':
        return this.config.finColor;
      case 'grip':
        return '#24262a';
      default:
        return '#2c2f34';
    }
  }

  create(def: Readonly<WeaponModelDef>, options: WeaponModelOptions = {}): WeaponModel {
    return options.detail === 'low' ? this.createLow(def, options) : this.createFull(def, options);
  }

  private createFull(def: Readonly<WeaponModelDef>, options: WeaponModelOptions): WeaponModel {
    const cfg = this.config;
    const base = modelStyle(options.manufacturer ?? def.manufacturer);
    const style = options.arms === false ? { ...base, arms: false } : base;
    const layout = layoutWeaponModel(def, style);
    const glowHex = options.glowColor ?? def.colors.glow;
    const glowMaterial = new THREE.MeshBasicMaterial({ color: glowHex, toneMapped: false });
    glowMaterial.name = 'vm:glow';
    const glowBase = new THREE.Color(glowHex);
    let glowLevel = 1;
    let glowIntensity = glowIntensityFor(glowBase, style, cfg);
    const applyGlow = (): void => {
      glowMaterial.color.copy(glowBase).multiplyScalar(glowIntensity * glowLevel);
    };
    applyGlow();
    const hasHeat = layout.parts.some((p) => p.mat === 'heat');
    const heatMaterial = hasHeat
      ? new THREE.MeshStandardMaterial({ color: cfg.finColor, roughness: 0.4, metalness: 0.6, emissive: new THREE.Color(cfg.heatColor), emissiveIntensity: 0 })
      : null;
    if (heatMaterial) heatMaterial.name = 'vm:heat';
    const materialOf = (k: ModelMaterialKey): THREE.Material =>
      k === 'glow' ? glowMaterial : k === 'heat' ? heatMaterial! : k === 'reticle' ? this.reticleMaterial(layout) : this.sharedMaterial(k, this.colorOf(k, def, style, glowHex), style);

    const root = new THREE.Group();
    root.name = `vm:model:${def.frame}`;
    const groups: Record<ModelPartGroup, THREE.Group> = { static: root, magazine: new THREE.Group(), pump: new THREE.Group(), spin: new THREE.Group() };
    groups.magazine.name = 'vm:magazine';
    groups.pump.name = 'vm:pump';
    groups.spin.name = 'vm:spin';
    const axis = layout.spinAxis;
    if (axis) groups.spin.position.set(axis[0], axis[1], 0);
    const buckets = new Map<string, THREE.BufferGeometry[]>();
    for (const p of layout.parts) {
      const k = `${p.group}|${p.mat}`;
      let list = buckets.get(k);
      if (!list) buckets.set(k, (list = []));
      const g = partGeometry(p, { segments: cfg.fullSegments });
      if (p.group === 'spin' && axis) g.translate(-axis[0], -axis[1], 0);
      list.push(g);
    }
    const geometries: THREE.BufferGeometry[] = [];
    let triangles = 0;
    // 機匣的範圍：超頻的刻線與流光沿著它走。只有第一人稱的槍（有手臂）看得到刻線。
    const receiver = new THREE.Box3();
    for (const g of buckets.get('static|body') ?? []) {
      g.computeBoundingBox();
      receiver.union(g.boundingBox!);
    }
    const strips = buckets.get('static|glow');
    const addGlow = (list: THREE.BufferGeometry[], g: THREE.BufferGeometry): void => {
      // 合併時屬性要一致：磨損用的屬性發光條用不到，補 0。
      const n = g.getAttribute('position').count;
      for (const [name, a] of Object.entries(list[0]!.attributes)) if (!g.hasAttribute(name)) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * a.itemSize), a.itemSize));
      list.push(g);
    };
    if (style.arms && !receiver.isEmpty() && strips) addGlow(strips, createEngraving(receiver));
    // 手套前臂的四色晶紋（M7-18）：左手可能跟著泵動護木，所以依部件的群組放。
    if (style.arms) {
      for (const p of layout.parts) {
        const list = (p.name === 'armL' || p.name === 'armR') ? buckets.get(`${p.group}|glow`) : undefined;
        if (list) addGlow(list, createGloveGlyphs(p));
      }
    }
    for (const [k, list] of buckets) {
      const [group, mat] = k.split('|') as [ModelPartGroup, ModelMaterialKey];
      const merged = list.length === 1 ? list[0]! : mergeGeometries(list, false);
      if (list.length > 1) for (const g of list) g.dispose();
      if (!merged) continue;
      geometries.push(merged);
      triangles += triangleCount(merged);
      // 機槍的旋轉槍管：自己一份材質，才能隨熱量轉紅（M7-18）。
      const mesh = new THREE.Mesh(merged, group === 'spin' && mat === 'metal' ? this.sharedMaterial(mat, this.colorOf(mat, def, style, glowHex), style, 'barrel') : materialOf(mat));
      mesh.name = `vm:${group}:${mat}`;
      mesh.frustumCulled = false;
      if (mat === 'reticle') mesh.renderOrder = 5;
      groups[group].add(mesh);
    }
    applyOverclockGlow(glowMaterial, receiver.isEmpty() ? [-0.3, 0.2] : [receiver.min.z, receiver.max.z], cfg.minGlowLuminance * 1.4);
    const magazine = groups.magazine.children.length > 0 ? groups.magazine : null;
    const pump = groups.pump.children.length > 0 ? groups.pump : null;
    const spin = groups.spin.children.length > 0 ? groups.spin : null;
    if (magazine) root.add(magazine);
    if (pump) root.add(pump);
    if (spin) root.add(spin);
    this.created++;
    let heatLevel = -1;
    return {
      root,
      detail: 'full',
      magazine,
      pump,
      spin,
      layout,
      muzzle: new THREE.Vector3(...layout.muzzle),
      sight: new THREE.Vector3(...layout.sight),
      glowMaterial,
      heatMaterial,
      meshes: geometries.length,
      triangles,
      key: weaponModelKey(def, options),
      setGlowColor(color) {
        glowBase.set(color);
        glowIntensity = glowIntensityFor(glowBase, style, cfg);
        applyGlow();
      },
      setGlowLevel(level) {
        if (level === glowLevel) return;
        glowLevel = level;
        applyGlow();
      },
      setHeat(heat) {
        if (!heatMaterial) return;
        const h = Math.min(1, Math.max(0, heat));
        if (h === heatLevel) return;
        heatLevel = h;
        heatMaterial.emissive.set(cfg.heatColor);
        heatMaterial.emissiveIntensity = h * h * cfg.heatGlow;
      },
      dispose() {
        root.removeFromParent();
        for (const g of geometries) g.dispose();
        glowMaterial.dispose();
        heatMaterial?.dispose();
      },
    };
  }

  /** 地面批次會直接接管幾何。省去建立暫用場景、複製幾何與重算描述鍵。 */
  groundGeometry(def: Readonly<WeaponModelDef>): THREE.BufferGeometry {
    const style = modelStyle(def.manufacturer);
    return this.lowGeometry(def, layoutWeaponModel(def, style, 0), style, def.colors.glow, true);
  }

  private lowGeometry(def: Readonly<WeaponModelDef>, layout: ModelLayout, style: Readonly<ModelStyle>, glowHex: string, ground = false): THREE.BufferGeometry {
    const cfg = this.config;
    const list: THREE.BufferGeometry[] = [];
    const color = new THREE.Color();
    for (const p of layout.parts) {
      if (p.detail || p.mat === 'suit' || p.mat === 'armor' || p.mat === 'reticle') continue;
      const g = partGeometry(p, { segments: p.size[0] < 0.012 ? Math.min(6, cfg.lowSegments) : cfg.lowSegments, simple: true });
      g.deleteAttribute('uv');
      if (ground) {
        // BatchedMesh 的佔位幾何只收 position、normal、color。
        g.deleteAttribute('swBox');
        g.deleteAttribute('swHalf');
      }
      color.set(this.colorOf(p.mat, def, style, glowHex));
      const n = g.getAttribute('position').count;
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      list.push(g);
    }
    const merged = mergeGeometries(list, false) ?? new THREE.BufferGeometry();
    for (const g of list) g.dispose();
    return merged;
  }

  /** 低細節：省略細節部件與手臂，全部合併成一個頂點色網格（共用材質）。 */
  private createLow(def: Readonly<WeaponModelDef>, options: WeaponModelOptions): WeaponModel {
    const style = modelStyle(options.manufacturer ?? def.manufacturer);
    const layout = layoutWeaponModel(def, style, 0);
    const merged = this.lowGeometry(def, layout, style, options.glowColor ?? def.colors.glow);
    const root = new THREE.Group();
    root.name = `vm:low:${def.frame}`;
    const mesh = new THREE.Mesh(merged, this.lowMaterial);
    mesh.name = 'vm:low';
    root.add(mesh);
    this.created++;
    return {
      root,
      detail: 'low',
      magazine: null,
      pump: null,
      spin: null,
      layout,
      muzzle: new THREE.Vector3(...layout.muzzle),
      sight: new THREE.Vector3(...layout.sight),
      glowMaterial: null,
      heatMaterial: null,
      meshes: 1,
      triangles: triangleCount(merged),
      key: weaponModelKey(def, { ...options, detail: 'low' }),
      setGlowColor() {},
      setGlowLevel() {},
      setHeat() {},
      dispose() {
        root.removeFromParent();
        merged.dispose();
      },
    };
  }

  dispose(): void {
    for (const m of this.finishes.keys()) this.surfaces?.undecorate(m);
    this.finishes.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this._lowMaterial?.dispose();
    this._lowMaterial = null;
  }
}

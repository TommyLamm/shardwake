// 程序槍模（M1-11；M2-01 重做成 9 種原型輪廓、5 家廠商部件組、稀有度細節與低細節版）：全部是基本幾何，不使用外部素材。
//
// 座標（槍模本地，m）：x 右、y 上、-z 前。原點在握把附近（右手位置）；槍管沿 -Z 由機匣前端延伸到 model.muzzle。
//   muzzleZ = muzzle[2]；機匣前端 = muzzleZ + barrelLength；機匣後端 = 前端 + bodyLength；槍管軸線高度 = muzzle[1]。
// 三層變化（M2-01）：
// - 原型（frame）決定輪廓：只看純色剪影就要分得出 9 種（見 docs/plans/M2-01-item-generator.md 的輪廓特徵表）。
// - 廠商（MODEL_STYLES[model.manufacturer]）在輪廓之上換比例細節、表面部件組（kit）、材質與發光條位置，不蓋掉輪廓。
// - 稀有度（model.rarity → MODEL_RARITY_DETAIL）換細節量；發光色在 colors.glow（換色只改 uniform）。
// - layoutWeaponModel() 是純函式（只產生部件清單與錨點，可無頭測試）；WeaponModelFactory 再把部件依「群組 × 材質」合併成網格：
//   靜態部件每種材質一個網格；彈匣（magazine）、泵動護木（pump）、旋轉槍管（spin）各自獨立，可以被動畫移動。
//   full（viewmodel）≤ 9 個網格、≤ 8,000 個三角形；low（M2-03 地面物品）是 1 個網格（頂點色、共用材質）、≤ 1,500 個三角形。
// - 材質共用：同顏色、同參數的材質只建立一次（WeaponModelFactory.materials）；發光條與散熱鰭片的材質每把槍一份
//   （稀有度色、開火暗下、熱量發光都只改顏色 uniform，不重新編譯著色器）。
// - 發光定標（M2-00）：發光條的亮度 = 顏色 × 強度，強度至少讓亮度 ≥ WEAPON_MODEL_CONFIG.minGlowLuminance（Bloom 閾值 × 2 再留餘量）。
// - 新材質要預熱：viewmodel 場景整個加入 registerWarmup（見 weapons/Viewmodel.ts）；低細節的共用材質用 factory.lowMaterial 加入。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEG2RAD } from '@/core/math';
import type { WeaponModelDef } from '@/weapons/WeaponDef';
import { addEdgeAttributes } from '@/world/SurfaceShader';
import type { ObjectFinishId } from '@/world/MaterialDefs';

export type ModelMaterialKey = 'body' | 'accent' | 'dark' | 'glow' | 'lens' | 'dot' | 'suit' | 'heat';
export type ModelPartGroup = 'static' | 'magazine' | 'pump' | 'spin';
export type ModelDetail = 'full' | 'low';

/** 單一部件：box（size = 寬、高、長）或 cyl（size = 半徑、半徑、長；軸沿 Z）。rot 為度（YXZ 順序）。 */
export interface ModelPart {
  name: string;
  shape: 'box' | 'cyl';
  size: [number, number, number];
  pos: [number, number, number];
  rot?: [number, number, number];
  mat: ModelMaterialKey;
  group: ModelPartGroup;
  /** 細節部件：低細節版省略。 */
  detail?: boolean;
  /** 圓柱的分段數（預設依細節：full 14、low 8）。 */
  segments?: number;
}

/** 廠商部件組（表面部件，加在原型輪廓之上）。 */
export type ModelKit = 'none' | 'cyros' | 'anvilcore' | 'pulse' | 'scrapworks' | 'umbra';
/** 發光條位置：side 機匣兩側長條、rear 後段短條、rings 槍管環、stripe 斜線、edge 下緣細線。 */
export type GlowPlacement = 'side' | 'rear' | 'rings' | 'stripe' | 'edge';

/** 部件風格（每家廠商一套）。 */
export interface ModelStyle {
  /** 機匣寬度 = 機匣高 × widthRatio。 */
  widthRatio: number;
  /** 握把前傾角（度）。 */
  gripAngle: number;
  /** 發光條強度（實際強度至少讓亮度達到 WEAPON_MODEL_CONFIG.minGlowLuminance）。 */
  glowIntensity: number;
  /** 槍托長（m）與高度倍率。 */
  stockLength: number;
  stockScale: number;
  /** 護木長佔槍管的比例。 */
  handguardRatio: number;
  /** 槍管粗細、槍口制退器大小倍率。 */
  barrelScale: number;
  brakeScale: number;
  /** 是否畫手套與前臂。 */
  arms: boolean;
  /** 材質：粗糙度與金屬度。 */
  bodyRoughness: number;
  bodyMetalness: number;
  accentRoughness: number;
  accentMetalness: number;
  /** 手套與前臂的底色。 */
  suitColor: string;
  /** 紅點的顏色與強度。 */
  dotColor: string;
  dotIntensity: number;
  kit: ModelKit;
  glow: GlowPlacement;
  /** 塗裝磨損（0–1，M4-01：邊緣露出金屬的程度，乘在 OBJECT_FINISHES.gunBody 的 wear 上）。 */
  paintWear: number;
  /** 細刮痕（0–1，M4-01）。 */
  scratches: number;
}

/** 物件表面的套用介面（M4-01；MaterialLibrary 實作）。 */
export interface ModelSurfaceProvider {
  decorate(material: THREE.MeshStandardMaterial, finishId: ObjectFinishId, overrides?: { wear?: number; scratches?: number }): void;
  undecorate(material: THREE.Material): void;
}

const DEFAULT_STYLE: ModelStyle = {
  widthRatio: 0.6,
  gripAngle: 14,
  glowIntensity: 3,
  stockLength: 0.17,
  stockScale: 1,
  handguardRatio: 0.62,
  barrelScale: 1,
  brakeScale: 1,
  arms: true,
  bodyRoughness: 0.5,
  bodyMetalness: 0.55,
  accentRoughness: 0.32,
  accentMetalness: 0.85,
  suitColor: '#161a22',
  dotColor: '#ff3a4a',
  dotIntensity: 6,
  kit: 'none',
  glow: 'side',
  paintWear: 0.5,
  scratches: 0.35,
};

export const MODEL_STYLES: Record<string, ModelStyle> = {
  default: { ...DEFAULT_STYLE },
  // 賽洛斯精工：修長、亮白烤漆、細長側發光線、頂部精密脊條。
  cyros: { ...DEFAULT_STYLE, widthRatio: 0.52, stockLength: 0.18, bodyRoughness: 0.32, bodyMetalness: 0.35, accentRoughness: 0.28, accentMetalness: 0.8, kit: 'cyros', glow: 'side', paintWear: 0.25, scratches: 0.2 },
  // 鐵砧重工：厚重、側裝甲板與鉚釘、大型制退器、後段短發光條。
  anvilcore: {
    ...DEFAULT_STYLE,
    widthRatio: 0.78,
    gripAngle: 10,
    stockScale: 1.15,
    barrelScale: 1.18,
    brakeScale: 1.45,
    bodyRoughness: 0.62,
    bodyMetalness: 0.7,
    accentRoughness: 0.45,
    accentMetalness: 0.6,
    kit: 'anvilcore',
    glow: 'rear',
    paintWear: 0.7,
    scratches: 0.5,
  },
  // 脈衝實驗室：圓潤、電容管、槍管上的發光環。
  pulse: { ...DEFAULT_STYLE, widthRatio: 0.62, handguardRatio: 0.55, bodyRoughness: 0.38, bodyMetalness: 0.6, accentRoughness: 0.3, accentMetalness: 0.75, kit: 'pulse', glow: 'rings', paintWear: 0.35, scratches: 0.25 },
  // 拾荒聯合：拼裝、焊上去的鋼板與綁帶、斜貼的發光條。
  scrapworks: {
    ...DEFAULT_STYLE,
    widthRatio: 0.66,
    gripAngle: 18,
    stockLength: 0.15,
    brakeScale: 1.15,
    bodyRoughness: 0.78,
    bodyMetalness: 0.4,
    accentRoughness: 0.6,
    accentMetalness: 0.5,
    kit: 'scrapworks',
    glow: 'stripe',
    paintWear: 1,
    scratches: 0.8,
  },
  // 幽影工坊：低矮、斜切的背鰭與下顎板、下緣細發光線。
  umbra: {
    ...DEFAULT_STYLE,
    widthRatio: 0.5,
    gripAngle: 20,
    stockLength: 0.16,
    stockScale: 0.85,
    bodyRoughness: 0.58,
    bodyMetalness: 0.3,
    accentRoughness: 0.45,
    accentMetalness: 0.55,
    kit: 'umbra',
    glow: 'edge',
    paintWear: 0.4,
    scratches: 0.3,
  },
};

export function modelStyle(manufacturer?: string): ModelStyle {
  return (manufacturer ? MODEL_STYLES[manufacturer] : undefined) ?? MODEL_STYLES.default!;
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
  fullSegments: 14,
  lowSegments: 8,
};

/** 槍模預算（M2-01；測試檢查）。 */
export const MODEL_BUDGET = { fullMeshes: 9, fullTriangles: 8000, lowMeshes: 1, lowTriangles: 1500 } as const;

/** 槍模的部件清單與錨點（槍模本地座標）。 */
export interface ModelLayout {
  parts: ModelPart[];
  muzzle: [number, number, number];
  /** 開鏡時對到畫面中心的瞄具點（機瞄的準星連線、紅點的鏡片中心、狙擊鏡的目鏡中心）。 */
  sight: [number, number, number];
  /** 彈匣群組的換彈錨點（彈匣中心；動畫以此為參考）。 */
  magazine: [number, number, number] | null;
  /** 旋轉槍管的軸（x, y；spin 群組繞這條平行 Z 的軸旋轉）。 */
  spinAxis: [number, number] | null;
  /** 機匣前後端（z）與軸線高度：換彈、拋殼位置參考。 */
  receiverFront: number;
  receiverRear: number;
  axisY: number;
}

type V3 = [number, number, number];

/** 從 a 指向 b 的方向換成 YXZ 歐拉角（度），讓 +Z 軸對齊該方向。 */
export function lookRotation(dx: number, dy: number, dz: number): [number, number, number] {
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.atan2(-dy, Math.hypot(dx, dz));
  return [pitch / DEG2RAD, yaw / DEG2RAD, 0];
}

/** 部件清單建構器。 */
class PartList {
  readonly parts: ModelPart[] = [];
  /** 之後加入的部件都標成細節部件（低細節省略）。 */
  detail = false;
  /** 彈匣群組改成 static（過熱式武器的固定散熱匣）。 */
  staticMagazine = false;

  private push(p: ModelPart): ModelPart {
    if (this.detail) p.detail = true;
    if (this.staticMagazine && p.group === 'magazine') p.group = 'static';
    this.parts.push(p);
    return p;
  }

  box(name: string, size: V3, pos: V3, mat: ModelMaterialKey, group: ModelPartGroup = 'static', rot?: V3): ModelPart {
    return this.push(rot ? { name, shape: 'box', size, pos, rot, mat, group } : { name, shape: 'box', size, pos, mat, group });
  }

  /** 圓柱（軸沿 Z）。 */
  cyl(name: string, radius: number, length: number, pos: V3, mat: ModelMaterialKey, group: ModelPartGroup = 'static', rot?: V3, segments?: number): ModelPart {
    const p: ModelPart = { name, shape: 'cyl', size: [radius, radius, length], pos, mat, group };
    if (rot) p.rot = rot;
    if (segments !== undefined) p.segments = segments;
    return this.push(p);
  }

  /** 圓柱（軸沿 X）。 */
  cylX(name: string, radius: number, length: number, pos: V3, mat: ModelMaterialKey, group: ModelPartGroup = 'static', segments?: number): ModelPart {
    return this.cyl(name, radius, length, pos, mat, group, [0, 90, 0], segments);
  }

  /** 圓柱（軸沿 Y）。 */
  cylY(name: string, radius: number, length: number, pos: V3, mat: ModelMaterialKey, group: ModelPartGroup = 'static', segments?: number): ModelPart {
    return this.cyl(name, radius, length, pos, mat, group, [-90, 0, 0], segments);
  }

  /** 兩點之間的長方條（a → b）。 */
  strut(name: string, a: V3, b: V3, thickness: number, mat: ModelMaterialKey, group: ModelPartGroup = 'static', width = thickness): ModelPart {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    return this.push({
      name,
      shape: 'box',
      size: [width, thickness, Math.hypot(dx, dy, dz)],
      pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      rot: lookRotation(dx, dy, dz),
      mat,
      group,
    });
  }
}

/** 依 WeaponModelDef 排出部件（純函式）。 */
export function layoutWeaponModel(
  m: Readonly<WeaponModelDef>,
  style: Readonly<ModelStyle> = modelStyle(m.manufacturer),
  detailLevel: number = rarityDetail(m.rarity),
): ModelLayout {
  const P = new PartList();
  const [mx, my, mz] = m.muzzle;
  const frame = m.frame;
  const h = Math.max(0.02, m.bodyHeight);
  const len = Math.max(0.05, m.bodyLength);
  const w = h * style.widthRatio;
  const r = Math.max(0.002, m.barrelRadius) * style.barrelScale;
  const barrelLen = Math.max(0, m.barrelLength);
  const front = mz + barrelLen;
  const rear = front + len;
  const midZ = (front + rear) / 2;
  const top = my + h * 0.35;
  const bottom = top - h;
  const cy = (top + bottom) / 2;
  const vents = m.vents === true;
  P.staticMagazine = vents;

  // ── 機匣 ──
  if (frame === 'launcher') {
    // 發射器：大口徑發射管貫穿整把槍（往後延伸到肩托），機匣是管下方的方盒。
    const tubeR = Math.max(r, h * 0.36);
    P.cyl('launchTube', tubeR, rear + 0.06 - mz, [mx, my, (mz + rear + 0.06) / 2], 'body');
    P.cyl('tubeFlare', tubeR * 1.22, 0.05, [mx, my, mz + 0.025], 'dark');
    P.cyl('tubeBand', tubeR * 1.08, 0.025, [mx, my, front - 0.02], 'accent');
    P.box('receiver', [w, h * 0.55, len * 0.7], [mx, my - tubeR - h * 0.2, midZ + len * 0.1], 'body');
  } else if (frame === 'pistol') {
    // 手炮（轉輪式）：上方頂梁 + 後段框架；中間的轉輪彈巢（magazine 群組）比框架寬、往下凸出，是剪影特徵。
    P.box('receiver', [w * 0.75, h * 0.32, len], [mx, top - h * 0.16, midZ], 'body');
    P.box('rearFrame', [w, h, len * 0.3], [mx, cy, rear - len * 0.15], 'body');
    P.box('frontFrame', [w * 0.8, h * 0.62, len * 0.18], [mx, top - h * 0.31, front + len * 0.09], 'body');
  } else {
    P.box('receiver', [w, h, len], [mx, cy, midZ], 'body');
  }
  if (frame !== 'launcher' && frame !== 'pistol') P.box('rail', [w * 0.55, h * 0.12, len * 0.72], [mx, top + h * 0.06, midZ], 'accent');
  P.box('sidePlate', [w * 1.04, h * 0.3, len * 0.36], [mx, cy - h * 0.18, rear - len * 0.25], 'accent');

  // ── 槍管與前段（依原型）──
  let leftHand: V3 = [mx - 0.004, my - h * 0.42, front - Math.min(0.12, barrelLen * 0.45)];
  let leftGroup: ModelPartGroup = 'static';
  let spinAxis: [number, number] | null = null;
  let ironBase = top + h * 0.12;
  let ironFrontZ = barrelLen > 0 ? mz + 0.03 : front + 0.01;
  let ironFrontBase = barrelLen > 0 ? my + r : top;
  const guardLen = barrelLen * style.handguardRatio;
  const guardZ = front - guardLen / 2;
  const brake = (): void => {
    P.cyl('brake', r * 1.45 * style.brakeScale, Math.min(0.04, barrelLen * 0.25) * Math.min(1.4, style.brakeScale), [mx, my, mz + 0.015], 'dark');
  };

  switch (frame) {
    case 'rifle': {
      // 突擊步槍：中等長度、完整護木與護木下導軌。
      P.cyl('barrel', r, barrelLen, [mx, my, mz + barrelLen / 2], 'accent');
      P.box('handguard', [w * 0.92, h * 0.62, guardLen], [mx, my - h * 0.08, guardZ], 'body');
      P.box('underRail', [w * 0.42, h * 0.14, guardLen * 0.9], [mx, my - h * 0.08 - h * 0.38, guardZ], 'dark');
      P.box('guardGlow', [w * 0.94, 0.004, guardLen * 0.7], [mx, my + h * 0.08, guardZ], 'glow');
      brake();
      leftHand = [mx - 0.004, my - h * 0.5, guardZ];
      break;
    }
    case 'burst': {
      // 連發步槍：與步槍同長，但細槍管外露（短護木）、上方導氣管、A 字形準星座。
      P.cyl('barrel', r, barrelLen, [mx, my, mz + barrelLen / 2], 'accent');
      const shortGuard = barrelLen * 0.32;
      P.box('handguard', [w * 0.95, h * 0.7, shortGuard], [mx, my - h * 0.1, front - shortGuard / 2], 'body');
      P.cyl('gasTube', r * 0.45, barrelLen * 0.85, [mx, my + r * 2.1, front - barrelLen * 0.43], 'dark', 'static', undefined, 8);
      P.box('guardGlow', [w * 0.96, 0.004, shortGuard * 0.7], [mx, my + h * 0.1, front - shortGuard / 2], 'glow');
      brake();
      leftHand = [mx - 0.004, my - h * 0.5, front - shortGuard * 0.5];
      break;
    }
    case 'smg': {
      // 衝鋒槍：極短；槍管外套一截散熱護套。
      P.cyl('barrel', r, barrelLen, [mx, my, mz + barrelLen / 2], 'accent');
      P.cyl('shroud', r * 2.1, barrelLen * 0.75, [mx, my, front - barrelLen * 0.375], 'body');
      brake();
      break;
    }
    case 'pistol': {
      // 手炮：短粗槍管 + 上方通風肋 + 下方實心槍管座。
      P.cyl('barrel', r, barrelLen, [mx, my, mz + barrelLen / 2], 'accent');
      P.box('topRib', [r * 1.4, r * 0.9, barrelLen], [mx, my + r * 1.2, mz + barrelLen / 2], 'body');
      P.box('underLug', [r * 1.8, r * 2.2, barrelLen * 0.8], [mx, my - r * 1.6, mz + barrelLen * 0.55], 'body');
      P.cyl('brake', r * 1.3 * style.brakeScale, 0.02, [mx, my, mz + 0.01], 'dark');
      ironFrontBase = my + r * 1.65;
      ironFrontZ = mz + 0.015;
      leftHand = [mx - 0.012, bottom - 0.06, 0.005];
      break;
    }
    case 'shotgun': {
      // 霰彈槍：粗短槍管 + 下方管狀彈倉 + 泵動護木（獨立群組，開火後前後拉動）。
      P.cyl('barrel', r, barrelLen, [mx, my, mz + barrelLen / 2], 'accent');
      P.cyl('tube', r * 0.8, barrelLen * 0.92, [mx, my - r * 2.1, mz + barrelLen * 0.54], 'body');
      P.cyl('tubeCap', r * 0.9, 0.015, [mx, my - r * 2.1, mz + barrelLen * 0.08], 'dark');
      const pumpZ = guardZ + guardLen * 0.1;
      P.box('pump', [w * 1.05, h * 0.62, guardLen * 0.7], [mx, my - r * 2.1, pumpZ], 'accent', 'pump');
      for (let i = 0; i < 3; i++) {
        P.box(`pumpRib${i}`, [w * 1.12, h * 0.08, 0.008], [mx, my - r * 2.1 - h * 0.1, pumpZ - guardLen * 0.25 + i * guardLen * 0.25], 'accent', 'pump');
      }
      P.box('pumpGlow', [w * 1.07, 0.004, guardLen * 0.5], [mx, my - r * 2.1 + h * 0.14, pumpZ], 'glow', 'pump');
      P.cyl('bead', 0.003, 0.004, [mx, my + r + 0.002, mz + 0.02], 'glow');
      leftHand = [mx, my - r * 2.1 - h * 0.33, pumpZ];
      leftGroup = 'pump';
      break;
    }
    case 'sniper': {
      // 磁軌狙擊槍：全武器最長、上下雙軌、軌間的導體芯、前端發光環、折疊腳架。
      const railH = Math.max(0.008, h * 0.13);
      const gap = r * 2.6;
      P.box('railTop', [w * 0.62, railH, barrelLen], [mx, my + gap, mz + barrelLen / 2], 'accent');
      P.box('railBottom', [w * 0.62, railH, barrelLen], [mx, my - gap, mz + barrelLen / 2], 'accent');
      P.cyl('barrel', r * 0.6, barrelLen, [mx, my, mz + barrelLen / 2], 'dark', 'static', undefined, 8);
      for (let i = 0; i < 3; i++) P.box(`railBrace${i}`, [w * 0.66, gap * 2 + railH, 0.012], [mx, my, mz + 0.03 + i * barrelLen * 0.42], 'dark');
      P.box('railGlowTop', [w * 0.64, 0.003, barrelLen * 0.8], [mx, my + gap - railH / 2 - 0.0015, mz + barrelLen * 0.45], 'glow');
      P.box('railGlowBottom', [w * 0.64, 0.003, barrelLen * 0.8], [mx, my - gap + railH / 2 + 0.0015, mz + barrelLen * 0.45], 'glow');
      P.box('handguard', [w * 0.95, h * 0.55, barrelLen * 0.22], [mx, my - h * 0.05, front - barrelLen * 0.11], 'body');
      // 腳架：兩支腳從軌道前段斜向前下方收起。
      const hinge: V3 = [mx, my - gap - railH, mz + barrelLen * 0.3];
      for (const s of [-1, 1]) P.strut(`bipod${s}`, [hinge[0] + s * 0.012, hinge[1], hinge[2]], [hinge[0] + s * 0.03, hinge[1] - 0.075, hinge[2] - 0.11], 0.008, 'dark');
      P.box('bipodHinge', [0.04, 0.012, 0.02], hinge, 'dark');
      ironFrontBase = my + gap + railH / 2;
      leftHand = [mx - 0.004, my - h * 0.45, front - barrelLen * 0.12];
      break;
    }
    case 'launcher': {
      // 發射器：前握把、側掛能量罐（在 cell 彈匣）、肩托（發射管後端下方）。
      for (let i = 0; i < 3; i++) P.cyl(`coil${i}`, Math.max(r, h * 0.36) * 1.12, 0.012, [mx, my, mz + barrelLen * (0.2 + i * 0.3)], 'glow');
      P.box('foregrip', [w * 0.5, 0.08, 0.035], [mx, my - h * 0.75, front - 0.03], 'dark', 'static', [-8, 0, 0]);
      P.box('shoulderRest', [w * 0.9, h * 0.75, 0.05], [mx, my - h * 0.55, rear + 0.035], 'dark', 'static', [12, 0, 0]);
      P.box('shoulderPad', [w * 0.95, h * 0.95, 0.018], [mx, my - h * 0.45, rear + 0.065], 'accent');
      leftHand = [mx, my - h * 0.82, front - 0.03];
      ironBase = my + Math.max(r, h * 0.36) + 0.006;
      break;
    }
    case 'beam': {
      // 光束槍：透鏡發射頭 + 線圈 + 兩側能量導管；散熱鰭片在下方的 vents 區塊。
      const headR = Math.max(0.04, h * 0.42);
      P.cyl('barrel', r, barrelLen, [mx, my, mz + barrelLen / 2], 'accent');
      P.cyl('emitterHead', headR, 0.035, [mx, my, mz + 0.03], 'body');
      P.cyl('emitterRim', headR * 1.08, 0.01, [mx, my, mz + 0.012], 'dark');
      P.cyl('emitterLens', headR * 0.72, 0.004, [mx, my, mz + 0.008], 'lens');
      for (let i = 0; i < 2; i++) P.cyl(`emitterCoil${i}`, r * 2.2, 0.01, [mx, my, mz + 0.06 + i * 0.03], 'glow');
      for (const s of [-1, 1]) {
        P.cyl(`conduit${s}`, 0.0065, len * 0.95 + barrelLen * 0.6, [mx + s * (w / 2 + 0.006), bottom + h * 0.2, (rear + mz + 0.05) / 2 + 0.02], 'accent', 'static', undefined, 8);
      }
      P.box('powerCell', [w * 0.8, 0.032, 0.07], [mx, bottom - 0.016, rear - len * 0.2], 'dark');
      leftHand = [mx - 0.004, bottom - 0.03, front + 0.03];
      P.box('frontGrip', [w * 0.6, 0.05, 0.03], [mx, bottom - 0.02, front + 0.03], 'dark');
      break;
    }
    case 'lmg': {
      // 機槍：6 管旋轉槍管（spin 群組）、後段護套、彈鼓、提把、腳架、垂直前握把。
      const clusterR = Math.max(0.016, r * 2.8);
      spinAxis = [mx, my];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        P.cyl(`spinBarrel${i}`, r, barrelLen * 0.98, [mx + Math.cos(a) * clusterR, my + Math.sin(a) * clusterR, mz + barrelLen * 0.49], 'accent', 'spin', undefined, 8);
      }
      P.cyl('spinClampF', clusterR + r * 1.6, 0.016, [mx, my, mz + 0.03], 'accent', 'spin');
      P.cyl('spinClampM', clusterR + r * 1.3, 0.012, [mx, my, mz + barrelLen * 0.45], 'accent', 'spin');
      P.cyl('shroud', clusterR + r * 2.2, barrelLen * 0.32, [mx, my, front - barrelLen * 0.16], 'body');
      P.cyl('shroudGlow', clusterR + r * 2.3, 0.006, [mx, my, front - barrelLen * 0.3], 'glow');
      P.box('feedCover', [w * 0.9, h * 0.16, len * 0.5], [mx, top + h * 0.08, front + len * 0.3], 'accent');
      // 提把（前段上方）。
      const handleY = top + 0.05;
      P.box('handleBar', [0.016, 0.012, 0.11], [mx, handleY, front + len * 0.2], 'dark');
      P.box('handlePostF', [0.012, handleY - top, 0.012], [mx, (handleY + top) / 2, front + len * 0.2 - 0.05], 'dark');
      P.box('handlePostR', [0.012, handleY - top, 0.012], [mx, (handleY + top) / 2, front + len * 0.2 + 0.05], 'dark');
      // 腳架（收起，斜向前下方）。
      const hinge: V3 = [mx, my - clusterR - r * 2.5, front - barrelLen * 0.2];
      for (const s of [-1, 1]) P.strut(`bipod${s}`, [hinge[0] + s * 0.014, hinge[1], hinge[2]], [hinge[0] + s * 0.034, hinge[1] - 0.08, hinge[2] - 0.12], 0.009, 'dark');
      P.box('foregrip', [w * 0.42, 0.085, 0.034], [mx, bottom - 0.04, front + 0.05], 'dark', 'static', [-6, 0, 0]);
      leftHand = [mx, bottom - 0.06, front + 0.05];
      ironBase = top + h * 0.16 + 0.004;
      ironFrontZ = front - barrelLen * 0.02;
      ironFrontBase = my + clusterR + r * 2.2;
      break;
    }
    default: {
      // 未知原型：沿用步槍的前段。
      if (barrelLen > 0) P.cyl('barrel', r, barrelLen, [mx, my, mz + barrelLen / 2], 'accent');
      if (barrelLen > 0) P.box('handguard', [w * 0.92, h * 0.62, guardLen], [mx, my - h * 0.08, guardZ], 'body');
      if (barrelLen > 0) brake();
    }
  }

  // ── 握把與扳機護弓 ──
  const gripZ = Math.min(rear - 0.03, Math.max(front + 0.04, 0.01));
  const gripH = frame === 'pistol' ? 0.12 : 0.1;
  // 握把下端往後斜（負角度：+Y 轉向 −Z，下端轉向 +Z）。手炮的握把更斜。
  const gripAngle = frame === 'pistol' ? style.gripAngle + 10 : style.gripAngle;
  P.box('grip', [w * (frame === 'pistol' ? 0.9 : 0.78), gripH, 0.04], [mx, bottom - gripH * 0.42, gripZ + 0.012 + Math.sin(gripAngle * DEG2RAD) * gripH * 0.42], 'dark', 'static', [-gripAngle, 0, 0]);
  P.box('triggerGuard', [w * 0.3, 0.008, 0.05], [mx, bottom - 0.028, gripZ - 0.035], 'accent');

  // ── 彈匣（可拆；過熱式武器為固定的散熱匣）──
  let magazine: V3 | null = null;
  const look = m.magazine;
  if (frame === 'pistol' && look !== 'none') {
    // 手炮：轉輪式彈巢卡匣（換彈時整個卸下）。
    const cylR = h * 0.5;
    const p: V3 = [mx, cy - h * 0.06, front + len * 0.4];
    P.cyl('mag', cylR, len * 0.4, p, 'accent', 'magazine', undefined, 10);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      P.cyl(`magFlute${i}`, cylR * 0.16, len * 0.42, [p[0] + Math.cos(a) * cylR * 0.98, p[1] + Math.sin(a) * cylR * 0.98, p[2]], 'dark', 'magazine', undefined, 6);
    }
    P.cyl('magGlow', cylR * 1.02, 0.004, [p[0], p[1], p[2] + len * 0.12], 'glow', 'magazine');
    // 大型擊錘（機匣後上方）。
    P.box('hammer', [w * 0.35, 0.045, 0.02], [mx, top + 0.012, rear - 0.005], 'dark', 'static', [-35, 0, 0]);
    magazine = p;
  } else if (look === 'box' || look === 'curved') {
    const magH = frame === 'smg' ? Math.max(0.1, h * 1.3) : Math.max(0.06, h * 1.25);
    // 衝鋒槍：彈匣在扳機護弓前方（兼作前握把）。
    const z = frame === 'smg' ? front + len * 0.12 : front + len * 0.3;
    const p: V3 = [mx, bottom - magH * 0.45, z];
    if (look === 'curved') {
      // 彎彈匣：三段，下端越來越往前（−Z）彎；每段沿上一段的末端接續。
      const segH = (magH * 1.15) / 3;
      const angles = [8, 22, 36];
      let y = bottom + 0.004;
      let zz = z;
      angles.forEach((a, i) => {
        const dy = -Math.cos(a * DEG2RAD);
        const dz = -Math.sin(a * DEG2RAD);
        P.box(`mag${i}`, [w * 0.6, segH * 1.12, 0.05], [mx, y + (dy * segH) / 2, zz + (dz * segH) / 2], 'accent', 'magazine', [a, 0, 0]);
        if (i === 1) P.box('magGlow', [w * 0.62, 0.004, 0.052], [mx, y + (dy * segH) / 2, zz + (dz * segH) / 2], 'glow', 'magazine', [a, 0, 0]);
        y += dy * segH;
        zz += dz * segH;
      });
      magazine = [mx, (bottom + y) / 2, (z + zz) / 2];
    } else {
      // 直彈匣：下端略往前。
      const tilt = frame === 'smg' ? 3 : 10;
      const q: V3 = [p[0], p[1], p[2] - Math.sin(tilt * DEG2RAD) * magH * 0.45];
      P.box('mag', [w * 0.62, magH, 0.05], q, 'accent', 'magazine', [tilt, 0, 0]);
      P.box('magGlow', [w * 0.64, 0.004, 0.052], [q[0], q[1] - magH * 0.3, q[2] - Math.sin(tilt * DEG2RAD) * magH * 0.3 - 0.005], 'glow', 'magazine', [tilt, 0, 0]);
      magazine = q;
    }
    if (frame === 'smg') leftHand = [mx - 0.006, bottom - magH * 0.55, z];
  } else if (look === 'drum') {
    // 彈鼓：機匣下方的大圓盤（軸沿 X）。
    const dr = Math.max(0.05, h * 0.55);
    const p: V3 = [mx, bottom - dr * 0.75, front + len * 0.42];
    P.cylX('mag', dr, w * 1.1, p, 'accent', 'magazine', 16);
    P.cylX('magHub', dr * 0.45, w * 1.18, p, 'dark', 'magazine', 10);
    // 彈鼓側面的發光窗（十字形細條，不蓋住整個側面）。
    P.box('magGlow', [0.004, dr * 1.3, 0.008], [p[0] + w * 0.56, p[1], p[2]], 'glow', 'magazine');
    P.box('magGlowH', [0.004, 0.008, dr * 1.3], [p[0] + w * 0.56, p[1], p[2]], 'glow', 'magazine');
    P.box('magNeck', [w * 0.5, dr * 0.5, 0.05], [mx, bottom - dr * 0.1, p[2]], 'accent', 'magazine');
    magazine = p;
  } else if (look === 'cell') {
    // 能量匣：機匣下方（狙擊）或發射管上方左側（發射器）發光的能量罐。
    const launcher = frame === 'launcher';
    if (launcher) {
      const tubeR = Math.max(r, h * 0.36);
      const p: V3 = [mx - tubeR * 0.75, my + tubeR + 0.014, rear - len * 0.4];
      P.cyl('mag', 0.026, 0.15, p, 'dark', 'magazine');
      P.cyl('magGlow', 0.0275, 0.1, p, 'glow', 'magazine');
      P.cyl('magCap', 0.03, 0.012, [p[0], p[1], p[2] - 0.08], 'accent', 'magazine');
      magazine = p;
    } else {
      const p: V3 = [mx, bottom - 0.028, front + len * 0.32];
      P.box('mag', [w * 0.7, 0.05, 0.085], p, 'dark', 'magazine');
      P.box('magGlow', [w * 0.72, 0.014, 0.07], p, 'glow', 'magazine');
      magazine = p;
    }
  }
  if (vents) magazine = null;

  // ── 散熱鰭片（過熱式）──
  if (vents) {
    if (frame === 'beam') {
      // 光束槍：機匣兩側高出頂線的大鰭片（剪影特徵）。
      for (const s of [-1, 1])
        for (let i = 0; i < 5; i++) {
          P.box(`fin${s}_${i}`, [0.005, h * 0.85, 0.016], [mx + s * (w / 2 + 0.004), top - h * 0.12, front + len * (0.18 + i * 0.13)], 'heat');
        }
    } else {
      // 其他原型（PULSE）：機匣後段兩側的小鰭片，不改變輪廓。
      for (const s of [-1, 1])
        for (let i = 0; i < 4; i++) {
          P.box(`fin${s}_${i}`, [0.004, h * 0.45, 0.01], [mx + s * (w / 2 + 0.003), cy + h * 0.12, rear - len * (0.12 + i * 0.07)], 'heat');
        }
    }
  }

  // ── 瞄具 ──
  let sight: V3;
  if (m.optic === 'reflex') {
    const z = midZ - len * 0.05;
    const base = frame === 'launcher' ? ironBase : top + h * 0.12;
    const fh = 0.034;
    P.box('reflexBase', [w * 0.7, 0.01, 0.05], [mx, base + 0.005, z], 'dark');
    for (const side of [-1, 1]) P.box(`reflexPost${side}`, [0.004, fh, 0.012], [mx + side * 0.016, base + 0.01 + fh / 2, z - 0.016], 'accent');
    P.box('reflexTop', [0.036, 0.004, 0.012], [mx, base + 0.01 + fh, z - 0.016], 'accent');
    const dotY = base + 0.01 + fh * 0.5;
    P.box('reflexDot', [0.0018, 0.0018, 0.001], [mx, dotY, z - 0.016], 'dot');
    sight = [mx, dotY, z];
  } else if (m.optic === 'scope') {
    const z = midZ;
    const sr = 0.021;
    const sl = Math.min(0.24, len * 0.55);
    const axis = top + h * 0.12 + sr + 0.012;
    for (const dz of [-sl * 0.3, sl * 0.3]) P.box('scopeMount', [0.012, axis - top, 0.014], [mx, (axis + top) / 2, z + dz], 'dark');
    P.cyl('scopeTube', sr, sl, [mx, axis, z], 'body');
    P.cyl('scopeBell', sr * 1.25, 0.04, [mx, axis, z - sl / 2 + 0.01], 'body');
    P.cyl('scopeLensF', sr * 1.15, 0.002, [mx, axis, z - sl / 2 - 0.01], 'lens');
    P.cyl('scopeLensR', sr * 0.9, 0.002, [mx, axis, z + sl / 2 + 0.001], 'lens');
    P.cyl('scopeGlow', sr * 1.02, 0.006, [mx, axis, z + sl * 0.15], 'glow');
    sight = [mx, axis, z + sl / 2];
  } else {
    // 機瞄：後照門在機匣後端、準星在槍管前端；開鏡時兩者連線對到畫面中心。
    // 連發步槍：照門在提把上（提把是剪影特徵）。
    if (frame === 'burst') {
      const handleY = top + 0.048;
      P.box('handleBar', [0.014, 0.01, len * 0.62], [mx, handleY, midZ + len * 0.05], 'body');
      P.box('handlePostF', [0.012, handleY - top, 0.012], [mx, (handleY + top) / 2, midZ - len * 0.22], 'body');
      P.box('handlePostR', [0.012, handleY - top, 0.012], [mx, (handleY + top) / 2, midZ + len * 0.32], 'body');
      ironBase = handleY + 0.005;
    }
    const postH = 0.018;
    const sy = ironBase + postH;
    const rearZ = rear - 0.02;
    P.box('rearSightL', [0.004, postH, 0.01], [mx - 0.006, sy - postH / 2, rearZ], 'dark');
    P.box('rearSightR', [0.004, postH, 0.01], [mx + 0.006, sy - postH / 2, rearZ], 'dark');
    const fh = Math.max(0.004, sy - ironFrontBase);
    if (frame === 'burst') {
      // A 字形準星座。
      P.box('frontSightBlock', [0.012, fh * 0.55, 0.018], [mx, ironFrontBase + fh * 0.27, ironFrontZ], 'dark');
      P.strut('frontSightA', [mx, ironFrontBase + fh * 0.5, ironFrontZ + 0.008], [mx, sy - 0.002, ironFrontZ], 0.005, 'dark', 'static', 0.01);
    } else {
      P.box('frontPost', [0.003, fh, 0.006], [mx, sy - fh / 2, ironFrontZ], 'dark');
    }
    P.box('frontDot', [0.0035, 0.0035, 0.002], [mx, sy - 0.0018, ironFrontZ - 0.002], 'glow');
    sight = [mx, sy - 0.0018, rearZ];
  }

  // ── 槍托 ──
  if (m.stock) {
    const sl = style.stockLength * (frame === 'sniper' ? 1.3 : frame === 'lmg' ? 1.1 : 1);
    const sh = style.stockScale;
    if (frame === 'smg' || frame === 'beam' || frame === 'burst') {
      // 折疊／骨架托：上下兩根細桿 + 小托板（衝鋒槍、光束槍、連發步槍）。
      const end: V3 = [mx, cy - h * 0.05, rear + sl * 0.85];
      P.strut('stockTop', [mx, top - h * 0.15, rear], [end[0], end[1] + h * 0.35, end[2]], 0.008, 'dark');
      P.strut('stockLow', [mx, bottom + h * 0.15, rear], [end[0], end[1] - h * 0.35, end[2]], 0.008, 'dark');
      P.box('buttPad', [w * 0.75, h * 0.95, 0.014], end, 'accent');
    } else {
      const shotgun = frame === 'shotgun';
      const stockH = h * 0.8 * sh * (shotgun ? 1.2 : 1);
      P.box('stock', [w * 0.75, stockH, sl], [mx, cy - h * 0.05, rear + sl / 2], 'dark', 'static', [shotgun ? 7 : 4, 0, 0]);
      P.box('buttPad', [w * 0.8, h * 1.05 * sh * (shotgun ? 1.25 : 1), shotgun ? 0.03 : 0.02], [mx, cy - h * 0.08 - (shotgun ? h * 0.05 : 0), rear + sl], 'accent');
      if (frame === 'sniper') P.box('cheekRest', [w * 0.6, h * 0.22, sl * 0.45], [mx, cy + h * 0.38, rear + sl * 0.4], 'accent');
    }
  }

  // ── 廠商部件組與發光條 ──
  addKit(P, style, { mx, my, mz, h, w, r, len, front, rear, midZ, top, bottom, cy, barrelLen, frame });
  addGlow(P, style, { mx, my, mz, h, w, r, len, front, rear, midZ, top, bottom, cy, barrelLen, frame });

  // ── 稀有度細節（細節部件，低細節省略）──
  P.detail = true;
  addRarityDetail(P, detailLevel, { mx, my, mz, h, w, r, len, front, rear, midZ, top, bottom, cy, barrelLen, frame }, m.stock);
  P.detail = false;

  // ── 手套與前臂 ──
  if (style.arms) {
    P.detail = true;
    const hand: V3 = [mx + 0.002, bottom - 0.045, gripZ + 0.02];
    P.box('handR', [w * 1.25, 0.05, 0.06], hand, 'suit', 'static', [-gripAngle, 0, 0]);
    const elbowR: V3 = [hand[0] + 0.1, hand[1] - 0.26, hand[2] + 0.42];
    P.strut('armR', hand, elbowR, 0.055 * 0.9, 'suit', 'static', 0.055);
    P.box('handL', [w * 1.2, 0.045, 0.07], leftHand, 'suit', leftGroup);
    const elbowL: V3 = [leftHand[0] - 0.2, leftHand[1] - 0.28, leftHand[2] + 0.38];
    P.strut('armL', leftHand, elbowL, 0.05 * 0.9, 'suit', leftGroup, 0.05);
    // 右前臂外側的發光條（疾行外骨骼）。
    const stripe = P.strut('armStripeR', hand, elbowR, 0.057, 'glow', 'static', 0.012);
    stripe.size[2] *= 0.5;
    P.detail = false;
  }

  return {
    parts: P.parts,
    muzzle: [mx, my, mz],
    sight,
    magazine,
    spinAxis,
    receiverFront: front,
    receiverRear: rear,
    axisY: my,
  };
}

interface Anchors {
  mx: number;
  my: number;
  mz: number;
  h: number;
  w: number;
  r: number;
  len: number;
  front: number;
  rear: number;
  midZ: number;
  top: number;
  bottom: number;
  cy: number;
  barrelLen: number;
  frame: string;
}

/** 廠商的表面部件組（在輪廓之上，不改變輪廓）。 */
function addKit(P: PartList, style: Readonly<ModelStyle>, a: Anchors): void {
  const { mx, my, mz, h, w, r, len, front, rear, midZ, top, bottom, cy, barrelLen } = a;
  switch (style.kit) {
    case 'cyros':
      // 精密脊條（頂部後段）、槍口環、側面平滑整流罩。
      P.box('kitSpine', [w * 0.22, h * 0.07, len * 0.45], [mx, top + h * 0.03, rear - len * 0.25], 'accent');
      if (barrelLen > 0) P.cyl('kitMuzzleRing', r * 1.7, 0.01, [mx, my, mz + 0.045], 'accent');
      for (const s of [-1, 1]) P.box(`kitFairing${s}`, [0.004, h * 0.45, len * 0.6], [mx + s * (w / 2 + 0.002), cy - h * 0.1, midZ], 'body');
      break;
    case 'anvilcore':
      // 側裝甲板與鉚釘。
      for (const s of [-1, 1]) {
        P.box(`kitArmor${s}`, [0.008, h * 0.5, len * 0.55], [mx + s * (w / 2 + 0.004), cy - h * 0.12, midZ + len * 0.05], 'dark');
        for (let i = 0; i < 3; i++) P.cylX(`kitRivet${s}_${i}`, 0.004, 0.006, [mx + s * (w / 2 + 0.009), cy - h * 0.12, midZ - len * 0.18 + i * len * 0.2], 'accent', 'static', 6);
      }
      P.box('kitTopPlate', [w * 0.9, h * 0.1, len * 0.3], [mx, top + h * 0.05, front + len * 0.2], 'dark');
      break;
    case 'pulse':
      // 頂部電容管、機匣前端的圓形接頭。
      P.cyl('kitCapacitor', h * 0.12, len * 0.6, [mx + w * 0.3, top + h * 0.06, midZ + len * 0.05], 'accent', 'static', undefined, 10);
      P.cyl('kitCoupler', h * 0.42, 0.02, [mx, cy + h * 0.1, front - 0.01], 'accent');
      break;
    case 'scrapworks':
      // 焊上去的不對稱鋼板、綁帶、外掛小盒。
      P.box('kitWeldPlate', [0.008, h * 0.55, len * 0.35], [mx + w / 2 + 0.004, cy + h * 0.05, midZ - len * 0.08], 'accent', 'static', [0, 0, 8]);
      P.box('kitSideBox', [0.02, h * 0.35, len * 0.18], [mx - w / 2 - 0.01, cy - h * 0.15, midZ + len * 0.15], 'dark');
      if (barrelLen > 0) for (let i = 0; i < 2; i++) P.cyl(`kitBand${i}`, r * 2.3, 0.008, [mx, my, front - barrelLen * (0.2 + i * 0.25)], 'dark', 'static', undefined, 8);
      break;
    case 'umbra':
      // 斜切的背鰭與下顎板。
      P.box('kitDorsal', [w * 0.18, h * 0.35, len * 0.35], [mx, top + h * 0.1, rear - len * 0.3], 'accent', 'static', [22, 0, 0]);
      P.box('kitChin', [w * 0.95, h * 0.12, len * 0.4], [mx, bottom - h * 0.02, front + len * 0.25], 'accent', 'static', [-10, 0, 0]);
      for (const s of [-1, 1]) P.box(`kitBlade${s}`, [0.004, h * 0.3, len * 0.5], [mx + s * (w / 2 + 0.002), cy + h * 0.15, midZ], 'dark', 'static', [-8, 0, 0]);
      break;
    default:
      break;
  }
}

/** 發光條（位置依廠商）。 */
function addGlow(P: PartList, style: Readonly<ModelStyle>, a: Anchors): void {
  const { mx, my, mz, h, w, r, len, front, rear, midZ, bottom, cy, barrelLen } = a;
  const stripH = Math.max(0.005, h * 0.11);
  switch (style.glow) {
    case 'rear':
      for (const s of [-1, 1]) for (let i = 0; i < 2; i++) P.box(`glow${s}_${i}`, [0.0025, stripH * 1.4, len * 0.08], [mx + s * (w / 2 + 0.009), cy + h * 0.18, rear - len * (0.12 + i * 0.12)], 'glow');
      break;
    case 'rings':
      for (let i = 0; i < 3; i++) P.cyl(`glowRing${i}`, Math.max(r * 1.9, h * 0.3), 0.006, [mx, my, barrelLen > 0 ? mz + barrelLen * (0.3 + i * 0.2) : front - 0.02 - i * 0.03], 'glow');
      for (const s of [-1, 1]) P.box(`glowCore${s}`, [0.0025, h * 0.25, len * 0.12], [mx + s * (w / 2 + 0.001), cy, midZ], 'glow');
      break;
    case 'stripe':
      P.box('glowStripe', [0.0025, stripH, len * 0.5], [mx + w / 2 + 0.002, cy, midZ], 'glow', 'static', [0, 0, 0]).rot = [-14, 0, 0];
      P.box('glowStripeL', [0.0025, stripH, len * 0.25], [mx - w / 2 - 0.002, cy + h * 0.15, midZ + len * 0.1], 'glow');
      break;
    case 'edge':
      for (const s of [-1, 1]) P.box(`glowEdge${s}`, [0.0025, 0.003, len * 0.8], [mx + s * (w / 2 + 0.001), bottom + 0.004, midZ], 'glow');
      break;
    default:
      for (const s of [-1, 1]) P.box(`glow${s > 0 ? 'R' : 'L'}`, [0.0025, stripH, len * 0.58], [mx + s * (w / 2 + 0.001), cy + h * 0.12, midZ - len * 0.08], 'glow');
  }
}

/** 稀有度細節：等級越高部件越多（都併入既有網格，不增加網格數）。 */
function addRarityDetail(P: PartList, level: number, a: Anchors, stock: boolean): void {
  const { mx, my, mz, h, w, r, len, front, rear, midZ, top, bottom, cy, barrelLen } = a;
  if (level >= 1) P.box('rarityTopGlow', [w * 0.3, 0.003, len * 0.25], [mx, top + 0.0015, front + len * 0.12], 'glow');
  if (level >= 2) {
    for (const s of [-1, 1]) P.box(`rarityRib${s}`, [0.004, h * 0.08, len * 0.4], [mx + s * (w / 2 + 0.002), cy - h * 0.32, midZ], 'accent');
    if (barrelLen > 0) P.cyl('rarityMuzzleGlow', r * 1.55, 0.004, [mx, my, mz + 0.004], 'glow');
  }
  if (level >= 3) {
    if (stock) P.box('rarityStockGlow', [w * 0.2, 0.003, 0.08], [mx, cy + h * 0.32, rear + 0.08], 'glow');
    for (let i = 0; i < 3; i++) P.box(`rarityVent${i}`, [w * 1.02, h * 0.06, 0.008], [mx, cy + h * 0.05, rear - len * (0.15 + i * 0.06)], 'dark');
  }
  if (level >= 4) {
    for (const s of [-1, 1]) P.box(`rarityPlate${s}`, [0.003, h * 0.3, len * 0.2], [mx + s * (w / 2 + 0.003), cy + h * 0.15, front + len * 0.25], 'accent');
    for (let i = 0; i < 2; i++) P.box(`rarityChevron${i}`, [w * 1.04, 0.003, 0.02], [mx, bottom + h * 0.25, midZ + 0.03 * i], 'glow', 'static', [0, 0, 0]);
  }
  if (level >= 5) {
    P.box('rarityCrown', [w * 0.1, h * 0.28, len * 0.18], [mx, top + h * 0.16, rear - len * 0.12], 'accent', 'static', [25, 0, 0]);
    for (const s of [-1, 1]) P.box(`rarityCore${s}`, [0.003, h * 0.22, len * 0.08], [mx + s * (w / 2 + 0.004), cy, rear - len * 0.42], 'glow');
  }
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

/** 部件幾何（M4-01：帶 swBox／swHalf 邊緣屬性，表面著色器據此畫邊緣磨損）。 */
export function partGeometry(p: ModelPart, segments: number): THREE.BufferGeometry {
  const g =
    p.shape === 'box'
      ? addEdgeAttributes(new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]), { type: 'box', half: [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2] })
      : addEdgeAttributes(new THREE.CylinderGeometry(p.size[0], p.size[1], p.size[2], Math.max(3, Math.min(segments, p.segments ?? segments)), 1), {
          type: 'cylinder',
          halfHeight: p.size[2] / 2,
          radiusTop: p.size[0],
          radiusBottom: p.size[1],
        }).rotateX(Math.PI / 2);
  if (p.rot) {
    const e = new THREE.Euler(p.rot[0] * DEG2RAD, p.rot[1] * DEG2RAD, p.rot[2] * DEG2RAD, 'YXZ');
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(e));
  }
  g.translate(p.pos[0], p.pos[1], p.pos[2]);
  return g;
}

function triangleCount(g: THREE.BufferGeometry): number {
  return g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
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
  sharedMaterial(key: ModelMaterialKey, color: string, style: Readonly<ModelStyle>): THREE.Material {
    const wearTag = key === 'body' || key === 'accent' ? `/${style.paintWear}/${style.scratches}` : '';
    const id = `${key}:${color}:${key === 'body' ? `${style.bodyRoughness}/${style.bodyMetalness}` : key === 'accent' ? `${style.accentRoughness}/${style.accentMetalness}` : key === 'dot' ? style.dotIntensity : ''}${wearTag}`;
    let mat = this.materials.get(id);
    if (mat) return mat;
    switch (key) {
      case 'body':
        mat = new THREE.MeshStandardMaterial({ color, roughness: style.bodyRoughness, metalness: style.bodyMetalness });
        break;
      case 'accent':
        mat = new THREE.MeshStandardMaterial({ color, roughness: style.accentRoughness, metalness: style.accentMetalness });
        break;
      case 'lens':
        mat = new THREE.MeshStandardMaterial({ color, roughness: 0.05, metalness: 1, emissive: new THREE.Color(color), emissiveIntensity: 0.6 });
        break;
      case 'dot': {
        const m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
        m.color.multiplyScalar(style.dotIntensity);
        mat = m;
        break;
      }
      default:
        // dark、suit：低金屬、偏粗糙。
        mat = new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.2 });
    }
    mat.name = `vm:${id}`;
    this.materials.set(id, mat);
    // M4-01：槍身與配件 = 拉絲、刮痕、刻字 + 依廠商的塗裝磨損；握把等深色部件 = 滾花。
    if (key === 'body' || key === 'accent') {
      this.registerFinish(mat as THREE.MeshStandardMaterial, 'gunBody', { wear: 0.6 * style.paintWear * (key === 'accent' ? 1.3 : 1), scratches: style.scratches });
    } else if (key === 'dark') this.registerFinish(mat as THREE.MeshStandardMaterial, 'gunGrip');
    return mat;
  }

  /** 材質的底色（sRGB hex）。 */
  colorOf(k: ModelMaterialKey, def: Readonly<WeaponModelDef>, style: Readonly<ModelStyle>, glowHex: string): string {
    switch (k) {
      case 'body':
        return def.colors.body;
      case 'accent':
        return def.colors.accent;
      case 'lens':
        return '#0b2a3a';
      case 'dot':
        return style.dotColor;
      case 'suit':
        return style.suitColor;
      case 'glow':
        return glowHex;
      case 'heat':
        return this.config.finColor;
      default:
        return '#0f1218';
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
      k === 'glow' ? glowMaterial : k === 'heat' ? heatMaterial! : this.sharedMaterial(k, this.colorOf(k, def, style, glowHex), style);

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
      const g = partGeometry(p, cfg.fullSegments);
      if (p.group === 'spin' && axis) g.translate(-axis[0], -axis[1], 0);
      list.push(g);
    }
    const geometries: THREE.BufferGeometry[] = [];
    let triangles = 0;
    for (const [k, list] of buckets) {
      const [group, mat] = k.split('|') as [ModelPartGroup, ModelMaterialKey];
      const merged = list.length === 1 ? list[0]! : mergeGeometries(list, false);
      if (list.length > 1) for (const g of list) g.dispose();
      if (!merged) continue;
      geometries.push(merged);
      triangles += triangleCount(merged);
      const mesh = new THREE.Mesh(merged, materialOf(mat));
      mesh.name = `vm:${group}:${mat}`;
      mesh.frustumCulled = false;
      groups[group].add(mesh);
    }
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

  /** 低細節：省略細節部件與手臂，全部合併成一個頂點色網格（共用材質）。 */
  private createLow(def: Readonly<WeaponModelDef>, options: WeaponModelOptions): WeaponModel {
    const cfg = this.config;
    const style = modelStyle(options.manufacturer ?? def.manufacturer);
    const layout = layoutWeaponModel(def, style, 0);
    const glowHex = options.glowColor ?? def.colors.glow;
    const list: THREE.BufferGeometry[] = [];
    const color = new THREE.Color();
    for (const p of layout.parts) {
      if (p.detail || p.mat === 'suit' || p.mat === 'dot') continue;
      const g = partGeometry(p, p.shape === 'cyl' && p.size[0] < 0.012 ? Math.min(6, cfg.lowSegments) : cfg.lowSegments).toNonIndexed();
      g.deleteAttribute('uv');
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

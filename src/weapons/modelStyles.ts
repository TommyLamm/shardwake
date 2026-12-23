// 槍模的廠商風格（M2-01；M6-02 從 WeaponModelFactory 分出）：比例、材質參數、部件組與發光條位置。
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
  /** 手套與前臂的底色、前臂裝甲。 */
  suitColor: string;
  armorColor: string;
  /** 槍鋼與鑲邊的顏色（下機匣、槍管、導軌；螺絲、環、槍機）。 */
  metalColor: string;
  trimColor: string;
  kit: ModelKit;
  glow: GlowPlacement;
  /** 塗裝磨損（0–1，M4-01：邊緣露出金屬的程度，乘在 OBJECT_FINISHES.gunBody 的 wear 上）。 */
  paintWear: number;
  /** 細刮痕（0–1，M4-01）。 */
  scratches: number;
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
  bodyMetalness: 0.22,
  accentRoughness: 0.42,
  accentMetalness: 0.35,
  suitColor: '#2b2c30',
  armorColor: '#5c6066',
  metalColor: '#5a5f65',
  trimColor: '#b2b6ba',
  kit: 'none',
  glow: 'side',
  paintWear: 0.5,
  scratches: 0.35,
};

export const MODEL_STYLES: Record<string, ModelStyle> = {
  default: { ...DEFAULT_STYLE },
  // 賽洛斯精工：修長、亮白烤漆、細長側發光線、頂部精密脊條。
  cyros: { ...DEFAULT_STYLE, widthRatio: 0.52, stockLength: 0.18, bodyRoughness: 0.32, bodyMetalness: 0.15, accentRoughness: 0.36, accentMetalness: 0.4, kit: 'cyros', glow: 'side', paintWear: 0.25, scratches: 0.2 },
  // 鐵砧重工：厚重、側裝甲板與鉚釘、大型制退器、後段短發光條。
  anvilcore: {
    ...DEFAULT_STYLE,
    widthRatio: 0.78,
    gripAngle: 10,
    stockScale: 1.15,
    barrelScale: 1.18,
    brakeScale: 1.45,
    bodyRoughness: 0.62,
    bodyMetalness: 0.4,
    accentRoughness: 0.45,
    accentMetalness: 0.6,
    kit: 'anvilcore',
    glow: 'rear',
    paintWear: 0.7,
    scratches: 0.5,
  },
  // 脈衝實驗室：圓潤、電容管、槍管上的發光環。
  pulse: { ...DEFAULT_STYLE, widthRatio: 0.62, handguardRatio: 0.55, bodyRoughness: 0.38, bodyMetalness: 0.3, accentRoughness: 0.34, accentMetalness: 0.45, kit: 'pulse', glow: 'rings', paintWear: 0.35, scratches: 0.25 },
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

// 特效工具箱的共用數值（M7-06）：容量、預算、準星保護與外觀。調參面板「特效/工具箱」「特效/預算」可以改。
import { QUALITY_LEVELS, type QualityLevel } from '@/core/quality';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { RETICLE_GUARD } from '@/fx/language/VisualLanguage';

/** 同時存在的特效（句柄）上限。 */
export const VFX_HANDLES = 128;
/** 實例容量的倍率上限（極致的 particleScale）；緩衝一次配好，切換畫質不重新配置。 */
export const VFX_MAX_SCALE = 3;

/**
 * 每種圖層的容量（高畫質）。front = P0、P1（畫在最上面、永遠不會被擠掉），back = P2、P3。
 * 兩區各自環狀配置，所以自己的煙再多也不會蓋掉敵人的預警。
 */
export const VFX_CAPACITY = {
  flipbook: { front: 96, back: 416 },
  shard: { front: 128, back: 896 },
  ribbon: { front: 40, back: 88 },
  volume: { front: 24, back: 56 },
  ground: { front: 72, back: 88 },
  ring: { front: 56, back: 72 },
} as const;
export type PoolKind = keyof typeof VFX_CAPACITY;
export const RIBBON_SEGMENTS = 24;

export interface VfxBudget {
  /** 填色量預算：畫面的幾倍（以繪製解析度計）。 */
  low: number;
  medium: number;
  high: number;
  ultra: number;
  /** 降回預算的這個比例以下才放寬（避免來回跳）。 */
  release: number;
  /** 合併重複：幾秒內、相距多遠（半徑的倍數）。 */
  mergeSeconds: number;
  mergeDistance: number;
  /** 同一個目標最多幾種持續特效。 */
  perTarget: number;
  /** 超支時殘留提早淡出的秒數。 */
  lingerFade: number;
}

export const VFX_BUDGET: VfxBudget = {
  low: 1,
  medium: 1.6,
  high: 2.5,
  ultra: 6,
  release: 0.8,
  mergeSeconds: 0.1,
  mergeDistance: 0.35,
  perTarget: 2,
  lingerFade: 0.5,
};

export const budgetFor = (q: QualityLevel, b: Readonly<VfxBudget> = VFX_BUDGET): number => b[QUALITY_LEVELS.includes(q) ? q : 'high'];

export interface VfxStyle {
  /** 己方技能的密度（碎片、煙、彩帶的數量倍率）與亮度（發光、光源的倍率；邊框不變）。★ 使用者試玩後調這兩個。 */
  density: number;
  glow: number;
  /** 軟粒子：與場景交線的淡化距離（m）。 */
  softness: number;
  /** 單一粒子最多佔畫面高度的比例（面片半徑）。 */
  maxScreen: number;
  /** 靠近鏡頭的淡出：從 near 到 far（m）。 */
  nearFade: number;
  farFade: number;
  /** 貼花投影的高度（m；上下各這麼多，階梯與坡道都蓋得到）。 */
  projectHeight: number;
  /** 線條的最小寬度（px）。 */
  minPixels: number;
  /** 深色外緣的強度倍率（× 色調檔的 rim）。 */
  rim: number;
  /** 準星保護的角度（度）、時間（s）與上限。 */
  guardDeg: number;
  guardAfter: number;
  guardAlpha: number;
  /** 減少閃光：發光的上限（Bloom 閾值的倍數）與光源的倍率。 */
  calmGlow: number;
  calmLight: number;
}

export const VFX_STYLE: VfxStyle = {
  density: 1,
  glow: 1,
  softness: 0.45,
  maxScreen: 0.55,
  nearFade: 0.4,
  farFade: 1.8,
  projectHeight: 0.9,
  minPixels: 3,
  rim: 1,
  guardDeg: RETICLE_GUARD.radiusDeg,
  guardAfter: RETICLE_GUARD.afterSeconds,
  guardAlpha: RETICLE_GUARD.maxAlpha,
  calmGlow: 1.4,
  calmLight: 0.3,
};

export const VFX_STYLE_PANEL: ConfigSchema<VfxStyle> = {
  density: { label: '己方密度', min: 0.2, max: 2, step: 0.05, description: '碎片、煙、彩帶的數量' },
  glow: { label: '己方亮度', min: 0.2, max: 1.5, step: 0.05, description: '發光與光源；邊框不變' },
  softness: { label: '軟粒子距離 m', min: 0.02, max: 2, step: 0.01 },
  maxScreen: { label: '單一粒子上限', min: 0.1, max: 2, step: 0.01, description: '畫面高度的比例' },
  nearFade: { label: '近處淡出起點 m', min: 0, max: 3, step: 0.05 },
  farFade: { label: '近處淡出終點 m', min: 0.1, max: 6, step: 0.05 },
  projectHeight: { label: '貼花投影高度 m', min: 0.1, max: 3, step: 0.05 },
  minPixels: { label: '最小線寬 px', min: 1, max: 8, step: 0.5 },
  rim: { label: '深色外緣', min: 0, max: 2, step: 0.05 },
  guardDeg: { label: '準星保護 °', min: 0, max: 20, step: 0.5 },
  guardAfter: { label: '準星保護開始 s', min: 0, max: 1, step: 0.05 },
  guardAlpha: { label: '準星保護上限', min: 0, max: 1, step: 0.01 },
  calmGlow: { label: '減少閃光：發光上限', min: 0.5, max: 4, step: 0.1 },
  calmLight: { label: '減少閃光：光源倍率', min: 0, max: 1, step: 0.05 },
};

export const VFX_BUDGET_PANEL: ConfigSchema<VfxBudget> = {
  low: { label: '低（畫面倍數）', min: 0.2, max: 6, step: 0.1 },
  medium: { label: '中', min: 0.2, max: 6, step: 0.1 },
  high: { label: '高', min: 0.2, max: 8, step: 0.1 },
  ultra: { label: '極致', min: 0.2, max: 16, step: 0.1 },
  release: { label: '放寬的比例', min: 0.3, max: 1, step: 0.05 },
  mergeSeconds: { label: '合併：幾秒內', min: 0, max: 0.5, step: 0.01 },
  mergeDistance: { label: '合併：距離（半徑倍數）', min: 0, max: 1, step: 0.05 },
  perTarget: { label: '每個目標的持續特效', min: 1, max: 6, step: 1 },
  lingerFade: { label: '殘留提早淡出 s', min: 0.05, max: 2, step: 0.05 },
};

/** 序列圖的邊長（像素）：四張 RGBA8 含 mipmap，低 5.3、中 12、高 21.3、極致 48 MiB。 */
export const VFX_SHEET_SIZE: Readonly<Record<QualityLevel, number>> = { low: 512, medium: 768, high: 1024, ultra: 1536 };
/** 上限（MiB，含噪聲與晶紋圖集）。 */
export const VFX_TEXTURE_BUDGET_MIB: Readonly<Record<QualityLevel, number>> = { low: 24, medium: 24, high: 24, ultra: 64 };

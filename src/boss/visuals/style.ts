// Boss 外觀的可調數值（調參面板「Boss/外觀」；M5-07 的「減少閃光」會改 flashIntensity）。
import type { ConfigSchema } from '@/debug/DebugPanel';
import { roleHex } from '@/fx/language/VisualLanguage';

export interface BossVisualStyle {
  /** 機體縫隙、裝甲縫、護盾、晶核、雷射牆、電弧、屏障的顏色（sRGB）。 */
  glowColor: number;
  enrageColor: number;
  armorColor: number;
  shieldColor: number;
  immuneColor: number;
  coreColor: number;
  /** 發光的最低強度（實際 = max(這個值, 定標強度)）。 */
  glowIntensity: number;
  coreIntensity: number;
  laserIntensity: number;
  arcIntensity: number;
  shieldOpacity: number;
  /** 地面電弧預警的底色不透明度、通電時的不透明度。 */
  arcWarnAlpha: number;
  arcActiveAlpha: number;
  /** 飛彈尾焰長度（m）與粗細（m）。 */
  missileTrail: number;
  missileRadius: number;
  /** 命中閃光強度（機體自發光的倍率）。 */
  flashIntensity: number;
  /** 牆外的神軀擋下打空的子彈並顯示「免疫」標記（只有外觀；關掉後子彈直接穿過）。 */
  titanBlocks: boolean;
}

export const BOSS_VISUAL_STYLE: BossVisualStyle = {
  glowColor: 0xff4a24,
  enrageColor: 0xff1830,
  armorColor: roleHex('armor'),
  shieldColor: roleHex('shield'),
  immuneColor: 0xd8ecff,
  coreColor: 0xffa040,
  glowIntensity: 2.4,
  coreIntensity: 4,
  laserIntensity: 3.6,
  arcIntensity: 3.2,
  shieldOpacity: 0.55,
  arcWarnAlpha: 0.22,
  arcActiveAlpha: 0.75,
  missileTrail: 2.6,
  missileRadius: 0.32,
  flashIntensity: 0.6,
  titanBlocks: true,
};

export const BOSS_VISUAL_PANEL: ConfigSchema<BossVisualStyle> = {
  glowColor: { label: '機體發光色', params: { view: 'color' } },
  enrageColor: { label: '狂暴發光色', params: { view: 'color' } },
  armorColor: { label: '裝甲縫發光色', params: { view: 'color' } },
  shieldColor: { label: '護盾色', params: { view: 'color' } },
  immuneColor: { label: '無敵外殼色', params: { view: 'color' } },
  coreColor: { label: '晶核色', params: { view: 'color' } },
  glowIntensity: { label: '發光強度（下限）', min: 0, max: 10, step: 0.1 },
  coreIntensity: { label: '晶核強度', min: 0, max: 12, step: 0.1 },
  laserIntensity: { label: '雷射牆強度', min: 0, max: 12, step: 0.1 },
  arcIntensity: { label: '電弧強度', min: 0, max: 12, step: 0.1 },
  shieldOpacity: { label: '護盾不透明度', min: 0, max: 1, step: 0.01 },
  arcWarnAlpha: { label: '電弧預警底色', min: 0, max: 1, step: 0.01 },
  arcActiveAlpha: { label: '電弧通電不透明度', min: 0, max: 1, step: 0.01 },
  missileTrail: { label: '飛彈尾焰 m', min: 0, max: 8, step: 0.1 },
  missileRadius: { label: '飛彈尾焰粗 m', min: 0.05, max: 1, step: 0.01 },
  flashIntensity: { label: '命中閃光', min: 0, max: 3, step: 0.05 },
  titanBlocks: { label: '神軀擋下打空的子彈' },
};

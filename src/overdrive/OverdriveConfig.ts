// 超載資料（M5-02）：充能與三種超載核心。純資料，調參面板「超載」可調。
//
// - 充能 0–1：玩家造成的傷害 ÷（chargeDamage × 目前武器的等級倍率）× 玩家數值 overdriveCharge；每筆傷害最多 maxGainPerHit（過量傷害不多算）。
//   手雷的傷害以 grenadeMult 計；超載本身的傷害（武器 id 開頭為 overdrive:）與生效期間的任何傷害都不充能，所以不會自我循環。
//   自傷不充能。
// - 新增核心（M5-04）：在 OVERDRIVE_TYPES 加一筆；kind 沿用 slow／rate／strike 時不必寫程式。存檔只記 id，不認得的以武器超頻運作。
import type { CombatRole } from '@/fx/language/VisualLanguage';
import { GRENADE_WEAPON_PREFIX } from '@/grenades/GrenadeConfig';
import type { SupportIconId } from '@/ui/supportIcons';

export interface OverdriveConfig {
  chargeDamage: number;
  maxGainPerHit: number;
  grenadeMult: number;
}

export const OVERDRIVE_CONFIG: OverdriveConfig = {
  chargeDamage: 2600,
  maxGainPerHit: 0.08,
  grenadeMult: 0.5,
};

export type OverdriveKind = 'slow' | 'rate' | 'strike';

export interface OverdriveTypeDef {
  id: string;
  name: string;
  description: string;
  /** 圖示（ui/supportIcons.ts 的 id）。 */
  icon: SupportIconId;
  /** 特效與圖示的角色色（VisualLanguage）：超載都是己方能量，靠形狀分辨。 */
  role: CombatRole;
  kind: OverdriveKind;
  /** 持續時間（s；strike 為預警 + 轟炸，由 strike 計算）。 */
  duration: number;
  /** slow：世界時間倍率（÷ 強度，不低於 minScale）。 */
  slow?: { scale: number; minScale: number };
  /** rate：射速加成（0.5 = +50%；× 強度）。 */
  rate?: { bonus: number };
  /** strike：預警時間、砲彈數（× 持續時間倍率）、間隔、散布半徑、每發爆炸半徑與傷害（× 強度 × 等級倍率）、標記射程、自傷比例。 */
  strike?: { delay: number; shells: number; interval: number; spread: number; blastRadius: number; damage: number; minMult: number; range: number; selfDamageMult: number };
  weight: number;
}

export const OVERDRIVE_TYPES: Record<string, OverdriveTypeDef> = {
  timeslow: {
    id: 'timeslow',
    name: '時間緩流核心',
    description: '敵人、敵方攻擊與狀態的時間變慢，自己的移動與射擊維持正常速度',
    icon: 'timeslow',
    role: 'aegis',
    kind: 'slow',
    duration: 4,
    slow: { scale: 0.3, minScale: 0.12 },
    weight: 1,
  },
  overclock: {
    id: 'overclock',
    name: '武器超頻核心',
    description: '射擊不消耗彈藥也不累積熱量，射速提高',
    icon: 'overclock',
    role: 'aegis',
    kind: 'rate',
    duration: 8,
    rate: { bonus: 0.5 },
    weight: 1,
  },
  orbital: {
    id: 'orbital',
    name: '軌道打擊核心',
    description: '標記地面後連續轟炸，適合清除地面敵群。高空的 Boss 可能超出爆炸範圍，留在落點也會傷到自己。',
    icon: 'orbital',
    role: 'aegis',
    kind: 'strike',
    duration: 0,
    strike: { delay: 1.4, shells: 8, interval: 0.22, spread: 6, blastRadius: 4.5, damage: 240, minMult: 0.4, range: 70, selfDamageMult: 0.35 },
    weight: 1,
  },
};

export const DEFAULT_OVERDRIVE_TYPE = 'overclock';

export function overdriveType(id: string | null | undefined): OverdriveTypeDef {
  return (id && Object.hasOwn(OVERDRIVE_TYPES, id) ? OVERDRIVE_TYPES[id] : undefined) ?? OVERDRIVE_TYPES[DEFAULT_OVERDRIVE_TYPE]!;
}

export const OVERDRIVE_WEAPON_PREFIX = 'overdrive:';

/** 手雷與超載造成的爆炸：外觀由 SupportFx 處理，武器特效略過。 */
export const isSupportWeapon = (weaponId: string): boolean => weaponId.startsWith(GRENADE_WEAPON_PREFIX) || weaponId.startsWith(OVERDRIVE_WEAPON_PREFIX);

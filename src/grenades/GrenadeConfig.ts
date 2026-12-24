// 手雷資料（M5-02）：充能、投擲與 5 種手雷。純資料，調參面板「手雷」可調。
//
// - 充能制：最多 charges 枚，每 rechargeTime 秒回一枚（同時只回充一枚；數量與時間是玩家數值 grenadeCharges、grenadeRechargeTime，
//   可被手雷模組與科技樹修正）。
// - 傷害 = 類型的 damage × 裝備中手雷模組的等級倍率（levelScale，與武器同一條曲線；空欄的制式手雷為等級 1）× 玩家數值 grenadeDamage。
// - 自傷：用「未乘等級與加成」的 damage × selfDamageMult × 距離衰減，所以裝備變強不會讓自己更容易被炸死。
// - 新增類型（M5-04）：在 GRENADE_TYPES 加一筆（behavior 沿用現有 4 種時不必寫程式），模組生成、物品卡與 HUD 會自動列出；
//   存檔只記類型 id，不認得的 id 原樣保留並以碎裂手雷運作。
import type { ElementId } from '@/combat/Damage';
import type { CombatRole } from '@/fx/language/VisualLanguage';
import type { SupportIconId } from '@/ui/supportIcons';

export interface GrenadeConfig {
  /** 充能上限與回充一枚的時間（s）。 */
  charges: number;
  rechargeTime: number;
  /** 出手初速（m/s）與相對視線的上仰角（度）。 */
  throwSpeed: number;
  pitchBias: number;
  gravity: number;
  /** 繼承玩家速度的比例。 */
  inheritVelocity: number;
  /** 彈體半徑（m）。 */
  radius: number;
  /** 兩次投擲的最短間隔（s）。 */
  interval: number;
  /** 最長飛行時間（s）；衝擊型到時間也會引爆。 */
  maxFlight: number;
  /** 低於這個速度（m/s）且在地面上時停住。 */
  restSpeed: number;
  selfDamageMult: number;
  selfKnockback: number;
}

export const GRENADE_CONFIG: GrenadeConfig = {
  charges: 2,
  rechargeTime: 14,
  throwSpeed: 24,
  pitchBias: 6,
  gravity: 22,
  inheritVelocity: 0.3,
  radius: 0.09,
  interval: 0.45,
  maxFlight: 4,
  restSpeed: 1.2,
  selfDamageMult: 0.35,
  selfKnockback: 5,
};

/**
 * 行為：bounce 反彈，fuse 秒後（或直接碰到敵人）引爆；impact 碰到任何東西立刻引爆；
 * stick 黏在表面或敵人身上，fuse 秒後引爆；field 碰到後停住並拉扯周圍敵人 field.duration 秒，最後引爆。
 */
export type GrenadeBehavior = 'bounce' | 'impact' | 'stick' | 'field';

export interface GrenadeTypeDef {
  id: string;
  name: string;
  description: string;
  /** HUD 與物品卡的圖示（ui/supportIcons.ts 的 id；不只靠顏色區分）。 */
  icon: SupportIconId;
  /** 屬性：特效與圖示的角色色（VisualLanguage）。 */
  role: CombatRole;
  behavior: GrenadeBehavior;
  damage: number;
  radius: number;
  /** 邊緣傷害比例。 */
  minMult: number;
  fuse: number;
  element: { type: ElementId; potency: number } | null;
  /** bounce：法線方向的反彈係數與切線方向保留的速度。 */
  restitution?: number;
  friction?: number;
  /** stick：黏在敵人身上時的傷害倍率。 */
  stuckMult?: number;
  /** field：持續時間（s）、拉力範圍（m）、拉速（m/s）。 */
  field?: { duration: number; radius: number; speed: number };
  /** 掉落權重。 */
  weight: number;
}

export const GRENADE_TYPES: Record<string, GrenadeTypeDef> = {
  frag: {
    id: 'frag',
    name: '碎裂手雷',
    description: '會反彈，引信燒完或碰到敵人時爆炸；範圍與傷害均衡',
    icon: 'frag',
    role: 'kinetic',
    behavior: 'bounce',
    damage: 230,
    radius: 6,
    minMult: 0.35,
    fuse: 1.7,
    element: null,
    restitution: 0.42,
    friction: 0.72,
    weight: 1,
  },
  arc: {
    id: 'arc',
    name: '電弧手雷',
    description: '碰到就爆炸，電弧會跳到附近的其他敵人；對護盾特別有效',
    icon: 'arc',
    role: 'arc',
    behavior: 'impact',
    damage: 130,
    radius: 6.5,
    minMult: 0.5,
    fuse: 0,
    element: { type: 'arc', potency: 1.2 },
    weight: 1,
  },
  cryo: {
    id: 'cryo',
    name: '冷凍手雷',
    description: '碰到就爆炸，範圍內的敵人立刻凍結',
    icon: 'cryo',
    role: 'cryo',
    behavior: 'impact',
    damage: 80,
    radius: 6,
    minMult: 0.6,
    fuse: 0,
    element: { type: 'cryo', potency: 4 },
    weight: 1,
  },
  singularity: {
    id: 'singularity',
    name: '奇點手雷',
    description: '落地後把周圍敵人拉向中心，最後塌縮爆炸；重型與精英較難拉動，Boss 與固定砲台不受拉扯',
    icon: 'singularity',
    role: 'void',
    behavior: 'field',
    damage: 120,
    radius: 5,
    minMult: 0.6,
    fuse: 0,
    element: null,
    field: { duration: 2.4, radius: 9, speed: 7 },
    weight: 1,
  },
  sticky: {
    id: 'sticky',
    name: '黏性手雷',
    description: '黏在表面或敵人身上再引爆；黏住敵人時傷害更高',
    icon: 'sticky',
    role: 'thermal',
    behavior: 'stick',
    damage: 300,
    radius: 4,
    minMult: 0.3,
    fuse: 1.1,
    element: null,
    stuckMult: 1.3,
    weight: 1,
  },
};

export const DEFAULT_GRENADE_TYPE = 'frag';

/** 類型資料；不認得的 id（較新版本）以碎裂手雷運作。 */
export function grenadeType(id: string | null | undefined): GrenadeTypeDef {
  return (id && Object.hasOwn(GRENADE_TYPES, id) ? GRENADE_TYPES[id] : undefined) ?? GRENADE_TYPES[DEFAULT_GRENADE_TYPE]!;
}

/** 傷害事件的武器 id（combat:damage、weapon:explosion）。 */
export const GRENADE_WEAPON_PREFIX = 'grenade:';

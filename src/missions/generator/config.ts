// 任務地圖生成器的設定資料（M4-04）：任務長度、戰鬥區數量、支線機率、高度變化限制、內容填入與隱藏區獎勵。
// 全部集中在這裡，調參面板「任務生成器」可調（不存檔）；改了之後重新產生任務才生效（相同種子 + 相同設定 = 相同地圖）。
import type { ConfigSchema } from '@/debug/DebugPanel';
import type { RoomKind } from '@/world/rooms/RoomFormat';

/** 估計任務長度用的每種房間的遊玩時間（分鐘；Boss 另計）。 */
export type RoomMinutes = Record<RoomKind | 'eliteBranch' | 'boss', number>;

export interface MissionGenConfig {
  // ── 主線 ──
  /** 戰鬥區（小型／大型戰鬥模組）數量範圍。 */
  combatMin: number;
  combatMax: number;
  /** 每個戰鬥區是大型戰鬥模組的機率（否則小型）。 */
  largeCombatChance: number;
  /** 戰鬥區之前插入過場房間（走廊或垂直井）的機率，與再插入第二間的機率。 */
  transitChance: number;
  doubleTransitChance: number;
  /** 過場房間是垂直井的機率（否則走廊）。 */
  shaftChance: number;
  /** Boss 前廳之前插入過場房間的機率。 */
  preBossTransitChance: number;
  /** 同一種房型（鏡像算同一種）在整張地圖最多出現幾次（主線與支線合計）。 */
  maxRepeats: number;
  /** 重試幾次還擺不下時，把上限放寬 1（M6-04；幾乎用不到）。 */
  relaxRepeatsAfter: number;
  // ── 支線 ──
  /** 支線上限與每一條的出現機率（0–3 條：寶物房或精英房）。 */
  branchMax: number;
  branchChance: number;
  /** 支線是寶物房的機率（否則精英房）。 */
  lootBranchChance: number;
  /** 支線先接一段走廊的機率。 */
  branchCorridorChance: number;
  // ── 擺放 ──
  /** 房間地面高度（模組 y = 0）相對入口的範圍（m）：限制高度變化。 */
  minAltitude: number;
  maxAltitude: number;
  /** 相鄰兩個房間的地面高度差上限（m；垂直井一次 18 m）。 */
  maxStep: number;
  /** 一個種子最多重試幾次整張地圖（每次用衍生的亂數）、每次最多幾步擺放（回溯也算一步）。 */
  maxAttempts: number;
  maxSteps: number;
  /** Boss 競技場預留空間（m）：從 Boss 前廳的大門往外的寬、深、高（M4-05 接上 M3-04 的競技場；競技場含通道約 62 × 73 m）。 */
  bossReserveWidth: number;
  bossReserveDepth: number;
  bossReserveHeight: number;
  // ── 長度 ──
  /** 任務長度的目標範圍（分鐘；超出時換一張地圖）。 */
  minMinutes: number;
  maxMinutes: number;
  // ── 內容填入 ──
  /** 遭遇戰預算倍率（模組預算 × 倍率），以及越接近 Boss 越高的加成（最後一個戰鬥區 × (1 + ramp)）。 */
  budgetScale: number;
  budgetRamp: number;
  /** 過場房間也放遭遇戰的機率（模組有預算時）。 */
  transitEncounterChance: number;
  /** 精英房：預算倍率、強制精英數。 */
  eliteBudgetMult: number;
  eliteBranchElites: number;
  /** 寶物點：寶箱與補給出現的機率（寶物房一律放）。 */
  chestChance: number;
  cacheChance: number;
  /** 隱藏區：生成器另外加的隱藏平台數量範圍（模組本身的隱藏點另計）。 */
  hiddenMin: number;
  hiddenMax: number;
  /** 隱藏區的獎勵倍率（擲幾次寶箱掉落）與等級加成。 */
  secretRewardMultiplier: number;
  secretLevelBonus: number;
  /** 隱藏平台：離附近可站立表面至少高幾公尺（跳躍 + 二段跳 + 噴射到不了）、檢查的水平半徑（m）。 */
  secretMinRise: number;
  secretJumpRadius: number;
  /** 隱藏平台在抓鉤點旁邊、比抓鉤點低幾公尺（範圍）。 */
  secretDropMin: number;
  secretDropMax: number;
  /** 一張地圖最多幾個寶箱（M2-03 的寶箱系統上限 16）。 */
  maxChests: number;
  /** 每種房間的遊玩時間估計（分鐘）。 */
  minutes: RoomMinutes;
}

export const MISSION_GEN_CONFIG: MissionGenConfig = {
  combatMin: 3,
  combatMax: 6,
  largeCombatChance: 0.4,
  transitChance: 0.6,
  doubleTransitChance: 0.2,
  shaftChance: 0.35,
  preBossTransitChance: 0.5,
  maxRepeats: 1,
  relaxRepeatsAfter: 24,
  branchMax: 3,
  branchChance: 0.4, // M6-04：新房型的門較多、支線更容易擺得下，從 0.5 調低，平均支線數不變
  lootBranchChance: 0.6,
  branchCorridorChance: 0.35,
  minAltitude: -18,
  maxAltitude: 24,
  maxStep: 18,
  maxAttempts: 48,
  maxSteps: 3000,
  bossReserveWidth: 64,
  bossReserveDepth: 76,
  bossReserveHeight: 40,
  minMinutes: 8,
  maxMinutes: 15,
  budgetScale: 1,
  budgetRamp: 0.35,
  transitEncounterChance: 0.35,
  eliteBudgetMult: 1.3,
  eliteBranchElites: 2,
  chestChance: 0.85,
  cacheChance: 0.6,
  hiddenMin: 1,
  hiddenMax: 2,
  secretRewardMultiplier: 2,
  secretLevelBonus: 2,
  secretMinRise: 7,
  secretJumpRadius: 3.5,
  secretDropMin: 1,
  secretDropMax: 4,
  maxChests: 14,
  minutes: {
    entry: 0.4,
    corridor: 0.5,
    shaft: 0.8,
    smallCombat: 1.3,
    largeCombat: 2.1,
    loot: 0.9,
    antechamber: 0.4,
    eliteBranch: 1.6,
    boss: 2.5,
  },
};

export const MISSION_GEN_PANEL: ConfigSchema<MissionGenConfig> = {
  combatMin: { label: '戰鬥區・最少', min: 1, max: 8, step: 1 },
  combatMax: { label: '戰鬥區・最多', min: 1, max: 8, step: 1 },
  largeCombatChance: { label: '大型戰鬥機率', min: 0, max: 1, step: 0.01 },
  transitChance: { label: '過場房間機率', min: 0, max: 1, step: 0.01 },
  doubleTransitChance: { label: '第二間過場機率', min: 0, max: 1, step: 0.01 },
  shaftChance: { label: '過場是垂直井的機率', min: 0, max: 1, step: 0.01 },
  preBossTransitChance: { label: '前廳前過場機率', min: 0, max: 1, step: 0.01 },
  maxRepeats: { label: '同房型最多次數', min: 1, max: 6, step: 1 },
  relaxRepeatsAfter: { label: '放寬重複上限前的重試次數', min: 0, max: 200, step: 1 },
  branchMax: { label: '支線・最多', min: 0, max: 3, step: 1 },
  branchChance: { label: '支線機率（每條）', min: 0, max: 1, step: 0.01 },
  lootBranchChance: { label: '支線是寶物房的機率', min: 0, max: 1, step: 0.01, description: '否則是精英房' },
  branchCorridorChance: { label: '支線先接走廊的機率', min: 0, max: 1, step: 0.01 },
  minAltitude: { label: '高度下限（m）', min: -60, max: 0, step: 3 },
  maxAltitude: { label: '高度上限（m）', min: 0, max: 60, step: 3 },
  maxStep: { label: '相鄰高度差上限（m）', min: 0, max: 30, step: 3 },
  maxAttempts: { label: '重試次數', min: 1, max: 200, step: 1 },
  maxSteps: { label: '每次擺放步數上限', min: 100, max: 20000, step: 100 },
  bossReserveWidth: { label: 'Boss 預留・寬（m）', min: 20, max: 120, step: 2 },
  bossReserveDepth: { label: 'Boss 預留・深（m）', min: 20, max: 140, step: 2 },
  bossReserveHeight: { label: 'Boss 預留・高（m）', min: 10, max: 80, step: 2 },
  minMinutes: { label: '任務長度・最短（分）', min: 1, max: 30, step: 0.5 },
  maxMinutes: { label: '任務長度・最長（分）', min: 1, max: 40, step: 0.5 },
  budgetScale: { label: '遭遇戰預算倍率', min: 0.2, max: 3, step: 0.05 },
  budgetRamp: { label: '預算遞增（最後 +）', min: 0, max: 2, step: 0.05 },
  transitEncounterChance: { label: '過場遭遇戰機率', min: 0, max: 1, step: 0.01 },
  eliteBudgetMult: { label: '精英房預算倍率', min: 0.5, max: 3, step: 0.05 },
  eliteBranchElites: { label: '精英房強制精英數', min: 0, max: 6, step: 1 },
  chestChance: { label: '寶箱機率', min: 0, max: 1, step: 0.01 },
  cacheChance: { label: '補給機率', min: 0, max: 1, step: 0.01 },
  hiddenMin: { label: '隱藏平台・最少', min: 0, max: 4, step: 1 },
  hiddenMax: { label: '隱藏平台・最多', min: 0, max: 4, step: 1 },
  secretRewardMultiplier: { label: '隱藏區獎勵倍率', min: 1, max: 5, step: 1, description: '擲幾次寶箱掉落' },
  secretLevelBonus: { label: '隱藏區等級加成', min: 0, max: 10, step: 1 },
  secretMinRise: { label: '隱藏平台最小高差（m）', min: 3, max: 15, step: 0.5 },
  secretJumpRadius: { label: '高差檢查半徑（m）', min: 1, max: 8, step: 0.5 },
  secretDropMin: { label: '比抓鉤點低・最少（m）', min: 0, max: 12, step: 0.5 },
  secretDropMax: { label: '比抓鉤點低・最多（m）', min: 0, max: 16, step: 0.5 },
  maxChests: { label: '寶箱上限', min: 0, max: 16, step: 1 },
};

export const ROOM_MINUTES_PANEL: ConfigSchema<RoomMinutes> = {
  entry: { label: '入口', min: 0, max: 5, step: 0.1 },
  corridor: { label: '走廊', min: 0, max: 5, step: 0.1 },
  shaft: { label: '垂直井', min: 0, max: 5, step: 0.1 },
  smallCombat: { label: '小型戰鬥', min: 0, max: 8, step: 0.1 },
  largeCombat: { label: '大型戰鬥', min: 0, max: 8, step: 0.1 },
  loot: { label: '寶物房', min: 0, max: 5, step: 0.1 },
  antechamber: { label: 'Boss 前廳', min: 0, max: 5, step: 0.1 },
  eliteBranch: { label: '精英房', min: 0, max: 8, step: 0.1 },
  boss: { label: 'Boss', min: 0, max: 10, step: 0.1 },
};

/** 複製一份設定（測試與 params 覆寫用）。 */
export function cloneGenConfig(cfg: MissionGenConfig = MISSION_GEN_CONFIG): MissionGenConfig {
  return { ...cfg, minutes: { ...cfg.minutes } };
}

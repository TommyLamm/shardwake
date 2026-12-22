// 任務流程的設定資料（M4-05）：重生次數、撤離、各目標（殲滅、上傳防守、回收晶核、刺殺精英、Boss 戰）、修飾詞與獎勵。
// 全部集中在這裡，調參面板「任務流程」可調（不存檔）；改了之後下一個任務生效（進行中的任務讀出發時的值的部分會註明）。
import type { ConfigSchema } from '@/debug/DebugPanel';
import type { EliteAffixId } from '@/elites/EliteAffixes';

/** 目標類型：任務終端選的「主要目標」。每個任務的目標順序都是：主要目標 → Boss 戰 → 撤離。 */
export type ObjectiveKind = 'exterminate' | 'uplink' | 'cores' | 'assassinate' | 'boss';
export const OBJECTIVE_KINDS: readonly ObjectiveKind[] = ['exterminate', 'uplink', 'cores', 'assassinate', 'boss'];

/** 修飾詞：提高難度與獎勵。 */
export type ModifierId = 'lowGravity' | 'eliteSurge' | 'shieldBoost' | 'timeLimit' | 'frenzy' | 'attrition';
/** 任務終端可選的修飾詞（frenzy、attrition 只出現在深潛，M5-03）。 */
export const MODIFIER_IDS: readonly ModifierId[] = ['lowGravity', 'eliteSurge', 'shieldBoost', 'timeLimit'];

export interface ModifierConfig {
  lowGravity: { rewardBonus: number; gravityScale: number };
  /** 精英潮：每場遭遇戰最後一波多幾個強制精英，其他波各加幾個。 */
  eliteSurge: { rewardBonus: number; lastWaveElites: number; otherWaveElites: number };
  /** 護盾強化：敵人的護盾與裝甲倍率（沒有護盾的敵人只吃裝甲倍率）。 */
  shieldBoost: { rewardBonus: number; shieldMult: number; armorMult: number };
  /** 限時：超過時間任務失敗。 */
  timeLimit: { rewardBonus: number; seconds: number };
  /** 狂熱（深潛）：敵人傷害與速度倍率。 */
  frenzy: { rewardBonus: number; damageMult: number; speedMult: number };
  /** 耗竭（深潛）：重生次數減少（至少保留 1 次）。 */
  attrition: { rewardBonus: number; respawns: number };
}

export interface RewardConfig {
  /** 完成任務的基礎經驗與晶幣（乘目標倍率、難度倍率、修飾詞倍率）。 */
  baseXp: number;
  baseCredits: number;
  /** 每擊毀一個敵人的經驗（M5-01：任務中即時發放；完成時乘上倍率算進獎勵，已發放的部分扣除）。 */
  xpPerKill: number;
  /** 擊敗 Boss 的額外經驗與晶幣（乘難度與修飾詞倍率）。 */
  bossXp: number;
  bossCredits: number;
  /** 每次重生扣的獎勵比例（下限 minLifeFactor）。 */
  perRespawnPenalty: number;
  minLifeFactor: number;
  /** 目標類型的倍率。 */
  objective: Record<ObjectiveKind, number>;
  /** 難度階級的倍率（與 ENEMY_DIFFICULTY.tiers 同順序；M5-03 擴充到 10 階）。 */
  difficulty: number[];
}

export interface UplinkConfig {
  /** 上傳需要的時間（s；只有玩家在範圍內才推進）。 */
  duration: number;
  /** 範圍半徑（m）與高度容差（m）。 */
  radius: number;
  heightTolerance: number;
  /** 波次數；第一波在啟動後 firstDelay 秒，之後每 duration / waves 秒一波。 */
  waves: number;
  firstDelay: number;
  /** 預算 = 房間預算 × 倍率；最後一波強制精英數。 */
  budgetMult: number;
  lastWaveElites: number;
  /** 啟動（長按 E）時間（s）。 */
  holdTime: number;
}

export interface CoresConfig {
  /** 晶核數量。 */
  count: number;
  /** 攜帶每顆晶核的移動速度倍率（相乘）與下限；噴射推力倍率（相乘）。 */
  speedPerCore: number;
  minSpeed: number;
  jetPerCore: number;
  /** 收集器（Boss 前廳）的放下半徑（m）。 */
  depositRadius: number;
}

export interface AssassinateConfig {
  /** 目標的敵人種類、血量倍率、大小倍率、精英詞綴。 */
  enemy: string;
  healthMult: number;
  sizeScale: number;
  affixes: EliteAffixId[];
  /** 目標房間從主線第幾成之後的戰鬥區挑（0–1）。 */
  minProgress: number;
}

export interface MissionFlowConfig {
  /** 每個任務可以重生幾次（用完再死 = 任務失敗）。 */
  respawns: number;
  /** 撤離：站在撤離點範圍內多久完成（s）、半徑（m）。 */
  extractHold: number;
  extractRadius: number;
  /** 撤離完成或失敗後過幾秒顯示結算畫面（s）。 */
  debriefDelay: number;
  /** 進入競技場地板幾秒後 Boss 甦醒（s）。 */
  bossStartDelay: number;
  /** 進入有遭遇戰的房間時自動開始（false = 只能從調參面板開始；除錯用）。 */
  autoEncounters: boolean;
  /** 遭遇戰從房間邊界往內多少公尺才觸發（m；避免一進門就生成）。 */
  encounterInset: number;
  /** 除錯：只需要擊敗 Boss（主要目標直接完成）。 */
  debugSkipPrimary: boolean;
  uplink: UplinkConfig;
  cores: CoresConfig;
  assassinate: AssassinateConfig;
  modifiers: ModifierConfig;
  rewards: RewardConfig;
}

export const MISSION_FLOW_CONFIG: MissionFlowConfig = {
  respawns: 3,
  extractHold: 3,
  extractRadius: 3.5,
  debriefDelay: 1.2,
  bossStartDelay: 1.5,
  autoEncounters: true,
  encounterInset: 2.5,
  debugSkipPrimary: false,
  uplink: { duration: 60, radius: 9, heightTolerance: 4, waves: 4, firstDelay: 2, budgetMult: 1.6, lastWaveElites: 1, holdTime: 0.8 },
  cores: { count: 3, speedPerCore: 0.85, minSpeed: 0.6, jetPerCore: 0.75, depositRadius: 4 },
  assassinate: { enemy: 'bulwark', healthMult: 3, sizeScale: 1.25, affixes: ['armored', 'regen'], minProgress: 0.4 },
  modifiers: {
    lowGravity: { rewardBonus: 0.15, gravityScale: 0.6 },
    eliteSurge: { rewardBonus: 0.25, lastWaveElites: 2, otherWaveElites: 1 },
    shieldBoost: { rewardBonus: 0.2, shieldMult: 1.75, armorMult: 1.3 },
    timeLimit: { rewardBonus: 0.3, seconds: 900 },
    frenzy: { rewardBonus: 0.2, damageMult: 1.15, speedMult: 1.1 },
    attrition: { rewardBonus: 0.15, respawns: 1 },
  },
  rewards: {
    baseXp: 600,
    baseCredits: 900,
    xpPerKill: 12,
    bossXp: 400,
    bossCredits: 500,
    perRespawnPenalty: 0.1,
    minLifeFactor: 0.7,
    objective: { exterminate: 1.1, uplink: 1.15, cores: 1.15, assassinate: 1.05, boss: 0.8 },
    difficulty: [1, 1.5, 2.2, 3.2, 4.2, 5.3, 6.5, 7.8, 9.2, 10.8],
  },
};

export const MISSION_FLOW_PANEL: ConfigSchema<MissionFlowConfig> = {
  respawns: { label: '重生次數', min: 0, max: 10, step: 1 },
  extractHold: { label: '撤離時間 s', min: 0, max: 15, step: 0.5 },
  extractRadius: { label: '撤離半徑 m', min: 1, max: 10, step: 0.5 },
  debriefDelay: { label: '結算前延遲 s', min: 0, max: 5, step: 0.1 },
  bossStartDelay: { label: 'Boss 甦醒延遲 s', min: 0, max: 10, step: 0.1 },
  autoEncounters: { label: '進房間自動開始遭遇戰' },
  encounterInset: { label: '遭遇戰觸發內縮 m', min: 0, max: 10, step: 0.5 },
  debugSkipPrimary: { label: '除錯：略過主要目標' },
};

export const UPLINK_PANEL: ConfigSchema<UplinkConfig> = {
  duration: { label: '上傳時間 s', min: 5, max: 300, step: 1 },
  radius: { label: '範圍半徑 m', min: 2, max: 30, step: 0.5 },
  heightTolerance: { label: '高度容差 m', min: 1, max: 20, step: 0.5 },
  waves: { label: '波次', min: 1, max: 10, step: 1 },
  firstDelay: { label: '第一波延遲 s', min: 0, max: 20, step: 0.5 },
  budgetMult: { label: '預算倍率', min: 0.2, max: 5, step: 0.05 },
  lastWaveElites: { label: '最後一波精英', min: 0, max: 5, step: 1 },
  holdTime: { label: '啟動長按 s', min: 0.1, max: 3, step: 0.1 },
};

export const CORES_PANEL: ConfigSchema<CoresConfig> = {
  count: { label: '晶核數量', min: 1, max: 6, step: 1 },
  speedPerCore: { label: '每顆移動速度倍率', min: 0.3, max: 1, step: 0.01 },
  minSpeed: { label: '移動速度下限', min: 0.2, max: 1, step: 0.01 },
  jetPerCore: { label: '每顆噴射倍率', min: 0, max: 1, step: 0.01 },
  depositRadius: { label: '收集器半徑 m', min: 1, max: 10, step: 0.5 },
};

export const ASSASSINATE_PANEL: ConfigSchema<AssassinateConfig> = {
  enemy: { label: '目標敵人', options: { 堡壘: 'bulwark', 織網者: 'weaver', 獵犬: 'hound', 長目: 'longsight' } },
  healthMult: { label: '血量倍率', min: 1, max: 10, step: 0.1 },
  sizeScale: { label: '大小倍率', min: 1, max: 2, step: 0.05 },
  minProgress: { label: '目標房間最早進度', min: 0, max: 1, step: 0.05 },
};

export const REWARD_PANEL: ConfigSchema<RewardConfig> = {
  baseXp: { label: '基礎經驗', min: 0, max: 10000, step: 10 },
  baseCredits: { label: '基礎晶幣', min: 0, max: 20000, step: 10 },
  xpPerKill: { label: '每擊毀經驗', min: 0, max: 200, step: 1 },
  bossXp: { label: 'Boss 經驗', min: 0, max: 10000, step: 10 },
  bossCredits: { label: 'Boss 晶幣', min: 0, max: 20000, step: 10 },
  perRespawnPenalty: { label: '每次重生扣減', min: 0, max: 0.5, step: 0.01 },
  minLifeFactor: { label: '重生扣減下限', min: 0, max: 1, step: 0.01 },
};

export const OBJECTIVE_REWARD_PANEL: ConfigSchema<Record<ObjectiveKind, number>> = {
  exterminate: { label: '殲滅', min: 0, max: 5, step: 0.05 },
  uplink: { label: '上傳防守', min: 0, max: 5, step: 0.05 },
  cores: { label: '回收晶核', min: 0, max: 5, step: 0.05 },
  assassinate: { label: '刺殺精英', min: 0, max: 5, step: 0.05 },
  boss: { label: 'Boss 戰', min: 0, max: 5, step: 0.05 },
};

/** 任務的選擇（任務終端）：生態區、難度階級、主要目標、修飾詞。 */
export interface MissionSelection {
  biome: string;
  difficulty: number;
  objective: ObjectiveKind;
  modifiers: ModifierId[];
}

export const DEFAULT_SELECTION: MissionSelection = { biome: 'skyCity', difficulty: 0, objective: 'exterminate', modifiers: [] };

export function isObjectiveKind(x: unknown): x is ObjectiveKind {
  return typeof x === 'string' && (OBJECTIVE_KINDS as readonly string[]).includes(x);
}

export function isModifierId(x: unknown): x is ModifierId {
  return typeof x === 'string' && (MODIFIER_IDS as readonly string[]).includes(x);
}

/** 修飾詞的獎勵加成總和（相加，例如兩個 +20% = +40%）。 */
export function modifierBonus(mods: readonly ModifierId[], cfg: ModifierConfig = MISSION_FLOW_CONFIG.modifiers): number {
  let b = 0;
  for (const m of new Set(mods)) b += cfg[m].rewardBonus;
  return b;
}

export function cloneSelection(s: Readonly<MissionSelection>): MissionSelection {
  return { biome: s.biome, difficulty: s.difficulty, objective: s.objective, modifiers: [...s.modifiers] };
}

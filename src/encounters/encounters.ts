// 遭遇戰資料表與導演設定（M3-03）：5 場測試遭遇戰（低／中／高三種強度）、導演的節奏設定檔、強度計算與生成規則。
// 全部可在調參面板「遭遇戰」調整（不存檔）。M4-03 的房間模組依預算挑選或組合這些資料。
import type { EncounterDef, EncounterIntensity } from '@/encounters/EncounterDef';

export const ENCOUNTERS: EncounterDef[] = [
  {
    id: 'outpost',
    name: '前哨騷擾',
    description: '低強度：兩波小隊，打完一波有充分的喘息。',
    intensity: 'low',
    budget: 12,
    waves: [
      { composition: { pool: [['sentinel', 3], ['stinger', 2], ['mite', 1]] }, trigger: 'start', value: 0, spawnPoints: ['north', 'center'], method: 'warp', share: 0.55 },
      { composition: { pool: [['hound', 2], ['stinger', 2], ['sentinel', 1]] }, trigger: 'killPercent', value: 0.6, spawnPoints: ['east', 'west'], method: 'warp' },
    ],
    rewards: { source: 'enemy', rolls: 2 },
  },
  {
    id: 'assault',
    name: '突擊波次',
    description: '中強度：步兵開場，計時空投蜂群，最後一波帶織網者與精英。',
    intensity: 'mid',
    budget: 26,
    waves: [
      { composition: { members: [['sentinel', 2]], pool: [['stinger', 2], ['hound', 1], ['mite', 1]] }, trigger: 'start', value: 0, spawnPoints: ['north', 'center'], method: 'warp', share: 0.35 },
      { composition: { pool: [['stinger', 3], ['mite', 2]] }, trigger: 'timer', value: 22, spawnPoints: ['east', 'west'], method: 'pod', share: 0.25 },
      {
        composition: { members: [['weaver', 1]], pool: [['longsight', 1], ['hound', 2], ['sentinel', 2]] },
        trigger: 'killPercent',
        value: 0.7,
        spawnPoints: ['north', 'ledge'],
        method: 'warp',
        share: 0.4,
        elites: 1,
      },
    ],
    rewards: { source: 'elite', rolls: 1 },
  },
  {
    id: 'siege',
    name: '堡壘圍攻',
    description: '高強度（最大規模）：兩座堡壘、四波、空投與精英，壓力上限高、喘息短。',
    intensity: 'high',
    budget: 46,
    waves: [
      { composition: { members: [['bulwark', 1], ['sentinel', 2]], pool: [['stinger', 2], ['mite', 2]] }, trigger: 'start', value: 0, spawnPoints: ['north'], method: 'warp', share: 0.3 },
      { composition: { pool: [['hound', 2], ['stinger', 2], ['mite', 2]] }, trigger: 'timer', value: 18, spawnPoints: ['east', 'west'], method: 'pod', share: 0.2 },
      {
        composition: { members: [['weaver', 1], ['longsight', 1]], pool: [['sentinel', 2], ['hound', 1]] },
        trigger: 'killPercent',
        value: 0.5,
        spawnPoints: ['north', 'ledge'],
        method: 'warp',
        share: 0.25,
        elites: 1,
      },
      {
        composition: { members: [['bulwark', 1]], pool: [['stinger', 2], ['hound', 2], ['mite', 2]] },
        trigger: 'killPercent',
        value: 0.75,
        spawnPoints: [],
        method: 'pod',
        share: 0.25,
        elites: 1,
      },
    ],
    rewards: { source: 'elite', rolls: 2 },
  },
  {
    id: 'swarm',
    name: '蜂蟎潮',
    description: '高強度：每 12 秒一波空投的蜂刺與蟎雷，靠移動拉開距離。',
    intensity: 'high',
    budget: 30,
    waves: [
      { composition: { pool: [['stinger', 3], ['mite', 3]] }, trigger: 'start', value: 0, spawnPoints: ['north', 'east'], method: 'pod', share: 0.3 },
      { composition: { pool: [['stinger', 2], ['mite', 3]] }, trigger: 'timer', value: 12, spawnPoints: ['west', 'north'], method: 'pod', share: 0.3 },
      { composition: { pool: [['stinger', 2], ['mite', 2], ['hound', 1]] }, trigger: 'timer', value: 12, spawnPoints: [], method: 'pod', share: 0.4 },
    ],
    rewards: { source: 'enemy', rolls: 3 },
  },
  {
    id: 'elite-hunt',
    name: '精英獵殺',
    description: '中強度：每波都有精英，練習辨識詞綴與調整打法。',
    intensity: 'mid',
    budget: 20,
    waves: [
      { composition: { members: [['sentinel', 1], ['hound', 1]], pool: [['sentinel', 1], ['stinger', 1]] }, trigger: 'start', value: 0, spawnPoints: ['north', 'center'], method: 'warp', share: 0.5, elites: 1 },
      { composition: { members: [['longsight', 1], ['stinger', 2]], pool: [['hound', 1], ['sentinel', 1]] }, trigger: 'killPercent', value: 0.8, spawnPoints: ['east', 'west'], method: 'warp', elites: 1 },
    ],
    rewards: { source: 'elite', rolls: 1 },
  },
];

export function encounterById(id: string): EncounterDef | null {
  return ENCOUNTERS.find((e) => e.id === id) ?? null;
}

/**
 * 導演的節奏設定檔（依遭遇戰的 intensity）：
 * - pressureCap：同時的壓力上限（場上 + 預警中的威脅值總和；再乘難度表的 pressure）。
 * - 高峰：強度 ≥ peakIntensity 進入高峰，維持 peakHold 秒後進入喘息（停止生成）。
 * - 喘息：至少 minRest 秒且強度 ≤ relaxIntensity（或已經 maxRest 秒）才回到增壓；一波全部擊毀後也進入喘息（至少 waveRest 秒）。
 * - spawnInterval：兩次生成之間的最短間隔（s，實際 × 0.7–1.3）。
 */
export interface DirectorProfile {
  name: string;
  pressureCap: number;
  peakIntensity: number;
  peakHold: number;
  relaxIntensity: number;
  minRest: number;
  maxRest: number;
  waveRest: number;
  spawnInterval: number;
}

export const DIRECTOR_PROFILES: Record<EncounterIntensity, DirectorProfile> = {
  low: { name: '低強度', pressureCap: 7, peakIntensity: 0.7, peakHold: 4, relaxIntensity: 0.25, minRest: 6, maxRest: 14, waveRest: 5, spawnInterval: 1 },
  mid: { name: '中強度', pressureCap: 12, peakIntensity: 0.75, peakHold: 6, relaxIntensity: 0.3, minRest: 4, maxRest: 10, waveRest: 3.5, spawnInterval: 0.55 },
  high: { name: '高強度', pressureCap: 19, peakIntensity: 0.85, peakHold: 9, relaxIntensity: 0.4, minRest: 2.5, maxRest: 7, waveRest: 2, spawnInterval: 0.3 },
};

/**
 * 戰鬥強度（0..1）= 壓力權重 × 壓力 ÷ 上限 + 傷害權重 × 玩家受傷速率 ÷ damageRef + 擊毀權重 × 擊毀速率 ÷ killRef（夾在 0..1），
 * 以上升 riseTime、下降 fallTime 的時間常數平滑。受傷與擊毀速率是時間常數 memory 的指數衰減累計 ÷ memory。
 */
export interface DirectorConfig {
  pressureWeight: number;
  damageWeight: number;
  killWeight: number;
  damageRef: number;
  killRef: number;
  memory: number;
  riseTime: number;
  fallTime: number;
  /** 強度事件（encounter:intensity）的頻率。 */
  intensityHz: number;
  /** 生成被拒絕（沒有安全的生成點、達到活躍上限）時多久後再試（s）。 */
  retryDelay: number;
  /** 分裂子體的威脅值倍率（計入壓力）。 */
  splitThreatMult: number;
}

export const DIRECTOR_CONFIG: DirectorConfig = {
  pressureWeight: 0.65,
  damageWeight: 0.25,
  killWeight: 0.1,
  damageRef: 30,
  killRef: 0.6,
  memory: 2.5,
  riseTime: 0.6,
  fallTime: 2.5,
  intensityHz: 4,
  retryDelay: 0.3,
  splitThreatMult: 0.5,
};

/**
 * 生成規則：生成前 warnTime 秒預警（傳送閃光：地面圈 + 光球；空投艙：地面圈 + 從天而降的光束）；
 * 生成點離玩家水平距離 ≥ minPlayerDistance，且不在玩家視線內（水平視角 viewFovDeg 內且沒有被牆擋住）。
 * 找不到看不見的點時先等待；等了 visibleFallbackTime 秒還是沒有，才允許在玩家看得到、但至少 visibleMinDistance 外的點生成
 * （有預警，公平）。同時預警中的生成最多 maxWarnings 個，彼此至少相隔 minSeparation。
 */
export interface SpawnRules {
  warnTime: number;
  minPlayerDistance: number;
  viewFovDeg: number;
  jitter: number;
  minSeparation: number;
  tries: number;
  maxWarnings: number;
  visibleFallbackTime: number;
  visibleMinDistance: number;
  /** 空投艙光束的高度、傳送光柱的高度（m）與預警外觀的顏色、地面圈半徑（m）。 */
  podHeight: number;
  warpColumnHeight: number;
  /** 光束與光柱的寬度倍率（× 預警外觀的雷射寬度）。 */
  beamWidthMult: number;
  warpColor: number;
  podColor: number;
  markerRadius: number;
}

export const SPAWN_RULES: SpawnRules = {
  warnTime: 1,
  minPlayerDistance: 3,
  viewFovDeg: 110,
  jitter: 2.5,
  minSeparation: 1.6,
  tries: 14,
  maxWarnings: 6,
  visibleFallbackTime: 3,
  visibleMinDistance: 18,
  podHeight: 32,
  warpColumnHeight: 7,
  beamWidthMult: 4,
  warpColor: 0xb46cff,
  podColor: 0x3fe6ff,
  markerRadius: 1.3,
};

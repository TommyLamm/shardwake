// 遭遇戰資料格式（M3-03；M4-03 的房間模組依預算放遭遇戰）。
//
//   EncounterDef = { budget, waves: [{ composition, trigger, value, spawnPoints, method, share?, elites? }], rewards, intensity }
//
// - budget：預算（威脅值；ENEMY_THREAT 是每種敵人的成本，精英再乘 eliteCostMult）。實際預算 = budget × 難度表的 budget 倍率。
// - waves：依序觸發的波次。composition 的 members（固定成員）先扣預算，再用剩下的預算從 pool（[id, 權重]）依權重填滿；
//   share 是這波佔總預算的比例（省略 = 平分剩下的）。elites 是強制精英數量（另外還有難度表的精英比例）。
//   trigger：start（遭遇戰開始後 value 秒）、timer（上一波開始後 value 秒）、killPercent（之前各波的擊毀比例 ≥ value）。
//   spawnPoints：遭遇戰區域（SpawnArea.groups）的生成點群組名稱，空陣列 = 全部；method：warp（傳送閃光）／pod（空投艙）。
// - intensity：導演的節奏設定檔（DIRECTOR_PROFILES 的 low／mid／high：壓力上限、高峰與喘息的長度、生成間隔）。
// - rewards：全部擊毀後在最後擊毀的位置掉落（來源 × 次數）。
import { enemyDefById } from '@/ai/enemies/roster';
import type { DropSource } from '@/loot/LootTables';

export type WaveTrigger = 'start' | 'timer' | 'killPercent';
export const WAVE_TRIGGERS: readonly WaveTrigger[] = ['start', 'timer', 'killPercent'];
export type SpawnMethod = 'warp' | 'pod';
export type EncounterIntensity = 'low' | 'mid' | 'high';
export const ENCOUNTER_INTENSITIES: readonly EncounterIntensity[] = ['low', 'mid', 'high'];

export interface WaveComposition {
  /** 固定成員 [EnemyDef id, 數量]（先扣預算；可以超過預算）。 */
  members?: [string, number][];
  /** 用剩下的預算依權重填滿 [EnemyDef id, 權重]。 */
  pool?: [string, number][];
}

export interface WaveDef {
  composition: WaveComposition;
  trigger: WaveTrigger;
  /** start／timer：秒數；killPercent：0..1。 */
  value: number;
  /** 生成點群組（空陣列 = 全部）。 */
  spawnPoints: string[];
  method: SpawnMethod;
  /** 這波佔總預算的比例（省略 = 平分剩下的）。 */
  share?: number;
  /** 強制精英數量。 */
  elites?: number;
}

export interface EncounterRewards {
  source: DropSource;
  /** 擲幾次掉落。 */
  rolls: number;
}

export interface EncounterDef {
  id: string;
  name: string;
  description: string;
  intensity: EncounterIntensity;
  budget: number;
  waves: WaveDef[];
  rewards: EncounterRewards;
}

/** 每種敵人的威脅值（預算成本與導演的壓力）。 */
export const ENEMY_THREAT: Record<string, number> = {
  stinger: 1,
  mite: 0.7,
  sentinel: 2,
  hound: 2.2,
  longsight: 3,
  weaver: 3.5,
  bulwark: 6,
  'weaver-turret': 1,
  // M5-04a 冷卻核心的變體：與原型相同。
  frostMite: 0.7,
  frostSentinel: 2,
  // M5-04b 熔爐工區的變體：與原型相同。
  slagHound: 2.2,
  slagBulwark: 6,
  // M5-04c 穹頂花園的變體：與原型相同。
  pollenStinger: 1,
  thornHound: 2.2,
};

/** 威脅值（沒有登記的 = 2）。 */
export function enemyThreat(defId: string, table: Readonly<Record<string, number>> = ENEMY_THREAT): number {
  const v = table[defId];
  return v !== undefined && Number.isFinite(v) && v > 0 ? v : 2;
}

/** 檢查遭遇戰資料；回傳錯誤訊息（空陣列 = 合法）。 */
export function validateEncounter(def: Readonly<EncounterDef>, groups?: readonly string[]): string[] {
  const errors: string[] = [];
  if (!def.id) errors.push('缺少 id');
  if (!(def.budget > 0)) errors.push('預算必須 > 0');
  if (def.waves.length === 0) errors.push('至少要有一波');
  let shares = 0;
  def.waves.forEach((w, i) => {
    const tag = `第 ${i + 1} 波`;
    const members = w.composition.members ?? [];
    const pool = w.composition.pool ?? [];
    if (members.length === 0 && pool.length === 0) errors.push(`${tag}沒有成員`);
    for (const [id, n] of members) {
      if (!enemyDefById(id)) errors.push(`${tag}：未知的敵人 ${id}`);
      if (!(n >= 1)) errors.push(`${tag}：${id} 數量 < 1`);
    }
    for (const [id, wt] of pool) {
      if (!enemyDefById(id)) errors.push(`${tag}：未知的敵人 ${id}`);
      if (!(wt > 0)) errors.push(`${tag}：${id} 權重 ≤ 0`);
    }
    if (!WAVE_TRIGGERS.includes(w.trigger)) errors.push(`${tag}：未知的觸發 ${w.trigger}`);
    if (w.trigger === 'killPercent' && !(w.value > 0 && w.value <= 1)) errors.push(`${tag}：擊毀比例必須在 (0, 1]`);
    if ((w.trigger === 'timer' || w.trigger === 'start') && !(w.value >= 0)) errors.push(`${tag}：秒數必須 ≥ 0`);
    if (i === 0 && w.trigger === 'killPercent') errors.push('第 1 波不能用擊毀比例觸發');
    if (w.share !== undefined) {
      if (!(w.share >= 0 && w.share <= 1)) errors.push(`${tag}：預算比例必須在 [0, 1]`);
      shares += w.share;
    }
    if (w.elites !== undefined && !(w.elites >= 0)) errors.push(`${tag}：精英數 < 0`);
    if (groups) for (const g of w.spawnPoints) if (!groups.includes(g)) errors.push(`${tag}：未知的生成點群組 ${g}`);
  });
  if (shares > 1 + 1e-6) errors.push(`預算比例總和 ${shares.toFixed(2)} > 1`);
  if (!(def.rewards.rolls >= 0)) errors.push('獎勵次數 < 0');
  return errors;
}

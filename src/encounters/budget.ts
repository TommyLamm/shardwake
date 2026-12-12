// 遭遇戰預算分配（M3-03）：EncounterDef + 難度 + 種子 → 每一波要生成哪些敵人（含精英與詞綴）。純函式，同樣的輸入 → 同樣的結果。
//
// 每一波：
//   1. 波預算 = 總預算 × 比例（share；沒有指定的平分剩下的比例）；總預算 = budget × 難度表的 budget 倍率。
//   2. 固定成員（members）先加入並扣預算（可以超過）。
//   3. 用剩下的預算從 pool 依權重填滿（只挑付得起的種類；一波至少一個敵人）。
//   4. 精英：先把強制的精英數（elites）升級，再對其他可當精英的敵人以難度表的精英比例擲骰；
//      升級的額外成本（威脅 × (eliteCostMult − 1)）超出預算時，移除 pool 填入的最便宜敵人來付（固定成員與精英不移除）；
//      強制精英一定升級（付不起也一樣）、擲骰中的付不起就不升級。詞綴數在難度表的 eliteAffixMin–Max 之間。
import { difficultyTier, ENEMY_DIFFICULTY, type EnemyDifficultyConfig } from '@/ai/difficulty';
import { enemyDefById } from '@/ai/enemies/roster';
import { Rng } from '@/core/Rng';
import { ELITE_AFFIXES, ELITE_CONFIG, eliteCostMult, eliteEligible, rollEliteAffixes, type EliteAffixDef, type EliteAffixId, type EliteConfig } from '@/elites/EliteAffixes';
import { ENEMY_THREAT, enemyThreat, type EncounterDef, type WaveDef } from '@/encounters/EncounterDef';

export interface PlannedSpawn {
  defId: string;
  /** 精英詞綴（null = 一般敵人）。 */
  elite: EliteAffixId[] | null;
  /** 預算成本（威脅值；精英已乘倍率）。 */
  cost: number;
  /** 來源：members（固定）或 pool（填入）。 */
  from: 'members' | 'pool';
}

export interface PlannedWave {
  index: number;
  def: WaveDef;
  budget: number;
  cost: number;
  spawns: PlannedSpawn[];
}

export interface EncounterPlan {
  def: EncounterDef;
  difficulty: number;
  seed: number;
  /** 總預算（已乘難度倍率）。 */
  budget: number;
  waves: PlannedWave[];
  totalCost: number;
  enemies: number;
  elites: number;
}

export interface PlanOptions {
  difficulty?: Readonly<EnemyDifficultyConfig>;
  threat?: Readonly<Record<string, number>>;
  elite?: Readonly<EliteConfig>;
  affixes?: Readonly<Record<EliteAffixId, EliteAffixDef>>;
}

/** 各波的預算比例（指定的照用；沒有指定的平分剩下的；總和 > 1 時等比縮小）。 */
export function waveShares(waves: readonly Pick<WaveDef, 'share'>[]): number[] {
  let fixed = 0;
  let free = 0;
  for (const w of waves) {
    if (w.share !== undefined && Number.isFinite(w.share)) fixed += Math.max(0, w.share);
    else free++;
  }
  const rest = Math.max(0, 1 - fixed);
  const out = waves.map((w) => (w.share !== undefined && Number.isFinite(w.share) ? Math.max(0, w.share) : free > 0 ? rest / free : 0));
  const sum = out.reduce((a, b) => a + b, 0);
  return sum > 1 + 1e-9 ? out.map((v) => v / sum) : out;
}

export function planEncounter(def: Readonly<EncounterDef>, difficulty: number, seed: number, opts: PlanOptions = {}): EncounterPlan {
  const tiers = opts.difficulty ?? ENEMY_DIFFICULTY;
  const threatTable = opts.threat ?? ENEMY_THREAT;
  const eliteCfg = opts.elite ?? ELITE_CONFIG;
  const affixTable = opts.affixes ?? ELITE_AFFIXES;
  const tier = difficultyTier(difficulty, tiers);
  const rng = new Rng(seed >>> 0);
  const budget = Math.max(0, def.budget * (tier?.budget ?? 1));
  const shares = waveShares(def.waves);
  const waves: PlannedWave[] = [];
  let totalCost = 0;
  let enemies = 0;
  let elites = 0;
  def.waves.forEach((w, index) => {
    const wb = budget * shares[index]!;
    const spawns: PlannedSpawn[] = [];
    let spent = 0;
    for (const [id, n] of w.composition.members ?? []) {
      if (!enemyDefById(id)) continue;
      const c = enemyThreat(id, threatTable);
      for (let i = 0; i < Math.floor(n); i++) {
        spawns.push({ defId: id, elite: null, cost: c, from: 'members' });
        spent += c;
      }
    }
    const pool = (w.composition.pool ?? []).filter(([id, wt]) => enemyDefById(id) && wt > 0);
    for (let guard = 0; guard < 200; guard++) {
      const left = wb - spent;
      const affordable = pool.filter(([id]) => enemyThreat(id, threatTable) <= left + 1e-6);
      if (affordable.length === 0) break;
      const pick = rng.weighted(affordable, ([, wt]) => wt);
      if (!pick) break;
      const c = enemyThreat(pick[0], threatTable);
      spawns.push({ defId: pick[0], elite: null, cost: c, from: 'pool' });
      spent += c;
    }
    if (spawns.length === 0 && pool.length > 0) {
      // 預算太小：至少放最便宜的一個。
      const cheapest = pool.reduce((a, b) => (enemyThreat(b[0], threatTable) < enemyThreat(a[0], threatTable) ? b : a));
      const c = enemyThreat(cheapest[0], threatTable);
      spawns.push({ defId: cheapest[0], elite: null, cost: c, from: 'pool' });
      spent += c;
    }
    // 精英。
    const eligible = spawns.filter((sp) => {
      const d = enemyDefById(sp.defId);
      return d !== null && eliteEligible(d, eliteCfg);
    });
    rng.shuffle(eligible);
    const forced = Math.max(0, Math.floor(w.elites ?? 0));
    const chance = Math.max(0, tier?.eliteChance ?? 0);
    const aMin = Math.max(1, Math.min(3, Math.round(tier?.eliteAffixMin ?? 1)));
    const aMax = Math.max(aMin, Math.min(3, Math.round(tier?.eliteAffixMax ?? 1)));
    let forcedLeft = forced;
    for (const s of eligible) {
      if (!spawns.includes(s)) continue; // 已被移除（付成本）
      const isForced = forcedLeft > 0;
      if (!isForced && !(rng.float() < chance)) continue;
      const d = enemyDefById(s.defId)!;
      const count = rng.int(aMin, aMax);
      const affixes = rollEliteAffixes(rng, d, count, affixTable);
      if (affixes.length === 0) continue;
      const base = enemyThreat(s.defId, threatTable);
      const cost = base * eliteCostMult(affixes.length, eliteCfg);
      const extra = cost - s.cost;
      if (spent + extra > wb + 1e-6) {
        // 移除最便宜的 pool 敵人來付（不移除自己、固定成員與精英）。
        const removable = spawns.filter((o) => o !== s && o.from === 'pool' && o.elite === null).sort((a, b) => a.cost - b.cost);
        let canFree = 0;
        for (const o of removable) canFree += o.cost;
        if (!isForced && spent + extra - canFree > wb + 1e-6) continue;
        for (const o of removable) {
          if (spent + extra <= wb + 1e-6) break;
          spawns.splice(spawns.indexOf(o), 1);
          spent -= o.cost;
        }
      }
      s.elite = affixes;
      s.cost = cost;
      spent += extra;
      if (isForced) forcedLeft--;
    }
    const nElites = spawns.filter((s) => s.elite).length;
    waves.push({ index, def: w, budget: wb, cost: spent, spawns });
    totalCost += spent;
    enemies += spawns.length;
    elites += nElites;
  });
  return { def: def as EncounterDef, difficulty, seed: seed >>> 0, budget, waves, totalCost, enemies, elites };
}

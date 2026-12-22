// 終局的平衡表（M5-03）：難度、深潛、經濟。以實際的資料表計算期望值；純函式，不用亂數與時間。
// 假設集中在 ENDGAME_MODEL，用來比較各難度，不是實戰預測（實際通關時間要真人試玩）。
import { ENEMY_DIFFICULTY, difficultyTier } from '@/ai/difficulty';
import { estimateBossClearTime } from '@/boss/balance';
import { BIOME_BOSSES } from '@/boss/bosses';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { CRAFT_CONFIG } from '@/crafting/config';
import { craftCost, enhanceCap, type CraftCost, type CraftRequest } from '@/crafting/craft';
import { DELVE_MODIFIERS, ENDGAME_CONFIG } from '@/endgame/config';
import { delveShards, layerCurve } from '@/endgame/Delve';
import type { GearItem } from '@/gear/ModuleItem';
import { sellPrice } from '@/hub/Vendor';
import { salvageShards } from '@/inventory/InventoryConfig';
import { DROP_CONFIG, dropRarityWeights, weightShares, type DropCount, type DropSource } from '@/loot/LootTables';
import { LOOT_CONFIG, clampLevel, levelScale } from '@/loot/tables/config';
import { RARITY_IDS, type RarityId } from '@/loot/tables/rarity';
import { estimateReward } from '@/missions/flow/rewards';
import { buildRanks, evaluateBuild } from '@/progression/balance';

export const ENDGAME_MODEL = {
  /** 掉落的基準等級（TRAINING_LOOT_CONFIG.level）。 */
  baseLevel: 10,
  /** 一場任務的擊毀數、寶箱數與每小時場數（12 分鐘一場，含往返與整理）。 */
  kills: 30,
  chests: 3,
  missionsPerHour: 5,
  /** 比較擊殺時間用的技能配點與等級。 */
  tree: 'guns' as const,
  level: 30,
};

const table = (head: readonly string[], rows: readonly (readonly (string | number)[])[]): string =>
  [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

export interface DifficultyRow {
  index: number;
  itemLevel: number;
  /** 同級（傷害只看物品等級）與上一級裝備的擊殺時間倍率（難度 1 = 1）。 */
  onLevel: number;
  underLevel: number;
  /** 槍械樹滿級、同級裝備時擊毀一個步兵的時間（s）。 */
  ttk: number;
  /** 科技樹滿級的存活時間（s；progression/balance.ts 的交火模型：4 個步兵、暴露與掩護交替，不含模組與手雷超載）。 */
  survive: number;
}

/** 物品等級對武器傷害的倍率（相對於難度 1 的掉落）。 */
const power = (index: number): number => {
  const m = ENDGAME_MODEL;
  return levelScale(clampLevel(m.baseLevel + (difficultyTier(index)?.levelBonus ?? 0), LOOT_CONFIG), LOOT_CONFIG) / levelScale(m.baseLevel, LOOT_CONFIG);
};

export function difficultyRows(): DifficultyRow[] {
  const ranks = buildRanks(ENDGAME_MODEL.tree, ENDGAME_MODEL.level);
  return ENEMY_DIFFICULTY.tiers.map((tier, index) => ({
    index,
    itemLevel: clampLevel(ENDGAME_MODEL.baseLevel + tier.levelBonus, LOOT_CONFIG),
    onLevel: tier.health / power(index),
    underLevel: tier.health / power(Math.max(0, index - 1)),
    ttk: evaluateBuild(ranks, index).ttk / power(index),
    survive: evaluateBuild(buildRanks('tech', ENDGAME_MODEL.level), index).survival,
  }));
}

export function difficultyMarkdown(): string {
  return table(
    ['難度', '血量', '傷害', '物品等級', '精英比例', '敵量／同時上限', '獎勵', '同級裝備擊殺時間', '上一級裝備', '步兵 TTK（s）', '存活（s）'],
    difficultyRows().map((r) => {
      const t = ENEMY_DIFFICULTY.tiers[r.index]!;
      const reward = estimateReward({ biome: 'skyCity', difficulty: r.index, objective: 'exterminate', modifiers: [] }, ENDGAME_MODEL.kills);
      return [`${r.index + 1} ${t.name}`, `×${t.health}`, `×${t.damage}`, r.itemLevel, `${Math.round(t.eliteChance * 100)}%`, `×${t.budget}／×${t.pressure}`, `×${reward.difficultyMult}`, `×${r.onLevel.toFixed(2)}`, `×${r.underLevel.toFixed(2)}`, r.ttk.toFixed(2), r.survive.toFixed(1)];
    }),
  );
}

/** 深潛各層的倍率（層數沒有上限；最後一列是極限）。 */
export function delveMarkdown(layers: readonly number[] = [1, 2, 3, 5, 10, 20, 50, 100, 1000]): string {
  const c = ENDGAME_CONFIG.delve;
  const row = (label: string | number, f: (gain: number) => number, mods: number, shards: string | number): (string | number)[] => [label, `×${f(c.healthGain).toFixed(2)}`, `×${f(c.bossHealthGain).toFixed(2)}`, `×${f(c.damageGain).toFixed(2)}`, `×${f(c.rewardGain).toFixed(2)}`, mods, shards];
  const max = Math.min(c.maxModifiers, DELVE_MODIFIERS.length);
  return table(
    ['層', '血量', 'Boss 血量', '傷害', '獎勵', '修飾詞', '碎片（難度 4）'],
    [...layers.map((n) => row(n, (g) => layerCurve(n, g, c.half), Math.min(max, n - 1), delveShards(enhanceCap(4), n))), row('極限', (g) => 1 + g, max, '—')],
  );
}

// ── Boss 通關時間 ──

export interface BossTimeRow {
  index: number;
  /** 估計時間（分，含演出）：等級 10、上一級、同級的稀有裝備（不配點），同級裝備 + 槍械樹滿級。 */
  base: number;
  under: number;
  onLevel: number;
  skilled: number;
  /** 深潛第 10 層與極限（同級裝備、不配點），以及極限 + 槍械樹。 */
  delve10: number;
  delveMax: number;
  delveMaxSkilled: number;
}

/** 守門者的通關時間（M3-04 的模型：參考裝備等級 10 稀有、持續 DPS 240；裝備等級與技能換算成 DPS 倍率）。 */
export function bossTimeRows(): BossTimeRow[] {
  const top = ENEMY_DIFFICULTY.tiers.length - 1;
  const skill = evaluateBuild(buildRanks(null, 1), top).ttk / evaluateBuild(buildRanks(ENDGAME_MODEL.tree, ENDGAME_MODEL.level), top).ttk;
  const c = ENDGAME_CONFIG.delve;
  return ENEMY_DIFFICULTY.tiers.map((tier, index) => {
    const min = (layerMult: number, dps: number): number => estimateBossClearTime(GATEKEEPER, tier.health * layerMult, dps).total / 60;
    const p = power(index);
    return {
      index,
      base: min(1, 1),
      under: min(1, power(Math.max(0, index - 1))),
      onLevel: min(1, p),
      skilled: min(1, p * skill),
      delve10: min(layerCurve(10, c.bossHealthGain, c.half), p),
      delveMax: min(1 + c.bossHealthGain, p),
      delveMaxSkilled: min(1 + c.bossHealthGain, p * skill),
    };
  });
}

export function bossMarkdown(): string {
  const f = (v: number): string => v.toFixed(1);
  return table(
    ['難度', '等級 10 裝備', '上一級裝備', '同級裝備', '同級＋槍械樹滿級', '深潛 10 層（同級）', '深潛極限（同級）', '深潛極限（同級＋槍械樹）'],
    bossTimeRows().map((r) => [`${r.index + 1} ${ENEMY_DIFFICULTY.tiers[r.index]!.name}`, f(r.base), f(r.under), f(r.onLevel), f(r.skilled), f(r.delve10), f(r.delveMax), f(r.delveMaxSkilled)]),
  );
}

export interface BossCompareRow {
  biome: string;
  boss: string;
  /** 最高難度的估計時間（分，含演出）：同級、上一級裝備（不配點），以及深潛極限時的同一組。 */
  onLevel: number;
  under: number;
  delveMax: number;
  delveMaxUnder: number;
}

/** 各生態區的 Boss 在最高難度的通關時間（同一個模型，各 Boss 用自己的血量、階段與輸出比例）。 */
export function bossCompareRows(): BossCompareRow[] {
  const top = ENEMY_DIFFICULTY.tiers.length - 1;
  const health = ENEMY_DIFFICULTY.tiers[top]!.health;
  const limit = 1 + ENDGAME_CONFIG.delve.bossHealthGain;
  return Object.entries(BIOME_BOSSES).map(([biome, def]) => {
    const min = (layerMult: number, index: number): number => estimateBossClearTime(def, health * layerMult, power(index)).total / 60;
    return { biome, boss: def.name, onLevel: min(1, top), under: min(1, top - 1), delveMax: min(limit, top), delveMaxUnder: min(limit, top - 1) };
  });
}

export function bossCompareMarkdown(): string {
  const f = (v: number): string => v.toFixed(1);
  return table(
    ['Boss（難度 10）', '同級裝備', '上一級裝備', '深潛極限（同級）', '深潛極限（上一級）'],
    bossCompareRows().map((r) => [r.boss, f(r.onLevel), f(r.under), f(r.delveMax), f(r.delveMaxUnder)]),
  );
}

// ── 經濟 ──

const expected = (c: Readonly<DropCount>): number => (Math.max(0, Math.min(1, c.chance)) * (Math.floor(c.min) + Math.floor(c.max))) / 2;

export interface IncomeRow {
  index: number;
  /** 每小時：任務獎勵的晶幣、拾取的晶幣、全部賣掉的晶幣、全部分解的碎片（賣與分解二選一）。 */
  reward: number;
  pickup: number;
  sell: number;
  salvage: number;
  /** 每小時掉落的武器與模組件數。 */
  items: number;
}

/** 一次掉落（來源、物品等級、難度）的期望值：拾取的晶幣、全部賣掉的晶幣、全部分解的碎片、件數。level 不含來源的等級加成。 */
export function dropValue(source: DropSource, level: number, difficulty: number): { pickup: number; sell: number; salvage: number; items: number } {
  const src = DROP_CONFIG.sources[source];
  const out = { pickup: expected(src.credits) * src.creditValue * (1 + DROP_CONFIG.creditGrowth * (level - 1)), sell: 0, salvage: 0, items: 0 };
  const itemLevel = clampLevel(level + src.levelBonus, LOOT_CONFIG);
  const shares = weightShares(dropRarityWeights(src, difficulty, 0));
  for (const [kind, count] of [['weapon', expected(src.weapons)], ['module', expected(src.modules)]] as const) {
    out.items += count;
    for (const r of RARITY_IDS) {
      // 模組沒有原型稀有度（生成時改為傳說）。
      const rarity: RarityId = kind === 'module' && r === 'prototype' ? 'legendary' : r;
      out.sell += count * shares[r] * sellPrice({ kind, rarity, itemLevel });
      out.salvage += count * shares[r] * salvageShards(rarity, itemLevel);
    }
  }
  return out;
}

/** 一場任務的擊毀數（含精英）、精英數與寶箱擲骰次數。 */
export interface MissionCounts {
  kills: number;
  elites: number;
  chests: number;
}

/** 某個難度每小時的收入期望值（沒有修飾詞、沒有重生、殲滅任務）。counts 省略時用 ENDGAME_MODEL 的保守假設。 */
export function incomeRow(index: number, counts?: Readonly<MissionCounts>): IncomeRow {
  const m = ENDGAME_MODEL;
  const tier = difficultyTier(index)!;
  const c = counts ?? { kills: m.kills, elites: m.kills * tier.eliteChance, chests: m.chests };
  const reward = estimateReward({ biome: 'skyCity', difficulty: index, objective: 'exterminate', modifiers: [] }, c.kills).credits;
  const times: Record<DropSource, number> = { enemy: c.kills - c.elites, elite: c.elites, boss: GATEKEEPER.loot.rolls, chest: c.chests };
  const level = clampLevel(m.baseLevel + tier.levelBonus, LOOT_CONFIG);
  const sum = { pickup: 0, sell: 0, salvage: 0, items: 0 };
  for (const [id, n] of Object.entries(times) as [DropSource, number][]) {
    const v = dropValue(id, level, index);
    for (const k of ['pickup', 'sell', 'salvage', 'items'] as const) sum[k] += n * v[k];
  }
  const h = m.missionsPerHour;
  return { index, reward: reward * h, pickup: sum.pickup * h, sell: sum.sell * h, salvage: sum.salvage * h, items: sum.items * h };
}
export function incomeMarkdown(): string {
  const n = (v: number): string => String(Math.round(v));
  return table(
    ['難度', '任務獎勵（晶幣／時）', '拾取（晶幣／時）', '掉落（件／時）', '全部賣出（晶幣／時）', '或全部分解（碎片／時）'],
    ENEMY_DIFFICULTY.tiers.map((t, i) => {
      const r = incomeRow(i);
      return [`${i + 1} ${t.name}`, n(r.reward), n(r.pickup), n(r.items), n(r.sell), n(r.salvage)];
    }),
  );
}

/** 費用估算用的物品（費用只看稀有度、等級、種類與次數）。 */
const sample = (rarity: RarityId, itemLevel: number, crafts = 0): GearItem => ({ kind: 'weapon', rarity, itemLevel, crafts, affixes: [] }) as unknown as GearItem;

export function sampleCost(rarity: RarityId, itemLevel: number, req: CraftRequest, crafts = 0): CraftCost {
  return craftCost(sample(rarity, itemLevel, crafts), req, CRAFT_CONFIG);
}

/** 製作費用（晶幣／碎片）：各稀有度在 Lv 10、20、50。 */
export function craftMarkdown(levels: readonly number[] = [10, 20, 50]): string {
  const f = (c: CraftCost): string => `${c.credits}／${c.shards}`;
  const rows: string[][] = [];
  for (const [rarity, name] of [['uncommon', '精良'], ['rare', '稀有'], ['epic', '史詩'], ['legendary', '傳說'], ['prototype', '原型']] as const) {
    for (const lv of levels) {
      const no = rarity === 'prototype';
      rows.push([
        `${name} Lv ${lv}`,
        no ? '—' : f(sampleCost(rarity, lv, { op: 'reroll', slot: 0 })),
        no ? '—' : f(sampleCost(rarity, lv, { op: 'reroll', slot: 0 }, 5)),
        no ? '—' : f(sampleCost(rarity, lv, { op: 'infuse', element: 'arc' })),
        lv >= LOOT_CONFIG.maxLevel ? '—' : f(sampleCost(rarity, lv, { op: 'enhance', levels: 1 })),
        String(sellPrice(sample(rarity, lv))),
      ]);
    }
  }
  return table(['物品', '重鑄（第 1 次）', '重鑄（第 6 次）', '注入（第 1 次）', '強化 +1 級', '賣價'], rows);
}

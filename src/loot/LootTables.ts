// 掉落表（M2-03）：依來源（一般敵人、精英、Boss、寶箱）、等級、難度決定掉落數量與稀有度權重，加上保底機制。
//
// - 純資料（DROP_CONFIG）+ 純函式（rollDrops）：給定亂數與保底狀態，結果可重現；調參面板「掉落/掉落表」可調。
// - 稀有度權重 = RARITIES 的基礎權重 × 來源倍率 × 難度倍率（(1 + difficultyRarityBoost × 難度)^稀有度階級）× 保底倍率。
// - 保底（PityState）：每把武器擲一次稀有度；連續 softStart 次沒有史詩以上時，史詩以上的權重每次再乘 (1 + softStep × 超過次數)；
//   連續 hardCap − 1 次都沒有時，下一把必定是史詩以上。抽到史詩以上就歸零。只有 countsForPity 的來源計入（Boss 的保證不計）。
// - 武器的種子由同一個亂數產生（每把不同），等級 = 來源等級 + 來源加成 ± levelVariance（夾在物品等級範圍內）。
// - 裝備模組（M2-06）：modules 數量，稀有度用同一組權重（保底次數視為 0、不更新保底），種子交給模組生成器。
// - 彈藥依「需求」挑池子：weight × (目前持有的武器有用到 ? 1 : unusedPoolWeight) × (needFloor + 1 − 填滿比例)。
// 命名：生成器的資料表集合已叫 LootTables（WeaponGenerator.ts），掉落表的型別與常數用 Drop* 前綴；檔名照計畫為 LootTables.ts。
import type { Rng } from '@/core/Rng';
import { clampLevel, LOOT_CONFIG, type LootConfig } from '@/loot/tables/config';
import { RARITIES, RARITY_IDS, type RarityDef, type RarityId } from '@/loot/tables/rarity';
import { AMMO_POOL_IDS, type AmmoPoolId } from '@/weapons/AmmoPools';

export type DropSource = 'enemy' | 'elite' | 'boss' | 'chest';
export const DROP_SOURCES: readonly DropSource[] = ['enemy', 'elite', 'boss', 'chest'];

/** 數量：以 chance 的機率掉 min..max 個（含兩端），否則 0。 */
export interface DropCount {
  chance: number;
  min: number;
  max: number;
}

export interface DropSourceDef {
  name: string;
  weapons: DropCount;
  /** 稀有度權重倍率（乘在稀有度的基礎權重上）。 */
  rarityMult: Record<RarityId, number>;
  /** 物品等級加成（Boss 掉的比較高）。 */
  levelBonus: number;
  /** 保證至少一把達到這個稀有度階級（0 = 不保證；3 = 史詩）。 */
  guaranteeTier: number;
  /** 是否計入保底。 */
  countsForPity: boolean;
  /** 彈藥盒數量。 */
  ammo: DropCount;
  /** 晶幣堆數與每堆基礎面額（再乘等級倍率）。 */
  credits: DropCount;
  creditValue: number;
  /** 修復球數量。 */
  orbs: DropCount;
  /** 裝備模組數量（M2-06；稀有度用同一組權重，不計入保底）。 */
  modules: DropCount;
}

export interface PityConfig {
  /** 「史詩以上」的稀有度階級。 */
  minTier: number;
  /** 連續幾次沒有史詩以上後開始提高機率。 */
  softStart: number;
  /** 每多一次，史詩以上的權重倍率增加多少。 */
  softStep: number;
  /** 連續 hardCap − 1 次都沒有時，下一把必定史詩以上（0 = 不設上限）。 */
  hardCap: number;
}

export interface DropConfig {
  sources: Record<DropSource, DropSourceDef>;
  pity: PityConfig;
  /** 難度每一階，稀有度階級 t 的權重乘 (1 + boost × 難度)^t。 */
  difficultyRarityBoost: number;
  /** M5-03：超過 difficultySoftFrom 的階數只算 difficultySoftScale（難度 1–4 的掉落完全不變，難度 10 的傳說與原型不會氾濫）。 */
  difficultySoftFrom: number;
  difficultySoftScale: number;
  /** 物品等級的隨機偏移 ±levelVariance。 */
  levelVariance: number;
  /** 晶幣的等級成長：面額 × (1 + creditGrowth × (等級 − 1))。 */
  creditGrowth: number;
  /** 彈藥需求權重：沒有武器用到的池子的權重倍率、需求的底數。 */
  unusedPoolWeight: number;
  needFloor: number;
}

const mult = (common: number, uncommon: number, rare: number, epic: number, legendary: number, prototype: number): Record<RarityId, number> => ({
  common,
  uncommon,
  rare,
  epic,
  legendary,
  prototype,
});

export const DROP_CONFIG: DropConfig = {
  sources: {
    enemy: {
      name: '一般敵人',
      weapons: { chance: 0.3, min: 1, max: 1 },
      rarityMult: mult(1, 1, 1, 1, 1, 1),
      levelBonus: 0,
      guaranteeTier: 0,
      countsForPity: true,
      ammo: { chance: 0.55, min: 1, max: 1 },
      credits: { chance: 0.65, min: 1, max: 2 },
      creditValue: 6,
      orbs: { chance: 0.12, min: 1, max: 1 },
      modules: { chance: 0.1, min: 1, max: 1 },
    },
    elite: {
      name: '精英',
      weapons: { chance: 1, min: 1, max: 2 },
      rarityMult: mult(0.6, 1.1, 1.6, 2.2, 2.5, 2.5),
      levelBonus: 1,
      guaranteeTier: 0,
      countsForPity: true,
      ammo: { chance: 1, min: 1, max: 2 },
      credits: { chance: 1, min: 2, max: 4 },
      creditValue: 10,
      orbs: { chance: 0.5, min: 1, max: 1 },
      modules: { chance: 0.4, min: 1, max: 1 },
    },
    boss: {
      name: 'Boss',
      weapons: { chance: 1, min: 3, max: 5 },
      rarityMult: mult(0.3, 0.8, 1.8, 3, 4, 4),
      levelBonus: 2,
      guaranteeTier: 3,
      countsForPity: false,
      ammo: { chance: 1, min: 3, max: 4 },
      credits: { chance: 1, min: 5, max: 8 },
      creditValue: 18,
      orbs: { chance: 1, min: 2, max: 3 },
      modules: { chance: 1, min: 1, max: 2 },
    },
    chest: {
      name: '寶箱',
      weapons: { chance: 1, min: 1, max: 2 },
      rarityMult: mult(0.7, 1.2, 1.5, 1.8, 2, 2),
      levelBonus: 0,
      guaranteeTier: 0,
      countsForPity: true,
      ammo: { chance: 1, min: 2, max: 3 },
      credits: { chance: 1, min: 2, max: 4 },
      creditValue: 8,
      orbs: { chance: 0.4, min: 1, max: 1 },
      modules: { chance: 0.5, min: 1, max: 1 },
    },
  },
  pity: { minTier: 3, softStart: 12, softStep: 0.35, hardCap: 40 },
  difficultyRarityBoost: 0.12,
  difficultySoftFrom: 3,
  difficultySoftScale: 0.5,
  levelVariance: 1,
  creditGrowth: 0.12,
  unusedPoolWeight: 0.25,
  needFloor: 0.35,
};

/** 保底狀態（M2-04 起保存在存檔的 loot.pity）。 */
export interface PityState {
  /** 連續沒有史詩以上的武器數。 */
  misses: number;
}

export function createPityState(): PityState {
  return { misses: 0 };
}

export interface DropContext {
  /** 來源等級（敵人等級、任務等級）。 */
  level: number;
  /** 難度階級（0 = 一般；M5-03）。 */
  difficulty?: number;
  /** 各備彈池的需求：回傳 0..1 的填滿比例與是否有武器使用（省略 = 平均）。 */
  ammoNeed?: (pool: AmmoPoolId) => { fill: number; used: boolean };
}

export interface WeaponDrop {
  rarity: RarityId;
  level: number;
  seed: number;
}

export interface DropRoll {
  weapons: WeaponDrop[];
  ammo: AmmoPoolId[];
  /** 每堆晶幣的面額。 */
  credits: number[];
  orbs: number;
  /** 裝備模組（M2-06；欄位由模組生成器依種子決定）。 */
  modules: WeaponDrop[];
}

/** 依數量規則擲骰。 */
export function rollCount(rng: Rng, c: Readonly<DropCount>): number {
  if (!(c.chance > 0) || rng.float() >= c.chance) return 0;
  const lo = Math.max(0, Math.floor(Math.min(c.min, c.max)));
  const hi = Math.max(lo, Math.floor(Math.max(c.min, c.max)));
  return rng.int(lo, hi);
}

/** 保底倍率（史詩以上的權重倍率；1 = 沒有加成）。 */
export function pityMultiplier(misses: number, p: Readonly<PityConfig>): number {
  if (!(p.softStart >= 0) || misses < p.softStart) return 1;
  return 1 + Math.max(0, p.softStep) * (misses - p.softStart + 1);
}

/** 是否觸發硬保底（下一把必定史詩以上）。 */
export function pityForced(misses: number, p: Readonly<PityConfig>): boolean {
  return p.hardCap > 0 && misses + 1 >= p.hardCap;
}

/** 稀有度加成用的有效階數（超過 difficultySoftFrom 的部分打折）。 */
export function softDifficulty(diff: number, cfg: Readonly<Pick<DropConfig, 'difficultySoftFrom' | 'difficultySoftScale'>> = DROP_CONFIG): number {
  const from = cfg.difficultySoftFrom ?? Infinity;
  return diff <= from ? diff : from + (diff - from) * Math.max(0, cfg.difficultySoftScale ?? 1);
}

/** 某來源在某難度、保底狀態下的稀有度權重。 */
export function dropRarityWeights(
  source: Readonly<DropSourceDef>,
  difficulty: number,
  misses: number,
  cfg: Readonly<DropConfig> = DROP_CONFIG,
  rarities: Readonly<Record<RarityId, RarityDef>> = RARITIES,
  minTier = 0,
): Record<RarityId, number> {
  const out = {} as Record<RarityId, number>;
  const diff = Math.max(0, Number.isFinite(difficulty) ? difficulty : 0);
  const dBase = 1 + Math.max(0, cfg.difficultyRarityBoost) * softDifficulty(diff, cfg);
  const forced = pityForced(misses, cfg.pity);
  const pm = pityMultiplier(misses, cfg.pity);
  for (const id of RARITY_IDS) {
    const r = rarities[id];
    let w = Math.max(0, r.weight) * Math.max(0, source.rarityMult[id] ?? 1) * dBase ** r.tier;
    if (r.tier >= cfg.pity.minTier) w *= pm;
    else if (forced && source.countsForPity) w = 0;
    if (r.tier < minTier) w = 0;
    out[id] = Number.isFinite(w) ? w : 0;
  }
  return out;
}

/** 依權重表挑一個稀有度。 */
export function pickRarity(rng: Rng, weights: Readonly<Record<RarityId, number>>): RarityId {
  return rng.weighted(RARITY_IDS, (id) => weights[id]) ?? 'common';
}

/** 稀有度權重的比例（測試與面板用）。 */
export function weightShares(weights: Readonly<Record<RarityId, number>>): Record<RarityId, number> {
  const total = RARITY_IDS.reduce((s, id) => s + Math.max(0, weights[id]), 0);
  const out = {} as Record<RarityId, number>;
  for (const id of RARITY_IDS) out[id] = total > 0 ? Math.max(0, weights[id]) / total : 0;
  return out;
}

/** 擲一把武器的稀有度並更新保底狀態。 */
export function rollWeaponRarity(
  rng: Rng,
  source: Readonly<DropSourceDef>,
  difficulty: number,
  pity: PityState,
  cfg: Readonly<DropConfig> = DROP_CONFIG,
  rarities: Readonly<Record<RarityId, RarityDef>> = RARITIES,
  minTier = 0,
): RarityId {
  const misses = source.countsForPity ? pity.misses : 0;
  const rarity = pickRarity(rng, dropRarityWeights(source, difficulty, misses, cfg, rarities, minTier));
  if (source.countsForPity) pity.misses = rarities[rarity].tier >= cfg.pity.minTier ? 0 : pity.misses + 1;
  return rarity;
}

/** 擲一次掉落（同亂數狀態、同保底狀態 → 同結果）。 */
export function rollDrops(
  sourceId: DropSource,
  ctx: Readonly<DropContext>,
  rng: Rng,
  pity: PityState,
  cfg: Readonly<DropConfig> = DROP_CONFIG,
  rarities: Readonly<Record<RarityId, RarityDef>> = RARITIES,
  lootCfg: Readonly<LootConfig> = LOOT_CONFIG,
): DropRoll {
  const source = cfg.sources[sourceId];
  const difficulty = ctx.difficulty ?? 0;
  const out: DropRoll = { weapons: [], ammo: [], credits: [], orbs: 0, modules: [] };
  const nWeapons = rollCount(rng, source.weapons);
  const variance = Math.max(0, Math.floor(cfg.levelVariance));
  for (let i = 0; i < nWeapons; i++) {
    const rarity = rollWeaponRarity(rng, source, difficulty, pity, cfg, rarities);
    const level = clampLevel(ctx.level + source.levelBonus + (variance > 0 ? rng.int(-variance, variance) : 0), lootCfg);
    out.weapons.push({ rarity, level, seed: rng.nextUint32() });
  }
  // 保證：沒有任何一把達到 guaranteeTier 時，把最後一把改擲在 guaranteeTier 以上（不計入保底）。
  if (source.guaranteeTier > 0 && out.weapons.length > 0 && !out.weapons.some((w) => rarities[w.rarity].tier >= source.guaranteeTier)) {
    const last = out.weapons[out.weapons.length - 1]!;
    last.rarity = pickRarity(rng, dropRarityWeights(source, difficulty, 0, cfg, rarities, source.guaranteeTier));
  }
  const nAmmo = rollCount(rng, source.ammo);
  for (let i = 0; i < nAmmo; i++) {
    out.ammo.push(
      rng.weighted(AMMO_POOL_IDS, (pool) => {
        const need = ctx.ammoNeed?.(pool);
        if (!need) return 1;
        const fill = Math.min(1, Math.max(0, need.fill));
        return (need.used ? 1 : cfg.unusedPoolWeight) * (cfg.needFloor + 1 - fill);
      }) ?? 'normal',
    );
  }
  const nCredits = rollCount(rng, source.credits);
  const level = clampLevel(ctx.level, lootCfg);
  const value = source.creditValue * (1 + Math.max(0, cfg.creditGrowth) * (level - 1));
  for (let i = 0; i < nCredits; i++) out.credits.push(Math.max(1, Math.round(value * rng.range(0.8, 1.2))));
  out.orbs = rollCount(rng, source.orbs);
  // 模組（M2-06）：在其他掉落之後擲骰（不改變 M2-03 的亂數序列）；稀有度不計入保底、沒有保證。
  const nModules = source.modules ? rollCount(rng, source.modules) : 0;
  for (let i = 0; i < nModules; i++) {
    const rarity = pickRarity(rng, dropRarityWeights(source, difficulty, 0, cfg, rarities));
    const mLevel = clampLevel(ctx.level + source.levelBonus + (variance > 0 ? rng.int(-variance, variance) : 0), lootCfg);
    out.modules.push({ rarity, level: mLevel, seed: rng.nextUint32() });
  }
  return out;
}

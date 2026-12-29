// 模組生成器（M2-06，沿用 M2-01 武器生成器的架構）：用種子重現地生成模組物品，並把它轉成玩家數值的修正與事件效果。
//
// generateModule({ level, seed, rarity?, slot?, affixes? })：
//   亂數序列的消耗順序固定（稀有度、模組欄、3 個基礎數值、3 個詞綴擲骰、名稱），而且「指定條件」時仍照樣抽取，
//   所以同種子、同條件 → 完全相同的模組；指定其中一項條件不會改變其他欄位的擲骰值。
//   詞綴用獨立的亂數（seed ^ hash('shardwake:module-affix')）挑選與決定等級，不改變上面的序列。
//   M5-02：沒有指定模組欄時，用另一個獨立的亂數（seed ^ hash('shardwake:module-support')）決定是否換成手雷或超載核心，並挑選類型；
//   沒有換掉的種子生成的模組與加入新欄位之前完全相同。
//   affixes（調參面板、測試）：優先放入這些詞綴（同一模組欄、種類相符的才放得進去），其餘照常抽取。
// moduleEffects(item)：基礎數值與詞綴 → StatMod（寫入 StatAggregator 的 gear 層）與 perk（GearPerks）。
// moduleLines(item)：介面用的說明（基礎數值一行一個、詞綴一行一個），數字與效果一致。
import { Rng, hashSeed } from '@/core/Rng';
import {
  MODULE_AFFIXES,
  MODULE_CONFIG,
  MODULE_NAME_ADJECTIVES,
  MODULE_NAME_FALLBACK,
  MODULE_RARITY_SLOTS,
  MODULE_SLOT_IDS,
  MODULE_TYPES,
  SUPPORT_SLOT_IDS,
  moduleVariant,
  type ModuleAffixDef,
  type ModuleConfig,
  type ModuleSlotId,
  type ModuleStatDef,
  type ModuleTypeDef,
} from '@/gear/ModuleTables';
import type { ModuleAffixSlot, ModuleItem } from '@/gear/ModuleItem';
import { AFFIX_CONFIG, type AffixConfig } from '@/loot/affixes/defs';
import { tierWeight } from '@/loot/affixes/roll';
import { LOOT_CONFIG, clampLevel, levelScale, type LootConfig } from '@/loot/tables/config';
import { RARITIES, RARITY_IDS, type RarityDef, type RarityId } from '@/loot/tables/rarity';
import { pickWeighted } from '@/loot/WeaponGenerator';
import { grenadeType } from '@/grenades/GrenadeConfig';
import { overdriveType } from '@/overdrive/OverdriveConfig';
import { PLAYER_STAT_INFO, type PlayerStatId } from '@/stats/PlayerStats';
import type { StatMod } from '@/stats/StatAggregator';
import type { SupportIconId } from '@/ui/supportIcons';

/** 生成器使用的資料表（測試與調參面板可以換一份）。 */
export interface ModuleTables {
  types: Record<ModuleSlotId, ModuleTypeDef>;
  affixes: Record<string, ModuleAffixDef>;
  rarities: Record<RarityId, RarityDef>;
  slots: Record<RarityId, { normal: number; legendary: number }>;
  config: ModuleConfig;
  loot: LootConfig;
  affixConfig: AffixConfig;
}

export const MODULE_TABLES: ModuleTables = {
  types: MODULE_TYPES,
  affixes: MODULE_AFFIXES,
  rarities: RARITIES,
  slots: MODULE_RARITY_SLOTS,
  config: MODULE_CONFIG,
  loot: LOOT_CONFIG,
  affixConfig: AFFIX_CONFIG,
};

export interface GenerateModuleOptions {
  level: number;
  seed: number;
  rarity?: RarityId;
  slot?: ModuleSlotId;
  /** 指定類型（手雷、超載核心；該欄沒有這個類型時照常抽取）。 */
  variant?: string;
  /** 優先放入的詞綴 id。 */
  affixes?: readonly string[];
  acquiredAt?: number;
}

/** 基礎數值的擲骰數（固定，維持亂數序列）。 */
const STAT_DRAWS = 3;
const AFFIX_DRAWS = 3;
/** 原本的模組欄（主亂數序列仍只在這些欄位中挑選）。 */
const BASE_SLOT_IDS: readonly ModuleSlotId[] = MODULE_SLOT_IDS.filter((s) => !SUPPORT_SLOT_IDS.includes(s));
const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
const q4 = (x: number): number => Math.round(x * 1e4) / 1e4;
const lerp = (r: readonly [number, number], t: number): number => r[0] + (r[1] - r[0]) * t;

/** 生成一個模組（同種子同條件 → 完全相同）。 */
export function generateModule(options: Readonly<GenerateModuleOptions>, tables: Readonly<ModuleTables> = MODULE_TABLES): ModuleItem {
  const seed = Math.floor(Math.abs(options.seed)) >>> 0;
  const level = clampLevel(options.level, tables.loot);
  const rng = new Rng((seed ^ hashSeed('shardwake:module')) >>> 0);
  const uRarity = rng.float();
  const uSlot = rng.float();
  const raw = Array.from({ length: STAT_DRAWS }, () => rng.float());
  const affixRolls = Array.from({ length: AFFIX_DRAWS }, () => rng.float());
  const uName = rng.float();

  let rarity: RarityId = options.rarity ?? pickWeighted(RARITY_IDS, (id) => tables.rarities[id].weight, uRarity) ?? 'common';
  // 模組沒有原型稀有度。
  if (rarity === 'prototype') rarity = 'legendary';
  let slot: ModuleSlotId = options.slot ?? pickWeighted(BASE_SLOT_IDS, (id) => tables.types[id].weight, uSlot) ?? 'shield';
  // 手雷與超載核心：獨立的亂數（順序固定：是否替換、哪一欄、類型）。
  const extra = new Rng((seed ^ hashSeed('shardwake:module-support')) >>> 0);
  const uSupport = extra.float();
  const uWhich = extra.float();
  const uVariant = extra.float();
  if (!options.slot) {
    const weightOf = (ids: readonly ModuleSlotId[]): number => ids.reduce((s, id) => s + Math.max(0, tables.types[id].weight), 0);
    const support = weightOf(SUPPORT_SLOT_IDS);
    if (support > 0 && uSupport * (support + weightOf(BASE_SLOT_IDS)) < support) slot = pickWeighted(SUPPORT_SLOT_IDS, (id) => tables.types[id].weight, uWhich) ?? slot;
  }
  const type = tables.types[slot];
  const variants = type.variants;
  const variant = variants
    ? options.variant && Object.hasOwn(variants, options.variant)
      ? options.variant
      : (pickWeighted(Object.keys(variants), (id) => variants[id]!.weight, uVariant) ?? type.defaultVariant)
    : undefined;
  const rdef = tables.rarities[rarity];

  const rolls: Record<string, number> = {};
  type.stats.forEach((s, i) => {
    rolls[s.id] = q4(Math.min(1, Math.max(0, rdef.rollFloor + (1 - rdef.rollFloor) * (raw[i % STAT_DRAWS] ?? 0))));
  });

  const counts = tables.slots[rarity];
  const affixes: ModuleAffixSlot[] = [];
  let k = 0;
  for (let i = 0; i < counts.normal; i++) affixes.push({ kind: 'normal', id: null, roll: q4(affixRolls[k++ % AFFIX_DRAWS]!), tier: 0 });
  for (let i = 0; i < counts.legendary; i++) affixes.push({ kind: 'legendary', id: null, roll: q4(affixRolls[k++ % AFFIX_DRAWS]!), tier: 0 });
  rollModuleAffixes(affixes, { seed, slot, rarity, level, forced: options.affixes ?? [] }, tables);

  const nameKey = affixes.find((a) => a.id && tables.affixes[a.id])?.id;
  const key = nameKey ? tables.affixes[nameKey]!.nameKey : dominantRoll(type, rolls);
  const list = MODULE_NAME_ADJECTIVES[key] ?? MODULE_NAME_FALLBACK;
  const adj = list[Math.min(list.length - 1, Math.floor(uName * list.length))] ?? MODULE_NAME_FALLBACK[0]!;
  const name = `「${adj}」${(variant && variants?.[variant]?.name) || type.name}`;
  const uid = `m${hex8(seed)}${hex8(hashSeed(`${slot}|${rarity}|${level}`))}`;
  return {
    uid,
    kind: 'module',
    slot,
    rarity,
    itemLevel: level,
    seed,
    rolls,
    affixes,
    name,
    locked: false,
    junk: false,
    acquiredAt: options.acquiredAt ?? 0,
    ...(variant !== undefined ? { variant } : {}),
  };
}

/** 擲骰最高的基礎數值 id。 */
function dominantRoll(type: Readonly<ModuleTypeDef>, rolls: Readonly<Record<string, number>>): string {
  let best = type.stats[0]?.id ?? '';
  for (const s of type.stats) if ((rolls[s.id] ?? 0) > (rolls[best] ?? 0) + 1e-12) best = s.id;
  return best;
}

function pickTier(level: number, rarity: RarityId, u: number, cfg: Readonly<AffixConfig>): 1 | 2 | 3 {
  const w = ([1, 2, 3] as const).map((t) => Math.max(0, tierWeight(t, level, rarity, cfg)));
  const total = w.reduce((s, x) => s + x, 0);
  if (!(total > 0)) return 1;
  let r = Math.min(Math.max(u, 0), 1 - 1e-12) * total;
  for (let i = 0; i < 3; i++) {
    r -= w[i]!;
    if (r < 0) return (i + 1) as 1 | 2 | 3;
  }
  return 1;
}

interface ModuleAffixRollInput {
  seed: number;
  slot: ModuleSlotId;
  rarity: RarityId;
  level: number;
  forced: readonly string[];
}

/** 填入詞綴 id 與等級（改寫 slots；同一模組不重複）。 */
export function rollModuleAffixes(slots: ModuleAffixSlot[], input: Readonly<ModuleAffixRollInput>, tables: Readonly<ModuleTables> = MODULE_TABLES): ModuleAffixSlot[] {
  const rng = new Rng(((input.seed >>> 0) ^ hashSeed('shardwake:module-affix')) >>> 0);
  const used = new Set<string>();
  const all = Object.values(tables.affixes).filter((a) => a.slot === input.slot);
  const forced = input.forced.filter((id) => tables.affixes[id]?.slot === input.slot);
  for (const slot of slots) {
    const uPick = rng.float();
    const uTier = rng.float();
    const want = forced.find((id) => !used.has(id) && tables.affixes[id]!.kind === slot.kind);
    const def = want
      ? tables.affixes[want]!
      : pickWeighted(
          all.filter((a) => a.kind === slot.kind && !used.has(a.id)),
          (a) => a.weight,
          uPick,
        );
    if (!def) continue;
    used.add(def.id);
    slot.id = def.id;
    slot.tier = slot.kind === 'legendary' ? 3 : pickTier(input.level, input.rarity, uTier, tables.affixConfig);
  }
  return slots;
}

// ── 效果 ─────────────────────────────────────────────────

/** 取整到 step。 */
function roundStep(v: number, step: number): number {
  const s = step > 0 ? step : 1;
  return Math.round(v / s) * s;
}

/** 詞綴的實際數值（含固定參數）；不認得的詞綴回傳 null。 */
export function moduleAffixValues(
  slot: Readonly<ModuleAffixSlot>,
  itemLevel: number,
  tables: Readonly<ModuleTables> = MODULE_TABLES,
): Record<string, number> | null {
  if (!slot.id) return null;
  const def = tables.affixes[slot.id];
  if (!def) return null;
  const tier = Math.min(3, Math.max(1, slot.tier || 1));
  const out: Record<string, number> = {};
  for (const v of def.values) {
    let x = lerp(v.tiers[tier - 1] ?? v.tiers[0], slot.roll);
    if (v.levelScaled) x *= levelScale(itemLevel, tables.loot);
    out[v.id] = roundStep(x, v.step ?? 1);
  }
  if (def.fixed) Object.assign(out, def.fixed);
  return out;
}

/** 基礎數值的實際值（倍率或加值）。 */
export function moduleStatValue(s: Readonly<ModuleStatDef>, roll: number, itemLevel: number, tables: Readonly<ModuleTables> = MODULE_TABLES): number {
  let v = lerp(s.range, Math.min(1, Math.max(0, roll)));
  if (s.op === 'add' && s.levelScaled) v *= 1 + Math.max(0, tables.config.capacityGrowth) * (clampLevel(itemLevel, tables.loot) - 1);
  return s.op === 'add' ? Math.round(v) : Math.round(v * 1000) / 1000;
}

export interface ModulePerkRef {
  id: string;
  params: Record<string, number>;
}

export interface ModuleEffects {
  mods: StatMod<PlayerStatId>[];
  perks: ModulePerkRef[];
}

/** 模組 → 玩家數值修正與事件效果（依目前資料表）。 */
export function moduleEffects(item: Readonly<ModuleItem>, tables: Readonly<ModuleTables> = MODULE_TABLES): ModuleEffects {
  const type = tables.types[item.slot];
  const mods: StatMod<PlayerStatId>[] = [];
  const perks: ModulePerkRef[] = [];
  if (!type) return { mods, perks };
  for (const s of type.stats) {
    const v = moduleStatValue(s, item.rolls[s.id] ?? 0, item.itemLevel, tables);
    mods.push(s.op === 'add' ? { stat: s.stat, add: v } : { stat: s.stat, mul: v });
  }
  for (const a of item.affixes) {
    const v = moduleAffixValues(a, item.itemLevel, tables);
    if (!v) continue;
    const def = tables.affixes[a.id!]!;
    if (def.mods) mods.push(...def.mods(v));
    if (def.perk) perks.push({ id: def.perk, params: v });
  }
  return { mods, perks };
}

const fmt = (v: number): string => {
  const r = Math.round(v * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(Math.abs(r) < 10 ? 2 : 1).replace(/0+$/, '').replace(/\.$/, '');
};

/** 基礎數值的說明（例如「護盾容量 +25」「Dash 回充 −12%」）。 */
export function moduleStatText(s: Readonly<ModuleStatDef>, value: number): string {
  const info = PLAYER_STAT_INFO[s.stat];
  if (s.op === 'add') return `${info.label} ${value >= 0 ? '+' : '−'}${fmt(Math.abs(value))}${info.unit && info.unit !== '' ? ` ${info.unit}` : ''}`;
  const pct = Math.round((value - 1) * 100);
  return `${info.label} ${pct >= 0 ? '+' : '−'}${Math.abs(pct)}%`;
}

/** 詞綴說明（不認得的詞綴顯示 id）。 */
export function moduleAffixText(slot: Readonly<ModuleAffixSlot>, itemLevel: number, tables: Readonly<ModuleTables> = MODULE_TABLES): string {
  const v = moduleAffixValues(slot, itemLevel, tables);
  const def = slot.id ? tables.affixes[slot.id] : undefined;
  if (!v || !def) return slot.id ? `（未知詞綴 ${slot.id}）` : '';
  const text = def.text.replace(/\{(\w+)\}/g, (_m, k: string) => (v[k] !== undefined ? fmt(v[k]) : `{${k}}`));
  return def.kind === 'legendary' ? `傳說詞綴：${text}` : `${text}（T${slot.tier}）`;
}

export interface ModuleSummary {
  /** 基礎數值說明（與 stats 同順序）。 */
  stats: { id: string; stat: PlayerStatId; op: 'add' | 'mul'; value: number; text: string; lowerBetter: boolean }[];
  affixes: string[];
  /** 類型說明（手雷的傷害與範圍、超載核心的效果；沒有類型的模組為 null）。 */
  variant: { name: string; icon: SupportIconId; description: string; numbers: string } | null;
}

/** 某類型在某物品等級的數字（不含玩家數值的加成）。 */
export function variantNumbers(slot: ModuleSlotId, id: string | null | undefined, itemLevel: number, loot: Readonly<LootConfig> = LOOT_CONFIG): string {
  const k = levelScale(itemLevel, loot);
  if (slot === 'grenade') {
    const g = grenadeType(id);
    return `傷害 ${Math.round(g.damage * k)}・範圍 ${fmt(g.radius)} m${g.field ? `・拉扯 ${fmt(g.field.radius)} m ${fmt(g.field.duration)} 秒` : g.fuse > 0 ? `・引信 ${fmt(g.fuse)} 秒` : ''}`;
  }
  if (slot === 'overdrive') {
    const o = overdriveType(id);
    if (o.strike) return `${o.strike.shells} 發・每發傷害 ${Math.round(o.strike.damage * k)}・預警 ${fmt(o.strike.delay)} 秒`;
    if (o.slow) return `敵人時間 ×${fmt(o.slow.scale)}・${fmt(o.duration)} 秒`;
    return `射速 +${Math.round((o.rate?.bonus ?? 0) * 100)}%・無限彈藥・${fmt(o.duration)} 秒`;
  }
  return '';
}

function summarizeVariant(item: Readonly<ModuleItem>): ModuleSummary['variant'] {
  const v = moduleVariant(item.slot, item.variant);
  return v ? { name: v.name, icon: v.icon, description: v.description, numbers: variantNumbers(item.slot, item.variant, item.itemLevel) } : null;
}

/** 介面的效果清單：類型說明（手雷、超載核心）一行，其後每個詞綴一行。圖示由 ui/inventory/moduleView 的 effectItems 加上。 */
export function moduleEffectLines(s: Readonly<ModuleSummary>): string[] {
  return s.variant ? [`${s.variant.name}：${s.variant.description}（${s.variant.numbers}）`, ...s.affixes] : s.affixes;
}

/** 介面用的摘要。 */
export function summarizeModule(item: Readonly<ModuleItem>, tables: Readonly<ModuleTables> = MODULE_TABLES): ModuleSummary {
  const type = tables.types[item.slot];
  const stats = (type?.stats ?? []).map((s) => {
    const value = moduleStatValue(s, item.rolls[s.id] ?? 0, item.itemLevel, tables);
    return { id: s.id, stat: s.stat, op: s.op, value, text: moduleStatText(s, value), lowerBetter: PLAYER_STAT_INFO[s.stat].lowerBetter === true };
  });
  const affixes = item.affixes.filter((a) => a.id).map((a) => moduleAffixText(a, item.itemLevel, tables));
  return { stats, affixes, variant: summarizeVariant(item) };
}

/** 模組的「分數」（排序用）：基礎數值的平均擲骰 + 每個詞綴 0.5。 */
export function moduleScore(item: Readonly<ModuleItem>): number {
  const vals = Object.values(item.rolls);
  const avg = vals.length ? vals.reduce((s, x) => s + x, 0) / vals.length : 0;
  return avg + item.affixes.filter((a) => a.id).length * 0.5;
}

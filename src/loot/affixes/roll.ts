// 詞綴的抽取、數值、套用與說明文字（M2-02）。
//
// 抽取（rollAffixes）：用「種子 ^ hash('shardwake:affix')」的獨立亂數，不改變 M2-01 生成器的亂數序列（數值擲骰與詞綴 roll 不變）。
//   固定先抽一次元素判定（廠商 elementChance），再每個欄位抽兩次（詞綴、等級），所以同種子同條件 → 同樣的詞綴。
//   - 一般欄位：從一般詞綴（數值、元素、行為、機動）中依權重 × 廠商分類倍率抽；已用的互斥群組與不符合原型的詞綴不抽。
//     元素判定成功時，第一個一般欄位只從元素詞綴抽。
//   - 等級：T1 一定可以；T2、T3 需要物品等級達到 tierLevels，權重 tierWeights × 稀有度加成。
//   - 傳說欄位：從傳說詞綴抽（等級固定 3）；原型專屬欄位：uniques.ts 指定（等級固定 3）。
// 數值（affixValues）：等級範圍以欄位的 roll 內插、取到 step；元素的觸發機率再乘原型倍率後取整。說明文字與效果都用這個結果。
import { hashSeed, Rng } from '@/core/Rng';
import { ELEMENTS } from '@/combat/DamagePipeline';
import { perPelletChance } from '@/combat/DamagePipeline';
import { AFFIXES, AFFIX_CONFIG, type AffixConfig, type AffixDef } from '@/loot/affixes/defs';
import type { AffixSlot, ItemInstance } from '@/loot/ItemInstance';
import type { ManufacturerDef } from '@/loot/tables/manufacturers';
import type { RarityId } from '@/loot/tables/rarity';
import type { ArchetypeId, WeaponTypeDef } from '@/loot/tables/weaponTypes';
import type { WeaponDef } from '@/weapons/WeaponDef';

/** 原型的元素觸發機率倍率（射速低的武器每發機率較高，射速高的較低；說明文字顯示乘完的數字）。 */
export const ARCHETYPE_ELEMENT_CHANCE: Record<ArchetypeId, number> = {
  assaultRifle: 1,
  shotgun: 1.3,
  handCannon: 1.6,
  railSniper: 2.4,
  plasmaLauncher: 2,
  smg: 0.7,
  burstRifle: 0.9,
  beamGun: 0.45,
  machineGun: 0.65,
};

const lerp = (r: readonly [number, number], t: number): number => r[0] + (r[1] - r[0]) * t;

/** 取到 step 的倍數（避免 0.1 + 0.2 類的浮點尾數）。 */
export function roundStep(v: number, step: number): number {
  if (!(step > 0)) return v;
  const r = Math.round(v / step) * step;
  const dec = Math.max(0, Math.min(6, Math.ceil(-Math.log10(step) - 1e-9)));
  return Number(r.toFixed(dec));
}

/** 詞綴在某等級、某 roll 的數值（未含元素的原型倍率）。 */
export function affixBaseValues(def: Readonly<AffixDef>, tier: number, roll: number): number[] {
  const t = Math.min(3, Math.max(1, Math.round(tier))) - 1;
  const u = Math.min(1, Math.max(0, roll));
  return def.values.map((v) => roundStep(lerp(v.tiers[t]!, u), v.step));
}

/** 詞綴欄位的最終數值（說明文字與效果共用）；元素的觸發機率乘上原型倍率後取整（上限 100）。 */
export function affixValues(slot: Readonly<AffixSlot>, archetype: ArchetypeId): number[] {
  const def = slot.id ? AFFIXES[slot.id] : undefined;
  if (!def) return [];
  const v = affixBaseValues(def, slot.tier, slot.roll);
  if (def.effect.kind === 'element') v[0] = Math.min(100, Math.round(v[0]! * (ARCHETYPE_ELEMENT_CHANCE[archetype] ?? 1)));
  return v;
}

/** 數字顯示：整數不帶小數，其餘最多兩位。 */
export function formatValue(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2)));
}

/** 詞綴說明（中文，帶入實際數值）。heat：過熱式武器（用 heatText）。 */
export function affixText(slot: Readonly<AffixSlot>, archetype: ArchetypeId, heat = false): string {
  const def = slot.id ? AFFIXES[slot.id] : undefined;
  if (!def) return '';
  const v = affixValues(slot, archetype);
  const tpl = heat && def.heatText ? def.heatText : def.text;
  return tpl.replace(/\{(\d+)\}/g, (_, i: string) => formatValue(v[Number(i)] ?? 0));
}

/** 詞綴等級的顯示（T1–T3；傳說、原型專屬另外標示）。 */
export function affixTierLabel(slot: Readonly<AffixSlot>): string {
  const def = slot.id ? AFFIXES[slot.id] : undefined;
  if (!def) return '';
  if (def.category === 'legendary') return '傳說';
  if (def.category === 'unique') return '專屬';
  return `T${slot.tier}`;
}

/** 物品說明文字（每個詞綴一行：「名稱［等級］：說明」）。 */
export function itemAffixLines(item: Readonly<ItemInstance>, heat = false): string[] {
  const out: string[] = [];
  for (const s of item.affixes) {
    const def = s.id ? AFFIXES[s.id] : undefined;
    if (!def) continue;
    out.push(`${def.name}［${affixTierLabel(s)}］：${affixText(s, item.archetype, heat)}`);
  }
  return out;
}

/** 詞綴是否適用於這個原型（依範本：投射物、全自動）。 */
export function affixAllowed(def: Readonly<AffixDef>, archetype: ArchetypeId, type: Readonly<WeaponTypeDef>): boolean {
  const r = def.requires;
  if (!r) return true;
  if (r.archetypes && !r.archetypes.includes(archetype)) return false;
  if (r.excludeArchetypes?.includes(archetype)) return false;
  const tpl = type.template;
  if (r.hitscan && tpl.projectile) return false;
  if (r.projectile && !tpl.projectile) return false;
  if (r.auto && tpl.fire.mode !== 'auto') return false;
  return true;
}

/** 某等級在物品等級與稀有度下的權重。 */
export function tierWeight(tier: 1 | 2 | 3, level: number, rarity: RarityId, cfg: Readonly<AffixConfig> = AFFIX_CONFIG): number {
  const i = tier - 1;
  if (level < cfg.tierLevels[i]!) return 0;
  const w = cfg.tierWeights[i]!;
  return tier === 1 ? w : w * (cfg.rarityTierBonus[rarity] ?? 1);
}

/** 依等級與稀有度抽詞綴等級（u：0–1；M5-03 的重鑄也用）。 */
export function pickTier(level: number, rarity: RarityId, u: number, cfg: Readonly<AffixConfig>): 1 | 2 | 3 {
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

function pickWeighted(list: readonly AffixDef[], weight: (a: AffixDef) => number, u: number): AffixDef | undefined {
  let total = 0;
  for (const a of list) total += Math.max(0, weight(a));
  if (!(total > 0)) return undefined;
  let r = Math.min(Math.max(u, 0), 1 - 1e-12) * total;
  let last: AffixDef | undefined;
  for (const a of list) {
    const w = Math.max(0, weight(a));
    if (!(w > 0)) continue;
    last = a;
    r -= w;
    if (r < 0) return a;
  }
  return last;
}

export interface AffixRollInput {
  seed: number;
  archetype: ArchetypeId;
  rarity: RarityId;
  itemLevel: number;
  type: Readonly<WeaponTypeDef>;
  maker: Readonly<ManufacturerDef>;
}

/** 依稀有度保留的欄位填入詞綴 id 與等級（改寫 slots；原型專屬欄位只補等級）。 */
export function rollAffixes(slots: AffixSlot[], input: Readonly<AffixRollInput>, cfg: Readonly<AffixConfig> = AFFIX_CONFIG): AffixSlot[] {
  const rng = new Rng(((input.seed >>> 0) ^ hashSeed('shardwake:affix')) >>> 0);
  const uElement = rng.float();
  const used = new Set<string>();
  const all = Object.values(AFFIXES);
  const catMult = cfg.makerCategoryWeights[input.maker.id] ?? {};
  let forceElement = uElement < input.maker.elementChance;
  for (const slot of slots) {
    const uPick = rng.float();
    const uTier = rng.float();
    if (slot.kind === 'unique') {
      slot.tier = 3;
      if (slot.id) used.add(AFFIXES[slot.id]?.group ?? slot.id);
      continue;
    }
    const legendary = slot.kind === 'legendary';
    const pool = all.filter((a) => {
      if (legendary ? a.category !== 'legendary' : a.category === 'legendary' || a.category === 'unique') return false;
      if (!legendary && forceElement && a.category !== 'element') return false;
      if (used.has(a.group)) return false;
      return affixAllowed(a, input.archetype, input.type);
    });
    const pick = pickWeighted(pool, (a) => a.weight * (catMult[a.category] ?? 1), uPick);
    if (!legendary) forceElement = false;
    if (!pick) {
      slot.id = null;
      slot.tier = 0;
      continue;
    }
    used.add(pick.group);
    slot.id = pick.id;
    slot.tier = legendary ? 3 : pickTier(input.itemLevel, input.rarity, uTier, cfg);
  }
  return slots;
}

/** 名稱形容詞的 key：傳說／原型詞綴優先，其次等級最高的詞綴（同等級取第一個）；沒有詞綴時 null。 */
export function nameKeyOf(slots: readonly AffixSlot[]): string | null {
  let best: AffixSlot | null = null;
  const rank = (s: AffixSlot): number => {
    const d = s.id ? AFFIXES[s.id] : undefined;
    if (!d) return -1;
    return d.category === 'unique' || d.category === 'legendary' ? 10 : s.tier;
  };
  for (const s of slots) if (rank(s) >= 0 && (!best || rank(s) > rank(best))) best = s;
  return best?.id ? (AFFIXES[best.id]?.nameKey ?? null) : null;
}

/** 把物品的詞綴套用到 WeaponDef（數值修正 → 元素 → perk）。 */
export function applyAffixes(def: WeaponDef, item: Readonly<ItemInstance>): void {
  for (const slot of item.affixes) {
    const a = slot.id ? AFFIXES[slot.id] : undefined;
    if (!a) continue;
    const v = affixValues(slot, item.archetype);
    const e = a.effect;
    if (e.kind === 'mods') e.apply(def, v);
    else if (e.kind === 'element') {
      def.element = {
        type: e.element,
        chance: Math.round(perPelletChance(v[0]! / 100, def.fire.pellets) * 1e4) / 1e4,
        potency: v[1] ?? 1,
      };
    } else {
      const params: Record<string, number> = { ...(e.fixed ?? {}) };
      e.params.forEach((name, i) => {
        params[name] = v[i] ?? 0;
      });
      def.perks.push({ id: e.perk, params });
    }
  }
}

/** 物品的元素（物品卡顯示用；沒有時 null）。 */
export function itemElement(item: Readonly<ItemInstance>): (typeof ELEMENTS)[keyof typeof ELEMENTS] | null {
  for (const s of item.affixes) {
    const a = s.id ? AFFIXES[s.id] : undefined;
    if (a?.effect.kind === 'element') return ELEMENTS[a.effect.element];
  }
  return null;
}

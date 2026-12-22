// 工坊製作的規則（M5-03）：重鑄、強化、注入。純邏輯；介面在 ui/workshop/，接線在 crafting/setup.ts。
//
// - 重鑄：重抽一個指定的詞綴欄位（一定換成不同的詞綴；等級與數值一起重抽）。規則與生成器相同：同類（互斥群組）不重複、
//   符合武器範本、廠商分類權重、詞綴等級依物品等級。原型專屬欄位不能重鑄；沒有其他可抽的詞綴時拒絕（不扣費，例如模組的傳說欄位）。
// - 強化：物品等級提高（武器與模組都可以），上限由最高已解鎖難度決定。詞綴的等級不變，之後重鑄才會抽到較高的等級。
// - 注入：把武器現有的元素詞綴換成指定的元素（等級與數值不變）。沒有元素詞綴的武器、原型武器與模組不支援。
// - 鎖定的物品三種操作都拒絕（與賣出、分解一致）：先解除鎖定。
// - 亂數 = hash(uid, 種子, 改造次數, 欄位)：同一件物品的第 N 次改造結果固定。次數存在物品上（crafts），重新整理或重讀存檔都不能重抽。
// - 先檢查全部條件與餘額再扣費；任何拒絕都不改變物品與錢包。uid 與名稱不變，所以裝備中的物品製作後仍在裝備中。
import { Rng, hashSeed } from '@/core/Rng';
import { difficultyTier } from '@/ai/difficulty';
import { ELEMENTS, type ElementId } from '@/combat/DamagePipeline';
import { CRAFT_CONFIG, type CraftConfig } from '@/crafting/config';
import { MODULE_TABLES } from '@/gear/ModuleGenerator';
import { isWeaponItem, type GearItem } from '@/gear/ModuleItem';
import { VENDOR_CONFIG } from '@/hub/HubConfig';
import { INVENTORY_CONFIG } from '@/inventory/InventoryConfig';
import { AFFIXES, AFFIX_CONFIG } from '@/loot/affixes/defs';
import { affixAllowed, pickTier } from '@/loot/affixes/roll';
import type { AffixSlot } from '@/loot/ItemInstance';
import { LOOT_CONFIG, clampLevel } from '@/loot/tables/config';
import { WEAPON_TYPES } from '@/loot/tables/weaponTypes';

export type CraftOp = 'reroll' | 'enhance' | 'infuse';
export type CraftDenied = 'missing' | 'locked' | 'credits' | 'shards' | 'unique' | 'noAffix' | 'noCandidate' | 'cap' | 'moduleElement' | 'noElement' | 'sameElement';

export type CraftRequest = { op: 'reroll'; slot: number } | { op: 'enhance'; levels: number } | { op: 'infuse'; element: ElementId };

export interface CraftCost {
  credits: number;
  shards: number;
}

export interface CraftWallet {
  readonly credits: number;
  readonly shards: number;
  spendCredits(n: number): boolean;
  spendShards(n: number): boolean;
}

export type CraftResult = { ok: true; item: GearItem; cost: CraftCost } | { ok: false; reason: CraftDenied };

export const ELEMENT_IDS = Object.keys(ELEMENTS) as ElementId[];

/** 強化上限。unlocked：已解鎖的難度數。 */
export function enhanceCap(unlocked: number, cfg: Readonly<CraftConfig> = CRAFT_CONFIG): number {
  return clampLevel(cfg.baseLevel + (difficultyTier(unlocked - 1)?.levelBonus ?? 0), LOOT_CONFIG);
}

export function craftCount(item: Readonly<GearItem>): number {
  return Math.max(0, Math.floor(item.crafts ?? 0));
}

const creditBase = (item: Readonly<GearItem>, level: number): number => (VENDOR_CONFIG.basePrice[item.rarity] ?? 0) * (1 + Math.max(0, VENDOR_CONFIG.perLevel) * (level - 1));
const shardBase = (item: Readonly<GearItem>, level: number): number => (INVENTORY_CONFIG.salvage.shards[item.rarity] ?? 0) * (1 + Math.max(0, INVENTORY_CONFIG.salvage.perLevel) * (level - 1));

function toCost(credits: number, shards: number, cfg: Readonly<CraftConfig>): CraftCost {
  const u = Math.max(1, Math.round(cfg.creditRound));
  return { credits: Math.max(u, Math.ceil(credits / u - 1e-9) * u), shards: Math.max(1, Math.ceil(shards - 1e-9)) };
}

/** 費用（不檢查能不能做）。 */
export function craftCost(item: Readonly<GearItem>, req: Readonly<CraftRequest>, cfg: Readonly<CraftConfig> = CRAFT_CONFIG): CraftCost {
  if (req.op === 'enhance') {
    let c = 0;
    let s = 0;
    for (let i = 0; i < Math.max(1, Math.floor(req.levels)); i++) {
      c += cfg.enhanceCredits * creditBase(item, item.itemLevel + i);
      s += cfg.enhanceShards * shardBase(item, item.itemLevel + i);
    }
    return toCost(c, s, cfg);
  }
  const growth = 1 + Math.max(0, cfg.countGrowth) * Math.min(craftCount(item), Math.max(0, cfg.countCap));
  const [c, s] = req.op === 'reroll' ? [cfg.rerollCredits, cfg.rerollShards] : [cfg.infuseCredits, cfg.infuseShards];
  return toCost(c * creditBase(item, item.itemLevel) * growth, s * shardBase(item, item.itemLevel) * growth, cfg);
}

/** 一個欄位可以抽到的詞綴與權重（不含目前的詞綴；空 = 沒有其他選擇）。 */
export function rerollCandidates(item: Readonly<GearItem>, slot: number): { id: string; weight: number }[] {
  const cur = item.affixes[slot];
  if (!cur || cur.kind === 'unique') return [];
  if (item.kind === 'module') {
    const used = new Set(item.affixes.map((a) => a.id));
    return Object.values(MODULE_TABLES.affixes)
      .filter((a) => a.slot === item.slot && a.kind === cur.kind && !used.has(a.id) && a.weight > 0)
      .map((a) => ({ id: a.id, weight: a.weight }));
  }
  const used = new Set(item.affixes.filter((_, i) => i !== slot).map((a) => (a.id ? (AFFIXES[a.id]?.group ?? a.id) : '')));
  const mult = AFFIX_CONFIG.makerCategoryWeights[item.manufacturer] ?? {};
  const type = WEAPON_TYPES[item.archetype];
  return Object.values(AFFIXES)
    .filter((a) => (cur.kind === 'legendary' ? a.category === 'legendary' : a.category !== 'legendary' && a.category !== 'unique'))
    .filter((a) => a.id !== cur.id && !used.has(a.group) && affixAllowed(a, item.archetype, type))
    .map((a) => ({ id: a.id, weight: a.weight * (mult[a.category] ?? 1) }))
    .filter((a) => a.weight > 0);
}

/** 武器的元素詞綴欄位（沒有時 -1）。 */
export function elementSlot(item: Readonly<GearItem>): number {
  if (!isWeaponItem(item)) return -1;
  return item.affixes.findIndex((a) => a.id !== null && AFFIXES[a.id]?.effect.kind === 'element');
}

export function elementOf(item: Readonly<GearItem>): ElementId | null {
  const s = elementSlot(item);
  const e = s >= 0 ? AFFIXES[item.affixes[s]!.id!]!.effect : null;
  return e?.kind === 'element' ? e.element : null;
}

const elementAffix = (element: ElementId): string | null => Object.values(AFFIXES).find((a) => a.effect.kind === 'element' && a.effect.element === element)?.id ?? null;

/** 不看餘額與鎖定：這件物品能不能做這個操作（介面說明用）。 */
export function craftUnsupported(item: Readonly<GearItem>, req: Readonly<CraftRequest>, cap: number): CraftDenied | null {
  switch (req.op) {
    case 'reroll': {
      const s = item.affixes[req.slot];
      if (!s) return isWeaponItem(item) && item.uniqueId !== undefined ? 'unique' : 'noAffix';
      if (s.kind === 'unique') return 'unique';
      return rerollCandidates(item, req.slot).length === 0 ? 'noCandidate' : null;
    }
    case 'enhance':
      return !(req.levels >= 1) || item.itemLevel + Math.floor(req.levels) > cap ? 'cap' : null;
    case 'infuse': {
      if (!isWeaponItem(item)) return 'moduleElement';
      const now = elementOf(item);
      if (now === null) return item.uniqueId !== undefined ? 'unique' : 'noElement';
      return now === req.element || elementAffix(req.element) === null ? 'sameElement' : null;
    }
  }
}

/** 完整檢查（含鎖定與餘額）；可以做時回傳 null。 */
export function craftBlock(item: Readonly<GearItem> | null, req: Readonly<CraftRequest>, wallet: Readonly<Pick<CraftWallet, 'credits' | 'shards'>>, cap: number, cfg: Readonly<CraftConfig> = CRAFT_CONFIG): CraftDenied | null {
  if (!item) return 'missing';
  const no = craftUnsupported(item, req, cap);
  if (no) return no;
  if (item.locked) return 'locked';
  const cost = craftCost(item, req, cfg);
  if (wallet.credits < cost.credits) return 'credits';
  return wallet.shards < cost.shards ? 'shards' : null;
}

/** 重鑄的結果（純函式：同一件物品、同一次數、同一欄位 → 相同）。 */
export function rollReroll(item: Readonly<GearItem>, slot: number): AffixSlot | null {
  const cur = item.affixes[slot];
  const list = rerollCandidates(item, slot);
  if (!cur || list.length === 0) return null;
  const rng = new Rng(hashSeed(`shardwake:craft:${item.uid}:${item.seed}:${craftCount(item)}:${slot}`));
  const pick = rng.weighted(list, (a) => a.weight) ?? list[0]!;
  const uTier = rng.float();
  const roll = Math.round(rng.float() * 1e4) / 1e4;
  return { kind: cur.kind, id: pick.id, roll, tier: cur.kind === 'legendary' ? 3 : pickTier(item.itemLevel, item.rarity, uTier, AFFIX_CONFIG) };
}

/** 製作後的物品（新物件，不改原物件；重鑄用於測試與內部，介面不預先透露結果）。 */
export function craftOutcome(item: Readonly<GearItem>, req: Readonly<CraftRequest>): GearItem {
  const out = { ...item, affixes: item.affixes.map((a) => ({ ...a })) } as GearItem;
  if (req.op === 'enhance') out.itemLevel = item.itemLevel + Math.floor(req.levels);
  else {
    if (req.op === 'reroll') {
      const s = rollReroll(item, req.slot);
      if (s) (out.affixes as AffixSlot[])[req.slot] = s;
    } else {
      const i = elementSlot(item);
      const id = elementAffix(req.element);
      if (i >= 0 && id) out.affixes[i]!.id = id;
    }
    out.crafts = craftCount(item) + 1;
  }
  return out;
}

/** 執行製作：檢查 → 扣費 → 改寫原物件（背包、武器欄、模組欄都指向同一個物件）。 */
export function craft(item: GearItem | null, req: Readonly<CraftRequest>, wallet: CraftWallet, cap: number, cfg: Readonly<CraftConfig> = CRAFT_CONFIG): CraftResult {
  const block = craftBlock(item, req, wallet, cap, cfg);
  if (block || !item) return { ok: false, reason: block ?? 'missing' };
  const cost = craftCost(item, req, cfg);
  const out = craftOutcome(item, req);
  // craftBlock 已確認兩種貨幣都足夠，兩次扣款都會成功。
  wallet.spendCredits(cost.credits);
  wallet.spendShards(cost.shards);
  item.itemLevel = out.itemLevel;
  item.affixes = out.affixes as never;
  if (out.crafts !== undefined) item.crafts = out.crafts;
  item.junk = false;
  return { ok: true, item, cost };
}

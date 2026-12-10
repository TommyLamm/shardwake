// 背包模型（M2-05）：在 Backpack（資料：物品、武器欄的物品、晶幣、晶核碎片）之上提供背包介面的所有操作與事件，
// 介面（ui/inventory/）只呼叫這裡，不直接改 Backpack 或 WeaponManager。M4-02 的倉庫與商人沿用同一個模型。
//
// 規則：
// - 武器欄的物品不在背包清單內（Backpack.equipped）；沒有物品的欄位是 M1 原型武器（存檔中為 null）。
// - 裝備（equip）：背包物品 → 欄位；欄位原本的物品放回該物品在背包的位置（交換，不需要空位），原型武器直接替換。
//   欄位裡的物品裝備到另一欄時兩欄交換。裝備時清除垃圾標記。
// - 卸下（unequip）：欄位物品 → 背包（需要空位），欄位恢復該欄的原型武器。
// - 鎖定：不能分解、不能標記垃圾（鎖定時清除垃圾標記）。垃圾標記只用在背包內的物品。
// - 分解：鎖定、裝備中的物品不能分解；得到晶核碎片（INVENTORY_CONFIG.salvage）。一鍵分解所有垃圾。
// - 每個操作回傳 InventoryResult；成功時 Backpack.version 遞增（觸發節流存檔與介面更新），並發出事件。
import { INVENTORY_CONFIG, salvageShards, type InventoryConfig } from '@/inventory/InventoryConfig';
import type { Backpack } from '@/loot/Backpack';
import type { ItemInstance } from '@/loot/ItemInstance';
import { RARITIES, RARITY_IDS, type RarityId } from '@/loot/tables/rarity';
import { ARCHETYPE_IDS, type ArchetypeId } from '@/loot/tables/weaponTypes';
import type { ElementId } from '@/combat/DamagePipeline';
import type { WeaponDef } from '@/weapons/WeaponDef';

/** 背包需要的武器管理介面（WeaponManager 的子集，方便測試）。 */
export interface InventoryWeapons {
  readonly slots: readonly ({ readonly def: Readonly<WeaponDef> } | null)[];
  readonly activeSlot: number;
  equip(slot: number, def: WeaponDef | null): unknown;
  selectSlot(slot: number): boolean;
}

export type InventoryDenied = 'missing' | 'locked' | 'equipped' | 'full' | 'slot' | 'invalid' | 'same';

export type InventoryResult = { ok: true; shards?: number; count?: number } | { ok: false; reason: InventoryDenied };

export type InventoryEvent =
  | { type: 'equip'; item: ItemInstance; slot: number; replaced: ItemInstance | null }
  | { type: 'unequip'; item: ItemInstance; slot: number }
  | { type: 'lock'; item: ItemInstance; locked: boolean }
  | { type: 'junk'; item: ItemInstance; junk: boolean }
  | { type: 'salvage'; items: readonly ItemInstance[]; shards: number }
  | { type: 'denied'; reason: InventoryDenied };

export type InventoryListener = (e: InventoryEvent) => void;

// ── 排序與篩選（純函式）──────────────────────────────────

export type InventorySort = 'rarity' | 'level' | 'type' | 'acquired' | 'dps';
export const INVENTORY_SORTS: readonly InventorySort[] = ['rarity', 'level', 'type', 'acquired', 'dps'];

export type InventoryCategory = 'all' | 'weapon' | 'module';
export const INVENTORY_CATEGORIES: readonly InventoryCategory[] = ['all', 'weapon', 'module'];

export type MarkFilter = 'all' | 'locked' | 'junk' | 'unmarked';
export const MARK_FILTERS: readonly MarkFilter[] = ['all', 'locked', 'junk', 'unmarked'];

export type ElementFilter = 'all' | 'kinetic' | ElementId;

export interface InventoryQuery {
  category: InventoryCategory;
  sort: InventorySort;
  /** 顯示的稀有度（空陣列 = 全部）。 */
  rarities: RarityId[];
  archetype: ArchetypeId | 'all';
  element: ElementFilter;
  mark: MarkFilter;
}

export function defaultQuery(): InventoryQuery {
  return { category: 'all', sort: 'rarity', rarities: [], archetype: 'all', element: 'all', mark: 'all' };
}

/** 把存起來的偏好整理成合法的查詢（不認得的值改用預設）。 */
export function sanitizeQuery(raw: unknown): InventoryQuery {
  const q = defaultQuery();
  if (typeof raw !== 'object' || raw === null) return q;
  const r = raw as Record<string, unknown>;
  if (INVENTORY_CATEGORIES.includes(r.category as InventoryCategory)) q.category = r.category as InventoryCategory;
  if (INVENTORY_SORTS.includes(r.sort as InventorySort)) q.sort = r.sort as InventorySort;
  if (Array.isArray(r.rarities)) q.rarities = RARITY_IDS.filter((id) => (r.rarities as unknown[]).includes(id));
  if (r.archetype === 'all' || ARCHETYPE_IDS.includes(r.archetype as ArchetypeId)) q.archetype = r.archetype as ArchetypeId | 'all';
  if (typeof r.element === 'string' && ['all', 'kinetic', 'arc', 'thermal', 'corrosive', 'cryo'].includes(r.element)) q.element = r.element as ElementFilter;
  if (MARK_FILTERS.includes(r.mark as MarkFilter)) q.mark = r.mark as MarkFilter;
  return q;
}

/** 物品的元素（依詞綴；沒有元素詞綴時為動能）。由呼叫端提供（需要資料表），這裡只定義介面。 */
export type ElementOf = (item: Readonly<ItemInstance>) => ElementId | null;
/** 物品的排序用 DPS。 */
export type DpsOf = (item: Readonly<ItemInstance>) => number;

const tierOf = (it: Readonly<ItemInstance>): number => RARITIES[it.rarity]?.tier ?? 0;

/** 篩選與排序（回傳新陣列；同分時維持背包內的順序）。 */
export function queryItems(
  items: readonly ItemInstance[],
  q: Readonly<InventoryQuery>,
  helpers: { elementOf?: ElementOf; dpsOf?: DpsOf } = {},
): ItemInstance[] {
  if (q.category === 'module') return [];
  const rar = q.rarities.length > 0 ? new Set(q.rarities) : null;
  const indexed: { it: ItemInstance; i: number }[] = [];
  items.forEach((it, i) => {
    if (rar && !rar.has(it.rarity)) return;
    if (q.archetype !== 'all' && it.archetype !== q.archetype) return;
    if (q.mark === 'locked' && !it.locked) return;
    if (q.mark === 'junk' && !it.junk) return;
    if (q.mark === 'unmarked' && (it.locked || it.junk)) return;
    if (q.element !== 'all') {
      const el = helpers.elementOf ? helpers.elementOf(it) : null;
      if ((q.element === 'kinetic' ? null : q.element) !== el) return;
    }
    indexed.push({ it, i });
  });
  const typeIndex = (a: ArchetypeId): number => ARCHETYPE_IDS.indexOf(a);
  const dps = helpers.dpsOf;
  const cmp = (a: ItemInstance, b: ItemInstance): number => {
    switch (q.sort) {
      case 'rarity':
        return tierOf(b) - tierOf(a) || b.itemLevel - a.itemLevel || b.acquiredAt - a.acquiredAt;
      case 'level':
        return b.itemLevel - a.itemLevel || tierOf(b) - tierOf(a) || b.acquiredAt - a.acquiredAt;
      case 'type':
        return typeIndex(a.archetype) - typeIndex(b.archetype) || tierOf(b) - tierOf(a) || b.itemLevel - a.itemLevel;
      case 'acquired':
        return b.acquiredAt - a.acquiredAt;
      case 'dps':
        return dps ? dps(b) - dps(a) || tierOf(b) - tierOf(a) : tierOf(b) - tierOf(a);
    }
  };
  indexed.sort((x, y) => cmp(x.it, y.it) || x.i - y.i);
  return indexed.map((x) => x.it);
}

// ── 模型 ─────────────────────────────────────────────────

export interface InventoryOptions {
  backpack: Backpack;
  weapons: InventoryWeapons;
  /** 物品 → 武器定義（WeaponGenerator.toWeaponDef；測試可注入）。 */
  toDef: (item: Readonly<ItemInstance>) => WeaponDef;
  /** 各欄的 M1 原型武器（卸下物品時裝回）。 */
  defaults: () => (WeaponDef | null)[];
  config?: InventoryConfig;
}

export class Inventory {
  readonly backpack: Backpack;
  readonly config: InventoryConfig;
  private readonly weapons: InventoryWeapons;
  private readonly toDef: (item: Readonly<ItemInstance>) => WeaponDef;
  private readonly defaults: () => (WeaponDef | null)[];
  private readonly listeners = new Set<InventoryListener>();

  constructor(o: InventoryOptions) {
    this.backpack = o.backpack;
    this.weapons = o.weapons;
    this.toDef = o.toDef;
    this.defaults = o.defaults;
    this.config = o.config ?? INVENTORY_CONFIG;
  }

  /** 內容版本（任何改變都會遞增；介面據此決定是否重畫）。 */
  get version(): number {
    return this.backpack.version;
  }

  get items(): readonly ItemInstance[] {
    return this.backpack.items;
  }

  get count(): number {
    return this.backpack.count;
  }

  get capacity(): number {
    return this.backpack.config.capacity;
  }

  get full(): boolean {
    return this.backpack.full;
  }

  get credits(): number {
    return this.backpack.credits;
  }

  get shards(): number {
    return this.backpack.shards;
  }

  get slotCount(): number {
    return this.weapons.slots.length;
  }

  get activeSlot(): number {
    return this.weapons.activeSlot;
  }

  /** 欄位目前的武器定義（原型或物品）。 */
  slotDef(slot: number): Readonly<WeaponDef> | null {
    return this.weapons.slots[slot]?.def ?? null;
  }

  /** 欄位裡的物品（M1 原型為 null）。 */
  slotItem(slot: number): ItemInstance | null {
    return this.backpack.equippedAt(slot, this.weapons.slots[slot]?.def.id);
  }

  /** 物品所在的武器欄（不在欄位時 -1）。 */
  slotOf(uid: string): number {
    for (let i = 0; i < this.weapons.slots.length; i++) if (this.slotItem(i)?.uid === uid) return i;
    return -1;
  }

  /** 背包或武器欄裡的物品。 */
  find(uid: string): ItemInstance | null {
    const i = this.backpack.indexOf(uid);
    if (i >= 0) return this.backpack.items[i] ?? null;
    const s = this.slotOf(uid);
    return s >= 0 ? this.slotItem(s) : null;
  }

  subscribe(listener: InventoryListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(e: InventoryEvent): void {
    for (const l of [...this.listeners]) l(e);
  }

  private deny(reason: InventoryDenied): InventoryResult {
    this.emit({ type: 'denied', reason });
    return { ok: false, reason };
  }

  /** 把物品（背包或另一欄）裝備到欄位。 */
  equip(uid: string, slot: number): InventoryResult {
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.weapons.slots.length) return this.deny('slot');
    const bpIndex = this.backpack.indexOf(uid);
    const fromSlot = bpIndex < 0 ? this.slotOf(uid) : -1;
    if (bpIndex < 0 && fromSlot < 0) return this.deny('missing');
    if (fromSlot === slot) return this.deny('same');
    const item = bpIndex >= 0 ? this.backpack.items[bpIndex]! : this.slotItem(fromSlot)!;
    let def: WeaponDef;
    try {
      def = this.toDef(item);
    } catch {
      return this.deny('invalid');
    }
    const replaced = this.slotItem(slot);
    if (fromSlot >= 0) {
      // 兩欄交換；目標欄是原型時，來源欄恢復它自己的原型（存檔中沒有物品的欄位一律是該欄的原型）。
      const targetItem = replaced;
      this.weapons.equip(slot, def);
      this.backpack.setEquipped(slot, item);
      if (targetItem) {
        this.weapons.equip(fromSlot, this.toDef(targetItem));
        this.backpack.setEquipped(fromSlot, targetItem);
      } else {
        this.weapons.equip(fromSlot, this.defaults()[fromSlot] ?? null);
        this.backpack.setEquipped(fromSlot, null);
      }
    } else {
      this.backpack.remove(uid);
      if (item.junk) item.junk = false;
      this.weapons.equip(slot, def);
      this.backpack.setEquipped(slot, item);
      if (replaced) this.backpack.insertAt(bpIndex, replaced);
    }
    this.emit({ type: 'equip', item, slot, replaced: fromSlot >= 0 ? null : replaced });
    return { ok: true };
  }

  /** 卸下欄位的物品（放回背包，欄位恢復原型武器）。 */
  unequip(slot: number): InventoryResult {
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.weapons.slots.length) return this.deny('slot');
    const item = this.slotItem(slot);
    if (!item) return this.deny('missing');
    if (this.backpack.full) return this.deny('full');
    this.weapons.equip(slot, this.defaults()[slot] ?? null);
    this.backpack.setEquipped(slot, null);
    this.backpack.insertAt(0, item);
    this.emit({ type: 'unequip', item, slot });
    return { ok: true };
  }

  setLocked(uid: string, locked: boolean): InventoryResult {
    const item = this.find(uid);
    if (!item) return this.deny('missing');
    if (item.locked === locked) return { ok: true };
    item.locked = locked;
    if (locked && item.junk) item.junk = false;
    this.backpack.touch();
    this.emit({ type: 'lock', item, locked });
    return { ok: true };
  }

  toggleLock(uid: string): InventoryResult {
    const item = this.find(uid);
    return item ? this.setLocked(uid, !item.locked) : this.deny('missing');
  }

  setJunk(uid: string, junk: boolean): InventoryResult {
    const i = this.backpack.indexOf(uid);
    if (i < 0) return this.deny(this.slotOf(uid) >= 0 ? 'equipped' : 'missing');
    const item = this.backpack.items[i]!;
    if (item.junk === junk) return { ok: true };
    if (junk && item.locked) return this.deny('locked');
    item.junk = junk;
    this.backpack.touch();
    this.emit({ type: 'junk', item, junk });
    return { ok: true };
  }

  toggleJunk(uid: string): InventoryResult {
    const item = this.find(uid);
    return item ? this.setJunk(uid, !item.junk) : this.deny('missing');
  }

  /** 分解得到的晶核碎片。 */
  salvageValue(item: Readonly<ItemInstance>): number {
    return salvageShards(item.rarity, item.itemLevel, this.config.salvage);
  }

  /** 分解前是否需要二次確認（沒有標記垃圾、稀有度 ≥ confirmFromTier）。 */
  needsConfirm(item: Readonly<ItemInstance>): boolean {
    return !item.junk && (RARITIES[item.rarity]?.tier ?? 0) >= this.config.salvage.confirmFromTier;
  }

  /** 能不能分解（回傳拒絕原因；可以時 null）。 */
  salvageBlock(uid: string): InventoryDenied | null {
    const i = this.backpack.indexOf(uid);
    if (i < 0) return this.slotOf(uid) >= 0 ? 'equipped' : 'missing';
    return this.backpack.items[i]!.locked ? 'locked' : null;
  }

  salvage(uid: string): InventoryResult {
    const block = this.salvageBlock(uid);
    if (block) return this.deny(block);
    const item = this.backpack.remove(uid)!;
    const shards = this.backpack.addShards(this.salvageValue(item));
    this.emit({ type: 'salvage', items: [item], shards });
    return { ok: true, shards, count: 1 };
  }

  /** 背包內標記為垃圾（且沒有鎖定）的物品。 */
  junkItems(): ItemInstance[] {
    return this.backpack.items.filter((it) => it.junk && !it.locked);
  }

  /** 一鍵分解所有垃圾。 */
  salvageJunk(): InventoryResult {
    const junk = this.junkItems();
    if (junk.length === 0) return this.deny('missing');
    let total = 0;
    for (const it of junk) total += this.salvageValue(it);
    const keep = this.backpack.items.filter((it) => !(it.junk && !it.locked));
    this.backpack.items.length = 0;
    this.backpack.items.push(...keep);
    const shards = this.backpack.addShards(total);
    this.backpack.touch();
    this.emit({ type: 'salvage', items: junk, shards });
    return { ok: true, shards, count: junk.length };
  }
}

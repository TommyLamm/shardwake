// 軍需官（商人，M4-02）：庫存生成、買賣價格、買回清單。純邏輯（不碰 DOM），介面在 ui/vendor/。
//
// - 庫存：每次從任務回來刷新（refresh(任務次數)）；種子 = hash(VENDOR_CONFIG.seed, 任務次數)，同一個任務次數永遠得到同一批物品
//   （測試檢查可重現）。生成後存進存檔（買走的物品不會在重新整理後回來）。
// - 價格：依稀有度與等級（HubConfig.ts 的公式）；買價、賣價都即時依 VENDOR_CONFIG 計算（調參面板改了立刻生效），
//   買回價則固定為賣出時拿到的晶幣。
// - 買回：最近賣掉的 buybackSize 件（新的在前；滿了丟掉最舊的）；刷新庫存不會清空買回清單。
// - 交易對象是背包（Backpack）：買入需要晶幣與空位；賣出不能賣鎖定的物品（裝備中的物品不在背包清單內，本來就不能賣）。
import { generateModule } from '@/gear/ModuleGenerator';
import type { GearItem } from '@/gear/ModuleItem';
import { VENDOR_CONFIG, type VendorConfig } from '@/hub/HubConfig';
import type { Backpack } from '@/loot/Backpack';
import { RARITIES, RARITY_IDS, type RarityId } from '@/loot/tables/rarity';
import { generate } from '@/loot/WeaponGenerator';
import { Rng, hashSeed } from '@/core/Rng';

export type VendorDenied = 'missing' | 'credits' | 'full' | 'locked';
export type VendorResult = { ok: true; price: number; item: GearItem } | { ok: false; reason: VendorDenied };

export interface BuybackEntry {
  item: GearItem;
  /** 賣出時拿到的晶幣（= 買回價）。 */
  price: number;
}

/** 商人的狀態（存檔內容）。 */
export interface VendorState {
  /** 目前庫存對應的任務次數（-1 = 尚未生成）。 */
  refresh: number;
  stock: GearItem[];
  buyback: BuybackEntry[];
}

export type VendorEvent =
  | { type: 'refresh'; refresh: number }
  | { type: 'buy'; item: GearItem; price: number }
  | { type: 'sell'; item: GearItem; price: number }
  | { type: 'buyback'; item: GearItem; price: number }
  | { type: 'denied'; reason: VendorDenied };

const round = (v: number, unit: number): number => {
  const u = Math.max(1, Math.round(unit));
  return Math.max(u, Math.round(v / u) * u);
};

/** 物品的買價（晶幣）。 */
export function buyPrice(item: Readonly<Pick<GearItem, 'rarity' | 'itemLevel' | 'kind'>>, cfg: Readonly<VendorConfig> = VENDOR_CONFIG): number {
  const base = cfg.basePrice[item.rarity] ?? 0;
  const lvl = Math.max(1, Math.floor(Number.isFinite(item.itemLevel) ? item.itemLevel : 1));
  const scale = item.kind === 'module' ? Math.max(0, cfg.modulePriceScale) : 1;
  return round(base * (1 + Math.max(0, cfg.perLevel) * (lvl - 1)) * scale, cfg.priceRound);
}

/** 物品的賣價（晶幣；至少 1）。 */
export function sellPrice(item: Readonly<Pick<GearItem, 'rarity' | 'itemLevel' | 'kind'>>, cfg: Readonly<VendorConfig> = VENDOR_CONFIG): number {
  return Math.max(1, Math.round(buyPrice(item, cfg) * Math.max(0, Math.min(1, cfg.sellRatio))));
}

/** 任務次數 → 庫存種子。 */
export function vendorSeed(refresh: number, cfg: Readonly<VendorConfig> = VENDOR_CONFIG): number {
  return (hashSeed(`shardwake:vendor:${Math.max(0, Math.floor(refresh))}`) ^ (cfg.seed >>> 0)) >>> 0;
}

/**
 * 生成庫存（純函式：同一個任務次數與設定 → 完全相同的物品）。武器在前、模組在後，各自依稀有度（高到低）排序。
 * 物品的 acquiredAt 為 0（買入時才寫入）。levelBonus：最高已解鎖難度的等級加成（M5-03）。
 */
export function generateStock(refresh: number, cfg: Readonly<VendorConfig> = VENDOR_CONFIG, levelBonus = 0): GearItem[] {
  const base = Math.round(cfg.level + Math.max(0, cfg.levelFollow) * Math.max(0, levelBonus));
  const rng = new Rng(vendorSeed(refresh, cfg));
  const pickRarity = (): RarityId => rng.weighted(RARITY_IDS, (id) => cfg.rarityWeights[id] ?? 0) ?? 'uncommon';
  const pickLevel = (): number => Math.max(1, Math.min(50, base + rng.int(cfg.levelOffsetMin, cfg.levelOffsetMax)));
  const weapons: GearItem[] = [];
  const uids = new Set<string>();
  for (let i = 0; i < Math.max(0, Math.floor(cfg.weaponStock)); i++) {
    const rarity = pickRarity();
    const level = pickLevel();
    const seed = rng.nextUint32();
    const item = generate({ level, seed, rarity });
    if (uids.has(item.uid)) continue;
    uids.add(item.uid);
    weapons.push(item);
  }
  const modules: GearItem[] = [];
  for (let i = 0; i < Math.max(0, Math.floor(cfg.moduleStock)); i++) {
    const rarity = pickRarity();
    const level = pickLevel();
    const seed = rng.nextUint32();
    const item = generateModule({ level, seed, rarity });
    if (uids.has(item.uid)) continue;
    uids.add(item.uid);
    modules.push(item);
  }
  const tier = (it: GearItem): number => RARITIES[it.rarity]?.tier ?? 0;
  const order = (a: GearItem, b: GearItem): number => tier(b) - tier(a) || b.itemLevel - a.itemLevel;
  return [...weapons.sort(order), ...modules.sort(order)];
}

export interface VendorOptions {
  config?: VendorConfig;
  now?: () => number;
  /** 最高已解鎖難度的等級加成（M5-03；補貨時讀取）。 */
  levelBonus?: () => number;
}

export class Vendor {
  readonly config: VendorConfig;
  private readonly now: () => number;
  private readonly levelBonus: () => number;
  private state: VendorState = { refresh: -1, stock: [], buyback: [] };
  private readonly listeners = new Set<(e: VendorEvent) => void>();
  /** 內容改變的次數（存檔與介面比對用）。 */
  version = 0;

  constructor(options: VendorOptions = {}) {
    this.config = options.config ?? VENDOR_CONFIG;
    this.now = options.now ?? (() => Date.now());
    this.levelBonus = options.levelBonus ?? (() => 0);
  }

  get refreshIndex(): number {
    return this.state.refresh;
  }

  get stock(): readonly GearItem[] {
    return this.state.stock;
  }

  get buyback(): readonly BuybackEntry[] {
    return this.state.buyback;
  }

  on(listener: (e: VendorEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(e: VendorEvent): void {
    for (const l of [...this.listeners]) l(e);
  }

  private changed(): void {
    this.version++;
  }

  /** 庫存不是這個任務次數的就重新生成（買回清單保留）；回傳是否刷新。 */
  refresh(missionCount: number): boolean {
    const n = Math.max(0, Math.floor(Number.isFinite(missionCount) ? missionCount : 0));
    if (this.state.refresh === n) return false;
    this.state.refresh = n;
    this.state.stock = generateStock(n, this.config, this.levelBonus());
    this.changed();
    this.emit({ type: 'refresh', refresh: n });
    return true;
  }

  /** 強制以目前的任務次數重新生成（調參面板改了庫存設定後）。 */
  regenerate(): void {
    const n = Math.max(0, this.state.refresh);
    this.state.refresh = -1;
    this.refresh(n);
  }

  priceOf(item: Readonly<GearItem>): number {
    return buyPrice(item, this.config);
  }

  sellValue(item: Readonly<GearItem>): number {
    return sellPrice(item, this.config);
  }

  /** 賣出前要再按一次確認（高稀有度、沒有標記垃圾）。 */
  needsConfirm(item: Readonly<GearItem>): boolean {
    return !item.junk && (RARITIES[item.rarity]?.tier ?? 0) >= this.config.confirmFromTier;
  }

  /** 檢查能不能買（不改狀態）。 */
  buyBlock(uid: string, backpack: Readonly<Backpack>): VendorDenied | null {
    const item = this.state.stock.find((it) => it.uid === uid);
    if (!item) return 'missing';
    if (backpack.full) return 'full';
    if (backpack.credits < this.priceOf(item)) return 'credits';
    return null;
  }

  buy(uid: string, backpack: Backpack): VendorResult {
    const block = this.buyBlock(uid, backpack);
    if (block) return this.deny(block);
    const i = this.state.stock.findIndex((it) => it.uid === uid);
    const item = this.state.stock[i]!;
    const price = this.priceOf(item);
    if (!backpack.spendCredits(price)) return this.deny('credits');
    this.state.stock.splice(i, 1);
    item.acquiredAt = this.now();
    item.junk = false;
    item.locked = false;
    backpack.add(item);
    this.changed();
    this.emit({ type: 'buy', item, price });
    return { ok: true, price, item };
  }

  sellBlock(uid: string, backpack: Readonly<Backpack>): VendorDenied | null {
    const item = backpack.items.find((it) => it.uid === uid);
    if (!item) return 'missing';
    if (item.locked) return 'locked';
    return null;
  }

  sell(uid: string, backpack: Backpack): VendorResult {
    const block = this.sellBlock(uid, backpack);
    if (block) return this.deny(block);
    const item = backpack.remove(uid)!;
    const price = this.sellValue(item);
    backpack.addCredits(price);
    this.pushBuyback(item, price);
    this.changed();
    this.emit({ type: 'sell', item, price });
    return { ok: true, price, item };
  }

  /** 賣出背包裡所有標記垃圾（且未鎖定）的物品；回傳件數與晶幣。 */
  sellJunk(backpack: Backpack): { count: number; credits: number } {
    const junk = backpack.items.filter((it) => it.junk && !it.locked);
    let credits = 0;
    for (const it of junk) {
      const r = this.sell(it.uid, backpack);
      if (r.ok) credits += r.price;
    }
    return { count: junk.length, credits };
  }

  buybackBlock(uid: string, backpack: Readonly<Backpack>): VendorDenied | null {
    const entry = this.state.buyback.find((e) => e.item.uid === uid);
    if (!entry) return 'missing';
    if (backpack.full) return 'full';
    if (backpack.credits < entry.price) return 'credits';
    return null;
  }

  buyBack(uid: string, backpack: Backpack): VendorResult {
    const block = this.buybackBlock(uid, backpack);
    if (block) return this.deny(block);
    const i = this.state.buyback.findIndex((e) => e.item.uid === uid);
    const { item, price } = this.state.buyback[i]!;
    if (!backpack.spendCredits(price)) return this.deny('credits');
    this.state.buyback.splice(i, 1);
    item.junk = false;
    backpack.add(item);
    this.changed();
    this.emit({ type: 'buyback', item, price });
    return { ok: true, price, item };
  }

  private pushBuyback(item: GearItem, price: number): void {
    const list = this.state.buyback;
    const existing = list.findIndex((e) => e.item.uid === item.uid);
    if (existing >= 0) list.splice(existing, 1);
    list.unshift({ item, price });
    const cap = Math.max(0, Math.floor(this.config.buybackSize));
    if (list.length > cap) list.length = cap;
  }

  private deny(reason: VendorDenied): VendorResult {
    this.emit({ type: 'denied', reason });
    return { ok: false, reason };
  }

  /** 目前狀態（存檔寫入；物品是同一個物件，序列化由存檔負責）。 */
  snapshot(): VendorState {
    return { refresh: this.state.refresh, stock: [...this.state.stock], buyback: this.state.buyback.map((e) => ({ ...e })) };
  }

  /** 以存檔內容取代（null = 沒有存過：清空，等 refresh 生成）。買回清單超過上限時保留最新的。 */
  restore(state: Readonly<VendorState> | null): void {
    if (!state) this.state = { refresh: -1, stock: [], buyback: [] };
    else {
      const cap = Math.max(0, Math.floor(this.config.buybackSize));
      this.state = {
        refresh: Number.isInteger(state.refresh) ? state.refresh : -1,
        stock: [...state.stock],
        buyback: state.buyback.slice(0, cap).map((e) => ({ item: e.item, price: Math.max(0, Math.round(e.price)) })),
      };
    }
    this.changed();
  }
}

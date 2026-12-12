// 倉庫（M4-02）：錨點站的長期存放空間（容量 STASH_CONFIG.capacity = 200，武器與模組共用）。純邏輯，介面在 ui/stash/。
//
// - 只和背包清單（Backpack.items）交換物品：武器欄與模組欄裝備中的物品不在背包清單內，要先卸下才能存入。
// - 存入／取出依給定的順序逐件搬移，目的地滿了就停（回傳搬了幾件與 'full'）；鎖定、垃圾標記跟著物品走。
// - 讀檔時超過容量也全部保留（不丟掉玩家的物品），只是滿了不能再存入。
import type { GearItem } from '@/gear/ModuleItem';
import { STASH_CONFIG, type StashConfig } from '@/hub/HubConfig';
import type { Backpack } from '@/loot/Backpack';

export interface TransferResult {
  /** 實際搬移的件數。 */
  moved: number;
  /** 目的地滿了而沒有搬完（或找不到物品）的件數。 */
  skipped: number;
  /** 目的地滿了。 */
  full: boolean;
}

export type StashEvent = { type: 'deposit' | 'withdraw'; items: readonly GearItem[] } | { type: 'full'; target: 'stash' | 'backpack' };

export class Stash {
  readonly config: StashConfig;
  readonly items: GearItem[] = [];
  /** 內容改變的次數（存檔與介面比對用）。 */
  version = 0;
  private readonly listeners = new Set<(e: StashEvent) => void>();

  constructor(config: StashConfig = STASH_CONFIG) {
    this.config = config;
  }

  get capacity(): number {
    return Math.max(0, Math.floor(this.config.capacity));
  }

  get count(): number {
    return this.items.length;
  }

  get free(): number {
    return Math.max(0, this.capacity - this.items.length);
  }

  get full(): boolean {
    return this.items.length >= this.capacity;
  }

  on(listener: (e: StashEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(e: StashEvent): void {
    for (const l of [...this.listeners]) l(e);
  }

  find(uid: string): GearItem | null {
    return this.items.find((it) => it.uid === uid) ?? null;
  }

  /** 背包 → 倉庫（依 uids 的順序；倉庫滿了就停）。 */
  deposit(uids: readonly string[], backpack: Backpack): TransferResult {
    const moved: GearItem[] = [];
    let skipped = 0;
    let full = false;
    for (const uid of uids) {
      if (this.full) {
        full = true;
        skipped++;
        continue;
      }
      const item = backpack.remove(uid);
      if (!item) {
        skipped++;
        continue;
      }
      this.items.push(item);
      moved.push(item);
    }
    if (moved.length > 0) {
      this.version++;
      this.emit({ type: 'deposit', items: moved });
    }
    if (full) this.emit({ type: 'full', target: 'stash' });
    return { moved: moved.length, skipped, full };
  }

  /** 倉庫 → 背包（依 uids 的順序；背包滿了就停）。 */
  withdraw(uids: readonly string[], backpack: Backpack): TransferResult {
    const moved: GearItem[] = [];
    let skipped = 0;
    let full = false;
    for (const uid of uids) {
      if (backpack.full) {
        full = true;
        skipped++;
        continue;
      }
      const i = this.items.findIndex((it) => it.uid === uid);
      if (i < 0) {
        skipped++;
        continue;
      }
      const [item] = this.items.splice(i, 1);
      backpack.add(item!);
      moved.push(item!);
    }
    if (moved.length > 0) {
      this.version++;
      this.emit({ type: 'withdraw', items: moved });
    }
    if (full) this.emit({ type: 'full', target: 'backpack' });
    return { moved: moved.length, skipped, full };
  }

  /** 背包全部存入（filter 可篩選，例如只存武器；預設不含垃圾以外的條件）。 */
  depositAll(backpack: Backpack, filter: (it: Readonly<GearItem>) => boolean = () => true): TransferResult {
    return this.deposit(
      backpack.items.filter((it) => filter(it)).map((it) => it.uid),
      backpack,
    );
  }

  /** 倉庫全部取出到背包（背包滿了就停）。 */
  withdrawAll(backpack: Backpack, filter: (it: Readonly<GearItem>) => boolean = () => true): TransferResult {
    return this.withdraw(
      this.items.filter((it) => filter(it)).map((it) => it.uid),
      backpack,
    );
  }

  /** 物品旗標（鎖定、垃圾）改變時呼叫：觸發存檔與介面更新。 */
  touch(): void {
    this.version++;
  }

  /** 以存檔內容取代（超過容量時仍全部放入）。 */
  restore(items: readonly GearItem[]): void {
    this.items.length = 0;
    this.items.push(...items);
    this.version++;
  }
}

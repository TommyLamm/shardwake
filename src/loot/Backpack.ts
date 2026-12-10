// 背包與錢包（M2-03 的最小版本）：拾取的武器、晶幣，以及各武器欄目前裝備的物品。
// 存檔由 M2-04 的 save/SaveBinding.ts 負責（讀檔時呼叫 restore，內容改變時 version 遞增觸發存檔）；
// 背包介面與 Inventory 模型是 M2-05，到時候由它取代或接手這份資料。
// equipped[slot] 記錄欄位裡的武器是哪一件物品（M1 的原型武器沒有物品，為 null）；以 WeaponDef.id（= 物品 uid）核對，
// 調參面板「生成器」直接裝備時不會留下過期的紀錄。
import type { ItemInstance } from '@/loot/ItemInstance';

export interface BackpackConfig {
  /** 背包容量（M2-05 的設計為 60）。 */
  capacity: number;
}

export const BACKPACK_CONFIG: BackpackConfig = { capacity: 60 };

export class Backpack {
  readonly config: BackpackConfig;
  readonly items: ItemInstance[] = [];
  /** 各武器欄目前裝備的物品（M1 原型為 null）。 */
  readonly equipped: (ItemInstance | null)[];
  credits = 0;
  /** 內容改變的次數（HUD 與面板比對用）。 */
  version = 0;

  constructor(slots: number, config: BackpackConfig = BACKPACK_CONFIG) {
    this.config = config;
    this.equipped = Array.from({ length: slots }, () => null);
  }

  get count(): number {
    return this.items.length;
  }

  get full(): boolean {
    return this.items.length >= Math.max(0, this.config.capacity);
  }

  /** 放入背包；滿了回傳 false。 */
  add(item: ItemInstance): boolean {
    if (this.full) return false;
    this.items.push(item);
    this.version++;
    return true;
  }

  remove(uid: string): ItemInstance | null {
    const i = this.items.findIndex((it) => it.uid === uid);
    if (i < 0) return null;
    const [it] = this.items.splice(i, 1);
    this.version++;
    return it ?? null;
  }

  addCredits(n: number): number {
    const v = Math.max(0, Math.round(n));
    this.credits += v;
    if (v > 0) this.version++;
    return v;
  }

  /** 欄位裡的物品（武器 id 不符時視為沒有）。 */
  equippedAt(slot: number, weaponId: string | null | undefined): ItemInstance | null {
    const it = this.equipped[slot] ?? null;
    return it && weaponId && it.uid === weaponId ? it : null;
  }

  setEquipped(slot: number, item: ItemInstance | null): void {
    if (slot < 0 || slot >= this.equipped.length) return;
    this.equipped[slot] = item;
    this.version++;
  }

  /** 以存檔內容取代（M2-04）：超過容量時仍全部放入，不丟掉玩家的物品。 */
  restore(items: readonly ItemInstance[], equipped: readonly (ItemInstance | null)[], credits: number): void {
    this.items.length = 0;
    this.items.push(...items);
    for (let i = 0; i < this.equipped.length; i++) this.equipped[i] = equipped[i] ?? null;
    this.credits = Number.isFinite(credits) ? Math.max(0, Math.round(credits)) : 0;
    this.version++;
  }

  clear(): void {
    this.items.length = 0;
    this.equipped.fill(null);
    this.credits = 0;
    this.version++;
  }
}

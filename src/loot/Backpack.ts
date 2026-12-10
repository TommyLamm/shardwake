// 背包與錢包（M2-03 建立）：拾取的武器、晶幣、晶核碎片（M2-05），以及各武器欄目前裝備的物品。
// 存檔由 M2-04 的 save/SaveBinding.ts 負責（讀檔時呼叫 restore，內容改變時 version 遞增觸發存檔）；
// 背包介面的操作（裝備、卸下、鎖定、垃圾、分解、排序與篩選）在 M2-05 的 inventory/Inventory.ts，這裡只是資料。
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
  /** 晶核碎片（M2-05：分解物品取得，M5-03 製作使用）。 */
  shards = 0;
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

  /** 放到指定位置（M2-05：裝備交換時，換下的物品放回原本的位置）；不檢查容量。 */
  insertAt(index: number, item: ItemInstance): void {
    const i = Math.max(0, Math.min(this.items.length, Math.floor(index)));
    this.items.splice(i, 0, item);
    this.version++;
  }

  indexOf(uid: string): number {
    return this.items.findIndex((it) => it.uid === uid);
  }

  /** 物品的旗標（鎖定、垃圾）改變時呼叫：觸發存檔與介面更新。 */
  touch(): void {
    this.version++;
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

  addShards(n: number): number {
    const v = Math.max(0, Math.round(n));
    this.shards += v;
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
  restore(items: readonly ItemInstance[], equipped: readonly (ItemInstance | null)[], credits: number, shards = 0): void {
    this.items.length = 0;
    this.items.push(...items);
    for (let i = 0; i < this.equipped.length; i++) this.equipped[i] = equipped[i] ?? null;
    this.credits = Number.isFinite(credits) ? Math.max(0, Math.round(credits)) : 0;
    this.shards = Number.isFinite(shards) ? Math.max(0, Math.round(shards)) : 0;
    this.version++;
  }

  clear(): void {
    this.items.length = 0;
    this.equipped.fill(null);
    this.credits = 0;
    this.shards = 0;
    this.version++;
  }
}

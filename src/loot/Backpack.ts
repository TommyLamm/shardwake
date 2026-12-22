// 背包與錢包（M2-03 建立）：拾取的武器、晶幣、晶核碎片（M2-05），以及各武器欄目前裝備的物品。
// 存檔由 M2-04 的 save/SaveBinding.ts 負責（讀檔時呼叫 restore，內容改變時 version 遞增觸發存檔）；
// 背包介面的操作（裝備、卸下、鎖定、垃圾、分解、排序與篩選）在 M2-05 的 inventory/Inventory.ts，這裡只是資料。
// equipped[slot] 記錄欄位裡的武器是哪一件物品（M1 的原型武器沒有物品，為 null）；以 WeaponDef.id（= 物品 uid）核對，
// 調參面板「生成器」直接裝備時不會留下過期的紀錄。
// M2-06：背包裡的物品可以是武器或裝備模組（GearItem）；modules 是各模組欄（護盾、推進器、抓鉤；M5-02 加上手雷、超載核心）裝備的模組
// （不在背包清單內、不佔容量），由 gear/GearSystem 套用到玩家數值。
import type { GearItem, ModuleItem } from '@/gear/ModuleItem';
import { MODULE_SLOT_IDS, moduleSlotRecord, type ModuleSlotId } from '@/gear/ModuleTables';
import type { ItemInstance } from '@/loot/ItemInstance';

export interface BackpackConfig {
  /** 背包容量（M2-05 的設計為 60）。 */
  capacity: number;
}

export const BACKPACK_CONFIG: BackpackConfig = { capacity: 60 };

export class Backpack {
  readonly config: BackpackConfig;
  readonly items: GearItem[] = [];
  /** 各武器欄目前裝備的物品（M1 原型為 null）。 */
  readonly equipped: (ItemInstance | null)[];
  /** 模組欄（M2-06；空欄為 null）。 */
  readonly modules: Record<ModuleSlotId, ModuleItem | null> = moduleSlotRecord(() => null);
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
  add(item: GearItem): boolean {
    if (this.full) return false;
    this.items.push(item);
    this.version++;
    return true;
  }

  /** 放到指定位置（M2-05：裝備交換時，換下的物品放回原本的位置）；不檢查容量。 */
  insertAt(index: number, item: GearItem): void {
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

  remove(uid: string): GearItem | null {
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

  /** 花費晶幣（M4-02 商人）；不夠時回傳 false、不扣款。 */
  spendCredits(n: number): boolean {
    const v = Math.max(0, Math.round(n));
    if (v > this.credits) return false;
    this.credits -= v;
    if (v > 0) this.version++;
    return true;
  }

  addShards(n: number): number {
    const v = Math.max(0, Math.round(n));
    this.shards += v;
    if (v > 0) this.version++;
    return v;
  }

  /** 花費碎片（M5-03 製作）；不夠時回傳 false、不扣。 */
  spendShards(n: number): boolean {
    const v = Math.max(0, Math.round(n));
    if (v > this.shards) return false;
    this.shards -= v;
    if (v > 0) this.version++;
    return true;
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

  /** 模組欄裡的模組。 */
  moduleAt(slot: ModuleSlotId): ModuleItem | null {
    return this.modules[slot] ?? null;
  }

  setModule(slot: ModuleSlotId, item: ModuleItem | null): void {
    if (!(slot in this.modules)) return;
    this.modules[slot] = item;
    this.version++;
  }

  /**
   * 以存檔內容取代（M2-04）：超過容量時仍全部放入，不丟掉玩家的物品。
   * modules（M2-06）：省略時保留目前的模組欄（舊的呼叫端）；模組放錯欄時移回背包。
   */
  restore(
    items: readonly GearItem[],
    equipped: readonly (ItemInstance | null)[],
    credits: number,
    shards = 0,
    modules?: Readonly<Partial<Record<ModuleSlotId, ModuleItem | null>>>,
  ): void {
    this.items.length = 0;
    this.items.push(...items);
    for (let i = 0; i < this.equipped.length; i++) this.equipped[i] = equipped[i] ?? null;
    if (modules) {
      for (const slot of MODULE_SLOT_IDS) {
        const m = modules[slot] ?? null;
        if (m && m.slot !== slot) {
          this.items.push(m);
          this.modules[slot] = null;
        } else this.modules[slot] = m;
      }
    }
    this.credits = Number.isFinite(credits) ? Math.max(0, Math.round(credits)) : 0;
    this.shards = Number.isFinite(shards) ? Math.max(0, Math.round(shards)) : 0;
    this.version++;
  }

  clear(): void {
    this.items.length = 0;
    this.equipped.fill(null);
    for (const slot of MODULE_SLOT_IDS) this.modules[slot] = null;
    this.credits = 0;
    this.shards = 0;
    this.version++;
  }
}

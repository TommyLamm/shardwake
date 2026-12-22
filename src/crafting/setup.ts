// 工坊的組裝（M5-03）：製作規則接到背包、武器欄、模組欄、存檔與調參面板。
import type { DebugPanel } from '@/debug/DebugPanel';
import { CRAFT_CONFIG, CRAFT_PANEL } from '@/crafting/config';
import { craft, craftBlock, craftCost, enhanceCap, type CraftDenied, type CraftRequest, type CraftResult } from '@/crafting/craft';
import type { GearItem } from '@/gear/ModuleItem';
import type { Inventory } from '@/inventory/Inventory';
import type { ItemInstance } from '@/loot/ItemInstance';
import type { SaveSystem } from '@/save/SaveSystem';
import type { WeaponDef } from '@/weapons/WeaponDef';

export interface WorkshopOptions {
  inventory: Inventory;
  weapons: { replaceDef(slot: number, def: WeaponDef): unknown };
  toDef(item: Readonly<ItemInstance>): WeaponDef;
  gear: { sync(force?: boolean): number };
  stats: { clear(): void };
  save: Pick<SaveSystem, 'request' | 'flush'>;
  /** 已解鎖的難度數（強化上限）。 */
  unlocked(): number;
  panel?: DebugPanel;
}

export function setupWorkshop(o: WorkshopOptions) {
  const cfg = CRAFT_CONFIG;
  const bp = o.inventory.backpack;
  o.panel?.bindConfig('工坊', cfg, CRAFT_PANEL, { expanded: false });
  o.panel?.bindButtons('工坊', [
    { title: '晶幣 +10000', onClick: () => void bp.addCredits(10000) },
    { title: '碎片 +1000', onClick: () => void bp.addShards(1000) },
  ]);
  const cap = (): number => enhanceCap(o.unlocked(), cfg);
  return {
    config: cfg,
    cap,
    cost: (item: Readonly<GearItem>, req: Readonly<CraftRequest>) => craftCost(item, req, cfg),
    block: (item: Readonly<GearItem> | null, req: Readonly<CraftRequest>): CraftDenied | null => craftBlock(item, req, bp, cap(), cfg),
    /** 製作背包或裝備中的一件物品；成功時裝備中的數值立即更新並立即存檔（重新整理不能重抽）。 */
    craft(uid: string, req: Readonly<CraftRequest>): CraftResult {
      const slot = o.inventory.slotOf(uid);
      const module = o.inventory.moduleSlotOf(uid) !== null;
      const r = craft(o.inventory.find(uid), req, bp, cap(), cfg);
      if (!r.ok) return r;
      o.stats.clear();
      if (slot >= 0 && r.item.kind === 'weapon') o.weapons.replaceDef(slot, o.toDef(r.item));
      if (module) o.gear.sync(true);
      bp.touch();
      o.save.request('craft');
      void o.save.flush('craft');
      return r;
    },
  };
}

export type Workshop = ReturnType<typeof setupWorkshop>;

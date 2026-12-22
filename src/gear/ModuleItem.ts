// 模組物品（M2-06）：背包與存檔裡的一件裝備模組（護盾、推進器、抓鉤）。和武器（loot/ItemInstance.ts）一樣只存正規化擲骰值，
// 最終數值 = 目前資料表的範圍 × 擲骰值（ModuleGenerator.moduleEffects），所以平衡調整也套用到舊物品。
// 序列化帶 format（模組物品自己的格式號；存檔的逐版遷移見 save/migrations.ts 的 MODULE_ITEM_MIGRATIONS）。
//
// 背包裡的物品是 GearItem = 武器（ItemInstance，kind 'weapon'）| 模組（ModuleItem，kind 'module'）。
import { isCraftCount, type ItemInstance } from '@/loot/ItemInstance';
import { isRarityId, type RarityId } from '@/loot/tables/rarity';
import { isModuleSlotId, type ModuleSlotId } from '@/gear/ModuleTables';

/** 模組物品格式版本（改格式時遞增並在 save/migrations.ts 加遷移）。 */
export const MODULE_ITEM_FORMAT = 1;

/** 詞綴欄位：id 為 null 表示空欄位；roll 為詞綴自己的擲骰值（0–1）；tier 為 1–3（空欄位 0）。 */
export interface ModuleAffixSlot {
  kind: 'normal' | 'legendary';
  id: string | null;
  roll: number;
  tier: number;
}

export interface ModuleItem {
  uid: string;
  kind: 'module';
  slot: ModuleSlotId;
  rarity: RarityId;
  itemLevel: number;
  seed: number;
  /** 基礎數值的擲骰值（key = ModuleStatDef.id）。 */
  rolls: Record<string, number>;
  affixes: ModuleAffixSlot[];
  name: string;
  locked: boolean;
  junk: boolean;
  acquiredAt: number;
  /** 類型（M5-02：手雷種類、超載核心種類；其他模組省略）。不認得的 id 原樣保留，效果用該欄的預設類型。 */
  variant?: string;
  /** 改造次數（M5-03 工坊；0 時省略）。 */
  crafts?: number;
}

/** 背包裡的任何物品。 */
export type GearItem = ItemInstance | ModuleItem;

export function isModuleItem(x: Readonly<GearItem> | null | undefined): x is ModuleItem {
  return x?.kind === 'module';
}

export function isWeaponItem(x: Readonly<GearItem> | null | undefined): x is ItemInstance {
  return x?.kind === 'weapon';
}

export type SerializedModule = ModuleItem & { format: number };

export function serializeModule(item: Readonly<ModuleItem>): SerializedModule {
  return {
    format: MODULE_ITEM_FORMAT,
    uid: item.uid,
    kind: 'module',
    slot: item.slot,
    rarity: item.rarity,
    itemLevel: item.itemLevel,
    seed: item.seed,
    rolls: { ...item.rolls },
    affixes: item.affixes.map((a) => ({ ...a })),
    name: item.name,
    locked: item.locked,
    junk: item.junk,
    acquiredAt: item.acquiredAt,
    ...(item.variant !== undefined ? { variant: item.variant } : {}),
    ...(isCraftCount(item.crafts) ? { crafts: item.crafts } : {}),
  };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isRoll = (x: unknown): x is number => isNum(x) && x >= 0 && x <= 1;

/** 檢查序列化的模組；回傳錯誤清單（空 = 合法）。不認得的詞綴 id 允許（效果略過，較新版本的詞綴不會讓物品消失）。 */
export function validateSerializedModule(raw: unknown): string[] {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null) return ['模組必須是物件'];
  const r = raw as Record<string, unknown>;
  if (r.format !== MODULE_ITEM_FORMAT) errors.push(`format 必須是 ${MODULE_ITEM_FORMAT}`);
  if (typeof r.uid !== 'string' || r.uid.length === 0) errors.push('uid 必須是非空字串');
  if (r.kind !== 'module') errors.push("kind 必須是 'module'");
  if (!isModuleSlotId(r.slot)) errors.push('slot 不認得');
  if (!isRarityId(r.rarity)) errors.push('rarity 不認得');
  if (!isNum(r.itemLevel) || !Number.isInteger(r.itemLevel) || r.itemLevel < 1) errors.push('itemLevel 必須是正整數');
  if (!isNum(r.seed) || !Number.isInteger(r.seed) || r.seed < 0 || r.seed > 0xffffffff) errors.push('seed 必須是 32 位元無號整數');
  const rolls = r.rolls as Record<string, unknown> | undefined;
  if (typeof rolls !== 'object' || rolls === null || Array.isArray(rolls)) errors.push('rolls 必須是物件');
  else for (const [k, v] of Object.entries(rolls)) if (!isRoll(v)) errors.push(`rolls.${k} 必須在 0–1`);
  if (!Array.isArray(r.affixes)) errors.push('affixes 必須是陣列');
  else
    r.affixes.forEach((a: unknown, i) => {
      const s = a as Record<string, unknown> | null;
      if (typeof s !== 'object' || s === null) return void errors.push(`affixes[${i}] 必須是物件`);
      if (s.kind !== 'normal' && s.kind !== 'legendary') errors.push(`affixes[${i}].kind 不認得`);
      if (s.id !== null && typeof s.id !== 'string') errors.push(`affixes[${i}].id 必須是字串或 null`);
      if (!isRoll(s.roll)) errors.push(`affixes[${i}].roll 必須在 0–1`);
      if (!isNum(s.tier) || !Number.isInteger(s.tier) || s.tier < 0 || s.tier > 3) errors.push(`affixes[${i}].tier 必須是 0–3 的整數`);
    });
  if (typeof r.name !== 'string') errors.push('name 必須是字串');
  if (typeof r.locked !== 'boolean') errors.push('locked 必須是布林值');
  if (typeof r.junk !== 'boolean') errors.push('junk 必須是布林值');
  if (!isNum(r.acquiredAt)) errors.push('acquiredAt 必須是數字');
  if (r.variant !== undefined && (typeof r.variant !== 'string' || r.variant.length === 0 || r.variant.length > 64)) errors.push('variant 必須是 1–64 字的字串');
  return errors;
}

/** 讀回模組（不合法時回傳 null）。 */
export function parseModule(raw: unknown): ModuleItem | null {
  if (validateSerializedModule(raw).length > 0) return null;
  const { format: _format, ...item } = serializeModule(raw as SerializedModule);
  return item;
}

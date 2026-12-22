// 物品實例（M2-01）：背包與存檔裡的一件物品。只存「正規化擲骰值」（每個數值 0–1），不存最終數值：
// 最終數值 = 目前資料表的範圍 × 擲骰值（WeaponGenerator.toWeaponDef），所以存檔小、平衡調整也套用到舊物品。
// 序列化帶 format 版本欄位（M2-04 的存檔遷移依此逐版升級）。
import { isManufacturerId, type ManufacturerId } from '@/loot/tables/manufacturers';
import { isRarityId, type RarityId } from '@/loot/tables/rarity';
import { STAT_IDS, isArchetypeId, type ArchetypeId, type StatId } from '@/loot/tables/weaponTypes';

/** 物品格式版本（改格式時遞增並在 M2-04 加遷移）。 */
export const ITEM_FORMAT = 1;

/** 詞綴欄位種類：一般、傳說、原型專屬。 */
export type AffixSlotKind = 'normal' | 'legendary' | 'unique';

/**
 * 詞綴欄位（M2-01 依稀有度保留空位，M2-02 填入 id 與等級）：id 為 null 表示空欄位；roll 為詞綴自己的正規化擲骰值（0–1，
 * 在等級的數值範圍內內插）；tier 為詞綴等級 1–3（傳說與原型專屬固定 3；空欄位 0）。
 */
export interface AffixSlot {
  kind: AffixSlotKind;
  id: string | null;
  roll: number;
  tier: number;
}

/** 擲骰值：每個數值一個（0–1）；quirk 為拾荒聯合的怪癖選擇。 */
export type ItemRolls = Record<StatId, number> & { quirk: number };

export interface ItemInstance {
  /** 物品唯一 id（由種子決定；也是 WeaponDef.id）。 */
  uid: string;
  kind: 'weapon';
  archetype: ArchetypeId;
  manufacturer: ManufacturerId;
  rarity: RarityId;
  itemLevel: number;
  /** 生成用的種子（32 位元無號整數）：同種子同條件 → 同一件物品。 */
  seed: number;
  rolls: ItemRolls;
  affixes: AffixSlot[];
  /** 原型武器的 id（uniques.ts）。 */
  uniqueId?: string;
  name: string;
  locked: boolean;
  junk: boolean;
  /** 取得時間（ms，Date.now；生成器預設 0，由拾取端寫入）。 */
  acquiredAt: number;
  /** 改造次數（M5-03 工坊的重鑄與注入；0 時省略）：決定下一次重鑄的亂數與費用。 */
  crafts?: number;
}

/** 序列化後的物品（JSON 相容）。 */
export type SerializedItem = ItemInstance & { format: number };

export function serializeItem(item: Readonly<ItemInstance>): SerializedItem {
  const out: SerializedItem = {
    format: ITEM_FORMAT,
    uid: item.uid,
    kind: item.kind,
    archetype: item.archetype,
    manufacturer: item.manufacturer,
    rarity: item.rarity,
    itemLevel: item.itemLevel,
    seed: item.seed,
    rolls: { ...item.rolls },
    affixes: item.affixes.map((a) => ({ ...a })),
    name: item.name,
    locked: item.locked,
    junk: item.junk,
    acquiredAt: item.acquiredAt,
  };
  if (item.uniqueId !== undefined) out.uniqueId = item.uniqueId;
  if (isCraftCount(item.crafts)) out.crafts = item.crafts;
  return out;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isRoll = (x: unknown): x is number => isNum(x) && x >= 0 && x <= 1;

/** 合法的改造次數（不合法時當成沒有，不判定物品損毀）。 */
export function isCraftCount(x: unknown): x is number {
  return isNum(x) && Number.isInteger(x) && x > 0 && x <= 1e6;
}

/** 檢查序列化的物品；回傳錯誤清單（空 = 合法）。不認得的 format 視為錯誤（交給 M2-04 的遷移）。 */
export function validateSerializedItem(raw: unknown): string[] {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null) return ['物品必須是物件'];
  const r = raw as Record<string, unknown>;
  if (r.format !== ITEM_FORMAT) errors.push(`format 必須是 ${ITEM_FORMAT}`);
  if (typeof r.uid !== 'string' || r.uid.length === 0) errors.push('uid 必須是非空字串');
  if (r.kind !== 'weapon') errors.push("kind 必須是 'weapon'");
  if (!isArchetypeId(r.archetype)) errors.push('archetype 不認得');
  if (!isManufacturerId(r.manufacturer)) errors.push('manufacturer 不認得');
  if (!isRarityId(r.rarity)) errors.push('rarity 不認得');
  if (!isNum(r.itemLevel) || !Number.isInteger(r.itemLevel) || r.itemLevel < 1) errors.push('itemLevel 必須是正整數');
  if (!isNum(r.seed) || !Number.isInteger(r.seed) || r.seed < 0 || r.seed > 0xffffffff) errors.push('seed 必須是 32 位元無號整數');
  const rolls = r.rolls as Record<string, unknown> | undefined;
  if (typeof rolls !== 'object' || rolls === null) errors.push('rolls 必須是物件');
  else for (const k of [...STAT_IDS, 'quirk']) if (!isRoll(rolls[k])) errors.push(`rolls.${k} 必須在 0–1`);
  if (!Array.isArray(r.affixes)) errors.push('affixes 必須是陣列');
  else
    r.affixes.forEach((a: unknown, i) => {
      const s = a as Record<string, unknown> | null;
      if (typeof s !== 'object' || s === null) return void errors.push(`affixes[${i}] 必須是物件`);
      if (s.kind !== 'normal' && s.kind !== 'legendary' && s.kind !== 'unique') errors.push(`affixes[${i}].kind 不認得`);
      if (s.id !== null && typeof s.id !== 'string') errors.push(`affixes[${i}].id 必須是字串或 null`);
      if (!isRoll(s.roll)) errors.push(`affixes[${i}].roll 必須在 0–1`);
      if (!isNum(s.tier) || !Number.isInteger(s.tier) || s.tier < 0 || s.tier > 3) errors.push(`affixes[${i}].tier 必須是 0–3 的整數`);
    });
  if (r.uniqueId !== undefined && typeof r.uniqueId !== 'string') errors.push('uniqueId 必須是字串');
  if (typeof r.name !== 'string') errors.push('name 必須是字串');
  if (typeof r.locked !== 'boolean') errors.push('locked 必須是布林值');
  if (typeof r.junk !== 'boolean') errors.push('junk 必須是布林值');
  if (!isNum(r.acquiredAt)) errors.push('acquiredAt 必須是數字');
  return errors;
}

/** 讀回物品（不合法時回傳 null）。 */
export function parseItem(raw: unknown): ItemInstance | null {
  if (validateSerializedItem(raw).length > 0) return null;
  // 經過 serializeItem 複製（只保留已知欄位），再去掉 format。
  const { format: _format, ...item } = serializeItem(raw as SerializedItem);
  return item;
}

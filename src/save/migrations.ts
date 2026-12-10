// 存檔遷移（M2-04）：存檔與物品各有自己的格式號，讀取時逐版升級到目前格式。
//
// - SAVE_MIGRATIONS[n] 把格式 n 的存檔（純 JSON 物件）轉成格式 n + 1；ITEM_MIGRATIONS[n] 同理處理單一物品。
// - 遷移只處理 JSON，不依賴遊戲物件或資料表（資料表會隨平衡調整改變，遷移結果必須固定）。
// - 遷移函式收到的是複本，可以直接修改後回傳；丟出例外視為這份存檔無法讀取（改用備份）。
// - 每次改格式：提高 schema.ts 的 SAVE_FORMAT（或 ItemInstance.ts 的 ITEM_FORMAT）、在這裡加一步，
//   並在 tests/save.test.ts 加「舊格式 → 新格式」的測試（保留舊格式的範例存檔）。
//   M5-05 接雲端存檔後，manifest 的 cloudSave.readableFormats 要列出所有仍能遷移的格式，writeFormat = SAVE_FORMAT。
import { ITEM_FORMAT } from '@/loot/ItemInstance';

export type JsonObject = Record<string, unknown>;
export type SaveMigration = (save: JsonObject) => JsonObject;
export type ItemMigration = (item: JsonObject) => JsonObject;

/** 存檔遷移：目前只有格式 1，沒有遷移步驟。 */
export const SAVE_MIGRATIONS: Readonly<Record<number, SaveMigration>> = {};

/** 物品遷移：目前只有物品格式 1，沒有遷移步驟。 */
export const ITEM_MIGRATIONS: Readonly<Record<number, ItemMigration>> = {};

/** 模組物品遷移（M2-06；模組物品有自己的格式號 MODULE_ITEM_FORMAT）：目前只有格式 1，沒有遷移步驟。 */
export const MODULE_ITEM_MIGRATIONS: Readonly<Record<number, ItemMigration>> = {};

export function isJsonObject(x: unknown): x is JsonObject {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** 格式號：正的安全整數。 */
export function isFormatNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isSafeInteger(x) && x >= 1;
}

/** JSON 深拷貝（存檔內容都是 JSON）。 */
export function cloneJson<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

export type MigrateResult = { ok: true; value: JsonObject; from: number } | { ok: false; error: string };

/**
 * 把格式 from 的存檔逐版升級到 to（from === to 時原樣回傳複本）。缺少某一步或遷移丟例外時回傳錯誤。
 * 遷移後 format 欄位設為 to。
 */
export function migrateSave(
  raw: Readonly<JsonObject>,
  from: number,
  to: number,
  migrations: Readonly<Record<number, SaveMigration>> = SAVE_MIGRATIONS,
): MigrateResult {
  let value = cloneJson(raw) as JsonObject;
  for (let v = from; v < to; v++) {
    const step = migrations[v];
    if (!step) return { ok: false, error: `沒有格式 ${v} → ${v + 1} 的遷移` };
    try {
      const next = step(value);
      if (!isJsonObject(next)) return { ok: false, error: `格式 ${v} → ${v + 1} 的遷移沒有回傳物件` };
      value = next;
    } catch (err) {
      return { ok: false, error: `格式 ${v} → ${v + 1} 的遷移失敗：${err instanceof Error ? err.message : String(err)}` };
    }
    value.format = v + 1;
  }
  value.format = to;
  return { ok: true, value, from };
}

/**
 * 把物品升級到目前的物品格式；無法升級（格式較新、缺少步驟、遷移失敗）時回傳 null，
 * 呼叫端把原始資料原樣保留（較新版本寫入的物品不會被較舊版本刪掉）。
 */
export function migrateItem(
  raw: unknown,
  migrations: Readonly<Record<number, ItemMigration>> = ITEM_MIGRATIONS,
  current: number = ITEM_FORMAT,
): unknown {
  if (!isJsonObject(raw) || !isFormatNumber(raw.format)) return raw;
  if (raw.format === current) return raw;
  if (raw.format > current) return null;
  let value = cloneJson(raw);
  for (let v = raw.format; v < current; v++) {
    const step = migrations[v];
    if (!step) return null;
    try {
      const next = step(value);
      if (!isJsonObject(next)) return null;
      value = next;
    } catch {
      return null;
    }
    value.format = v + 1;
  }
  return value;
}

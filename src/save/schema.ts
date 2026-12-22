// 存檔格式（M2-04）：型別、預設值、驗證與序列化。純函式，不碰 localStorage（SaveSystem 負責讀寫）。
//
// localStorage（前綴 shardwake:，GameStorage 自動加上）：
//   save:v1          主存檔（JSON）
//   save:v1:backup   上一份成功寫入的存檔（主存檔損毀時改用）
//   save:v1:corrupt  讀取時無法解讀的原始資料（供匯出；下一次存檔不會覆蓋它）
// key 的 v1 是儲存位置的版本，只有整個存放方式改變時才換；內容的格式由 format 欄位管理（逐版遷移，見 migrations.ts）。
//
// 格式 1（JSON）：
// {
//   format: 1, savedAt, gameVersion,
//   profile: { createdAt, playTime },                 // ms 時間戳；遊玩秒數
//   inventory: [SerializedItem | SerializedModule…],  // 背包（物品只存正規化擲骰值，見 ItemInstance.ts、gear/ModuleItem.ts）
//   equipped: { weapons: [SerializedItem | null…], activeSlot,      // 武器欄（null = M1 原型武器）
//               modules: { shield, thruster, grapple, grenade, overdrive } },          // M2-06 模組欄（SerializedModule | null；缺少時全部為空）
//   currencies: { credits },                          // 晶幣；之後的貨幣（晶核碎片…）加在同一個物件
//   ammo: { normal, special, heavy },                 // 備彈池（單位）
//   unlocks: [],                                      // 預留（M4、M5）
//   progression: { level, xp, missionXp, skills: { id: 級數 } }, // 等級、經驗、技能（M5-01；{} = 還沒有，讀檔時由 missions.xp 換算；progression/save.ts）
//   stats: { weaponsLooted, creditsEarned, chestsOpened, targetsKilled },
//   loot: { pity },                                   // 掉落保底的連續未中次數
//   bosses: { [bossId]: { attempts, kills, bestTime, highestTier, firstClearAt } }   // M3-04 Boss 戰紀錄（可省略）
//   stash: [SerializedItem | SerializedModule…],      // M4-02 錨點站的倉庫（可省略）
//   vendor: { refresh, stock: [物品…], buyback: [{ item, price }…] }   // M4-02 軍需官的庫存與買回清單（可省略）
//   missions: { completed, failed, abandoned, xp, credits, bestTime, seed, seedState,      // M4-05 任務紀錄與任務終端的選擇（可省略）
//               selection: { biome, difficulty, objective, modifiers }, last: {…} }
// }
// 相容性（預覽版與已發布版共用遊戲來源，可能共用存檔）：
// - 不認得的頂層欄位與 profile／equipped 裡不認得的欄位原樣保留並寫回；progression 整個原樣保留。
// - 無法解讀的物品（較新版本的原型、物品格式）原樣保留在 inventory 末尾，不會被刪掉。
// - format 比目前新：不讀取也不寫入（SaveSystem 進入保護模式），避免舊版本覆蓋新版本的存檔。
// - M2-06 的模組（inventory 裡 kind 'module' 的物品、equipped.modules）是「加欄位」的相容變更，格式仍是 1：
//   M2-05 以前的版本把模組當成無法解讀的物品原樣保留、把 equipped.modules 當成不認得的欄位保留，不會刪掉。
//   沒有 modules 的舊存檔讀成空的模組欄。
// - M5-02 的模組欄 grenade、overdrive 與模組物品的 variant（手雷、超載核心的類型）同樣是「加欄位」的相容變更，格式仍是 1：
//   沒有的舊存檔讀成空欄（使用制式手雷與制式超頻）。M5-01 以前的版本把這兩欄當成不認得的模組欄、把背包與倉庫裡的這類模組當成
//   無法解讀的物品，全部原樣保留並寫回；只有軍需官庫存裡的會被略過（可重新生成）。不認得的 variant 原樣保留，以預設類型運作。
// - M3-04 的 bosses（Boss 戰紀錄）同樣是「加欄位」的相容變更，格式仍是 1：舊版本把它當成不認得的頂層欄位原樣保留；
//   沒有 bosses 的舊存檔讀成空的紀錄。紀錄裡不認得的欄位（較新版本加的）原樣保留並寫回；不是物件的紀錄原樣保留。
// - M4-02 的 stash（倉庫）與 vendor（商人）同樣是「加欄位」的相容變更，格式仍是 1：舊版本把它們當成不認得的頂層欄位原樣保留
//   （倉庫裡的物品不會因為用舊版本開啟而消失）；沒有這兩個欄位的舊存檔讀成空倉庫、商人未生成（第一次進錨點站時依任務次數生成）。
//   倉庫裡無法解讀的物品原樣保留在 stash 末尾；買回清單裡無法解讀的項目原樣保留；庫存裡無法解讀的物品略過（庫存可以重新生成，
//   不是玩家的物品）；vendor 裡不認得的欄位原樣保留。stats.missionReturns（任務返回次數）是商人刷新的種子。
// - M4-05 的 missions（任務完成／失敗／放棄次數、累計經驗與晶幣、最快完成時間、任務終端的種子序列與上次的選擇、上次的結算摘要）
//   同樣是「加欄位」的相容變更，格式仍是 1：舊版本把它當成不認得的頂層欄位原樣保留；沒有 missions 的舊存檔讀成空的紀錄
//   （第一次開任務終端時從固定的種子序列起點產生種子）。不認得的欄位原樣保留；不是物件時整個欄位原樣保留。
//   任務進行中的狀態不寫進存檔：任務中重新整理會回到錨點站，已拾取的物品（背包、晶幣）照常保留，沒有完成獎勵。
// - M5-03 的 endgame（已解鎖的難度數、深潛紀錄、每週挑戰）與物品的 crafts（改造次數）同樣是「加欄位」的相容變更，格式仍是 1：
//   endgame：{ unlocked, delve: { deepest, deepestTier, dives, extracted, lost }, weekly: { week, bestTime, clears } }。新存檔一定寫出
//   unlocked: 1；沒有 endgame 的存檔一律是 M5-02 以前的舊存檔，讀成「難度 1–4 已解鎖」（LEGACY_UNLOCKED_TIERS），不會失去原本能選的難度。
//   舊版本把 endgame 當成不認得的頂層欄位原樣保留；物品的 crafts 會被舊版本丟掉（製作結果保留，只有改造次數歸零）。
// - 雲端存檔（M5-05）：data ≤ 64 KiB、≤ 32 層、只含有限數字；滿背包（60 件 + 5 欄）約 40 KiB（測試檢查）。
import { MODULE_ITEM_FORMAT, parseModule, serializeModule, type GearItem, type ModuleItem } from '@/gear/ModuleItem';
import { MODULE_SLOT_IDS, moduleSlotRecord, type ModuleSlotId } from '@/gear/ModuleTables';
import { parseItem, serializeItem, type ItemInstance, type SerializedItem } from '@/loot/ItemInstance';
import {
  ITEM_MIGRATIONS,
  MODULE_ITEM_MIGRATIONS,
  SAVE_MIGRATIONS,
  cloneJson,
  isFormatNumber,
  isJsonObject,
  migrateItem,
  migrateSave,
  type ItemMigration,
  type JsonObject,
  type SaveMigration,
} from '@/save/migrations';

export const SAVE_KEY = 'save:v1';
export const SAVE_BACKUP_KEY = 'save:v1:backup';
export const SAVE_CORRUPT_KEY = 'save:v1:corrupt';

/** 目前寫入的存檔格式（M5-05 的 manifest cloudSave.writeFormat）。 */
export const SAVE_FORMAT = 1;
/** 目前可以讀取（含遷移）的格式（M5-05 的 manifest cloudSave.readableFormats）。 */
export const READABLE_SAVE_FORMATS: readonly number[] = [1];

/** 統計欄位（只加不減的計數）。 */
export const SAVE_STAT_IDS = ['weaponsLooted', 'creditsEarned', 'chestsOpened', 'targetsKilled', 'modulesLooted', 'missionReturns'] as const;
export type SaveStatId = (typeof SAVE_STAT_IDS)[number];

export interface SaveProfile {
  /** 建立時間（ms）。 */
  createdAt: number;
  /** 累計遊玩時間（秒，只計 playing 模式）。 */
  playTime: number;
}

export interface SaveEquipped {
  /** 各武器欄的物品（null = 沒有物品：M1 原型武器或空欄）。 */
  weapons: (ItemInstance | null)[];
  /** 目前手上的武器欄。 */
  activeSlot: number;
  /** 模組欄（M2-06；null = 空欄）。 */
  modules: Record<ModuleSlotId, ModuleItem | null>;
}

/** 讀到但不認得的資料：原樣保留，寫回時放回原處。 */
export interface SavePreserved {
  /** 不認得的頂層欄位。 */
  fields: JsonObject;
  /** profile 中不認得的欄位。 */
  profile: JsonObject;
  /** equipped 中不認得的欄位（例如較新版本的模組欄）。 */
  equipped: JsonObject;
  /** 無法解讀的物品（寫回 inventory 末尾）。 */
  items: unknown[];
  /** equipped.modules 中不認得的模組欄（較新版本）。 */
  modules: JsonObject;
  /** bosses 中無法解讀的紀錄（不是物件；原樣寫回）。 */
  bosses: JsonObject;
  /** 倉庫裡無法解讀的物品（M4-02；寫回 stash 末尾）。 */
  stash: unknown[];
  /** 買回清單裡無法解讀的項目（M4-02；寫回 buyback 末尾）。 */
  buyback: unknown[];
}

/** 商人的存檔內容（M4-02）。 */
export interface SavedVendor {
  /** 庫存對應的任務次數。 */
  refresh: number;
  stock: GearItem[];
  /** 最近賣掉的物品（新的在前）與賣出時拿到的晶幣。 */
  buyback: { item: GearItem; price: number }[];
  /** 不認得的欄位（較新版本）：原樣保留。 */
  extra: JsonObject;
}

/** 任務紀錄（M4-05）。 */
export interface SavedMissions {
  completed: number;
  failed: number;
  abandoned: number;
  /** 累計任務經驗（M5-01 的等級讀取）與任務完成獎勵的晶幣。 */
  xp: number;
  credits: number;
  /** 最快完成時間（秒；0 = 尚未完成）。 */
  bestTime: number;
  /** 任務終端目前的種子與種子序列的 Rng 狀態。 */
  seed: number;
  seedState: number;
  /** 上次的選擇（不認得的值在讀取時改用預設）。 */
  selection: { biome: string; difficulty: number; objective: string; modifiers: string[] } | null;
  /** 上次的結算摘要（原樣保留的 JSON 物件）。 */
  last: JsonObject | null;
  /** 不認得的欄位（較新版本）：原樣保留。 */
  extra: JsonObject;
}

export const MISSION_RECORD_FIELDS = ['completed', 'failed', 'abandoned', 'xp', 'credits', 'bestTime', 'seed', 'seedState'] as const;

export function emptyMissions(): SavedMissions {
  return { completed: 0, failed: 0, abandoned: 0, xp: 0, credits: 0, bestTime: 0, seed: 0, seedState: 0, selection: null, last: null, extra: {} };
}

/** 終局進度（M5-03）。 */
export interface SavedEndgame {
  /** 已解鎖的難度數（1 = 只有難度 1；比目前的難度表大時原樣保留）。 */
  unlocked: number;
  delve: {
    /** 完成過的最深層數（0 = 還沒有）與當時的難度階級（索引）。 */
    deepest: number;
    deepestTier: number;
    /** 下潛次數、撤離次數、失去獎金池的次數。 */
    dives: number;
    extracted: number;
    lost: number;
    extra: JsonObject;
  };
  /** 每週挑戰（null = 沒有紀錄）：UTC 週序號、最佳時間（秒）、完成次數。 */
  weekly: { week: number; bestTime: number; clears: number; extra: JsonObject } | null;
  extra: JsonObject;
}

/** M5-02 以前的存檔（沒有 endgame 欄位）視為已解鎖的難度數。 */
export const LEGACY_UNLOCKED_TIERS = 4;
export const DELVE_RECORD_FIELDS = ['deepest', 'deepestTier', 'dives', 'extracted', 'lost'] as const;

export function emptyEndgame(unlocked = 1): SavedEndgame {
  return { unlocked, delve: { deepest: 0, deepestTier: 0, dives: 0, extracted: 0, lost: 0, extra: {} }, weekly: null, extra: {} };
}

/** Boss 戰紀錄（M3-04；id → 紀錄）。 */
export interface BossRecord {
  /** 開始挑戰次數。 */
  attempts: number;
  /** 擊敗次數。 */
  kills: number;
  /** 最快擊敗時間（秒；0 = 尚未擊敗）。 */
  bestTime: number;
  /** 擊敗過的最高難度（難度階級 + 1；0 = 尚未擊敗）。 */
  highestTier: number;
  /** 第一次擊敗的時間（ms 時間戳；0 = 尚未擊敗）。 */
  firstClearAt: number;
  /** 不認得的欄位（較新版本）：原樣保留。 */
  extra: JsonObject;
}

export const BOSS_RECORD_FIELDS = ['attempts', 'kills', 'bestTime', 'highestTier', 'firstClearAt'] as const;

export function emptyBossRecord(): BossRecord {
  return { attempts: 0, kills: 0, bestTime: 0, highestTier: 0, firstClearAt: 0, extra: {} };
}

export interface SaveData {
  profile: SaveProfile;
  inventory: GearItem[];
  equipped: SaveEquipped;
  /** 貨幣（credits = 晶幣）；不認得的貨幣也保留。 */
  currencies: Record<string, number>;
  /** 備彈池的量（單位）；缺少的池子使用開局量。 */
  ammo: Record<string, number>;
  unlocks: string[];
  /** 預留給 M5-01（等級、經驗、技能）：原樣保留。 */
  progression: JsonObject;
  stats: Record<string, number>;
  loot: { pity: number };
  /** Boss 戰紀錄（M3-04）。 */
  bosses: Record<string, BossRecord>;
  /** 倉庫（M4-02）。 */
  stash: GearItem[];
  /** 商人（M4-02；null = 尚未生成）。 */
  vendor: SavedVendor | null;
  /** 任務紀錄（M4-05；null = 還沒有任務紀錄）。 */
  missions: SavedMissions | null;
  /** 終局進度（M5-03）。 */
  endgame: SavedEndgame;
  preserved: SavePreserved;
}

export interface SaveMeta {
  savedAt: number;
  gameVersion: string;
}

export function emptyPreserved(): SavePreserved {
  return { fields: {}, profile: {}, equipped: {}, items: [], modules: {}, bosses: {}, stash: [], buyback: [] };
}

/** 新存檔。 */
export function createSaveData(now: number, weaponSlots = 0): SaveData {
  const stats: Record<string, number> = {};
  for (const id of SAVE_STAT_IDS) stats[id] = 0;
  return {
    profile: { createdAt: now, playTime: 0 },
    inventory: [],
    equipped: { weapons: Array.from({ length: weaponSlots }, () => null), activeSlot: 0, modules: emptyModules() },
    currencies: { credits: 0 },
    ammo: {},
    unlocks: [],
    progression: {},
    stats,
    loot: { pity: 0 },
    bosses: {},
    stash: [],
    vendor: null,
    missions: null,
    endgame: emptyEndgame(),
    preserved: emptyPreserved(),
  };
}

const KNOWN_TOP = new Set(['format', 'savedAt', 'gameVersion', 'profile', 'inventory', 'equipped', 'currencies', 'ammo', 'unlocks', 'progression', 'stats', 'loot', 'bosses', 'stash', 'vendor', 'missions', 'endgame']);
const KNOWN_PROFILE = new Set(['createdAt', 'playTime']);
const KNOWN_EQUIPPED = new Set(['weapons', 'activeSlot', 'modules']);

export function emptyModules(): Record<ModuleSlotId, ModuleItem | null> {
  return moduleSlotRecord(() => null);
}

function pickUnknown(obj: JsonObject, known: ReadonlySet<string>): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(obj)) if (!known.has(k)) out[k] = v;
  return out;
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** 非負數；不合法時回傳 fallback。 */
const nonNeg = (x: unknown, fallback: number): number => (finite(x) && x >= 0 ? x : fallback);

/** 數字表（貨幣、統計、備彈）：只保留有限的非負數。 */
function numberRecord(raw: unknown, warnings: string[], label: string, integer: boolean): Record<string, number> {
  const out: Record<string, number> = {};
  if (raw === undefined) return out;
  if (!isJsonObject(raw)) {
    warnings.push(`${label} 不是物件，改用預設值`);
    return out;
  }
  for (const [k, v] of Object.entries(raw)) {
    if (finite(v) && v >= 0) out[k] = integer ? Math.round(v) : v;
    else warnings.push(`${label}.${k} 不是非負數，已略過`);
  }
  return out;
}

export interface ParseSaveOptions {
  /** 目前格式（測試可注入）。 */
  format?: number;
  migrations?: Readonly<Record<number, SaveMigration>>;
  itemMigrations?: Readonly<Record<number, ItemMigration>>;
  moduleMigrations?: Readonly<Record<number, ItemMigration>>;
  /** 沒有 createdAt 時使用的時間。 */
  now?: number;
}

export type ParseSaveResult =
  | {
      kind: 'ok';
      data: SaveData;
      /** 原始格式（遷移前）。 */
      format: number;
      migrated: boolean;
      meta: Partial<SaveMeta>;
      /** 修正或略過的內容（不影響讀取）。 */
      warnings: string[];
    }
  /** 格式比目前新：不能讀取，也不能覆蓋。 */
  | { kind: 'newer'; format: number }
  | { kind: 'invalid'; error: string };

/** 解讀一把武器（先遷移）；失敗回傳 null。 */
function readItem(raw: unknown, itemMigrations: Readonly<Record<number, ItemMigration>>): ItemInstance | null {
  if (isJsonObject(raw) && raw.kind === 'module') return null;
  const migrated = migrateItem(raw, itemMigrations);
  return migrated === null ? null : parseItem(migrated);
}

/** 解讀一個模組（先依模組物品格式遷移）；失敗回傳 null。 */
function readModule(raw: unknown, moduleMigrations: Readonly<Record<number, ItemMigration>>): ModuleItem | null {
  if (!isJsonObject(raw) || raw.kind !== 'module') return null;
  const migrated = migrateItem(raw, moduleMigrations, MODULE_ITEM_FORMAT);
  return migrated === null ? null : parseModule(migrated);
}

/** 背包裡的物品：依 kind 分派。 */
function readGearItem(raw: unknown, items: Readonly<Record<number, ItemMigration>>, modules: Readonly<Record<number, ItemMigration>>): GearItem | null {
  return isJsonObject(raw) && raw.kind === 'module' ? readModule(raw, modules) : readItem(raw, items);
}

/**
 * 把存檔內容（JSON.parse 的結果）轉成 SaveData；永遠不丟例外。
 * 結構損毀（不是物件、沒有格式號、inventory／equipped 型別不對、遷移失敗）回傳 invalid，呼叫端改用備份。
 */
export function parseSave(raw: unknown, options: ParseSaveOptions = {}): ParseSaveResult {
  const current = options.format ?? SAVE_FORMAT;
  if (!isJsonObject(raw)) return { kind: 'invalid', error: '存檔不是物件' };
  if (!isFormatNumber(raw.format)) return { kind: 'invalid', error: 'format 必須是正整數' };
  const format = raw.format;
  if (format > current) return { kind: 'newer', format };
  const m = migrateSave(raw, format, current, options.migrations ?? SAVE_MIGRATIONS);
  if (!m.ok) return { kind: 'invalid', error: m.error };
  const s = m.value;
  const warnings: string[] = [];

  if (!Array.isArray(s.inventory)) return { kind: 'invalid', error: 'inventory 必須是陣列' };
  if (!isJsonObject(s.equipped) || !Array.isArray(s.equipped.weapons)) return { kind: 'invalid', error: 'equipped.weapons 必須是陣列' };
  if (s.profile !== undefined && !isJsonObject(s.profile)) return { kind: 'invalid', error: 'profile 必須是物件' };

  const itemMigrations = options.itemMigrations ?? ITEM_MIGRATIONS;
  const moduleMigrations = options.moduleMigrations ?? MODULE_ITEM_MIGRATIONS;
  const preserved: SavePreserved = {
    fields: cloneJson(pickUnknown(s, KNOWN_TOP)),
    profile: isJsonObject(s.profile) ? cloneJson(pickUnknown(s.profile, KNOWN_PROFILE)) : {},
    equipped: cloneJson(pickUnknown(s.equipped, KNOWN_EQUIPPED)),
    items: [],
    modules: {},
    bosses: {},
    stash: [],
    buyback: [],
  };

  const inventory: GearItem[] = [];
  s.inventory.forEach((rawItem, i) => {
    const item = readGearItem(rawItem, itemMigrations, moduleMigrations);
    if (item) inventory.push(item);
    else {
      preserved.items.push(rawItem);
      warnings.push(`inventory[${i}] 無法解讀，原樣保留`);
    }
  });
  const weapons: (ItemInstance | null)[] = s.equipped.weapons.map((rawItem, i) => {
    if (rawItem === null) return null;
    const item = readItem(rawItem, itemMigrations);
    if (item) return item;
    // 無法解讀的裝備改放到保留清單（寫回 inventory），欄位改用預設武器。
    preserved.items.push(rawItem);
    warnings.push(`equipped.weapons[${i}] 無法解讀，移到背包末尾保留`);
    return null;
  });
  // 模組欄（M2-06）：缺少時全部為空；無法解讀的模組移到背包末尾保留；放錯欄的模組放回背包；不認得的欄原樣保留。
  const modules = emptyModules();
  const rawModules = s.equipped.modules;
  if (isJsonObject(rawModules)) {
    for (const [key, rawItem] of Object.entries(rawModules)) {
      if (!(MODULE_SLOT_IDS as readonly string[]).includes(key)) {
        preserved.modules[key] = cloneJson(rawItem);
        continue;
      }
      if (rawItem === null) continue;
      const item = readModule(rawItem, moduleMigrations);
      if (!item) {
        preserved.items.push(rawItem);
        warnings.push(`equipped.modules.${key} 無法解讀，移到背包末尾保留`);
      } else if (item.slot !== key) {
        inventory.push(item);
        warnings.push(`equipped.modules.${key} 放錯模組欄，移回背包`);
      } else modules[key as ModuleSlotId] = item;
    }
  } else if (rawModules !== undefined && rawModules !== null) warnings.push('equipped.modules 不是物件，改用空的模組欄');
  const activeSlot = Number.isInteger(s.equipped.activeSlot) && (s.equipped.activeSlot as number) >= 0 ? (s.equipped.activeSlot as number) : 0;

  const now = options.now ?? Date.now();
  const p = isJsonObject(s.profile) ? s.profile : {};
  const profile: SaveProfile = { createdAt: nonNeg(p.createdAt, now), playTime: nonNeg(p.playTime, 0) };

  const currencies = numberRecord(s.currencies, warnings, 'currencies', true);
  if (currencies.credits === undefined) currencies.credits = 0;
  const ammo = numberRecord(s.ammo, warnings, 'ammo', true);
  const stats = numberRecord(s.stats, warnings, 'stats', true);
  for (const id of SAVE_STAT_IDS) if (stats[id] === undefined) stats[id] = 0;

  let unlocks: string[] = [];
  if (Array.isArray(s.unlocks)) unlocks = s.unlocks.filter((u): u is string => typeof u === 'string');
  else if (s.unlocks !== undefined) warnings.push('unlocks 不是陣列，改用預設值');
  if (Array.isArray(s.unlocks) && unlocks.length !== s.unlocks.length) warnings.push('unlocks 含非字串項目，已略過');

  let progression: JsonObject = {};
  if (isJsonObject(s.progression)) progression = cloneJson(s.progression);
  else if (s.progression !== undefined) warnings.push('progression 不是物件，改用預設值');

  const lootRaw = isJsonObject(s.loot) ? s.loot : {};
  const pity = Math.round(nonNeg(lootRaw.pity, 0));

  const bosses = parseBossRecords(s.bosses, preserved, warnings);
  const stash = parseStash(s.stash, preserved, warnings, itemMigrations, moduleMigrations);
  const vendor = parseVendor(s.vendor, preserved, warnings, itemMigrations, moduleMigrations);
  const missions = parseMissions(s.missions, preserved, warnings);
  const endgame = parseEndgame(s.endgame, preserved, warnings);

  const meta: Partial<SaveMeta> = {};
  if (finite(s.savedAt)) meta.savedAt = s.savedAt;
  if (typeof s.gameVersion === 'string') meta.gameVersion = s.gameVersion;

  return {
    kind: 'ok',
    data: {
      profile,
      inventory,
      equipped: { weapons, activeSlot, modules },
      currencies,
      ammo,
      unlocks,
      progression,
      stats,
      loot: { pity },
      bosses,
      stash,
      vendor,
      missions,
      endgame,
      preserved,
    },
    format,
    migrated: format !== current,
    meta,
    warnings,
  };
}

/** 寫入用的 JSON 物件（format = SAVE_FORMAT）。 */
export function serializeSave(d: Readonly<SaveData>, meta: SaveMeta, format: number = SAVE_FORMAT): JsonObject {
  const items: unknown[] = d.inventory.map((it) => (it.kind === 'module' ? serializeModule(it) : serializeItem(it)));
  for (const raw of d.preserved.items) items.push(raw);
  const weapons: (SerializedItem | null)[] = d.equipped.weapons.map((it) => (it ? serializeItem(it) : null));
  const modules: JsonObject = { ...d.preserved.modules };
  for (const slot of MODULE_SLOT_IDS) {
    const m = d.equipped.modules?.[slot] ?? null;
    modules[slot] = m ? serializeModule(m) : null;
  }
  return {
    ...d.preserved.fields,
    format,
    savedAt: meta.savedAt,
    gameVersion: meta.gameVersion,
    profile: {
      ...d.preserved.profile,
      createdAt: Math.round(d.profile.createdAt),
      // 遊玩時間存到 0.1 秒。
      playTime: Math.round(d.profile.playTime * 10) / 10,
    },
    inventory: items,
    equipped: { ...d.preserved.equipped, weapons, activeSlot: d.equipped.activeSlot, modules },
    currencies: { ...d.currencies },
    ammo: { ...d.ammo },
    unlocks: [...d.unlocks],
    progression: d.progression,
    stats: { ...d.stats },
    loot: { pity: d.loot.pity },
    // bosses 原本不是物件（無法解讀）且沒有新紀錄時，原樣寫回。
    bosses:
      Object.keys(d.bosses ?? {}).length === 0 && d.preserved.fields.bosses !== undefined
        ? d.preserved.fields.bosses
        : serializeBossRecords(d.bosses ?? {}, d.preserved.bosses ?? {}),
    // M4-02：倉庫與商人（沒有內容時不寫；原本不是陣列／物件的內容已由 preserved.fields 原樣寫回）。
    ...serializeHub(d),
    // M4-05：任務紀錄（沒有時不寫）。
    ...(d.missions ? { missions: serializeMissions(d.missions) } : {}),
    // M5-03：終局進度（一定寫出；原本不是物件的內容在有新進度之前原樣保留）。
    endgame: d.preserved.fields.endgame !== undefined && isUntouchedEndgame(d.endgame) ? d.preserved.fields.endgame : serializeEndgame(d.endgame),
  };
}

function serializeMissions(m: Readonly<SavedMissions>): JsonObject {
  const out: JsonObject = { ...m.extra };
  for (const k of MISSION_RECORD_FIELDS) out[k] = k === 'bestTime' ? Math.round(m[k] * 10) / 10 : Math.max(0, Math.round(m[k]));
  if (m.selection) out.selection = { biome: m.selection.biome, difficulty: m.selection.difficulty, objective: m.selection.objective, modifiers: [...m.selection.modifiers] };
  if (m.last) out.last = cloneJson(m.last);
  return out;
}

/** 解讀 missions：已知的計數取非負數（seed／seedState 取 32 位元整數），不認得的欄位放進 extra；不是物件時原樣保留整個欄位。 */
function parseMissions(raw: unknown, preserved: SavePreserved, warnings: string[]): SavedMissions | null {
  if (raw === undefined || raw === null) return null;
  if (!isJsonObject(raw)) {
    warnings.push('missions 不是物件，原樣保留');
    preserved.fields.missions = cloneJson(raw) as JsonObject;
    return null;
  }
  const out = emptyMissions();
  for (const k of MISSION_RECORD_FIELDS) {
    const v = raw[k];
    if (v === undefined) continue;
    if (finite(v) && v >= 0) out[k] = k === 'seed' || k === 'seedState' ? Math.floor(v) >>> 0 : v;
    else warnings.push(`missions.${k} 不是非負數，已略過`);
  }
  const sel = raw.selection;
  if (isJsonObject(sel)) {
    out.selection = {
      biome: typeof sel.biome === 'string' ? sel.biome : 'skyCity',
      difficulty: Number.isInteger(sel.difficulty) && (sel.difficulty as number) >= 0 ? (sel.difficulty as number) : 0,
      objective: typeof sel.objective === 'string' ? sel.objective : 'exterminate',
      modifiers: Array.isArray(sel.modifiers) ? sel.modifiers.filter((x): x is string => typeof x === 'string') : [],
    };
  } else if (sel !== undefined && sel !== null) warnings.push('missions.selection 不是物件，已略過');
  if (isJsonObject(raw.last)) out.last = cloneJson(raw.last);
  out.extra = cloneJson(pickUnknown(raw, new Set([...MISSION_RECORD_FIELDS, 'selection', 'last'])));
  return out;
}

function isUntouchedEndgame(e: Readonly<SavedEndgame>): boolean {
  return e.unlocked === LEGACY_UNLOCKED_TIERS && e.weekly === null && DELVE_RECORD_FIELDS.every((k) => e.delve[k] === 0);
}

function serializeEndgame(e: Readonly<SavedEndgame>): JsonObject {
  const n = (v: number): number => Math.max(0, Math.round(v));
  const delve: JsonObject = { ...e.delve.extra };
  for (const k of DELVE_RECORD_FIELDS) delve[k] = n(e.delve[k]);
  const out: JsonObject = { ...e.extra, unlocked: Math.max(1, n(e.unlocked)) };
  // 原本不是物件的 delve 放在 extra：有新紀錄之前原樣寫回。
  if (e.extra.delve === undefined || DELVE_RECORD_FIELDS.some((k) => e.delve[k] > 0)) out.delve = delve;
  if (e.weekly) out.weekly = { ...e.weekly.extra, week: n(e.weekly.week), bestTime: Math.round(e.weekly.bestTime * 10) / 10, clears: n(e.weekly.clears) };
  return out;
}

/** 解讀 endgame：沒有這個欄位（或無法解讀）= 舊存檔，難度 1–4 已解鎖；不認得的欄位放進 extra。 */
function parseEndgame(raw: unknown, preserved: SavePreserved, warnings: string[]): SavedEndgame {
  const out = emptyEndgame(LEGACY_UNLOCKED_TIERS);
  if (raw === undefined || raw === null) return out;
  if (!isJsonObject(raw)) {
    warnings.push('endgame 不是物件，原樣保留');
    preserved.fields.endgame = cloneJson(raw) as JsonObject;
    return out;
  }
  if (finite(raw.unlocked) && raw.unlocked >= 1) out.unlocked = Math.floor(raw.unlocked);
  else warnings.push('endgame.unlocked 不是正數，視為舊存檔');
  if (isJsonObject(raw.delve)) {
    for (const k of DELVE_RECORD_FIELDS) {
      const v = raw.delve[k];
      if (finite(v) && v >= 0) out.delve[k] = Math.floor(v);
      else if (v !== undefined) warnings.push(`endgame.delve.${k} 不是非負數，已略過`);
    }
    out.delve.extra = cloneJson(pickUnknown(raw.delve, new Set(DELVE_RECORD_FIELDS)));
  }
  if (isJsonObject(raw.weekly) && finite(raw.weekly.week) && raw.weekly.week >= 0) {
    const w = raw.weekly;
    out.weekly = { week: Math.floor(w.week as number), bestTime: nonNeg(w.bestTime, 0), clears: Math.floor(nonNeg(w.clears, 0)), extra: cloneJson(pickUnknown(w, new Set(['week', 'bestTime', 'clears']))) };
  }
  const known = new Set(['unlocked', 'delve', 'weekly']);
  out.extra = cloneJson(pickUnknown(raw, known));
  // 型別不對的子欄位也原樣保留（有新紀錄時才取代）。
  if (raw.delve !== undefined && !isJsonObject(raw.delve)) {
    warnings.push('endgame.delve 不是物件，原樣保留');
    out.extra.delve = cloneJson(raw.delve) as JsonObject;
  }
  if (raw.weekly !== undefined && raw.weekly !== null && out.weekly === null) {
    warnings.push('endgame.weekly 無法解讀，原樣保留');
    out.extra.weekly = cloneJson(raw.weekly) as JsonObject;
  }
  return out;
}

const serializeGear = (it: GearItem): unknown => (it.kind === 'module' ? serializeModule(it) : serializeItem(it));

function serializeHub(d: Readonly<SaveData>): JsonObject {
  const out: JsonObject = {};
  const stash = d.stash ?? [];
  const keptStash = d.preserved.stash ?? [];
  // 空倉庫不寫（舊存檔維持原本的內容）；原本不是陣列的 stash 已由 preserved.fields 原樣寫回，倉庫有物品時才取代。
  if (stash.length > 0 || keptStash.length > 0) out.stash = [...stash.map(serializeGear), ...keptStash];
  const v = d.vendor;
  if (v) {
    out.vendor = {
      ...v.extra,
      refresh: Math.max(-1, Math.round(v.refresh)),
      stock: v.stock.map(serializeGear),
      buyback: [...v.buyback.map((e) => ({ item: serializeGear(e.item), price: Math.max(0, Math.round(e.price)) })), ...(d.preserved.buyback ?? [])],
    };
  }
  return out;
}

/** 解讀倉庫：無法解讀的物品原樣保留（寫回末尾）；不是陣列時原樣保留整個欄位。 */
function parseStash(
  raw: unknown,
  preserved: SavePreserved,
  warnings: string[],
  items: Readonly<Record<number, ItemMigration>>,
  modules: Readonly<Record<number, ItemMigration>>,
): GearItem[] {
  const out: GearItem[] = [];
  if (raw === undefined || raw === null) return out;
  if (!Array.isArray(raw)) {
    warnings.push('stash 不是陣列，原樣保留');
    preserved.fields.stash = cloneJson(raw) as JsonObject;
    return out;
  }
  raw.forEach((rawItem, i) => {
    const item = readGearItem(rawItem, items, modules);
    if (item) out.push(item);
    else {
      preserved.stash.push(cloneJson(rawItem));
      warnings.push(`stash[${i}] 無法解讀，原樣保留`);
    }
  });
  return out;
}

/** 解讀商人：庫存裡無法解讀的物品略過；買回清單裡無法解讀的項目原樣保留；不認得的欄位放進 extra。 */
function parseVendor(
  raw: unknown,
  preserved: SavePreserved,
  warnings: string[],
  items: Readonly<Record<number, ItemMigration>>,
  modules: Readonly<Record<number, ItemMigration>>,
): SavedVendor | null {
  if (raw === undefined || raw === null) return null;
  if (!isJsonObject(raw)) {
    warnings.push('vendor 不是物件，原樣保留');
    preserved.fields.vendor = cloneJson(raw) as JsonObject;
    return null;
  }
  const refresh = Number.isInteger(raw.refresh) && (raw.refresh as number) >= -1 ? (raw.refresh as number) : -1;
  const stock: GearItem[] = [];
  if (Array.isArray(raw.stock)) {
    raw.stock.forEach((rawItem, i) => {
      const item = readGearItem(rawItem, items, modules);
      if (item) stock.push(item);
      else warnings.push(`vendor.stock[${i}] 無法解讀，已略過`);
    });
  }
  const buyback: { item: GearItem; price: number }[] = [];
  if (Array.isArray(raw.buyback)) {
    raw.buyback.forEach((entry, i) => {
      const item = isJsonObject(entry) ? readGearItem(entry.item, items, modules) : null;
      const price = isJsonObject(entry) ? entry.price : undefined;
      if (item && finite(price) && price >= 0) buyback.push({ item, price: Math.round(price) });
      else {
        preserved.buyback.push(cloneJson(entry));
        warnings.push(`vendor.buyback[${i}] 無法解讀，原樣保留`);
      }
    });
  }
  const extra = cloneJson(pickUnknown(raw, new Set(['refresh', 'stock', 'buyback'])));
  return { refresh, stock, buyback, extra };
}

/** 解讀 bosses：每筆紀錄的已知欄位取非負數，不認得的欄位放進 extra；不是物件的紀錄原樣保留在 preserved.bosses。 */
function parseBossRecords(raw: unknown, preserved: SavePreserved, warnings: string[]): Record<string, BossRecord> {
  const out: Record<string, BossRecord> = {};
  if (raw === undefined || raw === null) return out;
  if (!isJsonObject(raw)) {
    warnings.push('bosses 不是物件，原樣保留');
    preserved.fields.bosses = cloneJson(raw) as JsonObject;
    return out;
  }
  for (const [id, rec] of Object.entries(raw)) {
    if (!isJsonObject(rec)) {
      warnings.push(`bosses.${id} 不是物件，原樣保留`);
      preserved.bosses[id] = cloneJson(rec) as JsonObject;
      continue;
    }
    const r = emptyBossRecord();
    for (const k of BOSS_RECORD_FIELDS) {
      const v = rec[k];
      if (v === undefined) continue;
      if (finite(v) && v >= 0) r[k] = k === 'bestTime' ? v : Math.round(v);
      else warnings.push(`bosses.${id}.${k} 不是非負數，已略過`);
    }
    for (const [k, v] of Object.entries(rec)) if (!(BOSS_RECORD_FIELDS as readonly string[]).includes(k)) r.extra[k] = cloneJson(v) as JsonObject;
    out[id] = r;
  }
  return out;
}

function serializeBossRecords(bosses: Readonly<Record<string, BossRecord>>, raw: Readonly<JsonObject>): JsonObject {
  const out: JsonObject = { ...raw };
  for (const [id, r] of Object.entries(bosses)) {
    out[id] = {
      ...r.extra,
      attempts: r.attempts,
      kills: r.kills,
      // 時間存到 0.01 秒。
      bestTime: Math.round(r.bestTime * 100) / 100,
      highestTier: r.highestTier,
      firstClearAt: Math.round(r.firstClearAt),
    };
  }
  return out;
}

/** 字串的 UTF-8 位元組數（雲端存檔 64 KiB 上限以此計算）。 */
export function utf8Bytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

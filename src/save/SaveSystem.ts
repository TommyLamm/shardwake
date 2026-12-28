// 本機存檔系統（M2-04）：讀取（驗證、遷移、損毀時改用備份）、節流寫入（保留上一份備份）、匯出／匯入、刪除與狀態通知。
// 格式與相容規則見 schema.ts；遷移見 migrations.ts。
//
// 使用方式（M4、M5 擴充存檔內容時沿用）：
//   const save = new SaveSystem({ storage, gameVersion });
//   save.load();                                    // 啟動時讀一次
//   save.register({ id, write(data), read(data) }); // write：存檔前把遊戲狀態寫進 data；read：讀檔／匯入／刪除後套用
//   save.request('pickup');                         // 內容改變：標記，節流後寫入（minInterval）
//   save.flush('pause');                            // 暫停、離開頁面、離開任務：立即寫入
//   save.update(realDt, playing);                   // 每畫面（累計遊玩時間、到時寫入、定時自動存檔）
//   save.subscribe((e) => …);                       // 狀態與事件（已存檔、失敗、讀檔來源）
//   save.suspend(); … save.resume();                // 效能測試（M7-02）：期間的變化都不算，結束時整份還原
//
// 儲存不可用（localStorage 不存在、丟例外、配額已滿）時遊戲照常進行：資料留在記憶體，status 說明原因，不丟例外。
// 讀到較新格式的存檔或無法保留損毀資料時進入保護模式：本次不寫入，避免覆蓋玩家資料。
import type { GameStorage } from '@/core/Storage';
import {
  SAVE_BACKUP_KEY,
  SAVE_CORRUPT_KEY,
  SAVE_FORMAT,
  SAVE_KEY,
  createSaveData,
  parseSave,
  serializeSave,
  utf8Bytes,
  type ParseSaveOptions,
  type ParseSaveResult,
  type SaveData,
} from '@/save/schema';

export interface SaveConfig {
  /** 兩次寫入之間的最短間隔（秒）：拾取、裝備變更等節流後寫入。 */
  minInterval: number;
  /** 遊玩中定時自動存檔的間隔（秒；遊玩時間、備彈等不觸發存檔的變化）。0 = 關閉。 */
  autosaveInterval: number;
  /** 超過這個大小（位元組）時在主控台警告（雲端存檔上限 64 KiB）。 */
  warnBytes: number;
}

export const SAVE_CONFIG: SaveConfig = { minInterval: 2, autosaveInterval: 60, warnBytes: 56 * 1024 };

/** 匯出字串的前綴（後面是 UTF-8 JSON 的 base64）。 */
export const SAVE_EXPORT_PREFIX = 'SHARDWAKE-SAVE:';

/** 最多保留幾筆損毀紀錄。 */
export const CORRUPT_KEEP = 3;

/**
 * 存檔狀態：
 * - ok        已寫入 localStorage（或還沒有需要寫入的內容）
 * - memory    localStorage 不可用：只保留到關閉頁面
 * - failed    最近一次寫入失敗（例如容量不足）：下次存檔會再試
 * - protected 保護模式：讀到較新版本的存檔，或無法保留損毀資料；本次不寫入
 * - disabled  不使用存檔（#demo、#cover 等開發模式）
 */
export type SaveStatusKind = 'ok' | 'memory' | 'failed' | 'protected' | 'disabled';

export type SaveLoadSource = 'main' | 'backup' | 'new';

export interface SaveStatus {
  kind: SaveStatusKind;
  /** 狀態原因（ok 時為空字串）。 */
  reason: string;
  /** 讀檔來源。 */
  loadedFrom: SaveLoadSource;
  /** 從舊格式遷移時的原始格式。 */
  migratedFrom: number | null;
  /** 較新的存檔格式（保護模式的原因之一）。 */
  newerFormat: number | null;
  /** 最近一次成功寫入的時間（ms；讀檔後為存檔內記錄的寫入時間）。 */
  lastSavedAt: number | null;
  /** 最近一次寫入（或讀到）的存檔大小（UTF-8 位元組）。 */
  bytes: number;
  /** 寫入次數（本次執行）。 */
  writes: number;
  /** 是否有等待寫入的變更。 */
  dirty: boolean;
  /** 是否保留了無法解讀的原始資料（可匯出）。 */
  hasCorrupt: boolean;
}

export type SaveEvent =
  | { type: 'loaded'; source: SaveLoadSource; migratedFrom: number | null; warnings: readonly string[]; corrupt: boolean }
  | { type: 'saved'; reason: string; bytes: number; persistent: boolean }
  | { type: 'failed'; reason: string; error: string }
  | { type: 'status'; status: Readonly<SaveStatus> }
  | { type: 'replaced'; cause: 'import' | 'delete' };

export type SaveListener = (e: SaveEvent) => void;

/** 存檔參與者：存檔前把狀態寫進 data；讀檔、匯入、刪除後把 data 套用到遊戲。 */
export interface SaveParticipant {
  readonly id: string;
  write(data: SaveData): void;
  read(data: Readonly<SaveData>, cause: 'load' | 'import' | 'delete'): void;
}

export interface SaveWriteResult {
  ok: boolean;
  /** 是否寫入了 localStorage（false：只在記憶體、失敗或略過）。 */
  persistent: boolean;
  bytes: number;
  error?: string;
}

export interface SaveSystemOptions {
  storage: GameStorage;
  /** 時間來源（ms；測試可注入）。 */
  now?: () => number;
  /** 寫入存檔的遊戲版本（package.json 的 version）。 */
  gameVersion?: string;
  config?: SaveConfig;
  /** false：不讀不寫（#demo、#cover）；資料只在記憶體。 */
  enabled?: boolean;
  /** 新存檔的武器欄數。 */
  weaponSlots?: number;
  /** 解析選項（測試注入格式與遷移）。 */
  parse?: Omit<ParseSaveOptions, 'now'>;
}

function describe(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

function parseText(text: string, options: ParseSaveOptions): ParseSaveResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { kind: 'invalid', error: `不是有效的 JSON（${describe(err)}）` };
  }
  return parseSave(raw, options);
}

/** UTF-8 文字 → base64。 */
export function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** base64 → UTF-8 文字（不合法時丟例外）。 */
export function decodeBase64(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** 匯出字串：前綴 + base64（純 ASCII，貼到任何地方都不會變形）。 */
export function encodeSaveString(json: string): string {
  return SAVE_EXPORT_PREFIX + encodeBase64(json);
}

/** 解開匯出字串（也接受直接貼上的 JSON）；失敗丟出例外。 */
export function decodeSaveString(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return trimmed;
  const i = trimmed.indexOf(SAVE_EXPORT_PREFIX);
  if (i < 0) throw new Error('不是碎晶航跡的存檔字串');
  const body = trimmed.slice(i + SAVE_EXPORT_PREFIX.length).replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(body) || body.length === 0) throw new Error('存檔字串不完整或含有其他字元');
  return decodeBase64(body);
}

export class SaveSystem {
  readonly config: SaveConfig;
  readonly enabled: boolean;
  private readonly storage: GameStorage;
  private readonly now: () => number;
  private readonly gameVersion: string;
  private readonly weaponSlots: number;
  private readonly parseOptions: Omit<ParseSaveOptions, 'now'>;
  private readonly participants: SaveParticipant[] = [];
  private readonly listeners = new Set<SaveListener>();
  private _data: SaveData;
  private readonly _status: SaveStatus;
  /** 最近一次已知完好的存檔內容（讀到的或本次寫入的）；下一次寫入時移到備份。 */
  private lastGood: string | null = null;
  /** 本次執行最後寫入主存檔的內容（偵測其他分頁或版本是否寫過）。 */
  private lastWritten: string | null = null;
  /** 備份目前的內容（避免重複寫入相同的備份）。 */
  private backupContent: string | null = null;
  /** 保護模式時的原始主存檔（匯出用）。 */
  private protectedRaw: string | null = null;
  /** 無法寫入 localStorage 的損毀資料（只在記憶體，供匯出）。 */
  private corruptMemory: string | null = null;
  private sinceSave = Number.POSITIVE_INFINITY;
  private sinceAutosave = 0;
  private playDirty = false;
  private pendingReason = '';
  private loaded = false;
  /** suspend() 當時的完整進度（JSON）；沒有暫停時 null。 */
  private frozen: string | null = null;
  /** 暫停前最後一次寫入失敗：恢復後要再試。 */
  private frozenDirty = false;
  /** resume() 之後略過幾個畫面的 request()：各系統以版本號偵測變更，會把還原誤認成新的變更。 */
  private settling = 0;

  constructor(options: SaveSystemOptions) {
    this.storage = options.storage;
    this.now = options.now ?? (() => Date.now());
    this.gameVersion = options.gameVersion ?? '';
    this.config = options.config ?? SAVE_CONFIG;
    this.enabled = options.enabled ?? true;
    this.weaponSlots = options.weaponSlots ?? 0;
    this.parseOptions = options.parse ?? {};
    this._data = createSaveData(this.now(), this.weaponSlots);
    this._status = {
      kind: this.enabled ? (this.storage.hasBackend ? 'ok' : 'memory') : 'disabled',
      reason: this.enabled ? (this.storage.hasBackend ? '' : this.storage.reason || 'localStorage 不可用') : '開發模式不使用存檔',
      loadedFrom: 'new',
      migratedFrom: null,
      newerFormat: null,
      lastSavedAt: null,
      bytes: 0,
      writes: 0,
      dirty: false,
      hasCorrupt: false,
    };
  }

  /** 目前的存檔資料（參與者在 write／read 中讀寫；其他地方請當成唯讀）。 */
  get data(): SaveData {
    return this._data;
  }

  get status(): Readonly<SaveStatus> {
    return this._status;
  }

  /** 是否會寫入 localStorage（保護、停用、不可用時為 false）。 */
  get canPersist(): boolean {
    return this._status.kind === 'ok' || this._status.kind === 'failed';
  }

  // ── 讀取 ─────────────────────────────────────────────

  /**
   * 讀取存檔：主存檔 → 備份 → 新存檔。損毀的主存檔（與備份）原樣存到 save:v1:corrupt 供匯出；
   * 較新格式的存檔進入保護模式（本次不寫入）。永遠不丟例外。
   */
  load(): SaveEvent & { type: 'loaded' } {
    const st = this._status;
    const opts: ParseSaveOptions = { ...this.parseOptions, now: this.now() };
    let event: SaveEvent & { type: 'loaded' } = { type: 'loaded', source: 'new', migratedFrom: null, warnings: [], corrupt: false };
    this.loaded = true;
    this._data = createSaveData(this.now(), this.weaponSlots);
    this.resetStatus();
    if (!this.enabled) {
      this.emit(event);
      return event;
    }
    const main = this.storage.getString(SAVE_KEY);
    const backup = this.storage.getString(SAVE_BACKUP_KEY);
    this.backupContent = backup;
    const pm = main !== null ? parseText(main, opts) : null;
    const corruptParts: { main?: string; backup?: string; errors: string[] } = { errors: [] };

    const accept = (r: Extract<ParseSaveResult, { kind: 'ok' }>, raw: string, source: SaveLoadSource): void => {
      this._data = r.data;
      if (this._data.equipped.weapons.length < this.weaponSlots) {
        while (this._data.equipped.weapons.length < this.weaponSlots) this._data.equipped.weapons.push(null);
      }
      this.lastGood = raw;
      st.loadedFrom = source;
      st.migratedFrom = r.migrated ? r.format : null;
      st.bytes = utf8Bytes(raw);
      st.lastSavedAt = r.meta.savedAt ?? null;
      if (r.migrated || source !== 'main') this.markDirty(r.migrated ? 'migrate' : 'restore');
      event = { type: 'loaded', source, migratedFrom: st.migratedFrom, warnings: r.warnings, corrupt: false };
      if (r.warnings.length) console.warn(`[shardwake] 存檔讀取時修正了 ${r.warnings.length} 項：`, r.warnings);
    };
    const protect = (format: number | null, reason: string, raw: string | null): void => {
      st.kind = 'protected';
      st.reason = reason;
      st.newerFormat = format;
      this.protectedRaw = raw;
      console.warn(`[shardwake] 存檔保護模式：${reason}`);
    };

    if (pm?.kind === 'ok') accept(pm, main!, 'main');
    else if (pm?.kind === 'newer') protect(pm.format, `存檔來自較新的版本（格式 ${pm.format}，本版只能讀到 ${SAVE_FORMAT}）`, main);
    else {
      // 主存檔不存在或損毀：改用備份。
      if (pm?.kind === 'invalid') {
        corruptParts.main = main!;
        corruptParts.errors.push(`主存檔：${pm.error}`);
      }
      const pb = backup !== null ? parseText(backup, opts) : null;
      if (pb?.kind === 'ok') accept(pb, backup!, 'backup');
      else if (pb?.kind === 'newer') protect(pb.format, `備份存檔來自較新的版本（格式 ${pb.format}）`, backup);
      else if (pb?.kind === 'invalid') {
        corruptParts.backup = backup!;
        corruptParts.errors.push(`備份：${pb.error}`);
      }
    }

    if (corruptParts.main !== undefined || corruptParts.backup !== undefined) {
      event.corrupt = true;
      console.warn(`[shardwake] 存檔損毀（${corruptParts.errors.join('；')}），${event.source === 'backup' ? '改用備份' : '以新存檔開始'}；原始資料保留在 ${SAVE_CORRUPT_KEY}`);
      const record = JSON.stringify({ capturedAt: this.now(), gameVersion: this.gameVersion, ...corruptParts });
      const kept = this.keepCorrupt(record);
      if (!kept && st.kind !== 'protected') protect(null, '存檔損毀，且無法另外保留損毀的資料（儲存空間不足？）：本次不寫入，請先匯出原始資料', corruptParts.main ?? corruptParts.backup ?? null);
    }
    st.hasCorrupt = this.corruptText() !== null;
    this.emit(event);
    this.emitStatus();
    return event;
  }

  /**
   * 把損毀紀錄加到 save:v1:corrupt（JSON 陣列，最多 CORRUPT_KEEP 筆，超過時捨棄最舊的）。
   * 寫不進 localStorage 時只留在記憶體並回傳 false（呼叫端進入保護模式，不覆蓋損毀的主存檔）。
   */
  /** 重新讀取存檔並套用到所有參與者（開發用）。 */
  reload(): SaveEvent & { type: 'loaded' } {
    const e = this.load();
    this.applyAll('load');
    return e;
  }

  private resetStatus(): void {
    const st = this._status;
    st.kind = this.enabled ? (this.storage.hasBackend ? 'ok' : 'memory') : 'disabled';
    st.reason = this.enabled ? (this.storage.hasBackend ? '' : this.storage.reason || 'localStorage 不可用') : '開發模式不使用存檔';
    st.loadedFrom = 'new';
    st.migratedFrom = null;
    st.newerFormat = null;
    st.dirty = false;
    st.bytes = 0;
    st.lastSavedAt = null;
    this.lastGood = null;
    this.lastWritten = null;
    this.protectedRaw = null;
    this.playDirty = false;
  }

  private keepCorrupt(record: string): boolean {
    const records: string[] = [];
    const existing = this.storage.hasBackend ? this.storage.getString(SAVE_CORRUPT_KEY) : this.corruptMemory;
    if (existing !== null) {
      try {
        const arr: unknown = JSON.parse(existing);
        if (Array.isArray(arr)) for (const x of arr) records.push(typeof x === 'string' ? x : JSON.stringify(x));
        else records.push(existing);
      } catch {
        records.push(existing);
      }
    }
    records.push(record);
    const text = JSON.stringify(records.slice(-CORRUPT_KEEP));
    if (!this.storage.hasBackend) {
      this.corruptMemory = text;
      return true;
    }
    const r = this.storage.trySetString(SAVE_CORRUPT_KEY, text);
    if (!r.ok) this.corruptMemory = text;
    return r.ok;
  }

  /** 損毀的原始資料（JSON 文字；沒有時 null）。 */
  corruptText(): string | null {
    if (this.corruptMemory !== null) return this.corruptMemory;
    if (!this.enabled) return null;
    return this.storage.getString(SAVE_CORRUPT_KEY);
  }

  // ── 參與者與事件 ─────────────────────────────────────

  /** 註冊參與者；apply = true（預設）時立即用目前資料呼叫 read(data, 'load')。回傳取消函式。 */
  register(p: SaveParticipant, apply = true): () => void {
    this.participants.push(p);
    if (apply && this.loaded) p.read(this._data, 'load');
    return () => {
      const i = this.participants.indexOf(p);
      if (i >= 0) this.participants.splice(i, 1);
    };
  }

  subscribe(listener: SaveListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(e: SaveEvent): void {
    for (const l of this.listeners) {
      try {
        l(e);
      } catch (err) {
        console.warn('[shardwake] 存檔事件處理失敗', err);
      }
    }
  }

  private emitStatus(): void {
    this.emit({ type: 'status', status: this._status });
  }

  private setKind(kind: SaveStatusKind, reason: string): void {
    const st = this._status;
    if (st.kind === kind && st.reason === reason) return;
    st.kind = kind;
    st.reason = reason;
    this.emitStatus();
  }

  // ── 寫入 ─────────────────────────────────────────────

  private markDirty(reason: string): void {
    if (!this._status.dirty) this.pendingReason = reason;
    this._status.dirty = true;
  }

  /** 是否暫停中（效能測試）。 */
  get suspended(): boolean {
    return this.frozen !== null;
  }

  /**
   * 暫停存檔（M7-02 效能測試）：先把目前進度寫入，之後的變更、定時存檔、匯入與刪除都不動作，直到 resume()。
   * 頁面在暫停中關閉也沒有影響：存檔停在暫停前的內容。
   */
  suspend(): void {
    if (this.frozen !== null) return;
    this.flush('suspend');
    this.frozen = this.snapshotJson();
    this.frozenDirty = this._status.dirty;
  }

  /** 結束暫停：所有參與者（背包、裝備、晶幣、備彈、紀錄、技能…）還原成 suspend() 當時的內容；不寫入。 */
  resume(): void {
    const json = this.frozen;
    if (json === null) return;
    this.frozen = null;
    const r = parseText(json, { ...this.parseOptions, now: this.now() });
    if (r.kind === 'ok') {
      this._data = r.data;
      while (this._data.equipped.weapons.length < this.weaponSlots) this._data.equipped.weapons.push(null);
      this.applyAll('load');
    } else console.error('[shardwake] 無法還原暫停前的進度', r);
    this._status.dirty = this.frozenDirty;
    this.playDirty = false;
    this.sinceAutosave = 0;
    this.settling = 3;
  }

  /** 標記內容已改變；節流後（minInterval）寫入。 */
  request(reason: string): void {
    if (this.frozen !== null || this.settling > 0) return;
    this.markDirty(reason);
  }

  /** 有變更（或遊玩時間增加）時立即寫入；回傳寫入結果（沒有需要寫入時 null）。 */
  flush(reason: string): SaveWriteResult | null {
    if (this.frozen !== null) return null;
    if (!this._status.dirty && !this.playDirty) return null;
    return this.save(reason);
  }

  /** 每畫面呼叫：累計遊玩時間、節流寫入、定時自動存檔。 */
  update(realDt: number, playing: boolean): void {
    if (!(realDt > 0) || this.frozen !== null) return;
    if (this.settling > 0) this.settling--;
    this.sinceSave += realDt;
    if (playing) {
      this._data.profile.playTime += realDt;
      this.playDirty = true;
      this.sinceAutosave += realDt;
      if (this.config.autosaveInterval > 0 && this.sinceAutosave >= this.config.autosaveInterval) this.markDirty('autosave');
    }
    if (this._status.dirty && this.sinceSave >= this.config.minInterval) this.save(this.pendingReason || 'change');
  }

  /** 收集目前狀態並立即寫入（主存檔前先把上一份完好的存檔移到備份）。永遠不丟例外。 */
  save(reason = 'manual'): SaveWriteResult {
    const st = this._status;
    if (this.frozen !== null) return { ok: false, persistent: false, bytes: 0, error: '存檔暫停中' };
    this.sinceSave = 0;
    this.sinceAutosave = 0;
    for (const p of this.participants) {
      try {
        p.write(this._data);
      } catch (err) {
        console.warn(`[shardwake] 存檔參與者「${p.id}」寫入失敗`, err);
      }
    }
    if (!this.enabled || st.kind === 'protected') {
      st.dirty = false;
      this.playDirty = false;
      return { ok: false, persistent: false, bytes: 0, error: st.reason };
    }
    let json: string;
    try {
      json = JSON.stringify(serializeSave(this._data, { savedAt: this.now(), gameVersion: this.gameVersion }, this.parseOptions.format ?? SAVE_FORMAT));
    } catch (err) {
      const error = `無法序列化存檔：${describe(err)}`;
      console.error(`[shardwake] ${error}`);
      this.fail(reason, error);
      return { ok: false, persistent: false, bytes: 0, error };
    }
    const bytes = utf8Bytes(json);
    if (bytes > this.config.warnBytes) console.warn(`[shardwake] 存檔大小 ${(bytes / 1024).toFixed(1)} KiB，接近雲端存檔上限 64 KiB`);

    if (this.storage.hasBackend) {
      // 其他分頁或其他版本（預覽版／已發布版共用來源）寫過主存檔：較新格式時停止寫入；同格式時把它當成上一份完好的存檔（移到備份）。
      const current = this.storage.getString(SAVE_KEY);
      if (current !== null && current !== this.lastWritten && current !== this.lastGood) {
        const r = parseText(current, { ...this.parseOptions, now: this.now() });
        if (r.kind === 'newer') {
          this.protectedRaw = current;
          st.newerFormat = r.format;
          st.dirty = false;
          this.playDirty = false;
          this.setKind('protected', `其他分頁或較新的版本寫入了格式 ${r.format} 的存檔：本次不再寫入`);
          return { ok: false, persistent: false, bytes, error: st.reason };
        }
        if (r.kind === 'ok') {
          console.warn('[shardwake] 主存檔被其他分頁或版本改寫過；舊內容移到備份後覆寫');
          this.lastGood = current;
        } else {
          // 主存檔在兩次寫入之間變成無法解讀的內容：先保留到損毀紀錄再覆寫；保留不了就不覆寫。
          const record = JSON.stringify({ capturedAt: this.now(), gameVersion: this.gameVersion, errors: [`主存檔：${r.error}`], main: current });
          if (!this.keepCorrupt(record)) {
            this.protectedRaw = current;
            st.dirty = false;
            this.playDirty = false;
            this.setKind('protected', '主存檔損毀，且無法另外保留損毀的資料（儲存空間不足？）：本次不寫入，請先匯出原始資料');
            return { ok: false, persistent: false, bytes, error: st.reason };
          }
          st.hasCorrupt = true;
          console.warn(`[shardwake] 主存檔在兩次寫入之間損毀（${r.error}）；原始資料保留在 ${SAVE_CORRUPT_KEY} 後覆寫`);
        }
      }
      if (this.lastGood !== null && this.lastGood !== json && this.lastGood !== this.backupContent) {
        const b = this.storage.trySetString(SAVE_BACKUP_KEY, this.lastGood);
        if (b.ok) this.backupContent = this.lastGood;
        else console.warn(`[shardwake] 備份存檔寫入失敗（${b.error ?? ''}）`);
      }
    }
    const r = this.storage.trySetString(SAVE_KEY, json);
    if (!r.ok) {
      this.fail(reason, r.error ?? '寫入失敗');
      return { ok: false, persistent: false, bytes, error: r.error ?? '寫入失敗' };
    }
    const persistent = this.storage.hasBackend;
    this.lastWritten = json;
    this.lastGood = json;
    st.dirty = false;
    this.playDirty = false;
    st.bytes = bytes;
    st.writes++;
    if (persistent) {
      st.lastSavedAt = this.now();
      this.setKind('ok', '');
    } else {
      this.setKind('memory', this.storage.reason || 'localStorage 不可用');
    }
    this.emit({ type: 'saved', reason, bytes, persistent });
    return { ok: true, persistent, bytes };
  }

  private fail(reason: string, error: string): void {
    // 保持 dirty：下一次（minInterval 後）再試。
    this._status.dirty = true;
    const wasFailed = this._status.kind === 'failed';
    this.setKind('failed', error);
    if (!wasFailed) {
      console.warn(`[shardwake] 存檔寫入失敗（${reason}）：${error}`);
      this.emit({ type: 'failed', reason, error });
    }
  }

  // ── 匯出、匯入、刪除 ─────────────────────────────────

  /** 目前進度的匯出字串（先收集最新狀態）。 */
  exportString(): string {
    return encodeSaveString(this.snapshotJson());
  }

  /** 目前進度的存檔 JSON（先收集最新狀態；不寫入）。雲端存檔（M5-05）上傳與比較用。 */
  snapshotJson(): string {
    if (this.frozen !== null) return this.frozen;
    for (const p of this.participants) {
      try {
        p.write(this._data);
      } catch (err) {
        console.warn(`[shardwake] 存檔參與者「${p.id}」寫入失敗`, err);
      }
    }
    return JSON.stringify(serializeSave(this._data, { savedAt: this.now(), gameVersion: this.gameVersion }, this.parseOptions.format ?? SAVE_FORMAT));
  }

  /**
   * 無法讀取的原始資料的匯出字串（保護模式下為原本的主存檔，可在新版本匯入；否則為損毀紀錄，供手動救援與回報）；沒有時 null。
   */
  exportRawString(): string | null {
    const raw = this.protectedRaw ?? this.corruptText();
    return raw === null ? null : encodeSaveString(raw);
  }

  /**
   * 匯入匯出字串（或 JSON）：驗證、遷移後取代目前進度並立即寫入（原本的進度移到備份）。
   * 保護模式（較新版本的存檔）下不允許匯入，避免覆蓋。
   */
  importString(text: string): { ok: true; items: number } | { ok: false; error: string } {
    if (!this.enabled) return { ok: false, error: '開發模式不使用存檔' };
    if (this.frozen !== null) return { ok: false, error: '效能測試進行中，結束後再匯入' };
    if (this._status.kind === 'protected') return { ok: false, error: '目前處於存檔保護模式，不能匯入（請先匯出原始資料或刪除存檔）' };
    let json: string;
    try {
      json = decodeSaveString(text);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    const r = parseText(json, { ...this.parseOptions, now: this.now() });
    if (r.kind === 'newer') return { ok: false, error: `這份存檔來自較新的版本（格式 ${r.format}），請用新版本的遊戲匯入` };
    if (r.kind === 'invalid') return { ok: false, error: `存檔內容無法解讀：${r.error}` };
    this._data = r.data;
    while (this._data.equipped.weapons.length < this.weaponSlots) this._data.equipped.weapons.push(null);
    this.applyAll('import');
    this.emit({ type: 'replaced', cause: 'import' });
    this.markDirty('import');
    this.save('import');
    const modules = Object.values(r.data.equipped.modules).filter((m) => m !== null).length;
    return { ok: true, items: r.data.inventory.length + r.data.stash.length + (r.data.vendor?.buyback.length ?? 0) + r.data.equipped.weapons.filter((w) => w !== null).length + modules };
  }

  /** 刪除存檔（主存檔、備份、損毀紀錄），以新存檔重新開始並立即寫入。保護模式也會解除。 */
  deleteSave(): void {
    if (this.frozen !== null) return;
    if (this.enabled) {
      this.storage.remove(SAVE_KEY);
      this.storage.remove(SAVE_BACKUP_KEY);
      this.storage.remove(SAVE_CORRUPT_KEY);
    }
    this.lastGood = null;
    this.lastWritten = null;
    this.backupContent = null;
    this.protectedRaw = null;
    this.corruptMemory = null;
    const st = this._status;
    st.loadedFrom = 'new';
    st.migratedFrom = null;
    st.newerFormat = null;
    st.hasCorrupt = false;
    st.bytes = 0;
    st.lastSavedAt = null;
    if (st.kind === 'protected' || st.kind === 'failed') {
      st.kind = this.storage.hasBackend ? 'ok' : 'memory';
      st.reason = this.storage.hasBackend ? '' : this.storage.reason || 'localStorage 不可用';
    }
    this._data = createSaveData(this.now(), this.weaponSlots);
    this.applyAll('delete');
    this.emit({ type: 'replaced', cause: 'delete' });
    this.markDirty('delete');
    if (this.enabled) this.save('delete');
    this.emitStatus();
  }

  /** 清除損毀紀錄（玩家匯出後可以清掉）。 */
  clearCorrupt(): void {
    this.corruptMemory = null;
    if (this.enabled) this.storage.remove(SAVE_CORRUPT_KEY);
    this._status.hasCorrupt = false;
    this.emitStatus();
  }

  private applyAll(cause: 'load' | 'import' | 'delete'): void {
    for (const p of this.participants) {
      try {
        p.read(this._data, cause);
      } catch (err) {
        console.warn(`[shardwake] 存檔參與者「${p.id}」套用失敗`, err);
      }
    }
  }

  /** 開發用：把主存檔改成截斷的 JSON（模擬損毀；之後 reload 應改用備份）。 */
  debugCorruptMain(): void {
    if (!this.enabled) return;
    const raw = this.storage.getString(SAVE_KEY) ?? '{"format":1,"inventory":[';
    this.storage.trySetString(SAVE_KEY, raw.slice(0, Math.max(10, Math.floor(raw.length / 2))));
    this.lastWritten = null;
  }

  /** 開發用：主存檔目前的原始內容。 */
  rawMain(): string | null {
    return this.enabled ? this.storage.getString(SAVE_KEY) : null;
  }
}

// 雲端存檔同步（M5-05）。規格見平台「帳號雲端進度存檔」與「存檔相容規格」；資料表示見 cloudCodec.ts。
//
// 原則
// - 本機存檔（SaveSystem）一直是主要來源：沒登入、離線、平台故障時照常遊玩，這裡只在背景同步，不擋任何操作。
// - 兩邊都有進度而且不是同一條進度的前後版本時，一定由玩家選擇，不默默覆蓋任何一邊；被取代的一份先備份，備份不了就不取代。
// - 讀取失敗、較新的格式、損毀的內容都不當成「沒有存檔」，不會用本機進度蓋過去。
//
// 怎麼知道本機進度是雲端的延續：localStorage `cloud:v1` 記下最近一次同步的 revision、updatedAt 與內容指紋（link）。
// - 雲端仍是那個版本 → 本機是它的延續，直接上傳新進度。
// - 雲端較新、本機在那之後沒有改變、而且是同一份進度（建立時間相同）→ 其他裝置玩過，載入雲端（仍先備份）。
// - 其他情況（換了帳號、訪客玩過、兩台裝置都玩過、匯入或刪除過存檔）→ 請玩家選擇。
// SDK 不提供帳號識別，所以不同帳號也是靠 revision／updatedAt 不符來分辨。
//
// 寫入：一次只有一個請求；網路失敗時以同一個快照與 requestId 重試；版本衝突時重新讀取再比較，不自動提高 revision。
// 所有等待都由 tick()（每畫面）推進，沒有自己的計時器；分頁隱藏時只在節流允許時順便上傳一次，不依賴關閉頁面時的寫入。
import type { GameStorage } from '@/core/Storage';
import { PLATFORM_CONFIG, type PlatformConfig } from '@/platform/config';
import { classifyFailure, type PlatformClient, type PlatformMode, type SaveProgressInput } from '@/platform/PlatformClient';
import { decodeCloudSave, encodeCloudSave, inspectSave, progressHash, type SaveSummary } from '@/platform/cloudCodec';
import { SAVE_FORMAT } from '@/save/schema';
import type { SaveSystem } from '@/save/SaveSystem';

export const CLOUD_LINK_KEY = 'cloud:v1';
export const CLOUD_BACKUP_KEY = 'cloud:v1:backup';

/**
 * - off          不同步（開發模式或存檔保護模式）
 * - connecting   還在連線
 * - unavailable  沒有平台、平台不支援或連線失敗
 * - guest        未登入
 * - preview      管理預覽（只模擬，不保存）
 * - syncing      讀取或上傳中
 * - synced       已同步
 * - pending      有新進度等待上傳（節流中）
 * - failed       同步失敗（多數會自動重試）
 * - choose       需要玩家選擇保留哪一份
 * - deferred     玩家選擇「之後再說」：這次開啟不同步
 * - blocked      雲端存檔來自較新的版本：停止寫入
 * - tooLarge     存檔超過平台上限：停止上傳
 * - signedOut    登入已失效
 */
export type CloudState = 'off' | 'connecting' | 'unavailable' | 'guest' | 'preview' | 'syncing' | 'synced' | 'pending' | 'failed' | 'choose' | 'deferred' | 'blocked' | 'tooLarge' | 'signedOut';

/** upload：雲端是空的；conflict：兩邊都有；corrupt：雲端的內容無法解讀。 */
export type ChoiceKind = 'upload' | 'conflict' | 'corrupt';

export interface CloudChoice {
  kind: ChoiceKind;
  local: SaveSummary;
  cloud: SaveSummary | null;
  /** 雲端存檔的更新時間（ms）。 */
  cloudUpdatedAt: number | null;
}

export type CloudEvent = { type: 'choose'; choice: CloudChoice } | { type: 'loaded' } | { type: 'state'; state: CloudState };

export interface CloudResult {
  ok: boolean;
  error?: 'busy' | 'backup' | 'import' | 'none';
}

/** 被取代的進度。 */
export interface CloudBackup {
  at: number;
  source: 'local' | 'cloud';
  json: string;
}

interface Link {
  revision: number;
  updatedAt: string;
  /** 同步當時本機內容的指紋。 */
  hash: string;
  /** 已送出、還沒收到結果的上傳（回應遺失而且頁面關閉時，下次用來認出自己的上傳）。 */
  pending?: { base: number; hash: string };
  /** 訪客模式開啟過：之後本機的新進度可能不屬於帳號，要問過玩家。 */
  guest?: boolean;
  /** 匯入或刪除過存檔：本機不再是雲端的延續。 */
  diverged?: boolean;
}

interface CloudCopy {
  revision: number;
  updatedAt: string;
  /** 解開後的存檔 JSON；損毀時是原始 data 的 JSON（供備份）。 */
  json: string;
  summary: SaveSummary | null;
  hash: string;
}

export interface CloudSyncOptions {
  client: PlatformClient;
  save: SaveSystem;
  storage: GameStorage;
  /** 現在可以取代進度（不在任務中、不在切換場景）。 */
  canApply: () => boolean;
  now?: () => number;
  config?: PlatformConfig['cloud'];
  newId?: () => string;
}

const CHECKPOINTS: ReadonlySet<string> = new Set(['mission', 'delve', 'pause', 'title', 'level', 'hidden', 'pagehide', 'menu', 'craft']);

export class CloudSync {
  mode: PlatformMode | null = null;
  choice: CloudChoice | null = null;
  /** 最近一次確認同步的時間（ms）。 */
  lastSyncedAt: number | null = null;
  /** 失敗後會自動重試。 */
  willRetry = false;
  /** 最近一次上傳的 data 大小（位元組）。 */
  uploadBytes = 0;
  private _state: CloudState = 'connecting';
  private link: Link | null = null;
  /** 雲端目前的版本（null = 還沒讀到，不能寫入）。 */
  private base: { revision: number; updatedAt: string } | null = null;
  private cloud: CloudCopy | null = null;
  private request: { input: SaveProgressInput; hash: string } | null = null;
  private busy = false;
  private applying = false;
  private waitingApply = false;
  private needLoad = false;
  private dirty = false;
  private checkpoint = false;
  private attempts = 0;
  private nextAt = 0;
  private lastPush = Number.NEGATIVE_INFINITY;
  private started = false;
  private readonly listeners = new Set<(e: CloudEvent) => void>();
  private readonly now: () => number;
  private readonly cfg: PlatformConfig['cloud'];
  private readonly newId: () => string;

  constructor(private readonly o: CloudSyncOptions) {
    this.now = o.now ?? (() => Date.now());
    this.cfg = o.config ?? PLATFORM_CONFIG.cloud;
    this.newId = o.newId ?? (() => crypto.randomUUID());
    this.link = this.readLink();
    o.save.subscribe((e) => {
      if (e.type === 'saved') {
        this.dirty = true;
        if (CHECKPOINTS.has(e.reason)) this.checkpoint = true;
        this.tick();
      } else if (e.type === 'replaced') this.onReplaced();
    });
  }

  get state(): CloudState {
    return this._state;
  }

  subscribe(fn: (e: CloudEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(e: CloudEvent): void {
    for (const l of this.listeners) l(e);
  }

  private set(state: CloudState): void {
    if (state !== 'failed') this.willRetry = false;
    if (state === this._state) return;
    this._state = state;
    this.emit({ type: 'state', state });
  }

  /** 本機存檔可以同步（不是開發模式或保護模式）。 */
  private get usable(): boolean {
    const k = this.o.save.status.kind;
    return this.o.save.enabled && k !== 'protected' && k !== 'disabled';
  }

  /** 連線並讀取雲端存檔（標題畫面出現後呼叫一次）。永遠不丟例外。 */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    if (!this.usable) return this.set('off');
    const r = await this.o.client.ready();
    this.mode = r.mode;
    if (r.mode === 'guest') {
      if (this.link && !this.link.guest) this.writeLink({ ...this.link, guest: true });
      return this.set('guest');
    }
    if (r.mode === 'preview') {
      this.dirty = true;
      return this.set('preview');
    }
    if (r.mode !== 'authenticated' || !r.progress) return this.set('unavailable');
    await this.load();
  }

  /** 每畫面呼叫：節流後上傳、到時重試、等到可以套用時載入雲端。 */
  tick(): void {
    if (this.busy || this.applying) return;
    const now = this.now();
    if (this._state === 'preview') {
      if (this.dirty && now - this.lastPush >= this.cfg.minInterval) void this.simulate();
      return;
    }
    if (this.mode !== 'authenticated' || !this.usable) return;
    if (this.needLoad) {
      if (now >= this.nextAt) void this.load();
      return;
    }
    if (this.waitingApply) {
      if (this.o.canApply()) this.evaluate();
      return;
    }
    if (this.request) {
      if (now >= this.nextAt) void this.send();
      return;
    }
    if (!this.base || !this.canWrite || !this.dirty) return;
    if (now - this.lastPush < (this.checkpoint ? this.cfg.checkpointInterval : this.cfg.minInterval)) {
      if (this._state === 'synced') this.set('pending');
      return;
    }
    void this.push();
  }

  private get canWrite(): boolean {
    return this._state === 'synced' || this._state === 'pending' || this._state === 'tooLarge' || this._state === 'syncing';
  }

  /** 設定頁「重試」：立刻再試（讀取、上傳或重新開啟選擇）。 */
  retry(): void {
    if (this.busy || this.mode !== 'authenticated' || this._state === 'signedOut') return;
    this.attempts = 0;
    this.nextAt = 0;
    if (!this.request && (this._state === 'failed' || this._state === 'blocked')) this.needLoad = true;
    this.dirty = true;
    this.checkpoint = true;
    this.lastPush = Number.NEGATIVE_INFINITY;
    this.tick();
  }

  // ── 讀取與比較 ───────────────────────────────────────

  private async load(): Promise<void> {
    this.busy = true;
    this.needLoad = false;
    this.base = null;
    this.set('syncing');
    try {
      const saved = await this.o.client.loadProgress();
      if (saved === null) this.cloud = null;
      else {
        const d = await decodeCloudSave(saved.data, saved.formatVersion);
        if (d.kind === 'newer') {
          this.attempts = 0;
          this.set('blocked');
          return;
        }
        this.cloud =
          d.kind === 'ok'
            ? { revision: saved.revision, updatedAt: saved.updatedAt, json: d.json, summary: d.summary, hash: progressHash(d.json) }
            : { revision: saved.revision, updatedAt: saved.updatedAt, json: JSON.stringify(saved.data), summary: null, hash: '' };
        if (d.kind === 'invalid') console.warn(`[shardwake] 雲端存檔無法解讀：${d.error}`);
      }
      this.attempts = 0;
      this.evaluate();
    } catch (err) {
      this.fail(err, 'load');
    } finally {
      this.busy = false;
    }
  }

  /** 比較本機與雲端，決定上傳、載入或請玩家選擇。 */
  private evaluate(): void {
    this.waitingApply = false;
    const c = this.cloud;
    const json = this.o.save.snapshotJson();
    const local = inspectSave(json);
    if (local.kind !== 'ok') {
      console.warn('[shardwake] 本機存檔無法檢查，停止雲端同步');
      return this.set('failed');
    }
    const hash = progressHash(json);
    if (!c) {
      if (local.summary.hasProgress) return this.ask('upload', local.summary);
      // 兩邊都沒有進度：之後有進度時直接上傳。
      this.link = null;
      this.base = { revision: 0, updatedAt: '' };
      return this.settle();
    }
    if (!c.summary) return this.ask('corrupt', local.summary);
    const l = this.link;
    if (!l?.diverged) {
      if (c.hash === hash) return this.adopt(c, hash);
      const same = l !== null && l.revision === c.revision && l.updatedAt === c.updatedAt;
      const mine = l?.pending !== undefined && l.pending.base + 1 === c.revision && l.pending.hash === c.hash;
      const synced = mine ? c.hash : (l?.hash ?? '');
      if ((same || mine) && (!l.guest || hash === synced)) {
        this.adopt(c, synced);
        return;
      }
      const behind = l !== null && !same && hash === l.hash && c.summary.createdAt === local.summary.createdAt;
      if (!local.summary.hasProgress || behind) {
        if (!this.o.canApply()) {
          this.waitingApply = true;
          return;
        }
        const r = this.replaceLocal(c, json, local.summary.hasProgress);
        if (r.ok) return;
      }
    }
    this.ask('conflict', local.summary);
  }

  private ask(kind: ChoiceKind, local: SaveSummary): void {
    const c = this.cloud;
    const at = c ? Date.parse(c.updatedAt) : Number.NaN;
    this.choice = { kind, local, cloud: c?.summary ?? null, cloudUpdatedAt: Number.isFinite(at) ? at : null };
    this.set('choose');
    this.emit({ type: 'choose', choice: this.choice });
  }

  /** 雲端的這個版本就是本機進度的基礎；內容不同時接著上傳。 */
  private adopt(c: CloudCopy, hash: string): void {
    this.base = { revision: c.revision, updatedAt: c.updatedAt };
    this.writeLink({ revision: c.revision, updatedAt: c.updatedAt, hash });
    this.settle();
  }

  private settle(): void {
    this.choice = null;
    this.lastSyncedAt = this.now();
    this.dirty = true;
    this.set('synced');
  }

  // ── 玩家的選擇 ───────────────────────────────────────

  /** 選擇畫面顯示前更新本機的摘要（等待選擇時可能繼續遊玩）。 */
  refreshChoice(): CloudChoice | null {
    if (this.choice) {
      const d = inspectSave(this.o.save.snapshotJson());
      if (d.kind === 'ok') this.choice = { ...this.choice, local: d.summary };
    }
    return this.choice;
  }

  resolve(pick: 'local' | 'cloud' | 'later'): CloudResult {
    if (!this.choice || (this._state !== 'choose' && this._state !== 'deferred')) return { ok: false, error: 'none' };
    if (pick === 'later') {
      this.set('deferred');
      return { ok: true };
    }
    const c = this.cloud;
    if (pick === 'cloud') {
      if (!c?.summary) return { ok: false, error: 'none' };
      if (!this.o.canApply()) return { ok: false, error: 'busy' };
      return this.replaceLocal(c, this.o.save.snapshotJson(), true);
    }
    // 保留本機：先備份雲端那一份，再以雲端目前的 revision 寫入（期間又被改過時平台會拒絕，重新比較）。
    if (c && !this.keepBackup({ at: this.now(), source: 'cloud', json: c.json })) return { ok: false, error: 'backup' };
    this.choice = null;
    this.base = c ? { revision: c.revision, updatedAt: c.updatedAt } : { revision: 0, updatedAt: '' };
    this.link = null;
    this.dirty = true;
    this.set('pending');
    void this.push();
    return { ok: true };
  }

  /** 以雲端的進度取代本機（先備份本機）。 */
  private replaceLocal(c: CloudCopy, localJson: string, backup: boolean): CloudResult {
    if (backup && !this.keepBackup({ at: this.now(), source: 'local', json: localJson })) return { ok: false, error: 'backup' };
    if (!this.importJson(c.json)) return { ok: false, error: 'import' };
    this.choice = null;
    this.adopt(c, progressHash(this.o.save.snapshotJson()));
    // 本機就是剛載入的內容，沒有新進度要上傳（否則狀態會顯示「有新進度」直到下次上傳的時間）。
    this.dirty = false;
    this.emit({ type: 'loaded' });
    return { ok: true };
  }

  private importJson(json: string): boolean {
    this.applying = true;
    try {
      const r = this.o.save.importString(json);
      if (!r.ok) console.warn(`[shardwake] 無法套用存檔：${r.error}`);
      return r.ok;
    } finally {
      this.applying = false;
    }
  }

  // ── 備份 ─────────────────────────────────────────────

  /** 被取代的進度（新的在前）。 */
  backups(): CloudBackup[] {
    const raw = this.o.storage.getJSON<unknown>(CLOUD_BACKUP_KEY);
    if (!Array.isArray(raw)) return [];
    return raw.filter((b): b is CloudBackup => typeof b === 'object' && b !== null && typeof (b as CloudBackup).json === 'string' && typeof (b as CloudBackup).at === 'number');
  }

  /** 最近一份可以還原的備份與摘要。 */
  latestBackup(): { backup: CloudBackup; summary: SaveSummary } | null {
    for (const backup of this.backups()) {
      const d = inspectSave(backup.json);
      if (d.kind === 'ok') return { backup, summary: d.summary };
    }
    return null;
  }

  /** 還原最近一份備份；目前的進度換成備份，所以可以再換回來。之後照常上傳。 */
  restoreBackup(): CloudResult {
    const found = this.latestBackup();
    if (!found) return { ok: false, error: 'none' };
    if (!this.o.canApply() || this.busy) return { ok: false, error: 'busy' };
    const rest = this.backups().filter((b) => b.at !== found.backup.at || b.json !== found.backup.json);
    if (!this.keepBackup({ at: this.now(), source: 'local', json: this.o.save.snapshotJson() }, rest)) return { ok: false, error: 'backup' };
    if (!this.importJson(found.backup.json)) return { ok: false, error: 'import' };
    this.dirty = true;
    this.checkpoint = true;
    this.tick();
    return { ok: true };
  }

  /** 空間不足時先捨棄較舊的備份；連最新的一份都放不下時回傳 false（呼叫端不取代任何進度）。 */
  private keepBackup(b: CloudBackup, rest: readonly CloudBackup[] = this.backups()): boolean {
    for (let keep = Math.min(rest.length, Math.max(1, this.cfg.backups) - 1); keep >= 0; keep--) {
      if (this.o.storage.trySetString(CLOUD_BACKUP_KEY, JSON.stringify([b, ...rest.slice(0, keep)])).ok) return true;
    }
    return false;
  }

  // ── 寫入 ─────────────────────────────────────────────

  private async push(): Promise<void> {
    const base = this.base;
    if (!base) return;
    this.busy = true;
    this.dirty = false;
    this.checkpoint = false;
    this.lastPush = this.now();
    let ready = false;
    try {
      const json = this.o.save.snapshotJson();
      const hash = progressHash(json);
      if (this.link && hash === this.link.hash) {
        this.set('synced');
        return;
      }
      // 還沒有任何進度（全新的存檔）不佔用雲端。
      if (base.revision === 0) {
        const d = inspectSave(json);
        if (d.kind === 'ok' && !d.summary.hasProgress) {
          this.set('synced');
          return;
        }
      }
      this.set('syncing');
      const enc = await encodeCloudSave(json);
      this.uploadBytes = enc.bytes;
      if (!enc.ok) {
        console.warn(`[shardwake] 雲端存檔 ${(enc.bytes / 1024).toFixed(1)} KiB 超過平台上限，這次不上傳（本機存檔不受影響）`);
        this.set('tooLarge');
        return;
      }
      this.request = { input: { data: enc.data, revision: base.revision, formatVersion: SAVE_FORMAT, requestId: this.newId() }, hash };
      this.attempts = 0;
      // 先記下這次上傳：回應遺失而頁面關閉時，下次才認得出雲端那份是自己的。
      this.writeLink({ ...(this.link ?? { revision: 0, updatedAt: '', hash: '' }), pending: { base: base.revision, hash } });
      ready = true;
    } catch (err) {
      console.warn('[shardwake] 無法準備雲端存檔', err);
      this.set('failed');
    } finally {
      this.busy = false;
    }
    if (ready) await this.send();
  }

  private async send(): Promise<void> {
    const req = this.request;
    if (!req || this.busy) return;
    this.busy = true;
    this.set('syncing');
    try {
      const res = await this.o.client.saveProgress(req.input);
      this.request = null;
      if (res?.saved !== true) {
        this.mode = 'unavailable';
        this.set('unavailable');
        return;
      }
      this.attempts = 0;
      this.base = { revision: res.revision, updatedAt: res.updatedAt };
      this.lastSyncedAt = this.now();
      if (this.link?.diverged) {
        // 上傳途中玩家匯入或刪除了存檔：重新比較。
        this.needLoad = true;
        this.nextAt = 0;
        return;
      }
      this.writeLink({ revision: res.revision, updatedAt: res.updatedAt, hash: req.hash });
      this.set(this.dirty ? 'pending' : 'synced');
    } catch (err) {
      this.fail(err, 'save');
    } finally {
      this.busy = false;
    }
  }

  private fail(err: unknown, op: 'load' | 'save'): void {
    let kind = classifyFailure(err);
    // 讀取沒有版本衝突可言：舊平台沒有機器碼的 409 保守視為格式不相容。
    if (op === 'load' && kind === 'conflict') kind = 'format';
    console.warn(`[shardwake] 雲端存檔${op === 'load' ? '讀取' : '上傳'}失敗（${kind}）`, err);
    switch (kind) {
      case 'auth':
        this.request = null;
        this.base = null;
        this.choice = null;
        return this.set('signedOut');
      case 'format':
        this.request = null;
        this.base = null;
        return this.set('blocked');
      case 'conflict':
        this.request = null;
        this.needLoad = true;
        this.nextAt = 0;
        return;
      case 'stop':
        this.request = null;
        this.base = null;
        return this.set('failed');
      default: {
        const delay = kind === 'rate' ? this.cfg.rateLimitDelay : (this.cfg.retryDelays[this.attempts] ?? this.cfg.retryIdle);
        this.attempts++;
        this.nextAt = this.now() + delay;
        if (op === 'load') this.needLoad = true;
        this.set('failed');
        this.willRetry = true;
      }
    }
  }

  /** 玩家匯入或刪除了存檔：本機不再是雲端的延續，下次同步前一定要選擇。 */
  private onReplaced(): void {
    if (this.applying) return;
    if (this.link || this.mode === 'authenticated') this.writeLink({ ...(this.link ?? { revision: 0, updatedAt: '', hash: '' }), diverged: true });
    this.request = null;
    this.waitingApply = false;
    if (this.mode !== 'authenticated' || this._state === 'signedOut' || this._state === 'blocked') return;
    this.choice = null;
    this.base = null;
    this.needLoad = true;
    this.nextAt = 0;
  }

  // ── 管理預覽 ─────────────────────────────────────────

  /** 預覽只模擬：驗證上傳的內容，結果一律不保存，也不改變本機的同步紀錄。 */
  private async simulate(): Promise<void> {
    this.busy = true;
    this.dirty = false;
    this.lastPush = this.now();
    try {
      const enc = await encodeCloudSave(this.o.save.snapshotJson());
      this.uploadBytes = enc.bytes;
      if (!enc.ok) return;
      const saved = await this.o.client.loadProgress();
      await this.o.client.saveProgress({ data: enc.data, revision: saved?.revision ?? 0, formatVersion: SAVE_FORMAT, requestId: this.newId() });
    } catch (err) {
      console.warn('[shardwake] 預覽的雲端存檔模擬失敗', err);
    } finally {
      this.busy = false;
    }
  }

  // ── 同步紀錄 ─────────────────────────────────────────

  private readLink(): Link | null {
    const raw = this.o.storage.getJSON<Partial<Link>>(CLOUD_LINK_KEY);
    if (typeof raw !== 'object' || raw === null || typeof raw.revision !== 'number' || typeof raw.updatedAt !== 'string' || typeof raw.hash !== 'string') return null;
    return raw as Link;
  }

  private writeLink(link: Link): void {
    this.link = link;
    this.o.storage.trySetString(CLOUD_LINK_KEY, JSON.stringify(link));
  }
}

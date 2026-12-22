// 平台 SDK 的唯一出入口（M5-05）。遊戲其他部分只認得 PlatformClient 介面，測試注入假的實作。
//
// - SDK 是選填的：載入失敗、逾時、沒有嵌入平台時 ready() 回報 'unavailable'，其他方法回傳 null；ready() 永遠不會失敗。
// - 標題畫面出現後才在背景載入（setup.ts），不影響啟動時間。
// - 只用 SDK 提供的四個方法（startRun、finishRun、loadProgress、saveProgress）。遊戲不取得平台憑證，也不直接呼叫任何 API。
import type { Playroom as PlayroomSdk, PlayroomError, ProgressSave } from '@/platform/playroom-sdk';
import { PLATFORM_CONFIG, SDK_FILE } from '@/platform/config';

export type { ProgressSave };

/** authenticated／guest／preview 由平台回報；unavailable = 沒有嵌入平台、SDK 載入失敗或平台沒有回應。 */
export type PlatformMode = 'authenticated' | 'guest' | 'preview' | 'unavailable';

export interface PlatformReady {
  mode: PlatformMode;
  /** 可以保存帳號成績／雲端進度。 */
  scoring: boolean;
  progress: boolean;
  /** 不可用的原因（主控台與除錯用）。 */
  reason: string;
}

export interface SaveProgressInput {
  data: Record<string, unknown>;
  revision: number;
  formatVersion: number;
  requestId: string;
}

export interface PlatformClient {
  /** 平台連線狀態；第一次呼叫時載入 SDK。永遠不會拒絕。 */
  ready(): Promise<PlatformReady>;
  startRun(): Promise<{ runId: string } | null>;
  finishRun(input: { runId: string; score: number }): Promise<{ saved: true; score: number } | null>;
  loadProgress(): Promise<ProgressSave | null>;
  saveProgress(input: SaveProgressInput): Promise<({ saved: true } & ProgressSave) | null>;
}

export type SdkModule = { Playroom: typeof PlayroomSdk };

export interface SdkClientOptions {
  /** 載入 SDK（預設：以相對路徑動態匯入成品根目錄的 playroom-sdk.js）。 */
  load?: () => Promise<SdkModule>;
  /** 是否嵌入在其他頁面；沒有嵌入時不載入 SDK。 */
  embedded?: boolean;
  timeout?: number;
}

const loadSdk = (): Promise<SdkModule> => import(/* @vite-ignore */ new URL(SDK_FILE, document.baseURI).href) as Promise<SdkModule>;

const describe = (err: unknown): string => (err instanceof Error ? `${err.name}: ${err.message}` : String(err));

export function createSdkClient(o: SdkClientOptions = {}): PlatformClient {
  let sdk: typeof PlayroomSdk | null = null;
  let state: Promise<PlatformReady> | null = null;
  const off = (reason: string): PlatformReady => ({ mode: 'unavailable', scoring: false, progress: false, reason });

  const connect = async (): Promise<PlatformReady> => {
    if (!(o.embedded ?? window.parent !== window)) return off('沒有嵌入平台');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((r) => {
      timer = setTimeout(() => r('timeout'), o.timeout ?? PLATFORM_CONFIG.readyTimeout);
    });
    try {
      const r = await Promise.race([
        (o.load ?? loadSdk)().then(async (m) => ({ playroom: m.Playroom, ready: await m.Playroom.ready() })),
        timeout,
      ]);
      if (r === 'timeout') return off('SDK 載入逾時');
      if (r.ready.mode === 'standalone') return off('平台沒有回應');
      sdk = r.playroom;
      return { mode: r.ready.mode, scoring: r.ready.available === true, progress: r.ready.progressAvailable === true, reason: '' };
    } catch (err) {
      return off(`SDK 載入失敗（${describe(err)}）`);
    } finally {
      clearTimeout(timer);
    }
  };
  const ready = (): Promise<PlatformReady> => (state ??= connect());
  const call = async <T>(fn: (p: typeof PlayroomSdk) => Promise<T | null>): Promise<T | null> => {
    await ready();
    return sdk ? fn(sdk) : null;
  };
  return {
    ready,
    startRun: () => call((p) => p.startRun()),
    finishRun: (input) => call((p) => p.finishRun(input)),
    loadProgress: () => call((p) => p.loadProgress()),
    saveProgress: (input) => call((p) => p.saveProgress(input)),
  };
}

/**
 * 錯誤的處理方式（平台「操作與錯誤契約」）：先看 machineCode，沒有時（舊平台）看數字 code。
 * - retry        網路中斷、逾時、伺服器錯誤：同一個請求可以重試
 * - rate         限流：等久一點再重試
 * - auth         登入或授權失效：停止這次連線的所有帳號操作
 * - conflict     存檔版本衝突：重新讀取後比較，不自動覆蓋
 * - format       存檔格式不相容：停止寫入
 * - stop         其他（驗證失敗、未知代碼）：停止，不自動重試
 */
export type PlatformFailure = 'retry' | 'rate' | 'auth' | 'conflict' | 'format' | 'stop';

const BY_MACHINE_CODE: Readonly<Record<string, PlatformFailure>> = {
  SAVE_REVISION_CONFLICT: 'conflict',
  REQUEST_ID_REUSED: 'conflict',
  SAVE_FORMAT_INCOMPATIBLE: 'format',
  AUTH_REQUIRED: 'auth',
  PERMISSION_DENIED: 'auth',
  CSRF_INVALID: 'auth',
  CONNECTION_INVALID: 'auth',
  RATE_LIMITED: 'rate',
  REQUEST_TIMEOUT: 'retry',
  REQUEST_IN_FLIGHT: 'retry',
  INTERNAL_ERROR: 'retry',
};

export function classifyFailure(err: unknown): PlatformFailure {
  const e = (typeof err === 'object' && err !== null ? err : {}) as Partial<PlayroomError>;
  if (typeof e.machineCode === 'string' && e.machineCode) return BY_MACHINE_CODE[e.machineCode] ?? 'stop';
  const code = e.code;
  if (typeof code !== 'number') return 'retry';
  if (code === 401 || code === 403) return 'auth';
  if (code === 409) return 'conflict';
  if (code === 429) return 'rate';
  if (code === 408 || code >= 500) return 'retry';
  return 'stop';
}

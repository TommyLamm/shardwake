// 平台整合的設定（M5-05）：SDK 檔案、排行榜範圍、雲端存檔的節流與重試。規格見 docs/plans/M5-05-playroom-sdk.md。

/** SDK 檔案（public/playroom-sdk.js，建置後在成品根目錄，內容與平台發布的完全相同；雜湊由 check:dist 與測試核對）。 */
export const SDK_FILE = 'playroom-sdk.js';

/** 與 public/game.json 的 leaderboard 一致（測試核對）。 */
export const LEADERBOARD = { id: 'delve-depth', order: 'desc', unit: '層', minScore: 1, maxScore: 999 } as const;

/** 平台規定：data 以 UTF-8 JSON 計算最多 64 KiB。 */
export const CLOUD_MAX_BYTES = 64 * 1024;
/** 解壓縮後的上限：遠大於最壞情況的存檔（約 0.2 MiB），只用來擋掉惡意或損毀的壓縮資料。 */
export const CLOUD_MAX_RAW_BYTES = 4 * 1024 * 1024;

export interface PlatformConfig {
  /** 等 SDK 載入與 ready() 的最長時間（ms）；SDK 自己最多等 8 秒。 */
  readyTimeout: number;
  score: {
    /** finishRun 失敗後的重試間隔（ms）；用完後放棄，由平台工具列的「重試保存」處理。 */
    retryDelays: readonly number[];
    /** startRun 失敗後，這一層還在進行時再試的間隔（ms）與次數上限。 */
    startRetry: number;
    startAttempts: number;
  };
  cloud: {
    /** 一般變更的最短上傳間隔（ms）。平台上限每分鐘 60 次。 */
    minInterval: number;
    /** 檢查點（任務結果、撤離、暫停、切換場景、分頁隱藏）的最短上傳間隔（ms）。 */
    checkpointInterval: number;
    /** 失敗後以同一個快照與 requestId 重試的間隔（ms）；用完後每 retryIdle 再試一次。 */
    retryDelays: readonly number[];
    retryIdle: number;
    /** 被平台限流（429）後的等待時間（ms）。 */
    rateLimitDelay: number;
    /** 保留幾份被取代的進度。 */
    backups: number;
  };
}

export const PLATFORM_CONFIG: PlatformConfig = {
  readyTimeout: 12_000,
  score: { retryDelays: [5_000, 30_000, 120_000], startRetry: 20_000, startAttempts: 3 },
  cloud: { minInterval: 60_000, checkpointInterval: 15_000, retryDelays: [5_000, 20_000, 60_000], retryIdle: 300_000, rateLimitDelay: 90_000, backups: 3 },
};

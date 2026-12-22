// 平台端的模擬（M5-05）：實作 playroom postMessage 協定 v1 的回應，供平台模擬頁（npm run sim）與單元測試共用。
// 不連網、不寫入任何地方；規則依平台「帳號成績 SDK 與排行榜」、「帳號雲端進度存檔」與「操作與錯誤契約」。純 JS，瀏覽器與 Node 都能載入。
//
// 情境（scenario）：
//   off      平台不回應（與沒有 SDK 支援的平台相同；預設）
//   guest    未登入
//   account  已登入：成績與存檔保存在這個物件的記憶體（重新載入 iframe 後仍在）
//   preview  管理預覽：模擬局次與存檔，SDK 一律回傳 null
//   fail     已登入，但所有請求都回 500
//   expired  已登入，但所有請求都回 401
//   timeout  已登入，但所有請求都沒有回應（SDK 15 秒逾時）
//   rate     已登入，但所有請求都回 429
//   lost     已登入；第一次保存有寫入，但回應遺失
//   conflict 已登入；第一次保存前，另一台裝置剛好先保存過（409）

export const SCENARIOS = Object.freeze(['off', 'guest', 'account', 'preview', 'fail', 'expired', 'timeout', 'rate', 'lost', 'conflict']);
export const MAX_SAVE_BYTES = 64 * 1024;

const PROTOCOL = { protocol: 'playroom', version: 1 };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class HostError extends Error {
  constructor(status, machineCode, message) {
    super(message);
    this.status = status;
    this.machineCode = machineCode;
  }
}

function depth(x) {
  return x !== null && typeof x === 'object' ? 1 + Math.max(0, ...Object.values(x).map(depth)) : 0;
}

/**
 * 一個 host 對應一個 iframe（一個連線）；多台裝置登入同一個帳號時，各建一個 host 並共用 account。
 * @param {{ manifest: any, scenario?: string, account?: { save: any, best: number | null, lastSave: any }, now?: () => number, log?: (entry: { type: string, detail: string }) => void }} options
 */
export function createPlatformHost(options) {
  const { manifest } = options;
  const now = options.now ?? (() => Date.now());
  const account = options.account ?? { save: null, best: null, lastSave: null };
  const host = {
    scenario: options.scenario ?? 'off',
    /** 雲端存檔（{ data, revision, formatVersion, gameVersion, updatedAt }）與成績。 */
    account,
    get save() {
      return account.save;
    },
    set save(v) {
      account.save = v;
    },
    get best() {
      return account.best;
    },
    set best(v) {
      account.best = v;
    },
    runs: new Map(),
    /** 收到的請求（測試讀取）。 */
    requests: [],
    connection: null,
    /** 模擬另一台裝置保存（預設內容不變，只提高 revision）。 */
    saveElsewhere(data = host.save?.data ?? {}, formatVersion = manifest.cloudSave?.writeFormat ?? 1) {
      host.save = { data: structuredClone(data), revision: (host.save?.revision ?? 0) + 1, formatVersion, gameVersion: manifest.version, updatedAt: new Date(now()).toISOString() };
      return host.save;
    },
    handle,
  };
  let preview = null;
  let once = true;
  const note = (type, detail) => options.log?.({ type, detail });

  function startRun() {
    if (!manifest.leaderboard) throw new HostError(400, 'VALIDATION_ERROR', '這款遊戲沒有榜單');
    const runId = crypto.randomUUID();
    host.runs.set(runId, null);
    return { runId };
  }

  function finishRun({ runId, score }) {
    const lb = manifest.leaderboard;
    if (!host.runs.has(runId)) throw new HostError(404, 'NOT_FOUND', '找不到這一局');
    if (!Number.isSafeInteger(score) || score < (lb.minScore ?? 0) || score > (lb.maxScore ?? Number.MAX_SAFE_INTEGER)) throw new HostError(400, 'VALIDATION_ERROR', '分數超出範圍');
    const done = host.runs.get(runId);
    if (done && done.score !== score) throw new HostError(409, 'STATE_CONFLICT', '已保存的分數不可改寫');
    const result = done ?? { saved: true, runId, score, finishedAt: new Date(now()).toISOString() };
    host.runs.set(runId, result);
    if (host.scenario !== 'preview') host.best = host.best === null ? score : (lb.order ?? 'desc') === 'desc' ? Math.max(host.best, score) : Math.min(host.best, score);
    return result;
  }

  function loadProgress(store) {
    if (store && !manifest.cloudSave.readableFormats.includes(store.formatVersion)) throw new HostError(409, 'SAVE_FORMAT_INCOMPATIBLE', '存檔格式不相容');
    return store ? structuredClone(store) : null;
  }

  function saveProgress(store, { data, revision, formatVersion }, requestId) {
    if (data === null || typeof data !== 'object' || Array.isArray(data) || depth(data) > 33 || new TextEncoder().encode(JSON.stringify(data)).byteLength > MAX_SAVE_BYTES)
      throw new HostError(400, 'VALIDATION_ERROR', '存檔需為 JSON 物件，最多 64 KiB、32 層');
    if (formatVersion !== manifest.cloudSave.writeFormat) throw new HostError(409, 'SAVE_FORMAT_INCOMPATIBLE', '存檔格式不相容');
    const body = JSON.stringify([data, revision, formatVersion]);
    if (account.lastSave?.requestId === requestId) {
      if (account.lastSave.body !== body) throw new HostError(409, 'REQUEST_ID_REUSED', '請求 ID 已用於其他內容');
      return { saved: true, ...structuredClone(store) };
    }
    if ((store?.revision ?? 0) !== revision) throw new HostError(409, 'SAVE_REVISION_CONFLICT', '進度已在其他裝置更新');
    account.lastSave = { requestId, body };
    return { saved: true, data: structuredClone(data), revision: revision + 1, formatVersion, gameVersion: manifest.version, updatedAt: new Date(now()).toISOString() };
  }

  const strip = ({ saved: _saved, ...save }) => save;

  function run(method, payload, requestId) {
    const s = host.scenario;
    if (s === 'fail') throw new HostError(500, 'INTERNAL_ERROR', '伺服器錯誤');
    if (s === 'expired') throw new HostError(401, 'AUTH_REQUIRED', '請重新登入');
    if (s === 'rate') throw new HostError(429, 'RATE_LIMITED', '操作過於頻繁');
    if (method === 'startRun') return startRun();
    if (method === 'finishRun') return finishRun(payload);
    if (s === 'preview') {
      if (method === 'loadProgress') return loadProgress(preview);
      const r = saveProgress(preview, payload, requestId);
      preview = strip(r);
      return r;
    }
    if (method === 'loadProgress') return loadProgress(host.save);
    if (s === 'conflict' && once) {
      once = false;
      host.saveElsewhere();
    }
    const r = saveProgress(host.save, payload, requestId);
    host.save = strip(r);
    return r;
  }

  /** 處理一則來自遊戲的訊息；回傳要送回的訊息，沒有回應時 null。 */
  function handle(message) {
    if (!message || message.protocol !== 'playroom' || message.version !== 1) return null;
    const s = host.scenario;
    if (message.type === 'hello') {
      note('hello', `SDK ${message.sdkVersion ?? '舊版'}`);
      if (s === 'off') return null;
      host.connection = crypto.randomUUID();
      preview = null;
      const mode = s === 'guest' || s === 'preview' ? s : 'authenticated';
      return {
        ...PROTOCOL,
        type: 'init',
        connection: host.connection,
        mode,
        scoring: mode === 'authenticated' && Boolean(manifest.leaderboard),
        progress: mode === 'authenticated',
        ...(s === 'preview' ? { diagnostics: true } : {}),
        capabilities: ['scoring', 'progress', 'diagnostics', 'saveFormats', 'machineErrors'],
      };
    }
    if (message.type !== 'request' || message.connection !== host.connection || !UUID_RE.test(message.requestId)) return null;
    host.requests.push({ method: message.method, payload: message.payload, requestId: message.requestId });
    const reply = { ...PROTOCOL, type: 'response', connection: host.connection, requestId: message.requestId };
    if (s === 'timeout') {
      note(message.method, '沒有回應');
      return null;
    }
    try {
      const result = run(message.method, message.payload, message.requestId);
      if (s === 'lost' && message.method === 'saveProgress' && once) {
        once = false;
        note(message.method, '已寫入，但回應遺失');
        return null;
      }
      note(message.method, message.method === 'finishRun' ? `分數 ${message.payload.score}` : result?.revision !== undefined ? `revision ${result.revision}` : result === null ? '沒有存檔' : '完成');
      return { ...reply, result };
    } catch (err) {
      note(message.method, `${err.machineCode ?? '錯誤'}：${err.message}`);
      return { ...reply, error: err.message, errorCode: err.status ?? 500, machineCode: err.machineCode ?? 'INTERNAL_ERROR' };
    }
  }

  return host;
}
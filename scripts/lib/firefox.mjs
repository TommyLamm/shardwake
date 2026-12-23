// 無頭 Firefox（M5-08）：以 WebDriver BiDi（--remote-debugging-port、Node 內建 WebSocket）啟動，不新增套件。
// 對外介面與 browser.mjs 的 launchBrowser 相同（newPage → evaluate／waitFor／screenshot／console／errors／close）；
// 檢查腳本用到的少數 CDP 指令在這裡轉成 BiDi（鍵盤、滑鼠、視窗尺寸、預先注入腳本、導覽、跨來源 iframe 的執行環境）。
// 沒有對應的 CDP 指令（Tracing、HeapProfiler、Fetch…）丟出 UnsupportedError，由呼叫端標記為「不支援」。
// 每次使用全新的暫時設定檔，不碰使用者的設定檔；close() 只結束自己啟動的程序。
import { spawn } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class UnsupportedError extends Error {}

const PREFS = {
  // 直接開 .json 時用純文字顯示：內建的 JSON 檢視器會換掉頁面內容，情境 upgrade 就不能從那一頁放入存檔再進入遊戲。
  'devtools.jsonview.enabled': false,
  // 首次執行、預設瀏覽器、更新、遙測、背景連線全部關閉。
  'browser.shell.checkDefaultBrowser': false,
  'browser.aboutwelcome.enabled': false,
  'browser.startup.homepage_override.mstone': 'ignore',
  'browser.startup.page': 0,
  'browser.sessionstore.resume_from_crash': false,
  'browser.tabs.warnOnClose': false,
  'datareporting.policy.dataSubmissionEnabled': false,
  'toolkit.telemetry.reportingpolicy.firstRun': false,
  'app.normandy.enabled': false,
  'app.update.disabledForTesting': true,
  'app.update.auto': false,
  'extensions.update.enabled': false,
  'network.captive-portal-service.enabled': false,
  'network.connectivity-service.enabled': false,
  // 與 Chrome 的旗標對應：允許自動播放、使用實體 GPU、背景計時器不節流。
  'media.autoplay.default': 0,
  'media.autoplay.blocking_policy': 0,
  // 沒有音訊輸出裝置時 Firefox 的 AudioContext 會一直停在 suspended；headless 改用模擬輸出（Chrome 的 headless 本來就是）。
  'media.cubeb.sandbox': false,
  'media.cubeb.force_mock_context': true,
  'webgl.force-enabled': true,
  'dom.timeout.enable_budget_timer_throttling': false,
  'dom.min_background_timeout_value': 4,
};

const KEYS = {
  Escape: '\uE00C', Enter: '\uE007', Tab: '\uE004', Space: ' ', Backspace: '\uE003', Delete: '\uE017',
  ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015', PageUp: '\uE00E', PageDown: '\uE00F', End: '\uE010', Home: '\uE011',
  ShiftLeft: '\uE008', ControlLeft: '\uE009', AltLeft: '\uE00A',
};
const keyValue = ({ code, key }) => KEYS[code] ?? (/^F\d+$/.test(code ?? '') ? String.fromCharCode(0xe030 + Number(code.slice(1))) : key);
const BUTTON = { left: 0, middle: 1, right: 2, none: 0 };

/** BiDi 的 RemoteValue → 一般 JSON 值（與 CDP returnByValue 相同：物件中的 undefined 省略）。 */
function decode(v) {
  switch (v?.type) {
    case 'undefined': return undefined;
    case 'null': return null;
    case 'string': case 'boolean': return v.value;
    case 'number': return typeof v.value === 'number' ? v.value : v.value === '-0' ? 0 : Number(v.value);
    case 'bigint': return Number(v.value);
    case 'array': case 'set': return (v.value ?? []).map(decode).map((x) => (x === undefined ? null : x));
    case 'object': return Object.fromEntries((v.value ?? []).map(([k, x]) => [k, decode(x)]).filter(([, x]) => x !== undefined));
    case 'date': return v.value;
    default: return {}; // map、node、function…：CDP 也只給空物件
  }
}

/**
 * 已下載、等待套用的 Firefox 更新：啟動任何設定檔都會先套用（改動使用者安裝的版本，啟動程序也會結束後重來），所以有的話就不啟動。
 * 2026-12-23 第一次執行時發生過（156 → 159.0.1）。
 */
function pendingUpdate() {
  if (process.platform !== 'win32') return null;
  const base = (process.env.ProgramData ?? 'C:/ProgramData').replaceAll('\\', '/');
  for (const f of globSync(`${base}/Mozilla*/updates/*/updates/0/update.status`)) {
    const status = readFileSync(f, 'utf8').trim();
    if (/^(pending|applied|applying)/.test(status)) return status;
  }
  return null;
}

export async function launchFirefox({ exe, width = 1920, height = 1080, flags = [], headless = true, prefs = {} } = {}) {
  const update = pendingUpdate();
  if (update) throw new Error(`Firefox 有等待套用的更新（${update}），啟動會改動安裝的版本；請先自行開啟 Firefox 完成更新`);
  const userDir = mkdtempSync(join(tmpdir(), 'sw-firefox-'));
  const all = {
    ...PREFS,
    ...(flags.includes('--disable-frame-rate-limit') ? { 'layout.frame_rate': 0 } : {}),
    ...(flags.includes('--disable-webgl') ? { 'webgl.disabled': true, 'webgl.force-enabled': false } : {}),
    ...prefs,
  };
  writeFileSync(join(userDir, 'user.js'), Object.entries(all).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
  const proc = spawn(exe, [...(headless ? ['--headless'] : []), '--wait-for-browser', '--no-remote', '--profile', userDir, '--remote-debugging-port=0', 'about:blank'], {
    stdio: 'ignore',
    env: { ...process.env, MOZ_HEADLESS_WIDTH: String(width), MOZ_HEADLESS_HEIGHT: String(height), MOZ_CRASHREPORTER_DISABLE: '1' },
  });
  let exited = false;
  proc.on('exit', () => (exited = true));
  const portFile = join(userDir, 'WebDriverBiDiServer.json');
  let port = 0;
  for (let i = 0; i < 600 && !port; i++) {
    if (exited) throw new Error('firefox 啟動失敗');
    try {
      if (existsSync(portFile)) port = JSON.parse(readFileSync(portFile, 'utf8')).ws_port ?? 0;
    } catch {
      /* 還在寫入 */
    }
    if (!port) await sleep(50);
  }
  if (!port) {
    proc.kill();
    throw new Error('firefox 沒有開啟 BiDi 埠');
  }
  const ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error('BiDi 連線失敗'));
  });
  let nextId = 1;
  const pending = new Map();
  const handlers = new Set();
  const listeners = new Set(); // CDP 形式的事件（browser.onEvent、page.on）
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.type === 'event') for (const h of handlers) h(msg);
    else if (pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.type === 'error') reject(new Error(`${msg.error}：${msg.message}`));
      else resolve(msg.result);
    }
  };
  ws.onclose = () => {
    for (const { reject } of pending.values()) reject(new Error('BiDi 連線已關閉'));
    pending.clear();
  };
  const bidi = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const { capabilities } = await bidi('session.new', { capabilities: {} });
  await bidi('session.subscribe', { events: ['log.entryAdded', 'browsingContext.navigationStarted', 'browsingContext.contextCreated', 'browsingContext.contextDestroyed'] });

  /** 在 context（頁面或 iframe）執行；例外以 CDP 的 exceptionDetails 形式回傳。 */
  const evaluateIn = async (context, expression, awaitPromise = true) => {
    const r = await bidi('script.evaluate', { expression, target: { context }, awaitPromise, resultOwnership: 'none', serializationOptions: { maxDomDepth: 0 } });
    if (r.type === 'exception') return { exceptionDetails: { text: r.exceptionDetails.text, exception: { description: r.exceptionDetails.text } } };
    return { result: { value: decode(r.result) } };
  };
  // iframe 的 context id → 最上層頁面的 context id。
  const topOf = new Map();
  const navigatedAt = new Map();
  /** 頁面載入中途被換掉時，Firefox 會讓還沒完成的 import() 失敗並留下錯誤（Chrome 直接丟棄）；只略過前後 1 秒內有導覽的這一種。 */
  const abortedImport = async (text, context) => {
    if (!text.includes('error loading dynamically imported module')) return false;
    await sleep(1000);
    return Date.now() - (navigatedAt.get(context) ?? 0) < 2000;
  };
  handlers.add((msg) => {
    if (msg.method === 'browsingContext.contextCreated' && msg.params.parent) topOf.set(msg.params.context, topOf.get(msg.params.parent) ?? msg.params.parent);
    else if (msg.method === 'browsingContext.contextDestroyed') topOf.delete(msg.params.context);
    else if (msg.method === 'browsingContext.navigationStarted') navigatedAt.set(msg.params.context, Date.now());
    else if (msg.method === 'log.entryAdded') {
      const p = msg.params;
      const context = p.source?.context;
      const event = p.type === 'javascript'
        ? p.level === 'error' && { method: 'Runtime.exceptionThrown', params: { exceptionDetails: { text: p.text, exception: { description: p.text } } } }
        : { method: 'Runtime.consoleAPICalled', params: { type: p.method === 'warn' ? 'warning' : p.method, args: [{ value: p.text }] } };
      if (context && event) void abortedImport(p.text ?? '', context).then((skip) => !skip && emit({ ...event, sessionId: context }));
    }
  });
  const emit = (event) => listeners.forEach((l) => l(event));

  async function newPage(url, { viewport = { width, height } } = {}) {
    const { context } = await bidi('browsingContext.create', { type: 'tab' });
    const console = [];
    const errors = [];
    const collect = (msg) => {
      if (msg.sessionId !== context) return;
      if (msg.method === 'Runtime.consoleAPICalled') console.push({ type: msg.params.type, text: msg.params.args[0].value });
      else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
    };
    listeners.add(collect);
    const setViewport = (w, h) => bidi('browsingContext.setViewport', { context, viewport: { width: w, height: h }, devicePixelRatio: 1 });
    if (viewport) await setViewport(viewport.width, viewport.height);
    const navigate = (to) => bidi('browsingContext.navigate', { context, url: to, wait: 'none' });
    await navigate(url);
    let attach = null;
    // target：輸入送到哪個文件（預設頁面本身）。Firefox 送到上層頁面的滑鼠事件不會轉給跨來源 iframe，要直接指定 iframe 的 context。
    const perform = (target, id, type, actions, parameters) => bidi('input.performActions', { context: target ?? context, actions: [{ id, type, actions, ...(parameters ? { parameters } : {}) }] });
    const send = async (method, params = {}) => {
      switch (method) {
        case 'Page.navigate': return navigate(params.url);
        case 'Page.addScriptToEvaluateOnNewDocument': return bidi('script.addPreloadScript', { functionDeclaration: `() => { ${params.source} }`, contexts: [context] });
        case 'Emulation.setDeviceMetricsOverride': return setViewport(params.width, params.height);
        case 'Input.dispatchKeyEvent': return perform(params.target, 'kbd', 'key', [{ type: params.type === 'keyUp' ? 'keyUp' : 'keyDown', value: keyValue(params) }]);
        case 'Input.dispatchMouseEvent': {
          const x = Math.round(params.x);
          const y = Math.round(params.y);
          if (params.type === 'mouseWheel') return perform(params.target, 'wheel', 'wheel', [{ type: 'scroll', x, y, deltaX: Math.round(params.deltaX ?? 0), deltaY: Math.round(params.deltaY ?? 0) }]);
          const list = [{ type: 'pointerMove', x, y }];
          if (params.type === 'mousePressed') list.push({ type: 'pointerDown', button: BUTTON[params.button] });
          if (params.type === 'mouseReleased') list.push({ type: 'pointerUp', button: BUTTON[params.button] });
          return perform(params.target, 'mouse', 'pointer', list, { pointerType: 'mouse' });
        }
        case 'Target.setAutoAttach': {
          // 已存在與之後建立的 iframe 都以 Target.attachedToTarget 通知，sessionId 就是 iframe 的 context id。
          const tell = (id) => emit({ method: 'Target.attachedToTarget', sessionId: context, params: { sessionId: id, targetInfo: { type: 'iframe' } } });
          if (!attach) handlers.add((attach = (msg) => msg.method === 'browsingContext.contextCreated' && topOf.get(msg.params.context) === context && tell(msg.params.context)));
          const { contexts } = await bidi('browsingContext.getTree', { root: context });
          for (const c of contexts[0]?.children ?? []) {
            topOf.set(c.context, context);
            tell(c.context);
          }
          return {};
        }
        case 'Runtime.enable': case 'Log.enable': case 'Page.enable': return {};
        default: throw new UnsupportedError(`Firefox（BiDi）沒有對應 ${method}`);
      }
    };
    const evaluate = async (expression, { awaitPromise = true } = {}) => {
      const r = await evaluateIn(context, expression, awaitPromise);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result.value;
    };
    const waitFor = async (expression, { timeout = 60000, interval = 200 } = {}) => {
      const end = Date.now() + timeout;
      for (;;) {
        const v = await evaluate(expression).catch(() => undefined);
        if (v) return v;
        if (Date.now() > end) throw new Error(`等待逾時：${expression}`);
        await sleep(interval);
      }
    };
    const screenshot = async (clip) => {
      const r = await bidi('browsingContext.captureScreenshot', { context, origin: 'viewport', ...(clip ? { clip: { type: 'box', x: clip.x, y: clip.y, width: clip.width, height: clip.height } } : {}) });
      return Buffer.from(r.data, 'base64');
    };
    return {
      sessionId: context,
      targetId: context,
      send,
      on: (fn) => {
        const h = (msg) => msg.sessionId === context && fn(msg);
        listeners.add(h);
        return () => listeners.delete(h);
      },
      evaluate,
      waitFor,
      screenshot,
      console,
      errors,
      close: async () => {
        listeners.delete(collect);
        if (attach) handlers.delete(attach);
        await bidi('browsingContext.close', { context }).catch(() => {});
      },
    };
  }

  /** browser.send：只支援對 iframe（sessionId = context id）執行運算式。 */
  const send = async (method, params = {}, sessionId) => {
    if (method === 'Runtime.enable') return {};
    if (method === 'Runtime.evaluate' && sessionId) return evaluateIn(sessionId, params.expression, params.awaitPromise ?? false);
    throw new UnsupportedError(`Firefox（BiDi）沒有對應 ${method}`);
  };

  async function close() {
    await Promise.race([bidi('browser.close').catch(() => {}), sleep(5000)]);
    ws.close();
    for (let i = 0; i < 100 && !exited; i++) await sleep(50);
    if (!exited) {
      // 只結束自己啟動的程序（Windows 的啟動程序與真正的瀏覽器程序分開）。
      try {
        process.kill(capabilities['moz:processID']);
      } catch {
        /* 已結束 */
      }
      proc.kill();
    }
    for (let i = 0; i < 30; i++) {
      try {
        rmSync(userDir, { recursive: true, force: true });
        break;
      } catch {
        await sleep(100);
      }
    }
  }

  return { pid: capabilities['moz:processID'] ?? proc.pid, browser: 'firefox', version: capabilities.browserVersion, send, newPage, close, onEvent: (fn) => listeners.add(fn) };
}

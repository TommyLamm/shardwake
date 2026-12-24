// 瀏覽器相容性探針（M5-08）：同一套檢查跑在 Chrome、Edge、Firefox，輸出功能差異（文件的差異表由此而來）。
//   1. 功能：WebGL2 擴充與限制、Web Audio 節點、Gamepad、全螢幕、CSS（只檢查遊戲用到的語法）。
//   2. 真的滑鼠點「開始遊玩」→ 滑鼠鎖定 → 移動滑鼠轉視角 → 解除鎖定後暫停。
//   3. 平台模擬頁的跨來源 sandbox iframe：localStorage（含重新載入後保留）、IndexedDB（遊戲沒有使用，只記錄）、滑鼠鎖定、手把 API、音訊、巢狀 Worker。
// 用法：npm run build && node scripts/compat-probe.mjs [--browser chrome|edge|firefox] [--json out.json]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const name = opt('browser', 'chrome');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FLAGS = GPU_FLAGS.filter((f) => !['--disable-gpu-vsync', '--disable-frame-rate-limit', '--autoplay-policy=no-user-gesture-required'].includes(f));

const FEATURES = `(async () => {
  const gl = window.__shardwake.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const css = {
    ':has()': 'selector(:has(*))', 'color-mix()': 'color: color-mix(in srgb, red 50%, blue)', 'mask-image conic-gradient': 'mask-image: conic-gradient(red, blue)', 'clip-path polygon': 'clip-path: polygon(0 0, 1px 0, 0 1px)',
    'inset': 'inset: 0', 'scrollbar-width': 'scrollbar-width: thin', 'scrollbar-color': 'scrollbar-color: red blue', 'accent-color': 'accent-color: red', 'user-select': 'user-select: none', 'overscroll-behavior': 'overscroll-behavior: contain',
    'steps(jump-none)': 'animation-timing-function: steps(2, jump-none)', 'contain': 'contain: strict', 'backdrop-filter': 'backdrop-filter: blur(2px)', 'CSS nesting': 'selector(&)',
  };
  const ctx = new (window.AudioContext ?? window.webkitAudioContext)();
  const audio = { state: ctx.state, sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, stereoPanner: !!ctx.createStereoPanner, constantSource: !!ctx.createConstantSource, audioWorklet: !!ctx.audioWorklet, listenerPositionX: 'positionX' in ctx.listener, pannerPositionX: 'positionX' in ctx.createPanner() };
  await ctx.close();
  // M7-02：「極致」在這個瀏覽器能不能用（切過去、畫一個畫面、再切回來），以及有沒有 GPU 計時器（效能測試用）。
  const sw = window.__shardwake;
  const quality0 = sw.settings.get('quality');
  sw.settings.set('quality', 'ultra');
  await sw.library.whenReady();
  await sw.warmup('相容性');
  const off = sw.postfx.offscreen([sw.lighting.sun.shadow.map]);
  const ultra = { shadowMap: sw.lighting.sun.shadow.mapSize.x, programs: sw.renderer.info.programs.length, textureMiB: Math.round(sw.library.stats().bytes / 1048576), offscreenMiB: Math.round(off.mib), glError: gl.getError() };
  sw.settings.set('quality', quality0);
  await sw.library.whenReady();
  return {
    ultra, gpuTimer: sw.postfx.gpuTimer.supported,
    ua: navigator.userAgent, renderer: gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER), version: gl.getParameter(gl.VERSION),
    limits: Object.fromEntries(['MAX_TEXTURE_SIZE', 'MAX_TEXTURE_IMAGE_UNITS', 'MAX_VARYING_VECTORS', 'MAX_VERTEX_UNIFORM_VECTORS', 'MAX_FRAGMENT_UNIFORM_VECTORS', 'MAX_SAMPLES'].map((k) => [k, gl.getParameter(gl[k])])),
    extensions: gl.getSupportedExtensions().sort(),
    css: Object.fromEntries(Object.entries(css).map(([k, v]) => [k, v.startsWith('selector') ? CSS.supports(v) : CSS.supports('(' + v + ')')])),
    audio,
    api: { getGamepads: typeof navigator.getGamepads, rumble: typeof GamepadHapticActuator !== 'undefined' && 'playEffect' in GamepadHapticActuator.prototype, pointerLock: 'requestPointerLock' in Element.prototype, fullscreen: document.fullscreenEnabled, compressionStream: typeof CompressionStream, requestIdleCallback: typeof requestIdleCallback, performanceMemory: 'memory' in performance, sharedArrayBuffer: typeof SharedArrayBuffer },
    textures: window.__shardwake.library.stats().mode, hdr: window.__shardwake.postfx?.frameBufferType ?? null, timerStepMs: (() => { let m = Infinity, a = performance.now(); for (let i = 0; i < 2e5; i++) { const b = performance.now(); if (b > a) m = Math.min(m, b - a); a = b; } return +m.toFixed(4); })(),
  };
})()`;

const IFRAME = `(async () => {
  const get = async (f) => { try { return await f(); } catch (e) { return e.name + '：' + e.message; } };
  return {
    origin: location.origin,
    localStorage: await get(() => { const v = localStorage.getItem('shardwake:probe'); localStorage.setItem('shardwake:probe', 'x'); return v ?? 'null'; }),
    indexedDB: await get(() => new Promise((res, rej) => { const r = indexedDB.open('shardwake-probe', 1); r.onsuccess = () => { r.result.close(); indexedDB.deleteDatabase('shardwake-probe'); res('ok'); }; r.onerror = () => rej(r.error); })),
    getGamepads: await get(() => navigator.getGamepads().length),
    fullscreenEnabled: document.fullscreenEnabled, coi: globalThis.crossOriginIsolated, textures: window.__shardwake.library.stats().mode, persistent: window.__shardwake.storage.isPersistent,
  };
})()`;

const out = { browser: name, date: new Date().toISOString() };
const server = await serveDir(resolve(root, 'dist'));
const env = { ...process.env, SIM_PLATFORM_PORT: '4183', SIM_GAME_PORT: '4184' };
const sim = spawn(process.execPath, [resolve(root, 'scripts/platform-sim.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
const browser = await launchBrowser({ browser: name, width: 1280, height: 720, flags: FLAGS, prefs: { 'media.autoplay.default': 1 } });
const READY = `document.documentElement.dataset.swBoot === 'ready' && !!window.__shardwake`;
/** 點「開始遊玩」→ 鎖定 → 轉視角 → 解除。run：在遊戲所在的文件執行；offset：iframe 在頁面中的位置。 */
async function lockTest(page, run, offset, target) {
  // 記下每次請求的選項與結果（能不能用原始輸入）。
  await run(`(() => { const log = (window.__lockLog = []), req = Element.prototype.requestPointerLock; Element.prototype.requestPointerLock = function (o) { const r = req.call(this, o), n = JSON.stringify(o ?? null); if (!r?.then) log.push(n + '：沒有回傳 Promise'); else r.then(() => log.push(n + '：成功'), (e) => log.push(n + '：' + e.name)); return r; }; })()`);
  const at = await run(`(() => { window.__shardwake.panel.close(); const r = document.querySelector('.sw-btn-start').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const mouse = (type, x, y, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x: x + offset.x, y: y + offset.y, button: 'none', ...extra, ...(target ? { target } : {}) });
  await mouse('mouseMoved', at.x, at.y);
  await mouse('mousePressed', at.x, at.y, { button: 'left', buttons: 1, clickCount: 1 });
  await mouse('mouseReleased', at.x, at.y, { button: 'left', clickCount: 1 });
  await sleep(1200);
  const state = `(() => { const sw = window.__shardwake; return { mode: sw.game.mode, locked: !!document.pointerLockElement, raw: sw.pointerLock.rawInput, error: sw.pointerLock.lastError, audio: sw.audio.status, yaw: +sw.input.view.viewYaw.toFixed(3) }; })()`;
  const a = await run(state);
  for (let i = 1; i <= 10; i++) await mouse('mouseMoved', at.x + i * 12, at.y);
  await sleep(300);
  const b = await run(state);
  await run(`document.exitPointerLock()`);
  await sleep(400);
  const c = await run(state);
  return { start: a, turnedRad: +(b.yaw - a.yaw).toFixed(3), afterUnlock: c.mode, requests: await run('window.__lockLog') };
}
try {
  let page = await browser.newPage(`${server.url}#debug`);
  await page.waitFor(READY, { timeout: 120000 });
  out.features = await page.evaluate(FEATURES);
  out.pointerLock = await lockTest(page, page.evaluate, { x: 0, y: 0 });
  out.errors = [...page.errors, ...page.console.filter((c) => ['error', 'warning'].includes(c.type)).map((c) => `${c.type}: ${c.text}`)];
  await page.close();

  page = await browser.newPage('http://localhost:4183/');
  let session = null;
  page.on((m) => m.method === 'Target.attachedToTarget' && m.params.targetInfo.type === 'iframe' && (session = m.params.sessionId));
  await page.waitFor(`document.getElementById('game')?.src`);
  await page.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  const fe = async (expression) => {
    const r = await browser.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const load = async (mark) => {
    await page.evaluate(`(() => { const f = document.getElementById('game'); f.src = f.src.split(/[?#]/)[0] + '?${mark}#debug'; })()`);
    for (const end = Date.now() + 120000; ; await sleep(500)) {
      if (await fe(`location.search === '?${mark}' && ${READY}`).catch(() => false)) return;
      if (Date.now() > end) throw new Error('iframe 內的遊戲沒有載入');
    }
  };
  await load('a');
  out.iframe = await fe(IFRAME);
  await load('b');
  out.iframe.keptAfterReload = (await fe(IFRAME)).localStorage === 'x';
  await fe(`localStorage.removeItem('shardwake:probe')`);
  const box = await page.evaluate(`(() => { const r = document.getElementById('game').getBoundingClientRect(); return { x: r.x, y: r.y }; })()`);
  // Firefox（BiDi）：輸入直接送到 iframe 的文件，座標從 iframe 左上角算起。
  const firefox = name === 'firefox';
  out.iframe.pointerLock = await lockTest(page, fe, firefox ? { x: 0, y: 0 } : box, firefox ? session : undefined).catch((e) => String(e.message));
  await page.close();
} finally {
  await browser.close();
  sim.kill();
  await server.close();
}
console.log(JSON.stringify(out, null, 1));
if (opt('json', null)) writeFileSync(resolve(root, opt('json')), JSON.stringify(out, null, 2) + '\n');

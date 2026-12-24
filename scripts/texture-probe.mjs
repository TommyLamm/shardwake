// 貼圖與載入探針（M4-01，npm run textures）：用本機 Chrome／Edge 的 headless 模式（實體 GPU）開 dist/ 的 #debug&nolock&training，量測：
//   1. 載入：導覽到 swBoot = ready 的時間、載入期間的主執行緒長任務（PerformanceObserver longtask，> 50 ms）。
//   2. 程序貼圖：各畫質的貼圖數、估計記憶體（含 mipmap）、解析度、anisotropy、生成時間、生成方式（Worker／主執行緒）、
//      生成與上傳時最長的主執行緒區段；切換畫質期間的長任務；renderer.info 的貼圖數與著色器程式數。
//   3. （新版）Worker 與主執行緒生成同一個圖樣的像素是否相同（__shardwake.library.textures.verifyWorker）。
// 舊版（沒有 textures.stats()）以 textures() 估算，用來量改動前的基準。
// 用法：npm run build && npm run textures -- [--browser chrome|edge] [--dist dist] [--json out.json] [--runs 1]
// 不下載任何瀏覽器；只結束自己啟動的瀏覽器與伺服器。
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const browserName = opt('browser', 'chrome');
const dist = resolve(root, opt('dist', 'dist'));
const jsonOut = opt('json', null);
const runs = Math.max(1, Number(opt('runs', 1)));
const width = Number(opt('width', 1920));
const height = Number(opt('height', 1080));
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`找不到 ${dist}/index.html，請先執行 npm run build`);
  process.exit(1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 導覽前安裝：長任務與 swBoot 狀態的時間點。
const PRELUDE = String.raw`(() => {
  window.__probe = { longTasks: [], bootReady: null, navStart: performance.timeOrigin };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__probe.longTasks.push({ start: +e.startTime.toFixed(1), ms: +e.duration.toFixed(1) });
    }).observe({ type: 'longtask', buffered: true });
  } catch (err) { window.__probe.noLongTask = String(err); }
  const watch = () => {
    const el = document.documentElement;
    new MutationObserver(() => {
      if (el.dataset.swBoot === 'ready' && window.__probe.bootReady === null) window.__probe.bootReady = performance.now();
    }).observe(el, { attributes: true, attributeFilter: ['data-sw-boot'] });
  };
  if (document.documentElement) watch(); else document.addEventListener('DOMContentLoaded', watch);
})()`;

const STATS = String.raw`(() => {
  const sw = window.__shardwake;
  const t = sw.library.textures;
  const info = { rendererTextures: sw.renderer.info.memory.textures, programs: sw.renderer.info.programs.length };
  if (typeof t.stats === 'function') return { ...t.stats(), ...info };
  const texs = t.textures();
  let bytes = 0;
  const sizes = new Set();
  for (const x of texs) { const w = x.image.width, h = x.image.height; sizes.add(w); bytes += (w * h * 4 * 4) / 3; }
  return { textures: texs.length, patterns: t.size, bytes: Math.round(bytes), mib: +(bytes / 1048576).toFixed(2), sizes: [...sizes], anisotropy: texs[0]?.anisotropy ?? null, generated: t.generated, generateMs: +t.generateMs.toFixed(1), mode: 'main(sync)', ...info };
})()`;

const report = { browser: browserName, dist, date: new Date().toISOString(), width, height, runs: [] };
const server = await serveDir(dist);
const browser = await launchBrowser({ browser: browserName, width, height, flags: GPU_FLAGS });
try {
  for (let run = 0; run < runs; run++) {
    const page = await browser.newPage('about:blank', { viewport: { width, height } });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE });
    const t0 = Date.now();
    await page.send('Page.navigate', { url: `${server.url}#debug&nolock&training` });
    await page.waitFor(`['ready','error'].includes(document.documentElement.dataset.swBoot)`, { timeout: 120000, interval: 50 });
    const wall = Date.now() - t0;
    if ((await page.evaluate(`document.documentElement.dataset.swBoot`)) !== 'ready') throw new Error(`啟動失敗：${page.errors.join('；')}`);
    await sleep(300);
    const boot = await page.evaluate(`(() => { const p = window.__probe; return { bootReadyMs: p.bootReady && +p.bootReady.toFixed(0), longTasks: p.longTasks.slice(), noLongTask: p.noLongTask ?? null }; })()`);
    const gpu = await page.evaluate(`(() => { const gl = __shardwake.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; })()`);
    const quality0 = await page.evaluate(`__shardwake.settings.get('quality')`);
    const row = {
      run,
      gpu,
      wallMs: wall,
      bootReadyMs: boot.bootReadyMs,
      bootLongTasks: boot.longTasks.length,
      bootLongestTaskMs: Math.max(0, ...boot.longTasks.map((l) => l.ms)),
      bootLongTaskList: boot.longTasks,
      initialQuality: quality0,
      initial: await page.evaluate(STATS),
      qualities: {},
    };
    console.log(`#${run} ${gpu}：載入 ${row.bootReadyMs} ms（牆鐘 ${wall} ms）、長任務 ${row.bootLongTasks} 個、最長 ${row.bootLongestTaskMs} ms；初始（${quality0}）${JSON.stringify(row.initial)}`);
    for (const q of ['low', 'medium', 'high', 'ultra']) {
      const before = await page.evaluate(`window.__probe.longTasks.length`);
      const tq = Date.now();
      await page.evaluate(`__shardwake.settings.set('quality', ${JSON.stringify(q)})`);
      // 新版：等貼圖重新生成與預熱完成；舊版：固定等待。
      const hasReady = await page.evaluate(`typeof __shardwake.library.whenReady === 'function'`);
      if (hasReady) await page.evaluate(`(async () => { await __shardwake.library.whenReady(); await __shardwake.warmup('探針'); return true; })()`);
      else await sleep(1500);
      const switchMs = Date.now() - tq;
      await sleep(300);
      const lt = await page.evaluate(`window.__probe.longTasks.slice(${before})`);
      const s = await page.evaluate(STATS);
      row.qualities[q] = { ...s, switchMs, longTasks: lt.length, longestTaskMs: Math.max(0, ...lt.map((l) => l.ms)) };
      console.log(`  ${q}：${JSON.stringify(row.qualities[q])}`);
    }
    const hasVerify = await page.evaluate(`typeof __shardwake.library.textures.verifyWorker === 'function'`);
    if (hasVerify) {
      row.workerCheck = await page.evaluate(`__shardwake.library.textures.verifyWorker()`);
      console.log(`  Worker 與主執行緒：${JSON.stringify(row.workerCheck)}`);
    }
    row.errors = [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)].filter((t) => !/favicon/.test(t));
    if (row.errors.length) console.log('  主控台錯誤：', row.errors);
    report.runs.push(row);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
if (jsonOut) writeFileSync(resolve(root, jsonOut), JSON.stringify(report, null, 2) + '\n');

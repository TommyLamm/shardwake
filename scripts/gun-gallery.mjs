// 槍模展示截圖（M2-01，npm run gallery）：以本機 Chrome／Edge 的 headless 模式開 dist/ 的 #gallery，
// 依序截下各頁（剪影、原型 × 廠商、廠商、稀有度、斜側近看、開鏡與腰射視角）存到 docs/screenshots/M6-02-*.png（量化成 256 色調色盤 PNG），
// 並檢查「全部頁面建好後換稀有度色、再重建，著色器程式數不增加」。
// 需要先 npm run build。不下載任何瀏覽器；只結束自己啟動的程序。
// 用法：npm run build && npm run gallery -- [--browser chrome|edge] [--out docs/screenshots] [--prefix M6-02] [--pages hero,ads] [--maker cyros]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';
import { quantizePng } from './lib/png.mjs';

// 敵人（M7-14）：npm run gallery -- --enemies […]，見 enemy-gallery.mjs。
if (process.argv.includes('--enemies')) {
  await import('./enemy-gallery.mjs');
  process.exit(process.exitCode ?? 0);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const browserName = opt('--browser', 'chrome');
const outDir = resolve(root, opt('--out', 'docs/screenshots'));
const dist = resolve(root, opt('--dist', 'dist'));
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('找不到 dist/index.html，請先執行 npm run build');
  process.exit(1);
}

const ALL = ['silhouettes', 'matrix', 'manufacturers', 'rarity', 'hero', 'ads', 'hip'];
const prefix = opt('--prefix', 'M6-02');
const wanted = opt('--pages', ALL.join(','))
  .split(',')
  .filter((p) => ALL.includes(p));
// --maker cyros|anvilcore|pulse|scrapworks|umbra：hero／ads／hip 改用該廠商的傳說武器。
const maker = opt('--maker', null);
const PAGES = Object.fromEntries(wanted.map((p) => [p, `${prefix}-${p}${maker && ['hero', 'ads', 'hip'].includes(p) ? `-${maker}` : ''}.png`]));

const server = await serveDir(dist);
const flags = GPU_FLAGS.filter((f) => f !== '--disable-gpu-vsync' && f !== '--disable-frame-rate-limit');
const browser = await launchBrowser({ browser: browserName, width: 1600, height: 1300, flags });
let failed = false;
try {
  const page = await browser.newPage(`${server.url}#gallery`);
  await page.waitFor(`['ready', 'error'].includes(document.documentElement.dataset.swBoot)`, { timeout: 90000 });
  if ((await page.evaluate(`document.documentElement.dataset.swBoot`)) !== 'ready') throw new Error(`展示頁啟動失敗：${page.errors.join('\n')}`);
  await page.waitFor(`document.documentElement.dataset.swGallery === 'ready'`, { timeout: 30000 });
  // 先建一次再等程序貼圖生成完（材質第一次用到時才開始生成）。
  await page.evaluate(`window.__shardwakeGallery.capture(${JSON.stringify(wanted[0])})`);
  await page.evaluate(`window.__shardwakeGallery.whenReady()`);
  mkdirSync(outDir, { recursive: true });
  for (const [name, file] of Object.entries(PAGES)) {
    const url = await page.evaluate(`window.__shardwakeGallery.capture(${JSON.stringify(name)}, ${JSON.stringify(maker)})`);
    const raw = Buffer.from(String(url).split(',')[1], 'base64');
    let png = raw;
    try {
      png = quantizePng(raw, 256);
    } catch (err) {
      console.warn(`量化失敗，改存原始 PNG：${err}`);
    }
    writeFileSync(resolve(outDir, file), png);
    console.log(`${file}：${png.readUInt32BE(16)} × ${png.readUInt32BE(20)}，${(png.length / 1024).toFixed(1)} KiB`);
  }
  const check = await page.evaluate(`JSON.stringify(window.__shardwakeGallery.programCheck())`);
  const r = JSON.parse(String(check));
  console.log(`著色器程式數：各頁 ${JSON.stringify(r.pages)}；全部建好 ${r.before}、換稀有度色後 ${r.afterRecolor}、重建全部頁面後 ${r.afterRebuild}`);
  if (r.afterRecolor > r.before || r.afterRebuild > r.before) {
    console.error('失敗：換色或重建後著色器程式數增加');
    failed = true;
  }
  const errors = [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)];
  if (errors.length) {
    console.error('主控台錯誤：', errors);
    failed = true;
  }
  await page.close();
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);

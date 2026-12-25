// 敵人展示截圖（M7-14，npm run gallery -- --enemies）：以本機 Chrome／Edge 的 headless 模式開 dist/ 的 #gallery&enemies。
// 需要先 npm run build。不下載任何瀏覽器；只結束自己啟動的程序。
// 用法：npm run gallery -- --enemies [--only sentinel,hound] [--pages sheet,roster,silhouettes] [--out docs/screenshots] [--prefix M7-14] [--browser edge]
//   sheet        每種一張：正、側、背、前 45 度、後 45 度；三級細節（近、中、遠，加極致）；灰階；純黑剪影；受擊範圍線框疊圖
//   roster       全部種類並排（前 35 度）
//   silhouettes  七種與砲台 × 四個方向的純黑剪影，上面大圖、右下角是 40 m 外的實際大小
// 剪影測驗：--quiz <題目目錄> --answers <答案目錄> [--seed 14]：八種 × 四個方向，40 m 外的大小、隨機順序；檔名只有題號。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';
import { quantizePng } from './lib/png.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const outDir = resolve(root, opt('--out', 'docs/screenshots'));
const dist = resolve(root, opt('--dist', 'dist'));
const prefix = opt('--prefix', 'M7-14');
const quizDir = opt('--quiz', null);
const only = opt('--only', null)?.split(',');
const pages = opt('--pages', quizDir ? '' : only ? 'sheet' : 'sheet,roster,silhouettes').split(',').filter(Boolean);
/** 七種基本敵人與織網者的砲台。變體和本體同一個輪廓家族，不列入測驗。 */
const KINDS = ['stinger', 'sentinel', 'hound', 'bulwark', 'longsight', 'weaver', 'mite', 'weaver-turret'];
/** 測驗的四個方向（正、前斜、側、背）與圖鑑的角度（刻意不同）。 */
const VIEWS = [0, 45, 90, 180];
const GUIDE = [25, 115, 205];

if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('找不到 dist/index.html，請先執行 npm run build');
  process.exit(1);
}

const bytes = (url) => Buffer.from(String(url).split(',')[1], 'base64');
function save(file, url, colors = 256) {
  let png = bytes(url);
  try {
    if (colors) png = quantizePng(png, colors);
  } catch (err) {
    console.warn(`量化失敗，改存原始 PNG：${err}`);
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, png);
  console.log(`${file}：${png.readUInt32BE(16)} × ${png.readUInt32BE(20)}，${(png.length / 1024).toFixed(1)} KiB`);
}

/** 固定種子的亂數（mulberry32）。 */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const server = await serveDir(dist);
const flags = GPU_FLAGS.filter((f) => f !== '--disable-gpu-vsync' && f !== '--disable-frame-rate-limit');
const browser = await launchBrowser({ browser: opt('--browser', 'chrome'), width: 1600, height: 1300, flags });
try {
  const page = await browser.newPage(`${server.url}#gallery&enemies`);
  await page.waitFor(`document.documentElement.dataset.swGallery === 'ready' || document.documentElement.dataset.swBoot === 'error'`, { timeout: 90000 });
  await page.evaluate(`window.__shardwakeEnemies.whenReady()`);
  const info = JSON.parse(await page.evaluate(`JSON.stringify({ ids: __shardwakeEnemies.ids, names: __shardwakeEnemies.names, numbers: __shardwakeEnemies.numbers() })`));
  const sheet = (cells, spec) => page.evaluate(`window.__shardwakeEnemies.sheet(${JSON.stringify(cells)}, ${JSON.stringify(spec)})`);
  const ids = only ?? info.ids;
  for (const id of ids) if (!info.ids.includes(id)) throw new Error(`沒有這種敵人：${id}（${info.ids.join('、')}）`);

  if (pages.includes('sheet')) for (const id of ids) {
    const n = info.numbers[id];
    const metres = Math.max(n.size[1] * 1.15, Math.hypot(n.size[0], n.size[2]) * 1.2, 1);
    const v = (label, yaw, o = {}) => ({ id, yaw, label, ...o });
    const cells = [
      ...[v('正', 0), v('前 45 度', 45), v('側', 90), v('後 45 度', 135), v('背', 180)],
      ...[v(`極致 ${n.triangles[0]}`, 35, { level: 0 }), v(`近 ${n.triangles[1]}`, 35, { level: 1 }), v(`中 ${n.triangles[2]}`, 35, { level: 2 }), v(`遠 ${n.triangles[3]}`, 35, { level: 3 }), v('沒有布（低、中畫質）', 35, { bare: true })],
      ...[v('灰階', 0, { mode: 'grey' }), v('灰階', 90, { mode: 'grey' }), v('剪影・正', 0, { mode: 'shape' }), v('剪影・側', 90, { mode: 'shape' }), v('剪影・45 度', 45, { mode: 'shape' })],
      ...[v('受擊範圍・正', 0, { mode: 'hit' }), v('受擊範圍・側', 90, { mode: 'hit' }), v('受擊範圍・背', 180, { mode: 'hit' }), v('蓄力 60%', 35, { windup: 0.6 }), v('精英（三個詞綴）', 35, { tier: 3 })],
    ];
    save(resolve(outDir, `${prefix}-enemy-${id}.png`), await sheet(cells, { cols: 5, cellW: 380, cellH: 400, metres, title: `${info.names[id]}（${id}）部件 ${n.parts}` }));
  }
  if (pages.includes('roster')) {
    const order = [...KINDS, ...info.ids.filter((id) => !KINDS.includes(id))];
    save(resolve(outDir, `${prefix}-roster.png`), await sheet(order.map((id) => ({ id, yaw: 35, label: info.names[id] })), { cols: 7, cellW: 270, cellH: 330, metres: 3.3 }));
  }
  const QUIZ = { size: 72, zoom: 4 };
  if (pages.includes('silhouettes')) {
    save(resolve(outDir, `${prefix}-silhouettes.png`), await sheet(VIEWS.flatMap((yaw) => KINDS.map((id) => ({ id, yaw, mode: 'shape', label: yaw === 0 ? info.names[id] : undefined }))), { cols: 8, cellW: 230, cellH: 240, metres: 3.1 }), 16);
  }
  if (quizDir) {
    const dir = resolve(root, quizDir);
    const answersDir = resolve(root, opt('--answers', `${quizDir}-answers`));
    const seed = Number(opt('--seed', '14'));
    const rnd = random(seed);
    const list = KINDS.flatMap((id) => VIEWS.map((yaw) => ({ id, yaw })));
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    const answers = {};
    for (const [i, q] of list.entries()) {
      const name = `q${String(i + 1).padStart(2, '0')}`;
      const jitter = Math.round((rnd() - 0.5) * 16);
      const flip = rnd() < 0.5;
      save(resolve(dir, `${name}.png`), await page.evaluate(`window.__shardwakeEnemies.quiz(${JSON.stringify(q.id)}, ${q.yaw + jitter}, ${JSON.stringify({ ...QUIZ, flip })})`), 0);
      answers[name] = { id: q.id, name: info.names[q.id], view: q.yaw, jitter, flip };
    }
    save(resolve(dir, 'guide.png'), await sheet(KINDS.flatMap((id) => GUIDE.map((yaw) => ({ id, yaw, label: `${info.names[id]}（${yaw} 度）` }))), { cols: 6, cellW: 300, cellH: 320, metres: 3.1 }));
    save(resolve(dir, 'guide-shapes.png'), await sheet(KINDS.flatMap((id) => GUIDE.map((yaw) => ({ id, yaw, mode: 'shape', label: `${info.names[id]}（${yaw} 度）` }))), { cols: 6, cellW: 300, cellH: 320, metres: 3.1 }), 16);
    mkdirSync(answersDir, { recursive: true });
    writeFileSync(resolve(answersDir, 'answers.json'), JSON.stringify({ seed, distance: 40, fov: 70.5, screenHeight: 1080, answers }, null, 2));
    console.log(`剪影測驗：${list.length} 題 → ${dir}；答案 → ${answersDir}`);
  }
  for (const id of ids) console.log(`${id.padEnd(14)} 三角形（極致／近／中／遠，含冠冕）${info.numbers[id].triangles.join('／')}，大小 ${info.numbers[id].size.join(' × ')} m`);
  const errors = [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)];
  if (errors.length) {
    console.error('主控台錯誤：', errors);
    process.exitCode = 1;
  }
  await page.close();
} finally {
  await browser.close();
  await server.close();
}

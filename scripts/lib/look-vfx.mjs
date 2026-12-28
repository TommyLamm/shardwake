// 特效展示台的對照表（M7-01，npm run look -- --vfx）：開 dist/#vfx，同一個分頁逐一播放每個特效並拼成對照表。
// 每個特效三個檔案：<id>.jpg（欄 = 四個時間點、列 = 白石牆／暗鋼牆／天空）、<id>.gray.jpg（灰階）、<id>.cvd.jpg（白石牆背景的三種色盲模擬）。
// 另外寫 index.json；全部拍完時檢查：每個特效都等得到開始條件與關鍵時刻、沒有主控台錯誤、存檔沒有任何變更（localStorage 前後相同）。
// --layers（M7-06）：只拍圖層總覽（每種圖層的每種樣式各一格）→ layers.jpg。
// --clear（M7-07；M7-17 加入八種擊殺後 0.35 s）：遮擋量。八個技能爆發（或啟動）後 0.5 s，從 5、8、12 m 看爆炸中心，準星 6° 內特效的平均不透明度；超過 35% 時結束碼 1。
// 用 --look 換色調檔時，檔名加上 .<色調檔>。畫面與拼圖都在頁面內完成（src/tools/vfxStage.ts 的 capture）。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GPU_FLAGS, launchBrowser, serveDir } from './browser.mjs';

/** 遊戲畫面的大小（拼圖時縮成一半）。 */
const VIEW = { width: 800, height: 450 };
/** 遮擋量（--clear）：量哪些特效、哪個時間點、多遠。奇點與軌道打擊另外量持續期間。 */
const CLEAR_LIMIT = 0.35;
const CLEAR_DISTANCES = [5, 8, 12];
const CLEAR_SHOTS = [
  ['grenade.frag', '碎裂', { t: 0.5 }],
  ['grenade.arc', '電弧', { t: 0.5 }],
  ['grenade.cryo', '冷凍', { t: 0.5 }],
  ['grenade.sticky', '黏性', { t: 0.5 }],
  ['grenade.singularity', '奇點・拉扯中', { t: 0.5 }],
  ['grenade.singularity', '奇點・塌縮後', { t: 2.4 + 0.5 }],
  ['overdrive.timeslow', '時間緩流', { from: 'start', t: 0.5 }],
  ['overdrive.overclock', '武器超頻', { from: 'start', t: 0.5 }],
  ['overdrive.orbital', '軌道・倒數', { from: 'start', t: 0.5 }],
  ['overdrive.orbital', '軌道・落完後', { from: 'start', t: 1.4 + 7 * 0.22 + 0.5 }],
  // 八種擊殺後 0.35 s（M7-17）：看得到下一個敵人。
  ...[['plain', '一般'], ['weak', '弱點'], ['thermal', '熱能'], ['arc', '電弧'], ['corrosive', '腐蝕'], ['cryo', '冷凍'], ['melee', '近戰'], ['over', '過度傷害']].map(([id, name]) => [`kill.${id}`, `擊殺・${name}`, { from: 'start', t: 0.35 }]),
];
const STORAGE = `JSON.stringify(Object.entries(localStorage).sort())`;

export async function shootVfx({ dist, browserName, only, look, outDir, list = false, layers = false, clear = false, log = console.log }) {
  const t0 = Date.now();
  const server = await serveDir(dist);
  const browser = await launchBrowser({ browser: browserName, ...VIEW, flags: GPU_FLAGS });
  try {
    // 先放一筆假的玩家資料，結束時確認原封不動。
    const seed = await browser.newPage(`${server.url}game.json`, { viewport: VIEW });
    await seed.evaluate(`(localStorage.setItem('shardwake:vfx-probe', '1'), true)`);
    const before = await seed.evaluate(STORAGE);
    const page = await browser.newPage(`${server.url}#debug&vfx`, { viewport: VIEW });
    await page.waitFor(`['ready','error'].includes(document.documentElement.dataset.swBoot) && (document.documentElement.dataset.swBoot === 'error' || !!window.__shardwakeVfx)`, { timeout: 90000 });
    if ((await page.evaluate(`document.documentElement.dataset.swBoot`)) !== 'ready') throw new Error(`啟動失敗：${page.errors.join('；')}`);
    const ids = await page.evaluate(`__shardwakeVfx.beginCapture()`);
    if (layers) {
      mkdirSync(outDir, { recursive: true });
      const url = await page.evaluate(`__shardwakeVfx.captureLayers()`);
      writeFileSync(resolve(outDir, 'layers.jpg'), Buffer.from(url.split(',')[1], 'base64'));
      const bad = page.console.filter((c) => c.type === 'error').map((c) => c.text);
      if (bad.length > 0) process.exitCode = 1;
      return void log(`圖層總覽 → ${resolve(outDir, 'layers.jpg')}；主控台錯誤 ${bad.length}${bad.length ? `：${bad[0]}` : ''}`);
    }
    if (clear) {
      let worst = 0;
      for (const [id, name, o] of CLEAR_SHOTS) {
        const values = [];
        for (const distance of CLEAR_DISTANCES) values.push(await page.evaluate(`__shardwakeVfx.clarity(${JSON.stringify(id)}, ${JSON.stringify({ ...o, distance })})`));
        worst = Math.max(worst, ...values);
        log(`${name.padEnd(8, '　')} ${values.map((v, i) => `${CLEAR_DISTANCES[i]} m ${(v * 100).toFixed(1)}%`).join('　')}`);
      }
      const bad = [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)];
      log(`最差 ${(worst * 100).toFixed(1)}%（上限 ${CLEAR_LIMIT * 100}%）；主控台錯誤 ${bad.length}`);
      if (worst > CLEAR_LIMIT || bad.length > 0) process.exitCode = 1;
      return;
    }
    const wanted = only.split(',').filter(Boolean);
    const run = wanted.length > 0 ? ids.filter((id) => wanted.some((w) => id.includes(w))) : ids;
    if (list) return void log(ids.join('\n'));
    if (run.length === 0) throw new Error(`沒有符合「${only}」的特效（--list 列出全部）`);
    mkdirSync(outDir, { recursive: true });
    const suffix = look ? `.${look}` : '';
    const rows = {};
    for (const id of run) {
      const t = Date.now();
      const r = await page.evaluate(`__shardwakeVfx.capture(${JSON.stringify(id)}, ${JSON.stringify(look ? { look } : {})})`);
      for (const k of ['normal', 'gray', 'cvd']) writeFileSync(resolve(outDir, `${id}${suffix}${k === 'normal' ? '' : `.${k}`}.jpg`), Buffer.from(r[k].split(',')[1], 'base64'));
      rows[`${id}${suffix}`] = { name: r.name, group: r.group, missed: r.missed, programs: r.programs };
      log(`${id}（${r.name}）：${Date.now() - t} ms、${r.programs} 程式${r.missed ? '　⚠ 沒有等到開始或關鍵時刻' : ''}`);
    }
    const file = resolve(outDir, 'index.json');
    writeFileSync(file, JSON.stringify({ ...(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}), ...rows }, null, 2));
    const missed = Object.values(rows).filter((r) => r.missed).length;
    const errors = [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)].filter((x) => !/favicon/.test(x));
    // 離開（清掉網址、重新載入）後照常開機，儲存內容不變。
    const same = (await page.evaluate(STORAGE)) === before;
    log(`${run.length} 個特效 → ${outDir}；${((Date.now() - t0) / 1000).toFixed(0)} 秒；沒等到 ${missed}；主控台錯誤 ${errors.length}；儲存${same ? '沒有變更' : '被改動了'}`);
    for (const e of errors.slice(0, 10)) log(`  ${e}`);
    if (missed > 0 || errors.length > 0 || !same) process.exitCode = 1;
  } finally {
    await browser.close();
    await server.close?.();
  }
}

// M5-05 的瀏覽器情境「platform」（由 browser-check.mjs 呼叫）：平台模擬頁的跨來源 iframe 內，真正的 SDK 走完整的 postMessage 協定。
// 已登入（全新 → 上傳）→ 除錯頁的深潛成績不列入排行榜 → 其他裝置保存造成衝突 → 選擇畫面（滑鼠）→ 使用雲端、本機有備份
// → 重新載入後已同步 → 訪客、請求失敗、平台不回應時都能開始遊玩。有 --shots 時存下 M5-05-*.png。
import { spawn } from 'node:child_process';

const PORTS = { SIM_PLATFORM_PORT: '4183', SIM_GAME_PORT: '4184' };
const HASH = '#debug&nolock';

/** ctx: { simPath, withBrowser(fn), ignored: RegExp[], sleep, shot(name, page) } */
export async function platformScenario({ simPath, withBrowser, ignored, sleep, shot }) {
  const sim = spawn(process.execPath, [simPath], { env: { ...process.env, ...PORTS }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('平台模擬頁沒有啟動')), 10000);
      sim.stdout.on('data', (d) => String(d).includes('平台模擬頁') && (clearTimeout(t), res()));
      sim.on('exit', (code) => rej(new Error(`平台模擬頁結束（${code}）`)));
    });
    return await withBrowser((browser) => run(browser, { ignored, sleep, shot }));
  } finally {
    sim.kill();
  }
}

async function run(browser, { ignored, sleep, shot }) {
  const need = (ok, what, detail) => {
    if (!ok) throw new Error(`${what} ${JSON.stringify(detail)}`);
  };
  const page = await browser.newPage(`http://localhost:${PORTS.SIM_PLATFORM_PORT}/?sdk=account`);
  let session = null;
  const errors = [];
  page.on((msg) => {
    if (msg.method === 'Target.attachedToTarget' && msg.params.targetInfo.type === 'iframe') session = msg.params.sessionId;
  });
  browser.onEvent((msg) => {
    if (!msg.sessionId || msg.sessionId !== session) return;
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? 'exception');
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  await page.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });

  const fe = async (body) => {
    const expression = `(async () => {
      const sw = window.__shardwake;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const until = async (fn, ms, what) => { const end = performance.now() + ms; while (!fn()) { if (performance.now() > end) throw new Error('逾時：' + what + '（' + sw.platform.cloud.state + '）'); await wait(50); } };
      const start = async () => { sw.panel.close(); sw.menuActions.start(); await until(() => sw.game.mode === 'playing', 5000, '開始遊玩'); };
      ${body}
    })()`;
    const r = await browser.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const host = (expr) => page.evaluate(`(() => { const host = window.__simPlatform.host; return ${expr}; })()`);
  /** 以指定情境重新載入 iframe，等遊戲啟動完成。 */
  const reload = async (scenario) => {
    await host(`(host.scenario = ${JSON.stringify(scenario)}, host.requests.length = 0, null)`);
    const mark = `m${Date.now()}`;
    await page.evaluate(`(() => { const f = document.getElementById('game'); const u = new URL(f.src); u.search = '?${mark}'; u.hash = ${JSON.stringify(HASH)}; f.src = u.href; })()`);
    const end = Date.now() + 120000;
    for (;;) {
      await sleep(500);
      try {
        await browser.send('Runtime.enable', {}, session);
        const r = await browser.send('Runtime.evaluate', { expression: `location.search.includes('${mark}') && document.documentElement.dataset.swBoot === 'ready' && !!window.__shardwake`, returnByValue: true }, session);
        if (r.result.value) return;
      } catch {
        /* iframe 載入中 */
      }
      if (Date.now() > end) throw new Error(`iframe 內的遊戲沒有載入（${scenario}）`);
    }
  };

  // 1. 已登入、兩邊都沒有進度：有進度後自動上傳；除錯頁的成績不列入排行榜。
  await reload('account');
  await fe(`sw.save.deleteSave();`);
  await reload('account');
  const up = await fe(`
    await until(() => sw.platform.cloud.state === 'synced', 20000, '第一次讀取');
    await start();
    sw.loot.backpack.addCredits(500);
    sw.save.save('mission');
    await until(() => sw.platform.cloud.uploadBytes > 0 && sw.platform.cloud.state === 'synced', 40000, '上傳');
    return { credits: sw.loot.backpack.credits, blocked: sw.platform.guard.reason, note: sw.platform.rankNote.textContent, bytes: sw.platform.cloud.uploadBytes };
  `);
  const cloud1 = await host(`({ revision: host.save?.revision, format: host.save?.formatVersion, runs: host.runs.size })`);
  need(cloud1.revision === 1 && cloud1.format === 1 && cloud1.runs === 0 && up.blocked && up.note.includes('不列入'), '上傳或排行榜防護異常', { up, cloud1 });

  // 2. 其他裝置保存了不同的進度：衝突 → 暫停時打開選擇畫面 → 使用雲端。
  const json = await fe(`return sw.save.snapshotJson();`);
  const other = JSON.parse(json);
  other.currencies.credits = 98765;
  await host(`(host.saveElsewhere(${JSON.stringify(other)}, 1), null)`);
  const choice = await fe(`
    sw.loot.backpack.addCredits(1);
    sw.save.save('mission');
    await until(() => sw.platform.cloud.state === 'choose', 40000, '衝突');
    sw.game.pause();
    await until(() => sw.menu.current === 'cloud', 3000, '選擇畫面');
    await wait(300);
    const el = document.querySelector('.sw-cloud-screen');
    const r = el.getBoundingClientRect();
    return { rows: el.querySelectorAll('.sw-cloud-row').length, text: el.textContent, fit: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 };
  `);
  need(choice.rows === 6 && choice.fit && ['等級', '遊玩時間', '深潛最深', '存檔時間'].every((w) => choice.text.includes(w)), '選擇畫面異常', choice);
  await shot('M5-05-choice.png', page);
  const loaded = await fe(`
    document.querySelector('.sw-cloud-keep-cloud').click();
    await until(() => sw.platform.cloud.state === 'synced', 5000, '套用雲端');
    return { credits: sw.loot.backpack.credits, saved: JSON.parse(localStorage.getItem('shardwake:save:v1')).currencies.credits, backup: sw.platform.cloud.latestBackup()?.backup.source, menu: sw.menu.current };
  `);
  need(loaded.credits === 98765 && loaded.saved === 98765 && loaded.backup === 'local' && loaded.menu !== 'cloud', '使用雲端進度異常', loaded);

  // 3. 重新載入：同一份進度，直接已同步。
  await reload('account');
  const again = await fe(`
    await until(() => sw.platform.cloud.state === 'synced', 20000, '重新載入後同步');
    return { credits: sw.loot.backpack.credits, choice: sw.platform.cloud.choice };
  `);
  need(again.credits === 98765 && again.choice === null, '重新載入後異常', again);

  // 4. 訪客、請求失敗、平台不回應：都能開始遊玩，本機照常存檔。
  const states = {};
  for (const [scenario, want] of [['guest', 'guest'], ['fail', 'failed'], ['off', 'unavailable']]) {
    await reload(scenario);
    const r = await fe(`
      await start();
      sw.loot.backpack.addCredits(1);
      sw.save.save('mission');
      await until(() => sw.platform.cloud.state === '${want}', 20000, '${want}');
      return { mode: sw.game.mode, save: sw.save.status.kind, credits: JSON.parse(localStorage.getItem('shardwake:save:v1')).currencies.credits, errorScreen: !document.querySelector('.sw-error')?.hidden };
    `);
    need(r.mode === 'playing' && r.save === 'ok' && r.credits > 98765 && !r.errorScreen, `${scenario} 情境無法正常遊玩`, r);
    states[scenario] = want;
  }
  await fe(`sw.save.deleteSave();`);
  await page.close();
  const bad = errors.filter((t) => !ignored.some((re) => re.test(t)));
  if (bad.length) throw new Error(`iframe 主控台錯誤：${bad.join('；')}`);
  return `已登入上傳 ${up.bytes} 位元組、衝突後使用雲端並保留備份、重新載入已同步；除錯成績不列入；${Object.entries(states).map(([k, v]) => `${k} → ${v}`).join('、')} 都能遊玩`;
}

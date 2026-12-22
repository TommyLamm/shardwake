// M5-05 的瀏覽器情境「platform」（由 browser-check.mjs 呼叫）：平台模擬頁的跨來源 iframe 內，真正的 SDK 走完整的 postMessage 協定。
// 已登入（全新 → 上傳）→ 除錯頁的深潛成績不列入排行榜 → 其他裝置保存造成衝突 → 任務中不得套用 → 設定頁開啟選擇畫面 → 使用雲端、本機有備份、各系統更新 → 還原與換回（只用手把，字體 130%、色盲模式）
// → 重新載入後已同步 → 訪客、請求失敗、平台不回應時都能開始遊玩。有 --shots 時存下 M5-05-*.png。
import { spawn } from 'node:child_process';
import { INSTALL_PAD, PAD_HELP } from './pad-help.mjs';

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

  const fe = async (body, head = 'const sw = window.__shardwake;') => {
    const expression = `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const until = async (fn, ms, what) => { const end = performance.now() + ms; while (!fn()) { if (performance.now() > end) throw new Error('逾時：' + what + '（' + window.__shardwake.platform.cloud.state + '）'); await wait(50); } };
      ${head}
      const start = async () => { sw.panel.close(); sw.menuActions.start(); await until(() => sw.game.mode === 'playing', 5000, '開始遊玩'); };
      ${body}
    })()`;
    const r = await browser.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  /** 只用（假的）手把操作的步驟。 */
  const pad = (body) => fe(body, PAD_HELP);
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

  await page.waitFor('!!window.__simPlatform?.host', { timeout: 15000 });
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

  // 2. 其他裝置保存了不同的進度：衝突 → 任務中選雲端會被擋下 → 回錨點站從設定頁選擇 → 使用雲端。
  const json = await fe(`return sw.save.snapshotJson();`);
  const other = JSON.parse(json);
  other.currencies.credits = 98765;
  other.endgame = { ...other.endgame, unlocked: 5, delve: { ...other.endgame.delve, deepest: 7, deepestTier: 2 } };
  other.missions = { completed: 9, failed: 0, abandoned: 0, xp: 0, credits: 0, bestTime: 300, seed: 7, seedState: 7, selection: { biome: 'domeGarden', difficulty: 2, objective: 'boss', modifiers: [] }, last: null };
  other.progression = { ...other.progression, level: 12, xp: 0, missionXp: 0, skills: {} };
  await host(`(host.saveElsewhere(${JSON.stringify(other)}, 1), null)`);
  await browser.send('Runtime.evaluate', { expression: INSTALL_PAD }, session);
  const inMission = await pad(`
    sw.settings.update({ fontScale: 1.3, colorBlindMode: 'deutan' });
    sw.health.config.invulnerable = true;
    sw.loot.backpack.addCredits(1);
    sw.save.save('mission');
    await until(() => sw.platform.cloud.state === 'choose', 40000, '衝突');
    sw.missionFlow.depart(0x0464_0685, { biome: 'skyCity', difficulty: 0, objective: 'boss', modifiers: [] });
    await until(() => !sw.hub.flow.busy && sw.missions.current() && sw.missionFlow.flow.state === 'active', 60000, '進入任務');
    if (sw.game.mode !== 'playing') sw.game.resume();
    await wait(300);
    const before = sw.loot.backpack.credits;
    await press(9);
    await until(() => sw.menu.current === 'cloud', 3000, '任務中的選擇畫面');
    await goTo('.sw-cloud-keep-cloud');
    await press(0);
    await wait(200);
    const out = { menu: sw.menu.current, error: document.querySelector('.sw-cloud-error').textContent, same: sw.loot.backpack.credits === before, state: sw.platform.cloud.state };
    await press(1);
    await until(() => sw.menu.current !== 'cloud', 3000, '返回');
    out.after = sw.platform.cloud.state;
    sw.missionFlow.toHub();
    await until(() => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station', 60000, '回到錨點站');
    if (sw.game.mode !== 'playing') sw.game.resume();
    await wait(300);
    return out;
  `);
  need(inMission.menu === 'cloud' && inMission.error.includes('任務') && inMission.same && inMission.state === 'choose' && inMission.after === 'deferred', '任務中套用雲端異常', inMission);
  const choice = await pad(`
    await press(9);
    await until(() => menu() === 'pause', 3000, '暫停選單');
    [...screen().querySelectorAll('button')].find((b) => b.getClientRects().length && b.textContent.includes('設定')).dataset.test = 'settings';
    await goTo('[data-test="settings"]');
    await press(0);
    await until(() => menu() === 'settings', 3000, '設定');
    for (let i = 0; i < 9 && !screen().querySelector('.sw-cloud')?.getClientRects().length; i++) await press(5);
    await goTo('.sw-cloud-choose');
    await press(0);
    await until(() => sw.menu.current === 'cloud', 3000, '選擇畫面');
    await wait(300);
    const el = document.querySelector('.sw-cloud-screen');
    const r = el.getBoundingClientRect();
    const cut = [...el.querySelectorAll('button, .sw-cloud-row span, .sw-cloud-body')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent);
    return { rows: el.querySelectorAll('.sw-cloud-row').length, text: el.textContent, cut, fit: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 };
  `);
  need(choice.rows === 6 && choice.fit && !choice.cut.length && ['等級', '遊玩時間', '深潛最深', '存檔時間'].every((w) => choice.text.includes(w)), '選擇畫面異常', choice);
  await shot('M5-05-choice.png', page);
  const loaded = await pad(`
    await goTo('.sw-cloud-keep-cloud');
    await press(0);
    await until(() => sw.platform.cloud.state === 'synced', 5000, '套用雲端');
    return { credits: sw.loot.backpack.credits, saved: JSON.parse(localStorage.getItem('shardwake:save:v1')).currencies.credits, backup: sw.platform.cloud.latestBackup()?.backup.source, menu: sw.menu.current,
      deepest: sw.endgame.progress.deepest, unlocked: sw.endgame.progress.unlocked, delveOpen: sw.endgame.delveOpen(), level: sw.progression.progression.level, biome: sw.missionFlow.progress.selection.biome, cap: sw.workshop.cap(), cvd: document.documentElement.dataset.swCvd, font: sw.settings.get('fontScale') };
  `);
  need(loaded.credits === 98765 && loaded.saved === 98765 && loaded.backup === 'local' && loaded.menu !== 'cloud', '使用雲端進度異常', loaded);
  need(loaded.deepest === 7 && loaded.unlocked === 5 && loaded.delveOpen && loaded.level === 12 && loaded.biome === 'domeGarden' && loaded.cvd === 'deutan' && loaded.font === 1.3, '載入雲端後有系統沒有更新', loaded);
  // 設定頁：狀態文字；只用手把還原備份（按兩次），再換回來。
  await sleep(500);
  await shot('M5-05-settings.png', page);
  const restored = await pad(`
    const swap = async () => {
      await until(() => ['synced', 'pending'].includes(sw.platform.cloud.state), 20000, '同步結束');
      await goTo('.sw-cloud-restore');
      await press(0);
      const armed = document.querySelector('.sw-cloud-restore').textContent;
      await press(0);
      await wait(100);
      return { armed, credits: sw.loot.backpack.credits, deepest: sw.endgame.progress.deepest };
    };
    const first = await swap(), second = await swap();
    await press(1);
    await until(() => menu() === 'pause', 3000, '回到暫停選單');
    await press(1);
    await until(() => sw.game.mode === 'playing', 3000, '繼續遊玩');
    // 任務終端：讀到新的生態區選擇，深潛已開放，看得到排行榜說明。
    sw.hub.openScreen('terminal');
    await until(() => menu() === 'terminal', 3000, '任務終端');
    await wait(200);
    await goTo('.sw-term-delve');
    const note = document.querySelector('.sw-rank-note'), r = note.getBoundingClientRect();
    const terminal = { note: note.textContent, visible: r.width > 0 && r.bottom <= innerHeight && r.top >= 0, garden: screen().textContent.includes('穹頂花園') };
    await press(1);
    return { first, second, terminal };
  `);
  need(restored.first.armed.includes('再按一次') && restored.first.credits !== 98765 && restored.first.deepest === 0 && restored.second.credits === 98765 && restored.second.deepest === 7, '手把還原備份異常', restored);
  need(restored.terminal.note.includes('不列入') && restored.terminal.visible && restored.terminal.garden, '任務終端的排行榜說明異常', restored.terminal);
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

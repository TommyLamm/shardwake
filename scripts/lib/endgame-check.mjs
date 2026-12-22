// M5-03 的瀏覽器情境「endgame」（由 browser-check.mjs 呼叫）：
// 新存檔只有難度 1 → 完成任務解鎖難度 2 → 深潛兩層後撤離（獎金池只發放一次）→ 工坊三種操作（真的滑鼠點擊、兩段確認、裝備中的武器彈匣不補滿）
// → 小視窗版面 → 重新整理後全部保留。有 --shots 時存下 M5-03-*.png。
/** 頁面端的共用函式（upgrade 情境與 scripts/soak.mjs 也使用）。 */
export const WAIT = `const sw = window.__shardwake;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms, what) => { const end = performance.now() + ms; while (!fn()) { if (performance.now() > end) throw new Error('逾時：' + what); await wait(50); } };
  const menu = () => document.documentElement.dataset.swMenu;
  const arrived = () => !sw.hub.flow.busy && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing';
  const home = () => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.game.mode === 'playing';
  // 完成目前的任務（除錯捷徑：主要目標 → 走進競技場 → 擊毀守門者 → 撤離點）直到結算畫面。
  const finish = async () => {
    const f = sw.missionFlow.flow, run = f.run;
    if (!run.gateOpen) sw.missionFlow.debugCompletePrimary();
    await until(() => run.gateOpen, 5000, '閘門打開');
    const g = run.plan.arena.geometry, cp = run.plan.arena.checkpoint;
    sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, 0, 0);
    await wait(300);
    sw.player.teleport({ x: cp.pos[0] + (g.center[0] - cp.pos[0]) * 0.35, y: g.floorY + 0.1, z: cp.pos[2] + (g.center[1] - cp.pos[2]) * 0.35 }, 0, 0);
    await until(() => run.bossActive && sw.boss.system.active, 10000, 'Boss 甦醒');
    await until(() => sw.boss.system.boss.state === 'fight', 15000, 'Boss 開場結束');
    const bossHull = sw.boss.system.boss.maxHull ?? null;
    sw.boss.killBoss();
    await until(() => f.state === 'extract', 15000, '撤離階段');
    const e = run.plan.extract;
    sw.player.teleport({ x: e[0], y: e[1] + 0.1, z: e[2] }, 0, 0);
    await until(() => sw.game.pauseReason === 'debrief' && menu() === 'debrief', 12000, '結算畫面');
    await wait(300);
    return bossHull;
  };`;

/** ctx: { page, bootState, realErrors, sleep, shot(name) } */
export async function endgameScenario({ page, bootState, realErrors, sleep, shot }) {
  const boot = async () => {
    await page.waitFor(`!window.__swMark && ['ready','error'].includes(${bootState})`, { timeout: 90000 });
    if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
  };
  const size = (width, height) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const run = (body) => page.evaluate(`(async () => { ${WAIT} ${body} })()`);
  const need = (ok, what, detail) => {
    if (!ok) throw new Error(`${what} ${JSON.stringify(detail)}`);
  };
  /** 真的滑鼠點擊（先捲到可見，檢查沒有被遮住）。 */
  const click = async (sel) => {
    const p = await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return { ok: false, missing: true }; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; const hit = document.elementFromPoint(x, y); return { x, y, ok: !el.disabled && !!hit && !!hit.closest(${JSON.stringify(sel)}) }; })()`);
    if (!p.ok) throw new Error(`${sel} 點不到 ${JSON.stringify(p)}`);
    const mouse = (type, extra) => page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1, ...extra });
    await mouse('mousePressed', { buttons: 1 });
    await mouse('mouseReleased', {});
    await sleep(250);
  };
  /** 畫面內沒有元素超出視窗、按鈕沒有互相重疊。 */
  const layout = (root) =>
    page.evaluate(`(() => {
      const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const root = [...document.querySelectorAll(${JSON.stringify(root)})].find(vis);
      if (!root) return { missing: true, all: [...document.querySelectorAll('.sw-panel')].map((e) => e.className + ':' + Math.round(e.getBoundingClientRect().width)), menu: document.documentElement.dataset.swMenu };
      const r = root.getBoundingClientRect();
      const out = r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
      const wide = [root, ...root.querySelectorAll('*')].filter((e) => vis(e) && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === 'visible' && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline').map((e) => e.className).slice(0, 5);
      const b = [...root.querySelectorAll('button')].filter(vis).map((e) => [e, e.getBoundingClientRect()]);
      const hit = [];
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
        const [p, q] = [b[i][1], b[j][1]];
        if (b[i][0].parentElement === b[j][0].parentElement && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) hit.push(b[i][0].textContent + '|' + b[j][0].textContent);
      }
      return { out, wide, hit };
    })()`);
  const okLayout = async (root, what) => {
    const l = await layout(root);
    need(!l.missing && !l.out && l.hit.length === 0 && l.wide.length === 0, `${what} 版面超出或重疊`, l);
  };

  await size(1280, 720);
  await boot();
  // 1. 新存檔：只有難度 1；完成後解鎖難度 2。
  const first = await run(`
    sw.save.deleteSave();
    sw.panel.close();
    sw.menuActions.start();
    await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
    sw.health.config.invulnerable = true;
    sw.ai.AI_CONFIG.lootDrops = false;
    sw.hub.openScreen('terminal');
    await until(() => menu() === 'terminal', 3000, '任務終端');
    await wait(200);
    const chips = [...document.querySelectorAll('.sw-term-chip[data-difficulty]')];
    return { n: chips.length, open: chips.filter((c) => !c.disabled).length, delve: document.querySelector('.sw-term-delve').disabled, weekly: document.querySelector('.sw-term-weekly').disabled };
  `);
  need(first.n === 10 && first.open === 1 && first.delve && first.weekly, '新存檔的解鎖狀態異常', first);
  await click('.sw-term-chip[data-kind="exterminate"]');
  await click('[data-action="depart"]');
  const unlocked = await run(`
    await until(arrived, 60000, '抵達任務地圖');
    await finish();
    const saved = JSON.parse(localStorage.getItem('shardwake:save:v1'));
    return { n: sw.endgame.progress.unlocked, saved: saved.endgame.unlocked, text: document.querySelector('.sw-debrief-endgame').textContent, hub: document.querySelector('.sw-debrief-hub').textContent };
  `);
  need(unlocked.n === 2 && unlocked.saved === 2 && unlocked.text.includes('難度 2') && unlocked.text.includes('困難'), '解鎖下一級異常', unlocked);
  await click('.sw-debrief-hub');
  await run(`await until(home, 60000, '回到錨點站');`);

  // 2. 深潛：開放後兩層，撤離。
  const term = await run(`
    sw.endgame.progress.unlock(4);
    sw.hub.openScreen('terminal');
    await until(() => menu() === 'terminal', 3000, '任務終端');
    await wait(250);
    return { open: [...document.querySelectorAll('.sw-term-chip[data-difficulty]')].filter((c) => !c.disabled).length, delve: !document.querySelector('.sw-term-delve').disabled, weekly: document.querySelector('.sw-term-weekly-note').textContent };
  `);
  need(term.open === 4 && term.delve && term.weekly.includes('種子'), '任務終端的終局區塊異常', term);
  await click('.sw-term-chip[data-difficulty="1"]');
  await okLayout('.sw-hub-term', '任務終端');
  await shot('M5-03-terminal.png');
  await click('.sw-term-delve');
  const layer1 = await run(`
    await until(arrived, 60000, '深潛第 1 層');
    const b = sw.loot.backpack;
    window.__picked = 0;
    sw.bus.on('loot:pickup', (e) => { if (e.kind === 'credits') window.__picked += e.amount; });
    window.__wallet = { credits: b.credits, shards: b.shards, returns: sw.hub.missionReturns() };
    await finish();
    const s = JSON.parse(localStorage.getItem('shardwake:save:v1'));
    return { bank: { ...sw.endgame.delve.bank }, paid: b.credits - window.__wallet.credits - window.__picked, deepest: s.endgame.delve.deepest, text: document.querySelector('.sw-debrief-endgame').textContent,
      retry: document.querySelector('.sw-debrief-retry').hidden, cont: !document.querySelector('.sw-debrief-continue').hidden, reward: sw.missionFlow.debrief().reward.credits };
  `);
  need(layer1.deepest === 1 && layer1.paid === 0 && layer1.bank.credits === layer1.reward && layer1.bank.shards > 0 && layer1.retry && layer1.cont && layer1.text.includes('下一層'), '深潛第 1 層異常', layer1);
  await click('.sw-debrief-continue');
  const layer2 = await run(`
    await until(arrived, 60000, '深潛第 2 層');
    await wait(400);
    const l = sw.endgame.delve.current;
    const hud = document.querySelector('.sw-mobj').textContent;
    sw.game.pause('user');
    await until(() => menu() === 'pause', 3000, '暫停選單');
    await wait(200);
    const pause = document.querySelector('.sw-btn-restart').textContent;
    sw.game.resume();
    await until(() => sw.game.mode === 'playing', 3000, '繼續');
    const mods = sw.missionFlow.flow.run.selection.modifiers;
    const health = sw.enemies.globalMods.filter((m) => m.stat === 'health').map((m) => m.mul);
    await finish();
    return { layer: l.layer, hud, pause, mods, health, want: l.health, bank: { ...sw.endgame.delve.bank } };
  `);
  need(layer2.layer === 2 && layer2.hud.includes('深潛 2 層') && layer2.pause.includes('失去獎金池') && layer2.mods.length === 1 && layer2.health.includes(layer2.want) && layer2.bank.credits > layer1.bank.credits, '深潛第 2 層異常', layer2);
  await okLayout('.sw-debrief', '深潛結算');
  await shot('M5-03-delve.png');
  await click('.sw-debrief-hub');
  const out = await run(`
    await until(home, 60000, '回到錨點站');
    const b = sw.loot.backpack, w = window.__wallet, s = JSON.parse(localStorage.getItem('shardwake:save:v1'));
    return { credits: b.credits - w.credits - window.__picked, shards: b.shards - w.shards, returns: sw.hub.missionReturns() - w.returns, state: sw.endgame.delve.state, delve: s.endgame.delve, savedCredits: s.currencies.credits === b.credits, mods: sw.enemies.globalMods.length };
  `);
  need(out.credits === layer2.bank.credits && out.shards === layer2.bank.shards && out.returns === 1 && out.state === 'none' && out.delve.deepest === 2 && out.delve.extracted === 1 && out.savedCredits && out.mods === 0, '撤離發放異常', { out, bank: layer2.bank });

  // 3. 工坊：裝備中的元素武器，三種操作。
  const before = await run(`
    let it = null;
    for (let s = 1; s < 5000 && !it; s++) {
      const g = sw.loot.generate({ level: 12, seed: s, rarity: 'epic', archetype: 'assaultRifle', manufacturer: 'cyros' });
      if (g.affixes.some((a) => a.id?.startsWith('element.'))) it = g;
    }
    sw.loot.backpack.addCredits(50000);
    sw.loot.backpack.addShards(2000);
    sw.loot.takeWeapon(it, false);
    for (let s = 1; s < 9; s++) sw.loot.takeWeapon(sw.loot.generate({ level: 9 + s, seed: 900 + s }), false);
    sw.loot.inventory.equip(it.uid, 0);
    sw.weapons.slots[0].ammo = 5;
    window.__uid = it.uid;
    sw.hub.openScreen('workshop');
    await until(() => menu() === 'workshop', 3000, '工坊');
    await wait(300);
    sw.workshop.screen.select(it.uid);
    await wait(200);
    return { uid: it.uid, level: it.itemLevel, affixes: JSON.parse(JSON.stringify(it.affixes)), damage: sw.weapons.slots[0].def.damage.base, reason: sw.game.pauseReason, cap: sw.workshop.cap(), credits: sw.loot.backpack.credits, shards: sw.loot.backpack.shards };
  `);
  need(before.reason === 'workshop' && before.cap === 20, '工坊沒有開啟', before);
  const item = () =>
    page.evaluate(`(() => { const sw = window.__shardwake; const it = sw.loot.inventory.find(window.__uid); return { level: it.itemLevel, crafts: it.crafts ?? 0, affixes: JSON.parse(JSON.stringify(it.affixes)), equipped: sw.loot.inventory.slotOf(it.uid), ammo: sw.weapons.slots[0].ammo, damage: sw.weapons.slots[0].def.damage.base, element: sw.weapons.slots[0].def.element?.type ?? null, credits: sw.loot.backpack.credits, shards: sw.loot.backpack.shards, flash: document.querySelector('.sw-workshop .sw-inv-flash').textContent }; })()`);
  // 重鑄第 2 個欄位（選不是元素的欄位）：第一次按只是確認。
  const slot = before.affixes.findIndex((a) => !a.id.startsWith('element.'));
  await click(`.sw-ws-choice:nth-child(${slot + 1})`);
  await okLayout('.sw-workshop', '工坊');
  await click('.sw-ws-go');
  const armed = await item();
  need(armed.crafts === 0 && armed.credits === before.credits, '第一次按就執行了', armed);
  await shot('M5-03-workshop-reroll.png');
  await click('.sw-ws-go');
  const rerolled = await item();
  need(rerolled.crafts === 1 && rerolled.affixes[slot].id !== before.affixes[slot].id && rerolled.credits < before.credits && rerolled.shards < before.shards && rerolled.flash.includes('重鑄完成'), '重鑄異常', rerolled);
  // 注入
  await click('.sw-ws-panel .sw-tab:nth-child(3)');
  await click('.sw-ws-choice:not(:disabled)');
  await click('.sw-ws-go');
  await click('.sw-ws-go');
  const infused = await item();
  const el = (x) => x.affixes.find((a) => a.id.startsWith('element.')).id;
  need(infused.crafts === 2 && el(infused) !== el(rerolled) && infused.element && el(infused).includes(infused.element), '注入異常', { rerolled, infused });
  // 強化到上限
  await click('.sw-ws-panel .sw-tab:nth-child(2)');
  await click('.sw-ws-choice:last-child');
  await shot('M5-03-workshop-enhance.png');
  await click('.sw-ws-go');
  await click('.sw-ws-go');
  const enhanced = await item();
  need(enhanced.level === before.cap && enhanced.damage > before.damage && enhanced.equipped === 0 && enhanced.ammo <= 5, '強化或裝備中的武器異常', enhanced);
  const capped = await page.evaluate(`({ disabled: document.querySelector('.sw-ws-go').disabled, reason: document.querySelector('.sw-ws-reason').textContent })`);
  need(capped.disabled && capped.reason.includes('上限'), '上限沒有擋下', capped);
  // 小視窗：工坊與任務終端仍可操作。
  await size(960, 540);
  await sleep(400);
  await click('.sw-ws-panel .sw-tab:nth-child(1)');
  await okLayout('.sw-workshop', '工坊（960×540）');
  await shot('M5-03-workshop-small.png');
  await run(`sw.workshop.screen.backdropAction(); await until(() => sw.game.mode === 'playing', 3000, '關閉工坊'); sw.hub.openScreen('terminal'); await until(() => menu() === 'terminal', 3000, '任務終端'); await wait(300);`);
  await okLayout('.sw-hub-term', '任務終端（960×540）');
  await click('.sw-term-delve');
  await run(`await until(arrived, 60000, '再次下潛');`);

  // 4. 深潛途中重新整理：回錨點站，解鎖、最深層數、改造結果、貨幣都保留。
  const end = await item().catch(() => enhanced);
  await page.evaluate(`window.__swMark = 1; location.reload()`).catch(() => {});
  await sleep(400);
  await size(1280, 720);
  await boot();
  const after = await page.evaluate(`(() => { const sw = window.__shardwake; const it = sw.loot.inventory.find(${JSON.stringify(before.uid)}); const p = sw.endgame.progress;
    const r = { level: sw.levels.current.id, itemLevel: it?.itemLevel, crafts: it?.crafts, affixes: it && JSON.parse(JSON.stringify(it.affixes)), slot: it && sw.loot.inventory.slotOf(it.uid), unlocked: p.unlocked, deepest: p.deepest, dives: p.delve.dives, state: sw.endgame.delve.state, credits: sw.loot.backpack.credits, shards: sw.loot.backpack.shards };
    sw.save.deleteSave(); return r; })()`);
  need(after.level === 'anchor-station' && after.itemLevel === before.cap && after.crafts === 2 && JSON.stringify(after.affixes) === JSON.stringify(enhanced.affixes) && after.slot === 0 && after.unlocked === 4 && after.deepest === 2 && after.dives === 2 && after.state === 'none' && after.credits === end.credits && after.shards === end.shards, '重新整理後異常', { after, end });
  const errs = realErrors(page);
  if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
  return `新存檔難度 1／10 → 完成後解鎖難度 2；深潛 2 層（${layer2.mods.join('、')}、血量 ×${layer2.want.toFixed(2)}）撤離：晶幣 +${out.credits}、碎片 +${out.shards}，任務返回 +1；工坊：重鑄、注入、強化 Lv ${before.level} → ${enhanced.level}（裝備中、彈匣 ${enhanced.ammo}）；深潛途中重新整理後保留（最深 ${after.deepest} 層）`;
}

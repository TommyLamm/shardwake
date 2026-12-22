// M5-08 的瀏覽器情境「upgrade」（由 browser-check.mjs 呼叫）：玩家以前的存檔 → 目前的成品。
// 放入 v0.2.0、v0.4.0 當時的程式碼寫出的豐富存檔（tests/fixtures/saves/，見該資料夾的 README）→ 啟動 → 背包畫面、武器欄、模組欄正確
// → 從任務終端出發、完成任務、回到錨點站 → 全部物品仍在、紀錄增加 → 重新整理後一致。有 --shots 時存下 M5-08-upgrade-<版本>.png。
import { readFileSync } from 'node:fs';
import { WAIT } from './endgame-check.mjs';

const FIXTURES = new URL('../../tests/fixtures/saves/', import.meta.url);

/** ctx: { newPage(path), bootState, realErrors, shot(name, page) } */
export async function upgradeScenario({ newPage, bootState, realErrors, shot }) {
  const out = [];
  for (const version of ['v0.2.0', 'v0.4.0']) {
    const { main, backup } = JSON.parse(readFileSync(new URL(`${version}-rich.json`, FIXTURES), 'utf8'));
    const need = (ok, what, detail) => {
      if (!ok) throw new Error(`${version} ${what} ${JSON.stringify(detail)?.slice(0, 1500)}`);
    };
    // 先在同一個來源、還沒有遊戲執行的頁面放入存檔。
    const page = await newPage('game.json');
    try {
      await page.waitFor(`document.readyState === 'complete' && location.pathname.endsWith('game.json')`, { timeout: 10000 });
      await page.evaluate(`localStorage.clear(); localStorage.setItem('shardwake:save:v1', ${JSON.stringify(JSON.stringify(main))}); localStorage.setItem('shardwake:save:v1:backup', ${JSON.stringify(JSON.stringify(backup))}); location.href = './#debug&nolock'`).catch(() => {});
      const boot = async () => {
        await page.waitFor(`!window.__swMark && ['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`${version} 啟動失敗：${realErrors(page).join('；')}`);
      };
      const run = (body) => page.evaluate(`(async () => { ${WAIT} ${body} })()`);
      /** 目前的背包、裝備與旗標（物品全部內容）。 */
      const snap = () =>
        page.evaluate(`(() => { const sw = window.__shardwake, b = sw.loot.backpack; const strip = (it) => it && JSON.parse(JSON.stringify(it));
          return { items: b.items.map(strip), weapons: sw.weapons.slots.map((w, i) => strip(b.equippedAt(i, w?.def.id))), modules: strip(b.modules), stash: strip(sw.hub.stash.items), credits: b.credits, shards: b.shards, status: { ...sw.save.status } }; })()`);
      const plain = (it) => {
        if (!it) return null;
        const { format: _f, ...rest } = it;
        return rest;
      };
      /** 存檔原文裡的每一件物品都還在，內容與位置不變（背包允許在後面多出新物品）。 */
      const check = (s, what) => {
        const sorted = (x) => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
        const same = (a, b) => sorted(a) === sorted(b);
        main.inventory.forEach((it, i) => need(same(s.items[i], plain(it)), `${what}：背包第 ${i} 件不同`, [s.items[i], it]));
        main.equipped.weapons.forEach((it, i) => need(same(s.weapons[i], plain(it)), `${what}：武器欄 ${i} 不同`, [s.weapons[i], it]));
        for (const [slot, it] of Object.entries(main.equipped.modules)) need(same(s.modules[slot] ?? null, plain(it)), `${what}：模組欄 ${slot} 不同`, [s.modules[slot], it]);
        need(same(s.stash, (main.stash ?? []).map(plain)), `${what}：倉庫不同`, s.stash.length);
        need(s.shards === (main.currencies.shards ?? 0), `${what}：碎片不同`, s.shards);
        need(s.status.kind === 'ok' && s.status.loadedFrom === 'main' && !s.status.hasCorrupt, `${what}：存檔狀態異常`, s.status);
      };

      // 1. 啟動：內容正確，背包畫面看得到每一件物品與裝備。
      await boot();
      const first = await snap();
      check(first, '啟動後');
      need(first.credits === main.currencies.credits, '啟動後：晶幣不同', first.credits);
      const ui = await run(`
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.openInventory();
        await until(() => menu() === 'inventory', 3000, '背包畫面');
        await wait(400);
        const root = [...document.querySelectorAll('.sw-inv:not(.sw-hub)')].find((e) => e.offsetWidth > 0);
        return { tiles: root.querySelectorAll('.sw-inv-tile').length, text: root.textContent, level: sw.progression.progression.level, unlocked: sw.endgame.progress.unlocked };
      `);
      const names = main.equipped.weapons.filter(Boolean).map((w) => w.name);
      need(ui.tiles === main.inventory.length && names.every((n) => ui.text.includes(n)), '背包畫面異常', { tiles: ui.tiles, names, text: ui.text.slice(0, 600) });
      need(ui.unlocked === 4, '原本能選的難度沒有保留', ui.unlocked);
      await shot(`M5-08-upgrade-${version}.png`, page);

      // 2. 出發任務（終端的按鈕）→ 完成 → 結算 → 錨點站。
      const done = await run(`
        sw.game.resume();
        await until(() => sw.game.mode === 'playing', 3000, '關閉背包');
        sw.health.config.invulnerable = true;
        sw.ai.AI_CONFIG.lootDrops = false;
        sw.hub.openScreen('terminal');
        await until(() => menu() === 'terminal', 3000, '任務終端');
        await wait(200);
        document.querySelector('.sw-term-chip[data-kind="exterminate"]').click();
        document.querySelector('[data-action="depart"]').click();
        await until(arrived, 60000, '抵達任務地圖');
        await finish();
        document.querySelector('.sw-debrief-hub').click();
        await until(home, 60000, '回到錨點站');
        await wait(300);
        sw.game.pause('user');
        await wait(200);
        const s = JSON.parse(localStorage.getItem('shardwake:save:v1'));
        return { missions: s.missions, progression: s.progression, endgame: s.endgame, bosses: s.bosses, returns: s.stats.missionReturns, level: sw.progression.progression.level };
      `);
      const back = await snap();
      check(back, '任務返回後');
      const was = main.missions ?? { completed: 0, xp: 0 };
      need(done.missions.completed === was.completed + 1 && done.missions.xp > was.xp && back.credits > main.currencies.credits, '任務紀錄沒有累加', done.missions);
      const boss = main.bosses?.gatekeeper;
      need(!boss || (done.bosses.gatekeeper.kills >= boss.kills && done.bosses.gatekeeper.firstClearAt === boss.firstClearAt), 'Boss 紀錄不同', done.bosses);
      need(done.level >= ui.level && done.endgame.unlocked >= 4, '等級或難度倒退', done);

      // 3. 重新整理。
      await page.evaluate(`window.__swMark = 1; location.reload()`).catch(() => {});
      await new Promise((r) => setTimeout(r, 400));
      await boot();
      const again = await snap();
      check(again, '重新整理後');
      need(again.credits === back.credits && again.items.length === back.items.length, '重新整理後：與離開前不同', [again.credits, back.credits, again.items.length, back.items.length]);
      const errs = realErrors(page);
      need(errs.length === 0, '主控台錯誤', errs);
      out.push(`${version}：背包 ${main.inventory.length} 件、倉庫 ${(main.stash ?? []).length} 件、等級 ${ui.level} → ${done.level}、完成任務 ${was.completed} → ${done.missions.completed}`);
      await page.evaluate(`window.__shardwake.save.deleteSave()`);
    } finally {
      await page.close();
    }
  }
  return `${out.join('；')}；任務返回與重新整理後每件物品、裝備、旗標都不變`;
}

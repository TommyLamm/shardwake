// 自動試玩（M5-08）：用本機 Chrome／Edge 的 headless 模式開 dist/，由機器人（scripts/lib/playthrough-bot.mjs）從頭到尾玩完一輪任務：
//   錨點站 → 走到任務終端、選任務、出發 → 沿主線移動與戰鬥（真的走、跳、Dash、抓鉤、換彈）→ 主要目標 → 閘門 → Boss → 撤離 → 結算 → 錨點站。
// 不傳送、不開無敵、不用除錯指令擊毀敵人。唯一的例外：難度 2 以上需要解鎖，這裡直接解鎖難度（新存檔只有難度 1）。
// 模擬以固定步連續推進（不等真實時間、略過 WebGL 繪製），步長與正常遊玩相同。
//
// 用法：npm run build && node scripts/playthrough.mjs [--runs "skyCity:A001:1:exterminate,coolantCore:B002:2:uplink"]
//        --runs 每項：生態區:種子（十六進位）:難度（1 起算）:目標（exterminate／uplink／cores／assassinate／boss）[:修飾詞（如 timeLimit+shieldBoost）]
//        [--json out.json]（預設 artifacts/playthrough/result.json）[--budget 280]（整批的真實時間上限，秒；到了就不再開始下一輪）
//        [--shots 資料夾]（卡住與結束時截圖）[--verbose]（每 10 秒模擬時間印一次狀態）[--bot-seed 1][--aim-noise 0.7]
//        [--gear 10:rare]（等級:稀有度：出發前把五個武器欄換成同類型的這個等級與稀有度的武器、每個模組欄裝一件，
//          都由遊戲的物品生成器以固定種子產生；省略 = 起始裝備）[--time-limit 2400]（每輪的模擬時間上限，秒）
//        [--dev-boss [--dev-p3]]（開發用：直接從 Boss 大門前開始；--dev-p3 再跳到第三階段；這種結果標成 dev，不算完整通關）
// 結束碼：全部完成 0；有任務失敗、卡住或逾時 1。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';
import { installPlaythroughBot } from './lib/playthrough-bot.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const dist = resolve(root, opt('dist', 'dist'));
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('找不到 dist/index.html，請先執行 npm run build');
  process.exit(1);
}
const runs = opt('runs', 'skyCity:A001:1:exterminate')
  .split(',')
  .map((s) => {
    const [biome, seed, difficulty = '1', objective = 'exterminate', mods = ''] = s.trim().split(':');
    return { biome, seed, difficulty: Number(difficulty), objective, modifiers: mods.split('+').filter(Boolean) };
  });
const jsonOut = resolve(root, opt('json', 'artifacts/playthrough/result.json'));
const shots = opt('shots', null);
const budget = Number(opt('budget', 280)) * 1000;
const gear = (() => {
  const g = opt('gear', null);
  if (!g) return null;
  const [level, rarity = 'rare'] = g.split(':');
  return { level: Number(level), rarity };
})();
const timeLimit = Number(opt('time-limit', 2400));
const botOpts = { timeLimit: timeLimit + 120, seed: Number(opt('bot-seed', 1)), aimNoise: Number(opt('aim-noise', 0.7)) };
const verbose = flag('verbose');
const started = Date.now();
if (shots) mkdirSync(resolve(root, shots), { recursive: true });

const server = await serveDir(dist);
const browser = await launchBrowser({ browser: opt('browser', 'chrome'), width: 1280, height: 720, flags: GPU_FLAGS });
const results = [];
let failed = false;

/** 一輪：開新分頁（新的存檔）→ 完整循環。 */
async function playOne(r, index) {
  const wall0 = Date.now();
  const page = await browser.newPage(`${server.url}#debug&nolock`);
  const shot = async (name) => {
    if (!shots) return;
    await page.evaluate(`window.__bot && window.__bot.draw()`).catch(() => {});
    writeFileSync(resolve(root, shots, `${index}-${r.biome}-${r.seed}-${name}.png`), await page.screenshot());
  };
  const until = (expr, timeout = 60000) => page.waitFor(expr, { timeout, interval: 100 });
  const out = { ...r, dev: flag('dev-boss') };
  try {
    await until(`document.documentElement.dataset.swBoot === 'ready' || document.documentElement.dataset.swBoot === 'error'`, 90000);
    // 新存檔（同一個瀏覽器的前一輪會留下存檔）：清掉後重新載入。
    if (index > 0) {
      await page.evaluate(`localStorage.clear(); location.reload(); true`).catch(() => {});
      await new Promise((res) => setTimeout(res, 500));
      await until(`document.documentElement.dataset.swBoot === 'ready'`, 90000);
    }
    await page.evaluate(`(() => { const sw = window.__shardwake; sw.settings.update({ quality: 'low' }); sw.panel.close(); sw.menuActions.start(); })()`);
    await until(`window.__shardwake.game.mode === 'playing'`, 10000);
    await page.evaluate(`(${installPlaythroughBot.toString()})(${JSON.stringify(botOpts)})`);
    // 終端開啟時才產生難度按鈕，所以要在走過去之前解鎖。
    if (r.difficulty > 1) await page.evaluate(`window.__shardwake.endgame.progress.unlock(${r.difficulty})`);
    if (gear) out.gear = await page.evaluate(equipGear(gear));
    // 1. 錨點站：走到任務終端按互動鍵。
    await page.evaluate(`window.__bot.hold(true)`);
    const hub = await driveUntil(page, r, out, shot, (s) => s.mode !== 'playing', 90);
    await page.evaluate(`window.__bot.hold(false)`);
    if (hub.mode === 'playing') throw new Error(`走不到任務終端：${JSON.stringify(hub)}`);
    await until(`document.documentElement.dataset.swMenu === 'terminal'`, 5000);
    // 2. 任務終端：和玩家一樣點選項、輸入種子、出發。
    const picked = await page.evaluate(`(async () => {
      const sw = window.__shardwake;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const click = (sel) => { const el = document.querySelector(sel); if (!el) throw new Error('找不到 ' + sel); el.click(); };
      click('.sw-term-chip[data-biome="${r.biome}"], [data-biome="${r.biome}"]');
      click('.sw-term-chip[data-difficulty="${r.difficulty - 1}"]');
      click('.sw-term-chip[data-kind="${r.objective}"]');
      for (const m of ${JSON.stringify(r.modifiers)}) {
        const el = [...document.querySelectorAll('[data-mod]')].find((e) => e.dataset.mod === m);
        if (!el) throw new Error('找不到修飾詞 ' + m);
        el.click();
      }
      const input = document.querySelector('.sw-term-seed');
      input.value = ${JSON.stringify(r.seed)};
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      await wait(150);
      const sel = sw.missionFlow.progress.selection;
      const seed = input.value;
      click('[data-action="depart"]');
      return { sel, seed };
    })()`);
    if (picked.sel.modifiers.length !== r.modifiers.length || r.modifiers.some((m) => !picked.sel.modifiers.includes(m)) || picked.sel.biome !== r.biome || picked.sel.difficulty !== r.difficulty - 1 || picked.sel.objective !== r.objective) throw new Error(`任務終端的選擇不對：${JSON.stringify(picked)}`);
    await until(`(() => { const sw = window.__shardwake; return !sw.hub.flow.busy && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing'; })()`, 90000);
    await page.evaluate(`window.__bot.hold(true)`);
    await page.evaluate(`(() => {
      const sw = window.__shardwake;
      window.__times = {};
      sw.bus.on('boss:start', () => { window.__times.arrival ??= sw.missionFlow.flow.run.stats.time; });
      sw.bus.on('boss:end', (e) => { window.__times[e.result] = sw.missionFlow.flow.run.stats.time; });
    })()`);
    out.mission = await page.evaluate(`window.__bot.beginMission()`);
    if (flag('dev-boss')) await page.evaluate(DEV_BOSS);
    if (verbose) console.log(`  出發：${JSON.stringify(out.mission)}`);
    // 3. 任務 → 結算。
    const end = await driveUntil(page, r, out, shot, (s) => s.flow === 'debrief' || s.flow === 'idle', timeLimit);
    out.end = end;
    await shot('end');
    const data = await page.evaluate(`(() => { const r = window.__shardwake.missionFlow.flow.run; return { stats: { ...r.stats, pickups: r.stats.pickups.length }, debrief: r.debrief ? { result: r.debrief.result, reason: r.debrief.reason, xp: r.debrief.reward.xp, credits: r.debrief.reward.credits } : null, bot: window.__bot.R }; })()`);
    out.timings = await page.evaluate('window.__times');
    out.stats = data.stats;
    out.bot = data.bot;
    out.result = data.debrief?.result ?? end.done ?? 'unknown';
    out.debrief = data.debrief;
    await page.evaluate(`window.__bot.hold(false)`);
    // 4. 結算 → 錨點站。
    if (end.flow === 'debrief') {
      await until(`document.querySelector('.sw-debrief-hub') && document.querySelector('.sw-debrief-hub').offsetParent !== null`, 10000);
      await page.evaluate(`document.querySelector('.sw-debrief-hub').click()`);
      await until(`(() => { const sw = window.__shardwake; return !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.missionFlow.flow.state === 'idle'; })()`, 60000);
      out.backToHub = true;
    }
  } catch (err) {
    out.result = 'error';
    out.error = String(err?.message ?? err);
    out.end ??= await page.evaluate(`window.__bot ? window.__bot.status() : null`).catch(() => null);
    out.bot ??= await page.evaluate(`window.__bot ? window.__bot.R : null`).catch(() => null);
  }
  out.pageErrors = page.errors.slice(0, 10);
  out.wall = Math.round((Date.now() - wall0) / 100) / 10;
  await page.close();
  return out;
}

/** 分段推進，直到條件成立、機器人放棄或超過模擬時間。 */
async function driveUntil(page, r, out, shot, cond, simLimit) {
  let s = await page.evaluate(`window.__bot.status()`);
  const t0 = s.t;
  let printed = s.t;
  for (;;) {
    if (cond(s) || s.done || s.t - t0 > simLimit) return s;
    if (Date.now() - started > budget + 60000) {
      out.cut = true;
      return { ...s, done: 'wallTimeout' };
    }
    const before = s.t;
    s = await page.evaluate(`(async () => { for (let i = 0; i < 5; i++) { window.__bot.drive(120); await new Promise((r) => setTimeout(r, 0)); } return window.__bot.status(); })()`);
    if (s.newStuck) {
      const rec = await page.evaluate(`(() => { window.__bot.S.newStuck = false; return window.__bot.R.stuck.at(-1); })()`);
      if (verbose) console.log(`  卡住：${JSON.stringify(rec)}`);
      await shot(`stuck-${s.stuck}`);
    } else if (s.t === before && s.mode !== 'playing' && !cond(s)) {
      // 意外暫停（例如失焦）：和玩家按「繼續」一樣恢復。
      await page.evaluate(`window.__shardwake.game.resume()`);
    }
    if (verbose && s.t - printed >= 10) {
      printed = s.t;
      console.log(`  ${JSON.stringify(s)}`);
    }
  }
}

/** 換上一套指定等級的裝備：武器類型與起始裝備相同、詞綴隨機但種子固定；放進背包再用背包的「裝備」換上，和玩家的操作走同一個函式。 */
const equipGear = ({ level, rarity }) => `(() => {
  const sw = window.__shardwake, inv = sw.loot.inventory, names = [];
  const need = (r, what) => { if (!r || r.ok === false) throw new Error('裝備失敗：' + what + ' ' + JSON.stringify(r)); };
  sw.weapons.slots.forEach((w, i) => {
    if (!w) return;
    // 不用過熱式（脈衝實驗室）：它沒有備彈，其他武器打空後就不會觸發緊急補給，機器人又不會換位置，只能在高台上拿霰彈槍打遠處。
    let item, seed = 7000 + i;
    do { item = sw.loot.generate({ level: ${level}, rarity: ${JSON.stringify(rarity)}, archetype: w.def.archetype ?? w.def.id, seed }); seed += 10; } while (sw.loot.toWeaponDef(item).ammo.type === 'heat');
    need(sw.loot.takeWeapon(item, false) && inv.equip(item.uid, i), item.name);
    names.push(item.name);
  });
  for (const slot of Object.keys(sw.loot.backpack.modules)) {
    const m = sw.gear.generateModule({ level: ${level}, rarity: ${JSON.stringify(rarity)}, slot, seed: 7100 });
    need(sw.loot.takeModule(m, false) && inv.equipModule(m.uid), m.name);
    names.push(m.name);
  }
  return { level: ${level}, rarity: ${JSON.stringify(rarity)}, names };
})()`;

// 開發用：主要目標直接完成並站到 Boss 大門前（只用來快速除錯 Boss 戰的行為）。
const DEV_BOSS = `(() => {
  const DEV_P3 = ${flag('dev-p3')};
  const sw = window.__shardwake;
  const run = sw.missionFlow.flow.run;
  for (const e of run.mission.content.encounters) run.cleared.add(e.room);
  if (run.stageKind === 'primary') { run.uplinkState = 'done'; run.targetKilled = true; for (const c of run.cores) c.state = 'deposited'; }
  const d = run.mission.layout.bossDoor.world.pos, c = run.plan.arena.checkpoint.pos;
  const l = Math.hypot(d[0] - c[0], d[2] - c[2]);
  if (DEV_P3) sw.bus.on('boss:phase', (e) => { if (e.stage === 'start' && e.phase < 2) setTimeout(() => sw.boss.system.boss.forcePhaseClear(), 0); });
  sw.player.teleport({ x: d[0] + ((d[0] - c[0]) / l) * 3, y: d[1] + 0.1, z: d[2] + ((d[2] - c[2]) / l) * 3 }, 0);
})()`;

const min = (s) => (s > 0 ? `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}` : '-');
function row(o) {
  const b = o.bot ?? {};
  const pct = (a, n) => (n > 0 ? `${Math.round((a / n) * 100)}%` : '-');
  const used = b.ammoUsed ?? {};
  return [
    `${o.biome}`,
    o.mission?.seed ?? o.seed,
    o.difficulty,
    o.objective,
    o.result,
    min(o.stats?.time ?? 0),
    min(o.stats?.bossTime ?? 0),
    `${b.deaths?.length ?? 0}（Boss ${b.deaths?.filter((d) => d.bossPhase !== null).length ?? 0}）`,
    `${pct(b.hitShots, b.shots)}`,
    `${used.normal ?? 0}/${used.special ?? 0}/${used.heavy ?? 0}`,
    b.stuck?.length ?? 0,
    `${o.wall}s`,
  ].join(' | ');
}

try {
  for (const [i, r] of runs.entries()) {
    if (i > 0 && Date.now() - started > budget) {
      console.log(`真實時間上限到了，略過剩下的 ${runs.length - i} 輪`);
      break;
    }
    console.log(`▶ ${r.biome} ${r.seed} 難度 ${r.difficulty} ${r.objective}`);
    const o = await playOne(r, i);
    results.push(o);
    if (o.result !== 'success' || !o.backToHub) failed = true;
    console.log(`  ${o.result}${o.error ? `：${o.error}` : ''}　任務 ${min(o.stats?.time ?? 0)}　Boss ${min(o.stats?.bossTime ?? 0)}　真實時間 ${o.wall}s`);
    mkdirSync(dirname(jsonOut), { recursive: true });
    writeFileSync(jsonOut, JSON.stringify({ date: new Date().toISOString(), botOpts, gear, results }, null, 1));
  }
} finally {
  await browser.close();
  await server.close();
}
console.log('\n生態區 | 種子 | 難度 | 目標 | 結果 | 任務時間 | Boss 時間 | 死亡 | 命中率 | 彈藥（普通/特殊/重型） | 卡住 | 真實時間');
for (const o of results) console.log(row(o));
console.log(`\nJSON：${jsonOut}`);
process.exit(failed ? 1 : 0);

// 長時間遊玩的記憶體測試（M5-08）：開 dist/，以真實時間連續遊玩 N 分鐘，看 JS 堆積、GPU 資源、碰撞體、DOM、音訊節點與事件監聽會不會越來越多。
//
//   npm run build && node scripts/soak.mjs --minutes 60
//   選項：--minutes 60   遊玩時間（分鐘；到時間後做完目前這一輪）
//         --quality high --width 1920 --height 1080
//         --combat 70    每次任務在戰鬥房間交戰的時間（秒）；短時間試跑用較小的值才有足夠的樣本
//         --boss 25      每次 Boss 戰真的打多久（秒，之後以除錯捷徑擊毀）
//         --warmup 5     前幾次回到錨點站的樣本不算（四個生態區都去過一次、再加第一次進場）
//         --json <檔案>  完整紀錄；--shots <資料夾> 前四輪回到錨點站與失敗時的截圖
//         --browser chrome|edge
//
// 每一輪：錨點站（背包、技能樹、工坊、軍需官、倉庫、設定、任務終端各開關一次）→ 任務終端選生態區、類型與難度出發（真的按鈕）
//   → 自動瞄準、移動、開火、手雷、超載，在戰鬥房間打遭遇戰；拾取地上的武器與模組 → 競技場 Boss → 撤離 → 結算 → 錨點站
//   → 分解多餘的物品 → 觸發 GC → 記錄一筆「錨點站」樣本。
// 四個生態區與五種任務輪流；玩家無敵（不會中途失敗）。另外每分鐘記錄一筆（不論在哪裡），只供查看，不參與趨勢判斷。
//
// 趨勢判斷見 lib/soak-trend.mjs。結束碼：0 通過；1 有指標持續成長、主控台錯誤或流程中斷；2 樣本太少，無法下結論（把 --minutes 加長）。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';
import { WAIT } from './lib/endgame-check.mjs';
import { quantizePng } from './lib/png.mjs';
import { LIMITS, analyze } from './lib/soak-trend.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const minutes = Number(opt('minutes', 60));
const width = Number(opt('width', 1920));
const height = Number(opt('height', 1080));
const quality = opt('quality', 'high');
const combatSeconds = Number(opt('combat', 70));
const bossSeconds = Number(opt('boss', 25));
const warmup = Number(opt('warmup', 5));
// 從第幾輪開始（0 起算；決定生態區、目標與難度）：重現某一輪的問題用。
const first = Number(opt('first', 0));
const jsonOut = opt('json', null);
const shotsDir = opt('shots', null);
const dist = resolve(root, 'dist');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('找不到 dist/index.html，請先執行 npm run build');
  process.exit(1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IGNORED = [/favicon\.ico/];

/** 頁面端：自動遊玩（輸入來源）與輔助函式。 */
const INSTALL = String.raw`(() => {
  const sw = window.__shardwake;
  const bit = sw.actionBit;
  const soak = (window.__soak = { on: false, steps: 0, picked: 0, kills: 0, waves: 0, shots: 0 });
  sw.bus.on('enemy:killed', () => soak.kills++);
  sw.bus.on('encounter:wave', () => soak.waves++);
  sw.bus.on('weapon:fire', () => soak.shots++);
  let prev = 0, yaw = 0, pitch = 0;
  const c = { x: 0, y: 0, z: 0 };
  /** 最近的敵人（沒有時是交戰中的 Boss）。 */
  const target = () => {
    const p = sw.player.position;
    let best = null, d2 = 70 * 70;
    for (const e of sw.enemies.enemies) {
      if (!e.alive) continue;
      const q = e.position, d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2;
      if (d < d2) { d2 = d; best = e; }
    }
    if (best) return best.getCenter(c);
    const b = sw.boss.system;
    if (b.active && b.boss.alive) { const q = b.boss.position; c.x = q.x; c.y = q.y; c.z = q.z; return c; }
    return null;
  };
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  sw.input.setFrameSource((out) => {
    if (!soak.on) { prev = 0; yaw = out.yaw; pitch = out.pitch; return true; }
    const t = soak.steps++ / sw.game.loop.config.hz;
    let held = 0;
    const p = sw.player.position, at = target();
    let mx = Math.sin(t * 1.3) > 0 ? 1 : -1, my = Math.sin(t * 0.7) > 0.2 ? 1 : 0;
    if (at) {
      const dx = at.x - p.x, dz = at.z - p.z, dist = Math.hypot(dx, dz);
      const wantYaw = Math.atan2(-dx, -dz), wantPitch = Math.atan2(at.y - (p.y + sw.player.state.eyeHeight), dist);
      yaw += Math.max(-0.12, Math.min(0.12, wrap(wantYaw - yaw)));
      pitch += Math.max(-0.08, Math.min(0.08, wantPitch - pitch));
      if (Math.abs(wrap(wantYaw - yaw)) < 0.12) held |= bit.fire;
      if (dist < 8) my = -1;
      if (t % 9 > 8.2 && dist > 7) held |= bit.grenade;
      if (t % 31 < 0.05) held |= bit.overdrive;
      if (dist < 2.5 && t % 1.5 < 0.05) held |= bit.melee;
    } else yaw += 0.01;
    if (t % 1.7 < 0.1) held |= bit.jump;
    if (t % 3.1 < 0.05) held |= bit.dash;
    if (t % 5.3 > 4.6) held |= bit.crouch;
    if (t % 6 < 0.05) held |= bit['weapon' + (1 + (Math.floor(t / 6) % 5))];
    if (t % 6 > 5.2 && t % 6 < 5.25) held |= bit.reload;
    if (my > 0) held |= bit.moveForward; else if (my < 0) held |= bit.moveBack;
    held |= mx > 0 ? bit.moveRight : bit.moveLeft;
    const len = Math.hypot(mx, my) || 1;
    out.move.x = mx / len; out.move.y = my / len;
    out.yaw = yaw; out.pitch = pitch;
    out.held = held >>> 0; out.pressed = (held & ~prev) >>> 0; out.released = (prev & ~held) >>> 0;
    prev = held;
    return true;
  });
  /** 拾取附近地上的武器與模組（與互動鍵走同一個函式）；背包滿了先分解一半。 */
  soak.pickUp = (max) => {
    const sp = sw.loot.spawner, bag = sw.loot.backpack;
    for (const g of [...sp.items]) {
      if (max <= 0) break;
      if (!g.item) continue;
      if (bag.count > bag.config.capacity - 3) soak.tidy(20);
      if (g.item.kind === 'module' ? sp.takeModule(g, g.item, false) : sp.takeWeapon(g, g.item, false)) { soak.picked++; max--; }
    }
  };
  /** 分解到只剩 keep 件。 */
  soak.tidy = (keep) => {
    const inv = sw.loot.inventory;
    for (const it of [...inv.items].slice(keep)) { inv.setLocked(it.uid, false); inv.setJunk(it.uid, true); }
    if (inv.junkItems().length > 0) inv.salvageJunk();
  };
  /** 補滿備彈（測試會連續射擊一小時）。 */
  soak.refill = () => { for (const id of Object.keys(sw.ammoPools.amounts)) sw.ammoPools.amounts[id] = sw.ammoPools.capacity(id); };
  soak.kill = (e) => {
    const info = { amount: 1e6, isCrit: false, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: -1 }, source: 'player', weaponId: 'soak', isKill: false, target: null, zone: 'body', kind: 'hitscan', shotId: 0, distance: 10, element: null, layer: null };
    e.getCenter(info.point);
    e.applyDamage(info);
  };
  return true;
})()`;

/** 錨點站：每個畫面開關一次。 */
const HUB_MENUS = `
  const open = async (name, fn, close) => {
    fn();
    await until(() => menu() === name, 4000, '開啟 ' + name);
    await wait(500);
    close();
    await until(() => sw.game.mode === 'playing', 4000, '關閉 ' + name);
    await wait(120);
  };
  await open('inventory', () => sw.openInventory(), () => sw.closeInventory(true));
  await open('skills', () => sw.progression.open(), () => sw.progression.close(true));
  for (const s of ['workshop', 'vendor', 'stash', 'terminal']) await open(s, () => sw.hub.openScreen(s), () => sw.hub.closeScreen(s, true));
  sw.game.pause('user');
  await until(() => menu() === 'pause', 4000, '暫停選單');
  sw.menu.open('settings');
  await wait(400);
  for (const tab of [...document.querySelectorAll('.sw-settings .sw-tab, .sw-tabs .sw-tab')].filter((e) => e.offsetWidth > 0)) { tab.click(); await wait(120); }
  sw.game.resume();
  await until(() => sw.game.mode === 'playing', 4000, '回到遊玩');
`;

const BIOMES = ['skyCity', 'coolantCore', 'forgeWorks', 'domeGarden'];
const KINDS = ['exterminate', 'uplink', 'cores', 'assassinate', 'boss'];

/** 一輪任務（從錨點站出發到回來）。 */
const mission = (biome, kind, difficulty) => `
  const soak = window.__soak;
  soak.stage = '任務終端';
  sw.hub.openScreen('terminal');
  await until(() => menu() === 'terminal', 4000, '任務終端');
  await wait(200);
  for (const sel of ['.sw-term-chip[data-biome="${biome}"]', '.sw-term-chip[data-kind="${kind}"]', '.sw-term-chip[data-difficulty="${difficulty}"]']) {
    const el = document.querySelector(sel);
    if (!el || el.disabled) throw new Error('選不到 ' + sel);
    el.click();
  }
  document.querySelector('[data-action="depart"]').click();
  soak.stage = '載入 ${biome}';
  await until(arrived, 90000, '抵達 ${biome}');
  const run = sw.missionFlow.flow.run;
  const rooms = run.mission.layout.rooms;
  const combat = run.plan.combatRooms.filter((r) => rooms[r]);
  // 戰鬥房間輪流：站到房間中央附近（檢查點優先），由任務流程自動開始遭遇戰，真的開火；時間快到時清掉剩下的敵人。
  const per = Math.max(8, ${combatSeconds} / Math.max(1, Math.min(3, combat.length)));
  for (const r of combat.slice(0, 3)) {
    soak.stage = '${biome} 戰鬥房間 ' + r;
    const b = rooms[r].bounds;
    const mid = { x: (b.min[0] + b.max[0]) / 2, y: b.min[1], z: (b.min[2] + b.max[2]) / 2 };
    const at = { ...mid };
    sw.nav.closestPoint(mid, at);
    sw.player.teleport({ x: at.x, y: at.y + 0.3, z: at.z }, sw.input.view.yaw, 0);
    soak.on = true;
    soak.refill();
    const end = performance.now() + per * 1000;
    let next = 0;
    while (performance.now() < end) {
      await wait(200);
      if (sw.player.position.y < b.min[1] - 6) sw.player.teleport({ x: at.x, y: at.y + 0.3, z: at.z }, 0, 0);
      // 命中率不高的武器也不會卡住波次：每 2.5 秒補一次擊毀，最後三分之一加快。
      const now = performance.now(), left = end - now;
      if (now > next) {
        next = now + (left < per * 330 ? 500 : 2500);
        const e = sw.enemies.enemies.find((x) => x.alive);
        if (e) soak.kill(e);
        soak.refill();
      }
    }
    soak.on = false;
    for (const e of [...sw.enemies.enemies]) if (e.alive) soak.kill(e);
    await wait(600);
    soak.pickUp(6);
  }
  soak.stage = '${biome} Boss';
  if (!run.gateOpen) sw.missionFlow.debugCompletePrimary();
  await until(() => run.gateOpen, 8000, '閘門打開');
  const g = run.plan.arena.geometry, cp = run.plan.arena.checkpoint;
  sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, 0, 0);
  await wait(300);
  const stand = { x: cp.pos[0] + (g.center[0] - cp.pos[0]) * 0.35, y: g.floorY + 0.1, z: cp.pos[2] + (g.center[1] - cp.pos[2]) * 0.35 };
  sw.player.teleport(stand, 0, 0);
  await until(() => run.bossActive && sw.boss.system.active, 12000, 'Boss 甦醒');
  await until(() => sw.boss.system.boss.state === 'fight', 15000, 'Boss 開場結束');
  soak.on = true;
  soak.refill();
  const bossEnd = performance.now() + ${bossSeconds} * 1000;
  while (performance.now() < bossEnd && sw.boss.system.active && sw.boss.system.boss.alive) {
    await wait(250);
    if (sw.player.position.y < g.floorY - 5) sw.player.teleport(stand, 0, 0);
  }
  soak.on = false;
  if (sw.boss.system.active && sw.boss.system.boss.alive) sw.boss.killBoss();
  const f = sw.missionFlow.flow;
  await until(() => f.state === 'extract', 20000, '撤離階段');
  await wait(1500);
  soak.pickUp(8);
  soak.stage = '${biome} 撤離';
  const e = run.plan.extract;
  const toExtract = () => sw.player.teleport({ x: e[0], y: e[1] + 0.1, z: e[2] }, 0, 0);
  toExtract();
  // 撤離要在範圍內站滿時間：被殘留的攻擊或機關推出去時走回來（真人也會），並記錄次數與位置。
  const extractEnd = performance.now() + 30000;
  while (!(sw.game.pauseReason === 'debrief' && menu() === 'debrief')) {
    const q = sw.player.position, off = Math.hypot(q.x - e[0], q.z - e[2]);
    if (performance.now() > extractEnd) throw new Error('逾時：結算畫面 ' + JSON.stringify({ state: f.state, mode: sw.game.mode, pause: sw.game.pauseReason, menu: menu(), progress: run.extractProgress, off: +off.toFixed(1), dy: +(q.y - e[1]).toFixed(1), alive: sw.health.alive, pushed: soak.pushed }));
    if (f.state === 'extract' && (off > 3 || Math.abs(q.y - e[1]) > 2.5)) {
      (soak.pushed ??= []).push('${biome} ' + off.toFixed(1) + '/' + (q.y - e[1]).toFixed(1));
      toExtract();
    }
    await wait(100);
  }
  await wait(800);
  document.querySelector('.sw-debrief-hub').click();
  soak.stage = '回到錨點站';
  await until(home, 90000, '回到錨點站');
  soak.stage = '錨點站';
  soak.tidy(24);
  await wait(300);
  return { picked: soak.picked, kills: soak.kills, waves: soak.waves, shots: soak.shots, pushed: (soak.pushed ?? []).splice(0) };
`;

const server = await serveDir(dist);
// 真實時間遊玩：保留垂直同步與幀率限制。
const browser = await launchBrowser({ browser: opt('browser', 'chrome'), width, height, flags: GPU_FLAGS.filter((f) => f !== '--disable-gpu-vsync' && f !== '--disable-frame-rate-limit') });
const t0 = Date.now();
const elapsed = () => (Date.now() - t0) / 60000;
const samples = [];
const timeline = [];
const cycles = [];
let failure = null;
try {
  const page = await browser.newPage(`${server.url}#debug&nolock`);
  await page.waitFor(`['ready','error'].includes(document.documentElement.dataset.swBoot)`, { timeout: 90000 });
  const errors = () => [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)].filter((t) => !IGNORED.some((re) => re.test(t)));
  if ((await page.evaluate(`document.documentElement.dataset.swBoot`)) !== 'ready') throw new Error(`啟動失敗：${errors().join('；')}`);
  await page.send('HeapProfiler.enable');
  await page.send('Performance.enable');
  const run = (body) => page.evaluate(`(async () => { ${WAIT} ${body} })()`);
  const sample = async (where) => {
    // GC 兩次：第一次釋放的物件可能還有終結器（FinalizationRegistry、GPU 資源的包裝物件）。
    await page.send('HeapProfiler.collectGarbage').catch(() => {});
    await page.send('HeapProfiler.collectGarbage').catch(() => {});
    const { metrics } = await page.send('Performance.getMetrics');
    const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
    const p = await page.evaluate(`(() => {
      const sw = window.__shardwake, i = sw.renderer.info, ls = sw.library.stats();
      let objects = 0;
      sw.scene.traverse(() => objects++);
      return { level: sw.levels.current?.id ?? null, stage: window.__soak?.stage ?? null, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs.length, materials: sw.library.all().length,
        textureMiB: +(ls.bytes / 1048576).toFixed(1), budgetMiB: ls.budgetMiB, within: ls.withinBudget, elements: document.querySelectorAll('*').length, panelElements: document.querySelectorAll('[class*="tp-"]').length, colliders: sw.physics.world.colliders.len(), bodies: sw.physics.world.bodies.len(), sceneObjects: objects,
        enemies: sw.enemies.count, ground: sw.loot.spawner.items.length, bag: sw.loot.backpack.count, audioLoops: sw.audio.loopHandles.length, saveKiB: +(sw.save.status.bytes / 1024).toFixed(1), audio: sw.audio.status };
    })()`);
    return { minute: +elapsed().toFixed(2), where, heapMiB: +(m.JSHeapUsedSize / 1048576).toFixed(2), domNodes: m.Nodes, listeners: m.JSEventListeners, audioNodes: m.AudioHandlers, documents: m.Documents, ...p };
  };

  await page.evaluate(INSTALL);
  await run(`
    sw.settings.update({ quality: ${JSON.stringify(quality)}, renderScale: 'auto', shadows: 'auto', bloom: 'auto' });
    sw.save.deleteSave();
    sw.endgame.progress.unlock(6);
    sw.panel.close();
    sw.menuActions.start();
    await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
    sw.health.config.invulnerable = true;
    sw.audio.unlock();
    // 固定的起始物品：之後每輪都整理回 24 件，錨點站的樣本才可以互相比較。
    for (let i = 0; i < 24; i++) sw.loot.takeWeapon(sw.loot.generate({ level: 12, seed: 4000 + i }), false);
    sw.loot.backpack.addCredits(20000);
    await wait(1500);
  `);
  const info = await page.evaluate(`(() => { const sw = window.__shardwake; const gl = sw.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return { gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '', size: [sw.viewport.width, sw.viewport.height], audio: sw.audio.status }; })()`);
  console.log(`GPU：${info.gpu}；${info.size.join(' × ')}、${quality} 畫質；音訊 ${JSON.stringify(info.audio)}；目標 ${minutes} 分鐘`);

  // 每分鐘一筆（任務進行中也記）。
  let ticking = true;
  let busy = false;
  const ticker = (async () => {
    while (ticking) {
      for (let i = 0; i < 60 && ticking; i++) await sleep(1000);
      if (!ticking || busy) continue;
      const s = await sample('timeline').catch(() => null);
      if (s) {
        timeline.push(s);
        console.log(`  ${s.minute.toFixed(1)} 分　${s.stage}：堆積 ${s.heapMiB} MiB、幾何 ${s.geometries}、貼圖 ${s.textures}（${s.textureMiB} MiB）、程式 ${s.programs}、碰撞體 ${s.colliders}、DOM ${s.domNodes}、監聽 ${s.listeners}、音訊 ${s.audioNodes}、敵人 ${s.enemies}`);
      }
    }
  })();
  try {
    for (let n = first; n === first || elapsed() < minutes; n++) {
      const biome = BIOMES[n % BIOMES.length];
      const kind = KINDS[n % KINDS.length];
      const difficulty = n % 6;
      const start = Date.now();
      await run(HUB_MENUS);
      const counts = await run(mission(biome, kind, difficulty));
      if (shotsDir && n < BIOMES.length) {
        mkdirSync(resolve(root, shotsDir), { recursive: true });
        writeFileSync(resolve(root, shotsDir, `soak-${n}-${biome}.png`), quantizePng(await page.screenshot(), 256));
      }
      busy = true;
      await sleep(1500);
      const s = { cycle: n, biome, kind, ...(await sample('hub')) };
      busy = false;
      samples.push(s);
      cycles.push({ n, biome, kind, difficulty, seconds: +((Date.now() - start) / 1000).toFixed(1), ...counts });
      console.log(`第 ${n + 1} 輪 ${biome}／${kind}（${cycles.at(-1).seconds} 秒，累計擊毀 ${counts.kills}、波次 ${counts.waves}、開火 ${counts.shots}、拾取 ${counts.picked}）→ 錨點站：堆積 ${s.heapMiB} MiB、幾何 ${s.geometries}、貼圖 ${s.textures}（${s.textureMiB}/${s.budgetMiB} MiB）、程式 ${s.programs}、碰撞體 ${s.colliders}、DOM ${s.domNodes}、監聽 ${s.listeners}、音訊 ${s.audioNodes}、物件 ${s.sceneObjects}`);
      if (counts.pushed.length > 0) console.log(`  撤離時被推出範圍 ${counts.pushed.length} 次（水平／垂直偏移 m）：${counts.pushed.slice(0, 6).join('、')}`);
      const errs = errors();
      if (errs.length > 0) throw new Error(`主控台錯誤：${errs.slice(0, 5).join('；')}`);
      if (!s.within) throw new Error(`程序貼圖超過預算 ${s.textureMiB} > ${s.budgetMiB} MiB`);
    }
  } catch (err) {
    failure = `${await page.evaluate(`window.__soak?.stage ?? ''`).catch(() => '頁面沒有回應')}：${err?.message ?? err}`;
    // 逾時常常是別的錯誤造成的（遊戲迴圈停止、WebGL 中斷）：一起記下來。
    const errs = errors();
    if (errs.length > 0) failure += `；主控台錯誤：${errs.slice(0, 5).join('；')}`;
    if (shotsDir) {
      mkdirSync(resolve(root, shotsDir), { recursive: true });
      await page.screenshot().then((b) => writeFileSync(resolve(root, shotsDir, 'soak-failure.png'), b)).catch(() => {});
    }
  }
  ticking = false;
  await ticker;
  const errs = errors();
  if (!failure && errs.length > 0) failure = `主控台錯誤：${errs.slice(0, 5).join('；')}`;
} catch (err) {
  failure = String(err?.message ?? err);
} finally {
  await browser.close();
  await server.close();
}

const result = analyze(samples, warmup);
const peak = (key) => Math.max(0, ...[...samples, ...timeline].map((s) => s[key] ?? 0));
console.log(`\n遊玩 ${elapsed().toFixed(1)} 分鐘、${samples.length} 輪；趨勢用 ${result.used} 筆錨點站樣本（前 ${warmup} 筆是暖機）`);
for (const [key, r] of Object.entries(result.report)) {
  console.log(`  ${r.growing ? '✘' : '✔'} ${key}：${r.first.toFixed(1)} → ${r.last.toFixed(1)}（容許 +${r.allowed.toFixed(1)}、τ ${r.tau.toFixed(2)}、每輪 ${r.slope >= 0 ? '+' : ''}${r.slope.toFixed(2)}；全程最高 ${peak(key).toFixed(1)}）`);
}
const code = failure || result.growing.length > 0 ? 1 : result.enough ? 0 : 2;
if (failure) console.log(`✘ 中斷：${failure}`);
if (result.growing.length > 0) console.log(`✘ 持續成長：${result.growing.join('、')}`);
if (code === 2) console.log('樣本太少，無法判斷趨勢（增加 --minutes 或減少 --combat）');
if (code === 0) console.log('✔ 沒有持續成長的指標、沒有主控台錯誤');
if (jsonOut) {
  const file = resolve(root, jsonOut);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ minutes: +elapsed().toFixed(2), quality, size: [width, height], combatSeconds, bossSeconds, warmup, limits: LIMITS, code, failure, growing: result.growing, trend: result.report, cycles, samples, timeline }, null, 1));
  console.log(`已寫入 ${file}`);
}
process.exit(code);

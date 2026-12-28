// 效能探針（M1-16，npm run perf）：用本機 Chrome／Edge 的 headless 模式開 dist/，在無人機戰區跑一段
// 「激烈戰鬥 + 高速移動」的腳本輸入（前進／橫移、連射、跳、Dash、滑鏟、輪流切 5 把槍，無人機開啟、無敵），量測：
//   1. rAF 驅動 N 秒：畫面間隔與每畫面 CPU 時間（game.frame）分布、Tracing 的 GC 次數與長任務、renderer.info 最大值。
//   2. 同步吞吐量：連跑 M 個畫面（每畫面 1 個 120 Hz 固定步），每畫面以 1 px readPixels 強制等 GPU 完成並強制版面計算，
//      得到 CPU + GPU 的 frame time 分布（不受 headless 的 rAF 節奏影響）；高／中／低畫質各一次。
//   3. 取樣式記憶體配置剖析：熱迴圈每畫面配置的位元組與前幾名配置來源。
// 用法：npm run build && npm run perf -- [--browser chrome|edge|firefox] [--seconds 30] [--frames 600] [--width 1920 --height 1080] [--json out.json]
//        [--drops 50]（M2-03：量測前在戰區起點前方放 N 把地面武器，光柱與光圈一起量）
//        [--enemies 30]（M3-01、M3-02：AI 測試區維持 N 個混合敵人（7 種正式敵人；加 --test-enemies 改用 M3-01 測試敵人）；被擊毀時補上，不掉落）
//        [--encounter siege --difficulty 3]（M3-03：在 AI 測試區跑遭遇戰（導演、生成預警、精英色環與名牌）；結束後以下一個種子重新開始，不掉落）
//        [--boss --difficulty 3]（M3-04：在 Boss 競技場跑守門者最激烈的狀態：第三階段 + 狂暴、Boss 不會死；
//          場地攻擊（雷射牆／地面電弧）與追蹤飛彈一結束就再施放，護衛照常召喚；玩家無敵、朝 Boss 連射）
//        [--hub]（M4-02：不帶 #training 啟動 → 在錨點站中央大廳跑同一段腳本（面向觀景窗、全息桌與窗外碎晶），沒有無人機）
//        [--room city-plaza]（M4-03：#room=<id> 啟動 → 在房間模組預覽（含晴空市區遠景、列車與環境音）的出生點跑同一段腳本；
//          可加 --encounter siege 在模組的生成點跑遭遇戰）
//        [--mission 1A2B-3C4D]（M4-04：#mission=<種子> 啟動 → 在生成的任務地圖入口跑同一段腳本（整張地圖都在場景裡）；
//          加 --encounter <id> 改到第一個大型（沒有就小型）戰鬥區的中央，用該房間的生成點跑遭遇戰；另外記錄生成時間與程序貼圖記憶體）
//        [--mission 1A2B-3C4D --objective uplink|boss --difficulty 3]（M4-05：用任務流程重新出發（任務終端同一條路徑，指定目標與難度）：
//          uplink = 在上傳信標啟動上傳防守，等到最後一波（強制精英）生成後才量測（上傳進度固定在一半，不會完成）；
//          boss = 走進 Boss 大門後的競技場，Boss 由任務流程開始，之後同 --boss：第三階段 + 狂暴、不會死、場地攻擊與飛彈一結束就再施放）
//        [--mission … --objective uplink|boss --difficulty 9 --delve 50]（M5-03：同上，但量深潛第 N 層（血量、傷害倍率與修飾詞照深潛規則））
//        [--mission … --biome coolantCore|forgeWorks|domeGarden]（M5-04：指定生態區，預設晴空市區；Boss 是該區自己的，攻擊依它目前階段的攻擊表輪流）
//        [--support]（M5-02：手雷連發（5 種輪流）+ 超載三種核心輪流生效，與 --enemies 30 一起用）
//        [--skills]（M7-07：每 1 秒放一個技能，五種手雷與三種超載輪流；與 --encounter siege 一起用 = 滿場戰鬥）
//        [--elements]（M7-17：以機槍的射速輪流用四種元素打全部敵人，與 --enemies 20 一起用）
//        [--vfx 20]（M7-06：玩家前方維持 N 個隨機的工具箱配方同時播放；結果多列預算、CPU 與各級數量）
//        [--quality ultra]（M7-02：第 1、3 段使用的畫質，預設 high）[--qualities ultra,high]（第 2 段輪流量的畫質，預設 high,medium,low）
//        [--dpr 1.5]（M7-02：模擬 devicePixelRatio；--width／--height 仍是 CSS 像素）
//        [--unlocked]（M7-02：解除幀率限制。預設跟隨螢幕更新（vsync），長任務以這個模式為準；解除限制時 GPU 佇列塞滿，
//          瀏覽器自己的停頓會被算成長任務，所以那個模式只看平均）
//        [--profile <資料夾>]（M5-08：指定並保留使用者設定檔；同一個資料夾跑第二次可量到有著色器快取的情況）
//        --browser firefox（M5-08）：沒有 Tracing 與 HeapProfiler，略過 GC、長任務與配置剖析。
// 不下載任何瀏覽器；只結束自己啟動的瀏覽器程序。
import { writeFileSync, existsSync } from 'node:fs';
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
const seconds = Number(opt('seconds', 30));
const syncFrames = Number(opt('frames', 600));
const skipSync = syncFrames <= 0;
const width = Number(opt('width', 1920));
const height = Number(opt('height', 1080));
const jsonOut = opt('json', null);
const dist = resolve(root, opt('dist', 'dist'));
const flag = (name) => args.includes(`--${name}`);
// 預設保留瀏覽器的幀率限制（--unlocked 解除）；--panel：量測時保留調參面板開啟（預設關閉，量玩家實際情況）。
const vsync = !flag('unlocked');
const quality = opt('quality', 'high');
const syncQualities = opt('qualities', 'high,medium,low').split(',').filter(Boolean);
const dpr = Number(opt('dpr', 1));
const BASE_SETTINGS = { quality, resolution: 'auto', targetFps: 'off', renderScale: 'auto', shadows: 'auto', bloom: 'auto' };
const keepPanel = flag('panel');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('找不到 dist/index.html，請先執行 npm run build');
  process.exit(1);
}

// 頁面端的戰鬥腳本：安裝輸入來源與量測鉤子（字串注入）。
const SCENARIO = String.raw`(() => {
  const sw = window.__shardwake;
  const B = (i) => 1 << i;
  const A = { fwd: B(0), back: B(1), left: B(2), right: B(3), jump: B(4), crouch: B(5), dash: B(7), fire: B(9), reload: B(11) };
  const W = [B(14), B(15), B(16), B(17), B(18)];
  let step = 0, prev = 0;
  const hz = () => sw.game.loop.config.hz;
  const source = (out) => {
    const t = step++ / hz();
    let held = A.fire;
    // 前進 2.5 s／後退 1 s 交替，橫移正弦；看向戰區中央左右擺動、略往上看無人機。
    const phase = t % 3.5;
    if (phase < 2.5) held |= A.fwd; else held |= A.back;
    const sx = Math.sin(t * 1.7);
    if (sx > 0.35) held |= A.right; else if (sx < -0.35) held |= A.left;
    if (t % 1.3 < 0.12) held |= A.jump;
    if (t % 2.7 < 0.05) held |= A.dash;
    if (t % 4.1 > 3.4) held |= A.crouch;
    const wi = Math.floor(t / 5) % 5;
    if (t % 5 < 0.05) held |= W[wi];
    if (t % 5 > 4.2 && t % 5 < 4.27) held |= A.reload;
    out.move.x = (held & A.right ? 1 : 0) - (held & A.left ? 1 : 0);
    out.move.y = (held & A.fwd ? 1 : 0) - (held & A.back ? 1 : 0);
    const len = Math.hypot(out.move.x, out.move.y);
    if (len > 1) { out.move.x /= len; out.move.y /= len; }
    out.yaw = (window.__perfYaw0 ?? 0) + Math.sin(t * 0.6) * 1.0;
    out.pitch = 0.18 + Math.sin(t * 1.1) * 0.12;
    out.held = held >>> 0;
    out.pressed = (held & ~prev) >>> 0;
    out.released = (prev & ~held) >>> 0;
    prev = held;
    return true;
  };
  sw.health.config.invulnerable = true;
  sw.settings.set('trainingDrones', true);
  const arena = sw.levels.current.data.zones.find((z) => z.id === 'arena');
  // M4-02：錨點站沒有無人機戰區 → 從中央大廳 (0, 0, 14) 面向觀景窗開始。
  // M4-03：房間模組預覽 → 從模組的出生點往內 3 m、面向模組內部開始。
  const room = sw.rooms && sw.rooms.current ? sw.rooms.current() : null;
  // M4-04：任務地圖 → 從入口的出生點開始。
  const mission = sw.missions && sw.missions.current ? sw.missions.current() : null;
  const roomSpawn = room ? room.spawnPoints[0] : mission ? mission.data.spawnPoints[0] : null;
  const sp = arena ? arena.spawn : roomSpawn ? { pos: [roomSpawn.pos[0], roomSpawn.pos[1], roomSpawn.pos[2] + 6] } : { pos: [0, 0, 20] };
  if (roomSpawn) window.__perfYaw0 = (roomSpawn.yaw * Math.PI) / 180;
  if (sw.game.mode === 'title') sw.game.start();
  sw.player.teleport({ x: sp.pos[0], y: sp.pos[1], z: sp.pos[2] - 6 }, window.__perfYaw0 ?? 0);
  sw.input.setFrameSource(source);
  // 量測鉤子：每畫面 CPU 時間（game.frame）、畫面間隔、renderer.info 最大值、特效數。
  const m = (window.__perf = { cpu: [], interval: [], calls: 0, triangles: 0, lastNow: 0, recording: false, steps: 0, fx: 0, spikes: [], long: [], startNow: 0 });
  const orig = sw.game.frame.bind(sw.game);
  sw.game.frame = (now) => {
    window.__perfVfxTick?.();
    const t0 = performance.now();
    orig(now);
    const t1 = performance.now();
    if (m.recording) {
      m.cpu.push(t1 - t0);
      if (t1 - t0 > 12 && m.spikes.length < 400) m.spikes.push({ ms: +(t1 - t0).toFixed(1), t: +(step / hz()).toFixed(2), weapon: sw.weapons.active?.id ?? null, programs: sw.renderer.info.programs.length, steps: sw.game.loop.lastSteps ?? null });
      if (m.lastNow) {
        m.interval.push(now - m.lastNow);
        if (now - m.lastNow > 45) m.long.push({ t: +((m.lastNow - m.startNow) / 1000).toFixed(2), ms: Math.round(now - m.lastNow) });
      } else m.startNow = now;
      const r = sw.renderer.info.render;
      if (r.calls > m.calls) m.calls = r.calls;
      if (r.triangles > m.triangles) m.triangles = r.triangles;
    }
    m.lastNow = now;
  };
  return { gpu: (() => { const gl = sw.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })(),
    size: [sw.viewport.width, sw.viewport.height], pixelRatio: sw.viewport.pixelRatio };
})()`;

// 同步吞吐量：每畫面 1 個固定步（now 每次加 1/hz 秒），readPixels 1 px 等 GPU，offsetHeight 強制樣式／版面。
const SYNC = (frames) => String.raw`(() => {
  const sw = window.__shardwake;
  const gl = sw.renderer.getContext();
  const px = new Uint8Array(4);
  const hz = sw.game.loop.config.hz;
  let now = performance.now();
  const times = [];
  let calls = 0, tris = 0;
  let enemySum = 0;
  for (let i = 0; i < ${frames}; i++) {
    if (window.__perfEnemyTopUp && i % 30 === 0) window.__perfEnemyTopUp();
    enemySum += sw.enemies ? sw.enemies.aliveCount : 0;
    now += 1000 / hz;
    const t0 = performance.now();
    sw.game.frame(now);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    void document.body.offsetHeight;
    times.push(performance.now() - t0);
    calls = Math.max(calls, sw.renderer.info.render.calls);
    tris = Math.max(tris, sw.renderer.info.render.triangles);
  }
  return { times, calls, tris, programs: sw.renderer.info.programs.length, geometries: sw.renderer.info.memory.geometries, textures: sw.renderer.info.memory.textures, enemies: +(enemySum / ${frames}).toFixed(1) };
})()`;

function stats(list) {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return { n: s.length, mean: +mean.toFixed(3), p50: +q(0.5).toFixed(3), p95: +q(0.95).toFixed(3), p99: +q(0.99).toFixed(3), max: +s[s.length - 1].toFixed(3) };
}

const server = await serveDir(dist);
const flags = vsync ? GPU_FLAGS.filter((f) => f !== '--disable-gpu-vsync' && f !== '--disable-frame-rate-limit') : GPU_FLAGS;
const cdp = browserName !== 'firefox';
const profile = opt('profile', null);
const browser = await launchBrowser({ browser: browserName, width, height, flags, userDataDir: profile ? resolve(root, profile) : undefined, prefs: { 'privacy.reduceTimerPrecision': false } });
const report = { browser: browserName, date: new Date().toISOString(), width, height, dpr, quality, vsync, panel: keepPanel };
try {
  const hubMode = flag('hub');
  const roomId = opt('room', null);
  const missionSeed = opt('mission', null);
  const biome = opt('biome', 'skyCity');
  report.level = roomId ? `room:${roomId}` : missionSeed ? `mission:${missionSeed}:${biome}` : hubMode ? 'hub' : 'training';
  const page = await browser.newPage(`${server.url}#debug&nolock${roomId ? `&room=${encodeURIComponent(roomId)}` : missionSeed ? `&mission=${encodeURIComponent(missionSeed)}&biome=${biome}` : hubMode ? '' : '&training'}`);
  await page.waitFor(`document.documentElement.dataset.swBoot === 'ready' || document.documentElement.dataset.swBoot === 'error'`, { timeout: 90000 });
  const boot = await page.evaluate(`document.documentElement.dataset.swBoot`);
  if (boot !== 'ready') throw new Error(`遊戲啟動失敗：${page.errors.join('\n')}`);
  if (dpr !== 1) await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  await page.evaluate(`window.__shardwake.settings.update(${JSON.stringify(BASE_SETTINGS)})`);
  await new Promise((r) => setTimeout(r, 1500));
  if (!keepPanel) await page.evaluate(`window.__shardwake.panel.close()`);
  Object.assign(report, await page.evaluate(SCENARIO));
  if (missionSeed) {
    report.mission = await page.evaluate(`(() => {
      const sw = window.__shardwake;
      const m = sw.missions.current();
      if (!m) return { error: '沒有進入任務地圖' };
      return { seed: m.seedText, rooms: m.layout.rooms.length, combat: m.layout.combatZones, branches: m.layout.branches.length, primitives: m.data.primitives.length, genMs: +m.ms.total.toFixed(1), nav: sw.nav.report ? { ok: sw.nav.report.ok, ms: Math.round(sw.nav.report.ms), tris: sw.nav.report.navTriangles } : null };
    })()`);
    console.log(`任務地圖：${JSON.stringify(report.mission)}`);
    if (report.mission.error) throw new Error(report.mission.error);
    if (opt('encounter', null)) {
      report.mission.encounterRoom = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        const m = sw.missions.current();
        const encs = m.content.encounters.filter((e) => m.layout.rooms[e.room].role === 'combat');
        const e = encs.find((x) => m.layout.rooms[x.room].kind === 'largeCombat') ?? encs[0];
        if (!e) return null;
        const r = m.layout.rooms[e.room];
        // 從房間入口內側的檢查點進去（房間中央可能是水池或雕塑），面向房間中央。
        const cp = m.data.checkpoints.find((c) => c.id === 'r' + e.room + '-cp-' + r.entryConnector);
        window.__perfYaw0 = Math.atan2(-(e.area.center[0] - cp.pos[0]), -(e.area.center[1] - cp.pos[2]));
        sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, window.__perfYaw0, 0);
        return { room: e.room, module: r.moduleId };
      })()`);
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  const objective = missionSeed ? opt('objective', null) : null;
  if (objective) {
    const difficulty = Number(opt('difficulty', 3));
    report.missionFlow = await page.evaluate(`(async () => {
      const sw = window.__shardwake;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const until = async (fn, ms) => { const end = performance.now() + ms; while (!fn()) { if (performance.now() > end) return false; await wait(50); } return true; };
      sw.ai.AI_CONFIG.lootDrops = false;
      sw.settings.set('trainingDrones', false);
      const mf = sw.missionFlow;
      const seed = sw.missions.current().seed;
        const delveLayer = ${Number(opt('delve', 0))};
        if (delveLayer > 1) {
          // 直接跳到第 N 層：找一個該層目標相同的下潛種子，從「完成第 N − 1 層」的選擇狀態繼續。
          const e = sw.endgame;
          e.progress.unlock(99);
          for (let s = 1; s < 500; s++) {
            const l = e.delve.start(s, ${difficulty});
            e.delve.current = { ...l, layer: delveLayer - 1 };
            e.delve.state = 'choice';
            if (e.delve.peekNext().selection.objective === ${JSON.stringify(objective)}) break;
          }
          mf.continueDelve();
        } else mf.depart(seed, { biome: ${JSON.stringify(biome)}, difficulty: ${difficulty}, objective: ${JSON.stringify(objective)}, modifiers: [] });
      if (!(await until(() => !sw.hub.flow.busy && mf.flow.state === 'active', 60000))) return { error: '任務沒有開始' };
      sw.health.config.invulnerable = true;
      if (sw.game.mode !== 'playing') sw.game.resume();
      const run = mf.flow.run;
        window.__perfDelve = sw.endgame.delve.current ? { layer: sw.endgame.delve.current.layer, modifiers: run.selection.modifiers } : null;
      if (${JSON.stringify(objective)} === 'uplink') {
        const up = run.plan.uplink;
        const b = run.mission.layout.rooms[up.room].bounds;
        const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
        window.__perfYaw0 = Math.atan2(-(cx - up.pos[0]), -(cz - up.pos[2]));
        sw.player.teleport({ x: up.pos[0], y: up.pos[1], z: up.pos[2] }, window.__perfYaw0, 0);
        await wait(300);
        if (!mf.flow.activateUplink()) return { error: '無法啟動上傳' };
        // 進度固定在一半（不會完成）；等到最後一波生成。
        const half = mf.config.uplink.duration / 2;
        window.__perfUplink = setInterval(() => { if (run.uplinkProgress > half) run.uplinkProgress = half; if (run.uplinkState === 'idle') mf.flow.activateUplink(); }, 100);
        let waves = 0;
        sw.bus.on('encounter:wave', (e) => { waves = Math.max(waves, e.index + 1); });
        const total = Math.round(mf.config.uplink.waves);
        await until(() => waves >= total, 120000);
        await wait(2000);
        const own = sw.enemies.enemies.filter((e) => e.alive);
        return { objective: 'uplink', delve: window.__perfDelve, difficulty: run.selection.difficulty, room: up.room, waves, alive: own.length, elites: own.filter((e) => e.isElite).length, budget: sw.encounters.encounters.plan?.budget ?? null };
      }
      // Boss：走進競技場，任務流程讓 Boss 甦醒。
      const g = run.plan.arena.geometry;
      const cp = run.plan.arena.checkpoint;
      const fx = cp.pos[0] + (g.center[0] - cp.pos[0]) * 0.4, fz = cp.pos[2] + (g.center[1] - cp.pos[2]) * 0.4;
      window.__perfYaw0 = Math.atan2(-(g.center[0] - fx), -(g.center[1] - fz));
      sw.player.teleport({ x: fx, y: g.floorY + 0.1, z: fz }, window.__perfYaw0, 0);
      const b = sw.boss;
      b.system.config.immortal = true;
      if (!(await until(() => run.bossActive && b.system.active, 10000))) return { error: 'Boss 沒有甦醒' };
      const sys = b.system;
      await until(() => sys.boss.state === 'fight', 8000);
      for (let i = 0; i < 2; i++) {
        sys.boss.forcePhaseClear();
        await until(() => sys.boss.state === 'fight' && sys.boss.phaseIndex === i + 1, 8000);
      }
      sys.boss.hull = sys.boss.maxHull * sys.def.enrage.hullFraction * 0.9;
      sys.boss.enraged = true;
      const m = (window.__perfBoss = { casts: 0, maxMissiles: 0, maxGuards: 0, lasers: 0, arcs: 0 });
      let alt = 0, shot = 0;
      // 這個 Boss 這個階段會用的攻擊（守門者：雷射牆與地面電弧輪流 + 追蹤飛彈）。
      const of = (channel) => sys.def.attacks.filter((a) => a.channel === channel && sys.def.phases[sys.boss.phaseIndex].attacks.some((x) => x.id === a.id)).map((a) => a.id);
      const field = of('field'), projectile = of('projectile');
      window.__perfBossTick = setInterval(() => {
        if (sys.state !== 'active' || sys.boss.state !== 'fight') return;
        const ch = sys.scheduler.channels;
        if (!ch.field.current && field.length) { b.castAttack(field[alt++ % field.length]); m.casts++; }
        if (!ch.projectile.current && projectile.length) { b.castAttack(projectile[shot++ % projectile.length]); m.casts++; }
        m.maxMissiles = Math.max(m.maxMissiles, sys.missiles.activeCount);
        m.maxGuards = Math.max(m.maxGuards, sys.guardsAlive);
        if (sys.lasers.busy) m.lasers++;
        if (sys.arcs.busy) m.arcs++;
      }, 100);
      return { objective: 'boss', difficulty: sys.difficulty, phase: sys.boss.phaseIndex, enraged: sys.boss.enraged };
    })()`);
    console.log(`任務流程：${JSON.stringify(report.missionFlow)}`);
    if (report.missionFlow.error) throw new Error(report.missionFlow.error);
    if (objective === 'boss') report.boss = { ...report.missionFlow };
  }
  const drops = Number(opt('drops', 0));
  if (drops > 0) {
    report.drops = await page.evaluate(`(() => {
      const sw = window.__shardwake;
      const sp = sw.loot.spawner;
      const p = sw.player.position;
      for (let i = 0; i < ${drops}; i++) {
        const item = sw.loot.generate({ level: 10, seed: 5000 + i });
        sp.spawnWeapon(item, { x: p.x + ((i % 10) - 4.5) * 1.6, y: p.y + 1, z: p.z - 9 - Math.floor(i / 10) * 2 });
      }
      return sp.weaponCount;
    })()`);
    console.log(`地面武器：${report.drops} 把`);
  }
  const vfxCount = Number(opt('vfx', 0));
  if (vfxCount > 0) {
    // 序列圖在背景生成，等好了再量。
    await page.waitFor(`window.__shardwake.vfx.textures.ready`, { timeout: 120000 });
    await page.evaluate(`(() => {
      const { vfx, camera, physics, player } = window.__shardwake;
      const ids = vfx.list().map((r) => r.id);
      const live = [];
      const rec = (window.__perfVfx = { maxLive: 0, maxCost: 0, level: 0, cpu: [], played: 0 });
      let seed = 7;
      const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      window.__perfVfxTick = () => {
        const now = vfx.time;
        for (let i = live.length - 1; i >= 0; i--) {
          if (now >= live[i].stopAt) live[i].h.stop();
          if (!live[i].h.alive) live.splice(i, 1);
        }
        while (live.length < ${vfxCount}) {
          const a = Math.atan2(-camera.matrixWorld.elements[8], -camera.matrixWorld.elements[10]) + (rand() - 0.5) * 1.6;
          const d = 5 + rand() * 18;
          const pos = { x: player.position.x + Math.sin(a) * d, y: player.position.y + 1, z: player.position.z + Math.cos(a) * d };
          pos.y = physics.raycast(pos, { x: 0, y: -1, z: 0 }, 20)?.point.y ?? player.position.y;
          const h = vfx.play(ids[Math.floor(rand() * ids.length)], { pos, radius: 3 + rand() * 3 });
          rec.played++;
          if (!h.alive) break;
          live.push({ h, stopAt: now + 1.5 + rand() * 2.5 });
        }
        rec.maxLive = Math.max(rec.maxLive, vfx.stats.live);
        rec.maxCost = Math.max(rec.maxCost, vfx.director.cost);
        rec.level = Math.max(rec.level, vfx.director.level);
        if (rec.cpu.length < 5000) rec.cpu.push(vfx.stats.cpuMs);
      };
    })()`);
  }
  const enemyCount = Number(opt('enemies', 0));
  if (enemyCount > 0) {
    report.enemies = await page.evaluate(`(() => {
      const sw = window.__shardwake;
      sw.ai.AI_CONFIG.lootDrops = false;
      sw.ai.AI_CONFIG.maxActive = Math.max(sw.ai.AI_CONFIG.maxActive, ${enemyCount});
      // M3-02：7 種正式敵人的混合（STRESS_MIX 輪流）；--test-enemies 改用 M3-01 的測試敵人。
      const spawnFn = ${args.includes('--test-enemies') ? 'false' : 'true'} && sw.ai.spawnRoster ? sw.ai.spawnRoster : sw.ai.spawnMixed;
      const made = spawnFn(${enemyCount});
      // 維持數量：被擊毀（屍體移除）後補上（rAF 量測用計時器，同步吞吐量每 30 畫面補一次）。
      window.__perfEnemyTopUp = () => {
        const n = ${enemyCount} - sw.enemies.count;
        if (n > 0) spawnFn(n);
      };
      window.__perfEnemies = setInterval(window.__perfEnemyTopUp, 250);
      return { requested: ${enemyCount}, spawned: made, nav: sw.nav.report };
    })()`);
    console.log(`敵人：${report.enemies.spawned}／${enemyCount}（導航網格 ${report.enemies.nav?.ms?.toFixed?.(0) ?? '?'} ms）`);
  }
  if (flag('support')) {
    // M5-02：每 0.4 s 投一枚手雷（5 種輪流；其中一半再多投一枚）、超載一結束就啟動下一種核心；每 5 s 把玩家放回敵人前方。
    report.support = await page.evaluate(`(() => {
      const sw = window.__shardwake;
      const { grenades: g, overdrive: o } = sw.support;
      const mods = sw.loot.backpack;
      const make = (slot, variant, i) => sw.gear.generateModule({ level: 10, seed: 900 + i, rarity: 'common', slot, variant });
      const bombs = ['frag', 'arc', 'singularity', 'sticky', 'cryo'].map((x, i) => make('grenade', x, i));
      const cores = ['timeslow', 'overclock', 'orbital'].map((x, i) => make('overdrive', x, i));
      let step = 0, core = 0;
      window.__perfSupport = { g: g.stats, o: o.stats };
      sw.game.addSystem({ name: 'perfSupport', order: 250, fixedUpdate() {
        step++;
        if (step % 600 === 1 && ${enemyCount} > 0) sw.player.teleport({ x: 50, y: 0, z: 3 }, 0);
        if (step % 48 === 0) { mods.setModule('grenade', bombs[(step / 48) % 5]); g.refill(); g.throwNow(); if (step % 96 === 0) g.throwExtra(0.5); }
        if (!o.active && step % 60 === 0) { mods.setModule('overdrive', cores[core++ % 3]); o.addCharge(1); if (!o.activate()) core += 2; }
      } });
      return { grenadesPerSecond: 3.75 };
    })()`);
    console.log('手雷連發 + 超載（M5-02）');
  }
  if (flag('skills')) {
    await page.evaluate(`(() => {
      const sw = window.__shardwake;
      const { grenades: g, overdrive: o } = sw.support;
      const list = ['frag', 'orbital', 'arc', 'cryo', 'timeslow', 'sticky', 'singularity', 'overclock'].map((variant, i) => {
        const slot = ['orbital', 'timeslow', 'overclock'].includes(variant) ? 'overdrive' : 'grenade';
        return { slot, item: sw.gear.generateModule({ level: 10, seed: 900 + i, rarity: 'common', slot, variant }) };
      });
      let step = 0;
      window.__perfSkills = { used: 0 };
      sw.game.addSystem({ name: 'perfSkills', order: 250, fixedUpdate() {
        if (step++ % 120 !== 60) return;
        const s = list[window.__perfSkills.used++ % list.length];
        sw.loot.backpack.setModule(s.slot, s.item);
        if (s.slot === 'grenade') { g.refill(); g.throwNow(); }
        else { o.cancel(); o.addCharge(1); o.activate(); }
      } });
    })()`);
    console.log('每秒一個技能（M7-07）');
  }
  if (flag('elements')) {
    // M7-17：機槍的射速（每秒 15 發）輪流用四種元素打每一個敵人，每一發都觸發狀態；敵人被擊毀後由 --enemies 補上。
    await page.evaluate(`(() => {
      const sw = window.__shardwake;
      const types = ['thermal', 'arc', 'corrosive', 'cryo'];
      const at = { x: 0, y: 0, z: 0 };
      let step = 0, shot = 0;
      window.__perfElements = { hits: 0, kills: 0 };
      sw.game.addSystem({ name: 'perfElements', order: 250, fixedUpdate() {
        if (step++ % 8 !== 0) return;
        const alive = sw.enemies.enemies.filter((e) => e.alive);
        if (!alive.length) return;
        const e = alive[shot % alive.length];
        const element = types[(shot + Math.floor(shot / alive.length)) % 4];
        shot++;
        e.getCenter(at);
        const amount = Math.max(6, (e.maxHull + e.defense.maxShield + e.defense.maxArmor) * 0.12);
        const d = { amount, isCrit: shot % 6 === 0, zone: 'body', kind: 'hitscan', element, layer: null, isKill: false, target: e, source: 'player', weaponId: 'perf', shotId: shot, distance: 10, point: { ...at }, normal: { x: 0, y: 0, z: 1 }, dir: { x: 0, y: 0, z: -1 } };
        const out = e.applyDamage(d);
        d.isKill = out.killed;
        d.amount = out.amount ?? amount;
        d.layer = out.layer ?? null;
        sw.bus.emit('combat:damage', d);
        sw.statusEffects.apply(e, element, amount, 1, 'player', 'perf', d.point, d.isKill);
        window.__perfElements.hits++;
        if (d.isKill) window.__perfElements.kills++;
      } });
    })()`);
    console.log('機槍加四種元素（M7-17）');
  }
  const encounterId = opt('encounter', null);
  if (encounterId) {
    const difficulty = Number(opt('difficulty', 3));
    report.encounter = await page.evaluate(`(() => {
      const sw = window.__shardwake;
      const enc = sw.encounters;
      sw.ai.AI_CONFIG.lootDrops = false;
      const def = enc.ENCOUNTERS.find((e) => e.id === ${JSON.stringify(encounterId)});
      if (!def) return { error: '找不到遭遇戰' };
      let seed = 1;
      const m = (window.__perfEncounter = { runs: 0, maxAlive: 0, maxElites: 0, maxPending: 0, sum: 0, samples: 0 });
      const begin = () => { const plan = enc.encounters.start(def, ${difficulty}, seed++); if (plan) m.runs++; return plan; };
      const plan = begin();
      sw.bus.on('encounter:end', () => setTimeout(begin, 500));
      window.__perfEncounterTick = setInterval(() => {
        const own = sw.enemies.enemies.filter((e) => e.alive && e.tag !== '');
        m.maxAlive = Math.max(m.maxAlive, own.length);
        m.maxElites = Math.max(m.maxElites, own.filter((e) => e.isElite).length);
        m.maxPending = Math.max(m.maxPending, enc.encounters.pending.length);
        m.sum += own.length;
        m.samples++;
      }, 250);
      return { id: def.id, difficulty: ${difficulty}, enemies: plan?.enemies ?? 0, elites: plan?.elites ?? 0 };
    })()`);
    console.log(`遭遇戰：${JSON.stringify(report.encounter)}`);
  }
  if (flag('boss')) {
    const difficulty = Number(opt('difficulty', 3));
    report.boss = await page.evaluate(`(async () => {
      const sw = window.__shardwake;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const b = sw.boss;
      sw.ai.AI_CONFIG.lootDrops = false;
      sw.settings.set('trainingDrones', false);
      b.system.config.immortal = true;
      window.__perfYaw0 = -Math.PI / 2;
      sw.player.teleport({ x: 108, y: 0, z: -62 }, -Math.PI / 2, 0);
      await wait(200);
      if (!b.start(${difficulty})) return { error: '無法開始' };
      const sys = b.system;
      let d = performance.now() + 8000;
      while (sys.boss.state !== 'fight' && performance.now() < d) await wait(50);
      // 直接進入第三階段並狂暴。
      for (let i = 0; i < 2; i++) {
        sys.boss.forcePhaseClear();
        d = performance.now() + 8000;
        while (!(sys.boss.state === 'fight' && sys.boss.phaseIndex === i + 1) && performance.now() < d) await wait(50);
      }
      sys.boss.hull = sys.boss.maxHull * sys.def.enrage.hullFraction * 0.9;
      sys.boss.enraged = true;
      const m = (window.__perfBoss = { casts: 0, maxMissiles: 0, maxGuards: 0, lasers: 0, arcs: 0 });
      let alt = 0, shot = 0;
      // 這個 Boss 這個階段會用的攻擊（守門者：雷射牆與地面電弧輪流 + 追蹤飛彈）。
      const of = (channel) => sys.def.attacks.filter((a) => a.channel === channel && sys.def.phases[sys.boss.phaseIndex].attacks.some((x) => x.id === a.id)).map((a) => a.id);
      const field = of('field'), projectile = of('projectile');
      window.__perfBossTick = setInterval(() => {
        if (sys.state !== 'active' || sys.boss.state !== 'fight') return;
        const ch = sys.scheduler.channels;
        if (!ch.field.current && field.length) { b.castAttack(field[alt++ % field.length]); m.casts++; }
        if (!ch.projectile.current && projectile.length) { b.castAttack(projectile[shot++ % projectile.length]); m.casts++; }
        m.maxMissiles = Math.max(m.maxMissiles, sys.missiles.activeCount);
        m.maxGuards = Math.max(m.maxGuards, sys.guardsAlive);
        if (sys.lasers.busy) m.lasers++;
        if (sys.arcs.busy) m.arcs++;
      }, 100);
      return { difficulty: ${difficulty}, phase: sys.boss.phaseIndex, enraged: sys.boss.enraged };
    })()`);
    console.log(`Boss：${JSON.stringify(report.boss)}`);
  }
  console.log(`GPU：${report.gpu}；畫面 ${report.size.join(' × ')}，像素比 ${report.pixelRatio}、${quality} 畫質、${vsync ? '跟隨螢幕更新' : '解除幀率限制（長任務不準，只看平均）'}`);
  report.textures = await page.evaluate(`(() => { const ls = window.__shardwake.library.stats(); return { MiB: +(ls.bytes / 1048576).toFixed(1), budgetMiB: ls.budgetMiB, within: ls.withinBudget, count: window.__shardwake.library.textures.size }; })()`);
  console.log(`程序貼圖：${report.textures.MiB} MiB／預算 ${report.textures.budgetMiB} MiB（${report.textures.count} 張）`);
  await new Promise((r) => setTimeout(r, 3000)); // 先打一陣子讓特效池與無人機進入穩態

  // 1. rAF 驅動 + Tracing（GC、長任務）。
  const traceEvents = [];
  const offTrace = page.on((msg) => {
    if (msg.method === 'Tracing.dataCollected') traceEvents.push(...msg.params.value);
  });
  const traceDone = new Promise((r) => page.on((msg) => msg.method === 'Tracing.tracingComplete' && r()));
  if (cdp) await page.send('Tracing.start', {
    traceConfig: { includedCategories: ['devtools.timeline', 'v8', 'disabled-by-default-v8.gc', 'toplevel'], recordMode: 'recordAsMuchAsPossible' },
    transferMode: 'ReportEvents',
  });
  const heapBefore = await page.evaluate(`performance.memory ? performance.memory.usedJSHeapSize : 0`);
  await page.evaluate(`window.__perf.recording = true; window.__perf.cpu.length = 0; window.__perf.interval.length = 0; window.__perf.long.length = 0; window.__perf.startNow = window.__perf.lastNow;`);
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const live = await page.evaluate(`(() => { const m = window.__perf; m.recording = false; return { cpu: m.cpu, interval: m.interval, calls: m.calls, triangles: m.triangles, spikes: m.spikes, long: m.long }; })()`);
  const heapAfter = await page.evaluate(`performance.memory ? performance.memory.usedJSHeapSize : 0`);
  if (cdp) {
    await page.send('Tracing.end');
    await traceDone;
  }
  offTrace();
  const gcNames = new Set(['MinorGC', 'MajorGC', 'V8.GC_SCAVENGER', 'V8.GC_MC_BACKGROUND_MARKING', 'V8.GCScavenger', 'V8.GCFinalizeMC', 'V8.GCIncrementalMarking']);
  const gc = { minor: 0, major: 0, totalMs: 0, maxMs: 0 };
  let longTasks = 0;
  let longestTask = 0;
  // 長任務在哪個執行緒（M7-02）：遊戲的主執行緒是 CrRendererMain；CrGpuMain 是瀏覽器送繪圖指令的執行緒，顯示卡忙不過來時會等在那裡。
  const threads = new Map();
  for (const e of traceEvents) if (e.ph === 'M' && e.name === 'thread_name') threads.set(`${e.pid}:${e.tid}`, e.args?.name);
  const longBy = {};
  for (const e of traceEvents) {
    if (e.ph !== 'X' && e.ph !== 'B') continue;
    const dur = (e.dur ?? 0) / 1000;
    if (e.name === 'MinorGC' || e.name === 'MajorGC') {
      if (e.name === 'MinorGC') gc.minor++;
      else gc.major++;
      gc.totalMs += dur;
      gc.maxMs = Math.max(gc.maxMs, dur);
    } else if (e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask') {
      if (e.tid !== undefined && dur > 50) {
        longTasks++;
        const name = threads.get(`${e.pid}:${e.tid}`) ?? '其他';
        longBy[name] = Math.max(longBy[name] ?? 0, +dur.toFixed(1));
      }
      longestTask = Math.max(longestTask, dur);
    }
  }
  void gcNames;
  // 最長的幾個主執行緒任務裡花最多時間的事件（查原因用）。
  const longDetail = traceEvents
    .filter((e) => e.ph === 'X' && /RunTask$/.test(e.name) && e.dur > 35000 && threads.get(`${e.pid}:${e.tid}`) === 'CrRendererMain')
    .sort((a, b) => b.dur - a.dur)
    .slice(0, 3)
    .map((t) => ({
      ms: +(t.dur / 1000).toFixed(1),
      inside: traceEvents
        .filter((e) => e !== t && e.ph === 'X' && e.pid === t.pid && e.tid === t.tid && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && e.dur > 3000)
        .sort((a, b) => b.dur - a.dur)
        .slice(0, 8)
        .map((e) => `${e.name} ${(e.dur / 1000).toFixed(1)}`),
    }));
  report.raf = {
    seconds,
    frames: live.cpu.length,
    fps: +(live.interval.length / (live.interval.reduce((a, b) => a + b, 0) / 1000)).toFixed(1),
    interval: stats(live.interval),
    cpu: stats(live.cpu),
    maxCalls: live.calls,
    maxTriangles: live.triangles,
    gc: { minor: gc.minor, major: gc.major, totalMs: +gc.totalMs.toFixed(1), maxMs: +gc.maxMs.toFixed(2) },
    longTasks,
    longBy,
    longDetail,
    longestTaskMs: +longestTask.toFixed(1),
    heapDeltaKiB: +((heapAfter - heapBefore) / 1024).toFixed(0),
  };
  if (longDetail.length) console.log('主執行緒最長的任務：', JSON.stringify(longDetail));
  report.raf.long = live.long; // 超過 45 ms 的畫面間隔（從開始錄製起的秒數）
  report.raf.spikes = live.spikes.length;
  report.raf.spikeSample = live.spikes.slice(0, 40);
  console.log('rAF：', JSON.stringify(report.raf));

  // 2. 取樣式配置剖析（含已被 GC 回收的物件）：熱迴圈每畫面配置量與前幾名來源。
  if (cdp) {
  await page.send('HeapProfiler.enable');
  await page.send('HeapProfiler.collectGarbage');
  await page.evaluate(`window.__perf.recording = true; window.__perf.cpu.length = 0;`);
  await page.send('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await new Promise((r) => setTimeout(r, 8000));
  const { profile } = await page.send('HeapProfiler.stopSampling');
  const allocFrames = await page.evaluate(`(() => { window.__perf.recording = false; return window.__perf.cpu.length; })()`);
  const bySite = new Map();
  let total = 0;
  const walk = (node) => {
    const self = node.selfSize;
    if (self > 0) {
      const cf = node.callFrame;
      const key = `${cf.functionName || '(匿名)'} ${cf.url.split('/').pop()}:${cf.lineNumber + 1}:${cf.columnNumber + 1}`;
      bySite.set(key, (bySite.get(key) ?? 0) + self);
      total += self;
    }
    for (const c of node.children) walk(c);
  };
  walk(profile.head);
  const perFrame = (v) => (allocFrames ? Math.round(v / allocFrames) : v);
  const sorted = [...bySite.entries()].sort((a, b) => b[1] - a[1]);
  // 依來源分組：遊戲程式（index-*.js）、three、rapier、tweakpane、瀏覽器內建（url 空白）。
  const groupOf = (site) => {
    const file = site.split(' ').pop() ?? '';
    if (file.startsWith('index-')) return 'game';
    if (file.startsWith('three-')) return 'three';
    if (file.startsWith('rapier-')) return 'rapier';
    if (file.startsWith('tweakpane')) return 'tweakpane';
    return 'native';
  };
  const byGroup = {};
  for (const [k, v] of sorted) byGroup[groupOf(k)] = (byGroup[groupOf(k)] ?? 0) + v;
  report.alloc = {
    frames: allocFrames,
    bytesPerFrame: perFrame(total),
    byGroup: Object.fromEntries(Object.entries(byGroup).map(([k, v]) => [k, perFrame(v)])),
    top: sorted.slice(0, 15).map(([k, v]) => ({ site: k, bytesPerFrame: perFrame(v) })),
    topGame: sorted.filter(([k]) => groupOf(k) === 'game').slice(0, 20).map(([k, v]) => ({ site: k, bytesPerFrame: perFrame(v) })),
  };
  console.log(`配置：每畫面約 ${report.alloc.bytesPerFrame} bytes（${allocFrames} 畫面）；分組 ${JSON.stringify(report.alloc.byGroup)}`);
  for (const t of report.alloc.top) console.log(`  ${String(t.bytesPerFrame).padStart(7)} B/畫面  ${t.site}`);
  console.log('  遊戲程式前幾名：');
  for (const t of report.alloc.topGame) console.log(`  ${String(t.bytesPerFrame).padStart(7)} B/畫面  ${t.site}`);
  }

  // 3. 同步吞吐量（高／中／低）。
  report.sync = {};
  for (const q of skipSync ? [] : syncQualities) {
    await page.evaluate(`window.__shardwake.settings.set('quality', '${q}')`);
    await new Promise((r) => setTimeout(r, 1500));
    // 等貼圖換好、著色器編譯完（M7-03）：這段期間畫面暫停，量到的會是空畫面。極致的貼圖約要 10 秒。
    await page.evaluate(`(async () => {
      const sw = window.__shardwake;
      const busy = () => sw.postfx.holdFrames || sw.library.textures.pendingCount > 0 || sw.renderFx?.pending;
      for (let quiet = 0, i = 0; quiet < 10 && i < 600; i++) {
        await new Promise((r) => setTimeout(r, 100));
        quiet = busy() ? 0 : quiet + 1;
      }
    })()`);
    await page.evaluate(SYNC(60)); // 暖機
    const r = await page.evaluate(SYNC(syncFrames));
    const st = stats(r.times);
    report.sync[q] = { ...st, fpsAtMean: +(1000 / st.mean).toFixed(0), calls: r.calls, triangles: r.tris, programs: r.programs, geometries: r.geometries, textures: r.textures, enemies: r.enemies };
    console.log(`同步 ${q}：`, JSON.stringify(report.sync[q]));
    if (vfxCount > 0) {
      const v = await page.evaluate(`(() => { const r = window.__perfVfx; window.__perfVfx = null; const out = { ...r, cpu: [...r.cpu] }; r.cpu.length = 0; r.maxLive = r.maxCost = r.level = r.played = 0; window.__perfVfx = r; return out; })()`);
      report.sync[q].vfx = { live: v.maxLive, played: v.played, cost: +v.maxCost.toFixed(2), level: v.level, cpu: stats(v.cpu) };
      console.log(`特效 ${q}：`, JSON.stringify(report.sync[q].vfx));
    }
  }
  // 4. 成本拆解（--matrix）：高畫質下個別關閉陰影／Bloom、降低渲染比例。
  if (flag('matrix') && !skipSync) {
    report.matrix = {};
    const cases = {
      'high': {},
      'high-noShadow': { shadows: 'off' },
      'high-noBloom': { bloom: 'off' },
      'high-scale0.85': { renderScale: '0.85' },
      'high-scale0.75': { renderScale: '0.75' },
    };
    for (const [name, o] of Object.entries(cases)) {
      await page.evaluate(`window.__shardwake.settings.update(${JSON.stringify({ ...BASE_SETTINGS, quality: 'high', ...o })})`);
      await new Promise((r) => setTimeout(r, 1500));
      await page.evaluate(SYNC(60));
      const r = await page.evaluate(SYNC(syncFrames));
      report.matrix[name] = { ...stats(r.times), calls: r.calls };
      console.log(`拆解 ${name}：`, JSON.stringify(report.matrix[name]));
    }
  }
  await page.evaluate(`window.__shardwake.settings.update(${JSON.stringify(BASE_SETTINGS)})`);
  if (report.encounter) {
    const m = await page.evaluate(`window.__perfEncounter`);
    report.encounter = { ...report.encounter, runs: m.runs, maxAlive: m.maxAlive, avgAlive: +(m.sum / Math.max(1, m.samples)).toFixed(1), maxElites: m.maxElites, maxPending: m.maxPending };
    console.log(`遭遇戰統計：${JSON.stringify(report.encounter)}`);
  }
  if (flag('elements')) console.log('元素命中：', JSON.stringify((report.elements = await page.evaluate(`window.__perfElements`))));
  if (report.boss) {
    const m = await page.evaluate(`({ ...window.__perfBoss, state: window.__shardwake.boss.system.state, phase: window.__shardwake.boss.system.boss.phaseIndex })`);
    report.boss = { ...report.boss, ...m };
    console.log(`Boss 統計：${JSON.stringify(report.boss)}`);
  }
  report.errors = page.errors;
  report.consoleErrors = page.console.filter((c) => c.type === 'error').map((c) => c.text);
  if (report.errors.length || report.consoleErrors.length) console.log('主控台錯誤：', report.errors, report.consoleErrors);
  await page.close();
} finally {
  await browser.close();
  await server.close();
}
if (jsonOut) writeFileSync(resolve(root, jsonOut), JSON.stringify(report, null, 2) + '\n');

// 固定視角群組 m7（M7-01，npm run look -- --group m7）：同一個分頁連續拍 32 個視角 × 三種版本（正常、灰階、無 HUD 與武器）。
//
// 可重現：啟動後停掉瀏覽器的動畫迴圈，畫面全部由腳本以固定的 1/60 s 推進；每個視角開始前重設亂數（Math.random）與
// 天空、材質、列車、全息桌、機關、預警的時鐘，所以同一份建置拍兩次的靜態視角幾乎逐像素相同，差異就是程式改動造成的。
// 灰階由正常版換算（相對亮度），無 HUD 版在同一個凍結的畫面再畫一次，都不重新載入。
// 檔名：<視角>.png、<視角>.gray.png、<視角>.clean.png，以及 index.json（每個視角的 draw call、三角形、程式數）。
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { diffPng, encodePng, sideBySide, toGray } from './images.mjs';
import { decodePng } from './png.mjs';
import { M7_BOSS_SEED, M7_DOC_VIEWS, M7_VIEWS } from './look-views-m7.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 頁面端：推進、取景、準備（字串注入；只用 __shardwake 的公開物件，M6 之後的建置都能跑）。 */
const PAGE = String.raw`(() => {
  const sw = window.__shardwake;
  const D = Math.PI / 180;
  sw.renderer.setAnimationLoop(null);
  const style = document.createElement('style');
  style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }';
  document.head.appendChild(style);
  Object.assign(sw.hub.flow.config, { fadeIn: 0, fadeOut: 0, minShow: 0 });
  // 固定的亂數（mulberry32）；每個視角重設。
  let seed = 1;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // 每畫面的推進不看真實時間。holdFrames：中間的畫面不送 GPU，只有最後幾個畫面真的畫。
  const run = (seconds, each) => {
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) {
      sw.postfx.holdFrames = i < n - 2;
      if (each) each(i / 60);
      sw.game.tick(1 / 60);
    }
    sw.postfx.holdFrames = false;
  };
  const def = (id) => sw.ai.ENEMY_ROSTER.find((d) => d.id === id);
  const SETUPS = {
    silhouette() {
      const ids = ['stinger', 'sentinel', 'hound', 'longsight'];
      for (const [z, xs] of [[-14, [-7, -4, 5.5, 8.5]], [12, [-7.5, -4.5, 6, 9]]])
        ids.forEach((id, i) => {
          const e = sw.enemies.spawn(def(id), { x: xs[i], y: id === 'stinger' ? 2.6 : 0, z }, { loot: false });
          if (e) e.yaw = Math.PI + (id === 'hound' ? 1.1 : 0.5);
        });
    },
    battle(v, feet) {
      sw.ai.AI_CONFIG.lootDrops = false;
      const f = { x: feet[0], z: feet[2] };
      const ids = ['sentinel', 'hound', 'bulwark', 'stinger', 'longsight', 'mite', 'stinger', 'sentinel', 'weaver', 'hound'];
      ids.forEach((id, i) => {
        const a = (30 - i * 7) * D;
        const r = 11 + (i % 3) * 6;
        sw.enemies.spawn(def(id), { x: f.x - Math.sin(a) * r, y: feet[1] + (id === 'stinger' ? 5 : 0.05), z: f.z - Math.cos(a) * r }, { loot: false });
      });
    },
    boss(v) {
      const m = sw.missions.current();
      const g = m.arena.geometry;
      const cp = m.arena.checkpoint;
      const k = 0.16;
      const x = cp.pos[0] + (g.center[0] - cp.pos[0]) * k;
      const z = cp.pos[2] + (g.center[1] - cp.pos[2]) * k;
      v.yaw = Math.atan2(-(g.center[0] - x), -(g.center[1] - z)) / D;
      v.feet = [x, g.floorY, z];
    },
  };
  let restore = null;
  window.__look = {
    async go(level, biome) {
      if (restore) restore();
      if (biome) sw.missions.debug.biome = biome;
      sw.game.loop.timeScale = 1;
      if (sw.game.mode !== 'playing') sw.game.start();
      const r = await sw.hub.travel(level);
      return r ? (r.ok ? 'ok' : 'error:' + r.error) : 'same';
    },
    place(v) {
      if (restore) restore();
      seed = 0x5eed;
      sw.sky.time = 40; sw.library.time = 40;
      if (sw.hub.decor) sw.hub.decor.settle ? sw.hub.decor.settle(40) : (sw.hub.decor.time = 40);
      if (sw.rooms && sw.rooms.biome) sw.rooms.biome.time = 40;
      // 機關的時鐘從載入關卡起算，載入期間的畫面數每次不同：固定下來，噴口、液壓機與平台才會停在同一個相位
      // （輸送帶的箭頭只影響外觀、差異 < 0.1%，沒有重設）。
      // 預警的閃爍看 EnemyManager.time（從開機起算的真實時間；差一兩個畫面就會剛好亮或暗）。
      sw.enemies.time = 40;
      const hz = sw.hazards;
      if (hz) {
        for (const h of [hz.vents, hz.forge, hz.movers]) if (h && 'clock' in h) h.clock = 0;
      }
      const saved = { ...sw.ai.AI_CONFIG };
      sw.enemies.clear(); sw.ballistics.clear(); sw.weaponFx.clear?.(); (sw.combatFx ?? sw.statusFx).clear();
      sw.settings.set('trainingDrones', false);
      sw.health.config.invulnerable = true;
      sw.game.loop.resetAccumulator();
      if (v.setup === 'boss') SETUPS.boss(v);
      let feet = v.feet;
      if (v.zone) feet = [...sw.levels.current.data.zones.find((z) => z.id === v.zone).spawn.pos];
      const yaw = (v.yaw ?? 0) * D, pitch = (v.pitch ?? 0) * D;
      sw.input.setFrameSource(null);
      sw.weapons.selectSlot(0);
      sw.player.teleport({ x: feet[0], y: feet[1], z: feet[2] }, yaw, pitch);
      sw.input.view.set(yaw, pitch);
      sw.game.loop.timeScale = v.hover ? 0 : 1;
      if (v.setup === 'boss') sw.boss.start(0);
      else if (v.setup) SETUPS[v.setup](v, feet);
      if (v.setup === 'battle') {
        // 邊打邊拍：連射、丟一枚手雷；停在手雷爆炸、敵人的預警與彈道都在畫面上的時刻。
        let step = 0, prev = 0;
        const hz = sw.game.loop.config.hz;
        const B = sw.actionBit;
        sw.input.setFrameSource((out) => {
          const t = step++ / hz;
          let held = t > 0.4 ? B.fire : 0;
          if (t > 0.9 && t < 1.1) held |= B.grenade;
          out.move.x = 0; out.move.y = 0;
          out.yaw = yaw; out.pitch = pitch + (t > 0.7 && t < 1.2 ? 0.06 : 0);
          out.held = held >>> 0; out.pressed = (held & ~prev) >>> 0; out.released = (prev & ~held) >>> 0;
          prev = held;
          return true;
        });
      }
      run(v.hover ? 0.1 : (v.seconds ?? 0.8));
      sw.game.loop.timeScale = 0;
      sw.input.setFrameSource(null);
      for (const w of sw.hud.widgets ?? []) w.queue?.clear?.();
      run(0.05);
      restore = () => {
        restore = null;
        if (sw.boss.system.active) sw.boss.stop();
        sw.enemies.clear(); sw.ballistics.clear();
        Object.assign(sw.ai.AI_CONFIG, saved);
        sw.input.setFrameSource(null);
        sw.game.loop.timeScale = 1;
      };
      const i = sw.renderer.info;
      return { calls: i.render.calls, triangles: i.render.triangles, programs: i.programs.length };
    },
    /** 無 HUD 與武器（同一個凍結的畫面）。 */
    clean(on) {
      sw.hud.setHidden('look', on);
      sw.viewmodel.enabled = !on;
      sw.stats?.setVisible?.(false);
      sw.game.tick(0);
    },
  };
  return true;
})()`;

/** 拍一輪；page 已載入 #debug&nolock&training。 */
export async function shootM7(page, { views, outDir, log = console.log }) {
  mkdirSync(outDir, { recursive: true });
  await page.evaluate(`(() => { const sw = __shardwake; sw.game.start(); sw.panel.close?.(); sw.settings.update({ quality: 'high', showFps: false }); return true; })()`);
  await sleep(800);
  await page.evaluate(PAGE);
  const shot = async () => {
    const r = await page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    return Buffer.from(r.data, 'base64');
  };
  const jobs = [];
  const rows = {};
  let current = 'training';
  // 依關卡排序（同一個關卡只載入一次）；輸出順序不影響檔名。
  const order = [...views].sort((a, b) => views.findIndex((x) => M7_VIEWS[x].level === M7_VIEWS[a].level) - views.findIndex((x) => M7_VIEWS[x].level === M7_VIEWS[b].level));
  for (const name of order) {
    const v = M7_VIEWS[name];
    const t0 = Date.now();
    if (v.level !== current) {
      const boss = v.level.startsWith('boss:') ? v.level.slice(5) : null;
      // 四個 Boss 場是同一個種子、不同生態區：關卡 id 相同，先回訓練場再出發。
      if (boss && current.startsWith('boss:')) await page.evaluate(`__look.go('training')`);
      const target = boss ? `mission:${M7_BOSS_SEED.replace('-', '').toLowerCase()}` : v.level;
      const r = await page.evaluate(`__look.go(${JSON.stringify(target)}, ${JSON.stringify(boss)})`);
      if (r.startsWith('error')) throw new Error(`切換到 ${v.level} 失敗：${r}`);
      current = v.level;
    }
    rows[name] = { title: v.title, level: v.level, dynamic: v.dynamic === true, ...(await page.evaluate(`__look.place(${JSON.stringify(v)})`)) };
    const normal = await shot();
    await page.evaluate(`(__look.clean(true), true)`);
    const clean = await shot();
    await page.evaluate(`(__look.clean(false), true)`);
    jobs.push(
      (async () => {
        const img = decodePng(normal);
        const [a, b, c] = await Promise.all([encodePng(img), encodePng(toGray(img)), encodePng(decodePng(clean))]);
        writeFileSync(resolve(outDir, `${name}.png`), a);
        writeFileSync(resolve(outDir, `${name}.gray.png`), b);
        writeFileSync(resolve(outDir, `${name}.clean.png`), c);
      })(),
    );
    log(`${name}（${v.title}）：${rows[name].calls} draw call、${rows[name].triangles} 三角形、${rows[name].programs} 程式、${Date.now() - t0} ms`);
  }
  await Promise.all(jobs);
  // 只重拍一部分時保留其他視角的紀錄。
  const file = resolve(outDir, 'index.json');
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  writeFileSync(file, JSON.stringify({ ...old, ...rows }, null, 2));
  return rows;
}

/** 比較兩個資料夾；回傳每個視角的差異，靜態視角的平均差 ≥ limit 時列為不合格。pairs 有給時輸出前後並排圖。 */
export async function compareM7(baseDir, nextDir, { views, limit = 0.005, pairsDir = null, log = console.log }) {
  const out = [];
  if (pairsDir) mkdirSync(pairsDir, { recursive: true });
  for (const name of views) {
    const row = { view: name, dynamic: M7_VIEWS[name].dynamic === true, ok: true };
    for (const kind of ['', '.clean']) {
      const a = resolve(baseDir, `${name}${kind}.png`);
      const b = resolve(nextDir, `${name}${kind}.png`);
      if (!existsSync(a) || !existsSync(b)) {
        row.ok = false;
        row.missing = true;
        continue;
      }
      const [pa, pb] = [readFileSync(a), readFileSync(b)];
      const d = diffPng(pa, pb);
      row[kind ? 'clean' : 'normal'] = d;
      if (!row.dynamic && d.mean >= limit) row.ok = false;
      if (pairsDir && !kind) writeFileSync(resolve(pairsDir, `${name}.png`), await encodePng(sideBySide(decodePng(pa), decodePng(pb))));
    }
    out.push(row);
    const f = (d) => (d ? `${(d.mean * 100).toFixed(3)}%（變動像素 ${(d.changed * 100).toFixed(2)}%）` : '缺檔');
    log(`${row.ok ? '✓' : '✗'} ${name}${row.dynamic ? '（動態，不計）' : ''}：平均差 ${f(row.normal)}；無 HUD ${f(row.clean)}`);
  }
  return out;
}

export { M7_DOC_VIEWS, M7_VIEWS };

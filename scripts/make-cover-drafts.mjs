// 封面候選（M5-08）：用封面模式（#cover，800 × 500、2 倍超取樣、同一套疊字）在目前的實際關卡取景，寫出 docs/screenshots/M5-08-cover-*.png。
// 不會改動 public/cover.png：要採用其中一張時，由使用者決定後再複製過去。
// 用法：npm run build && node scripts/make-cover-drafts.mjs [--out docs/screenshots] [--only plaza|boss] [--all]（--all：輸出每個場景的全部取景，挑選用）[--browser chrome|edge]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';
import { WAIT } from './lib/endgame-check.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const outDir = resolve(root, opt('out', 'docs/screenshots'));
const only = opt('only', null);
const all = args.includes('--all');
const dist = resolve(root, 'dist');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('找不到 dist/index.html，請先執行 npm run build');
  process.exit(1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 手上換成原型稀有度的武器（固定種子）。 */
const HOLD = (archetype, seed) => `sw.loot.takeWeapon(sw.loot.generate({ level: 30, seed: ${seed}, rarity: 'prototype', archetype: '${archetype}' }), true);`;

const SCENES = {
  // 晴空市區的天穹廣場：監序機從天上與地面逼近，地上是傳說與原型掉落的光柱。
  plaza: {
    pick: 0,
    setup: `
      await sw.rooms.travel('city-plaza');
      await until(() => !sw.hub.flow.busy, 60000, '抵達廣場');
      sw.ai.AI_CONFIG.lootDrops = false;
      sw.health.config.invulnerable = true;
      ${HOLD('assaultRifle', 77)}
      sw.player.teleport({ x: 0, y: 0, z: 22 }, 0, 0);
      await wait(1500);
      sw.ai.AI_CONFIG.enabled = false;
      const R = sw.ai.ENEMY_ROSTER;
      for (const [id, x, y, z] of [['stinger', -6, 6, 9], ['stinger', -2.5, 8, 5], ['stinger', 2, 6.5, 8], ['sentinel', -5, 0, 10], ['hound', -1.5, 0, 12], ['bulwark', 3, 0, 5]]) {
        const e = sw.enemies.spawn(R.find((d) => d.id === id), { x, y, z });
        if (e) e.yaw = 0;
      }
      [['legendary', -8, 9], ['prototype', 6.5, 8]].forEach(([rarity, x, z], i) => sw.loot.spawner.spawnWeapon(sw.loot.generate({ level: 20, seed: 910 + i, rarity }), { x, y: 0.8, z }, { eject: false, yaw: 0 }));
      await wait(2500);`,
    views: [[0, 0, 21, 0, 8], [4, 0, 24, 8, 12], [-4, 0, 22, -8, 10], [2, 5, 24, 4, 2]],
  },
  // 熔爐工區的 Boss「鑄核巨像」：熔珠齊射。
  boss: {
    pick: 0,
    setup: `
      await sw.hub.travel('hub');
      await until(() => !sw.hub.flow.busy && sw.levels.current.id === sw.hub.HUB_ID && sw.game.mode === 'playing', 60000, '錨點站');
      sw.ai.AI_CONFIG.lootDrops = false;
      sw.health.config.invulnerable = true;
      ${HOLD('beamGun', 31)}
      sw.hub.openScreen('terminal');
      await until(() => menu() === 'terminal', 4000, '任務終端');
      for (const sel of ['[data-biome="forgeWorks"]', '[data-kind="boss"]']) document.querySelector('.sw-term-chip' + sel).click();
      document.querySelector('[data-action="depart"]').click();
      await until(arrived, 90000, '抵達熔爐工區');
      const run = sw.missionFlow.flow.run;
      await until(() => run.gateOpen, 8000, '閘門打開');
      const g = run.plan.arena.geometry, cp = run.plan.arena.checkpoint;
      sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, 0, 0);
      await wait(300);
      const at = (k, side) => {
        const dx = g.center[0] - cp.pos[0], dz = g.center[1] - cp.pos[2], n = Math.hypot(dx, dz);
        const x = cp.pos[0] + dx * k - (dz / n) * side, z = cp.pos[2] + dz * k + (dx / n) * side;
        return [x, g.floorY + 0.05, z, (Math.atan2(-(g.center[0] - x), -(g.center[1] - z)) * 180) / Math.PI];
      };
      const p = at(0.4, 0);
      sw.player.teleport({ x: p[0], y: p[1], z: p[2] }, (p[3] * Math.PI) / 180, 0.1);
      await until(() => run.bossActive && sw.boss.system.active, 12000, 'Boss 甦醒');
      sw.boss.system.config.passive = true;
      await until(() => sw.boss.system.boss.state === 'fight', 15000, 'Boss 開場結束');
      window.__coverViews = [[...at(0.45, 0), 9], [...at(0.55, 5), 12], [...at(0.6, -5), 14], [...at(0.65, 0), 16]].map((v, i) => { v[3] += [0, 6, -4, 8][i]; return v; });
      sw.boss.castAttack('slagVolley');
      await wait(1300);`,
    views: null,
  },
};

const server = await serveDir(dist);
const flags = GPU_FLAGS.filter((f) => f !== '--disable-gpu-vsync' && f !== '--disable-frame-rate-limit');
const browser = await launchBrowser({ browser: opt('browser', 'chrome'), width: 1280, height: 800, flags });
let failed = false;
try {
  for (const [name, scene] of Object.entries(SCENES)) {
    if (only && only !== name) continue;
    const page = await browser.newPage(`${server.url}#cover&debug&nolock`);
    await page.waitFor(`document.documentElement.dataset.swCover === 'ready' || document.documentElement.dataset.swBoot === 'error'`, { timeout: 90000 });
    const run = (body) => page.evaluate(`(async () => { ${WAIT} ${body} })()`);
    await run(`sw.game.loop.timeScale = 1; ${scene.setup}`);
    const views = scene.views ?? (await page.evaluate('window.__coverViews'));
    for (const [i, [x, y, z, yaw, pitch]] of views.entries()) {
      if (!all && i !== scene.pick) continue;
      // 讓槍模與鏡頭穩定後凍結，再以封面模式的疊字輸出。
      await run(`const r = Math.PI / 180;
        sw.player.teleport({ x: ${x}, y: ${y}, z: ${z} }, ${yaw} * r, ${pitch} * r);
        sw.input.view.set(${yaw} * r, ${pitch} * r);
        await wait(${y > 1 ? 60 : 350});
        sw.game.loop.timeScale = 0;`);
      await sleep(200);
      const png = Buffer.from(String(await page.evaluate('window.__shardwakeCover.capture()')).split(',')[1], 'base64');
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      if (w !== 800 || h !== 500 || png.length > 5 * 1024 * 1024) throw new Error(`封面尺寸或大小不符：${w} × ${h}、${png.length} bytes`);
      mkdirSync(outDir, { recursive: true });
      const file = resolve(outDir, `M5-08-cover-${name}${all ? `-${i}` : ''}.png`);
      writeFileSync(file, png);
      console.log(`已寫入 ${file}（${(png.length / 1024).toFixed(1)} KiB）`);
      await run('sw.game.loop.timeScale = 1;');
    }
    const errors = [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)];
    if (errors.length) { failed = true; console.warn('主控台錯誤：', errors); }
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);

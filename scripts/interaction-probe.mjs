// 訓練場的第一輪切槍與開箱。使用 Chrome 原生鍵盤事件，除定位到寶箱前方外，不直接呼叫武器或開箱指令。
// node scripts/interaction-probe.mjs dist artifacts/preflight/interaction.json [--headed]
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';

const [dir, output] = process.argv.slice(2);
if (!dir || !output) throw new Error('請指定靜態成品目錄與輸出 JSON');
const flags = GPU_FLAGS.filter((f) => !/disable-gpu-vsync|disable-frame-rate-limit|autoplay-policy/.test(f));
const server = await serveDir(resolve(dir));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const report = { actions: [], failures: [] };
let browser;
try {
  browser = await launchBrowser({ flags, headless: !process.argv.includes('--headed') });
  const page = await browser.newPage(server.url + '#debug&nolock&training');
  await page.waitFor("document.documentElement.dataset.swBoot === 'ready'", { timeout: 90000 });
  const button = await page.evaluate(`(() => {
    __shardwake.panel.close();
    const rect = document.querySelector('.sw-btn-start').getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.send('Input.dispatchMouseEvent', { type, ...button, button: 'left', clickCount: 1 });
  }
  await page.waitFor("__shardwake.game.mode === 'playing' && __shardwake.audio.status === 'running'");
  await wait(1500);
  report.initial = await page.evaluate(`(() => {
    const s = __shardwake;
    const events = window.probeEvents = [];
    const play = s.audio.play;
    s.audio.play = function (id, ...args) {
      const ok = play.call(this, id, ...args);
      if (ok) events.push(id);
      return ok;
    };
    s.bus.on('chest:open', () => events.push('open'));
    return { quality: s.settings.get('quality'), slot: s.weapons.activeSlot, programs: s.renderer.info.programs.length };
  })()`);
  async function press(code, key, slot) {
    await page.evaluate(`(() => {
      const s = __shardwake, frames = [], events = window.probeEvents;
      events.length = 0;
      window.probeSample = new Promise((resolve) => {
        let last = 0, trusted = false;
        window.addEventListener('keydown', e => {
          trusted = e.isTrusted && e.code === '${code}';
          last = performance.now();
        }, { once: true, capture: true });
        function tick() {
          if (last) {
            const now = performance.now();
            frames.push(now - last);
            last = now;
          }
          if (frames.length < 60) return requestAnimationFrame(tick);
          resolve({ trusted, frames, maxMs: Math.max(...frames), over50: frames.filter(t => t > 50).length,
            slot: s.weapons.activeSlot, items: s.loot.spawner.items.length, events: events.slice(),
            programs: s.renderer.info.programs.length, audio: s.audio.status, unknown: s.audio.stats.unknown });
        }
        requestAnimationFrame(tick);
      });
      return true;
    })()`);
    const input = { key, code, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) };
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...input });
    await wait(75);
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...input });
    await page.waitFor("window.probeEvents.length > 0", { timeout: 4000 }).catch(() => {});
    const a = await page.evaluate('Promise.race([window.probeSample, new Promise(r => setTimeout(() => r(null), 5000))])');
    if (!a) throw new Error('未取得鍵盤事件或畫面停滯 ' + code);
    report.actions.push({ code, ...a });
    const ok = code === 'KeyE'
      ? a.events.filter(e => e === 'open').length === 1 && a.events.includes('chest.open') && a.items >= 3
      : a.slot === slot && a.events.includes('swap.out') && a.events.includes('swap.in');
    if (!a.trusted || !ok || a.audio !== 'running' || a.unknown || a.programs !== report.initial.programs) report.failures.push(code);
    console.log(code, a.slot, a.maxMs, a.over50, a.items, a.programs, a.events);
  }
  for (const slot of [1, 2, 3, 4, 0, 1]) await press('Digit' + (slot + 1), String(slot + 1), slot);
  await page.evaluate(`(async () => {
    const s = __shardwake, c = s.loot.chests.chests[1], [x, , z] = c.def.pos;
    s.player.teleport({ x: x - 2.3, y: 0.35, z }, -Math.PI / 2, 0);
    await new Promise(r => setTimeout(r, 300));
    const dx = x - s.player.position.x, dz = z - s.player.position.z;
    s.input.view.set(Math.atan2(-dx, -dz), Math.atan2(0.4 - s.player.position.y - s.player.state.eyeHeight, Math.hypot(dx, dz)));
    return true;
  })()`);
  await page.waitFor("__shardwake.loot.interaction.state.focused?.kind === 'chest'", { timeout: 5000 });
  await press('KeyE', 'e');
  report.errors = [...page.errors, ...page.console.filter(c => c.type === 'error')];
  if (report.failures.length || report.errors.length) process.exitCode = 1;
} catch (err) {
  report.failures.push(String(err));
  throw err;
} finally {
  writeFileSync(output, JSON.stringify(report, null, 2));
  await browser?.close();
  await server.close();
}

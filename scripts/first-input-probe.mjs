// 在全新 Chrome 測試標題操作、音訊解鎖與首次受擊。保留垂直同步及瀏覽器預設的自動播放政策。
// node scripts/first-input-probe.mjs dist artifacts/preflight/title [--headed]
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';

const [dir, output] = process.argv.slice(2);
if (!dir || !output) throw new Error('請指定靜態成品目錄與輸出檔名前綴');
const flags = GPU_FLAGS.filter((f) => !/disable-gpu-vsync|disable-frame-rate-limit|autoplay-policy/.test(f));
const server = await serveDir(resolve(dir));
try {
  for (const action of ['click', 'enter']) {
    const b = await launchBrowser({ flags, headless: !process.argv.includes('--headed') });
    try {
      const page = await b.newPage(server.url + '#debug&nolock');
      await page.waitFor("document.documentElement.dataset.swBoot === 'ready'", { timeout: 90000 });
      const point = await page.evaluate(`(() => {
        const s = window.__shardwake;
        s.panel.close();
        const button = document.querySelector('.sw-btn-start');
        button.focus();
        const r = button.getBoundingClientRect();
        const sample = window.sample = { before: s.audio.status, pending: s.library.textures.pendingCount };
        // 包住原方法，保留原有事件順序與瀏覽器手勢檢查。
        const unlock = s.audio.unlock;
        s.audio.unlock = function (...args) {
          const t = performance.now();
          try { return unlock.apply(this, args) }
          finally { sample.unlockMs ??= performance.now() - t }
        };
        button.addEventListener('click', (e) => { sample.trusted = e.isTrusted }, { capture: true });
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      if (action === 'click') {
        for (const type of ['mousePressed', 'mouseReleased']) {
          await page.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
        }
      } else {
        for (const type of ['keyDown', 'keyUp']) {
          await page.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' });
        }
      }
      await page.waitFor("!__shardwake.hud.root.hidden && __shardwake.audio.status === 'running'", { timeout: 8000 });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const data = await page.evaluate(`(async () => {
        const s = window.__shardwake, a = s.audio, bus = a.bus('sfx');
        const analyser = bus.context.createAnalyser();
        bus.connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const frames = [];
        let peak = 0, arc = 0;
        const start = a.stats.plays;
        try {
          await new Promise(requestAnimationFrame);
          let prev = performance.now();
          s.combatPanel.testHit('left', 12);
          for (let i = 0; i < 36; i++) {
            await new Promise(requestAnimationFrame);
            const now = performance.now();
            frames.push(now - prev);
            prev = now;
            analyser.getFloatTimeDomainData(samples);
            for (const v of samples) peak = Math.max(peak, Math.abs(v));
            for (const el of s.damageOverlay.root.querySelectorAll('.sw-dmgdir > i')) arc = Math.max(arc, Number(el.style.opacity));
          }
        } finally {
          bus.disconnect(analyser);
        }
        return { ...window.sample, after: a.status, plays: a.stats.plays - start, unknown: a.stats.unknown,
          peak, arc, frames, maxMs: Math.max(...frames), hud: s.hud.root.getBoundingClientRect().width };
      })()`);
      data.errors = page.errors;
      writeFileSync(output + '-' + action + '.json', JSON.stringify(data, null, 2));
      console.log(action, { ...data, frames: data.frames.length });
      if (!data.trusted || data.before !== 'locked' || data.after !== 'running' || data.pending !== 0 ||
          !(data.hud > 0 && data.peak > 0 && data.arc > 0 && data.plays > 0) || data.unknown || data.errors.length) {
        process.exitCode = 1;
      }
    } finally {
      await b.close();
    }
  }
} finally {
  server.close();
}

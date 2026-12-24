// 遺跡構件群組 ruins（M7-04，npm run look -- --group ruins）：在樣品間（#room=ruin-gallery）逐件拍四個角度，依類別拼成總表。
// 每一列一件、每一欄一個角度，左上角標出名稱與三角形數；近裁剪面移到構件前方，前排的東西不會擋住。
//   --views arch,column-2  只拍 id 開頭相符的（id = 種類-序號，--list 列出全部）
//   --qualities high       用哪一級畫質（只取第一個）
//   --calibrate            每個角度量受光表面的亮度（發光關掉、天空隱藏），超過 Bloom 閾值 70% 的列出來
//   --docs                 另外輸出文件用的精簡版：每件一個角度的兩張總表與四尊巨像（docs/screenshots/M7-04-*.png，256 色）
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { encodePng } from './images.mjs';
import { decodePng, quantizePng } from './png.mjs';

const FOV = 38;

const SETUP = String.raw`(() => {
  const sw = window.__shardwake;
  const D = Math.PI / 180;
  sw.renderer.setAnimationLoop(null);
  sw.hud.setHidden('look', true);
  sw.viewmodel.enabled = false;
  sw.stats?.setVisible?.(false);
  // 天空裡的懸浮結構離樣品間太近，會穿過巨像。
  sw.sky.structures.visible = false;
  if (sw.sky.windows) sw.sky.windows.visible = false;
  const tag = document.createElement('div');
  tag.style.cssText = 'position:fixed;left:6px;top:4px;z-index:9999;font:600 13px sans-serif;color:#fff;text-shadow:0 0 3px #000,0 0 3px #000;white-space:nowrap';
  document.body.appendChild(tag);
  sw.freeCam.enabled = true;
  sw.player.enabled = false;
  sw.input.view.set(0, 0);
  const near = sw.camera.near;
  window.__ruin = {
    shot(e, yaw, pitch, text, zoom) {
      tag.textContent = text;
      const r = (e.radius * 1.02 * (zoom ?? 1)) / Math.sin((FOV_DEG / 2) * D) / Math.min(1, sw.camera.aspect);
      const a = yaw * D, p = pitch * D;
      const [cx, cy, cz] = e.center;
      const x = cx + Math.sin(a) * Math.cos(p) * r, z = cz + Math.cos(a) * Math.cos(p) * r;
      const y = Math.max(0.6, cy + Math.sin(p) * r);
      const look = Math.atan2(cy - y, Math.hypot(cx - x, cz - z));
      sw.freeCam.teleport({ x, y: y - sw.freeCam.config.eyeHeight, z }, a, look);
      sw.input.view.set(a, look);
      sw.game.loop.timeScale = 0;
      for (let i = 0; i < 4; i++) sw.game.tick(1 / 60);
      sw.camera.fov = FOV_DEG;
      sw.camera.near = Math.max(near, r - e.radius * 2.1);
      sw.camera.updateProjectionMatrix();
      sw.postfx.draw(0);
      sw.postfx.draw(0);
      sw.camera.near = near;
      return sw.renderer.info.programs.length;
    },
  };
  return true;
})()`.replaceAll('FOV_DEG', String(FOV));

/** 把一排截圖拼成一張（每格同樣大小）。 */
function sheet(tiles, cols, w, h, gap = 2) {
  const rows = Math.ceil(tiles.length / cols);
  const W = cols * w + (cols - 1) * gap;
  const H = rows * h + (rows - 1) * gap;
  const rgba = new Uint8Array(W * H * 4).fill(40);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  tiles.forEach((t, i) => {
    const ox = (i % cols) * (w + gap);
    const oy = Math.floor(i / cols) * (h + gap);
    for (let y = 0; y < h; y++) rgba.set(t.rgba.subarray(y * w * 4, (y + 1) * w * 4), ((oy + y) * W + ox) * 4);
  });
  return { width: W, height: H, rgba };
}

const ANGLES = [
  [28, 8],
  [-48, 12],
  [152, 14],
  [20, 48],
];

export async function shootRuins({ dist, launch, serve, views, quality, outDir, docsDir, list = false, calibrate = false, tile = 260, log = console.log }) {
  const server = await serve(dist);
  const browser = await launch(tile);
  try {
    const page = await browser.newPage(`${server.url}#debug&nolock&room=ruin-gallery`, { viewport: { width: tile, height: tile } });
    await page.waitFor(`['ready','error'].includes(document.documentElement.dataset.swBoot)`, { timeout: 120000 });
    if ((await page.evaluate('document.documentElement.dataset.swBoot')) === 'error') throw new Error(`啟動失敗：${page.errors.join('\n')}`);
    const all = JSON.parse(await page.evaluate(`JSON.stringify(__shardwake.ruins.gallery.map(({ id, label, group, center, radius }) => ({ id, label, group, center, radius })))`));
    const entries = views.length > 0 ? all.filter((e) => views.some((v) => e.id === v || e.id.startsWith(`${v}-`) || e.group === v)) : all;
    if (entries.length === 0) throw new Error(`沒有符合的構件（可用：${all.map((e) => e.id).join('、')}）`);
    if (list) {
      for (const e of entries) log(`${e.id}\t${e.group}\t${e.label}`);
      return entries;
    }
    await page.evaluate(`(async () => { const sw = __shardwake; sw.game.start(); sw.panel.close?.(); sw.settings.update({ quality: '${quality}', showFps: false }); await sw.library.whenReady(); await sw.warmup('look'); return true; })()`);
    await page.evaluate(SETUP);
    const snap = async (e, yaw, pitch, text, zoom) => {
      const programs = await page.evaluate(`__ruin.shot(${JSON.stringify(e)}, ${yaw}, ${pitch}, ${JSON.stringify(text)}, ${zoom ?? 1})`);
      const r = await page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
      return { ...decodePng(Buffer.from(r.data, 'base64')), programs };
    };
    const programs = new Set();
    const lit = { max: 0, at: '', near: 0, nearAt: '' };
    if (!docsDir) {
      mkdirSync(outDir, { recursive: true });
      const groups = [...new Set(entries.map((e) => e.group))];
      for (const g of groups) {
        const tiles = [];
        for (const e of entries.filter((x) => x.group === g)) {
          for (const [yaw, pitch] of ANGLES) {
            const t = await snap(e, yaw, pitch, yaw === ANGLES[0][0] ? e.label : '');
            programs.add(t.programs);
            if (calibrate) {
              const m = await page.evaluate(`__shardwake.look.measure({ glow: 0, hideSky: true })`);
              if (m.max / m.threshold > lit.max) Object.assign(lit, { max: m.max / m.threshold, at: `${e.id}（${yaw}°）` });
              if (m.nearRatio > lit.near) Object.assign(lit, { near: m.nearRatio, nearAt: `${e.id}（${yaw}°）` });
            }
            tiles.push(t);
          }
        }
        // 兩件並排，總表不會太長。
        const cols = tiles.length > 16 ? 8 : 4;
        writeFileSync(resolve(outDir, `${g}.png`), await encodePng(sheet(tiles, cols, tile, tile)));
        log(`${g}：${tiles.length / 4} 件 → ${resolve(outDir, `${g}.png`)}`);
      }
    } else {
      mkdirSync(docsDir, { recursive: true });
      const save = async (name, tiles, cols) => {
        const png = quantizePng(await encodePng(sheet(tiles, cols, tile, tile)));
        writeFileSync(resolve(docsDir, `${name}.png`), png);
        log(`${name}.png：${(png.length / 1024).toFixed(0)} KB`);
      };
      const kit = entries.filter((e) => e.group !== 'colossus');
      const tiles = [];
      for (const e of kit) tiles.push(await snap(e, 28, 9, e.label));
      const half = Math.ceil(tiles.length / 2 / 9) * 9;
      if (tiles.length > 0) await save('M7-04-kit-1', tiles.slice(0, half), 9);
      if (tiles.length > half) await save('M7-04-kit-2', tiles.slice(half), 9);
      const col = entries.filter((e) => e.group === 'colossus');
      if (col.length > 0) {
        const size = 460;
        await page.send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });
        await new Promise((r) => setTimeout(r, 400));
        const big = [];
        for (const e of col.filter((x) => !x.label.includes('剪影級') && !x.label.includes('斷臂')).slice(0, 8)) big.push(await snap(e, 28, 5, e.label, e.label.includes('頭') ? 0.6 : 0.78));
        const png = quantizePng(await encodePng(sheet(big, 4, size, size)));
        writeFileSync(resolve(docsDir, 'M7-04-colossi.png'), png);
        log(`M7-04-colossi.png：${(png.length / 1024).toFixed(0)} KB`);
      }
    }
    if (calibrate) log(`受光表面最亮 = Bloom 閾值的 ${(lit.max * 100).toFixed(0)}%（${lit.at}）；超過 70% 的像素最多 ${(lit.near * 100).toFixed(3)}%${lit.nearAt ? `（${lit.nearAt}）` : ''}`);
    if (programs.size > 1) log(`⚠ 拍攝途中著色器程式數改變：${[...programs].join('、')}`);
    else if (programs.size === 1) log(`著色器程式數全程 ${[...programs][0]}`);
    if (page.errors.length > 0) throw new Error(`頁面錯誤：${page.errors.slice(0, 3).join('\n')}`);
    return entries;
  } finally {
    await browser.close();
    await server.close();
  }
}

// 逐房總表（M7-09，npm run look -- --group city29）：把一個生態區的每間房各拍四個固定視角，拼成一張總表。
//   --views plaza,coil     只拍這幾間（預設全部）
//   --angles entry,hero    只拍這幾個視角（預設四個；也決定總表一間佔幾格）
//   --mirror               拍鏡像版（視角自動左右對調）
//   --qualities high       用哪一級畫質（只取第一個）
//   --looks a:sunbeam,b    換色調檔或天候（sw.look.setProfile 的 id），每一個各出一張總表
//   --clean                藏起 HUD 與武器
//   --calibrate            量受光表面的亮度（發光關掉、天空隱藏），超過 Bloom 閾值 70% 的列出來；超過閾值時結束碼 1
//   --cols 8 --scale 0.25  總表的欄數與縮小比例；--shots 資料夾（預設 artifacts/rooms；逐張原圖加 --full）
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { encodePng } from './images.mjs';
import { decodePng } from './png.mjs';
import { ROOM_GROUPS, ROOM_VIEW_NAMES } from './look-views-rooms.mjs';

/** 把圖縮小成格子拼起來（面積平均）。 */
export function contactSheet(tiles, cols, scale) {
  const w = Math.round(tiles[0].width * scale);
  const h = Math.round(tiles[0].height * scale);
  const out = { width: w * cols, height: h * Math.ceil(tiles.length / cols), rgba: null };
  out.rgba = new Uint8Array(out.width * out.height * 4);
  const f = 1 / scale;
  tiles.forEach((t, k) => {
    const ox = (k % cols) * w;
    const oy = Math.floor(k / cols) * h;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = [0, 0, 0];
        let n = 0;
        for (let v = Math.floor(y * f); v < Math.min(t.height, Math.max(Math.floor(y * f) + 1, Math.floor((y + 1) * f))); v++)
          for (let u = Math.floor(x * f); u < Math.min(t.width, Math.max(Math.floor(x * f) + 1, Math.floor((x + 1) * f))); u++) {
            const i = (v * t.width + u) * 4;
            for (let j = 0; j < 3; j++) c[j] += t.rgba[i + j];
            n++;
          }
        const o = ((oy + y) * out.width + ox + x) * 4;
        for (let j = 0; j < 3; j++) out.rgba[o + j] = c[j] / n;
        out.rgba[o + 3] = 255;
      }
  });
  return out;
}

const PAGE = String.raw`(async () => {
  const sw = window.__shardwake;
  const D = Math.PI / 180;
  sw.game.start();
  sw.panel.close?.();
  sw.settings.update({ quality: QUALITY, showFps: false });
  Object.assign(sw.hub.flow.config, { fadeIn: 0, fadeOut: 0, minShow: 0 });
  sw.settings.set('trainingDrones', false);
  sw.health.config.invulnerable = true;
  // 時鐘固定，拍兩次的結果相同。
  const fix = () => {
    for (const s of [sw.sky, sw.library, sw.rooms?.biome, sw.rooms?.life, sw.vista]) if (s) s.time = 40;
  };
  window.__rooms = {
    async go(id) {
      sw.game.loop.timeScale = 1;
      const r = await sw.hub.travel('room:' + id);
      if (r && r.ok === false) throw new Error(id + '：' + JSON.stringify(r));
      await sw.library.whenReady();
      await sw.warmup('look');
      sw.renderFx?.capture?.();
      sw.renderer.setAnimationLoop(null);
    },
    async profile(id) {
      sw.look.setProfile(id);
      await sw.warmup('look');
      sw.renderFx?.capture?.();
    },
    view([x, y, z, yaw, pitch], clean) {
      fix();
      sw.hud.setHidden('look', clean);
      sw.viewmodel.enabled = !clean;
      sw.stats?.setVisible?.(false);
      sw.game.loop.timeScale = 1;
      sw.player.teleport({ x, y, z }, yaw * D, pitch * D);
      sw.input.view.set(yaw * D, pitch * D);
      for (let i = 0; i < 30; i++) {
        sw.postfx.holdFrames = i < 28;
        sw.game.tick(1 / 60);
      }
      sw.postfx.holdFrames = false;
      fix();
      sw.game.loop.timeScale = 0;
      sw.game.tick(1 / 60);
      sw.game.tick(1 / 60);
      const i = sw.renderer.info;
      return { calls: i.render.calls, triangles: i.render.triangles, programs: i.programs.length };
    },
  };
})()`;

export async function shootRooms({ group, dist, serve, launch, only, angles, mirror, quality, looks, clean, calibrate, cols, scale, full, outDir }) {
  const { prefix, rooms } = ROOM_GROUPS[group];
  const ids = only.length > 0 ? only : Object.keys(rooms);
  const names = angles.length > 0 ? angles : ROOM_VIEW_NAMES;
  const bad = [...ids.filter((r) => !rooms[r]), ...names.filter((n) => !ROOM_VIEW_NAMES.includes(n))];
  if (bad.length > 0) throw new Error(`未知的房間或視角：${bad.join('、')}（房間：${Object.keys(rooms).join('、')}；視角：${ROOM_VIEW_NAMES.join('、')}）`);
  mkdirSync(outDir, { recursive: true });
  const server = await serve(dist);
  const browser = await launch();
  const rows = [];
  try {
    const page = await browser.newPage(`${server.url}#debug&nolock&training`, { viewport: browser.viewport });
    await page.waitFor(`['ready','error'].includes(document.documentElement.dataset.swBoot)`, { timeout: 90000 });
    await page.evaluate(PAGE.replace('QUALITY', JSON.stringify(quality)));
    const sheets = new Map((looks.length > 0 ? looks : ['']).map((l) => [l, []]));
    for (const r of ids) {
      await page.evaluate(`__rooms.go(${JSON.stringify(`${prefix}${r}${mirror ? '~m' : ''}`)})`);
      for (const [look, tiles] of sheets) {
        if (look) await page.evaluate(`__rooms.profile(${JSON.stringify(look)})`);
        for (const n of names) {
          const [x, y, z, yaw, pitch] = rooms[r][n];
          const info = await page.evaluate(`__rooms.view(${JSON.stringify(mirror ? [-x, y, z, -yaw, pitch] : [x, y, z, yaw, pitch])}, ${clean})`);
          const row = { room: r, view: n, look, ...info };
          rows.push(row);
          const png = await page.screenshot();
          tiles.push(decodePng(png));
          if (full) writeFileSync(resolve(outDir, `${r}-${n}${look ? `.${look.replace(':', '-')}` : ''}.png`), png);
          if (calibrate) {
            const lit = await page.evaluate(`__shardwake.look.measure({ glow: 0, hideSky: true })`);
            Object.assign(row, { max: lit.max, near: lit.nearRatio, over: lit.overRatio });
          }
        }
      }
    }
    for (const [look, tiles] of sheets) writeFileSync(resolve(outDir, `${group}${mirror ? '-mirror' : ''}${look ? `.${look.replace(':', '-')}` : ''}.png`), await encodePng(contactSheet(tiles, cols || names.length, scale)));
    const errors = [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)].filter((t) => !/favicon/.test(t));
    const top = (k) => rows.reduce((a, b) => (b[k] > a[k] ? b : a));
    console.log(`${group}：${ids.length} 間 × ${names.length} 個視角 → ${outDir}；最多 ${top('calls').calls} 次繪製（${top('calls').room}）、${top('triangles').triangles} 個三角形（${top('triangles').room}）、程式 ${top('programs').programs}；主控台錯誤 ${errors.length}`);
    for (const e of errors) console.log(`  ${e}`);
    if (calibrate) {
      const hot = rows.filter((r) => r.near > 0);
      console.log(`受光表面最亮 ${top('max').max.toFixed(3)}（${top('max').room} ${top('max').view} ${top('max').look}）；有像素超過 Bloom 閾值 70% 的視角 ${hot.length} 個`);
      for (const r of hot) console.log(`  ${r.room} ${r.view} ${r.look}：最亮 ${r.max.toFixed(3)}，${(r.near * 100).toFixed(3)}%`);
      if (rows.some((r) => r.over > 0)) process.exitCode = 1;
    }
    if (errors.length > 0) process.exitCode = 1;
    writeFileSync(resolve(outDir, `${group}.json`), JSON.stringify(rows));
  } finally {
    await browser.close();
    await server.close();
  }
}

// 色調檔與亮度定標實測（M2-00，npm run look）：用本機 Chrome／Edge 的 headless 模式（實體 GPU）開 dist/ 的 #debug&nolock&training，
// 在代表性視角（出生區、跑牆長廊、靶場、無人機戰區、高塔頂、俯瞰、深坑；M4-02 起加上錨點站的中庭、觀景台、軍需官、全息桌、靶場；
// M4-03 起加上晴空市區的房間模組：入口、街道、噴泉、天穹廣場與高台、玻璃峽谷、環線車站、中庭垂直井、寶庫、空中俯瞰天際線）逐一：
//   1. 切換色調檔與畫質（--profiles、--qualities），傳送玩家並凍結模擬，畫幾個畫面後截圖（--shots 資料夾，可量化成 256 色）。
//   2. --calibrate：以定標監看（__shardwake.look.measure）讀回 HDR 緩衝，記錄「發光倍率 0 + 隱藏天空」與「正常」兩種情況下
//      超過 Bloom 閾值的像素比例與最亮值；任何受光表面超過閾值時列出。
//   3. 記錄 draw call、三角形與著色器程式數（全部視角、色調檔與畫質跑完後，程式數不應再增加）。
// 舊版（沒有 __shardwake.look）只截圖，用來拍改動前的對照圖。
// 用法：npm run build && npm run look -- [--browser chrome|edge] [--profiles daylight,night] [--qualities high,low]
//       [--views spawn,wallrun,...] [--shots 資料夾] [--prefix M2-00] [--quantize] [--calibrate] [--json out.json]
//       [--width 960 --height 540] [--dist dist]
// M7-01 固定視角：npm run look -- --group m7 [--views sky-combat,hub-atrium] [--shots artifacts/m7-now]（預設 1280 × 720，32 個視角 × 正常、灰階、無 HUD）
//   加 --compare artifacts/m7-base：拍完後與基準比較（靜態視角平均像素差 ≥ 0.5% 時結束碼 1；--limit 改門檻、--pairs 資料夾 輸出前後並排圖）。
//   只比較、不重拍：再加 --no-shoot。視角表在 lib/look-views-m7.mjs。
// M7-01 特效展示台：npm run look -- --vfx [--only 名稱,名稱] [--look forgeWorks] [--shots artifacts/vfx]
//   每個特效一張對照表（四個時間點 × 三種背景），另有灰階與色盲版本；--only 比對 id 的一部分（例如 grenade、boss.frostVein），
//   --look 換色調檔（daylight、skyCity、coolantCore、forgeWorks、domeGarden），--list 只列出名稱，--layers 只拍圖層總覽，--clear 只量八個技能的遮擋（準星 6°、0.5 s）。見 lib/look-vfx.mjs。
// M7-04 遺跡構件：npm run look -- --group ruins [--views arch,colossus-1] [--shots artifacts/ruins] [--docs] [--calibrate] [--list]：樣品間逐件四個角度的總表，見 lib/look-ruins.mjs。
// M7-09～M7-12 逐房總表：npm run look -- --group city29｜cool29｜forge29｜dome29 [--views plaza,coil] [--angles entry,hero] [--mirror] [--clean] [--looks 色調檔,…] [--calibrate]：29 間各四個視角，見 lib/look-rooms.mjs。
// 不下載任何瀏覽器；只結束自己啟動的瀏覽器與伺服器。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';
import { quantizePng } from './lib/png.mjs';
import { compareM7, M7_VIEWS, shootM7 } from './lib/look-m7.mjs';
import { shootRooms } from './lib/look-rooms.mjs';
import { shootRuins } from './lib/look-ruins.mjs';
import { ROOM_GROUPS } from './lib/look-views-rooms.mjs';
import { shootVfx } from './lib/look-vfx.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const browserName = opt('browser', 'chrome');
const group = opt('group', null);
if (group !== null && group !== 'm7' && group !== 'ruins' && !ROOM_GROUPS[group]) {
  console.error(`未知的視角群組「${group}」（可用：m7、ruins、${Object.keys(ROOM_GROUPS).join('、')}）`);
  process.exit(1);
}
const width = Number(opt('width', group ? 1280 : 960));
const height = Number(opt('height', group ? 720 : 540));
const dist = resolve(root, opt('dist', 'dist'));
const shotsDir = opt('shots', null);
const prefix = opt('prefix', 'look');
const quantize = flag('quantize');
const calibrate = flag('calibrate');
const jsonOut = opt('json', null);
const profiles = opt('profiles', '')
  .split(',')
  .filter(Boolean);
const qualities = opt('qualities', 'high').split(',').filter(Boolean);
// --tonemap agx|neutral：比較色調映射模式（會重新編譯合成著色器，只在比較時用）。
const tonemap = opt('tonemap', null);
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`找不到 ${dist}/index.html，請先執行 npm run build`);
  process.exit(1);
}

if (flag('vfx')) {
  await shootVfx({ dist, browserName, only: opt('only', ''), look: opt('look', null), outDir: resolve(root, opt('shots', 'artifacts/vfx')), list: flag('list'), layers: flag('layers'), clear: flag('clear') });
  process.exit(process.exitCode ?? 0);
}

if (group === 'ruins') {
  await shootRuins({
    dist,
    serve: serveDir,
    launch: (size) => launchBrowser({ browser: browserName, width: size, height: size, flags: GPU_FLAGS }),
    views: opt('views', '').split(',').filter(Boolean),
    quality: qualities[0],
    outDir: resolve(root, opt('shots', 'artifacts/ruins')),
    docsDir: flag('docs') ? resolve(root, 'docs/screenshots') : null,
    list: flag('list'),
    calibrate,
  });
  process.exit(process.exitCode ?? 0);
}

if (group && ROOM_GROUPS[group]) {
  const list = (name) => opt(name, '').split(',').filter(Boolean);
  await shootRooms({
    group,
    dist,
    serve: serveDir,
    launch: async () => Object.assign(await launchBrowser({ browser: browserName, width, height, flags: GPU_FLAGS }), { viewport: { width, height } }),
    only: list('views'),
    angles: list('angles'),
    looks: list('looks'),
    mirror: flag('mirror'),
    clean: flag('clean'),
    full: flag('full'),
    calibrate,
    quality: qualities[0],
    cols: Number(opt('cols', 8)),
    scale: Number(opt('scale', 0.2)),
    outDir: resolve(root, opt('shots', 'artifacts/rooms')),
  });
  process.exit(process.exitCode ?? 0);
}

if (group === 'm7') {
  await runM7();
  process.exit(process.exitCode ?? 0);
}

/** M7-01：固定視角群組（同一個分頁連續拍；灰階與無 HUD 版取自同一次載入）。 */
async function runM7() {
  const list = opt('views', Object.keys(M7_VIEWS).join(',')).split(',').filter(Boolean);
  const unknown = list.filter((v) => !M7_VIEWS[v]);
  if (unknown.length > 0) throw new Error(`未知的視角：${unknown.join('、')}（可用：${Object.keys(M7_VIEWS).join('、')}）`);
  const outDir = resolve(root, opt('shots', 'artifacts/m7-now'));
  const t0 = Date.now();
  if (!flag('no-shoot')) {
    const server = await serveDir(dist);
    const browser = await launchBrowser({ browser: browserName, width, height, flags: GPU_FLAGS });
    try {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`, { viewport: { width, height } });
      await page.waitFor(`['ready','error'].includes(document.documentElement.dataset.swBoot)`, { timeout: 90000 });
      if ((await page.evaluate(`document.documentElement.dataset.swBoot`)) !== 'ready') throw new Error(`啟動失敗：${page.errors.join('；')}`);
      const start = await page.evaluate(`__shardwake.renderer.info.programs.length`);
      const rows = await shootM7(page, { views: list, outDir });
      const end = await page.evaluate(`__shardwake.renderer.info.programs.length`);
      const errors = [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)].filter((t) => !/favicon/.test(t));
      console.log(`${Object.keys(rows).length} 個視角 × 3 → ${outDir}；${((Date.now() - t0) / 1000).toFixed(0)} 秒；著色器程式 ${start} → ${end}；主控台錯誤 ${errors.length}`);
      for (const e of errors) console.log(`  ${e}`);
      if (errors.length > 0) process.exitCode = 1;
    } finally {
      await browser.close();
      await server.close();
    }
  }
  const base = opt('compare', null);
  if (base) {
    const rows = await compareM7(resolve(root, base), outDir, { views: list, limit: Number(opt('limit', 0.005)), pairsDir: opt('pairs', null) && resolve(root, opt('pairs', null)) });
    const bad = rows.filter((r) => !r.ok);
    console.log(bad.length === 0 ? `與 ${base} 比較：${rows.filter((r) => !r.dynamic).length} 個靜態視角都在門檻內` : `與 ${base} 比較：${bad.length} 個視角超過門檻：${bad.map((r) => r.view).join('、')}`);
    if (bad.length > 0) process.exitCode = 1;
  }
}

/** 視角：zone = 用區域的出生點（可加 offset）；feet = 指定腳底位置。yaw／pitch 為度（yaw 0 = 朝 −z，往左為正）。freeze = 傳送前就凍結（空中視角）。 */
const VIEWS = {
  spawn: { zone: 'spawn', yaw: 0, pitch: 3 },
  wallrun: { zone: 'wallrun', yaw: 0, pitch: 2 },
  range: { zone: 'range', yaw: 0, pitch: 0 },
  arena: { zone: 'arena', yaw: 0, pitch: 9 },
  towertop: { zone: 'tower-top', yaw: -30, pitch: -6 },
  overview: { feet: [0, 42, 104], yaw: 0, pitch: -20, freeze: true },
  pit: { zone: 'zigzag', yaw: 0, pitch: -24 },
  // M4-01：近看地面與槍模（材質細節層、磨損；--views 指定時才跑）。
  closeup: { zone: 'spawn', yaw: 20, pitch: -38 },
  // 戰鬥回饋與特效（--views 指定時才跑）：script = [[開始 s, 結束 s, 動作…]]，跑完 settle 秒後凍結。
  fire: { zone: 'range', yaw: 0, pitch: -1, script: [[0, 0.5, 'fire']], settle: 0.55, fx: true },
  drones: { zone: 'arena', yaw: 0, pitch: 9, script: [[0, 1.4, 'fire']], settle: 1.45, fx: true, drones: true },
  explosion: { zone: 'arena', yaw: 0, pitch: -12, script: [[0, 0.05, 'weapon5'], [0.9, 1.0, 'fire']], settle: 1.3, fx: true },
  // M6-02：開鏡（靶場；五個預設欄位）。
  ads1: { zone: 'range', yaw: 0, pitch: -1, script: [[0, 0.05, 'weapon1'], [1.1, 9, 'ads']], settle: 1.8, fx: true },
  ads2: { zone: 'range', yaw: 0, pitch: -1, script: [[0, 0.05, 'weapon2'], [1.1, 9, 'ads']], settle: 1.8, fx: true },
  ads3: { zone: 'range', yaw: 0, pitch: -1, script: [[0, 0.05, 'weapon3'], [1.1, 9, 'ads']], settle: 1.8, fx: true },
  ads4: { zone: 'range', yaw: 0, pitch: -1, script: [[0, 0.05, 'weapon4'], [1.1, 9, 'ads']], settle: 1.8, fx: true },
  ads5: { zone: 'range', yaw: 0, pitch: -1, script: [[0, 0.05, 'weapon5'], [1.1, 9, 'ads']], settle: 1.8, fx: true },
  speed: { zone: 'spawn', yaw: 0, pitch: 0, speedLines: 1 },
  grapple: { zone: 'tower-top', anchor: 1, script: [[0, 0.6, 'grapple']], settle: 0.3, fx: true },
  // M4-02：錨點站（level: 'hub' → 先以場景切換流程換到錨點站；沒有指定 --profiles 時用關卡自己的「錨點站」色調檔）。
  hubatrium: { level: 'hub', feet: [0, 0, 27], yaw: 0, pitch: 5 },
  hubdeck: { level: 'hub', feet: [0, 0.9, -22], yaw: 0, pitch: 9 },
  hubvendor: { level: 'hub', feet: [-19, 0, -4], yaw: 90, pitch: 0 },
  hubholo: { level: 'hub', feet: [0, 5, -14], yaw: 180, pitch: -10 },
  hubrange: { level: 'hub', feet: [25, 0, 8], yaw: 0, pitch: 0 },
  // M4-03：晴空市區的房間模組（level: 'room:<id>' → 以場景切換流程載入模組預覽；沒有指定 --profiles 時用「晴空市區」色調檔）。
  cityentry: { level: 'room:city-entry', feet: [0, 1.5, 15], yaw: 0, pitch: 6 },
  citystreet: { level: 'room:city-street', feet: [-3, 0, 19], yaw: 0, pitch: 12 },
  cityfountain: { level: 'room:city-fountain', feet: [-3, 0, 13], yaw: 0, pitch: 4 },
  citymarket: { level: 'room:city-market', feet: [2, 0, 15], yaw: 0, pitch: 4 },
  cityplaza: { level: 'room:city-plaza', feet: [0, 0, 24], yaw: 0, pitch: 8 },
  cityplazaterrace: { level: 'room:city-plaza', feet: [-24, 6, 12], yaw: -55, pitch: -4 },
  citycanyon: { level: 'room:city-canyon', feet: [-6, 0, 29], yaw: 0, pitch: 7 },
  citystation: { level: 'room:city-station', feet: [20, 3, 10], yaw: 90, pitch: 3 },
  cityatrium: { level: 'room:city-atrium', feet: [-5, 0, 6], yaw: 30, pitch: 38 },
  cityvault: { level: 'room:city-vault', feet: [0, 0, 10], yaw: 0, pitch: 6 },
  cityantechamber: { level: 'room:city-antechamber', feet: [0, 0, 16], yaw: 0, pitch: 5 },
  cityskyline: { level: 'room:city-plaza', feet: [10, 30, 30], yaw: 20, pitch: -6, freeze: true },
  // M6-03：其他三個生態區（各取入口與戰鬥房）。
  coolentry: { level: 'room:cool-entry', feet: [0, 1.5, 15], yaw: 0, pitch: 6 },
  coolreactor: { level: 'room:cool-reactor', feet: [-14, 0, 20], yaw: 0, pitch: 8 },
  forgeentry: { level: 'room:forge-entry', feet: [0, 1.5, 15], yaw: 0, pitch: 6 },
  forgecrucible: { level: 'room:forge-crucible', feet: [0, 0, 24], yaw: 0, pitch: 8 },
  gardenentry: { level: 'room:dome-entry', feet: [0, 1.5, 15], yaw: 0, pitch: 6 },
  gardenplaza: { level: 'room:dome-court', feet: [0, 0, 11], yaw: 0, pitch: 8 },
  // 濕潤的池底與水面（反射太陽的最壞情況：第一版池底濕潤粗糙度 0.18 在發光 0 時最亮 3.4）。
  citypool: { level: 'room:city-plaza', feet: [-7, 0, 7], yaw: -45, pitch: -22 },
};
// M6-04：共用房型（四個生態區同一個骨架）：視角名稱 = 模組 id，例如 city-spire、dome-coil。
const SHARED_VIEWS = {
  hangar: { feet: [0, 3, 16], yaw: 0, pitch: -2 },
  overlook: { feet: [3, 6, 13], yaw: 8, pitch: -10 },
  colonnade: { feet: [-3, 0, 20], yaw: 0, pitch: 6 },
  cross: { feet: [2, 0, 13.5], yaw: 6, pitch: 9 },
  descent: { feet: [0, 9, 22], yaw: 0, pitch: -14 },
  mound: { feet: [5, 0, 16], yaw: 14, pitch: 8 },
  split: { feet: [-8, 0, 16], yaw: -18, pitch: 7 },
  stacks: { feet: [11, 0, 14], yaw: 35, pitch: 10 },
  theatre: { feet: [0, 3, 16], yaw: 0, pitch: -3 },
  spire: { feet: [3, 0, 26], yaw: 5, pitch: 14 },
  steps: { feet: [6, 0, 30], yaw: 8, pitch: 9 },
  islands: { feet: [0, 0, 20], yaw: 0, pitch: 9 },
  coil: { feet: [-11, 0, 12], yaw: -42, pitch: 32 },
  crypt: { feet: [-7, 0, 10], yaw: -34, pitch: 7 },
  hall: { feet: [0, 0, 22], yaw: 0, pitch: 5 },
};
for (const prefix of ['city', 'cool', 'forge', 'dome']) for (const [key, v] of Object.entries(SHARED_VIEWS)) VIEWS[`${prefix}-${key}`] = { level: `room:${prefix}-${key}`, ...v };
const CITY_VIEWS = ['cityentry', 'citystreet', 'cityfountain', 'cityplaza', 'cityplazaterrace', 'citypool', 'citycanyon', 'citystation', 'cityatrium', 'cityvault', 'cityskyline'];
const DEFAULT_VIEWS = ['spawn', 'wallrun', 'range', 'arena', 'towertop', 'overview', 'pit', 'hubatrium', 'hubdeck', 'hubvendor', 'hubholo', 'hubrange', ...CITY_VIEWS];
const views = opt('views', DEFAULT_VIEWS.join(','))
  .split(',')
  .filter((v) => VIEWS[v]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FLAGS = GPU_FLAGS.filter((f) => f !== '--disable-gpu-vsync' && f !== '--disable-frame-rate-limit');

const PLACE = (v) => String.raw`(() => {
  const sw = window.__shardwake;
  const v = ${JSON.stringify(v)};
  const D = Math.PI / 180;
  let feet = v.feet;
  if (v.zone) {
    const z = sw.levels.current.data.zones.find((z) => z.id === v.zone);
    feet = [z.spawn.pos[0], z.spawn.pos[1], z.spawn.pos[2]];
  }
  if (sw.game.mode !== 'playing') sw.game.start();
  sw.health.config.invulnerable = true;
  sw.game.loop.timeScale = v.freeze ? 0 : 1;
  let yaw = (v.yaw ?? 0) * D;
  let pitch = (v.pitch ?? 0) * D;
  if (v.anchor !== undefined) {
    // 看向第 n 個抓鉤錨點（塔頂）。
    const anchors = sw.levels.current.data.primitives.filter((p) => /^tower-.*-anchor$/.test(p.id ?? ''));
    const a = anchors[v.anchor % anchors.length];
    const eye = [feet[0], feet[1] + 1.6, feet[2]];
    const top = a.pos[1] + (a.size?.[1] ?? 2.5) * 0.5;
    const dx = a.pos[0] - eye[0], dy = top - eye[1], dz = a.pos[2] - eye[2];
    yaw = Math.atan2(-dx, -dz);
    pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }
  sw.player.teleport({ x: feet[0], y: feet[1], z: feet[2] }, yaw, pitch);
  sw.input.view.set(yaw, pitch);
  sw.input.setFrameSource(null);
  if (v.script) {
    const ACT = { grapple: 8, fire: 9, ads: 10, weapon1: 14, weapon2: 15, weapon3: 16, weapon4: 17, weapon5: 18 };
    let step = 0;
    let prev = 0;
    const hz = sw.game.loop.config.hz;
    sw.input.setFrameSource((out) => {
      const t = step++ / hz;
      let held = 0;
      for (const [t0, t1, ...acts] of v.script) if (t >= t0 && t < t1) for (const a of acts) held |= 1 << ACT[a];
      out.move.x = 0;
      out.move.y = 0;
      out.yaw = yaw;
      out.pitch = pitch;
      out.held = held >>> 0;
      out.pressed = (held & ~prev) >>> 0;
      out.released = (prev & ~held) >>> 0;
      prev = held;
      return true;
    });
  }
  return feet;
})()`;

const FRAMES = (n) => String.raw`(() => {
  const sw = window.__shardwake;
  let now = performance.now();
  for (let i = 0; i < ${n}; i++) { now += 1000 / 60; sw.game.frame(now); }
  const r = sw.renderer.info.render;
  return { calls: r.calls, triangles: r.triangles, programs: sw.renderer.info.programs.length };
})()`;

const results = [];
const server = await serveDir(dist);
const browser = await launchBrowser({ browser: browserName, width, height, flags: FLAGS });
try {
  const page = await browser.newPage(`${server.url}#debug&nolock&training`, { viewport: { width, height } });
  await page.waitFor(`['ready','error'].includes(document.documentElement.dataset.swBoot)`, { timeout: 90000 });
  if ((await page.evaluate(`document.documentElement.dataset.swBoot`)) !== 'ready') throw new Error(`啟動失敗：${page.errors.join('；')}`);
  const hasLook = await page.evaluate(`!!window.__shardwake.look`);
  const gpu = await page.evaluate(`(() => { const gl = __shardwake.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; })()`);
  console.log(`${browserName}・${gpu}・${width} × ${height}・色調檔 API ${hasLook ? '有' : '無（舊版，只截圖）'}`);
  await page.evaluate(`(() => { const sw = __shardwake; sw.game.start(); sw.panel.close?.(); return true; })()`);
  await sleep(500);
  if (tonemap && hasLook) {
    await page.evaluate(`(() => { const p = __shardwake.postfx; p.config.toneMapping = ${JSON.stringify(tonemap)}; p.applyConfig(); return true; })()`);
    await sleep(800);
  }
  const startPrograms = await page.evaluate(`__shardwake.renderer.info.programs.length`);
  const profileList = hasLook && profiles.length > 0 ? profiles : [null];
  for (const quality of qualities) {
    await page.evaluate(`__shardwake.settings.set('quality', ${JSON.stringify(quality)})`);
    await sleep(1500);
    for (const profile of profileList) {
      if (profile) {
        await page.evaluate(`__shardwake.look.setProfile(${JSON.stringify(profile)})`);
        await sleep(400);
      }
      for (const name of views) {
        const v = VIEWS[name];
        // M4-02：視角屬於另一個關卡時先切換（訓練場 ↔ 錨點站；M4-03 起加上房間模組 'room:<id>'），切換後重新套用指定的色調檔。
        const target = v.level ?? 'training';
        const want = target === 'hub' ? 'anchor-station' : target.startsWith('room:') ? target.slice(5) : 'training-ground';
        if (hasLook && (await page.evaluate(`!!__shardwake.hub && __shardwake.levels.current.id !== ${JSON.stringify(want)}`))) {
          const r = await page.evaluate(`(async () => { const sw = __shardwake; sw.game.loop.timeScale = 1; if (sw.game.mode !== 'playing') sw.game.start(); const r = await sw.hub.travel(${JSON.stringify(target)}); return r ? r.ok : null; })()`);
          if (r === false) throw new Error(`切換到 ${want} 失敗`);
          if (profile) await page.evaluate(`__shardwake.look.setProfile(${JSON.stringify(profile)})`);
          await sleep(600);
        }
        if (v.drones) await page.evaluate(`(__shardwake.settings.set('trainingDrones', true), true)`);
        await page.evaluate(PLACE(v));
        await sleep(v.freeze ? 100 : v.settle ? v.settle * 1000 : 900);
        await page.evaluate(`(__shardwake.game.loop.timeScale = 0, true)`);
        if (v.speedLines) await page.evaluate(`(__shardwake.speedLines.intensity = ${v.speedLines}, true)`);
        const info = await page.evaluate(FRAMES(4));
        const label = [prefix, profile, quality !== 'high' || qualities.length > 1 ? quality : null, name].filter(Boolean).join('-');
        const row = { label, view: name, profile, quality, ...info };
        if (shotsDir) {
          const png = await page.screenshot();
          const out = quantize ? quantizePng(png) : png;
          mkdirSync(resolve(root, shotsDir), { recursive: true });
          writeFileSync(resolve(root, shotsDir, `${label.replaceAll(":", "_")}.png`), out);
          row.shotKB = Math.round(out.length / 1024);
        }
        if (calibrate && hasLook) {
          row.lit = await page.evaluate(`__shardwake.look.measure({ glow: 0, hideSky: true })`);
          row.full = await page.evaluate(`__shardwake.look.measure({})`);
          await page.evaluate(FRAMES(1));
        }
        results.push(row);
        const cal = row.lit
          ? `；受光 > 閾值 ${(row.lit.overRatio * 100).toFixed(3)}%（> 70% ${(row.lit.nearRatio * 100).toFixed(2)}%、最亮 ${row.lit.max.toFixed(3)} @${row.lit.maxX},${row.lit.maxY}）；正常 ${(row.full.overRatio * 100).toFixed(2)}%（最亮 ${row.full.max.toFixed(2)}）`
          : '';
        console.log(`${label}：${info.calls} draw call、${info.triangles} 三角形、${info.programs} 程式${cal}`);
        await page.evaluate(`(() => { const sw = __shardwake; sw.input.setFrameSource(null); sw.speedLines.intensity = 0; sw.weapons.selectSlot(0); sw.game.loop.timeScale = 1; return true; })()`);
      }
    }
  }
  // 全部跑完後再巡視一次（同畫質、同色調檔），程式數不應再增加。
  const endPrograms = await page.evaluate(`__shardwake.renderer.info.programs.length`);
  const errors = [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)].filter((t) => !/favicon/.test(t));
  const summary = { browser: browserName, gpu, width, height, startPrograms, endPrograms, errors, results };
  console.log(`著色器程式：開始 ${startPrograms} → 結束 ${endPrograms}；主控台錯誤 ${errors.length}`);
  if (jsonOut) writeFileSync(resolve(root, jsonOut), JSON.stringify(summary, null, 2));
  await page.close();
} finally {
  await browser.close();
  server.close();
}

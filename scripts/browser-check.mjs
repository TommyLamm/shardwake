// 瀏覽器煙霧測試（M1-16，npm run check:browser）：用本機 Chrome／Edge 的 headless 模式（實體 GPU）實測 dist/：
// （M4-02 起預設啟動到錨點站；訓練場的情境一律用 #debug&nolock&training 開啟。）
//   boot        直接開遊戲：載入完成、開始遊玩、HUD 顯示、主控台沒有錯誤。
//   loot        M2-01：生成 9 種原型（含 4 種新原型與 PULSE 過熱式）裝備後開火；過熱式顯示熱量條；切換後著色器程式數不增加。
//               有 --shots 時存下 4 種新原型的遊戲內畫面 M2-01-ingame-*.png。
//   elements    M2-02：靶場的防禦層假人：電弧打護盾、腐蝕打裝甲、熱能燃燒、冷凍凍結；打穿防禦層、套用狀態、元素傷害數字；
//               著色器程式數不增加。有 --shots 時存下 M2-02-*.png。
//   drops       M2-03：地上 50 個掉落物的 draw call 增量（≤ 10）與著色器程式數不變、靜止後沒有掉出地圖或卡進牆裡、
//               準星指向武器顯示物品卡與提示、點按 E 放入背包、長按 E 裝備、寶箱掉落、彈藥盒補充備彈池。
//               有 --shots 時存下 6 種稀有度在白牆／天空／地板前、物品卡、寶箱、50 個掉落物的 M2-03-*.png。
//   save        M2-04：點按 E 放入背包、長按 E 裝備、撿晶幣後暫停（立即存檔）→ 重新整理：背包、武器欄、晶幣、備彈完全一致；
//               設定頁「存檔」顯示已存檔；主存檔被截斷後重新整理改用備份；刪除存檔後回到原型武器。
//   inventory   M2-05：拾取 → 物品卡按住比較鍵的詳細數值 → 開背包（暫停、選單根畫面 inventory）→ 點格子比較、按住比較鍵看擊殺時間
//               → 雙擊裝備 → 鎖定、右鍵標記垃圾、分解、一鍵分解垃圾 → 背包鍵關閉回到遊玩 → 重新整理後背包、武器欄、旗標與碎片一致；
//               Esc 直接回到遊玩（M6-01）；60 件時開啟 < 50 ms。全部用滑鼠事件（click／dblclick／contextmenu）操作。
//               （M4-02 起格子只算背包畫面的：軍需官與倉庫畫面也用 .sw-inv-tile，且會在閒置時預先排版。）
//               有 --shots 時存下 M2-05-*.png。
//   gear        M2-06：地上的推進器模組（額外 Dash）→ 準星指向顯示模組卡（含「裝備後」預覽）→ 長按 E 裝備 → Dash 充能 2 → 3、
//               HUD 顯示 3 格 → 開背包看模組欄與詳細 → 暫停後重新整理，模組欄與 Dash 充能仍在；著色器程式數不增加、沒有主控台錯誤。
//               有 --shots 時存下 M2-06-*.png。
//   ai          M3-01：導航網格已生成（< 300 ms、含跳躍連結）；AI 測試區生成 9 個測試敵人（步兵、飛行機、重擊者）→ 發現玩家、
//               交戰、開火與預警；全部擊毀（擊毀事件與 target:killed）；著色器程式數不增加；除錯顯示（導航網格、視野錐、路徑、狀態標籤）
//               開啟後沒有錯誤。有 --shots 時存下 M3-01-ai.png 與 M3-01-ai-debug.png。
//   roster      M3-02：7 種敵人在 AI 測試區排成一列（AI 暫停、面向玩家）→ 截圖；再生成全陣容 + 混戰並交戰：
//               地面／蓄力／雷射預警、手雷與火箭、跳撲、俯衝、護盾編織、部署砲台、能量盾擋下都有發生；全部擊毀；
//               著色器程式數不增加、沒有主控台錯誤。有 --shots 時存下 M3-02-lineup.png、M3-02-fight.png、M3-02-telegraphs.png。
//   encounter   M3-03：精英排列（4 種敵人、1–3 個詞綴、象徵物 + 名牌、反射護盾展開）→ 截圖；遭遇戰終端的互動提示；
//               開始「突擊波次」（困難）：生成預警（傳送閃光／空投艙）、波次、強度事件、HUD 遭遇戰面板；
//               模擬玩家每 0.6 s 擊毀一個 → 全部擊毀（cleared）；著色器程式數不增加、沒有主控台錯誤。
//               有 --shots 時存下 M3-03-elites.png、M3-03-terminal.png、M3-03-warnings.png、M3-03-encounter.png。
//   boss        M3-04：競技場入口的 Boss 終端提示 → 開始「守門者」（困難）：開場、HUD 血條、雷射牆、追蹤飛彈、地面電弧、
//               三個階段的轉換（無敵）、晶核循環；玩家死亡 → 挑戰失敗、在入口重生、Boss 重置；再挑戰 → 擊敗：掉落（≥ 3 把武器、保證史詩）、
//               戰鬥紀錄寫入存檔（bosses 欄位）；著色器程式數不增加、沒有主控台錯誤。
//               有 --shots 時存下 M3-04-terminal.png、M3-04-intro.png、M3-04-lasers.png、M3-04-missiles.png、M3-04-arcs.png、M3-04-core.png、M3-04-victory.png。
//   hub         M4-02：不帶 #training 啟動 → 錨點站（「錨點站」色調檔）；觀景窗、中庭、全息桌截圖；軍需官終端提示 → 點按 E 開啟；
//               紀念物（沒有紀錄／打贏一位）、碎晶星圖跟著選擇的生態區、三種時段不增加著色器程式（M7-13）；
//               軍需官（滑鼠）：雙擊買入、按鈕賣出、高稀有度二次確認、拖放賣出、買回頁籤雙擊買回、一鍵賣垃圾；
//               倉庫（滑鼠）：Ctrl 多選存入、拖放取回、雙擊存入、全部存入／全部取出；暫停（立即存檔）→ 重新整理後倉庫、商人庫存與買回一致；
//               錨點站 ↔ 訓練室往返 20 次：切換時間、碰撞體、貼圖、材質、GPU 貼圖、場景子物件回到基準，幾何不成長，JS 堆積（GC 後）不持續成長，
//               背包不變、著色器程式數不增加。有 --shots 時存下 M4-02-*.png。
//   rooms       M4-03：#room=city-entry 啟動 → 晴空市區色調檔、生態區（列車、環境音）；依序載入 14 個房間模組（場景切換 'room:<id>'）：
//               每個都載入成功、導航網格生成、全部通過驗證、列車在動；記錄切換時間、導航網格時間、draw call、貼圖記憶體（高畫質預算內）；
//               天穹廣場的可讀性：敵人、生成預警、攻擊預警、掉落光柱在白牆、玻璃與天空前截圖；發光倍率 0 時受光表面不超過 Bloom 閾值；
//               調參面板「房間模組」的疊加顯示（連接點與標記）；再巡一次 14 個模組：著色器程式數不增加、資源回到基準、沒有主控台錯誤。
//               有 --shots 時存下 M4-03-*.png。
//   mission     M4-04：#mission=1A2B-3C4D 啟動 → 生成的任務地圖（晴空市區色調檔、生態區、導航網格）、HUD 角落的種子；
//               相同種子在頁面內重新生成完全相同；寶箱數量與內容一致；導航網格沿入口 → Boss 大門的路徑每一段都走得到，每個連接都跨得過門洞；
//               在戰鬥區開始房間的遭遇戰（生成預警）；場景切換到另一個種子再回來（載入畫面標題含種子、資源回到基準、著色器程式數不增加）；
//               批次驗證 200 個種子；調參面板的俯瞰圖；#mission= 格式錯誤時改用錨點站、不出錯。有 --shots 時存下 M4-04-*.png。
//   coolant     M5-04a：任務終端選「冷卻核心」→ 重新整理後選擇仍在 → 出發（色調檔、生態區、冰面、噴口、霜脈）→ 站上冰面、噴口傷害 → Boss「霜脈」
//               霜環、永凍領域、落冰、冰晶散射 → 擊毀 → 撤離 → 結算 → 錨點站：資源回到基準、晴空市區的地圖沒有機關。有 --shots 時存下 M5-04a-*.png。
//   forge       M5-04b：任務終端選「熔爐工區」→ 重新整理後選擇仍在 → 出發（色調檔、生態區、三種機關、鑄核巨像）→ 熔融傷害、輸送帶位移、液壓機傷害 →
//               Boss「鑄核巨像」交替澆注、鍛擊、爐心爆燃、熔珠齊射 → 擊毀 → 撤離 → 結算 → 錨點站：資源回到基準、沒有機關。有 --shots 時存下 M5-04b-*.png。
//   garden      M5-04c：任務終端選「穹頂花園」→ 重新整理後選擇仍在 → 出發（色調檔、生態區、三種機關）→ 藤蔓彈到落點、孢子霧累積後受傷、
//               站在移動平台上跟著移動 → Boss「萌芽主機」根列、花區、花粉 → 擊毀 → 撤離 → 結算 → 錨點站：資源回到基準、
//               晴空市區的地圖沒有機關。有 --shots 時存下 M5-04c-*.png。
//   support     M5-02：按住 G 預覽 → 放開投擲（引爆位置與預覽一致）、切武器取消、5 種手雷、三種超載核心（X）、暫停／死亡／重設還原、
//               擊殺只算一次、背包 5 個模組欄、重新整理後裝備仍在；著色器程式數不增加。有 --shots 時存下 M5-02-*.png。
//   music       M5-06：按鍵解鎖後播放選單音樂 → 開始遊玩換曲 → 強度事件進入／離開交戰層 → Boss 戰換曲與變奏 → 爆炸時避讓 →
//               暫停、隱藏、音樂音量 0 停止排程與恢復；排程沒有略過或丟棄、節點數有上限；離線渲染每首樂曲：音訊 CPU < 3%、沒有斷音與破音。
//   ultra       M7-02：四個畫質輪兩圈再回到高（著色器程式數與 GPU 貼圖穩定、繪製尺寸與陰影貼圖正確）；像素比 1、1.25、1.5、2 的「原生」都畫滿
//               實體像素；極致 4K 的離屏緩衝在上限內；設定頁顯示實際繪製尺寸；極致下切換關卡 6 次（--ultra-travels 24 = 完整版），GPU 貼圖與幾何回到基準。
//   benchmark   M7-02：從設定頁開始效能測試（縮短版）→ 五個場景的結果卡與可複製的文字；Esc 取消；兩種結束都回到錨點站原位，存檔、背包、
//               備彈、等級與 Boss 紀錄不變；不在錨點站時停用；沒有 GPU 計時器時改用同步量測。有 --shots 時存下 M7-02-*.png。
//   gamepad     M5-07：假的 navigator.getGamepads，只用手把走完標題、設定（舒適預設、色盲模式）、背包裝備、技能樹、軍需官、倉庫、
//               按鍵配置、操作說明、任務終端 → 任務 → 結算 → 錨點站、工坊重鑄、深潛第 1 → 2 層（換生態區）；拔除手把後暫停並切回鍵鼠。有 --shots 時存下 M5-07-*.png。
//   endgame     M5-03：新存檔只有難度 1 → 完成任務解鎖難度 2 → 深潛兩層後撤離（獎金池只發放一次）→ 工坊重鑄、注入、強化
//               （兩段確認、裝備中的武器彈匣不補滿）→ 960×540 版面 → 深潛途中重新整理後保留。有 --shots 時存下 M5-03-*.png。
//   refresh     M4-05：錨點站任務終端出發 → 任務中拾取武器與晶幣 → 重新整理：回到錨點站、背包與晶幣保留、沒有完成獎勵、
//               任務紀錄與任務返回次數不變、存檔沒有任務進行中的狀態（missions 只有紀錄欄位）。
//   upgrade     M5-08：v0.2.0、v0.4.0 當時寫出的豐富存檔 → 背包與裝備正確 → 任務並返回 → 重新整理後仍正確。有 --shots 時存下 M5-08-upgrade-*.png。
//   cover       #cover：下載封面按鈕、HUD 隱藏、擷取 800 × 500 的封面（≤ 5 MiB）。
//   vfx         M7-01：#vfx 特效展示台：換特效、停在時間點、背景、色調檔、灰階、色盲模擬；換到 Boss 場地再換回來；
//               Esc 離開後照常開機到錨點站，localStorage 與進入前完全相同。有 --shots 時存下 M7-01-stage.png。
//   demo        #demo 自動完成連招（M1-15）。
//   iframe      平台模擬頁（npm run sim 同款伺服器，跨來源 sandbox iframe）：iframe 內載入完成並跑完 #demo；
//               M2-05：再以 #debug&nolock&training 重新載入，開背包、雙擊裝備、關閉回到遊玩。
//               M3-01：同一頁在 crossOriginIsolated = false 下導航網格已生成，生成 6 個測試敵人後 AI 正常思考。
//               M4-02：同一頁切換到錨點站再回到訓練室（場景切換流程），背包不變。
//   --loop-no-storage 搭配 --only loop，在平台模擬頁啟動前禁用 localStorage 及 sessionStorage。
//   loop        M4-05：平台模擬頁的 iframe 內完整循環：錨點站 → 任務終端（滑鼠選難度、類型、修飾詞，預估獎勵）→ 出發 → 任務地圖
//               （目標 HUD、羅盤、閘門關著）→ 主要目標（除錯捷徑完成）→ 閘門打開 → 競技場 Boss 甦醒（任務難度）→ 擊毀（除錯捷徑）
//               → 撤離點 → 結算（暫停原因 debrief、Esc 不關閉）→ 返回錨點站：經驗、晶幣、任務紀錄、任務返回次數寫入存檔；
//               再出發一次 → 暫停選單「放棄任務」（確認）→ 結算（沒有獎勵）→ 再挑戰（同一個種子重新載入）→ 返回標題（回到錨點站）。
//               有 --shots 時存下 M4-05-terminal.png、M4-05-hud.png、M4-05-boss.png、M4-05-extract.png、M4-05-debrief.png、M4-05-abandon.png。
//   platform    M5-05：平台模擬頁的 iframe 內以真正的 SDK 測試雲端存檔（上傳、衝突選擇、備份）、除錯成績不列入排行榜，以及訪客、失敗、
//               平台不回應時都能遊玩。選擇畫面與設定頁只用（假的）手把操作。有 --shots 時存下 M5-05-choice.png、M5-05-settings.png。
//   nostorage   localStorage 存取丟 SecurityError：仍可載入並開始遊玩；存檔狀態為「目前無法存檔」，拾取、存檔、匯出照常運作。
//   contextlost WEBGL_lose_context：顯示「3D 繪圖中斷」並暫停；恢復後錯誤畫面消失、繼續繪製，遠距陰影與環境貼圖重拍（M7-03）。
//   rendering M7-03 渲染升級：四個畫質輪三次程式數穩定、換關卡 20 次離屏緩衝與貼圖數不變、極致沒有錯誤、減少動態與減少閃光。
//   runtime     遊戲迴圈連續丟例外：停止並顯示「遊戲執行時發生錯誤」。
//   nowebgl     以 --disable-3d-apis 停用 WebGL：顯示「無法使用 3D 繪圖」錯誤畫面與重試按鈕，不是白畫面。
//   nowasm      WebAssembly.instantiate／compile 被封鎖：顯示「物理引擎載入失敗」。
//   loadfail    遊戲檔案（rapier chunk）下載失敗：index.html 的看門狗顯示提示與重試。
// --shots <資料夾> 存下錯誤畫面與恢復後的截圖。
// 用法：npm run build && npm run check:browser -- [--browser chrome|edge|firefox] [--only boot,demo,...]
// firefox（M5-08）以 WebDriver BiDi 執行（lib/firefox.mjs）；用到 CDP 專屬功能的情境標記為「不支援」。
// 不下載任何瀏覽器；只結束自己啟動的瀏覽器與伺服器。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, launchBrowser, serveDir } from './lib/browser.mjs';
import { endgameScenario } from './lib/endgame-check.mjs';
import { UnsupportedError } from './lib/firefox.mjs';
import { INSTALL_PAD, PAD_HELP } from './lib/pad-help.mjs';
import { platformScenario } from './lib/platform-check.mjs';
import { quantizePng } from './lib/png.mjs';
import { upgradeScenario } from './lib/upgrade-check.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const browserName = opt('browser', 'chrome');
const only = opt('only', null)?.split(',') ?? null;
// --shots <資料夾>：把錯誤畫面等截圖存起來（文件用）。
const shotsDir = opt('shots', null);
const saveShot = (name, buf) => {
  if (!shotsDir) return;
  mkdirSync(resolve(root, shotsDir), { recursive: true });
  writeFileSync(resolve(root, shotsDir, name), buf);
};
const dist = resolve(root, 'dist');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('找不到 dist/index.html，請先執行 npm run build');
  process.exit(1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FLAGS = GPU_FLAGS.filter((f) => f !== '--disable-gpu-vsync' && f !== '--disable-frame-rate-limit');
// 與遊戲無關、可以忽略的主控台訊息。
const IGNORED = [/favicon\.ico/, /WebGL context lost/i, /THREE\.WebGLRenderer: Context Lost/i];
const realErrors = (page) =>
  [...page.errors, ...page.console.filter((c) => c.type === 'error').map((c) => c.text)].filter((t) => !IGNORED.some((re) => re.test(t)));

const results = [];
async function scenario(name, fn) {
  if (only && !only.includes(name)) return;
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail });
    console.log(`✔ ${name}（${((Date.now() - t0) / 1000).toFixed(1)} s）${detail ? `：${detail}` : ''}`);
  } catch (err) {
    if (err instanceof UnsupportedError) {
      // M5-08：Firefox（BiDi）沒有對應的 CDP 指令，不算通過也不算失敗。
      console.log(`－ ${name}：不支援（${err.message}）`);
      return;
    }
    results.push({ name, ok: false, detail: String(err?.message ?? err) });
    console.log(`✘ ${name}：${err?.message ?? err}`);
  }
}

const bootState = `document.documentElement.dataset.swBoot`;
async function withBrowser(flags, fn) {
  const browser = await launchBrowser({ browser: browserName, width: 1280, height: 720, flags });
  try {
    return await fn(browser);
  } finally {
    await browser.close();
  }
}


// ── M4-05：任務循環（在遊戲頁面內執行；ev(expr) 回傳 JSON 可序列化的值）──
const MISSION_WAIT = `const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms, what) => { const end = performance.now() + ms; while (!fn()) { if (performance.now() > end) throw new Error('逾時：' + what); await wait(50); } };`;
async function missionLoop(ev, shot) {
  const out = {};
  // 1. 錨點站：開始遊玩、記下存檔的起點。
  out.start = await ev(`(async () => {
    ${MISSION_WAIT}
    const sw = window.__shardwake;
    sw.panel.close();
    sw.menuActions.start();
    await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
    sw.health.config.invulnerable = true;
    sw.ai.AI_CONFIG.lootDrops = false;
    // Boss 的掉落裡有晶幣（站在撤離點附近會自動拾取）：另外記下，核對任務獎勵時扣掉。
    window.__loopPicked = 0;
    sw.bus.on('loot:pickup', (e) => { if (e.kind === 'credits') window.__loopPicked += e.amount; });
    // M5-01：這個循環實際得到的經驗（即時 + 結算差額）。
    window.__loopXp = 0;
    sw.bus.on('progress:xp', (e) => { window.__loopXp += e.amount; });
    const m = sw.missionFlow.progress;
    return { level: sw.levels.current.id, credits: sw.loot.backpack.credits, completed: m.completed, xp: m.xp, returns: sw.hub.missionReturns() };
  })()`);
  if (out.start.level !== 'anchor-station') throw new Error(`沒有從錨點站開始 ${JSON.stringify(out.start)}`);
  // 2. 任務終端（滑鼠）：難度「困難」、類型「殲滅」、修飾詞「護盾強化」，預估獎勵更新後出發。
  out.terminal = await ev(`(async () => {
    ${MISSION_WAIT}
    const sw = window.__shardwake;
    sw.endgame.progress.unlock(2); // M5-03：新存檔只有難度 1
    sw.hub.openScreen('terminal');
    await until(() => document.querySelector('.sw-term-mission') && document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
    const reward0 = document.querySelector('.sw-term-reward').textContent;
    document.querySelector('.sw-term-chip[data-difficulty="1"]').click();
    document.querySelector('.sw-term-chip[data-kind="exterminate"]').click();
    document.querySelector('.sw-term-chip[data-mod="shieldBoost"]').click();
    await wait(600);
    const reward1 = document.querySelector('.sw-term-reward').textContent;
    const seed = document.querySelector('.sw-term-seed').value;
    const sel = sw.missionFlow.progress.selection;
    return { reward0, reward1, seed, sel, pause: sw.game.pauseReason };
  })()`);
  if (out.terminal.reward0 === out.terminal.reward1 || out.terminal.sel.difficulty !== 1 || out.terminal.sel.objective !== 'exterminate' || !out.terminal.sel.modifiers.includes('shieldBoost'))
    throw new Error(`任務終端選擇異常 ${JSON.stringify(out.terminal)}`);
  await shot('M4-05-terminal.png');
  out.deploy = await ev(`(async () => {
    ${MISSION_WAIT}
    const sw = window.__shardwake;
    document.querySelector('[data-action="depart"]').click();
    await until(() => !sw.hub.flow.busy && sw.missions.current() && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing', 60000, '抵達任務地圖');
    await wait(600);
    const f = sw.missionFlow.flow, run = f.run;
    const hud = (sel) => { const el = document.querySelector(sel); return !!el && !el.hidden && el.offsetParent !== null; };
    return { level: sw.levels.current.id, seed: run.mission.seedText, difficulty: run.mission.difficulty, objective: run.objective, mods: run.selection.modifiers, gate: run.gateOpen,
      shieldMods: sw.enemies.globalMods.length, lines: document.querySelectorAll('.sw-mobj-line').length, hudObj: hud('.sw-mobj'), compass: hud('.sw-mcompass'), lives: run.respawnsLeft, combat: run.plan.combatRooms.length };
  })()`);
  if (out.deploy.seed !== out.terminal.seed || out.deploy.difficulty !== 1 || out.deploy.objective !== 'exterminate' || out.deploy.gate || out.deploy.shieldMods !== 2 || out.deploy.lines !== 3 || !out.deploy.hudObj || !out.deploy.compass)
    throw new Error(`任務開始異常 ${JSON.stringify(out.deploy)}`);
  await shot('M4-05-hud.png');
  // 3. 主要目標（除錯捷徑）→ 閘門打開 → 走進競技場 → Boss 甦醒 → 擊毀。
  out.boss = await ev(`(async () => {
    ${MISSION_WAIT}
    const sw = window.__shardwake;
    const f = sw.missionFlow.flow, run = f.run;
    sw.missionFlow.debugCompletePrimary();
    await until(() => run.gateOpen, 3000, '閘門打開');
    const g = run.plan.arena.geometry;
    const cp = run.plan.arena.checkpoint;
    sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, cp.yaw * Math.PI / 180, 0);
    await wait(300);
    const cx = (g.floorMin[0] + g.floorMax[0]) / 2, cz = (g.floorMin[1] + g.floorMax[1]) / 2;
    const fx = cp.pos[0] + (cx - cp.pos[0]) * 0.35, fz = cp.pos[2] + (cz - cp.pos[2]) * 0.35;
    const yaw = Math.atan2(-(g.center[0] - fx), -(g.center[1] - fz));
    sw.player.teleport({ x: fx, y: g.floorY + 0.1, z: fz }, yaw, 0);
    sw.input.view.set(yaw, 0.12);
    await until(() => run.bossActive && sw.boss.system.active, 8000, 'Boss 甦醒');
    const difficulty = sw.boss.system.difficulty ?? null;
    await wait(2500);
    return { stage: run.stageKind, difficulty, cp: cp.id, bossActive: run.bossActive };
  })()`);
  await shot('M4-05-boss.png');
  out.extract = await ev(`(async () => {
    ${MISSION_WAIT}
    const sw = window.__shardwake;
    const f = sw.missionFlow.flow, run = f.run;
    await until(() => sw.boss.system.boss.state === 'fight', 15000, 'Boss 開場結束');
    sw.boss.killBoss();
    await until(() => run.stageKind === 'extract' && f.state === 'extract', 15000, '撤離階段');
    await wait(1500);
    const e = run.plan.extract;
    const g = run.plan.arena.geometry;
    const yaw = Math.atan2(-(g.center[0] - e[0]), -(g.center[1] - e[2]));
    // 站在撤離點往競技場中央 8 m 處，回頭看撤離點（光柱與地面環）。
    sw.player.teleport({ x: e[0] - Math.sin(yaw) * 8, y: e[1] + 0.1, z: e[2] - Math.cos(yaw) * 8 }, yaw + Math.PI, 0);
    sw.input.view.set(yaw + Math.PI, 0.02);
    await wait(700);
    const markers = f.markers().map((m) => m.kind);
    return { stage: run.stageKind, defeated: run.stats.bossDefeated, markers, extractVisible: sw.missionFlow.visuals.extractVisible };
  })()`);
  await shot('M4-05-extract.png');
  out.debrief = await ev(`(async () => {
    ${MISSION_WAIT}
    const sw = window.__shardwake;
    const f = sw.missionFlow.flow, run = f.run;
    const e = run.plan.extract;
    sw.player.teleport({ x: e[0], y: e[1] + 0.1, z: e[2] }, 0, 0);
    await until(() => sw.game.mode === 'paused' && sw.game.pauseReason === 'debrief' && document.documentElement.dataset.swMenu === 'debrief', 10000, '結算畫面');
    await wait(300);
    // Esc 不關閉結算。
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
    await wait(200);
    const stillDebrief = sw.game.pauseReason === 'debrief' && document.documentElement.dataset.swMenu === 'debrief';
    const d = sw.missionFlow.debrief();
    let saved = null;
    if (${args.includes('--loop-no-storage')}) {
      for (const key of ['localStorage', 'sessionStorage']) {
        try { void window[key]; throw new Error(key + ' 應已停用'); }
        catch (e) { if (e.name !== 'SecurityError') throw e; }
      }
      if (!sw.save.exportString().length) throw new Error('儲存停用時應可匯出');
    } else {
      saved = JSON.parse(localStorage.getItem('shardwake:save:v1') ?? 'null');
    }
    return { result: d.result, xp: d.reward.xp, credits: d.reward.credits, kills: d.stats.kills, time: Math.round(d.stats.time), title: document.querySelector('.sw-debrief-title').textContent, stillDebrief,
      saved: saved ? { completed: saved.missions?.completed ?? null, xp: saved.missions?.xp ?? null, credits: saved.currencies?.credits ?? null, returns: saved.stats?.missionReturns ?? null } : null,
      backpack: sw.loot.backpack.credits, picked: window.__loopPicked, gained: window.__loopXp, level: sw.progression.view.level, savedLevel: saved?.progression?.level ?? null };
  })()`);
  await shot('M4-05-debrief.png');
  const s0 = out.start;
  const d = out.debrief;
  if (d.result !== 'success' || d.xp <= 0 || d.credits <= 0 || !d.stillDebrief) throw new Error(`結算異常 ${JSON.stringify(d)}`);
  if (d.gained !== d.xp || d.level < 2 || (d.saved && d.savedLevel !== d.level)) throw new Error(`經驗與等級異常（應等於任務獎勵，只算一次） ${JSON.stringify(d)}`);
  if (d.backpack !== s0.credits + d.credits + d.picked) throw new Error(`晶幣沒有發放 ${JSON.stringify({ s0, d })}`);
  if (d.saved && (d.saved.completed !== s0.completed + 1 || d.saved.xp !== s0.xp + d.xp || d.saved.credits !== d.backpack || d.saved.returns !== s0.returns + 1))
    throw new Error(`結算沒有存檔 ${JSON.stringify({ s0, d })}`);
  // 4. 返回錨點站。
  out.home = await ev(`(async () => {
    ${MISSION_WAIT}
    const sw = window.__shardwake;
    document.querySelector('.sw-debrief-hub').click();
    await until(() => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.game.mode === 'playing', 60000, '回到錨點站');
    await wait(300);
    return { level: sw.levels.current.id, state: sw.missionFlow.flow.state, gravity: sw.player.gravityScale, mods: sw.enemies.globalMods.length, hud: !document.querySelector('.sw-mobj').hidden, returns: sw.hub.missionReturns() };
  })()`);
  if (out.home.state !== 'idle' || out.home.gravity !== 1 || out.home.mods !== 0 || out.home.hud) throw new Error(`回到錨點站後狀態異常 ${JSON.stringify(out.home)}`);
  // 5. 再出發（Boss 戰、低重力）→ 暫停選單「放棄任務」→ 結算（沒有獎勵）→ 再挑戰 → 返回標題。
  out.abandon = await ev(`(async () => {
    ${MISSION_WAIT}
    const sw = window.__shardwake;
    const credits0 = sw.loot.backpack.credits;
    const abandoned0 = sw.missionFlow.progress.abandoned;
    sw.hub.openScreen('terminal');
    await until(() => document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
    document.querySelector('.sw-term-chip[data-kind="boss"]').click();
    document.querySelector('.sw-term-chip[data-mod="shieldBoost"]').click();
    document.querySelector('.sw-term-chip[data-mod="lowGravity"]').click();
    document.querySelector('[data-action="depart"]').click();
    await until(() => !sw.hub.flow.busy && sw.missions.current() && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing', 60000, '抵達任務地圖');
    const run1 = sw.missionFlow.flow.run;
    const gate = run1.gateOpen, gravity = sw.player.gravityScale, objective = run1.objective;
    sw.game.pause('user');
    await until(() => document.documentElement.dataset.swMenu === 'pause', 3000, '暫停選單');
    await wait(100);
    const btn = document.querySelector('.sw-btn-abandon');
    const shown = !!btn && !btn.hidden;
    btn.click();
    await until(() => document.querySelector('.sw-abandon-confirm')?.offsetParent, 3000, '放棄確認');
    document.querySelector('.sw-abandon-confirm').click();
    await until(() => sw.game.pauseReason === 'debrief' && document.documentElement.dataset.swMenu === 'debrief', 5000, '放棄後的結算');
    await wait(200);
    const d = sw.missionFlow.debrief();
    return { gate, gravity, objective, shown, result: d.result, xp: d.reward.xp, credits: sw.loot.backpack.credits - credits0, abandoned: sw.missionFlow.progress.abandoned - abandoned0, seed: run1.mission.seedText, title: document.querySelector('.sw-debrief-title').textContent };
  })()`);
  await shot('M4-05-abandon.png');
  const a = out.abandon;
  if (!a.gate || a.gravity !== 0.6 || a.objective !== 'boss' || !a.shown || a.result !== 'abandoned' || a.xp !== 0 || a.credits !== 0 || a.abandoned !== 1) throw new Error(`放棄任務異常 ${JSON.stringify(a)}`);
  out.retry = await ev(`(async () => {
    ${MISSION_WAIT}
    const sw = window.__shardwake;
    document.querySelector('.sw-debrief-retry').click();
    await until(() => !sw.hub.flow.busy && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing', 60000, '再挑戰');
    const run = sw.missionFlow.flow.run;
    const r = { seed: run.mission.seedText, objective: run.objective, lives: run.respawnsLeft };
    sw.game.pause('user');
    await wait(100);
    for (const action of ['travel', 'restartTraining', 'toTitle']) {
      sw.menuActions[action]();
      await until(() => document.querySelector('.sw-abandon-confirm')?.offsetParent, 3000, action);
      sw.menu.back();
      await wait(100);
      if (sw.missionFlow.flow.run !== run || !sw.missionFlow.flow.inProgress || sw.hub.flow.busy) throw new Error('取消後任務已變更 ' + action);
    }
    sw.menuActions.toTitle();
    await until(() => document.querySelector('.sw-abandon-confirm')?.offsetParent, 3000, '回標題確認');
    document.querySelector('.sw-abandon-confirm').click();
    await until(() => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.game.mode === 'title', 60000, '返回標題 → 錨點站');
    r.title = { level: sw.levels.current.id, mode: sw.game.mode, state: sw.missionFlow.flow.state, abandoned: sw.missionFlow.progress.abandoned };
    return r;
  })()`);
  if (out.retry.seed !== a.seed || out.retry.objective !== 'boss' || out.retry.title.state !== 'idle') throw new Error(`再挑戰或返回標題異常 ${JSON.stringify(out.retry)}`);
  return out;
}


function loopSummary(o) {
  return `錨點站 → 任務 ${o.deploy.seed}（困難・殲滅・護盾強化，${o.deploy.combat} 個戰鬥區）→ 閘門開啟 → Boss（難度 ${o.boss.difficulty}）→ 撤離 → 結算（${o.debrief.title}，${o.debrief.time} s、經驗 +${o.debrief.xp}（等級 ${o.debrief.level}）、晶幣 +${o.debrief.credits}，${o.debrief.saved ? '已存檔' : '無持久存檔'}）→ 錨點站（任務返回 ${o.home.returns}）；` +
    `再出發（Boss 戰・低重力）→ 放棄任務 → 結算（${o.abandon.title}，沒有獎勵）→ 再挑戰（同一個種子 ${o.retry.seed}）→ 返回標題（${o.retry.title.level}）`;
}

const server = await serveDir(dist);
try {
  await withBrowser(FLAGS, async (browser) => {
    await scenario('boot', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      const bootGone = await page.evaluate(`!document.getElementById('sw-boot')`);
      if (await page.evaluate(`!!document.querySelector('.sw-cover-download')`)) throw new Error('非 #cover 時出現了「下載封面」按鈕');
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(1500);
      const s = await page.evaluate(`(() => { const sw = window.__shardwake; return { hud: !sw.hud.root.hidden, calls: sw.renderer.info.render.calls, steps: sw.game.loop.stepCount, errors: sw.frameGuard.errors }; })()`);
      if (!bootGone) throw new Error('載入畫面沒有移除');
      if (!s.hud || s.calls <= 0 || s.steps <= 0) throw new Error(`遊玩狀態異常 ${JSON.stringify(s)}`);
      const errs = realErrors(page);
      if (errs.length || s.errors) throw new Error(`主控台錯誤：${errs.join('；')}（迴圈例外 ${s.errors}）`);
      await page.close();
      return `draw calls ${s.calls}、步數 ${s.steps}`;
    });

    await scenario('loot', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(1500);
      const programs0 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      const list = [
        ['smg', 'umbra'],
        ['burstRifle', 'cyros'],
        ['beamGun', 'pulse'],
        ['machineGun', 'anvilcore'],
        ['assaultRifle', 'pulse'],
        ['shotgun', 'scrapworks'],
        ['handCannon', 'anvilcore'],
        ['railSniper', 'cyros'],
        ['plasmaLauncher', 'umbra'],
      ];
      const rows = [];
      for (const [archetype, manufacturer] of list) {
        await page.evaluate(`(() => {
          const sw = window.__shardwake;
          const def = sw.loot.toWeaponDef(sw.loot.generate({ level: 10, seed: 42, archetype: '${archetype}', manufacturer: '${manufacturer}', rarity: 'legendary' }));
          sw.weapons.equip(sw.weapons.activeSlot, def);
        })()`);
        await sleep(700);
        if (['smg', 'burstRifle', 'beamGun', 'machineGun'].includes(archetype)) saveShot(`M2-01-ingame-${archetype}.png`, await page.screenshot());
        const r = await page.evaluate(`(async () => {
          const sw = window.__shardwake;
          let fires = 0;
          const off = sw.bus.on('weapon:fire', () => fires++);
          const bit = sw.actionBit.fire;
          let n = 0;
          sw.input.setFrameSource((f) => { n++; f.held |= bit; if (n === 1) f.pressed |= bit; return n < 150; });
          await new Promise((res) => setTimeout(res, 2200));
          sw.input.setFrameSource(null);
          off();
          const heatEl = document.querySelector('.sw-heat');
          return { fires, name: sw.weapons.state.name, heat: sw.weapons.state.usesHeat, heatShown: !!heatEl && !heatEl.hidden, errors: sw.frameGuard.errors };
        })()`);
        rows.push({ archetype, manufacturer, ...r });
        await sleep(1200);
      }
      const programs1 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      const errs = realErrors(page);
      await page.close();
      const bad = rows.filter((r) => r.fires <= 0 || r.heat !== r.heatShown || r.errors);
      if (bad.length) throw new Error(`武器異常 ${JSON.stringify(bad)}`);
      if (!rows.find((r) => r.archetype === 'beamGun')?.heat || !rows.find((r) => r.archetype === 'assaultRifle')?.heat) throw new Error('過熱式武器沒有熱量條');
      if (programs1 > programs0) throw new Error(`切換 9 種原型後著色器程式數 ${programs0} → ${programs1}`);
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `${rows.map((r) => `${r.name} ${r.fires} 發`).join('、')}；著色器程式 ${programs0} → ${programs1}`;
    });

    await scenario('elements', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(1500);
      const programs0 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      // 總覽：射擊線前看三個防禦層假人（護盾環、裝甲板、層條）。
      await page.evaluate(`(() => {
        const sw = window.__shardwake;
        sw.player.teleport({ x: -67.8, y: 0.05, z: 40.5 }, 0, 0);
        sw.input.view.set(0.02, -0.08);
      })()`);
      await sleep(900);
      saveShot('M2-02-overview.png', await page.screenshot());
      // [截圖名稱, 元素, 目標, 站位 x]
      const cases = [
        ['arc-shield', 'arc', 'dummy-shield', -72],
        ['corrosive-armor', 'corrosive', 'dummy-armor', -66],
        ['thermal-burn', 'thermal', 'dummy-layered', -60],
        ['cryo-freeze', 'cryo', 'dummy-armor', -66],
      ];
      const rows = [];
      for (const [label, element, targetId, standX] of cases) {
        await page.evaluate(`(async () => {
          const sw = window.__shardwake;
          sw.targets.resetAll();
          sw.statusEffects.clear();
          const t = sw.targets.dummies.find((d) => d.id === '${targetId}');
          const c = t.getCenter({ x: 0, y: 0, z: 0 });
          const feet = { x: ${standX}, y: 0.05, z: 38.5 };
          sw.player.teleport(feet, 0, 0);
          const item = sw.loot.generate({ level: 30, seed: 2024, archetype: 'assaultRifle', manufacturer: 'cyros', rarity: 'rare' });
          item.affixes = [];
          const def = sw.loot.toWeaponDef(item);
          def.element = { type: '${element}', chance: 1, potency: 1.5 };
          def.spread.hip = 0; def.spread.ads = 0; def.spread.perShot = 0; def.spread.max = 0;
          def.recoil.pitchPerShot = [0, 0]; def.recoil.yawPerShot = [0, 0]; def.recoil.maxClimb = 0;
          sw.weapons.equip(sw.weapons.activeSlot, def);
          await new Promise((res) => setTimeout(res, 600));
          const eyeY = sw.player.position.y + sw.player.state.eyeHeight;
          const dx = c.x - sw.player.position.x, dz = c.z - sw.player.position.z;
          const yaw = Math.atan2(-dx, -dz);
          const pitch = Math.atan2(c.y - 0.05 - eyeY, Math.hypot(dx, dz));
          sw.input.view.set(yaw, pitch);
          const ev = { applied: {}, broken: [], tinted: 0, status: 0 };
          const offs = [
            sw.bus.on('status:applied', (e) => (ev.applied[e.type] = (ev.applied[e.type] ?? 0) + 1)),
            sw.bus.on('target:layerBroken', (e) => ev.broken.push(e.layer)),
            sw.bus.on('combat:damage', (i) => { if (i.element === '${element}') ev.tinted++; if (i.kind === 'status') ev.status++; }),
          ];
          const bit = sw.actionBit.fire;
          let n = 0;
          sw.input.setFrameSource((f) => { n++; f.held |= bit; if (n === 1) f.pressed |= bit; return n < 110; });
          window.__swElements = { ev, offs, t };
        })()`);
        // 開火中截圖（特效正在發生）。
        await sleep(label === 'cryo-freeze' ? 1000 : 750);
        saveShot(`M2-02-${label}.png`, await page.screenshot());
        const r = await page.evaluate(`(async () => {
          const sw = window.__shardwake;
          await new Promise((res) => setTimeout(res, 600));
          sw.input.setFrameSource(null);
          const { ev, offs, t } = window.__swElements;
          const st = sw.statusEffects.peek(t);
          const out = { ...ev, shield: t.defense?.shield ?? 0, armor: t.defense?.armor ?? 0, burn: st?.burnCount ?? 0, frozen: !!st?.frozen, errors: sw.frameGuard.errors };
          for (const off of offs) off();
          return out;
        })()`);
        rows.push({ label, ...r });
        await sleep(400);
      }
      const programs1 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      const errs = realErrors(page);
      await page.close();
      const get = (l) => rows.find((r) => r.label === l);
      const problems = [];
      if (!get('arc-shield').broken.includes('shield')) problems.push('電弧沒有打穿護盾');
      if (!get('corrosive-armor').broken.includes('armor') || !get('corrosive-armor').applied.corrode) problems.push('腐蝕沒有打穿裝甲或套用腐蝕');
      if (!get('thermal-burn').applied.burn || get('thermal-burn').status <= 0) problems.push('熱能沒有燃燒傷害');
      if (!get('cryo-freeze').applied.freeze) problems.push('冷凍沒有凍結');
      if (rows.some((r) => r.tinted <= 0 || r.errors)) problems.push('沒有元素傷害或有迴圈例外');
      if (problems.length) throw new Error(`${problems.join('、')}：${JSON.stringify(rows)}`);
      if (programs1 > programs0) throw new Error(`元素特效讓著色器程式數 ${programs0} → ${programs1}`);
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `${rows.map((r) => `${r.label}：狀態 ${JSON.stringify(r.applied)} 打穿 ${r.broken.join('/') || '—'}`).join('；')}；著色器程式 ${programs0} → ${programs1}`;
    });

    await scenario('drops', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(1500);
      // 頁面端小工具：站位與看向、draw call 中位數、生成一排稀有度。
      await page.evaluate(`(() => {
        const sw = window.__shardwake;
        window.__swDrops = {
          stand(x, z, yaw, pitch) { sw.player.teleport({ x, y: 0.35, z }, yaw, 0); sw.input.view.set(yaw, pitch); },
          look(x, y, z) {
            const eyeY = sw.player.position.y + sw.player.state.eyeHeight;
            const dx = x - sw.player.position.x, dz = z - sw.player.position.z;
            sw.input.view.set(Math.atan2(-dx, -dz), Math.atan2(y - eyeY, Math.hypot(dx, dz)));
          },
          async calls(n = 12) {
            const v = [];
            for (let i = 0; i < n; i++) { await new Promise((r) => requestAnimationFrame(() => r())); v.push(sw.renderer.info.render.calls); }
            v.sort((a, b) => a - b);
            return v[Math.floor(v.length / 2)];
          },
          row(cx, cz, dx, dz, seed) {
            const ids = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'prototype'];
            ids.forEach((r, i) => {
              const item = sw.loot.generate({ level: 20, seed: seed + i, rarity: r, ...(r === 'prototype' ? {} : { archetype: 'assaultRifle' }) });
              const o = (i - 2.5) * 1.5;
              sw.loot.spawner.spawnWeapon(item, { x: cx + dx * o, y: 0.8, z: cz + dz * o }, { eject: false, yaw: Math.atan2(dx, dz) });
            });
          },
        };
      })()`);
      const programs0 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      // 1. 50 個掉落物的 draw call 增量（出生平台往北看）。
      await page.evaluate(`window.__swDrops.stand(0, 60, 0, -0.12)`);
      await sleep(800);
      const calls0 = await page.evaluate(`window.__swDrops.calls()`);
      await page.evaluate(`(() => {
        const sw = window.__shardwake;
        for (let i = 0; i < 38; i++) sw.loot.spawner.spawnWeapon(sw.loot.generate({ level: 10, seed: 700 + i }), { x: ((i % 10) - 4.5) * 1.2, y: 1.2, z: 54 - Math.floor(i / 10) * 1.6 });
        const kinds = ['ammo', 'credits', 'orb'];
        for (let i = 0; i < 12; i++) sw.loot.spawner.spawnPickup(kinds[i % 3], { x: ((i % 6) - 2.5) * 1.6, y: 1.2, z: 49 }, { pool: ['normal', 'special', 'heavy'][i % 3] });
      })()`);
      await sleep(4500);
      const calls1 = await page.evaluate(`window.__swDrops.calls()`);
      saveShot('M2-03-drops-50.png', await page.screenshot());
      const settle = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        const sp = sw.loot.spawner;
        const lvl = sw.levels.current;
        const bad = sp.items.filter((g) => g.state === 'flying' || g.pos.y < -0.5 || lvl.isInKillVolume(g.pos)).length;
        return { n: sp.items.length, weapons: sp.weaponCount, flying: sp.flyingCount, respawned: sp.stats.respawned, bad };
      })()`);
      // 2. 6 種稀有度：地板（往下看）、天空（往上看）、白牆（東邊界牆的向陽面前）。
      await page.evaluate(`window.__shardwake.loot.spawner.clearAll(); window.__swDrops.row(0, 52, 1, 0, 10); window.__swDrops.stand(0, 60.5, 0, -0.32)`);
      await sleep(1800);
      saveShot('M2-03-rarity-floor.png', await page.screenshot());
      await page.evaluate(`window.__swDrops.stand(2.5, 62, 0, 0.3)`);
      await sleep(700);
      saveShot('M2-03-rarity-sky.png', await page.screenshot());
      await page.evaluate(`window.__shardwake.loot.spawner.clearAll(); window.__swDrops.row(77.4, 72, 0, 1, 20); window.__swDrops.stand(68.5, 73, -Math.PI / 2, 0.12)`);
      await sleep(1800);
      saveShot('M2-03-rarity-wall.png', await page.screenshot());
      // 3. 物品卡、點按 E 放入背包、長按 E 裝備。
      const pick = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const D = window.__swDrops;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.loot.spawner.clearAll();
        D.stand(0, 62, 0, 0);
        const p = sw.player.position;
        const a = sw.loot.generate({ level: 20, seed: 4242, rarity: 'epic', archetype: 'shotgun' });
        const ga = sw.loot.spawner.spawnWeapon(a, { x: p.x, y: 0.9, z: p.z - 1.6 }, { eject: false, yaw: Math.PI / 2 });
        await wait(900);
        D.look(ga.pos.x, ga.pos.y, ga.pos.z);
        await wait(500);
        const card = document.querySelector('.sw-card');
        const prompt = document.querySelector('.sw-prompt');
        const out = { focused: sw.loot.interaction.state.focused?.kind ?? null, inRange: sw.loot.interaction.state.inRange, card: !!card && !card.hidden, prompt: !!prompt && !prompt.hidden, cardName: card?.querySelector('.sw-card-name')?.textContent ?? '' };
        const bit = sw.actionBit.interact;
        const before = sw.loot.backpack.count;
        let n = 0;
        sw.input.setFrameSource((f) => { n++; if (n <= 3) f.held |= bit; if (n === 1) f.pressed |= bit; return n < 8; });
        await wait(300);
        sw.input.setFrameSource(null);
        out.tapped = sw.loot.backpack.count - before;
        out.removed = !sw.loot.spawner.items.includes(ga);
        const b = sw.loot.generate({ level: 20, seed: 4343, rarity: 'legendary', archetype: 'smg' });
        const gb = sw.loot.spawner.spawnWeapon(b, { x: p.x, y: 0.9, z: p.z - 1.6 }, { eject: false, yaw: Math.PI / 2 });
        await wait(900);
        D.look(gb.pos.x, gb.pos.y, gb.pos.z);
        await wait(400);
        n = 0;
        sw.input.setFrameSource((f) => { n++; f.held |= bit; if (n === 1) f.pressed |= bit; return n < 100; });
        await wait(1100);
        sw.input.setFrameSource(null);
        out.equipped = sw.weapons.active?.def.id === b.uid;
        return out;
      })()`);
      // 物品卡截圖：放一把傳說武器在前方。
      await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const p = sw.player.position;
        const it = sw.loot.generate({ level: 24, seed: 9090, rarity: 'legendary', archetype: 'railSniper' });
        const g = sw.loot.spawner.spawnWeapon(it, { x: p.x + 0.4, y: 0.9, z: p.z - 2 }, { eject: false, yaw: Math.PI / 2 });
        await new Promise((r) => setTimeout(r, 900));
        window.__swDrops.look(g.pos.x, g.pos.y, g.pos.z);
      })()`);
      await sleep(600);
      saveShot('M2-03-item-card.png', await page.screenshot());
      // 4. 寶箱：站在第一個寶箱前按 E。
      const chest = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.loot.spawner.clearAll();
        const c = sw.loot.chests.chests[1];
        sw.player.teleport({ x: c.def.pos[0] - 2.3, y: 0.35, z: c.def.pos[2] }, -Math.PI / 2, 0);
        await wait(300);
        window.__swDrops.look(c.def.pos[0], 0.4, c.def.pos[2]);
        await wait(300);
        const focused = sw.loot.interaction.state.focused?.kind ?? null;
        let opened = 0;
        const off = sw.bus.on('chest:open', () => opened++);
        const bit = sw.actionBit.interact;
        let n = 0;
        sw.input.setFrameSource((f) => { n++; if (n <= 2) f.held |= bit; if (n === 1) f.pressed |= bit; return n < 6; });
        await wait(300);
        sw.input.setFrameSource(null);
        off();
        sw.player.teleport({ x: c.def.pos[0] - 5.5, y: 0.35, z: c.def.pos[2] - 0.8 }, -Math.PI / 2, 0);
        await wait(100);
        window.__swDrops.look(c.def.pos[0], 0.2, c.def.pos[2]);
        return { focused, opened, items: sw.loot.spawner.items.length };
      })()`);
      await sleep(2200);
      saveShot('M2-03-chest.png', await page.screenshot());
      // 5. 彈藥：關閉無限備彈，撿彈藥盒補充。
      const ammo = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.loot.spawner.clearAll();
        sw.settings.set('trainingInfiniteAmmo', false);
        sw.ammoPools.amounts.special = 0;
        const p = sw.player.position;
        sw.loot.spawner.spawnPickup('ammo', { x: p.x + 1.5, y: 1, z: p.z }, { pool: 'special', eject: false });
        await wait(2500);
        const got = sw.ammoPools.amounts.special;
        const hud = document.querySelector('.sw-pool[data-pool="special"] .sw-pool-value')?.textContent ?? '';
        sw.settings.set('trainingInfiniteAmmo', true);
        return { got, hud, left: sw.loot.spawner.items.length };
      })()`);
      const multiDraw = await page.evaluate(`window.__shardwake.renderer.extensions.has('WEBGL_multi_draw')`);
      const programs1 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      const loopErrors = await page.evaluate(`window.__shardwake.frameGuard.errors`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      // M5-08：沒有 WEBGL_multi_draw 的瀏覽器（Firefox）由 Three.js 逐件繪製 BatchedMesh，每件在主畫面與陰影各一次。
      const callLimit = multiDraw ? 10 : 10 + 50 * 2;
      if (calls1 - calls0 > callLimit) problems.push(`50 個掉落物 draw call ${calls0} → ${calls1}`);
      if (settle.flying || settle.bad || settle.n < 40) problems.push(`掉落物位置異常 ${JSON.stringify(settle)}`);
      if (pick.focused !== 'loot' || !pick.inRange || !pick.card || !pick.prompt) problems.push(`物品卡／提示沒有出現 ${JSON.stringify(pick)}`);
      if (pick.tapped !== 1 || !pick.removed) problems.push(`點按 E 沒有放入背包 ${JSON.stringify(pick)}`);
      if (!pick.equipped) problems.push(`長按 E 沒有裝備 ${JSON.stringify(pick)}`);
      if (chest.focused !== 'chest' || chest.opened !== 1 || chest.items < 3) problems.push(`寶箱異常 ${JSON.stringify(chest)}`);
      if (ammo.got <= 0 || ammo.hud !== String(ammo.got) || ammo.left !== 0) problems.push(`彈藥盒異常 ${JSON.stringify(ammo)}`);
      if (programs1 > programs0) problems.push(`掉落讓著色器程式數 ${programs0} → ${programs1}`);
      if (loopErrors) problems.push(`迴圈例外 ${loopErrors}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('、'));
      return `draw calls ${calls0} → ${calls1}（50 個掉落物）；靜止 ${settle.n} 個、移回 ${settle.respawned}；卡片「${pick.cardName}」、背包 +${pick.tapped}、長按裝備；寶箱掉落 ${chest.items} 個；特殊備彈 ${ammo.got}；著色器程式 ${programs0} → ${programs1}`;
    });

    await scenario('save', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      const boot = async () => {
        await page.waitFor(`!window.__swMark && ['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      };
      const reload = async () => {
        await page.evaluate(`window.__swMark = 1; location.reload()`);
        await sleep(300);
        await boot();
      };
      // 頁面端：目前的背包、武器欄、晶幣、備彈（比較用）。
      const snap = `(() => {
        const sw = window.__shardwake;
        const bp = sw.loot.backpack;
        return JSON.stringify({
          items: bp.items.map((i) => i.uid + ':' + i.rarity + ':' + i.acquiredAt),
          equipped: sw.weapons.slots.map((w, i) => (w ? w.def.id : null) + '|' + (bp.equippedAt(i, w?.def.id)?.uid ?? '-')),
          credits: bp.credits,
          ammo: sw.ammoPools.amounts,
        });
      })()`;
      await boot();
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.save.deleteSave(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(500);
      // 透過拾取流程：點按放入背包 ×3、長按裝備 ×1（原本的原型武器直接替換）、晶幣、關閉無限備彈後消耗一些特殊彈藥。
      const picked = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        const L = sw.loot;
        const ok = [];
        for (let i = 0; i < 3; i++) ok.push(L.takeWeapon(L.generate({ level: 15, seed: 9100 + i, rarity: ['rare', 'legendary', 'prototype'][i] }), false));
        ok.push(L.takeWeapon(L.generate({ level: 15, seed: 9200, rarity: 'epic', archetype: 'shotgun' }), true));
        L.backpack.addCredits(321);
        sw.settings.set('trainingInfiniteAmmo', false);
        sw.ammoPools.amounts.special = 17;
        return ok;
      })()`);
      await sleep(400);
      await page.evaluate(`window.__shardwake.game.pause('user')`);
      await sleep(200);
      const before = await page.evaluate(snap);
      const st1 = await page.evaluate(`JSON.stringify(window.__shardwake.save.status)`);
      await reload();
      const after = await page.evaluate(snap);
      const st2 = await page.evaluate(`(() => { const s = window.__shardwake.save.status; return { kind: s.kind, from: s.loadedFrom }; })()`);
      // 設定頁「存檔」。
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.panel.close(); sw.menu.open('settings'); sw.settingsScreen.showPage('save'); })()`);
      await sleep(400);
      const pageText = await page.evaluate(`window.__shardwake.savePage.statusText`);
      saveShot('M2-04-save-page.png', await page.screenshot());
      // 主存檔被截斷 → 重新整理改用備份（先再存一次，讓備份存在）。
      // 只改備彈（不觸發節流存檔），立即存兩次讓備份是前一份，再截斷主存檔並馬上重新整理。
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.save.save('test'); sw.ammoPools.amounts.normal = 5; sw.save.save('test'); localStorage.setItem('shardwake:save:v1', localStorage.getItem('shardwake:save:v1').slice(0, 50)); })()`);
      await reload();
      const corrupt = await page.evaluate(`(() => { const sw = window.__shardwake; const s = sw.save.status; return { from: s.loadedFrom, hasCorrupt: s.hasCorrupt, credits: sw.loot.backpack.credits, items: sw.loot.backpack.count, raw: !!localStorage.getItem('shardwake:save:v1:corrupt'), notes: [...document.querySelectorAll('.sw-notes')].map((n) => n.textContent).join('|') }; })()`);
      // 設定頁的按鈕：匯出 → 刪除（第一次只進入確認）→ 再按一次刪除 → 貼上匯出字串 → 匯入（兩次）。
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.game.pause('user'); sw.menu.open('settings'); sw.settingsScreen.showPage('save'); })()`);
      await sleep(300);
      const btn = (label) => `[...document.querySelectorAll('.sw-save-page button')].find((b) => b.textContent.startsWith('${label}'))`;
      await page.evaluate(`${btn('匯出存檔')}.click()`);
      await sleep(300);
      const ui = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const field = document.querySelector('.sw-save-field');
        const exported = field.value;
        const del = ${btn('刪除存檔')};
        del.click();
        const armed = { label: del.textContent, items: sw.loot.backpack.count };
        del.click();
        const afterDelete = sw.loot.backpack.count;
        field.value = exported;
        const imp = ${btn('匯入存檔')};
        imp.click();
        imp.click();
        return { prefix: exported.slice(0, 15), armed, afterDelete, afterImport: sw.loot.backpack.count, credits: sw.loot.backpack.credits, flash: document.querySelector('.sw-save-flash').textContent };
      })()`);
      // 刪除存檔 → 背包清空、武器欄回到原型。
      const deleted = await page.evaluate(`(() => { const sw = window.__shardwake; sw.save.deleteSave(); sw.settings.set('trainingInfiniteAmmo', true); return { items: sw.loot.backpack.count, credits: sw.loot.backpack.credits, slot0: sw.weapons.slots[0].def.id, keys: Object.keys(localStorage).filter((k) => k.startsWith('shardwake:save')).sort() }; })()`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      if (picked.some((x) => !x)) problems.push(`拾取失敗 ${JSON.stringify(picked)}`);
      if (before !== after) problems.push(`重新整理後不一致：${before} ≠ ${after}`);
      if (JSON.parse(st1).kind !== 'ok' || st2.kind !== 'ok' || st2.from !== 'main') problems.push(`存檔狀態 ${st1} → ${JSON.stringify(st2)}`);
      if (!pageText.startsWith('已存檔')) problems.push(`設定頁狀態「${pageText}」`);
      if (corrupt.from !== 'backup' || !corrupt.hasCorrupt || !corrupt.raw || corrupt.items !== 3 || corrupt.credits !== 321 || !corrupt.notes.includes('備份')) problems.push(`損毀改用備份異常 ${JSON.stringify(corrupt)}`);
      if (ui.prefix !== 'SHARDWAKE-SAVE:' || !ui.armed.label.startsWith('再按一次') || ui.armed.items !== 3 || ui.afterDelete !== 0 || ui.afterImport !== 3 || ui.credits !== 321)
        problems.push(`設定頁按鈕異常 ${JSON.stringify(ui)}`);
      if (deleted.items !== 0 || deleted.credits !== 0 || deleted.keys.join() !== 'shardwake:save:v1') problems.push(`刪除存檔異常 ${JSON.stringify(deleted)}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('、'));
      const b = JSON.parse(before);
      return `背包 ${b.items.length} 件、裝備 ${b.equipped.filter((x) => !x.endsWith('|-')).length} 欄、晶幣 ${b.credits}、特殊備彈 ${b.ammo.special} 重新整理後一致；設定頁「${pageText}」；主存檔截斷後改用備份；設定頁匯出 → 二次確認刪除 → 匯入還原（${ui.flash}）；刪除後回到原型`;
    });

    await scenario('inventory', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      const boot = async () => {
        await page.waitFor(`!window.__swMark && ['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      };
      const reload = async () => {
        await page.evaluate(`window.__swMark = 1; location.reload()`);
        await sleep(300);
        await boot();
      };
      const snap = `(() => {
        const sw = window.__shardwake;
        const bp = sw.loot.backpack;
        return JSON.stringify({
          items: bp.items.map((i) => i.uid + ':' + i.locked + ':' + i.junk),
          equipped: sw.weapons.slots.map((w, i) => (w ? w.def.id : null) + '|' + (bp.equippedAt(i, w?.def.id)?.uid ?? '-')),
          credits: bp.credits,
          shards: bp.shards,
        });
      })()`;
      await boot();
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.panel.close(); sw.save.deleteSave(); localStorage.removeItem('shardwake:inventory:v1'); sw.menuActions.start(); })()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(600);
      // 1. 地上的武器：物品卡 → 按住比較鍵顯示詳細數值 → 點按 E 放入背包。
      const card = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.player.teleport({ x: 0, y: 0.35, z: 62 }, 0, 0);
        await wait(200);
        const p = sw.player.position;
        const item = sw.loot.generate({ level: 20, seed: 5150, rarity: 'legendary', archetype: 'assaultRifle' });
        const g = sw.loot.spawner.spawnWeapon(item, { x: p.x + 0.3, y: 0.9, z: p.z - 1.8 }, { eject: false, yaw: Math.PI / 2 });
        await wait(900);
        const eyeY = sw.player.position.y + sw.player.state.eyeHeight;
        const dx = g.pos.x - p.x, dz = g.pos.z - p.z;
        sw.input.view.set(Math.atan2(-dx, -dz), Math.atan2(g.pos.y - eyeY, Math.hypot(dx, dz)));
        await wait(400);
        const cmpBit = sw.actionBit.compare;
        sw.input.setFrameSource((f) => { f.held |= cmpBit; return true; });
        await wait(400);
        const el = document.querySelector('.sw-card-detail');
        const out = { uid: item.uid, card: !!document.querySelector('.sw-card') && !document.querySelector('.sw-card').hidden, detail: !!el && !el.hidden, rows: el ? [...el.querySelectorAll('.sw-cmp-row')].filter((r) => !r.hidden).length : 0, text: el?.textContent ?? '' };
        return out;
      })()`);
      if (shotsDir) saveShot('M2-05-item-card-compare.png', quantizePng(await page.screenshot(), 256));
      const tapped = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.input.setFrameSource(null);
        await wait(100);
        const bit = sw.actionBit.interact;
        let n = 0;
        sw.input.setFrameSource((f) => { n++; if (n <= 3) f.held |= bit; if (n === 1) f.pressed |= bit; return n < 8; });
        await wait(300);
        sw.input.setFrameSource(null);
        // 其他物品：各種稀有度與類型（拾取流程放入背包）。
        const L = sw.loot;
        const specs = [['common', 'smg'], ['uncommon', 'shotgun'], ['rare', 'railSniper'], ['epic', 'handCannon'], ['rare', 'beamGun'], ['common', 'machineGun'], ['uncommon', 'plasmaLauncher'], ['prototype', undefined]];
        specs.forEach(([rarity, archetype], i) => L.takeWeapon(L.generate({ level: 12 + i, seed: 6100 + i, rarity, ...(archetype ? { archetype } : {}) }), false));
        L.backpack.addCredits(250);
        return L.backpack.count;
      })()`);
      // 2. 開背包（暫停、根畫面 inventory）。
      const opened = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        const t0 = performance.now();
        const ok = sw.openInventory();
        const grid = document.querySelector('.sw-inv-grid');
        grid.getBoundingClientRect();
        const ms = performance.now() - t0;
        return { ok, ms, mode: sw.game.mode, reason: sw.game.pauseReason, menu: document.documentElement.dataset.swMenu, tiles: document.querySelectorAll('.sw-inv:not(.sw-hub) .sw-inv-tile').length, count: sw.loot.backpack.count };
      })()`);
      await sleep(300);
      // 3. 點傳說步槍的格子（比較）→ 按住比較鍵看擊殺時間 → 截圖。
      const compared = await page.evaluate(`!!document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile[data-uid="${card.uid}"]')`);
      const cmp = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const uid = ${JSON.stringify(card.uid)};
        document.querySelector('.sw-inv-slot[data-slot="0"]').click();
        await wait(50);
        document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile[data-uid="' + uid + '"]').click();
        await wait(100);
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', key: 'z', bubbles: true, cancelable: true }));
        await wait(150);
        const wrap = document.querySelector('.sw-inv-d-detailwrap');
        const deltas = [...document.querySelectorAll('.sw-inv-d-stats .sw-cmp-delta')].map((d) => (d.querySelector('[data-icon]')?.dataset.icon ?? '') + d.textContent);
        const out = {
          selected: document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile.is-selected')?.dataset.uid === uid,
          compare: document.querySelector('.sw-inv-d-compare')?.textContent ?? '',
          deltas,
          detail: !!wrap && !wrap.hidden,
          ttkRows: wrap ? [...wrap.querySelectorAll('.sw-cmp-row')].filter((r) => !r.hidden).length : 0,
          mode: sw.game.mode,
        };
        return out;
      })()`);
      if (shotsDir) saveShot('M2-05-inventory-compare.png', quantizePng(await page.screenshot(), 256));
      // 4. 放開比較鍵、雙擊裝備到武器欄 1；鎖定一件、右鍵標記垃圾、分解、一鍵分解垃圾。
      const ops = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const uid = ${JSON.stringify(card.uid)};
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyZ', key: 'z', bubbles: true }));
        await wait(80);
        const detailAfterUp = !document.querySelector('.sw-inv-d-detailwrap').hidden;
        const bp = sw.loot.backpack;
        const before = bp.count;
        document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile[data-uid="' + uid + '"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await wait(100);
        const equipped = sw.weapons.slots[0]?.def.id === uid && bp.equippedAt(0, uid)?.uid === uid;
        const afterEquip = bp.count;
        const tile = (pred) => [...document.querySelectorAll('.sw-inv:not(.sw-hub) .sw-inv-tile')].find((t) => pred(bp.items.find((i) => i.uid === t.dataset.uid)));
        // 鎖定原型物品（按鈕）。
        const proto = bp.items.find((i) => i.rarity === 'prototype');
        document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile[data-uid="' + proto.uid + '"]').click();
        await wait(60);
        document.querySelector('.sw-inv-act-lock').click();
        await wait(60);
        const lockedOk = proto.locked === true && document.querySelector('.sw-inv-act-salvage').disabled === true;
        // 右鍵標記兩件普通、一件精良為垃圾；右鍵鎖定的原型不會變垃圾。
        const marks = bp.items.filter((i) => i.rarity === 'common' || i.rarity === 'uncommon').map((i) => i.uid);
        for (const u of marks) {
          document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile[data-uid="' + u + '"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
          await wait(30);
        }
        document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile[data-uid="' + proto.uid + '"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        await wait(30);
        const junkCount = bp.items.filter((i) => i.junk).length;
        const protoJunk = proto.junk;
        // 分解一件稀有（不需要確認）。
        const rare = bp.items.find((i) => i.rarity === 'rare');
        document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile[data-uid="' + rare.uid + '"]').click();
        await wait(60);
        const shards0 = bp.shards;
        document.querySelector('.sw-inv-act-salvage').click();
        await wait(60);
        const rareGone = !bp.items.some((i) => i.uid === rare.uid);
        const shards1 = bp.shards;
        // 史詩：第一次只進入確認。
        const epic = bp.items.find((i) => i.rarity === 'epic');
        document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile[data-uid="' + epic.uid + '"]').click();
        await wait(60);
        document.querySelector('.sw-inv-act-salvage').click();
        await wait(60);
        const epicArmed = bp.items.some((i) => i.uid === epic.uid) && document.querySelector('.sw-inv-act-salvage').classList.contains('is-armed');
        // 一鍵分解垃圾（兩下）。
        const junkBtn = document.querySelector('.sw-inv-junk-all');
        const label = junkBtn.textContent;
        junkBtn.click();
        await wait(60);
        const armedLabel = junkBtn.textContent;
        junkBtn.click();
        await wait(100);
        const shards2 = bp.shards;
        // 詳細數值的按鈕（只用滑鼠）。
        document.querySelector('.sw-inv:not(.sw-hub) .sw-inv-tile').click();
        await wait(50);
        document.querySelector('.sw-inv-detail-toggle').click();
        await wait(80);
        const toggleDetail = !document.querySelector('.sw-inv-d-detailwrap').hidden;
        document.querySelector('.sw-inv-detail-toggle').click();
        await wait(50);
        // 篩選：只看傳說以上（點稀有度晶片）→ 清除。
        document.querySelector('.sw-inv-chip[data-rarity="prototype"]').click();
        await wait(60);
        const filtered = document.querySelectorAll('.sw-inv:not(.sw-hub) .sw-inv-tile').length;
        document.querySelector('.sw-inv-reset').click();
        await wait(60);
        return { detailAfterUp, equipped, before, afterEquip, lockedOk, junkCount, protoJunk, rareGone, shards0, shards1, epicArmed, label, armedLabel, shards2, count: bp.count, toggleDetail, filtered, tiles: document.querySelectorAll('.sw-inv:not(.sw-hub) .sw-inv-tile').length };
      })()`);
      if (shotsDir) saveShot('M2-05-inventory.png', quantizePng(await page.screenshot(), 256));
      // 5. Esc → 直接回到遊玩（M6-01）；再開背包；背包鍵關閉 → 回到遊玩（#nolock 直接繼續）。
      const closing = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
        await wait(80);
        const esc = { mode: sw.game.mode, reason: sw.game.pauseReason, menu: document.documentElement.dataset.swMenu };
        await wait(80);
        const resumed = sw.game.mode;
        // 用按鍵開啟（輸入系統的背包動作）與關閉。
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab', key: 'Tab', bubbles: true, cancelable: true }));
        await wait(80);
        const viaKey = { mode: sw.game.mode, menu: document.documentElement.dataset.swMenu };
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Tab', key: 'Tab', bubbles: true }));
        const ev = new KeyboardEvent('keydown', { code: 'Tab', key: 'Tab', bubbles: true, cancelable: true });
        window.dispatchEvent(ev);
        await wait(80);
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Tab', key: 'Tab', bubbles: true }));
        return { esc, resumed, viaKey, closed: sw.game.mode, menu: document.documentElement.dataset.swMenu, prevented: ev.defaultPrevented };
      })()`);
      await sleep(400);
      await page.evaluate(`window.__shardwake.game.pause('user')`);
      await sleep(200);
      const before = await page.evaluate(snap);
      await reload();
      const after = await page.evaluate(snap);
      // 6. 60 件：開啟時間（同步建立與版面計算）。
      const big = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.panel.close();
        sw.menuActions.start();
        await wait(300);
        const bp = sw.loot.backpack;
        let seed = 7000;
        while (!bp.full) { const it = sw.loot.generate({ level: 1 + (seed % 30), seed: seed++ }); it.acquiredAt = Date.now(); bp.add(it); }
        await wait(100);
        const times = [];
        for (let i = 0; i < 3; i++) {
          const t0 = performance.now();
          sw.openInventory();
          document.querySelector('.sw-inv-grid').getBoundingClientRect();
          times.push(performance.now() - t0);
          await new Promise((r) => requestAnimationFrame(() => r()));
          await wait(60);
          if (i < 2) { sw.closeInventory(true); await wait(120); }
        }
        return { times, internal: sw.inventoryScreen.lastOpenMs, tiles: document.querySelectorAll('.sw-inv:not(.sw-hub) .sw-inv-tile').length, count: bp.count };
      })()`);
      await sleep(300);
      if (shotsDir) saveShot('M2-05-inventory-60.png', quantizePng(await page.screenshot(), 256));
      const loopErrors = await page.evaluate(`window.__shardwake.frameGuard.errors`);
      await page.evaluate(`window.__shardwake.save.deleteSave(); localStorage.removeItem('shardwake:inventory:v1')`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      if (!card.card || !card.detail || card.rows < 6) problems.push(`物品卡詳細數值異常 ${JSON.stringify(card)}`);
      if (tapped !== 9) problems.push(`拾取後背包 ${tapped} 件（應為 9）`);
      if (!opened.ok || opened.mode !== 'paused' || opened.reason !== 'inventory' || opened.menu !== 'inventory' || opened.tiles !== opened.count) problems.push(`開啟背包異常 ${JSON.stringify(opened)}`);
      if (!compared) problems.push('找不到拾取的物品格子');
      if (!cmp.selected || !cmp.compare.includes('武器欄 1') || !cmp.deltas.some((d) => /^ui\.(up|down)/.test(d)) || !cmp.detail || cmp.ttkRows < 6 || cmp.mode !== 'paused') problems.push(`比較異常 ${JSON.stringify(cmp)}`);
      if (ops.detailAfterUp || !ops.equipped || ops.afterEquip !== ops.before - 1 || !ops.lockedOk || ops.junkCount !== 4 || ops.protoJunk || !ops.rareGone || !(ops.shards1 > ops.shards0) || !ops.epicArmed || !ops.armedLabel.startsWith('再按一次') || !(ops.shards2 > ops.shards1) || ops.count !== ops.afterEquip - 5 || !ops.toggleDetail || ops.filtered !== 1 || ops.tiles !== ops.count)
        problems.push(`背包操作異常 ${JSON.stringify(ops)}`);
      if (closing.esc.mode !== 'playing' || closing.esc.menu !== 'none' || closing.resumed !== 'playing' || closing.viaKey.mode !== 'paused' || closing.viaKey.menu !== 'inventory' || closing.closed !== 'playing' || closing.menu !== 'none' || !closing.prevented)
        problems.push(`開關背包異常 ${JSON.stringify(closing)}`);
      if (before !== after) problems.push(`重新整理後不一致：${before} ≠ ${after}`);
      if (big.count !== 60 || big.tiles !== 60 || Math.max(...big.times) >= 50) problems.push(`60 件開啟異常 ${JSON.stringify(big)}`);
      if (loopErrors) problems.push(`迴圈例外 ${loopErrors}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('、'));
      const b = JSON.parse(before);
      return `物品卡詳細 ${card.rows} 列；背包 ${opened.tiles} 件開啟 ${opened.ms.toFixed(1)} ms；比較「${cmp.compare}」${cmp.deltas.join(' ')}；雙擊裝備、鎖定、垃圾 ${ops.junkCount} 件、分解 → 碎片 ${ops.shards2}；Esc → 直接回到遊玩；Tab 開關；重新整理後 ${b.items.length} 件與旗標一致；60 件開啟 ${big.times.map((x) => x.toFixed(1)).join('／')} ms（內部 ${big.internal.toFixed(1)} ms）`;
    });

    await scenario('gear', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      const boot = async () => {
        await page.waitFor(`!window.__swMark && ['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      };
      await boot();
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.save.deleteSave(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(800);
      const programs0 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      const ground = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const look = (x, y, z) => {
          const eyeY = sw.player.position.y + sw.player.state.eyeHeight;
          const dx = x - sw.player.position.x, dz = z - sw.player.position.z;
          sw.input.view.set(Math.atan2(-dx, -dz), Math.atan2(y - eyeY, Math.hypot(dx, dz)));
        };
        sw.loot.spawner.clearAll();
        sw.player.teleport({ x: 0, y: 0.35, z: 62 }, 0, 0);
        await wait(300);
        const p = sw.player.position;
        const dashBefore = sw.player.abilities.dash.max;
        const pipsBefore = document.querySelectorAll('.sw-ability-dash .sw-pip').length;
        return { dashBefore, pipsBefore, p: { x: p.x, z: p.z } };
      })()`);
      // 地上的推進器模組（指定「額外 Dash」詞綴）→ 準星指向 → 長按 E 裝備。
      const pick = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const look = (x, y, z) => {
          const eyeY = sw.player.position.y + sw.player.state.eyeHeight;
          const dx = x - sw.player.position.x, dz = z - sw.player.position.z;
          sw.input.view.set(Math.atan2(-dx, -dz), Math.atan2(y - eyeY, Math.hypot(dx, dz)));
        };
        const p = sw.player.position;
        const m = sw.gear.generateModule({ level: 12, seed: 6262, rarity: 'epic', slot: 'thruster', affixes: ['thruster.extraDash'] });
        const g = sw.loot.spawner.spawnModule(m, { x: p.x, y: 0.9, z: p.z - 1.6 }, { eject: false, yaw: 0 });
        await wait(1200);
        look(g.pos.x, g.pos.y, g.pos.z);
        await wait(500);
        const card = document.querySelector('.sw-card-module');
        const out = {
          spawned: !!g,
          settled: g.state,
          focused: sw.loot.interaction.state.focused?.kind ?? null,
          card: !!card && !card.hidden,
          cardName: card?.querySelector('.sw-card-name')?.textContent ?? '',
          preview: [...(card?.querySelectorAll('.sw-card-preview .sw-cmp-row') ?? [])].filter((r) => !r.hidden).map((r) => r.textContent).join(' / '),
        };
        const bit = sw.actionBit.interact;
        let n = 0;
        sw.input.setFrameSource((f) => { n++; f.held |= bit; if (n === 1) f.pressed |= bit; return n < 100; });
        await wait(1100);
        sw.input.setFrameSource(null);
        await wait(300);
        out.removed = !sw.loot.spawner.items.includes(g);
        out.equipped = sw.loot.backpack.modules.thruster?.uid === m.uid;
        out.dash = sw.player.abilities.dash.max;
        out.stat = sw.playerStats.get('dashCharges');
        out.pips = document.querySelectorAll('.sw-ability-dash .sw-pip').length;
        out.uid = m.uid;
        return out;
      })()`);
      saveShot('M2-06-equipped-hud.png', await page.screenshot());
      // 背包：模組欄與詳細（點模組欄 → 卸下預覽）。
      const inv = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.openInventory();
        await wait(400);
        const slot = document.querySelector('.sw-inv-mslot[data-module="thruster"]');
        slot?.click();
        await wait(200);
        const name = document.querySelector('.sw-inv-d-name, .sw-inv-detail [class*="name"]')?.textContent ?? '';
        const preview = [...document.querySelectorAll('.sw-inv-d-preview .sw-cmp-row')].filter((r) => !r.hidden).length;
        return { open: sw.menu.isOpen, slotText: slot?.textContent ?? '', name, preview };
      })()`);
      saveShot('M2-06-inventory.png', await page.screenshot());
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.closeInventory(true); })()`);
      await sleep(300);
      const programs1 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      await page.evaluate(`window.__shardwake.game.pause('user')`);
      await sleep(300);
      await page.evaluate(`window.__swMark = 1; location.reload()`);
      await sleep(300);
      await boot();
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(600);
      const after = await page.evaluate(`(() => { const sw = window.__shardwake; return { uid: sw.loot.backpack.modules.thruster?.uid ?? null, dash: sw.player.abilities.dash.max, pips: document.querySelectorAll('.sw-ability-dash .sw-pip').length }; })()`);
      await page.evaluate(`window.__shardwake.save.deleteSave()`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      if (!pick.spawned || pick.settled !== 'settled' || pick.focused !== 'loot' || !pick.card || !pick.cardName) problems.push(`地上模組或模組卡異常 ${JSON.stringify(pick)}`);
      if (!pick.preview.includes('Dash')) problems.push(`模組卡沒有 Dash 充能預覽：${pick.preview}`);
      if (!pick.removed || !pick.equipped || pick.dash !== ground.dashBefore + 1 || pick.stat !== pick.dash || pick.pips !== ground.pipsBefore + 1)
        problems.push(`長按裝備後 Dash 異常：${JSON.stringify({ ...pick, before: ground })}`);
      if (!inv.open || inv.name !== pick.cardName || !inv.slotText.includes(pick.cardName) || inv.preview < 1) problems.push(`背包模組欄異常 ${JSON.stringify(inv)}`);
      if (programs1 > programs0) problems.push(`著色器程式數增加 ${programs0} → ${programs1}`);
      if (after.uid !== pick.uid || after.dash !== pick.dash || after.pips !== pick.pips) problems.push(`重新整理後模組欄不一致 ${JSON.stringify(after)}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('、'));
      return `「${pick.cardName}」模組卡預覽「${pick.preview.split(' / ')[0]}」；長按 E 裝備後 Dash ${ground.dashBefore} → ${pick.dash}、HUD ${pick.pips} 格；背包模組欄與卸下預覽 ${inv.preview} 列；重新整理後仍在；著色器程式 ${programs0} → ${programs1}`;
    });

    await scenario('ai', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(800);
      const programs0 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      const fight = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const nav = sw.nav.report;
        const ev = (window.__aiEv = { tele: { charge: 0, ground: 0, laser: 0 }, alerts: 0, killed: 0, targetKilled: 0, states: {} });
        sw.bus.on('enemy:telegraph', (e) => { if (e.phase === 'start') ev.tele[e.kind]++; });
        sw.bus.on('enemy:alert', () => ev.alerts++);
        sw.bus.on('enemy:killed', () => ev.killed++);
        sw.bus.on('target:killed', (e) => { if (e.kind === 'enemy') ev.targetKilled++; });
        sw.health.config.invulnerable = true;
        sw.ai.AI_CONFIG.lootDrops = false;
        sw.player.teleport({ x: 50, y: 0, z: 14 }, 0, 0);
        sw.input.view.set(0, -0.05);
        await wait(200);
        const spawned = sw.ai.spawnMixed(9);
        await wait(7000);
        const es = sw.enemies.enemies;
        for (const e of es) ev.states[e.brain.state] = (ev.states[e.brain.state] ?? 0) + 1;
        const engaged = es.filter((e) => e.brain.machine.isIn('combat')).length;
        let stuck = 0;
        for (const e of es) stuck += e.loco.stuckCount;
        const bolts = sw.enemies.bolts.stats.spawned;
        const calls = sw.renderer.info.render.calls;
        return { nav: nav && { ok: nav.ok, ms: Math.round(nav.ms), tris: nav.navTriangles, links: nav.links }, spawned, engaged, stuck, bolts, calls, ev,
          drawn: sw.enemyVisuals.drawn, thinks: Math.round(sw.enemies.stats.thinksPerSec), stepMs: +sw.enemies.stats.stepMsAvg.toFixed(3) };
      })()`);
      if (shotsDir) saveShot('M3-01-ai.png', await page.screenshot());
      const kill = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const info = { amount: 1e6, isCrit: false, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: -1 }, source: 'player',
          weaponId: 'test', isKill: false, target: null, zone: 'body', kind: 'hitscan', shotId: 0, distance: 10, element: null, layer: null };
        const before = window.__aiEv.killed;
        const alive = sw.enemies.aliveCount;
        for (const e of [...sw.enemies.enemies]) e.applyDamage(info);
        await wait(1200);
        return { left: sw.enemies.count, alive, killed: window.__aiEv.killed - before, targetKilled: window.__aiEv.targetKilled, totalKilled: window.__aiEv.killed };
      })()`);
      const programs1 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      // 除錯顯示：全部打開、再生成幾個敵人。
      const dbg = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        Object.assign(sw.aiDebug.flags, { navMesh: true, links: true, flyGraph: true, cones: true, paths: true, states: true, hearing: true });
        sw.ai.spawnMixed(3);
        await wait(1500);
        const labels = [...document.querySelectorAll('.ai-debug-labels > div')].filter((d) => d.style.display !== 'none').map((d) => d.textContent);
        return { labels: labels.length, sample: labels[0] ?? '' };
      })()`);
      if (shotsDir) saveShot('M3-01-ai-debug.png', await page.screenshot());
      await page.evaluate(`(() => { const sw = window.__shardwake; Object.keys(sw.aiDebug.flags).forEach((k) => (sw.aiDebug.flags[k] = false)); sw.enemies.clear(); })()`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      if (!fight.nav?.ok || fight.nav.ms >= 300 || fight.nav.links !== 2) problems.push(`導航網格 ${JSON.stringify(fight.nav)}`);
      if (fight.spawned !== 9) problems.push(`生成 ${fight.spawned}／9`);
      if (fight.engaged < 3) problems.push(`交戰中只有 ${fight.engaged} 個 ${JSON.stringify(fight.ev.states)}`);
      if (fight.bolts <= 0) problems.push('沒有敵方投射物');
      if (fight.ev.tele.charge + fight.ev.tele.ground + fight.ev.tele.laser <= 0) problems.push('沒有攻擊預警');
      if (fight.stuck > 3) problems.push(`卡住 ${fight.stuck} 次`);
      if (kill.killed !== kill.alive || kill.totalKilled !== fight.spawned || kill.targetKilled !== kill.totalKilled || kill.left !== 0)
        problems.push(`擊毀 ${JSON.stringify(kill)}`);
      if (programs1 > programs0) problems.push(`著色器程式數 ${programs0} → ${programs1}`);
      if (dbg.labels < 1) problems.push('除錯狀態標籤沒有顯示');
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('；'));
      return `導航網格 ${fight.nav.ms} ms（${fight.nav.tris} 三角形、${fight.nav.links} 條連結）；9 個敵人 ${fight.engaged} 個交戰、預警 ${JSON.stringify(fight.ev.tele)}、投射物 ${fight.bolts}、警報 ${fight.ev.alerts}、AI ${fight.stepMs} ms/步；全部擊毀；著色器程式 ${programs0} → ${programs1}；除錯標籤「${dbg.sample}」`;
    });

    await scenario('roster', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(800);
      // 1. 排成一列：AI 暫停，全部面向玩家。
      const lineup = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.health.config.invulnerable = true;
        sw.ai.AI_CONFIG.lootDrops = false;
        sw.player.teleport({ x: 50, y: 0, z: 3 }, 0, 0);
        sw.input.view.set(0, 0.02);
        await wait(200);
        sw.ai.AI_CONFIG.enabled = false;
        const defs = sw.ai.ENEMY_ROSTER;
        const made = [];
        defs.forEach((d, i) => {
          const x = 50 + (i - (defs.length - 1) / 2) * 2.7;
          const e = sw.enemies.spawn(d, { x, y: d.locomotion === 'flying' ? 2.4 : 0, z: -5 });
          if (e) { e.yaw = Math.PI; made.push(d.id); }
        });
        await wait(1500);
        return { made, drawn: sw.enemyVisuals.drawn, calls: sw.renderer.info.render.calls };
      })()`);
      if (shotsDir) saveShot('M3-02-lineup.png', await page.screenshot());
      const programs0 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      // 2. 交戰：全陣容 + 混戰。
      const fight = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.enemies.clear();
        sw.ai.AI_CONFIG.enabled = true;
        const ev = (window.__rosterEv = { tele: { charge: 0, ground: 0, laser: 0 }, launch: 0, detonate: 0, leap: 0, dive: 0, ward: 0, deploy: 0, blocked: 0, killed: 0, byPlayer: 0 });
        sw.bus.on('enemy:telegraph', (e) => { if (e.phase === 'start') ev.tele[e.kind]++; });
        sw.bus.on('enemy:ordnance', (e) => { ev[e.phase]++; });
        sw.bus.on('enemy:leap', () => ev.leap++);
        sw.bus.on('enemy:dive', (e) => { if (e.phase === 'start') ev.dive++; });
        sw.bus.on('enemy:ability', (e) => { ev[e.kind]++; });
        sw.bus.on('enemy:blocked', () => ev.blocked++);
        sw.bus.on('enemy:killed', (e) => { ev.killed++; if (e.byPlayer) ev.byPlayer++; });
        sw.player.teleport({ x: 50, y: 0, z: 14 }, 0, 0);
        sw.input.view.set(0, -0.02);
        await wait(200);
        const spawned = sw.ai.spawnSquad('roster') + sw.ai.spawnSquad('gauntlet');
        // 堡壘正面能量盾：從前方打幾發（模擬玩家射擊）。
        const bw = sw.enemies.enemies.find((e) => e.def.id === 'bulwark');
        let shotsAtShield = 0;
        const info = { amount: 5, isCrit: false, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: 0 }, source: 'player',
          weaponId: 'test', isKill: false, target: null, zone: 'body', kind: 'hitscan', shotId: 0, distance: 10, element: null, layer: null };
        let teleShot = false;
        for (let t = 0; t < 14; t++) {
          await wait(1000);
          if (bw && bw.alive) {
            info.dir.x = Math.sin(bw.yaw); info.dir.z = Math.cos(bw.yaw);
            bw.getCenter(info.point);
            bw.applyDamage(info);
            shotsAtShield++;
          }
        }
        const es = sw.enemies.enemies;
        const engaged = es.filter((e) => e.alive && e.brain.machine.isIn('combat')).length;
        let stuck = 0;
        for (const e of es) stuck += e.loco.stuckCount;
        return { spawned, engaged, stuck, shotsAtShield, ev, stepMs: +sw.enemies.stats.stepMsAvg.toFixed(3), drawn: sw.enemyVisuals.drawn, calls: sw.renderer.info.render.calls, alive: sw.enemies.aliveCount };
      })()`);
      if (shotsDir) saveShot('M3-02-fight.png', await page.screenshot());
      // 3. 預警特寫：獵犬、蟎雷、長眼在面前。
      await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.enemies.clear();
        sw.player.teleport({ x: 50, y: 0, z: 10 }, 0, 0);
        sw.input.view.set(0, -0.12);
        const R = sw.ai.ENEMY_ROSTER;
        const by = (id) => R.find((d) => d.id === id);
        sw.enemies.spawn(by('hound'), { x: 47, y: 0, z: 1 });
        sw.enemies.spawn(by('mite'), { x: 53, y: 0, z: 4 });
        sw.enemies.spawn(by('sentinel'), { x: 50, y: 0, z: -6 });
        sw.enemies.spawn(by('longsight'), { x: 56, y: 0, z: -14 });
        const deadline = performance.now() + 6000;
        while (performance.now() < deadline) {
          await wait(50);
          const on = sw.enemies.enemies.filter((e) => e.attacks.phase === 'windup' && e.attacks.current?.telegraph).length;
          if (on >= 2) break;
        }
      })()`);
      if (shotsDir) saveShot('M3-02-telegraphs.png', await page.screenshot());
      const kill = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const info = { amount: 1e7, isCrit: false, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: -1 }, source: 'player',
          weaponId: 'test', isKill: false, target: null, zone: 'body', kind: 'status', shotId: 0, distance: 10, element: null, layer: null };
        for (const e of [...sw.enemies.enemies]) e.applyDamage(info);
        await wait(1500);
        return { left: sw.enemies.count };
      })()`);
      const programs1 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.enemies.clear(); sw.ai.AI_CONFIG.enabled = true; })()`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      const ev = fight.ev;
      if (lineup.made.length !== 7) problems.push(`排列 ${lineup.made.length}／7`);
      if (fight.spawned !== 18) problems.push(`生成 ${fight.spawned}／18`);
      if (fight.engaged < 6) problems.push(`交戰中只有 ${fight.engaged} 個`);
      if (ev.tele.ground <= 0 || ev.tele.charge <= 0 || ev.tele.laser <= 0) problems.push(`預警種類不全 ${JSON.stringify(ev.tele)}`);
      if (ev.launch <= 0 || ev.detonate <= 0) problems.push(`沒有手雷／火箭 ${ev.launch}/${ev.detonate}`);
      if (ev.leap + ev.dive <= 0) problems.push('沒有跳撲或俯衝');
      if (ev.ward + ev.deploy <= 0) problems.push('織網者沒有施放能力');
      if (ev.blocked <= 0 && fight.shotsAtShield > 0) problems.push('能量盾沒有擋下');
      if (fight.stuck > 6) problems.push(`卡住 ${fight.stuck} 次`);
      if (kill.left !== 0) problems.push(`還剩 ${kill.left} 個`);
      if (programs1 > programs0) problems.push(`著色器程式數 ${programs0} → ${programs1}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(`${problems.join('；')}（${JSON.stringify(ev)}）`);
      return `7 種排列 draw call ${lineup.calls}；18 個敵人 ${fight.engaged} 個交戰、預警 ${JSON.stringify(ev.tele)}、手雷火箭 ${ev.launch}／爆炸 ${ev.detonate}、跳撲 ${ev.leap}、俯衝 ${ev.dive}、護盾編織 ${ev.ward}、部署 ${ev.deploy}、擋下 ${ev.blocked}、AI ${fight.stepMs} ms/步、draw call ${fight.calls}；全部擊毀；著色器程式 ${programs0} → ${programs1}`;
    });

    await scenario('encounter', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(800);
      const programs0 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      // 1. 精英排列：AI 暫停、面向玩家。
      const lineup = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.health.config.invulnerable = true;
        sw.ai.AI_CONFIG.lootDrops = false;
        sw.player.teleport({ x: 50, y: 0, z: 6 }, 0, 0);
        sw.input.view.set(0, 0.0);
        await wait(200);
        sw.ai.AI_CONFIG.enabled = false;
        const R = sw.ai.ENEMY_ROSTER;
        const by = (id) => R.find((d) => d.id === id);
        const list = [
          ['sentinel', ['armored', 'regen'], 44.5, 0],
          ['hound', ['swift', 'blink', 'berserk'], 48.2, 0],
          ['stinger', ['emp', 'reflect'], 51.8, 2.6],
          ['longsight', ['volatile'], 55.5, 0],
        ];
        const made = [];
        for (const [id, aff, x, y] of list) {
          const e = sw.enemies.spawn(by(id), { x, y, z: -3 }, { elite: aff });
          if (e) { e.yaw = Math.PI; made.push(e); }
        }
        const st = made.find((e) => e.def.id === 'stinger');
        if (st) { st.elite.reflect = 'on'; st.elite.reflectTimer = 60; }
        const hd = made.find((e) => e.def.id === 'hound');
        if (hd) { hd.elite.berserk = true; }
        await wait(1500);
        const enc = sw.encounters;
        return { made: made.length, rings: enc.visuals.drawn.elites, shells: enc.visuals.drawn.shells, plates: enc.plates.visible, calls: sw.renderer.info.render.calls,
          chips: document.querySelectorAll('.sw-elite-plate:not([hidden]) .sw-elite-affix').length };
      })()`);
      if (shotsDir) saveShot('M3-03-elites.png', await page.screenshot());
      // 2. 遭遇戰終端：準星對準時顯示互動提示。
      const terminal = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.enemies.clear();
        sw.player.teleport({ x: 45, y: 0, z: 23.4 }, 0, 0);
        sw.input.view.set(0, -0.32);
        await wait(600);
        const st = sw.loot.interaction.state;
        const p = st.focused ? st.focused.prompt() : null;
        return { kind: st.focused?.kind ?? null, inRange: st.inRange, press: p?.press ?? '', hold: p?.hold ?? '' };
      })()`);
      if (shotsDir) saveShot('M3-03-terminal.png', await page.screenshot());
      // 3. 生成預警特寫：暫時把「視線外」的視角設成 1°，讓預警出現在畫面裡。
      const warn = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const enc = sw.encounters;
        sw.ai.AI_CONFIG.enabled = true;
        sw.player.teleport({ x: 50, y: 0, z: 19 }, 0, 0);
        sw.input.view.set(0, -0.04);
        await wait(300);
        const rules = enc.encounters.rules;
        const fov = rules.viewFovDeg;
        rules.viewFovDeg = 1;
        // 精英獵殺：第 1 波在北側與中央（畫面前方）傳送。
        enc.start(enc.ENCOUNTERS.find((e) => e.id === 'elite-hunt'), 1, 99);
        const deadline = performance.now() + 6000;
        let most = 0;
        while (performance.now() < deadline) {
          await wait(40);
          most = Math.max(most, enc.encounters.pending.length);
          if (enc.encounters.pending.length >= 1) break;
        }
        await wait(300);
        rules.viewFovDeg = fov;
        return { most };
      })()`);
      if (shotsDir) saveShot('M3-03-warnings.png', await page.screenshot());
      // 4. 正式跑一場：突擊波次（困難），模擬玩家擊毀。
      const fightP = page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const enc = sw.encounters;
        enc.stop();
        sw.enemies.clear();
        const ev = (window.__encEv = { warn: { warp: 0, pod: 0 }, spawn: 0, waves: 0, intensity: 0, maxIntensity: 0, end: null, elites: 0, phases: [] });
        sw.bus.on('encounter:spawnWarn', (e) => ev.warn[e.method]++);
        sw.bus.on('encounter:spawn', () => ev.spawn++);
        sw.bus.on('encounter:wave', () => ev.waves++);
        sw.bus.on('encounter:phase', (e) => ev.phases.push(e.phase));
        sw.bus.on('encounter:intensity', (e) => { ev.intensity++; ev.maxIntensity = Math.max(ev.maxIntensity, e.intensity); ev.lastIntensity = e.intensity; });
        sw.bus.on('encounter:end', (e) => { ev.end = e; });
        sw.bus.on('elite:spawned', () => ev.elites++);
        sw.player.teleport({ x: 50, y: 0, z: 16 }, 0, 0);
        sw.input.view.set(0, 0.02);
        await wait(200);
        const plan = enc.encounters.start(enc.ENCOUNTERS.find((e) => e.id === 'assault'), 1, 2024);
        const info = { amount: 1e7, isCrit: false, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: -1 }, source: 'player',
          weaponId: 'test', isKill: false, target: null, zone: 'body', kind: 'hitscan', shotId: 0, distance: 10, element: null, layer: null };
        let shot = false;
        let hud = null;
        let maxAlive = 0;
        const t0 = performance.now();
        let next = t0 + 4000;
        while (!ev.end && performance.now() - t0 < 120000) {
          await wait(50);
          const now = performance.now();
          // 視角慢慢轉（讓視線外的點輪流出現）。
          sw.input.view.set(Math.sin((now - t0) / 4000) * 1.4, 0.02);
          const own = sw.enemies.enemies.filter((e) => e.alive && e.tag !== '');
          maxAlive = Math.max(maxAlive, own.length);
          if (!shot && own.length >= 3) {
            shot = true;
            hud = { text: document.querySelector('.sw-encounter')?.textContent ?? '', hidden: document.querySelector('.sw-encounter')?.hidden ?? true };
            window.__encShotReady = true;
            await wait(600);
          }
          // 先等場上 ≥ 3 個（截圖）或 15 秒，再開始擊毀。
          if ((shot || now - t0 > 15000) && now >= next && own.length > 0) {
            next = now + 600;
            const e = own[0];
            e.getCenter(info.point);
            e.applyDamage(info);
          }
        }
        return { plan: { enemies: plan?.enemies ?? 0, elites: plan?.elites ?? 0 }, ev, hud, maxAlive, stats: enc.encounters.stats, last: enc.encounters.last,
          stepMs: +sw.enemies.stats.stepMsAvg.toFixed(3), calls: sw.renderer.info.render.calls };
      })()`);
      // 戰鬥中（場上 ≥ 3 個）截圖：HUD 遭遇戰面板、精英象徵物與名牌。
      await page.waitFor(`window.__encShotReady === true`, { timeout: 90000 }).catch(() => {});
      if (shotsDir) saveShot('M3-03-encounter.png', await page.screenshot());
      const fight = await fightP;
      const programs1 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.encounters.stop(); sw.enemies.clear(); sw.ai.AI_CONFIG.enabled = true; sw.ai.AI_CONFIG.lootDrops = true; })()`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      if (lineup.made !== 4) problems.push(`精英排列 ${lineup.made}／4`);
      if (lineup.rings !== 4) problems.push(`象徵物 ${lineup.rings}／4`);
      if (lineup.shells < 1) problems.push('反射護盾沒有畫出');
      if (lineup.plates < 4) problems.push(`名牌 ${lineup.plates}／4`);
      if (lineup.chips < 8) problems.push(`詞綴標籤 ${lineup.chips}／8`);
      if (terminal.kind !== 'terminal' || !terminal.press.includes('遭遇戰')) problems.push(`終端提示 ${JSON.stringify(terminal)}`);
      if (warn.most < 1) problems.push('沒有生成預警');
      const ev = fight.ev;
      if (!ev.end || ev.end.result !== 'cleared') problems.push(`遭遇戰沒有完成（${JSON.stringify(ev.end)}）`);
      if (ev.warn.warp <= 0 || ev.warn.pod <= 0) problems.push(`預警種類不全 ${JSON.stringify(ev.warn)}`);
      if (ev.waves !== 3) problems.push(`波次 ${ev.waves}／3`);
      if (ev.spawn < fight.plan.enemies) problems.push(`生成 ${ev.spawn}／${fight.plan.enemies}`);
      if (ev.intensity < 10 || ev.lastIntensity !== 0) problems.push(`強度事件 ${ev.intensity}、最後 ${ev.lastIntensity}`);
      if (!fight.hud || fight.hud.hidden || !fight.hud.text.includes('突擊波次')) problems.push(`HUD 遭遇戰面板 ${JSON.stringify(fight.hud)}（同時最多 ${fight.maxAlive}、${JSON.stringify(fight.stats)}、${JSON.stringify(fight.last)}、${JSON.stringify(fight.plan)}）`);
      if (programs1 > programs0) problems.push(`著色器程式數 ${programs0} → ${programs1}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('；'));
      return `精英 4 個（象徵物 ${lineup.rings}、護盾 ${lineup.shells}、名牌 ${lineup.plates}、詞綴標籤 ${lineup.chips}、draw call ${lineup.calls}）；終端「${terminal.press}」；突擊波次（困難）${fight.plan.enemies} 個敵人（精英 ${fight.plan.elites}）、預警 ${JSON.stringify(ev.warn)}、視線外 ${fight.stats.hiddenSpawns}／可見備案 ${fight.stats.visibleSpawns}、同時最多 ${fight.maxAlive}、強度最高 ${ev.maxIntensity.toFixed(2)}、節奏 ${ev.phases.join('→')}、${ev.end.time.toFixed(0)} s 完成；AI ${fight.stepMs} ms/步；著色器程式 ${programs0} → ${programs1}`;
    });

    await scenario('boss', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(800);
      const programs0 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      // 1. 競技場入口的 Boss 終端（準星對準時的互動提示）。
      const terminal = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.health.config.invulnerable = true;
        const t = sw.boss.arena.terminal.pos;
        sw.player.teleport({ x: t[0], y: 0, z: t[2] + 1.6 }, 0, 0);
        sw.input.view.set(0, -0.32);
        await wait(700);
        const st = sw.loot.interaction.state;
        const p = st.focused ? st.focused.prompt() : null;
        return { kind: st.focused?.kind ?? null, press: p?.press ?? '', hold: p?.hold ?? '' };
      })()`);
      if (shotsDir) saveShot('M3-04-terminal.png', await page.screenshot());
      // 2. 開始（困難）：事件紀錄、開場演出、HUD。
      const intro = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const b = sw.boss;
        const ev = (window.__bossEv = { start: 0, phases: [], attacks: {}, warns: {}, core: [], missiles: { launch: 0, blast: 0 }, enrage: 0, defeated: 0, ends: [], barrier: [], damaged: {} });
        sw.bus.on('boss:start', () => ev.start++);
        sw.bus.on('boss:phase', (e) => ev.phases.push(e.phase + ':' + e.stage));
        sw.bus.on('boss:attack', (e) => { if (e.stage === 'fire') ev.attacks[e.kind] = (ev.attacks[e.kind] ?? 0) + 1; if (e.stage === 'warn') ev.warns[e.kind] = (ev.warns[e.kind] ?? 0) + 1; });
        sw.bus.on('boss:core', (e) => ev.core.push(e.state));
        sw.bus.on('boss:missile', (e) => ev.missiles[e.stage]++);
        sw.bus.on('boss:enrage', () => ev.enrage++);
        sw.bus.on('boss:defeated', () => ev.defeated++);
        sw.bus.on('boss:end', (e) => ev.ends.push({ ...e }));
        sw.bus.on('boss:barrier', (e) => ev.barrier.push(e.closed));
        sw.bus.on('player:damaged', (e) => { ev.damaged[e.weaponId] = (ev.damaged[e.weaponId] ?? 0) + 1; });
        sw.player.teleport({ x: 108, y: 0, z: -62 }, -Math.PI / 2, 0);
        sw.input.view.set(-Math.PI / 2, 0.32);
        await wait(300);
        b.select.difficulty = 1;
        const ok = b.start(1);
        await wait(1800);
        return { ok, state: b.system.state, boss: b.system.boss.state, colliders: b.system.boss.colliderCount };
      })()`);
      if (shotsDir) saveShot('M3-04-intro.png', await page.screenshot());
      // 3. 第一階段：雷射牆（預警 → 展開）。玩家站在高處（不受地面攻擊）看。
      const p1 = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const b = sw.boss;
        const deadline = performance.now() + 8000;
        while (b.system.boss.state !== 'fight' && performance.now() < deadline) await wait(50);
        const hud = document.querySelector('.sw-boss');
        const hudInfo = { hidden: hud?.hidden ?? true, text: hud?.textContent ?? '' };
        b.system.config.passive = true;
        sw.player.teleport({ x: 112, y: 0, z: -62 }, -Math.PI / 2, 0);
        sw.input.view.set(-Math.PI / 2, 0.05);
        await wait(200);
        b.castAttack('laserWalls');
        await wait(2300);
        return { hud: hudInfo, walls: b.system.lasers.busy, stage: b.system.lasers.stage, calls: sw.renderer.info.render.calls };
      })()`);
      if (shotsDir) saveShot('M3-04-lasers.png', await page.screenshot());
      // 4. 第二階段：追蹤飛彈、地面電弧。
      const p2 = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const b = sw.boss;
        b.system.boss.forcePhaseClear();
        const deadline = performance.now() + 10000;
        while (!(b.system.boss.phaseIndex === 1 && b.system.boss.state === 'fight') && performance.now() < deadline) await wait(50);
        const immune = window.__bossEv.phases.slice();
        sw.input.view.set(-Math.PI / 2, 0.2);
        b.castAttack('missiles');
        await wait(2100);
        return { phase: b.system.boss.phaseIndex, immune, missiles: b.system.missiles.activeCount };
      })()`);
      if (shotsDir) saveShot('M3-04-missiles.png', await page.screenshot());
      const p2b = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const b = sw.boss;
        await wait(2500);
        // 電弧：從跑牆柱頂俯視（不受地面電弧影響）。
        const pl = b.arena.pylons[0];
        const top = b.arena.pylonSize[1];
        sw.player.teleport({ x: pl[0], y: top + 0.05, z: pl[1] }, 0, 0);
        const yaw = Math.atan2(-(b.arena.center[0] - pl[0]), -(b.arena.center[1] - pl[1]));
        sw.input.view.set(yaw, -0.5);
        await wait(300);
        b.castAttack('arcZones');
        await wait(2400);
        return { arcs: b.system.arcs.stage, pattern: b.system.arcs.pattern?.name ?? null };
      })()`);
      if (shotsDir) saveShot('M3-04-arcs.png', await page.screenshot());
      // 5. 第三階段：晶核循環（立即開啟），從高台看晶核。
      const p3 = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const b = sw.boss;
        await wait(3500);
        b.system.boss.forcePhaseClear();
        const deadline = performance.now() + 10000;
        while (!(b.system.boss.phaseIndex === 2 && b.system.boss.state === 'fight') && performance.now() < deadline) await wait(50);
        // M5-08：第一次進入第三階段時說明怎麼上高台。
        await wait(200);
        const tip = document.body.innerText.split('\\n').find((l) => l.includes('勾柱頂')) ?? null;
        b.forceCore();
        const d2 = performance.now() + 4000;
        while (b.system.boss.core !== 'open' && performance.now() < d2) await wait(50);
        await wait(300);
        const bp = b.system.boss.position;
        const pl = b.arena.pylons[0];
        const top = b.arena.pylonSize[1];
        const yaw = Math.atan2(-(bp.x - pl[0]), -(bp.z - pl[1]));
        const eye = top + 1.6;
        const dist = Math.hypot(bp.x - pl[0], bp.z - pl[1]);
        sw.input.view.set(yaw, Math.atan2(bp.y + 0.6 - eye, dist));
        await wait(500);
        return { tip, phase: b.system.boss.phaseIndex, core: b.system.boss.core, exposed: b.system.boss.weakExposed, armorVisible: b.system.boss.defense.armor };
      })()`);
      if (shotsDir) saveShot('M3-04-core.png', await page.screenshot());
      // 6. 玩家死亡 → 挑戰失敗、在入口重生、Boss 重置、屏障打開。
      const fail = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const b = sw.boss;
        sw.health.config.invulnerable = false;
        sw.health.kill('test', 'test');
        const deadline = performance.now() + 15000;
        while (!sw.health.alive && performance.now() < deadline) await wait(100);
        await wait(300);
        const p = sw.player.position;
        const s = b.arena.spawn.pos;
        sw.health.config.invulnerable = true;
        return { alive: sw.health.alive, dist: Math.hypot(p.x - s[0], p.z - s[2]), state: b.system.state, boss: b.system.boss.state, barrier: b.system.barrierClosed, guards: b.system.guardsAlive };
      })()`);
      // 7. 再挑戰 → 擊敗：掉落、戰鬥紀錄、存檔。
      const win = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const b = sw.boss;
        const full = { shield: 0, armor: 0, hull: 0 };
        const before = sw.loot.spawner.items.filter((i) => i.kind === 'weapon').length;
        sw.player.teleport({ x: 112, y: 0, z: -62 }, -Math.PI / 2, 0);
        sw.input.view.set(-Math.PI / 2, 0.25);
        b.start(1);
        const d = performance.now() + 8000;
        while (b.system.boss.state !== 'fight' && performance.now() < d) await wait(50);
        full.shield = b.system.boss.defense.shield; full.armor = b.system.boss.defense.armor; full.hull = b.system.boss.hull;
        b.killBoss();
        const d2 = performance.now() + 10000;
        while (b.system.state === 'active' && performance.now() < d2) await wait(100);
        await wait(1200);
        const after = sw.loot.spawner.items.filter((i) => i.kind === 'weapon');
        sw.save.save('test');
        const raw = JSON.parse(localStorage.getItem('shardwake:save:v1') ?? '{}');
        const rec = raw?.bosses?.gatekeeper ?? raw?.data?.bosses?.gatekeeper ?? null;
        return { full, state: b.system.state, weapons: after.length - before, rarities: after.slice(before).map((i) => i.rarity), record: b.records.peek('gatekeeper'), saved: rec, lastLoot: b.lastLoot };
      })()`);
      if (shotsDir) saveShot('M3-04-victory.png', await page.screenshot());
      const ev = await page.evaluate(`window.__bossEv`);
      const programs1 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.boss.system.config.passive = false; sw.boss.system.reset(); sw.enemies.clear(); })()`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      if (terminal.kind !== 'terminal' || !terminal.hold.includes('守門者')) problems.push(`終端提示 ${JSON.stringify(terminal)}`);
      if (!intro.ok || intro.state !== 'active' || intro.boss !== 'intro' || intro.colliders < 10) problems.push(`開始異常 ${JSON.stringify(intro)}`);
      if (p1.hud.hidden || !p1.hud.text.includes('守門者')) problems.push(`HUD 血條 ${JSON.stringify(p1.hud)}`);
      if (!p1.walls || p1.stage !== 'active') problems.push(`雷射牆 ${JSON.stringify(p1)}`);
      if (p2.phase !== 1 || !p2.immune.includes('0:transition')) problems.push(`第二階段 ${JSON.stringify(p2)}`);
      if (ev.missiles.launch < 6) problems.push(`飛彈發射 ${ev.missiles.launch}`);
      if (!['active', 'warn'].includes(p2b.arcs)) problems.push(`電弧 ${JSON.stringify(p2b)}`);
      if (p3.phase !== 2 || p3.core !== 'open' || !p3.exposed) problems.push(`第三階段晶核 ${JSON.stringify(p3)}`);
      if (!p3.tip) problems.push('第三階段沒有上高台的提示');
      if (!fail.alive || fail.dist > 3 || fail.state === 'active' || fail.barrier || fail.guards !== 0) problems.push(`失敗重生 ${JSON.stringify(fail)}`);
      if (!ev.ends.some((e) => e.result === 'failed')) problems.push(`沒有 boss:end failed（${JSON.stringify(ev.ends.map((e) => e.result))}、${JSON.stringify(fail)}）`);
      if (win.state !== 'victory' || !ev.ends.some((e) => e.result === 'victory')) problems.push(`沒有擊敗 ${JSON.stringify(win)}`);
      if (win.full.shield <= 0 || win.full.armor <= 0 || win.full.hull <= 0) problems.push(`再挑戰時血量沒有重置 ${JSON.stringify(win.full)}`);
      if (win.weapons < 3 || !win.rarities.some((r) => ['epic', 'legendary', 'prototype'].includes(r))) problems.push(`掉落 ${JSON.stringify(win.rarities)}`);
      if (!win.record || win.record.kills !== 1 || win.record.attempts < 2) problems.push(`戰鬥紀錄 ${JSON.stringify(win.record)}`);
      if (!win.saved || win.saved.kills !== 1) problems.push(`存檔沒有 bosses 紀錄 ${JSON.stringify(win.saved)}`);
      if (programs1 > programs0) problems.push(`著色器程式數 ${programs0} → ${programs1}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('；'));
      return `終端「${terminal.hold}」；開場碰撞體 ${intro.colliders}；雷射牆 draw call ${p1.calls}；階段 ${ev.phases.join('→')}；飛彈 ${ev.missiles.launch}／爆炸 ${ev.missiles.blast}；電弧「${p2b.pattern}」；晶核 ${ev.core.join('→')}；失敗後入口重生（${fail.dist.toFixed(1)} m）；擊敗掉落 ${win.weapons} 把（${win.rarities.join('、')}）、紀錄 ${JSON.stringify(win.record && { attempts: win.record.attempts, kills: win.record.kills, bestTime: +win.record.bestTime.toFixed(1) })}；著色器程式 ${programs0} → ${programs1}`;
    });

    await scenario('hub', async () => {
      // M4-02：不帶 #training 啟動 → 錨點站。
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      const boot = async () => {
        await page.waitFor(`!window.__swMark && ['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      };
      const reload = async () => {
        await page.evaluate(`window.__swMark = 1; location.reload()`);
        await sleep(300);
        await boot();
      };
      const shot = async (name) => {
        if (shotsDir) saveShot(name, quantizePng(await page.screenshot(), 256));
      };
      const view = (x, y, z, yawDeg, pitchDeg = 0) =>
        page.evaluate(`(() => { const sw = window.__shardwake; sw.player.teleport({ x: ${x}, y: ${y}, z: ${z} }, ${yawDeg} * Math.PI / 180, 0); sw.input.view.set(${yawDeg} * Math.PI / 180, ${pitchDeg} * Math.PI / 180); })()`);
      await boot();
      const start = await page.evaluate(`(() => { const sw = window.__shardwake; sw.panel.close(); sw.save.deleteSave(); sw.menuActions.start(); return { level: sw.levels.current.id, look: sw.look.profileId, nav: sw.nav.report?.ok ?? null }; })()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(1200);
      const programs0 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      const resetAtHub = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const first = localStorage.getItem('shardwake:hub-intro:v1');
        const slot = sw.weapons.slots.findIndex((w, i) => i > 0 && w);
        if (slot < 1 || !sw.weapons.selectSlot(slot)) throw new Error('測試需要第二把武器');
        const until = performance.now() + 4000;
        while (sw.weapons.activeSlot !== slot && performance.now() < until) await new Promise(r => setTimeout(r, 50));
        sw.ammoPools.amounts.special = 3;
        sw.menuActions.restartTraining();
        await new Promise(r => setTimeout(r, 900));
        return { first, slot, selected: sw.weapons.activeSlot, special: sw.ammoPools.amounts.special };
      })()`);
      if (resetAtHub.first !== '1' || resetAtHub.selected !== resetAtHub.slot || resetAtHub.special !== 3)
        throw new Error(`基地新手指引或重設異常 ${JSON.stringify(resetAtHub)}`);
      // 1. 觀景窗、中庭、全息桌：截圖。
      await view(0, 0.9, -22, 0, 9);
      await sleep(900);
      await shot('M4-02-deck.png');
      await view(0, 0, 27, 0, 5);
      await sleep(700);
      await shot('M4-02-atrium.png');
      await view(0, 5, -14, 180, -10);
      await sleep(700);
      await shot('M4-02-holo.png');
      // 1b. 進度與時段（M7-13）：沒有紀錄 = 壁龕空的；打贏一位 → 存檔 → 讀檔後出現紀念物；改選生態區 → 那一簇碎晶升起；三種時段不增加著色器程式。
      const station = await page.evaluate(`(async () => {
        const sw = window.__shardwake, d = sw.hub.decor;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const out = { empty: d.relicsShown.length, lamps0: d.lampsLit, look: sw.look.profileId };
        const save = JSON.parse(JSON.stringify(sw.boss.records.save()));
        const id = 'castColossus';
        const back = JSON.parse(JSON.stringify(save));
        save[id] = { ...sw.boss.records.get(id), kills: 1 };
        sw.boss.records.load(save);
        sw.save.flush('manual');
        await sw.hub.travel('training');
        out.away = d.visible;
        sw.ammoPools.amounts.special = 3;
        sw.menuActions.restartTraining();
        await wait(1200);
        if (sw.weapons.activeSlot !== 0 || sw.ammoPools.amounts.special <= 3)
          throw new Error('訓練室重新開始應補給並切回首欄');
        await sw.hub.travel('hub');
        out.relics = d.relicsShown;
        const sel = sw.missionFlow.progress.selection;
        const keep = sel.biome;
        sel.biome = 'domeGarden';
        await wait(1900);
        out.map = [d.map.selection, d.map.rise('domeGarden'), d.map.rise(keep)];
        sel.biome = keep;
        const n = sw.renderer.info.programs.length;
        for (const look of ['station:dawn', 'station:dusk', 'station']) { sw.look.setProfile(look, sw.vista?.heading); await wait(120); }
        out.programs = sw.renderer.info.programs.length - n;
        sw.boss.records.load(back);
        sw.save.flush('manual');
        return out;
      })()`);
      if (station.empty !== 0 || station.lamps0 !== 0 || station.look !== 'station' || station.away !== false || station.relics.join() !== 'forgeWorks' || station.map.join() !== 'domeGarden,1,0' || station.programs !== 0) throw new Error(`錨點站的進度或時段不對：${JSON.stringify(station)}`);
      // 2. 軍需官終端：準星對準時的提示 → 點按 E 開啟軍需官畫面。
      await view(-20.9, 0, -4, 90, -22);
      await sleep(700);
      const term = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const st = sw.loot.interaction.state;
        const p = st.focused ? st.focused.prompt() : null;
        const out = { kind: st.focused?.kind ?? null, inRange: st.inRange, press: p?.press ?? '' };
        const bit = sw.actionBit.interact;
        let n = 0;
        sw.input.setFrameSource((f) => { n++; if (n <= 2) f.held |= bit; if (n === 1) f.pressed |= bit; return n < 6; });
        await wait(350);
        sw.input.setFrameSource(null);
        out.mode = sw.game.mode;
        out.reason = sw.game.pauseReason;
        out.menu = document.documentElement.dataset.swMenu;
        return out;
      })()`);
      await shot('M4-02-vendor-terminal.png');
      // 3. 軍需官：滑鼠操作買入、賣出、買回、拖放賣出、一鍵賣垃圾。
      const vend = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const bp = sw.loot.backpack;
        const v = sw.hub.vendor;
        if (sw.game.mode !== 'paused') sw.hub.openScreen('vendor');
        await wait(120);
        bp.addCredits(20000);
        for (let i = 0; i < 4; i++) bp.add(sw.loot.generate({ level: 10, seed: 7700 + i, rarity: ['uncommon', 'rare', 'common', 'common'][i] }));
        bp.items[bp.items.length - 1].junk = true;
        bp.items[bp.items.length - 2].junk = true;
        bp.touch?.();
        await wait(120);
        const tile = (grid, uid) => document.querySelector('.sw-vendor [data-grid="' + grid + '"] .sw-inv-tile' + (uid ? '[data-uid="' + uid + '"]' : ''));
        const out = { stock: v.stock.length, tiles: document.querySelectorAll('.sw-vendor [data-grid="vendor"] .sw-inv-tile').length, openMs: Math.round(sw.hub.vendorScreen.lastOpenMs) };
        // 雙擊商品 → 買入。
        const buyUid = v.stock[0].uid;
        const price = v.priceOf(v.stock[0]);
        const c0 = bp.credits;
        tile('vendor', buyUid).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await wait(100);
        out.bought = bp.items.some((i) => i.uid === buyUid) && bp.credits === c0 - price && !v.stock.some((i) => i.uid === buyUid);
        // 點選背包裡的精良武器 → 按「賣出」。
        const sellItem = bp.items.find((i) => i.rarity === 'uncommon');
        const c1 = bp.credits;
        tile('backpack', sellItem.uid).dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await wait(80);
        document.querySelector('.sw-vendor .sw-hub-act-sell').click();
        await wait(80);
        const gain = bp.credits - c1;
        out.sold = !bp.items.includes(sellItem) && gain === v.sellValue(sellItem) && v.buyback[0]?.item.uid === sellItem.uid;
        // 剛買的高稀有度：第一次按賣出只進入確認。
        const hi = bp.items.find((i) => i.uid === buyUid);
        const lockedCredits = bp.credits;
        sw.inventory.toggleLock(hi.uid);
        await wait(100);
        tile('backpack', buyUid).dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await wait(100);
        const denied = sw.hub.vendorScreen.sellSelected();
        if (!hi.locked || denied?.ok !== false || !bp.items.includes(hi) || bp.credits !== lockedCredits ||
            document.querySelector('.sw-vendor .sw-hub-act-sell')?.classList.contains('is-armed')) throw new Error('鎖定商品不應進入賣出確認');
        sw.inventory.toggleLock(hi.uid);
        await wait(100);
        tile('backpack', buyUid).dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await wait(80);
        document.querySelector('.sw-vendor .sw-hub-act-sell').click();
        await wait(80);
        out.confirm = v.needsConfirm(hi) ? bp.items.includes(hi) && document.querySelector('.sw-vendor .sw-hub-act-sell').classList.contains('is-armed') : true;
        // 拖放：背包的稀有武器拖到商人那側 → 賣出（不確認）。
        const dragItem = bp.items.find((i) => i.rarity === 'rare' && i.uid !== buyUid);
        const dt = new DataTransfer();
        tile('backpack', dragItem.uid).dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const drop = document.querySelector('.sw-vendor [data-drop="vendor"]');
        drop.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
        drop.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
        tile('backpack', dragItem.uid)?.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
        await wait(80);
        out.dragSold = !bp.items.includes(dragItem) && v.buyback[0]?.item.uid === dragItem.uid;
        // 買回頁籤 → 雙擊 → 以賣出價買回。
        [...document.querySelectorAll('.sw-vendor .sw-tab, .sw-vendor [role="tab"]')].find((b) => b.textContent.includes('買回'))?.click();
        await wait(100);
        out.buybackTiles = document.querySelectorAll('.sw-vendor [data-grid="vendor"] .sw-inv-tile').length;
        const c2 = bp.credits;
        const back = v.buyback.find((e) => e.item.uid === sellItem.uid);
        tile('vendor', sellItem.uid).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await wait(100);
        out.boughtBack = bp.items.some((i) => i.uid === sellItem.uid) && c2 - bp.credits === back.price;
        // 一鍵賣垃圾。
        const junk = bp.items.filter((i) => i.junk && !i.locked).length;
        const c3 = bp.credits;
        document.querySelector('.sw-vendor .sw-inv-junk-all').click();
        await wait(100);
        out.junk = { before: junk, after: bp.items.filter((i) => i.junk).length, gained: bp.credits - c3 };
        out.buyback = v.buyback.length;
        out.credits = bp.credits;
        return out;
      })()`);
      await shot('M4-02-vendor.png');
      const closed = await page.evaluate(`(async () => { const sw = window.__shardwake; document.querySelector('.sw-vendor .sw-inv-close').click(); await new Promise((r) => setTimeout(r, 120)); return { mode: sw.game.mode, menu: document.documentElement.dataset.swMenu }; })()`);
      // 4. 倉庫：多選存入、拖放取回、全部存入／全部取出。
      await view(-20.4, 0, 22, 90, -22);
      await sleep(400);
      const stash = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const bp = sw.loot.backpack;
        const s = sw.hub.stash;
        for (let i = 0; i < 6; i++) bp.add(sw.loot.generate({ level: 12, seed: 8800 + i, rarity: ['rare', 'epic', 'legendary', 'uncommon', 'prototype', 'rare'][i] }));
        sw.hub.openScreen('stash');
        await wait(150);
        const tile = (grid, uid) => document.querySelector('.sw-stash [data-grid="' + grid + '"] .sw-inv-tile' + (uid ? '[data-uid="' + uid + '"]' : ''));
        const out = { open: sw.game.pauseReason, n0: { bp: bp.count, stash: s.count } };
        const [a, b] = bp.items.slice(-2);
        tile('backpack', a.uid).dispatchEvent(new MouseEvent('click', { bubbles: true }));
        tile('backpack', b.uid).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
        await wait(80);
        out.picked = sw.hub.stashScreen.selection.uids.length;
        document.querySelector('.sw-hub-act-deposit').click();
        await wait(100);
        out.deposited = s.items.some((i) => i.uid === a.uid) && s.items.some((i) => i.uid === b.uid) && !bp.items.includes(a);
        // 拖放：倉庫 → 背包。
        const dt = new DataTransfer();
        tile('stash', a.uid).dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const drop = document.querySelector('.sw-stash [data-drop="backpack"]');
        drop.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
        drop.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
        await wait(100);
        out.dragged = bp.items.some((i) => i.uid === a.uid) && !s.items.some((i) => i.uid === a.uid);
        // 雙擊：存入一件。
        const c = bp.items[0];
        tile('backpack', c.uid).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await wait(100);
        out.dbl = s.items.some((i) => i.uid === c.uid);
        // 篩選模組再按全部存入，未顯示的武器必須還在背包。
        const module = sw.gear.generateModule({ level: 12, seed: 7712, rarity: 'rare', slot: 'shield' });
        bp.add(module);
        const weapons = bp.items.filter(i => i.kind === 'weapon');
        const total = bp.count + s.count;
        const tab = label => [...document.querySelectorAll('.sw-stash .sw-hub-tools [role="tab"], .sw-stash .sw-hub-tools .sw-tab')].find(b => b.textContent === label).click();
        tab('模組');
        await wait(160);
        document.querySelector('.sw-hub-act-depositall').click();
        await wait(120);
        if (!s.items.includes(module) || !weapons.length || !weapons.every(it => bp.items.includes(it)) || bp.count + s.count !== total) throw new Error('倉庫分類全部存入錯誤');
        tab('全部');
        await wait(160);
        out.n0.bp++;
        document.querySelector('.sw-hub-act-depositall').click();
        await wait(100);
        out.afterAll = { bp: bp.count, stash: s.count };
        document.querySelector('.sw-hub-act-withdrawall').click();
        await wait(100);
        out.afterWithdraw = { bp: bp.count, stash: s.count };
        // 留 3 件在倉庫（給存檔檢查）。
        for (const it of bp.items.slice(0, 3)) tile('backpack', it.uid).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await wait(100);
        out.final = { bp: bp.count, stash: s.count };
        return out;
      })()`);
      await shot('M4-02-stash.png');
      await page.evaluate(`document.querySelector('.sw-stash .sw-inv-close').click()`);
      await sleep(150);
      // 5. 存檔 → 重新整理：倉庫、商人庫存與買回清單一致。
      const hubSnap = `(() => {
        const sw = window.__shardwake;
        const v = sw.hub.vendor;
        return JSON.stringify({
          stash: sw.hub.stash.items.map((i) => i.uid + ':' + i.rarity),
          refresh: v.refreshIndex,
          stock: v.stock.map((i) => i.uid),
          buyback: v.buyback.map((e) => e.item.uid + '@' + e.price),
          backpack: sw.loot.backpack.items.map((i) => i.uid),
          credits: sw.loot.backpack.credits,
        });
      })()`;
      await page.evaluate(`window.__shardwake.game.pause('user')`);
      await sleep(200);
      const before = await page.evaluate(hubSnap);
      await reload();
      const after = await page.evaluate(hubSnap);
      const level2 = await page.evaluate(`window.__shardwake.levels.current.id`);
      // 6. 錨點站 ↔ 訓練室 20 次：切換時間、碰撞體、貼圖、GPU 記憶體、JS 堆積回到基準；背包不變。
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.panel.close(); sw.menuActions.start(); })()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(500);
      const stats = async () => {
        await page.send('HeapProfiler.collectGarbage').catch(() => {});
        return page.evaluate(`(() => { const sw = window.__shardwake; const m = sw.renderer.info.memory; return { level: sw.levels.current.id, colliders: sw.physics.world.colliders.len(), bodies: sw.physics.world.bodies.len(), tex: sw.library.textures.size, mats: sw.library.all().length, geoms: m.geometries, gpuTex: m.textures - (sw.library.stats().keptTextures ?? 0), heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : 0, scene: sw.scene.children.length, bp: sw.loot.backpack.items.map((i) => i.uid).join(), credits: sw.loot.backpack.credits }; })()`);
      };
      const base = await stats();
      const trips = [];
      let hubFirst = null;
      let trainFirst = null;
      let hubLast = null;
      let trainLast = null;
      for (let i = 0; i < 20; i++) {
        const p1 = page.evaluate(`window.__shardwake.hub.travel('training').then((r) => r && { ok: r.ok, ms: r.ms, error: r.error ?? null })`);
        if (i === 0) {
          await sleep(220);
          await shot('M4-02-loading.png');
        }
        const r1 = await p1;
        if (i === 0) {
          await view(-4.2, 0.3, 61, 15, -12);
          await sleep(500);
          await shot('M4-02-training-return.png');
        }
        const s1 = await stats();
        const r2 = await page.evaluate(`window.__shardwake.hub.travel('hub', 'from-training').then((r) => r && { ok: r.ok, ms: r.ms, error: r.error ?? null })`);
        const s2 = await stats();
        trips.push(r1, r2);
        if (i === 0) [trainFirst, hubFirst] = [s1, s2];
        [trainLast, hubLast] = [s1, s2];
      }
      const programs1 = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      if (start.level !== 'anchor-station' || start.look !== 'station') problems.push(`啟動關卡 ${JSON.stringify(start)}`);
      if (term.kind !== 'terminal' || !term.inRange || term.reason !== 'vendor' || term.menu !== 'vendor') problems.push(`軍需官終端 ${JSON.stringify(term)}`);
      if (vend.stock < 8 || vend.tiles !== vend.stock || !vend.bought || !vend.sold || !vend.confirm || !vend.dragSold || !vend.boughtBack || vend.buybackTiles < 2 || vend.junk.before !== 2 || vend.junk.after !== 0 || vend.junk.gained <= 0)
        problems.push(`軍需官 ${JSON.stringify(vend)}`);
      if (closed.mode !== 'playing' || closed.menu !== 'none') problems.push(`關閉軍需官 ${JSON.stringify(closed)}`);
      if (stash.open !== 'stash' || stash.picked !== 2 || !stash.deposited || !stash.dragged || !stash.dbl || stash.afterAll.bp !== 0 || stash.afterWithdraw.stash !== 0 || stash.final.stash !== 3)
        problems.push(`倉庫 ${JSON.stringify(stash)}`);
      if (before !== after) problems.push(`重新整理後不一致：${before} ≠ ${after}`);
      if (level2 !== 'anchor-station') problems.push(`重新整理後的關卡 ${level2}`);
      if (trips.some((r) => !r?.ok)) problems.push(`切換失敗 ${JSON.stringify(trips.filter((r) => !r?.ok))}`);
      const same = (a, b, keys) => keys.every((k) => a[k] === b[k]);
      // 幾何數（renderer.info.memory.geometries）含特效的暫用幾何，第一次載入時偏多：只要求不成長。
      const K = ['level', 'colliders', 'bodies', 'tex', 'mats', 'gpuTex', 'scene'];
      if (!same(base, hubLast, K) || !same(hubFirst, hubLast, K) || hubLast.geoms > Math.max(base.geoms, hubFirst.geoms)) problems.push(`錨點站資源沒有回到基準 ${JSON.stringify({ base, hubFirst, hubLast })}`);
      if (!same(trainFirst, trainLast, K) || trainLast.geoms > trainFirst.geoms) problems.push(`訓練室資源沒有回到基準 ${JSON.stringify({ trainFirst, trainLast })}`);
      if (hubLast.bp !== base.bp || hubLast.credits !== base.credits) problems.push('切換後背包或晶幣改變');
      if (base.heap && hubLast.heap > base.heap + 40) problems.push(`JS 堆積成長 ${base.heap} → ${hubLast.heap} MiB`);
      if (programs1 > programs0 + 6) problems.push(`著色器程式數 ${programs0} → ${programs1}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('、'));
      const ms = (list) => {
        const v = list.map((r) => r.ms).sort((a, b) => a - b);
        return `平均 ${Math.round(v.reduce((s, x) => s + x, 0) / v.length)}／最長 ${Math.round(v[v.length - 1])} ms`;
      };
      const toTrain = trips.filter((_, i) => i % 2 === 0);
      const toHub = trips.filter((_, i) => i % 2 === 1);
      return (
        `啟動到錨點站；軍需官（庫存 ${vend.stock}、開啟 ${vend.openMs} ms）雙擊買入、按鈕賣出、高稀有度二次確認、拖放賣出、買回、一鍵賣垃圾 ${vend.junk.before} 件；` +
        `倉庫多選存入、拖放取回、雙擊、全部存入／取出；重新整理後倉庫 ${JSON.parse(after).stash.length} 件、商人庫存與買回 ${JSON.parse(after).buyback.length} 件一致；` +
        `往返 20 次：→訓練室 ${ms(toTrain)}、→錨點站 ${ms(toHub)}；碰撞體 ${base.colliders}／${trainFirst.colliders}、貼圖 ${base.tex}／${trainFirst.tex}、GPU 貼圖 ${base.gpuTex}／${trainFirst.gpuTex}、幾何 ${base.geoms}／${trainFirst.geoms} 回到基準；` +
        `JS 堆積 ${base.heap} → ${hubLast.heap} MiB；著色器程式 ${programs0} → ${programs1}`
      );
    });

    await scenario('rooms', async () => {
      // M4-03：#room=<id> 直接進入模組預覽。
      const page = await browser.newPage(`${server.url}#debug&nolock&room=city-entry`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      const shot = async (name) => {
        if (shotsDir) saveShot(name, quantizePng(await page.screenshot(), 256));
      };
      const view = (x, y, z, yawDeg, pitchDeg = 0) =>
        page.evaluate(`(() => { const sw = window.__shardwake; sw.player.teleport({ x: ${x}, y: ${y}, z: ${z} }, ${yawDeg} * Math.PI / 180, 0); sw.input.view.set(${yawDeg} * Math.PI / 180, ${pitchDeg} * Math.PI / 180); })()`);
      const start = await page.evaluate(`(() => { const sw = window.__shardwake; sw.panel.close(); sw.menuActions.start(); sw.health.config.invulnerable = true; return { level: sw.levels.current.id, look: sw.look.profileId, biome: sw.rooms.biome.active?.id ?? null, trains: sw.rooms.biome.stats.cars, nav: sw.nav.report?.ok ?? null }; })()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(1200);
      const valid = await page.evaluate(`(() => { const r = window.__shardwake.rooms.panel.validateAll(); return Object.entries(r).filter(([, e]) => e.length > 0).map(([id, e]) => id + ':' + e[0]); })()`);
      const stats = async () => {
        await page.send('HeapProfiler.collectGarbage').catch(() => {});
        return page.evaluate(`(() => { const sw = window.__shardwake; const m = sw.renderer.info.memory; const ls = sw.library.stats(); return { level: sw.levels.current.id, colliders: sw.physics.world.colliders.len(), tex: sw.library.textures.size, mats: sw.library.all().length, geoms: m.geometries, gpuTex: m.textures - (ls.keptTextures ?? 0), scene: sw.scene.children.length, texMiB: +(ls.bytes / 1048576).toFixed(1), budgetMiB: ls.budgetMiB, within: ls.withinBudget, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : 0 }; })()`);
      };
      const ids = await page.evaluate(`[...window.__shardwake.rooms.ids]`);
      const rows = [];
      const first = {};
      for (const pass of [0, 1]) {
        for (const id of ids) {
          const r = await page.evaluate(`window.__shardwake.rooms.travel(${JSON.stringify(id)}).then((r) => r && { ok: r.ok, ms: r.ms, error: r.error ?? null })`);
          await sleep(350);
          const info = await page.evaluate(`(async () => {
            const sw = window.__shardwake;
            const t0 = sw.rooms.biome.stats.visibleCars;
            let calls = 0;
            for (let i = 0; i < 8; i++) { await new Promise((r) => requestAnimationFrame(() => r())); calls = Math.max(calls, sw.renderer.info.render.calls); }
            const n = sw.nav.report;
            return { level: sw.levels.current.id, look: sw.look.profileId, nav: n ? { ok: n.ok, ms: Math.round(n.ms), tris: n.navTriangles } : null, calls, cars: sw.rooms.biome.stats.cars, visibleCars: sw.rooms.biome.stats.visibleCars, t0 };
          })()`);
          const st = await stats();
          const row = { id, pass, travel: r, ...info, ...st };
          rows.push(row);
          if (pass === 0) first[id] = row;
        }
      }
      // 截圖：各模組的代表視角（模組預覽、晴空市區色調檔）。
      const shots = [
        ['city-entry', [0, 1.5, 15, 0, 6], 'M4-03-entry.png'],
        ['city-street', [-3, 0, 19, 0, 12], 'M4-03-street.png'],
        ['city-fountain', [-3, 0, 13, 0, 4], 'M4-03-fountain.png'],
        ['city-canyon', [-6, 0, 29, 0, 7], 'M4-03-canyon.png'],
        ['city-station', [20, 3, 10, 90, 3], 'M4-03-station.png'],
        ['city-atrium', [-5, 0, 6, 30, 38], 'M4-03-atrium.png'],
        ['city-vault', [0, 0, 10, 0, 6], 'M4-03-vault.png'],
        ['city-antechamber', [0, 0, 16, 0, 5], 'M4-03-antechamber.png'],
        ['city-plaza', [4, 0, 24, 0, 8], 'M4-03-plaza.png'],
      ];
      for (const [id, v, name] of shots) {
        await page.evaluate(`window.__shardwake.rooms.travel(${JSON.stringify(id)})`);
        await view(...v);
        await sleep(900);
        await shot(name);
      }
      // 天際線（從廣場上空俯瞰；模擬凍結）。
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.game.loop.timeScale = 0; })()`);
      await view(10, 30, 30, 20, -6);
      await sleep(400);
      await shot('M4-03-skyline.png');
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.game.loop.timeScale = 1; })()`);
      // 可讀性：天穹廣場的白色帷幕牆與天空前，敵人（AI 暫停、面向玩家）、掉落光柱、攻擊預警。
      const read = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.ai.AI_CONFIG.lootDrops = false;
        sw.player.teleport({ x: 0, y: 0, z: 20 }, 0, 0);
        sw.input.view.set(0, 0.06);
        await wait(300);
        sw.ai.AI_CONFIG.enabled = false;
        const R = sw.ai.ENEMY_ROSTER;
        const made = [];
        const list = [['sentinel', -9, 0, 8], ['hound', -5, 0, 9], ['longsight', 5, 0, 9], ['bulwark', 10, 0, 7], ['stinger', -3, 7, 6], ['mite', 3, 0, 10], ['weaver', 8, 0, 5]];
        for (const [id, x, y, z] of list) {
          const d = R.find((e) => e.id === id) ?? R[made.length % R.length];
          const e = sw.enemies.spawn(d, { x, y, z }, id === 'longsight' ? { elite: ['armored'] } : undefined);
          if (e) { e.yaw = 0; made.push(e); }
        }
        const rar = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'prototype'];
        rar.forEach((r, i) => {
          const item = sw.loot.generate({ level: 20, seed: 900 + i, rarity: r, ...(r === 'prototype' ? {} : { archetype: 'assaultRifle' }) });
          sw.loot.spawner.spawnWeapon(item, { x: (i - 2.5) * 1.8, y: 0.8, z: 14 }, { eject: false, yaw: 0 });
        });
        await wait(2200);
        return { enemies: made.length, drops: sw.loot.spawner.weaponCount };
      })()`);
      await shot('M4-03-readability-wall.png');
      await view(0, 0, 20, 0, 24);
      await sleep(300);
      await shot('M4-03-readability-sky.png');
      // 攻擊預警與生成預警：AI 開啟、交戰 + 遭遇戰（天穹廣場的生成點）。
      const fight = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.ai.AI_CONFIG.enabled = true;
        sw.player.teleport({ x: 0, y: 0, z: 22 }, 0, 0);
        sw.input.view.set(0, 0.08);
        const enc = sw.encounters;
        const plan = enc.start(enc.ENCOUNTERS.find((e) => e.id === 'assault'), 2, 7);
        let telegraphs = 0, pending = 0;
        sw.bus.on('enemy:telegraph', () => telegraphs++);
        // 等生成預警，再等第一個攻擊預警（截圖時預警還在畫面上）。
        const deadline = performance.now() + 12000;
        while (performance.now() < deadline) {
          await wait(40);
          pending = Math.max(pending, enc.encounters.pending.length);
          if (telegraphs > 0) { await wait(120); break; }
        }
        return { started: !!plan, telegraphs, pending, alive: sw.enemies.aliveCount };
      })()`);
      await shot('M4-03-combat.png');
      // 定標：發光倍率 0、隱藏天空時，受光表面不超過 Bloom 閾值（停止戰鬥後，面向白牆與太陽方向）。
      const cal = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.encounters.encounters.stop();
        sw.enemies.clear();
        await wait(300);
        const out = [];
        for (const [x, y, z, yaw, pitch] of [[0, 0, 20, 0, 0.1], [-20, 6, 0, -1.2, -0.1], [0, 0, 0, 2.4, -0.35], [16, 4, -16, 0.8, 0.05]]) {
          sw.player.teleport({ x, y, z }, yaw, 0);
          sw.input.view.set(yaw, pitch);
          await wait(250);
          const lit = await sw.look.measure({ glow: 0, hideSky: true });
          const full = await sw.look.measure({});
          out.push({ over: lit.overRatio, max: +lit.max.toFixed(3), near: +lit.nearRatio.toFixed(4), fullMax: +full.max.toFixed(2) });
        }
        return out;
      })()`);
      // 編輯輔助：調參面板「房間模組」的疊加顯示。
      const overlay = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        await sw.panel.open();
        await wait(300);
        sw.player.teleport({ x: 0, y: 0, z: 26 }, 0, 0);
        sw.input.view.set(0, 0.25);
        await wait(400);
        const g = sw.scene.getObjectByName('debug:room');
        const lines = g ? g.children.filter((c) => c.isLineSegments).reduce((n, c) => n + c.geometry.getAttribute('position').count / 2, 0) : 0;
        const labels = g ? g.children.filter((c) => c.isSprite).length : 0;
        return { lines, labels, monitor: { ...sw.rooms.panel.monitor } };
      })()`);
      await shot('M4-03-preview-overlay.png');
      await page.evaluate(`window.__shardwake.panel.close()`);
      const programsEnd = await page.evaluate(`window.__shardwake.renderer.info.programs.length`);
      const errs = realErrors(page);
      await page.close();
      const problems = [];
      if (start.level !== 'city-entry' || start.look !== 'skyCity' || start.biome !== 'skyCity' || !(start.trains > 0) || start.nav !== true) problems.push(`啟動 ${JSON.stringify(start)}`);
      if (valid.length) problems.push(`驗證失敗 ${valid.join('；')}`);
      for (const r of rows) {
        // 已經在該模組時 travel 回傳 null（不切換）。
        if (!(r.travel?.ok || r.travel === null) || r.level !== r.id || r.look !== 'skyCity' || !r.nav?.ok || !r.within) problems.push(`${r.id}（第 ${r.pass + 1} 輪）${JSON.stringify(r)}`);
      }
      const K = ['colliders', 'tex', 'mats', 'gpuTex', 'scene'];
      for (const r of rows.filter((x) => x.pass === 1)) {
        const f = first[r.id];
        if (!K.every((k) => f[k] === r[k]) || r.geoms > f.geoms + 2) problems.push(`${r.id} 資源沒有回到基準 ${JSON.stringify({ first: f, second: r })}`);
      }
      const pass2 = rows.filter((x) => x.pass === 1);
      if (read.enemies < 6 || read.drops < 6) problems.push(`可讀性場景 ${JSON.stringify(read)}`);
      if (!fight.started || fight.pending + fight.alive === 0) problems.push(`戰鬥 ${JSON.stringify(fight)}`);
      if (cal.some((c) => c.over > 0)) problems.push(`發光 0 時受光表面超過閾值 ${JSON.stringify(cal)}`);
      if (overlay.lines < 50 || overlay.labels < 3) problems.push(`疊加顯示 ${JSON.stringify(overlay)}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('、'));
      const largest = [...pass2].sort((a, b) => b.calls - a.calls)[0];
      const travel = rows.filter((r) => r.travel).map((r) => r.travel.ms).sort((a, b) => a - b);
      const navs = pass2.map((r) => `${r.id.replace('city-', '')} ${r.nav.ms}`).join('、');
      const texMax = Math.max(...rows.map((r) => r.texMiB));
      if (process.env.SHARDWAKE_ROOMS_JSON) writeFileSync(process.env.SHARDWAKE_ROOMS_JSON, JSON.stringify({ start, rows, read, fight, cal, overlay, programsEnd }, null, 2));
      return (
        `14 個模組載入 2 輪：切換平均 ${Math.round(travel.reduce((s, x) => s + x, 0) / travel.length)}／最長 ${Math.round(travel[travel.length - 1])} ms；` +
        `導航網格（ms）${navs}；draw call 最多 ${largest.calls}（${largest.id}）；程序貼圖最多 ${texMax} MiB／預算 ${largest.budgetMiB}；` +
        `資源第二輪回到基準；可讀性 ${read.enemies} 敵人 + ${read.drops} 光柱；遭遇戰預警 ${fight.pending}、攻擊預警 ${fight.telegraphs}；` +
        `發光 0 受光最亮 ${Math.max(...cal.map((c) => c.max))}（> 閾值 0%）；疊加 ${overlay.lines} 線段、${overlay.labels} 標籤；著色器程式 ${programsEnd}`
      );
    });

    await scenario('mission', async () => {
      // M4-04：#mission=<種子> 直接進入生成的任務地圖。
      const SEED = '1A2B-3C4D';
      const page = await browser.newPage(`${server.url}#debug&nolock&mission=${SEED}`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      const shot = async (name) => {
        if (shotsDir) saveShot(name, quantizePng(await page.screenshot(), 256));
      };
      const start = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        sw.panel.close();
        sw.menuActions.start();
        sw.health.config.invulnerable = true;
        // M4-05：這個情境檢查生成的地圖本身——關掉任務流程的自動遭遇戰（傳送進房間時不生成敵人，資源基準才一致）。
        sw.missionFlow.config.autoEncounters = false;
        const m = sw.missions.current();
        return { level: sw.levels.current.id, look: sw.look.profileId, biome: sw.rooms.biome.active?.id ?? null, nav: sw.nav.report ? { ok: sw.nav.report.ok, ms: Math.round(sw.nav.report.ms), tris: sw.nav.report.navTriangles } : null,
          seed: m?.seedText ?? null, rooms: m?.layout.rooms.length ?? 0, combat: m?.layout.combatZones ?? 0, branches: m?.layout.branches.length ?? 0, minutes: m?.layout.minutes ?? 0, genMs: m ? +m.ms.total.toFixed(1) : null,
          prims: m?.data.primitives.length ?? 0, chests: m?.content.chests.length ?? 0, placedChests: sw.loot.chests.chests.length, hidden: m?.content.hidden.length ?? 0, encounters: m?.content.encounters.length ?? 0 };
      })()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      await sleep(800);
      const hudSeed = await page.evaluate(`(() => { const el = document.querySelector('.sw-mission-seed'); return el && !el.hidden && el.offsetParent !== null ? el.textContent : null; })()`);
      // 相同種子在頁面內重新生成：版面、內容、LevelData 都相同。
      const same = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        const m = sw.missions.current();
        const t0 = performance.now();
        const a = sw.missions.generate(m.seed);
        const ms = performance.now() - t0;
        const b = sw.missions.generate(m.seed);
        const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y);
        const diff = eq(a.content, m.content) ? null : ['encounters', 'chests', 'hidden', 'totalBudget'].filter((k) => !eq(a.content[k], m.content[k])).map((k) => k === 'encounters' ? JSON.stringify(a.content.encounters.find((e, i) => !eq(e, m.content.encounters[i]))).slice(0, 600) + ' VS ' + JSON.stringify(m.content.encounters.find((e, i) => !eq(e, a.content.encounters[i]))).slice(0, 600) : k);
        return { layout: eq(a.layout, m.layout) && eq(b.layout, m.layout), content: eq(a.content, m.content) && eq(b.content, a.content), data: eq(a.data, m.data), ms: +ms.toFixed(1), diff };
      })()`);
      // 導航網格：沿主線（入口 → 每個連接的門內兩側 → Boss 大門）每一段都走得到；每個連接（含支線）都跨得過門洞。
      const navCheck = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        const m = sw.missions.current();
        const L = m.layout;
        const V = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
        const inside = (pos, dir, k) => ({ x: pos[0] + V[dir][0] * k, y: pos[1], z: pos[2] + V[dir][1] * k });
        const path = [];
        const ok = (a, b) => { const n = sw.nav.findPath(a, b, path); if (n === 0) return false; const l = path[n - 1]; return Math.hypot(l.x - b.x, l.z - b.z) < 1.5 && Math.abs(l.y - b.y) < 0.8; };
        const sp = m.data.spawnPoints[0].pos;
        const pts = [{ x: sp[0], y: sp[1], z: sp[2] }];
        for (let i = 1; i < m.route.length; i++) {
          const a = m.route[i - 1], b = m.route[i];
          const c = L.connections.find((x) => x.a === a && x.b === b);
          if (!c) return { error: 'route 沒有對應的連接' };
          pts.push(inside(c.pos, c.dir, -2.5), inside(c.pos, c.dir, 2.5));
        }
        const bd = L.bossDoor.world;
        pts.push(inside(bd.pos, bd.dir, -2.5));
        const bad = [];
        for (let i = 1; i < pts.length; i++) if (!ok(pts[i - 1], pts[i])) bad.push('route#' + i);
        for (const c of L.connections) if (!ok(inside(c.pos, c.dir, -2.5), inside(c.pos, c.dir, 2.5))) bad.push('conn ' + c.a + '→' + c.b);
        return { segments: pts.length - 1, connections: L.connections.length, bad };
      })()`);
      // 截圖：入口（面向主線出口）。
      await page.evaluate(`(() => { const sw = window.__shardwake; const s = sw.missions.current().data.spawnPoints[0]; sw.player.teleport({ x: s.pos[0], y: s.pos[1], z: s.pos[2] }, s.yaw * Math.PI / 180, 0); sw.input.view.set(s.yaw * Math.PI / 180, 0.08); })()`);
      await sleep(900);
      await shot('M4-04-entry.png');
      // 戰鬥區：最大的戰鬥房間中央，開始房間的遭遇戰（生成預警）。
      const fight = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        sw.ai.AI_CONFIG.lootDrops = false;
        const m = sw.missions.current();
        const encs = m.content.encounters.filter((e) => m.layout.rooms[e.room].role === 'combat');
        const e = encs.find((x) => m.layout.rooms[x.room].kind === 'largeCombat') ?? encs[0];
        const r = m.layout.rooms[e.room];
        // 從房間入口內側的檢查點進去（房間中央可能是水池或雕塑），面向房間中央。
        const cp = m.data.checkpoints.find((c) => c.id === 'r' + e.room + '-cp-' + r.entryConnector);
        const yaw = Math.atan2(-(e.area.center[0] - cp.pos[0]), -(e.area.center[1] - cp.pos[2]));
        sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, yaw, 0);
        sw.input.view.set(yaw, 0.1);
        await wait(300);
        const inRoom = sw.missions.level().roomAt(sw.player.position)?.index ?? null;
        const started = sw.missions.startEncounter(e.room);
        let pending = 0, alive = 0;
        const deadline = performance.now() + 8000;
        while (performance.now() < deadline) {
          await wait(50);
          pending = Math.max(pending, sw.encounters.encounters.pending.length);
          alive = Math.max(alive, sw.enemies.aliveCount);
          if (alive >= 3) break;
        }
        return { room: e.room, module: r.moduleId, inRoom, started, pending, alive, budget: e.def.budget, template: e.template };
      })()`);
      await sleep(400);
      await shot('M4-04-combat.png');
      await page.evaluate(`(() => { const sw = window.__shardwake; sw.encounters.encounters.stop(); sw.enemies.clear(); })()`);
      // 隱藏區：從平台下方的地面仰望（有生成的隱藏平台時）。
      const hidden = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        const m = sw.missions.current();
        const h = m.content.hidden[0];
        if (!h) return null;
        const r = m.layout.rooms[h.room];
        const cx = (r.bounds.min[0] + r.bounds.max[0]) / 2, cz = (r.bounds.min[2] + r.bounds.max[2]) / 2;
        const dx = h.pos[0] - cx, dz = h.pos[2] - cz, d = Math.hypot(dx, dz) || 1;
        const px = h.pos[0] - dx / d * 9, pz = h.pos[2] - dz / d * 9;
        const yaw = Math.atan2(-(h.pos[0] - px), -(h.pos[2] - pz));
        const pitch = Math.atan2(h.pos[1] - r.transform.pos[1] - 1.6, 9);
        sw.player.teleport({ x: px, y: r.transform.pos[1] + 0.5, z: pz }, yaw, 0);
        sw.input.view.set(yaw, Math.min(1.2, pitch));
        return { room: h.room, module: r.moduleId, pos: h.pos, rise: h.rise };
      })()`);
      if (hidden) {
        await sleep(900);
        await shot('M4-04-hidden.png');
      }
      // 俯瞰圖（調參面板開著時顯示）。
      const map = await page.evaluate(`(async () => {
        const sw = window.__shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const s = sw.missions.current().data.spawnPoints[0];
        sw.player.teleport({ x: s.pos[0], y: s.pos[1], z: s.pos[2] }, s.yaw * Math.PI / 180, 0);
        sw.input.view.set(s.yaw * Math.PI / 180, 0.05);
        sw.missions.debug.map = true;
        await sw.panel.open();
        await wait(500);
        const c = document.querySelector('.sw-mission-map');
        const visible = !!c && !c.hidden && getComputedStyle(c).display !== 'none';
        const monitor = { ...sw.missions.panel.monitor };
        return { visible, monitor };
      })()`);
      await shot('M4-04-map.png');
      const batch = await page.evaluate(`window.__shardwake.missions.panel.batch(200)`);
      await page.evaluate(`window.__shardwake.panel.close()`);
      await sleep(200);
      const mapHidden = await page.evaluate(`(() => { const c = document.querySelector('.sw-mission-map'); return !c || (c.hidden && getComputedStyle(c).display === 'none'); })()`);
      // 場景切換：另一個種子 → 回到原本的種子（資源回到基準）。
      const stats = async () => {
        await page.send('HeapProfiler.collectGarbage').catch(() => {});
        return page.evaluate(`(() => { const sw = window.__shardwake; const m = sw.renderer.info.memory; const ls = sw.library.stats(); return { level: sw.levels.current.id, colliders: sw.physics.world.colliders.len(), tex: sw.library.textures.size, mats: sw.library.all().length, gpuTex: m.textures - (ls.keptTextures ?? 0), geoms: m.geometries, scene: sw.scene.children.length, texMiB: +(ls.bytes / 1048576).toFixed(1), budgetMiB: ls.budgetMiB, within: ls.withinBudget, programs: sw.renderer.info.programs.length, calls: sw.renderer.info.render.calls }; })()`);
      };
      const base = await stats();
      const trips = [];
      for (const seed of [0xbeef, 0x1a2b3c4d, 0xbeef, 0x1a2b3c4d]) {
        const r = await page.evaluate(`window.__shardwake.missions.travel(${seed}).then((r) => r && { ok: r.ok, ms: Math.round(r.ms), error: r.error ?? null, to: r.to })`);
        const title = await page.evaluate(`document.querySelector('.sw-load-title')?.textContent ?? ''`);
        await sleep(400);
        const st = await stats();
        const nav = await page.evaluate(`(() => { const n = window.__shardwake.nav.report; return n ? { ok: n.ok, ms: Math.round(n.ms) } : null; })()`);
        trips.push({ seed, travel: r, title, nav, ...st });
      }
      // 格式錯誤的 #mission= → 錨點站，沒有錯誤。
      const errs = realErrors(page);
      await page.close();
      const page2 = await browser.newPage(`${server.url}#debug&nolock&mission=%ZZ`);
      await page2.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      const bad = { boot: await page2.evaluate(bootState), level: await page2.evaluate(`window.__shardwake?.levels.current?.id ?? null`), warned: page2.console.some((c) => c.text.includes('任務種子格式錯誤')) };
      const errs2 = realErrors(page2);
      await page2.close();
      const problems = [];
      if (start.level !== 'mission-1a2b3c4d' || !start.look.startsWith('skyCity') || start.biome !== 'skyCity' || !start.nav?.ok || start.seed !== SEED) problems.push(`啟動 ${JSON.stringify(start)}`);
      if (start.placedChests !== start.chests || start.chests === 0) problems.push(`寶箱 ${start.placedChests}／${start.chests}`);
      if (!hudSeed || !hudSeed.includes(SEED)) problems.push(`HUD 種子 ${hudSeed}`);
      if (!same.layout || !same.content || !same.data) problems.push(`重新生成不一致 ${JSON.stringify(same)}`);
      if (navCheck.error || navCheck.bad.length) problems.push(`導航 ${JSON.stringify(navCheck)}`);
      if (!fight.started || fight.inRoom !== fight.room || fight.pending + fight.alive === 0) problems.push(`遭遇戰 ${JSON.stringify(fight)}`);
      if (!map.visible || !mapHidden) problems.push(`俯瞰圖 ${JSON.stringify({ map, mapHidden })}`);
      if (batch.failed.length) problems.push(`批次驗證 ${batch.failed.slice(0, 3).join('；')}`);
      for (const t of trips) {
        if (!t.travel?.ok || !t.nav?.ok || !t.within) problems.push(`切換 ${JSON.stringify(t)}`);
        if (!t.title.includes(t.seed === 0xbeef ? '0000-BEEF' : SEED)) problems.push(`載入畫面標題 ${t.title}`);
      }
      const back = trips[3];
      const K = ['colliders', 'tex', 'mats', 'gpuTex', 'scene'];
      if (!K.every((k) => back[k] === base[k]) || back.geoms > base.geoms + 2) problems.push(`資源沒有回到基準 ${JSON.stringify({ base, back })}`);
      if (trips[2].programs > trips[0].programs) problems.push(`著色器程式增加 ${trips[0].programs} → ${trips[2].programs}`);
      if (bad.boot !== 'ready' || bad.level !== 'anchor-station' || !bad.warned) problems.push(`格式錯誤的種子 ${JSON.stringify(bad)}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (errs2.length) problems.push(`主控台錯誤（格式錯誤的種子）：${errs2.join('；')}`);
      if (process.env.SHARDWAKE_MISSION_JSON) writeFileSync(process.env.SHARDWAKE_MISSION_JSON, JSON.stringify({ start, hudSeed, same, navCheck, fight, hidden, map, batch: { failed: batch.failed.length, ms: Math.round(batch.ms) }, base, trips, bad }, null, 2));
      if (problems.length) throw new Error(problems.join('、'));
      const travelMs = trips.map((t) => t.travel.ms);
      return (
        `種子 ${start.seed}：${start.rooms} 間（戰鬥區 ${start.combat}、支線 ${start.branches}）、約 ${start.minutes} 分、生成 ${start.genMs} ms（頁面內重新生成 ${same.ms} ms，完全相同）；` +
        `導航網格 ${start.nav.ms} ms／${start.nav.tris} 三角形，主線 ${navCheck.segments} 段與 ${navCheck.connections} 個連接都走得到；寶箱 ${start.chests}、隱藏平台 ${start.hidden}、遭遇戰 ${start.encounters}；` +
        `${fight.module} 遭遇戰（${fight.template}、預算 ${fight.budget}）預警 ${fight.pending}、敵人 ${fight.alive}；批次 200 種子 ${Math.round(batch.ms)} ms 全部通過；` +
        `切換 ${travelMs.join('／')} ms，資源回到基準，程序貼圖 ${Math.max(...trips.map((t) => t.texMiB))} MiB／預算 ${base.budgetMiB}；格式錯誤的種子改用錨點站`
      );
    });

    await scenario('coolant', async () => {
      // M5-04a：任務終端選冷卻核心 → 重新整理後選擇仍在 → 出發 → 色調檔、機關、變體、冰面滑鏟、噴口傷害 → Boss「霜脈」各攻擊 →
      // 擊毀 → 撤離 → 結算 → 錨點站（資源回到基準）→ 晴空市區的地圖不受影響。
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      const boot = async () => {
        await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      };
      const shot = async (name) => {
        if (shotsDir) saveShot(name, quantizePng(await page.screenshot(), 256));
      };
      const stats = async () => {
        await page.send('HeapProfiler.collectGarbage').catch(() => {});
        return page.evaluate(`(() => { const sw = window.__shardwake; const ls = sw.library.stats(); return { level: sw.levels.current.id, colliders: sw.physics.world.colliders.len(), tex: sw.library.textures.size, mats: sw.library.all().length, scene: sw.scene.children.length, texMiB: +(ls.bytes / 1048576).toFixed(1), within: ls.withinBudget, programs: sw.renderer.info.programs.length }; })()`);
      };
      await boot();
      await page.evaluate(`window.__shardwake.save.deleteSave()`);
      const pick = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.hub.openScreen('terminal');
        await until(() => document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
        const biomes = [...document.querySelectorAll('.sw-term-chip[data-biome]')].map((b) => b.dataset.biome);
        document.querySelector('.sw-term-chip[data-biome="coolantCore"]').click();
        document.querySelector('.sw-term-chip[data-kind="boss"]').click();
        await wait(300);
        sw.save.flush('test');
        return { biomes, pressed: document.querySelector('.sw-term-chip[data-biome="coolantCore"]').getAttribute('aria-pressed'), sel: sw.missionFlow.progress.selection };
      })()`);
      await shot('M5-04a-terminal.png');
      await page.evaluate(`location.reload()`).catch(() => {});
      await sleep(500);
      await boot();
      const kept = await page.evaluate(`window.__shardwake.missionFlow.progress.selection`);
      const base = await stats();
      const start = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.health.config.invulnerable = true;
        sw.ai.AI_CONFIG.lootDrops = false;
        sw.missionFlow.config.autoEncounters = false;
        sw.hub.openScreen('terminal');
        await until(() => document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
        document.querySelector('[data-action="depart"]').click();
        await until(() => !sw.hub.flow.busy && sw.missions.current() && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing', 60000, '抵達任務地圖');
        await wait(800);
        const m = sw.missions.current();
        return { biome: m.biome, look: sw.look.profileId, active: sw.rooms.biome.active?.id ?? null, nav: sw.nav.report?.ok ?? false, ice: m.data.iceZones?.length ?? 0, vents: sw.hazards.vents.count,
          frost: JSON.stringify(m.content.encounters).includes('frost'), modules: m.layout.rooms.every((x) => x.moduleId.startsWith('cool-')), obj: document.querySelector('.sw-mobj')?.textContent ?? '' };
      })()`);
      await shot('M5-04a-entry.png');
      const inMission = await stats();
      // 冰面：站上去時 player.ice 有值；噴口：噴發時站在中心會受傷。
      const hazard = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const m = sw.missions.current();
        const z = m.data.iceZones[0];
        sw.player.teleport({ x: z.pos[0], y: z.pos[1] + 0.05, z: z.pos[2] }, 0, 0);
        await wait(400);
        const onIce = sw.player.ice !== null;
        const v = sw.hazards.vents.states().find((s) => s.marker.dir[1] > 0.5) ?? sw.hazards.vents.states()[0];
        const p = v.marker;
        sw.player.teleport({ x: p.pos[0] + p.dir[0] * 0.8, y: p.pos[1] + (p.dir[1] > 0.5 ? 0.1 : -0.8), z: p.pos[2] + p.dir[2] * 0.8 }, 0, 0);
        let events = 0;
        const off = sw.bus.on('combat:damage', (e) => { if (e.weaponId === 'hazard:vent') events++; });
        const seen = new Set();
        const end = performance.now() + 9000;
        while (performance.now() < end && events === 0) { seen.add(v.state.stage); await wait(50); }
        off?.();
        return { onIce, events, seen: [...seen] };
      })()`);
      await shot('M5-04a-vent.png');
      const boss = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const run = sw.missionFlow.flow.run;
        await until(() => run.gateOpen, 3000, '閘門打開');
        const g = run.plan.arena.geometry;
        const cp = run.plan.arena.checkpoint;
        sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, cp.yaw * Math.PI / 180, 0);
        await wait(300);
        const fx = cp.pos[0] + (g.center[0] - cp.pos[0]) * 0.35, fz = cp.pos[2] + (g.center[1] - cp.pos[2]) * 0.35;
        const yaw = Math.atan2(-(g.center[0] - fx), -(g.center[1] - fz));
        sw.player.teleport({ x: fx, y: g.floorY + 0.1, z: fz }, yaw, 0);
        sw.input.view.set(yaw, 0.12);
        await until(() => run.bossActive && sw.boss.system.active, 8000, 'Boss 甦醒');
        sw.boss.system.config.passive = true;
        await until(() => sw.boss.system.boss.state === 'fight', 15000, 'Boss 開場結束');
        return { id: sw.boss.def.id, hud: document.querySelector('.sw-boss')?.textContent ?? '' };
      })()`);
      const casts = [];
      for (const [id, wait] of [['frostRing', 1900], ['permafrost', 2700], ['icefall', 1700], ['shardVolley', 1300]]) {
        await page.evaluate(`window.__shardwake.boss.castAttack('${id}')`);
        await sleep(wait);
        casts.push(await page.evaluate(`(() => { const s = window.__shardwake.boss.system; return { id: '${id}', rings: s.rings.stage, arcs: s.arcs.stage, ice: s.icefall.stage, volley: s.projectile !== null || s.stats.boltsFired > 0 }; })()`));
        await shot(`M5-04a-${id}.png`);
        await sleep(6000);
      }
      const done = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const f = sw.missionFlow.flow, run = f.run;
        sw.boss.system.config.passive = false;
        sw.boss.killBoss();
        await until(() => run.stageKind === 'extract' && f.state === 'extract', 15000, '撤離階段');
        const e = run.plan.extract;
        sw.player.teleport({ x: e[0], y: e[1] + 0.1, z: e[2] }, 0, 0);
        await until(() => sw.game.pauseReason === 'debrief' && document.documentElement.dataset.swMenu === 'debrief', 10000, '結算畫面');
        await wait(300);
        const text = document.querySelector('.sw-debrief')?.textContent ?? document.body.textContent;
        const r = { result: sw.missionFlow.debrief().result, named: text.includes('冷卻核心') && text.includes('霜脈'), kills: sw.boss.records.peek('frostVein')?.kills ?? 0 };
        document.querySelector('.sw-debrief-hub').click();
        await until(() => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.game.mode === 'playing', 60000, '回到錨點站');
        await wait(400);
        const a = sw.missions.generate(0x1a2b3c4d);
        return { ...r, sky: a.biome === 'skyCity' && a.data.iceZones === undefined, vents: sw.hazards.vents.count, ice: sw.player.ice !== null, sel: sw.missionFlow.progress.selection.biome };
      })()`);
      const back = await stats();
      const errs = realErrors(page);
      await page.evaluate(`window.__shardwake.save.deleteSave()`);
      await page.close();
      const problems = [];
      if (!pick.biomes.join().startsWith('skyCity,coolantCore') || pick.pressed !== 'true' || pick.sel.biome !== 'coolantCore') problems.push(`終端 ${JSON.stringify(pick)}`);
      if (kept.biome !== 'coolantCore' || kept.objective !== 'boss') problems.push(`重新整理後的選擇 ${JSON.stringify(kept)}`);
      if (start.biome !== 'coolantCore' || !start.look.startsWith('coolantCore') || start.active !== 'coolantCore' || !start.nav || !start.modules || start.ice === 0 || start.vents === 0 || !start.obj.includes('霜脈')) problems.push(`出發 ${JSON.stringify(start)}`);
      if (!inMission.within) problems.push(`貼圖超出預算 ${JSON.stringify(inMission)}`);
      if (!hazard.onIce || hazard.events === 0) problems.push(`機關 ${JSON.stringify(hazard)}`);
      if (boss.id !== 'frostVein' || !boss.hud.includes('霜脈')) problems.push(`Boss ${JSON.stringify(boss)}`);
      if (casts[0].rings !== 'active' || casts[1].arcs !== 'active' || casts[2].ice !== 'active' || !casts[3].volley) problems.push(`Boss 攻擊 ${JSON.stringify(casts)}`);
      // 成功後終端自動換到下一個生態區（M6-04）。
      if (done.result !== 'success' || !done.named || done.kills !== 1 || !done.sky || done.vents !== 0 || done.ice || done.sel !== 'forgeWorks') problems.push(`結算 ${JSON.stringify(done)}`);
      if (!['colliders', 'tex', 'mats'].every((k) => back[k] === base[k])) problems.push(`資源沒有回到基準 ${JSON.stringify({ base, back })}`);
      // 錨點站自己的看板著色器在任務中會卸載：和出發前的錨點站（或任務中較多時）比。
      if (back.programs > Math.max(base.programs, inMission.programs)) problems.push(`著色器程式增加 ${base.programs}／${inMission.programs} → ${back.programs}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('、'));
      return `任務終端選冷卻核心（重新整理後保留）→ 出發：冰面 ${start.ice}、噴口 ${start.vents}，貼圖 ${inMission.texMiB} MiB → 冰面與噴口生效 → 霜脈 4 種攻擊 → 擊毀 → 結算 → 錨點站，資源回到基準`;
    });

    await scenario('forge', async () => {
      // M5-04b：任務終端選熔爐工區 → 重新整理後選擇仍在 → 出發 → 色調檔、機關、變體、熔融傷害、輸送帶、液壓機 → Boss「鑄核巨像」各攻擊 →
      // 擊毀 → 撤離 → 結算 → 錨點站（資源回到基準）→ 晴空市區的地圖不受影響。
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      const boot = async () => {
        await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      };
      const shot = async (name) => {
        if (shotsDir) saveShot(name, quantizePng(await page.screenshot(), 256));
      };
      const stats = async () => {
        await page.send('HeapProfiler.collectGarbage').catch(() => {});
        return page.evaluate(`(() => { const sw = window.__shardwake; const ls = sw.library.stats(); return { level: sw.levels.current.id, colliders: sw.physics.world.colliders.len(), tex: sw.library.textures.size, mats: sw.library.all().length, scene: sw.scene.children.length, texMiB: +(ls.bytes / 1048576).toFixed(1), within: ls.withinBudget, programs: sw.renderer.info.programs.length }; })()`);
      };
      await boot();
      await page.evaluate(`window.__shardwake.save.deleteSave()`);
      const pick = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.hub.openScreen('terminal');
        await until(() => document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
        const biomes = [...document.querySelectorAll('.sw-term-chip[data-biome]')].map((b) => b.dataset.biome);
        document.querySelector('.sw-term-chip[data-biome="forgeWorks"]').click();
        document.querySelector('.sw-term-chip[data-kind="boss"]').click();
        await wait(300);
        sw.save.flush('test');
        return { biomes, pressed: document.querySelector('.sw-term-chip[data-biome="forgeWorks"]').getAttribute('aria-pressed'), sel: sw.missionFlow.progress.selection };
      })()`);
      await shot('M5-04b-terminal.png');
      await page.evaluate(`location.reload()`).catch(() => {});
      await sleep(500);
      await boot();
      const kept = await page.evaluate(`window.__shardwake.missionFlow.progress.selection`);
      const base = await stats();
      const start = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.health.config.invulnerable = true;
        sw.ai.AI_CONFIG.lootDrops = false;
        sw.missionFlow.config.autoEncounters = false;
        sw.hub.openScreen('terminal');
        await until(() => document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
        document.querySelector('[data-action="depart"]').click();
        await until(() => !sw.hub.flow.busy && sw.missions.current() && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing', 60000, '抵達任務地圖');
        await wait(800);
        const m = sw.missions.current();
        return { biome: m.biome, look: sw.look.profileId, active: sw.rooms.biome.active?.id ?? null, nav: sw.nav.report?.ok ?? false, molten: sw.hazards.forge.moltenZones.length, belts: sw.hazards.forge.belts.length, presses: sw.hazards.forge.presses.length,
          slag: JSON.stringify(m.content.encounters).includes('slag'), modules: m.layout.rooms.every((x) => x.moduleId.startsWith('forge-')), obj: document.querySelector('.sw-mobj')?.textContent ?? '' };
      })()`);
      await shot('M5-04b-entry.png');
      const inMission = await stats();
      // 熔融：站上去持續受傷；輸送帶：站著不動會被帶著走；液壓機：站在壓板下受一次傷，壓板停在頭頂上。
      const hazard = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const f = sw.hazards.forge;
        const count = {};
        const off = sw.bus.on('combat:damage', (e) => { if (String(e.weaponId).startsWith('hazard:')) count[e.weaponId] = (count[e.weaponId] ?? 0) + 1; });
        const z = f.moltenZones[0];
        sw.player.teleport({ x: z.pos[0], y: z.pos[1] + 0.05, z: z.pos[2] }, 0, 0);
        await until(() => (count['hazard:molten'] ?? 0) > 0, 4000, '熔融傷害').catch(() => {});
        const b = f.belts[0];
        let moved = null;
        if (b) {
          sw.player.teleport({ x: b.pos[0], y: b.pos[1] + 0.05, z: b.pos[2] }, 0, 0);
          await wait(200);
          const p0 = { x: sw.player.position.x, z: sw.player.position.z };
          await wait(500);
          moved = (sw.player.position.x - p0.x) * b.dir[0] + (sw.player.position.z - p0.z) * b.dir[2];
        }
        const r = f.presses[0];
        let gap = null;
        if (r) {
          const p = r.marker;
          sw.player.teleport({ x: p.pos[0], y: p.pos[1] + 0.05, z: p.pos[2] }, 0, 0);
          const end = performance.now() + 9000;
          while (performance.now() < end && !(count['hazard:press'] > 0)) { await wait(30); }
          gap = r.bottom - (sw.player.position.y + sw.player.height);
        }
        off?.();
        return { count, moved, gap };
      })()`);
      await shot('M5-04b-press.png');
      const boss = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const run = sw.missionFlow.flow.run;
        await until(() => run.gateOpen, 3000, '閘門打開');
        const g = run.plan.arena.geometry;
        const cp = run.plan.arena.checkpoint;
        sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, cp.yaw * Math.PI / 180, 0);
        await wait(300);
        const fx = cp.pos[0] + (g.center[0] - cp.pos[0]) * 0.35, fz = cp.pos[2] + (g.center[1] - cp.pos[2]) * 0.35;
        const yaw = Math.atan2(-(g.center[0] - fx), -(g.center[1] - fz));
        sw.player.teleport({ x: fx, y: g.floorY + 0.1, z: fz }, yaw, 0);
        sw.input.view.set(yaw, 0.12);
        await until(() => run.bossActive && sw.boss.system.active, 8000, 'Boss 甦醒');
        sw.boss.system.config.passive = true;
        await until(() => sw.boss.system.boss.state === 'fight', 15000, 'Boss 開場結束');
        return { id: sw.boss.def.id, hud: document.querySelector('.sw-boss')?.textContent ?? '' };
      })()`);
      const casts = [];
      for (const [id, wait] of [['pourLanes', 2200], ['hammerfall', 1500], ['heatBurst', 3000], ['slagVolley', 1300]]) {
        await page.evaluate(`window.__shardwake.boss.castAttack('${id}')`);
        await sleep(wait);
        casts.push(await page.evaluate(`(() => { const s = window.__shardwake.boss.system; return { id: '${id}', pour: s.pour.stage, hammer: s.hammer.stage, burst: s.burst.stage, volley: s.projectile !== null || s.stats.boltsFired > 0 }; })()`));
        await shot(`M5-04b-${id}.png`);
        await sleep(9000);
      }
      const done = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const f = sw.missionFlow.flow, run = f.run;
        sw.boss.system.config.passive = false;
        sw.boss.killBoss();
        await until(() => run.stageKind === 'extract' && f.state === 'extract', 15000, '撤離階段');
        const e = run.plan.extract;
        sw.player.teleport({ x: e[0], y: e[1] + 0.1, z: e[2] }, 0, 0);
        await until(() => sw.game.pauseReason === 'debrief' && document.documentElement.dataset.swMenu === 'debrief', 10000, '結算畫面');
        await wait(300);
        const text = document.querySelector('.sw-debrief')?.textContent ?? document.body.textContent;
        const r = { result: sw.missionFlow.debrief().result, named: text.includes('熔爐工區') && text.includes('鑄核巨像'), kills: sw.boss.records.peek('castColossus')?.kills ?? 0 };
        document.querySelector('.sw-debrief-hub').click();
        await until(() => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.game.mode === 'playing', 60000, '回到錨點站');
        await wait(400);
        const a = sw.missions.generate(0x1a2b3c4d);
        return { ...r, sky: a.biome === 'skyCity' && a.data.moltenZones === undefined, hazards: sw.hazards.forge.count, sel: sw.missionFlow.progress.selection.biome };
      })()`);
      const back = await stats();
      const errs = realErrors(page);
      await page.evaluate(`window.__shardwake.save.deleteSave()`);
      await page.close();
      const problems = [];
      if (!pick.biomes.includes('forgeWorks') || pick.pressed !== 'true' || pick.sel.biome !== 'forgeWorks') problems.push(`終端 ${JSON.stringify(pick)}`);
      if (kept.biome !== 'forgeWorks' || kept.objective !== 'boss') problems.push(`重新整理後的選擇 ${JSON.stringify(kept)}`);
      if (start.biome !== 'forgeWorks' || !start.look.startsWith('forgeWorks') || start.active !== 'forgeWorks' || !start.nav || !start.modules || start.molten === 0 || start.belts + start.presses === 0 || !start.obj.includes('鑄核巨像')) problems.push(`出發 ${JSON.stringify(start)}`);
      if (!inMission.within) problems.push(`貼圖超出預算 ${JSON.stringify(inMission)}`);
      if (!(hazard.count['hazard:molten'] > 0) || (hazard.moved !== null && hazard.moved < 0.3) || (hazard.gap !== null && (!(hazard.count['hazard:press'] > 0) || hazard.gap < -0.02))) problems.push(`機關 ${JSON.stringify(hazard)}`);
      if (boss.id !== 'castColossus' || !boss.hud.includes('鑄核巨像')) problems.push(`Boss ${JSON.stringify(boss)}`);
      if (casts[0].pour !== 'active' || casts[1].hammer !== 'active' || casts[2].burst !== 'warn' || !casts[3].volley) problems.push(`Boss 攻擊 ${JSON.stringify(casts)}`);
      if (done.result !== 'success' || !done.named || done.kills !== 1 || !done.sky || done.hazards !== 0 || done.sel !== 'domeGarden') problems.push(`結算 ${JSON.stringify(done)}`);
      if (!['colliders', 'tex', 'mats'].every((k) => back[k] === base[k])) problems.push(`資源沒有回到基準 ${JSON.stringify({ base, back })}`);
      // 錨點站自己的看板著色器在任務中會卸載：和出發前的錨點站（或任務中較多時）比。
      if (back.programs > Math.max(base.programs, inMission.programs)) problems.push(`著色器程式增加 ${base.programs}／${inMission.programs} → ${back.programs}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('、'));
      return `任務終端選熔爐工區（重新整理後保留）→ 出發：熔融 ${start.molten}、輸送帶 ${start.belts}、液壓機 ${start.presses}，貼圖 ${inMission.texMiB} MiB → 機關生效 → 鑄核巨像 4 種攻擊 → 擊毀 → 結算 → 錨點站，資源回到基準`;
    });

    await scenario('garden', async () => {
      // M5-04c：任務終端選穹頂花園 → 重新整理後選擇仍在 → 出發 → 色調檔、機關、變體 → 藤蔓、孢子霧、移動平台 → Boss「萌芽主機」各攻擊 →
      // 擊毀 → 撤離 → 結算 → 錨點站（資源回到基準）→ 晴空市區的地圖不受影響。
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      const boot = async () => {
        await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      };
      const shot = async (name) => {
        if (shotsDir) saveShot(name, quantizePng(await page.screenshot(), 256));
      };
      const stats = async () => {
        await page.send('HeapProfiler.collectGarbage').catch(() => {});
        return page.evaluate(`(() => { const sw = window.__shardwake; const ls = sw.library.stats(); return { level: sw.levels.current.id, colliders: sw.physics.world.colliders.len(), tex: sw.library.textures.size, mats: sw.library.all().length, scene: sw.scene.children.length, texMiB: +(ls.bytes / 1048576).toFixed(1), within: ls.withinBudget, programs: sw.renderer.info.programs.length }; })()`);
      };
      await boot();
      await page.evaluate(`window.__shardwake.save.deleteSave()`);
      const pick = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.hub.openScreen('terminal');
        await until(() => document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
        const biomes = [...document.querySelectorAll('.sw-term-chip[data-biome]')].map((b) => b.dataset.biome);
        document.querySelector('.sw-term-chip[data-biome="domeGarden"]').click();
        document.querySelector('.sw-term-chip[data-kind="boss"]').click();
        await wait(300);
        sw.save.flush('test');
        return { biomes, pressed: document.querySelector('.sw-term-chip[data-biome="domeGarden"]').getAttribute('aria-pressed'), sel: sw.missionFlow.progress.selection };
      })()`);
      await shot('M5-04c-terminal.png');
      await page.evaluate(`location.reload()`).catch(() => {});
      await sleep(500);
      await boot();
      const kept = await page.evaluate(`window.__shardwake.missionFlow.progress.selection`);
      const base = await stats();
      const start = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.health.config.invulnerable = true;
        sw.ai.AI_CONFIG.lootDrops = false;
        sw.missionFlow.config.autoEncounters = false;
        sw.hub.openScreen('terminal');
        await until(() => document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
        document.querySelector('[data-action="depart"]').click();
        await until(() => !sw.hub.flow.busy && sw.missions.current() && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing', 60000, '抵達任務地圖');
        await wait(800);
        const m = sw.missions.current();
        return { biome: m.biome, look: sw.look.profileId, active: sw.rooms.biome.active?.id ?? null, nav: sw.nav.report?.ok ?? false, vines: sw.hazards.vines.count, spores: sw.hazards.spores.clouds.length, movers: sw.hazards.movers.movers.length,
          variants: /pollenStinger|thornHound/.test(JSON.stringify(m.content.encounters)), modules: m.layout.rooms.every((x) => x.moduleId.startsWith('dome-')), obj: document.querySelector('.sw-mobj')?.textContent ?? '' };
      })()`);
      await shot('M5-04c-entry.png');
      const inMission = await stats();
      // 藤蔓：站上墊子後落在標示的落點；孢子霧：待到累積滿會受傷；移動平台：站著不動會跟著移動。
      const hazard = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const d = sw.missions.current().data;
        const v = d.vines[0];
        const n0 = sw.hazards.vines.stats.launches;
        sw.player.teleport({ x: v.pos[0], y: v.pos[1] + 0.05, z: v.pos[2] }, 0, 0);
        await until(() => sw.hazards.vines.stats.launches > n0, 3000, '藤蔓彈射');
        await wait(200);
        await until(() => sw.player.grounded, 5000, '落地');
        const p = sw.player.position;
        const off = Math.hypot(p.x - v.target[0], p.z - v.target[2]) + Math.abs(p.y - v.target[1]);
        const c = d.sporeClouds[0];
        let spores = 0;
        const un = sw.bus.on('combat:damage', (e) => { if (e.weaponId === 'hazard:spores') spores++; });
        sw.player.teleport({ x: c.pos[0], y: c.pos[1] + 0.05, z: c.pos[2] }, 0, 0);
        await until(() => spores > 0, 8000, '孢子傷害');
        un?.();
        return { off: +off.toFixed(2), spores, exposure: sw.hazards.spores.exposure };
      })()`);
      await shot('M5-04c-spores.png');
      const ride = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const m = sw.hazards.movers.movers[0];
        if (!m) return { none: true };
        sw.player.teleport({ x: m.current.x, y: m.current.y + 0.05, z: m.current.z }, 0, 0);
        await wait(500);
        const p = sw.player.position;
        const o = [p.x - m.current.x, p.z - m.current.z];
        const a = [p.x, p.y, p.z];
        let moved = 0, worst = 0;
        const end = performance.now() + 12000;
        while (performance.now() < end && moved < 3) {
          await wait(50);
          moved = Math.hypot(p.x - a[0], p.y - a[1], p.z - a[2]);
          worst = Math.max(worst, Math.hypot(p.x - m.current.x - o[0], p.z - m.current.z - o[1]));
        }
        return { moved: +moved.toFixed(2), worst: +worst.toFixed(3), on: sw.player.carrier !== null };
      })()`);
      await shot('M5-04c-mover.png');
      const boss = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const run = sw.missionFlow.flow.run;
        await until(() => run.gateOpen, 3000, '閘門打開');
        const g = run.plan.arena.geometry;
        const cp = run.plan.arena.checkpoint;
        sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, cp.yaw * Math.PI / 180, 0);
        await wait(300);
        const fx = cp.pos[0] + (g.center[0] - cp.pos[0]) * 0.35, fz = cp.pos[2] + (g.center[1] - cp.pos[2]) * 0.35;
        const yaw = Math.atan2(-(g.center[0] - fx), -(g.center[1] - fz));
        sw.player.teleport({ x: fx, y: g.floorY + 0.1, z: fz }, yaw, 0);
        sw.input.view.set(yaw, 0.12);
        await until(() => run.bossActive && sw.boss.system.active, 8000, 'Boss 甦醒');
        sw.boss.system.config.passive = true;
        await until(() => sw.boss.system.boss.state === 'fight', 15000, 'Boss 開場結束');
        return { id: sw.boss.def.id, hud: document.querySelector('.sw-boss')?.textContent ?? '' };
      })()`);
      const casts = [];
      for (const [id, wait] of [['rootLanes', 1750], ['bloomField', 1900], ['pollen', 1500]]) {
        await page.evaluate(`window.__shardwake.boss.castAttack('${id}')`);
        await sleep(wait);
        casts.push(await page.evaluate(`(() => { const s = window.__shardwake.boss.system; return { id: '${id}', roots: s.sprout.roots.stage, bloom: s.sprout.bloom.stage, volley: s.projectile !== null || s.stats.boltsFired > 0 }; })()`));
        await shot(`M5-04c-${id}.png`);
        await sleep(8000);
      }
      const done = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        const f = sw.missionFlow.flow, run = f.run;
        sw.boss.system.config.passive = false;
        sw.boss.killBoss();
        await until(() => run.stageKind === 'extract' && f.state === 'extract', 15000, '撤離階段');
        const e = run.plan.extract;
        sw.player.teleport({ x: e[0], y: e[1] + 0.1, z: e[2] }, 0, 0);
        await until(() => sw.game.pauseReason === 'debrief' && document.documentElement.dataset.swMenu === 'debrief', 10000, '結算畫面');
        await wait(300);
        const text = document.querySelector('.sw-debrief')?.textContent ?? document.body.textContent;
        const r = { result: sw.missionFlow.debrief().result, named: text.includes('穹頂花園') && text.includes('萌芽主機'), kills: sw.boss.records.peek('sproutMind')?.kills ?? 0 };
        document.querySelector('.sw-debrief-hub').click();
        await until(() => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.game.mode === 'playing', 60000, '回到錨點站');
        await wait(400);
        const a = sw.missions.generate(0x1a2b3c4d);
        return { ...r, sky: a.biome === 'skyCity' && a.data.vines === undefined && a.data.movers === undefined, vines: sw.hazards.vines.count, movers: sw.hazards.movers.movers.length, hook: sw.player.groundCarrier !== null, sel: sw.missionFlow.progress.selection.biome };
      })()`);
      const back = await stats();
      const errs = realErrors(page);
      await page.evaluate(`window.__shardwake.save.deleteSave()`);
      await page.close();
      const problems = [];
      if (!pick.biomes.includes('domeGarden') || pick.pressed !== 'true' || pick.sel.biome !== 'domeGarden') problems.push(`終端 ${JSON.stringify(pick)}`);
      if (kept.biome !== 'domeGarden' || kept.objective !== 'boss') problems.push(`重新整理後的選擇 ${JSON.stringify(kept)}`);
      if (start.biome !== 'domeGarden' || !start.look.startsWith('domeGarden') || start.active !== 'domeGarden' || !start.nav || !start.modules || start.vines === 0 || start.spores === 0 || !start.obj.includes('萌芽主機')) problems.push(`出發 ${JSON.stringify(start)}`);
      if (!inMission.within) problems.push(`貼圖超出預算 ${JSON.stringify(inMission)}`);
      if (hazard.off > 1 || hazard.spores === 0) problems.push(`機關 ${JSON.stringify(hazard)}`);
      if (!ride.none && (!ride.on || ride.moved < 1 || ride.worst > 0.15)) problems.push(`移動平台 ${JSON.stringify(ride)}`);
      if (boss.id !== 'sproutMind' || !boss.hud.includes('萌芽主機')) problems.push(`Boss ${JSON.stringify(boss)}`);
      if (casts[0].roots !== 'active' || casts[1].bloom !== 'active' || !casts[2].volley) problems.push(`Boss 攻擊 ${JSON.stringify(casts)}`);
      if (done.result !== 'success' || !done.named || done.kills !== 1 || !done.sky || done.vines !== 0 || done.movers !== 0 || done.hook || done.sel !== 'skyCity') problems.push(`結算 ${JSON.stringify(done)}`);
      if (!['colliders', 'tex', 'mats'].every((k) => back[k] === base[k])) problems.push(`資源沒有回到基準 ${JSON.stringify({ base, back })}`);
      // 錨點站自己的看板著色器在任務中會卸載：和出發前的錨點站（或任務中較多時）比。
      if (back.programs > Math.max(base.programs, inMission.programs)) problems.push(`著色器程式增加 ${base.programs}／${inMission.programs} → ${back.programs}`);
      if (errs.length) problems.push(`主控台錯誤：${errs.join('；')}`);
      if (problems.length) throw new Error(problems.join('、'));
      return `任務終端選穹頂花園（重新整理後保留）→ 出發：藤蔓 ${start.vines}、孢子霧 ${start.spores}、平台 ${start.movers}，貼圖 ${inMission.texMiB} MiB → 三種機關生效 → 萌芽主機 3 種攻擊 → 擊毀 → 結算 → 錨點站，資源回到基準`;
    });

    await scenario('skills', async () => {
      // M5-01：任務中即時經驗 → 放棄後保留 → 升級提示與 HUD → 按 N 開技能樹 → 真的滑鼠縮放、拖曳、點選與習得（數值立即改變）→
      // 重新整理後保留 → 重置（確認、扣晶幣、數值回到原值）→ 小視窗仍可操作 → Esc 直接回到遊玩。
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      const boot = async () => {
        await page.waitFor(`!window.__swMark && ['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      };
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
      await boot();
      const mission = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        sw.save.deleteSave();
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.health.config.invulnerable = true;
        const p = sw.progression.view;
        const start = { level: p.level, xp: p.xp, points: p.pointsFree };
        sw.hub.openScreen('terminal');
        await until(() => document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
        document.querySelector('.sw-term-chip[data-kind="exterminate"]').click();
        document.querySelector('[data-action="depart"]').click();
        await until(() => !sw.hub.flow.busy && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing', 60000, '抵達任務地圖');
        sw.missionFlow.debugCompletePrimary();
        await until(() => sw.missionFlow.flow.run.gateOpen, 3000, '閘門打開');
        const live = p.xp;
        sw.game.pause('user');
        await until(() => document.documentElement.dataset.swMenu === 'pause', 3000, '暫停選單');
        await wait(100);
        document.querySelector('.sw-btn-abandon').click();
        await until(() => document.querySelector('.sw-abandon-confirm')?.offsetParent, 3000, '放棄確認');
        document.querySelector('.sw-abandon-confirm').click();
        await until(() => sw.game.pauseReason === 'debrief' && document.documentElement.dataset.swMenu === 'debrief', 5000, '放棄後的結算');
        await wait(200);
        const text = document.querySelector('.sw-debrief-reward').textContent;
        document.querySelector('.sw-debrief-hub').click();
        await until(() => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.game.mode === 'playing', 60000, '回到錨點站');
        return { start, live, kept: p.xp, text };
      })()`);
      if (mission.start.level !== 1 || mission.start.xp !== 0 || mission.live !== 150 || mission.kept !== 150 || !mission.text.includes('150')) throw new Error(`任務經驗異常 ${JSON.stringify(mission)}`);
      const up = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        window.__ups = 0;
        sw.bus.on('progress:levelUp', () => window.__ups++);
        sw.progression.gain(9000, 'other');
        await wait(350);
        const w = document.querySelector('.sw-level');
        return { level: sw.progression.view.level, points: sw.progression.view.pointsFree, ups: window.__ups, hud: w.textContent, visible: w.offsetParent !== null, flash: w.classList.contains('is-up'), msg: document.body.innerText.includes('升級！') };
      })()`);
      if (up.level < 9 || up.points !== up.level - 1 || up.ups !== 1 || !up.visible || !up.flash || !up.msg || !up.hud.includes('Lv ' + up.level)) throw new Error(`升級提示異常 ${JSON.stringify(up)}`);
      saveShot('M5-01-level-up.png', quantizePng(await page.screenshot(), 256));
      const key = async (code, k) => {
        const vk = { KeyN: 78, Escape: 27, ArrowDown: 40, ArrowRight: 39, Enter: 13 }[code];
        await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, windowsVirtualKeyCode: vk });
        await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, windowsVirtualKeyCode: vk });
        await sleep(250);
      };
      const mouse = (type, x, y, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...extra });
      const click = async (sel) => {
        const p = await page.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; const hit = document.elementFromPoint(x, y); return { x, y, ok: !!hit && !!hit.closest(${JSON.stringify(sel)}) }; })()`);
        if (!p.ok) throw new Error(`${sel} 被遮住或在畫面外（${Math.round(p.x)}, ${Math.round(p.y)}）`);
        await mouse('mousePressed', p.x, p.y, { button: 'left', buttons: 1, clickCount: 1 });
        await mouse('mouseReleased', p.x, p.y, { button: 'left', clickCount: 1 });
        await sleep(200);
      };
      await key('KeyN', 'n');
      const opened = await page.evaluate(`({ menu: document.documentElement.dataset.swMenu, mode: window.__shardwake.game.mode, reason: window.__shardwake.game.pauseReason, nodes: document.querySelectorAll('.sw-skill').length })`);
      if (opened.menu !== 'skills' || opened.mode !== 'paused' || opened.reason !== 'skills' || opened.nodes !== 38) throw new Error(`技能樹沒有開啟 ${JSON.stringify(opened)}`);
      // 縮放與拖曳（真的滑鼠事件）。
      const view = () => page.evaluate(`(() => { const v = window.__shardwake.progression.screen.view; const r = document.querySelector('.sw-skills-view').getBoundingClientRect(); return { zoom: v.zoom, x: v.x, y: v.y, left: r.x, top: r.y, w: r.width, h: r.height }; })()`);
      const v0 = await view();
      const cx = v0.left + v0.w / 2;
      const cy = v0.top + v0.h / 2;
      await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: -240 });
      await sleep(150);
      const v1 = await view();
      await mouse('mousePressed', cx, cy, { button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 6; i++) await mouse('mouseMoved', cx + i * 15, cy + i * 5, { button: 'left', buttons: 1 });
      await mouse('mouseReleased', cx + 90, cy + 30, { button: 'left', clickCount: 1 });
      await sleep(150);
      const v2 = await view();
      if (!(v1.zoom > v0.zoom * 1.1) || Math.abs(v2.x - v1.x - 90) > 2 || Math.abs(v2.y - v1.y - 30) > 2) throw new Error(`縮放或拖曳異常 ${JSON.stringify({ v0, v1, v2 })}`);
      await click('.sw-skills-fit');
      if (Math.abs((await view()).zoom - 1) > 1e-6) throw new Error('「全部顯示」沒有還原');
      // 點選與習得：數值立即改變；鍵盤（方向鍵、Enter）也能習得。
      const stats = `(() => { const s = window.__shardwake.playerStats; return { shield: s.get('maxShield'), speed: s.get('moveSpeed'), dash: s.get('dashCharges'), power: s.get('elementPower') }; })()`;
      const s0 = await page.evaluate(stats);
      await click('[data-skill="tech.capacity"]');
      const detail = await page.evaluate(`document.querySelector('.sw-skills-detail').textContent`);
      if (!detail.includes('護盾擴容') || !detail.includes(String(s0.shield)) || !detail.includes(String(s0.shield + 10))) throw new Error(`說明欄異常：${detail}`);
      await click('.sw-skills-buy');
      await click('.sw-skills-buy');
      const s1 = await page.evaluate(stats);
      await key('ArrowDown', 'ArrowDown');
      const moved = await page.evaluate(`({ sel: window.__shardwake.progression.screen.selection, focus: document.activeElement?.dataset.skill })`);
      await key('Enter', 'Enter');
      const s2 = await page.evaluate(stats);
      if (s1.shield !== s0.shield + 20 || moved.sel !== 'tech.element' || moved.focus !== 'tech.element' || Math.abs(s2.power - 1.12) > 1e-9) throw new Error(`習得後數值異常 ${JSON.stringify({ s0, s1, s2, moved })}`);
      await page.evaluate(`(() => { const p = window.__shardwake.progression; for (const id of ['swift.stride', 'swift.wall', 'guns.reload']) p.buy(id); })()`);
      await click('[data-skill="tech.delay"]');
      await sleep(200);
      saveShot('M5-01-skill-tree.png', quantizePng(await page.screenshot(), 256));
      // 溢出與重疊：所有節點名稱放得進節點、面板內容沒有超出視窗。
      const layout = `(() => {
        const over = [...document.querySelectorAll('.sw-skill')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.dataset.skill);
        const p = document.querySelector('.sw-skills').getBoundingClientRect();
        const vis = ['.sw-skills .sw-inv-close', '.sw-skills-respec', '.sw-skills-view', '.sw-skills-buy'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [s, r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.width > 10]; });
        return { over, panel: p.right <= innerWidth + 1 && p.bottom <= innerHeight + 1 && p.left >= -1 && p.top >= -1, bad: vis.filter((v) => !v[1]).map((v) => v[0]) };
      })()`;
      for (const [w, hh] of [[1920, 1080], [960, 540], [800, 600], [1280, 720]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: hh, deviceScaleFactor: 1, mobile: false });
        await sleep(500);
        const l = await page.evaluate(layout);
        if (l.over.length || !l.panel || l.bad.length) throw new Error(`${w}×${hh} 版面異常 ${JSON.stringify(l)}`);
        if (w === 960) saveShot('M5-01-skill-tree-small.png', quantizePng(await page.screenshot(), 256));
      }
      await key('KeyN', 'n');
      const closed = await page.evaluate(`({ mode: window.__shardwake.game.mode, reason: window.__shardwake.game.pauseReason })`);
      const before = await page.evaluate(`(() => { const sw = window.__shardwake; sw.loot.backpack.addCredits(5000); sw.save.flush('test'); const p = sw.progression.progression; return { snap: JSON.stringify(p.snapshot()), stats: ${stats}, credits: sw.loot.backpack.credits }; })()`);
      // 重新整理後保留。
      await page.evaluate(`window.__swMark = 1; location.reload()`).catch(() => {});
      await sleep(500);
      await boot();
      const after = await page.evaluate(`(() => { const sw = window.__shardwake; const p = sw.progression.progression; return { snap: JSON.stringify(p.snapshot()), stats: ${stats}, credits: sw.loot.backpack.credits }; })()`);
      const norm = (o) => JSON.stringify([Object.entries(JSON.parse(o.snap).ranks).sort(), JSON.parse(o.snap).level, JSON.parse(o.snap).xp, o.stats, o.credits]);
      if (norm(before) !== norm(after)) throw new Error(`重新整理後不一致 ${JSON.stringify({ before, after })}`);
      // 從背包切到技能樹 → 重置（第一次點擊只要求確認）→ Esc 直接回到遊玩。
      await page.evaluate(`(async () => { ${MISSION_WAIT} const sw = window.__shardwake; sw.panel.close(); sw.menuActions.start(); await until(() => sw.game.mode === 'playing', 5000, '開始遊玩'); sw.game.pause('inventory'); await wait(400); })()`);
      await click('.sw-inv-skills');
      await sleep(300);
      const cost = await page.evaluate(`window.__shardwake.progression.progression.respecCost`);
      await click('.sw-skills-respec');
      const mid = await page.evaluate(`({ spent: window.__shardwake.progression.view.pointsSpent, text: document.querySelector('.sw-skills-respec').textContent })`);
      await click('.sw-skills-respec');
      const done = await page.evaluate(`(() => { const sw = window.__shardwake; return { spent: sw.progression.view.pointsSpent, free: sw.progression.view.pointsFree, credits: sw.loot.backpack.credits, stats: ${stats} }; })()`);
      if (mid.spent !== 6 || !mid.text.includes('確認') || done.spent !== 0 || done.credits !== after.credits - cost || JSON.stringify(done.stats) !== JSON.stringify(s0)) throw new Error(`重置異常 ${JSON.stringify({ mid, done, s0, cost })}`);
      await key('Escape', 'Escape');
      const esc = await page.evaluate(`({ menu: document.documentElement.dataset.swMenu, mode: window.__shardwake.game.mode })`);
      const errs = realErrors(page);
      await page.evaluate(`window.__shardwake.save.deleteSave()`);
      await page.close();
      if (esc.menu !== 'none' || esc.mode !== 'playing') throw new Error(`Esc 沒有直接回到遊玩（M6-01） ${JSON.stringify(esc)}`);
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `任務主要目標 +150 經驗、放棄後保留 → +9000 經驗升到 ${up.level} 級（HUD 與訊息）→ N 開啟、滾輪縮放 ${v1.zoom.toFixed(2)}、拖曳 90×30、滑鼠與鍵盤習得（護盾 ${s0.shield} → ${s1.shield}、元素 ×${s2.power.toFixed(2)}）→ 4 種視窗尺寸版面正常 → 關閉（${closed.mode}${closed.reason ? '・' + closed.reason : ''}）→ 重新整理保留 → 重置 −${cost} 晶幣、數值完全回到原值 → Esc 直接回到遊玩`;
    });
    await scenario('support', async () => {
      // M5-02：按住 G 預覽 → 放開投擲 → 引爆位置與預覽一致；切武器取消；5 種手雷；按 X 啟動三種核心（緩流下敵人變慢、玩家正常；
      // 超頻不耗彈；軌道打擊預警後轟炸）；暫停時凍結、死亡與重新開始還原；擊殺只算一次；重新整理後裝備仍在；著色器程式數不增加。
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      const boot = async () => {
        await page.waitFor(`!window.__swMark && ['ready','error'].includes(${bootState})`, { timeout: 90000 });
        if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      };
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
      await boot();
      const VK = { KeyG: 71, KeyX: 88, Digit2: 50 };
      const press = (code) => page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: code.slice(-1).toLowerCase(), windowsVirtualKeyCode: VK[code] });
      const release = (code) => page.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: code.slice(-1).toLowerCase(), windowsVirtualKeyCode: VK[code] });
      const tap = async (code) => {
        await press(code);
        await sleep(60);
        await release(code);
      };
      const HELP = `${MISSION_WAIT}
        const sw = window.__shardwake, g = sw.support.grenades, o = sw.support.overdrive;
        const equip = (slot, variant, affixes) => { const m = sw.gear.generateModule({ level: 10, seed: 77, rarity: 'rare', slot, variant, ...(affixes ? { affixes } : {}) }); sw.loot.backpack.setModule(slot, m); return m; };
        const roster = (id) => sw.ai.ENEMY_ROSTER.find((d) => d.id === id);`;
      await page.evaluate(`(async () => {
        ${HELP}
        sw.save.deleteSave();
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.health.config.invulnerable = true;
        sw.ai.AI_CONFIG.lootDrops = false;
        sw.ai.AI_CONFIG.enabled = false;
        sw.player.teleport({ x: 50, y: 0, z: 3 }, 0, 0);
        sw.input.view.set(0, -0.04);
        await wait(700);
        const ev = (window.__ev = { det: [], od: [], kills: 0, hits: {} });
        sw.bus.on('player:grenade', (e) => { if (e.phase === 'detonate') ev.det.push({ type: e.type, x: e.position.x, y: e.position.y, z: e.position.z }); });
        sw.bus.on('player:overdrive', (e) => ev.od.push(e.phase));
        sw.bus.on('enemy:killed', () => ev.kills++);
        ev.programs = sw.renderer.info.programs.length;
      })()`);
      // 1. 按住預覽 → 投擲。
      await press('KeyG');
      await sleep(350);
      const aim = await page.evaluate(`(() => { ${HELP} const p = g.preview; return { aiming: g.aiming, count: p.count, end: { ...p.end }, label: document.querySelector('.sw-support-grenade').textContent }; })()`);
      saveShot('M5-02-preview.png', await page.screenshot());
      await release('KeyG');
      await page.waitFor(`window.__ev.det.length === 1`, { timeout: 5000 });
      const det = await page.evaluate(`window.__ev.det[0]`);
      const off = Math.hypot(det.x - aim.end.x, det.y - aim.end.y, det.z - aim.end.z);
      if (!aim.aiming || aim.count < 5 || off > 0.05) throw new Error(`預覽與實際不一致 ${JSON.stringify({ aim, det, off })}`);
      await press('KeyG');
      await sleep(120);
      await tap('Digit2');
      await release('KeyG');
      await sleep(150);
      const cancel = await page.evaluate(`(() => { ${HELP} return { thrown: g.stats.thrown, aiming: g.aiming, charges: g.charges }; })()`);
      if (cancel.thrown !== 1 || cancel.aiming || cancel.charges < 1) throw new Error(`取消異常 ${JSON.stringify(cancel)}`);
      // 2. 其餘 4 種：裝備、投向一群敵人。
      const types = [];
      for (const type of ['arc', 'cryo', 'sticky', 'singularity']) {
        const t = await page.evaluate(`(async () => {
          ${HELP}
          sw.enemies.clear();
          equip('grenade', '${type}');
          g.refill();
          const es = [-5, -2.5, 2.5, 5].map((x, i) => sw.enemies.spawn(roster(i === 3 ? 'bulwark' : 'sentinel'), { x: 50 + x, y: 0, z: -10 }));
          sw.input.view.set(0, -0.06);
          await wait(250);
          window.__es = es.filter(Boolean);
          const spread = () => window.__es.reduce((s, e) => s + Math.abs(e.position.x - 50), 0);
          const before = { spread: spread(), hp: es.map((e) => (e.defense.shield + e.defense.armor + e.hull)) };
          const n = window.__ev.det.length;
          const hud = document.querySelector('.sw-support-grenade').textContent;
          g.throwNow();
          if ('${type}' === 'singularity') { await until(() => { let f = false; g.pool.forEachActive((x) => { f ||= x.state === 'field'; }); return f; }, 4000, '奇點展開'); await wait(1300); }
          else await until(() => window.__ev.det.length > n, 5000, '引爆');
          return { hud, before, spread: spread(), hurt: es.filter((e, i) => (e.defense.shield + e.defense.armor + e.hull) < before.hp[i]).length, frozen: es.filter((e) => sw.statusEffects.peek(e)?.frozen).length };
        })()`);
        if (type === 'singularity') {
          saveShot('M5-02-singularity.png', await page.screenshot());
          if (!(t.spread < t.before.spread - 3)) throw new Error(`奇點沒有拉動敵人 ${JSON.stringify(t)}`);
          await page.waitFor(`window.__ev.det.some((d) => d.type === 'singularity')`, { timeout: 5000 });
        } else if (t.hurt < 1 || (type === 'cryo' && t.frozen < 1)) throw new Error(`${type} 沒有效果 ${JSON.stringify(t)}`);
        types.push(t.hud);
      }
      // 3. 時間緩流：真的按 X；敵人變慢、玩家速度正常；暫停時剩餘時間不動。
      const slow = await page.evaluate(`(async () => {
        ${HELP}
        sw.enemies.clear();
        sw.ai.AI_CONFIG.enabled = true;
        for (const x of [-4, 0, 4]) sw.enemies.spawn(roster('sentinel'), { x: 50 + x, y: 0, z: -12 });
        equip('overdrive', 'timeslow', []);
        o.addCharge(1);
        await wait(100);
        return { ready: o.ready, text: document.querySelector('.sw-support-overdrive').textContent };
      })()`);
      await tap('KeyX');
      const slowed = await page.evaluate(`(async () => {
        ${HELP}
        await until(() => o.active, 2000, '緩流啟動');
        const e0 = sw.enemies.time, t0 = sw.weapons.time;
        await wait(600);
        const ratio = (sw.enemies.time - e0) / (sw.weapons.time - t0);
        return { ratio, scale: o.timeScale, all: [sw.enemies.timeScale, sw.statusEffects.timeScale, sw.boss.system.timeScale, sw.encounters.encounters.timeScale, sw.targets.timeScale], slowLook: sw.renderFx.world ? sw.slowLook() : 0, hz: sw.game.loop.config.hz };
      })()`);
      saveShot('M5-02-timeslow.png', await page.screenshot());
      if (!slow.ready || Math.abs(slowed.ratio - slowed.scale) > 0.02 || slowed.scale > 0.31 || slowed.all.some((x) => x !== slowed.scale) || !(slowed.slowLook > 0.5) || slowed.hz !== 120) throw new Error(`緩流異常 ${JSON.stringify({ slow, slowed })}`);
      const paused = await page.evaluate(`(async () => {
        ${HELP}
        sw.game.pause('user');
        await wait(150);
        const a = o.remaining;
        await wait(500);
        const b = o.remaining;
        const help = document.body.innerText.includes('手雷');
        sw.menuActions.resume();
        await until(() => sw.game.mode === 'playing', 3000, '恢復');
        // 死亡：立刻還原。
        sw.health.config.invulnerable = false;
        sw.health.kill('test', 'test');
        await wait(60);
        const dead = { scale: sw.enemies.timeScale, active: o.active };
        await until(() => sw.health.alive, 15000, '重生');
        sw.health.config.invulnerable = true;
        sw.enemies.clear();
        // 緩流中重新開始訓練：還原、充能歸零。
        o.addCharge(1);
        await wait(50);
        o.activate();
        const mid = sw.enemies.timeScale;
        sw.support.reset();
        return { a, b, help, dead, mid, reset: [sw.enemies.timeScale, o.charge, g.charges], look: sw.slowLook() };
      })()`);
      if (paused.a !== paused.b || !(paused.a > 0) || paused.dead.scale !== 1 || paused.dead.active || !(paused.mid < 1) || paused.reset[0] !== 1 || paused.reset[1] !== 0 || paused.look !== 0) throw new Error(`暫停／死亡／重設異常 ${JSON.stringify(paused)}`);
      // 4. 武器超頻：不耗彈；結束後彈匣不變。
      const oc = await page.evaluate(`(async () => {
        ${HELP}
        equip('overdrive', 'overclock', []);
        sw.player.teleport({ x: 50, y: 0, z: 3 }, 0, 0);
        sw.input.view.set(0, 0);
        await wait(900);
        o.addCharge(1);
        o.activate();
        const w = sw.weapons.active;
        const ammo = w.ammo;
        let shots = 0;
        const off = sw.bus.on('weapon:fire', () => shots++);
        let n = 0;
        sw.input.setFrameSource((f) => { const k = n++ % 24; if (k < 12) f.held |= sw.actionBit.fire; if (k === 0) f.pressed |= sw.actionBit.fire; if (k === 12) f.released |= sw.actionBit.fire; return true; });
        await wait(1200);
        sw.input.setFrameSource(null);
        await wait(200);
        off?.();
        const during = w.ammo;
        o.cancel();
        await wait(100);
        return { ammo, during, after: w.ammo, shots };
      })()`);
      if (oc.shots < 3 || oc.ammo !== oc.during || oc.after !== oc.ammo) throw new Error(`超頻異常 ${JSON.stringify(oc)}`);
      // 5. 軌道打擊：預警 → 轟炸 → 擊殺各一次。
      const strike = await page.evaluate(`(async () => {
        ${HELP}
        equip('overdrive', 'orbital', []);
        sw.ai.AI_CONFIG.enabled = false;
        for (const x of [-1.5, 0, 1.5]) sw.enemies.spawn(roster('hound'), { x: 50 + x, y: 0, z: -8 });
        sw.input.view.set(0, -0.14);
        await wait(200);
        window.__ev.kills = 0;
        window.__n = sw.enemies.aliveCount;
        o.addCharge(1);
        return o.activate();
      })()`);
      await sleep(1000);
      saveShot('M5-02-orbital-warning.png', await page.screenshot());
      await sleep(700);
      saveShot('M5-02-orbital.png', await page.screenshot());
      const struck = await page.evaluate(`(async () => {
        ${HELP}
        await until(() => !o.active, 6000, '轟炸結束');
        await wait(300);
        const vis = ['.sw-support', '.sw-support-overdrive .sw-gring'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.left >= 0 && r.bottom <= innerHeight && r.width > 10; });
        const b = (s) => document.querySelector(s)?.getBoundingClientRect();
        const abil = [...document.querySelectorAll('.sw-hud-bottomLeft > *, .sw-hud-bottom-left > *')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect());
        const overlap = abil.some((x, i) => abil.some((y, j) => j > i && x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1));
        const m = sw.loot.backpack.modules;
        sw.save.flush('test');
        return { kills: window.__ev.kills, spawned: window.__n, alive: sw.enemies.aliveCount, shells: o.stats.shells, charge: o.charge, vis, overlap, uids: [m.grenade.uid, m.overdrive.uid], programs: [window.__ev.programs, sw.renderer.info.programs.length] };
      })()`);
      if (!strike || struck.shells < 8 || struck.kills < 1 || struck.kills !== struck.spawned - struck.alive || struck.charge !== 0 || struck.vis.includes(false) || struck.overlap) throw new Error(`軌道打擊異常 ${JSON.stringify(struck)}`);
      if (struck.programs[1] > struck.programs[0]) throw new Error(`著色器程式數增加 ${struck.programs.join(' → ')}`);
      // 6. 背包的新欄位與重新整理。
      await page.evaluate(`(async () => { ${HELP} sw.openInventory(); await wait(400); document.querySelector('.sw-inv-mslot[data-module="grenade"]')?.click(); await wait(250); })()`);
      saveShot('M5-02-inventory.png', quantizePng(await page.screenshot(), 256));
      const slots = await page.evaluate(`(() => { const p = document.querySelector('.sw-inv-mslot[data-module="overdrive"]').getBoundingClientRect(); const first = document.querySelector('.sw-inv-mslot').getBoundingClientRect(); return { n: document.querySelectorAll('.sw-inv-mslot').length, inside: p.bottom <= innerHeight && p.height > 10 && first.top >= 0 }; })()`);
      if (slots.n !== 5 || !slots.inside) throw new Error(`背包模組欄異常 ${JSON.stringify(slots)}`);
      await page.evaluate(`window.__swMark = 1; location.reload()`).catch(() => {});
      await sleep(400);
      await boot();
      const after = await page.evaluate(`(() => { ${HELP} const m = sw.loot.backpack.modules; const out = { uids: [m.grenade?.uid, m.overdrive?.uid], types: [g.type.id, o.type.id], charge: o.charge }; sw.save.deleteSave(); return out; })()`);
      const errs = realErrors(page);
      await page.close();
      if (JSON.stringify(after.uids) !== JSON.stringify(struck.uids) || after.types.join() !== 'singularity,orbital') throw new Error(`重新整理後 ${JSON.stringify({ after, struck })}`);
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `預覽與引爆差 ${off.toFixed(3)} m、切武器取消；電弧／冷凍／黏性／奇點有效；緩流：敵人時間 ×${slowed.ratio.toFixed(3)}（武器計時正常、120 Hz），暫停凍結、死亡與重設還原；超頻 ${oc.shots} 發彈匣不變；軌道打擊 ${struck.shells} 發、擊殺 ${struck.kills} 次各算一次；程式數 ${struck.programs.join(' → ')}；重新整理後裝備仍在`;
    });
    await scenario('music', async () => {
      // M5-06：真正的 AudioContext（headless 的虛擬輸出）。驅動遊戲事件，讀播放器的狀態與統計；聽感不在檢查範圍。
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      const locked = await page.evaluate(`({ status: window.__shardwake.audio.status, playing: window.__shardwake.music.player.playing })`);
      // 真正的按鍵事件才算使用者操作（自動播放限制）；KeyJ 沒有綁定動作。
      await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyJ', key: 'j', windowsVirtualKeyCode: 74 });
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyJ', key: 'j', windowsVirtualKeyCode: 74 });
      const r = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake, m = sw.music, p = m.player, s = p.stats;
        const out = {};
        const intensity = (v) => sw.bus.emit('encounter:intensity', { intensity: v, pressure: 0, cap: 1, phase: v > 0 ? 'build' : 'idle' });
        sw.panel.close();
        await until(() => sw.audio.status === 'running' && p.trackId === 'menu', 5000, '選單音樂');
        await wait(1500);
        out.menuNotes = s.notes;
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing' && p.trackId === 'skyCity', 8000, '生態區音樂（訓練場退回晴空市區）');
        sw.health.config.invulnerable = true;
        await wait(2500);
        intensity(0.7);
        await until(() => p.position().levels[1] > 0.5, 2000, '交戰層');
        out.duck0 = s.ducks;
        sw.audio.play('explosion');
        out.duck = { n: s.ducks - out.duck0, db: p.duckLevel() };
        await wait(6000);
        out.combatVoices = s.voices;
        intensity(0);
        await until(() => m.director.state === 'explore' && p.position().levels[1] === 0, 15000, '回到探索層');
        sw.boss.start(0);
        await until(() => p.trackId === 'boss', 4000, 'Boss 音樂');
        const v0 = p.variantName;
        const at = { x: 0, y: 0, z: 0 };
        sw.bus.emit('boss:phase', { id: 'test', phase: 0, name: '', stage: 'transition', position: at });
        await until(() => p.variantName !== v0, 4000, 'Boss 變奏');
        out.variants = [v0, p.variantName];
        sw.boss.stop();
        await until(() => p.trackId === 'skyCity', 5000, 'Boss 結束後換曲');
        sw.game.pause('user');
        await wait(600);
        out.pausedNotes = s.notes;
        await wait(1500);
        out.pausedNotes = s.notes - out.pausedNotes;
        sw.game.resume();
        await until(() => sw.game.mode === 'playing', 2000, '繼續遊玩');
        sw.settings.set('musicVolume', 0);
        await wait(600);
        const n0 = s.notes;
        await wait(1500);
        out.muted = { notes: s.notes - n0, voices: s.voices };
        sw.settings.set('musicVolume', 0.7);
        await wait(1000);
        out.resumed = s.notes - n0;
        sw.audio.setHidden(true);
        await wait(300);
        const n1 = s.notes;
        await wait(800);
        out.hidden = s.notes - n1;
        sw.audio.setHidden(false);
        await wait(1500);
        out.back = s.notes - n1;
        out.stats = { ...s };
        out.failed = m.failed;
        out.renders = [];
        for (const track of ['menu', 'hub', 'skyCity', 'coolantCore', 'forgeWorks', 'domeGarden', 'boss']) {
          const x = await sw.renderMusic(m.bank, m.config, { track, layer: track === 'boss' ? 'boss' : ['menu', 'hub'].includes(track) ? 'explore' : 'combat', variant: track === 'boss' ? 3 : 0, seconds: 30 });
          if (x) out.renders.push(x);
        }
        return out;
      })()`);
      const errs = realErrors(page);
      await page.close();
      if (locked.status !== 'locked' || locked.playing) throw new Error(`操作前就播放 ${JSON.stringify(locked)}`);
      if (r.failed || r.menuNotes < 3 || r.duck.n !== 1 || r.duck.db < 3 || r.pausedNotes < 1 || r.muted.notes !== 0 || r.muted.voices !== 0 || r.resumed < 1 || r.hidden !== 0 || r.back < 1) throw new Error(`音樂狀態異常 ${JSON.stringify(r)}`);
      const st = r.stats;
      if (st.peakNodes > 280 || st.dropped > st.notes * 0.01 || st.cpuPercent > 3) throw new Error(`排程異常 ${JSON.stringify(st)}`);
      const bad = r.renders.filter((x) => x.audioCpuPercent >= 3 || x.quietestDb < -50 || x.peakDb > 6);
      // M5-08：Firefox 沒有 OfflineAudioContext.suspend，離線量測回傳 null（其他檢查照常）。
      const renders = browserName === 'firefox' ? 0 : 7;
      if (r.renders.length !== renders || bad.length) throw new Error(`離線渲染異常 ${JSON.stringify(bad.length ? bad : r.renders)}`);
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `選單 → 晴空市區 → 交戰層 → Boss（${r.variants.join(' → ')}）→ 恢復；避讓 ${r.duck.db.toFixed(1)} dB；音量 0 與隱藏時停止；音符最多 ${st.peakVoices}、節點最多 ${st.peakNodes}、丟棄 ${st.dropped}、略過 ${st.skipped}；` +
        `排程 ${st.cpuPercent.toFixed(3)}%（單次最長 ${st.tickMaxMs.toFixed(1)} ms）；音訊 CPU ${r.renders.map((x) => `${x.track} ${x.audioCpuPercent.toFixed(2)}%`).join('、') || '（這個瀏覽器不支援離線量測）'}`;
    });
    await scenario('gamepad', async () => {
      // M5-07：假的 navigator.getGamepads。只用手把：標題開始 → 移動、轉視角、射擊 → 暫停 → 設定（頁籤、舒適預設、色盲模式）→ 背包裝備 →
      // 技能樹 → 軍需官、倉庫、按鍵配置、操作說明、存檔頁的最後一個項目都走得到且能返回 → 任務終端出發 → 任務 → 結算 → 返回錨點站；
      // 遊玩中拔除手把會暫停並切回鍵鼠。不加 #nolock：確認使用手把時不需要滑鼠鎖定。
      const page = await browser.newPage(`${server.url}#debug`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      await page.evaluate(INSTALL_PAD);
      const HELP = MISSION_WAIT + PAD_HELP;
      // 1. 標題 → 遊玩：移動、視角、射擊。
      const play = await page.evaluate(`(async () => {
        ${HELP}
        sw.save.deleteSave();
        sw.settings.reset();
        sw.panel.close();
        await wait(200);
        await press(0);
        await until(() => sw.game.mode === 'playing', 5000, '手把開始遊玩');
        sw.health.config.invulnerable = true;
        sw.ai.AI_CONFIG.lootDrops = false;
        await wait(500);
        const p0 = sw.player.position.clone(), yaw0 = sw.input.view.yaw;
        let shots = 0;
        sw.bus.on('weapon:fire', () => shots++);
        pad.axes[1] = -1; pad.axes[2] = 0.7;
        await wait(500);
        pad.axes[1] = 0; pad.axes[2] = 0;
        set(7, true); await wait(400); set(7, false); await wait(100);
        return { device: document.documentElement.dataset.swInput, moved: sw.player.position.distanceTo(p0), turned: sw.input.view.yaw - yaw0, shots, relock: sw.lockFlow.needsRelock, label: sw.bindings.labelFor('jump') };
      })()`);
      if (play.device !== 'pad' || play.moved < 1 || Math.abs(play.turned) < 0.2 || play.shots < 1 || play.relock || play.label !== 'A') throw new Error(`手把遊玩異常 ${JSON.stringify(play)}`);
      // 2. 暫停 → 設定 → 無障礙：舒適預設與色盲模式。
      const settings = await page.evaluate(`(async () => {
        ${HELP}
        await press(9);
        await until(() => menu() === 'pause', 3000, '暫停選單');
        const buttons = [...screen().querySelectorAll('button')].filter((b) => b.getClientRects().length && !b.disabled);
        const btn = buttons.find((b) => b.textContent.includes('設定'));
        btn.dataset.test = 'settings';
        await goTo('[data-test="settings"]');
        await press(0);
        await until(() => menu() === 'settings', 3000, '設定');
        for (let i = 0; i < 9 && sw.settingsScreen.currentTab !== 'accessibility'; i++) await press(5);
        await goTo('.sw-a11y-comfort');
        await press(0);
        const comfort = { ...sw.settings.value };
        await goTo('[data-key="colorBlindMode:deutan"]');
        await press(0);
        return { tab: sw.settingsScreen.currentTab, shake: comfort.screenShake, flashes: comfort.reduceFlashes, mode: sw.settings.get('colorBlindMode'), cvd: document.documentElement.dataset.swCvd, ring: sw.loot.spawner.beams.ringMaterial.uniforms.uShapes.value };
      })()`);
      saveShot('M5-07-accessibility.png', quantizePng(await page.screenshot(), 256));
      if (settings.tab !== 'accessibility' || settings.shake !== 0.2 || !settings.flashes || settings.mode !== 'deutan' || settings.cvd !== 'deutan') throw new Error(`無障礙設定異常 ${JSON.stringify(settings)}`);
      await page.evaluate(`(async () => { ${HELP} for (let i = 0; i < 9 && sw.settingsScreen.currentTab !== 'gamepad'; i++) await press(4); await wait(100); })()`);
      saveShot('M5-07-gamepad-page.png', quantizePng(await page.screenshot(), 256));
      // 3. 背包：短按 View → 選到格子 → 確定裝備 → 返回直接回到遊玩；技能樹；其他畫面。
      const screens = await page.evaluate(`(async () => {
        ${HELP}
        await press(1); await press(1);
        await until(() => sw.game.mode === 'playing', 3000, '返回遊玩');
        for (let i = 0; i < 4; i++) sw.loot.backpack.add(sw.loot.generate({ level: 5, seed: 900 + i, rarity: ['rare', 'epic', 'uncommon', 'legendary'][i] }));
        await press(8);
        await until(() => menu() === 'inventory', 3000, '背包');
        await wait(200);
        const uid = [...screen().querySelectorAll('.sw-inv-tile')].at(-1)?.dataset.uid;
        await goTo('.sw-inv-tile[data-uid="' + uid + '"]');
        const selected = a11y.navigator.current.classList.contains('is-selected');
        await press(0);
        const equipped = sw.loot.backpack.equipped.some((x) => x?.uid === uid);
        await press(1);
        await until(() => sw.game.mode === 'playing', 3000, '關閉背包');
        await press(13);
        await until(() => menu() === 'skills', 3000, '技能樹');
        await wait(100);
        await press(13); await press(15);
        const skill = a11y.navigator.current?.dataset.skill ?? a11y.navigator.current?.textContent;
        await press(1);
        await until(() => sw.game.mode === 'playing', 3000, '關閉技能樹');
        const visited = [];
        for (const id of ['vendor', 'stash']) {
          sw.hub.openScreen(id);
          await until(() => menu() === id, 3000, id);
          await wait(200);
          const all = a11y.navigator.candidates(screen());
          all.at(-1).dataset.test = 'last';
          await goTo('[data-test="last"]');
          delete all.at(-1).dataset.test;
          visited.push(id + ':' + all.length);
          await press(1);
          await until(() => sw.game.mode === 'playing', 3000, '關閉 ' + id);
        }
        await press(9);
        await until(() => menu() === 'pause', 3000, '暫停');
        for (const id of ['controls', 'help']) {
          sw.menu.open(id);
          await wait(150);
          const all = a11y.navigator.candidates(screen());
          all.at(-1).dataset.test = 'last';
          await goTo('[data-test="last"]');
          visited.push(id + ':' + all.length);
          await press(1);
          await until(() => menu() === 'pause', 3000, '返回暫停');
        }
        await press(1);
        await until(() => sw.game.mode === 'playing', 3000, '繼續');
        return { uid, selected, equipped, skill, visited };
      })()`);
      if (!screens.selected || !screens.equipped || !screens.skill) throw new Error(`介面導覽異常 ${JSON.stringify(screens)}`);
      // 4. 任務：終端出發 → 主要目標與 Boss（除錯捷徑）→ 撤離 → 結算 → 返回錨點站。
      const mission = await page.evaluate(`(async () => {
        ${HELP}
        sw.hub.openScreen('terminal');
        await until(() => menu() === 'terminal', 3000, '任務終端');
        await wait(200);
        await goTo('.sw-term-chip[data-kind="exterminate"]');
        await press(0);
        await goTo('[data-action="depart"]');
        await press(0);
        await until(() => !sw.hub.flow.busy && sw.missions.current() && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing', 60000, '抵達任務地圖');
        const run = sw.missionFlow.flow.run, objective = run.objective;
        const p0 = sw.player.position.clone();
        pad.axes[1] = -1; await wait(400); pad.axes[1] = 0;
        const moved = sw.player.position.distanceTo(p0);
        sw.missionFlow.debugCompletePrimary();
        await until(() => run.gateOpen, 3000, '閘門打開');
        const g = run.plan.arena.geometry, cp = run.plan.arena.checkpoint;
        sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, cp.yaw * Math.PI / 180, 0);
        await wait(300);
        const cx = (g.floorMin[0] + g.floorMax[0]) / 2, cz = (g.floorMin[1] + g.floorMax[1]) / 2;
        sw.player.teleport({ x: cp.pos[0] + (cx - cp.pos[0]) * 0.35, y: g.floorY + 0.1, z: cp.pos[2] + (cz - cp.pos[2]) * 0.35 }, 0, 0);
        await until(() => run.bossActive && sw.boss.system.active, 8000, 'Boss 甦醒');
        await until(() => sw.boss.system.boss.state === 'fight', 20000, 'Boss 開場結束');
        sw.boss.killBoss();
        await until(() => run.stageKind === 'extract' && sw.missionFlow.flow.state === 'extract', 15000, '撤離階段');
        const e = run.plan.extract;
        sw.player.teleport({ x: e[0], y: e[1] + 0.1, z: e[2] }, 0, 0);
        await until(() => menu() === 'debrief', 15000, '結算');
        await wait(300);
        await press(1);
        const still = menu() === 'debrief';
        await goTo('.sw-debrief-hub');
        await press(0);
        await until(() => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.game.mode === 'playing', 60000, '回到錨點站');
        return { objective, moved, still };
      })()`);
      if (mission.objective !== 'exterminate' || mission.moved < 0.5 || !mission.still) throw new Error(`手把任務異常 ${JSON.stringify(mission)}`);
      // 4b. M5-03 的介面只用手把：工坊（選項重畫後焦點不跳走、兩段確認）→ 每週挑戰走得到 → 深潛第 1 層 → 結算選「繼續下潛」→ 第 2 層換生態區。
      const endgame = await page.evaluate(`(async () => {
        ${HELP}
        sw.endgame.progress.unlock(4);
        sw.loot.backpack.addCredits(50000);
        sw.loot.backpack.addShards(2000);
        const it = sw.loot.generate({ level: 9, seed: 77, rarity: 'epic' });
        sw.loot.backpack.add(it);
        sw.hub.openScreen('workshop');
        await until(() => menu() === 'workshop', 3000, '工坊');
        await wait(200);
        await goTo('.sw-inv-tile[data-uid="' + it.uid + '"]');
        if (!a11y.navigator.current.classList.contains('is-selected')) await press(0);
        await until(() => screen().querySelector('.sw-ws-choice[data-choice="1"]'), 2000, '工坊選項');
        await goTo('.sw-ws-choice[data-choice="1"]');
        await press(0);
        await wait(150);
        const kept = a11y.navigator.current?.dataset.choice === '1' && a11y.navigator.current.getAttribute('aria-checked') === 'true' && a11y.navigator.current.isConnected;
        await goTo('.sw-ws-go');
        await press(0);
        const armed = (sw.loot.inventory.find(it.uid).crafts ?? 0) === 0;
        await press(0);
        await wait(100);
        const crafts = sw.loot.inventory.find(it.uid).crafts;
        await press(5);
        await wait(100);
        const tab = document.querySelector('.sw-ws-panel [role="tab"][aria-selected="true"]').textContent;
        const marks = [...document.querySelectorAll('.sw-workshop .sw-inv-tile')].every((e) => e.querySelector('.sw-rmark')?.dataset.rarity === e.dataset.rarity && e.querySelector('.sw-inv-tile-r').textContent);
        return { kept, armed, crafts, tab, marks, cvd: document.documentElement.dataset.swCvd };
      })()`);
      saveShot('M5-07-workshop.png', quantizePng(await page.screenshot(), 256));
      if (!endgame.kept || !endgame.armed || endgame.crafts !== 1 || !endgame.marks || endgame.cvd !== 'deutan') throw new Error(`手把工坊異常 ${JSON.stringify(endgame)}`);
      const delve = await page.evaluate(`(async () => {
        ${HELP}
        await press(1);
        await until(() => sw.game.mode === 'playing', 3000, '關閉工坊');
        sw.hub.openScreen('terminal');
        await until(() => menu() === 'terminal', 3000, '任務終端');
        await wait(200);
        await goTo('.sw-term-weekly');
        await goTo('.sw-term-delve');
        const note = document.querySelector('.sw-term-delve-note').textContent;
        await press(0);
        const arrived = () => !sw.hub.flow.busy && sw.missions.current() && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing';
        await until(arrived, 60000, '深潛第 1 層');
        const run = sw.missionFlow.flow.run, first = sw.missions.current().biome;
        if (!run.gateOpen) sw.missionFlow.debugCompletePrimary();
        await until(() => run.gateOpen, 5000, '閘門打開');
        const g = run.plan.arena.geometry, cp = run.plan.arena.checkpoint;
        sw.player.teleport({ x: cp.pos[0], y: cp.pos[1], z: cp.pos[2] }, 0, 0);
        await wait(300);
        sw.player.teleport({ x: cp.pos[0] + (g.center[0] - cp.pos[0]) * 0.35, y: g.floorY + 0.1, z: cp.pos[2] + (g.center[1] - cp.pos[2]) * 0.35 }, 0, 0);
        await until(() => run.bossActive && sw.boss.system.boss.state === 'fight', 25000, 'Boss 開場結束');
        sw.boss.killBoss();
        await until(() => sw.missionFlow.flow.state === 'extract', 15000, '撤離階段');
        const e = run.plan.extract;
        sw.player.teleport({ x: e[0], y: e[1] + 0.1, z: e[2] }, 0, 0);
        await until(() => menu() === 'debrief', 15000, '結算');
        await wait(300);
        const next = document.querySelector('.sw-debrief-endgame').textContent;
        await goTo('.sw-debrief-continue');
        await press(0);
        await until(() => arrived() && sw.endgame.delve.current?.layer === 2, 60000, '深潛第 2 層');
        await wait(300);
        const second = sw.missions.current().biome;
        const label = (id) => ({ skyCity: ['晴空市區', '守門者'], coolantCore: ['冷卻核心', '霜脈'], forgeWorks: ['熔爐工區', '鑄核巨像'], domeGarden: ['穹頂花園', '萌芽主機'] })[id];
        const out = { first, second, note: note.includes(label(first)[0]), next: label(second).every((x) => next.includes(x)), boss: sw.boss.def.id };
        sw.missionFlow.toHub();
        await until(() => !sw.hub.flow.busy && sw.levels.current.id === 'anchor-station' && sw.game.mode === 'playing', 60000, '回到錨點站');
        return out;
      })()`);
      if (delve.first === delve.second || !delve.note || !delve.next) throw new Error(`手把深潛異常 ${JSON.stringify(delve)}`);
      // 5. 遊玩中拔除手把。
      const unplug = await page.evaluate(`(async () => {
        ${HELP}
        await wait(300);
        set(7, true); await wait(100);
        window.__pads = [null];
        await until(() => sw.game.mode === 'paused', 3000, '拔除後暫停');
        await wait(100);
        const out = { menu: menu(), device: document.documentElement.dataset.swInput, focus: !!document.querySelector('.sw-pad-focus'), label: sw.bindings.labelFor('jump') };
        sw.settings.reset();
        sw.save.deleteSave();
        return { ...out, cvd: document.documentElement.dataset.swCvd ?? null };
      })()`);
      const errs = realErrors(page);
      await page.close();
      if (unplug.menu !== 'pause' || unplug.device !== 'kbm' || unplug.focus || unplug.label === 'A' || unplug.cvd !== null) throw new Error(`拔除手把後異常 ${JSON.stringify(unplug)}`);
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `只用手把：移動 ${play.moved.toFixed(1)} m、射擊 ${play.shots} 發；設定、背包裝備、技能樹、${screens.visited.join('、')} 都走得到；任務出發 → 結算 → 錨點站；工坊重鑄、深潛 ${delve.first} → ${delve.second}；拔除後暫停並切回鍵鼠`;
    });
    await scenario('endgame', async () => {
      // M5-03：難度解鎖 → 深潛兩層撤離 → 工坊三種操作 → 重新整理後保留（內容在 lib/endgame-check.mjs）。
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      try {
        return await endgameScenario({ page, bootState, realErrors, sleep, shot: async (name) => saveShot(name, quantizePng(await page.screenshot(), 256)) });
      } finally {
        await page.close();
      }
    });
    await scenario('upgrade', () =>
      upgradeScenario({ newPage: (path) => browser.newPage(`${server.url}${path}`), bootState, realErrors, shot: async (name, page) => saveShot(name, quantizePng(await page.screenshot(), 256)) }),
    );
    await scenario('refresh', async () => {
      // M4-05：任務中重新整理 → 回到錨點站，已拾取的物品保留、沒有完成獎勵、任務紀錄不變、存檔沒有進行中的任務狀態。
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      const before = await page.evaluate(`(async () => {
        ${MISSION_WAIT}
        const sw = window.__shardwake;
        sw.save.deleteSave();
        sw.panel.close();
        sw.menuActions.start();
        await until(() => sw.game.mode === 'playing', 5000, '開始遊玩');
        sw.health.config.invulnerable = true;
        sw.hub.openScreen('terminal');
        await until(() => document.documentElement.dataset.swMenu === 'terminal', 3000, '任務終端');
        document.querySelector('.sw-term-chip[data-kind="cores"]').click();
        document.querySelector('[data-action="depart"]').click();
        await until(() => !sw.hub.flow.busy && sw.missions.current() && sw.missionFlow.flow.state === 'active' && sw.game.mode === 'playing', 60000, '抵達任務地圖');
        const run = sw.missionFlow.flow.run;
        // 任務中：拾取武器、撿晶幣、拿一顆晶核（攜帶減速）。
        const item = sw.loot.generate({ level: 7, seed: 4242, rarity: 'epic' });
        sw.loot.takeWeapon(item, false);
        sw.loot.backpack.addCredits(321);
        const core = run.cores[0];
        sw.missionFlow.flow.pickCore(core.id);
        await wait(200);

        sw.save.flush('test');
        const m = sw.missionFlow.progress;
        return { uid: item.uid, credits: sw.loot.backpack.credits, count: sw.loot.backpack.count, completed: m.completed, failed: m.failed, abandoned: m.abandoned, xp: m.xp, returns: sw.hub.missionReturns(),
          hash: location.hash, carried: run.carried, seed: run.mission.seedText };
      })()`);
      if (before.hash !== '#debug&nolock' || before.carried !== 1) throw new Error(`任務中狀態異常 ${JSON.stringify(before)}`);
      await page.evaluate(`location.reload()`).catch(() => {});
      await sleep(500);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`重新整理後啟動失敗：${realErrors(page).join('；')}`);
      const after = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        const m = sw.missionFlow.progress;
        const saved = JSON.parse(localStorage.getItem('shardwake:save:v1') ?? 'null');
        const activeKey = 'shardwake:mission-active:v1';
        if (sessionStorage.getItem(activeKey) !== '1') throw new Error('未保存任務中斷標記');
        sw.menuActions.start();
        if (sessionStorage.getItem(activeKey) !== null) throw new Error('重開後仍有中斷標記');
        return { level: sw.levels.current.id, state: sw.missionFlow.flow.state, has: sw.loot.backpack.items.some((i) => i.uid === ${JSON.stringify(before.uid)}),
          credits: sw.loot.backpack.credits, count: sw.loot.backpack.count, completed: m.completed, failed: m.failed, abandoned: m.abandoned, xp: m.xp, returns: sw.hub.missionReturns(),
          missionKeys: saved?.missions ? Object.keys(saved.missions).sort() : null, gravity: sw.player.gravityScale };
      })()`);
      await page.close();
      const keys = ['abandoned', 'bestTime', 'completed', 'credits', 'failed', 'seed', 'seedState', 'selection', 'xp'];
      if (after.level !== 'anchor-station' || after.state !== 'idle' || !after.has || after.credits !== before.credits || after.count !== before.count) throw new Error(`重新整理後物品不一致 ${JSON.stringify({ before, after })}`);
      if (after.completed !== before.completed || after.failed !== before.failed || after.abandoned !== before.abandoned || after.xp !== before.xp || after.returns !== before.returns) throw new Error(`重新整理後出現了任務獎勵或紀錄 ${JSON.stringify({ before, after })}`);
      if (!after.missionKeys || after.missionKeys.some((k) => !keys.includes(k) && k !== 'last')) throw new Error(`存檔 missions 有未預期的欄位 ${JSON.stringify(after.missionKeys)}`);
      return `任務 ${before.seed}（回收晶核）中拾取史詩武器、+321 晶幣、攜帶 1 顆晶核 → 重新整理：回到錨點站、背包 ${after.count} 件與晶幣 ${after.credits} 一致、任務紀錄與返回次數不變、存檔 missions 欄位 ${after.missionKeys.join('／')}`;
    });

    await scenario('cover', async () => {
      const page = await browser.newPage(`${server.url}#cover`);
      await page.waitFor(`document.documentElement.dataset.swCover === 'ready'`, { timeout: 90000 });
      const r = await page.evaluate(`(async () => {
        const btn = document.querySelector('.sw-cover-download');
        const hud = document.querySelector('.sw-hud');
        const menu = document.documentElement.dataset.swMenu ?? null;
        const url = await window.__shardwakeCover.capture();
        const img = new Image();
        await new Promise((res) => { img.onload = res; img.src = url; });
        return { button: btn?.textContent ?? null, hudHidden: hud?.hidden ?? null, menu, size: [img.width, img.height], bytes: Math.round(url.length * 0.75) };
      })()`);
      const errs = realErrors(page);
      await page.close();
      if (r.button !== '下載封面' || r.hudHidden !== true || r.size.join('x') !== '800x500' || r.bytes > 5 * 1024 * 1024) throw new Error(JSON.stringify(r));
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `按鈕「${r.button}」、HUD 隱藏、${r.size.join(' × ')}、約 ${(r.bytes / 1024).toFixed(0)} KiB`;
    });

    await scenario('vfx', async () => {
      const page = await browser.newPage(`${server.url}game.json`);
      const snapshot = `JSON.stringify(Object.entries(localStorage).sort())`;
      await page.evaluate(`(localStorage.setItem('shardwake:settings:v1', JSON.stringify({ version: 1, values: { hudScale: 1.1 } })), true)`);
      const before = await page.evaluate(snapshot);
      await page.send('Page.navigate', { url: `${server.url}index.html#vfx=grenade.arc` });
      await page.waitFor(`!!window.__shardwakeVfx && document.documentElement.dataset.swBoot === 'ready' && __shardwakeVfx.state().effect.id === 'grenade.arc'`, { timeout: 90000 });
      const press = async (code) => {
        for (const type of ['rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, code, key: code });
        await sleep(150);
      };
      const state = `(() => { const s = __shardwakeVfx.state(); return { id: s.effect.id, back: s.backdrop, look: s.look, filter: document.querySelector('canvas').style.filter }; })()`;
      const seen = [];
      for (const code of ['ArrowRight', 'Digit3', 'KeyB', 'KeyL', 'KeyG', 'KeyG', 'KeyC']) {
        await press(code);
        seen.push(await page.evaluate(state));
      }
      if (shotsDir) saveShot('M7-01-stage.png', await page.screenshot());
      await page.evaluate(`__shardwakeVfx.play('boss.frostVein.permafrost').then(() => (__shardwakeVfx.stopAt(2), true))`);
      const arcs = await page.evaluate(`__shardwakeVfx.state().look`);
      await page.evaluate(`__shardwakeVfx.play('hazard.press').then(() => true)`);
      const errs = realErrors(page);
      const during = await page.evaluate(snapshot);
      const [next, frozen, back, look, gray, off, cvd] = seen;
      if (next.id !== 'grenade.cryo' || frozen.id !== 'grenade.cryo' || back.back !== '暗鋼牆' || look.look !== 'coolantCore' || !gray.filter.includes('gray') || off.filter !== '' || !cvd.filter.includes('protan') || arcs !== 'coolantCore') throw new Error(JSON.stringify({ seen, arcs }));
      await page.evaluate(`(window.__old = true, true)`);
      await press('Escape');
      await page.waitFor(`!window.__old && document.documentElement.dataset.swBoot === 'ready'`, { timeout: 90000 });
      const left = await page.evaluate(`({ hash: location.hash, stage: !!window.__shardwakeVfx })`);
      const after = await page.evaluate(snapshot);
      errs.push(...realErrors(page));
      await page.close();
      if (left.hash !== '' || left.stage) throw new Error(JSON.stringify(left));
      if (during !== before) throw new Error(`展示台改動了儲存：${before} → ${during}`);
      const kept = JSON.parse(JSON.parse(after).find(([k]) => k === 'shardwake:settings:v1')?.[1] ?? 'null');
      if (kept?.values?.hudScale !== 1.1 || kept.values.colorBlindMode === 'protan') throw new Error(`離開後設定改變：${after}`);
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `換特效、時間點、背景、色調檔、灰階與色盲模擬、Boss 場地都可用；離開後照常開機，儲存內容不變`;
    });

    // M7-06：特效工具箱——播放不增加著色器程式、換關卡全部回收、展示台的操作列。
    await scenario('vfxkit', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      await page.waitFor(`__shardwake.vfx.textures.ready`, { timeout: 90000 });
      const r = await page.evaluate(`(async () => {
        const sw = __shardwake;
        const { vfx } = sw;
        sw.panel.close();
        sw.game.start();
        const frames = (n) => new Promise((done) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : done()); f(); });
        const playAll = () => vfx.list().map((r, i) => vfx.play(r.id, { pos: { x: sw.player.position.x + i * 9 - 9, y: sw.player.position.y, z: sw.player.position.z - 9 }, radius: 4 }));
        const used = () => Object.values(vfx.usage()).reduce((a, b) => a + b, 0);
        const programs = () => sw.renderer.info.programs.length;
        await frames(20);
        const before = programs();
        const handles = playAll();
        await frames(90);
        const playing = { programs: programs(), used: used(), calls: sw.renderer.info.render.calls };
        for (const h of handles) h.stop();
        const laps = [];
        for (let n = 0; n < 20; n++) {
          const hs = playAll();
          await frames(45);
          const live = used();
          await sw.hub.travel(n % 2 ? 'hub' : 'training');
          laps.push({ live, left: used(), alive: hs.filter((h) => h.alive).length, programs: programs(), textures: sw.renderer.info.memory.textures });
        }
        return { before, playing, laps, active: vfx.active };
      })()`);
      const errs = realErrors(page);
      await page.close();
      if (r.playing.programs !== r.before || r.playing.used < 50) throw new Error(`播放時的著色器程式 ${r.before} → ${r.playing.programs}、實例 ${r.playing.used}`);
      if (r.laps.some((l) => l.live < 50 || l.left !== 0 || l.alive !== 0)) throw new Error(`換關後沒有全部釋放：${JSON.stringify(r.laps)}`);
      // 第二圈起與最後一圈相同（同一個關卡互相比較）。
      if (r.laps[19].programs !== r.laps[3].programs || r.laps[19].textures > r.laps[3].textures) throw new Error(`換關 20 次：著色器 ${r.laps[3].programs} → ${r.laps[19].programs}、貼圖 ${r.laps[3].textures} → ${r.laps[19].textures}`);
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);

      // 展示台：時間軸、放慢、圖層開關、壓力測試。
      const stage = await browser.newPage(`${server.url}#debug&vfx=demo.shatter`);
      await stage.waitFor(`!!window.__shardwakeVfx && ${bootState} === 'ready' && __shardwakeVfx.state().effect.id === 'demo.shatter' && __shardwake.vfx.textures.ready`, { timeout: 90000 });
      const s = await stage.evaluate(`(async () => {
        const st = __shardwakeVfx;
        const { vfx, game } = __shardwake;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        st.seek(0.9);
        const at = [st.elapsed, vfx.usage().shard, game.loop.timeScale];
        st.seek(0.3);
        const back = [st.elapsed, vfx.usage().shard];
        const box = [...document.querySelectorAll('label')].find((l) => l.textContent.includes('碎片')).querySelector('input');
        box.click();
        st.seek(0.9);
        const hidden = !vfx.pools.shard.back.mesh.visible;
        box.click();
        st.restart();
        st.toggleSlow();
        const slow = game.loop.timeScale;
        st.toggleSlow();
        st.setStress(20);
        await wait(2500);
        const stress = { active: st.stressing.active, cost: vfx.director.cost, cpu: vfx.stats.cpuMs };
        const text = document.body.innerText.includes('壓力測試 ');
        st.setStress(0);
        return { at, back, hidden, slow, stress, text };
      })()`);
      if (shotsDir) saveShot('M7-06-stage-ui.png', await stage.screenshot());
      const errs2 = realErrors(stage);
      await stage.close();
      if (Math.abs(s.at[0] - 0.9) > 0.03 || s.at[1] < 20 || s.at[2] !== 0 || Math.abs(s.back[0] - 0.3) > 0.03 || s.back[1] !== 0 || !s.hidden || s.slow !== 0.1 || s.stress.active < 15 || !s.text) throw new Error(JSON.stringify(s));
      if (errs2.length) throw new Error(`主控台錯誤：${errs2.join('；')}`);
      return `播放中著色器 ${r.before}（不變）、實例 ${r.playing.used}；換關 20 次每次釋放到 0；時間軸、圖層開關、慢動作可用；壓力測試 ${s.stress.active} 個、CPU ${s.stress.cpu.toFixed(2)} ms`;
    });

    // M7-02：極致畫質與解析度。
    await scenario('ultra', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      const size = (width, height, deviceScaleFactor) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
      const settle = async () => {
        await sleep(200);
        await page.evaluate(`__shardwake.library.whenReady().then(() => __shardwake.warmup('測試')).then(() => true)`);
      };
      await page.evaluate(`(__shardwake.panel.close(), __shardwake.game.start(), true)`);
      const state = `(() => { const sw = __shardwake; const c = sw.renderer.domElement; const i = sw.renderer.info; return { draw: sw.viewport.drawSize, canvas: [c.width, c.height], programs: i.programs.length, textures: i.memory.textures, geometries: i.memory.geometries, shadow: sw.lighting.sun.shadow.mapSize.x, within: sw.library.stats().withinBudget, off: sw.postfx.offscreen([sw.lighting.sun.shadow.map]) }; })()`;
      // 1. 四個畫質輪兩圈再回到高：第二圈的著色器程式數與第一圈相同。
      await size(1280, 720, 1.5);
      const laps = [];
      for (let lap = 0; lap < 2; lap++) {
        for (const q of ['low', 'medium', 'high', 'ultra', 'high']) {
          await page.evaluate(`(__shardwake.settings.set('quality', '${q}'), true)`);
          await settle();
          laps.push({ q, ...(await page.evaluate(state)) });
        }
      }
      for (const s of laps) {
        const want = s.q === 'low' ? 0.67 : s.q === 'medium' ? 0.85 : s.q === 'ultra' ? 1.5 : 1;
        if (Math.abs(s.canvas[0] - 1280 * want) > 1 || s.canvas[0] !== s.draw.width || s.canvas[1] !== s.draw.height) throw new Error(`${s.q} 的繪製尺寸 ${s.canvas}，預期寬 ${1280 * want}`);
        if (!s.within) throw new Error(`${s.q} 的程序貼圖超出預算`);
      }
      if (laps[3].shadow !== 4096 || laps[4].shadow !== 2048) throw new Error(`陰影貼圖 ${laps[3].shadow}／${laps[4].shadow}`);
      const programs = laps.map((s) => s.programs);
      if (programs[9] !== programs[4] || programs[8] !== programs[3]) throw new Error(`著色器程式數沒有回到第一圈的值：${programs}`);
      if (laps[9].textures !== laps[4].textures) throw new Error(`GPU 貼圖數 ${laps[4].textures} → ${laps[9].textures}`);
      // 2. 原生解析度：各種像素比都畫滿實體像素。
      await page.evaluate(`(__shardwake.settings.update({ quality: 'high', resolution: 'native' }), true)`);
      const native = [];
      for (const dpr of [1, 1.25, 1.5, 2]) {
        await size(Math.round(1920 / dpr), Math.round(1080 / dpr), dpr);
        await sleep(300);
        const { canvas } = await page.evaluate(state);
        if (Math.abs(canvas[0] - 1920) > 1 || Math.abs(canvas[1] - 1080) > 1) throw new Error(`像素比 ${dpr}：畫布 ${canvas}`);
        native.push(`${dpr}→${canvas.join('×')}`);
      }
      // 3. 極致 4K 的離屏緩衝總量。
      await page.evaluate(`(__shardwake.settings.update({ quality: 'ultra', resolution: 'auto' }), true)`);
      await size(1920, 1080, 2);
      await settle();
      const k4 = await page.evaluate(state);
      if (k4.canvas[0] !== 3840 || !k4.off.withinBudget) throw new Error(`4K：${JSON.stringify(k4)}`);
      if (shotsDir) saveShot('M7-02-ultra-4k.png', await page.screenshot());
      // 4. 設定頁：實際繪製尺寸。
      await page.evaluate(`(__shardwake.game.pause('user'), __shardwake.menu.open('settings'), __shardwake.settingsScreen.showPage('display'), true)`);
      await sleep(300);
      const text = await page.evaluate(`document.querySelector('.sw-set-drawsize')?.textContent ?? ''`);
      if (!/3840 × 2160.*3840 × 2160/.test(text)) throw new Error(`繪製尺寸文字：${text}`);
      await size(1280, 720, 1);
      await sleep(300);
      if (shotsDir) saveShot('M7-02-settings.png', await page.screenshot());
      await page.evaluate(`(__shardwake.game.resume(), true)`);
      // 5. 極致下切換關卡：GPU 貼圖與幾何回到基準。每次約 7 秒（2048 px 貼圖重新生成），平常切換 6 次；--ultra-travels 24 = 完整的 20 次以上。
      const travels = Math.max(6, Number(opt('ultra-travels', 6)));
      const mem = await page.evaluate(`(async () => {
        const sw = __shardwake;
        const i = sw.renderer.info.memory;
        const out = [];
        for (let n = 0; n < ${travels}; n++) {
          await sw.hub.travel(n % 2 ? 'hub' : 'training');
          if (n % 2) out.push([i.textures, i.geometries]);
        }
        return out;
      })()`);
      const [base, last] = [mem[1], mem.at(-1)];
      if (last[0] !== base[0] || last[1] > base[1]) throw new Error(`切換 ${travels} 次後 GPU 貼圖／幾何 ${base} → ${last}`);
      // 同一個瀏覽器設定檔的下一個情境用預設畫質。
      await page.evaluate(`(__shardwake.settings.reset(['quality', 'resolution']), true)`);
      const errs = realErrors(page);
      await page.close();
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `著色器 ${programs.join('、')}；原生 ${native.join('、')}；4K 離屏緩衝 ${k4.off.mib.toFixed(0)} MiB；切換 ${travels} 次貼圖／幾何 ${base} → ${last}`;
    });

    // M7-02：遊戲內效能測試（縮短版）。
    await scenario('benchmark', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock`);
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      const store = `JSON.stringify(Object.entries(localStorage).filter(([k]) => k.startsWith('shardwake:')).sort())`;
      const live = `(() => { const sw = __shardwake; const b = sw.loot.backpack; return JSON.stringify({ items: b.items.length, equipped: b.equipped, credits: b.credits, shards: b.shards, slots: sw.weapons.slots.map((w) => w?.def.id ?? null), ammo: sw.ammoPools.amounts, level: sw.progression.progression.level, bosses: JSON.parse(sw.save.snapshotJson()).bosses }); })()`;
      await page.evaluate(`(() => {
        const sw = __shardwake;
        sw.panel.close();
        sw.game.start();
        for (let i = 0; i < 3; i++) sw.loot.takeWeapon(sw.loot.generate({ level: 8, seed: 40 + i }), true);
        sw.loot.backpack.addCredits?.(500);
        sw.ammoPools.amounts.heavy = 3;
        Object.assign(sw.benchmark.config, { warm: 0.5, record: 1.2, sync: 0.5 });
        return true;
      })()`);
      await sleep(1500);
      await page.evaluate(`(__shardwake.player.teleport({ x: 2, y: 0, z: 10 }, 0.5, 0), true)`);
      await sleep(400);
      await page.evaluate(`(__shardwake.game.pause('user'), __shardwake.save.save('test'), true)`);
      const before = { store: await page.evaluate(store), live: await page.evaluate(live), pos: await page.evaluate(`[__shardwake.player.position.x, __shardwake.player.position.z]`) };
      const openPage = `(__shardwake.menu.open('settings'), __shardwake.settingsScreen.showPage('display'), true)`;
      const startBtn = `[...document.querySelectorAll('.sw-set-row[data-key="benchmark"] button')].find((b) => b.textContent === '開始測試')`;
      const same = async (what) => {
        await page.evaluate(`(__shardwake.save.flush('test'), true)`);
        const now = { store: await page.evaluate(store), live: await page.evaluate(live) };
        if (now.live !== before.live) throw new Error(`${what}後進度改變：${before.live} → ${now.live}`);
        if (now.store !== before.store) throw new Error(`${what}後儲存內容改變`);
        const s = await page.evaluate(`(() => { const sw = __shardwake; return { here: sw.hub.flow.here, mode: sw.game.mode, invulnerable: sw.health.config.invulnerable, immortal: sw.boss.system.config.immortal, source: sw.input.hasFrameSource, suspended: sw.save.suspended, enemies: sw.enemies.count, pos: [sw.player.position.x, sw.player.position.z] }; })()`);
        if (s.here !== 'hub' || s.mode !== 'paused' || s.invulnerable || s.immortal || s.source || s.suspended || s.enemies) throw new Error(`${what}後沒有還原：${JSON.stringify(s)}`);
        if (Math.hypot(s.pos[0] - before.pos[0], s.pos[1] - before.pos[1]) > 0.1) throw new Error(`${what}後玩家位置 ${s.pos}，原本 ${before.pos}`);
      };
      // 1. 從設定頁按「開始測試」跑完五個場景。
      await page.evaluate(openPage);
      await sleep(200);
      await page.evaluate(`(${startBtn}.click(), true)`);
      const shots = {};
      for (;;) {
        const s = await page.evaluate(`({ active: __shardwake.benchmark.active, title: document.querySelector('.sw-bench-bar strong').textContent, status: document.querySelector('.sw-bench-bar .sw-num').textContent })`);
        if (!s.active) break;
        if (shotsDir && s.status.includes('量測中') && !shots[s.title]) {
          shots[s.title] = true;
          saveShot(`M7-02-bench-${Object.keys(shots).length}.png`, await page.screenshot());
        }
        await sleep(100);
      }
      await sleep(400);
      const r = await page.evaluate(`({ r: __shardwake.benchmark.view.result, notice: __shardwake.benchmark.view.notice, menu: document.documentElement.dataset.swMenu, rows: document.querySelectorAll('.sw-bench-table tbody tr').length, text: document.querySelector('.sw-bench-text')?.value ?? '' })`);
      if (!r.r || r.r.scenes.length !== 5 || r.menu !== 'benchmark' || r.rows !== 5) throw new Error(`沒有結果：${JSON.stringify(r)}`);
      for (const s of r.r.scenes) if (!(s.interval.n > 20 && s.cpu.mean > 0 && (s.gpu ?? s.sync)?.mean > 0)) throw new Error(`${s.name}：${JSON.stringify(s)}`);
      if (!r.text.startsWith('SHARDWAKE 效能測試') || r.text.split('\n').length < 9) throw new Error(r.text);
      if (shotsDir) saveShot('M7-02-benchmark.png', await page.screenshot());
      await same('測試');
      // 2. 中途按 Esc 取消。
      await page.evaluate(`(__shardwake.benchmark.view.start(), true)`);
      await page.waitFor(`document.querySelector('.sw-bench-bar .sw-num').textContent.includes('量測中')`, { timeout: 30000 });
      await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'Escape', key: 'Escape' });
      await page.waitFor(`!__shardwake.benchmark.active`, { timeout: 30000 });
      await sleep(300);
      const notice = await page.evaluate(`document.querySelector('.sw-set-row[data-key="benchmark"] .sw-set-hint').textContent`);
      if (!notice.includes('取消')) throw new Error(`取消後的說明：${notice}`);
      await same('取消');
      // 3. 不在錨點站：按鈕停用並寫明原因。
      await page.evaluate(`__shardwake.hub.travel('training').then(() => true)`);
      await page.evaluate(openPage);
      await sleep(300);
      const away = await page.evaluate(`({ off: ${startBtn}.disabled, why: document.querySelector('.sw-set-row[data-key="benchmark"] .sw-set-hint').textContent })`);
      if (!away.off || !away.why.includes('錨點站')) throw new Error(JSON.stringify(away));
      const errs = realErrors(page);
      await page.close();
      // 4. 瀏覽器沒有 GPU 計時器：改用同步量測，結果仍完整。
      const p2 = await browser.newPage('about:blank');
      await p2.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `{ const get = WebGL2RenderingContext.prototype.getExtension; WebGL2RenderingContext.prototype.getExtension = function (n) { return n.startsWith('EXT_disjoint') ? null : get.call(this, n); }; }`,
      });
      await p2.send('Page.navigate', { url: `${server.url}#debug&nolock` });
      await p2.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      const sync = await p2.evaluate(`(__shardwake.panel.close(), __shardwake.benchmark.run({ warm: 0.3, record: 0.8, sync: 0.6 }, __shardwake.benchmark.scenes.slice(0, 1)).then((o) => ({ ok: o.ok, s: o.result?.scenes[0], text: document.querySelector('.sw-bench-text')?.value ?? '', mode: __shardwake.game.mode })))`);
      if (!sync.ok || sync.s.gpu !== null || !(sync.s.sync.mean > 0) || !sync.text.includes('同步量測') || sync.mode !== 'title') throw new Error(`同步量測：${JSON.stringify(sync)}`);
      errs.push(...realErrors(p2));
      await p2.close();
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `五個場景 GPU ${r.r.scenes.map((s) => (s.gpu ? s.gpu.mean.toFixed(1) : '—')).join('、')} ms；取消、錨點站外停用、同步量測都正常；存檔與進度不變`;
    });

    await scenario('demo', async () => {
      const page = await browser.newPage(`${server.url}#demo`);
      await page.waitFor(`['done','failed'].includes(document.documentElement.dataset.swDemo)`, { timeout: 120000 });
      const r = await page.evaluate(`({ state: document.documentElement.dataset.swDemo, combo: document.documentElement.dataset.swDemoCombo, err: document.documentElement.dataset.swDemoError })`);
      const errs = realErrors(page);
      await page.close();
      if (r.state !== 'done' || r.combo !== 'ok') throw new Error(JSON.stringify(r));
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `連招完成、終點差 ${r.err} mm`;
    });

    await scenario('nostorage', async () => {
      const page = await browser.newPage('about:blank');
      await page.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('儲存已停用（測試）', 'SecurityError'); } });`,
      });
      await page.send('Page.navigate', { url: `${server.url}#debug&nolock&training` });
      await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
      if ((await page.evaluate(bootState)) !== 'ready') throw new Error(`啟動失敗：${realErrors(page).join('；')}`);
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start()`);
      await page.waitFor(`window.__shardwake.game.mode === 'playing'`, { timeout: 5000 });
      const persistent = await page.evaluate(`window.__shardwake.storage.isPersistent`);
      await page.evaluate(`window.__shardwake.settings.set('sensitivity', 1.7)`);
      const kept = await page.evaluate(`window.__shardwake.settings.get('sensitivity')`);
      // 存檔（M2-04）：狀態 memory，拾取、存檔、匯出照常，選單與設定頁提示「目前無法存檔」。
      const save = await page.evaluate(`(() => {
        const sw = window.__shardwake;
        const took = sw.loot.takeWeapon(sw.loot.generate({ level: 5, seed: 77 }), false);
        const r = sw.save.save('test');
        const exported = sw.save.exportString().length;
        sw.game.pause('user');
        sw.menu.open('settings');
        sw.settingsScreen.showPage('save');
        return { took, ok: r.ok, persistent: r.persistent, kind: sw.save.status.kind, exported, count: sw.loot.backpack.count };
      })()`);
      await sleep(400);
      const saveText = await page.evaluate(`window.__shardwake.savePage.statusText`);
      const errs = realErrors(page);
      await page.close();
      if (persistent !== false || kept !== 1.7) throw new Error(`persistent=${persistent} sensitivity=${kept}`);
      if (!save.took || !save.ok || save.persistent || save.kind !== 'memory' || save.exported < 20 || save.count !== 1 || !saveText.startsWith('目前無法存檔'))
        throw new Error(`存檔：${JSON.stringify(save)}「${saveText}」`);
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return '退回記憶體儲存，可遊玩；存檔狀態「目前無法存檔」，拾取與匯出照常';
    });

    await scenario('contextlost', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`${bootState} === 'ready'`, { timeout: 90000 });
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.menuActions.start(); window.__captures = window.__shardwake.renderFx.stats.captures; window.__lose = window.__shardwake.renderer.getContext().getExtension('WEBGL_lose_context'); window.__lose.loseContext();`);
      await page.waitFor(`document.documentElement.dataset.swError === 'contextLost'`, { timeout: 5000 });
      const lost = await page.evaluate(`({ mode: window.__shardwake.game.mode, title: document.querySelector('.sw-error-title').textContent, visible: !document.querySelector('.sw-error').hidden })`);
      await sleep(500);
      saveShot('M1-16-error-context-lost.png', await page.screenshot());
      await page.evaluate(`window.__lose.restoreContext()`);
      await page.waitFor(`document.documentElement.dataset.swContext === 'restored' && !document.documentElement.dataset.swError`, { timeout: 10000 });
      await sleep(1500);
      const after = await page.evaluate(`(() => { const sw = window.__shardwake; sw.menuActions.resume(); return { calls: sw.renderer.info.render.calls, lost: sw.renderer.getContext().isContextLost(), errors: sw.frameGuard.errors, recaptured: sw.renderFx.stats.captures > window.__captures, far: sw.renderFx.farShadow.ready, env: sw.renderFx.probes.ready && sw.scene.environment === sw.renderFx.probes.texture }; })()`);
      await sleep(500);
      const shot = await page.screenshot();
      saveShot('M1-16-context-restored.png', shot);
      const errs = realErrors(page);
      await page.close();
      if (lost.mode !== 'paused' || !lost.visible) throw new Error(`中斷時 ${JSON.stringify(lost)}`);
      if (after.lost || after.calls <= 0 || !after.recaptured || !after.far || !after.env) throw new Error(`恢復後 ${JSON.stringify(after)}`);
      if (errs.length || after.errors) throw new Error(`主控台錯誤：${errs.join('；')}（迴圈例外 ${after.errors}）`);
      return `中斷：「${lost.title}」並暫停；恢復後 draw calls ${after.calls}（截圖 ${shot.length} bytes）`;
    });

    await scenario('rendering', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`${bootState} === 'ready'`, { timeout: 90000 });
      await page.evaluate(`(() => {
        const sw = window.__shardwake;
        sw.panel.close();
        sw.game.start();
        Object.assign(sw.hub.flow.config, { fadeIn: 0, fadeOut: 0, minShow: 0 });
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        window.__settle = async () => { await wait(200); for (let i = 0; i < 200 && (sw.renderFx.pending || sw.postfx.holdFrames || sw.library.textures.pendingCount > 0); i++) await wait(100); await wait(300); };
        window.__state = () => {
          const o = sw.postfx.offscreen([sw.lighting.sun.shadow.map, ...sw.renderFx.targets]);
          return { programs: sw.renderer.info.programs.length, targets: o.count, mib: Math.round(o.mib), textures: sw.renderer.info.memory.textures, ms: Math.round(sw.renderFx.stats.totalMs) };
        };
      })()`);
      // 四個畫質輪三次：第二、三輪的程式數、緩衝數、貼圖數相同（three 內建的陰影深度材質每種畫質第一次用到時才建立，第一輪會少幾個）。
      const rounds = [];
      for (let r = 0; r < 3; r++)
        for (const q of ['low', 'medium', 'high', 'ultra'])
          rounds.push(await page.evaluate(`(async () => { __shardwake.settings.update({ quality: '${q}' }); await __settle(); return { q: '${q}', ...__state() }; })()`));
      for (let i = 0; i < 4; i++) {
        const [a, b] = [rounds[i + 4], rounds[i + 8]];
        if (a.programs !== b.programs || a.targets !== b.targets || a.textures !== b.textures) throw new Error(`${a.q}：第二輪 ${JSON.stringify(a)}，第三輪 ${JSON.stringify(b)}`);
      }
      if (rounds[7].programs > 125) throw new Error(`極致的程式數 ${rounds[7].programs} 超過 125`);
      // 換關卡 20 次（高；極致每次要重新生成 2048 的貼圖，太久）：緩衝與貼圖不累積。
      await page.evaluate(`(__shardwake.settings.update({ quality: 'high' }), __settle())`);
      const trips = await page.evaluate(`(async () => {
        const sw = __shardwake;
        const out = [];
        let slowest = 0;
        for (let i = 0; i < 20; i++) {
          const r = await sw.hub.travel(i % 2 ? 'training' : 'hub');
          if (!r?.ok) return { error: JSON.stringify(r) };
          await __settle();
          slowest = Math.max(slowest, sw.renderFx.stats.totalMs);
          out.push(__state());
        }
        return { first: out[1], last: out[19], slowest: Math.round(slowest) };
      })()`);
      if (trips.error) throw new Error(trips.error);
      for (const k of ['programs', 'targets', 'mib', 'textures']) if (trips.first[k] !== trips.last[k]) throw new Error(`換關卡後 ${k} 改變：${JSON.stringify(trips)}`);
      if (trips.slowest > 150) throw new Error(`載入時的拍攝花了 ${trips.slowest} ms`);
      // 無障礙：減少動態關閉扭曲、減少閃光關閉鏡頭光暈。
      const comfort = await page.evaluate(`(() => {
        const sw = __shardwake;
        sw.settings.update({ reduceMotion: true, reduceFlashes: true });
        const on = [sw.renderFx.world.reduceMotion, sw.renderFx.reduceFlashes];
        sw.settings.update({ reduceMotion: false, reduceFlashes: false });
        return [...on, sw.renderFx.world.reduceMotion, sw.renderFx.reduceFlashes];
      })()`);
      if (comfort.join() !== 'true,true,false,false') throw new Error(`無障礙開關 ${comfort.join()}`);
      const errs = realErrors(page);
      await page.close();
      if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
      return `程式數 ${rounds.slice(4, 8).map((r) => `${r.q} ${r.programs}`).join('、')}（第二、三輪相同）；換關卡 20 次緩衝 ${trips.last.targets} 個、貼圖 ${trips.last.textures} 張不變；拍攝最久 ${trips.slowest} ms`;
    });

    await scenario('runtime', async () => {
      const page = await browser.newPage(`${server.url}#debug&nolock&training`);
      await page.waitFor(`${bootState} === 'ready'`, { timeout: 90000 });
      await page.evaluate(`window.__shardwake.panel.close(); window.__shardwake.game.addSystem({ name: 'boom', update() { throw new Error('測試：畫面更新錯誤'); } })`);
      await page.waitFor(`document.documentElement.dataset.swError === 'runtime'`, { timeout: 5000 });
      const r = await page.evaluate(`({ title: document.querySelector('.sw-error-title').textContent, detail: document.querySelector('.sw-error-detail').textContent, retry: document.querySelector('.sw-error-retry').textContent })`);
      await page.close();
      if (!r.detail.includes('測試：畫面更新錯誤')) throw new Error(JSON.stringify(r));
      return `「${r.title}」・按鈕「${r.retry}」`;
    });
  });

  // 平台模擬頁：跨來源 sandbox iframe（遊戲在 127.0.0.1:4174，平台在 localhost:4173）。
  await scenario('iframe', async () => {
    const env = { ...process.env, SIM_PLATFORM_PORT: '4183', SIM_GAME_PORT: '4184', SIM_NO_STORAGE: args.includes('--loop-no-storage') ? '1' : '0' };
    const sim = spawn(process.execPath, [resolve(root, 'scripts/platform-sim.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      await new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('平台模擬頁沒有啟動')), 10000);
        sim.stdout.on('data', (d) => String(d).includes('平台模擬頁') && (clearTimeout(t), res()));
        sim.on('exit', (code) => rej(new Error(`平台模擬頁結束（${code}）`)));
      });
      return await withBrowser(FLAGS, async (browser) => {
        const page = await browser.newPage('http://localhost:4183/');
        await page.waitFor(`document.getElementById('game') && document.getElementById('game').src`, { timeout: 10000 });
        // 跨來源 iframe 是獨立的程序（OOPIF）：自動附加取得它的 CDP session。
        let frameSession = null;
        const frameConsole = [];
        page.on((msg) => {
          if (msg.method === 'Target.attachedToTarget' && msg.params.targetInfo.type === 'iframe') frameSession = msg.params.sessionId;
        });
        browser.onEvent((msg) => {
          if (msg.sessionId && msg.sessionId === frameSession) {
            if (msg.method === 'Runtime.exceptionThrown') frameConsole.push(msg.params.exceptionDetails.exception?.description ?? 'exception');
            if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') frameConsole.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
          }
        });
        await page.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
        await page.evaluate(`(() => { const f = document.getElementById('game'); f.src = f.src.split(/[?#]/)[0] + '?iframe#demo'; })()`);
        const fe = (expr) => browser.send('Runtime.evaluate', { expression: expr, returnByValue: true }, frameSession).then((r) => r.result.value);
        const end = Date.now() + 120000;
        let state = null;
        for (;;) {
          await sleep(500);
          if (frameSession) {
            try {
              await browser.send('Runtime.enable', {}, frameSession);
              state = await fe(`JSON.stringify({ href: location.href, boot: document.documentElement.dataset.swBoot, demo: document.documentElement.dataset.swDemo, combo: document.documentElement.dataset.swDemoCombo, embedded: document.documentElement.dataset.swEmbedded, coi: globalThis.crossOriginIsolated })`);
              state = JSON.parse(state);
              if (state.href.includes('#demo') && ['done', 'failed'].includes(state.demo)) break;
            } catch {
              /* iframe 重新載入中 */
            }
          }
          if (Date.now() > end) throw new Error(`逾時：${JSON.stringify(state)}`);
        }
        if (state.demo !== 'done' || state.combo !== 'ok' || state.embedded !== 'true' || state.coi !== false) throw new Error(JSON.stringify(state));
        // M2-05：同一個 iframe 改成 #debug&nolock&training 重新載入，開關背包（暫停、選單根畫面 inventory → 背包鍵回到遊玩）。
        await fe(`location.hash = '#debug&nolock&training'; location.reload()`).catch(() => {});
        let inv = null;
        const end2 = Date.now() + 120000;
        for (;;) {
          await sleep(500);
          try {
            await browser.send('Runtime.enable', {}, frameSession);
            const ready = await fe(`location.hash.includes('nolock') && document.documentElement.dataset.swBoot === 'ready' && !!window.__shardwake`);
            if (ready) {
              inv = JSON.parse(
                await browser
                  .send(
                    'Runtime.evaluate',
                    {
                      expression: `(async () => {
                        const sw = window.__shardwake;
                        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
                        sw.panel.close();
                        sw.menuActions.start();
                        await wait(300);
                        sw.loot.takeWeapon(sw.loot.generate({ level: 5, seed: 31337, rarity: 'rare' }), false);
                        const open = sw.openInventory();
                        await wait(100);
                        const shown = { mode: sw.game.mode, menu: document.documentElement.dataset.swMenu, tiles: document.querySelectorAll('.sw-inv-tile').length };
                        document.querySelector('.sw-inv-tile').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
                        await wait(80);
                        const equipped = sw.weapons.slots[sw.inventoryScreen.targetSlot]?.def.id === sw.loot.inventory.slotItem(sw.inventoryScreen.targetSlot)?.uid;
                        document.querySelector('.sw-inv-close').click();
                        await wait(100);
                        // M3-01：iframe（crossOriginIsolated = false）內的導航網格與敵人。
                        const nav = sw.nav.report;
                        const spawned = sw.ai.spawnMixed(6);
                        await wait(1500);
                        const ai = { navOk: !!nav?.ok, navMs: Math.round(nav?.ms ?? -1), spawned, alive: sw.enemies.aliveCount, thinks: sw.enemies.enemies.reduce((n, e) => n + e.thinks, 0), coi: globalThis.crossOriginIsolated, sab: typeof SharedArrayBuffer };
                        sw.enemies.clear();
                        // M4-01：iframe 內程序貼圖的生成方式（Worker 或主執行緒備援）與 Worker／主執行緒結果是否相同。
                        const ts = sw.library.stats?.();
                        const verify = await sw.library.textures.verifyWorker?.();
                        const tex = ts ? { mode: ts.mode, workers: ts.workers, pending: ts.pending, same: verify?.same ?? null } : null;
                        // M4-02：iframe 內的場景切換（訓練室 → 錨點站 → 訓練室），背包保持不變。
                        const bpBefore = sw.loot.backpack.items.map((i) => i.uid).join();
                        const t1 = await sw.hub.travel('hub');
                        const lvl1 = sw.levels.current.id;
                        const t2 = await sw.hub.travel('training');
                        const travel = { a: !!t1?.ok, b: !!t2?.ok, lvl1, lvl2: sw.levels.current.id, ms: [Math.round(t1?.ms ?? -1), Math.round(t2?.ms ?? -1)], bp: sw.loot.backpack.items.map((i) => i.uid).join() === bpBefore, mode: sw.game.mode };
                        const out = JSON.stringify({ open, shown, equipped, closed: sw.game.mode, menu: document.documentElement.dataset.swMenu, ai, tex, travel });
                        sw.save.deleteSave();
                        return out;
                      })()`,
                      awaitPromise: true,
                      returnByValue: true,
                    },
                    frameSession,
                  )
                  .then((r) => r.result.value),
              );
              break;
            }
          } catch {
            /* iframe 重新載入中 */
          }
          if (Date.now() > end2) throw new Error('iframe 內的背包檢查逾時');
        }
        await page.close();
        if (!inv.open || inv.shown.mode !== 'paused' || inv.shown.menu !== 'inventory' || inv.shown.tiles < 1 || !inv.equipped || inv.closed !== 'playing' || inv.menu !== 'none')
          throw new Error(`iframe 內背包異常 ${JSON.stringify(inv)}`);
        if (!inv.ai.navOk || inv.ai.spawned !== 6 || inv.ai.alive < 6 || inv.ai.thinks < 30 || inv.ai.coi !== false) throw new Error(`iframe 內 AI 異常 ${JSON.stringify(inv.ai)}`);
        if (inv.tex && (inv.tex.pending !== 0 || inv.tex.same === false)) throw new Error(`iframe 內程序貼圖異常 ${JSON.stringify(inv.tex)}`);
        if (!inv.travel.a || !inv.travel.b || inv.travel.lvl1 !== 'anchor-station' || inv.travel.lvl2 !== 'training-ground' || !inv.travel.bp || inv.travel.mode !== 'playing')
          throw new Error(`iframe 內場景切換異常 ${JSON.stringify(inv.travel)}`);
        const errs = frameConsole.filter((t) => !IGNORED.some((re) => re.test(t)));
        if (errs.length) throw new Error(`iframe 主控台錯誤：${errs.join('；')}`);
        return `embedded=${state.embedded}、crossOriginIsolated=${state.coi}、#demo 連招完成；iframe 內開背包 → 雙擊裝備 → 關閉回到遊玩；導航網格 ${inv.ai.navMs} ms、6 個敵人思考 ${inv.ai.thinks} 次（SharedArrayBuffer：${inv.ai.sab}）${inv.tex ? `；程序貼圖 ${inv.tex.mode}${inv.tex.workers ? ` × ${inv.tex.workers}` : ''}（與主執行緒相同：${inv.tex.same}）` : ''}；場景切換 訓練室 → 錨點站 ${inv.travel.ms[0]} ms → 訓練室 ${inv.travel.ms[1]} ms（背包不變）`;
      });
    } finally {
      sim.kill();
    }
  });

  await scenario('loop', async () => {
    // M4-05：平台模擬頁的 iframe 內完整循環（--loop-direct 改在一般分頁執行，除錯用）。
    if (args.includes('--loop-direct')) {
      return withBrowser(FLAGS, async (browser) => {
        const page = await browser.newPage(`${server.url}#debug&nolock`);
        await page.waitFor(`['ready','error'].includes(${bootState})`, { timeout: 90000 });
        await page.evaluate(`window.__shardwake.save.deleteSave()`);
        const shot = async (name) => {
          if (shotsDir) saveShot(name, quantizePng(await page.screenshot(), 256));
        };
        const out = await missionLoop((e) => page.evaluate(e), shot);
        const errs = realErrors(page);
        await page.close();
        if (errs.length) throw new Error(`主控台錯誤：${errs.join('；')}`);
        return loopSummary(out);
      });
    }
    const env = { ...process.env, SIM_PLATFORM_PORT: '4183', SIM_GAME_PORT: '4184', SIM_NO_STORAGE: args.includes('--loop-no-storage') ? '1' : '0' };
    const sim = spawn(process.execPath, [resolve(root, 'scripts/platform-sim.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      await new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('平台模擬頁沒有啟動')), 10000);
        sim.stdout.on('data', (d) => String(d).includes('平台模擬頁') && (clearTimeout(t), res()));
        sim.on('exit', (code) => rej(new Error(`平台模擬頁結束（${code}）`)));
      });
      return await withBrowser(FLAGS, async (browser) => {
        const page = await browser.newPage('http://localhost:4183/');
        await page.waitFor(`document.getElementById('game') && document.getElementById('game').src`, { timeout: 10000 });
        let frameSession = null;
        const frameConsole = [];
        page.on((msg) => {
          if (msg.method === 'Target.attachedToTarget' && msg.params.targetInfo.type === 'iframe') frameSession = msg.params.sessionId;
        });
        browser.onEvent((msg) => {
          if (msg.sessionId && msg.sessionId === frameSession) {
            if (msg.method === 'Runtime.exceptionThrown') frameConsole.push(msg.params.exceptionDetails.exception?.description ?? 'exception');
            if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') frameConsole.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
          }
        });
        await page.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
        // 加上查詢字串才會真的重新載入：只改 hash 時，已經開始載入的遊戲仍以沒有 #nolock 的設定啟動。
        await page.evaluate(`(() => { const f = document.getElementById('game'); f.src = f.src.split(/[?#]/)[0] + '?loop#debug&nolock'; })()`);
        const fe = async (expr) => {
          const r = await browser.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, frameSession);
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
          return r.result.value;
        };
        const end = Date.now() + 120000;
        let embedded = null;
        for (;;) {
          await sleep(500);
          if (frameSession) {
            try {
              await browser.send('Runtime.enable', {}, frameSession);
              const st = JSON.parse(await fe(`JSON.stringify({ ok: location.hash.includes('nolock') && document.documentElement.dataset.swBoot === 'ready' && !!window.__shardwake, embedded: document.documentElement.dataset.swEmbedded })`));
              if (st.ok) {
                embedded = st.embedded;
                break;
              }
            } catch {
              /* iframe 載入中 */
            }
          }
          if (Date.now() > end) throw new Error('iframe 內的遊戲沒有載入');
        }
        await fe(`window.__shardwake.save.deleteSave()`);
        // 截圖：iframe 在平台頁面內的位置（整頁截圖，包含平台外框）。
        const shot = async (name) => {
          if (shotsDir) saveShot(name, quantizePng(await page.screenshot(), 256));
        };
        const out = await missionLoop(fe, shot);
        await fe(`window.__shardwake.save.deleteSave()`);
        await page.close();
        const errs = frameConsole.filter((t) => !IGNORED.some((re) => re.test(t)));
        if (errs.length) throw new Error(`iframe 主控台錯誤：${errs.join('；')}`);
        return `embedded=${embedded}；${loopSummary(out)}`;
      });
    } finally {
      sim.kill();
    }
  });

  await scenario('platform', () =>
    platformScenario({
      simPath: resolve(root, 'scripts/platform-sim.mjs'),
      withBrowser: (fn) => withBrowser(FLAGS, fn),
      ignored: IGNORED,
      sleep,
      shot: async (name, page) => {
        if (shotsDir) saveShot(name, quantizePng(await page.screenshot(), 256));
      },
    }),
  );

  await scenario('nowebgl', () =>
    withBrowser([...FLAGS, '--disable-3d-apis', '--disable-webgl'], async (browser) => {
      const page = await browser.newPage(`${server.url}`);
      await page.waitFor(`${bootState} === 'error'`, { timeout: 30000 });
      const r = await page.evaluate(`({ kind: document.documentElement.dataset.swError, title: document.querySelector('.sw-error-title')?.textContent, retry: document.querySelector('.sw-error-retry')?.textContent, visible: !document.querySelector('.sw-error').hidden, boot: !!document.getElementById('sw-boot') })`);
      const shot = await page.screenshot();
      saveShot('M1-16-error-webgl.png', shot);
      await page.close();
      if (r.kind !== 'webgl' || !r.visible || r.boot) throw new Error(JSON.stringify(r));
      return `「${r.title}」・按鈕「${r.retry}」（截圖 ${shot.length} bytes）`;
    }),
  );

  // WebAssembly 被封鎖（Chrome 的 --noexpose-wasm 旗標實測無效，改在頁面載入前讓 instantiate／compile 拒絕）。
  await scenario('nowasm', () =>
    withBrowser(FLAGS, async (browser) => {
      const page = await browser.newPage('about:blank');
      await page.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `for (const k of ['instantiate', 'compile', 'instantiateStreaming', 'compileStreaming']) WebAssembly[k] = () => Promise.reject(new WebAssembly.CompileError('測試：WebAssembly 已被封鎖'));`,
      });
      await page.send('Page.navigate', { url: server.url });
      await page.waitFor(`${bootState} === 'error'`, { timeout: 30000 });
      const r = await page.evaluate(`({ kind: document.documentElement.dataset.swError, title: document.querySelector('.sw-error-title')?.textContent, stage: document.querySelector('.sw-error-stage')?.textContent })`);
      await page.close();
      if (r.kind !== 'physics') throw new Error(JSON.stringify(r));
      return `「${r.title}」${r.stage}`;
    }),
  );

  // 遊戲檔案下載失敗（以 CDP Fetch 讓 rapier chunk 失敗）：主程式無法執行，index.html 的看門狗顯示提示與重試，不是一直「載入中」。
  await scenario('loadfail', () =>
    withBrowser(FLAGS, async (browser) => {
      const page = await browser.newPage('about:blank');
      await page.send('Fetch.enable', { patterns: [{ urlPattern: '*rapier-*.js' }] });
      page.on((msg) => {
        if (msg.method === 'Fetch.requestPaused') void page.send('Fetch.failRequest', { requestId: msg.params.requestId, errorReason: 'ConnectionReset' });
      });
      await page.send('Page.navigate', { url: server.url });
      await page.waitFor(`document.getElementById('sw-boot-slow') && !document.getElementById('sw-boot-slow').hidden`, { timeout: 15000 });
      const r = await page.evaluate(`({ text: document.querySelector('#sw-boot-slow p').textContent, button: document.querySelector('#sw-boot-slow button').textContent, boot: document.documentElement.dataset.swBoot ?? null })`);
      await page.close();
      if (r.boot !== null) throw new Error(JSON.stringify(r));
      return `看門狗：「${r.text}」・按鈕「${r.button}」`;
    }),
  );
} finally {
  await server.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${browserName}：${results.length - failed.length}／${results.length} 通過`);
process.exit(failed.length ? 1 : 0);

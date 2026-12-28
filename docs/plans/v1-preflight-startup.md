# SHARDWAKE 啟動、互動與首殺回歸

[計畫 A](v1-preflight-A-performance.md) · [整合驗收](v1-preflight-E-integration.md) · [前次效能表](v1-preflight-performance-results.md)

2026-12-28，在同一台 GTX 1650、Chrome 159、ANGLE D3D11、1920 × 1080 依序量測。每個冷啟動都開新瀏覽器和新設定檔，不清除作業系統與驅動程式快取。量測在本機靜態伺服器執行，沒有部署。以下證據檔除另有標示外都在本機 `artifacts/preflight/`。

## 冷啟動與第一次按鍵

`input-base` 是本次修改前的 M7-16 第三段整合成品。先與並行預熱、按需轉換版交替測，再交替測合成 Worker 和唯讀的 `artifacts/dist-m7-base`。三輪列中位數。啟動量從 Page.navigate 到外部探針確認 ready，另列同一頁 MutationObserver 捕捉 ready 的時間，外部確認可能受輪詢延遲影響。直接呼叫開始動作，等 1.2 秒，在 rAF 同步派送 W，四幀後放開，量 48 個幀間隔。這是分離事件成本的合成輸入，標題實際操作另測。

| 建置 | 場景 | 啟動 ms | 頁內 ready ms | 解鎖 ms | 按鍵 ms | 每輪最長幀的中位數 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| M7 前 | 訓練場 | 7792 | 7647 | 61.8 | 62.2 | 72.3 |
| input-base | 訓練場 | 12374 | 12136 | 115.8 | 116.6 | 143.0 |
| input-base | 錨點站 | 12069 | 11836 | 118.5 | 119.3 | 139.5 |
| 並行預熱，主執行緒合成 | 訓練場 | 10489 | 10424 | 37.2 | 37.8 | 50.6 |
| 並行預熱，主執行緒合成 | 錨點站 | 9958 | 9894 | 36.0 | 36.5 | 48.4 |
| release-boot | 訓練場 | 10311 | 10078 | 38.4 | 38.9 | 53.1 |
| release-boot | 錨點站 | 9660 | 9450 | 37.3 | 37.8 | 50.1 |
| 最終 dist | 訓練場 | 9998 | 9777 | 38.7 | 39.4 | 54.5 |
| 最終 dist | 錨點站 | 9611 | 9386 | 37.1 | 37.6 | 52.7 |

**最終結果**　訓練場啟動三輪 9998／9975／10054 ms，較修改前中位數減少 19.2%，對同輪 M7 前增加 28.3%，以頁內 ready 比為增加 27.9%。對歷史單次 7620 ms 也在 +35% 門檻內。錨點站三輪 9856／9611／9421 ms，較修改前中位數減少 20.4%。首次按鍵耗時已降低，按鍵後最長幀仍略超過 50 ms。各版本分批量測，不能把小幅波動解釋為某一項改動的獨立效果。

最終成品為 `boot-dist-{training,hub}-{11,12,13}.json` 和 `boot-dist-training-14-fallback.json`。七輪均通過 `verify-start.cjs` 的 HUD、貼圖、著色器、完整樣本數與位元組數、音訊解鎖和頁面錯誤檢查。停用合成 Worker 需 10477 ms。另目視核對 `screen-verified-dist-{training,hub}.png` 內的 HUD、武器、路標、地面材質與光影。最終成品含單側預熱及等候合成時的進度文字。

- 舊版首次解鎖同步複製整個音效庫，兩場中位 62.9、60.6 ms。新版本先合成原有樣本，每種音效第一次播放時才轉成 AudioBuffer 並快取。仍在使用者操作時建立 AudioContext，不能把剩餘的 30 多 ms 全算作音效複製。
- 貼圖、著色器、HUD、音效與樂器預熱可重疊。載入完成前仍等所有工作結束，貼圖在編譯中產生時仍補傳。音效 Worker 使用相同的合成程式和可轉移的緩衝區，不用 SharedArrayBuffer。啟動失敗、通訊錯誤或 15 秒逾時會回到原分段合成。
- 中間版 `synth-boot` 的訓練場有 2／3 輪只畫出 3 幀 HUD 預熱，原因是原一秒逾時會在前景編譯期間觸發。改成前景最多等 4 秒取得下一幀，分頁隱藏則結束。之後 `release-boot` 六輪和阻擋音效 Worker 一輪都畫完 13 幀，HUD 寬 1920，零待傳貼圖，訓練場及基地各生成 16／15 組，著色器 73 個。168 種音效、570 個變體與 43 個樂器樣本均保留。阻擋 Worker 的訓練場耗時 11.02 秒，音訊仍成功解鎖。
- `release-boot` 訓練場相對同輪 M7 前增加 32.3%，相對歷史單次 7620 ms 增加 35.3%，門檻為 35%。保留兩種對照。訓練場與基地前後截圖為 `screen-{input-base,release-boot}-{training,hub}.png`。

## 操作與畫面

用 `scripts/first-input-probe.mjs` 透過 Chrome 的滑鼠與鍵盤事件啟動標題按鈕，Enter 前先將焦點放在按鈕上。保留瀏覽器的自動播放政策，以 `#debug&nolock` 遊玩。開始後由遊戲原有測試入口從左側造成 12 點傷害，檢查方向弧、音效匯流排訊號與接下來 36 幀。此處的最長幀是受擊期間，與上表第一次 W 的時間窗不同。

| 有視窗 Chrome | 滑鼠解鎖 ms | Enter 解鎖 ms | 滑鼠開局後首次受擊最長幀 ms | Enter 開局後首次受擊最長幀 ms |
| --- | ---: | ---: | ---: | ---: |
| input-base | 102.5 | 70.2 | 70.5 | 68.9 |
| release-boot 第 1 輪 | 39.0 | 43.4 | 55.6 | 109.7 |
| release-boot 第 2 輪 | 38.1 | 39.1 | 66.5 | 70.1 |
| 單側預熱第 1 輪 | 34.8 | 38.9 | 38.0 | 40.8 |
| 單側預熱第 2 輪 | 52.1 | 34.1 | 40.4 | 37.6 |
| 最終 dist | 52.9 | 39.0 | 85.1 | 44.3 |

兩輪共四次單側預熱驗證，按鈕事件均為 trusted、音訊由 locked 轉為 running，方向弧最大不透明度 0.685，音效匯流排峰值約 0.386，主控台無錯誤。預熱前兩幀改用單側遮罩，之後保留多方向與放大的形狀，並在複製的訊息列畫一次結算提示。這是兩項同時變動的結果，不能把效益完全歸於其中一項。最終成品的兩次操作也通過功能檢查，但滑鼠開局後的首次受擊在第 4 個幀間隔仍達 85.1 ms，不能推定每次都低於 50 ms。沒有經過真人試聽。

## 花園進場與自動試玩

- `verified-entrance.mjs` 開啟 1080p 高畫質，基地首次 W 按下與放開合計 32.6 ms，音訊由 locked 轉為 running。進入種子 1A2B-3C4D 的花園任務後從檢查點按 W 走過門，636.5 ms 觸發 Boss，實際渲染至開戰後 4.5 秒，最長 29.7 ms，頁面無錯誤。為隔離進場成本，傳送至檢查點、開無敵並略去載入淡入淡出。
- `verified-bot.json` 的花園 A00F 難度 3 限時刺殺，裝等 16 稀有裝備，成功撤離、進結算並回到基地。任務 761.5 秒，零死亡、零頁面錯誤。第 27.8、129.4 秒各觸發一次停滯記錄，兩次皆為 encounter:wait、場上敵人 0、位置在導航網格內，後續自行繼續。機器人用遊戲固定步模擬並略過逐幀 WebGL 繪製，不能替代真人計時或畫面效能驗收。

## 霜脈首殺

固定地圖與主掉落亂數，無敵、被動、強制換階及擊殺，各開新 Chrome，首殺後回基地再進入重殺。前四把武器相同，額外傳說與原型由獨立亂數決定。這是結算壓力重現，不作難度或真人手感驗收。

| 建置 | 首殺掉落幀 ms | 首殺最長幀 ms | 重殺最長幀 ms |
| --- | --- | --- | --- |
| input-base | 56.8／52.5／43.6 | 56.8／52.5／228.0 | 27.0／26.7／30.0 |
| 並行預熱，主執行緒合成 | 49.4／43.3／50.7 | 49.4／243.0／50.7 | 32.0／39.1／27.6 |

`repeat-{prior,opt}{1,2,3}.json` 顯示，兩次超過 200 ms 都在掉落後第 3 幀，著色器程式數未增加。`trace-trace2.json`、`trace-trace3.json` 中，從第一次呼叫 spawnWeapon 起算 49、48 ms 後，CrGpuMain 的 RasterDecoderImpl::DoEndRasterCHROMIUM::Flush 分別耗時 224、234 ms。追蹤可以定位至 Chrome 光柵化階段，仍不能單獨判定是哪個元素觸發。

單側受擊與訊息預熱後，三次各掉落 4 把，掉落幀 42.4／45.0／53.7 ms，最長幀 42.4／121.5／53.7 ms。第二輪同樣延後 3 幀，光柵化約 123 ms。結果見 `trace-arc{1,2,3}.json`、`repeat-arc{1,2,3}.json`。不足以認定首殺長幀已解決。未修改掉落規則、死亡動畫或傷害。

## 十場畫質回歸

沿用[前次量測](v1-preflight-performance-results.md)的 quick.mjs、固定鏡頭和種子，每場同一次啟動連續量三段各 150 幀，列同步平均居中一段的繪製次數與三角形數，保留三段 p99。高畫質另量 1 秒垂直同步。萌芽主機沿用原版 perf-probe，單次 300 幀和 5 秒垂直同步，後者最大 20.9 ms。房間預覽、基地及四區 Boss 戰的負載不同。對前輪為對第三段整合後的 post 檔及 spr-perf。單位為毫秒。

| 場景 | 畫質 | 同步平均 | 對 M7 前 | 對前輪 | 繪製次數 | 三角形 | p99 | >50 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| cool-basin | 低 | 3.83 | 9.1% | -7.6% | 52 | 79101 | 10.7/11.6/5.2 | — |
| cool-basin | 中 | 6.467 | 19.8% | -0.5% | 88 | 150044 | 12.5/14.5/16 | — |
| cool-basin | 高 | 10.199 | 37.2% | -0.2% | 102 | 187129 | 21.6/36.6/20.6 | 1 |
| city-plaza | 低 | 4.31 | 44.9% | 8.6% | 45 | 70439 | 12.1/11.5/9.9 | — |
| city-plaza | 中 | 6.213 | 13.3% | -6.1% | 91 | 133750 | 12.2/12.8/16 | — |
| city-plaza | 高 | 10.051 | 35.7% | -1.9% | 109 | 164057 | 24.4/24/22.3 | 1 |
| dome-grove | 低 | 3.777 | 10.5% | -3.8% | 48 | 74043 | 11.2/10.4/11.3 | — |
| dome-grove | 中 | 6.197 | 11.0% | 1.2% | 94 | 151195 | 16.1/14.4/14.1 | — |
| dome-grove | 高 | 9.712 | 26.1% | -3.2% | 112 | 208712 | 18.2/25.1/17.7 | 1 |
| forgeWorks | 低 | 5.331 | 14.7% | 1.4% | 56 | 91073 | 12.1/14.3/15.1 | — |
| forgeWorks | 中 | 8.486 | 20.0% | 6.4% | 91 | 167448 | 21.9/23.7/17.9 | — |
| forgeWorks | 高 | 11.965 | 38.6% | 1.8% | 104 | 204145 | 28.8/23.5/18.6 | 0 |
| hub | 低 | 3.567 | 18.3% | -12.0% | 63 | 85428 | 11.5/10.5/12.8 | — |
| hub | 中 | 6.196 | 12.7% | -38.3% | 108 | 146284 | 17.7/13.1/20.5 | — |
| hub | 高 | 10.46 | 39.8% | 15.6% | 124 | 183956 | 34.6/25.3/30 | 2 |
| coolantCore | 低 | 4.949 | 6.1% | -4.1% | 51 | 74163 | 12.7/11.6/13.7 | — |
| coolantCore | 中 | 7.885 | 19.2% | 0.6% | 95 | 151633 | 19.8/17.4/15 | — |
| coolantCore | 高 | 11.588 | 39.1% | 5.3% | 109 | 205480 | 27.8/20.7/18.4 | 0 |
| skyCity | 低 | 4.863 | 5.4% | 0.0% | 51 | 70489 | 11.8/11.5/15.8 | — |
| skyCity | 中 | 7.89 | 15.4% | -0.9% | 93 | 134086 | 17.9/18.8/15.3 | — |
| skyCity | 高 | 10.894 | 23.0% | -1.9% | 110 | 205746 | 18.5/23.8/17.6 | 0 |
| dome-valley | 低 | 3.753 | 10.5% | -2.0% | 50 | 73008 | 9.9/11.2/10.5 | — |
| dome-valley | 中 | 6.435 | 5.3% | -1.5% | 98 | 142007 | 15.1/12.7/14.1 | — |
| dome-valley | 高 | 10.625 | 39.4% | 2.1% | 112 | 204820 | 19.9/19.8/25.8 | 1 |
| forge-crucible | 低 | 3.957 | 25.0% | 13.3% | 46 | 49060 | 12/10.9/7.3 | — |
| forge-crucible | 中 | 6.802 | 20.4% | 9.2% | 91 | 105655 | 14.6/15.5/14.1 | — |
| forge-crucible | 高 | 10.197 | 30.8% | -0.2% | 110 | 156478 | 19.3/27.3/25.5 | 1 |
| domeGarden | 低 | 5.668 | 18.1% | -5.8% | 66 | 113869 | 12.3 | — |
| domeGarden | 中 | 8.341 | 12.0% | -1.7% | 113 | 190300 | 16.5 | — |
| domeGarden | 高 | 10.378 | 16.2% | -1.8% | 121 | 198641 | 20 | 0 |

低、中有 16／20 組超過 M7 前 10%，前輪 17／20。僅凍結蓄水池低、霜脈低、晴空市區 Boss 低和蕨谷中在門檻內。天穹廣場低畫質增幅仍最大。啟動修改沒有改畫質設定與場景幾何，不能把幀時間波動當成穩定改善。

十場高畫質同步平均均在預算內，凍結蓄水池、熔爐工區 Boss、基地、霜脈至少一段 p99 超過各自 28 或 27 ms 門檻。六場高畫質短測共有 7 幀超過 50 ms。quick.mjs 不開啟 Tracing，不能由長任務欄的零判定瀏覽器沒有長任務。原始資料為 `opt-場景.json`，彙整用 `opt-report.cjs`。

### 高畫質交替對照

基地首輪高畫質同步平均比前輪高 15.6%。為排除時段差異，改成同場景依序跑舊、新、新、舊，每次新開 Chrome，垂直同步延長至 4 秒，接著三段各 150 幀只測高畫質。下表列兩次的中位同步平均與最長垂直同步幀。原始資料為 `control-{hub,cool-basin}-{old1,new1,new2,old2}.json`。

| 場景 | 舊版同步平均 ms | 新版同步平均 ms | 舊版最長幀 ms | 新版最長幀 ms |
| --- | --- | --- | --- | --- |
| 基地 | 9.389／9.296 | 9.614／9.373 | 20.5／20.0 | 38.7／55.5 |
| 凍結蓄水池 | 9.413／9.462 | 9.324／9.519 | 39.1／36.8 | 37.3／54.4 |

同步平均未重現同幅度退步。新版第二次各在取樣第 0.71／0.73 秒超過 50 ms。另以 `early-trace.mjs` 在基地追蹤 3 秒，舊版最長 56.6 ms，新版三次 38.4／37.0／39.1 ms。四次音訊皆為 locked，無頁面或主控台錯誤。CrRendererMain 的 UpdateLayoutTree 在新舊版皆有多筆超過 12.5 ms，單次最長 28 ms，仍不足以歸因。開啟追蹤會改變執行時序。後續可比對樣式失效範圍與畫面合成時間，保留最初超標樣本。

## 驗證與重跑

以 `shardwake` 0.1.0 的 `dist/index.html` 檢查，17 個檔案、9.86 MiB。型別檢查、Vitest 97 檔 2923 通過與 2 跳過、建置、check:dist、Chrome 40／40 均已核對，記錄為 `verified-*.log`。未製作 ZIP、建立 Release 或發布至平台。以下指令在專案根目錄執行，探針會寫入本機檔案，重跑請使用新的編號或前綴。

```powershell
npm.cmd run typecheck
npm.cmd test -- --reporter=dot
npm.cmd run build
npm.cmd run check:dist
npm.cmd run check:browser
node scripts/first-input-probe.mjs dist artifacts/preflight/recheck-title --headed
node scripts/playthrough.mjs --runs 'domeGarden:a00f:3:assassinate:timeLimit' --gear 16:rare --time-limit 930 --json artifacts/preflight/recheck-bot.json
node artifacts/preflight/boot.mjs dist:training:21 dist:hub:21 dist:training:22:fallback
node artifacts/preflight/killbench.mjs prior21 opt21
node artifacts/preflight/trace-kill.mjs trace21
node artifacts/preflight/quick.mjs --dist dist --room cool-basin --seconds 1 --frames 150 --json artifacts/preflight/recheck-cool-basin.json
node artifacts/preflight/quick.mjs --dist dist --hub --seconds 4 --frames 150 --qualities high --json artifacts/preflight/recheck-hub.json
node artifacts/preflight/early-trace.mjs --dist dist --hub --seconds 3 --frames 0 --json artifacts/preflight/recheck-early.json
node scripts/perf-probe.mjs --dist dist --mission 1A2B-3C4D --objective boss --biome domeGarden --seconds 5 --frames 300 --json artifacts/preflight/recheck-domeGarden.json
```

`artifacts/preflight` 內的量測程式和歷史成品是本機證據，並未收入 Git。不同場景的測試應依序進行，避免同時佔用 GPU。

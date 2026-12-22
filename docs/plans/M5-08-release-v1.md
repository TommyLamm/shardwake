# M5-08 v1.0.0 驗收與上架

- 里程碑：M5 成長、終局與上架
- 前置：M5 其餘計畫
- 狀態：未開始

## 目標

內容凍結、全面驗收，並在取得授權後發布 v1.0.0、上架 Playroom。

## 開始前讀

- 平台規格「建置與打包」、「驗收與上架」；有接 SDK 時加讀「管理預覽 SDK 診斷」。

## 任務

- [ ] 內容凍結與平衡總表（武器、詞綴、敵人、經濟、難度）。
- [ ] 效能：GTX 1650 高畫質 1080p ≥ 30 FPS（p99 frame time < 50 ms）；內顯低畫質 ≥ 60 FPS；連續遊玩 60 分鐘記憶體不持續成長（含 GPU 貼圖，各畫質在 M4-01 的貼圖預算內）。
- [ ] 相容性：在 Chrome、Edge、Firefox、Safari（桌面）實測並記錄差異。
- [ ] 存檔相容：從 v0.2.0 之後每個版本的存檔做升級測試。
- [ ] 最終的封面、說明、標籤；`version: 1.0.0`。
- [ ] 依 PLAN.md 的「發布流程」：取得授權 → tag → Release → 平台預覽 → 依「驗收與上架」逐項驗收 → 人工確認上架。

## 驗收

- [ ] 驗收清單全部通過，並附紀錄。
- [ ] 回報遊戲 ID、版本、成品位置、已完成的階段與未驗證項目。

## 實作紀錄

（完成後填寫）

### 偶發長畫面與瀏覽器相容性（2026-12-23）

**一、偶發長畫面**

原因（已用 trace 確認）：不是 WebGL，是 HUD 的 CSS 效果。Chrome 把 DOM 交給 GPU 程序用 Skia Graphite（Dawn）繪製，每種效果組合第一次出現時才編譯管線，編譯期間整個畫面停住。

- 追查：同一個指令加上 `gpu.dawn` 類別的 trace，直接看到管線名稱；把 HUD 整層 `display: none` 後長畫面全部消失；關掉 SkiaGraphite 後，受擊時降到 57 ms（開場仍有 128 ms）。
- 觸發點：
  - 約 5 s：第一次受擊，方向弧的 `mask-image: conic-gradient` 編譯 242–288 ms。
  - 約 8–16 s：方向弧淡出到不透明度 0.001–0.002 時，同一個漸層換了另一種繪製方式，再編譯 141–187 ms。
  - 錨點站約 1 s（開場後約 4 s）：準星 1 px 描邊的 `drop-shadow`，準星張開到某個幅度時編譯 107–140 ms。
- 修正：`src/ui/hudWarmup.ts` 在載入畫面還在時，把 HUD 複製一份，以 0.4% 不透明度在最上層畫 12 個畫面（輪流換角度、大小、準星幅度），管線先編譯好再移除。另外，方向弧低於 1/255 的淡出尾端直接當成 0。樣式與數值沒有改，遊玩中的畫面預期不變（低於 1/255 的部分本來就畫不出來；沒有做逐像素比對）。代價是第一次啟動較慢：全新設定檔的開機時間由 5.5 s 變成 6.6–6.7 s（Chrome，各量 2 次）。分頁在背景時最多多等約 2 秒。
- 前後比較（Chrome headless、1080p 高畫質、`--vsync`、siege、20 s、每次全新設定檔；列出超過 45 ms 的間隔）：

| | 第 1 次 | 第 2 次 | 第 3 次 |
| --- | --- | --- | --- |
| 修正前 | 239、129 ms | 220、149 ms | 241、56、129 ms |
| 修正後 | 60 ms | 無（最長 39 ms） | 無（最長 43 ms） |

- 第二次啟動（同一個設定檔，已有著色器快取）：修正前也沒有長畫面（最長 40 ms），所以問題只發生在第一次遊玩。修正後第一次與第二次都沒有（最長 23、22 ms）。
- 錨點站（`--hub --vsync`、8 s，各 2 次）：修正前 93、92 ms（約 1.1 s 處），修正後沒有（最長都是 22 ms）。
- 剩下的：修正後第 1 次有一個 60 ms，原因未查。前一版 build 開著 trace 時也有 56–98 ms 的間隔，當時沒有對應的長管線編譯。
- 未驗證：有頭瀏覽器、內顯與其他顯示卡。背包等選單畫面第一次開啟時的編譯不在這次範圍。

**二、瀏覽器相容性**

工具：`scripts/lib/firefox.mjs`（WebDriver BiDi，介面與 CDP 版相同，每次用全新的暫時設定檔）、`scripts/compat-probe.mjs`（功能與滑鼠鎖定、sandbox iframe 的差異）、`browser-check.mjs`／`perf-probe.mjs --browser chrome|edge|firefox`。

瀏覽器情境（headless、最後的程式碼重跑通過；例外：Edge 與 Firefox 的 platform、Firefox 的 iframe 只在較早的 build 上通過）：

| 情境 | Edge 159 | Firefox 159 |
| --- | --- | --- |
| boot、save、inventory、mission、loop、iframe、gamepad、platform、contextlost、nostorage | 全部通過 | 全部通過 |
| music | 通過 | 修正後通過（不含離線量測） |

- Firefox 沒有對應 CDP 的情境（Tracing、HeapProfiler、Fetch）會標記「不支援」。其餘 23 個情境沒有在 Edge 與 Firefox 執行。
- 找到並修正：
  - 等寬字型的中文退回細明體（Firefox 與 Chrome 都有，數字旁的中文變成襯線字）：`--sw-font-mono` 明列中文黑體。Chrome 的這些文字外觀因此也略有改變。
  - 音樂離線量測用到 Firefox 沒有的 `OfflineAudioContext.suspend`，會丟例外：改為回傳「不支援」（只影響除錯工具）。
  - Edge 啟動時會重新啟動自己，檢查工具誤判啟動失敗：直接帶上它的旗標。
- 對既有檢查的修改：`music` 情境在 Firefox 不要求 7 份離線渲染結果（缺 API），Chrome 與 Edge 的條件不變。
- 測試環境：這台列不出音訊輸出裝置（推測是原因），Firefox 的 AudioContext 會停在 `suspended`，檢查時改用它的模擬輸出。因此 Firefox 的實際出聲未驗證。Firefox 的 iframe 情境曾因載入中途換頁、`import()` 被中止而報錯，檢查工具改為略過「前後 1 秒內有換頁」的這一種錯誤（原因是推測，加上後通過）。

效能（GTX 1650、1080p、同步量測，平均／p99 ms；幀率為鎖幀率時的實際值）：

| 場景 | 畫質 | Edge | Firefox |
| --- | --- | --- | --- |
| siege（難度 3） | 高 | 8.5／14.8 | 9.4／11.5 |
| siege | 中 | 6.9／13.7 | 10.7／16.2 |
| siege | 低 | 5.2／16.2 | 5.7／9.1 |
| 錨點站 | 高 | 未量 | 6.9／9.2 |

Firefox 鎖幀率時 siege 58.9 FPS（p99 33.4 ms，最長 48 ms）、錨點站 46 FPS（p99 32.6 ms）。headless 的限制：沒有真正的視窗，幀率不能代表有頭視窗（錨點站 46 FPS 的原因未查）。三組都只量 1 次，量測時的 build 是修正過程中的版本。Edge 的 siege 為 53.1 FPS（p99 20.5 ms，最長 22 ms）。

差異表（Windows 11、GTX 1650；Safari 欄只是靜態檢查，**未實測**，資料來自 MDN browser-compat-data 8.1.14）：

| 項目 | Chrome 159 | Edge 159 | Firefox 159 | Safari 18 以上（未實測） | 遊戲的處理 |
| --- | --- | --- | --- | --- | --- |
| WebGL2 擴充 | 右列各項都有 | 同 Chrome | 沒有 `KHR_parallel_shader_compile`、`WEBGL_multi_draw`、`EXT_color_buffer_half_float`、計時查詢 | 有平行編譯與半浮點；沒有計時查詢 | HDR 用 `EXT_color_buffer_float` 即可（實測 Firefox 為半浮點 HDR）；著色器都在載入時編譯 |
| 滑鼠鎖定 | 有，原始輸入 | 有，原始輸入 | 有；原始輸入回 `NotSupportedError` | 有；原始輸入 18.4 起 | 自動退回一般鎖定（受系統滑鼠加速影響） |
| 鎖定（sandbox iframe） | 通過 | 通過 | 可鎖定、解除後暫停；合成滑鼠的轉向量與其他瀏覽器不同（0.018 與 −0.092 rad），原因未查，真的滑鼠未驗證 | 未實測 | 相同流程 |
| Gamepad API | 有，含震動 | 有，含震動 | 有，沒有 `playEffect` 震動 | 有，震動 16.4 起 | 沒有震動時略過 |
| Web Audio | 完整 | 完整 | 沒有 `AudioListener.positionX`、`OfflineAudioContext.suspend` | 完整（14.1 起） | 聽者位置退回舊版 `setPosition` |
| localStorage（sandbox iframe） | 可用，重新載入後保留 | 同左 | 同左 | 可能是暫時的，見下 | 不可用時退回記憶體；雲端存檔與匯出 |
| IndexedDB（sandbox iframe） | 可用 | 可用 | 可用 | 未實測 | 遊戲沒有使用 |
| CSS（`:has`、`color-mix`、圓錐漸層遮罩、`clip-path`、`inset`、`contain`） | 支援 | 支援 | 支援 | 支援 | 不需後備 |
| `performance.memory` | 有 | 有 | 沒有 | 沒有 | 只有除錯與探針使用 |
| 計時精度 | 0.1 ms | 0.1 ms | 1 ms | 未實測 | 只影響除錯數字 |

Safari 的風險（沒有實機，**全部未實測**）：

1. 存檔可能不保留：WebKit 的說明寫第三方 iframe 的 localStorage 依上層網站分割，而且是暫時的（關閉瀏覽器後消失）；另有 7 天沒有互動就清除的規則。遊戲在平台上正是跨來源 iframe。後備是帳號雲端存檔與設定頁的匯出。需要實機確認；訪客玩家可能每次重開都從頭開始。
2. 滑鼠鎖定：18.4 起支援原始輸入與 Promise，18.0–18.3 走舊版流程（等 `pointerlockchange`，程式已有）。WebKit 有「啟用全螢幕 API 時滑鼠鎖定失效」的錯誤回報，全螢幕與鎖定的組合要實測。
3. 音訊：Safari 會讓 AudioContext 進入 `interrupted` 狀態（例如切到背景）。程式只看是不是 `running`，不是就在下一次操作時恢復，邏輯上涵蓋，未實測。
4. 沒有 `requestIdleCallback`：背包等畫面的閒置預先排版改用計時器（`main.ts` 已有判斷），第一次開啟可能較慢。
5. 外觀：18.0–18.1 沒有 `scrollbar-width`，26.2 前沒有 `scrollbar-color`，捲軸用系統樣式；`user-select` 由建置工具補上 `-webkit-`。遊戲用到的其他語法（`:has`、`color-mix`、圓錐漸層遮罩、`inset`、`steps(jump-none)`）在 18 之前就支援；沒有用 `backdrop-filter`、CSS 巢狀與 container query。
6. WebGL2 在 Safari 走 Metal，效能與著色器編譯時間未知；WASM（Rapier、Recast）不需要 SharedArrayBuffer。

「相容性」任務沒有勾選：Safari 沒有實測，Firefox 與 Edge 也只有 headless。

# M5-05 Playroom SDK：排行榜與雲端存檔

- 里程碑：M5 成長、終局與上架
- 前置：M2-04、M5-03
- 狀態：完成（管理預覽 SDK 診斷與真實帳號未驗證，見驗收與實作紀錄）

## 目標

接入平台的帳號成績與雲端進度：已登入的玩家有排行榜與跨裝置存檔；訪客或 SDK 不可用時，遊戲照樣完整可玩。

## 開始前讀

- 平台規格「帳號成績 SDK 與排行榜」、「帳號雲端進度存檔」；顯示玩家生涯資料時加讀「帳號設定與生涯隱私」；預覽時核對「管理預覽 SDK 診斷」。
- [版本與升級指引]（SDK 使用固定版本）、[存檔相容規格]。

## 設計

- SDK 是選填的：未登入或 SDK 不可用時，遊戲照常可玩；遊戲不取得平台憑證，也不呼叫帳號或管理 API。
- 排行榜：依 Manifest Schema，`leaderboard` 是單一物件（實作前以規格確認），所以要選一個指標：
  - 候選 A：深潛最深層數（`order: desc`，單位「層」）。
  - 候選 B：跑酷計時賽最佳時間（`order: asc`，單位「毫秒」）。
  - 使用者已選 A（深潛最深層數）。
  - 設定 `minScore`／`maxScore`，防止不合理的分數。
- 雲端存檔：manifest 改成 `schemaVersion: 2`，並宣告 `cloudSave.readableFormats`／`writeFormat`，對應 M2-04 存檔的 `format`；本機與雲端的衝突依規格處理；離線時以本機為準，恢復後依規則同步。

## 任務

- [x] 依版本指引固定 SDK 版本並接入（照規格提供的方式，不自行呼叫 API）。
- [x] 排行榜回報（深潛最深層數）；SDK 沒有查詢排行的方法，所以遊戲內只顯示回報狀態與已保存的層數，名次請玩家看平台頁面。
- [x] 雲端存檔讀寫、衝突處理、狀態提示（已同步／未登入／同步失敗）。
- [x] `game.json` 更新為 schemaVersion 2，並通過 `check:dist` 與平台驗證。

## 交付（給後續計畫）

- SDK 整合與雲端存檔（M5-08 的驗收項目）。
- `src/platform/`：`PlatformClient`（SDK 的介面，測試可換成假的實作）、`ScoreReporter`／`RankGuard`（排行榜）、`CloudSync`（同步狀態機）、`cloudCodec`（上傳的資料表示）、`config.ts`（所有數值）、`setup.ts`（接線）。介面在 `src/ui/platform/`，字串在 `src/i18n/zh-TW.platform.ts`。
- 新增會讓成績失真的除錯網址旗標時，要加進 `UNRANKED_FLAGS`。存檔格式升版時，`game.json` 的 `cloudSave` 必須一起改（有測試核對）。
- 升級 SDK：替換 `public/playroom-sdk.js` 與 `src/platform/playroom-sdk.d.ts`，更新 `scripts/check-dist.mjs` 的 `SDK`。
- `npm run sim` 可用「SDK 情境」或 `?sdk=<情境>` 模擬登入、訪客、預覽、失敗、逾時、限流、回應遺失與衝突；預設 `off`（平台不回應）。

## 驗收

- [ ] 訪客、已登入、SDK 不可用三種情況都能完整遊玩。（單元測試與瀏覽器情境 `platform` 通過：三種情況都能開始遊玩並存檔；沒有真人從開始玩到結束。）
- [x] 分數上下限符合 manifest；存檔衝突情境依規格測試通過（單元測試，真正的 SDK 檔案對模擬平台）。
- [ ] 管理預覽的 SDK 診斷沒有錯誤。（**未驗證**：需要人工在平台管理後台預覽。）

## 實作紀錄

### 規格依據

- 平台 `main`（commit 59a10e5）：`game-development.md` 的開發契約、最小成品、建置與打包、執行環境、帳號成績 SDK 與排行榜、帳號雲端進度存檔、管理預覽 SDK 診斷、帳號設定與生涯隱私、驗收與上架；`game.schema.json`、`sdk-versioning.md`、`save-compatibility.md`、`command-contracts.md`。
- SDK 1.1.0（協定 v1），來源 `examples/starter/`，最後修改於 commit 81cf281，與 `.playroom/tools/playroom-game-tools-1.2.0.zip` 內的檔案相同。讀過內容：只用 postMessage 與計時器，沒有連網或存取儲存空間。
  - `playroom-sdk.js` SHA-256 `cadcf84cdb5322226567984bcf31b17a8f1eb47904b836effa0c1e7cb4827258`（`check:dist` 核對）
  - `playroom-sdk.d.ts` SHA-256 `46d85fb84e70530144557b451dad3cd1c4081f966a0e73ca7416a6ba653863d1`

### 決定與數值

- 載入：標題畫面出現後才在背景動態載入 SDK，不影響啟動時間；沒有嵌入平台時不載入。載入失敗或 12 秒內沒有就緒都視為平台不可用，不顯示錯誤畫面。
- 排行榜 `delve-depth`，`desc`，單位「層」，`minScore` 1（0 = 沒有紀錄）、`maxScore` 999。深潛狀態只在記憶體、重新整理就結束，每層是一場完整任務；以每層最短 2–3 分鐘估計，999 層要連續 33–50 小時不死，真人不可能碰到。成績不分難度。
- 每一層開一局。刷新本機紀錄時立即回報；沒有刷新但比這次開啟已回報的更深時，下潛結束後回報（紀錄可能是登入前留下的）。分數只取自剛完成的層，不讀存檔，所以改存檔或匯入別人的存檔不會產生成績。失敗時以同一局、同一個分數重試（5、30、120 秒）；待送的成績不寫入儲存空間，不會送到別的帳號。
- 作弊防護：`#debug`、`#nolock`、`#mission`、`#biome`、`#room`、`#training` 等旗標，或開過調參面板，直到重新整理前都不回報，任務終端會說明原因。
- 雲端資料：存檔 `format` 維持 1。最壞情況（背包、倉庫、裝備、軍需官、買回全滿）的存檔 JSON 是 204,958 位元組，超過平台的 64 KiB，所以以 gzip + base64 包裝後上傳，共 39,792 位元組（上限的 61%），解開後逐字相同。瀏覽器沒有 `CompressionStream` 時直接放 JSON；仍超過上限就停止上傳並顯示大小，不刪減資料。解壓縮上限 4 MiB。
- 雲端內容先經與匯入相同的檢查；較新的格式停止寫入，損毀時由玩家決定是否取代。
- 自動處理只限於：本機是雲端的延續（上傳）、本機沒有任何進度（載入）、本機自上次同步後沒有變動且是同一份進度（備份後載入）。其他情況都由玩家選擇，包括帳號沒有存檔但本機有進度（規格不允許自動匯入訪客進度）。選擇畫面在標題或暫停選單自動打開一次，之後從設定頁打開。
- 被取代的一份存在 `shardwake:cloud:v1:backup`（最多 3 份），可從設定頁還原；備份寫不進去就不取代。同步紀錄存在 `shardwake:cloud:v1`。
- 寫入節流：一般存檔 60 秒，任務、深潛、暫停、分頁隱藏等檢查點 15 秒；重試 5、20、60 秒，之後每 5 分鐘；限流等 90 秒。進度指紋忽略存檔時間、遊玩時間與備彈，所以只有這些改變時不上傳。
- 不顯示玩家名稱或生涯資料，隱私規格不適用。

### 偏離計畫之處

- 沒有遊戲內的名次列表：SDK 1.1.0 沒有查詢方法，規格也不允許遊戲直接呼叫排行 API。

### 驗證

- `tests/playroom-sdk.test.ts` 50 項；完整測試 1231 項通過、2 項略過；typecheck、build、check:dist 通過。
- 平台固定工具 1.2.0 離線執行：`pack-game` 與 `validate-game` 都通過（輸出在暫存資料夾）。
- 沒有修改既有測試或瀏覽器情境的預期。

### 合併後的整合與瀏覽器檢查

- `platform` 通過（平台模擬頁的跨來源 iframe、真正的 SDK）；`iframe`、`save`、`loop`、`endgame`、`gamepad` 重跑通過。截圖 `M5-05-choice.png`、`M5-05-settings.png`。
- 情境的修正：`platform` 等模擬頁的腳本載入後才讀取；`loop`、`iframe` 換網址時加上查詢字串，確保重新載入（模擬頁改版後只改 hash 會沿用已啟動、沒有 `#nolock` 的遊戲）。情境加入：全程只用模擬手把、字體 130%、色盲模式；任務中選「使用雲端」會被擋下並說明原因；從設定頁開啟選擇畫面；載入後深潛紀錄、難度解鎖、工坊上限、等級與終端的生態區選擇都更新；還原備份再換回。
- 手把與無障礙設定存在瀏覽器的設定，不在存檔裡，所以載入雲端後維持這台裝置的設定。
- 修正：載入雲端後狀態會顯示「有新進度，稍後自動上傳」，最長到下次上傳的時間；內容相同，改成直接顯示已同步。
- `UNRANKED_FLAGS` 加入 `biome`；測試會檢查 `main.ts` 讀取的每個網址旗標都在清單內。新的調參頁都在同一個面板，開過就不列入。

### 未驗證

- 管理預覽的 SDK 診斷、真實帳號的成績與雲端存檔、兩台真實裝置之間的同步。

[版本與升級指引]: https://raw.githubusercontent.com/TommyLamm/playroom-platform/main/docs/game-dev/sdk-versioning.md
[存檔相容規格]: https://raw.githubusercontent.com/TommyLamm/playroom-platform/main/docs/game-dev/save-compatibility.md

# M2-04 本機存檔系統

- 里程碑：M2 刷寶核心
- 前置：M2-01
- 狀態：完成

## 目標

讓拿到的裝備在重新整理後還在；存檔可以安全升級格式，而且儲存不可用時遊戲照樣可以玩。

## 開始前讀

- 平台規格「執行環境」中的 `localStorage` 規則。
- [存檔相容規格]：現在就照它設計格式版本，M5-05 接雲端存檔時才不用重做。

## 設計

- key：`shardwake:save:v1`（設定仍在 `shardwake:settings:v1`）。程式中寫 `save:v1`，`GameStorage` 自動加前綴。
- 內容（格式 1；依現有程式碼修正：武器欄有 5 格與手上的欄位，M2-03 的備彈池與掉落保底也要保存）：`{ format: 1, savedAt, gameVersion, profile: { createdAt, playTime }, inventory, equipped: { weapons, activeSlot }, currencies: { credits }, ammo, unlocks, progression（預留）, stats, loot: { pity } }`。
- 寫入：拾取、裝備變更、離開任務、暫停時節流寫入；保留上一份備份 `shardwake:save:v1:backup`；寫入失敗（容量不足或不可用）時提示，但不中斷遊戲。
- 讀取：驗證結構與版本、保留未知欄位；損毀時改用備份；兩者都失敗時以新存檔開始，並保留損毀資料供匯出（`shardwake:save:v1:corrupt`）。
- 遷移：`migrations[format]` 逐版升級，每次改格式都加測試。
- 手動備份：匯出／匯入存檔字串。
- 預覽版與已發布版共用遊戲來源，可能共用存檔，所以新版本必須讀得懂舊格式；舊版本讀到新格式時不能覆蓋它。
- `format` 整數之後對應 manifest 的 `cloudSave.readableFormats`／`writeFormat`（`READABLE_SAVE_FORMATS`、`SAVE_FORMAT`）。

## 任務

- [x] `save/SaveSystem.ts`、`save/schema.ts`、`save/migrations.ts`。
- [x] 設定頁新增「存檔」：匯出、匯入、刪除存檔（二次確認）、顯示「目前無法存檔」狀態。
- [x] 背包、裝備、貨幣接上存檔。

## 交付（給後續計畫）

- `SaveSystem.load / save / subscribe()` 與遷移框架（M4、M5 擴充存檔內容時沿用）。
- 實際 API（見實作紀錄）：
  - `SaveSystem`：`load()`、`save(reason)`、`request(reason)`（節流）、`flush(reason)`（立即）、`update(realDt, playing)`、`subscribe(listener)`、`register(participant)`（`{ id, write(data), read(data, cause) }`）、`exportString()`／`importString()`／`exportRawString()`、`deleteSave()`、`status`。
  - `schema.ts`：`SaveData`、`parseSave`、`serializeSave`、`SAVE_FORMAT`、`READABLE_SAVE_FORMATS`。
  - `migrations.ts`：`SAVE_MIGRATIONS`、`ITEM_MIGRATIONS`。
  - `SaveBinding.ts`：`setupSave`、`loadoutParticipant`、`saveNotice`。
  - 設定頁的額外頁籤：`SettingsScreen` 的 `extraPages`（之後的頁面可沿用）。

## 驗收

- [x] 測試：存讀往返一致；損毀資料會改用備份；舊格式可以遷移；儲存不可用時遊戲可玩。（`tests/save.test.ts` 30 項；舊格式遷移用注入的假想格式 2 驗證框架，目前沒有真正的舊格式）
- [x] 實機：重新整理後，背包與裝備完全一致。（headless Chrome 實測 `check:browser` 的 `save` 情境；真人遊玩未驗證，見下）

## 實作紀錄

### 完成內容（2026-12-10）

- 新檔：
  - `src/save/schema.ts`：格式型別、`createSaveData`、`parseSave`（驗證、遷移、修正、保留未知資料）、`serializeSave`、`utf8Bytes`。
  - `src/save/migrations.ts`：`SAVE_MIGRATIONS`、`ITEM_MIGRATIONS`（目前都是空的）、`migrateSave`、`migrateItem`。
  - `src/save/SaveSystem.ts`：讀取順序（主存檔 → 備份 → 新存檔）、節流寫入與備份輪替、狀態與事件、匯出／匯入、刪除、保護模式。
  - `src/save/SaveBinding.ts`：`loadoutParticipant`（背包、武器欄、晶幣、備彈、保底）、`setupSave`（寫入時機、統計、HUD 訊息、調參面板「存檔」）、`saveNotice`。
  - `src/save/index.ts`、`src/ui/menu/SavePage.ts`（設定頁「存檔」）。
  - `tests/save.test.ts`（30 項）。
- 改動：
  - `GameStorage.hasBackend`：有沒有 localStorage 後端。
  - `Backpack.restore()`：讀檔時取代內容。
  - `SettingsScreen` 支援額外頁籤；文字框內不觸發 [／] 切換頁籤。
  - `menuStatus` 加 `saveNotice`：標題與暫停選單顯示存檔問題。
  - `main.ts` 接線、i18n 字串、`menu.css` 存檔頁樣式。
  - `check:browser` 新增 `save` 情境，擴充 `nostorage` 情境。

### 存檔格式（格式 1）與版本

- **key**：`shardwake:save:v1`（主存檔）、`shardwake:save:v1:backup`（上一份）、`shardwake:save:v1:corrupt`（讀不出來的原始資料，JSON 字串陣列，最多 3 筆）。
- **key 與格式的版本**：key 的 `v1` 是存放位置的版本，只有整個存放方式改變時才換；內容格式由 `format` 欄位管理。
- **既有 key 不動**：`settings:v1`、`bindings:v1` 等的 key 與格式都沒有改。
- **內容**：
  - `format`、`savedAt`、`gameVersion`。
  - `profile { createdAt, playTime }`：遊玩時間只計 playing 模式，存到 0.1 秒。
  - `inventory`：`SerializedItem` 陣列，各自帶物品格式 `format: 1`。
  - `equipped { weapons: (SerializedItem | null)[5], activeSlot }`：null 代表 M1 原型武器。
  - `currencies { credits }`、`ammo { normal, special, heavy }`（單位）。
  - `unlocks: []`、`progression: {}`：預留。
  - `stats { weaponsLooted, creditsEarned, chestsOpened, targetsKilled }`、`loot { pity }`。
- **大小**：新存檔約 0.35 KiB。滿背包（60 件，含傳說與原型）加 5 欄傳說裝備約 34.7 KiB，在雲端存檔的 64 KiB 上限內，層數遠低於 32（測試檢查）。超過 56 KiB 時主控台警告。
- **M5-05**：manifest 宣告 `cloudSave: { readableFormats: READABLE_SAVE_FORMATS, writeFormat: SAVE_FORMAT }`，目前是 `[1]` 與 `1`。

### 遷移與相容策略

- **逐版遷移**：讀取時依 `SAVE_MIGRATIONS[n]`（n → n + 1）升級到 `SAVE_FORMAT`。物品另有 `ITEM_MIGRATIONS`，依物品自己的 `format` 升級。
  - 遷移只處理 JSON 複本，不依賴資料表。
  - 缺少步驟或遷移丟例外時，這份存檔視為無法讀取，改用備份。
  - 遷移後立即寫回新格式；遷移前的舊內容移到備份，可以回退。
- **規格的要求**：格式號是識別碼，平台不做大小推論。本機依然用連續整數，好寫成遷移鏈。
- **未知資料原樣保留並寫回**：
  - 頂層、`profile`、`equipped` 中不認得的欄位，以及整個 `progression`。
  - 不認得的貨幣與統計。
  - 無法解讀的物品（較新的原型、較新的物品格式）放在 `inventory` 末尾。
  - 無法解讀的已裝備物品移到 `inventory` 末尾保留，欄位改用原型武器。
- **較新格式的存檔進入「保護模式」**：
  - 本次不讀取也不寫入，不能匯入；可以「匯出原始資料」帶到新版本。
  - 「刪除存檔」（二次確認）會解除保護模式。
- **其他分頁或版本寫過主存檔**：每次寫入前先讀主存檔，內容和自己上次寫的不同時：
  - 較新格式：停止寫入並進入保護模式。
  - 同格式：把它移到備份後覆寫（後寫入的為準）。
  - 讀不出來：先存進損毀紀錄再覆寫；存不進去就進入保護模式，不覆寫。
- **損毀資料無法另外保存時**（例如容量已滿）：同樣進入保護模式，不覆寫損毀的主存檔。

### 決定與理由

- **寫入時機**：
  - 背包內容（`Backpack.version`）或武器欄的武器改變時節流寫入，最短間隔 2 s。
  - 暫停、返回標題、`level:unloaded`（離開任務）、`visibilitychange` 切到背景、`pagehide` 時立即寫入。
  - 遊玩中每 60 s 自動存檔，涵蓋遊玩時間與備彈這類不觸發存檔的變化。
  - 數值在 `SAVE_CONFIG`，調參面板「存檔/節流」可調。
- **備份輪替**：每次寫入前把「上一份完好的存檔」寫到備份，內容相同時不重寫。從備份讀檔時盡快寫回主存檔；損毀的主存檔已先存到損毀紀錄。
- **寫入方式**：存檔用 `GameStorage.trySetString`。寫入失敗（配額）時不讓整個 `GameStorage` 退回記憶體，設定與按鍵照常保存。存檔本身：
  - 狀態變成 `failed`，HUD 提示一次。
  - 保持待寫入，下次再試；恢復後提示「已恢復存檔」。
- **儲存不可用**（localStorage 不存在或丟例外）：狀態為 `memory`，資料留在記憶體，拾取、匯出、匯入、刪除都照常。提示的位置：
  - 選單沿用既有的「目前無法存檔」提示，字串改成「設定與進度只保留到關閉頁面」。
  - 設定頁「存檔」顯示原因。
- **保存的範圍**：
  - **備彈池**：計畫原文沒有列，但重新整理就補滿會變成漏洞，所以一併保存。讀檔時夾在上限內；缺少時用開局量。
  - **掉落保底**：M2-03 註明「存檔是 M2-04」，一起保存在 `loot.pity`。
  - **activeSlot**：重新整理後拿回原本手上的武器。
- **統計**：武器拾取數、晶幣總額、開箱數、擊毀數。直接累加在存檔資料上，不單獨觸發存檔。
- **武器欄的物品**：以 `Backpack.equippedAt(slot, 武器 id)` 判斷。調參面板「生成器」不經背包直接裝備的武器不存成物品，重新整理後該欄恢復原型武器，和 M2-03 的規則一致。
- **讀檔、匯入、刪除時的武器欄**：沒有物品的欄位恢復 M1 原型。
- **不丟物品**：存檔中的物品超過背包容量時仍全部放入；武器欄比目前多時，多出的物品放進背包；資料表產生不了武器時放回背包。
- **`#demo` 與 `#cover` 不讀寫存檔**：示範錄影以預設武器錄製，封面模式不寫入玩家資料。
- **匯出、匯入**：
  - 匯出字串：`SHARDWAKE-SAVE:` 加上 UTF-8 JSON 的 base64，純 ASCII，貼到聊天或筆記不會變形。匯入時也接受直接貼上的 JSON。
  - sandbox iframe 不允許下載與彈出視窗，所以用文字框。剪貼簿可用時同時複製，否則全選文字框並提示按 Ctrl+C。
  - 匯入前的進度移到備份。
- **二次確認**：「匯入存檔」與「刪除存檔」第一次點擊只把按鈕變成「再按一次…（秒數）」，4 秒內再按才執行。沒有用瀏覽器的 `confirm()`：sandbox iframe 可能不允許，也會打斷 Pointer Lock。
- **刪除存檔**：刪除主存檔、備份與損毀紀錄，以新存檔重新開始並立即寫入；設定、按鍵、預設組合與錄影不受影響。
- **時間顯示**：用固定格式 `HH:MM:SS`、`YYYY-MM-DD HH:MM`，不用 `toLocaleTimeString`（headless 顯示成 `11:41:10 PM`）。
- **調參面板「存檔」**（開發用）：
  - 監看：狀態、讀檔來源、大小、內容摘要、遊玩時間。
  - 按鈕：「立即存檔」、「重新讀取」、「模擬主存檔損毀並重新讀取」、「刪除存檔（不確認）」。

### 讀過的規格

- [開發與發布標準]「執行環境」：`localStorage` key 由遊戲管理；預覽與已發布版本共用來源，可能共享存檔；升級格式要相容，儲存不可用時仍能遊玩。
- [開發與發布標準]「帳號雲端進度存檔」：
  - `data` ≤ 64 KiB、≤ 32 層、只含有限數字。
  - `formatVersion` 由遊戲管理遷移；讀取失敗不能當成空存檔。
  - 訪客的本機存檔不自動匯入帳號。
- [存檔相容規格]：
  - `readableFormats`／`writeFormat` 的格式號是識別碼，沒有大小推論。
  - 不相容時停止寫入、不覆蓋。
  - 快照與恢復只在伺服器端，不涵蓋 localStorage。
- 沒有缺少的規格。

### 實測

- **四項檢查**：`npm run typecheck`、`npm test`（39 檔，791 項通過、2 略過）、`npm run build`、`npm run check:dist`（10 個檔案、6.48 MiB）通過。
- **`npm run check:browser`**（Chrome headless、GTX 1650）：14／14 通過。
  - `save`：
    - 用拾取流程放入背包 3 件（稀有、傳說、原型）、長按裝備一把史詩霰彈槍、晶幣 321。關閉無限備彈後特殊備彈 17，暫停後重新整理：背包、武器欄（含原型欄）、晶幣、備彈完全一致，讀檔來源為主存檔。
    - 設定頁「存檔」顯示「已存檔 HH:MM:SS」。
    - 截斷主存檔後重新整理：改用備份，損毀紀錄存在，標題選單提示「已從備份讀取」。
    - 在設定頁用按鈕：匯出（`SHARDWAKE-SAVE:` 字串）→ 刪除（第一次只進入確認）→ 再按一次刪除（背包 0）→ 貼上字串匯入兩次（背包回到 3、晶幣 321）。
    - 最後刪除存檔：只剩新的 `shardwake:save:v1`，武器欄回到原型。
  - `nostorage`（localStorage 丟 SecurityError）：存檔狀態 `memory`；拾取、存檔、匯出照常；設定頁顯示「目前無法存檔」。
  - 其他情境不變。`demo` 與 `iframe`（`#demo`）在存檔停用下連招完成；`drops` 之後的存檔不影響後續情境。
- **截圖**：設定頁「存檔」用 `check:browser -- --only save --shots <資料夾>` 擷取，目視確認版面；沒有存進 `docs/screenshots`。

### 未驗證

- 實際 Playroom iframe（`/games/shardwake/<version>/`、`/preview/...`）內的 localStorage 行為與配額。M1-02 已在平台模擬頁的跨來源 sandbox iframe 驗證設定能保存，存檔用同一個 `GameStorage`，但沒有在模擬頁內重新整理驗證存檔。
- 預覽版與已發布版實際共用存檔、同時開著時的寫入，以及多個分頁同時遊玩。只有單元測試模擬「其他分頁寫入」。
- 真人遊玩：
  - 長時間遊玩時，自動存檔是否造成可察覺的卡頓。每次寫入約 0.4–35 KiB 的同步 localStorage 寫入，加上備份約兩倍，未在有頭瀏覽器量測。
  - 按 F5 或關閉分頁時，最後 2 秒內的變更是否都存到（依賴 `visibilitychange`／`pagehide`）。
- 剪貼簿在實際 Playroom iframe 內是否可用。文字框全選的備援已在 headless 驗證。
- Safari、Firefox 的隱私模式。只用 headless Chrome 的 SecurityError 與單元測試的配額錯誤模擬。
- 真正的舊格式遷移：目前只有格式 1，遷移框架用假想的格式 2 測試。

[存檔相容規格]: https://raw.githubusercontent.com/TommyLamm/playroom-platform/main/docs/game-dev/save-compatibility.md
[開發與發布標準]: https://raw.githubusercontent.com/TommyLamm/playroom-platform/main/docs/game-dev/game-development.md

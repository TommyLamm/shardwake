# M2-06 裝備模組與 v0.2.0

- 里程碑：M2 刷寶核心
- 前置：M2-05
- 狀態：完成（v0.2.0 發布尚未取得授權，未執行）

## 目標

讓移動能力也成為刷寶的一部分，並發布 v0.2.0。

## 設計

- 護盾模組：容量、回復延遲、回復速度，加上詞綴（破盾時爆炸、破盾時加速、護盾全滿時傷害加成⋯⋯）。
- 推進器模組：Dash 充能數與回充、噴射燃料、二段跳強化（傳說詞綴：三段跳）。
- 抓鉤模組：冷卻、射程、拉力、脫鉤效果（脫鉤震波、勾到敵人時把敵人拉近）。
- 所有能力數值都由「基礎 MovementConfig × 裝備修正 ×（之後的）技能與增益」計算，不直接修改 config 物件。

## 任務

- [x] `stats/StatAggregator.ts`：基礎 → 裝備 →（之後的）技能、增益 → 最終數值；有快取與失效機制。
- [x] 模組生成器（沿用 M2-01 的架構）與模組裝備欄介面。
- [x] HUD 依最終數值顯示（例如 Dash 變成 3 格）。
- [ ] 依 PLAN.md 的「發布流程」發布 v0.2.0（需授權）。——尚未取得授權，未執行（版本號仍為 0.1.0，未打包 ZIP、未推 tag、未建 Release、未操作平台）。

## 交付（給後續計畫）

- `StatAggregator`（M5-01 的技能、M5-02 的超載、M3-03 的精英效果共用）。

## 驗收

- [x] 測試：StatAggregator 的疊加順序與快取失效正確。
- [x] 實機：換推進器模組後，Dash 次數立即改變並反映在 HUD。（headless Chrome `check:browser -- --only gear` 以模擬輸入長按 E 驗證：Dash 2 → 3、HUD 3 格、重新整理後仍在；真人遊玩未驗證）
- [x] v0.2.0 依發布流程完成，或記錄尚未取得授權。（已記錄：尚未取得授權，見實作紀錄）

## 實作紀錄

### 做了什麼

- **玩家數值**（`src/stats/`）：`StatAggregator<K>` 依 base → gear → skill → buff 計算，每層先加後乘，套用規則（整數、上下限）；每個數值依（修正版本、基礎值）快取，調參面板改 `MovementConfig`／`PlayerHealthConfig` 的基礎值也會自動失效；`setSource`（整組換掉同一來源）、`addModifier`（回傳移除函式）、`removeSource`、`clearLayer`、`breakdown`（逐層明細）、`preview`（換掉來源後的預覽，不改目前狀態）、`subscribe`、`counters`。`PlayerStats` = 25 個 `MovementConfig` 能力數值 + 護盾三項（`maxShield`、`shieldRegenDelay`、`shieldRegenRate`）+ 倍率兩項（`moveSpeed`、`weaponDamage`，基礎 1）。
- **接線**：`Abilities.stat()` 改讀彙整的最終值（`ABILITY_STATS` 移到 `stats/PlayerStats.ts` 並轉匯出）；`AbilityModifiers` 接上彙整時寫入 buff 層（來源 `mod:<source>`），沒接時維持 M1-07 的獨立行為。`PlayerHealth` 讀護盾三項的最終值（每步同步上限）。移動速度倍率乘進 `getMoveSpeedScale`，武器傷害倍率經 `PerkHost.damageMult` 乘進 `LiveStats.damageMult`。設定物件本身不被修改。
- **模組**（`src/gear/`）：`ModuleTables`（3 種模組欄各 3 個基礎數值、19 個詞綴含 3 個傳說詞綴、稀有度詞綴數、名稱形容詞、`MODULE_CONFIG`）、`ModuleItem`（`kind: 'module'`，物品格式 `MODULE_ITEM_FORMAT = 1`，只存正規化擲骰值）、`ModuleGenerator`（沿用 M2-01：種子 → 固定順序的亂數消耗，指定條件不改變其他擲骰；詞綴等級沿用 M2-02 的 T1–T3 解鎖）、`GearPerks`（事件效果）、`GearSystem`（每步比對模組欄，改變時 `setSource('gear:<欄>')` 整組換掉並重建該欄的效果；暫時效果寫入 buff 層 `gearbuff:<id>` 並到期移除；死亡、換關卡時清除）、`ModuleModel`（地面模型）、`GearSetup`（main 只呼叫一次）。
- **詞綴效果**：破盾震波（`WeaponManager.shockwave()`，沿用詞綴的震波佇列與特效）、破盾加速、滿盾增傷、擊毀回盾、第二口氣（傳說）、額外 Dash、Dash 距離、跳躍、噴射推力、Dash 回盾、三段跳（傳說）、抓鉤最高速度、抓鉤起跳、快速回收、脫鉤震波、拉扯、彈弓（傳說：脫鉤往視線加速 + 冷卻縮短）。
- **介面**：背包左側 3 個模組欄（空欄可點、顯示裝備提示；有模組時顯示名稱與稀有度）；模組格子（類型用青色、顯示詞綴數、與同欄模組比較 ▲▼）；模組詳細（基礎數值條與同欄比較、「裝備後的最終數值」或「卸下後的最終數值」預覽、詞綴、裝備／卸下／鎖定／垃圾／分解）；模組頁的「模組」篩選。地上的模組有模組卡（`ui/ModuleCard.ts`，與武器物品卡同樣式），顯示同欄比較與裝備後預覽。HUD 的 Dash 格數、護盾條本來就讀最終值，換模組後立即反映。效果觸發時 HUD 訊息（破盾震波、破盾加速、第二口氣、拉扯、彈弓、脫鉤震波）。
- **掉落**：`DropSourceDef.modules`（一般敵人 10%、精英 40%、Boss 必定 1–2 個、寶箱 50%），在其他掉落之後擲骰（不改變 M2-03 的亂數序列），稀有度用同一組權重但不計入也不更新保底。地上的模組與武器共用 BatchedMesh、材質、光柱與 `maxWeapons` 上限（`GroundVisuals.acquireCustomGeometry`），點按 E 放入背包、長按 E 裝備到自己的模組欄（原本的模組放回背包，滿了丟在腳邊）。拾取音效沿用武器。
- **存檔**：沿用 `save:v1` 格式 1（見偏離）。背包的模組以 `kind: 'module'` 存在 `inventory`；模組欄存在 `equipped.modules`；統計多了 `modulesLooted`。模組物品有自己的遷移表 `MODULE_ITEM_MIGRATIONS`（目前沒有步驟）。
- **調參面板**：「裝備模組」（設定、監看：模組欄／暫時效果／快取命中與重算／有修正的最終數值；操作：裝備隨機模組、裝備指定詞綴模組、卸下全部、清除暫時效果）；「掉落」多了「3 種模組」按鈕與每個來源的模組掉落數量；「背包/測試」的清空背包保留模組欄。`#debug` 多了 `playerStats`、`gear`。
- **測試**：`tests/gear.test.ts`（28 個：疊加順序與規則、快取命中／失效、基礎值改變失效、preview、Abilities／PlayerHealth 接線、生成可重現與詞綴數、說明文字與效果一致、序列化與未知詞綴、地面模型、GearSystem 換裝與各效果、背包與 Inventory 模組欄、存檔往返／舊存檔／未知欄位保留、掉落表）；`tests/drops.test.ts` 加地上模組；`tests/inventory.test.ts` 加模組欄篩選。`check:browser` 加 `gear`。

### 偏離計畫

- **存檔格式不升版**：模組是「加欄位」的相容變更，`SAVE_FORMAT` 維持 1、沒有新增 `SAVE_MIGRATIONS` 步驟。M2-05 以前的版本讀到新存檔時，會把模組當成無法解讀的物品原樣保留、把 `equipped.modules` 當成不認得的欄位保留（M2-04 的保留機制），不會刪除；舊存檔沒有 `equipped.modules` 時讀成三個空欄。若升版，舊版本會進入保護模式而無法遊玩，所以選擇不升版。
- **「拉扯」的範圍**：抓鉤發射時沿視線查詢第一個敵人碰撞體（`QueryMask.hitscan`），命中時把它拉向玩家（`Damageable.pull`，目前只有訓練無人機實作）並套用弱點標記；不是「鉤爪勾住敵人」（M1-07 的抓鉤只勾世界）。M3 的敵人實作 `pull` 後沿用。
- **推進器的「Dash 充能」**：基礎數值是 Dash 回充、噴射燃料、燃料回充；Dash 充能 +1 是詞綴（「額外 Dash」），否則每個推進器都會讓 Dash 變 3 格。二段跳強化是「跳躍」詞綴（二段跳速度），三段跳是傳說詞綴（`doubleJumpCount +1`）。
- **原型稀有度的模組**降為傳說（沒有原型模組）。
- 計畫沒有寫的：武器傷害與移動速度兩個倍率數值（滿盾增傷、破盾加速用）、模組卡、裝備後預覽、模組分解。

### 數值（設計值，未經試玩調整）

- 基礎數值（擲骰 0–1 內插，擲骰 1 最好）：護盾容量 +10–40（隨等級每級 +3%）、回復延遲 ×1–0.75、回復速度 ×1–1.4；Dash 回充 ×1–0.8、噴射燃料 ×1–1.35、燃料回充 ×1–1.3；抓鉤冷卻 ×1–0.75、射程 ×1–1.2、拉力 ×1–1.3。
- 詞綴數：普通 0、精良 1、稀有 1、史詩 2、傳說／原型 2 + 1 傳說詞綴。冷卻：破盾震波 8 s、第二口氣 20 s、Dash 回盾 2 s、脫鉤震波 3 s；拉扯 16 m/s、標記 4 s。
- 分解：與同稀有度武器相同的碎片 × `MODULE_CONFIG.salvageMult`（1）。
- 掉落：見上方「掉落」。

### 效能

- `npm run perf -- --width 1920 --height 1080`（同步吞吐量）：高畫質平均 4.60 ms、p99 5.5 ms；中畫質 3.43／4.4 ms；低畫質 1.67／3.0 ms（與 M2-05 的 4.84／6.9 ms 同一範圍）。地上的模組與武器共用 BatchedMesh，`check:browser` 的 `gear`／`drops` 著色器程式數 40 → 40。`GearSystem.step` 沒有每步配置；玩家數值的 `get` 在修正沒改變時只是快取命中。

### 驗證結果

- `npm run typecheck`、`npm test`（41 個檔案、840 通過、2 略過）、`npm run build`、`npm run check:dist` 全部通過。
- `npm run check:browser`（本機 Chrome headless）16／16 通過，含新增的 `gear`：模組卡與「裝備後」預覽、長按 E 裝備後 Dash 2 → 3、HUD 3 格、背包模組欄與卸下預覽、重新整理後仍在。截圖 `docs/screenshots/M2-06-inventory.png`、`M2-06-equipped-hud.png`。

### v0.2.0 發布

- **尚未取得授權，未執行。** 沒有提高版本號（`package.json` 仍為 0.1.0）、沒有打包 ZIP、沒有推 tag、沒有建立 GitHub Release、沒有操作平台。取得授權後依 PLAN.md 的發布流程進行。

### 未驗證

- 真人遊玩：換模組後的移動手感（3 格 Dash、三段跳、彈弓加速、快速回收）、破盾震波與拉扯的觀感與強度、模組卡與背包模組詳細是否一眼看懂、地上模組模型的辨識度、效果訊息是否太頻繁。
- 模組數值與詞綴平衡（全部是設計值）；模組掉落率對刷寶節奏的影響。
- 拉扯對假人（不能移動，只標記弱點）以外的敵人：M3 才有。
- GTX 1650 有頭瀏覽器的實際 FPS（只量了 headless 同步吞吐量）。

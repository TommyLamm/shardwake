# 碎晶航跡 SHARDWAKE — 總計畫與進度

> 單人第一人稱科幻刷寶射擊遊戲，遊戲 ID `shardwake`。設計見 [docs/design.md](docs/design.md)，開發規範見 [AGENTS.md](AGENTS.md)。
> 主線分為 7 個里程碑、70 份計畫，另有 5 份[發布前計畫](docs/plans/v1-preflight.md)，排在 M7-16 第 2 段與第 3 段之間。一次執行一份計畫。

## 里程碑

| 里程碑 | 目標 | 發布版本 | 計畫 |
| --- | --- | --- | --- |
| M1 手感原型 | 全部移動技、5 把原型武器、訓練場、調參工具；先把手感調到滿意 | v0.1.0 | M1-01～M1-17 |
| M2 刷寶核心 | 明亮的未來風格、程序生成武器、詞綴與元素、掉落與拾取、存檔、背包、裝備模組 | v0.2.0 | M2-00～M2-06 |
| M3 敵人與 AI | AI 與導航、7 種敵人、遭遇戰與精英、首個 Boss | v0.3.0 | M3-01～M3-04 |
| M4 基地與程序任務 | 材質與貼圖升級、錨點站、房間模組與第一個生態區、任務生成器、任務流程與結算 | v0.4.0 | M4-01～M4-05 |
| M5 成長、終局與上架 | 技能樹、手雷與超載、難度與製作、內容擴充、Playroom SDK、音樂、手把與無障礙 | v0.5.0 → v1.0.0 | M5-01～M5-08 |
| M6 試玩回饋改版 | 依 2026-12-23 真人試玩的回饋：操作修正、每把武器自己的瞄準鏡、場景與介面改成厚重的科幻神話風格、地圖不再重複 | 併入 v1.0.0 | M6-01～M6-05 |
| M7 史詩神話視覺改版 | 史詩科幻 × 神話廢墟 × 高辨識度機能特效：視覺語言、「極致」畫質與原生 4K、遺跡構件與巨像、技能與元素特效、敵人與四個 Boss 的造型、統一的攻擊預警（[總覽](docs/plans/M7-00-epic-myth-overview.md)） | 併入 v1.0.0 或 v1.1.0（待決定） | M7-01～M7-22 |

## 計畫清單與進度

狀態：未開始／進行中／完成。★ 表示完成後有可試玩的檢查點，建議先試玩回饋再往下做。

| 計畫 | 內容 | 前置 | 狀態 |
| --- | --- | --- | --- |
| [M1-01](docs/plans/M1-01-scaffold.md) | 專案骨架與平台成品格式 | — | 完成 |
| [M1-02](docs/plans/M1-02-core-runtime.md) | 核心執行框架：主迴圈、事件、儲存、設定、調參面板外殼 | M1-01 | 完成 |
| [M1-03](docs/plans/M1-03-input.md) | 輸入系統：滑鼠鎖定、按鍵綁定、每步輸入 | M1-02 | 完成 |
| [M1-04](docs/plans/M1-04-physics-level.md) | 物理、關卡建構器與灰盒訓練場 | M1-02 | 完成 |
| [M1-05](docs/plans/M1-05-movement-core.md) | 移動 I：地面、空中、跳躍、蹲、滑鏟 ★ | M1-03、M1-04 | 完成 |
| [M1-06](docs/plans/M1-06-movement-wall.md) | 移動 II：跑牆、蹬牆跳、攀爬 | M1-05 | 完成 |
| [M1-07](docs/plans/M1-07-movement-abilities.md) | 移動 III：二段跳、噴射、Dash、抓鉤 ★ | M1-06 | 完成 |
| [M1-08](docs/plans/M1-08-camera-feel.md) | 鏡頭手感 | M1-05 | 完成 |
| [M1-09](docs/plans/M1-09-visual-style.md) | 視覺風格與後處理 | M1-04 | 完成 |
| [M1-10](docs/plans/M1-10-weapon-core.md) | 武器核心邏輯 | M1-05 | 完成 |
| [M1-11](docs/plans/M1-11-weapon-presentation.md) | 武器表現：Viewmodel、特效、準星 ★ | M1-09、M1-10 | 完成 |
| [M1-12](docs/plans/M1-12-targets-feedback.md) | 靶標、玩家受擊與戰鬥回饋 | M1-10 | 完成 |
| [M1-13](docs/plans/M1-13-audio.md) | 程序合成音效 | M1-02 | 完成 |
| [M1-14](docs/plans/M1-14-hud-menus.md) | HUD、選單與設定 | M1-07、M1-12 | 完成 |
| [M1-15](docs/plans/M1-15-tuning-tools.md) | 調校工具：預設組合、錄製重播、示範、計時賽 | M1-07、M1-14 | 完成 |
| [M1-16](docs/plans/M1-16-polish-perf.md) | 效能、手感總調校、說明文件與封面 ★ | M1-01～M1-15 | 完成 |
| [M1-17](docs/plans/M1-17-release-v0.1.md) | 發布流程與 v0.1.0（需授權） | M1-16 | 進行中（Release 完成，待平台上架） |
| [M2-00](docs/plans/M2-00-bright-style.md) | 明亮的未來風格：色調檔、亮度定標與可讀性 | M1-16 | 完成 |
| [M2-01](docs/plans/M2-01-item-generator.md) | 物品模型與武器生成器 | M1（建議先完成 M2-00） | 完成 |
| [M2-02](docs/plans/M2-02-affixes-elements.md) | 詞綴、元素與狀態效果 | M2-01 | 完成 |
| [M2-03](docs/plans/M2-03-drops-pickup.md) | 掉落、拾取與彈藥 | M2-00、M2-01 | 完成 |
| [M2-04](docs/plans/M2-04-save-system.md) | 本機存檔系統 | M2-01 | 完成 |
| [M2-05](docs/plans/M2-05-inventory-ui.md) | 背包與物品介面 ★ | M2-02、M2-03、M2-04 | 完成 |
| [M2-06](docs/plans/M2-06-gear-mods.md) | 裝備模組與 v0.2.0 | M2-05 | 完成（v0.2.0 發布待授權） |
| [M3-01](docs/plans/M3-01-ai-framework.md) | AI 框架與導航 | M1（建議先完成 M2-02） | 完成 |
| [M3-02](docs/plans/M3-02-enemy-roster.md) | 敵人陣容（7 種）★ | M3-01 | 完成 |
| [M3-03](docs/plans/M3-03-encounters-elites.md) | 遭遇戰導演與精英 | M3-02 | 完成 |
| [M3-04](docs/plans/M3-04-first-boss.md) | 首個 Boss 與 v0.3.0 ★ | M3-03 | 完成（v0.3.0 發布待授權） |
| [M4-01](docs/plans/M4-01-materials-textures.md) | 材質與貼圖升級：品質、記憶體與生成預算 | M2-00（建議先完成 M2-01、M3-02） | 完成 |
| [M4-02](docs/plans/M4-02-hub-station.md) | 錨點站（基地） | M2（建議先完成 M3、M4-01） | 完成 |
| [M4-03](docs/plans/M4-03-room-kits-biome1.md) | 房間模組與第一個生態區 | M4-02（建議先完成 M3-03） | 完成 |
| [M4-04](docs/plans/M4-04-mission-generator.md) | 任務地圖生成器 | M4-03 | 完成 |
| [M4-05](docs/plans/M4-05-mission-flow.md) | 任務流程、目標、結算與 v0.4.0 ★ | M4-04、M3-04 | 完成（v0.4.0 發布尚未取得授權，未執行） |
| [M5-01](docs/plans/M5-01-progression-skills.md) | 等級與技能樹 | M4 | 完成 |
| [M5-02](docs/plans/M5-02-grenades-overdrive.md) | 手雷與超載技能 | M5-01 | 完成 |
| [M5-03](docs/plans/M5-03-difficulty-endgame.md) | 難度階級、終局深潛與製作 | M5-01 | 完成（難度 10 的真人試玩未驗證） |
| [M5-04a](docs/plans/M5-04a-coolant-core.md) | 內容擴充（[總覽](docs/plans/M5-04-content-expansion.md)）：冷卻核心與 Boss「霜脈」 | M4 | 完成 |
| [M5-04b](docs/plans/M5-04b-forge-works.md) | 內容擴充：熔爐工區與 Boss「鑄核巨像」 | M5-04a | 完成 |
| [M5-04c](docs/plans/M5-04c-dome-garden.md) | 內容擴充：穹頂花園與 Boss「萌芽主機」 | M5-04a | 完成 |
| [M5-05](docs/plans/M5-05-playroom-sdk.md) | Playroom SDK：排行榜與雲端存檔 | M2-04、M5-03 | 完成（管理預覽與真實帳號未驗證） |
| [M5-06](docs/plans/M5-06-music-audio.md) | 音樂與混音 | M3-03 | 完成 |
| [M5-07](docs/plans/M5-07-gamepad-accessibility.md) | 手把與無障礙 | M1 | 完成 |
| [M5-08](docs/plans/M5-08-release-v1.md) | v1.0.0 驗收與上架 | M5 其餘計畫 | 進行中（不涉及發布的工作已完成，待授權與真人試玩；見[驗收紀錄](docs/acceptance-v1.0.0.md)） |
| [M6-01](docs/plans/M6-01-controls-feedback.md) | 試玩回饋：移動中開火、滾輪倍率、Esc 與全螢幕 | M5 | 完成（實機全螢幕長按 Esc 未驗證） |
| [M6-02](docs/plans/M6-02-optics-weapon-models.md) | 每種武器自己的瞄準鏡、槍模與材質升級 | M6-01 | 完成 |
| [M6-03](docs/plans/M6-03-world-art.md) | 場景美術改版：去掉格線與方塊感 | M6-02 | 完成 |
| [M6-04](docs/plans/M6-04-map-variety.md) | 地圖變化：更多房間、變體與不重複的抽選 | M6-03 | 完成 |
| [M6-05](docs/plans/M6-05-ui-restyle.md) | 介面改版：炭灰、象牙白與黃銅，去掉科技風框線 | M6-01 | 完成 |
| [M7-01](docs/plans/M7-01-visual-language.md) | 視覺語言：顏色、形狀、節奏的規則，晶紋字形，特效展示台，基準截圖 | M6 | 完成 |
| [M7-02](docs/plans/M7-02-ultra-quality.md) | 「極致」畫質、原生 4K、遊戲內效能測試 | M7-01 | 完成（使用者電腦的效能測試未驗證） |
| [M7-03](docs/plans/M7-03-rendering-upgrade.md) | 渲染升級：遮蔽、體積光、長距離陰影、特效光源、熱扭曲、反射 | M7-02 | 完成（觀感與使用者電腦的效能未驗證） |
| [M7-04](docs/plans/M7-04-ruins-kit.md) | 遺跡構件庫：拱、列柱、穹肋、巨像、浮雕、碎裂、天際線 | M7-01 | 完成（觀感與使用者電腦的效能未驗證） |
| [M7-05](docs/plans/M7-05-hero-room.md) | 樣板房間「天穹廣場」★ | M7-03、M7-04 | 完成（破損度、光線與巨像尺度待使用者決定；使用者電腦的效能未驗證） |
| [M7-06](docs/plans/M7-06-vfx-toolkit.md) | 特效工具箱：圖層、時間軸、預算管理 | M7-01、M7-03 | 完成（示範配方的觀感與使用者電腦的效能未驗證） |
| [M7-07](docs/plans/M7-07-grenades-overdrives.md) | 五種手雷與三種超載 ★ | M7-06 | 完成（密度與亮度待使用者試玩；使用者電腦的效能未驗證） |
| [M7-08](docs/plans/M7-08-sky-and-vistas.md) | 天空、巨星、碎晶航跡與四區遠景 | M7-05 | 完成（構圖與天候待使用者看過；使用者電腦的效能未驗證） |
| [M7-09](docs/plans/M7-09-sky-temple.md) | 晴空市區：天穹神殿（29 間） | M7-05、M7-08 | 完成（縮圖盲測 29／29；剪影測試部分達成；總表待使用者看過，使用者電腦的效能未驗證） |
| [M7-10](docs/plans/M7-10-frozen-tomb.md) | 冷卻核心：冰封陵寢（29 間） | M7-09 | 完成（低畫質比 m7-base 慢 15–22%，未達 10% 的目標；總表待使用者看過，使用者電腦的效能未驗證） |
| [M7-11](docs/plans/M7-11-forge-altar.md) | 熔爐工區：鍛神祭壇（29 間） | M7-09 | 完成（剪影有三間用舊算法未達 90%；總表待使用者看過，真人遊玩與使用者電腦的效能未驗證） |
| [M7-12](docs/plans/M7-12-sacred-grove.md) | 穹頂花園：聖林（29 間） | M7-09 | 完成（蕨谷低畫質比 m7-base 慢 22%、中畫質慢 11–12%，未達 10% 的目標；總表待使用者看過，真人遊玩與使用者電腦的效能未驗證） |
| [M7-13](docs/plans/M7-13-hub-and-training.md) | 錨點站與訓練場 | M7-09 | 完成（互動點盲測 5／5；錨點站中畫質比 m7-base 慢 14%，未達 10% 的目標；氣氛、三種時段與真人遊玩未驗證） |
| [M7-14](docs/plans/M7-14-warden-machines.md) | 監序機群：守陵者造型 | M7-06 | 完成（剪影測驗 32／32；剪影亮度差 16 處中有 3 處用舊算法未達 90%；造型待使用者看過，真人遊玩未驗證） |
| [M7-15](docs/plans/M7-15-boss-framework-gatekeeper.md) | Boss 外觀架構、競技場與守門者 ★ | M7-08、M7-14 | 完成（高畫質達標；中畫質比改動前慢 8–15%、低慢 4–5%，未達標；預警盲測 10／12，躲法 12／12；守門者待使用者看過、神軀擋子彈待確認） |
| [M7-16](docs/plans/M7-16-three-bosses.md) | 霜脈、鑄核巨像、萌芽主機 | M7-15 | 完成（三個 Boss 照規格做完；躲法盲測：霜脈 10／10、鑄核巨像 10／12（鍛擊複查 2／2），萌芽主機 9／9；首殺與首次按鍵的長幀、中低畫質和 m7-base 的差距留給 M7-22；造型待使用者看過，真人遊玩未驗證） |
| [發布前 A](docs/plans/v1-preflight-A-performance.md) | 中低畫質效能與載入 | M7-16 第 2 段 | [冷啟動達標](docs/plans/v1-preflight-startup.md)，[低／中 9／20 超標，開箱改善，首殺、受擊、切槍仍有長幀](docs/plans/v1-preflight-render.md) |
| [發布前 B](docs/plans/v1-preflight-B-mission-items.md) | 任務進度與物品保護 | 發布前 A | 修正完成，部分實機流程待驗 |
| [發布前 C](docs/plans/v1-preflight-C-combat-rewards.md) | Boss 戰鬥與任務獎勵 | 發布前 B | 修正完成，保留高空打擊規則，部分實機流程待驗 |
| [發布前 D](docs/plans/v1-preflight-D-controls-guidance.md) | 操作、引導與限時平衡 | 發布前 C | 修正完成，實體裝置與真人計時待驗 |
| [發布前 E](docs/plans/v1-preflight-E-integration.md) | 整合驗收與主線交接 | 發布前 D | 整合試玩與交接完成，效能與真人驗收未結案 |
| [M7-17](docs/plans/M7-17-elements-and-kills.md) | 元素、防禦層與擊殺 | M7-07 | 完成；灰階元素盲測 12／12、防禦層 10／10；真人手感未驗證 |
| [M7-18](docs/plans/M7-18-weapons-and-movement.md) | 武器開火、命中與移動技 | M7-17 | 完成；灰階武器盲測 18／18、敵方子彈 6／6；機槍連射仍有少量記憶體配置；手感與暈眩未驗證 |
| [M7-19](docs/plans/M7-19-threat-telegraphs.md) | 敵方攻擊、預警與場地機關 ★ | M7-14、M7-16、M7-17 | 完成；應對測驗 24／27（89%）、灰階 9／9、色盲模擬 8／9、9／9、7／9（藍色弱未達 85%）；低畫質 Boss 戰慢約 2%；孢子霧的畫面邊緣效果未做；清楚程度與難度待使用者試玩 |
| [M7-20](docs/plans/M7-20-loot-objectives-hud.md) | 掉落、寶箱、任務目標、精英與 HUD 圖示 | M7-19 | 完成；低畫質圍攻、精英、大量掉落慢 2–3.5%，中畫質任務慢 2%；測驗由子代理作答：詞綴 18／18、任務狀態 12／12、灰階稀有度 12／12、反射護盾 4／4；手感與觀感待使用者試玩 |
| [M7-21](docs/plans/M7-21-sound-and-camera.md) | 聲音、配樂配器與鏡頭 | M7-19 | 未開始 |
| [M7-22](docs/plans/M7-22-acceptance.md) | 整體驗收：效能、無障礙、一致性、封面 ★ | 其餘 M7 | 未開始 |

## 可並行的工作

- M1-08（鏡頭）可與 M1-06／M1-07 並行；M1-09（視覺）在 M1-04 之後隨時可做；M1-13（音效）在 M1-02 之後隨時可做，事件整合等 M1-07、M1-10 完成。
- M2-00（明亮風格）排在 M2-01 之前，之後的槍模、掉落物、敵人與場景都在明亮畫面中設計與驗收；它和 M2-01 改的檔案大多不同，需要時可以並行，但 M2-03 要等 M2-00 完成。
- M2-03 與 M2-04 在 M2-01 之後可並行（M2-03 另需 M2-00）。
- M4-01（材質與貼圖）在 M2-00 之後隨時可做，但要排在錨點站與生態區（M4-02、M4-03）之前；提早做時，之後的新槍模與敵人直接使用新材質。
- M5-04、M5-06、M5-07 彼此獨立。
- M7 開工前先讀[總覽](docs/plans/M7-00-epic-myth-overview.md)。M7-04（遺跡構件）與 M7-06（特效工具箱）可並行；M7-09 之後，M7-10～M7-12 三個生態區彼此獨立。★ M7-05（樣板房間）要等使用者看過並決定方向，才做 M7-08 之後的場景。
- 並行時每個工作階段只改自己計畫範圍內的檔案。

## 完成定義（每份計畫）

1. 計畫內的任務與驗收項目全部完成，或在「實作紀錄」寫明未完成的原因。
2. `npm run typecheck`、`npm test`、`npm run build`、`npm run check:dist` 全部通過。
3. 需要實機確認的項目（手感、畫面、效能）已實測並記錄；無法驗證的項目明確標示。
4. 計畫檔的狀態與本表都已更新。

## 發布流程（每個里程碑結束時）

1. 提高 `public/game.json` 與 `package.json` 的 `version`。版本只增不減，已匯入的版本不可覆寫。
2. 本機建置，並用平台工具完整驗證 ZIP（步驟見 M1-17）。
3. **取得使用者明確授權後**才推送 `v<version>` tag。GitHub Actions 驗證通過後會建立 Release，並附上唯一的 `game.zip`。
4. 平台匯入預覽，依平台規格「驗收與上架」實際遊玩驗收，人工確認後才上架。
5. 回報遊戲 ID、版本、成品位置、已完成的階段（ZIP 驗證／GitHub Release／平台上架）與未驗證項目。

## 平台限制（影響所有計畫）

- 交付靜態成品：Vite `base: './'`，所有自有資源用相對路徑；需要路由時用 hash。開發用旗標也用 hash，例如 `#debug`、`#demo`、`#cover`。
- 遊戲放在平台子目錄（`/games/shardwake/<version>/` 或 `/preview/...`）的跨來源 sandbox iframe 內，開始、遊玩、結束、重新開始都要能完成；切換顯示模式不會重載 iframe，要正確處理尺寸變化。
- iframe 允許 scripts、same-origin、pointer lock、fullscreen、autoplay、gamepad。音效與全螢幕必須由玩家操作觸發；不跳出 iframe、不開 popup、不提交表單。
- 遊戲不自行鎖定頂層鍵盤（不呼叫 Keyboard Lock）。平台全螢幕下短按 Esc 會送到遊戲；Pointer Lock 的退出由瀏覽器控制。
- 不能使用需要 cross-origin isolation 或 SharedArrayBuffer 的建置。
- 訪客、SDK 或儲存不可用時仍須可玩；`localStorage` key 以 `shardwake:` 開頭。
- 成品限制：ZIP ≤ 512 MiB、解壓後 ≤ 2 GiB、≤ 50,000 個檔案；封面 ≤ 5 MiB，建議 800 × 500。
- `devices` 必須如實宣告；本作只標 `desktop`。

# M3-01 AI 框架與導航

- 里程碑：M3 敵人與 AI
- 前置：M1 完成（建議先完成 M2-02 的防禦層）
- 狀態：完成

## 目標

建立能支撐 7 種敵人的 AI 架構：會找路、會看會聽、強力攻擊一定有預警，同時守住效能。

## 設計

- 敵人實體採組件式：`Health`（護盾／裝甲／機體）、`Perception`、`Locomotion`（地面／飛行）、`WeaponMount`、`Brain`。
- 導航：
  - 地面單位：用 `recast-navigation`（WASM、單執行緒）在關卡載入時由靜態幾何生成 navmesh。**先驗證它在不需要 SharedArrayBuffer 的設定下可以運作**；不可行時改用「格點 A* ＋跳躍連結」，並在實作紀錄寫下決定與原因。
  - 飛行單位：轉向行為＋射線避障＋簡易 3D 路點圖。
- 感知：視野錐＋視線 raycast、聽覺（槍聲、爆炸半徑）、記住最後已知位置。
- 決策：分層狀態機（巡邏／警戒／交戰／找掩體／撤退）＋簡單的效用評分來選位置（掩體、偏好距離、側翼）。
- 攻擊預警：所有強力攻擊都有視覺與音效預警（蓄力光、地面範圍標示）；用移動閃避是核心體驗。
- 敵方投射物：物件池化；Dash 期間有短暫無敵（預設 0.1 s，可調）。
- 效能：AI 更新分頻（遠處 10 Hz、近處 30 Hz）、同時活躍數量上限、遠處簡化動畫。

## 任務

- [x] `ai/` 架構與組件。
- [x] `ai/nav/`：navmesh 生成、查詢、除錯顯示（或替代方案）。
- [x] `ai/perception.ts`、`ai/brain/`（狀態機與效用評分）。
- [x] 敵方投射物系統與預警特效元件。
- [x] Dash 無敵時間加入 MovementConfig。
- [x] 訓練場新增「AI 測試區」：用調參面板生成任意敵人，切換 AI 除錯顯示（視野、路徑、目前狀態）。

## 交付（給後續計畫）

- 敵人組件與 `EnemyDef` 資料格式（M3-02 填入 7 種敵人）。
- 導航與感知 API、預警元件。

## 驗收

- [x] 訓練場的 navmesh 生成 < 300 ms；測試用敵人能繞過障礙追擊，不卡牆。
- [x] 30 個敵人同時活躍時，GTX 1650 高畫質 1080p 維持 ≥ 30 FPS（headless 對照標準見 `docs/design.md`「技術概要」）。（headless 對照標準通過；有頭瀏覽器實機未驗證，見實作紀錄）
- [x] 在 `crossOriginIsolated` 為 false 的環境（平台模擬頁）可以正常運作。

## 實作紀錄

### 導航的決定：採用 recast-navigation

- 套件：`@recast-navigation/core`、`@recast-navigation/generators` 0.44.0（固定版本，另帶入 `@recast-navigation/wasm` 0.44.0），授權 MIT。
- **不需要 SharedArrayBuffer**：WASM 是 emscripten 單執行緒建置（記憶體由模組自己匯出、不是 shared memory，膠水程式沒有 pthread／Atomics）；測試在刪除 `globalThis.SharedArrayBuffer` 後初始化並生成網格（`tests/ai.test.ts`），平台模擬頁的跨來源 iframe（`crossOriginIsolated = false`、`SharedArrayBuffer` 為 undefined）內生成 118 ms、6 個敵人正常思考（`check:browser` 的 `iframe`）。所以沒有改用「格點 A* ＋跳躍連結」。
- 不用 Web Worker：生成只在關卡載入時做一次（約 120–190 ms，在載入流程中），群體更新在主執行緒每步 < 0.3 ms，沒有搬到 Worker 的必要。
- 打包：compat 版把 WASM 以 base64 內嵌在 JS（和 Rapier 一樣），`vite.config.ts` 拆成獨立的 `recast` chunk：767.9 kB（gzip 230.8 kB）。`dist/` 由 10 個檔案變成 11 個、總計 7.40 MiB。
- **跳躍連結（off-mesh connection）的坑**：端點貼著地面頂面（y = 0）時，Detour 建網格時會把整條連結丟掉（`offMeshConCount` = 0，用綁定層、直接傳指標都一樣）；端點抬高一個體素高度（cellHeight）就正常。`NavWorld.build` 統一抬高，測試檢查連結數 = 2。
- 導航網格的高度在體素頂端（地面 + 0.2 m），`GroundLocomotion` 讀回位置時減掉 cellHeight 當作腳底。
- 所有地面敵人共用一張網格（代理半徑 0.5 m）；體型較大的重擊者（半徑 0.9 m）中心不會離開網格，但外觀可能略貼牆。M3-02 若需要可以為大型敵人另建一張網格（`NavWorld` 可以有多個實例）。

### 架構（`src/ai/`）

- `EnemyDef.ts`：敵人資料格式——`defense`（護盾／裝甲／機體與護盾回復）、`perception`、`movement`、`brain`（偏好距離、掩體／側翼／視線權重、破盾找掩體、撤退門檻、巡邏與搜尋）、`attacks`（投射物或範圍重擊、連發、散布、預判、預警）、`hitboxes`（球／膠囊／盒，身體或弱點與倍率）、`visual`（程序部件與動畫群組）、`loot`（掉落來源）。`validateEnemyDef` 檢查數值，並強制「單次傷害（連發算總和）≥ `strongAttackDamage`（25）的攻擊必須有 ≥ `minTelegraphTime`（0.45 s）的預警」、雷射鎖定時間、重擊要用地面預警。
- 組件：`Enemy.ts`（Health = `DefensePools` + 機體，實作 `Damageable`，受擊範圍在 ENEMY 群組、跟著位置與面向旋轉）、`perception.ts`（Perception）、`locomotion.ts`（Ground／Flying）、`attacks.ts`（WeaponMount：`AttackRunner`）、`brain/`（Brain）。
- `EnemyManager.ts`（GameSystem，order ai）：生成／移除、活躍上限（`maxActive` 40）、思考分頻（近處 ≤ 25 m 30 Hz、遠處 10 Hz，生成時錯開）、每固定步更新 Detour 群體、敵方投射物（沿用 `HostileBolts` 物件池，容量 128）、聽覺（`weapon:fire` 45 m、`weapon:explosion` 半徑 × 5）、警報分享（14 m）、事件與掉落。
- 事件（`src/core/events.ts`）：`enemy:spawned`、`enemy:killed`（另發 `target:killed`，kind = `enemy`，擊殺音效、模組詞綴、統計沿用）、`enemy:removed`、`enemy:state`、`enemy:alert`、`enemy:telegraph`（start／lock／release／cancel）、`enemy:slam`、`player:dodged`。
- 交付給 M3-02：`EnemyManager.spawn(def, position)`（超過上限或沒有網格時回傳 null）、`EnemyDef` 與 `attack()` 預設值、`NavWorld`（`closestPoint`、`findPath`、`randomPointNear`、`isOnMesh`）、`FlyGraph.findPath`、`Perception`（`hear`、`onDamaged`、`shareAlert`）、`TelegraphVisuals`（地面範圍、蓄力光、雷射三種）、`EnemyVisuals.register(def)`。

### 各部分的做法與數值

- **感知**：視野錐（水平 fov、垂直 fov、視野距離）＋眼睛到玩家眼睛或身體中心的世界射線；近距離感知（步兵 5 m）不論方向。看得到時警覺值上升，確認時間 = 反應時間（近距離）到 × farReactionMult（視野邊緣）；瞥見但未確認的位置當作可疑位置（和聲音一樣，Brain 轉頭走過去查看）。確認後失去視線超過記憶時間（步兵 6 s）回到可疑。被玩家打到立即確認並以傷害方向倒推攻擊位置。
- **決策**：分層狀態機（`brain/StateMachine.ts`，LCA exit／enter、父層先 update）：`calm.patrol` → `calm.alert`（前往可疑位置、到了環顧 searchTime 秒）→ `combat.engage` ／ `combat.cover`（護盾被打破，停留 coverTime 秒、到位後可探頭射擊）／ `combat.retreat`（機體 ≤ retreatHealth，每條命一次）。計畫寫的「巡邏／警戒／交戰／找掩體／撤退」就是這 5 個葉狀態。位置選擇（`brain/utility.ts`）：每次取 10 個候選點（玩家周圍偏好距離一圈 ±100° ＋ 自己附近），以距離適合度、視線、掩體（玩家眼睛看不到身體中心）、側翼角、移動距離、與同伴擁擠程度打分；attack／cover／retreat 三組權重由 EnemyDef 的權重組成。
- **地面移動**：Detour Crowd（轉角預判、障礙避讓品質 2、分離權重 2、可見性與拓撲最佳化），每個固定步 `crowd.update(dt)`；讀位置用 raw getter（不配置記憶體）。跳躍連結由 Detour 直線帶過，另外加上拋物線高度（`jumpArcHeight` 0.9 m）。卡住偵測：有目標但水平速度 < 0.25 m/s 超過 1.5 s → stuck，Brain 換目標。不會擠進玩家：貼近玩家且仍朝玩家移動時該步停下。
- **飛行移動**：路點 → 期望速度（最後一段抵達減速）＋前方一條避障射線＋高度維持＋同類分離，以加速度逼近，最後球形掃掠並沿表面滑動（每步最多兩次）——絕不穿牆（測試逐步檢查位移線段與重疊）。直線被擋時查 `FlyGraph`：在範圍內鋪 8 m 間距、4 層高度（3／7／12／18 m）的格點，重疊查詢去掉卡在幾何裡的點、球形掃掠確認相鄰點連通，A*（`nav/astar.ts`，CSR 圖、暫存重用）。訓練場只鋪在 AI 測試區：142 個路點、525 條邊、7 ms。
- **攻擊與預警**：`AttackRunner` 在固定步推進（與思考頻率無關）：選攻擊（距離與冷卻、權重隨機、投射物需面向誤差 < 25°）→ 預警 → 出手 → 收招 0.35 s。預警中移動倍率：蓄力 0.4、地面範圍 0、雷射 0，連發中 0.6。確認玩家後第一次攻擊延遲 0.3–1.1 s（避免一群同時開火）。死亡、凍結、AI 關閉、玩家死亡時中止預警（冷卻算一半）。範圍重擊：半徑內、腳底高於中心 < 1.1 m（跳起可躲）、中心到玩家沒有牆才受傷，中心 100% → 邊緣 50%。
- **預警外觀**（`Telegraphs.ts`）：一個 draw call（實例化四邊形 + ShaderMaterial，正常混合 + 共用的深色外緣 `fxRim`）：地面範圍（外圈 + 由中心填滿的進度）、蓄力光（隨進度變大變亮）、雷射瞄準線（延伸到第一個牆面；鎖定後變粗變亮並閃爍），最後 20% 以 12 Hz 閃爍。音效：蓄力上行音 `enemy.charge`、地面與雷射的警報脈衝 `enemy.warn`、雷射鎖定 `enemy.lock`、重擊 `enemy.slam`、發現玩家 `enemy.alert`、閃避 `dodge`（都是合成配方，載入時預渲染）。
- **Dash 無敵**：`MovementConfig.dashInvulnTime` = 0.1 s（「移動/Dash/無敵時間」可調，0 = 關閉）。`player:dash` 時 `PlayerHealth.startEvade`；期間投射物、範圍、近戰傷害躲過（不扣血、不發 `player:damaged`，改發 `player:dodged`），自傷與狀態持續傷害不算；`HostileBolts` 的投射物直接穿過玩家（`isPlayerEvading`，每顆只通知一次）。
- **外觀**（`EnemyVisuals.ts`）：EnemyDef 的部件依「動畫群組 × 材質」合併成 InstancedMesh（同種敵人共用，與數量無關；3 種測試敵人共 20 個網格）；受光部位共用一個 MeshStandardMaterial（instanceColor 上色、命中閃光、凍結染色），發光部位用材質庫的發光材質。腿擺、上身起伏、旋轉環、飛行浮動與前傾；超過 35 m 只畫靜態姿勢；死亡閃白、縮小、下沉 0.6 s 後移除。載入時每個網格放一個實例一起預熱（`warmupPose`），之後生成敵人著色器程式數不增加（45 → 45）。
- **AI 測試區**：沿用無人機戰區（zone `arena`），新增 6 × 6 × 2.2 m 的「跳台」（南、西各一條雙向跳躍連結，橘色光條標示），看板改成「AI 測試區：調參面板「AI」生成敵人」。生成點 8 個（`AI_TEST_AREA`）；有敵人時暫停訓練無人機（`pauseDronesWithEnemies`）。
- **調參面板「AI」**：全域設定、攻擊時序、移動、預警外觀、導航網格（體素、代理、連結、搜尋範圍；「重新生成導航網格與飛行路點圖」）與飛行路點圖、除錯顯示（導航網格、跳躍連結、飛行路點圖、視野錐、路徑與目標點、狀態標籤、聽覺事件）、每種測試敵人的防禦／感知／移動／決策／攻擊與預警、測試區（每種 ×1、×5、混合 ×30、清除）、監看（敵人數、思考次數／秒、AI 每步 ms、投射物、網格生成 ms 與三角形、路點、生成被拒、擊毀、卡住、閃避）。
- **測試敵人**（`ai/enemies/testEnemies.ts`，給 M3-01 驗證用，M3-02 另做 7 種正式敵人）：測試步兵（地面、護盾 60 + 機體 120、三連發 7 × 3、破盾找掩體、30% 撤退）、測試飛行機（飛行、蓄能彈 16 + 蓄力預警 0.4 s）、測試重擊者（地面、裝甲 250 + 機體 300、震地重擊 40 + 地面預警 0.9 s、穿刺光矛 35 + 雷射預警 1.2 s／鎖定 0.35 s）。蓄能彈 16 未達強力門檻，預警是設計選擇（給飛行單位明確的出手提示）。

### 偏離計畫之處

- 計畫只寫「蓄力光、地面範圍標示」兩種預警，另外加了雷射瞄準線（鎖定後不追蹤），M3-02 的狙擊型敵人會用到。
- 「遠處簡化動畫」做成距離 > 35 m 只畫靜態姿勢（位置與面向照常更新），沒有另做低面數模型。
- 敵人被擊毀沿用 `target:killed`（kind `enemy`）觸發爆炸特效與音效；正式的死亡特效、掉落時機留給 M3-02。擊毀時依 `EnemyDef.loot` 呼叫 `LootSpawner.drop`（測試敵人 = `enemy`，可在 AI 面板關閉）。
- M2-06 的「拉扯」模組詞綴現在對 M3-01 的敵人也有效（`Enemy.pull`：飛行改速度，地面沿網格拉近一段）。
- 封面圖（`public/cover.png`）沒有重新產生；之後重新擷取時，戰區會多出跳台。

### 驗證結果

- 四項檢查：`npm run typecheck`、`npm test`（42 個檔案、866 通過、2 略過；新增 `tests/ai.test.ts` 26 項）、`npm run build`、`npm run check:dist` 通過。
- `tests/ai.test.ts`：分層狀態機的 exit／enter 順序；視野錐、反應時間與思考頻率無關（10／30 Hz 差 ≤ 0.1 s）、記憶到期、聽覺、同伴警報；效用評分；A*；EnemyDef 驗證；導航網格不需要 SharedArrayBuffer、訓練場生成 **120 ms**（Node，第一次含 JIT 約 200 ms；機器忙碌時會倍增，所以測試上限放寬到 1.5 s；輸入 1724 三角形 → 789 導航三角形）、路徑繞過戰區牆且每段不穿過幾何、跳台只能經由連結到達；5 個代理同時繞牆不卡住；經由跳躍連結跳上跳台（弧線 > 0.5 m）；飛行機繞過 4 m 高牆、逐步不穿牆；預警時序在 60／120／240 Hz 都是「預警時間 ≤ 出手時間 ≤ 預警時間 + 一步」、範圍內受傷且依距離衰減、跳起躲過；雷射在出手前 lockTime 鎖定、之後不追蹤；凍結中止預警；Dash 無敵（投射物穿過、範圍躲過、時間到恢復、自傷不算）；受擊範圍（爆頭部位、護盾 → 機體、擊毀事件、掉落、屍體移除）；活躍上限；思考分頻（2 秒內近處 58–62 次、遠處 19–21 次）；決策轉換（發現 → 交戰並開火 → 玩家消失 → 警戒 → 巡邏）；聽到槍聲 → 警戒；破盾 → 找掩體；30 個混合敵人 AI 每固定步平均 **0.29–0.32 ms**、最差 0.94 ms（Node）。
- `npm run check:browser`（Chrome headless，GTX 1650）：新增 `ai` 情境——導航網格 191 ms（789 三角形、2 條連結，< 300 ms 由此情境檢查）、9 個測試敵人全部進入交戰、蓄力 5 次與雷射 3 次預警、投射物 29 發、AI 0.21 ms/步、全部擊毀、著色器程式 45 → 45、除錯顯示開啟沒有錯誤；`iframe` 情境在平台模擬頁（`crossOriginIsolated = false`、沒有 SharedArrayBuffer）內生成網格 118 ms、6 個敵人思考 92 次；其他情境照常通過。
- `npm run perf -- --enemies 30`（GTX 1650 headless、1920 × 1080，AI 測試區維持 30 個混合敵人、玩家連射與高速移動）：見下方「效能」。

### 效能

`npm run perf -- --enemies 30`（Chrome headless、GTX 1650（ANGLE D3D11）、1920 × 1080、不限幀率；AI 測試區維持 30 個混合測試敵人，關閉掉落，玩家連射並高速移動）。對照標準：高畫質 1080p 同步吞吐量平均 ≤ 25 ms、p99 ≤ 33 ms。

| 量測 | 沒有敵人（基準） | 30 個敵人 |
| --- | --- | --- |
| 同步 高畫質 平均／p99／最大 | 4.91／6.3 ms／— | **5.55／6.5／12.1 ms**（180 FPS） |
| 同步 中畫質 平均／p99 | — | 4.63／5.6 ms |
| 同步 低畫質 平均／p99 | — | 2.54／3.6 ms |
| draw call（高畫質） | 61 | 90–94 |
| 著色器程式數（高畫質） | 45 | 45 |
| 導航網格生成（瀏覽器） | — | 187–191 ms |

- 30 個敵人的成本約 +0.6 ms／畫面（高畫質），遠低於對照標準；AI 本身（感知、決策、Detour 群體、攻擊、投射物）每個固定步平均 0.2–0.3 ms。
- rAF（不限幀率）：254 FPS、interval p99 33 ms、max 142 ms；沒有敵人的基準同樣是 p99 63 ms、max 237 ms——不限幀率時 GPU 佇列滿造成的等待（見 M1-16 實作紀錄），不代表 AI 卡頓。
- 每畫面配置：遊戲程式約 18 KB（基準 6 KB；主要是 Rapier 查詢結果物件、受擊範圍同步與 Detour 綁定的回傳值），30 秒 9 次 minor GC、最長 0.8 ms，沒有 major GC。
- 一次與 `npm test` 同時執行的量測（CPU 搶占）是高畫質平均 8.77 ms、p99 19.5 ms，仍在標準內。

### 未驗證

- 真人試玩：敵人的反應時間、移動速度、預警時間與預警是否「看得到、聽得到、來得及閃」、Dash 無敵 0.1 s 的手感、掩體與側翼是否看起來聰明，全部是設計值，需要實機調整。
- GTX 1650 **有頭瀏覽器**在 30 個敵人下的實際 FPS 與 p99（只量了 headless 同步吞吐量與 rAF）；長時間遊玩的 GC 與記憶體。
- 實際 Playroom 平台 iframe（只在本機平台模擬頁驗證）。
- 預警外觀與敵人剪影在明亮場景的可讀性只看過 headless 截圖，沒有用 `npm run look --calibrate` 量測敵人受光表面（本體都是深色，預期不會超過 Bloom 閾值）。
- Firefox／Safari 上的 recast-navigation WASM。

### 發布

- 本計畫沒有改版本號、沒有打包、推送 tag、建立 Release 或操作平台發布：尚未取得授權，未執行。


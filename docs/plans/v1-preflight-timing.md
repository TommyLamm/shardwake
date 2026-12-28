# 限時任務實測

[回到 D4](v1-preflight-D-controls-guidance.md) · [整合驗收](v1-preflight-E-integration.md)

## 條件與判讀

2026-12-28，本機 Chrome 無頭模式，固定步模擬。用正式移動、戰鬥和互動，省略大部分繪圖。難度 3 預先解鎖，裝備按表指定。各區從十六進位 A001 起連續 30 個種子選取估算最短、最長地圖。估算取自 layoutMission，實測以任務開始為零點，時間為分秒，四捨五入。停滯是機器人連續 12 秒未取得進展的診斷次數，不等同於遊戲卡死。

全部套用 timeLimit（900 秒）。27D9-7A8A 另加 shieldBoost，重現第 2923 週任務的條件，沒有提交每週成績。模擬器 930 秒的保護上限不會延長遊戲倒數。原始結果在本機 artifacts/preflight/bot-區域-種子-難度.json，命令在 bot.log。範例可在專案根目錄執行。

```powershell
node scripts/playthrough.mjs --runs 'skyCity:a009:3:exterminate:timeLimit' --gear 16:rare --time-limit 930 --json artifacts/preflight/sample.json
node scripts/playthrough.mjs --runs 'forgeWorks:27d97a8a:3:assassinate:timeLimit+shieldBoost' --gear 16:rare --time-limit 930 --json artifacts/preflight/week-sample.json
```

## 首輪 17 場

一般樣本 16 場中 13 場成功，1 場逾時（6.25%），2 場因停滯而中止。每週重現 1 場逾時。合計 2／17 逾時（11.8%），若只看有結算的 15 場則為 13.3%。15 場均回站，17 場未記錄頁面錯誤。兩場逾時均已進入 Boss 戰。

| 區域 | 實際種子 | 難度 | 稀有裝備等級 | 目標 | 估算（分） | 抵達 Boss | 擊敗 | 撤離 | 結果 | 停滯次數 | 回站 |
| --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| coolantCore | 0000-A009 | 1 | 10 | assassinate | 15 | 4:52 | 10:54 | 11:00 | 成功 | 0 | 是 |
| coolantCore | 0000-A009 | 3 | 16 | uplink | 15 | 4:21 | 12:28 | 12:35 | 成功 | 1 | 是 |
| coolantCore | 0000-A00B | 1 | 10 | cores | 8.5 | 2:39 | 7:38 | 7:45 | 成功 | 0 | 是 |
| coolantCore | 0000-A00B | 3 | 16 | exterminate | 8.5 | 2:52 | 8:43 | 8:48 | 成功 | 1 | 是 |
| domeGarden | 0000-A00F | 1 | 10 | uplink | 14.8 | 4:48 | 9:52 | 9:59 | 成功 | 2 | 是 |
| domeGarden | 0000-A00F | 3 | 16 | assassinate | 14.8 | — | — | — | 停滯中止 7:22 | 27 | 未結算 |
| domeGarden | 0000-A016 | 1 | 10 | exterminate | 8 | 1:45 | 5:42 | 5:48 | 成功 | 2 | 是 |
| domeGarden | 0000-A016 | 3 | 16 | cores | 8 | 2:19 | 9:26 | 9:31 | 成功 | 1 | 是 |
| forgeWorks | 27D9-7A8A | 3 | 16 | assassinate | 13.5 | 4:35 | — | — | 逾時 | 1 | 是 |
| forgeWorks | 0000-A00F | 1 | 10 | exterminate | 14.8 | 4:41 | 10:08 | 10:12 | 成功 | 3 | 是 |
| forgeWorks | 0000-A00F | 3 | 16 | cores | 14.8 | 6:04 | 11:27 | 11:34 | 成功 | 1 | 是 |
| forgeWorks | 0000-A016 | 1 | 10 | assassinate | 8 | 2:33 | 8:43 | 8:49 | 成功 | 1 | 是 |
| forgeWorks | 0000-A016 | 3 | 16 | uplink | 8 | 2:30 | 7:21 | 7:28 | 成功 | 0 | 是 |
| skyCity | 0000-A009 | 1 | 10 | cores | 15 | 3:51 | — | — | 逾時 | 1 | 是 |
| skyCity | 0000-A009 | 3 | 16 | exterminate | 15 | — | — | — | 停滯中止 8:09 | 26 | 未結算 |
| skyCity | 0000-A00B | 1 | 10 | uplink | 8.5 | 2:31 | 6:22 | 6:28 | 成功 | 1 | 是 |
| skyCity | 0000-A00B | 3 | 16 | assassinate | 8.5 | 4:11 | 11:46 | 11:52 | 成功 | 1 | 是 |

## 修正後重跑

難度 3 的兩場停滯追蹤到飛行敵人位於實心幾何內。晴空市區 city-steps 的 stinger 在 (-63.5,-4.7,96.3)，落在 r4-wall-E-6。穹頂花園 dome-coil~m 的 pollenStinger 在 (42.4,3.2,47.9)，落在 r2-core。修正飛行分裂子體的生成路徑後，沿用原裝備與目標，結果另列，避免重複計入首輪。原始檔為 repro-bot.json。

| 區域 | 實際種子 | 難度 | 稀有裝備等級 | 目標 | 估算（分） | 抵達 Boss | 擊敗 | 撤離 | 結果 | 停滯次數 | 回站 |
| --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| skyCity | 0000-A009 | 3 | 16 | exterminate | 15 | 5:48 | — | — | 逾時 | 1 | 是 |
| domeGarden | 0000-A00F | 3 | 16 | assassinate | 14.8 | 6:53 | 12:55 | 13:00 | 成功 | 0 | 是 |

兩場均通過原先的房間。市區的停滯記錄從 26 次降為 1 次，5:48 抵達 Boss，最後逾時。花園從 27 次降為 0 次，6:53 抵達 Boss，13:00 成功撤離。兩場都有結算且回站。若用重跑取代兩個中止樣本，共 14 場成功、3 場逾時（17.6%），此為混合版本，不能視為新版完整重測。

## 平衡判斷

長圖與護盾強化需要再測。樣本涵蓋不同目標、遭遇與配裝，無法單獨估算難度或修飾詞造成的時間差。真人計時 0 場，暫時保留 15 分鐘和每週規則。後續應分別收集初次遊玩和熟練玩家在長圖的抵達、擊敗、撤離時間，再判斷是否需要調整。

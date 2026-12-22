# 各版本的存檔樣本（M5-08）

這裡的存檔都由「那個版本自己的程式碼」寫出，不是手寫的，供 `tests/save-upgrade.test.ts` 與瀏覽器情境 `upgrade`（`scripts/lib/upgrade-check.mjs`）使用。

## 產生方式

```
node scripts/make-save-fixtures.mjs
```

腳本對每個版本以 `git worktree add --detach` 取出原始碼（系統暫存目錄，結束時移除），用 Vite 載入那個版本的 `SaveSystem`、存檔參與者、背包、生成器、Boss 紀錄、商人與倉庫、任務紀錄、等級技能、終局進度與工坊，照遊戲的操作順序玩一輪後存檔，記下 `localStorage` 的內容。那個版本沒有的功能自動略過。時間與亂數種子固定，重跑結果逐位元組相同。

沒有啟動完整的遊戲畫面：武器管理（裝備在手上的模型與射擊）以最小的替身代替，存檔只會用到它的武器 id 與目前欄位。

| 代號 | 提交 | 版本 |
| --- | --- | --- |
| `m2-04` | 81da741 | 第一個有存檔的版本 |
| `m2-05` | 470a36d | 背包（鎖定、垃圾、分解） |
| `v0.2.0` | d43ae4b | 裝備模組 |
| `v0.3.0` | c54fe87 | Boss 紀錄 |
| `v0.4.0` | 1565455 | 錨點站（倉庫、商人）、任務流程 |
| `m5-01` | b83d9ea | 等級與技能 |
| `m5-02` | 1ec811a | 手雷與超載核心 |
| `m5-03` | c1a388e | 終局與製作 |
| `m5-05` | 51894d4 | M5-01～M5-07 合併後 |

## 檔案

每個檔案是 `{ version, commit, label, kind, main, backup }`；`main` 是 `shardwake:save:v1`、`backup` 是 `shardwake:save:v1:backup` 的內容（`JSON.stringify(main)` 就是當時寫入的原文）。

- `<代號>-fresh.json`：剛開始玩，撿了 3 件武器、裝備 1 件。
- `<代號>-rich.json`：背包 58 件以上（各稀有度與元素、鎖定、垃圾）、4 把裝備中的元素武器、模組、倉庫 45 件、商人與買回、Boss、任務、技能、製作、終局。
- `<代號>-reopened.json`：`m5-05-rich` 拿給那個舊版本開啟、多賺 100 晶幣後由舊版本寫回，用來檢查「回到舊版本玩一次」會不會遺失進度。

樣本是歷史紀錄：之後的版本不要重新產生來遷就測試；存檔格式改變時應該加遷移，並在 `scripts/make-save-fixtures.mjs` 的 `VERSIONS` 加上新版本。

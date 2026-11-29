# M1-17 發布流程與 v0.1.0（需授權）

- 里程碑：M1 手感原型
- 前置：M1-16
- 狀態：進行中（ZIP 驗證與 GitHub Release 完成；平台匯入、預覽驗收與上架待人工）

## 目標

建立可重複使用的發布流程（GitHub Actions），並在使用者授權後，把第一個版本 v0.1.0 發布到 Playroom 預覽。

## 開始前讀

- 平台規格「建置與打包」與「驗收與上架」（[開發與發布標準]）。
- [Release workflow 範本]、[版本與升級指引]（工具使用固定版本）。

## 任務

- [x] 確認 GitHub repository 已設為公開：平台要求 Release 來自公開 repository，而 `TommyLamm/shardwake` 建立時是 private。改成公開前先取得使用者同意。
- [x] 把平台的 `templates/game-release.yml` 複製到 `.github/workflows/release.yml`：`GAME_DIR` 設為 `dist`；在版本檢查前加入 `npm ci` 與 `npm run build`；Node 版本依範本要求（24.22.1 以上）；不加入 `continue-on-error` 或 `always()`。
- [x] 本機完整驗證：把平台 repository clone 到暫存目錄，執行 `npm run game:pack -- <本專案>/dist <暫存>/game.zip` 與 `npm run game:validate -- <暫存>/game.zip`；ZIP 輸出放在成品目錄之外。
- [x] 版本：`public/game.json` 與 `package.json` 的 `version` 設為 `0.1.0`，或由使用者決定改用預發布版 `0.1.0-alpha.1`（平台需要手動選擇匯入）。
- [ ] **取得使用者明確授權後**才執行：推送 `v0.1.0` tag → 確認 workflow 成功，Release 附上唯一的 `game.zip` → 平台匯入預覽 → 依「驗收與上架」實際遊玩驗收 → 人工確認後上架。（2026-11-29 已授權並完成到「Release 附上唯一的 `game.zip`」；平台匯入之後的步驟須由使用者在管理後台人工進行，見「平台匯入與上架步驟」。）
- [x] 回報：遊戲 ID `shardwake`、版本、成品位置（Release URL）、已完成的階段（ZIP 驗證／GitHub Release／平台上架）、未驗證項目。（見實作紀錄「發布結果」）

## 交付（給後續計畫）

- `.github/workflows/release.yml`、固定版本的平台驗證工具（`.playroom/tools/playroom-game-tools-1.2.0.zip`、`.playroom/game-tools.lock.json`）與本機驗證步驟；之後每個里程碑都依 PLAN.md 的「發布流程」與本檔實作紀錄的「之後每個里程碑的發布步驟」重複執行。

## 驗收

- [x] 本機 pack／validate 通過。
- [ ] （授權後）Release 建立成功，平台預覽可以完整遊玩。（Release 建立成功；平台預覽遊玩待人工）

## 實作紀錄

完成日期（本機部分）：2026-11-29。GitHub Release：2026-11-29（見「發布結果」）。平台匯入、預覽驗收與上架尚未進行，須由使用者人工完成後再把狀態改為「完成」。

### 發布結果

- 遊戲 ID `shardwake`，版本 `0.1.0`（正式版，非預發布）。
- 成品位置：<https://github.com/TommyLamm/shardwake/releases/tag/v0.1.0>，唯一附件 `game.zip`（2,637,857 bytes，SHA-256 `1c796cdd37af5d7270ad41ad5a9de436a2a6dd92c4b0917db95e54ccea139516`，與本機 pack 結果逐位元組相同；下載後 `unzip -l` 為 9 個檔案、解壓 6,512,014 bytes）。
- workflow run：<https://github.com/TommyLamm/shardwake/actions/runs/46280716042>（17 s 成功；Node.js 24.22.3；`Playroom tools 1.2.0, SHA-256 24a2fd36…`；`Packed shardwake v0.1.0`、`Valid: shardwake v0.1.0 (tools 1.2.0)`）。tag `v0.1.0` 指向 commit `84983fb`。
- 已完成的階段：ZIP 驗證（本機＋workflow）✔、GitHub Release ✔、平台上架 ✘（待人工匯入、預覽遊玩、確認與發布）。
- **範本錯誤與修正**：第一次推送 `v0.1.0`（指向 `1dc5a87`）時，workflow 在 0 秒失敗、沒有建立 Release——GitHub 回報 `Invalid workflow file … Unrecognized named-value: 'runner'`：平台範本在 **job 層級 `env`** 使用 `${{ runner.temp }}`，GitHub 不允許該處使用 `runner` context（Windows 上的逐步演練不會解析 GitHub 運算式，所以沒抓到）。修正（`84983fb`）：移除 job 層級 `env`，新增第一個步驟「Set work paths」以 `$RUNNER_TEMP` 把 `PLATFORM_DIR`、`GAME_ZIP` 寫入 `GITHUB_ENV`；pack 步驟的 `working-directory: ${{ env.PLATFORM_DIR }}` 改為在 `run` 開頭 `cd "$PLATFORM_DIR"`。推送修正到 main 後沒有再產生失敗的 run（確認檔案有效）。經使用者同意，刪除沒有 Release 的舊 `v0.1.0` tag 並改指向 `84983fb` 重新推送。**平台 repository 的 `templates/game-release.yml` 仍有此錯誤**，其他遊戲照抄會遇到相同失敗，建議在平台修正。
- workflow 註記：`actions/checkout@v4`、`actions/setup-node@v4` 以 Node.js 20 為目標，GitHub 目前強制以 Node.js 24 執行並顯示棄用警告；不影響結果，之後範本更新到新版 action 時一併更新。

### 新增／修改檔案

- 新增 `.github/workflows/release.yml`（發布 workflow）。
- 新增 `.playroom/tools/playroom-game-tools-1.2.0.zip`（平台驗證工具，6 個檔案：`pack-game.mjs`、`validate-game.mjs`、`game.schema.json`、`playroom-sdk.js`／`.d.ts`、`metadata.json`）與 `.playroom/game-tools.lock.json`（toolsVersion 1.2.0、SHA-256 `24a2fd36b405ae9f1ce1303e53ac6b0a0d0a2798c04e796f5790a2663d46f022`）。`.gitattributes` 原本就有 `*.zip binary`，工具 ZIP 不會被換行轉換改到雜湊。
- 修改 `tests/polish.test.ts`：`game.json` 版本測試從寫死 `0.1.0` 改為檢查 `public/game.json`、`package.json`、`package-lock.json`（兩處）版本一致且為 semver；之後提高版本不必改測試，也能擋下只改一處的情況。
- 修改 `README.md`（狀態列、新增「發布」小節）、`PLAN.md`（M1-17 → 進行中）、本檔。
- 版本維持 `0.1.0`（`package.json`、`package-lock.json`、`public/game.json` 已一致），不使用預發布版。

### 規格核對

- 已讀線上（main）《開發與發布標準》「建置與打包」「驗收與上架」、[Release workflow 範本]、[版本與升級指引]「產出與固定工具」。SDK 相關段落略過（本作未接 SDK）。
- 平台 repository 沒有任何 tag，固定到當時 `main` 的 commit `59a10e5867905564287b59710fe2d1154f7983fb`（2026-11-21「docs: 集中遊戲開發規格並精簡 Agent 範本」）；GAME_TOOLS_VERSION 1.2.0、SDK 1.1.0、protocol 1、Manifest schema 1／2。該 commit 的 `templates/game-release.yml` 與線上 main 版本逐字相同。

### workflow 說明

- 觸發：只有 `push` 的 `tags: ['v*']`（推送分支、PR、手動都不會執行）。權限 `contents: write`；checkout `persist-credentials: false`；`GH_TOKEN` 只提供給最後的發布步驟。沒有 `continue-on-error`、`always()` 或 `if:`，任何步驟失敗都不會建立 Release。
- 與範本的差異只有：`GAME_DIR: dist`；在 setup-node 之後、版本檢查之前加入三個步驟——「Check Node.js version (24.22.1+)」（`setup-node` 沿用範本的 `node-version: '24'`、`check-latest: true`，會取最新的 24.x，目前為 24.22.3；額外檢查確保不低於規格要求的 24.22.1）、`npm ci`、`npm run build`。檔頭註解記錄來源 commit 與固定工具。
- 其餘照範本：核對 `'v' + dist/game.json.version === tag` 且 `GAME_DIR` 在 repository 內 → 以 lock 驗證工具 ZIP 的路徑與 SHA-256 → 解壓到 `runner.temp`，以 `metadata.json` 驗證工具版本與逐檔 SHA-256 → 在工具目錄執行 `pack-game.mjs dist → runner.temp/playroom-release/game.zip` 與 `validate-game.mjs`（輸出 ZIP 在成品目錄外；pack 會自行建立輸出目錄）→ `gh release create <tag> game.zip --verify-tag --generate-notes --prerelease=<版本是否含 ->`。Release 只附一個 `game.zip`；該 tag 已有 Release 時 `gh release create` 會失敗，不會覆寫。
- 沒有在 workflow 加入 `npm test`／`check:dist`（計畫只要求 install 與 build；四項檢查在推 tag 前於本機執行），避免 Linux runner 上額外的失敗點讓已推送的 tag 卡住。

### 固定工具的產生方式

- 在本專案之外的暫存目錄 `%TEMP%\shardwake-release-20261129-030048`：`git -c core.autocrlf=false clone` 平台 repository 並 checkout 上述 commit（本機 git 預設 `core.autocrlf=true`，會把 SDK 與 schema 轉成 CRLF、改變雜湊，所以關閉）。
- 本機 Node 是 24.19.0，低於平台 `engines` 與規格要求的 24.22.1，因此在同一個暫存目錄下載官方 Node v24.22.3 win-x64 ZIP（以 nodejs.org 的 SHASUMS256.txt 驗證），只在當次指令的 PATH 使用，沒有安裝到系統。
- `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 PUPPETEER_SKIP_DOWNLOAD=1 npm ci --ignore-scripts`（247 個套件，沒有下載任何瀏覽器；better-sqlite3 的原生編譯被略過，pack／validate 不需要它）→ `npm run sdk:build`、`npm run game:schema`、`npm run game:tools`。重新產生的 SDK 與 schema 與平台已提交的檔案相同（`git status` 只有 lock 變動）。
- **偏離**：平台 repository 內 `templates/game-tools.lock.json` 的 SHA-256 是 `7d988e2f…43a6`，本機重建得到 `24a2fd36…f022`。工具的來源輸入（metadata `sourceInputs`）來自同一個 commit，差異應是 ZIP 壓縮（zlib 版本）或 esbuild 在不同機器產出的細微差異；平台沒有公開的工具 Release 可以比對。依指引「第一次接入工具需要在平台 checkout 本地產生經驗證產物」，本專案固定的是本機產生並驗證過的 ZIP 與對應 lock，workflow 以它們自我校驗。

### 本機驗證結果

- 四項檢查：`npm run typecheck` 通過；`npm test` 32 個檔案、661 通過、1 略過（與 M1-16 相同）；`npm run build` 通過；`npm run check:dist` 通過（9 個檔案、1 個目錄、6.21 MiB，版本 0.1.0）。
- 平台 CLI（Node 24.22.3）：`npm run game:pack -- C:/Users/Tommy/Desktop/fps/dist <暫存>/out/game.zip` → `Packed shardwake v0.1.0 … (tools 1.2.0)`；`npm run game:validate -- <暫存>/out/game.zip` → `Valid: shardwake v0.1.0 (tools 1.2.0)`，結束碼 0。
- ZIP 內容：2,637,857 bytes（2.52 MiB，上限 512 MiB）；9 個檔案（上限 50,000），解壓後 6,512,014 bytes（6.21 MiB，上限 2 GiB）；根目錄 `game.json`（1,687 bytes，id `shardwake`、version `0.1.0`、schemaVersion 1、devices `["desktop"]`）、`index.html`（入口）、`cover.png`（800 × 500、494,727 bytes，上限 5 MiB）與 `assets/`（1 個 CSS、5 個 JS chunk：index、three、rapier、tweakpane、tweakpane-plugin-essentials）；沒有隱藏檔或 sourcemap。所有項目時間戳固定 2000-01-01、權限 0644。ZIP SHA-256 `1c796cdd37af5d7270ad41ad5a9de436a2a6dd92c4b0917db95e54ccea139516`（同一份原始碼重新 `npm ci`＋build 後雜湊相同）。
- 相對路徑：`index.html` 的引用全部是 `./assets/...`（另有 favicon `data:,`）；成品中沒有以 `/` 開頭的 `src`／`href`／`url()`，JS 中沒有 `"/assets/` 絕對路徑。
- 機密檢查（ZIP 驗證不代替）：以私鑰標頭、GitHub token（`ghp_`／`github_pat_`）、AWS key、Slack token 樣式掃描 `dist/`，唯一命中是 rapier chunk 內嵌 WASM 的 base64 字串（巧合符合 `AKIA` 樣式），不是憑證；成品不含 `.env` 或無關建置檔案。
- **workflow 演練**：把本專案工作樹快照（`git ls-files -co --exclude-standard`，包含尚未提交的 workflow 與 `.playroom/`）放到暫存目錄，把 `release.yml` 的每個 `run` 步驟依序抽出，以 Git Bash＋Node 24.22.3 模擬 `GITHUB_WORKSPACE`／`GITHUB_ENV`／`runner.temp` 執行（發布步驟略過）：Node 檢查、`npm ci`（52 個套件）、`npm run build`、版本核對（`v0.1.0`）、工具 lock 驗證、解壓與逐檔驗證（`Playroom tools 1.2.0, SHA-256 24a2fd36…`）、pack、validate 全部通過，產出的 `game.zip` 與上面平台 CLI 的結果逐位元組相同。反向測試：tag `v0.1.1` → `Tag and manifest version differ`；`GAME_DIR=../out` → `GAME_DIR must be a directory inside the game repository`；工具 ZIP 多 1 byte → `Tool archive checksum differs`，三者都以非零結束碼停止。
- Linux：`package-lock.json` 已包含 `@rolldown/binding-linux-x64-gnu`、`lightningcss-linux-x64-gnu`、`@typescript/typescript-linux-x64`，`npm ci` 在 ubuntu-latest 會安裝對應的原生套件；唯一的 install script 是 `fsevents`（只在 macOS 安裝）。
- 暫存目錄（平台 clone、可攜 Node、ZIP、演練快照）在驗證完成後刪除。

### 偏離計畫之處與決定

- 「確認公開」：`gh repo view` 顯示 `TommyLamm/shardwake` 已是 PUBLIC，不需要變更。
- 範本要求固定工具（工具 ZIP＋lock 一起提交），計畫沒有寫到；照版本指引加入 `.playroom/`。
- Node：workflow 沿用範本的 `'24'`＋`check-latest`，另加 24.22.1 下限檢查，而不是寫死某個修補版，讓與範本的差異最小；本機驗證用 24.22.3（下載到暫存目錄）。
- 測試的版本檢查改為「三處一致」（見上）。
- 本機的 Docker CLI 預設 context 指向遠端開發伺服器，不適合拿來跑 Linux 演練；曾誤拉一次 `node:24.22.3` 映像，已立即刪除，沒有啟動容器。

### 之後每個里程碑的發布步驟

給 M2-06（v0.2.0）、M3-04、M4-04、M5-08 重複使用。指令以 Git Bash 為準；推 tag 之前的步驟不需要授權，推 tag 與之後的每一步都需要使用者明確授權。

1. 提高版本（只增不減，已匯入的版本不能覆寫）：`npm version <x.y.z> --no-git-tag-version`（改 `package.json` 與 `package-lock.json`），再改 `public/game.json` 的 `version`。同時更新 `game.json` 的 `description`／`instructions` 與封面，讓它符合這一版的內容。
2. 四項檢查：`npm run typecheck && npm test && npm run build && npm run check:dist`；需要時加 `npm run check:browser`（含平台模擬頁 iframe）。
3. 本機完整驗證（Node 24.22.1 以上；本機 Node 不夠新時，把官方 Node 24 ZIP 下載到暫存目錄並以 SHASUMS256 驗證，只改當次 PATH）：

   ```sh
   W="$(cygpath -u "$TEMP")/shardwake-release-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$W" && cd "$W"
   git -c core.autocrlf=false clone https://github.com/TommyLamm/playroom-platform.git platform
   cd platform && git checkout 59a10e5867905564287b59710fe2d1154f7983fb   # 與 .playroom 固定工具同一 commit
   PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 PUPPETEER_SKIP_DOWNLOAD=1 npm ci --ignore-scripts
   npm run game:pack -- C:/Users/Tommy/Desktop/fps/dist "$W/game.zip"
   npm run game:validate -- "$W/game.zip"       # 預期：Valid: shardwake v<x.y.z> (tools 1.2.0)
   unzip -lv "$W/game.zip"                      # 核對檔案數、大小、根目錄 game.json／index.html／cover.png／assets/
   cd / && rm -rf "$W"
   ```

   也可以直接用固定工具（與 workflow 相同的程式）：把 `.playroom/tools/playroom-game-tools-1.2.0.zip` 解壓到暫存目錄，執行 `node pack-game.mjs <本專案>/dist <暫存>/game.zip` 與 `node validate-game.mjs <暫存>/game.zip`。另外做機密掃描（私鑰、token、`.env`），確認成品只含遊戲檔案。
4. 提交並推送 `main`，確認 `dist/` 沒有被提交、`.playroom/` 已提交。
5. **取得授權後**推送 tag：`git tag v<x.y.z>` → `git push origin v<x.y.z>`。用 `gh run list --workflow release.yml`、`gh run watch <id>` 追蹤；成功後 `gh release view v<x.y.z> --json assets,isPrerelease,url` 確認只附 `game.zip`、不是預發布。
6. workflow 失敗時不會有 Release：以 `gh run view <id> --log-failed` 找原因並修正。tag 已推送但沒有 Release 時，優先提高修補版本重新發布；要刪除並重推同名 tag 必須先取得使用者同意。
7. 平台匯入與上架（下一段）；完成後在該計畫的實作紀錄寫遊戲 ID、版本、Release URL 與已完成的階段（ZIP 驗證／GitHub Release／平台上架）。
8. 升級平台工具（只在需要新規則時）：在新的平台 commit 以 `npm ci`、`npm run sdk:build`、`npm run game:schema`、`npm run game:tools` 產生工具，把 `artifacts/playroom-game-tools-<版本>.zip` 與 `templates/game-tools.lock.json` 複製到 `.playroom/tools/` 與 `.playroom/game-tools.lock.json`，刪除舊工具 ZIP，以單一明確的 commit 提交，並同步更新 workflow 檔頭註解、README「發布」與本段的 commit。

### 平台匯入與上架步驟

依《開發與發布標準》「驗收與上架」，以下由人工在 Playroom 管理後台完成；自動驗證、載入成功都不能代替人工確認，agent 不確認、不上架。

1. **加入來源**（第一次）：管理後台 →「遊戲更新」→「加入來源」，加入公開 repository `TommyLamm/shardwake`。
2. **匯入**：「檢查新版」→ 勾選 `shardwake` 的 `v0.1.0` Release 並確認 →「匯入」。預設選最新有效正式版；匯入時平台會再跑一次完整驗證；匯入完成**不會**自動上架。關閉匯入視窗不會停止已提交的批次，可在「匯入紀錄」重開；資料變動時刷新並重新確認候選。匯入中斷時查[匯入恢復指南](https://raw.githubusercontent.com/TommyLamm/playroom-platform/main/docs/game-dev/import-recovery.md)。
3. **預覽並實際遊玩**（真實桌面瀏覽器、預覽子目錄的跨來源 iframe）：
   - [ ] 載入畫面 → 標題 →「點擊開始」鎖定滑鼠；音效在點擊後才響（載入時不自動播放）。
   - [ ] 主要玩法：WASD 移動與自動衝刺、跳躍／二段跳／噴射、滑鏟、Dash、跑牆與蹬牆跳、攀爬、抓鉤；1–5 切換 5 把武器射擊、開鏡、換彈、近戰；打假人、移動靶與訓練無人機（受擊、死亡與重生）。
   - [ ] 結束與重新開始：跑完一輪跑酷計時賽（最佳成績保存）、按 T 重來；暫停選單「重新開始訓練」「返回標題」後再開始。
   - [ ] Esc 暫停／繼續、切換分頁自動暫停；設定（靈敏度、視野、畫質、音量）與按鍵重新綁定可用，重新整理後仍保留。
   - [ ] 全螢幕：遊戲內與平台的全螢幕、填滿視窗切換時畫面正確縮放，iframe 沒有重新載入。
   - [ ] 畫面與資源：封面在列表顯示正常；遊戲內沒有缺圖或 404；主控台沒有錯誤；FPS 合理。
   - [ ] 本機存檔：設定、按鍵、最佳成績以 `shardwake:` 開頭的 key 保存（首版，沒有舊存檔相容問題）。
   - 本作沒有 SDK，不需要測登入保存與排行榜；`devices` 只有 `desktop`，不需要手機驗收。
4. **人工確認**：預覽後按「確認通過」（按版本保存確認者與時間，新版本需要重新確認）。
5. **發布**：確認後再按「發布」；遇到 409 STATE_CONFLICT 時刷新並重新人工確認，不自行補最新狀態重送。發布後到公開頁面再測一次遊玩。
6. **回退**：之後的版本出問題時，在「遊戲與版本」把已公開的歷史版本回退為目前版本（舊版保留供回退；批量發布不能降版）；下架同樣需要人工確認。修正以提高版本、發布新 tag 進行，不覆寫既有 Release。

### 未驗證

- 本機工具 ZIP 的 SHA-256 與平台 repository 提交的 lock 不同（見上）；workflow 以本專案的 lock 自我校驗並通過，平台匯入時會再以自己的驗證檢查，尚未實際匯入確認。
- 平台匯入、預覽遊玩（真實桌面瀏覽器、跨來源 iframe）、人工確認與上架：須由使用者在管理後台完成。
- 以及 M1-08～M1-16 累積的實機項目（手感、GTX 1650 實際 FPS、聽感、HUD 可讀性等），見 README「已知問題」。

[開發與發布標準]: https://raw.githubusercontent.com/TommyLamm/playroom-platform/main/docs/game-dev/game-development.md
[Release workflow 範本]: https://raw.githubusercontent.com/TommyLamm/playroom-platform/main/templates/game-release.yml
[版本與升級指引]: https://raw.githubusercontent.com/TommyLamm/playroom-platform/main/docs/game-dev/sdk-versioning.md

# 主專案發布與下游同步

## 分支角色

| 分支 | 用途 |
|---|---|
| `dev` | 主專案日常開發，PR 都送到這裡。 |
| `main`（預設分支） | 只放已發布的正式版本。新 fork 複製它，玩家的 **Sync fork** 也同步它。 |
| `published` | 舊版下游 Auto Sync 讀取的正式版鏡像，發布時與 `main` 一起前進。舊 fork 都更新同步工具後再移除。 |

## 主專案：在 dev 檢查，手動發布到 main

`dev` 的 Push／PR 只做檢查，不會部署。要發布時，到 **Actions → Deploy RO Survivors to GitHub Pages → Run workflow** 選 `dev`。

1. 部署前先確認 `main`、`published` 都能快轉到這個版本。若 `main` 有 `dev` 沒有的提交（例如直接合進 `main` 的文件修正），流程會在部署前停下，請先把 `main` 合併回 `dev`。
2. 比對遊戲發布檔案與上一次成功的 Pages 部署（不論來自哪個分支）。遊戲內容有變才跑完整測試並部署。
3. 部署成功、確認遊戲已上線後，才把 `main` 和 `published` 快轉到這個版本。失敗或取消的部署不會推進正式版。

遊戲內容相同時不重新部署，也不重發公告，但仍會推進 `main`，讓配套的 CI／文件更新送到下游。`skip_full_tests` 只略過完整遊戲測試，仍須通過輕量檢查與內容確認。從 `main` 手動執行可重新部署目前的正式版。

送到 `main` 的 PR 只能是已上線遊戲的維護更新（CI、文件），會比對目前上線的遊戲內容，不一致就失敗。合併後要把 `main` 合併回 `dev`，否則下次發布會在部署前停下。

### 一次性設定

- 從切換當下的 `main` 建立 `dev`。
- **Settings → Environments → github-pages → Deployment branches and tags**：加入 `dev`。
- 不要用會擋住 GitHub Actions 的保護規則鎖住 `main`；發布流程需要用內建權杖快轉 `main`。

## 下游：fork 的 main 就是自己的網站

新版 Auto Sync 把 fork 的預設分支（通常是 `main`）更新到上游 `main`，然後在預設分支上部署。GitHub Pages 預設只允許預設分支部署，所以不需要額外設定。

- **可以快轉**：直接更新並部署。
- **fork 已包含正式版，另有自己的修改**：不需同步，保留原樣。
- **fork 有自己的修改，尚未包含正式版**：像 **Sync fork** 一樣合併上游正式版。有衝突時停止，不覆寫任何修改。只有直接 fork 自主專案的儲存庫才會自動合併。
- **正式版更新了 `.github/workflows`**：GitHub 不允許內建權杖寫入新的 workflow 變更時，Auto Sync 會停下並提示按一次 **Sync fork → Update branch**。

需要 fork 擁有者處理的狀況（衝突、workflow 更新被拒、不是直接 fork 自主專案），同一個上游正式版加上同一個 fork 版本只失敗一次，因此只寄一封失敗通知。這筆紀錄存在 Actions 快取；之後的排程查到紀錄就不下載、不同步，結果顯示成功，並在摘要寫「等待你處理」。擁有者更新自己的分支、或上游發布新版本後，會重新嘗試。快取被清除時會再通知一次。網路或 GitHub 暫時故障不算在內，下一次排程會照常重試。手動執行 Auto Sync 一律完整重試。

fork 的 `main` 有 Push（包括按 Sync fork）時，遊戲內容有變就會部署。從預設分支手動執行 Auto Sync 也會補跑 Pages 檢查，讓先前部署失敗的使用者用同一個按鈕重試；內容未變時不部署。

從非預設分支手動執行 Auto Sync 是驗證模式，只更新 `codex/sync-validation`，並跑 Pages 檢查，不部署網站。

### 舊 fork 的過渡

舊版 Auto Sync 存在 fork 自己的 `main` 上，主專案無法遠端更新。排程也寫在同一個檔案裡，所以舊 fork 仍是每 6 小時檢查一次，按 **Sync fork → Update branch** 後才會改成每 20 分鐘。過渡期間：

- 主專案持續更新 `published`。正式版沒有改到 `.github/workflows` 時，舊版 Auto Sync 照常同步。
- 正式版改到 `.github/workflows` 時，舊版 Auto Sync 推送 `published` 會被 GitHub 拒絕，紀錄顯示 `refusing to allow a GitHub App to create or update workflow ... without workflows permission`。舊版沒有「只通知一次」的機制，之後每次排程都會失敗並寄通知，直到按一次 **Sync fork → Update branch**。
- 下游的 `published` 仍可部署。已在 github-pages 環境允許 `published` 的 fork 照常運作。
- 環境只允許 `main` 的舊 fork 仍會失敗，直到按一次 **Sync fork → Update branch** 拿到新版 Auto Sync。

更新後改由 `main` 部署；自己 fork 的 `published` 分支停止更新，可以保留或刪除。

## 維護 CI：判斷放在 scripts/，不要改 workflow 檔

GitHub 不允許 workflow 的內建權杖推送改到 `.github/workflows/` 的提交。只要正式版改到這個資料夾，每個 fork 的 Auto Sync 都會停下，要擁有者自己按一次 **Sync fork → Update branch**。所以 `auto-sync.yml` 和 `pages.yml` 只保留 GitHub 規定必須寫在 workflow 檔裡的部分：觸發條件與排程、權限、`concurrency`、job 之間的 `needs`、`environment`、`uses:` 動作。其餘判斷都在腳本裡，改了會照常同步到下游：

| 腳本 | 負責 |
|---|---|
| `scripts/ci-policy.mjs` | 哪些 job 要跑（`ciRouting`）、要不要完整測試與部署（`ciPolicy`） |
| `scripts/ci-validate.mjs` | Validate 的內容比對、維護 PR 檢查、發布前快轉檢查，輸出 `full_tests`、`deploy`、`game_changed` |
| `scripts/stage-pages.mjs` | 把遊戲資料夾（`GAME_DIRECTORY`）複製到 Pages 暫存區，並填入 `sw.js` 的快取版本 |
| `scripts/custom-assets.mjs` | 部署時把 fork 的 `custom-assets/` 套用到暫存區，並修正引用舊素材的圖包。主專案只在這個資料夾保留 `README.md`，之後也不要修改或加入檔案，避免下游合併衝突。[使用說明](custom-assets.md) |
| `scripts/precache.py` | 依實際檔案計算 `sw.js` 的 `SHELL`、`ASSETS`、`PRECACHE`；本機伺服器與部署共用，改它也會觸發重新發布 |
| `scripts/auto-sync.mjs` | Auto Sync 的 `plan`、`waiting`、`sync`、`finish` 四個步驟，彼此用 `RUNNER_TEMP` 裡的狀態檔傳遞 |

腳本自己從 `GITHUB_*` 環境變數與事件內容（`GITHUB_EVENT_PATH`）讀取儲存庫、事件、分支、預設分支與手動輸入，workflow 不另外傳參數。新增判斷時改腳本並加測試；`tests/workflow-files.test.mjs` 會擋下多行 `run:`、寫死的分支或儲存庫名稱，以及寫在 workflow 裡的遊戲資料夾名稱。

真的必須改 workflow 檔時（換排程、加權限、加 job、換 `uses:` 動作），盡量集中在同一次發布，並在公告提醒下游按一次 **Sync fork**。

## 部署與同步問題排除

### 首次部署沒有啟動

確認自己的 fork 已啟用 Actions，並在 **Actions → Auto Sync → Run workflow** 從預設分支 `main` 執行。從其他分支執行是驗證模式，不會部署正式網站。

GitHub 預設停用新 fork 的排程工作流程，因此第一次需要手動啟用 Auto Sync；啟用後約每 20 分鐘會自動檢查，排程可能延遲。沒有新版本時只抓同步腳本（不到 1 MB）比對 commit 編號，不會下載整個儲存庫。[GitHub 工作流程啟用說明](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows)

### 部署分支不允許發布

訊息指出 `published` 不允許部署：fork 還在用舊版同步工具，按一次 **Sync fork → Update branch** 後重跑 Auto Sync。

訊息指出 `main` 不允許部署：到 **Settings → Environments → github-pages → Deployment branches and tags**，把 `main` 加回允許清單，保留其他審核與保護規則。這項設定需要儲存庫管理員操作，workflow 的內建權杖無權代為更改。

### Auto Sync 提示有衝突或更新了自動化設定

到 **Code → Sync fork → Update branch**。有衝突時先處理衝突，不要用 **Discard commits** 捨棄自己的修改。完成後網站會自動部署。

### 部署顯示 Skipped 或失敗後要重試

若日誌寫出遊戲內容未變，表示網站已是相同內容，不需要重新部署。若先前部署失敗，修正原因後從預設分支重跑 Auto Sync，會補跑 Pages 檢查與必要的部署。

### 停止自動同步

到 **Actions → Auto Sync → ⋯ → Disable workflow**。已啟動的流程需另行取消。

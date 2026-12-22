# Fork 使用自製素材

把素材放進儲存庫根目錄的 [`custom-assets/`](../custom-assets/)，推送到自己的 `main` 就會自動部署。不必安裝工具、不必執行 `npm run build:startup`，也不用改遊戲資料夾裡的檔案。

## 取代現有素材

`custom-assets/` 對應 `ro-survivors-frontend-2026-12-02/assets/`，路徑和檔名（含大小寫）都要相同：

| 想換的素材 | 放置位置 |
|---|---|
| 卡片圖 | `custom-assets/cards/4001.png` |
| 物品圖示 | `custom-assets/items/501.png` |
| 怪物圖集 | `custom-assets/sprites/poring.png`，影格位置不同時再加上 `poring.json` |
| 角色、裝備外觀 | `custom-assets/parts/…` |
| 音效、背景音樂 | `custom-assets/sounds/…`、`custom-assets/bgm/…` |

在 GitHub 網頁操作時，打開 `custom-assets` 資料夾，按 **Add file → Upload files**，把整個 `cards` 或 `sprites` 資料夾拖進去，再按 **Commit changes**。

## 新增素材

新檔案要登記在素材清單，遊戲才找得到。建立 `custom-assets/manifest.json`，**只寫自己新增或修改的項目**：

```json
{
  "sprites": { "my_poring": "sprites/my_poring.json" },
  "icons": { "my_icon": "icons/my_icon.png" }
}
```

部署時會合併到官方清單，之後官方新增的項目照樣保留。清單只負責讓遊戲找到檔案。要讓新怪物出場，另外依照[本機 MOD 說明](extensions.md)註冊。

## 確認結果

到 **Actions** 點開最近一次部署，摘要的「自製素材」會列出取代和新增了哪些檔案。想取代的檔案若出現在「新增」，代表路徑或檔名不對。

以下情況會停止部署並指出檔案，原本的網站不受影響：JSON 格式錯誤、副檔名是 `.png` 但內容不是 PNG、檔名只有大小寫不同、清單指定的檔案不存在。

本機預覽需要 Node.js 和 Python 3：

```bash
node scripts/stage-pages.mjs test-results/site && python3 -m http.server 8080 --directory test-results/site
```

再開啟 `http://localhost:8080`。`serve_local.py` 直接讀取遊戲資料夾，不會套用 `custom-assets/`。重新預覽前先刪除 `test-results/site`。

## 為什麼不直接改 assets/

遊戲會優先讀取事先打包好的圖包（`assets/packs/`），只換原始檔案時，部分畫面仍會顯示舊圖。自行重新打包又會改到 `startup-packs.json`、`index.html` 等每次改版都會更新的檔案，讓 Auto Sync 發生衝突。

主專案不會在 `custom-assets/` 放素材，所以這裡的檔案不會和正式版衝突。每次同步後都會用新版遊戲重新套用一次。官方更新了你取代的素材時，仍以你的版本為準。

**已經改過 `assets/` 的 fork**：先照上表把自己的檔案複製到 `custom-assets/`，再把 `ro-survivors-frontend-2026-12-02/assets/` 和 `index.html` 還原成官方版本。

送 PR 給主專案時，請不要包含 `custom-assets/` 裡的素材。

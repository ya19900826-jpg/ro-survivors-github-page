# 手機主畫面登入配對

分站玩家點選官方帳號登入時，遊戲內的主站頁面與頂層官方登入頁透過這個服務交接一次授權。輸入密碼和驗證帳號仍使用原本的主站及 Supabase Auth。分站只取得遊戲專用連線。配對服務沒有資料庫、管理後台或簽發登入憑證的權限。

## 部署

1. 在正式主機上，將本目錄部署到 `game-guard` 旁。確認 `../game-guard/turnstile.env` 只提供現有的 `TURNSTILE_SECRET`，檔案權限為 0600，且金鑰對應主站的 Turnstile 元件。不要將密鑰放入版本庫。沿用既有的 `xai-proxy` 私有網路，不對外開放 8792。
2. 在此目錄執行 `docker compose -p ro-login-pairing config --quiet`，再執行 `docker compose -p ro-login-pairing up -d --force-recreate`。執行 `docker compose -p ro-login-pairing exec -T pairing node -e 'fetch("http://127.0.0.1:8792/health").then(r => { if (!r.ok) process.exit(1) })'` 確認服務已啟動。
3. 將 [routes.caddy](routes.caddy) 的區塊加入 `supabase.xaidating.com` 的站台設定，放在通用代理及通用 OPTIONS 處理之前。保留原本的帳號防護與其他路由。由可信任的反向代理覆寫用戶端 IP，勿記錄請求或回應內容。驗證完整 Caddy 設定後重新載入。
4. 確認以下預檢回應為 200，允許的來源只有 `https://ro.philforge.com`。用其他來源重試應為 403。接著更新主站授權頁及相依模組，確認主站可用後再同步分站。

```sh
curl -i -X OPTIONS https://supabase.xaidating.com/ro-login/v1/start \
  -H 'Origin: https://ro.philforge.com' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type'
```

只執行一個服務程序。所有配對都在記憶體內，重啟會讓尚未完成的配對失效。回復舊版時先讓主畫面玩家改用 Email 驗證碼，再移除上述路由，確認 Caddy 重新載入後執行 `docker compose -p ro-login-pairing down`。不需修改共用帳號防護服務、資料庫或已登入玩家的授權。

## 資料與期限

- 官方內嵌頁依瀏覽器回報的分站來源產生配對，Turnstile 驗證結果須符合主站、用途及這次請求的來源、儲存選項、公鑰和驗證值。頁面保留一次性私鑰和領取用的隨機值。六位數只供玩家目視核對。
- 官方連結的網址片段只帶配對識別碼及單次檢視票證。開啟後清除片段，票證用過即失效。官方頁顯示分站網址與號碼，只有玩家登入並同意後才會送出以 Web Crypto ECDH P-256 與 AES-GCM 加密的登入結果。服務只存放密文、公開參數與票證摘要。
- 遊戲回到前景時，官方內嵌頁需提供相符的分站來源與領取憑證。結果只交付一次，交付後立即刪除。配對最多 5 分鐘，授權結果最多 90 秒，兩個期限以先到者為準。可在遊戲或官方頁取消。

## 驗證

從專案根目錄執行 `node --test tests/login-pairing.test.mjs` 可離線測試服務。執行 `npm run test:official-login` 及 `node tests/official-login-browser.mjs --webkit-home` 可用本機配對服務、暫時 PostgreSQL、模擬帳號和 Turnstile 測試跨站流程。

上線驗收時，從實體 iPhone 主畫面開啟分站，確認官方頁的網址、分站和號碼，測試取消後重試、登入後關閉官方頁、回遊戲自動登入、重新整理及登出。另測試 Email 驗證碼備援。

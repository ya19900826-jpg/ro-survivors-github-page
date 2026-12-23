# 本機 MOD 與插件開發

遊戲目錄為 `ro-survivors-frontend-2026-12-02/`。擴充功能使用瀏覽器原生 ES 模組，開發時直接執行 `python3 serve_local.py`。不需要重編譯遊戲主程式。只匯入自己信任的程式碼，插件和遊戲享有相同的網頁權限，可以讀寫這個來源的存檔。這個介面沒有提供沙箱或遠端安裝。

## 試跑範例

1. 在遊戲目錄的 [extensions/local.js](../ro-survivors-frontend-2026-12-02/extensions/local.js) 加入範例的匯入，並更新 `mods` 陣列。保留後面的停用設定與 `localExtensions` 匯出。
2. 用本機伺服器開啟遊戲，建議使用獨立的瀏覽器設定檔測試。若舊頁面已由 Service Worker 接管，可關閉舊分頁後重新進入，或使用新的本機連接埠。
3. 以單人模式進入普隆德拉原野。第一波怪物池會多出「觀察用果凍」，沿用現有圖集與掉落。左下角顯示擊倒數，離場後自動清除。
4. 移除範例的匯入與清單項目即可停用範例。測試中途存檔時，續玩前應保留相同的模組及素材，遊戲不會把模組原始碼寫入角色存檔。

```js
import { fieldStudy } from "./examples/field-study.js";
const mods = [p2p, fullarea, fieldStudy];
```

完整實作見 [field-study.js](../ro-survivors-frontend-2026-12-02/extensions/examples/field-study.js)。預設註冊 `p2p` 與 `fullarea`。網址參數 `?nomod=p2p&nomod=field-study` 可暫時略過指定 ID 的註冊，`?nop2p=1` 也可單獨停用私人廣場。靜態匯入仍會執行，因此模組頂層應避免副作用。若要完全移除程式碼，請同時刪除匯入及清單項目，再移除模組目錄。

建議每個 MOD 使用自己的 `extensions/<id>/` 目錄，入口只需匯出含有 `id`、`apiVersion` 與 `hooks` 的物件。重型功能可等玩家操作後再以相對路徑動態匯入。離線清單會自動包含目錄中的 JS、CSS、JSON。請避免從查詢參數讀取模組路徑或執行遠端程式碼。

### 地面技能全範圍命中

`fullarea` 讓暴風雪、怒雷強擊與隕石術每一擊都命中當下仍在施放範圍內的敵人。特效與擊退來源沿用隨機落點，單次傷害與攻擊次數維持原值。敵人留在範圍內會受到更多次傷害。網址加上 `?nomod=fullarea` 即可恢復原先的落點判定。

### 單人倍速戰鬥的省效能更新

[standalone-battle-pace.js](../ro-survivors-frontend-2026-12-02/standalone-battle-pace.js) 直接整合在引擎，不屬於上方清單。單人戰鬥的一張畫面需要計算兩次以上時，移動、碰撞、傷害與掉落照樣逐次計算，怪物貼圖、特效、鏡頭與天氣只在最後更新一次。觸控裝置在 2×、3× 持續跑不順時，會依序限制為 30 張 1 倍、30 張 0.75 倍、20 張 0.6 倍解析度，等級保留到分頁關閉。切回 1× 或離開戰鬥即恢復玩家設定，存檔的設定不變。組隊、公會戰、世界王與 PvP 不啟用。網址加上 `?nomod=mobile-speed` 可停用並比較。

## API 第 1 版

| 欄位 | 約定 |
| --- | --- |
| `id`、`apiVersion` | 必填。ID 以小寫英文字母起頭，可含小寫字母、數字、底線、連字號，版本為數字 `1`。 |
| `requires` | 依賴的模組 ID 陣列。系統先安裝依賴，再依清單順序處理其餘項目。 |
| `groundCoverage` | 地面連擊技能 ID 對應的施放半徑比例，每個 ID 只能註冊一次。`1` 涵蓋整個施放範圍，`0.5` 取一半半徑，最小為原落點半徑。`0` 或未指定時沿用原落點判定。 |
| `monsters` | 每筆有唯一的 `id`、`name`、`level`、`hp`、`speed`、`damage`、`exp`、`radius`。預設以 ID 查圖集，亦可用 `sprite` 指定既有素材。 |
| `translations` | 依語言分組的原文字串與譯文。相同語言的擴充鍵不可重複。未命中時沿用遊戲原有翻譯。 |
| `gearSources` | 以自己的怪物 ID 對應已註冊的掉落來源，複製裝備掉落，不複製卡片。跨模組使用時宣告 `requires`。 |
| `gearExtras` | 以怪物 ID 對應額外的 `[{ id, rate }]`，追加至 `gearSources` 複製的裝備清單。來源怪物的掉落維持不變。 |
| `gearDrops` | 以自己的怪物 ID 對應 `[{ id, rate }]`，使用遊戲既有裝備 ID 與掉落率單位。同一怪物只能選擇一種裝備來源。明列和複製的掉落都會核對遊戲的裝備定義，僅有物品圖示的 ID 無法註冊。 |
| `soloWaves` | 每筆含 `stage`、從 0 起算的 `wave` 與自己的普通怪物 `monster`。只為這次一般單人遠征複製並擴充怪物池。組隊、回放、無盡之塔、競技場、季節活動及劇情專用關卡沿用原有波次。古城首次救援與劇情續玩也沿用原波次，通關後的一般遠征才會套用 MOD。 |
| `hooks` | 使用下表的生命週期函式。掛鉤的回傳值可為同步清理函式。 |

| 掛鉤 | 可讀資料與時機 |
| --- | --- |
| `ready` | 首頁就緒後收到 `language`，頁面結束時清理。 |
| `town` | 地圖就緒後收到 `map`、`language`。噴泉廣場為 `prontera_plaza`，南門為 `prt_fild08`。一般角色在噴泉廣場另有選用的 `usePlaza`。 |
| `battle` | 戰鬥建立後收到 `stage`、`job`、`party`、`resumed`、`language` 與 `stats()`。一般戰鬥讀檔與無盡之塔續玩都會將 `resumed` 設為真。呼叫 `stats()` 取得當下的 `time`、`kills`、`level` 快照。 |

掛鉤參數與戰鬥快照皆為唯讀。離開場景時依註冊的反向順序執行清理函式，適合移除 DOM、監聽器及計時器。若掛鉤要啟動非同步工作，請同步回傳可取消該工作的清理函式。掛鉤拋出的例外與被拒絕的 Promise 會寫到主控台，其他掛鉤繼續運作。模組載入與註冊階段則會直接回報缺少依賴、循環、版本與名稱衝突等錯誤，發布前需排除。

[內建清單](../ro-survivors-frontend-2026-12-02/extensions/builtins.js) 管理金字塔、獸人村、迷宮森林、吉芬地下密穴及螞蟻地獄的擴充資料。吉芬的掉落依賴迷宮森林，提供跨模組範例。引擎的兩個既有建置檔仍負責串接遊戲狀態與繪圖，不需要為上述擴充點修改它們。

## 私人廣場連線

[P2P MOD 入口](../ro-survivors-frontend-2026-12-02/extensions/p2p/index.js) 在 `ready` 加入首頁按鈕，按下後才載入介面和通訊程式。它使用現有的組隊驗證規則、玩家選單、遠征隊長及戰鬥引擎。操作步驟見 [P2P 私人廣場](../README.md#p2p-私人廣場)。

- `town` 掛鉤可在遊戲建立廣場連線前，同步呼叫一次 `usePlaza(Network)`。只在已有私人連線時註冊。每次進場只允許一個連線模組，依註冊順序生效。南門不提供此介面。
- 遊戲建立 `new Network(presence, on, lobbyId)`。透過 `presence()` 取得名稱、外觀、座標和朝向。連線物件提供 `online`、`send(action)`、`close()`。在建構完成後再通知 `on.welcome` 等事件。離場會呼叫 `close()`，房間本身可保留到玩家結束房間或關閉分頁。
- `usePlaza` 回傳 `blocked(trip)` 及 `start(client, room)`。先檢查地圖、難度、進度及單人存檔，再由隊員確認行程。戰鬥只接受合作遠征，透過 `client.createRunLink` 傳送同步資料。結束時返回噴泉廣場，不寫入南門的重連資料。
- [client.js](../ro-survivors-frontend-2026-12-02/extensions/p2p/client.js) 只轉送允許的動作及欄位。[room.js](../ro-survivors-frontend-2026-12-02/extensions/p2p/room.js) 由房主分配連線身分，處理組隊、出發確認與戰鬥轉送。連線中斷即釋放席位。玩家仍須信任房主，尤其是戰鬥狀態與掉落判定。
- [signal.js](../ro-survivors-frontend-2026-12-02/extensions/p2p/signal.js) 只接受 `RO3-` 直連碼，使用有限長度的 WebRTC 欄位重建資料通道。只允許 `host` 和 `srflx` 兩種 UDP 候選位址。校驗碼協助發現複製錯誤，請透過已確認對方身分的私訊交換。介面會顯示 IP 隱私提醒，玩家按「產生邀請碼」或「產生回應碼」後，瀏覽器才會建立 WebRTC 連線並使用 Google STUN。
- [transport.js](../ro-survivors-frontend-2026-12-02/extensions/p2p/transport.js) 限制訊息長度、頻率與佇列大小。[panel.js](../ro-survivors-frontend-2026-12-02/extensions/p2p/panel.js) 追蹤建立中和已連線的通道。取消、逾時、離開及結束房間時會關閉相對應的通道與連線。

執行 `npm run test:p2p` 驗證訊息過濾、邀請碼、席位、出發授權、通道清理與雙瀏覽器流程。瀏覽器測試使用本機 ICE，阻擋外部請求。跨網路直連須在實際的 NAT 環境另行驗證。執行 `npm run test:party` 可檢查原有南門組隊。

## 載入錯誤與重試

- 遊戲會先載入內建內容，再一次驗證整份本機清單。若匯入失敗、缺少依賴、名稱衝突，或圖集、波次、裝備 ID 無效，該次開啟會停用整份本機清單，避免混用不完整的規則。首頁會顯示錯誤原因，仍可使用內建內容。修正後按提示旁的重新整理按鈕即可重試。
- 若存檔曾使用 MOD，請先恢復當時的模組再續玩。停用清單不會刪除舊存檔、清除快取或回復第三方程式碼自行執行的操作。
- 從噴泉廣場出發時，若戰鬥素材包和原檔都無法讀取，可直接重試，或按返回按鈕或 Esc 回到廣場。重試會重新下載解碼失敗的圖集。無盡之塔會先讀取原本的角色配置，地圖、碰撞資料及必要圖集通過檢查後才消耗一次續玩機會。
- 南門入口模組下載失敗後，重新進入南門就會以新的網址重試。載入成功後會共用該模組。
- 離線版本更新需要完整的首頁腳本、素材清單、索引與啟動包。任何一項未能下載、驗證或寫入，現有的 Service Worker 會繼續服務。網頁連線正常時仍可使用原始素材回退。

## 載入與驗證

- 一般遊玩不需要額外工具。重新建置素材前執行 `npm ci`，並安裝提供 `cwebp` 的 WebP 工具（本次使用 1.6.0）。修改靜態匯入、素材或 `assets/manifest.json` 後執行 `npm run build:startup`，一併提交 `index.html` 的模組提示、索引、`assets/packs/` 與 `assets/parade/` 的變更。新增繪圖引擎用的圖示時也要更新 `battleIcons`。這是主專案的做法。Fork 只想換素材時，改用 [`custom-assets/`](custom-assets.md)，不需要工具，也不要提交重新建置的圖包，以免 Auto Sync 衝突。
- 首頁巡遊只讀取顯示方向的步行影格，個人頭像只需單格。南門模組於進入時載入。廣場仍會載入場景、角色、NPC 等當下需要的素材。
- 有本機角色時，首頁可操作後會背景讀取選角站姿包。選角只使用正面影格與原本的調色盤，只有選中的角色會按需讀取行走或戰鬥準備動作。動作下載失敗時保留站姿。若站姿包無法使用，會回退到原本的角色部件載入器。角色存檔不儲存圖片。
- 建置時 `scripts/build-character-previews.mjs` 以 `pngjs` 讀取原始部件，透過 `poseGroup` 將選角動作分組。新增部件路徑格式時請檢查分組規則，執行 `npm run build:startup` 和 `node --test tests/character-previews.test.mjs`，驗證素材清單都有對應預覽。
- 噴泉廣場或南門就緒後，兩個背景工作會優先讀取含蟻后的頭像包與特殊副本獎品包，接著分批讀取其餘頭像、物品圖示與卡片縮圖。頭像沿用待機第一格，物品沿用原始 PNG，卡片縮為 96 × 128，完整卡圖另存。離開廣場會暫停排程，已取得的圖包可繼續沿用。
- 遠征選單不會預抓戰鬥包或關卡地圖。確認出發才載入目標地圖、完整怪物動畫與戰鬥特效，並重用物品圖示。直接恢復戰鬥也會按需取得圖示。音效首次使用時才解碼。若地圖列出的環境音檔全部缺少，建置時會將地圖列入 `silentMaps`，略過無效下載。
- 部署時會比對 `manifestHash`，舊索引無法通過檢查。圖包本體為 gzip，靜態伺服器應按原始二進位提供。載入器先比對 SHA-256 再解壓，單包失敗時仍可按需取用原檔。廣場與普隆德拉原野使用壓縮圖包，當 WebP 比 PNG 更大時保留原圖。地形、碰撞資料與戰鬥動畫維持原檔。
- 首次安裝 Service Worker 時會驗證並重用 HTTP 快取，補齊首頁所需的腳本、索引及啟動包。未使用過的戰鬥包、地圖與音效仍需連線取得。
- 使用 `npm run check:light` 驗證部署引用與離線清單。
- 執行 `npm ci`、`npx playwright install chromium` 後，可用 `npm test` 跑單元測試。`npm run test:startup` 量測新瀏覽器環境從導覽到兩個首頁按鈕啟用為止的同源回應，並在獨立環境載入範例 MOD。另測原生音效解碼、503 復原及使用離線快取時的 MOD 設定錯誤。這些驗證使用獨立的瀏覽器環境，不改遊戲檔案。執行 `npm run test:browser` 可再驗證實際戰鬥、存檔與離線重開。
- 以 `RO_STARTUP_RUNS=3 RO_STARTUP_MBPS=20 npm run test:startup` 重複量測。報告在 `test-results/startup.json`，單位為毫秒與位元組。量測階段預設停用 Service Worker，使用 Resource Timing 的 `encodedBodySize`，不含 HTTP 標頭及背景安裝流量。時間受機器負載影響，CI 只對資料量、請求數和載入階段設限。

設定 `RO_STARTUP_WORKER=1` 可同時驗證首次安裝和接管。舊版的數據與量測條件見[冷啟動驗收](verification/startup.md)。

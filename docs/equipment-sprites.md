# 台版 PC RO 武器與盾牌外觀

比對來源為台版 `RAGNAROK_261002.exe` 的物品表、武器外觀表、SPR 圖片與 ACT 動作。範圍以本遊戲的裝備與外觀欄為準，包含 143 把武器、11 面盾牌、40 種職業及騎乘造型。吟遊詩人和舞孃共用職業代碼，進階後分別使用搞笑藝人與冷豔舞姬，合計 78 組造型。

| 比對項目 | 對應筆數 | 使用的圖集 |
| --- | ---: | ---: |
| 武器 | 3,858 | 514 |
| 盾牌 | 858 | 113 |
| 刺客與十字刺客雙持 | 12 | 6 |

本次補入 45 組武器與 21 組盾牌圖集，並重新轉出 20 組已有圖集，校正圖案、旋轉或位置。每組圖集包含影格、調色盤與動作資料。物品編號不同的圖集可能有完全相同的 SPR 和 ACT，兩份原始檔內容都相同時可以共用。

## 對應規則

- 讀取遊戲實際裝備目錄，依職業、性別和可使用的武器種類建立清單。外觀欄可使用同種類的其他造型，因此盜賊裝備弓時也能預覽十字弓。這些對應不會改變可裝備職業、攻擊方式或屬性。
- 優先使用該職業與性別的完整物品編號圖檔，再查 `ClassNum` 對應的 `WeaponNameTable`、`Expansion_Weapon_IDs` 和基本種類。這是根據客戶端資料選定的優先順序。進階職業沿用相應二轉職業的武器檔，騎乘造型使用騎乘動作。雙持依兩把武器的種類選圖。
- 盾牌按 `ClassNum` 分為鐵盾、圓盾、鋼盾與鏡盾。本遊戲現有盾牌用到鐵盾、圓盾與鏡盾。石製圓盾和刺針盾牌使用圓盾，聖耀之盾和巴基力亞鋼盾使用鏡盾。該職業與性別缺少指定圖時使用自己的鐵盾。進階職業讀自己的盾牌動作。騎乘或開啟隱藏盾牌時沿用原有的隱藏規則。
- 台版物品表沒有編號 1663 和 13435，按遊戲內種類使用法杖和單手劍。跆拳少年與拳聖缺少拳套圖，男女各 7 個拳套編號保留徒手外觀。這 28 種組合不列入武器對應筆數。
- 女劍士通用雙手劍的 ACT 只有 40 個動作，採用 SPR 完全一致的 1158 動作檔。吟遊詩人、舞孃和男女流氓的普通弓只有攻擊圖，保留既有網頁版待戰姿勢。這些共用圖也供對應的進階職業使用。

## 重建與核對

需安裝 Node、Python 3.9 以上、Pillow 和 NumPy。素材根目錄包含 `grf-content/data0`、`grf-content/data` 和 `event-content`。預設讀取同目錄的 `client-resources/app/System/iteminfo_new.lub`，也可用 `--item-info` 指定檔案。只讀取客戶端的資料，不執行客戶端程式。

```sh
python3 scripts/build-equipment-sprites.py --source "$RO_ASSETS" --item-info "$ITEM_INFO"
python3 scripts/build-equipment-sprites.py --source "$RO_ASSETS" --item-info "$ITEM_INFO" --check
npm run build:startup
node --test tests/equipment-sprites.test.mjs tests/character-previews.test.mjs tests/startup-assets.test.mjs
node tests/startup-browser.mjs
node tests/inventory-browser.mjs
```

`--check` 比對素材與外觀對應，無需重寫檔案。啟動資源包包含角色選單的簡化影格，更新圖集後須同步重建。原始素材和測試截圖均留在專案外。

| 客戶端資料 | SHA-256 |
| --- | --- |
| `iteminfo_new.lub` | `46728888a6da7011cbc7fb33fa36309b2932a8744a392c315f2ae8fe3c3df97f` |
| `weapontable.lub` | `ad94465b1fc85450a02387e613d62ae3566fee702d72673968a463b1baee2511` |

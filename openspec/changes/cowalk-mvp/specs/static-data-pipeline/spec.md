# Spec Delta

## Purpose

Publishes precomputed terrain data, live weather, and validated community routes as static JSON on GitHub Pages so phones never need a Worker request or a CORS-enabled government endpoint.

## ADDED Requirements

### Requirement: 天氣靜態快照於日間每 30 分鐘更新

系統 MUST 在香港時間每日 07:00–19:00 每 30 分鐘由 GitHub Actions 抓取 HKO 一分鐘太陽輻射 CSV 與 `weather.php`，計算全港統一的直射/漫射基準值，並以 `weather-latest.json` 發佈至 GitHub Pages，內含資料時間戳記、氣溫、相對濕度與直射/漫射輻射。夜間（19:00 後至 07:00 前）不執行更新。

#### Scenario: 日間定時更新成功
- **WHEN** 香港時間 07:00–19:00 的 30 分鐘排程觸發且 HKO 回應成功
- **THEN** `weather-latest.json` 被更新，內含新的時間戳記與完整欄位

#### Scenario: 夜間不更新
- **WHEN** 香港時間處於 19:00–07:00 之間
- **THEN** 天氣更新 workflow 不執行，`weather-latest.json` 保留日間最後一份快照

#### Scenario: UTC 排程換算
- **WHEN** 檢查 workflow 的 cron 表達式
- **THEN** 使用 UTC `0,30 23 * * *`、`0,30 0-10 * * *` 與 `0 11 * * *` 對應香港時間 07:00–19:00

#### Scenario: 政府端點沒有 CORS
- **WHEN** HKO 輻射 CSV 未回傳 `Access-Control-Allow-Origin`
- **THEN** 抓取在 GitHub Actions 伺服器端完成，手機不需直接請求該 CSV

#### Scenario: 來源暫時失敗
- **WHEN** HKO 任一端點請求失敗或回傳空值
- **THEN** 不覆蓋已發佈的 `weather-latest.json`，保留最後一份有效快照

### Requirement: 開發期產生緊湊二進位路網

預處理 MUST 整合 3D-BIT00 建築高度、行人路網與 CSDI 室內走廊，為每條 Edge 輸出固定 12 bytes 的紀錄（`len` uint16、`svf` uint8、`shade[4 時段][2 側]` 共 8 uint8、`flags` uint8）並 Base64 封裝進區域檔。首批試點為深水埗與旺角。

#### Scenario: 單一區域檔產出
- **WHEN** 對深水埗或旺角執行預處理完成
- **THEN** 產生 Base64 編碼區域 JSON，每筆 Edge 恰為 12 bytes，且室內與戶外路網存在銜接節點

#### Scenario: 體積超出預算
- **WHEN** 單一區域 Edge 數量使 Base64 檔案超出 250 KB 預算
- **THEN** 預處理以更小的分區切分輸出，而不是丟棄遮蔭或側別欄位

### Requirement: 社區路線每小時靜態匯出

系統 MUST 每小時從 Cloudflare D1 讀取已驗證且未下架的社區路線，按區匯出帶單調遞增版號的 `community_<district>.json`，並更新輕量 `community-manifest.json` 指向各區最新版本。

#### Scenario: 每小時匯出
- **WHEN** 每小時排程觸發
- **THEN** 每個分區產生一份帶版號 JSON（沒有路線的分區輸出空陣列），manifest 同步更新

#### Scenario: 只匯出合格路線
- **WHEN** D1 中存在 pending、verified 與 delisted 三種狀態的路線
- **THEN** 匯出只包含 verified 且未 delisted 的路線

#### Scenario: 版號單調
- **WHEN** 同一分區連續兩次匯出
- **THEN** 第二次版號大於第一次，且 manifest 指向第二次檔案

### Requirement: 手機端零 Worker 讀取

手機端 MUST 直接從 GitHub Pages 讀取上述靜態 JSON；讀取路徑不得經過 Cloudflare Worker，且不得消耗 Worker 每日請求額度。

#### Scenario: 跨域讀取
- **WHEN** 手機從不同 origin fetch GitHub Pages 上的 `weather-latest.json` 或 `community_<district>.json`
- **THEN** 瀏覽器允許讀取，且回應可被 CDN 快取

#### Scenario: 離線降級
- **WHEN** 手機處於離線狀態或夜間沒有新快照
- **THEN** 使用 IndexedDB 中先前存入的快照，不送出任何請求，並顯示資料時間戳記

### Requirement: 地政總署資料歸屬標示

凡使用 CSDI 資料的畫面 MUST 顯示「地政總署」版權宣告，以符合 CSDI 使用條款第 3 條。

#### Scenario: 顯示室內路網
- **WHEN** 地圖顯示由 CSDI 預壓縮而來的室內走廊
- **THEN** 地圖角落可見地政總署版權宣告文字

#### Scenario: 未使用 CSDI 資料
- **WHEN** 目前視圖只有戶外路網
- **THEN** 不需顯示該宣告

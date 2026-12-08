# Spec Delta

## Purpose

Shares validated cool routes between users through versioned static snapshots while confining all write operations to a rate-limited Worker backed by Cloudflare D1.

## ADDED Requirements

### Requirement: 僅寫入操作經過 Worker

系統 MUST 只在上傳路線、讚好/驗證、失效回報與 AI 標籤萃取時呼叫 Cloudflare Worker；讀取 community 資料一律使用靜態檔。

#### Scenario: 開啟 App
- **WHEN** 使用者開啟 App 並瀏覽社區路線
- **THEN** 只請求 GitHub Pages 靜態 JSON，不產生 Worker 請求

#### Scenario: 按讚驗證
- **WHEN** 使用者按下讚好/驗證
- **THEN** 產生一次 Worker 寫入請求，成功後本地標記已驗證

### Requirement: 上傳後由 AI 視覺初審

Worker MUST 在上傳時以 AI 視覺初審的標籤標記路線為 `pending`；只有 `verified` 且未 `delisted` 的路線會進入每小時靜態匯出。

#### Scenario: 新路線上傳
- **WHEN** Worker 收到合規的上傳請求
- **THEN** D1 新增一筆 `pending` 紀錄並附上 AI 初審標籤，該路線不出現在匯出前

#### Scenario: 初審失敗
- **WHEN** AI 初審請求失敗
- **THEN** 路線仍為 `pending`，保留空標籤陣列，不自動轉為已驗證

### Requirement: 雙軌驗證需兩位獨立用戶

系統 MUST 以加鹽 pseudonymous 值去重，同一路線每位用戶只能驗證一次，上傳者本人不得驗證自己的路線；累計 2 位獨立用戶驗證後狀態轉為 `verified`。

#### Scenario: 第一位驗證者
- **WHEN** 第一位合資格用戶驗證一筆 `pending` 路線
- **THEN** 驗證計數為 1，狀態仍為 `pending`

#### Scenario: 第二位驗證者
- **WHEN** 第二位不同 pseudonymous 值用戶驗證同一路線
- **THEN** 驗證計數為 2，狀態轉為 `verified`，下次匯出收錄

#### Scenario: 重複驗證
- **WHEN** 同一 pseudonymous 值再次驗證同一路線
- **THEN** 不增加計數，狀態不變

#### Scenario: 上傳者自驗
- **WHEN** 上傳者用自己的 pseudonymous 值驗證自己的路線
- **THEN** 不增加計數

### Requirement: 三次失效回報自動下架

系統 MUST 在路線累計 3 次失效回報時把狀態改為 `delisted`，並停止在未來的靜態匯出中提供該路線。

#### Scenario: 第三次失效回報
- **WHEN** 某路線收到第 3 次失效回報
- **THEN** 狀態改為 `delisted`，下一次匯出不再包含它

#### Scenario: 尚未達標
- **WHEN** 失效回報少於 3 次
- **THEN** 路線維持原狀態並繼續出現在匯出中

### Requirement: 熱度排序

系統 MUST 以讚好/驗證數減去失效回報數計算熱度，並在每小時匯出時對合格路線按熱度降冪排序。

#### Scenario: 失效回報增加
- **WHEN** 某路線收到失效回報
- **THEN** 其熱度下降，並反映於下一次匯出的排序

#### Scenario: 同分排序
- **WHEN** 兩條路線熱度相同
- **THEN** 以驗證時間較新者排在前面

### Requirement: 用戶端依版號更新快取

手機端 MUST 先讀取 `community-manifest.json`，僅在各分區版號與 IndexedDB 中的版號不同時下載新的 `community_<district>.json`。

#### Scenario: 版號未變
- **WHEN** manifest 中的分區版號與本機快取相同
- **THEN** 不下載檔案，直接使用快取

#### Scenario: 版號更新
- **WHEN** manifest 中的分區版號大於本機快取
- **THEN** 下載新檔、覆蓋 IndexedDB 快取並更新版號

### Requirement: 寫入頻率限制

Worker MUST 以 IP 或短期 device token 限制寫入頻率，上限為每小時 10 次；超過時回傳 429 且不寫入 D1。

#### Scenario: 超過上限
- **WHEN** 同一來源在一小時內第 11 次寫入
- **THEN** 回傳 429，D1 沒有新增或更新紀錄

#### Scenario: 不同來源
- **WHEN** 另一來源在同一小時內第一次寫入
- **THEN** 請求正常處理，不受前一來源限制影響

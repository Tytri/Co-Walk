# 提案：Co-Walk MVP

## Why

香港盛夏的高溫與曝曬讓行人需要一條真正「清涼」的路線，但現有導航只考慮距離與時間，不考慮遮蔭、天空開闊度與熱輻射。同時，企劃承諾 $0 成本、免信用卡、不依賴個人電腦作為伺服器——因此所有即時運算必須發生在用戶手機，而資料供應必須完全走靜態託管。本變更把 `cowalk-draft.md` 的架構藍圖落成可實作的第一版，並補上原本空白的執行計畫。

## What Changes

- 新增「開發期預處理」流程：Node.js + TypeScript 讀取 3D-BIT00 建築高度、行人路網及 CSDI 室內走廊，預先計算天空開闊度（SVF）與四時段雙側遮蔭率，輸出緊湊二進位區域檔（每 Edge 固定 12 bytes，Base64 封裝）。首階段試點為深水埗與旺角。
- 新增 GitHub Actions 定時管線：香港時間每日 07:00–19:00 每 30 分鐘抓 HKO 輻射 CSV 產生 `weather-latest.json`（夜間不執行）；每小時從 Cloudflare D1 匯出已驗證且未下架路線為帶版號的 `community_<district>.json`；兩者推送至 GitHub Pages。前端直接 fetch 靜態檔，完全不經 Worker。
- 新增手機端路網引擎：Leaflet + `suncalc` 即時太陽角度插值 + 簡化 Höppe MRT 公式 + A* 清涼路線；MRT >45°C 黃色建議繞道、>50°C 紅色優先室內空調路線。路網與天氣快取於 IndexedDB，可離線運算。
- 新增社區路線分享：Cloudflare Worker + D1 僅處理上傳、讚好/驗證、失效回報與熱度資料；寫入端具 IP/device 頻率限制。採雙軌驗證——AI 視覺初審標籤，加上 2 位獨立用戶（pseudonymous 去重且排除上傳者）驗證才標記 `verified`；累計 3 次失效回報自動 `delisted`。靜態匯出供所有用戶讀取。
- 新增私隱規格：背景偏好只存手機 localStorage；上傳只傳裁切頭尾 250m 後的路網 Node ID 序列與 Hour Bucket 粗略時間戳，不傳 GPS 時間戳記與設備 ID。
- 新增 AI 景觀標籤介面：Worker 以 OpenAI 相容環境變數（`LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY`）處理 512px Base64 照片與自然語言，回傳標籤；預設為 Cloudflare Workers AI 端點與 `@cf/meta/llama-3.2-11b-vision-instruct`，可隨時替換。手機在本地 IndexedDB 依標籤與距離篩選。照片不落地留存。
- 前端 UI 加入地政總署版權宣告（CSDI 條款要求）。

## Capabilities

### New Capabilities

- `static-data-pipeline`: 開發期資料壓縮與 GitHub Actions 定時靜態化（HKO 天氣、D1 社區路線、GitHub Pages 發佈與版本號）。
- `route-engine`: 二進位路網格式、手機端遮蔭插值、簡化 Höppe MRT 熱風險與 A* 清涼路線。
- `community-routes`: 社區路線的上傳、讚好、失效回報、熱度排序與離線快取更新。
- `upload-privacy`: 軌跡裁切、Node ID 化、粗略時間戳、偏好在地儲存與寫入頻率限制。
- `ai-landscape-tags`: AI 照片/自然語言標籤萃取的 Worker 介面，以及手機端本地標籤篩選。

### Modified Capabilities

- 無（專案目前沒有既存 specs）。

## Impact

- 新增套件：Leaflet、`suncalc`、`@turf/turf`、IndexDB 封裝；開發期 TS 預處理腳本；Cloudflare Worker/D1 部署設定；GitHub Actions workflow。
- 新增外部依賴：HKO Open Data API（`weather.php` 與 1 分鐘輻射 CSV）、CSDI 3D Indoor MTR / Pedestrian Route API、3D-BIT00 建築高度資料、GitHub Pages、Cloudflare D1。
- 新增環境變數/secret：`LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY`，以及 D1 binding。
- 約束：repo 需設為 Public 以享有免費 Actions 分鐘數；GitHub Pages 有軟性頻寬上限；Worker 免費層每日 100,000 請求、D1 每日 5M row reads / 100k writes 且自 2026-09-01 起強制執行；Workers AI vision 模型消耗 neuron 配額。

## 明確不在範圍

- 使用者帳號/登入、付費、推播、離線地圖瓦片下載、即時多人共乘。
- 即時呼叫 CSDI 或 HKO 輻射 CSV（兩者皆改為靜態化/預處理）。

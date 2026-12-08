# Tasks

## 1. 前置確認與專案骨架

- [x] 1.1 依 `design.md`「已決議事項」核對所有工件一致性（試點區、45/50°C 閾值、Workers AI 模型、雙軌驗證、日夜排程）；驗證方式：在 proposal、design、specs、workflow 中搜尋這些值皆一致，且 design.md 不再有未決問題
- [x] 1.2 建立 `scripts/`（預處理）、`worker/`（寫入端點）、`web/`（前端）的 TypeScript 骨架與依賴（`@turf/turf`、`suncalc`、`leaflet`、IndexedDB 封裝、wrangler）；驗證方式：`npm install` 成功且 `npx tsc --noEmit` 通過
- [x] 1.3 建立 D1 schema migration（route / like / expiry / 驗證狀態與去重紀錄）與 `wrangler.toml` binding；驗證方式：`wrangler d1 migrations apply <db> --local` 成功且本機 DB 可查詢所需表格

## 2. 開發期預處理與 12 bytes 二進位 Schema

- [x] 2.1 實作 3D-BIT00 + 行人路網讀取與 SVF、四時段雙側遮蔭計算，並逐 venue 抓取 CSDI 室內走廊（含 5,000 筆上限與批次延遲），以深水埗與旺角為首批輸出；驗證方式：取樣 Edge 的 SVF/shade 單元測試通過，輸出含地政總署版權宣告常數
- [x] 2.2 實作 12 bytes Edge 編解碼與 Base64 封裝（`len` uint16、`svf` uint8、`shade[4][2]` 8×uint8、`flags` uint8）；驗證方式：round-trip 測試通過、byte 數可被 12 整除，格式說明寫入 `docs/data-schema.md`
- [x] 2.3 實作超出 250 KB 時的小分區切檔與分區清單；驗證方式：合成的大家庭區輸入產生多個檔案且每個 Base64 檔 < 250 KB
- [x] 2.4 對深水埗與旺角執行預處理並提交到 Pages 公開目錄；驗證方式：兩個區域檔可被 2.2 的解碼器成功讀取

## 3. GitHub Actions 靜態管線

- [x] 3.1 實作香港時間每日 07:00–19:00 每 30 分鐘抓取 HKO 輻射 CSV 與 `weather.php`（UTC cron 為 `0,30 23`、`0,30 0-10`、`0 11`），夜間不執行，計算基準值並產出 `weather-latest.json`；失敗時保留舊檔；驗證方式：注入固定回應可產出完整欄位，夜間時段不產生新檔，來源失敗時舊檔未被覆蓋
- [x] 3.2 實作每小時從 D1 匯出已驗證且未下架路線為帶版號 `community_<district>.json` 與 `community-manifest.json`；驗證方式：連續兩次執行版號單調遞增、空分區輸出 `[]`、pending 與 delisted 路線不出現
- [ ] 3.3 設定 Public repo 的 Pages deploy、跨域與快取標頭並確認靜態資產不經過 Worker；驗證方式：外部 origin `curl -I` 可見 CORS 標頭，第二次請求可見快取命中；操作說明寫入 `docs/static-pipeline.md`（暫緩：待 user push 並開啟 Pages 後於部署階段統一驗證）

## 4. Worker 寫入端點與 AI 介面

- [x] 4.1 實作 `POST /routes`、`POST /likes`、`POST /expiry`：上傳觸發 AI 初審並設為 pending、2 位獨立用戶（去重且排除上傳者）驗證後轉 verified、累計 3 次失效回報轉 delisted；驗證方式：以本機 D1 執行的狀態機測試通過
- [x] 4.2 實作每小時 10 次 IP/短期加鹽 device token 頻率限制，超限回 429 且不寫入；驗證方式：第 11 次請求回 429，D1 紀錄數不變
- [x] 4.3 實作 `POST /ai/tags`：預設 `LLM_BASE_URL` 指向 Cloudflare Workers AI OpenAI 相容端點、`LLM_MODEL` 為 `@cf/meta/llama-3.2-11b-vision-instruct`，照片壓至 512px Base64，只回傳受控字彙標籤且不持久化照片；驗證方式：mock LLM 測試通過、無效標籤被丟棄、日誌中找不到 Base64 字串
- [x] 4.4 完成 Worker 部署設定與 secrets 文件；驗證方式：`wrangler deploy --dry-run` 通過，環境變數說明寫入 `docs/env.md`

## 5. 手機端路網引擎

- [x] 5.1 實作 Base64 解碼、區域檔載入與 IndexedDB 快取；驗證方式：解碼單元測試通過，重新整理頁面後快取仍在
- [x] 5.2 實作 `suncalc` 即時太陽角度插值、四時段雙側遮蔭選擇與簡化 Höppe MRT；驗證方式：MRT <=45°C 不警告、>45°C 黃色繞道、>50°C 紅色高危的單元測試通過，夜間直射為零
- [x] 5.3 實作以熱風險為主、距離為次的 A*，支援 `flags` 無梯級/有蓋條件、室內外 connector，且紅色警報時優先推薦室內空調路線；驗證方式：路徑測試涵蓋陰影繞路、無梯級過濾、跨樓層連通、紅色優先室內
- [x] 5.4 加入地政總署版權宣告、天氣資料時間戳記與夜間標示、熱風險「估計值」標示與離線降級；驗證方式：手動檢查室內視圖有宣告，斷網模式下仍可算出路線；UI 行為寫入 `docs/client-behavior.md`

## 6. 私隱與社群流程

- [x] 6.1 實作上傳前裁頭尾 250 m、snap 至路網、只傳 Node ID 序列 + Hour Bucket，偏好只存 localStorage；驗證方式：payload 檢查測試確認無經緯度/精確時間/device id，過短路線被拒絕
- [x] 6.2 實作依 manifest 版號更新 IndexedDB 社群快取；驗證方式：版號不變時不發出下載請求，版號更新時覆蓋舊快取
- [x] 6.3 實作驗證/讚好按鈕的 pseudonymous 去重（每人每路線一次、排除上傳者）與 429 處理；驗證方式：重複驗證不增加計數，模擬 429 時 UI 顯示限制訊息

## 7. 整合與上線驗證

- [ ] 7.1 執行試點 end-to-end：產生深水埗/旺角區域檔 → 靜態發佈 → 手機離線算路線 → 上傳 → AI 初審 → 2 人驗證 → 下次每小時匯出收錄 → 3 次失效自動下架；驗證方式：完整操作流程記錄於 `docs/e2e.md`
- [ ] 7.2 觀察 Worker 每日請求數與 D1 row reads/writes 是否落在免費額度內；驗證方式：後台讀數符合要求，監控與告警方式寫入 `docs/operations.md`

## Workflow follow-up

- 審查完成後封存本變更並驗證封存結果。

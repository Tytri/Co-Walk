# 前端行為

`npm run build:web` 會把 `web/` 打包到 `public/app/`，Pages 由 `/public` 提供，因此靜態 JSON 的相对路徑是 `../weather-latest.json`、`../regions/*`、`../community_*.json`。

## 功能

- **Leaflet 地圖**：點選兩次設定起點與終點，呼叫本地 A* 畫出路線。
- **熱壓力計**：顯示最高 MRT（°C）與風險等級；<=45°C 正常、>45°C 黃色建議繞道、>50°C 紅色並優先室內空調路線。數值標示「估計值」。
- **長者大字體**：`html.large-text` 把根部字型從 16px 提高到 24px，設定只存在 localStorage。
- **個人背景設定頁**：無梯級、熱敏感、步行速度，全部只寫入 `cowalk.prefs` 於 localStorage，不上傳。
- **(local A*)**：`web/src/router.ts` 以熱風險為主成本、距離為次；無梯級偏好會過濾樓梯邊；紅色警報時室內空調邊成本大幅降低。
- **社群路線**：先讀 `community-manifest.json`，只有版號更新才下載分區檔並寫入 IndexedDB；讚好/驗證與失效回報才打 Worker。
- **AI 標籤**：文字與/或 512px 壓縮照片送到 `POST /ai/tags`，回傳受控字彙；篩選在手機完成，不把路線清單送出。
- **分享**：`web/src/privacy.ts` 裁頭尾 250 m、snap 至路網、只傳 Node ID 序列與 Hour Bucket。
- **版權與離線**：頁尾固定顯示「Map from Lands Department / 地政總署」；天氣或路網下載失敗時改讀 IndexedDB 快取，並顯示「離線模式」與資料時間戳記；夜間（19:00–07:00 HKT）標示不更新。

## Worker URL

Worker 與 Pages 是不同 Origin，打包時用 `VITE_WORKER_URL` 指定：

```bash
VITE_WORKER_URL=https://cowalk-worker.<account>.workers.dev npm run build:web
```

未設定時前端會打同源（本機測試會得到連線錯誤，這是預期行為）。

## 已知限制

- 目前前端只載入一個分區（預設深水埗），因為各區檔的局部座標以各自原點投影，跨區直接合併會錯位；跨區座標統一留待後續處理。
- 地圖瓦片依賴 OpenStreetMap，離線時瓦片不會出現，但路線計算與快取資料仍可用。
- 馬路／樓梯的辨識完全來自 `flags` bitmask，真實資料源的欄位映射需在 `sources.ts` 確認。

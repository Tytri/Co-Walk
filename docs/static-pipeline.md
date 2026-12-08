# 靜態資料管線

所有讀取走 GitHub Pages，不經過 Worker：

| 檔案 | 產生者 | 排程 | 客戶端行為 |
| :-- | :-- | :-- | :-- |
| `public/weather-latest.json` | `.github/workflows/weather.yml` | 香港 07:00–19:00 每 30 分鐘（UTC：`0,30 23`、`0,30 0-10`、`0 11`） | 最多 30 分鐘前資料；夜間用最後快照並顯示時間戳記 |
| `public/community_<district>.json` | `.github/workflows/community.yml` | 每小時（UTC `0 * * * *`） | 依 manifest 版號更新 IndexedDB |
| `public/community-manifest.json` | 同上 | 每小時 | 先讀它判斷哪些分區需要重載 |
| `public/regions/*.json` | `npm run build:region`（開發期） | 手動 | 下載後存入 IndexedDB，離線可用 |
| `public/app/*` | `npm run build:web`（開發期） | 手動 | 前端靜態資產，Pages 原生 CORS/CDN |

「日間每 30 分鐘」在 UTC 要拆成三條 cron，這是 Actions 的限制，不是設計意圖改變。

**Repo 必須是 Public**，否則 Actions minutes 不再免費。Pages 必須在 Settings → Pages → Source 設為 **GitHub Actions**，由 `.github/workflows/deploy-pages.yml` 把 `public/` 部署上去（branch source 只支援 root 或 `/docs`，無法指向 `/public`）。靜態檔案自帶 CORS 與 CDN 快取，且計為 Pages 流量而非 Worker 請求。

**失敗行為：** HKO 任一端點失敗時 `refreshWeather()` 保留舊檔並印出警告，不覆蓋成空資料。D1 匯出只納入 `status = 'verified'` 且 `expiry_reports < 3` 的路線；空分區仍產生空陣列檔，避免客戶端反覆重試。

**本機驗證：**

```bash
npm ci
npm run typecheck
npm test
npm run weather -- /tmp/weather-latest.json
npm run build:region
npm run build:web
npm run export:community -- --input /tmp/d1-routes.json --out-dir /tmp/public
```

**尚需接入：** `weather.yml` 不需 secret；`community.yml` 需要 `CLOUDFLARE_API_TOKEN` secret 與 `D1_DATABASE_NAME` variable。`build:region` 目前是 fixture 模式（見 `docs/data-schema.md`）。

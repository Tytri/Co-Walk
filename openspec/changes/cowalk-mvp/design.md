# Design

## Context

見 `proposal.md` 的 Why。本設計只處理三個既有約束：

- 讀取路徑必須完全避開 Worker 請求（免費層每日 100,000 次，且 Cloudflare 的 Cache API / Workers Cache 即使命中快取仍以標準費率計費，KV 亦需 Worker 才能讀）。
- HKO 一分鐘輻射 CSV **沒有 CORS header**，瀏覽器無法直接抓；`weather.php` 則有 `Access-Control-Allow-Origin: *`。
- CSDI 使用條款第 3 條允許 download / distribute / reproduce，但要求標示政府與 CSDI 為來源；Map API 另有「勿短時間大量請求」與單次 5,000 筆限制。

專案目前是空 repo（只有 `cowalk-draft.md` 與 OpenSpec 骨架），沒有既存程式碼需要遷移。

## Goals / Non-Goals

**Goals:**

- 讓手機在無網路狀態下，從一個小於 250 KB 的區域檔算出含遮蔭的清涼路線。
- 把所有讀取（天氣、路網、社區路線）變成靜態 JSON，寫入才走 Worker。
- 上傳的資料在離開手機前已去除可識別資訊。
- 保留單一 TypeScript 工具鏈：預處理腳本、Worker、前端皆為 TS。

**Non-Goals:**

- 不建任何長時間運行的自有伺服器；Mac 只在開發期跑預處理。
- 不在手機即時呼叫 CSDI 或 HKO 輻射 CSV。
- 不導入 R2、KV read path 或 Workers Cache 作為資料供應。
- 不做登入帳號；匿名寫入靠頻率限制與 pseudonymous 去重而非登入。

## Decisions

### D1：靜態讀取走 GitHub Actions → GitHub Pages

```
   [HKO 辐射 CSV] --(07:00-19:00 HKT, 每 30 min, server-side)+
   [D1 已驗證路線] --(每小時)--------------------------------+--> [GitHub Actions]
                                                              |
                                                              +--> push --> [GitHub Pages]
                                                                              |
   [手機] <-------- fetch weather-latest.json / community_*.json ------------+
                     (CORS + CDN, 零 Worker 請求)
                                     |
                                     +-- 寫操作 --> [Worker + D1] --> AI 服務
                                                     (upload / like / expiry / ai/tags)
```

GitHub Actions cron 以 UTC 為準，香港時間 07:00–19:00 對應 UTC `0,30 23 * * *`、`0,30 0-10 * * *` 與 `0 11 * * *` 三個表達式（合計 25 次/日）。社群匯出維持 UTC `0 * * * *`（每小時）。Repo 設為 **Public**，享有免費用的 Actions 分鐘數。

**為什麼：** Pages 原生提供 CORS 與 CDN 快取，靜態資產請求不計入 Worker 額度；Actions 在伺服器端抓 HKO CSV，直接繞過 CORS。不需信用卡、不需 R2 自訂網域、不需設 CORS policy 與 Cache Everything。

| 替代方案 | 結果 |
| :-- | :-- |
| KV 或 R2 + Worker 回傳 | 每次讀取都是 Worker 請求，cache hit 也照算；不成立 |
| R2 公開 bucket + 自訂網域 | 可零 Worker 請求，但要設自訂網域、CORS、Cache Everything；`r2.dev` 有限流 |
| 手機直接 fetch HKO CSV | 該端點無 CORS，失敗 |
| **Actions → Pages**（選用） | $0、零 Worker 讀取；代價是更新延遲最多 30 分鐘，夜間不更新 |

**限制：** 夜間（19:00–07:00 HKT）沒有新天氣快照，手機須顯示資料時間戳記並標示夜間不更新；Pages 約 100 GB/月頻寬属軟性上限；社群檔帶版號並定期清理舊版。

### D2：12 bytes 固定長度 Edge + Base64 封裝

| 欄位 | 型別 | Bytes | 說明 |
| :-- | :-- | :-- | :-- |
| `len` | uint16 | 2 | 路段長度（公尺） |
| `svf` | uint8 | 1 | 天空開闊度 0–255 → 0.0–1.0 |
| `shade[4][2]` | uint8 × 8 | 8 | 四時段 × 左右兩側遮蔭率 0–255 |
| `flags` | uint8 | 1 | bitmask：有蓋、空調、無梯級、景觀標籤 |
| **合計** | | **12** | |

Base64 膨脹率約 4/3，250 KB 檔案約容納 **15,600 條 Edge**。首階段試點鎖定**深水埗**與**旺角**（高密度熱島區，分區切分後可控制在門檻內）。超出時以更小分區切檔，**不得**砍掉雙側遮蔭——那是核心價值。

雙側 `shade` 是必要的：街道中心線若只有一個值，左右行人路共用，A* 就無法選「同一條街的陰影側」。

### D3：簡化 Höppe MRT + 四時段插值

手機端以 `suncalc` 取得太陽天頂角 θ，插值出與行走方向相符的 `shade`，再計算：

```
I_eff = I_dir * (1 - shade) * max(0, sin α)
      + I_diff * svf
T_sky ≈ T_air - 20            (開闊天空有效溫度)
T_surf ≈ T_air + Δ            (Δ 由 flags／地表類型決定，初值 +4；有蓋 -2；空調 -5)
T_mrt = ( ( I_eff + σ·svf·T_sky^4 + σ·(1-svf)·T_surf^4 ) / σ ) ^ 0.25 - 273.15
σ     = 5.670374419e-8
α     = 太陽高度角，sin α 取代原本的 cos θ（θ 為天頂角）
```

**已定案風險分級：**

| MRT | 行為 |
| :-- | :-- |
| `<= 45°C` | 正常，不警告 |
| `> 45°C` | 黃色警告，建議繞道 |
| `> 50°C` | 紅色高危警報，優先推薦室內空調路線 |

公式是**工程近似**，不是 ISO 7726 六方向法；UI 須標示為估計值。四時段加即時角度插值可避免三時段在最曬區間失去解析度。

### D4：CSDI 改為開發期預壓縮

在 Mac 上逐 venue 抓取（遵守 5,000 筆上限與「勿短時間大量請求」），把室內走廊骨架與戶外路網合併進同一個區域檔，前端地圖角落顯示「地政總署」版權宣告。CSDI 條款允許散佈與重製，代價是資料更新需重跑預處理。室內多樓層以出入口 connector 節點與 `flags` 樓層編碼接到 2D 戶外路網。

### D5：私隱採「Node ID 化」與 pseudonymous 去重

上傳前：裁頭尾各 250 m → snap 至路網 → 只傳 Node ID 序列 + Hour Bucket。偏好只存 localStorage。

兩類雜湊，用途分離：

- **頻率限制 token**：短期加鹽 device token，每小時 10 次上限。
- **驗證去重 token**：加鹽 pseudonymous 值，只用於「同一路線每位用戶只能驗證一次」與排除上傳者自驗；不與路線幾何、上傳者或其餘個人資料關聯，且無法還原設備。

取捨：完全移除精確時間會讓失效回報缺少觀測時間依據，因此保留 hour bucket。Node ID 化比單純裁 250 m 更難反推出住家樓層。

### D6：Worker 寫入端點、AI 與雙軌驗證

| 端點 | 用途 | 頻率限制 |
| :-- | :-- | :-- |
| `POST /routes` | 上傳路線（觸發 AI 初審，狀態 `pending`） | 10 次/小時 |
| `POST /likes` | 讚好／驗證（同一路線每人限一次） | 10 次/小時 |
| `POST /expiry` | 失效回報 | 10 次/小時 |
| `POST /ai/tags` | 照片/文字 → 標籤 | 10 次/小時（共用） |

**AI 預設：** Cloudflare Workers AI 的 OpenAI 相容端點，-model 預設 `@cf/meta/llama-3.2-11b-vision-instruct`。`LLM_BASE_URL` 預設指向 `https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1`，`LLM_API_KEY` 為 Cloudflare API token。三者皆為環境變數，可隨時替換供應商。照片壓至 512px Base64，Worker 只回傳受控字彙標籤且不持久化照片。

**風險：** Workers AI 的 OpenAI 相容端點對 vision 模型的 `image_url` 支援需實測；若不支援，改用 Workers AI binding 執行同一模型，仍保留三個 env 變數作抽象。Workers AI 免費層每日 neuron 配額有限，vision 模型消耗較高，需搭配頻率限制。

**驗證雙軌制：**

```
上傳 --> AI 視覺初審標籤 --> pending
                              |
        2 位獨立用戶（IP/device 指紋去重，排除上傳者）驗證
                              |
                           verified --> 進入每小時匯出
                              |
        累計 3 次失效回報 --> delisted --> 停止匯出、不再推送
```

草稿寫的「約 40 行 TS」不足以涵蓋四端點、驗證狀態機、去重與頻率限制；Worker 大小以功能完整為準。

### D7：社區路線靜態化 + manifest 版號

每小時匯出 `community_<district>.json`（帶單調版號，只含 `verified` 且未 `delisted` 的路線）與輕量 `community-manifest.json`。手機先讀 manifest，只有版號不同才下載分區檔並覆蓋 IndexedDB 快取。空結果也寫成空陣列檔，避免用戶端反覆重試。

## Risks / Trade-offs

- **Actions 分鐘／Pages 頻寬超限** → repo 保持 Public；監控 build 次數與頻寬；超標時退回 R2 公開自訂網域。
- **12 bytes × Edge 數超出 250 KB** → 較小分區切檔；分區清單由 manifest 管理。
- **夜間無新天氣資料** → UI 顯示 `weather-latest.json` 時間戳記並標示夜間不更新。
- **Höppe 近似值與體感落差** → 標示估計值；45/50°C 閾值與 Δ 實測後可微調，但不改規格。
- **Workers AI vision 端點相容性／neuron 配額** → 保留 binding 後備；共用 10 次/小時限制。
- **驗證去重與私隱的張力** → pseudonymous 加鹽值只做計數去重，不進路線紀錄、不可還原設備。
- **匿名寫入洗熱度** → 10 次/小時限制、2 位獨立驗證、3 次失效自動下架。
- **CSDI 資料更新或條款變動** → 預處理可重跑；條款變動時停止散佈並重新評估。

## Migration Plan

全新專案，無資料遷移。部署順序：

1. 建立 Public repo、Cloudflare D1（含 route / like / expiry / 驗證狀態表），設定 Worker secrets。
2. 完成預處理腳本並產出深水埗與旺角區域檔，驗證 12 bytes 格式與版權宣告。
3. 啟用兩個 Actions workflow，確認 Pages 出現 `weather-latest.json` 與 manifest。
4. 前端串接靜態讀取與 IndexedDB 快取，最後才開放寫入端點。

回滾：停用 workflow 即回到「只有靜態草稿」狀態；Worker 可獨立 disable，不影響已快取的離線路線。

## 已決議事項（原保留問題，已拍板）

- **試點區域**：深水埗、旺角（先做這兩區，分區控制在 15,600 Edge 內）。
- **熱風險閾值**：>45°C 黃色建議繞道；>50°C 紅色優先室內空調路線。
- **AI 供應商**：預設 Cloudflare Workers OpenAI 相容端點 + `@cf/meta/llama-3.2-11b-vision-instruct`，env 變數可替換。
- **驗證流程**：AI 視覺初審 + 2 位獨立用戶驗證才標記 verified；3 次失效回報自動下架。
- **排程**：Repo Public；天氣每 30 分鐘（07:00–19:00 HKT，夜間停）；社群每小時。

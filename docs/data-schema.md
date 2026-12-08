# 區域路網資料格式

- 一個 Edge 固定 **12 bytes**，以 little-endian 編碼，再將所有 Edge 串接後 Base64 封裝進區域 JSON（`version: 2`）。
- Base64 膨脹率 4/3：每 Edge 16 字元；250 KB 預算約容納 15,600 Edge。超出時切成 `<district>-0.json`、`<district>-1.json`，由 `regions/manifest.json` 列出。
- 圖拓撲另行存放：`nodes: [{id,x,y}]`（本地公尺座標）與 `links: [fromIndex,toIndex][]`，兩者與 Base64 中的 Edge 依相同順序一一對應。因此 12 bytes 的量測 payload 不被 node ID 佔用，手機端仍可重建 A* 所需的圖。

| Offset | 長度 | 欄位 | 型別 | 說明 |
| :-- | :-- | :-- | :-- | :-- |
| 0 | 2 | `len` | uint16 | 路段長度（公尺） |
| 2 | 1 | `svf` | uint8 | 天空開闊度，0–255 → 0.0–1.0 |
| 3 | 8 | `shade[4][2]` | uint8 × 8 | 四時段 × 左右兩側遮蔭率，0–255 → 0.0–1.0 |
| 11 | 1 | `flags` | uint8 | bitmask |

Flags：`1` 有蓋、`2` 空調、`4` 無梯級、`8` 室內、`16` 景觀。

四時段（香港時間）預設 08:00 / 11:00 / 14:00 / 17:00，手機以 `suncalc` 即時太陽角度在相鄰時段間插值，並依行走方向取左或右側。

`svf` 由 3D-BIT00 建築高度算出八方位最大地平角近似；`shade` 由sun ray 與建築足跡相交判定。兩者皆為工程近似，非 ISO 7726 六方向法。

CSDI 室內走廊在開發期合併進同一區域檔（逐 venue 抓取、單次 5,000 筆上限、批次延遲），.meta.attribution 固定為 `Map from Lands Department / 地政總署`，前端必須顯示。

`scripts/src/build-region.ts` 有兩種輸入：

- 預設：確定性 fixture 建築與路網，方便在取得真實資料前驗證整條管線。
- 真實資料：`--buildings <3D-BIT00.geojson> --paths <network.geojson>`，由 `sources.ts` 的 GeoJSON adapter 讀取；`--csdi` 會額外呼叫 CSDI WFS 合併室內走廊。可用 `--out-dir` 指定輸出目錄。

3D-BIT00 的高度欄位名稱可設定（預設 `height`，亦支援 `HEIGHT` / `building_height` / `altitude`）；行人路網由 LineString 轉成 Edge，`flags`、`covered`、`air_conditioned`、`indoor` 等屬性會轉成 bitmask。編碼與切檔邏輯不論哪種輸入都相同。

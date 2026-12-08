# Spec Delta

## Purpose

Lets a phone decode the compact network, interpolate shade at the actual walking time, compute a simplified Höppe mean radiant temperature, and choose an A* route that reduces heat exposure without any server computation.

## ADDED Requirements

### Requirement: 解碼固定長度 Edge

手機端 MUST 將 Base64 區域檔解碼為每筆 12 bytes 的 Edge 紀錄，並還原 `len`、`svf`、四時段雙側 `shade` 與 `flags` 欄位。

#### Scenario: 正常解碼
- **WHEN** 區域檔成功下載並解碼
- **THEN** 每筆 Edge 欄位與預處理輸出一致，且 total bytes 可被 12 整除

#### Scenario: 檔案損毀
- **WHEN** 解碼後 byte 長度不是 12 的倍數
- **THEN** 拒絕整份區域檔並提示重新下載，不使用部分資料

### Requirement: 依即時太陽角度插值遮蔭

系統 MUST 以 `suncalc` 取得的太陽方位與高度，在四個典型時段的雙側 `shade` 值之間插值，選出與行走方向相符的一側遮蔭率。

#### Scenario: 介於時段之間
- **WHEN** 行走時間落在兩個典型時段之間
- **THEN** 遮蔭率以相鄰兩時段加權插值，而非取最近時段

#### Scenario: 不同側別
- **WHEN** 同一條街道以相反方向行走
- **THEN** 兩方向使用各自的 `shade[時段][側]` 值，不共用單一數值

#### Scenario: 夜間
- **WHEN** 太陽已下山
- **THEN** 遮蔭率不影響熱風險計算，直射輻射視為零

### Requirement: 計算簡化 Höppe MRT 與分級警告

系統 MUST 結合靜態天氣快照的氣溫、濕度與直射/漫射輻射、Edge 的 `svf` 與遮蔭率計算 MRT；`<=45°C` 不警告，`>45°C` 顯示黃色警告並建議繞道，`>50°C` 顯示紅色高危警報並優先推薦室內空調路線。結果須標示為估計值。

#### Scenario: 黃色警告
- **WHEN** 計算出的 MRT 介於 45°C 與 50°C 之間
- **THEN** 顯示黃色警告並建議繞道，但不強制改路線

#### Scenario: 紅色高危
- **WHEN** 計算出的 MRT 超過 50°C
- **THEN** 顯示紅色高危警報，且路線搜尋優先推薦有空調的室內路段

#### Scenario: 一般情況
- **WHEN** 計算出的 MRT 不高於 45°C
- **THEN** 不顯示熱風險警告

#### Scenario: 天氣快照過期
- **WHEN** 快取天氣資料超過 30 分鐘且處於夜間而無法取得新資料
- **THEN** 仍使用最後資料計算，並在畫面標示資料時間戳記與夜間不更新

### Requirement: A* 清涼路線搜尋

系統 MUST 以熱風險為主要成本、距離為次要成本執行 A* 搜尋，尊重 `flags` 中的無障礙與有蓋/空調條件，並在紅色警報時把室內空調路線列為優先。

#### Scenario: 陰影繞路
- **WHEN** 最短路線的 MRT 明顯高於稍長的陰影替代路線
- **THEN** 回傳陰影替代路線，且顯示兩者的距離與熱風險差異

#### Scenario: 紅色警報優先室內
- **WHEN** 路由區間 MRT 超過 50°C 且存在可用的室內空調替代路線
- **THEN** 優先回傳該室內路線，即使距離較長

#### Scenario: 無障礙需求
- **WHEN** 使用者偏好標示需要無梯級
- **THEN** 搜尋排除含梯級的 Edge，即使其距離較短

#### Scenario: 室內連通
- **WHEN** 起終點分屬港鐵站室內與戶外路網
- **THEN** 搜尋能通過銜接節點跨層連通，回傳完整節點序列

### Requirement: 離線運算

系統 MUST 將區域路網與天氣快照快取於 IndexedDB，並在無網路狀態下完成路線計算。

#### Scenario: 弱訊號巷弄
- **WHEN** 手機沒有網路但 IndexedDB 中已有區域檔與天氣快照
- **THEN** 仍能算出並顯示清涼路線

#### Scenario: 首次使用
- **WHEN** IndexedDB 沒有任何區域檔
- **THEN** 提示下載所選區域，而非把路線計算請求送到伺服器

# Spec Delta

## Purpose

Keeps identifying details on the phone so that community route sharing reveals only a trimmed, snapped geometry and a coarse time bucket, never raw GPS traces or device identity.

## ADDED Requirements

### Requirement: 上傳前裁切頭尾

手機端 MUST 在上傳前裁掉軌跡起點與終點各 250 公尺。

#### Scenario: 住家附近出發
- **WHEN** 使用者從住家樓下開始記錄路線
- **THEN** 上傳內容不包含起點 250 公尺內的任何節點

#### Scenario: 短於門檻的路線
- **WHEN** 裁切後剩餘路線短於 250 公尺
- **THEN** 不送出上傳，並提示路線過短

### Requirement: 只上傳路網 Node ID 序列

上傳內容 MUST 僅包含裁切後 snapped 至路網的 Node ID 序列；不得包含原始 GPS 座標、GPS 時間戳記或設備 ID。

#### Scenario: 檢查上傳負載
- **WHEN** 檢查 Worker 收到的上傳請求 body
- **THEN** 只見 Node ID 序列與粗略時間欄位，不見經緯度、timestamp 或 device id

#### Scenario: 軌跡無法 snap
- **WHEN** 某段軌跡偏離路網過遠而無法 snap
- **THEN** 捨棄該段，不以原始座標代替

### Requirement: 粗略時間戳記

上傳內容 MUST 只包含 Hour Bucket 形式的粗略時間（例如 `2026-12-08T15`），不得包含精確到分秒的時間。

#### Scenario: 晚上八點上傳
- **WHEN** 使用者在 20:14 上傳路線
- **THEN** 請求中的時間欄位為該小時的 bucket，而非 20:14

### Requirement: 偏好只存於本機

使用者背景偏好（無障礙需求、行走速度、熱敏感度）MUST 只存於手機 localStorage，不得隨任何請求上傳。

#### Scenario: 更改偏好
- **WHEN** 使用者切換無障礙或熱敏感度設定
- **THEN** 變更只寫入 localStorage，不產生網路請求

#### Scenario: 重新開啟 App
- **WHEN** 使用者重新開啟 App
- **THEN** 從 localStorage 還原偏好

### Requirement: 兩類 token 用途分離且不可還原

頻率限制 MUST 使用短期加鹽 device token；驗證去重 MUST 使用加鹽 pseudonymous 值，兩者皆不得與路線幾何、上傳者或彼此建立關聯，且無法還原設備。

#### Scenario: 檢視路線紀錄
- **WHEN** 查詢驗證計數或路線紀錄
- **THEN** 找不到可還原設備的識別碼，也找不到與路線幾何綁定的穩定 ID

#### Scenario: 驗證去重
- **WHEN** 同一 pseudonymous 值對不同路線驗證
- **THEN** 各路線各自計一次，不以全域 identifier 串連足跡

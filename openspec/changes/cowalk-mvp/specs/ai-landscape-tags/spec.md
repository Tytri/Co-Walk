# Spec Delta

## Purpose

Turns a compressed photo or a natural-language description into controlled landscape tags through an OpenAI-compatible Worker, then lets the phone filter cached routes and compute distance locally.

## ADDED Requirements

### Requirement: OpenAI 相容 AI 介面與預設供應商

Worker MUST 透過 `LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY` 呼叫 OpenAI 相容服務，預設為 Cloudflare Workers AI 相容端點與 `@cf/meta/llama-3.2-11b-vision-instruct`；`POST /ai/tags` 接受 512px Base64 照片與/或自然語言文字。

#### Scenario: 照片加文字請求
- **WHEN** 手機送出 512px Base64 照片與一句自然語言描述
- **THEN** Worker 以預設 model 呼叫服務並回傳 JSON 標籤陣列

#### Scenario: 僅文字請求
- **WHEN** 請求只有文字沒有照片
- **THEN** 仍回傳標籤陣列，不因缺少照片而失敗

#### Scenario: 替換供應商
- **WHEN** 覆寫三個環境變數指向其他 OpenAI 相容服務
- **THEN** 端點行為不變，不需改動程式碼

#### Scenario: 未設定環境變數
- **WHEN** 任一環境變數缺失
- **THEN** 回傳明確錯誤，且不對外洩漏金鑰內容

### Requirement: 上傳時 AI 視覺初審

上傳路線時 MUST 以同一 AI 端點對照片產生初審標籤，並把標籤存為路線的 `pending` 中繼資料；照片本身不得留存。

#### Scenario: 上傳附照片
- **WHEN** 上傳請求包含 512px Base64 照片
- **THEN** 路線以初審標籤進入 `pending`，照片不寫入 D1

#### Scenario: 上傳無照片
- **WHEN** 上傳請求只有 Node ID 序列
- **THEN** 初審標籤為空陣列，路線仍進入 `pending`

### Requirement: 標籤正規化

系統 MUST 只回傳受控字彙中的標籤：`shaded`、`sunny`、`covered`、`air-conditioned`、`step-free`、`scenic`、`quiet`、`waterfront`、`park`、`steep`；無法對應的輸出必須丟棄。

#### Scenario: 模型回傳非受控標籤
- **WHEN** 模型輸出不在字彙中的標籤
- **THEN** 該標籤被丟棄，其餘有效標籤仍回傳

#### Scenario: 全部無效
- **WHEN** 模型輸出完全沒有有效標籤
- **THEN** 回傳空陣列而非錯誤

### Requirement: 照片不落地

Worker MUST 不持久化照片或 Base64 內容，回應只包含標籤。

#### Scenario: 請求完成
- **WHEN** AI 請求處理結束
- **THEN** D1 與日誌中皆不存在照片內容或完整 Base64 字串

#### Scenario: 請求失敗
- **WHEN** AI 服務逾時或回傳錯誤
- **THEN** 回傳空標籤陣列與使用者可理解的錯誤訊息，不重試超過一次

### Requirement: 手機端本地篩選

手機端 MUST 在收到標籤後，於本機 IndexedDB 的路線快取中篩選符合標籤的路線並計算距離；不得把路線清單傳給 AI 服務。

#### Scenario: 依標籤篩選
- **WHEN** 使用者選擇 `shaded` 標籤
- **THEN** 只顯示本機快取中帶此標籤的路線，依距離排序

#### Scenario: 離線狀態
- **WHEN** 手機沒有網路但有路線快取
- **THEN** 既有標籤篩選仍可運作，僅新的 AI 請求被停用

### Requirement: AI 請求納入頻率限制

AI 端點 MUST 與其他寫入端點共用每小時 10 次的頻率限制，避免耗盡 Worker 每日請求額度與 Workers AI neuron 配額。

#### Scenario: 頻繁呼叫 AI
- **WHEN** 同一來源在一小時內第 11 次呼叫 `POST /ai/tags`
- **THEN** 回傳 429，且不向 AI 服務送出請求

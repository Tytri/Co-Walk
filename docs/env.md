# 環境變數與部署

## Cloudflare Worker

`wrangler.toml` 宣告：

| 名稱 | 類型 | 預設值 | 說明 |
| :-- | :-- | :-- | :-- |
| `DB` | D1 binding | `cowalk` | 需替換 `database_id` |
| `LLM_BASE_URL` | var | `https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1` | OpenAI 相容端點；換供應商只改這裡 |
| `LLM_MODEL` | var | `@cf/meta/llama-3.2-11b-vision-instruct` | 可換成其他 OpenAI 相容模型 |
| `DEDUP_SALT` | var | `REPLACE_WITH_RANDOM_SALT` | 驗證/回報去重用；部署前換成一組隨機字串 |
| `LLM_API_KEY` | secret | — | `wrangler secret put LLM_API_KEY`；Cloudflare API token 或供應商金鑰 |

可選：若 OpenAI 相容端點不支援 vision 的 `image_url`，Worker 會在失敗時尝试使用 `AI` binding 執行同一模型；binding 不是必要條件。

本機驗證：

```bash
npx wrangler d1 migrations apply cowalk --local
npx wrangler deploy --dry-run
```

## GitHub Actions

| 名稱 | 類型 | 用途 |
| :-- | :-- | :-- |
| `CLOUDFLARE_API_TOKEN` | secret | `community.yml` 以 `wrangler d1 execute --remote` 讀取路線 |
| `D1_DATABASE_NAME` | variable | D1 資料庫名稱（預設 `cowalk`） |

Repo 必須設為 **Public** 才享有免費 Actions 分鐘數。Pages 需在 Settings → Pages → Source 選 **GitHub Actions**，由 `.github/workflows/deploy-pages.yml` 部署 `public/`。前端打包時另需 build-time 變數 `VITE_WORKER_URL`（見 `docs/client-behavior.md`）。

## 部署順序

1. 建立 D1，把 `database_id`、`ACCOUNT_ID`、隨機 salt 填入 `wrangler.toml`。
2. `wrangler secret put LLM_API_KEY`。
3. `wrangler d1 migrations apply cowalk --remote`，再 `wrangler deploy`。
4. 在 GitHub repo 加 secrets/variables，啟用 Pages 與兩個 workflow。
5. 部署後才執行 task 3.3 的 `curl -I` CORS／快取驗證。

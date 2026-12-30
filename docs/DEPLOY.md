# 放上 Railway

這份文件說明如何把系統放上 Railway。現階段放上去的只是地基：一個「建設中」的首頁，加上價目和時段兩個資料接口。未有預約和付款功能。

## 需要的服務

一個 Railway 專案內放兩樣：

1. **PostgreSQL** 資料庫
2. **網站服務**，連接這個 GitHub repo（`sensesstudio/withinsenses`）

## 設定

在網站服務的 Variables 加入：

| 變數 | 值 |
|---|---|
| `DATABASE_URL` | 引用資料庫服務的連線字串，例如 `${{Postgres.DATABASE_URL}}` |

在網站服務的 Settings 設定以下指令：

| 項目 | 值 |
|---|---|
| Build command | `npm run build` |
| Pre-deploy command | `npm run db:migrate` |
| Start command | `npm start` |
| Healthcheck path | `/api/health` |

指令要在 Railway 的介面設定。Railway 已停止讓新服務使用 `railway.json`／`railway.toml`，所以這個 repo 沒有這些檔案。

`npm run db:migrate` 會在每次部署前建立或更新資料表，可以重複執行。

## 第一次部署後

執行一次，加入分店和價目：

```
npm run db:seed
```

這個指令只會填寫仍然是空的資料表，不會覆蓋已修改的價目。可以用 Railway CLI 在服務環境內執行：`railway run npm run db:seed`。

## 檢查

- `/api/health` 回覆 `{"ok":true}`：網站連到資料庫。
- `/api/services` 回覆四個療程長度及價錢。
- `/api/availability?date=YYYY-MM-DD` 回覆當日 11:00 至 19:30 的時段。
- 未設定 Stripe 或 `BOOKING_OPEN` 不是 `true` 時，`/api/checkout/booking` 回覆 503「暫時未開放網上預約」。

## 接上 Stripe（測試模式）

付款功能預設關閉。要開啟，在網站服務的 Variables 加入：

| 變數 | 值 |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe 的 Secret key。先用測試密鑰（`sk_test_` 開頭） |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe 的 Publishable key。先用測試密鑰（`pk_test_` 開頭） |
| `STRIPE_WEBHOOK_SECRET` | 下面建立 webhook 後取得的 Signing secret（`whsec_` 開頭） |
| `BOOKING_OPEN` | `true` |

密鑰只在 Railway 填寫，不要放入 GitHub、電郵或對話。

在 Stripe 後台建立 webhook（Developers › Webhooks › Add endpoint）：

- Endpoint URL：`https://<你的網域>/api/stripe/webhook`
- 事件：`payment_intent.succeeded`、`payment_intent.payment_failed`、`payment_intent.canceled`

Webhook 是系統確認預約的唯一途徑。沒有設定的話，客人付了款，預約也不會確認。

### 測試模式與正式模式

Stripe 的測試密鑰和正式密鑰是兩組。測試模式下用 Stripe 提供的測試卡付款，不會扣真錢。
轉正式模式要換上正式密鑰，並在 Stripe 的正式模式下另外建立一個 webhook。轉換之前先完成 README 的上線清單。

## 尚未驗證

以上步驟是按 Railway 文件寫的，還沒有在真正的 Railway 專案上執行過。第一次部署時請留意 Pre-deploy 的記錄。

付款流程只用模擬的付款服務測試過，還沒有用真正的 Stripe 測試密鑰跑過一次。

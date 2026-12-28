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

## 尚未驗證

以上步驟是按 Railway 文件寫的，還沒有在真正的 Railway 專案上執行過。第一次部署時請留意 Pre-deploy 的記錄。

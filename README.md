# Within Senses — Recovery Massage 預約系統

Senses Studio 的 recovery massage 網上預約及後台（CRM）。

## 目前狀態

**系統分兩種模式，由有沒有 `DATABASE_URL` 決定：**

- **已接資料庫（正式）**：客戶、預約、套票、治療師編配全部存入 Postgres。客人可以 Google 登入、查看及改期／取消預約、用套票餘額網上預約。
  後台可以替客人落單、出售套票、編配治療師、改期、取消、寫備註。網上信用卡付款（Stripe）要設定好下面「網上付款」一節的三個變數才會開放，之前非套票客人會見到「請 WhatsApp 預約」。
- **未接資料庫（示範）**：所有資料是瀏覽器內的假資料，頁頂有「示範版本」提示。

| 階段 | 內容 | 狀態 |
|---|---|---|
| 1 | 設計稿及功能規格放入 repo | 完成 |
| 1.5 | 前端示範版（預約流程及後台畫面）部署到 Railway | 完成 |
| 2 | 資料庫及後台：服務價目、時段、預約、客戶、套票 | 已做，等 Railway 接上 Postgres |
| 3 | 前台預約流程，接 Stripe 測試模式 | 程式已做，未用真 Stripe 測試密鑰試過 |
| 4 | 登入、通知電郵、取消及改期規則 | Google 登入已做，其餘未開始 |
| 5 | 測試通過後，轉 Stripe 正式模式及接上正式網域 | 未開始 |

## 內容

```
server.js                                 Node 伺服器：靜態頁、Google 登入、/admin 員工登入
api.js                                    客人 API（/api/*）及後台 API（/admin/api/*）
db.js, sql/                               Postgres 連線及遷移（啟動時自動執行 sql/ 內未套用的檔案）
public/index.html, app.js, app.css        客人預約流程（有資料庫用真資料，否則示範模式）
admin/                                    後台：登入、預約日曆、客戶列表、客戶檔案
Dockerfile / railway.json                 Railway 部署設定，健康檢查路徑 /health
docs/SPEC.md                              功能規格（價目、規則、流程、待決定事項）
design/booking/booking-flow.dc.html       客人預約流程 prototype（手機）
design/booking/email-notifications.dc.html 確認、改期、取消三封通知電郵版面
design/booking/assets/                    Senses 標誌
design/crm/calendar.dc.html               後台：預約日曆
design/crm/client-profile.dc.html         後台：客戶檔案
```

`.dc.html` 是 Claude Design 的畫面檔。它們需要 Claude Design 的執行環境才能顯示，直接用瀏覽器打開不會正常顯示。
請把它們當作版面、文字和互動邏輯的參考來源，不是可以直接部署的網頁。

## 網址

| 網址 | 內容 |
|---|---|
| https://withinsenses.com | 客人預約流程（示範版） |
| https://withinsenses.com/admin | 後台，需員工登入 |
| https://withinsenses.com/admin/clients | 後台：客戶列表及客戶檔案 |

示範開關（只供內部檢視畫面）：`/?returning=1` 非首次客價錢、`/?pack=1` 有套票的客人、`/?saved=1` 有儲存信用卡。

## Google 登入設定

程式已經寫好（`server.js` 的 `/auth/google`），只差 Google 的憑證。步驟：

1. 到 https://console.cloud.google.com/ ，用 Senses 的 Google 帳戶建立一個專案（例如 `withinsenses`）。
2. 左邊選 **APIs & Services → OAuth consent screen**：User type 選 External，填 App name「Within Senses」、支援電郵、開發者電郵。Scopes 不用加（預設的 email、profile、openid 已足夠）。Publishing status 要按 **Publish app**，否則只有測試用戶能登入。
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**：Application type 選 Web application。
   - Authorised JavaScript origins：`https://withinsenses.com`
   - Authorised redirect URIs：`https://withinsenses.com/auth/google/callback`
4. 複製 Client ID 和 Client secret，到 Railway 的 Variables 加入：

| 變數 | 內容 |
|---|---|
| `GOOGLE_CLIENT_ID` | 以 `.apps.googleusercontent.com` 結尾的那串 |
| `GOOGLE_CLIENT_SECRET` | 以 `GOCSPX-` 開頭的那串 |

Railway 重新部署後，`https://withinsenses.com/health` 會顯示 `"googleConfigured":true`，前台的「以 Google 繼續」就會跳去真正的 Google 登入。
未設定之前，按鈕會用示範帳戶代替。登入後保持 90 日，由最後一次使用起計。

目前限制：還未有資料庫，所以 Google 登入後補填的電話只暫存在客人自己的裝置上，換裝置要再填一次。第 2 階段接上 Postgres 後會存入客戶資料。

## 資料庫（Railway Postgres）

1. Railway 專案頁按右上 **+ Create** → **Database** → **Add PostgreSQL**。會多一個 Postgres 服務卡片。
2. 按 **withinsenses** 服務 → **Variables** → **+ New Variable** → 選 **Add Reference**（或按 Variable name 旁的參考圖示），選 `Postgres` 的 `DATABASE_URL`。
   變數名要是 `DATABASE_URL`。
3. 按 Deploy。伺服器啟動時會自動建立資料表及初始價目（`sql/001_init.sql`）。
4. `https://withinsenses.com/health` 顯示 `"dbConfigured":true` 即成功；有錯會顯示 `dbError`。

資料全部在 Railway 的 Postgres 內，不在 GitHub。Railway 專案設定內可開啟自動備份。

資料表：`customers`、`services`（價目）、`therapists`、`therapist_hours`（每週更表）、`therapist_time_off`（休假）、`settings`（營業時間、取消政策）、`bookings`、`packs`、`pack_ledger`（套票異動）、`booking_events`。

房間及資源：預設四個（Private Massage、Bed 1、Bed 2、Bed 3），在「價目及服務」頁管理。每個預約佔用一個資源，同一資源同一時段只接一個預約（資料庫排他約束）。網上預約自動分配有空的資源，員工落單可指定。日曆有日、週、列表三種檢視；日視圖以資源分欄，拖到另一欄即換資源。

時段可預約的條件：至少一個資源有空，而且至少一位治療師當值。後台日曆可以拖動預約改時間、拉底邊改療程長度，放手後會先顯示確認面板，按「確認改動」才寫入；不可用的位置會以紅色虛線顯示並拒絕。
`bookings` 有資料庫層面的排他約束：已確認的預約時間不可重疊（一間房）。

## 電郵通知

客人預約確認（含收據）、改期、取消、購買套票收據，會以 Senses 的電郵寄出，款式跟 `design/booking/email-notifications`。
客人自行取消網上付款的預約時，系統會自動經 Stripe 全數退款並在電郵註明。

用 Google Workspace 的 `cs@senses-studio.co` 寄出，在 Railway 的 Variables 設定：

| 變數 | 內容 |
|---|---|
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_USER` | `cs@senses-studio.co` |
| `SMTP_PASS` | 該帳戶的 **App password**（16 位，不是登入密碼） |
| `MAIL_FROM` | `Senses Studio <cs@senses-studio.co>` |
| `PUBLIC_URL` | `https://withinsenses.com`（電郵內的連結及標誌） |

App password 的做法：用 cs@senses-studio.co 登入 myaccount.google.com → Security → 2-Step Verification（要先開啟）→ 最底 App passwords → 建立一個，名稱隨意，複製 16 位密碼。
Workspace 管理員如關閉了 App passwords，要在 admin.google.com → Security → 2-Step Verification 內允許。

未設定之前電郵只會記錄不會寄出；客戶檔案的「電郵通知」一欄可預覽及重寄。Gmail 每日上限約 2,000 封。
如不想與 Stripe 自己的收據重複，在 Stripe → Settings → Emails 關閉「Successful payments」。

## Mindbody 匯入

後台 `/admin/mindbody`（只限老闆）可以從 Mindbody Public API v6 匯入客人、套票餘額、預約紀錄及治療師。以 Mindbody 編號對應，重複執行只會更新；同電話（尾 8 位）或同電郵的客人會合併到現有檔案。套票以名稱內的分鐘數（例如「60 min」）對應療程，對不上的會在記錄內列出。

Railway Variables：

| 變數 | 內容 |
|---|---|
| `MINDBODY_API_KEY` | Mindbody 開發者帳戶的 API Key（要在 Mindbody 內為你的分店啟用） |
| `MINDBODY_SITE_ID` | 分店的 Site ID（數字） |
| `MINDBODY_STAFF_USER` / `MINDBODY_STAFF_PASS` | 一個有查看客人及預約權限的 Mindbody 員工帳戶，用來取得 user token |

先按「預覽」看數量，再「正式匯入」。進度和結果在同一頁。

## 後台員工帳戶

員工帳戶存在資料庫，在 `/admin/staff` 管理（只有老闆角色可用）。三種角色：

| 角色 | 可用 |
|---|---|
| 前台 | 預約日曆、客戶、套票、通知 |
| 店長 | 以上加付款紀錄、治療師及更表、價目及服務、報表 |
| 老闆 | 以上加員工及權限 |

密碼以 scrypt 雜湊儲存。停用帳戶後該員工即時不能再使用。

**後備帳戶**：Railway 變數 `ADMIN_USERS` 設定的帳戶仍然可以登入，視為老闆。建議在 `/admin/staff` 為自己建立正式帳戶後，把該變數從 Railway 移除。

### 舊設定方式（仍支援）

員工帳戶在 Railway 的 Variables 設定，不放入 repo：

| 變數 | 內容 |
|---|---|
| `ADMIN_USERS` | `名字:密碼,名字2:密碼2`，例如 `amy:Senses2026!,ken:另一個密碼`。名字和密碼內不可有逗號或冒號。 |
| `SESSION_SECRET` | 任何一串長隨機文字（例如 40 個字母數字）。沒有設定的話每次重新部署所有員工都要重新登入。 |

改完 Variables 後 Railway 會自動重新部署。登入後保持登入 14 日；同一 IP 連續輸錯 10 次會鎖 15 分鐘。
這是第 2 階段之前的簡單做法；正式版會改為資料庫內的員工帳戶及權限（規格第 8 節）。

## 網上付款（Stripe）

客人按「前往付款」後，伺服器保留時段約 30 分鐘，並轉到 Stripe 的付款頁。Stripe 通知付款成功後，系統才確認預約或開出套票。
付款失敗、過期或客人返回，時段會放回。如果客人在保留過期後才付款，而時段已被其他人預約，系統會自動全數退款。
套票有效期：5 次 3 個月，10 次 6 個月，綁定療程長度。

在 Railway 的 Variables 設定（**密鑰只放 Railway，不要放入 repo 或對話**）：

| 變數 | 內容 |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe Secret key（`sk_`），或 Restricted key（`rk_`，需要 Checkout Sessions 及 Refunds 的 Write 權限）。測試用 `_test_`，正式用 `_live_` |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook 的 Signing secret，`whsec_` 開頭 |
| `BOOKING_OPEN` | `true` 才開放網上付款 |

三個缺任何一個，網上付款都不會開放。Publishable key 用不著（付款頁由 Stripe 提供）。

Stripe 後台 → Developers → Webhooks → Add endpoint：

- 網址：`https://<你的網域>/api/stripe/webhook`
- 事件：`checkout.session.completed`、`checkout.session.async_payment_succeeded`、`checkout.session.async_payment_failed`、`checkout.session.expired`

用測試密鑰時，頁頂會顯示「測試模式 · 付款不會真正扣數」。測試卡號 `4242 4242 4242 4242`，到期日填任何未來日期。

系統不只靠 webhook：客人付款後返回網站、打開「我的預約」，以及伺服器每 5 分鐘的背景工作，都會主動向 Stripe 核對未完成的付款，已付款就補回預約或套票。後台「付款紀錄」頁（`/admin/payments`）列出所有網上付款及狀態，可逐筆按「核對」。

未做：Promo Code（正式模式下已隱藏）、WhatsApp 提醒。

測試：`DATABASE_URL=postgres://...本機測試資料庫 node test/checkout.e2e.js`（會清空該資料庫）。

## 本機執行

```bash
ADMIN_USERS="test:test1234" npm start
```

然後開 http://localhost:3000 及 http://localhost:3000/admin 。Railway 會自動設定 `PORT`。

## 開始第 2 階段之前需要

- [x] 決定放在哪個平台運行：Railway（資料庫用 Railway Postgres，待開通）
- [x] Senses 名義的 Stripe 戶口（開發階段只需要測試密鑰）
- [ ] 預約網站的網域
- [ ] Google 登入憑證
- [ ] 指定一位技術負責人
- [ ] 回覆 `docs/SPEC.md` 第 9 節的待決定事項

密鑰及憑證不要放入這個 repo。

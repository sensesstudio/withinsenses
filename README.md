# Within Senses — Recovery Massage 預約系統

Senses Studio 的 recovery massage 網上預約及後台（CRM）。

## 目前狀態

**系統仍在建設中，未能接受預約或收款。**
現在有設計稿、功能規格，以及系統的地基（資料庫結構、價目和時段規則）。`design/` 內的畫面全部是示範。

| 階段 | 內容 | 狀態 |
|---|---|---|
| 1 | 設計稿及功能規格放入 repo | 完成 |
| 2 | 資料庫及後台：服務價目、時段、預約、客戶、套票 | 進行中：資料庫結構、價目、時段及取消規則已完成；後台畫面未開始 |
| 3 | 前台預約流程，接 Stripe 測試模式 | 進行中：後端付款流程已完成（保留時段、收款、確認預約、購買套票）；客人使用的網頁未開始 |
| 4 | 登入、通知電郵、取消及改期規則 | 未開始 |
| 5 | 測試通過後，轉 Stripe 正式模式及接上正式網域 | 未開始 |

## 內容

```
docs/DEPLOY.md                            放上 Railway 的步驟
src/db/schema.ts                          資料庫結構
src/lib/                                  價目、時段、取消及改期規則
src/app/api/                              資料接口：health、services、availability、checkout、stripe webhook
src/lib/checkout.ts                       保留時段、收款及確認預約的流程
tests/                                    自動測試
docs/SPEC.md                              功能規格（價目、規則、流程、待決定事項）
design/booking/booking-flow.dc.html       客人預約流程 prototype（手機）
design/booking/email-notifications.dc.html 確認、改期、取消三封通知電郵版面
design/booking/assets/                    Senses 標誌
design/crm/calendar.dc.html               後台：預約日曆
design/crm/client-profile.dc.html         後台：客戶檔案
```

`.dc.html` 是 Claude Design 的畫面檔。它們需要 Claude Design 的執行環境才能顯示，直接用瀏覽器打開不會正常顯示。
請把它們當作版面、文字和互動邏輯的參考來源，不是可以直接部署的網頁。

## 本機執行

需要 Node.js 22 及一個 PostgreSQL 資料庫。

```
npm install
cp .env.example .env      # 填入 DATABASE_URL
npm run db:migrate
npm run db:seed
npm run dev
npm test
```

## 已知限制

- 未有登入。付款接口暫時以客人填寫的電郵或電話辨認客戶，所以在登入完成之前不要對外開放（保持 `BOOKING_OPEN=false`）。
- 未有用套票支付預約、取消、改期及退款的接口。
- Promo Code 未接入，因為折扣規則未定。

## 仍需要

- [x] 決定放在哪個平台運行：Railway
- [ ] Senses 名義的 Stripe 戶口（開發階段只需要測試密鑰）
- [ ] 預約網站的網域
- [ ] Google 登入憑證
- [ ] 指定一位技術負責人
- [ ] 回覆 `docs/SPEC.md` 第 9 節的待決定事項

密鑰及憑證不要放入這個 repo。

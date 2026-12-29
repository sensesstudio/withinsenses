# Within Senses — Recovery Massage 預約系統

Senses Studio 的 recovery massage 網上預約及後台（CRM）。

## 目前狀態

**這個 repo 現在只有設計、規格，和一個「即將推出」佔位網頁，還沒有可以運作的預約系統。**
`design/` 內的畫面全部是示範：付款、登入、資料都是假的，不能收款，也不會儲存任何客戶資料。
佔位網頁（`server.js` 及 `public/`）只用來證明 Railway 部署流程可行，第 2 階段的程式會在這個基礎上發展。

| 階段 | 內容 | 狀態 |
|---|---|---|
| 1 | 設計稿及功能規格放入 repo | 完成 |
| 1.5 | 佔位網頁接上 Railway，部署流程通 | 進行中 |
| 2 | 資料庫及後台：服務價目、時段、預約、客戶、套票 | 未開始 |
| 3 | 前台預約流程，接 Stripe 測試模式 | 未開始 |
| 4 | 登入、通知電郵、取消及改期規則 | 未開始 |
| 5 | 測試通過後，轉 Stripe 正式模式及接上正式網域 | 未開始 |

## 內容

```
package.json / server.js / public/          佔位網頁（Node，無第三方套件）
Dockerfile / railway.json                   Railway 部署設定，健康檢查路徑 /health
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

```bash
npm start
```

然後開 http://localhost:3000 。Railway 會自動設定 `PORT`。

## 開始第 2 階段之前需要

- [x] 決定放在哪個平台運行：Railway（資料庫用 Railway Postgres，待開通）
- [ ] Senses 名義的 Stripe 戶口（開發階段只需要測試密鑰）
- [ ] 預約網站的網域
- [ ] Google 登入憑證
- [ ] 指定一位技術負責人
- [ ] 回覆 `docs/SPEC.md` 第 9 節的待決定事項

密鑰及憑證不要放入這個 repo。

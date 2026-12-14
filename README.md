# 退休資產生存模擬器（Retirement Simulator）

純靜態 GitHub Pages 互動網站，參考使用者提供的《退休生存模擬 v11.xlsx》建置。任何訪客都能自行輸入金額，在瀏覽器本地計算，一般試算不需要帳號或後端伺服器。**GitHub 頁面不會自動儲存一般試算輸入。** 私人資產區預設本機加密儲存，可選用自己的 Google Drive／Apps Script 服務同步密文。

## 功能

- 60 歲前累積複利、退休開始年齡及退休結束年齡
- 自訂投資本金、現金預備金、年初投入、年通膨、退休支出、年金
- 固定生活費、4%、5% 和 GK 護欄提領
- 股災年動用預備金；三種現金預備金策略比較
- 2001–2025 年歷史報酬情境、25 個起始年份輪播和 1,000 次蒙地卡羅抽樣
- 股票／現金曲線、每年支出明細及 CSV 下載

**注意：** 已改寫成可公開使用的示範模型，並非原 Excel 逐格公式重製。歷史報酬值取自提供的工作簿，沒有獨立查證，且 2008 年前的 VT／全球股市系列屬代理資料。模擬結果不能保證未來報酬。

## 發布 GitHub Pages

1. 在 GitHub 建立公開 repository：`retirement-simulator`。
2. 將此資料夾的 `index.html` 與 `README.md` 上傳到 repo 根目錄並提交。
3. 進入 Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save。
4. 網址通常是 `https://<你的使用者名稱>.github.io/retirement-simulator/`。

## 如何測試

直接在瀏覽器打開 `index.html`，即可修改任意金額並檢視所有結果。沒有外部 JS/CDN 依賴。

## 選用雲端同步

台美股持股、成本、交易紀錄及匯率可在不同裝置同步。首次需依 [CLOUD-SETUP.md](./CLOUD-SETUP.md) 建立專用 Google Apps Script。僅上傳原有 AES-GCM 加密資產，不上傳一般退休試算設定；沒有設定服務時保持本機模式。

## 隱私

請勿將個人真實投資金額寫死在公開原始碼或上傳 Excel 至公開 repo。本站展示的是獨立設定的示範金額，所有訪客都能修改後在自己的瀏覽器運算。

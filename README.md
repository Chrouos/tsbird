# tsbird

tsbird 是一個 Chrome 擴充功能，幫你從網頁上學英文：選取文字、看中文翻譯、存進個人字典，再用間隔重複（FSRS）複習。

## 安裝

你需要 Node.js 22.18 以上和 pnpm 12。

1. 執行 `pnpm install`。
2. 執行 `pnpm build`，擴充功能會產生在 `.output/chrome-mv3`。
3. 在 Chrome 打開 `chrome://extensions`，開啟右上角的「開發人員模式」。
4. 按「載入未封裝項目」，選擇 `.output/chrome-mv3` 資料夾。
5. 重新整理安裝前就開著的網頁。

## 使用

1. 在網頁上選取英文，選取範圍下方會出現工具列，可以翻譯、朗讀，或加入字典。用鍵盤選取時，按 Tab 進入工具列。
2. 按瀏覽器工具列上的 tsbird 圖示，打開複習與字典。
3. 複習時按 Space 顯示答案，再按 1 到 4 評分。

## 隱私

- 按下「翻譯」或「加入字典」之後，選取的文字才會送到 Google 的非官方翻譯端點 `translate.googleapis.com`。這個端點沒有服務保證，可能會限制次數或停止運作。
- 朗讀只使用這台電腦上的英文語音，文字不會送出去。
- 字典和複習紀錄只存在這個瀏覽器裡。移除擴充功能會一併刪除。

## 指令

| 指令 | 用途 |
| --- | --- |
| `pnpm dev` | 開發模式，修改後自動重新載入 |
| `pnpm build` | 建置擴充功能 |
| `pnpm typecheck` | 檢查型別 |
| `pnpm test` | 執行單元測試 |
| `pnpm e2e` | 建置後用 Chromium 跑完整流程，翻譯使用假資料 |

第一次執行 `pnpm e2e` 之前，先執行 `pnpm exec playwright install chromium`。

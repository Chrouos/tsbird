# tsbird

tsbird 是一個 Chrome 擴充功能，幫你從網頁上學英文：選取文字、看中文翻譯、存進個人字典，再用間隔重複（FSRS）複習。翻譯完全在你的電腦上執行，不需要金鑰，也沒有次數限制。

## 安裝

你需要 Node.js 22.18 以上和 pnpm 12。

1. 執行 `pnpm install`。
2. 執行 `pnpm build`，擴充功能會產生在 `.output/chrome-mv3`，大小約 63 MB。第一次建置會先下載約 116 MB：翻譯模型 50 MB，英漢字典 66 MB。檔案都會核對 SHA-256，之後建置不會重新下載。
3. 在 Chrome 打開 `chrome://extensions`，開啟右上角的「開發人員模式」。
4. 按「載入未封裝項目」，選擇 `.output/chrome-mv3` 資料夾。
5. 重新整理安裝前就開著的網頁。

## 使用

1. 在網頁上選取英文，選取範圍下方會出現工具列，可以翻譯、朗讀，或加入字典。用鍵盤選取時，按 Tab 進入工具列。
2. 按瀏覽器工具列上的 tsbird 圖示，打開複習與字典。
3. 複習時按 Space 顯示答案，再按 1 到 4 評分。

## 翻譯怎麼運作

- 單字和常見片語查 ECDICT 字典，顯示各詞性的意思。過去式、複數等變化形會找到原形。
- 字典裡沒有的文字，例如整個句子，交給 Mozilla 為 Firefox 訓練的翻譯模型。這個模型不擅長單字和短片語，翻不出來時請改選整個句子。
- 第一次翻譯句子要先載入模型，載入後約占 560 MB 記憶體。閒置 5 分鐘後，tsbird 會關閉模型和字典來釋放記憶體。

## 隱私

- 選取的文字不會離開這台電腦。擴充功能不發出任何網路請求。
- 朗讀只使用這台電腦上的英文語音。
- 字典和複習紀錄只存在這個瀏覽器裡。移除擴充功能會一併刪除。

## 指令

| 指令 | 用途 |
| --- | --- |
| `pnpm assets` | 下載並轉換翻譯用的檔案。`dev`、`build` 和 `e2e` 會自動執行 |
| `pnpm dev` | 開發模式，修改後自動重新載入 |
| `pnpm build` | 建置擴充功能 |
| `pnpm typecheck` | 檢查型別 |
| `pnpm test` | 執行單元測試 |
| `pnpm e2e` | 建置後用 Chromium 跑完整流程，使用真正的字典和模型 |

第一次執行 `pnpm e2e` 之前，先執行 `pnpm exec playwright install chromium`。

## 致謝

| 來源 | 用途 | 授權 |
| --- | --- | --- |
| [ECDICT](https://github.com/skywind3000/ECDICT) | 英漢字典 | MIT |
| [Firefox Translations](https://github.com/mozilla/translations) | 英文到繁體中文的翻譯模型 | MPL-2.0 |
| [Bergamot Translator](https://github.com/browsermt/bergamot-translator) | 在瀏覽器裡執行模型 | MPL-2.0 |
| [opencc-js](https://github.com/nk2028/opencc-js) | 建置時把字典轉成臺灣用語 | MIT、Apache-2.0 |

授權全文在 [`public/THIRD-PARTY-NOTICES.txt`](public/THIRD-PARTY-NOTICES.txt)，也會放進擴充功能裡。

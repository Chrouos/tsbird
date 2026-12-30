# 單字意思的評測

量的是：讀者在句子裡點一個英文單字時，看到的中文是不是這一句的意思。結論在 [REPORT.md](./REPORT.md)。

```sh
pnpm install && pnpm assets
alias t='node --experimental-transform-types --disable-warning=ExperimentalWarning'
t eval/download.ts            # SemCor、WordNet、中文 Wordnet，約 72 MB，會核對 SHA-256
t eval/build.ts               # 選出 2,000 個詞例，按單字切出保留集
t eval/run.ts dev             # 比較所有做法。第一次約 1 分鐘，之後用記住的模型答案
t eval/errors.ts now          # 按原因統計，並寫出 errors-now.csv
t eval/latency.ts             # 每次查詢的時間
t eval/real.ts                # 50 句新聞、技術文章和字幕，只列出，不評分
```

`t eval/run.ts holdout now built` 會跑保留集。它在 2026-12-30 已經用過一次，再用它調整做法，數字就不能當證明了。要再改，請換一批新的詞例。

`now` 是 main 的行為：同一份程式，但不給詞性，也不給 `lemmas`。`built` 是這個分支的 `lib/`。

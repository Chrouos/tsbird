# Manage the dictionary

A reader looks through saved words, corrects a meaning, deletes words, and exports everything.

## Sub-features

- `dictionary-search` finds words by English or Chinese.
- `dictionary-filter` shows only 學習中 or 已學會.
- `dictionary-edit` replaces a meaning, for the quiz too.
- `dictionary-delete` removes a word and can undo it.
- `dictionary-export` downloads a CSV file.
- `dictionary-backup` downloads everything and restores it, also into an empty dictionary.
- `dictionary-panel` shows the words next to the page.

## How to get to it (user POV)

- Click the tsbird icon, then 「字典」.
- Choose 「字典」 in the menu of the review page.
- Click the tsbird icon, then 「側邊欄」, for the narrow list.

## Driving it with tsbird.ts

Preconditions:

- A fresh run. The first step saves three words.

- **Open from the popup.** The table lists three items.

```js
for (const word of ['#word', '#second', '#third']) await save(word);
const opened = await popup(article);
const page = context.waitForEvent('page');
await opened.getByRole('button', { name: '字典', exact: true }).click();
state.dictionary = await page;
await opened.close();
await state.dictionary.getByText('3 個項目').waitFor();
await state.dictionary.getByRole('row').filter({ hasText: 'reluctant' }).getByText(/我們進/).waitFor();
return shot(state.dictionary, 'dictionary-list');
```

- **Edit.** Open `conduct`, write 執行, and save. The database keeps it as the reader's own.

```js
const { dictionary } = state;
await dictionary.getByRole('button', { name: 'conduct', exact: true }).click();
await dictionary.getByLabel('中文意思').fill('執行');
await dictionary.getByRole('button', { name: '儲存意思' }).click();
await dictionary.getByText('已儲存，測驗也會用這個意思').waitFor();
await shot(dictionary, 'dictionary-edit');
const word = (await words()).find(({ id }) => id === 'conduct');
assert.deepEqual([word.translation, word.isEdited], ['執行', true]);
```

- **Search and filter.** Search in Chinese, then see only learned words.

```js
const { dictionary } = state;
await dictionary.getByRole('searchbox').fill('執行');
assert.deepEqual(await dictionary.getByRole('rowheader').allTextContents(), ['conduct']);
await dictionary.getByRole('button', { name: '我學會了' }).click();
await dictionary.getByRole('searchbox').fill('');
await dictionary.getByRole('button', { name: '已學會 1' }).click();
assert.deepEqual(await dictionary.getByRole('rowheader').allTextContents(), ['conduct']);
await shot(dictionary, 'dictionary-learned');
await dictionary.getByRole('button', { name: '全部 3' }).click();
```

- **Delete and undo.** The word leaves the database and comes back.

```js
const { dictionary } = state;
await dictionary.getByRole('button', { name: '刪除「meticulous」' }).click();
await dictionary.getByText('2 個項目').waitFor();
assert(!(await words()).some(({ id }) => id === 'meticulous'));
await shot(dictionary, 'dictionary-deleted');
await dictionary.getByRole('button', { name: '復原' }).click();
await dictionary.getByText('3 個項目').waitFor();
assert.equal((await words()).length, 3);
```

- **Export.** Press 匯出 CSV. The file holds all three words and the edited meaning.

```js
const { dictionary } = state;
const waiting = dictionary.waitForEvent('download');
await dictionary.getByRole('button', { name: '匯出 CSV' }).click();
const file = `${evidence}/dictionary.csv`;
await (await waiting).saveAs(file);
const { readFile } = await import('node:fs/promises');
const csv = await readFile(file, 'utf8');
for (const text of ['conduct', '執行', 'meticulous', 'reluctant']) assert(csv.includes(text), text);
return csv;
```

- **Backup and restore.** Download a backup, delete every word, and restore it. Words and progress are as before. A damaged file changes nothing.

```js
const { dictionary } = state;
const before = await words();
const waiting = dictionary.waitForEvent('download');
await dictionary.getByRole('button', { name: '下載備份' }).click();
const file = `${evidence}/backup.json`;
await (await waiting).saveAs(file);
for (const { term } of before) await dictionary.getByRole('button', { name: `刪除「${term}」` }).click();
await dictionary.getByText('字典還是空的').waitFor();
assert.equal((await words()).length, 0);
await dictionary.getByLabel('備份檔').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"words":[]}') });
await dictionary.getByText('字典沒有更動').waitFor();
await shot(dictionary, 'dictionary-backup-refused');
const choosing = dictionary.waitForEvent('filechooser');
await dictionary.getByRole('button', { name: '從備份還原' }).click();
await (await choosing).setFiles(file);
await dictionary.getByText('新增 3 個單字').waitFor();
await dictionary.getByText('3 個項目').waitFor();
// As JSON, because a file does not keep fields that are undefined.
assert.equal(JSON.stringify(await words()), JSON.stringify(before));
return shot(dictionary, 'dictionary-restored');
```

- **Side panel.** The narrow list has the two words still being learned.

```js
const panel = await open('sidepanel.html', { width: 360, height: 800 });
await panel.locator('.words li').nth(1).waitFor();
assert.equal(await panel.locator('.words li').count(), 2);
await shot(panel, 'dictionary-panel');
await panel.close();
```

## Gotchas

- The open details row repeats the word and the sentence. Use `getByRole('rowheader')` to read which words are listed.
- The side panel is opened as a tab, which proves its content but not that Chrome docks it next to a page.
- The example translation arrives after the word is saved, because it needs the model. Wait for it.

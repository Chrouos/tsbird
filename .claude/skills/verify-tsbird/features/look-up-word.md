# Look up a word or sentence

A reader selects English on a web page and gets Chinese: a small translation under the text, a full card on request, and a button that saves it.

## Sub-features

- `lookup-toolbar` shows 翻譯, 朗讀, 加入字典 and 翻譯整段 next to a selection.
- `lookup-inline` writes the translation under a word, and keeps it above the word after a click elsewhere.
- `lookup-alt-click` translates a word without the toolbar, also inside a link.
- `lookup-card` shows phonetics, senses, and the translated example sentence.
- `lookup-sentence` translates a sentence with the offline model.
- `lookup-passage` keeps the card for a long selection short: the English small and cut at two lines, the Chinese as the main text, no repeated example.
- `lookup-save` adds the word to the dictionary.
- `lookup-speak` reads the text aloud.

## How to get to it (user POV)

- Select text with the mouse (double-click a word), then use the toolbar.
- Select text with the keyboard, then press Tab to enter the toolbar.
- Hold Alt (⌥ on a Mac) and click a word.
- Click a word directly, after turning on 「單擊英文單字就翻譯」 in 設定.
- Click the Chinese under or above a word to open the card.

## Driving it with tsbird.ts

Preconditions:

- A fresh run. `doctor` is all `ok`.

- **Toolbar and speech.** Select `conduct` and press 朗讀. Exactly one utterance is recorded, and nothing is translated yet.

```js
await article.locator('#word').dblclick();
await toolbar.getByRole('button', { name: '朗讀', exact: true }).click();
for (let tries = 0; tries < 30 && (await spoken(article)).length === 0; tries++) await sleep(100);
assert.deepEqual(await spoken(article), [['conduct', 'en-US']]);
assert.equal(await card.count(), 0);
return shot(article, 'lookup-toolbar');
```

- **Inline translation.** Press 翻譯. `進行` appears below the word: the meaning in this sentence, not the dictionary's first one (行為).

```js
await toolbar.getByRole('button', { name: '翻譯', exact: true }).click();
const label = article.getByRole('button', { name: '進行', exact: true });
await label.waitFor();
const [word, below] = [await article.locator('#word').boundingBox(), await label.boundingBox()];
assert(below.y >= word.y + word.height);
return shot(article, 'lookup-inline');
```

- **Card and save.** Click the Chinese. The card has the senses and a translated example. Press 加入字典. The button becomes 已加入 and the database has the word with its sentence.

```js
await article.getByRole('button', { name: '進行', exact: true }).click();
await card.locator('.example .muted').getByText(/^(?!翻譯例句中).*\p{Script=Han}{2}/u).waitFor();
assert.match(await card.locator('.senses').innerText(), /及物動詞/);
await shot(article, 'lookup-card');
await card.getByRole('button', { name: '加入字典' }).click();
await card.getByRole('button', { name: '已加入' }).waitFor();
await shot(article, 'lookup-card-saved');
await article.keyboard.press('Escape');
await card.waitFor({ state: 'detached' });
const saved = await words();
assert.deepEqual(saved.map(({ id }) => id), ['conduct']);
return saved[0].contexts;
```

- **Alt and a click, in a link.** Alt-click `library`. `圖書館` appears and the page does not navigate.

```js
await article.locator('#linked').click({ modifiers: ['Alt'] });
await article.getByRole('button', { name: '圖書館', exact: true }).waitFor();
assert.equal(article.url(), articleUrl);
await shot(article, 'lookup-alt-click');
await article.keyboard.press('Escape');
```

- **Keyboard.** Select a word, press Tab, then Enter on 翻譯.

```js
await article.locator('#third').dblclick();
await toolbar.waitFor();
await article.keyboard.press('Tab');
assert(await toolbar.getByRole('button', { name: '翻譯', exact: true }).evaluate((button) => button.matches(':focus-visible')));
await article.keyboard.press('Enter');
await article.getByRole('button', { name: '移除譯文' }).waitFor();
await shot(article, 'lookup-keyboard');
await article.keyboard.press('Escape');
```

- **Sentence.** Triple-click a sentence and press 翻譯. It is too long for the inline style, so the card opens with a full Chinese sentence from the model.

```js
await article.locator('#sentence').click({ clickCount: 3 });
await toolbar.getByRole('button', { name: '翻譯', exact: true }).click();
const chinese = card.locator('.translation').getByText(/最高法院/);
await chinese.waitFor();
await shot(article, 'lookup-sentence');
console.log(await chinese.innerText());
await article.keyboard.press('Escape');
```

- **Part of a sentence.** Drag from `The` to `Court`, press 翻譯, then click the Chinese. The card shows the English smaller than the Chinese, without a scroll box, and does not repeat the sentence. Saving still stores the whole sentence with its translation.

```js
await article.locator('h1').click();
const passage = 'The new law was struck down by the Supreme Court';
const ends = await article.locator('#sentence').evaluate((node, length) => {
	const range = document.createRange();
	range.setStart(node.firstChild, 0);
	range.setEnd(node.firstChild, length);
	const { left, right, top, height } = range.getBoundingClientRect();
	return { left, right, y: top + height / 2 };
}, passage.length);
await article.mouse.move(ends.left + 1, ends.y);
await article.mouse.down();
await article.mouse.move(ends.right, ends.y, { steps: 8 });
await article.mouse.up();
assert.equal(await article.evaluate(() => getSelection().toString()), passage);
await toolbar.getByRole('button', { name: '翻譯', exact: true }).click();
await article.getByRole('button', { name: /最高法院/ }).click();
await card.locator('.translation').getByText(/最高法院/).waitFor();
const size = (locator) => locator.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
const term = card.locator('.term');
assert.equal(await term.innerText(), passage);
assert((await size(term)) < (await size(card.locator('.translation'))));
assert.equal(await term.evaluate((node) => getComputedStyle(node).overflowY), 'hidden');
assert.equal(await card.locator('.example').count(), 0);
await card.evaluate((node) => Promise.all(node.getAnimations().map(({ finished }) => finished)));
await shot(article, 'lookup-passage');
await card.getByRole('button', { name: '加入字典' }).click();
await card.getByRole('button', { name: '已加入' }).waitFor();
await shot(article, 'lookup-passage-saved');
const kept = (await words()).find(({ term }) => term === passage);
assert.equal(kept.contexts[0].sentence, 'The new law was struck down by the Supreme Court on Tuesday.');
assert.match(kept.contexts[0].translation, /星期二|週二|周二/);
await article.keyboard.press('Escape');
await card.waitFor({ state: 'detached' });
return kept.contexts;
```

- **Direct click.** Turn on 「單擊英文單字就翻譯」 in 設定, then click a word once.

```js
const settings = await open('review.html#settings');
await settings.getByLabel('單擊英文單字就翻譯').check();
await article.bringToFront();
await article.locator('#second').click();
await article.getByRole('button', { name: '移除譯文' }).waitFor();
await shot(article, 'lookup-click');
await article.keyboard.press('Escape');
await settings.getByLabel('單擊英文單字就翻譯').uncheck();
await settings.close();
```

## Gotchas

- `name: '翻譯'` also matches 翻譯整段. Pass `exact: true`.
- The card first shows the dictionary's most common meaning and the example says 「翻譯例句中…」. Both change once the model answers, so wait for the final text.
- The first sentence of a run loads the model, which is slower than later ones.
- Text over 60 characters or on more than one line opens the card instead of the inline translation.
- The page keeps its selection after Esc. A drag that starts on selected text moves the text instead of selecting, so click elsewhere first.
- The card fades in for 140 ms. Wait for its animations before a screenshot taken right after it opens.
- A selection over 40 characters gets the card for passages, which has no example. Shorter text gets the card for words.
- A saved word shows 已在字典 in place of 加入字典, so use a fresh run to prove saving.
- `#unknown` (`agentic`) has no translation on purpose, and shows 「請改選整個句子」.

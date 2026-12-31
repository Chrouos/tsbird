# Translate a page

A reader turns on Chinese below every paragraph of a page, or below one paragraph, and turns it off again to get the original back.

## Sub-features

- `page-on` adds a translation to every English block.
- `page-off` removes all of them.
- `page-later-text` translates text that the page adds afterwards.
- `page-paragraph` translates one paragraph.

## How to get to it (user POV)

- Click the tsbird icon in the browser toolbar, then 「翻譯這一頁」.
- Press Alt+T (⌥T on a Mac).
- Select text in a paragraph and press 「翻譯整段」 in the toolbar.

## Driving it with tsbird.ts

Preconditions:

- A run whose fixture page has no translations. `doctor` reports `"translated":false`.

- **Turn on from the popup.** Every English block gets Chinese, and the button becomes 恢復原文. The editable block stays untouched.

```js
state.popup = await popup(article);
await shot(state.popup, 'page-popup');
await state.popup.getByRole('button', { name: '翻譯這一頁' }).click();
await state.popup.getByRole('button', { name: '恢復原文' }).waitFor();
await article.bringToFront();
await article.locator('#sentence tsbird-translation[data-state="done"]').waitFor();
await article.waitForFunction(() => !document.querySelector('tsbird-translation[data-state="pending"]'));
assert.match(await article.locator('#sentence tsbird-translation span').innerText(), /最高法院/);
assert.equal(await article.locator('#editor tsbird-translation').count(), 0);
await shot(article, 'page-on');
return article.locator('tsbird-translation span').allInnerTexts();
```

- **Text that arrives later.** Add a paragraph the way a page script would. It is translated too.

```js
await article.evaluate(() => {
	const added = document.createElement('p');
	added.id = 'added';
	added.textContent = 'The guard closed the door behind them.';
	document.querySelector('h1').after(added);
});
await article.locator('#added tsbird-translation[data-state="done"]').waitFor();
return shot(article, 'page-later-text');
```

- **A page that never stops changing.** With a counter and a growing paragraph on the page, new text is still translated. The growing one waits until it rests.

```js
await article.evaluate(() => {
	const counter = document.createElement('div');
	const growing = document.createElement('p');
	growing.id = 'growing';
	document.body.append(counter, growing);
	let count = 0;
	window.ticking = setInterval(() => {
		counter.textContent = String(count++);
		growing.textContent = `The visitors slowly counted ${count} old books.`;
	}, 100);
	const late = document.createElement('p');
	late.id = 'late';
	late.textContent = 'The new visitors waited outside in the rain.';
	document.querySelector('h1').after(late);
});
await article.locator('#late tsbird-translation[data-state="done"]').waitFor();
assert.equal(await article.locator('#growing tsbird-translation').count(), 0);
await article.evaluate(() => clearInterval(window.ticking));
await article.locator('#growing tsbird-translation[data-state="done"]').waitFor();
return shot(article, 'page-never-rests');
```

- **Turn off.** Press 恢復原文. No translation is left.

```js
await state.popup.bringToFront();
await state.popup.getByRole('button', { name: '恢復原文' }).click();
await state.popup.getByRole('button', { name: '翻譯這一頁' }).waitFor();
await state.popup.close();
await article.bringToFront();
assert.equal(await article.locator('tsbird-translation').count(), 0);
return shot(article, 'page-off');
```

- **One paragraph.** Press 翻譯整段 once to add the translation and again to remove it.

```js
const translated = article.locator('tsbird-translation[data-state="done"]');
await article.locator('#second').dblclick();
await toolbar.getByRole('button', { name: '翻譯整段' }).click();
await translated.waitFor();
assert.equal(await translated.count(), 1);
await shot(article, 'page-paragraph');
await article.locator('#second').dblclick();
await toolbar.getByRole('button', { name: '翻譯整段' }).click();
await translated.waitFor({ state: 'detached' });
```

## Gotchas

- **Alt+T cannot be driven here.** Playwright's keys go to the page and never reach Chrome's extension shortcuts, so `keyboard.press('Alt+t')` does nothing. Report this entry point as not verified. The popup does not prove it.
- `popup(page)` opens popup.html as a tab and tells it which page is active, because Playwright cannot open a real one. It proves the popup's content and effects, not that the browser icon opens it, nor that it closes itself.
- Text inside `tsbird-translation` is in a shadow root. Playwright locators reach it, and `document.querySelector` does not.

# See saved words on every page

Words from the dictionary are coloured wherever they appear, with their Chinese above, until the reader says they are learned.

## Sub-features

- `marks-show` marks a saved word and its regular inflections.
- `marks-learned` stops marking after 我學會了, and starts again after 繼續學.
- `marks-toggle` hides and shows all marks.

## How to get to it (user POV)

- Save a word, then open or stay on any page that contains it.
- Click the Chinese above a marked word to open its card.
- Turn 「標出正在學的單字」 on or off in the popup.

## Driving it with tsbird.ts

Preconditions:

- A fresh run. The first step saves `conduct`.

- **Marks and inflections.** Save the word and show more text with `conducted` and `conducts`. All forms are marked.

```js
await save('#word');
await article.evaluate(() => {
	const added = document.createElement('p');
	added.id = 'again';
	added.textContent = 'She conducted the survey, and he conducts another one.';
	document.querySelector('h1').after(added);
});
state.marked = () =>
	article.evaluate(() =>
		['1', '2', '3'].flatMap((level) => [...(CSS.highlights.get(`tsbird-level-${level}`) ?? [])].map(String)).sort(),
	);
await article.locator('tsbird-words .label').nth(2).waitFor();
assert.deepEqual(await state.marked(), ['conduct', 'conducted', 'conducts']);
return shot(article, 'marks-show');
```

- **Learned.** Open the card from a label and press 我學會了. All marks go. Press 繼續學 and they return.

```js
await article.locator('tsbird-words .label').first().click();
await card.getByText('學習中').waitFor();
await card.getByRole('button', { name: '我學會了' }).click();
await card.getByText('已學會').waitFor();
await article.waitForFunction(() => !CSS.highlights.get('tsbird-level-1')?.size);
assert.deepEqual(await state.marked(), []);
assert((await words())[0].learnedAt);
await shot(article, 'marks-learned');
await card.getByRole('button', { name: '繼續學' }).click();
await article.locator('tsbird-words .label').nth(2).waitFor();
await article.keyboard.press('Escape');
assert.equal((await words())[0].learnedAt, undefined);
```

- **Learned, then inflected.** While `conduct` is learned, `conducted` is known as the same word.

```js
await article.locator('tsbird-words .label').first().click();
await card.getByRole('button', { name: '我學會了' }).click();
await card.getByText('已學會').waitFor();
await article.keyboard.press('Escape');
await article.evaluate(() => {
	document.querySelector('#again').innerHTML = 'She <span id="inflected">conducted</span> the survey, and he conducts another one.';
});
await article.locator('#inflected').click({ modifiers: ['Alt'] });
await article.locator('tsbird-ui button').first().click();
await card.getByText('已學會').waitFor();
await shot(article, 'marks-learned-inflected');
await card.getByRole('button', { name: '繼續學' }).click();
await article.locator('tsbird-words .label').nth(2).waitFor();
await article.keyboard.press('Escape');
assert.deepEqual((await words()).map(({ id }) => id), ['conduct']);
```

- **Toggle.** Turn 標出正在學的單字 off in the popup. The marks go without a reload. Turn it on again.

```js
const opened = await popup(article);
const toggle = opened.getByLabel('標出正在學的單字');
await toggle.click();
await article.locator('tsbird-words .label').first().waitFor({ state: 'detached' });
assert.deepEqual(await state.marked(), []);
await article.bringToFront();
await shot(article, 'marks-off');
await opened.bringToFront();
await toggle.click();
await article.locator('tsbird-words .label').nth(2).waitFor();
await opened.close();
```

## Gotchas

- Colours are CSS highlights, not elements. Read them from `CSS.highlights` and use a screenshot for how they look.
- A word that was looked up but not saved also keeps Chinese above it. It is in the highlight `tsbird-looked-up`, not `tsbird-level-*`.
- The popup's switches change only after the setting is stored. Playwright's `check()` and `uncheck()` fail on them, so use `click()` and assert the effect.
- Irregular forms (`ran` for `run`) are not marked. That is intended.

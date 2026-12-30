# Review words

A reader answers questions about due words, as a quiz or as flashcards. The answer decides when each word comes back.

## Sub-features

- `review-quiz` asks for the right meaning out of four.
- `review-quiz-unknown` counts 不知道 as a wrong answer.
- `review-cards` shows the answer and takes a grade.
- `review-done` shows the empty state when nothing is due.

## How to get to it (user POV)

- Click the tsbird icon, then 「複習」.
- Press 「前往複習」 in a card right after saving a word.
- Press 「複習 N 個單字」 in the side panel.
- Choose 「開始複習」 in the dictionary, or 「複習」 in the menu of the review page.

## Driving it with tsbird.ts

Preconditions:

- A fresh run. The first step saves three words, and new words are due at once.

- **Open from the popup.** The popup counts three words, and 複習 opens the review page.

```js
for (const word of ['#word', '#second', '#third']) await save(word);
const opened = await popup(article);
await opened.getByText('3 個單字等你複習').waitFor();
await shot(opened, 'review-popup');
const page = context.waitForEvent('page');
await opened.getByRole('button', { name: '複習', exact: true }).click();
state.review = await page;
await state.review.getByText('還有 3 個').waitFor();
await opened.close();
return state.review.url();
```

- **Right answer in the quiz.** The first word is `conduct`. Choose 進行 with the mouse. The word leaves the queue.

```js
const { review } = state;
await review.getByRole('button', { name: '測驗' }).click();
await review.getByRole('heading', { name: 'conduct' }).waitFor();
const options = review.getByRole('group', { name: '選出正確的意思' }).getByRole('button');
assert.equal(await options.count(), 4);
await shot(review, 'review-quiz');
await options.filter({ hasText: '進行' }).click();
await review.getByText('答對了').waitFor();
await shot(review, 'review-quiz-right');
await review.keyboard.press('Space');
await review.getByRole('heading', { name: 'meticulous' }).waitFor();
assert.deepEqual((await reviews()).map(({ wordId, log }) => [wordId, log.rating]), [['conduct', 3]]);
```

- **不知道 in the quiz.** Press 0. It is graded as forgotten.

```js
const { review } = state;
await review.keyboard.press('0');
await review.getByText('還不熟').waitFor();
await shot(review, 'review-quiz-unknown');
await review.keyboard.press('Space');
await review.getByRole('heading', { name: 'reluctant' }).waitFor();
assert.deepEqual((await reviews()).at(-1).log.rating, 1);
```

- **Flashcard.** Switch to 翻卡. The meaning is hidden until Space. Grade with 3.

```js
const { review } = state;
await review.getByRole('button', { name: '翻卡' }).click();
await review.getByRole('heading', { name: 'reluctant' }).waitFor();
assert.equal(await review.locator('rt').count(), 0);
await shot(review, 'review-card-question');
await review.keyboard.press('Space');
await review.getByRole('group', { name: '評分' }).waitFor();
assert.equal(await review.locator('rt').textContent(), '不情願的');
await shot(review, 'review-card-answer');
await review.keyboard.press('3');
await review.getByText('目前沒有要複習的單字').waitFor();
assert.equal((await reviews()).length, 3);
```

- **Nothing due.** The empty state survives a reload, and every word has a later due time.

```js
const { review } = state;
await review.reload();
await review.getByText('目前沒有要複習的單字').waitFor();
await shot(review, 'review-done');
const saved = await words();
assert(saved.every(({ dueAt }) => dueAt > Date.now()));
return saved.map(({ id, dueAt }) => [id, new Date(dueAt).toISOString()]);
```

## Gotchas

- A wrong answer makes a word due again after about a minute. Finish the last two steps without a pause, or `meticulous` comes back.
- The order of the four options is random. Choose by text, not by number.
- The chosen mode (測驗 or 翻卡) is remembered, so press the one you need first.
- After a mouse click on a mode, Space belongs to the card. After keyboard focus on a button, Space presses that button.

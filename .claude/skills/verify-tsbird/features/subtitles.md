# Read video captions

On Netflix and YouTube, a reader clicks a word in the English captions to see its meaning while the video waits, and can show Chinese above them.

## Sub-features

- `captions-word` pauses, explains a word, and plays again when the card closes.
- `captions-chinese` shows Chinese above the English.
- `captions-size` changes the size of each language.
- `captions-move` moves the captions, also after a reload.
- `captions-download` saves the captions seen so far as a text file.
- `captions-already-chinese` leaves Chinese captions alone.

## How to get to it (user POV)

- Click a word in the captions.
- Move the mouse, then click the snow sparrow in the player's controls.
- Turn 「顯示中文字幕」 on in the popup.
- Drag the captions.

## Driving it with tsbird.ts

Preconditions:

- `video('YouTube')` or `video('Netflix')` opens a stand-in player with the markup of the real one. Prove a change with both.

- **Look up a word.** Click `Superior`. The video pauses and the card says 卓越. Close it and the video plays.

```js
state.video = await video('YouTube');
state.caption = state.video.locator('tsbird-subtitles .caption');
const wordCard = state.video.getByRole('dialog', { name: '翻譯' });
await state.caption.locator('.original .word', { hasText: 'Superior' }).click();
await wordCard.locator('.translation').getByText('卓越', { exact: true }).waitFor();
assert.equal(await state.video.evaluate(() => document.querySelector('video').paused), true);
await shot(state.video, 'captions-word');
await wordCard.getByRole('button', { name: '關閉' }).click();
await state.video.waitForFunction(() => !document.querySelector('video').paused);
```

- **Chinese and size.** Open the sparrow's menu, turn 中文字幕 on, and make the English larger.

```js
const { video: page, caption } = state;
const size = () => caption.locator('.original').evaluate((line) => parseFloat(getComputedStyle(line).fontSize));
await page.mouse.move(20, 20);
await page.getByRole('button', { name: 'tsbird 字幕選單' }).click();
await page.getByRole('switch', { name: '中文字幕' }).click();
await caption.locator('.chinese').getByText(/\p{Script=Han}{2}/u).waitFor();
const before = await size();
await page.getByRole('button', { name: '放大英文大小' }).click();
assert((await size()) > before);
await shot(page, 'captions-chinese');
await page.keyboard.press('Escape');
```

- **Move.** Drag the captions up. They stay there after a reload.

```js
const { video: page, caption } = state;
const from = await caption.boundingBox();
await page.mouse.move(from.x + from.width / 2, from.y + 10);
await page.mouse.down();
await page.mouse.move(from.x + from.width / 2, from.y - 190, { steps: 5 });
await page.mouse.up();
await sleep(200);
const moved = await caption.boundingBox();
assert(Math.abs(moved.y - from.y + 200) <= 1);
await page.reload();
await caption.locator('.chinese').getByText(/\p{Script=Han}{2}/u).waitFor();
assert(Math.abs((await caption.boundingBox()).y - moved.y) <= 1);
await shot(page, 'captions-moved');
return (await storage()).subtitleLayout;
```

- **Download.** Show a second caption, then press 下載字幕. The file has each caption with its Chinese below, between asterisks. A caption that is not translated yet is translated first.

```js
for (const name of ['YouTube', 'Netflix']) {
	const page = await video(name);
	const own = page.locator('.player-timedtext-text-container, .ytp-caption-segment');
	await page.locator('tsbird-subtitles .caption .original').waitFor();
	const first = (await own.innerText()).replace(/\s+/g, ' ').trim();
	await sleep(1500);
	await own.evaluate((line) => (line.textContent = 'She closed the door.'));
	await page.locator('tsbird-subtitles .original').getByText('She closed the door.').waitFor();
	await page.mouse.move(20, 20);
	await page.getByRole('button', { name: 'tsbird 字幕選單' }).click();
	const [file] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: '下載字幕（看過的 2 句）' }).click(),
	]);
	const saved = `${evidence}/captions-${name}.txt`;
	await file.saveAs(saved);
	const text = (await import('node:fs')).readFileSync(saved, 'utf8');
	console.log(file.suggestedFilename(), '\n' + text);
	const blocks = text.trimEnd().split('\n\n').map((block) => block.split('\n'));
	assert.deepEqual(blocks.map(([original]) => original), [first, 'She closed the door.']);
	for (const [, chinese] of blocks) assert.match(chinese, /^\*.*\p{Script=Han}.*\*$/u);
	await page.getByText('已下載', { exact: true }).waitFor();
	await shot(page, `captions-download-${name}`);
	await page.close();
}
```

- **Captions that are already Chinese.** tsbird steps aside and the player's own line is visible.

```js
const { video: page, caption } = state;
const own = page.locator('.player-timedtext-text-container, .ytp-caption-segment');
await own.evaluate((line) => (line.textContent = '這些我們也是說他的是成癮行為'));
await caption.waitFor({ state: 'hidden' });
assert.equal(await own.evaluate((line) => getComputedStyle(line).opacity), '1');
await shot(page, 'captions-already-chinese');
await page.close();
```

## Gotchas

- The stand-in proves tsbird's side only. When Netflix or YouTube changes its markup, only the real site shows it, and that needs `launch <run> --online`. Netflix also needs an account, so report it as not verified.
- After `page.reload()` the stand-in's video no longer plays. Open a new one to test pausing.
- The sparrow shows only for a moment after the mouse moves.
- Fullscreen needs a real user gesture. `node e2e/run.ts videos` covers it.
- Size and position are stored for all videos, so use a fresh run for a clean start.

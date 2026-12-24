import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';
import type { browser } from 'wxt/browser';

/** Exists where the script evaluates code in the extension. */
declare const chrome: typeof browser;

const here = import.meta.dirname;
const shotsDir = process.env.SHOTS_DIR;

const server = createServer(async (request, response) => {
	const isCss = request.url === '/hostile.css';
	response.setHeader('Content-Security-Policy', "default-src 'self'");
	response.setHeader('Content-Type', isCss ? 'text/css' : 'text/html');
	response.end(await readFile(path.join(here, isCss ? 'hostile.css' : 'article.html')));
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const articleUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

const temporary = await mkdtemp(path.join(tmpdir(), 'tsbird-e2e-'));
// A copy, because some steps damage files of the extension.
const extension = path.join(temporary, 'extension');
await cp(path.join(here, '../.output/chrome-mv3'), extension, {
	recursive: true,
	mode: constants.COPYFILE_FICLONE,
});
const networkLog = path.join(temporary, 'network.json');
const context = await chromium.launchPersistentContext(path.join(temporary, 'profile'), {
	channel: 'chromium',
	viewport: { width: 1000, height: 640 },
	colorScheme: 'light',
	args: [
		`--disable-extensions-except=${extension}`,
		`--load-extension=${extension}`,
		`--log-net-log=${networkLog}`,
	],
});
// The first translation loads the model.
context.setDefaultTimeout(10_000);
const background = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));

const isOffscreenOpen = () =>
	background.evaluate(async () => {
		const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
		return open.length > 0;
	});

async function closeOffscreen() {
	if (await isOffscreenOpen()) await background.evaluate(() => chrome.offscreen.closeDocument());
}

/** Damages a file and closes the document that may have read it. Returns how to repair the file. */
async function breakAsset(name: string): Promise<() => Promise<void>> {
	const file = path.join(extension, 'offline', name);
	await rename(file, `${file}.good`);
	await writeFile(file, 'broken');
	await closeOffscreen();
	return () => rename(`${file}.good`, file);
}

/** Holds the next real translation in the background until the returned function is called. */
async function holdNextAnswer(): Promise<() => Promise<void>> {
	await background.evaluate(() => {
		const { runtime } = chrome;
		const send = runtime.sendMessage;
		const released = new Promise<void>((resolve) => {
			Object.assign(globalThis, { releaseAnswer: resolve });
		});
		runtime.sendMessage = async (message: unknown) => {
			runtime.sendMessage = send;
			const answer = await Reflect.apply(send, runtime, [message]);
			await released;
			return answer;
		};
	});
	return () => background.evaluate(() => (globalThis as any).releaseAnswer());
}

async function step(name: string, run: () => Promise<void>) {
	const startedAt = performance.now();
	await run();
	console.log(`ok  ${name} (${Math.round(performance.now() - startedAt)} ms)`);
}

async function shoot(page: Page, name: string) {
	if (!shotsDir) return;
	await mkdir(shotsDir, { recursive: true });
	await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
}

async function assertInViewport(target: Locator) {
	// The position is set while the browser prepares the next frame.
	await target.evaluate(
		() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
	);
	const box = await target.boundingBox();
	const viewport = target.page().viewportSize();
	assert(box && viewport);
	assert(box.x >= 0 && box.y >= 0, 'starts inside the viewport');
	assert(box.x + box.width <= viewport.width, 'ends inside the viewport width');
	assert(box.y + box.height <= viewport.height, 'ends inside the viewport height');
}

const selectedText = (page: Page) => page.evaluate(() => String(getSelection()));

try {
	const article = await context.newPage();
	const spoken = await recordSpeech(article);
	await article.goto(articleUrl);

	const toolbar = article.getByRole('group', { name: 'tsbird' });
	const card = article.getByRole('dialog', { name: '翻譯' });
	const inToolbar = (name: string) => toolbar.getByRole('button', { name });
	const inCard = (name: string) => card.getByRole('button', { name });
	const select = (id: string) => article.locator(id).dblclick();

	await step('selecting a word shows the toolbar and starts nothing', async () => {
		await select('#word');
		await inToolbar('翻譯').hover();
		await assertInViewport(toolbar);
		await shoot(article, 'toolbar');
		await inToolbar('朗讀').click();
		// The first use waits for Chromium to load its list of voices.
		for (let tries = 0; tries < 30 && (await spoken()).length === 0; tries++) {
			await article.waitForTimeout(100);
		}
		assert.deepEqual(await spoken(), [['conduct', 'en-US', true]]);
		assert.equal(await selectedText(article), 'conduct');
		assert.equal(await isOffscreenOpen(), false);
	});

	await step('a failed translation can be retried', async () => {
		const repair = await breakAsset('dictionary.json');
		await inToolbar('翻譯').click();
		await card.getByText('離線翻譯沒有回應').waitFor();
		assert.equal(await selectedText(article), 'conduct');
		await shoot(article, 'error');
		await repair();
		await inCard('重試').click();
		await card.locator('.translation').getByText('行為', { exact: true }).waitFor();
		assert.match(await card.locator('.senses').innerText(), /及物動詞\s+.*(指揮|實施)/);
		await assertInViewport(card);
		await shoot(article, 'card-word');
		await article.emulateMedia({ colorScheme: 'dark' });
		await shoot(article, 'card-word-dark');
		await article.emulateMedia({ colorScheme: 'light' });
	});

	await step('the card saves the word and closes with Esc', async () => {
		await inCard('加入字典').click();
		await inCard('已加入').waitFor();
		await article.keyboard.press('Escape');
		await card.waitFor({ state: 'detached' });
	});

	await step('an inflection finds its lemma', async () => {
		await select('#inflection');
		await inToolbar('翻譯').click();
		await card.locator('.translation').getByText('跑', { exact: true }).waitFor();
		await article.keyboard.press('Escape');
	});

	await step('a sentence is translated by the model, also after the model crashed', async () => {
		const repair = await breakAsset('model.bin');
		await article.locator('#sentence').click({ clickCount: 3 });
		await inToolbar('翻譯').click();
		await card.getByText('離線翻譯沒有回應').waitFor();
		await repair();
		await inCard('重試').click();
		await card.locator('.translation').waitFor();
		assert.match(await card.locator('.translation').innerText(), /\p{Script=Han}{4}/u);
		assert.equal(await card.locator('.senses').count(), 0);
		await assertInViewport(card);
		await shoot(article, 'card-sentence');
		await article.keyboard.press('Escape');
	});

	await step('text without a translation says what to do instead', async () => {
		await select('#unknown');
		await inToolbar('翻譯').click();
		await card.getByText('請改選整個句子').waitFor();
		assert.equal(await inCard('重試').count(), 0);
		await shoot(article, 'error-no-translation');
		await article.keyboard.press('Escape');
	});

	await step('the toolbar saves without opening the card', async () => {
		const release = await holdNextAnswer();
		await select('#second');
		await inToolbar('加入字典').click();
		await inToolbar('加入中…').waitFor();
		await release();
		await inToolbar('已加入').waitFor();
		await toolbar.getByRole('status').getByText('已加入').waitFor();
		assert.equal(await card.count(), 0);
		assert.equal(await selectedText(article), 'meticulous');
		await shoot(article, 'toolbar-saved');
		await article.mouse.click(10, 10);
		await toolbar.waitFor({ state: 'detached' });
	});

	await step('a failed toolbar save opens the card, and retrying saves', async () => {
		const repair = await breakAsset('dictionary.json');
		await select('#third');
		await toolbar.waitFor();
		for (const name of ['翻譯', '朗讀', '加入字典']) {
			await article.keyboard.press('Tab');
			assert(await inToolbar(name).evaluate((button) => button.matches(':focus-visible')), name);
		}
		await shoot(article, 'toolbar-focus');
		await article.keyboard.press('Enter');
		await card.getByText('離線翻譯沒有回應').waitFor();
		await repair();
		await inCard('重試').click();
		await inCard('已加入').waitFor();
		await article.keyboard.press('Escape');
	});

	await step('a late reply does not reach a newer card', async () => {
		const release = await holdNextAnswer();
		await select('#word');
		await inToolbar('翻譯').click();
		await card.getByText('翻譯中…').waitFor();
		await article.keyboard.press('Escape');
		await select('#corner');
		await inToolbar('翻譯').click();
		const translation = card.locator('.translation');
		await translation.getByText('朝生暮死的', { exact: true }).waitFor();
		await release();
		await article.waitForTimeout(200);
		assert.equal(await translation.innerText(), '朝生暮死的');
		await assertInViewport(card);
		await article.keyboard.press('Escape');
	});

	await step('text that is too long is explained and not sent', async () => {
		await closeOffscreen();
		await article.locator('#long').evaluate((paragraph) => {
			paragraph.textContent = 'word '.repeat(300);
		});
		await article.locator('#long').click({ clickCount: 3 });
		await inToolbar('翻譯').click();
		await card.getByText('太長了').waitFor();
		await assertInViewport(card);
		assert.equal(await inCard('重試').count(), 0);
		assert.equal(await isOffscreenOpen(), false);
		await article.keyboard.press('Escape');
		await article.locator('#long').evaluate((paragraph) => paragraph.replaceChildren());
	});

	await step('editable text and text without Latin letters are ignored', async () => {
		for (const id of ['#input', '#editor', '#chinese']) {
			await article.locator(id).dblclick({ position: { x: 20, y: 12 } });
			assert.notEqual(await selectedText(article), '', `${id} has a selection`);
			await article.waitForTimeout(100);
			assert.equal(await toolbar.count(), 0, `${id} shows no toolbar`);
		}
	});

	let review!: Page;
	await step('the card opens one review page and then reuses it', async () => {
		await select('#word');
		await inToolbar('加入字典').click();
		await inToolbar('已加入').waitFor();
		await inToolbar('翻譯').click();
		const opened = context.waitForEvent('page');
		await inCard('前往複習').click();
		review = await opened;
		await review.getByText('還有 3 個').waitFor();
		const pages = context.pages().length;
		await article.bringToFront();
		await inCard('前往複習').click();
		await review.waitForFunction(() => document.visibilityState === 'visible');
		assert.equal(context.pages().length, pages);
	});
	const problems: string[] = [];
	review.on('pageerror', (error) => problems.push(String(error)));
	review.on('console', (message) => {
		if (message.type() === 'error') problems.push(message.text());
	});

	await step('the question hides the meaning and the answer shows it', async () => {
		await review.getByRole('heading', { name: 'conduct' }).waitFor();
		assert.equal(await review.locator('mark').textContent(), 'conduct');
		assert.equal(
			await review.locator('.sentence').textContent(),
			'Two teams conduct research there every winter.',
		);
		assert.equal(await review.getByText('行為').count(), 0);
		const sentenceAt = await review.locator('mark').boundingBox();
		await shoot(review, 'review-question');

		await review.keyboard.press('Space');
		assert.equal(await review.locator('rt').textContent(), '行為');
		const wordBox = await review.locator('mark').boundingBox();
		const meaningBox = await review.locator('rt').boundingBox();
		assert(wordBox && meaningBox && sentenceAt);
		assert(meaningBox.y >= wordBox.y + wordBox.height - 4, 'the meaning is below the word');
		const centre = (box: { x: number; width: number }) => box.x + box.width / 2;
		assert(Math.abs(centre(wordBox) - centre(meaningBox)) < 2, 'the meaning is centred');
		assert(Math.abs(wordBox.y - sentenceAt.y) < 1, 'the word does not move');
		await shoot(review, 'review-answer');
		await review.emulateMedia({ colorScheme: 'dark' });
		await shoot(review, 'review-answer-dark');
		await review.emulateMedia({ colorScheme: 'light' });
	});

	await step('grading removes every word from the queue', async () => {
		await review.keyboard.press('3');
		await review.getByRole('heading', { name: 'meticulous' }).waitFor();
		assert.equal(await review.locator('rt').count(), 0);
		await review.getByRole('button', { name: '顯示答案' }).click();
		await review.getByRole('button', { name: '記得' }).click();
		await review.getByRole('heading', { name: 'reluctant' }).waitFor();
		assert.equal(await review.locator('.sentence').textContent(), 'A reluctant guard let us in.');
		await review.keyboard.press('Space');
		await review.keyboard.press('4');
		await review.getByText('目前沒有要複習的單字').waitFor();
		await review.reload();
		await review.getByText('目前沒有要複習的單字').waitFor();
	});

	await step('the dictionary searches, links, deletes and restores', async () => {
		await review.getByRole('button', { name: '字典' }).click();
		await review.getByText('字典裡有 3 個項目').waitFor();
		assert.equal(await review.getByRole('link').first().getAttribute('href'), articleUrl);
		await shoot(review, 'dictionary');

		await review.getByRole('searchbox').fill('行為');
		assert.deepEqual(await review.getByRole('heading', { level: 2 }).allTextContents(), [
			'conduct',
		]);
		await review.getByRole('searchbox').fill('zzz');
		await review.getByRole('button', { name: '清除搜尋' }).click();

		await review.getByRole('button', { name: '刪除「meticulous」' }).click();
		await review.getByText('字典裡有 2 個項目').waitFor();
		await review.getByRole('button', { name: '復原' }).click();
		await review.getByText('字典裡有 3 個項目').waitFor();
	});

	assert.deepEqual(problems, []);

	await step('the extension used no network', async () => {
		// Shows that the log would have a request made by the extension.
		const control = `${articleUrl}control`;
		await background.evaluate((url) => fetch(url, { mode: 'no-cors' }), control);
		await context.close();
		assert.deepEqual(await requestsFrom('chrome-extension://'), [control]);
		// Requests by the content script count as requests by the page.
		const byPage = await requestsFrom(articleUrl);
		assert.deepEqual(
			byPage.filter((url) => !url.startsWith(articleUrl)),
			[],
		);
	});
	console.log('All e2e steps passed');
} finally {
	await context.close();
	server.close();
	await rm(temporary, { recursive: true, force: true });
}

/** Every address that Chromium loaded over the network for this origin, workers included. */
async function requestsFrom(origin: string): Promise<string[]> {
	const { constants: names, events } = JSON.parse(await readFile(networkLog, 'utf8'));
	const started = names.logEventTypes.URL_REQUEST_START_JOB;
	return events
		.filter(
			({ type, params }: any) => type === started && `${params?.initiator}/`.startsWith(origin),
		)
		.map(({ params }: any) => params.url);
}

/** Records speech in the content script's world, so a run makes no sound. */
async function recordSpeech(page: Page): Promise<() => Promise<unknown[]>> {
	const devtools = await context.newCDPSession(page);
	let contextId = 0;
	devtools.on('Runtime.executionContextCreated', ({ context: created }) => {
		if (created.name !== 'tsbird') return;
		contextId = created.id;
		void devtools.send('Runtime.evaluate', {
			contextId,
			expression: `globalThis.spoken = [];
				speechSynthesis.speak = ({ text, voice }) =>
					spoken.push([text, voice.lang, voice.localService]);`,
		});
	});
	await devtools.send('Runtime.enable');
	return async () => {
		const { result } = await devtools.send('Runtime.evaluate', {
			contextId,
			expression: 'spoken',
			returnByValue: true,
		});
		return result.value;
	};
}

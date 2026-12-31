import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { constants } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';
import type { browser } from 'wxt/browser';

/** Exists where the script evaluates code in the extension. */
declare const chrome: typeof browser;

const here = import.meta.dirname;
const shotsDir = process.env.SHOTS_DIR;
/** `node e2e/run.ts words`, `pages`, `videos` or `engines` runs one part. The parts share nothing, so all can run at once. */
const parts = process.argv.slice(2);
const runs = (part: 'words' | 'pages' | 'videos' | 'engines') => parts.length === 0 || parts.includes(part);

const server = createServer(async (request, response) => {
	const isCss = request.url === '/hostile.css';
	response.setHeader('Content-Security-Policy', "default-src 'self'");
	response.setHeader('Content-Type', isCss ? 'text/css' : 'text/html');
	response.end(await readFile(path.join(here, isCss ? 'hostile.css' : 'article.html')));
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const articleUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

const temporary = await mkdtemp(path.join(tmpdir(), 'tsbird-e2e-'));
/** Stands in for Anthropic, so no test needs a key or sends anything away. */
const claude = await startClaude();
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
		`--host-resolver-rules=MAP api.anthropic.com:443 127.0.0.1:${claude.port}`,
		`--ignore-certificate-errors-spki-list=${claude.fingerprint}`,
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

/** A sentence that is still being explained opens it again once, so this waits until it stays closed. */
async function closeOffscreen() {
	while (await isOffscreenOpen()) {
		await background.evaluate(() => chrome.offscreen.closeDocument());
		await new Promise((resolve) => setTimeout(resolve, 150));
	}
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

/** Lets the engine fail for sentences, as when it stops. Returns how to repair it, which fails if nothing asked. */
async function breakExplanations(): Promise<() => Promise<void>> {
	await background.evaluate(() => {
		const { runtime } = chrome;
		const send = runtime.sendMessage;
		let failures = 0;
		runtime.sendMessage = async (message: any) => {
			if (message.type !== 'explainOffscreen') return Reflect.apply(send, runtime, [message]);
			failures++;
			return { ok: false, error: 'engine' };
		};
		Object.assign(globalThis, {
			repairExplanations: () => {
				runtime.sendMessage = send;
				return failures;
			},
		});
	});
	return async () => {
		const failures = await background.evaluate(() => (globalThis as any).repairExplanations());
		assert(failures > 0, 'the engine was asked while it was broken');
	};
}

/** A script in the page can wait forever, and Playwright's own timeouts do not cover that. */
const STEP_MS = 20_000;

async function step(name: string, run: () => Promise<void>) {
	const startedAt = performance.now();
	let timer: NodeJS.Timeout | undefined;
	const late = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(new Error(`"${name}" did not finish in time`)), STEP_MS);
	});
	try {
		await Promise.race([run(), late]);
	} catch (error) {
		const page = context.pages().at(-1);
		if (page) await shoot(page, 'failure').catch(() => {});
		throw error;
	} finally {
		clearTimeout(timer);
	}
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

const setPreferences = (values: Record<string, boolean>) =>
	background.evaluate((stored) => chrome.storage.local.set(stored), values);

/** Chinese, but not the text that stands in for it while the model works. */
const TRANSLATED = /^(?!翻譯例句中).*\p{Script=Han}{2}/u;
const selectedText = (page: Page) => page.evaluate(() => String(getSelection()));

try {
	const article = await context.newPage();
	const spoken = await recordSpeech(article);
	await article.goto(articleUrl);

	const toolbar = article.getByRole('group', { name: 'tsbird' });
	const card = article.getByRole('dialog', { name: '翻譯' });
	const inToolbar = (name: string) => toolbar.getByRole('button', { name, exact: true });
	const inCard = (name: string) => card.getByRole('button', { name });
	const select = (id: string) => article.locator(id).dblclick();

	const problems: string[] = [];

	if (runs('words')) {
	await step('by default a click does nothing and a translation appears under the word', async () => {
		await article.locator('#word').click();
		await article.waitForTimeout(400);
		assert.equal(await card.count(), 0);
		assert.equal(await toolbar.count(), 0);

		await select('#word');
		await inToolbar('翻譯').click();
		const label = article.getByRole('button', { name: '進行', exact: true });
		await label.waitFor();
		assert.equal(await card.count(), 0);
		const word = await article.locator('#word').boundingBox();
		const box = await label.boundingBox();
		assert(word && box && box.y >= word.y + word.height);
		await shoot(article, 'annotation');
		await label.click();
		await card.waitFor();
		await card.locator('.example .muted').getByText(TRANSLATED).waitFor();
		await article.keyboard.press('Escape');
	});

	await step('Alt and a click translate a word, also inside a link', async () => {
		await article.locator('#linked').click({ modifiers: ['Alt'] });
		await article.getByRole('button', { name: '圖書館', exact: true }).waitFor();
		assert.equal(article.url(), articleUrl);
		await article.keyboard.press('Escape');
	});

	await step('a translation stays above its word until it is removed', async () => {
		const pins = article.locator('tsbird-words .label');
		const lookedUp = () =>
			article.evaluate(() => [...CSS.highlights.get('tsbird-looked-up')!].map(String));
		const label = article.getByRole('button', { name: '圖書館', exact: true });
		// The first step left its word, because it only closed the card.
		assert.deepEqual(await lookedUp(), ['conduct']);
		await article.locator('#linked').click({ modifiers: ['Alt'] });
		await label.waitFor();
		await article.mouse.click(700, 10);
		await label.waitFor({ state: 'detached' });
		await pins.getByText('圖書館', { exact: true }).waitFor();
		await select('#second');
		await inToolbar('翻譯').click();
		await article.getByRole('button', { name: '移除譯文' }).waitFor();
		await shoot(article, 'pinned');
		await article.mouse.click(700, 10);
		await pins.nth(2).waitFor();
		assert.deepEqual((await lookedUp()).toSorted(), ['conduct', 'library', 'meticulous']);
		await shoot(article, 'pinned-all');

		const [word, above] = [
			await article.locator('#linked').boundingBox(),
			await pins.getByText('圖書館', { exact: true }).boundingBox(),
		];
		assert(word && above && above.y < word.y && above.x < word.x + word.width);

		await pins.getByText('圖書館', { exact: true }).click();
		await article.getByRole('button', { name: '移除譯文' }).click();
		await label.waitFor({ state: 'detached' });
		await article.waitForTimeout(100);
		assert.deepEqual((await lookedUp()).toSorted(), ['conduct', 'meticulous']);
	});
	await setPreferences({ inlineTranslation: false });

	await step('selecting a word shows the toolbar and starts nothing', async () => {
		await closeOffscreen();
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
		await card.locator('.translation').getByText('進行', { exact: true }).waitFor();
		assert.match(await card.locator('.senses').innerText(), /及物動詞\s+.*(指揮|實施)/);
		assert.match(await card.locator('.card-body > .muted').innerText(), /^\/.+\/$/);
		assert.equal(await card.locator('.example b').innerText(), 'conduct');
		await card.locator('.example .muted').getByText(TRANSLATED).waitFor();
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
		await card.getByText('run 的變化形').waitFor();
		await article.keyboard.press('Escape');
	});

	await step('a single click translates a word directly when it is turned on', async () => {
		await setPreferences({ clickToTranslate: true });
		await article.locator('#word').click();
		await card.locator('.translation').getByText('進行', { exact: true }).waitFor();
		assert.equal(await selectedText(article), '');
		assert.equal(await toolbar.count(), 0);
		await article.keyboard.press('Escape');
		await card.waitFor({ state: 'detached' });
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

	let repairExplanations!: () => Promise<void>;
	await step('the toolbar saves without opening the card', async () => {
		repairExplanations = await breakExplanations();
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

	await step('a sentence is translated later when the engine failed during the save', async () => {
		const page = await context.newPage();
		await page.goto(new URL('/review.html#dictionary', background.url()).href);
		const row = page.getByRole('row').filter({ hasText: 'meticulous' });
		await row.waitFor();
		assert.equal(await row.getByText(/檔案/).count(), 0);
		await repairExplanations();
		await row.getByText(/檔案/).waitFor();
		await page.close();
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

	await step('a saved word gets the translation of its sentence', async () => {
		const page = await context.newPage();
		await page.goto(new URL('/review.html#dictionary', background.url()).href);
		assert.equal(await background.evaluate(() => chrome.action.getBadgeText({})), '3');
		const row = page.getByRole('row').filter({ hasText: 'meticulous' });
		await row.getByText(/檔案/).waitFor();
		await page.getByRole('row').filter({ hasText: 'reluctant' }).getByText(/我們進/).waitFor();
		await page.close();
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
	await step('a saved word stays marked with its meaning until it is learned', async () => {
		const labels = article.locator('tsbird-words .label');
		const marked = () =>
			article.evaluate(() =>
				['1', '2', '3'].flatMap((level) =>
					[...(CSS.highlights.get(`tsbird-level-${level}`) ?? [])].map(String),
				),
			);
		await article.evaluate(() => {
			const added = document.createElement('p');
			added.id = 'again';
			added.style.width = '320px';
			added.textContent =
				'She conducted the survey, and he conducts another one. A reluctant crowd saw how they conduct it.';
			document.querySelector('h1')!.after(added);
		});
		await labels.nth(5).waitFor();
		assert.deepEqual((await marked()).toSorted(), [
			'conduct',
			'conduct',
			'conducted',
			'conducts',
			'meticulous',
			'reluctant',
			'reluctant',
		]);
		await shoot(article, 'marks');
		await article.emulateMedia({ colorScheme: 'dark' });
		await article.emulateMedia({ colorScheme: 'light' });

		const label = await labels.first().boundingBox();
		const word = await article.evaluate(() => {
			const range = document.createRange();
			range.setStart(document.querySelector('#again')!.firstChild!, 4);
			range.setEnd(range.startContainer, 13);
			const { top, left, right } = range.getBoundingClientRect();
			return { top, left, right };
		});
		assert(label && label.y < word.top && label.y + label.height < word.top + 6, 'above the word');
		assert(label.x < word.right && label.x + label.width > word.left);

		await labels.first().click();
		await card.getByText('學習中').waitFor();
		await shoot(article, 'marks-card');
		await inCard('我學會了').click();
		await card.getByText('已學會').waitFor();
		await article.waitForFunction(
			() => [...(CSS.highlights.get('tsbird-level-1') ?? [])].length === 3,
		);
		assert.deepEqual((await marked()).toSorted(), ['meticulous', 'reluctant', 'reluctant']);
		await inCard('繼續學').click();
		await labels.nth(5).waitFor();
		await article.keyboard.press('Escape');

		await setPreferences({ markWords: false });
		await labels.first().waitFor({ state: 'detached' });
		assert.deepEqual(await marked(), []);
		assert.equal(await article.locator('#again').evaluate((block: HTMLElement) => block.style.lineHeight), '');
		await article.locator('#again').evaluate((block) => block.remove());
		await setPreferences({ markWords: true });
	});

	await step('the card opens one review page and then reuses it', async () => {
		await select('#word');
		await inToolbar('已在字典，加入這個例句').click();
		await inToolbar('已加入').waitFor();
		await inToolbar('翻譯').click();
		const opened = context.waitForEvent('page');
		await inCard('前往複習').click();
		review = await opened;
		await review.getByText('還有 3 個').waitFor();
		await review.getByRole('link', { name: '複習 3' }).waitFor();
		assert.equal(new URL(review.url()).hash, '#review');
		const pages = context.pages().length;
		await article.bringToFront();
		await inCard('前往複習').click();
		await review.waitForFunction(() => document.visibilityState === 'visible');
		assert.equal(context.pages().length, pages);
	});
	review.on('pageerror', (error) => problems.push(String(error)));
	review.on('console', (message) => {
		if (message.type() === 'error') problems.push(message.text());
	});

	await step('the question hides the meaning and the answer shows it', async () => {
		await review.getByRole('button', { name: '翻卡' }).click();
		await review.getByRole('heading', { name: 'conduct' }).waitFor();
		assert.equal(await review.locator('mark').textContent(), 'conduct');
		assert.equal(
			await review.locator('.sentence').textContent(),
			'Two teams conduct research there every winter.',
		);
		assert.equal(await review.locator('.flashcard').getByText('進行').count(), 0);
		const sentenceAt = await review.locator('mark').boundingBox();
		await shoot(review, 'review-question');

		await review.keyboard.press('Space');
		assert.equal(await review.locator('rt').textContent(), '進行');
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

	await step('a wrong answer in the quiz brings the word back and a right one does not', async () => {
		await review.getByRole('button', { name: '測驗' }).click();
		const options = review.getByRole('group', { name: '選出正確的意思' }).getByRole('button');
		assert.equal(await options.count(), 4);
		await shoot(review, 'quiz-question');
		await options.filter({ hasNotText: '進行' }).first().click();
		await review.getByText('還不熟').waitFor();
		assert.match(await options.filter({ hasText: '正確答案' }).innerText(), /進行/);
		await shoot(review, 'quiz-wrong');
		// The word is still shown although it is no longer due.
		await review.getByRole('heading', { name: 'conduct' }).waitFor();
		await review.keyboard.press('Space');
		await review.getByRole('heading', { name: 'meticulous' }).waitFor();

		await review.getByRole('button', { name: '翻卡' }).click();
		const grade = await review.evaluate(async () => {
			const open = indexedDB.open('tsbird');
			await new Promise((resolve) => (open.onsuccess = resolve));
			const store = open.result.transaction('reviews').objectStore('reviews').getAll();
			await new Promise((resolve) => (store.onsuccess = resolve));
			open.result.close();
			return store.result.map(({ wordId, log }) => [wordId, log.rating]);
		});
		assert.deepEqual(grade, [['conduct', 1]]);
	});

	await step('grading removes every word from the queue', async () => {
		assert.equal(await review.locator('rt').count(), 0);
		await review.getByRole('button', { name: '顯示答案' }).click();
		await review.getByRole('button', { name: '記得' }).click();
		await review.getByRole('heading', { name: 'reluctant' }).waitFor();
		await review.getByRole('button', { name: '測驗' }).click();
		await review.getByRole('button', { name: '不情願的' }).click();
		await review.getByText('答對了').waitFor();
		assert.equal(await review.locator('rt').textContent(), '不情願的');
		await review.keyboard.press('Space');
		await review.getByText('目前沒有要複習的單字').waitFor();
		await review.reload();
		await review.getByText('目前沒有要複習的單字').waitFor();
	});

	await step('the dictionary searches, links, deletes and restores', async () => {
		await review.getByRole('link', { name: '字典', exact: true }).click();
		await review.getByText('3 個項目').waitFor();
		await review.getByRole('button', { name: 'conduct', exact: true }).click();
		await review.getByLabel('中文意思').fill('執行');
		await review.getByRole('button', { name: '儲存意思' }).click();
		await review.getByText('已儲存，測驗也會用這個意思').waitFor();
		const source = review.getByRole('link', { name: 'A walk in the old library' });
		assert.equal(await source.getAttribute('href'), articleUrl);
		await shoot(review, 'dictionary');

		await review.getByRole('button', { name: '我學會了' }).click();
		await review.getByRole('button', { name: '已學會 1' }).click();
		assert.deepEqual(await review.getByRole('rowheader').allTextContents(), ['conduct']);
		await shoot(review, 'dictionary-learned');
		// The open web page follows a change that was made here.
		await article.waitForFunction(
			() => ![...(CSS.highlights.get('tsbird-level-2') ?? [])].map(String).includes('conduct') &&
				![...(CSS.highlights.get('tsbird-level-1') ?? [])].map(String).includes('conduct'),
		);
		await review.getByRole('button', { name: '繼續學' }).click();
		await review.getByRole('button', { name: '全部 3' }).click();

		await review.getByRole('searchbox').fill('執行');
		assert.deepEqual(await review.getByRole('rowheader').allTextContents(), ['conduct']);
		await review.getByRole('searchbox').fill('zzz');
		await review.getByRole('button', { name: '清除搜尋' }).click();

		await review.getByRole('button', { name: '刪除「meticulous」' }).click();
		await review.getByText('2 個項目').waitFor();
		await review.getByRole('button', { name: '復原' }).click();
		await review.getByText('3 個項目').waitFor();
	});

	await step('the side panel changes how marked words look, in open pages too', async () => {
		const panel = await context.newPage();
		await panel.setViewportSize({ width: 360, height: 800 });
		await panel.goto(new URL('/sidepanel.html', background.url()).href);
		await panel.locator('.words li').first().waitFor();
		await shoot(panel, 'panel-words');
		await panel.getByRole('button', { name: '樣式' }).click();
		await shoot(panel, 'panel-style');

		const labels = article.locator('tsbird-words .label');
		const rules = () =>
			article.evaluate(() =>
				document.adoptedStyleSheets.flatMap((sheet) => [...sheet.cssRules].map(({ cssText }) => cssText)).join(),
			);
		await labels.first().waitFor();
		const before = parseFloat(await labels.first().evaluate((label) => label.style.fontSize));
		const wordStyle = panel.getByRole('group', { name: '字典單字的樣式' });
		await wordStyle.getByRole('button', { name: '波浪線' }).click();
		await wordStyle.getByRole('button', { name: '粉紅色' }).click();
		await panel.getByLabel('網頁上的中文大小').fill('150');
		await article.waitForFunction((size) => {
			const label = document.querySelector('tsbird-words')?.shadowRoot?.querySelector<HTMLElement>('.label');
			return label && parseFloat(label.style.fontSize) > size * 1.4;
		}, before);
		assert.match(await rules(), /wavy/);
		await panel.getByLabel('英文字幕大小').fill('130');
		await panel.evaluate(() => scrollTo(0, 0));
		await shoot(panel, 'panel-style-changed');
		await article.bringToFront();
		await shoot(article, 'marks-wavy');

		await panel.getByRole('button', { name: '滑過才顯示' }).click();
		await labels.first().waitFor({ state: 'detached' });
		await article.locator('#second').hover();
		await labels.first().waitFor();
		await shoot(article, 'marks-hover');
		await article.mouse.move(900, 600);
		await labels.first().waitFor({ state: 'detached' });

		await panel.getByRole('button', { name: '恢復預設樣式和字幕位置' }).click();
		await labels.first().waitFor();
		assert.doesNotMatch(await rules(), /wavy/);
		await panel.getByRole('button', { name: '設定' }).click();
		await panel.getByLabel('單擊英文單字就翻譯').waitFor();
		await shoot(panel, 'panel-settings');
		await panel.close();
	});

	await step('translation preferences persist and update open pages', async () => {
		await review.getByRole('link', { name: '設定' }).click();
		await review.getByLabel('單擊英文單字就翻譯').uncheck();
		await review.getByLabel('選取文字時顯示工具列').uncheck();
		await review.locator('.setting input:disabled').first().waitFor({ state: 'detached' });
		await review.reload();
		await review.getByRole('link', { name: '設定' }).click();
		await review.getByRole('heading', { name: '設定', exact: true }).waitFor();
		assert.equal(await review.getByLabel('單擊英文單字就翻譯').isChecked(), false);
		assert.equal(await review.getByLabel('選取文字時顯示工具列').isChecked(), false);

		await article.locator('#word').click();
		await article.waitForTimeout(400);
		assert.equal(await card.count(), 0);
		await select('#word');
		await article.waitForTimeout(100);
		assert.equal(await toolbar.count(), 0);

		await review.getByLabel('單擊英文單字就翻譯').check();
		await article.evaluate(() => {
			const word = document.querySelector<HTMLElement>('#word')!;
			word.parentElement!.style.marginTop = '290px';
			getSelection()?.removeAllRanges();
		});
		await article.locator('#word').click();
		await card.locator('.translation').getByText('進行', { exact: true }).waitFor();
		const word = await article.locator('#word').boundingBox();
		const box = await card.boundingBox();
		assert(word && box && box.y + box.height <= word.y, 'a card fits above the word');
	});

	await step('website allow and block rules update open pages', async () => {
		const mode = review.getByLabel('網站規則');
		const sites = review.getByLabel('網站清單');
		const save = async () => {
			await review.getByRole('button', { name: '儲存網站規則' }).click();
			await review.getByText('網站規則已儲存').waitFor();
		};
		await review.getByLabel('選取文字時顯示工具列').check();
		await mode.selectOption('allow');
		await sites.fill('example.com');
		await save();
		await card.waitFor({ state: 'detached' });
		await select('#word');
		await article.waitForTimeout(400);
		assert.equal(await toolbar.count(), 0);
		assert.equal(await card.count(), 0);

		await sites.fill(`${articleUrl}article`);
		await save();
		assert.equal(await sites.inputValue(), new URL(articleUrl).hostname);
		await select('#word');
		await toolbar.waitFor();

		await mode.selectOption('block');
		await save();
		await toolbar.waitFor({ state: 'detached' });
		await article.locator('#word').click();
		await article.waitForTimeout(400);
		assert.equal(await card.count(), 0);
		await review.reload();
		await review.getByRole('link', { name: '設定' }).click();
		assert.equal(await mode.inputValue(), 'block');
		assert.equal(await sites.inputValue(), new URL(articleUrl).hostname);
	});

	await step('a site switch can override the list and show a compact translation', async () => {
		const host = new URL(articleUrl).hostname;
		await background.evaluate(async (hostname) => {
			await chrome.storage.local.set({
				siteRules: { mode: 'block', hosts: [hostname], overrides: { [hostname]: true } },
			});
		}, host);
		await review.getByLabel('在原文下方顯示行間譯文').check();
		await article.evaluate(() => getSelection()?.removeAllRanges());
		await article.locator('#word').click();
		const translation = article.getByRole('button', { name: '進行', exact: true });
		await translation.waitFor();
		const word = await article.locator('#word').boundingBox();
		const label = await translation.boundingBox();
		assert(word && label && label.y >= word.y + word.height);
		await translation.click();
		await card.locator('.translation').getByText('進行', { exact: true }).waitFor();
		await review.getByRole('button', { name: `恢復 ${host} 的清單規則` }).click();
		await card.waitFor({ state: 'detached' });
	});

	await setPreferences({ clickToTranslate: false });
	await background.evaluate(() => chrome.storage.local.remove('siteRules'));
	}

	if (runs('pages')) {

	const popupFor = async (page: Page) => {
		await page.bringToFront();
		const tab = await background.evaluate(async () => {
			const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
			return { id: active!.id };
		});
		const popup = await context.newPage();
		await popup.setViewportSize({ width: 320, height: 460 });
		// A real popup is not a tab, so the tab below it stays the active one.
		await popup.addInitScript(
			({ id, url }) => {
				chrome.tabs.query = (async () => [{ id, url }]) as unknown as typeof chrome.tabs.query;
				window.close = () => {};
			},
			{ id: tab.id, url: page.url() },
		);
		await popup.goto(new URL('/popup.html', background.url()).href);
		return popup;
	};

	await step('the popup translates the whole page and restores it', async () => {
		const popup = await popupFor(article);
		await popup.getByRole('button', { name: '翻譯這一頁' }).waitFor();
		await shoot(popup, 'popup');
		await popup.emulateMedia({ colorScheme: 'dark' });
		await shoot(popup, 'popup-dark');
		await popup.getByRole('button', { name: '側邊欄' }).click();
		await popup.waitForFunction(
			async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL' as any] })).length === 1,
		);
		await popup.getByRole('button', { name: '翻譯這一頁' }).click();
		await popup.getByRole('button', { name: '恢復原文' }).waitFor();
		await article.bringToFront();
		const done = article.locator('tsbird-translation[data-state="done"]');
		await article.locator('#sentence tsbird-translation[data-state="done"]').waitFor();
		assert.match(await article.locator('#sentence tsbird-translation span').innerText(), /最高法院/);
		await article.waitForFunction(
			() => !document.querySelector('tsbird-translation[data-state="pending"]'),
		);
		assert((await done.count()) >= 4);
		assert.equal(await article.locator('#editor tsbird-translation').count(), 0);
		await shoot(article, 'page-translation');

		const panel = await context.newPage();
		await panel.setViewportSize({ width: 360, height: 1500 });
		await panel.goto(new URL('/sidepanel.html', background.url()).href);
		await panel.getByRole('button', { name: '樣式' }).click();
		const pageStyle = panel.getByRole('group', { name: '整頁翻譯的樣式' });
		const styleOf = () =>
			article.locator('#sentence tsbird-translation span').evaluate((text) => {
				const { color, opacity, fontSize, borderTopWidth, textDecorationLine } = getComputedStyle(text);
				return { color, opacity, fontSize: parseFloat(fontSize), borderTopWidth, textDecorationLine };
			});
		const original = await article.locator('#sentence').evaluate((text) => getComputedStyle(text).color);
		const before = await styleOf();
		assert.notEqual(before.color, original);
		await pageStyle.getByRole('button', { name: '外框' }).click();
		await pageStyle.getByRole('button', { name: '灰色' }).click();
		await pageStyle.getByLabel('不透明度').fill('60');
		await pageStyle.getByLabel('譯文大小').fill('72');
		await article.waitForFunction(
			(size) => {
				const text = document.querySelector('#sentence tsbird-translation')!.shadowRoot!.querySelector('span')!;
				return parseFloat(getComputedStyle(text).fontSize) < size * 0.8;
			},
			before.fontSize,
		);
		const boxed = await styleOf();
		assert.equal(boxed.borderTopWidth, '1px');
		assert.equal(boxed.opacity, '0.6');
		assert.notEqual(boxed.color, before.color);
		await shoot(panel, 'panel-translation-style');
		await shoot(article, 'page-translation-boxed');
		for (const [name, shot] of [
			['底線', 'underline'],
			['底色', 'highlight'],
			['左側線', 'bar'],
		] as const) {
			await pageStyle.getByRole('button', { name }).click();
			await article.waitForTimeout(200);
			await shoot(article, `page-translation-${shot}`);
		}
		await pageStyle.getByRole('button', { name: '跟原文一樣' }).click();
		await panel.getByRole('button', { name: '恢復預設樣式和字幕位置' }).click();
		await article.waitForTimeout(200);
		assert.deepEqual(await styleOf(), before);
		await panel.close();

		// Text that the page adds later is translated as well.
		await article.evaluate(() => {
			const added = document.createElement('p');
			added.id = 'added';
			added.textContent = 'The guard closed the door behind them.';
			document.querySelector('h1')!.after(added);
		});
		await article.locator('#added tsbird-translation[data-state="done"]').waitFor();

		await popup.bringToFront();
		await popup.getByRole('button', { name: '恢復原文' }).click();
		await popup.getByRole('button', { name: '翻譯這一頁' }).waitFor();
		assert.equal(await article.locator('tsbird-translation').count(), 0);
		await popup.close();
	});

	await step('the toolbar translates one paragraph', async () => {
		await article.bringToFront();
		await select('#second');
		await inToolbar('翻譯整段').click();
		const translated = article.locator('tsbird-translation[data-state="done"]');
		await translated.waitFor();
		assert.equal(await translated.count(), 1);
		await select('#second');
		await inToolbar('翻譯整段').click();
		await translated.waitFor({ state: 'detached' });
	});

	}

	if (runs('videos')) {
	for (const { name, url, body } of [
		{
			name: 'Netflix',
			url: 'https://www.netflix.com/watch/1',
			body: `<div class="player-timedtext" style="position: absolute; bottom: 80px; width: 100%">
				<div class="player-timedtext-text-container"><span>Superior agility.</span></div></div>
				<div data-uia="controls-standard"><button style="position: absolute; right: 100px; bottom: 30px;
				width: 44px; height: 44px"></button><button style="position: absolute; right: 20px;
				bottom: 30px; width: 44px; height: 44px"></button></div>`,
		},
		{
			name: 'YouTube',
			url: 'https://www.youtube.com/watch?v=1',
			body: `<div class="ytp-caption-window-container"
				style="position: absolute; bottom: 80px; width: 100%">
				<span class="ytp-caption-segment">Superior agility.</span></div>
				<div class="ytp-right-controls" style="position: absolute; right: 12px; bottom: 0;
				width: 200px; height: 48px; background: #333"></div>`,
		},
	]) {
		await step(`${name} captions stay in place, explain a word and show Chinese`, async () => {
			const video = await context.newPage();
			await video.route(url, (route) =>
				route.fulfill({
					contentType: 'text/html',
					body: `<!doctype html><html lang="en"><body style="margin: 0"><div id="player"
						style="position: relative; height: 640px; background: black; color: white;
						font: 32px sans-serif; text-align: center">
						<video style="position: absolute; inset: 0; width: 100%; height: 100%"></video>
						${body}<div id="cover" style="position: absolute; inset: 0"></div></div></html>`,
				}),
			);
			await video.goto(url);
			const devtools = await context.newCDPSession(video);
			const evaluate = async (expression: string) =>
				(
					await devtools.send('Runtime.evaluate', {
						expression,
						returnByValue: true,
						awaitPromise: true,
						userGesture: true,
					})
				).result.value;
			await evaluate(`(async () => {
				globalThis.player = document.querySelector('video');
				const canvas = document.createElement('canvas');
				const paint = canvas.getContext('2d');
				// A stream without new frames never starts to play.
				setInterval(() => paint.fillRect(0, 0, 9, 9), 50);
				player.srcObject = canvas.captureStream();
				player.muted = true;
				// Real players do this, so a click on the card must not get here.
				document.querySelector('#player').onclick = () =>
					player.paused ? player.play() : player.pause();
				await player.play();
			})()`);
			const own = video.locator('.player-timedtext-text-container, .ytp-caption-segment');
			const caption = video.locator('tsbird-subtitles .caption');
			const original = caption.locator('.original');
			const word = original.locator('.word', { hasText: 'Superior' });
			const lookUp = () => word.click();
			const boxOf = async (target: Locator) => {
				const box = await target.boundingBox();
				assert(box);
				return box;
			};
			const wordCard = video.getByRole('dialog', { name: '翻譯' });

			await word.waitFor();
			assert.equal(await own.evaluate((line) => getComputedStyle(line).opacity), '0');
			const resting = await boxOf(original);
			for (const bottom of ['20px', '300px']) {
				await own.evaluate((line, to) => (line.parentElement!.style.bottom = to), bottom);
				await video.waitForTimeout(200);
				assert.deepEqual(await boxOf(original), resting, 'the captions do not follow the player');
			}

			await lookUp();
			await wordCard.locator('.translation').waitFor();
			await video.waitForTimeout(100);
			assert.equal(await wordCard.count(), 1, 'the card stays open');
			assert.equal(await evaluate('player.paused'), true);
			await wordCard.locator('.example .muted').getByText(TRANSLATED).waitFor();
			// The dictionary's first meaning is a noun, 長者. This sentence needs the adjective.
			await wordCard.locator('.translation').getByText('卓越', { exact: true }).waitFor();
			await shoot(video, `subtitles-${name.toLowerCase()}`);
			await wordCard.getByRole('button', { name: '關閉' }).click();
			await wordCard.waitFor({ state: 'detached' });
			await video.waitForFunction(() => !document.querySelector('video')!.paused);

			await evaluate(`document.querySelector('#player').requestFullscreen()`);
			await video.waitForFunction(() => document.fullscreenElement !== null);
			await video.waitForTimeout(300);
			await lookUp();
			await wordCard.locator('.translation').waitFor();
			const onTop = await wordCard.evaluate((element) => {
				const { x, y } = element.getBoundingClientRect();
				const root = element.getRootNode() as ShadowRoot;
				return document.elementFromPoint(x + 30, y + 30) === root.host;
			});
			assert(onTop, 'the card is above the fullscreen player');
			// The second player finds the word that the first one saved.
			const add = name === 'Netflix' ? '加入字典' : '加入這個例句';
			await wordCard.getByRole('button', { name: add }).click();
			await wordCard.getByRole('button', { name: '已加入' }).waitFor();
			assert.equal(await evaluate('player.paused'), true);
			await video.keyboard.press('Escape');
			await evaluate('document.fullscreenElement && document.exitFullscreen()');
			await video.waitForFunction(() => document.fullscreenElement === null);

			await original.locator('mark[data-level="1"]', { hasText: 'Superior' }).waitFor();
			assert.equal(await video.locator('tsbird-words .label').count(), 0, 'captions have no labels');
			const chinese = caption.locator('.chinese');
			assert.equal(await chinese.isVisible(), false);
			await video.mouse.move(20, 20);
			const opener = video.getByRole('button', { name: 'tsbird 字幕選單' });
			await opener.click();
			await video.getByRole('switch', { name: '中文字幕' }).click();
			await chinese.getByText(/\p{Script=Han}{2}/u).waitFor();
			const line = await boxOf(original);
			const moved = line.y + line.height - (resting.y + resting.height);
			assert(Math.abs(moved) < 0.05, `the English does not move, but did by ${moved}`);
			await assertInViewport(video.getByRole('group', { name: 'tsbird 字幕' }));
			await shoot(video, `subtitles-menu-${name.toLowerCase()}`);

			const fontOf = (target: Locator) =>
				target.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
			const [english, small] = [await fontOf(original), await fontOf(chinese)];
			await video.getByRole('button', { name: '放大英文大小' }).click();
			await video.getByRole('button', { name: '放大英文大小' }).click();
			await video.getByRole('button', { name: '縮小中文大小' }).click();
			assert.equal(Math.round((await fontOf(original)) / english * 100), 120);
			assert.equal(Math.round((await fontOf(chinese)) / small * 100), 90);
			await video.keyboard.press('Escape');
			await video.getByRole('group', { name: 'tsbird 字幕' }).waitFor({ state: 'hidden' });

			// From a word on purpose: a drag must not look it up, and must not reach the player.
			const from = await boxOf(word);
			const before = await boxOf(caption);
			await video.mouse.move(from.x + 10, from.y + 10);
			await video.mouse.down();
			await video.mouse.move(from.x - 90, from.y - 200, { steps: 5 });
			await video.mouse.up();
			await video.waitForTimeout(200);
			const dragged = await boxOf(caption);
			assert(Math.abs(dragged.x - before.x + 100) <= 1 && Math.abs(dragged.y - before.y + 210) <= 1);
			assert.equal(await wordCard.count(), 0);
			assert.equal(await evaluate('player.paused'), false);
			await shoot(video, `subtitles-dragged-${name.toLowerCase()}`);

			await video.reload();
			await caption.locator('.chinese').getByText(/\p{Script=Han}{2}/u).waitFor();
			const reloaded = await boxOf(caption);
			assert(Math.abs(reloaded.x - dragged.x) <= 1 && Math.abs(reloaded.y - dragged.y) <= 1);
			await video.mouse.move(30, 30);
			await opener.click();
			await video.getByRole('button', { name: '放回原位' }).click();
			await video.waitForTimeout(100);
			const back = await boxOf(caption);
			assert(Math.abs(back.x - before.x) <= 1 && Math.abs(back.y - before.y) <= 1);

			const say = (text: string) => own.evaluate((line, text) => (line.textContent = text), text);
			await say('這些我們也是說他的是成癮行為');
			await caption.waitFor({ state: 'hidden' });
			assert.equal(await own.evaluate((element) => getComputedStyle(element).opacity), '1');
			await video.getByText('現在的字幕已經是中文').waitFor();
			assert.equal(await video.getByRole('button', { name: '縮小中文大小' }).count(), 0);
			await shoot(video, `subtitles-chinese-${name.toLowerCase()}`);
			await say('Superior agility.');
			await caption.waitFor();
			await video.getByRole('button', { name: '縮小中文大小' }).waitFor();

			await video.getByRole('switch', { name: '點單字查意思' }).click();
			await video.getByRole('switch', { name: '中文字幕' }).click();
			await caption.waitFor({ state: 'hidden' });
			assert.equal(await own.evaluate((element) => getComputedStyle(element).opacity), '1');
			await video.getByRole('switch', { name: '點單字查意思' }).click();
			await caption.waitFor();
			await own.evaluate((element) => element.remove());
			await caption.waitFor({ state: 'hidden' });
			await background.evaluate(() => chrome.storage.local.remove('subtitleLayout'));
			await setPreferences({ bilingualSubtitles: false });
			await video.close();
		});
	}

	}

	if (runs('engines')) {
	await step("without Chrome's languages the packaged model still answers", async () => {
		await background.evaluate(() => chrome.storage.local.set({ engine: 'chrome' }));
		await article.bringToFront();
		await select('#second');
		await inToolbar('翻譯整段').click();
		const translated = article.locator('tsbird-translation[data-state="done"]');
		await translated.waitFor();
		assert.match(await translated.locator('span').innerText(), /\p{Script=Han}{4}/u);
		await select('#second');
		await inToolbar('翻譯整段').click();
		await background.evaluate(() => chrome.storage.local.remove('engine'));
		assert.equal(claude.requests.length, 0);
	});

	await step('Claude is used only after a key was accepted, and failures say what to do', async () => {
		const settings = await context.newPage();
		await settings.goto(new URL('/review.html#settings', background.url()).href);
		await settings.getByLabel('Claude（Haiku 5.5）').check();
		const key = settings.getByLabel('Claude API 金鑰');
		await shoot(settings, 'engine-key');
		const check = settings.getByRole('button', { name: '檢查並使用 Claude' });
		await key.fill('wrong');
		await check.click();
		await settings.getByText('Claude 不接受這組金鑰').waitFor();
		assert.equal(await background.evaluate(async () => (await chrome.storage.local.get('engine')).engine), undefined);
		await key.fill(claude.key);
		await check.click();
		await settings.getByText(`結尾 ${claude.key.slice(-4)}`).waitFor();
		await shoot(settings, 'engine-claude');
		const stored = await background.evaluate(() => chrome.storage.local.get(null));
		assert.equal(stored.engine, 'claude');
		assert(!JSON.stringify(stored).includes(claude.key), 'pages could read the key');

		await article.bringToFront();
		await select('#second');
		await inToolbar('翻譯').click();
		await article.getByRole('button', { name: '一絲不苟的' }).waitFor();
		await article.keyboard.press('Escape');

		claude.failWith(429);
		await select('#sentence');
		await inToolbar('翻譯整段').click();
		const failed = article.locator('#sentence tsbird-translation[data-state="failed"] button');
		await failed.getByText('用量到了上限').waitFor();
		claude.failWith(null);
		await failed.click();
		await article.locator('#sentence tsbird-translation').getByText('Claude 的翻譯').waitFor();
		const asked = claude.requests.at(-1);
		assert.equal(asked.model, 'claude-haiku-5-5');
		assert.match(asked.messages[0].content, /A walk in the old library.*struck down/s);

		await settings.bringToFront();
		await settings.getByRole('button', { name: '刪除金鑰' }).click();
		await settings.getByText('已儲存金鑰').waitFor({ state: 'detached' });
		assert.equal(await settings.getByLabel('內建離線模型').isChecked(), true);
		await settings.close();
	});
	}

	assert.deepEqual(problems, []);

	await step('the extension used no network, and open pages keep working after its reload', async () => {
		// Shows that the log would have a request made by the extension.
		const control = `${articleUrl}control`;
		await background.evaluate((url) => fetch(url, { mode: 'no-cors' }), control);
		await reloadUnderOpenPage();
		await context.close();
		const sent = await requestsFrom('chrome-extension://');
		assert.deepEqual(
			sent.filter((url) => !(runs('engines') && url.startsWith('https://api.anthropic.com/v1/'))),
			[control],
		);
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
	claude.close();
	await rm(temporary, { recursive: true, force: true });
}

async function startClaude() {
	const files = { key: path.join(temporary, 'key.pem'), cert: path.join(temporary, 'cert.pem') };
	execFileSync(
		'openssl',
		`req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=api.anthropic.com -keyout ${files.key} -out ${files.cert}`.split(' '),
		{ stdio: 'ignore' },
	);
	const cert = await readFile(files.cert);
	const publicKey = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
	const key = 'sk-ant-test-0000';
	const requests: any[] = [];
	let failure: number | null = null;
	const secure = createSecureServer({ key: await readFile(files.key), cert }, async (request, response) => {
		response.setHeader('Access-Control-Allow-Origin', '*');
		response.setHeader('Access-Control-Allow-Headers', '*');
		response.setHeader('Content-Type', 'application/json');
		if (request.method === 'OPTIONS') return void response.end();
		const reply = (status: number, body: unknown) => {
			response.statusCode = status;
			response.end(JSON.stringify(body));
		};
		let body = '';
		for await (const chunk of request) body += chunk;
		const isKnown = request.headers.authorization === `Bearer ${key}`;
		const status = isKnown ? failure : 401;
		if (status) {
			// Keeps the client from waiting before it tries again.
			response.setHeader('retry-after-ms', '1');
			reply(status, { type: 'error', error: { type: 'test_error', message: 'test' } });
			return;
		}
		if (request.method === 'GET') return reply(200, { type: 'model', id: 'claude-haiku-5-5' });
		const asked = JSON.parse(body);
		requests.push(asked);
		const text = asked.output_config.format
			? JSON.stringify({ sentence: '一絲不苟的檔案管理員保留了每一頁。', meaning: '一絲不苟的' })
			: 'Claude 的翻譯';
		reply(200, {
			id: 'msg_test',
			type: 'message',
			role: 'assistant',
			model: asked.model,
			content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text }],
			stop_reason: 'end_turn',
			usage: { input_tokens: 1, output_tokens: 1 },
		});
	});
	await new Promise<void>((resolve) => secure.listen(0, '127.0.0.1', resolve));
	return {
		key,
		requests,
		port: (secure.address() as AddressInfo).port,
		fingerprint: createHash('sha256').update(publicKey).digest('base64'),
		failWith: (status: number | null) => (failure = status),
		close: () => secure.close(),
	};
}

/** The script in an open page outlives its extension. The new one must take over without an error. */
async function reloadUnderOpenPage() {
	const extensions = await context.newPage();
	await extensions.goto('chrome://extensions');
	// Without developer mode, Chrome turns an unpacked extension off when it reloads.
	await extensions.evaluate(() =>
		(chrome as any).developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }),
	);

	const page = await context.newPage();
	const errors: string[] = [];
	const devtools = await context.newCDPSession(page);
	devtools.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
		errors.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
	});
	await devtools.send('Runtime.enable');
	await page.goto(articleUrl);
	const toolbar = page.getByRole('group', { name: 'tsbird' });
	await page.locator('#word').dblclick();
	await toolbar.waitFor();

	const restarted = context.waitForEvent('serviceworker');
	await extensions.evaluate(
		(id) => (chrome as any).developerPrivate.reload(id, { failQuietly: true }),
		new URL(background.url()).host,
	);
	await restarted;
	// The new script removes what the old one still shows.
	await toolbar.waitFor({ state: 'detached' });
	await page.locator('#word').dblclick();
	await toolbar.getByRole('button', { name: '翻譯', exact: true }).click();
	await page.getByRole('button', { name: '進行', exact: true }).or(page.getByRole('dialog')).waitFor();
	assert.equal(await page.locator('tsbird-ui').count(), 1);
	assert.deepEqual(errors, []);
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

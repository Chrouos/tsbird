import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Locator, type Page, type Route } from 'playwright';

// Lets the script answer requests made by the extension's service worker.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

const here = import.meta.dirname;
const extension = path.join(here, '../.output/chrome-mv3');
const shotsDir = process.env.SHOTS_DIR;

const TRANSLATIONS: Record<string, object> = {
	serendipity: {
		sentences: [{ trans: '機緣巧合', orig: 'serendipity' }],
		dict: [{ pos: 'noun', terms: ['機緣巧合', '意外發現', '巧合'] }],
	},
	meticulous: {
		sentences: [{ trans: '一絲不苟', orig: 'meticulous' }],
		dict: [{ pos: 'adjective', terms: ['一絲不苟', '細緻', '嚴謹'] }],
	},
	reluctant: { sentences: [{ trans: '不情願的', orig: 'reluctant' }] },
	ephemeral: { sentences: [{ trans: '短暫的', orig: 'ephemeral' }] },
};

const server = createServer(async (request, response) => {
	const isCss = request.url === '/hostile.css';
	response.setHeader('Content-Security-Policy', "default-src 'self'");
	response.setHeader('Content-Type', isCss ? 'text/css' : 'text/html');
	response.end(await readFile(path.join(here, isCss ? 'hostile.css' : 'article.html')));
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const articleUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

const profile = await mkdtemp(path.join(tmpdir(), 'tsbird-e2e-'));
const context = await chromium.launchPersistentContext(profile, {
	channel: 'chromium',
	viewport: { width: 1000, height: 640 },
	colorScheme: 'light',
	args: [
		`--disable-extensions-except=${extension}`,
		`--load-extension=${extension}`,
		// Makes a request that the stub misses fail instead of reaching Google.
		'--host-resolver-rules=MAP translate.googleapis.com ~NOTFOUND',
	],
});
context.setDefaultTimeout(5_000);

const requested: string[] = [];
const answerNext: ((route: Route) => Promise<void>)[] = [];
await context.route('https://translate.googleapis.com/**', async (route) => {
	const text = new URL(route.request().url()).searchParams.get('q') ?? '';
	requested.push(text);
	const answer = answerNext.shift();
	await (answer ? answer(route) : route.fulfill({ json: TRANSLATIONS[text] }));
});

const failed = (route: Route) => route.abort('internetdisconnected');
const rateLimited = (route: Route) => route.fulfill({ status: 429, body: '' });

/** Holds the next reply until the returned function is called. */
function holdNextAnswer(): () => void {
	let release = () => {};
	const released = new Promise<void>((resolve) => (release = resolve));
	answerNext.push(async (route) => {
		await released;
		const text = new URL(route.request().url()).searchParams.get('q') ?? '';
		await route.fulfill({ json: TRANSLATIONS[text] });
	});
	return release;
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

	await step('selecting a word shows the toolbar and sends nothing', async () => {
		await select('#word');
		await inToolbar('翻譯').hover();
		await assertInViewport(toolbar);
		await shoot(article, 'toolbar');
		await inToolbar('朗讀').click();
		// The first use waits for Chromium to load its list of voices.
		for (let tries = 0; tries < 30 && (await spoken()).length === 0; tries++) {
			await article.waitForTimeout(100);
		}
		assert.deepEqual(await spoken(), [['serendipity', 'en-US', true]]);
		assert.equal(await selectedText(article), 'serendipity');
		assert.deepEqual(requested, []);
	});

	await step('a failed translation can be retried', async () => {
		answerNext.push(failed);
		await inToolbar('翻譯').click();
		await card.getByText('連不上翻譯服務').waitFor();
		assert.equal(await selectedText(article), 'serendipity');
		await inCard('重試').click();
		await card.getByText('機緣巧合', { exact: true }).waitFor();
		await card.getByText('名詞').waitFor();
		assert.deepEqual(requested, ['serendipity', 'serendipity']);
		await assertInViewport(card);
		await shoot(article, 'card-light');
		await article.emulateMedia({ colorScheme: 'dark' });
		await shoot(article, 'card-dark');
		await article.emulateMedia({ colorScheme: 'light' });
	});

	await step('the card saves the word and closes with Esc', async () => {
		await inCard('加入字典').click();
		await inCard('已加入').waitFor();
		assert.equal(requested.length, 2);
		await article.keyboard.press('Escape');
		await card.waitFor({ state: 'detached' });
	});

	await step('the toolbar saves without opening the card', async () => {
		const release = holdNextAnswer();
		await select('#second');
		await inToolbar('加入字典').click();
		await inToolbar('加入中…').waitFor();
		release();
		await inToolbar('已加入').waitFor();
		await toolbar.getByRole('status').getByText('已加入').waitFor();
		assert.equal(await card.count(), 0);
		assert.equal(await selectedText(article), 'meticulous');
		await shoot(article, 'toolbar-saved');
		await article.mouse.click(10, 10);
		await toolbar.waitFor({ state: 'detached' });
	});

	await step('a failed toolbar save opens the card, and retrying saves', async () => {
		answerNext.push(rateLimited);
		await select('#third');
		await toolbar.waitFor();
		for (const name of ['翻譯', '朗讀', '加入字典']) {
			await article.keyboard.press('Tab');
			assert(await inToolbar(name).evaluate((button) => button.matches(':focus-visible')), name);
		}
		await shoot(article, 'toolbar-focus');
		await article.keyboard.press('Enter');
		await card.getByText('翻譯服務暫時限制了查詢次數').waitFor();
		await inCard('重試').click();
		await inCard('已加入').waitFor();
		await article.keyboard.press('Escape');
	});

	await step('a late reply does not reach a newer card', async () => {
		const release = holdNextAnswer();
		await select('#word');
		await inToolbar('翻譯').click();
		await card.getByText('翻譯中…').waitFor();
		await article.keyboard.press('Escape');
		await select('#corner');
		await inToolbar('翻譯').click();
		await card.getByText('短暫的').waitFor();
		const lateReply = article.context().waitForEvent('requestfinished');
		release();
		await lateReply;
		await article.waitForTimeout(200);
		assert.equal(await card.getByText('機緣巧合').count(), 0);
		await assertInViewport(card);
		await article.keyboard.press('Escape');
	});

	await step('text that is too long is explained and not sent', async () => {
		const before = requested.length;
		await article.locator('#long').evaluate((paragraph) => {
			paragraph.textContent = 'word '.repeat(300);
		});
		await article.locator('#long').click({ clickCount: 3 });
		await inToolbar('翻譯').click();
		await card.getByText('太長了').waitFor();
		await assertInViewport(card);
		assert.equal(await inCard('重試').count(), 0);
		assert.equal(requested.length, before);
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
		await review.getByRole('heading', { name: 'serendipity' }).waitFor();
		assert.equal(await review.locator('mark').textContent(), 'serendipity');
		assert.equal(
			await review.locator('.sentence').textContent(),
			'Finding the letter there was pure serendipity, and nobody expected it.',
		);
		assert.equal(await review.getByText('機緣巧合').count(), 0);
		const sentenceAt = await review.locator('mark').boundingBox();
		await shoot(review, 'review-question');

		await review.keyboard.press('Space');
		assert.equal(await review.locator('rt').textContent(), '機緣巧合');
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

		await review.getByRole('searchbox').fill('機緣');
		assert.deepEqual(await review.getByRole('heading', { level: 2 }).allTextContents(), [
			'serendipity',
		]);
		await review.getByRole('searchbox').fill('zzz');
		await review.getByRole('button', { name: '清除搜尋' }).click();

		await review.getByRole('button', { name: '刪除「meticulous」' }).click();
		await review.getByText('字典裡有 2 個項目').waitFor();
		await review.getByRole('button', { name: '復原' }).click();
		await review.getByText('字典裡有 3 個項目').waitFor();
	});

	assert.deepEqual(problems, []);
	console.log('All e2e steps passed');
} finally {
	await context.close();
	server.close();
	await rm(profile, { recursive: true, force: true });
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

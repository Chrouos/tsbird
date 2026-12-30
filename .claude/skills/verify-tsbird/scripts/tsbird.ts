#!/usr/bin/env node
/**
 * Drives a private copy of tsbird in its own headless Chromium. See ../SKILL.md.
 *
 *   tsbird.ts launch <run> [--online]   build this checkout, start it, wait until it is usable
 *   tsbird.ts doctor <run>              read-only: is this instance worth driving?
 *   tsbird.ts run <run> < script.js     run Playwright code against it (stdin, or one argument)
 *   tsbird.ts feature <run> <name>      run every step of ../features/<name>.md, in order
 *   tsbird.ts stop <run>                close it and delete its scratch state, never the evidence
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync } from 'node:fs';
import { appendFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Page } from 'playwright';

const root = path.join(import.meta.dirname, '../../../..');
const RUN_MS = 90_000;
const IDLE_MS = 60 * 60_000;

const [command, run, ...rest] = process.argv.slice(2);
if (!command || !/^[a-z0-9-]{1,24}$/.test(run ?? '')) {
	fail('usage: tsbird.ts launch|doctor|run|feature|stop <run>   (<run>: a-z, 0-9 and -, at most 24)');
}
/** Scratch state of this run. `stop` deletes it. */
const scratch = path.join(tmpdir(), `tsbird-verify-${run}`);
const socket = path.join(scratch, 'control.sock');
const infoFile = path.join(scratch, 'info.json');
const logFile = path.join(scratch, 'daemon.log');
/** Git ignores .cache, and neither `stop` nor a build touches this folder. */
const evidence = path.join(root, '.cache/verify', run!);

type Info = { pid: number; source: string; root: string; online: boolean; articleUrl: string };
type Answer = { ok: boolean; output: string };

/** The markup that tsbird looks for in each player, the same as in e2e/run.ts. */
const PLAYERS: Record<string, { url: string; body: string }> = {
	Netflix: {
		url: 'https://www.netflix.com/watch/1',
		body: `<div class="player-timedtext" style="position: absolute; bottom: 80px; width: 100%">
			<div class="player-timedtext-text-container"><span>Superior agility.</span></div></div>
			<div data-uia="controls-standard"><button style="position: absolute; right: 100px; bottom: 30px;
			width: 44px; height: 44px"></button><button style="position: absolute; right: 20px;
			bottom: 30px; width: 44px; height: 44px"></button></div>`,
	},
	YouTube: {
		url: 'https://www.youtube.com/watch?v=1',
		body: `<div class="ytp-caption-window-container"
			style="position: absolute; bottom: 80px; width: 100%">
			<span class="ytp-caption-segment">Superior agility.</span></div>
			<div class="ytp-right-controls" style="position: absolute; right: 12px; bottom: 0;
			width: 200px; height: 48px; background: #333"></div>`,
	},
};

/** Records speech instead of playing it on the user's speakers. */
const SILENCE = `globalThis.spoken = [];
	speechSynthesis.speak = ({ text, voice }) => spoken.push([text, voice?.lang]);`;

const contentWorlds = new WeakMap<Page, (expression: string) => Promise<{ result: { value?: any } }>>();

if (command === 'launch') await launch();
else if (command === 'doctor') await doctor();
else if (command === 'run') await runScript();
else if (command === 'feature') await runFeature();
else if (command === 'stop') await stop();
else if (command === 'serve') await serve();
else fail(`unknown command: ${command}`);

async function launch() {
	if (existsSync(scratch)) fail(`run "${run}" exists. Use another name, or stop it if it is yours.`);
	if (Buffer.byteLength(socket) > 103) fail(`${socket} is too long for a socket. Use a shorter run name.`);
	await mkdir(scratch, { mode: 0o700 });
	await mkdir(evidence, { recursive: true });
	const unlock = await lockBuild();
	try {
		const source = await hashOfSource();
		execFileSync('node', ['scripts/assets.ts'], { cwd: root, stdio: 'inherit' });
		const { build } = await import('wxt');
		// Not .output, which may be loaded in the user's own Chrome.
		// WXT draws a progress animation there, whatever its logger is.
		const { write } = process.stdout;
		process.stdout.write = () => true;
		try {
			await build({ root, outDir: path.join(scratch, 'build'), logger: silent() });
		} finally {
			process.stdout.write = write;
		}
		await unlock();

		const log = openSync(logFile, 'a');
		const daemon = spawn(process.execPath, [import.meta.filename, 'serve', run!, source, ...rest], {
			cwd: root,
			detached: true,
			stdio: ['ignore', log, log],
		});
		closeSync(log);
		daemon.unref();
		const deadline = Date.now() + 60_000;
		while (!existsSync(infoFile)) {
			if (daemon.exitCode !== null || Date.now() > deadline) {
				if (daemon.exitCode === null) daemon.kill();
				throw new Error(`the browser did not start:\n${await readFile(logFile, 'utf8')}`);
			}
			await sleep(100);
		}
	} catch (error) {
		await unlock();
		await rm(scratch, { recursive: true, force: true });
		throw error;
	}
	await doctor();
	console.log(`ready. Evidence goes to ${evidence}`);
	process.exit();
}

/** scripts/assets.ts and WXT write to fixed places in the checkout, so launches build one at a time. */
async function lockBuild(): Promise<() => Promise<void>> {
	const lock = path.join(root, '.cache/verify/.build-lock');
	const deadline = Date.now() + 60_000;
	for (;;) {
		try {
			await writeFile(lock, String(process.pid), { flag: 'wx' });
			break;
		} catch {
			if (Date.now() > deadline) {
				await rm(scratch, { recursive: true, force: true });
				fail(`another launch holds ${lock}. Delete it if process ${await readFile(lock, 'utf8').catch(() => '')} is gone.`);
			}
			await sleep(200);
		}
	}
	let held = true;
	return async () => {
		if (held) await rm(lock, { force: true });
		held = false;
	};
}

async function doctor() {
	const info = await readInfo();
	const checks: [string, boolean, string][] = [
		['process', isOurs(info.pid), `pid ${info.pid}`],
		['checkout', info.root === root, info.root],
		['build matches source', info.source === (await hashOfSource()), 'if not: stop, then launch again'],
	];
	const answer = await ask('/doctor').catch((error) => ({ ok: false, output: String(error) }));
	checks.push(['extension', answer.ok, answer.output]);
	for (const [name, ok, detail] of checks) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
	if (checks.some(([, ok]) => !ok)) process.exit(1);
}

async function runScript() {
	await readInfo();
	let code = rest.join(' ');
	if (!code) for await (const chunk of process.stdin) code += chunk;
	const { ok, output } = await ask('/run', code);
	if (output) console.log(output);
	process.exit(ok ? 0 : 1);
}

/** The steps in the feature files are the ones that run, so the files cannot drift from what works. */
async function runFeature() {
	await readInfo();
	const file = path.join(import.meta.dirname, '../features', `${path.basename(rest[0] ?? '')}.md`);
	if (!existsSync(file)) fail(`no such feature file: ${file}`);
	const steps = (await readFile(file, 'utf8')).split(/^- (?=\*\*)/m).flatMap((step) => {
		const code = /^```js\n(.*?)^```/ms.exec(step)?.[1];
		return code ? [{ name: step.split('**')[1], code }] : [];
	});
	if (steps.length === 0) fail(`no steps in ${file}`);
	for (const { name, code } of steps) {
		const { ok, output } = await ask('/run', code);
		console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
		if (!ok) {
			console.log(output);
			process.exit(1);
		}
	}
}

async function stop() {
	if (!existsSync(scratch)) fail(`run "${run}" does not exist`);
	const info = existsSync(infoFile) ? await readInfo() : null;
	if (info && isOurs(info.pid)) {
		process.kill(info.pid, 'SIGTERM');
		for (let tries = 0; tries < 100 && isOurs(info.pid); tries++) await sleep(100);
		// Chromium exits by itself when the process that started it is gone.
		if (isOurs(info.pid)) process.kill(info.pid, 'SIGKILL');
	}
	await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
	console.log(`stopped "${run}". Evidence kept in ${evidence}`);
}

async function serve() {
	const [source, ...flags] = rest;
	const online = flags.includes('--online');
	const extension = path.join(scratch, 'build/chrome-mv3');

	const fixture = createServer(async (incoming, response) => {
		const isCss = incoming.url === '/hostile.css';
		response.setHeader('Content-Security-Policy', "default-src 'self'");
		response.setHeader('Content-Type', isCss ? 'text/css' : 'text/html');
		response.end(await readFile(path.join(root, 'e2e', isCss ? 'hostile.css' : 'article.html')));
	});
	await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
	const articleUrl = `http://127.0.0.1:${(fixture.address() as AddressInfo).port}/`;

	const context = await chromium.launchPersistentContext(path.join(scratch, 'profile'), {
		channel: 'chromium',
		viewport: { width: 1000, height: 640 },
		colorScheme: 'light',
		args: [
			`--disable-extensions-except=${extension}`,
			`--load-extension=${extension}`,
			...(online ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']),
		],
	});
	context.setDefaultTimeout(10_000);
	await context.addInitScript(SILENCE);
	context.on('page', (page) => void silence(page).catch(() => {}));
	if (!context.serviceWorkers()[0]) await context.waitForEvent('serviceworker');
	/** Looked up each time, because a reload of the extension replaces it. */
	const worker = () => context.serviceWorkers().find((candidate) => candidate.url().startsWith('chrome-extension:'))!;
	const url = (file: string) => new URL(file, worker().url()).href;

	const article = await context.newPage();
	await article.goto(articleUrl);

	const shot = async (page: Page, name: string) => {
		const file = path.join(evidence, `${name}.png`);
		await page.screenshot({ path: file });
		return file;
	};
	const open = async (file: string, size?: { width: number; height: number }) => {
		const page = await context.newPage();
		if (size) await page.setViewportSize(size);
		await page.goto(url(file));
		return page;
	};
	/** As in e2e/run.ts: a real popup is not a tab, so the page below must stay the active one. */
	const popup = async (page: Page) => {
		await page.bringToFront();
		const id = await worker().evaluate(async () => {
			const { chrome } = globalThis as any;
			const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
			return active.id;
		});
		const opened = await context.newPage();
		await opened.setViewportSize({ width: 320, height: 460 });
		await opened.addInitScript(
			(tab) => {
				(globalThis as any).chrome.tabs.query = async () => [tab];
				window.close = () => {};
			},
			{ id, url: page.url() },
		);
		await opened.goto(url('popup.html'));
		return opened;
	};
	/** Saves a word of the fixture the way a reader does: Alt and a click, then the bookmark. */
	const save = async (selector: string) => {
		await article.bringToFront();
		await article.locator(selector).click({ modifiers: ['Alt'] });
		await article.getByRole('button', { name: '加入字典', exact: true }).click();
		await article.getByRole('button', { name: '已加入', exact: true }).waitFor();
		await article.keyboard.press('Escape');
	};
	const table = (name: string) =>
		worker().evaluate(async (store) => {
			// Opening a missing database would create it with no tables, and break the extension.
			if (!(await indexedDB.databases()).some((database) => database.name === 'tsbird')) return [];
			const wait = <T>(asked: IDBRequest<T>) =>
				new Promise<T>((resolve, reject) => {
					asked.onsuccess = () => resolve(asked.result);
					asked.onerror = () => reject(asked.error);
				});
			const database = await wait(indexedDB.open('tsbird'));
			try {
				return await wait(database.transaction(store).objectStore(store).getAll());
			} finally {
				database.close();
			}
		}, name);

	const scope = {
		context,
		article,
		articleUrl,
		toolbar: article.getByRole('group', { name: 'tsbird' }),
		card: article.getByRole('dialog', { name: '翻譯' }),
		worker,
		open,
		popup,
		save,
		video: (name: string) => openVideo(name),
		shot,
		evidence,
		words: () => table('words'),
		reviews: () => table('reviews'),
		storage: () => worker().evaluate(() => (globalThis as any).chrome.storage.local.get(null)),
		spoken: spokenOn,
		state: {} as Record<string, unknown>,
		assert,
		sleep,
	};
	type Scope = typeof scope & { console: { log: (...values: unknown[]) => void } };
	const AsyncFunction = (async () => {}).constructor as new (...args: string[]) => (
		scope: Scope,
	) => Promise<unknown>;

	async function execute(code: string): Promise<Answer> {
		const lines: string[] = [];
		const log = (...values: unknown[]) =>
			void lines.push(values.map((value) => (typeof value === 'string' ? value : JSON.stringify(value, null, 1))).join(' '));
		let ok = true;
		let timer: NodeJS.Timeout | undefined;
		try {
			const late = new Promise<never>((_resolve, reject) => {
				timer = setTimeout(() => reject(new Error(`not finished after ${RUN_MS} ms`)), RUN_MS);
			});
			const names = [...Object.keys(scope), 'console'].join(', ');
			const work = new AsyncFunction(`{ ${names} }`, code)({ ...scope, console: { log } });
			const result = await Promise.race([work, late]);
			if (result !== undefined) log(result);
		} catch (error) {
			ok = false;
			log(error instanceof Error ? (error.stack ?? error.message) : String(error));
			for (const [index, page] of context.pages().entries()) {
				if (page.url() !== 'about:blank') await shot(page, `failure-${index}`).then(log, () => {});
			}
		} finally {
			clearTimeout(timer);
		}
		const output = lines.join('\n');
		await appendFile(
			path.join(evidence, 'transcript.md'),
			`## ${new Date().toISOString()} ${ok ? 'ok' : 'FAILED'}\n\n\`\`\`js\n${code.trim()}\n\`\`\`\n\n\`\`\`\n${output}\n\`\`\`\n\n`,
		);
		return { ok, output };
	}

	async function inspect(): Promise<Answer> {
		const version = await worker().evaluate(() => (globalThis as any).chrome.runtime.getManifest().version);
		const page = await fetch(articleUrl);
		const state = await worker().evaluate(async (address) => {
			const { chrome } = globalThis as any;
			const tabs = await chrome.tabs.query({});
			const tab = tabs.find((candidate: any) => candidate.url === address);
			return tab ? chrome.tabs.sendMessage(tab.id, { type: 'pageTranslation', action: 'read' }) : null;
		}, articleUrl);
		const ok = page.ok && !article.isClosed() && Boolean(state);
		return {
			ok,
			output: `${version} at ${url('')}, fixture ${articleUrl} HTTP ${page.status}, content script ${JSON.stringify(state)}`,
		};
	}

	async function openVideo(name: string) {
		const player = PLAYERS[name];
		if (!player) throw new Error(`video() takes ${Object.keys(PLAYERS).join(' or ')}`);
		const page = await context.newPage();
		await page.route(player.url, (route) =>
			route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html><html lang="en"><body style="margin: 0"><div id="player"
					style="position: relative; height: 640px; background: black; color: white;
					font: 32px sans-serif; text-align: center">
					<video style="position: absolute; inset: 0; width: 100%; height: 100%"></video>
					${player.body}<div id="cover" style="position: absolute; inset: 0"></div></div></html>`,
			}),
		);
		await page.goto(player.url);
		await page.evaluate(async () => {
			const video = document.querySelector('video')!;
			const canvas = document.createElement('canvas');
			const paint = canvas.getContext('2d')!;
			// A stream without new frames never starts to play.
			setInterval(() => paint.fillRect(0, 0, 9, 9), 50);
			video.srcObject = canvas.captureStream();
			video.muted = true;
			// Real players do this, so a click on tsbird must not get here.
			document.querySelector<HTMLElement>('#player')!.onclick = () =>
				video.paused ? video.play() : video.pause();
			await video.play();
		});
		return page;
	}

	let idle: NodeJS.Timeout | undefined;
	const control = createServer(async (incoming, response) => {
		clearTimeout(idle);
		let body = '';
		for await (const chunk of incoming) body += chunk;
		const answer = await (incoming.url === '/run' ? execute(body) : inspect()).catch(
			(error): Answer => ({ ok: false, output: String(error) }),
		);
		response.end(JSON.stringify(answer));
		idle = setTimeout(close, IDLE_MS);
	});
	async function close() {
		control.close();
		fixture.close();
		await context.close().catch(() => {});
		process.exit();
	}
	process.on('SIGTERM', close);
	context.on('close', () => process.exit());
	idle = setTimeout(close, IDLE_MS);
	await new Promise<void>((resolve) => control.listen(socket, resolve));
	const info: Info = { pid: process.pid, source: source!, root, online, articleUrl };
	await writeFile(infoFile, JSON.stringify(info));
}

/** The content script speaks from its own world, which an init script does not reach. */
async function silence(page: Page) {
	const devtools = await page.context().newCDPSession(page);
	devtools.on('Runtime.executionContextCreated', ({ context: created }) => {
		if (created.name !== 'tsbird') return;
		contentWorlds.set(page, (expression) =>
			devtools.send('Runtime.evaluate', { contextId: created.id, expression, returnByValue: true }),
		);
		void devtools.send('Runtime.evaluate', { contextId: created.id, expression: SILENCE });
	});
	await devtools.send('Runtime.enable');
}

async function spokenOn(page: Page): Promise<unknown[]> {
	const inContentScript = await contentWorlds.get(page)?.('spoken');
	const inPage = await page.evaluate(() => (globalThis as any).spoken ?? []);
	return [...(inContentScript?.result.value ?? []), ...inPage];
}

/** Everything that ends up in the build, and nothing that a build writes. */
async function hashOfSource(): Promise<string> {
	const hash = createHash('sha256');
	const files = ['package.json', 'pnpm-lock.yaml', 'wxt.config.ts'];
	for (const folder of ['assets', 'entrypoints', 'lib', 'public', 'scripts']) {
		for (const entry of await readdir(path.join(root, folder), { recursive: true, withFileTypes: true })) {
			if (!entry.isFile() || entry.name === '.DS_Store') continue;
			const file = path.relative(root, path.join(entry.parentPath, entry.name));
			// Downloaded, checked by scripts/assets.ts, and 60 MB.
			if (!file.startsWith('public/offline/')) files.push(file);
		}
	}
	for (const file of files.toSorted()) hash.update(file).update(await readFile(path.join(root, file)));
	return hash.digest('hex');
}

async function readInfo(): Promise<Info> {
	if (!existsSync(infoFile)) fail(`run "${run}" is not running. Start it with: launch ${run}`);
	return JSON.parse(await readFile(infoFile, 'utf8'));
}

/** A process id can be used again, so this also looks at what runs under it. */
function isOurs(pid: number): boolean {
	try {
		const line = execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
		return line.includes(`tsbird.ts serve ${run} `);
	} catch {
		return false;
	}
}

function ask(route: string, body = ''): Promise<Answer> {
	return new Promise((resolve, reject) => {
		const asked = request({ socketPath: socket, path: route, method: 'POST' }, async (response) => {
			let text = '';
			for await (const chunk of response) text += chunk;
			resolve(JSON.parse(text));
		});
		asked.on('error', reject);
		asked.end(body);
	});
}

function silent() {
	const nothing = () => {};
	return { debug: nothing, log: nothing, info: nothing, success: nothing, start: nothing, ready: nothing, box: nothing, warn: console.warn, error: console.error, fatal: console.error, level: 0 } as any;
}

function sleep(ms: number) {
	return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function fail(message: string): never {
	console.error(message);
	process.exit(2);
}

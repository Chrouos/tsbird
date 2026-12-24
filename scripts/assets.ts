/**
 * Puts the files for offline translation in public/offline, where WXT packages
 * them. Files that are already right are left alone, so it is safe to run often.
 */
import { createHash } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { Converter } from 'opencc-js/cn2t';
import { buildDictionary } from './dictionary.ts';

type Download = { path: string; url: string; bytes: number; sha256: string };

const root = path.join(import.meta.dirname, '..');
const offline = path.join(root, 'public/offline');
const cache = path.join(root, '.cache');

const ATTACHMENTS =
	'https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models';

/** Mozilla's English to Traditional Chinese model, version 2.0. */
const MODEL: Download[] = [
	{
		path: path.join(offline, 'model.bin'),
		url: `${ATTACHMENTS}/20260522194155--76d2a34e-7ef2-4829-ac1a-a1319b852dc5--72be7771-db83-4218-bec5-44f021cbf00b.bin`,
		bytes: 43_849_787,
		sha256: '559ab90d723a58c1f1e2ab7cc12137bc667af5ba3e325e3eb30b5cdc930db520',
	},
	{
		path: path.join(offline, 'lex.bin'),
		url: `${ATTACHMENTS}/20260522194159--13a8d548-8d6a-46f6-ab8d-ea19098b7fe8--6cf4bdcb-dbe5-4e2d-af40-a02b440fdcc9.bin`,
		bytes: 4_057_188,
		sha256: 'd891404d1436a7334df12539fe30a26f9e9f2b80bd42fdb8b5f8849e8a1e942b',
	},
	{
		path: path.join(offline, 'srcvocab.spm'),
		url: `${ATTACHMENTS}/20260522194144--b93467f8-2c0b-43f4-a662-19cae5c7f899--ae44a945-6ed0-44d2-88ac-d4b9c25f6c3a.spm`,
		bytes: 803_694,
		sha256: '2266df70492162a249ab1c0154f929bd6098b246544c666c1a0d5a24dde7d2ea',
	},
	{
		path: path.join(offline, 'trgvocab.spm'),
		url: `${ATTACHMENTS}/20260522194157--52f509a0-ac8b-48bf-ba9f-0c61a064a00a--85418cc0-208e-440b-ac6f-c56d242ca430.spm`,
		bytes: 751_671,
		sha256: '22b91a4436d70b91ab8777c677252ab5fae2bc284d71f977df5206c110e3444c',
	},
];

const ECDICT: Download = {
	path: path.join(cache, 'ecdict.csv'),
	url: 'https://raw.githubusercontent.com/skywind3000/ECDICT/9c46923fb81a2eb6c264a3a1689562ea7bc56b6a/ecdict.csv',
	bytes: 66_009_548,
	sha256: 'd1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc',
};

const BERGAMOT = path.join(root, 'node_modules/@browsermt/bergamot-translator/worker');
const BERGAMOT_FILES = [
	'translator-worker.js',
	'bergamot-translator-worker.js',
	'bergamot-translator-worker.wasm',
];

await mkdir(offline, { recursive: true });
await mkdir(cache, { recursive: true });
await Promise.all([...MODEL.map(download), ...BERGAMOT_FILES.map(copyBergamot), convertEcdict()]);

async function download({ path: target, url, bytes, sha256 }: Download) {
	if ((await hashOf(target)) === sha256) return;
	const name = path.basename(target);
	console.log(`Downloading ${name} (${(bytes / 1e6).toFixed(1)} MB)`);
	const response = await fetch(url);
	if (!response.ok || !response.body) {
		throw new Error(`Could not download ${name}: HTTP ${response.status} from ${url}`);
	}
	const { body } = response;
	await replace(target, async (temporary) => {
		await pipeline(Readable.fromWeb(body as ReadableStream), createWriteStream(temporary));
		const actual = await hashOf(temporary);
		if (actual !== sha256) throw new Error(`${name} has sha256 ${actual}, not ${sha256}`);
	});
}

async function copyBergamot(name: string) {
	await replace(path.join(offline, name), (temporary) =>
		copyFile(path.join(BERGAMOT, name), temporary, constants.COPYFILE_FICLONE),
	);
}

async function convertEcdict() {
	const target = path.join(offline, 'dictionary.json');
	const start = `{"source":"${await hashOfConversion()}",`;
	if (await startsWith(target, start)) return;

	await download(ECDICT);
	console.log('Converting ECDICT to Traditional Chinese');
	const csv = await readFile(ECDICT.path, 'utf8');
	const dictionary = buildDictionary(csv, Converter({ from: 'cn', to: 'twp' }));
	await replace(target, (temporary) =>
		writeFile(temporary, start + JSON.stringify(dictionary).slice(1)),
	);
}

/** Changes when the data, the converter or the code that converts it changes. */
async function hashOfConversion(): Promise<string> {
	const hash = createHash('sha256').update(ECDICT.sha256);
	for (const file of ['scripts/dictionary.ts', 'lib/text.ts', 'node_modules/opencc-js/package.json']) {
		hash.update(await readFile(path.join(root, file)));
	}
	return hash.digest('hex');
}

/** A stopped run leaves only a partial file, which the next run overwrites. */
async function replace(target: string, write: (temporary: string) => Promise<void>) {
	const temporary = path.join(cache, `${path.basename(target)}.partial`);
	await write(temporary);
	await rename(temporary, target);
}

async function hashOf(file: string): Promise<string | null> {
	const hash = createHash('sha256');
	try {
		await pipeline(createReadStream(file), hash);
	} catch (error) {
		if (isMissing(error)) return null;
		throw error;
	}
	return hash.digest('hex');
}

async function startsWith(file: string, text: string): Promise<boolean> {
	try {
		return (await readFile(file, 'utf8')).startsWith(text);
	} catch (error) {
		if (isMissing(error)) return false;
		throw error;
	}
}

function isMissing(error: unknown): boolean {
	return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

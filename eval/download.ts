/** Puts SemCor, WordNet 3.0 and the Chinese Open Wordnet in .cache, about 72 MB. The real sentences for real.ts come from web pages that change, so they are only fetched, not checked. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const cache = path.join(import.meta.dirname, '../.cache');
const NLTK = 'https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora';
const CORPORA = [
	['semcor', 'semcor', '126fa2e829ab63edd5b3fd9de45ef1d60d6880e01e25abc55b5ac7918a824655'],
	['omw', 'omw-1.4', '3b941e664852f3297b6040236626065796a2aaf7d7f9eec8779a3beaa1096c2d'],
	['wn', 'wordnet', 'cbda5ea6eef7f36a97a43d4a75f85e07fccbb4f23657d27b4ccbc93e2646ab59'],
] as const;
const MDN = 'https://raw.githubusercontent.com/mdn/content/main/files/en-us/web';
const REAL = {
	'news.json': 'https://en.wikinews.org/w/api.php?action=query&generator=categorymembers&gcmtitle=Category:Published&gcmsort=timestamp&gcmdir=desc&gcmlimit=8&gcmnamespace=0&prop=extracts&explaintext=1&exlimit=8&exintro=1&format=json',
	'closures.md': `${MDN}/javascript/guide/closures/index.md`,
	'caching.md': `${MDN}/http/guides/caching/index.md`,
	'lazy_loading.md': `${MDN}/performance/guides/lazy_loading/index.md`,
	'tos.srt': 'https://download.blender.org/demo/movies/ToS/subtitles/TOS-en.srt',
};

async function get(url: string): Promise<Buffer> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
	return Buffer.from(await response.arrayBuffer());
}

await Promise.all(CORPORA.map(async ([folder, name, sha256]) => {
	const target = path.join(cache, folder);
	await mkdir(target, { recursive: true });
	const bytes = await get(`${NLTK}/${name}.zip`);
	const actual = createHash('sha256').update(bytes).digest('hex');
	if (actual !== sha256) throw new Error(`${name}.zip has sha256 ${actual}, not ${sha256}`);
	await writeFile(path.join(target, `${name}.zip`), bytes);
	execFileSync('unzip', ['-qo', `${name}.zip`], { cwd: target });
}));
await mkdir(path.join(cache, 'real'), { recursive: true });
await Promise.all(Object.entries(REAL).map(async ([name, url]) => writeFile(path.join(cache, 'real', name), await get(url))));

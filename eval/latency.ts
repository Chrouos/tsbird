/** Times whole lookups with one engine and nothing remembered, as in the extension. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { explain } from '../lib/context.ts';
import { partOfSpeech } from '../lib/part-of-speech.ts';
import { createTranslator, type Dictionary } from '../lib/translate.ts';
import { cache, type Item } from './corpus.ts';
import { startEngines } from './engine.ts';

const items = (JSON.parse(await readFile(path.join(cache, 'items.json'), 'utf8')) as Item[]).filter(({ split }) => split === 'dev').slice(0, 80);
const dictionary: Dictionary = JSON.parse(await readFile(path.join(import.meta.dirname, '../public/offline/dictionary.json'), 'utf8'));
const heap = () => (globalThis.gc?.(), process.memoryUsage().heapUsed / 1e6);
const before = heap();
partOfSpeech('He felt guilt.', 'felt');
console.log(`tagger in memory: ${(heap() - before).toFixed(1)} MB more after its first sentence`);
const engines = await startEngines(1, { remember: false });
await engines.translate('Warm up the model with one sentence.');
const variants = {
	now: [createTranslator(async () => ({ ...dictionary, lemmas: {} }), engines.translate), undefined],
	built: [createTranslator(async () => dictionary, engines.translate), partOfSpeech],
} as const;
const times: Record<string, number[]> = { now: [], built: [] };
const calls: Record<string, number> = { now: 0, built: 0 };
for (const [index, item] of items.entries()) {
	// Takes turns at going first, so warming up helps neither.
	for (const name of index % 2 ? (['now', 'built'] as const) : (['built', 'now'] as const)) {
		const [translate, tagger] = variants[name];
		const [began, count] = [performance.now(), engines.times.length];
		await explain(item, translate, engines.translate, tagger);
		times[name]!.push(performance.now() - began);
		calls[name]! += engines.times.length - count;
	}
}
for (const [name, all] of Object.entries(times)) {
	all.sort((a, b) => a - b);
	console.log(`${name}: median ${all[40]!.toFixed(0)} ms, p95 ${all[75]!.toFixed(0)} ms, ${(calls[name]! / items.length).toFixed(2)} model calls per word`);
}
await engines.close();

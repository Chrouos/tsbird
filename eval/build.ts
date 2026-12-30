/**
 * Picks the sentences. Holds back 30 % of the words, so no word is in both parts.
 * `fresh` picks others instead, of words that are in neither part.
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { splitAtTerm } from '../lib/text.ts';
import { cache, loadChinese, loadWordnet, readSemcor, type Item } from './corpus.ts';

const WANTED = 2000;
const PER_LEMMA = 2;
const hash = (text: string) => parseInt(createHash('sha256').update(text).digest('hex').slice(0, 8), 16);

const { byKey, byLemma } = await loadWordnet();
const chinese = await loadChinese();
const why = { all: 0, oneSense: 0, noChinese: 0, unusableSentence: 0, light: 0 };
const usable = [];
for await (const one of readSemcor(byKey)) {
	why.all++;
	if (/^(be|have|do)$/.test(one.lemma)) { why.light++; continue; }
	if (new Set(byLemma.get(one.lemma)).size < 2) { why.oneSense++; continue; }
	if (!one.gold.some((id) => chinese.has(id))) { why.noChinese++; continue; }
	const count = one.sentence.split(/\s+/).length;
	const parts = splitAtTerm(one.sentence, one.term);
	if (count < 6 || count > 45 || !parts || splitAtTerm(parts.after, one.term)) { why.unusableSentence++; continue; }
	usable.push(one);
}
// The order depends only on the text, so another run picks the same.
usable.sort((a, b) => hash(a.file + a.term) - hash(b.file + b.term));
const perLemma = new Map<string, number>();
const items: Item[] = [];
const fresh = process.argv[2] === 'fresh';
const file = path.join(cache, fresh ? 'items-fresh.json' : 'items.json');
const used = new Set(fresh ? (JSON.parse(await readFile(path.join(cache, 'items.json'), 'utf8')) as Item[]).map(({ lemma }) => lemma) : []);
for (const { file, ...one } of usable) {
	if (used.has(one.lemma)) continue;
	const seen = perLemma.get(one.lemma) ?? 0;
	if (seen >= PER_LEMMA) continue;
	perLemma.set(one.lemma, seen + 1);
	items.push({ id: `${file}:${one.term}`, ...one, split: fresh ? 'fresh' : hash(one.lemma) % 10 < 3 ? 'holdout' : 'dev' });
	if (items.length === WANTED) break;
}
await writeFile(file, JSON.stringify(items));
console.log(why, 'usable', usable.length, 'picked', items.length, 'holdout', items.filter(({ split }) => split === 'holdout').length, 'words', perLemma.size);

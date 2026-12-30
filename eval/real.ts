/** Looks one word up in each of 50 sentences from news, technical pages and captions. Nobody labelled them, so this counts and lists, and does not score. */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { explain } from '../lib/context.ts';
import { partOfSpeech } from '../lib/part-of-speech.ts';
import { splitAtTerm } from '../lib/text.ts';
import { createTranslator, type Dictionary } from '../lib/translate.ts';
import { cache } from './corpus.ts';
import { startEngines } from './engine.ts';

const read = (name: string) => readFile(path.join(cache, 'real', name), 'utf8');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const sentencesOf = (text: string) =>
	[...segmenter.segment(text)].map(({ segment }) => segment.replace(/\s+/g, ' ').trim()).filter((sentence) => {
		const count = sentence.split(' ').length;
		return count >= 5 && count <= 35 && /[.?!]$/.test(sentence) && !/[{}|<>=`]|http/.test(sentence);
	});
const plain = (markdown: string) =>
	markdown.replace(/^---.*?---/s, '').replace(/```.*?```/gs, '').replace(/^(#|>|- ).*$/gm, '').replace(/\{\{[^}]*\("([^"]*)"[^}]*\}\}/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '');
const captions = (srt: string) => srt.split(/\r?\n\r?\n/).map((cue) => cue.split(/\r?\n/).slice(2).join(' ')).join(' ');

const news = Object.values(JSON.parse(await read('news.json')).query.pages).map((page: any) => page.extract).join('\n\n');
const technical = (await Promise.all(['closures.md', 'caching.md', 'lazy_loading.md'].map(read))).map(plain).join('\n\n');
const sources = { news: [news, 17], technical: [technical, 17], captions: [captions(await read('tos.srt')), 16] } as const;

const dictionary: Dictionary = JSON.parse(await readFile(path.join(import.meta.dirname, '../public/offline/dictionary.json'), 'utf8'));
const engines = await startEngines(2);
const before = createTranslator(async () => ({ ...dictionary, lemmas: {} }), engines.translate);
const after = createTranslator(async () => dictionary, engines.translate);
const LIGHT = /^(?:the|and|that|this|with|from|have|has|had|been|were|was|are|will|would|they|them|their|there|which|what|when|your|you|about|into|than|then|also|only|some|more|such|other|these|those|because|should|could|does|being|both|each|very|over|same)$/;
const rows = [];
for (const [source, [text, wanted]] of Object.entries(sources)) {
	const sentences = [...new Set(sentencesOf(text))].toSorted((a, b) => (hash(a) < hash(b) ? -1 : 1));
	let taken = 0;
	for (const sentence of sentences) {
		if (taken === wanted) break;
		const words = (sentence.match(/(?<![\w'’-])[a-z]{4,}(?![\w'’-])/g) ?? []).filter((word) => {
			const known = dictionary.words[word] ?? dictionary.words[dictionary.forms[word] ?? ''];
			const parts = splitAtTerm(sentence, word)!;
			return known && !LIGHT.test(word) && known.flatMap(({ terms }) => terms).length > 1 && !splitAtTerm(parts.after, word);
		});
		const term = words.toSorted((a, b) => (hash(a + sentence) < hash(b + sentence) ? -1 : 1))[0];
		if (!term) continue;
		taken++;
		const shownBy = async (translate: typeof before, tagger?: typeof partOfSpeech) => {
			const [entry, result] = [await translate(term), await explain({ term, sentence }, translate, engines.translate, tagger)];
			const value = result.ok ? result.value : null;
			return { shown: value?.meaning ?? value?.likely ?? (entry.ok ? entry.value.translation : ''), picked: Boolean(value?.meaning), sentence: value?.sentence };
		};
		const [now, built] = [await shownBy(before), await shownBy(after, partOfSpeech)];
		rows.push({ source, term, now: now.shown, built: built.shown, pickedNow: now.picked, pickedBuilt: built.picked, sentence, translation: built.sentence });
	}
	console.error(source, taken, 'of', sentences.length);
}
await engines.close();
await writeFile(path.join(cache, 'real.json'), JSON.stringify(rows, null, 1));
console.log(`${rows.length} sentences. Nothing picked: now ${rows.filter((row) => !row.pickedNow).length}, built ${rows.filter((row) => !row.pickedBuilt).length}`);
for (const row of rows) console.log(`${row.now === row.built ? ' ' : '*'} ${row.source.slice(0, 4)} ${row.term}: ${row.now}${row.pickedNow ? '' : '?'}${row.now === row.built ? '' : ` → ${row.built}${row.pickedBuilt ? '' : '?'}`} | ${row.sentence.slice(0, 120)}`);

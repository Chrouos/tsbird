/**
 * Asks whether tsbird knows when it is wrong.
 *   node eval/uncertain.ts            compares signals on the words that were seen before
 *   node eval/uncertain.ts fresh NAME runs one frozen choice on the new words. Once.
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { explain, pickMeaning } from '../lib/context.ts';
import { fitting, partOfSpeech } from '../lib/part-of-speech.ts';
import { splitAtTerm } from '../lib/text.ts';
import { createTranslator, type Dictionary } from '../lib/translate.ts';
import { cache, loadChinese, loadWordnet, type Item } from './corpus.ts';
import { startEngines } from './engine.ts';
import { createJudge, interval, LABELS, stem } from './score.ts';

const [mode, frozen] = process.argv.slice(2);
const load = async (name: string) => JSON.parse(await readFile(path.join(cache, name), 'utf8')) as Item[];
const dictionary: Dictionary = JSON.parse(await readFile(path.join(import.meta.dirname, '../public/offline/dictionary.json'), 'utf8'));
const wordnet = await loadWordnet();
const chinese = await loadChinese();
const judge = createJudge(wordnet, chinese);
const engines = await startEngines(4);
const translate = createTranslator(async () => dictionary, engines.translate);
const MARKS = [['“', '”'], ['"', '"'], ['*', '*']] as const;

type Row = { item: Item; shown: string; picked: boolean; label: 'right' | 'wrong' | 'unknown'; clear: boolean; cheap: number[]; costly: number[]; agree: number };

const markedPart = (quoted: string) => stem(/[「“"*]([^「」“”"*]+)[」”"*]/.exec(quoted)?.[1]?.replace(/[，。！？,.!?\s]+$/u, '') ?? '');

async function look(item: Item): Promise<Row> {
	const entry = await translate(item.term);
	const result = await explain(item, translate, engines.translate, partOfSpeech);
	const value = result.ok ? result.value : { sentence: '', meaning: null };
	const senses = entry.ok ? entry.value.senses : [];
	const shown = value.meaning ?? value.likely ?? (entry.ok ? entry.value.translation : '');
	const picked = value.meaning !== null;
	const pos = partOfSpeech(item.sentence, item.term);
	const { before, match, after } = splitAtTerm(item.sentence, item.term)!;
	const quotes = await Promise.all(MARKS.map(([open, close]) => engines.translate(`${before}${open}${match}${close}${after}`)));

	const meaning = stem(shown);
	const verdict = judge(item, shown);
	const under = [item.term, item.lemma].flatMap((word) => dictionary.words[word.toLowerCase()] ?? []).filter(({ terms }) => terms.some((term) => stem(term) === meaning)).map(({ pos }) => pos);
	const wrongPos = under.length > 0 && !under.some((label) => label === 'other' || LABELS[item.pos]!.includes(label));
	const wrong = verdict === 'wrong' || (verdict === 'unknown' && wrongPos);
	const kindOf = (id: string) => wordnet.synsets.get(id)!.lexname;
	const shownKinds = wordnet.byLemma.get(item.lemma)!.filter((id) => [...(chinese.get(id) ?? [])].some((word) => stem(word) === meaning)).map(kindOf);
	const clear = wrong && (wrongPos || !shownKinds.some((kind) => item.gold.some((id) => kindOf(id) === kind)));

	const terms = senses.filter(({ pos }) => pos !== 'form').flatMap(({ terms }) => terms.map(stem));
	const fits = pos ? fitting(senses, pos).flatMap(({ terms }) => terms.map(stem)) : [];
	const parts = quotes.map(markedPart).filter((part) => part && part.length <= 8);
	const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 1 && (a.includes(b) || b.includes(a)));
	const agree = parts.filter((part) => same(part, meaning)).length;
	const rivals = new Set(quotes.map((quoted) => pickMeaning({ term: item.term, senses, sentence: value.sentence, quoted }) ?? '').filter(Boolean).map(stem));
	return {
		item, shown, picked, clear, agree,
		label: wrong ? 'wrong' : verdict === 'unknown' ? 'unknown' : 'right',
		// What explain() already knows, or can count without asking the model again.
		cheap: [
			Number(picked), Number(pos === null), Number(fits.includes(meaning)), Number(terms.includes(meaning)), Number(value.sentence.includes(meaning)),
			Math.log1p(terms.length), Math.log1p(new Set(senses.map(({ pos }) => pos)).size), Number(terms[0] === meaning), Math.min(meaning.length, 4),
			Math.log1p(Math.max(0, terms.indexOf(meaning))), terms.filter((term) => term.length > 1 && value.sentence.includes(term)).length,
			Number(Object.hasOwn(dictionary.lemmas, item.term.toLowerCase())), Number(pos === 'verb'), Number(pos === 'noun'), item.sentence.length / 100,
		],
		// Needs all three marked sentences. Now explain() stops at the first that helps.
		costly: [agree, parts.length, new Set(parts).size, rivals.size, Number(agree === 0 && parts.length > 0)],
	};
}

/** Logistic regression. Few enough numbers to write into lib/ if it is any good. */
function train(rows: number[][], labels: number[]) {
	const size = rows[0]!.length;
	const mean = Array.from({ length: size }, (_, k) => rows.reduce((sum, row) => sum + row[k]!, 0) / rows.length);
	const spread = mean.map((m, k) => Math.sqrt(rows.reduce((sum, row) => sum + (row[k]! - m) ** 2, 0) / rows.length) || 1);
	const scaled = rows.map((row) => row.map((value, k) => (value - mean[k]!) / spread[k]!));
	const weights = new Array<number>(size + 1).fill(0);
	const score = (row: number[]) => row.reduce((sum, value, k) => sum + value * weights[k]!, weights[size]!);
	for (let round = 0; round < 1500; round++) {
		const slope = new Array<number>(size + 1).fill(0);
		scaled.forEach((row, i) => {
			const miss = 1 / (1 + Math.exp(-score(row))) - labels[i]!;
			row.forEach((value, k) => (slope[k]! += miss * value));
			slope[size]! += miss;
		});
		weights.forEach((weight, k) => (weights[k]! -= 0.5 * (slope[k]! / rows.length + (k < size ? 0.002 * weight : 0))));
	}
	return { mean, spread, weights, score: (row: number[]) => score(row.map((value, k) => (value - mean[k]!) / spread[k]!)) };
}

const SIGNALS: Record<string, { rule?: (row: Row) => number; features?: (row: Row) => number[] }> = {
	'now: nothing picked': { rule: (row) => Number(!row.picked) },
	'no marked sentence agrees': { rule: (row) => Number(row.agree === 0) },
	'cheap model': { features: (row) => row.cheap },
	'full model': { features: (row) => [...row.cheap, ...row.costly] },
};

const fold = (item: Item) => parseInt(createHash('sha256').update(`fold ${item.lemma}`).digest('hex').slice(0, 8), 16) % 10;
const judged = (row: Row) => row.label !== 'unknown';
const fit = (rows: Row[], features: (row: Row) => number[]) => {
	const known = rows.filter(judged);
	return train(known.map(features), known.map((row) => Number(row.label === 'wrong')));
};

/** A line for one way to choose which words get the mark. */
function report(name: string, rows: Row[], isMarked: (row: Row) => boolean) {
	const marked = rows.filter(isMarked);
	const wrong = rows.filter((row) => row.label === 'wrong');
	const clear = rows.filter((row) => row.clear);
	const caught = marked.filter((row) => row.label === 'wrong').length;
	const known = marked.filter(judged).length;
	const pass = [marked.length / rows.length <= 0.15, caught / wrong.length >= 0.5, caught / known >= 0.3];
	console.log(`${name}\n  marked ${interval(marked.length, rows.length)} ${pass[0] ? 'ok' : 'MISSED'} | wrong ones caught ${interval(caught, wrong.length)} ${pass[1] ? 'ok' : 'MISSED'} | marked and wrong ${interval(caught, known)} ${pass[2] ? 'ok' : 'MISSED'} (${marked.length - known} of ${marked.length} marked not judged)`);
	console.log(`  clear mistakes: ${clear.length}, caught ${interval(marked.filter((row) => row.clear).length, clear.length)}`);
}

/** Marks the most doubtful share. Ties are broken by the sentence, not by the answer. */
function threshold(scores: number[], share: number) {
	return scores.toSorted((a, b) => b - a)[Math.floor(scores.length * share)]!;
}

const seen = await Promise.all((await load('items.json')).map(look));
if (mode !== 'fresh') {
	const wrong = seen.filter((row) => row.label === 'wrong').length;
	console.log(`${seen.length} words, right ${seen.filter((row) => row.label === 'right').length}, wrong ${wrong}, not judged ${seen.filter((row) => !judged(row)).length}. By chance ${interval(wrong, seen.filter(judged).length)} of the marks would be wrong.\n`);
	const curves: Record<string, unknown> = {};
	for (const [name, { rule, features }] of Object.entries(SIGNALS)) {
		let scores: number[];
		if (rule) scores = seen.map(rule);
		else {
			const models = Array.from({ length: 10 }, (_, k) => fit(seen.filter((row) => fold(row.item) !== k), features!));
			scores = seen.map((row) => models[fold(row.item)]!.score(features!(row)));
		}
		const at = new Map(seen.map((row, i) => [row, scores[i]!]));
		if (rule) report(name, seen, (row) => rule(row) === 1);
		else {
			const limit = threshold(scores, 0.15);
			report(name, seen, (row) => at.get(row)! > limit);
		}
		// The whole trade-off, so that the threshold is not the only thing to see.
		const ranked = seen.toSorted((a, b) => at.get(b)! - at.get(a)!);
		curves[name] = [5, 10, 15, 20, 25, 30, 40, 50].map((share) => {
			const top = ranked.slice(0, Math.round((seen.length * share) / 100));
			const caught = top.filter((row) => row.label === 'wrong').length;
			return `${share}%: caught ${((caught / wrong) * 100).toFixed(0)}, wrong ${((caught / top.filter(judged).length) * 100).toFixed(0)}`;
		}).join(' | ');
		if (!rule) console.log(`  ${curves[name]}`);
	}
	// Why not better: how many mistakes look, from the inside, just like a right answer?
	for (const label of ['right', 'wrong'] as const) {
		const rows = seen.filter((row) => row.label === label);
		const consistent = rows.filter((row) => row.picked && row.agree > 0);
		const inSentence = rows.filter((row) => row.picked && row.cheap[4] === 1);
		console.log(`${label}: picked and confirmed by a marked sentence ${interval(consistent.length, rows.length)}, picked and in the translated sentence ${interval(inSentence.length, rows.length)}`);
	}
	await writeFile(path.join(cache, 'uncertain.json'), JSON.stringify(seen.map((row) => ({ ...row, fold: fold(row.item) }))));
} else {
	const { rule, features } = SIGNALS[frozen!]!;
	const model = features && fit(seen, features);
	const score = (row: Row) => (rule ? rule(row) : model!.score(features!(row)));
	const limit = threshold(seen.map(score), 0.15);
	const rows = await Promise.all((await load('items-fresh.json')).map(look));
	console.log(`${rows.length} new words, right ${rows.filter((row) => row.label === 'right').length}, wrong ${rows.filter((row) => row.label === 'wrong').length}, not judged ${rows.filter((row) => !judged(row)).length}`);
	report(frozen!, rows, (row) => (rule ? score(row) === 1 : score(row) > limit));
	report('now: nothing picked', rows, (row) => !row.picked);
	await writeFile(path.join(cache, 'uncertain-fresh.json'), JSON.stringify(rows));
}
await engines.close();

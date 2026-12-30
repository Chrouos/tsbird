/** node eval/run.ts dev|holdout [variant ...]: measures what a reader sees against SemCor. */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createTranslator, type Dictionary, type Sense } from '../lib/translate.ts';
import { cache, loadChinese, loadWordnet, type Item } from './corpus.ts';
import { startEngines } from './engine.ts';
import { createJudge, interval, LABELS, stem, type Verdict } from './score.ts';
import { VARIANTS } from './variants.ts';

const [split = 'dev', ...wanted] = process.argv.slice(2);
const names = wanted.length > 0 ? wanted : Object.keys(VARIANTS);
const items = (JSON.parse(await readFile(path.join(cache, 'items.json'), 'utf8')) as Item[]).filter((item) => item.split === split);
const dictionary: Dictionary = JSON.parse(await readFile(path.join(import.meta.dirname, '../public/offline/dictionary.json'), 'utf8'));
const judge = createJudge(await loadWordnet(), await loadChinese());
const engines = await startEngines(4);
/** Without `lemmas`, the lookup is the one that tsbird had before this change. */
const before = createTranslator(async () => ({ ...dictionary, lemmas: {} }), engines.translate);
const after = createTranslator(async () => dictionary, engines.translate);

type Outcome = { item: Item; shown: string; picked: string | null; senses: Sense[]; sentence: string; verdict: Verdict };
const all: Record<string, Outcome[]> = {};
for (const name of names) {
	const began = performance.now();
	const translate = name === 'built' ? after : before;
	all[name] = await Promise.all(items.map(async (item): Promise<Outcome> => {
		const entry = await translate(item.term);
		const { sentence, meaning, fallback } = await VARIANTS[name]!({ item, translate, model: engines.translate, dictionary });
		// What lookup.ts and annotation.ts put on the page.
		const shown = meaning ?? fallback ?? (entry.ok ? entry.value.translation : '');
		return { item, shown, picked: meaning, senses: entry.ok ? entry.value.senses : [], sentence, verdict: judge(item, shown) };
	}));
	console.error(name, Math.round(performance.now() - began), 'ms');
}
const times = engines.times.toSorted((a, b) => a - b);
if (times.length) console.log(`${times.length} model calls, median ${times[times.length >> 1]!.toFixed(0)} ms, p95 ${times[Math.floor(times.length * 0.95)]!.toFixed(0)} ms (4 at once)`);
await engines.close();

/** A wrong sense, or a word that the dictionary lists only for another part of speech. */
const allSenses = (item: Item) => [item.term, item.lemma].flatMap((word) => dictionary.words[word.toLowerCase()] ?? []);
function isWrong({ item, shown, verdict }: Outcome): boolean {
	if (verdict !== 'unknown') return verdict === 'wrong';
	const under = allSenses(item).filter(({ terms }) => terms.some((term) => stem(term) === stem(shown))).map(({ pos }) => pos);
	return under.length > 0 && !under.some((pos) => pos === 'other' || LABELS[item.pos]!.includes(pos));
}
const isRight = ({ verdict }: Outcome) => verdict === 'right' || verdict === 'near';

/** Resamples words, not sentences, because two sentences of one word are not independent. */
function difference(test: (outcome: Outcome) => boolean, one: Outcome[], two: Outcome[]): string {
	const perWord = new Map<string, { change: number; count: number }>();
	one.forEach((outcome, i) => {
		const sum = perWord.get(outcome.item.lemma) ?? { change: 0, count: 0 };
		sum.change += Number(test(two[i]!)) - Number(test(outcome));
		sum.count++;
		perWord.set(outcome.item.lemma, sum);
	});
	const words = [...perWord.values()];
	let seed = 1;
	const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
	const draws = Array.from({ length: 2000 }, () => {
		let [change, count] = [0, 0];
		for (let i = 0; i < words.length; i++) {
			const word = words[Math.floor(random() * words.length)]!;
			change += word.change;
			count += word.count;
		}
		return (change / count) * 100;
	}).toSorted((a, b) => a - b);
	const sum = words.reduce((total, { change }) => total + change, 0);
	const sign = (value: number) => (value > 0 ? '+' : '') + value.toFixed(1);
	return `${sign((sum / one.length) * 100)} [${sign(draws[50]!)}, ${sign(draws[1949]!)}]`;
}

const marked = Object.fromEntries(Object.entries(all).map(([name, outcomes]) => [name, outcomes.map((o) => ({ ...o, wrong: isWrong(o), form: Object.hasOwn(dictionary.lemmas, o.item.term.toLowerCase()) }))]));
await writeFile(path.join(cache, `outcomes-${split}.json`), JSON.stringify(marked));

const base = all.now;
for (const name of names) {
	const outcomes = all[name]!;
	const of = (test: (outcome: Outcome) => boolean, from = outcomes) => interval(from.filter(test).length, from.length);
	const isPicked = ({ picked }: Outcome) => Boolean(picked);
	console.log(`\n${name}: ${outcomes.length} words`);
	console.log(`  right             ${of(isRight)}`);
	console.log(`  wrong for certain ${of(isWrong)}`);
	console.log(`  wrong by SemCor alone ${of(({ verdict }) => verdict === 'wrong')}`);
	console.log(`  not judged        ${of((o) => !isRight(o) && !isWrong(o))}`);
	console.log(`  nothing picked    ${of((o) => !isPicked(o))}, of these wrong ${of(isWrong, outcomes.filter((o) => !isPicked(o)))}`);
	console.log(`  picked and wrong  ${of(isWrong, outcomes.filter(isPicked))}`);
	console.log(`  wrong, and the card does not warn ${of((o) => isWrong(o) && (isPicked(o) || o.senses.length < 2))}`);
	if (base && name !== 'now') console.log(`  against now, in points: right ${difference(isRight, base, outcomes)}, wrong ${difference(isWrong, base, outcomes)}, wrong by SemCor alone ${difference(({ verdict }) => verdict === 'wrong', base, outcomes)}`);
	if (base && name !== 'now') {
		const changed = outcomes.map((o, i) => [base[i]!, o] as const).filter(([a, b]) => a.shown !== b.shown);
		const to = (a: string, b: string) => changed.filter(([x, y]) => (isRight(x) ? 'right' : isWrong(x) ? 'wrong' : '?') === a && (isRight(y) ? 'right' : isWrong(y) ? 'wrong' : '?') === b).length;
		console.log(`  ${changed.length} answers changed: wrong to right ${to('wrong', 'right')}, wrong to not judged ${to('wrong', '?')}, right to wrong ${to('right', 'wrong')}, right to not judged ${to('right', '?')}, not judged to right ${to('?', 'right')}, not judged to wrong ${to('?', 'wrong')}`);
	}
}

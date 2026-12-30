/** Reads SemCor, WordNet 3.0 and the Chinese Open Wordnet, and lines them up. */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Converter } from 'opencc-js/cn2t';

export const cache = path.join(import.meta.dirname, '../.cache');
const toTraditional = Converter({ from: 'cn', to: 'twp' });

export type Synset = { id: string; words: string[]; gloss: string; lexname: string; related: string[] };
export type Item = {
	id: string;
	sentence: string;
	term: string;
	lemma: string;
	pos: string;
	/** The senses that people chose for this word in this sentence. */
	gold: string[];
	split: 'dev' | 'holdout' | 'fresh';
};

const SS_TYPES = ['', 'n', 'v', 'a', 'r', 'a'];

export async function loadWordnet() {
	const folder = path.join(cache, 'wn/wordnet');
	const synsets = new Map<string, Synset>();
	const lexnames = (await readFile(path.join(folder, 'lexnames'), 'utf8')).split('\n').map((line) => line.split('\t')[1]!);
	for (const file of ['noun', 'verb', 'adj', 'adv']) {
		for (const line of (await readFile(path.join(folder, `data.${file}`), 'utf8')).split('\n')) {
			if (!/^\d{8} /.test(line)) continue;
			const [data = '', gloss = ''] = line.split(' | ');
			const fields = data.split(' ');
			const kind = fields[2] === 's' ? 'a' : fields[2]!;
			const count = parseInt(fields[3]!, 16);
			const words = Array.from({ length: count }, (_, i) => fields[4 + i * 2]!.toLowerCase().replace(/\(\w+\)$/, ''));
			const at = 4 + count * 2;
			const related: string[] = [];
			for (let i = 0; i < Number(fields[at]); i++) {
				const [symbol, offset, pos] = fields.slice(at + 1 + i * 4) as [string, string, string];
				// Not antonyms: they are related, and mean the opposite.
				if (symbol !== '!') related.push(`${offset}-${pos === 's' ? 'a' : pos}`);
			}
			const id = `${fields[0]}-${kind}`;
			synsets.set(id, { id, words, gloss: gloss.trim(), lexname: lexnames[Number(fields[1])]!, related });
		}
	}
	const byKey = new Map<string, string>();
	const byLemma = new Map<string, string[]>();
	for (const line of (await readFile(path.join(folder, 'index.sense'), 'utf8')).split('\n')) {
		const [key = '', offset] = line.split(' ');
		if (!offset) continue;
		const [lemma = '', rest = ''] = key.split('%');
		const id = `${offset}-${SS_TYPES[Number(rest[0])]}`;
		byKey.set(key, id);
		byLemma.set(lemma, [...(byLemma.get(lemma) ?? []), id]);
	}
	return { synsets, byKey, byLemma };
}

/** Chinese words for each synset, in the script and wording that tsbird uses. */
export async function loadChinese() {
	const chinese = new Map<string, Set<string>>();
	for (const line of (await readFile(path.join(cache, 'omw/omw-1.4/cow/wn-data-cmn.tab'), 'utf8')).split('\n')) {
		const [id, kind, word] = line.split('\t');
		if (kind !== 'cmn:lemma' || !word) continue;
		const set = chinese.get(id!) ?? new Set();
		set.add(toTraditional(word.replaceAll('+', '')));
		chinese.set(id!, set);
	}
	return chinese;
}

const unescape = (text: string) => text.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');

/** Puts the tokens of SemCor back together as a page would show them. */
function join(tokens: string[]): string {
	return tokens
		.join(' ')
		.replace(/`` ?/g, '“')
		.replace(/ ?''/g, '”')
		.replace(/ ([,.;:?!)\]”])/g, '$1')
		.replace(/([([“]) /g, '$1')
		.replace(/ ('(?:s|re|ve|ll|d|m)|n't)\b/g, '$1');
}

export type Tagged = { file: string; sentence: string; term: string; lemma: string; pos: string; gold: string[] };

export async function* readSemcor(byKey: Map<string, string>): AsyncGenerator<Tagged> {
	for (const part of ['brown1', 'brown2', 'brownv']) {
		const folder = path.join(cache, 'semcor/semcor', part, 'tagfiles');
		for (const file of (await readdir(folder)).toSorted()) {
			const text = await readFile(path.join(folder, file), 'utf8');
			for (const [, number, body = ''] of text.matchAll(/<s snum="?(\d+)"?>(.*?)<\/s>/gs)) {
				const tokens: string[] = [];
				const tagged: Omit<Tagged, 'file' | 'sentence'>[] = [];
				for (const [, attributes = '', word = '', mark] of body.matchAll(/<wf ([^>]*)>([^<]*)<\/wf>|<punc>([^<]*)<\/punc>/g)) {
					const token = unescape(mark ?? word).replaceAll('_', ' ');
					tokens.push(token);
					const read = (name: string) => new RegExp(`${name}="?([^" ]+)`).exec(attributes)?.[1];
					const [lemma, senses] = [read('lemma'), read('lexsn')];
					if (!lemma || !senses || read('pn')) continue;
					const gold = senses.split(';').map((sense) => byKey.get(`${lemma}%${sense}`));
					if (gold.some((id) => !id)) continue;
					tagged.push({ term: token, lemma, pos: gold[0]!.at(-1)!, gold: gold as string[] });
				}
				const sentence = join(tokens);
				for (const one of tagged) yield { file: `${file}:${number}`, sentence, ...one };
			}
		}
	}
}

import { normalizeTerm } from '../lib/text.ts';
import type { Dictionary, Sense } from '../lib/translate.ts';

const COMMON_RANK = 50_000;
const COMMON_RANK_IN_PHRASE = 5_000;

/** ECDICT's labels, mapped to the keys of `POS_LABELS` in lib/senses.ts. */
const POS: Record<string, string> = {
	n: 'n',
	pl: 'n',
	v: 'v',
	vbl: 'v',
	vt: 'vt',
	vi: 'vi',
	a: 'adj',
	adj: 'adj',
	ad: 'adv',
	adv: 'adv',
	pron: 'pron',
	prep: 'prep',
	conj: 'conj',
	int: 'int',
	interj: 'int',
	art: 'art',
	aux: 'aux',
	num: 'num',
	abbr: 'abbr',
	phr: 'phr',
	pref: 'pref',
	suf: 'suf',
	na: 'other',
	un: 'other',
	pers: 'other',
};

const LABELS = /^(?:[a-z]+\.[\s,&]*)+/i;
/** A subject, region or number note, such as [計], [網路] or <美>. */
const TAG = /^(?:\[[^\]]*\]|<[^>]*>)\s*/;
const INFLECTION = "[a-z][a-z' -]*的(?:過去|現在|名詞複數|複數|第三人稱|單數|比較級|最高級|變形)";
const INFLECTION_LINE = new RegExp(`^${INFLECTION}`, 'i');
const INFLECTION_NOTE = new RegExp(`[(（]\\s*${INFLECTION}[^)）]*[)）]`, 'gi');
/** Says that "(Hemel)人名" is a name. The terms after it say how to write it in Chinese. */
const NAME_LABEL = /^[(（][^)）]*[)）]人名$/;
/** Text between separators. A separator inside brackets does not count. */
const TERM = /(?:[(（[<〈《][^)）\]>〉》]*[)）\]>〉》]|[^,;，；、])+/g;

/**
 * Parses one ECDICT entry, already in Traditional Chinese. An entry is weak when
 * it only has subject terms, or only says which word it is an inflection of.
 */
export function parseGlosses(text: string): { senses: Sense[]; isWeak: boolean } {
	const ordinary: Sense[] = [];
	const tagged: Sense[] = [];
	const forms: Sense[] = [];

	for (const line of text.replaceAll('\\r', '').split('\\n')) {
		const noted = line.replace(INFLECTION_NOTE, '').trim();
		const untagged = noted.replace(TAG, '');
		const { labels, rest } = splitLabels(untagged);
		if (INFLECTION_LINE.test(rest)) {
			addTerms(forms, 'form', [rest]);
			continue;
		}
		const isTagged = untagged !== noted && labels.length === 0;
		const terms = rest.match(TERM) ?? [];
		for (const pos of labels.length > 0 ? labels : ['other']) {
			addTerms(isTagged ? tagged : ordinary, pos, terms);
		}
	}

	if (ordinary.length > 0) return { senses: [...ordinary, ...forms], isWeak: false };
	return { senses: tagged.length > 0 ? tagged : forms, isWeak: true };
}

function splitLabels(line: string): { labels: string[]; rest: string } {
	const [prefix] = LABELS.exec(line) ?? [''];
	const labels = new Set<string>();
	for (const label of prefix.toLowerCase().match(/[a-z]+/g) ?? []) {
		const pos = POS[label];
		if (!pos) return { labels: [], rest: line };
		labels.add(pos);
	}
	if (labels.has('vt') && labels.has('vi')) {
		labels.delete('vt');
		labels.delete('vi');
		labels.add('v');
	}
	return { labels: [...labels], rest: line.slice(prefix.length) };
}

function addTerms(senses: Sense[], pos: string, added: string[]) {
	const terms = added
		.map((term) => term.trim())
		.filter((term) => /[\p{L}\p{N}]/u.test(term) && !NAME_LABEL.test(term));
	if (terms.length === 0) return;
	const sense = senses.find((known) => known.pos === pos);
	if (sense) sense.terms = [...new Set([...sense.terms, ...terms])];
	else senses.push({ pos, terms: [...new Set(terms)] });
}

/** Keeps the common words of ECDICT, phrases made of them, and where inflections lead. */
export function buildDictionary(csv: string, toTraditional: (text: string) => string): Dictionary {
	const rows = parseCsv(csv);
	const basic = new Set(
		rows.filter((row) => isRanked(row, COMMON_RANK_IN_PHRASE)).map(({ word }) => word),
	);
	// ECDICT ranks no phrases, and the model often has no answer for one such as "give up".
	const isPhrase = ({ word }: Row) =>
		word.includes(' ') && word.split(' ').every((part) => basic.has(part));
	const kept = rows
		.filter((row) => row.isListed || isRanked(row, COMMON_RANK) || isPhrase(row))
		.map((row) => ({ ...row, ...parseGlosses(toTraditional(row.translation)) }))
		// The model does well at technical phrases, which are most of the weak ones.
		.filter(({ word, senses, isWeak }) => senses.length > 0 && !(isWeak && word.includes(' ')));
	const strong = kept.filter(({ isWeak }) => !isWeak);

	const words = Object.fromEntries(strong.map(({ word, senses }) => [word, senses]));
	const forms: Record<string, string> = {};
	const addForm = (form: string, lemma: string) => {
		if (!Object.hasOwn(words, form) && Object.hasOwn(words, lemma)) forms[form] ??= lemma;
	};
	// "lives" names "life" itself, which counts more than being listed under "live".
	for (const { word, exchange } of rows) {
		for (const [kind, lemma] of exchange) if (kind === '0') addForm(word, lemma);
	}
	for (const { word, exchange } of strong) {
		for (const [kind, form] of exchange) if (kind !== '0' && kind !== '1') addForm(form, word);
	}

	for (const { word, senses } of kept) {
		if (!Object.hasOwn(words, word) && !Object.hasOwn(forms, word)) words[word] = senses;
	}

	/** Says where "felt" and "received" lead, which are also words of their own. */
	const lemmas: Record<string, string> = {};
	for (const { word, exchange } of rows) {
		const lemma = exchange.find(([kind]) => kind === '0')?.[1];
		if (lemma && lemma !== word && Object.hasOwn(words, word) && Object.hasOwn(words, lemma)) {
			lemmas[word] = lemma;
		}
	}

	const phonetics: Record<string, string> = {};
	for (const { word, phonetic } of rows) {
		if (!phonetic || word.includes(' ')) continue;
		if (Object.hasOwn(words, word) || Object.hasOwn(forms, word)) phonetics[word] ??= phonetic;
	}
	return { words, forms, lemmas, phonetics };
}

/** ECDICT types IPA with look-alike characters. Returns an empty string for what it cannot read. */
export function parsePhonetic(text: string): string {
	const [first = ''] = text.split(/;|,\s/);
	const phonetic = first
		.trim()
		.replaceAll('ә', 'ə')
		.replace(/[єε]/g, 'ɛ')
		.replaceAll("'", 'ˈ')
		.replace(/[.,]/g, 'ˌ')
		.replaceAll(':', 'ː');
	return /^[\p{Script=Latin}\p{M}θˈˌː()\- ]+$/u.test(phonetic) ? phonetic : '';
}

type Row = {
	word: string;
	phonetic: string;
	translation: string;
	/** Pairs such as ['p', 'ran']. '0' names the lemma and '1' describes this form of it. */
	exchange: [kind: string, word: string][];
	isListed: boolean;
	ranks: number[];
};

function isRanked({ ranks }: Row, limit: number): boolean {
	return ranks.some((rank) => rank > 0 && rank <= limit);
}

/** ECDICT writes one row per line, because it escapes line breaks inside a field. */
function parseCsv(csv: string): Row[] {
	const [header = '', ...lines] = csv.trimEnd().split(/\r?\n/);
	const columns = header.split(',');
	const column = (name: string) => {
		const index = columns.indexOf(name);
		if (index === -1) throw new Error(`ECDICT has no column named ${name}`);
		return index;
	};
	const [word, phonetic, translation, exchange] = [
		'word',
		'phonetic',
		'translation',
		'exchange',
	].map(column);
	const lists = ['tag', 'collins', 'oxford'].map(column);
	const ranks = ['frq', 'bnc'].map(column);

	return lines.map((line) => {
		const fields = splitCsvLine(line);
		if (fields.length !== columns.length) throw new Error(`Unexpected ECDICT row: ${line}`);
		return {
			word: normalizeTerm(fields[word!]!),
			phonetic: parsePhonetic(fields[phonetic!]!),
			translation: fields[translation!]!,
			exchange: fields[exchange!]!
				.split('/')
				.filter((pair) => /^.:./.test(pair))
				.map((pair) => [pair.slice(0, 1), normalizeTerm(pair.slice(2))]),
			isListed: lists.some((index) => fields[index] !== ''),
			ranks: ranks.map((index) => Number(fields[index])),
		};
	});
}

function splitCsvLine(line: string): string[] {
	return [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(
		([, quoted, plain]) => quoted?.replaceAll('""', '"') ?? plain ?? '',
	);
}

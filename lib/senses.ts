import type { Sense } from './translate';

const POS_LABELS: Record<string, string> = {
	noun: '名詞',
	verb: '動詞',
	adjective: '形容詞',
	adverb: '副詞',
	pronoun: '代名詞',
	preposition: '介系詞',
	conjunction: '連接詞',
	interjection: '感嘆詞',
	article: '冠詞',
	'auxiliary verb': '助動詞',
	abbreviation: '縮寫',
	phrase: '片語',
	prefix: '字首',
	suffix: '字尾',
	particle: '助詞',
};

const TERMS_SHOWN = 6;

export function senseLines(senses: Sense[]): { label: string; terms: string }[] {
	return senses.map(({ pos, terms }) => ({
		label: POS_LABELS[pos] ?? pos,
		terms: terms.slice(0, TERMS_SHOWN).join('、'),
	}));
}

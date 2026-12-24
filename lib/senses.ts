import type { Sense } from './translate';

const POS_LABELS: Record<string, string> = {
	n: '名詞',
	v: '動詞',
	vt: '及物動詞',
	vi: '不及物動詞',
	adj: '形容詞',
	adv: '副詞',
	pron: '代名詞',
	prep: '介系詞',
	conj: '連接詞',
	int: '感嘆詞',
	art: '冠詞',
	aux: '助動詞',
	num: '數詞',
	abbr: '縮寫',
	phr: '片語',
	pref: '字首',
	suf: '字尾',
	form: '詞形',
	other: '釋義',
};

const TERMS_SHOWN = 6;

export function senseLines(senses: Sense[]): { label: string; terms: string }[] {
	return senses.map(({ pos, terms }) => ({
		label: POS_LABELS[pos] ?? pos,
		terms: terms.slice(0, TERMS_SHOWN).join('、'),
	}));
}

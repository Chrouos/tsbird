import { describe, expect, test } from 'vitest';
import { buildDictionary, parseGlosses, parsePhonetic } from './dictionary';

describe('parseGlosses', () => {
	test('reads a label and its terms from each line', () => {
		expect(parseGlosses(String.raw`n. 行為, 舉動\nvt. 指揮；實施`).senses).toEqual([
			{ pos: 'n', terms: ['行為', '舉動'] },
			{ pos: 'vt', terms: ['指揮', '實施'] },
		]);
	});

	test.each([
		['a. 紅的', ['adj']],
		['adj. 紅的', ['adj']],
		['ad. 紅', ['adv']],
		['interj. 紅', ['int']],
		['vt.& vi. 紅', ['v']],
		['vt.,vi. 紅', ['v']],
		['n. &v. 紅', ['n', 'v']],
		['大量, 很', ['other']],
		['[複]n.紅', ['n']],
	])('labels %s', (line, labels) => {
		expect(parseGlosses(line).senses.map(({ pos }) => pos)).toEqual(labels);
	});

	test('merges lines with equal labels and drops repeated terms', () => {
		expect(parseGlosses(String.raw`a. 甲, 乙\nadj. 乙, 丙`).senses).toEqual([
			{ pos: 'adj', terms: ['甲', '乙', '丙'] },
		]);
	});

	test('keeps separators inside brackets', () => {
		expect(parseGlosses('v. 使(馬,鷹等)戴頭罩, 覆蓋').senses).toEqual([
			{ pos: 'v', terms: ['使(馬,鷹等)戴頭罩', '覆蓋'] },
		]);
	});

	test('drops subject and web lines when there is an ordinary line', () => {
		expect(parseGlosses(String.raw`n. 軟體\n[計] 軟裝置\n[網路] 程式`)).toEqual({
			senses: [{ pos: 'n', terms: ['軟體'] }],
			isWeak: false,
		});
	});

	test('keeps a subject line, without its tag, when it is all there is', () => {
		expect(parseGlosses('[醫] 胸肌')).toEqual({
			senses: [{ pos: 'other', terms: ['胸肌'] }],
			isWeak: true,
		});
	});

	test('says which word it is an inflection of, after the ordinary meanings', () => {
		expect(parseGlosses(String.raw`see的過去式\nn. 鋸子`)).toEqual({
			senses: [
				{ pos: 'n', terms: ['鋸子'] },
				{ pos: 'form', terms: ['see的過去式'] },
			],
			isWeak: false,
		});
	});

	test('removes inflection notes from terms, and the label of a name', () => {
		expect(parseGlosses('n. 威爾士矮腳狗( corgi的名詞複數 )').senses[0]!.terms).toEqual([
			'威爾士矮腳狗',
		]);
		expect(parseGlosses('n. (Hemel)人名；(英)赫梅爾').senses[0]!.terms).toEqual(['(英)赫梅爾']);
	});
});

test.each([
	["sju:'piәriә", 'sjuːˈpiəriə'],
	["'tel,fәun; 'tel", 'ˈtelˌfəun'],
	[".mʌlti'liŋgwәl", 'ˌmʌltiˈliŋgwəl'],
	["'kɒndʌkt, -dәkt", 'ˈkɒndʌkt'],
	['r?@n', ''],
	['', ''],
])('reads the phonetic %j', (text, expected) => {
	expect(parsePhonetic(text)).toBe(expected);
});

describe('buildDictionary', () => {
	const HEADER =
		'word,phonetic,definition,translation,pos,collins,oxford,tag,bnc,frq,exchange,detail,audio';
	const row = (word: string, translation: string, { tag = '', frq = 0, exchange = '' } = {}) =>
		`${word},,"a ""quoted"", definition","${translation}",,,,${tag},0,${frq},${exchange},,`;
	const build = (...rows: string[]) => buildDictionary([HEADER, ...rows, ''].join('\n'), (text) => text);

	test('keeps listed or common words under their normalized term', () => {
		const { words } = build(
			row('Listed', 'n. 甲', { tag: 'gre' }),
			row('common', 'n. 乙', { frq: 50_000 }),
			row('rare', 'n. 丙', { frq: 50_001 }),
			row('unknown', 'n. 丁'),
			row('empty', '', { tag: 'gre' }),
		);
		expect(Object.keys(words)).toEqual(['listed', 'common']);
	});

	test('keeps ordinary phrases made of basic words', () => {
		const { words } = build(
			row('give', 'v. 給', { frq: 100 }),
			row('up', 'adv. 向上', { frq: 50 }),
			row('give up', '放棄'),
			row('up give', '[計] 術語'),
			row('give odds', '讓步'),
		);
		expect(Object.keys(words)).toEqual(['give', 'up', 'give up']);
	});

	test('leads inflections to a word that is kept', () => {
		const { forms } = build(
			row('run', 'v. 跑', { frq: 200, exchange: 'p:ran/i:running/0:run/1:d' }),
			row('ran', 'run的過去式', { exchange: '0:run/1:p' }),
			row('rans', '', { exchange: '0:ran/1:s' }),
		);
		expect(forms).toEqual({ ran: 'run', running: 'run' });
	});

	test('prefers the lemma that the inflection names itself', () => {
		const { forms } = build(
			row('live', 'v. 居住', { frq: 200, exchange: '3:lives' }),
			row('life', 'n. 生活', { frq: 100, exchange: 's:lives' }),
			row('lives', 'life的複數', { exchange: '0:life/1:s' }),
		);
		expect(forms).toEqual({ lives: 'life' });
	});

	test('keeps an inflection as a word when it has a meaning of its own', () => {
		const { words, forms, lemmas } = build(
			row('see', 'v. 看見', { frq: 100, exchange: 'p:saw/d:seen' }),
			row('saw', 'n. 鋸子', { frq: 7_000, exchange: '0:see/1:p' }),
			row('seen', 'see的過去分詞', { frq: 300, exchange: '0:see/1:d' }),
		);
		expect(Object.keys(words)).toEqual(['see', 'saw']);
		expect(forms).toEqual({ seen: 'see' });
		expect(lemmas).toEqual({ saw: 'see' });
	});

	test('keeps the phonetics of words and inflections it has', () => {
		const { phonetics } = build(
			row('run', 'v. 跑', { frq: 200, exchange: 'p:ran' }).replace(',,', ',rʌn,'),
			row('ran', 'run的過去式', { exchange: '0:run/1:p' }).replace(',,', ',ræn,'),
			row('rare', 'n. 丙').replace(',,', ',rєә,'),
		);
		expect(phonetics).toEqual({ run: 'rʌn', ran: 'ræn' });
	});

	test('rejects a file of another shape', () => {
		expect(() => buildDictionary('word,translation\nrun,跑\n', (text) => text)).toThrow('no column');
		expect(() => build('run,跑')).toThrow('Unexpected ECDICT row');
	});
});

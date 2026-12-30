import { expect, test, vi } from 'vitest';
import { explain, pickMeaning } from './context';
import type { Sense } from './translate';

const n = (...terms: string[]): Sense => ({ pos: 'n', terms });

// The sentences are real answers of the model.
test.each([
	['a word the dictionary has another word for', 'superior', [n('長者'), n('出眾的')], '卓越的靈活性。', '「卓越」的靈活性。', '卓越'],
	['a meaning from the dictionary', 'book', [n('書'), n('預訂')], '你能預訂一張兩張桌子嗎?', '', '預訂'],
	['a meaning of one character', 'bank', [n('銀行', '堤', '岸')], '她坐在河岸邊。', '她坐在河岸邊。', '岸'],
	['the same word elsewhere', 'bank', [n('銀行', '堤', '岸')], '他去銀行買些錢。', '', '銀行'],
	['an adjective without its ending', 'light', [n('光'), n('輕的')], '輕巧的行李箱很容易攜帶。', '「輕」行李箱很容易攜帶。', '輕'],
	['marks around a neighbour', 'ran', [n('跑')], '他在俄亥俄州經營一家小公司。', '他在俄亥俄州「公司」一家小公司。', null],
	['marks around half the sentence', 'left', [n('左邊')], '她把鑰匙留在家裡。', '她把鑰匙「留在家裡」了。', null],
	['marks around a word that stayed English', 'metzger', [], '梅茨格導演。', '導演「Metzger」。', null],
	['two answers that disagree', 'present', [n('禮物')], '他們將於明天發表成果。', '他們將於明天「呈現」成果。', null],
	['a character that every sentence has', 'at', [n('在')], '他在家。', '', null],
])('handles %s', (_name, term, senses, sentence, quoted, expected) => {
	expect(pickMeaning({ term, senses, sentence, quoted })).toBe(expected);
});

test('still gives the sentence when the marked one fails', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const result = await explain(
		{ term: 'fox', sentence: 'A fox ran.' },
		async () => ({ ok: true, value: { translation: '一隻狐狸跑了。', senses: [] } }),
		() => Promise.reject(new Error('broken')),
	);
	expect(result).toEqual({ ok: true, value: { sentence: '一隻狐狸跑了。', meaning: null } });
	log.mockRestore();
});

test('tries other marks, and finds a phrase that has no translation by itself', async () => {
	const model = vi.fn(async (text: string) =>
		text.includes('*') ? '她*執行了*這個計畫。' : '她執行了這個計畫。',
	);
	const result = await explain(
		{ term: 'carried out', sentence: 'She carried out the plan.' },
		async (text) =>
			text === 'carried out'
				? { ok: false, error: 'no-translation' }
				: { ok: true, value: { translation: '她執行了這個計畫。', senses: [] } },
		model,
	);
	expect(result).toEqual({ ok: true, value: { sentence: '她執行了這個計畫。', meaning: '執行' } });
	expect(model).toHaveBeenCalledTimes(3);
});

test('marks the word itself', async () => {
	const model = vi.fn(async () => '一隻「狐狸」跑了。');
	const result = await explain(
		{ term: 'fox', sentence: 'A fox ran.' },
		async () => ({ ok: true, value: { translation: '一隻狐狸跑了。', senses: [] } }),
		model,
	);
	expect(model).toHaveBeenCalledWith('A “fox” ran.');
	expect(result).toMatchObject({ value: { meaning: '狐狸' } });
});

test('without a meaning in the sentence, offers one for the part of speech', async () => {
	const translate = async (text: string) => ({
		ok: true as const,
		value:
			text === 'loom'
				? { translation: '織布機', senses: [n('織布機'), { pos: 'vi', terms: ['隱現'] }] }
				: { translation: '岩石從乾旱的鄉間出現。', senses: [] },
	});
	const request = { term: 'loom', sentence: 'Rocks loom out of the dry country.' };
	const model = async () => '岩石從乾旱的鄉間出現。';
	const sentence = '岩石從乾旱的鄉間出現。';
	expect(await explain(request, translate, model, () => 'verb')).toEqual({
		ok: true,
		value: { sentence, meaning: null, likely: '隱現' },
	});
	expect(await explain(request, translate, model)).toEqual({ ok: true, value: { sentence, meaning: null } });
});

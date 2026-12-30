import { expect, test, vi } from 'vitest';
import { createTranslator, type Dictionary } from './translate';

const DICTIONARY: Dictionary = {
	words: {
		run: [
			{ pos: 'v', terms: ['跑', '運轉'] },
			{ pos: 'form', terms: ['run的過去分詞'] },
		],
		'give up': [{ pos: 'other', terms: ['放棄'] }],
		give: [{ pos: 'v', terms: ['給'] }],
		felt: [
			{ pos: 'n', terms: ['毛毯'] },
			{ pos: 'v', terms: ['製氈'] },
		],
		feel: [
			{ pos: 'v', terms: ['感覺'] },
			{ pos: 'form', terms: ['feel的複數'] },
		],
		"don't": [{ pos: 'other', terms: ['(= do not)不要', '禁忌'] }],
		serendipity: [{ pos: 'n', terms: ['偶然發現珍寶的運氣/才能', '易遇奇緣的運氣'] }],
		long: [{ pos: 'n', terms: ['一個非常非常長的解釋'] }],
		'a.m.': [{ pos: 'other', terms: ['上午'] }],
		am: [{ pos: 'v', terms: ['是'] }],
	},
	forms: { ran: 'run', gave: 'give' },
	lemmas: { felt: 'feel' },
	phonetics: { run: 'rʌn', ran: 'ræn' },
};

function translatorWith(answer: () => Promise<string>, loadDictionary = async () => DICTIONARY) {
	const model = vi.fn((_text: string) => answer());
	return { model, translate: createTranslator(loadDictionary, model) };
}

async function translationOf(text: string) {
	const result = await translatorWith(async () => '模型的翻譯').translate(text);
	return result.ok ? result.value.translation : result.error;
}

test('answers a word from the dictionary without the model', async () => {
	const { model, translate } = translatorWith(async () => '模型的翻譯');
	expect(await translate('Give  Up')).toEqual({
		ok: true,
		value: { translation: '放棄', senses: [{ pos: 'other', terms: ['放棄'] }] },
	});
	expect(model).not.toHaveBeenCalled();
});

test('adds the meanings of the lemma to an inflection that is a word of its own', async () => {
	const { translate } = translatorWith(async () => '');
	expect(await translate('felt')).toEqual({
		ok: true,
		value: {
			translation: '毛毯',
			lemma: 'feel',
			senses: [
				{ pos: 'n', terms: ['毛毯'] },
				{ pos: 'v', terms: ['製氈', '感覺'] },
			],
		},
	});
	expect(DICTIONARY.words.felt![1]!.terms).toEqual(['製氈']);
});

test.each([
	['an inflection', 'ran', '跑'],
	['an inflected verb in a phrase', 'gave up', '放棄'],
	['punctuation around a word', '“Run,”', '跑'],
	['punctuation that belongs to the word', 'a.m.', '上午'],
	['a curly apostrophe', 'don’t', '不要'],
	['the first short meaning', 'serendipity', '易遇奇緣的運氣'],
	['a long meaning when there is no short one', 'long', '一個非常非常長的解釋'],
	['a word that is also a property of every object', 'constructor', '模型的翻譯'],
	['punctuation only', '...', '模型的翻譯'],
])('finds %s', async (_name, text, expected) => {
	expect(await translationOf(text)).toBe(expected);
});

test('leaves out the inflection note of the lemma', async () => {
	const { translate } = translatorWith(async () => '');
	expect(await translate('ran')).toMatchObject({
		value: { senses: [{ pos: 'v', terms: ['跑', '運轉'] }] },
	});
});

test('gives an inflection its own phonetic and names its lemma', async () => {
	const { translate } = translatorWith(async () => '');
	expect(await translate('ran')).toMatchObject({ value: { phonetic: 'ræn', lemma: 'run' } });
});

test('gives other text to the model as it is', async () => {
	const { model, translate } = translatorWith(async () => ' 他跑了。 他停了。 ');
	expect(await translate('He ran.')).toEqual({
		ok: true,
		value: { translation: '他跑了。他停了。', senses: [] },
	});
	expect(model).toHaveBeenCalledWith('He ran.', undefined);
});

test('writes full-width marks after Chinese only', async () => {
	const { translate } = translatorWith(async () => '哇, 你看那個! 比數是 3:2, 對吧?');
	expect(await translate('Wow, look at that.')).toMatchObject({
		value: { translation: '哇，你看那個！比數是 3:2, 對吧？' },
	});
});

test('reports an empty answer from the model', async () => {
	const { translate } = translatorWith(async () => ' ');
	expect(await translate('agentic')).toEqual({ ok: false, error: 'no-translation' });
});

test('reports a model or a dictionary that fails', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const fail = () => Promise.reject(new Error('broken'));
	expect(await translatorWith(fail).translate('He ran.')).toEqual({ ok: false, error: 'engine' });
	expect(await translatorWith(async () => '跑', fail).translate('ran')).toEqual({
		ok: false,
		error: 'engine',
	});
	log.mockRestore();
});

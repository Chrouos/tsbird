import { expect, test } from 'vitest';
import { toCsv } from './csv';

test('quotes every cell and defuses formulas', () => {
	const csv = toCsv([
		{
			id: 'fox',
			term: 'fox',
			phonetic: 'fɒks',
			translation: '狐狸',
			senses: [{ pos: 'n', terms: ['狐狸'] }],
			contexts: [{ sentence: '=A "fox"', url: 'https://a.test/', title: 'A', savedAt: 0 }],
			createdAt: 0,
			dueAt: 0,
			card: null,
		},
	]);
	expect(csv.split('\r\n')[1]).toBe(
		`"fox","/fɒks/","狐狸","名詞：狐狸","'=A ""fox""","","https://a.test/"`,
	);
});

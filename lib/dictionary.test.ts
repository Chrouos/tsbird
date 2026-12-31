import 'fake-indexeddb/auto';
import { Rating } from 'ts-fsrs';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
	db,
	restoreWord,
	reviewQueue,
	meaningOf,
	saveExplanation,
	saveMeaning,
	saveWord,
	setLearned,
	wordStatus,
	type NewWord,
} from './db';
import { gradeWord, previewGrades } from './schedule';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = Date.parse('2026-01-01T00:00:00Z');

function newWord(term: string, sentence = `I saw ${term}.`, url = 'https://a.test/'): NewWord {
	return {
		term,
		translation: `${term} 的翻譯`,
		senses: [{ pos: 'n', terms: ['甲'] }],
		context: { sentence, url, title: 'A' },
	};
}

async function stored(id: string) {
	const word = await db.words.get(id);
	if (!word) throw new Error(`${id} is not saved`);
	return word;
}

beforeEach(async () => {
	await db.words.clear();
	await db.reviews.clear();
});

describe('saving', () => {
	test('stores a new word under its normalized term, due at once', async () => {
		await saveWord(newWord('Look Up'), START);
		expect(await stored('look up')).toEqual({
			id: 'look up',
			term: 'Look Up',
			translation: 'Look Up 的翻譯',
			senses: [{ pos: 'n', terms: ['甲'] }],
			contexts: [
				{ sentence: 'I saw Look Up.', url: 'https://a.test/', title: 'A', savedAt: START },
			],
			createdAt: START,
			dueAt: START,
			card: null,
		});
	});

	test('adds the translation of a sentence later, and only to that sentence', async () => {
		await saveWord(newWord('Fox', 'A fox.'), START);
		await saveWord(newWord('Fox', 'Two foxes.'), START + 1);
		await saveExplanation('Fox', 'A fox.', { sentence: '一隻狐狸。', meaning: '狐狸' });
		const { contexts } = await stored('fox');
		expect(contexts.map(({ translation }) => translation)).toEqual(['一隻狐狸。', undefined]);
	});

	test('uses the meaning in the latest sentence until the reader writes one', async () => {
		await saveWord(newWord('bank', 'A bank.'), START);
		expect(meaningOf(await stored('bank'))).toBe('bank 的翻譯');
		await saveExplanation('bank', 'A bank.', { sentence: '一家銀行。', meaning: '銀行' });
		expect(meaningOf(await stored('bank'))).toBe('銀行');

		await saveMeaning('bank', '岸邊');
		const later = newWord('bank', 'The bank.');
		await saveWord({ ...later, context: { ...later.context, meaning: '銀行' } }, START + 1);
		await saveExplanation('bank', 'A bank.', { sentence: '一家銀行。', meaning: '銀行' });
		expect(meaningOf(await stored('bank'))).toBe('岸邊');
		await expect(saveMeaning('gone', '無')).rejects.toThrow('no longer saved');
	});

	test('ignores the same sentence from the same page', async () => {
		await saveWord(newWord('fox', 'A fox.'), START);
		await saveWord(newWord('Fox', 'A fox.'), START + 1);
		expect(await db.words.count()).toBe(1);
		expect((await stored('fox')).contexts).toHaveLength(1);
	});

	test('adds a new sentence, or the same sentence from another page', async () => {
		await saveWord(newWord('fox', 'A fox.', 'https://a.test/'), START);
		await saveWord(newWord('fox', 'Two foxes.', 'https://a.test/'), START + 1);
		await saveWord(newWord('fox', 'A fox.', 'https://b.test/'), START + 2);
		const { contexts } = await stored('fox');
		expect(contexts.map(({ sentence, url }) => [sentence, url])).toEqual([
			['A fox.', 'https://a.test/'],
			['Two foxes.', 'https://a.test/'],
			['A fox.', 'https://b.test/'],
		]);
	});

	test('keeps the review progress of a word saved again', async () => {
		await saveWord(newWord('fox', 'A fox.'), START);
		await gradeWord('fox', Rating.Good, new Date(START));
		const reviewed = await stored('fox');
		await saveWord(newWord('fox', 'Two foxes.'), START + DAY);
		const saved = await stored('fox');
		expect(saved.contexts).toHaveLength(2);
		expect(saved.card).toEqual(reviewed.card);
		expect(saved.card).not.toBeNull();
		expect(saved.dueAt).toBe(reviewed.dueAt);
	});

	test('keeps both changes when a save and a grade overlap', async () => {
		await saveWord(newWord('fox', 'A fox.'), START);
		await Promise.all([
			saveWord(newWord('fox', 'Two foxes.'), START),
			gradeWord('fox', Rating.Good, new Date(START)),
			saveWord(newWord('fox', 'Three foxes.'), START),
		]);
		const word = await stored('fox');
		expect(word.contexts).toHaveLength(3);
		expect(word.dueAt).toBeGreaterThan(START);
	});
});

describe('an inflection of a saved word', () => {
	const conduct = { ...newWord('conduct', 'They conduct research.'), senses: [{ pos: 'v', terms: ['進行'] }] };
	const conducted = { ...newWord('conducted', 'She conducted it.'), senses: conduct.senses };

	test('is the same word, also after it was learned', async () => {
		await saveWord(conduct, START);
		expect(await wordStatus('conducted')).toBe('learning');
		await setLearned('conduct', true, START);
		expect(await wordStatus('Conducted')).toBe('learned');
		expect(await wordStatus('conductor')).toBe('new');
	});

	test('adds its sentence to that word, which is then learned again', async () => {
		await saveWord(conduct, START);
		await setLearned('conducted', true, START);
		await saveWord(conducted, START + 1);
		await saveExplanation('conducted', 'She conducted it.', { sentence: '她進行了。', meaning: '進行' });
		expect(await db.words.count()).toBe(1);
		const word = await stored('conduct');
		expect(word.learnedAt).toBeUndefined();
		expect(word.contexts.map(({ translation }) => translation)).toEqual([undefined, '她進行了。']);
	});

	test('stays a word of its own when it was saved as one', async () => {
		await saveWord(conducted, START);
		await db.words.add({ ...(await stored('conducted')), id: 'conduct', term: 'conduct' });
		await setLearned('conducted', true, START);
		expect(await wordStatus('conducted')).toBe('learned');
		expect(await wordStatus('conduct')).toBe('learning');
	});
});

describe('restoring a deleted word', () => {
	test('brings back its progress and keeps a context saved meanwhile', async () => {
		await saveWord(newWord('fox', 'A fox.'), START);
		await gradeWord('fox', Rating.Good, new Date(START));
		const deleted = await stored('fox');
		await db.words.delete('fox');
		await saveWord(newWord('fox', 'Two foxes.'), START + 1);

		await restoreWord(deleted);
		const word = await stored('fox');
		expect(word.card).toEqual(deleted.card);
		expect(word.contexts.map(({ sentence }) => sentence)).toEqual(['A fox.', 'Two foxes.']);
	});
});

describe('grading', () => {
	test('moves the word to the previewed time and records one review', async () => {
		await saveWord(newWord('fox'), START);
		const now = new Date(START + MINUTE);
		const options = previewGrades(await stored('fox'), now);
		expect(options.map(({ grade }) => grade)).toEqual([
			Rating.Again,
			Rating.Hard,
			Rating.Good,
			Rating.Easy,
		]);

		await gradeWord('fox', Rating.Good, now);
		expect((await stored('fox')).dueAt).toBe(options[2]!.dueAt);
		expect(await db.reviews.toArray()).toMatchObject([
			{ wordId: 'fox', reviewedAt: now.getTime(), log: { rating: Rating.Good } },
		]);
	});

	test('continues from the stored card', async () => {
		await saveWord(newWord('fox'), START);
		await gradeWord('fox', Rating.Good, new Date(START));
		const first = await stored('fox');
		await gradeWord('fox', Rating.Good, new Date(first.dueAt));
		const second = await stored('fox');
		expect(second.dueAt - first.dueAt).toBeGreaterThan(first.dueAt - START);
		expect(await db.reviews.count()).toBe(2);
	});

	test('counts a repeated grade once', async () => {
		await saveWord(newWord('fox'), START);
		await Promise.all([
			gradeWord('fox', Rating.Good, new Date(START)),
			gradeWord('fox', Rating.Again, new Date(START)),
		]);
		expect(await db.reviews.count()).toBe(1);
	});

	test('leaves the word unchanged when the review cannot be recorded', async () => {
		await saveWord(newWord('fox'), START);
		const before = await stored('fox');
		const add = vi.spyOn(db.reviews, 'add').mockRejectedValueOnce(new Error('disk full'));
		await expect(gradeWord('fox', Rating.Good, new Date(START))).rejects.toThrow('disk full');
		add.mockRestore();
		expect(await stored('fox')).toEqual(before);
	});
});

describe('the review queue', () => {
	test('is empty for an empty dictionary', async () => {
		expect(await reviewQueue(START)).toEqual({ due: [], nextDueAt: null });
	});

	test('lists due words, oldest first, and says when the next one is due', async () => {
		await saveWord(newWord('later'), START + 2 * MINUTE);
		await saveWord(newWord('second'), START + MINUTE);
		await saveWord(newWord('first'), START);

		const queue = await reviewQueue(START + MINUTE);
		expect(queue.due.map(({ id }) => id)).toEqual(['first', 'second']);
		expect(queue.nextDueAt).toBe(START + 2 * MINUTE);
	});

	test('drops a word once it is graded and brings it back when it is due', async () => {
		await saveWord(newWord('fox'), START);
		await gradeWord('fox', Rating.Good, new Date(START));
		const { due, nextDueAt } = await reviewQueue(START);
		expect(due).toEqual([]);
		expect((await reviewQueue(nextDueAt!)).due.map(({ id }) => id)).toEqual(['fox']);
	});
});

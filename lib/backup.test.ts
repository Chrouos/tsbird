import 'fake-indexeddb/auto';
import { Rating } from 'ts-fsrs';
import { beforeEach, expect, test } from 'vitest';
import { createBackup, readBackup, restoreBackup } from './backup';
import { db, meaningOf, saveMeaning, saveWord, setLearned, type NewWord } from './db';
import { gradeWord } from './schedule';

const START = Date.parse('2026-01-01T00:00:00Z');
const DAY = 24 * 60 * 60_000;

function newWord(term: string, sentence = `I saw ${term}.`, meaning?: string): NewWord {
	return {
		term,
		translation: `${term} 的翻譯`,
		senses: [{ pos: 'n', terms: ['甲'] }],
		context: { sentence, meaning, url: 'https://a.test/', title: 'A' },
	};
}

const contents = async () => ({
	words: await db.words.toArray(),
	reviews: (await db.reviews.toArray()).map(({ id: _, ...review }) => review),
});
const clear = () => Promise.all([db.words.clear(), db.reviews.clear()]);
const restore = async (text: string) => {
	const backup = readBackup(text);
	if (!backup) throw new Error('The backup was refused');
	return restoreBackup(backup);
};

beforeEach(clear);

test('brings everything back into an empty dictionary, and reviews go on', async () => {
	await saveWord(newWord('fox', 'A fox.'), START);
	await saveWord(newWord('fox', 'Two foxes.'), START + 1);
	await saveWord(newWord('look up'), START);
	await saveWord(newWord('known'), START);
	await setLearned('known', true, START);
	await saveMeaning('look up', '查');
	await gradeWord('fox', Rating.Good, new Date(START));
	const before = await contents();
	const backup = await createBackup();

	await clear();
	expect(await restore(backup)).toEqual({ added: 3, merged: 0 });
	expect(await contents()).toEqual(before);
	const { dueAt } = (await db.words.get('fox'))!;
	await gradeWord('fox', Rating.Good, new Date(dueAt));
	expect(await db.reviews.count()).toBe(2);
});

test('changes nothing when it is restored again', async () => {
	await saveWord(newWord('fox'), START);
	await gradeWord('fox', Rating.Good, new Date(START));
	const before = await contents();
	const backup = await createBackup();
	expect(await restore(backup)).toEqual({ added: 0, merged: 1 });
	expect(await contents()).toEqual(before);
});

test('an old backup does not undo later progress or remove words', async () => {
	await saveWord(newWord('fox', 'A fox.'), START);
	const backup = await createBackup();
	await gradeWord('fox', Rating.Good, new Date(START + DAY));
	await saveWord(newWord('fox', 'Two foxes.'), START + DAY);
	await saveWord(newWord('new'), START + DAY);
	const before = await contents();
	await restore(backup);
	expect(await contents()).toEqual(before);
});

test('gives a word that was saved again its old progress, meaning and sentences', async () => {
	await saveWord(newWord('fox', 'A fox.'), START);
	await saveMeaning('fox', '我的狐狸');
	await gradeWord('fox', Rating.Good, new Date(START));
	const old = (await db.words.get('fox'))!;
	const backup = await createBackup();

	await clear();
	await saveWord(newWord('fox', 'Two foxes.', '兩隻狐狸'), START + DAY);
	await restore(backup);
	const word = (await db.words.get('fox'))!;
	expect(word.card).toEqual(old.card);
	expect(word.dueAt).toBe(old.dueAt);
	expect(word.contexts.map(({ sentence }) => sentence)).toEqual(['A fox.', 'Two foxes.']);
	expect(meaningOf(word)).toBe('我的狐狸');
});

test("keeps the reader's own meaning when the other copy has more reviews", async () => {
	await saveWord(newWord('fox'), START);
	await saveMeaning('fox', '我的狐狸');
	const backup = await createBackup();
	await clear();
	await saveWord(newWord('fox', 'Two foxes.', '兩隻狐狸'), START + DAY);
	await gradeWord('fox', Rating.Good, new Date(START + DAY));
	await restore(backup);
	const word = (await db.words.get('fox'))!;
	expect(word.card).not.toBeNull();
	expect(meaningOf(word)).toBe('我的狐狸');
});

test('refuses files that are damaged or something else', async () => {
	await saveWord(newWord('fox'), START);
	await gradeWord('fox', Rating.Good, new Date(START));
	const text = await createBackup();
	expect(readBackup(text)).not.toBeNull();

	const broken = (change: (backup: any) => void) => {
		const backup = JSON.parse(text);
		change(backup);
		return readBackup(JSON.stringify(backup));
	};
	expect(readBackup(text.slice(0, -20))).toBeNull();
	expect(readBackup('null')).toBeNull();
	expect(readBackup('{"words":[]}')).toBeNull();
	expect(broken((backup) => (backup.version = 2))).toBeNull();
	expect(broken(({ words }) => (words[0].id = 'cat'))).toBeNull();
	expect(broken(({ words }) => delete words[0].contexts[0].sentence)).toBeNull();
	expect(broken(({ words }) => (words[0].senses = [{ pos: 'n' }]))).toBeNull();
	expect(broken(({ words }) => (words[0].dueAt = 'soon'))).toBeNull();
	expect(broken(({ words }) => (words[0].card.lastReviewAt = 'soon'))).toBeNull();
	expect(broken(({ words }) => delete words[0].card.stability)).toBeNull();
	expect(broken(({ reviews }) => (reviews[0].reviewedAt = null))).toBeNull();
});

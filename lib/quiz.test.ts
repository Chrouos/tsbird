import { expect, test } from 'vitest';
import { isQuizzable, quizOptions } from './quiz';

const word = (term: string, translation: string, pos = 'n', terms = [translation]) => ({
	id: term,
	term,
	translation,
	senses: [{ pos, terms }],
	contexts: [],
});

test('offers the right meaning and three different wrong ones', () => {
	const fox = word('fox', '狐狸');
	for (let run = 0; run < 50; run++) {
		const options = quizOptions(fox, [fox, word('dog', '狗'), word('hound', '狗')]);
		expect(options).toHaveLength(4);
		expect(new Set(options).size).toBe(4);
		expect(options).toContain('狐狸');
		expect(options).toContain('狗');
	}
});

test('never offers another meaning of the same word', () => {
	const conduct = word('conduct', '行為', 'n', ['行為', '舉動']);
	for (let run = 0; run < 50; run++) {
		expect(quizOptions(conduct, [word('act', '舉動')])).not.toContain('舉動');
	}
});

test('prefers words of the same kind and leaves sentences out', () => {
	const words = [
		word('run', '跑', 'v'),
		word('cat', '貓'),
		word('dog', '狗'),
		word('pig', '豬'),
		word('The fox ran away quickly.', '狐狸很快跑掉了。'),
	];
	expect(quizOptions(word('fox', '狐狸'), words).sort()).toEqual(['狐狸', '狗', '豬', '貓'].sort());
});

test('asks for the meaning in the sentence', () => {
	const context = { sentence: 'Superior agility.', url: '', title: '', savedAt: 0, meaning: '卓越' };
	const superior = { ...word('superior', '長者'), contexts: [context] };
	const options = quizOptions(superior, []);
	expect(options).toContain('卓越');
	expect(options).not.toContain('長者');
});

test('asks about words and short phrases only', () => {
	expect(isQuizzable({ term: 'give up' })).toBe(true);
	expect(isQuizzable({ term: 'The fox ran away quickly.' })).toBe(false);
});

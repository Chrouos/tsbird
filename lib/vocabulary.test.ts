import { expect, test } from 'vitest';
import { isLearned, levelOf } from './mastery';
import { formsOf, Vocabulary, type Entry } from './vocabulary';

const senses = (...kinds: string[]) => kinds.map((pos) => ({ pos, terms: [] }));
const entry = (id: string, ...kinds: string[]): Entry => ({
	id,
	meaning: '',
	level: 1,
	forms: formsOf({ id, senses: senses(...kinds) }),
});
const inText = (text: string, ...entries: Entry[]) =>
	new Vocabulary(entries).find(text).map(({ start, end }) => text.slice(start, end));

test.each([
	['conduct', ['v'], 'He conducts, conducted and is conducting.', ['conducts', 'conducted', 'conducting']],
	['carry', ['vt'], 'carries carried carrying', ['carries', 'carried', 'carrying']],
	['make', ['v'], 'makes making maked', ['makes', 'making', 'maked']],
	['stop', ['v'], 'stopped stopping stops', ['stopped', 'stopping', 'stops']],
	['library', ['n'], 'Two libraries. The library’s door.', ['libraries', 'library']],
	['car', ['n'], 'cars cared caring car', ['cars', 'car']],
	['go', ['v'], 'gos goes go', ['go']],
])('finds the inflections of %s', (id, kinds, text, expected) => {
	expect(inText(text, entry(id, ...kinds))).toEqual(expected);
});

test('leaves out longer words that only contain a saved one', () => {
	expect(inText('misconduct conductor re-conduct', entry('conduct', 'v'))).toEqual([]);
});

test('finds a phrase before its words, across a line break but not across a comma', () => {
	const entries = [entry('give up'), entry('give', 'v')];
	expect(inText('give\n up, give, up', ...entries)).toEqual(['give\n up', 'give']);
});

test('prefers a saved word to an inflection of another one', () => {
	const vocabulary = new Vocabulary([entry('find', 'v'), entry('finds', 'n')]);
	expect(vocabulary.match('finds')?.id).toBe('finds');
	expect(vocabulary.match('Finding')?.id).toBe('find');
	expect(vocabulary.match('find it')).toBeUndefined();
});

test('knows the lemma of a word that was saved inflected', () => {
	expect(formsOf({ id: 'ran', lemma: 'run', senses: senses('v') })).toEqual(
		expect.arrayContaining(['ran', 'run', 'runs', 'running']),
	);
});

test('a word moves up with its memory until it is learned', () => {
	const after = (stability: number) => ({ card: { stability } as never, learnedAt: undefined });
	expect(levelOf({ card: null })).toBe(1);
	expect([1, 4, 11].map((days) => levelOf(after(days)))).toEqual([1, 2, 3]);
	expect([20, 21].map((days) => isLearned(after(days)))).toEqual([false, true]);
	expect(isLearned({ card: null, learnedAt: 5 })).toBe(true);
});

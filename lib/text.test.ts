import { describe, expect, test } from 'vitest';
import { hasLatinLetters, normalizeTerm, sentenceAround, splitAtTerm } from './text';

function sentenceFor(text: string, selected: string) {
	const start = text.indexOf(selected);
	return sentenceAround(text, start, start + selected.length);
}

describe('normalizeTerm', () => {
	test('trims, collapses whitespace and lowercases', () => {
		expect(normalizeTerm('  Look \n  Up ')).toBe('look up');
	});
});

describe('hasLatinLetters', () => {
	test.each([
		['word', true],
		['中文 café', true],
		['中文', false],
		['123 !?', false],
	])('%s -> %s', (text, expected) => {
		expect(hasLatinLetters(text)).toBe(expected);
	});
});

describe('sentenceAround', () => {
	const text = 'First one here. The quick fox jumps! Is it last?';

	test('returns only the sentence that holds the selection', () => {
		expect(sentenceFor(text, 'fox')).toBe('The quick fox jumps!');
	});

	test('returns both sentences when the selection crosses them', () => {
		expect(sentenceFor(text, 'jumps! Is')).toBe('The quick fox jumps! Is it last?');
	});

	test('ignores whitespace at the edges of the selection', () => {
		expect(sentenceFor(text, ' The quick fox jumps! ')).toBe('The quick fox jumps!');
	});

	test('keeps a decimal number inside its sentence', () => {
		expect(sentenceFor('It cost 3.5 dollars. Cheap.', 'cost')).toBe('It cost 3.5 dollars.');
	});

	test('treats a line break as the end of a sentence', () => {
		expect(sentenceFor('A heading\nThe body text.', 'body')).toBe('The body text.');
	});
});

describe('splitAtTerm', () => {
	test('ignores case and keeps the sentence spelling', () => {
		expect(splitAtTerm('Foxes run. Fox!', 'fox')).toEqual({
			before: 'Foxes run. ',
			match: 'Fox',
			after: '!',
		});
	});

	test('falls back to part of a word', () => {
		expect(splitAtTerm('Foxes run.', 'fox')?.match).toBe('Fox');
	});

	test('treats punctuation in the term literally', () => {
		expect(splitAtTerm('I like C++ (a lot).', 'C++ (a')?.match).toBe('C++ (a');
	});

	test('returns null when the sentence does not contain the term', () => {
		expect(splitAtTerm('Nothing here.', 'fox')).toBeNull();
	});
});

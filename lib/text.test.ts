import { describe, expect, test } from 'vitest';
import {
	hasLatinLetters,
	isChinese,
	isEnglishProse,
	normalizeTerm,
	sentenceAround,
	splitAtTerm,
	splitIntoParts,
	withoutListMarker,
} from './text';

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

describe('splitIntoParts', () => {
	test('breaks between sentences', () => {
		expect(splitIntoParts('One two. Three four. Five.', 21)).toEqual(['One two. Three four.', 'Five.']);
	});

	test('cuts a sentence that is too long by itself and loses nothing', () => {
		const parts = splitIntoParts('a'.repeat(25), 10);
		expect(parts.map((part) => part.length)).toEqual([10, 10, 5]);
	});
});

test.each([
	['The new law was struck down.', true],
	['Sign in', false],
	['$1,299', false],
	['這是一段中文 with a few English words', false],
	['這個模型叫做 Claude Opus 而且它在這裡表現得很好，比其他模型都還要好得多了', false],
])('isEnglishProse(%j) is %s', (text, expected) => {
	expect(isEnglishProse(text)).toBe(expected);
});

test.each([
	['2. Project Analyst, Associate', 'Project Analyst, Associate'],
	['(3) Submit the form', 'Submit the form'],
	['• Track milestones', 'Track milestones'],
	['3.5 million people left', '3.5 million people left'],
	['1984. A novel', '1984. A novel'],
	['-able is a suffix', '-able is a suffix'],
])('withoutListMarker(%j) is %j', (text, expected) => {
	expect(withoutListMarker(text)).toBe(expected);
});

test.each([
	['這些我們也是說他的是成癮行為 好', true],
	['我用 iPhone 拍的', true],
	["It's just, nature of being a superhero", false],
	['She said 你好 to me', false],
	['♪ 123', false],
])('isChinese(%j) is %s', (text, expected) => {
	expect(isChinese(text)).toBe(expected);
});

import { expect, test } from 'vitest';
import { partOfSpeech } from './part-of-speech';

test.each([
	['felt', 'It was the only thing for which he felt guilt.', 'verb'],
	['paper', 'She read the paper on the train.', 'noun'],
	['colder', 'It is growing colder.', 'adjective'],
	['gave up', 'He gave up the plan.', 'verb'],
	['missing', 'A fox ran.', null],
])('finds what %s is', (term, sentence, expected) => {
	expect(partOfSpeech(sentence, term)).toBe(expected);
});

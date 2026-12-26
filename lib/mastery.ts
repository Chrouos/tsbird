import type { Word } from './db';

/** How well a word is known. Each right answer in a row moves it up by about one level. */
export type Level = 1 | 2 | 3;

/** Days that the memory of a word is expected to last. */
const LEVEL_2_DAYS = 2;
const LEVEL_3_DAYS = 10;
const LEARNED_DAYS = 21;

type Progress = Pick<Word, 'learnedAt' | 'card'>;

/** Learned by the reader's own word, or because the reviews show it. */
export function isLearned({ learnedAt, card }: Progress): boolean {
	return learnedAt !== undefined || (card?.stability ?? 0) >= LEARNED_DAYS;
}

export function levelOf({ card }: Pick<Word, 'card'>): Level {
	const days = card?.stability ?? 0;
	return days >= LEVEL_3_DAYS ? 3 : days >= LEVEL_2_DAYS ? 2 : 1;
}

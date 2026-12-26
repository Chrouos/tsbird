import { watchStored } from './stored';
import { Vocabulary, type Entry } from './vocabulary';

export const VOCABULARY_KEY = 'vocabulary';

/** Calls back with the current words and again after each change. Returns how to stop. */
export function watchVocabulary(onChange: (vocabulary: Vocabulary) => void): () => void {
	return watchStored(VOCABULARY_KEY, (stored) =>
		onChange(new Vocabulary(Array.isArray(stored) ? (stored as Entry[]) : [])),
	);
}

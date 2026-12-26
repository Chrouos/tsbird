import { browser } from 'wxt/browser';
import { db, meaningOf } from './db';
import { isLearned } from './mastery';
import { isQuizzable } from './quiz';
import { toEntry } from './vocabulary';
import { VOCABULARY_KEY } from './vocabulary-watch';

/**
 * Pages cannot open the dictionary, so they read this copy of the words that are still
 * being learned. Call it after every change to the dictionary.
 */
export function publishVocabulary(): Promise<void> {
	return navigator.locks.request('tsbird-vocabulary', async () => {
		const words = await db.words.toArray();
		const entries = words
			.filter((word) => !isLearned(word) && isQuizzable(word))
			.map((word) => toEntry(word, meaningOf(word)));
		const { [VOCABULARY_KEY]: stored } = await browser.storage.local.get(VOCABULARY_KEY);
		// Every open page looks for its words again after a change.
		if (JSON.stringify(stored) === JSON.stringify(entries)) return;
		await browser.storage.local.set({ [VOCABULARY_KEY]: entries });
	});
}

import { DefaultScheduler, type Grade } from 'ts-fsrs';
import { db, type Word } from './db';

// Loaded before any transaction starts, because awaiting anything except Dexie
// inside a transaction commits it early. The scheduler uses dynamic import, so
// the background service worker must never import this module's values.
const scheduler = await DefaultScheduler();

export type ReviewCard = ReturnType<typeof scheduler.newCard>;
export type ReviewLog = ReturnType<typeof scheduler.review>['revlog'];
export type GradeOption = { grade: Grade; dueAt: number };

export function previewGrades(word: Word, now = new Date()): GradeOption[] {
	const card = word.card ?? scheduler.newCard({ now });
	return [...scheduler.preview({ card, now })].map(({ grade, card: next }) => ({
		grade,
		dueAt: next.dueAt.getTime(),
	}));
}

/** Does nothing when the word is gone or no longer due, so a repeated grade counts once. */
export function gradeWord(wordId: string, grade: Grade, now = new Date()): Promise<void> {
	return db.transaction('rw', db.words, db.reviews, async () => {
		const word = await db.words.get(wordId);
		if (!word || word.dueAt > now.getTime()) return;

		const card = word.card ?? scheduler.newCard({ now });
		const next = scheduler.review({ card, grade, now });
		await db.words.put({ ...word, card: next.card, dueAt: next.card.dueAt.getTime() });
		await db.reviews.add({ wordId, reviewedAt: now.getTime(), log: next.revlog });
	});
}

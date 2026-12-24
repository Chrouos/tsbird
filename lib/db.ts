import { Dexie, type Table } from 'dexie';
import type { ReviewCard, ReviewLog } from './schedule';
import { normalizeTerm } from './text';
import type { Translation } from './translate';

export type Context = { sentence: string; url: string; title: string; savedAt: number };

export type Word = Translation & {
	/** Normalized term. */
	id: string;
	term: string;
	contexts: Context[];
	createdAt: number;
	dueAt: number;
	/** null until the first review. */
	card: ReviewCard | null;
};

export type Review = { id?: number; wordId: string; reviewedAt: number; log: ReviewLog };

export type NewWord = Translation & { term: string; context: Omit<Context, 'savedAt'> };

class TsbirdDatabase extends Dexie {
	declare words: Table<Word, string>;
	declare reviews: Table<Review, number>;

	constructor() {
		super('tsbird');
		this.version(1).stores({ words: 'id, createdAt, dueAt', reviews: '++id, wordId' });
	}
}

export const db = new TsbirdDatabase();

export function saveWord({ context, ...entry }: NewWord, now = Date.now()): Promise<void> {
	return db.transaction('rw', db.words, async () => {
		const id = normalizeTerm(entry.term);
		const word = (await db.words.get(id)) ?? {
			...entry,
			id,
			contexts: [],
			createdAt: now,
			dueAt: now,
			card: null,
		};
		await db.words.put({
			...word,
			contexts: addContext(word.contexts, { ...context, savedAt: now }),
		});
	});
}

/** Puts a deleted word back, keeping any context saved since the deletion. */
export function restoreWord(word: Word): Promise<void> {
	return db.transaction('rw', db.words, async () => {
		const current = await db.words.get(word.id);
		const contexts = (current?.contexts ?? []).reduce(addContext, word.contexts);
		await db.words.put({ ...word, contexts });
	});
}

export type ReviewQueue = { due: Word[]; nextDueAt: number | null };

export async function reviewQueue(now = Date.now()): Promise<ReviewQueue> {
	const due = await db.words.where('dueAt').belowOrEqual(now).sortBy('dueAt');
	const next = await db.words.where('dueAt').above(now).first();
	return { due, nextDueAt: next?.dueAt ?? null };
}

function addContext(contexts: Context[], added: Context): Context[] {
	const known = contexts.some(
		({ sentence, url }) => sentence === added.sentence && url === added.url,
	);
	return known ? contexts : [...contexts, added];
}

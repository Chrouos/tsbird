import { Dexie, type Table } from 'dexie';
import type { Explanation } from './context';
import { isLearned } from './mastery';
import type { ReviewCard, ReviewLog } from './schedule';
import { normalizeTerm } from './text';
import type { Translation } from './translate';
import { toEntry, Vocabulary } from './vocabulary';

export type Context = {
	sentence: string;
	/** Missing when the word was saved before the sentence was translated. */
	translation?: string;
	/** What the word means in this sentence, when that is known. */
	meaning?: string;
	url: string;
	title: string;
	savedAt: number;
};

export type Word = Translation & {
	/** Normalized term. */
	id: string;
	term: string;
	contexts: Context[];
	createdAt: number;
	/** The reader wrote the translation, so nothing may replace it. */
	isEdited?: boolean;
	/** Set when the reader says that they know the word. It is no longer reviewed then. */
	learnedAt?: number;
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

/**
 * The id of the saved word that a term is, also when the term is an inflection of it.
 * Pages cannot tell for learned words, because they only get those still being learned.
 */
async function findId(term: string): Promise<string> {
	const id = normalizeTerm(term);
	if (await db.words.get(id)) return id;
	const entries = (await db.words.toArray()).map((word) => toEntry(word, meaningOf(word)));
	return new Vocabulary(entries).match(id)?.id ?? id;
}

export function saveWord({ context, ...entry }: NewWord, now = Date.now()): Promise<void> {
	return db.transaction('rw', db.words, async () => {
		const id = await findId(entry.term);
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
			// Adding it again means that it is not known after all.
			learnedAt: undefined,
			// Words saved by an older version have none.
			phonetic: word.phonetic ?? entry.phonetic,
			contexts: addContext(word.contexts, {
				...context,
				meaning: word.isEdited ? undefined : context.meaning,
				savedAt: now,
			}),
		});
	});
}

/** The meaning to show and to ask for: the one in the latest sentence, if it is known. */
export function meaningOf({ translation, contexts }: Pick<Word, 'translation' | 'contexts'>): string {
	return contexts.at(-1)?.meaning ?? translation;
}

/** Replaces every meaning that was found automatically with the reader's own. */
export async function saveMeaning(id: string, meaning: string) {
	const changed = await db.words.update(id, (word) => {
		word.translation = meaning;
		for (const context of word.contexts) delete context.meaning;
		word.isEdited = true;
	});
	if (changed === 0) throw new Error(`${id} is no longer saved`);
}

export type WordStatus = 'new' | 'learning' | 'learned';

export async function wordStatus(term: string): Promise<WordStatus> {
	const word = await db.words.get(await findId(term));
	return !word ? 'new' : isLearned(word) ? 'learned' : 'learning';
}

/** A word that is learned again starts over when its reviews had already shown it is known. */
export async function setLearned(term: string, learned: boolean, now = Date.now()) {
	const id = await findId(term);
	const changed = await db.words.where('id').equals(id).modify((word) => {
		if (learned) {
			word.learnedAt = now;
			return;
		}
		delete word.learnedAt;
		if (isLearned(word)) Object.assign(word, { card: null, dueAt: now });
	});
	if (changed === 0) throw new Error(`${id} is no longer saved`);
}

/** Fills in what the model says about a sentence that was saved before it was ready. */
export async function saveExplanation(
	term: string,
	sentence: string,
	{ sentence: translation, meaning: found, likely }: Explanation,
) {
	const meaning = found ?? likely;
	await db.words
		.where('id')
		.equals(await findId(term))
		.modify((word) => {
			for (const context of word.contexts) {
				if (context.sentence !== sentence) continue;
				context.translation ??= translation;
				if (meaning && !word.isEdited) context.meaning ??= meaning;
			}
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

/**
 * Joins two copies of one word. The progress comes from the copy that was reviewed last, or
 * from the older one when that does not tell. Sentences and the reader's own meaning stay.
 */
export function mergeWords(current: Word, saved: Word): Word {
	const reviewed = lastReview(saved) - lastReview(current);
	const prefersSaved = reviewed > 0 || (reviewed === 0 && saved.createdAt < current.createdAt);
	const [base, other] = prefersSaved ? [saved, current] : [current, saved];
	const contexts = other.contexts
		.reduce(addContext, base.contexts)
		.toSorted((a, b) => a.savedAt - b.savedAt);
	const edited = [base, other].find(({ isEdited }) => isEdited);
	if (!edited) return { ...base, contexts };
	return {
		...base,
		translation: edited.translation,
		isEdited: true,
		contexts: contexts.map(({ meaning: _, ...context }) => context),
	};
}

const lastReview = ({ card }: Word) => card?.lastReviewAt?.getTime() ?? 0;

export function countDue(now = Date.now()): Promise<number> {
	return db.words.where('dueAt').belowOrEqual(now).and(isReviewed).count();
}

const isReviewed = (word: Word) => word.learnedAt === undefined;

export type ReviewQueue = { due: Word[]; nextDueAt: number | null };

export async function reviewQueue(now = Date.now()): Promise<ReviewQueue> {
	const due = await db.words.where('dueAt').belowOrEqual(now).and(isReviewed).sortBy('dueAt');
	const next = await db.words.where('dueAt').above(now).and(isReviewed).first();
	return { due, nextDueAt: next?.dueAt ?? null };
}

function addContext(contexts: Context[], added: Context): Context[] {
	const known = contexts.some(
		({ sentence, url }) => sentence === added.sentence && url === added.url,
	);
	return known ? contexts : [...contexts, added];
}

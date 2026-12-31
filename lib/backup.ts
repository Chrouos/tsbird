import { db, mergeWords, type Context, type Review, type Word } from './db';
import type { ReviewCard } from './schedule';
import { normalizeTerm } from './text';

const VERSION = 1;

export type Backup = { words: Word[]; reviews: Omit<Review, 'id'>[] };
export type Restored = { added: number; merged: number };

/** Everything in the dictionary, with all sentences and the progress of the reviews. */
export function createBackup(): Promise<string> {
	return db.transaction('r', db.words, db.reviews, async () => {
		const words = await db.words.toArray();
		const reviews = (await db.reviews.toArray()).map(({ id: _, ...review }) => review);
		return JSON.stringify({ app: 'tsbird', version: VERSION, words, reviews });
	});
}

/** Returns null when any part of the file is not as `createBackup` writes it. */
export function readBackup(text: string): Backup | null {
	let file: unknown;
	try {
		file = JSON.parse(text, reviveDate);
	} catch {
		return null;
	}
	if (!isRecord(file) || file.app !== 'tsbird' || file.version !== VERSION) return null;
	const { words, reviews } = file;
	return isListOf(words, isWord) && isListOf(reviews, isReview) ? { words, reviews } : null;
}

/** Adds to the dictionary and removes nothing. Restoring the same file again changes nothing. */
export function restoreBackup({ words, reviews }: Backup): Promise<Restored> {
	return db.transaction('rw', db.words, db.reviews, async () => {
		const current = new Map((await db.words.toArray()).map((word) => [word.id, word]));
		let merged = 0;
		await db.words.bulkPut(
			words.map((word) => {
				const known = current.get(word.id);
				if (!known) return word;
				merged++;
				return mergeWords(known, word);
			}),
		);
		const keyOf = ({ wordId, reviewedAt }: Omit<Review, 'id'>) => `${reviewedAt} ${wordId}`;
		const recorded = new Set((await db.reviews.toArray()).map(keyOf));
		await db.reviews.bulkAdd(reviews.filter((review) => !recorded.has(keyOf(review))));
		return { added: words.length - merged, merged };
	});
}

const DATES = new Set(['dueAt', 'lastReviewAt', 'reviewTime']);

/** The scheduler keeps dates in its cards, and JSON turns them into text. The `dueAt` of a word is a number. */
function reviveDate(key: string, value: unknown): unknown {
	return DATES.has(key) && typeof value === 'string' ? new Date(value) : value;
}

type Check<Value> = (value: unknown) => value is Value;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const isListOf = <Item>(value: unknown, isItem: Check<Item>): value is Item[] =>
	Array.isArray(value) && value.every(isItem);
const isText = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => Number.isFinite(value);
const isDate = (value: unknown): value is Date =>
	value instanceof Date && !Number.isNaN(value.getTime());
const isMissingOr = (value: unknown, isKind: Check<unknown>) => value === undefined || isKind(value);

function isWord(value: unknown): value is Word {
	return (
		isRecord(value) &&
		isText(value.term) &&
		value.id === normalizeTerm(value.term) &&
		isText(value.translation) &&
		isListOf(value.senses, isSense) &&
		isMissingOr(value.phonetic, isText) &&
		isMissingOr(value.lemma, isText) &&
		isListOf(value.contexts, isContext) &&
		isNumber(value.createdAt) &&
		isMissingOr(value.learnedAt, isNumber) &&
		isMissingOr(value.isEdited, (edited) => typeof edited === 'boolean') &&
		isNumber(value.dueAt) &&
		(value.card === null || isCard(value.card))
	);
}

function isSense(value: unknown): value is Word['senses'][number] {
	return isRecord(value) && isText(value.pos) && isListOf(value.terms, isText);
}

function isContext(value: unknown): value is Context {
	return (
		isRecord(value) &&
		[value.sentence, value.url, value.title].every(isText) &&
		isMissingOr(value.translation, isText) &&
		isMissingOr(value.meaning, isText) &&
		isNumber(value.savedAt)
	);
}

function isCard(value: unknown): value is ReviewCard {
	return (
		isRecord(value) &&
		[value.stability, value.difficulty, value.state, value.reps, value.lapses].every(isNumber) &&
		isDate(value.dueAt) &&
		isDate(value.lastReviewAt)
	);
}

function isReview(value: unknown): value is Omit<Review, 'id'> {
	return (
		isRecord(value) && isText(value.wordId) && isNumber(value.reviewedAt) && isRecord(value.log)
	);
}

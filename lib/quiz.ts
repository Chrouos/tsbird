import { meaningOf, type Word } from './db';

const OPTIONS = 4;

/** Fills a question while the dictionary has too few words of its own. */
const FILLERS = [
	'謹慎的',
	'放棄',
	'環境',
	'逐漸地',
	'說服',
	'珍貴的',
	'證據',
	'延後',
	'熟悉的',
	'衝突',
	'偶爾',
	'承認',
];

/** A whole sentence next to three words gives its own answer away, so it stays a flashcard. */
export function isQuizzable({ term }: Pick<Word, 'term'>): boolean {
	return term.trim().split(/\s+/).length <= 4;
}

/** The right meaning and three wrong ones, in random order. */
export function quizOptions(
	word: Pick<Word, 'id' | 'translation' | 'senses' | 'contexts'>,
	words: Pick<Word, 'id' | 'term' | 'translation' | 'senses' | 'contexts'>[],
	random: () => number = Math.random,
): string[] {
	const answer = meaningOf(word);
	// Another meaning of the same word would be a second right answer.
	const right = new Set([answer, word.translation, ...word.senses.flatMap(({ terms }) => terms)]);
	const kinds = new Set(word.senses.map(({ pos }) => pos));
	const others = shuffle(
		words.filter((other) => other.id !== word.id && isQuizzable(other)),
		random,
	);
	const isSameKind = (other: Pick<Word, 'senses'>) => other.senses.some(({ pos }) => kinds.has(pos));
	const candidates = [
		...others.filter(isSameKind),
		...others.filter((other) => !isSameKind(other)),
	].map(meaningOf);

	const wrong = new Set(
		[...candidates, ...shuffle(FILLERS, random)].filter((translation) => !right.has(translation)),
	);
	return shuffle([answer, ...[...wrong].slice(0, OPTIONS - 1)], random);
}

function shuffle<Item>(items: Item[], random: () => number): Item[] {
	const shuffled = [...items];
	for (let last = shuffled.length - 1; last > 0; last--) {
		const other = Math.floor(random() * (last + 1));
		[shuffled[last], shuffled[other]] = [shuffled[other]!, shuffled[last]!];
	}
	return shuffled;
}

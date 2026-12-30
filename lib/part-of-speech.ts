import nlp from 'compromise/two';
import type { Sense } from './translate.ts';

export type PartOfSpeech = 'noun' | 'verb' | 'adjective' | 'other';

/** The keys of `POS_LABELS` in senses.ts. */
const LABELS: Record<PartOfSpeech, string[]> = {
	noun: ['n'],
	verb: ['v', 'vt', 'vi', 'aux'],
	adjective: ['adj', 'num', 'pron', 'art'],
	other: ['adv', 'prep', 'conj'],
};

export function fitting(senses: Sense[], pos: PartOfSpeech): Sense[] {
	return senses.filter((sense) => LABELS[pos].includes(sense.pos));
}

type Term = { text: string; tags: string[] };

/** What the term, or its first word, is in the sentence. Null when the tagger does not know. */
export function partOfSpeech(sentence: string, term: string): PartOfSpeech | null {
	const [first] = term.trim().toLowerCase().split(/\s+/);
	const parts = nlp(sentence).json({ terms: { tags: true } }) as { terms: Term[] }[];
	const found = parts
		.flatMap(({ terms }) => terms)
		.find(({ text }) => text.toLowerCase().replace(/^\W+|\W+$/g, '') === first);
	const has = (...tags: string[]) => tags.some((tag) => found?.tags.includes(tag));
	if (has('Verb')) return 'verb';
	if (has('Adjective', 'Value')) return 'adjective';
	if (has('Adverb', 'Preposition', 'Conjunction')) return 'other';
	return has('Noun') ? 'noun' : null;
}

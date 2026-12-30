import nlp from 'compromise';
import type { Item } from './corpus.ts';

const seen = new Map<string, string | null>();

/** What the word is in its sentence, as WordNet writes it, or null when the tagger does not say. */
export function tag({ sentence, term }: Pick<Item, 'sentence' | 'term'>): string | null {
	const key = `${term}\n${sentence}`;
	if (seen.has(key)) return seen.get(key)!;
	const [first] = term.toLowerCase().split(' ');
	const terms = nlp(sentence).json({ terms: { tags: true } }).flatMap(({ terms }: any) => terms);
	const tags: string[] = terms.find(({ text }: any) => text.toLowerCase().replace(/^\W+|\W+$/g, '') === first)?.tags ?? [];
	const has = (...names: string[]) => names.some((name) => tags.includes(name));
	const pos = has('Verb') ? 'v' : has('Adjective', 'Value') ? 'a' : has('Adverb', 'Preposition', 'Conjunction') ? 'r' : has('Noun') ? 'n' : null;
	seen.set(key, pos);
	return pos;
}

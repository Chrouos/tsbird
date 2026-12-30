import type { Item, Synset } from './corpus.ts';

/**
 * right: a Chinese word of the sense that people chose.
 * near: a Chinese word of a sense directly related to it. Not counted as wrong.
 * wrong: only a Chinese word of another, unrelated sense of the same English word.
 * unknown: the Chinese Open Wordnet does not have it for this word, so it says nothing.
 */
export type Verdict = 'right' | 'near' | 'wrong' | 'unknown';

export const stem = (text: string) =>
	text.replace(/[(（[<][^)）\]>]*[)）\]>]/g, '').trim().replace(/(?<=.)[的地]$/u, '');

export function createJudge({ synsets, byLemma }: { synsets: Map<string, Synset>; byLemma: Map<string, string[]> }, chinese: Map<string, Set<string>>) {
	const stems = new Map([...chinese].map(([id, words]) => [id, new Set([...words].map(stem))]));
	const says = (id: string, meaning: string) => stems.get(id)?.has(meaning) ?? false;
	const isNear = (a: string, b: string) => {
		const [one, two] = [synsets.get(a)!, synsets.get(b)!];
		return one.related.includes(b) || two.related.includes(a) || one.related.some((id) => two.related.includes(id));
	};
	return (item: Item, shown: string): Verdict => {
		const meaning = stem(shown);
		if (item.gold.some((id) => says(id, meaning))) return 'right';
		const others = byLemma.get(item.lemma)!.filter((id) => says(id, meaning));
		if (others.some((id) => item.gold.some((gold) => isNear(id, gold)))) return 'near';
		if (others.length > 0) return 'wrong';
		return item.gold.some((gold) => synsets.get(gold)!.related.some((id) => says(id, meaning))) ? 'near' : 'unknown';
	};
}

/** ECDICT's labels for each part of speech in WordNet. */
export const LABELS: Record<string, string[]> = {
	n: ['n'],
	v: ['v', 'vt', 'vi', 'aux'],
	a: ['adj', 'num', 'pron', 'art'],
	r: ['adv', 'prep', 'conj'],
};

/** Wilson's 95 % interval. */
export function interval(hits: number, of: number): string {
	if (of === 0) return '-';
	const [p, z] = [hits / of, 1.96];
	const middle = (p + (z * z) / (2 * of)) / (1 + (z * z) / of);
	const half = (z * Math.sqrt((p * (1 - p)) / of + (z * z) / (4 * of * of))) / (1 + (z * z) / of);
	const percent = (value: number) => (value * 100).toFixed(1);
	return `${percent(p)}% [${percent(middle - half)}, ${percent(middle + half)}]`;
}

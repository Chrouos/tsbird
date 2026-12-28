export function collapseWhitespace(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

export function normalizeTerm(term: string): string {
	return collapseWhitespace(term).toLowerCase();
}

export function hasLatinLetters(text: string): boolean {
	return /\p{Script=Latin}/u.test(text);
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

/** Returns every sentence that `text.slice(start, end)` touches. */
export function sentenceAround(text: string, start: number, end: number): string {
	// A space before the selection belongs to the previous sentence.
	while (start < end && /\s/.test(text.charAt(start))) start++;
	while (end > start && /\s/.test(text.charAt(end - 1))) end--;

	const touched = [...sentences.segment(text)].filter(
		({ index, segment }) => index < end && index + segment.length > start,
	);
	return collapseWhitespace(touched.map(({ segment }) => segment).join(''));
}

/** Splits a sentence around the term, preferring a whole-word match. */
export function splitAtTerm(
	sentence: string,
	term: string,
): { before: string; match: string; after: string } | null {
	const escaped = collapseWhitespace(term).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
	const match =
		new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').exec(sentence) ??
		new RegExp(escaped, 'iu').exec(sentence);
	if (!match) return null;
	return {
		before: sentence.slice(0, match.index),
		match: match[0],
		after: sentence.slice(match.index + match[0].length),
	};
}

/** Splits text at sentence ends into parts of at most `limit` characters. */
export function splitIntoParts(text: string, limit: number): string[] {
	const parts: string[] = [];
	let part = '';
	for (const { segment } of sentences.segment(text)) {
		if (part && part.length + segment.length > limit) {
			parts.push(part);
			part = '';
		}
		part += segment;
		while (part.length > limit) {
			parts.push(part.slice(0, limit));
			part = part.slice(limit);
		}
	}
	if (part.trim()) parts.push(part);
	return parts.map((text) => text.trim());
}

/** Skips labels, prices, bylines and text that is already Chinese. */
export function isEnglishProse(text: string, minWords = 3): boolean {
	const { han, words } = countScripts(text);
	return words >= minWords && words > han;
}

/** Also with some English in it, such as a product name. */
export function isChinese(text: string): boolean {
	const { han, words } = countScripts(text);
	return han > 0 && han >= words;
}

function countScripts(text: string) {
	return {
		han: text.match(/\p{Script=Han}/gu)?.length ?? 0,
		words: text.match(/\p{Script=Latin}[\p{Script=Latin}'’-]*/gu)?.length ?? 0,
	};
}

/** Some lists write their numbers as text, and the paragraph above the translation shows them already. */
export function withoutListMarker(text: string): string {
	return text.replace(/^(?:\(?\d{1,2}[.)]|[•‣◦▪·–-])\s+(?=\S)/u, '');
}

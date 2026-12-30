import type { Result } from './result.ts';
import { fitting, type PartOfSpeech } from './part-of-speech.ts';
import { splitAtTerm } from './text.ts';
import { shortGloss, type Sense, type TranslateError, type Translator } from './translate.ts';

export type Explanation = {
	/** The whole sentence in Chinese. */
	sentence: string;
	/** What the word means in it, or null when that is not certain enough. */
	meaning: string | null;
	/** Without a meaning: the most common one for the word's part of speech here. It may still be wrong. */
	likely?: string;
};

const MARKS = [
	['“', '”'],
	['"', '"'],
	['*', '*'],
] as const;

/**
 * Finds what a word means in its sentence. The model gives no alignment, but it
 * usually moves quotation marks around a word to the Chinese for that word.
 */
export async function explain(
	{ term, sentence }: { term: string; sentence: string },
	translate: Translator,
	translateWithModel: (text: string) => Promise<string>,
	partOfSpeech: (sentence: string, term: string) => PartOfSpeech | null = () => null,
): Promise<Result<Explanation, TranslateError>> {
	const plain = await translate(sentence);
	if (!plain.ok) return plain;
	const { translation } = plain.value;
	const parts = splitAtTerm(sentence, term);
	const entry = await translate(term);
	if (!parts) return { ok: true, value: { sentence: translation, meaning: null } };
	// A phrase may have no translation by itself and still have one in its sentence.
	const senses = entry.ok ? entry.value.senses : [];
	const pos = partOfSpeech(sentence, term);
	const likelySenses = pos ? fitting(senses, pos) : [];
	const quotes: string[] = [];

	let meaning: string | null = null;
	try {
		// Where the model drops one kind of marks, it often keeps another.
		for (const [open, close] of MARKS) {
			const quoted = await translateWithModel(
				`${parts.before}${open}${parts.match}${close}${parts.after}`,
			);
			quotes.push(quoted);
			meaning = pickMeaning({ term, senses: pos ? likelySenses : senses, sentence: translation, quoted });
			if (meaning) break;
		}
		// The tagger may be wrong, so the other parts of speech come after it.
		for (const quoted of quotes) meaning ??= pickMeaning({ term, senses, sentence: translation, quoted });
	} catch (error) {
		// The sentence is still worth showing without it.
		console.error('Could not translate the marked sentence', error);
	}
	const likely = meaning === null && likelySenses.length > 0 ? { likely: shortGloss(likelySenses) } : {};
	return { ok: true, value: { sentence: translation, meaning, ...likely } };
}

/** Too common in any sentence to show that a one-character meaning was used. */
const COMMON = new Set('的是有在了一不人上下中大小個到我你他她它來去出為以');

export function pickMeaning({
	term,
	senses,
	sentence,
	quoted,
}: {
	term: string;
	senses: Sense[];
	sentence: string;
	quoted: string;
}): string | null {
	const known = senses
		.filter(({ pos }) => pos !== 'form')
		.flatMap(({ terms }) => terms)
		.map((meaning) => ({ meaning, stem: stemOf(meaning) }));
	const used = known
		.filter(({ stem }) => stem && sentence.includes(stem))
		.sort((a, b) => b.stem.length - a.stem.length);
	const [longest] = used;
	if (longest && longest.stem.length > 1) return longest.meaning;

	const marked = markedPart(quoted);
	const limit = term.trim().includes(' ') ? 6 : 3;
	if (
		marked &&
		marked.length <= limit &&
		// Marks around a neighbour of the word leave that neighbour in the sentence twice.
		quoted.split(marked).length === 2 &&
		(sentence.includes(marked) || known.some(({ stem }) => stem === marked))
	) {
		return marked;
	}
	return used.find(({ stem }) => !COMMON.has(stem))?.meaning ?? null;
}

function markedPart(quoted: string): string | null {
	const [, inside = ''] = /[「“"*]([^「」“”"*]+)[」”"*]/.exec(quoted) ?? [];
	const part = inside.replace(/[，。！？,.!?\s]+$/u, '').replace(/(?<=..)[了的地]$/u, '');
	return /^\p{Script=Han}+$/u.test(part) ? part : null;
}

/** "出眾的" appears in a sentence as "出眾" as well. */
function stemOf(meaning: string): string {
	const plain = meaning.replace(/[(（[<][^)）\]>]*[)）\]>]/g, '').trim();
	const stem = plain.replace(/(?<=.)[的地]$/u, '');
	return /^\p{Script=Han}+$/u.test(stem) ? stem : '';
}

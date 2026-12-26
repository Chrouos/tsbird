import type { Result } from './result.ts';
import { splitAtTerm } from './text.ts';
import type { Sense, TranslateError, Translator } from './translate.ts';

export type Explanation = {
	/** The whole sentence in Chinese. */
	sentence: string;
	/** What the word means in it, or null when that is not certain enough. */
	meaning: string | null;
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
): Promise<Result<Explanation, TranslateError>> {
	const plain = await translate(sentence);
	if (!plain.ok) return plain;
	const { translation } = plain.value;
	const parts = splitAtTerm(sentence, term);
	const entry = await translate(term);
	if (!parts) return { ok: true, value: { sentence: translation, meaning: null } };
	// A phrase may have no translation by itself and still have one in its sentence.
	const senses = entry.ok ? entry.value.senses : [];

	let meaning: string | null = null;
	try {
		// Where the model drops one kind of marks, it often keeps another.
		for (const [open, close] of MARKS) {
			const quoted = await translateWithModel(
				`${parts.before}${open}${parts.match}${close}${parts.after}`,
			);
			meaning = pickMeaning({ term, senses, sentence: translation, quoted });
			if (meaning) break;
		}
	} catch (error) {
		// The sentence is still worth showing without it.
		console.error('Could not translate the marked sentence', error);
	}
	return { ok: true, value: { sentence: translation, meaning } };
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

import type { Result } from './result.ts';
import { normalizeTerm } from './text.ts';

export type Sense = { pos: string; terms: string[] };
export type Translation = { translation: string; senses: Sense[] };
export type TranslateError = 'no-translation' | 'engine';
export type Translator = (text: string) => Promise<Result<Translation, TranslateError>>;

/** Every key and every lemma is a normalized term. */
export type Dictionary = {
	words: Record<string, Sense[]>;
	/** From an inflection to its lemma, such as "ran" to "run". */
	forms: Record<string, string>;
};

/** Looks the text up in the dictionary first, because the model is poor at single words. */
export function createTranslator(
	loadDictionary: () => Promise<Dictionary>,
	translateWithModel: (text: string) => Promise<string>,
): Translator {
	return async (text) => {
		try {
			const senses = findSenses(await loadDictionary(), text);
			if (senses) return { ok: true, value: { translation: shortGloss(senses), senses } };
			const translation = (await translateWithModel(text)).trim();
			return translation
				? { ok: true, value: { translation, senses: [] } }
				: { ok: false, error: 'no-translation' };
		} catch (error) {
			console.error('Could not translate', error);
			return { ok: false, error: 'engine' };
		}
	};
}

const EDGE_PUNCTUATION = /^[\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Pd}"'.,;:!?…*]+|[\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Pd}"'.,;:!?…*]+$/gu;

function findSenses({ words, forms }: Dictionary, text: string): Sense[] | null {
	const term = normalizeTerm(text).replaceAll('’', "'");
	const word = term.replace(EDGE_PUNCTUATION, '');
	const [verb = '', ...rest] = word.split(' ');
	const phrase = Object.hasOwn(forms, verb) ? [forms[verb], ...rest].join(' ') : word;
	// The term comes first as it is, because of entries such as "a.m." and "-able".
	for (const key of [term, word, phrase]) {
		if (Object.hasOwn(words, key)) return words[key]!;
		if (Object.hasOwn(forms, key)) {
			// The lemma's own form note is about another word, as with "lay" for "laid".
			return words[forms[key]!]!.filter(({ pos }) => pos !== 'form');
		}
	}
	return null;
}

const SHORT_GLOSS = 8;

function shortGloss(senses: Sense[]): string {
	const terms = senses.flatMap((sense) => sense.terms);
	const plain = terms.map((term) => term.replace(/[(（[<][^)）\]>]*[)）\]>]/g, '').trim());
	return plain.find((term) => term && term.length <= SHORT_GLOSS) ?? terms[0]!;
}

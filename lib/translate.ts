import type { Result } from './result.ts';
import { normalizeTerm } from './text.ts';

export type Sense = { pos: string; terms: string[] };
export type Translation = {
	translation: string;
	senses: Sense[];
	/** Only for words in the dictionary. */
	phonetic?: string;
	/** The dictionary form, when the text is an inflection of it. */
	lemma?: string;
};
export type TranslateError =
	| 'no-translation'
	| 'engine'
	| 'claude-key'
	| 'claude-account'
	| 'claude-limit'
	| 'claude-unreachable';
/** The title of the page helps an engine that can use it. */
export type Translator = (text: string, title?: string) => Promise<Result<Translation, TranslateError>>;

/** Every key and every lemma is a normalized term. */
export type Dictionary = {
	words: Record<string, Sense[]>;
	/** From an inflection to its lemma, such as "ran" to "run". */
	forms: Record<string, string>;
	/** The same for inflections that are also words of their own, such as "felt" to "feel". */
	lemmas: Record<string, string>;
	/** For words and inflections, without slashes. */
	phonetics: Record<string, string>;
};

/** Thrown by an engine that knows what went wrong. */
export class EngineError extends Error {
	constructor(readonly kind: TranslateError) {
		super(kind);
	}
}

/** Looks the text up in the dictionary first, because the model is poor at single words. */
export function createTranslator(
	loadDictionary: () => Promise<Dictionary>,
	translateWithModel: (text: string, title?: string) => Promise<string>,
): Translator {
	return async (text, title) => {
		try {
			const entry = findEntry(await loadDictionary(), text);
			if (entry) return { ok: true, value: { translation: shortGloss(entry.senses), ...entry } };
			const translation = (await translateWithModel(text, title))
				.trim()
				.replace(/(?<=\p{Script=Han}) *[,;:?!]/gu, (mark) => FULL_WIDTH[mark.trim()]!)
				// The model keeps the English space between sentences.
				.replace(/(?<=[。！？；，：」』）]) +/g, '');
			return translation
				? { ok: true, value: { translation, senses: [] } }
				: { ok: false, error: 'no-translation' };
		} catch (error) {
			console.error('Could not translate', error);
			return { ok: false, error: error instanceof EngineError ? error.kind : 'engine' };
		}
	};
}

const EDGE_PUNCTUATION = /^[\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Pd}"'.,;:!?…*]+|[\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Pd}"'.,;:!?…*]+$/gu;

function findEntry(
	{ words, forms, lemmas, phonetics }: Dictionary,
	text: string,
): Omit<Translation, 'translation'> | null {
	const term = normalizeTerm(text).replaceAll('’', "'");
	const word = term.replace(EDGE_PUNCTUATION, '');
	const [verb = '', ...rest] = word.split(' ');
	const phrase = Object.hasOwn(forms, verb) ? [forms[verb], ...rest].join(' ') : word;
	// The term comes first as it is, because of entries such as "a.m." and "-able".
	for (const key of [term, word, phrase]) {
		const phonetic = Object.hasOwn(phonetics, key) ? phonetics[key] : undefined;
		if (Object.hasOwn(words, key)) {
			const own = words[key]!;
			const lemma = Object.hasOwn(lemmas, key) ? lemmas[key]! : undefined;
			return lemma ? { senses: join(own, words[lemma]!), phonetic, lemma } : { senses: own, phonetic };
		}
		if (Object.hasOwn(forms, key)) {
			// The lemma's own form note is about another word, as with "lay" for "laid".
			const lemma = forms[key]!;
			return { senses: words[lemma]!.filter(({ pos }) => pos !== 'form'), phonetic, lemma };
		}
	}
	return null;
}

/** Adds the meanings of the lemma after the word's own. */
function join(own: Sense[], ofLemma: Sense[]): Sense[] {
	const joined = own.map(({ pos, terms }) => ({ pos, terms: [...terms] }));
	for (const { pos, terms } of ofLemma) {
		if (pos === 'form') continue;
		const known = joined.find((sense) => sense.pos === pos);
		if (known) known.terms = [...new Set([...known.terms, ...terms])];
		else joined.push({ pos, terms });
	}
	return joined;
}

const SHORT_GLOSS = 8;
/** The model often writes English marks after Chinese. */
const FULL_WIDTH: Record<string, string> = { ',': '，', ';': '；', ':': '：', '?': '？', '!': '！' };

export function shortGloss(senses: Sense[]): string {
	const terms = senses.flatMap((sense) => sense.terms);
	const plain = terms.map((term) => term.replace(/[(（[<][^)）\]>]*[)）\]>]/g, '').trim());
	return plain.find((term) => term && term.length <= SHORT_GLOSS) ?? terms[0]!;
}

import { explain, pickMeaning } from '../lib/context.ts';
import { splitAtTerm } from '../lib/text.ts';
import type { Dictionary, Sense, Translator } from '../lib/translate.ts';
import type { Item } from './corpus.ts';
import { loadLemmas, type Lemmas } from './lemmas.ts';
import { partOfSpeech } from '../lib/part-of-speech.ts';
import { LABELS } from './score.ts';
import { tag } from './tagger.ts';

type Given = { item: Item; translate: Translator; model: (text: string) => Promise<string>; dictionary: Dictionary };
type Variant = (given: Given) => Promise<{ sentence: string; meaning: string | null; fallback?: string }>;

let lemmas: Promise<Lemmas> | undefined;

/** The word's own meanings, and then those of the word it is a form of. */
async function sensesOf({ item, translate, dictionary }: Given) {
	const entry = await translate(item.term);
	const own = entry.ok ? entry.value.senses : [];
	const form = (await (lemmas ??= loadLemmas(dictionary)))[item.term.toLowerCase()];
	return { own, form, lemma: form ? dictionary.words[form.lemma]!.filter(({ pos }) => pos !== 'form') : [] };
}

const MARKS = [['“', '”'], ['"', '"'], ['*', '*']] as const;

/** `explain`, with the meanings given from outside and tried group by group. */
async function pick({ item, translate, model }: Given, groups: Sense[][]) {
	const plain = await translate(item.sentence);
	const sentence = plain.ok ? plain.value.translation : '';
	const { before, match, after } = splitAtTerm(item.sentence, item.term)!;
	const quoted: string[] = [];
	for (const [open, close] of MARKS) quoted.push(await model(`${before}${open}${match}${close}${after}`));
	for (const senses of groups) {
		for (const marked of quoted) {
			const meaning = pickMeaning({ term: item.term, senses, sentence, quoted: marked });
			if (meaning) return { sentence, meaning };
		}
	}
	return { sentence, meaning: null };
}

const firstOf = (senses: Sense[]) =>
	senses.flatMap(({ terms }) => terms).map((term) => term.replace(/[(（[<][^)）\]>]*[)）\]>]/g, '').trim()).find((term) => term && term.length <= 8);
const withPos = (senses: Sense[], pos: string | null) => (pos ? senses.filter((sense) => LABELS[pos]!.includes(sense.pos)) : []);

const tagged = (tagOf: (item: Item) => string | null): Variant => async (given) => {
	const { own, lemma } = await sensesOf(given);
	const both = [...own, ...lemma];
	const fitting = withPos(both, tagOf(given.item));
	return { ...(await pick(given, [fitting, both])), fallback: firstOf(fitting) };
};

export const VARIANTS: Record<string, Variant> = {
	/** The first meaning of the dictionary, whatever the sentence says. */
	first: async () => ({ sentence: '', meaning: null }),
	/** The code that tsbird has now. */
	now: async ({ item, translate, model }) => {
		const result = await explain(item, translate, model);
		return result.ok ? result.value : { sentence: '', meaning: null };
	},
	/** Also looks for the meanings of the lemma in the sentence. */
	lemma: async (given) => {
		const { own, lemma } = await sensesOf(given);
		return pick(given, [[...own, ...lemma]]);
	},
	/** And falls back to the lemma for a form of a verb. */
	morph: async (given) => {
		const { own, form, lemma } = await sensesOf(given);
		const isVerbForm = form && /[pdi3]/.test(form.kinds);
		const fallback = isVerbForm ? firstOf(withPos(lemma, 'v')) : undefined;
		return { ...(await pick(given, [[...own, ...lemma]])), fallback };
	},
	/** And prefers the part of speech that a tagger finds in the sentence. */
	tagger: tagged(tag),
	/** The change as it is in lib/, to check that it does what the prototype did. */
	built: async ({ item, translate, model }) => {
		const result = await explain(item, translate, model, partOfSpeech);
		if (!result.ok) return { sentence: '', meaning: null };
		return { ...result.value, fallback: result.value.likely };
	},
	/** The same with the part of speech from SemCor: as good as a tagger could make it. Not a candidate. */
	oracle: tagged(({ pos }) => pos),
};

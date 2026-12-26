import type { Word } from './db';
import { levelOf, type Level } from './mastery';
import { normalizeTerm } from './text';

/** What a page needs to know about a word that the reader is learning. */
export type Entry = {
	id: string;
	meaning: string;
	level: Level;
	/** The word and its inflections, in lower case. */
	forms: string[];
};
export type Found = { entry: Entry; start: number; end: number };

const VERBS = new Set(['v', 'vt', 'vi']);
const TOKEN = /[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu;

export function toEntry(
	word: Pick<Word, 'id' | 'senses' | 'lemma' | 'card'>,
	meaning: string,
): Entry {
	return { id: word.id, meaning, level: levelOf(word), forms: formsOf(word) };
}

/** Regular inflections only, and only those that the word's kind can have. */
export function formsOf({ id, lemma, senses }: Pick<Word, 'id' | 'lemma' | 'senses'>): string[] {
	const base = normalizeTerm(lemma ?? id);
	const forms = new Set([plain(id), plain(base)]);
	if (/^[a-z]{3,}$/.test(base)) {
		const isVerb = senses.some(({ pos }) => VERBS.has(pos));
		if (isVerb || senses.some(({ pos }) => pos === 'n')) forms.add(withS(base));
		if (isVerb) for (const form of verbForms(base)) forms.add(form);
	}
	return [...forms];
}

function withS(base: string): string {
	if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ies`;
	return /(?:s|x|z|ch|sh)$/.test(base) ? `${base}es` : `${base}s`;
}

function verbForms(base: string): string[] {
	if (/[^aeiou]y$/.test(base)) return [`${base.slice(0, -1)}ied`, `${base}ing`];
	if (/ie$/.test(base)) return [`${base}d`, `${base.slice(0, -2)}ying`];
	if (/[^eoy]e$/.test(base)) return [`${base}d`, `${base.slice(0, -1)}ing`];
	if (/e$/.test(base)) return [`${base}d`, `${base}ing`];
	const forms = [`${base}ed`, `${base}ing`];
	// "stop" doubles its last letter and "visit" does not. Neither spelling is another word.
	if (/[^aeiou][aeiou][^aeiouwxy]$/.test(base)) {
		const doubled = base + base.at(-1);
		forms.push(`${doubled}ed`, `${doubled}ing`);
	}
	return forms;
}

function plain(text: string): string {
	return text.toLowerCase().replaceAll('’', "'");
}

type Phrase = { rest: string[]; entry: Entry };

/** Finds the words of the reader in the text of a page. */
export class Vocabulary {
	#words = new Map<string, Entry>();
	/** By first word, the longest first. */
	#phrases = new Map<string, Phrase[]>();

	constructor(readonly entries: Entry[] = []) {
		for (const entry of entries) {
			for (const form of entry.forms) {
				const [first, ...rest] = form.match(TOKEN) ?? [];
				if (!first) continue;
				if (rest.length === 0) {
					// A word that was saved itself wins over an inflection of another one.
					if (form === entry.id || !this.#words.has(first)) this.#words.set(first, entry);
					continue;
				}
				const phrases = this.#phrases.get(first) ?? [];
				phrases.push({ rest, entry });
				this.#phrases.set(first, phrases);
			}
		}
		for (const phrases of this.#phrases.values()) {
			phrases.sort((a, b) => b.rest.length - a.rest.length);
		}
	}

	get size(): number {
		return this.entries.length;
	}

	find(text: string): Found[] {
		if (this.size === 0) return [];
		const lower = text.replaceAll('’', "'");
		const tokens = [...lower.matchAll(TOKEN)].map((match) => ({
			text: match[0].toLowerCase(),
			start: match.index,
			end: match.index + match[0].length,
		}));
		const found: Found[] = [];
		for (let at = 0; at < tokens.length; at++) {
			const { text: word, start, end } = tokens[at]!;
			const phrase = this.#phrases.get(word)?.find(({ rest }) =>
				rest.every((expected, index) => {
					const next = tokens[at + 1 + index];
					const previous = tokens[at + index]!;
					return next?.text === expected && !lower.slice(previous.end, next.start).trim();
				}),
			);
			if (phrase) {
				at += phrase.rest.length;
				found.push({ entry: phrase.entry, start, end: tokens[at]!.end });
				continue;
			}
			const owner = word.endsWith("'s") ? word.slice(0, -2) : null;
			const entry = this.#words.get(word) ?? (owner && this.#words.get(owner));
			if (!entry) continue;
			const isOwner = owner !== null && !this.#words.has(word);
			found.push({ entry, start, end: isOwner ? end - 2 : end });
		}
		return found;
	}

	/** The saved word that this text is, also when it is inflected. */
	match(text: string): Entry | undefined {
		const trimmed = text.trim();
		const [first] = this.find(trimmed);
		return first && first.start === 0 && first.end === trimmed.length ? first.entry : undefined;
	}
}

import type { Explanation } from '@/lib/context';
import type { Context, WordStatus } from '@/lib/db';
import { send, type MessageError } from '@/lib/messages';
import type { Result } from '@/lib/result';
import { normalizeTerm } from '@/lib/text';
import type { Translation } from '@/lib/translate';

export const MAX_LENGTH = 1000;

export type LookupError = MessageError | 'too-long';

/**
 * Translates and saves one selection. The toolbar and the card share it, so
 * both can ask for the same step and it still runs once. A failed step can run again.
 */
export class Lookup {
	#translation: Promise<Result<Translation, LookupError>> | null = null;
	#save: Promise<Result<null, LookupError>> | null = null;
	#explanation: Promise<Explanation | null> | null = null;
	#explained: Explanation | null = null;
	#status: Promise<WordStatus> | null = null;

	constructor(
		readonly text: string,
		readonly context: Omit<Context, 'savedAt'>,
		/** The word in the dictionary, when the text is an inflection of it. */
		readonly savedTerm: string = text,
	) {}

	get isSavingOrSaved(): boolean {
		return this.#save !== null;
	}

	translate(): Promise<Result<Translation, LookupError>> {
		return (this.#translation ??= this.#requestTranslation().then((result) => {
			if (!result.ok) this.#translation = null;
			return result;
		}));
	}

	/** False when the sentence would only repeat the text. */
	get hasSentence(): boolean {
		const { sentence } = this.context;
		return sentence.length <= MAX_LENGTH && normalizeTerm(sentence) !== normalizeTerm(this.text);
	}

	/** An extra next to the dictionary's answer, so a failure only leaves it out. */
	explain(): Promise<Explanation | null> {
		if (!this.hasSentence) return Promise.resolve(null);
		return (this.#explanation ??= send({
			type: 'explain',
			term: this.text,
			sentence: this.context.sentence,
		}).then((result) => {
			if (!result.ok) this.#explanation = null;
			return (this.#explained = result.ok ? result.value : null);
		}));
	}

	/** What the dictionary knew about the word before this lookup. */
	status(): Promise<WordStatus> {
		return (this.#status ??= send({ type: 'wordStatus', term: this.savedTerm }).then((result) =>
			result.ok ? result.value : 'new',
		));
	}

	async setLearned(learned: boolean): Promise<Result<null, LookupError>> {
		const result = await send({ type: 'setLearned', term: this.savedTerm, learned });
		if (result.ok) this.#status = Promise.resolve(learned ? 'learned' : 'learning');
		return result;
	}

	save(): Promise<Result<null, LookupError>> {
		return (this.#save ??= this.#requestSave().then((result) => {
			if (!result.ok) this.#save = null;
			return result;
		}));
	}

	async #requestTranslation(): Promise<Result<Translation, LookupError>> {
		if (this.text.length > MAX_LENGTH) return { ok: false, error: 'too-long' };
		const result = await send({ type: 'translate', text: this.text });
		if (result.ok || result.error !== 'no-translation') return result;
		const meaning = (await this.explain())?.meaning;
		return meaning ? { ok: true, value: { translation: meaning, senses: [] } } : result;
	}

	async #requestSave(): Promise<Result<null, LookupError>> {
		const translated = await this.translate();
		if (!translated.ok) return translated;
		return send({
			type: 'save',
			word: {
				...translated.value,
				term: this.savedTerm,
				context: {
					...this.context,
					translation: this.#explained?.sentence,
					meaning: this.#explained?.meaning ?? this.#explained?.likely,
				},
			},
		});
	}
}

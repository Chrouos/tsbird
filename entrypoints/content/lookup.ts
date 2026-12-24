import type { Context } from '@/lib/db';
import { send, type MessageError } from '@/lib/messages';
import type { Result } from '@/lib/result';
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

	constructor(
		readonly text: string,
		readonly context: Omit<Context, 'savedAt'>,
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

	save(): Promise<Result<null, LookupError>> {
		return (this.#save ??= this.#requestSave().then((result) => {
			if (!result.ok) this.#save = null;
			return result;
		}));
	}

	async #requestTranslation(): Promise<Result<Translation, LookupError>> {
		if (this.text.length > MAX_LENGTH) return { ok: false, error: 'too-long' };
		return send({ type: 'translate', text: this.text });
	}

	async #requestSave(): Promise<Result<null, LookupError>> {
		const translated = await this.translate();
		if (!translated.ok) return translated;
		return send({
			type: 'save',
			word: { ...translated.value, term: this.text, context: this.context },
		});
	}
}

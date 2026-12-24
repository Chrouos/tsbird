import type { Result } from './result';

export type Sense = { pos: string; terms: string[] };
export type Translation = { translation: string; senses: Sense[] };

/** Every key and every lemma is a normalized term. */
export type Dictionary = {
	words: Record<string, Sense[]>;
	/** From an inflection to its lemma, such as "ran" to "run". */
	forms: Record<string, string>;
};

export type TranslateError = 'network' | 'rate-limited' | 'unexpected-response';
export type Translator = (text: string) => Promise<Result<Translation, TranslateError>>;

const TIMEOUT_MS = 10_000;

export const translateWithGoogle: Translator = async (text) => {
	const url = new URL('https://translate.googleapis.com/translate_a/single');
	url.search = new URLSearchParams([
		['client', 'gtx'],
		['sl', 'en'],
		['tl', 'zh-TW'],
		['dt', 't'],
		['dt', 'bd'],
		['dj', '1'],
		['q', text],
	]).toString();

	let status: number;
	let body: string;
	try {
		const response = await fetch(url, {
			credentials: 'omit',
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		status = response.status;
		body = await response.text();
	} catch {
		return { ok: false, error: 'network' };
	}

	if (status === 429) return { ok: false, error: 'rate-limited' };
	const value = status === 200 ? parseGoogleResponse(body) : null;
	return value ? { ok: true, value } : { ok: false, error: 'unexpected-response' };
};

function parseGoogleResponse(body: string): Translation | null {
	let json: unknown;
	try {
		json = JSON.parse(body);
	} catch {
		return null;
	}
	if (!isRecord(json) || !Array.isArray(json.sentences)) return null;

	const translation = json.sentences
		.map((sentence: unknown) =>
			isRecord(sentence) && typeof sentence.trans === 'string' ? sentence.trans : '',
		)
		.join('')
		.trim();
	if (!translation) return null;

	const entries: unknown[] = Array.isArray(json.dict) ? json.dict : [];
	return { translation, senses: entries.flatMap(parseSense) };
}

function parseSense(entry: unknown): Sense[] {
	if (!isRecord(entry) || typeof entry.pos !== 'string' || !Array.isArray(entry.terms)) return [];
	const terms = entry.terms.filter((term: unknown) => typeof term === 'string');
	return terms.length > 0 ? [{ pos: entry.pos, terms }] : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

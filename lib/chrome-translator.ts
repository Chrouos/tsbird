/** The part of Chrome's Translator API that tsbird uses. */
export type ChromeTranslator = { translate(text: string): Promise<string> };
type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
type Languages = { sourceLanguage: string; targetLanguage: string };
type Api = {
	availability(languages: Languages): Promise<Availability>;
	create(
		options: Languages & { monitor?: (monitor: EventTarget) => void },
	): Promise<ChromeTranslator>;
};

const LANGUAGES: Languages = { sourceLanguage: 'en', targetLanguage: 'zh-Hant' };

const api = () => (globalThis as { Translator?: Api }).Translator;

export async function chromeCanTranslate(): Promise<boolean> {
	return ((await api()?.availability(LANGUAGES)) ?? 'unavailable') !== 'unavailable';
}

/**
 * Chrome downloads the languages the first time, and allows that only right after a click.
 * So nothing may be awaited before this is called there.
 */
export function createChromeTranslator(
	onProgress?: (loaded: number) => void,
): Promise<ChromeTranslator> {
	const translator = api();
	if (!translator) return Promise.reject(new Error('This browser has no Translator API'));
	return translator.create({
		...LANGUAGES,
		monitor: (monitor) =>
			monitor.addEventListener('downloadprogress', (event) =>
				onProgress?.((event as ProgressEvent).loaded),
			),
	});
}

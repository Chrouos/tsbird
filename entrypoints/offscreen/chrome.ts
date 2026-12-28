import { createChromeTranslator, type ChromeTranslator } from '@/lib/chrome-translator';
import { translateWithModel } from './model';

let translator: Promise<ChromeTranslator> | null = null;

/** Both run on this computer, so the packaged model may step in when Chrome's is not there. */
export async function translateWithChrome(text: string): Promise<string> {
	try {
		translator ??= createChromeTranslator();
		return await (await translator).translate(text);
	} catch (error) {
		translator = null;
		console.warn("Chrome's translator is not available, so the packaged model answers", error);
		return translateWithModel(text);
	}
}

import { explain } from '@/lib/context';
import type { Engine } from '@/lib/engine';
import type { Message, OffscreenRequest } from '@/lib/messages';
import { createTranslator, type Dictionary } from '@/lib/translate';
import { partOfSpeech } from '@/lib/part-of-speech';
import { readAsset } from './assets';
import { translateWithChrome } from './chrome';
import { explainByClaude, translateByClaude } from './claude';
import { translateWithModel } from './model';

const IDLE_MS = 5 * 60_000;

const MODELS = {
	bundled: translateWithModel,
	chrome: translateWithChrome,
	claude: translateByClaude,
} satisfies Record<Engine, (text: string, title?: string) => Promise<string>>;
let inFlight = 0;
let closing: ReturnType<typeof setTimeout> | undefined;

browser.runtime.onMessage.addListener(
	(message: Message | OffscreenRequest, _sender, sendResponse) => {
		// Messages from web pages arrive here too, and only the background may answer those.
		if (message.type === 'translateOffscreen') {
			void answer(() => translatorFor(message.engine)(message.text, message.title)).then(sendResponse);
			return true;
		}
		if (message.type === 'explainOffscreen') {
			void answer(() => explainWith(message)).then(sendResponse);
			return true;
		}
	},
);

function translatorFor(engine: Engine) {
	return createTranslator(loadDictionary, MODELS[engine]);
}

function explainWith(request: Extract<OffscreenRequest, { type: 'explainOffscreen' }>) {
	const { engine } = request;
	// Claude says what the word means. The others need the detour with quotation marks.
	return engine === 'claude'
		? explainByClaude(request)
		: explain(request, translatorFor(engine), MODELS[engine], partOfSpeech);
}

/** Closing frees the memory of the dictionary and the model. The background opens it again. */
async function answer<Answer>(work: () => Promise<Answer>): Promise<Answer> {
	clearTimeout(closing);
	inFlight++;
	const result = await work();
	inFlight--;
	if (inFlight === 0) closing = setTimeout(() => window.close(), IDLE_MS);
	return result;
}

let dictionary: Promise<Dictionary> | null = null;

function loadDictionary(): Promise<Dictionary> {
	return (dictionary ??= readAsset('dictionary.json')
		.then((response) => response.json())
		.catch((error) => {
			dictionary = null;
			throw error;
		}));
}

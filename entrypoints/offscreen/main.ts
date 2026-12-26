import { explain } from '@/lib/context';
import type { Message, OfflineRequest } from '@/lib/messages';
import { createTranslator, type Dictionary } from '@/lib/translate';
import { readAsset } from './assets';
import { translateWithModel } from './model';

const IDLE_MS = 5 * 60_000;

const translate = createTranslator(loadDictionary, translateWithModel);
let inFlight = 0;
let closing: ReturnType<typeof setTimeout> | undefined;

browser.runtime.onMessage.addListener(
	(message: Message | OfflineRequest, _sender, sendResponse) => {
		// Messages from web pages arrive here too, and only the background may answer those.
		if (message.type === 'translateOffline') {
			void answer(() => translate(message.text)).then(sendResponse);
			return true;
		}
		if (message.type === 'explainOffline') {
			void answer(() => explain(message, translate, translateWithModel)).then(sendResponse);
			return true;
		}
	},
);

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

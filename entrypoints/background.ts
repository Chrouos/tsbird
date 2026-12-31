import { showDueCount } from '@/lib/badge';
import {
	countDue,
	saveExplanation,
	saveWord,
	setLearned,
	wordStatus,
	type NewWord,
} from '@/lib/db';
import { loadEngine } from '@/lib/engine';
import { reconnectOpenPages } from '@/lib/reconnect';
import { publishVocabulary } from '@/lib/vocabulary-store';
import { normalizeTerm } from '@/lib/text';
import { sendToPage, type Message, type OffscreenRequest, type Reply, type View } from '@/lib/messages';

const DUE_ALARM = 'due';
/** Short enough that Chrome does not stop the background, which it does after 30 seconds without work. */
const EXPLAIN_RETRY_MS = [2_000, 10_000];

export default defineBackground(() => {
	browser.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
		void handle(message).then(sendResponse);
		return true;
	});
	// Words become due while nothing else happens.
	void browser.alarms.create(DUE_ALARM, { periodInMinutes: 10 });
	browser.alarms.onAlarm.addListener(({ name }) => {
		if (name === DUE_ALARM) void refreshDueCount();
	});
	void refreshDueCount();
	void refreshVocabulary();
	void reconnectOpenPages().catch((error) => console.error('Could not reconnect open pages', error));
	browser.commands.onCommand.addListener((command, tab) => {
		if (command === 'translate-page' && tab?.id !== undefined) void sendToPage(tab.id, 'toggle');
	});
});

function handle(message: Message): Promise<Reply<Message['type']>> {
	switch (message.type) {
		case 'translate':
			return translate(message.text, message.title);
		case 'explain':
			return explain(message.term, message.sentence);
		case 'wordStatus':
			return findStatus(message.term);
		case 'setLearned':
			return changeLearned(message.term, message.learned);
		case 'save':
			return save(message.word);
		case 'openReview':
			return openReview(message.view ?? 'review');
	}
}

async function refreshDueCount() {
	try {
		await showDueCount(await countDue());
	} catch (error) {
		console.error('Could not count the due words', error);
	}
}

async function refreshVocabulary() {
	try {
		await publishVocabulary();
	} catch (error) {
		console.error('Could not give the words to open pages', error);
	}
}

async function changeLearned(term: string, learned: boolean): Promise<Reply<'setLearned'>> {
	try {
		await setLearned(term, learned);
		void refreshVocabulary();
		void refreshDueCount();
		return { ok: true, value: null };
	} catch (error) {
		console.error('Could not change the word', error);
		return { ok: false, error: 'storage' };
	}
}

async function translate(text: string, title?: string): Promise<Reply<'translate'>> {
	return askOffscreen({ type: 'translateOffscreen', text, title, engine: await loadEngine() });
}

async function explain(term: string, sentence: string): Promise<Reply<'explain'>> {
	return askOffscreen({ type: 'explainOffscreen', term, sentence, engine: await loadEngine() });
}

async function findStatus(term: string): Promise<Reply<'wordStatus'>> {
	try {
		return { ok: true, value: await wordStatus(term) };
	} catch (error) {
		console.error('Could not look for the word', error);
		return { ok: false, error: 'storage' };
	}
}

async function askOffscreen<Kind extends 'translate' | 'explain'>(
	request: Extract<OffscreenRequest, { type: `${Kind}Offscreen` }>,
): Promise<Reply<Kind>> {
	try {
		// The document may close itself while the first message is on its way.
		return await sendOffscreen(request).catch(() => sendOffscreen(request));
	} catch (error) {
		console.error('Could not reach the offscreen document', error);
		return { ok: false, error: 'engine' };
	}
}

async function sendOffscreen(request: OffscreenRequest) {
	await openOffscreen();
	return browser.runtime.sendMessage(request);
}

let opening: Promise<void> | null = null;

/** Chrome allows one offscreen document, so requests that arrive together share its creation. */
function openOffscreen(): Promise<void> {
	return (opening ??= createOffscreen().finally(() => (opening = null)));
}

async function createOffscreen() {
	const [open] = await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
	if (open) return;
	await browser.offscreen.createDocument({
		url: '/offscreen.html',
		reasons: ['WORKERS'],
		justification: 'Runs the translation model in a worker.',
	});
}

async function save(word: NewWord): Promise<Reply<'save'>> {
	try {
		await saveWord(word);
		void explainSaved(word);
		void refreshVocabulary();
		void refreshDueCount();
		return { ok: true, value: null };
	} catch (error) {
		console.error('Could not save the word', error);
		return { ok: false, error: 'storage' };
	}
}

/** Runs after the answer, because it may have to load the model first. */
async function explainSaved({ term, context: { sentence, translation } }: NewWord) {
	if (translation || normalizeTerm(sentence) === normalizeTerm(term)) return;
	const result = await explainWithRetries(term, sentence);
	if (!result.ok) return;
	try {
		await saveExplanation(term, sentence, result.value);
		await refreshVocabulary();
	} catch (error) {
		console.error('Could not save the translation of the sentence', error);
	}
}

/** Nobody sees this failure, so nobody else would try again. */
async function explainWithRetries(term: string, sentence: string): Promise<Reply<'explain'>> {
	let result = await explain(term, sentence);
	for (const delay of EXPLAIN_RETRY_MS) {
		// The other errors last until the reader changes something.
		if (result.ok || !['engine', 'claude-unreachable'].includes(result.error)) break;
		await new Promise((resolve) => setTimeout(resolve, delay));
		result = await explain(term, sentence);
	}
	return result;
}

async function openReview(view: View): Promise<Reply<'openReview'>> {
	const page = browser.runtime.getURL('/review.html');
	const url = `${page}#${view}`;
	const tabs = await browser.runtime.getContexts({ contextTypes: ['TAB'] });
	const open = tabs.find(({ documentUrl }) => documentUrl?.split('#')[0] === page);
	if (open) {
		await browser.tabs.update(open.tabId, { active: true, url });
		await browser.windows.update(open.windowId, { focused: true });
	} else {
		await browser.tabs.create({ url });
	}
	return { ok: true, value: null };
}

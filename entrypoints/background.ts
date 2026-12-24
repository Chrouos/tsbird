import { saveWord, type NewWord } from '@/lib/db';
import type { Message, OfflineRequest, Reply } from '@/lib/messages';

export default defineBackground(() => {
	browser.action.onClicked.addListener(openReview);
	browser.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
		void handle(message).then(sendResponse);
		return true;
	});
});

function handle(message: Message): Promise<Reply<Message['type']>> {
	switch (message.type) {
		case 'translate':
			return translate(message.text);
		case 'save':
			return save(message.word);
		case 'openReview':
			return openReview();
	}
}

async function translate(text: string): Promise<Reply<'translate'>> {
	try {
		// The document may close itself while the first message is on its way.
		return await translateOffscreen(text).catch(() => translateOffscreen(text));
	} catch (error) {
		console.error('Could not reach the offscreen document', error);
		return { ok: false, error: 'engine' };
	}
}

async function translateOffscreen(text: string): Promise<Reply<'translate'>> {
	await openOffscreen();
	const request: OfflineRequest = { type: 'translateOffline', text };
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
		justification: 'Runs the offline translation model in a worker.',
	});
}

async function save(word: NewWord): Promise<Reply<'save'>> {
	try {
		await saveWord(word);
		return { ok: true, value: null };
	} catch (error) {
		console.error('Could not save the word', error);
		return { ok: false, error: 'storage' };
	}
}

async function openReview(): Promise<Reply<'openReview'>> {
	const url = browser.runtime.getURL('/review.html');
	const [open] = await browser.runtime.getContexts({
		contextTypes: ['TAB'],
		documentUrls: [url],
	});
	if (open) {
		await browser.tabs.update(open.tabId, { active: true });
		await browser.windows.update(open.windowId, { focused: true });
	} else {
		await browser.tabs.create({ url });
	}
	return { ok: true, value: null };
}

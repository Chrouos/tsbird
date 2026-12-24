import { saveWord, type NewWord } from '@/lib/db';
import type { Message, Reply } from '@/lib/messages';
import { translateWithGoogle } from '@/lib/translate';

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
			return translateWithGoogle(message.text);
		case 'save':
			return save(message.word);
		case 'openReview':
			return openReview();
	}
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

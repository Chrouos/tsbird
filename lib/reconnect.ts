import { browser } from 'wxt/browser';
import { sendToPage } from './messages';

const DONE = 'reconnected';

/**
 * Chrome starts content scripts only in pages that load later. This starts them in the
 * pages that were open while tsbird was installed, updated, reloaded or turned on again.
 */
export async function reconnectOpenPages(): Promise<void> {
	// Chrome clears this storage in exactly those cases, but not when the background only slept.
	const stored = await browser.storage.session.get(DONE);
	if (stored[DONE]) return;
	await browser.storage.session.set({ [DONE]: true });
	// A discarded tab loads again, with the script, when it is opened.
	const tabs = await browser.tabs.query({ url: ['http://*/*', 'https://*/*'], discarded: false });
	await Promise.all(tabs.map(({ id }) => id !== undefined && reconnect(id)));
}

async function reconnect(tabId: number) {
	if (await sendToPage(tabId, 'read')) return;
	try {
		// A new script tells the old one in the same page to stop.
		await browser.scripting.executeScript({
			target: { tabId },
			files: ['/content-scripts/content.js'],
		});
	} catch {
		// Chrome allows no extension in some pages, such as its web store and error pages.
	}
}

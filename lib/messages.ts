import { browser } from 'wxt/browser';
import type { Explanation } from './context';
import type { NewWord, WordStatus } from './db';
import type { Engine } from './engine';
import type { Result } from './result';
import type { TranslateError, Translation } from './translate';

export type Message =
	| { type: 'translate'; text: string; title?: string }
	| { type: 'explain'; term: string; sentence: string }
	| { type: 'wordStatus'; term: string }
	| { type: 'setLearned'; term: string; learned: boolean }
	| { type: 'save'; word: NewWord }
	| { type: 'openReview'; view?: View };

export type View = 'review' | 'dictionary' | 'settings';

/** Sent to a tab. Its content script answers with the state after the action. */
export type PageRequest = { type: 'pageTranslation'; action: 'read' | 'toggle' };
export type PageState = { siteEnabled: boolean; translated: boolean };

/** Sent by the background. Only the offscreen document answers it. */
export type OffscreenRequest =
	| { type: 'translateOffscreen'; text: string; title?: string; engine: Engine }
	| { type: 'explainOffscreen'; term: string; sentence: string; engine: Engine };

export type MessageError = TranslateError | 'storage' | 'disconnected';

type Values = {
	translate: Translation;
	explain: Explanation;
	wordStatus: WordStatus;
	setLearned: null;
	save: null;
	openReview: null;
};
export type Reply<Type extends Message['type']> = Result<Values[Type], MessageError>;

/** Returns null for a page that tsbird does not run in. */
export async function sendToPage(
	tabId: number,
	action: PageRequest['action'],
): Promise<PageState | null> {
	const request: PageRequest = { type: 'pageTranslation', action };
	try {
		return (await browser.tabs.sendMessage(tabId, request)) ?? null;
	} catch {
		return null;
	}
}

export async function send<Sent extends Message>(message: Sent): Promise<Reply<Sent['type']>> {
	try {
		return await browser.runtime.sendMessage(message);
	} catch {
		// Pages opened before the extension was updated can no longer reach it.
		return { ok: false, error: 'disconnected' };
	}
}

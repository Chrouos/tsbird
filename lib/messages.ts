import { browser } from 'wxt/browser';
import type { NewWord } from './db';
import type { Result } from './result';
import type { TranslateError, Translation } from './translate';

export type Message =
	| { type: 'translate'; text: string }
	| { type: 'save'; word: NewWord }
	| { type: 'openReview' };

/** Sent by the background. Only the offscreen document answers it. */
export type OfflineRequest = { type: 'translateOffline'; text: string };

export type MessageError = TranslateError | 'storage' | 'disconnected';

type Values = { translate: Translation; save: null; openReview: null };
export type Reply<Type extends Message['type']> = Result<Values[Type], MessageError>;

export async function send<Sent extends Message>(message: Sent): Promise<Reply<Sent['type']>> {
	try {
		return await browser.runtime.sendMessage(message);
	} catch {
		// Pages opened before the extension was updated can no longer reach it.
		return { ok: false, error: 'disconnected' };
	}
}

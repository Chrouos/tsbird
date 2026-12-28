import { browser } from 'wxt/browser';
import { watchStored } from './stored';

/**
 * What translates sentences. Single words come from the packaged dictionary with all of them.
 * `bundled` is Mozilla's packaged model, `chrome` the translator inside Chrome, and `claude`
 * the only one that sends text away, with the reader's own API key.
 */
export type Engine = 'bundled' | 'chrome' | 'claude';

const ENGINES: Engine[] = ['bundled', 'chrome', 'claude'];
const KEY = 'engine';

export function readEngine(stored: unknown): Engine {
	return ENGINES.find((engine) => engine === stored) ?? 'bundled';
}

export async function loadEngine(): Promise<Engine> {
	return readEngine((await browser.storage.local.get(KEY))[KEY]);
}

export async function saveEngine(engine: Engine): Promise<void> {
	await browser.storage.local.set({ [KEY]: engine });
}

/** Calls back with the stored engine and again after each change. Returns how to stop. */
export function watchEngine(onChange: (engine: Engine) => void): () => void {
	return watchStored(KEY, (stored) => onChange(readEngine(stored)));
}

import { browser } from 'wxt/browser';

/** Calls back with the stored value and again after each change. Returns how to stop. */
export function watchStored(key: string, onChange: (stored: unknown) => void): () => void {
	let active = true;
	let changedMeanwhile = false;
	const changed: Parameters<typeof browser.storage.local.onChanged.addListener>[0] = (changes) => {
		const change = changes[key];
		if (!change) return;
		changedMeanwhile = true;
		if (active) onChange(change.newValue);
	};
	browser.storage.local.onChanged.addListener(changed);
	browser.storage.local.get(key).then(
		(stored) => {
			if (active && !changedMeanwhile) onChange(stored[key]);
		},
		(error) => console.warn(`Could not read ${key}`, error),
	);
	return () => {
		active = false;
		// After an update or a reload, the old page script may not call the extension.
		if (browser.runtime?.id) browser.storage.local.onChanged.removeListener(changed);
	};
}

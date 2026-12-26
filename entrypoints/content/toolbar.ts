import { element, iconButton } from './dom';
import type { Lookup, LookupError } from './lookup';
import { createSaveButton } from './save-button';
import { loadVoices, NO_VOICE_TEXT, speak } from './speech';

export function createToolbar({
	lookup,
	onTranslate,
	onTranslateParagraph,
	onSaveFailed,
}: {
	lookup: Lookup;
	onTranslate: () => void;
	onTranslateParagraph: () => void;
	onSaveFailed: (error: LookupError) => void;
}): HTMLElement {
	// Starts early, so the voices are usually ready when 朗讀 is pressed.
	void loadVoices();

	const status = element('span', { className: 'toolbar-status' });
	status.setAttribute('role', 'status');

	const toolbar = element(
		'div',
		{ className: 'toolbar' },
		iconButton('translate', '翻譯', onTranslate),
		iconButton('speak', '朗讀', async () => {
			if (!(await speak(lookup.text))) status.textContent = NO_VOICE_TEXT;
		}),
		createSaveButton({
			lookup,
			onStatus: (text) => (status.textContent = text),
			onFailed: onSaveFailed,
		}),
		iconButton('paragraph', '翻譯整段', onTranslateParagraph),
		status,
	);
	toolbar.setAttribute('role', 'group');
	toolbar.setAttribute('aria-label', 'tsbird');
	// Keeps the page's selection when a button is pressed.
	toolbar.addEventListener('mousedown', (event) => event.preventDefault());

	return element('div', { className: 'toolbar-area' }, toolbar);
}

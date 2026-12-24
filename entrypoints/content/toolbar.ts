import { drawIcon, element, iconButton, labelIconButton } from './dom';
import type { Lookup, LookupError } from './lookup';
import { loadVoices, NO_VOICE_TEXT, speak } from './speech';

export function createToolbar({
	lookup,
	onTranslate,
	onSaveFailed,
}: {
	lookup: Lookup;
	onTranslate: () => void;
	onSaveFailed: (error: LookupError) => void;
}): HTMLElement {
	// Starts early, so the voices are usually ready when 朗讀 is pressed.
	void loadVoices();

	const status = element('span', { className: 'toolbar-status' });
	status.setAttribute('role', 'status');

	async function save() {
		if (lookup.isSavingOrSaved) return;
		add.replaceChildren(drawIcon('busy'));
		labelIconButton(add, '加入中…');
		status.textContent = '加入中…';

		const saved = await lookup.save();
		if (!saved.ok) {
			onSaveFailed(saved.error);
			return;
		}
		add.replaceChildren(drawIcon('added'));
		labelIconButton(add, '已加入');
		status.textContent = '已加入';
	}

	const add = iconButton('add', '加入字典', save);
	const toolbar = element(
		'div',
		{ className: 'toolbar' },
		iconButton('translate', '翻譯', onTranslate),
		iconButton('speak', '朗讀', async () => {
			if (!(await speak(lookup.text))) status.textContent = NO_VOICE_TEXT;
		}),
		add,
		status,
	);
	toolbar.setAttribute('role', 'group');
	toolbar.setAttribute('aria-label', 'tsbird');
	// Keeps the page's selection when a button is pressed.
	toolbar.addEventListener('mousedown', (event) => event.preventDefault());

	return element('div', { className: 'toolbar-area' }, toolbar);
}

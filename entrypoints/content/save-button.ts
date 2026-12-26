import { drawIcon, iconButton, labelIconButton } from './dom';
import type { Lookup, LookupError } from './lookup';

/** An icon that saves the word once and then shows that it is saved. */
export function createSaveButton({
	lookup,
	onStatus,
	onFailed,
}: {
	lookup: Lookup;
	onStatus?: (text: string) => void;
	onFailed: (error: LookupError) => void;
}): HTMLButtonElement {
	function show(icon: 'busy' | 'added', text: string) {
		save.replaceChildren(drawIcon(icon));
		labelIconButton(save, text);
		onStatus?.(text);
	}

	async function run() {
		show('busy', '加入中…');
		const saved = await lookup.save();
		if (saved.ok) show('added', '已加入');
		else onFailed(saved.error);
	}

	const save = iconButton('add', '加入字典', () => {
		if (!lookup.isSavingOrSaved) void run();
	});
	if (lookup.isSavingOrSaved) void run();
	else {
		void lookup.status().then((status) => {
			if (status === 'new' || lookup.isSavingOrSaved) return;
			save.replaceChildren(drawIcon('known'));
			labelIconButton(save, lookup.hasSentence ? '已在字典，加入這個例句' : '已在字典');
		});
	}
	return save;
}

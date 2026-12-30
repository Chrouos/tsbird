import { send } from '@/lib/messages';
import type { SizeName, SubtitleLayout } from '@/lib/subtitle-layout';
import { SIZE_MAX, SIZE_MIN, SIZE_STEP } from '@/lib/subtitle-layout';
import { button, drawIcon, drawSparrow, element, type Icon } from './dom';
import type { SubtitleSettings } from './subtitles';

export type MenuActions = {
	toggle: (name: keyof SubtitleSettings) => void;
	resize: (name: SizeName, percent: number) => void;
	resetPosition: () => void;
	download: () => void;
	onToggleMenu: () => void;
};

export type PlayerMenu = {
	/** The sparrow between the controls of the player. */
	opener: HTMLButtonElement;
	menu: HTMLElement;
	update: (settings: SubtitleSettings, layout: SubtitleLayout, state: CaptionState) => void;
};

type CaptionState = {
	isMoved: boolean;
	/** The player shows such captions itself, so their size and place are not up to tsbird. */
	isAlreadyChinese: boolean;
	/** How many captions were seen in this video. */
	seen: number;
	/** Set while a download is prepared, or when it lacks something. */
	downloadStatus: string;
};

const SIZES: Record<SizeName, string> = { english: '英文大小', chinese: '中文大小' };

export function createPlayerMenu(actions: MenuActions): PlayerMenu {
	const state = element('span', { className: 'state' });
	const opener = button('', actions.onToggleMenu);
	opener.className = 'opener';
	opener.setAttribute('aria-label', 'tsbird 字幕選單');
	opener.setAttribute('aria-expanded', 'false');
	opener.append(drawSparrow(), state);

	const toggleRow = (icon: Icon, label: string, name: keyof SubtitleSettings) => {
		const row = button('', () => actions.toggle(name));
		row.className = 'menu-row';
		row.setAttribute('role', 'switch');
		row.append(drawIcon(icon), element('span', { text: label }), element('i', { className: 'knob' }));
		return row;
	};
	const bilingual = toggleRow('captions', '中文字幕', 'bilingual');
	const words = toggleRow('tap', '點單字查意思', 'words');

	const sizeRow = (name: SizeName) => {
		const value = element('output');
		let percent = 100;
		const step = (icon: Icon, verb: string, by: number) => {
			const changed = button('', () => actions.resize(name, percent + by));
			changed.className = 'step';
			changed.setAttribute('aria-label', `${verb}${SIZES[name]}`);
			changed.append(drawIcon(icon));
			return changed;
		};
		const smaller = step('minus', '縮小', -SIZE_STEP);
		const larger = step('plus', '放大', SIZE_STEP);
		const stepper = element('span', { className: 'stepper' }, smaller, value, larger);
		const label = element('span', { text: SIZES[name] });
		return {
			row: element('div', { className: 'menu-row' }, drawIcon('size'), label, stepper),
			update(next: number) {
				percent = next;
				value.textContent = `${next}%`;
				smaller.disabled = next <= SIZE_MIN;
				larger.disabled = next >= SIZE_MAX;
			},
		};
	};
	const english = sizeRow('english');
	const chinese = sizeRow('chinese');

	const reset = button('放回原位', actions.resetPosition);
	reset.className = 'reset';
	const position = element(
		'div',
		{ className: 'menu-row' },
		drawIcon('move'),
		element('span', { text: '拖動字幕可以移動' }),
		reset,
	);
	const note = element('p', {
		className: 'note',
		text: '現在的字幕已經是中文，所以照播放器原樣顯示。在播放器選英文字幕，就能看中英對照、點單字。',
	});
	const downloadLabel = element('span');
	const download = button('', actions.download);
	download.className = 'menu-row';
	download.append(drawIcon('download'), downloadLabel);
	const downloadNote = element('p', { className: 'note' });
	downloadNote.setAttribute('role', 'status');
	const review = button('', () => void send({ type: 'openReview', view: 'review' }));
	review.className = 'menu-row';
	review.append(drawIcon('book'), element('span', { text: '複習單字' }));

	const menu = element(
		'div',
		{ className: 'menu' },
		...[bilingual, words, element('hr'), note, english.row, chinese.row, position, element('hr'), download, downloadNote, review],
	);
	menu.setAttribute('role', 'group');
	menu.setAttribute('aria-label', 'tsbird 字幕');

	return {
		opener,
		menu,
		update(settings, layout, { isMoved, isAlreadyChinese, seen, downloadStatus }) {
			note.hidden = !isAlreadyChinese;
			for (const row of [english.row, chinese.row, position]) row.hidden = isAlreadyChinese;
			bilingual.setAttribute('aria-checked', String(settings.bilingual));
			words.setAttribute('aria-checked', String(settings.words));
			state.textContent = settings.bilingual ? '中' : 'EN';
			english.update(layout.english);
			chinese.update(layout.chinese);
			reset.disabled = !isMoved;
			const label = seen > 0 ? `下載字幕（看過的 ${seen} 句）` : '下載字幕（還沒看到字幕）';
			if (downloadLabel.textContent !== label) downloadLabel.textContent = label;
			download.disabled = seen === 0;
			if (downloadNote.textContent !== downloadStatus) downloadNote.textContent = downloadStatus;
			downloadNote.hidden = !downloadStatus;
		},
	};
}

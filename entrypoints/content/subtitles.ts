import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { send } from '@/lib/messages';
import { markRules, type MarkStyle } from '@/lib/mark-style';
import { setPreference } from '@/lib/preferences';
import {
	DEFAULT_LAYOUT,
	defaultPosition,
	fontSizes,
	joinLines,
	placeCaption,
	positionOf,
	saveLayout,
	watchLayout,
	type Position,
	type SubtitleLayout,
} from '@/lib/subtitle-layout';
import { collapseWhitespace, hasLatinLetters, isChinese } from '@/lib/text';
import { fileName, toText, Transcript } from '@/lib/transcript';
import type { Vocabulary } from '@/lib/vocabulary';
import { element, ISOLATED_EVENTS, moveIntoFullscreen, showOnTop } from './dom';
import { ERROR_TEXT } from './error-text';
import { MAX_LENGTH, type LookupError } from './lookup';
import { createPlayerMenu } from './player-menu';
import { splitWords, type Selected } from './selection';
import css from './subtitles.css?inline';

const REFRESH_MS = 150;
const OPENER_SHOWN_MS = 2_500;
const OPENER_SIZE = 44;
const DRAG_SLOP = 4;

type Player = {
	name: string;
	host: RegExp;
	path: RegExp;
	/** Holds the captions for as long as the player exists. */
	layer: string;
	/** Each match is one or more lines of the caption on the screen. */
	captions: string;
	/** Automatic captions grow word by word, so wait until they rest. */
	restMs: number;
	/** Only in the page while captions roll up, as automatic ones do. */
	rollUp?: string;
	/** The buttons at the bottom right, while the player shows them. */
	controls: string;
	controlsHeight: number;
};

const PLAYERS: Player[] = [
	{
		name: 'netflix',
		host: /(^|\.)netflix\.com$/,
		path: /^\/watch\//,
		layer: '.player-timedtext',
		captions: '.player-timedtext .player-timedtext-text-container',
		restMs: 0,
		controls: '[data-uia="controls-standard"] button',
		controlsHeight: 150,
	},
	{
		name: 'youtube',
		host: /(^|\.)youtube\.com$/,
		path: /^\/(watch|shorts|live|embed)\b/,
		layer: '.ytp-caption-window-container',
		captions: '.ytp-caption-window-container .ytp-caption-segment',
		restMs: 450,
		rollUp: '.ytp-caption-window-rollup',
		controls: '.ytp-right-controls',
		controlsHeight: 84,
	},
];

export type SubtitleSettings = { words: boolean; bilingual: boolean };

export type Subtitles = {
	/** null where tsbird is turned off. */
	update: (settings: SubtitleSettings | null) => void;
	/** Colours these words in the captions. */
	mark: (vocabulary: Vocabulary) => void;
	restyle: (style: MarkStyle) => void;
	/** Ends the lookup of a word. The video goes on if the lookup paused it. */
	release: (options: { resume: boolean }) => void;
};

type Cue = { text: string; since: number; translation?: string; requested?: boolean };
type Caption = { text: string; lines: string[]; rollsUp: boolean };

/**
 * Shows the captions of a player in its place, with Chinese and with words to click.
 * Players move their own captions around, for example to make room for their controls.
 * These stay where they are until the viewer drags them.
 */
export async function createSubtitles(
	ctx: ContentScriptContext,
	onWord: (word: Selected, sentence: string) => void,
): Promise<Subtitles | null> {
	const found = PLAYERS.find(({ host }) => host.test(location.hostname));
	if (!found) return null;
	const player = found;

	const ui = await createShadowRootUi(ctx, {
		name: 'tsbird-subtitles',
		position: 'inline',
		anchor: 'html',
		css,
		isolateEvents: ISOLATED_EVENTS,
		onMount(container) {
			const chinese = element('p', { className: 'chinese' });
			chinese.lang = 'zh-Hant';
			const original = element('div', { className: 'original' });
			const caption = element('div', { className: 'caption' }, chinese, original);
			caption.addEventListener('pointerdown', press);
			caption.addEventListener('click', openWord);
			const controls = createPlayerMenu({
				toggle(name) {
					if (!settings) return;
					const preference = name === 'words' ? 'subtitleWords' : 'bilingualSubtitles';
					void setPreference(preference, !settings[name]).catch(warnUnsaved);
				},
				resize: (name, percent) => changeLayout({ ...layout, [name]: percent }),
				resetPosition() {
					const { [player.name]: _, ...positions } = layout.positions;
					changeLayout({ ...layout, positions });
				},
				download: () => void download(),
				onToggleMenu: () => setMenuOpen(!menuOpen),
			});
			for (const part of [caption, controls.opener, controls.menu]) {
				part.popover = 'manual';
				container.append(part);
			}
			return { caption, chinese, original, ...controls };
		},
	});

	/** The captions of the player stay in the page, because tsbird reads them there. */
	const hideOriginal = new CSSStyleSheet();
	hideOriginal.replaceSync(
		`${player.captions} { opacity: 0 !important; pointer-events: none !important; }`,
	);
	hideOriginal.disabled = true;
	document.adoptedStyleSheets.push(hideOriginal);
	ctx.onInvalidated(() => {
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
			(sheet) => sheet !== hideOriginal,
		);
	});

	const markSheet = new CSSStyleSheet();
	ui.shadow.adoptedStyleSheets.push(markSheet);

	let settings: SubtitleSettings | null = null;
	let layout: SubtitleLayout = DEFAULT_LAYOUT;
	let vocabulary: Vocabulary | null = null;
	let timer: number | undefined;
	let cue: Cue | null = null;
	let busy = false;
	let drawn = '';
	let isPressed = false;
	let isOpen = false;
	let menuOpen = false;
	let paused: HTMLVideoElement | null = null;
	let openerUntil = 0;
	let observed: Element | null = null;
	/** Stays as it was between two captions. */
	let isAlreadyChinese = false;
	let transcript = new Transcript();
	let transcriptOf = '';
	let downloadStatus = '';
	let isDownloading = false;
	const mutations = new MutationObserver(() => refresh());
	ctx.onInvalidated(() => mutations.disconnect());

	const warnUnsaved = (error: unknown) => console.warn('Could not save the subtitle settings', error);

	function changeLayout(next: SubtitleLayout) {
		layout = next;
		refresh();
		void saveLayout(next).catch(warnUnsaved);
	}
	ctx.onInvalidated(
		watchLayout((next) => {
			layout = next;
			refresh();
		}),
	);

	function readCaption(): Caption | null {
		const lines = [...document.querySelectorAll<HTMLElement>(player.captions)].flatMap((line) => {
			const { width, height } = line.getBoundingClientRect();
			if (width === 0 || height === 0) return [];
			return line.innerText.split('\n').map(collapseWhitespace).filter(Boolean);
		});
		if (lines.length === 0) return null;
		const rollsUp = Boolean(player.rollUp && document.querySelector(player.rollUp));
		return { text: lines.join(' '), lines: rollsUp ? lines : joinLines(lines), rollsUp };
	}

	function refresh() {
		const parts = ui.mounted;
		if (!parts || !settings) return;
		const video = player.path.test(location.pathname) ? mainVideo() : null;
		const replaces = video !== null && (settings.words || settings.bilingual);
		const caption = replaces ? readCaption() : null;
		if (caption) isAlreadyChinese = isChinese(caption.text);
		else if (!replaces) isAlreadyChinese = false;
		// There is nothing to translate or to look up then, so the player shows them as always.
		hideOriginal.disabled = !replaces || isAlreadyChinese;
		watchPlayer(replaces ? document.querySelector(player.layer) : null);
		remember(isAlreadyChinese ? null : caption, video);
		refreshOpener(parts, video);

		// The words must not change under the pointer or under an open card.
		if (replaces && (isPressed || (isOpen && video.paused))) {
			if (!isPressed && parts.caption.matches(':popover-open')) placeInVideo(parts, video);
			return;
		}
		if (!caption || !video || isAlreadyChinese) {
			cue = null;
			parts.caption.hidePopover();
			return;
		}
		drawOriginal(parts.original, caption);
		drawChinese(parts.chinese, caption.text);
		parts.caption.classList.toggle('rolls-up', caption.rollsUp);
		showOnTop(parts.caption);
		placeInVideo(parts, video);
	}

	function remember(caption: Caption | null, video: HTMLVideoElement | null) {
		// YouTube keeps the video in the query, and both sites change it without loading a page.
		const current = `${location.pathname} ${new URLSearchParams(location.search).get('v') ?? ''}`;
		if (current !== transcriptOf) {
			transcriptOf = current;
			transcript = new Transcript();
			downloadStatus = '';
		}
		if (!video) return;
		const texts = caption ? (caption.rollsUp ? caption.lines : [caption.text]) : [];
		transcript.see(texts, video.currentTime, { grows: caption?.rollsUp });
	}

	/** Saves the captions seen so far. Those without Chinese are translated first. */
	async function download() {
		if (isDownloading) return;
		isDownloading = true;
		const seen = transcript;
		const title = document.title;
		const report = (status: string) => {
			if (seen !== transcript) return;
			downloadStatus = status;
			refresh();
		};
		try {
			const { lines } = seen;
			const missing = [
				...new Set(
					lines
						.filter(({ text, translation }) => !translation && hasLatinLetters(text) && text.length <= MAX_LENGTH)
						.map(({ text }) => text),
				),
			];
			let error: LookupError | null = null;
			for (const [index, text] of missing.entries()) {
				report(`翻譯中… ${index + 1}／${missing.length}`);
				const result = await send({ type: 'translate', text });
				if (result.ok) {
					seen.translated(text, result.value.translation);
				} else if (result.error !== 'no-translation') {
					// The next ones would fail in the same way.
					error = result.error;
					break;
				}
			}
			saveFile(fileName(title), toText(lines));
			const without = lines.filter(({ translation }) => !translation).length;
			report(
				without === 0
					? '已下載'
					: `已下載，有 ${without} 句沒有翻譯。${error ? ERROR_TEXT[error] : ''}`,
			);
		} finally {
			isDownloading = false;
		}
	}

	/** A new caption is replaced before it is painted, so the player's own never flashes. */
	function watchPlayer(layer: Element | null) {
		if (layer === observed) return;
		observed = layer;
		mutations.disconnect();
		if (layer) mutations.observe(layer, { childList: true, characterData: true, subtree: true });
	}

	function drawOriginal(original: HTMLElement, { lines }: Caption) {
		const words = settings?.words ?? false;
		const key = JSON.stringify([words, ...lines]);
		if (key === drawn) return;
		drawn = key;
		original.replaceChildren(
			...lines.map((line) => {
				const row = element('p');
				let end = 0;
				for (const mark of vocabulary?.find(line) ?? []) {
					row.append(...drawWords(line.slice(end, mark.start), words));
					const marked = element('mark');
					marked.dataset.level = String(mark.entry.level);
					marked.append(...drawWords(line.slice(mark.start, mark.end), words));
					row.append(marked);
					end = mark.end;
				}
				row.append(...drawWords(line.slice(end), words));
				return row;
			}),
		);
	}

	function drawChinese(chinese: HTMLElement, text: string) {
		if (cue?.text !== text) {
			// While a caption grows, the Chinese for its beginning stays.
			const grows = cue !== null && text.startsWith(cue.text);
			cue = {
				text,
				since: performance.now(),
				translation: grows ? cue?.translation : undefined,
			};
		}
		const translates =
			settings?.bilingual === true && hasLatinLetters(text) && text.length <= MAX_LENGTH;
		// Stays as an empty line until the Chinese is there.
		chinese.hidden = !translates;
		if (!translates) return;
		if (!busy && !cue.requested && performance.now() - cue.since >= player.restMs) {
			void translate(cue);
		}
		const translation = cue.translation ?? '';
		if (chinese.textContent !== translation) chinese.textContent = translation;
	}

	async function translate(current: Cue) {
		busy = true;
		current.requested = true;
		try {
			const result = await send({ type: 'translate', text: current.text });
			if (result.ok) {
				current.translation = result.value.translation;
				transcript.translated(current.text, result.value.translation);
			}
		} finally {
			busy = false;
			refresh();
		}
	}

	function placeInVideo({ caption }: { caption: HTMLElement }, video: HTMLVideoElement) {
		const box = video.getBoundingClientRect();
		const sizes = fontSizes(layout, box.width);
		caption.style.setProperty('--english', `${sizes.english}px`);
		caption.style.setProperty('--chinese', `${sizes.chinese}px`);
		caption.style.maxWidth = `${box.width * 0.86}px`;
		const position =
			layout.positions[player.name] ?? defaultPosition(box, player.controlsHeight);
		moveTo(caption, placeCaption(box, sizeOf(caption), position));
	}

	/** Comes and goes with the controls of the player. */
	function refreshOpener(
		{ opener, menu, update }: NonNullable<typeof ui.mounted>,
		video: HTMLVideoElement | null,
	) {
		const isHovered = opener.matches(':hover, :focus-visible');
		if (!video || (!menuOpen && !isHovered && performance.now() > openerUntil)) {
			menuOpen = false;
			opener.hidePopover();
			menu.hidePopover();
			return;
		}
		update(settings!, layout, { isMoved: player.name in layout.positions, isAlreadyChinese, seen: transcript.size, downloadStatus });
		showOnTop(opener);
		const place = openerPlace(player.controls, video.getBoundingClientRect());
		// The controls may be gone while the pointer is still on the sparrow. It then stays there.
		if (place || !opener.style.left) moveTo(opener, place ?? { left: 16, top: 72 });
		opener.setAttribute('aria-expanded', String(menuOpen));
		if (!menuOpen) {
			menu.hidePopover();
			return;
		}
		showOnTop(menu);
		const anchor = opener.getBoundingClientRect();
		const { width, height } = sizeOf(menu);
		const above = anchor.top - height - 12;
		moveTo(menu, {
			// At the edge of the video, where it covers the least of the captions.
			left: Math.max(8, Math.min(video.getBoundingClientRect().right, innerWidth) - width - 16),
			top: above >= 8 ? above : Math.min(anchor.bottom + 12, innerHeight - height - 8),
		});
	}

	function setMenuOpen(open: boolean) {
		if (menuOpen === open) return;
		menuOpen = open;
		openerUntil = performance.now() + OPENER_SHOWN_MS;
		refresh();
	}

	/** Starts a drag. Without a move it stays a click. */
	function press(event: PointerEvent) {
		const parts = ui.mounted;
		const video = mainVideo();
		if (event.button !== 0 || isOpen || !parts || !video) return;
		const { caption } = parts;
		const start = caption.getBoundingClientRect();
		const box = video.getBoundingClientRect();
		let dropped: Position | null = null;
		const released = new AbortController();
		const options = { capture: true, signal: released.signal };
		isPressed = true;
		const move = ({ clientX, clientY }: PointerEvent) => {
			const by = { x: clientX - event.clientX, y: clientY - event.clientY };
			if (!dropped && Math.hypot(by.x, by.y) <= DRAG_SLOP) return;
			if (!dropped) {
				caption.classList.add('dragged');
				// Also sends the click at the end to the caption instead of to a word or the player.
				caption.setPointerCapture(event.pointerId);
			}
			const corner = { left: start.left + by.x, top: start.top + by.y };
			dropped = positionOf(box, sizeOf(caption), corner);
			moveTo(caption, placeCaption(box, sizeOf(caption), dropped));
		};
		const end = () => {
			released.abort();
			caption.classList.remove('dragged');
			// The click comes right after this and still needs the same words.
			ctx.setTimeout(() => {
				isPressed = false;
				if (dropped) {
					changeLayout({
						...layout,
						positions: { ...layout.positions, [player.name]: dropped },
					});
				} else {
					refresh();
				}
			}, 0);
		};
		window.addEventListener('pointermove', move, options);
		window.addEventListener('pointerup', end, options);
		window.addEventListener('pointercancel', end, options);
		ctx.onInvalidated(() => released.abort());
	}

	function openWord({ target }: MouseEvent) {
		const word = target instanceof Element ? target.closest('.word') : null;
		if (!word || !cue) return;
		const video = mainVideo();
		if (video && !video.paused) {
			video.pause();
			paused = video;
			// The viewer may start it again, and then closing the card must not touch it.
			video.addEventListener('play', () => (paused = null), { once: true });
		}
		isOpen = true;
		showOpenWord(word);
		const range = document.createRange();
		range.selectNodeContents(word);
		onWord({ text: word.textContent ?? '', range }, cue.text);
	}

	function showOpenWord(word: Element | null) {
		ui.mounted?.original.querySelector('.word.open')?.classList.remove('open');
		word?.classList.add('open');
	}

	ctx.addEventListener(
		window,
		'pointermove',
		() => {
			const wasShown = performance.now() <= openerUntil;
			openerUntil = performance.now() + OPENER_SHOWN_MS;
			if (!wasShown) refresh();
		},
		{ capture: true, passive: true },
	);
	const isInside = (event: Event) => event.composedPath().includes(ui.shadowHost);
	ctx.addEventListener(
		window,
		'pointerdown',
		(event) => {
			if (menuOpen && !isInside(event)) setMenuOpen(false);
		},
		{ capture: true },
	);
	ctx.addEventListener(
		window,
		'keydown',
		(event) => {
			if (event.key !== 'Escape' || !menuOpen || isOpen) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			setMenuOpen(false);
		},
		{ capture: true },
	);
	ctx.addEventListener(window, 'scroll', () => refresh(), { capture: true, passive: true });
	ctx.addEventListener(window, 'resize', () => refresh());
	ctx.addEventListener(document, 'fullscreenchange', () => {
		const parts = ui.mounted;
		if (!parts) return;
		for (const part of [parts.caption, parts.opener, parts.menu]) part.hidePopover();
		moveIntoFullscreen(ui.shadowHost);
		menuOpen = false;
		refresh();
	});

	return {
		update(next) {
			settings = next;
			if (next && timer === undefined) {
				ui.mount();
				moveIntoFullscreen(ui.shadowHost);
				timer = ctx.setInterval(refresh, REFRESH_MS);
			} else if (!next && timer !== undefined) {
				window.clearInterval(timer);
				timer = undefined;
				cue = null;
				drawn = '';
				menuOpen = false;
				hideOriginal.disabled = true;
				watchPlayer(null);
				ui.remove();
			}
			refresh();
		},
		mark(next) {
			vocabulary = next;
			drawn = '';
			refresh();
		},
		restyle(style) {
			markSheet.replaceSync(markRules(style, (level) => `mark[data-level='${level}']`));
		},
		release({ resume }) {
			if (!isOpen) return;
			isOpen = false;
			showOpenWord(null);
			if (resume && paused) void paused.play().catch(() => {});
			refresh();
		},
	};
}

function saveFile(name: string, text: string) {
	const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
	const link = element('a');
	link.href = url;
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function drawWords(text: string, clickable: boolean): Node[] {
	if (!clickable) return [new Text(text)];
	return [...splitWords(text)].map((part) =>
		part.isWord ? element('span', { className: 'word', text: part.text }) : new Text(part.text),
	);
}

/** Exact, because rounded sizes would move the last line by a part of a pixel. */
const sizeOf = (target: HTMLElement) => target.getBoundingClientRect();

function moveTo(target: HTMLElement, { left, top }: { left: number; top: number }) {
	target.style.left = `${left}px`;
	target.style.top = `${top}px`;
}

/** Left of the buttons at the bottom right, as if it were one of them. */
function openerPlace(controls: string, video: DOMRect): { left: number; top: number } | null {
	const boxes = [...document.querySelectorAll(controls)]
		.filter((control) => control.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
		.map((control) => control.getBoundingClientRect())
		.filter(({ width, right }) => width > 0 && right > video.left + video.width * 0.6)
		.sort((a, b) => a.left - b.left);
	const [first, second] = boxes;
	if (!first) return null;
	const gap = second ? Math.max(8, Math.min(second.left - first.right, 40)) : 8;
	return {
		left: first.left - gap - OPENER_SIZE,
		top: first.top + first.height / 2 - OPENER_SIZE / 2,
	};
}

function mainVideo(): HTMLVideoElement | null {
	const area = (video: HTMLVideoElement) => video.offsetWidth * video.offsetHeight;
	return [...document.querySelectorAll('video')].reduce<HTMLVideoElement | null>(
		(largest, video) => (area(video) > (largest ? area(largest) : 0) ? video : largest),
		null,
	);
}

import type { PageRequest, PageState } from '@/lib/messages';
import { DEFAULT_PREFERENCES, watchPreferences, type Preference } from '@/lib/preferences';
import { Vocabulary, type Entry } from '@/lib/vocabulary';
import { watchEngine } from '@/lib/engine';
import { watchStyle } from '@/lib/mark-style';
import { watchTranslationStyle } from '@/lib/translation-style';
import { watchVocabulary } from '@/lib/vocabulary-watch';
import { siteIsEnabled } from '@/lib/site-access';
import { createAnnotation, fitsAnnotation } from './annotation';
import { createCard } from './card';
import { ISOLATED_EVENTS, moveIntoFullscreen, showOnTop } from './dom';
import { createMarker } from './highlight';
import { Lookup, type LookupError } from './lookup';
import { PageTranslation } from './page-translation';
import { readSelection, sentenceOf, wordAtPoint, type Selected } from './selection';
import { stopSpeaking } from './speech';
import css from './style.css?inline';
import { createSubtitles } from './subtitles';
import { createToolbar } from './toolbar';
import { createWordMarks } from './word-marks';

const MARGIN = 8;
const CLICK_DELAY_MS = 300;
const CLICK_SLOP = 5;
const EXPLAIN_WAIT_MS = 1_000;

type Shown = {
	kind: 'toolbar' | 'card' | 'annotation';
	element: HTMLElement;
	range: Range;
	/** The setting that allows it. Turning the setting off hides it. */
	source: Preference;
	place?: () => void;
	/** Of an annotation. */
	lookup?: Lookup;
};

export default defineContentScript({
	matches: ['http://*/*', 'https://*/*'],
	async main(ctx) {
		const ui = await createShadowRootUi(ctx, {
			name: 'tsbird-ui',
			position: 'inline',
			// Outside <body>, so a transform on it cannot move fixed elements.
			anchor: 'html',
			css,
			isolateEvents: ISOLATED_EVENTS,
			onMount: () => {},
		});
		let shown: Shown | null = null;
		let returnFocusTo: Element | null = null;
		let pointerStart: { x: number; y: number } | null = null;
		let pendingClick: number | undefined;
		let preferences = DEFAULT_PREFERENCES;
		let enabled = false;
		let vocabulary = new Vocabulary();

		const page = new PageTranslation();
		const marker = createMarker(ctx);
		const subtitles = await createSubtitles(ctx, (word, sentence) => {
			const context = { sentence, url: location.href, title: document.title };
			const lookup = new Lookup(word.text, context, vocabulary.match(word.text)?.id);
			showCard(lookup, word.range, 'subtitleWords');
		});
		const marks = await createWordMarks(ctx, marker, (word, entry) => {
			showCard(lookupFor(word, entry), word.range, 'markWords');
		});
		const updateMarks = () => {
			const marksWords = enabled && preferences.markWords;
			marks.update(vocabulary, marksWords);
			subtitles?.mark(marksWords ? vocabulary : new Vocabulary());
		};
		ctx.onInvalidated(
			watchVocabulary((next) => {
				vocabulary = next;
				updateMarks();
			}),
		);

		ctx.onInvalidated(
			watchStyle((style) => {
				for (const part of [marker, marks, subtitles]) part?.restyle(style);
			}),
		);

		ctx.onInvalidated(watchEngine((engine) => page.changeEngine(engine)));
		ctx.onInvalidated(watchTranslationStyle((style) => page.restyle(style)));

		const keepInPlace = () => {
			if (shown?.place) shown.place();
			else if (shown) place(shown, preferences.translationAbove);
		};
		const resizes = new ResizeObserver(keepInPlace);
		ctx.onInvalidated(
			watchPreferences(
				(next) => {
					const styleChanged = next.inlineTranslation !== preferences.inlineTranslation;
					preferences = next;
					enabled = siteIsEnabled(next.siteRules, location.hostname);
					updateMarks();
					if (!enabled) {
						page.stop();
						marks.unpinAll();
					}
					if (!enabled || !next.clickToTranslate) window.clearTimeout(pendingClick);
					subtitles?.update(
						enabled ? { words: next.subtitleWords, bilingual: next.bilingualSubtitles } : null,
					);
					if (
						shown &&
						(!enabled || !next[shown.source] || (shown.kind === 'annotation' && styleChanged))
					) {
						hide();
					} else {
						keepInPlace();
					}
				},
				(error) => console.warn('Could not read tsbird preferences', error),
			),
		);
		ctx.onInvalidated(() => page.stop());

		const onPageRequest = (
			request: PageRequest,
			_sender: unknown,
			sendResponse: (state: PageState) => void,
		) => {
			if (request.type !== 'pageTranslation') return;
			if (request.action === 'toggle' && enabled) {
				if (page.active) page.stop();
				else page.start();
			}
			sendResponse({ siteEnabled: enabled, translated: page.active });
		};
		browser.runtime.onMessage.addListener(onPageRequest);
		ctx.onInvalidated(() => {
			// Throws once the extension was updated or reloaded, and nothing is left to remove then.
			if (browser.runtime?.id) browser.runtime.onMessage.removeListener(onPageRequest);
		});

		/** Leaves the translation of an annotation above its word, also after a click elsewhere. */
		async function keepAnnotation({ lookup, range, source }: Shown) {
			const open = () => showTranslation(lookup!, range, source);
			const result = await lookup!.translate();
			if (!result.ok) return;
			// The meaning in this sentence is usually known already. The model may still be busy, though.
			const explained = await Promise.race([lookup!.explain(), wait(EXPLAIN_WAIT_MS)]);
			const isShownAgain = shown?.kind === 'annotation' && shown.range === range;
			if (!enabled || isShownAgain) return;
			marks.pin({ range, open, meaning: explained?.meaning ?? explained?.likely ?? result.value.translation });
		}

		function show(next: Shown) {
			if (shown?.kind === 'annotation') void keepAnnotation(shown);
			if (!shown) {
				ui.mount();
				moveIntoFullscreen(ui.shadowHost);
			}
			ui.uiContainer.replaceChildren(next.element);
			showOnTop(next.element);
			shown = next;
			resizes.disconnect();
			resizes.observe(next.element);
		}

		function focusUi(target: HTMLElement | null) {
			if (document.activeElement !== ui.shadowHost) returnFocusTo = document.activeElement;
			target?.focus({ preventScroll: true });
		}

		function hide({ resumeVideo = true, keep = true } = {}) {
			if (!shown) return;
			const annotation = shown.kind === 'annotation' ? shown : null;
			subtitles?.release({ resume: resumeVideo });
			const hadFocus = document.activeElement === ui.shadowHost;
			shown = null;
			resizes.disconnect();
			stopSpeaking();
			ui.remove();
			if (hadFocus && returnFocusTo instanceof HTMLElement) {
				returnFocusTo.focus({ preventScroll: true });
			}
			returnFocusTo = null;
			if (annotation && keep) void keepAnnotation(annotation);
		}

		function lookupFor({ text, range }: Selected, entry: Entry | undefined = vocabulary.match(text)) {
			const context = {
				sentence: sentenceOf(range),
				url: location.href,
				title: document.title,
			};
			return new Lookup(text, context, entry?.id);
		}

		function showToolbar(selection: Selected) {
			const { range } = selection;
			const lookup = lookupFor(selection);
			const toolbar = createToolbar({
				lookup,
				onTranslate: () => showTranslation(lookup, range, 'selectionToolbar'),
				onTranslateParagraph: () => {
					page.toggleParagraph(range.startContainer);
					document.getSelection()?.removeAllRanges();
					hide();
				},
				onSaveFailed: (error) => {
					if (shown?.element === toolbar) showCard(lookup, range, 'selectionToolbar', error);
				},
			});
			show({ kind: 'toolbar', element: toolbar, range, source: 'selectionToolbar' });
		}

		function showTranslation(lookup: Lookup, range: Range, source: Preference) {
			if (!preferences.inlineTranslation || !fitsAnnotation(range)) {
				showCard(lookup, range, source);
				return;
			}
			const annotation = createAnnotation({
				lookup,
				range,
				onExpand: () => showCard(lookup, range, source),
				onRemove: () => hide({ keep: false }),
				onSaveFailed: (error) => {
					if (shown?.element === annotation.element) showCard(lookup, range, source, error);
				},
				onUpdate: keepInPlace,
			});
			document.getSelection()?.removeAllRanges();
			marks.unpin(range);
			show({ kind: 'annotation', range, source, lookup, ...annotation });
			keepInPlace();
		}

		function showCard(lookup: Lookup, range: Range, source: Preference, failure?: LookupError) {
			const card = createCard({ lookup, failure, onClose: () => hide() });
			show({ kind: 'card', element: card, range, source });
			focusUi(card);
		}

		function showToolbarForSelection() {
			if (!enabled || !preferences.selectionToolbar) return;
			const selected = readSelection();
			if (selected) showToolbar(selected);
			else hide();
		}

		const isInside = (event: Event) =>
			event
				.composedPath()
				.some(
					(target) =>
						target === ui.shadowHost ||
						(target instanceof Element && /^tsbird-(subtitles|words)$/.test(target.localName)),
				);

		ctx.addEventListener(
			window,
			'pointerdown',
			(event) => {
				if (!enabled || isInside(event)) return;
				window.clearTimeout(pendingClick);
				pointerStart = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
				// This click may reach the player, which then starts the video by itself.
				hide({ resumeVideo: false });
			},
			{ capture: true },
		);
		ctx.addEventListener(
			window,
			'click',
			(event) => {
				const start = pointerStart;
				pointerStart = null;
				if (!enabled || !start || isInside(event)) return;
				if (event.detail !== 1 || event.button !== 0) return;
				if (event.ctrlKey || event.metaKey || event.shiftKey) return;
				const source = event.altKey ? 'altClickToTranslate' : 'clickToTranslate';
				if (!preferences[source]) return;
				if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP) return;
				if (document.getSelection()?.isCollapsed === false) return;

				const word = wordAtPoint(event, { inLinks: event.altKey });
				if (!word) return;
				// Chrome downloads a link that is clicked with Alt.
				if (event.altKey) {
					event.preventDefault();
					event.stopImmediatePropagation();
				}
				// Leave time for a second click to select the word and open the toolbar.
				pendingClick = ctx.setTimeout(() => {
					if (word.range.toString() === word.text && document.getSelection()?.isCollapsed !== false) {
						showTranslation(lookupFor(word), word.range, source);
					}
				}, event.altKey ? 0 : CLICK_DELAY_MS);
			},
			{ capture: true },
		);
		ctx.addEventListener(
			window,
			'pointerup',
			(event) => {
				if (!enabled || event.button !== 0 || isInside(event)) return;
				// Clicking inside a selection clears it only after pointerup.
				ctx.setTimeout(showToolbarForSelection, 0);
			},
			{ capture: true },
		);
		ctx.addEventListener(
			window,
			'keyup',
			(event) => {
				// Releasing Shift ends a selection made with the keyboard.
				if (event.key === 'Shift' && !isInside(event) && (!shown || shown.kind === 'toolbar')) {
					showToolbarForSelection();
				}
			},
			{ capture: true },
		);
		ctx.addEventListener(
			window,
			'keydown',
			(event) => {
				window.clearTimeout(pendingClick);
				if (!shown) return;
				const entersUi =
					event.key === 'Tab' && !event.shiftKey && shown.kind !== 'card' && !isInside(event);
				if (event.key !== 'Escape' && !entersUi) return;

				event.preventDefault();
				event.stopImmediatePropagation();
				if (entersUi) focusUi(shown.element.querySelector('button'));
				else hide({ keep: false });
			},
			{ capture: true },
		);

		ctx.addEventListener(window, 'scroll', keepInPlace, { capture: true, passive: true });
		ctx.addEventListener(window, 'resize', keepInPlace);
		ctx.addEventListener(document, 'fullscreenchange', () => hide());
	},
});

const wait = (ms: number) => new Promise<null>((resolve) => setTimeout(resolve, ms, null));

function place({ element, range, kind }: Shown, translationAbove: boolean) {
	const anchor = range.getBoundingClientRect();
	// The page removed the selected text, so keep the last position.
	if (anchor.width === 0 && anchor.height === 0) return;

	const { offsetWidth: width, offsetHeight: height } = element;
	const maxLeft = document.documentElement.clientWidth - width - MARGIN;
	const maxTop = window.innerHeight - height - MARGIN;
	const below = anchor.bottom + MARGIN;
	const above = anchor.top - height - MARGIN;
	const preferAbove = kind === 'card' && translationAbove;
	const top = above >= MARGIN && (preferAbove || below > maxTop) ? above : below;

	element.style.left = `${Math.max(MARGIN, Math.min(anchor.left, maxLeft))}px`;
	element.style.top = `${Math.max(MARGIN, Math.min(top, maxTop))}px`;
}

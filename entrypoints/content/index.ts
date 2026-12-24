import { createCard } from './card';
import { Lookup, type LookupError } from './lookup';
import { readSelection, sentenceOf, type Selected } from './selection';
import { stopSpeaking } from './speech';
import css from './style.css?inline';
import { createToolbar } from './toolbar';

const MARGIN = 8;

type Shown = { kind: 'toolbar' | 'card'; element: HTMLElement; range: Range };

export default defineContentScript({
	matches: ['http://*/*', 'https://*/*'],
	async main(ctx) {
		const ui = await createShadowRootUi(ctx, {
			name: 'tsbird-ui',
			position: 'inline',
			// Outside <body>, so a transform on it cannot move fixed elements.
			anchor: 'html',
			css,
			isolateEvents: true,
			onMount: () => {},
		});
		let shown: Shown | null = null;
		let returnFocusTo: Element | null = null;

		const keepInPlace = () => {
			if (shown) place(shown);
		};
		const resizes = new ResizeObserver(keepInPlace);

		function show(next: Shown) {
			if (!shown) ui.mount();
			ui.uiContainer.replaceChildren(next.element);
			shown = next;
			resizes.disconnect();
			resizes.observe(next.element);
		}

		function focusUi(target: HTMLElement | null) {
			if (document.activeElement !== ui.shadowHost) returnFocusTo = document.activeElement;
			target?.focus({ preventScroll: true });
		}

		function hide() {
			if (!shown) return;
			const hadFocus = document.activeElement === ui.shadowHost;
			shown = null;
			resizes.disconnect();
			stopSpeaking();
			ui.remove();
			if (hadFocus && returnFocusTo instanceof HTMLElement) {
				returnFocusTo.focus({ preventScroll: true });
			}
			returnFocusTo = null;
		}

		function showToolbar({ text, range }: Selected) {
			const lookup = new Lookup(text, {
				sentence: sentenceOf(range),
				url: location.href,
				title: document.title,
			});
			const toolbar = createToolbar({
				lookup,
				onTranslate: () => showCard(lookup, range),
				onSaveFailed: (error) => {
					if (shown?.element === toolbar) showCard(lookup, range, error);
				},
			});
			show({ kind: 'toolbar', element: toolbar, range });
		}

		function showCard(lookup: Lookup, range: Range, failure?: LookupError) {
			const card = createCard({ lookup, failure, onClose: hide });
			show({ kind: 'card', element: card, range });
			focusUi(card);
		}

		function showToolbarForSelection() {
			const selected = readSelection();
			if (selected) showToolbar(selected);
			else hide();
		}

		const isInside = (event: Event) => event.composedPath().includes(ui.shadowHost);

		ctx.addEventListener(
			window,
			'pointerdown',
			(event) => {
				if (!isInside(event)) hide();
			},
			{ capture: true },
		);
		ctx.addEventListener(
			window,
			'pointerup',
			(event) => {
				if (event.button !== 0 || isInside(event)) return;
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
				if (event.key === 'Shift' && !isInside(event) && shown?.kind !== 'card') {
					showToolbarForSelection();
				}
			},
			{ capture: true },
		);
		ctx.addEventListener(
			window,
			'keydown',
			(event) => {
				if (!shown) return;
				const entersToolbar =
					event.key === 'Tab' && !event.shiftKey && shown.kind === 'toolbar' && !isInside(event);
				if (event.key !== 'Escape' && !entersToolbar) return;

				event.preventDefault();
				event.stopImmediatePropagation();
				if (entersToolbar) focusUi(shown.element.querySelector('button'));
				else hide();
			},
			{ capture: true },
		);

		ctx.addEventListener(window, 'scroll', keepInPlace, { capture: true, passive: true });
		ctx.addEventListener(window, 'resize', keepInPlace);
	},
});

/** Puts the element below the selection, or above it when there is no room, inside the viewport. */
function place({ element, range }: Shown) {
	const anchor = range.getBoundingClientRect();
	// The page removed the selected text, so keep the last position.
	if (anchor.width === 0 && anchor.height === 0) return;

	const { offsetWidth: width, offsetHeight: height } = element;
	const maxLeft = document.documentElement.clientWidth - width - MARGIN;
	const maxTop = window.innerHeight - height - MARGIN;
	const below = anchor.bottom + MARGIN;
	const above = anchor.top - height - MARGIN;
	const top = below > maxTop && above >= MARGIN ? above : below;

	element.style.left = `${Math.max(MARGIN, Math.min(anchor.left, maxLeft))}px`;
	element.style.top = `${Math.max(MARGIN, Math.min(top, maxTop))}px`;
}

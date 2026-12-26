import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { hasLatinLetters } from '@/lib/text';
import { DEFAULT_STYLE, type MarkStyle } from '@/lib/mark-style';
import { Vocabulary, type Entry } from '@/lib/vocabulary';
import { button, ISOLATED_EVENTS } from './dom';
import type { Marker } from './highlight';
import { nearestBlock, type Selected } from './selection';
import css from './word-marks.css?inline';

/** Controls and code stay as they are. Players have their own captions, which subtitles.ts marks. */
const SKIPPED = [
	'tsbird-translation, tsbird-ui, tsbird-subtitles, tsbird-words',
	'script, style, noscript, template, svg, math, pre, code, textarea, input, select, button, nav',
	'[role="navigation"], [role="button"], [role="menu"], [role="textbox"], [aria-hidden="true"]',
	'[contenteditable]:not([contenteditable="false"])',
	'.watch-video, .html5-video-player, .player-timedtext, .ytp-caption-window-container',
].join(', ');
const RESCAN_MS = 300;
/** Pages move text in ways that no event tells, such as an animation. */
const CHECK_MS = 1_000;
const AHEAD = '300px';
const LABEL_SCALE = 0.62;
const LABEL_MIN = 10;
const LABEL_MAX = 16;
/** Height of a line of text without the space between lines, in font sizes. */
const TEXT_HEIGHT = 1.2;

type Mark = {
	range: Range;
	meaning: string;
	open: () => void;
	/** Always has its label, whatever the reader chose for the words of the dictionary. */
	pinned: boolean;
	label: HTMLButtonElement | null;
};
/** A word that was looked up but is not in the dictionary. It stays in this page only. */
export type Pin = { range: Range; meaning: string; open: () => void };
type Block = {
	marks: Mark[];
	/** Null until the block comes near the screen. */
	style: { font: number; label: number; line: number; hasRoom: boolean } | null;
	/** What the page had set itself. */
	lineHeight?: { value: string; priority: string };
};
type Placed = {
	/** Shown for the pointer only, on top of the line above. */
	floats: boolean;
 mark: Mark; x: number; y: number; width: number; size: number; color: string };

export type WordMarks = {
	update: (vocabulary: Vocabulary, enabled: boolean) => void;
	restyle: (style: MarkStyle) => void;
	/** Leaves a translation above the text. Replaces an earlier one at the same place. */
	pin: (pin: Pin) => void;
	unpin: (range: Range) => void;
	unpinAll: () => void;
};

/** Marks the words that the reader is learning or has looked up, with their Chinese above them. */
export async function createWordMarks(
	ctx: ContentScriptContext,
	marker: Marker,
	onWord: (word: Selected, entry: Entry) => void,
): Promise<WordMarks> {
	const ui = await createShadowRootUi(ctx, {
		name: 'tsbird-words',
		position: 'inline',
		anchor: 'html',
		css,
		isolateEvents: ISOLATED_EVENTS,
		onMount(container) {
			const labels = document.createElement('div');
			labels.className = 'labels';
			// Each word can be looked up from the text itself, so these would only be repetition.
			labels.setAttribute('aria-hidden', 'true');
			container.append(labels);
			return labels;
		},
	});

	let vocabulary = new Vocabulary();
	let marksWords = false;
	let style = DEFAULT_STYLE;
	let hovered: Mark | null = null;
	let pointer: { x: number; y: number } | null = null;
	let active = false;
	let pins: (Pin & { text: string })[] = [];
	const blocks = new Map<Element, Block>();
	const near = new Set<Element>();
	const dirty = new Set<Node>();
	let rescan: number | undefined;
	let frame: number | undefined;

	const visibility = new IntersectionObserver(
		(changes) => {
			for (const { target, isIntersecting } of changes) {
				if (isIntersecting) near.add(target);
				else {
					near.delete(target);
					for (const mark of blocks.get(target)?.marks ?? []) removeLabel(mark);
				}
			}
			requestLayout();
		},
		{ rootMargin: AHEAD },
	);
	const resizes = new ResizeObserver(() => requestLayout());
	const changes = new MutationObserver((records) => {
		for (const { target, type } of records) {
			const changed = type === 'characterData' ? target.parentNode : target;
			if (changed) dirty.add(changed);
		}
		// Not postponed again, because some pages never stop changing.
		rescan ??= window.setTimeout(scanChanges, RESCAN_MS);
	});

	function removeLabel(mark: Mark) {
		mark.label?.remove();
		mark.label = null;
	}

	function removeBlock(element: Element) {
		const block = blocks.get(element);
		if (!block) return;
		for (const mark of block.marks) {
			marker.delete(mark.range);
			removeLabel(mark);
		}
		if (block.lineHeight && element instanceof HTMLElement) {
			const { value, priority } = block.lineHeight;
			element.style.setProperty('line-height', value, priority);
			if (!element.getAttribute('style')) element.removeAttribute('style');
		}
		visibility.unobserve(element);
		near.delete(element);
		blocks.delete(element);
	}

	function blockAt(element: Element): Block {
		let block = blocks.get(element);
		if (!block) {
			blocks.set(element, (block = { marks: [], style: null }));
			visibility.observe(element);
			// Known at once for what is on the screen, so a changed word does not blink.
			const { top, bottom } = element.getBoundingClientRect();
			if (bottom > 0 && top < innerHeight) near.add(element);
		}
		return block;
	}

	function scan(root: Element) {
		// The page may have replaced the text of a pin.
		pins = pins.filter(({ range, text }) => range.toString() === text);
		for (const { range, meaning, open } of pins) {
			const element = nearestBlock(range.startContainer);
			if (!element || !root.contains(element)) continue;
			marker.add(range, 'looked-up');
			blockAt(element).marks.push({ range, meaning, open, pinned: true, label: null });
		}
		if (marksWords) scanWords(root);
	}

	function scanWords(root: Element) {
		if (vocabulary.size === 0 || root.closest(SKIPPED)) return;
		const walker = document.createTreeWalker(
			root,
			NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
			(node) => {
				if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
				return node.matches(SKIPPED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
			},
		);
		for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
			if (!hasLatinLetters(node.data)) continue;
			const found = vocabulary.find(node.data);
			const element = found.length > 0 ? nearestBlock(node) : null;
			if (!element) continue;
			const block = blockAt(element);
			for (const { entry, start, end } of found) {
				const range = document.createRange();
				range.setStart(node, start);
				range.setEnd(node, end);
				marker.add(range, entry.level);
				const open = () => onWord({ text: range.toString(), range }, entry);
				block.marks.push({ range, meaning: entry.meaning, open, pinned: false, label: null });
			}
		}
	}

	function scanChanges() {
		rescan = undefined;
		const roots = new Set<Element>();
		for (const node of dirty) {
			// A block may have text in several nodes, so it is always read as a whole.
			const root = node.isConnected ? nearestBlock(node) : null;
			if (root) roots.add(root);
		}
		dirty.clear();
		const outermost = [...roots].filter((root) => {
			for (let at = root.parentElement; at; at = at.parentElement) if (roots.has(at)) return false;
			return true;
		});
		for (const element of [...blocks.keys()]) {
			if (!element.isConnected || outermost.some((root) => root.contains(element))) {
				removeBlock(element);
			}
		}
		outermost.forEach(scan);
		requestLayout();
	}

	function requestLayout() {
		if (!active || document.hidden) return;
		frame ??= requestAnimationFrame(() => {
			frame = undefined;
			layout();
		});
	}

	/** Reads the text sizes once, and makes room between the lines where there is too little. */
	function prepare(element: Element, block: Block) {
		const computed = getComputedStyle(element);
		const font = parseFloat(computed.fontSize) || 16;
		const label =
			(Math.max(LABEL_MIN, Math.min(font * LABEL_SCALE, LABEL_MAX)) * style.labelSize) / 100;
		const line = parseFloat(computed.lineHeight) || font * TEXT_HEIGHT;
		const needed = font * TEXT_HEIGHT + label;
		const isShort = element.getBoundingClientRect().height < line * 1.6;
		// Taller lines would push text out of a box of a fixed height.
		const isCut = computed.overflowY !== 'visible' || computed.webkitLineClamp !== 'none';
		let hasRoom = line >= needed;
		if (
			!hasRoom &&
			block.marks.some(hasSteadyLabel) &&
			!isShort &&
			!isCut &&
			element instanceof HTMLElement &&
			!element.closest(SKIPPED)
		) {
			block.lineHeight = {
				value: element.style.getPropertyValue('line-height'),
				priority: element.style.getPropertyPriority('line-height'),
			};
			element.style.setProperty('line-height', (needed / font).toFixed(2), 'important');
			hasRoom = true;
		}
		block.style = { font, label, line, hasRoom };
	}

	const hasSteadyLabel = (mark: Mark) => mark.pinned || style.label === 'always';

	function findHovered(): Mark | null {
		if (!pointer) return null;
		const { x, y } = pointer;
		for (const element of near) {
			for (const mark of blocks.get(element)?.marks ?? []) {
				const isAt = [...mark.range.getClientRects()].some(
					({ left, right, top, bottom }) => x >= left && x < right && y >= top && y < bottom,
				);
				if (isAt) return mark;
			}
		}
		return null;
	}

	function layout() {
		const labels = ui.mounted;
		if (!active || !labels) return;
		for (const element of near) {
			const block = blocks.get(element);
			if (block && !block.style) prepare(element, block);
		}

		const origin = labels.getBoundingClientRect();
		const placed: Placed[] = [];
		for (const element of near) {
			const block = blocks.get(element);
			if (!block?.style) continue;
			const top = element.getBoundingClientRect().top;
			for (const mark of block.marks) {
				const floats = !hasSteadyLabel(mark);
				if (floats && mark !== hovered) {
					removeLabel(mark);
					continue;
				}
				const box = [...mark.range.getClientRects()].find(({ width }) => width > 0);
				const start = mark.range.startContainer;
				const parent = start instanceof Element ? start : start.parentElement;
				const isFirstLine = box !== undefined && box.top - top < block.style.line;
				if (
					!box ||
					!parent ||
					(!floats && !block.style.hasRoom && !isFirstLine) ||
					isCovered(parent, box)
				) {
					removeLabel(mark);
					continue;
				}
				const size = block.style.label;
				placed.push({
					mark,
					size,
					floats,
					x: box.left + box.width / 2,
					y: box.top - size * (floats ? 1.6 : 0.95),
					width: widthOf(mark.meaning, size) + (floats ? size : 0),
					color: getComputedStyle(parent).color,
				});
			}
		}
		keepApart(placed.filter(({ floats }) => !floats));
		for (const { mark, x, y, width, size, color, floats } of placed) {
			mark.label ??= createLabel(mark);
			const { style: box } = mark.label;
			box.left = `${Math.round(x - origin.left)}px`;
			box.top = `${Math.round(y - origin.top)}px`;
			box.maxWidth = `${Math.floor(width)}px`;
			box.fontSize = `${size}px`;
			box.color = floats ? '' : color;
			mark.label.classList.toggle('floats', floats);
			if (!mark.label.isConnected) labels.append(mark.label);
		}
	}

	function createLabel({ meaning, open }: Mark): HTMLButtonElement {
		const label = button(meaning, open);
		label.className = 'label';
		label.lang = 'zh-Hant';
		label.tabIndex = -1;
		return label;
	}

	function stop() {
		window.clearTimeout(rescan);
		rescan = undefined;
		if (frame !== undefined) cancelAnimationFrame(frame);
		frame = undefined;
		dirty.clear();
		changes.disconnect();
		visibility.disconnect();
		resizes.disconnect();
		for (const element of [...blocks.keys()]) removeBlock(element);
		if (active) ui.remove();
		active = false;
	}

	function start() {
		if (!(marksWords && vocabulary.size > 0) && pins.length === 0) return;
		active = true;
		ui.mount();
		scan(document.body);
		changes.observe(document.body, { childList: true, subtree: true, characterData: true });
		resizes.observe(document.body);
		layout();
	}

	/** Draws one block again, or everything when nothing was shown before. */
	function redraw({ startContainer }: Range) {
		if (!active) {
			start();
			return;
		}
		const element = nearestBlock(startContainer);
		if (!element) return;
		for (const inner of [...blocks.keys()]) if (element.contains(inner)) removeBlock(inner);
		scan(element);
		requestLayout();
	}

	function unpin(range: Range) {
		const kept = pins.filter((pin) => !overlaps(pin.range, range));
		if (kept.length === pins.length) return;
		pins = kept;
		redraw(range);
	}

	ctx.addEventListener(
		window,
		'pointermove',
		(event) => {
			if (!active || style.label !== 'hover') return;
			// On the way from the word to its label, for a click on it.
			if (event.composedPath().includes(ui.shadowHost)) return;
			const isWaiting = pointer !== null;
			pointer = { x: event.clientX, y: event.clientY };
			if (isWaiting) return;
			requestAnimationFrame(() => {
				const found = findHovered();
				pointer = null;
				if (found === hovered) return;
				hovered = found;
				requestLayout();
			});
		},
		{ capture: true, passive: true },
	);
	ctx.addEventListener(window, 'scroll', requestLayout, { capture: true, passive: true });
	ctx.addEventListener(window, 'resize', requestLayout);
	ctx.addEventListener(document, 'visibilitychange', requestLayout);
	ctx.setInterval(requestLayout, CHECK_MS);
	ctx.onInvalidated(stop);

	return {
		update(next, enabled) {
			if (next === vocabulary && enabled === marksWords) return;
			stop();
			vocabulary = next;
			marksWords = enabled;
			// From now on the word is marked as one of the dictionary, until it is learned.
			if (enabled) pins = pins.filter(({ text }) => !next.match(text));
			start();
		},
		restyle(next) {
			const isSame = next.label === style.label && next.labelSize === style.labelSize;
			style = next;
			hovered = null;
			if (isSame || !active) return;
			stop();
			start();
		},
		pin(added) {
			const text = added.range.toString();
			if (!text || (marksWords && vocabulary.match(text))) return;
			pins = [...pins.filter(({ range }) => !overlaps(range, added.range)), { ...added, text }];
			redraw(added.range);
		},
		unpin,
		unpinAll() {
			if (pins.length === 0) return;
			stop();
			pins = [];
			start();
		},
	};
}

function overlaps(a: Range, b: Range): boolean {
	return (
		a.startContainer.getRootNode() === b.startContainer.getRootNode() &&
		a.compareBoundaryPoints(Range.END_TO_START, b) < 0 &&
		a.compareBoundaryPoints(Range.START_TO_END, b) > 0
	);
}

/** Whether something else hides the word, such as a menu, a dialog or a fixed header. */
function isCovered(parent: Element, box: DOMRect): boolean {
	const x = box.left + box.width / 2;
	const y = box.top + box.height / 2;
	// Outside the window nothing can be asked, and nothing is seen either.
	if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
	for (const target of document.elementsFromPoint(x, y)) {
		if (target === parent || parent.contains(target)) return false;
		if (target.localName.startsWith('tsbird-')) continue;
		// The word is not on the way down, so a box that scrolls has cut it off.
		if (target.contains(parent)) return true;
		const { backgroundColor, backgroundImage } = getComputedStyle(target);
		const isClear = /^rgba\(.*, 0\)$/.test(backgroundColor) && backgroundImage === 'none';
		if (!isClear || target.matches('img, video, canvas, iframe')) return true;
	}
	return true;
}

/** Chinese characters are square. Measuring each label instead would slow down scrolling. */
function widthOf(text: string, size: number): number {
	let width = 0;
	for (const char of text) width += char.charCodeAt(0) > 0x2e80 ? size : size * 0.62;
	return width + 2;
}

/** Shortens labels on one line that would run into each other. */
function keepApart(placed: Placed[]) {
	const inOrder = [...placed].sort((a, b) => a.y - b.y || a.x - b.x);
	for (let at = 1; at < inOrder.length; at++) {
		const left = inOrder[at - 1]!;
		const right = inOrder[at]!;
		if (Math.abs(left.y - right.y) > 2 || right.x <= left.x) continue;
		const free = right.x - left.x - 4;
		if ((left.width + right.width) / 2 <= free) continue;
		// The shorter one keeps its width when that leaves enough for the other.
		const half = Math.min(left.width, right.width, free);
		const rest = Math.max(half, 2 * free - half);
		if (left.width <= right.width) [left.width, right.width] = [half, rest];
		else [left.width, right.width] = [rest, half];
	}
}

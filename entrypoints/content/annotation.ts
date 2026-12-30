import { button, element, iconButton } from './dom';
import type { Lookup, LookupError } from './lookup';
import { createSaveButton } from './save-button';

const GAP = 3;
const MARGIN = 8;
const MAX_TEXT = 60;

/** A longer text has a longer translation, which would cover the lines below. */
export function fitsAnnotation(range: Range): boolean {
	const lines = linesOf(range);
	const [first] = lines;
	return (
		first !== undefined &&
		range.toString().length <= MAX_TEXT &&
		lines.every(({ top, bottom }) => top < first.bottom && bottom > first.top)
	);
}

/** Underlines the text and writes its translation below, in the colours of the page. */
export function createAnnotation({
	lookup,
	range,
	onExpand,
	onRemove,
	onSaveFailed,
	onUpdate,
}: {
	lookup: Lookup;
	range: Range;
	onExpand: () => void;
	onRemove: () => void;
	onSaveFailed: (error: LookupError) => void;
	onUpdate: () => void;
}) {
	const text = button('翻譯中…', onExpand);
	text.className = 'annotation-text';
	text.lang = 'zh-Hant';
	text.setAttribute('aria-describedby', 'tsbird-annotation-hint');
	const hint = element('span', { className: 'annotation-hint', text: '點一下可開啟完整翻譯卡片' });
	hint.id = 'tsbird-annotation-hint';
	const label = element('div', { className: 'annotation-label' }, text, hint);
	label.append(iconButton('close', '移除譯文', onRemove));
	const underlines = element('span');
	underlines.setAttribute('aria-hidden', 'true');
	const annotation = element('div', { className: 'annotation' }, underlines, label);

	const colors = colorsAround(range.startContainer);
	if (colors) {
		annotation.style.setProperty('--surface', colors.surface);
		annotation.style.setProperty('--ink', colors.ink);
	}

	void lookup.translate().then((result) => {
		text.textContent = result.ok ? result.value.translation : '翻不出來，看原因';
		if (result.ok) text.after(createSaveButton({ lookup, onFailed: onSaveFailed }));
		onUpdate();
		if (result.ok) {
			void lookup.explain().then((explained) => {
				const meaning = explained?.meaning ?? explained?.likely;
				if (meaning) text.textContent = meaning;
				onUpdate();
			});
		}
	});

	return {
		element: annotation,
		place() {
			const lines = linesOf(range).filter(({ bottom, top }) => bottom > 0 && top < innerHeight);
			const last = lines.at(-1);
			label.hidden = underlines.hidden = !last;
			if (!last) return;

			underlines.replaceChildren(
				...lines.map(({ left, bottom, width }) => {
					const line = element('span', { className: 'annotation-line' });
					line.style.left = `${left}px`;
					line.style.top = `${bottom}px`;
					line.style.width = `${width}px`;
					return line;
				}),
			);

			const half = label.offsetWidth / 2;
			const center = last.left + last.width / 2;
			label.style.left = `${Math.max(half + MARGIN, Math.min(center, innerWidth - half - MARGIN))}px`;
			const below = last.bottom + GAP;
			const above = (lines[0]?.top ?? last.top) - label.offsetHeight - GAP;
			const fitsBelow = below + label.offsetHeight <= innerHeight - MARGIN;
			label.style.top = `${fitsBelow ? below : Math.max(MARGIN, above)}px`;
		},
	};
}

function linesOf(range: Range): DOMRect[] {
	return Array.from(range.getClientRects()).filter(({ width, height }) => width > 0 && height > 0);
}

/** Returns null over an image or a see-through colour, where no single colour matches. */
function colorsAround(node: Node): { surface: string; ink: string } | null {
	const start = node instanceof Element ? node : node.parentElement;
	if (!start) return null;
	const ink = getComputedStyle(start).color;
	for (let at: Element | null = start; at; at = at.parentElement) {
		const { backgroundColor, backgroundImage } = getComputedStyle(at);
		if (backgroundImage !== 'none') return null;
		if (/^rgb\(/.test(backgroundColor)) return { surface: backgroundColor, ink };
		if (backgroundColor !== 'rgba(0, 0, 0, 0)') return null;
	}
	const isDark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
	return isDark ? null : { surface: '#ffffff', ink };
}

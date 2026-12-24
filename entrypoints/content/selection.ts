import { collapseWhitespace, hasLatinLetters, sentenceAround } from '@/lib/text';

export type Selected = { text: string; range: Range };

export function readSelection(): Selected | null {
	const selection = document.getSelection();
	if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
	if (isEditable(selection.anchorNode) || isEditable(selection.focusNode)) return null;

	const text = collapseWhitespace(selection.toString());
	if (!hasLatinLetters(text)) return null;
	return { text, range: selection.getRangeAt(0).cloneRange() };
}

/** Finds the sentence in the block of text where the selection starts. */
export function sentenceOf(range: Range): string {
	const block = nearestBlock(range.startContainer);
	if (!block) return collapseWhitespace(range.toString());

	let text = '';
	let start: number | null = null;
	let end = 0;

	function visit(node: Node) {
		if (node instanceof Text) {
			if (range.intersectsNode(node)) {
				start ??= text.length + (node === range.startContainer ? range.startOffset : 0);
				end = text.length + (node === range.endContainer ? range.endOffset : node.length);
			}
			// Line breaks in the page source are not visible, so they must not end a sentence.
			text += node.data.replace(/\s/g, ' ');
			return;
		}
		if (!(node instanceof Element)) return;
		const { display } = getComputedStyle(node);
		if (node.localName === 'br') {
			text += '\n';
		} else if (display !== 'none') {
			const separator = node === block || isInline(display) ? '' : '\n';
			text += separator;
			node.childNodes.forEach(visit);
			text += separator;
		}
	}
	visit(block);

	return start === null ? collapseWhitespace(range.toString()) : sentenceAround(text, start, end);
}

function isEditable(node: Node | null): boolean {
	const element = elementOf(node);
	return (
		element !== null &&
		((element instanceof HTMLElement && element.isContentEditable) ||
			element.closest('input, textarea') !== null)
	);
}

function nearestBlock(node: Node): Element | null {
	let element = elementOf(node);
	while (element?.parentElement && isInline(getComputedStyle(element).display)) {
		element = element.parentElement;
	}
	return element;
}

function isInline(display: string): boolean {
	return display.startsWith('inline') || display === 'contents';
}

function elementOf(node: Node | null): Element | null {
	return node instanceof Element ? node : (node?.parentElement ?? null);
}

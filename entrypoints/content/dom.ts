import { SPARROW_SHAPES, SPARROW_VIEW_BOX } from '@/lib/sparrow';
import { splitAtTerm } from '@/lib/text';

export function element<Tag extends keyof HTMLElementTagNameMap>(
	tag: Tag,
	{ className, text }: { className?: string; text?: string } = {},
	...children: Node[]
): HTMLElementTagNameMap[Tag] {
	const created = document.createElement(tag);
	if (className) created.className = className;
	if (text !== undefined) created.textContent = text;
	created.append(...children);
	return created;
}

export function button(text: string, onClick: () => void): HTMLButtonElement {
	const created = element('button', { text });
	created.type = 'button';
	created.addEventListener('click', onClick);
	return created;
}

export function iconButton(icon: Icon, label: string, onClick: () => void): HTMLButtonElement {
	const created = button('', onClick);
	created.className = 'icon-button';
	created.append(drawIcon(icon));
	labelIconButton(created, label);
	return created;
}

export function labelIconButton(target: HTMLButtonElement, label: string) {
	target.setAttribute('aria-label', label);
	target.dataset.tooltip = label;
}

/** Stroke paths on a 20 by 20 grid. */
const ICONS = {
	translate: 'M3 4.5h8M7 2.5v2M9.5 4.5C9 8 6.5 10.5 3 12M4.5 7c1 2.2 3 4 5 5M10 17.5l3.75-9 3.75 9M11.3 14.5h4.9',
	speak: 'M3 7.75v4.5h3L10 15.5v-11L6 7.75zM12.75 7.5a3.6 3.6 0 0 1 0 5M15 5a7 7 0 0 1 0 10',
	add: 'M5 2.5h10v15l-5-3.5-5 3.5zM10 5.5v5M7.5 8h5',
	added: 'M5 2.5h10v15l-5-3.5-5 3.5zM7.5 8l1.8 1.8L12.7 6',
	known: 'M5 2.5h10v15l-5-3.5-5 3.5zM7.5 6.5h5M7.5 9.5h5',
	busy: 'M10 3a7 7 0 1 1-7 7',
	close: 'M5 5l10 10M15 5L5 15',
	captions: 'M2.5 4h15v12h-15zM5.5 9.5h4M12 9.5h2.5M5.5 12.5h2.5M10.5 12.5h4',
	tap: 'M8 10.5v-6a1.25 1.25 0 0 1 2.5 0V9l4 .9c1 .25 1.5 1 1.35 2l-.6 3.6c-.15 1.2-1 2-2.2 2H10c-.9 0-1.6-.4-2.1-1.1L5 12.2c.7-1 1.9-1 3 .3M5.5 6.5a3.8 3.8 0 0 1 7.5-1',
	size: 'M2.5 15.5L6.5 5l4 10.5M3.9 12h5.2M12 15.5l2.75-7 2.75 7M13 13.2h3.5',
	move: 'M10 2.5v15M2.5 10h15M7.75 4.75L10 2.5l2.25 2.25M7.75 15.25L10 17.5l2.25-2.25M4.75 7.75L2.5 10l2.25 2.25M15.25 7.75L17.5 10l-2.25 2.25',
	book: 'M10 5c-1.8-1.4-4.2-1.8-7-1.7v12c2.8-.1 5.2.3 7 1.7 1.8-1.4 4.2-1.8 7-1.7v-12c-2.8-.1-5.2.3-7 1.7zM10 5v12',
	minus: 'M5 10h10',
	plus: 'M5 10h10M10 5v10',
	download: 'M10 3v9.5M6 8.75l4 4 4-4M3.5 16.5h13',
	paragraph: 'M3 4h14M3 7.5h9M5.5 12h11.5M5.5 15.5h8',
};
export type Icon = keyof typeof ICONS;

/** The term in bold inside its sentence. */
export function markTerm(sentence: string, term: string): Node[] {
	const parts = splitAtTerm(sentence, term);
	if (!parts) return [new Text(sentence)];
	return [new Text(parts.before), element('b', { text: parts.match }), new Text(parts.after)];
}

export function drawIcon(icon: Icon): SVGSVGElement {
	const svg = drawSvg('0 0 20 20', [{ d: ICONS[icon] }]);
	svg.classList.add(`icon-${icon}`);
	return svg;
}

export function drawSparrow(): SVGSVGElement {
	const svg = drawSvg(
		SPARROW_VIEW_BOX,
		SPARROW_SHAPES.map((shape) => ({ ...shape, stroke: 'none' })),
	);
	svg.classList.add('sparrow');
	return svg;
}

/** Built node by node, because YouTube forbids scripts to parse markup. */
function drawSvg(viewBox: string, paths: Record<string, string>[]): SVGSVGElement {
	const namespace = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(namespace, 'svg');
	svg.setAttribute('viewBox', viewBox);
	svg.setAttribute('aria-hidden', 'true');
	for (const attributes of paths) {
		const path = document.createElementNS(namespace, 'path');
		for (const [name, value] of Object.entries(attributes)) path.setAttribute(name, value);
		svg.append(path);
	}
	return svg;
}

/** Kept from the page, because inside a player each of them would also play or pause. */
export const ISOLATED_EVENTS = [
	...['keydown', 'keyup', 'keypress'],
	...['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick'],
	...['touchstart', 'touchend'],
];

/** Chrome makes everything outside a fullscreen element inert, so the UI has to move into it. */
export function moveIntoFullscreen(host: HTMLElement) {
	const parent = document.fullscreenElement ?? document.documentElement;
	if (host.isConnected && host.parentElement !== parent) parent.append(host);
}

/** Shows an element in the top layer, above fullscreen players and the page's own dialogs. */
export function showOnTop(target: HTMLElement) {
	target.popover = 'manual';
	if (!target.matches(':popover-open')) target.showPopover();
}

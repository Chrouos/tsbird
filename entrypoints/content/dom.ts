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
	busy: 'M10 3a7 7 0 1 1-7 7',
	close: 'M5 5l10 10M15 5L5 15',
};
export type Icon = keyof typeof ICONS;

export function drawIcon(icon: Icon): SVGSVGElement {
	const namespace = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(namespace, 'svg');
	svg.setAttribute('viewBox', '0 0 20 20');
	svg.setAttribute('aria-hidden', 'true');
	svg.classList.add(`icon-${icon}`);
	const path = document.createElementNS(namespace, 'path');
	path.setAttribute('d', ICONS[icon]);
	svg.append(path);
	return svg;
}

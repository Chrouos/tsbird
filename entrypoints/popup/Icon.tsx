/** Stroke paths on a 20 by 20 grid, like the ones in the toolbar on web pages. */
const PATHS = {
	settings:
		'M3 6h7.5M14.5 6H17M3 14h2.5M9.5 14H17M10.5 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0M5.5 14a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
	translate:
		'M3 4.5h8M7 2.5v2M9.5 4.5C9 8 6.5 10.5 3 12M4.5 7c1 2.2 3 4 5 5M10 17.5l3.75-9 3.75 9M11.3 14.5h4.9',
	captions: 'M2.5 4h15v12h-15zM5.5 9.5h4M12 9.5h2.5M5.5 12.5h2.5M10.5 12.5h4',
	tap: 'M8 10.5v-6a1.25 1.25 0 0 1 2.5 0V9l4 .9c1 .25 1.5 1 1.35 2l-.6 3.6c-.15 1.2-1 2-2.2 2H10c-.9 0-1.6-.4-2.1-1.1L5 12.2c.7-1 1.9-1 3 .3M5.5 6.5a3.8 3.8 0 0 1 7.5-1',
	marker: 'M12.5 3.5l4 4-7 7H5.5v-4zM10.5 5.5l4 4M3 17.5h14',
	panel: 'M2.5 4h15v12h-15zM12 4v12M14 7h1.5M14 9.5h1.5',
	review: 'M4 6.5h10v10.5H4zM6.5 6.5V3.5h10V14H14M6.75 12l1.6 1.6 3-3.4',
	book: 'M10 5c-1.8-1.4-4.2-1.8-7-1.7v12c2.8-.1 5.2.3 7 1.7 1.8-1.4 4.2-1.8 7-1.7v-12c-2.8-.1-5.2.3-7 1.7zM10 5v12',
};
export type PopupIcon = keyof typeof PATHS;

export function Icon({ name }: { name: PopupIcon }) {
	return (
		<svg viewBox="0 0 20 20" aria-hidden="true">
			<path d={PATHS[name]} />
		</svg>
	);
}

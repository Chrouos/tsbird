import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { DEFAULT_STYLE, markRules, type MarkStyle } from '@/lib/mark-style';
import type { Level } from '@/lib/mastery';

/** Words of the dictionary by how familiar they are, and words that were only looked up. */
type Style = Level | 'looked-up';
const STYLES: Style[] = [1, 2, 3, 'looked-up'];
const nameOf = (style: Style) =>
	style === 'looked-up' ? 'tsbird-looked-up' : `tsbird-level-${style}`;

const LOOKED_UP = `::highlight(${nameOf('looked-up')}) { text-decoration: underline 2px #4a9fe8; text-decoration-skip-ink: none; }`;

export type Marker = {
	add: (range: Range, style: Style) => void;
	delete: (range: Range) => void;
	restyle: (style: MarkStyle) => void;
};

/** Colours text without touching the page's own nodes, which a script of the page may still use. */
export function createMarker(ctx: ContentScriptContext): Marker {
	const highlights = new Map(STYLES.map((style) => [style, new Highlight()]));
	const sheet = new CSSStyleSheet();
	const restyle = (style: MarkStyle) =>
		sheet.replaceSync(`${markRules(style, (level) => `::highlight(${nameOf(level)})`)}
${LOOKED_UP}`);
	restyle(DEFAULT_STYLE);
	// Unlike a style element, this also works where the page forbids inline styles.
	document.adoptedStyleSheets.push(sheet);
	for (const [style, highlight] of highlights) CSS.highlights.set(nameOf(style), highlight);
	ctx.onInvalidated(() => {
		for (const style of STYLES) CSS.highlights.delete(nameOf(style));
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
	});
	return {
		add: (range, style) => void highlights.get(style)!.add(range),
		delete(range) {
			for (const highlight of highlights.values()) highlight.delete(range);
		},
		restyle,
	};
}

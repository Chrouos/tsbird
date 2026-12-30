import { browser } from 'wxt/browser';
import { watchStored } from './stored';

/** How the Chinese under each paragraph of a translated page looks. */
export type TranslationStyle = {
	look: Look;
	/** As #rrggbb, or the colour of the original text. */
	color: typeof PAGE_COLOR | string;
	/** In percent. */
	opacity: number;
	/** In percent of the original text. */
	size: number;
};

export const LOOKS = {
	plain: '純文字',
	underline: '底線',
	dotted: '點線',
	wavy: '波浪線',
	highlight: '底色',
	box: '外框',
	bar: '左側線',
};
export type Look = keyof typeof LOOKS;

export const PAGE_COLOR = 'page';
export const TRANSLATION_COLORS: Record<string, string> = {
	'#7a8794': '灰色',
	'#16935a': '綠色',
	'#2f7fd6': '藍色',
	'#8a63d2': '紫色',
	'#d9711c': '橘色',
};

export const DEFAULT_TRANSLATION_STYLE: TranslationStyle = {
	look: 'plain',
	color: '#16935a',
	opacity: 100,
	size: 92,
};
export const OPACITY_MIN = 30;
export const TRANSLATION_SIZE_MIN = 60;
export const TRANSLATION_SIZE_MAX = 140;
const KEY = 'translationStyle';

export function translationDeclarations({ look, color, opacity }: TranslationStyle): string {
	// Some of the page's own colour keeps the text readable on dark pages as well as on light ones.
	const paint = color === PAGE_COLOR ? 'currentColor' : `color-mix(in srgb, ${color} 80%, currentColor)`;
	const text = `color: ${paint}; opacity: ${opacity / 100};`;
	const faint = (percent: number) =>
		`color-mix(in srgb, ${color === PAGE_COLOR ? 'currentColor' : color} ${percent}%, transparent)`;
	switch (look) {
		case 'plain':
			return text;
		case 'underline':
		case 'dotted':
		case 'wavy':
			return `${text} text-decoration: underline ${look === 'underline' ? 'solid' : look} 1.5px ${faint(70)}; text-underline-offset: 0.3em; text-decoration-skip-ink: none;`;
		case 'highlight':
			return `opacity: ${opacity / 100}; padding: 0.1em 0.25em; border-radius: 0.2em; background: ${faint(22)}; -webkit-box-decoration-break: clone; box-decoration-break: clone;`;
		case 'box':
			return `${text} display: block; box-sizing: border-box; width: fit-content; max-width: 100%; padding: 0.25em 0.6em; border: 1px solid ${faint(65)}; border-radius: 0.4em;`;
		case 'bar':
			return `${text} display: block; padding-left: 0.6em; border-left: 3px solid ${faint(65)};`;
	}
}

export function readTranslationStyle(stored: unknown): TranslationStyle {
	const { look, color, opacity, size } = (stored ?? {}) as Partial<TranslationStyle>;
	const fallback = DEFAULT_TRANSLATION_STYLE;
	return {
		look: look && Object.hasOwn(LOOKS, look) ? look : fallback.look,
		// It becomes part of a style sheet, so nothing but a colour may get through.
		color:
			typeof color === 'string' && (color === PAGE_COLOR || /^#[0-9a-f]{6}$/i.test(color))
				? color
				: fallback.color,
		opacity: clamp(opacity, OPACITY_MIN, 100, fallback.opacity),
		size: clamp(size, TRANSLATION_SIZE_MIN, TRANSLATION_SIZE_MAX, fallback.size),
	};
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value)
		? Math.max(min, Math.min(value, max))
		: fallback;
}

export async function saveTranslationStyle(style: TranslationStyle): Promise<void> {
	await browser.storage.local.set({ [KEY]: style });
}

/** Calls back with the stored style and again after each change. Returns how to stop. */
export function watchTranslationStyle(onChange: (style: TranslationStyle) => void): () => void {
	return watchStored(KEY, (stored) => onChange(readTranslationStyle(stored)));
}

import { browser } from 'wxt/browser';
import type { Level } from './mastery';
import { watchStored } from './stored';

/** How the words of the dictionary look on web pages, in captions and in tsbird itself. */
export type MarkStyle = {
	shape: Shape;
	/** As #rrggbb. */
	color: string;
	/** Whether the colour gets weaker as the word gets familiar. */
	fades: boolean;
	label: LabelMode;
	/** In percent. */
	labelSize: number;
};

export const SHAPES = {
	marker: '螢光筆',
	underline: '底線',
	dotted: '點線',
	wavy: '波浪線',
};
export type Shape = keyof typeof SHAPES;

export const LABEL_MODES = { always: '常駐', hover: '滑過才顯示', never: '不顯示' };
export type LabelMode = keyof typeof LABEL_MODES;

export const COLORS: Record<string, string> = {
	'#ffc400': '黃色',
	'#ff8a3d': '橘色',
	'#ff6f9f': '粉紅色',
	'#a78bfa': '紫色',
	'#3f9df0': '藍色',
	'#3dbb6c': '綠色',
};

export const DEFAULT_STYLE: MarkStyle = {
	shape: 'marker',
	color: '#ffc400',
	fades: true,
	label: 'always',
	labelSize: 100,
};
export const LABEL_SIZE_MIN = 80;
export const LABEL_SIZE_MAX = 180;
const KEY = 'markStyle';
const LEVELS: Level[] = [1, 2, 3];
/** For each level. A thin line needs more colour than an area to be seen. */
const AREA_STRENGTH = [46, 28, 13];
const LINE_STRENGTH = [100, 65, 38];

export function markDeclarations({ shape, color, fades }: MarkStyle, level: Level): string {
	const strengths = shape === 'marker' ? AREA_STRENGTH : LINE_STRENGTH;
	const paint = `color-mix(in srgb, ${color} ${strengths[fades ? level - 1 : 0]}%, transparent)`;
	if (shape === 'marker') return `background-color: ${paint};`;
	const line = shape === 'underline' ? 'solid' : shape;
	const width = shape === 'wavy' ? 2 : 3;
	// Without the last one the line breaks at letters such as p and y.
	return `background-color: transparent; text-decoration: underline ${line} ${width}px ${paint}; text-decoration-skip-ink: none;`;
}

export function markRules(style: MarkStyle, selectorOf: (level: Level) => string): string {
	return LEVELS.map((level) => `${selectorOf(level)} { ${markDeclarations(style, level)} }`).join('\n');
}

export function readStyle(stored: unknown): MarkStyle {
	const { shape, color, fades, label, labelSize } = (stored ?? {}) as Partial<MarkStyle>;
	return {
		shape: shape && Object.hasOwn(SHAPES, shape) ? shape : DEFAULT_STYLE.shape,
		// It becomes part of a style sheet, so nothing but a colour may get through.
		color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_STYLE.color,
		fades: typeof fades === 'boolean' ? fades : DEFAULT_STYLE.fades,
		label: label && Object.hasOwn(LABEL_MODES, label) ? label : DEFAULT_STYLE.label,
		labelSize:
			typeof labelSize === 'number' && Number.isFinite(labelSize)
				? Math.max(LABEL_SIZE_MIN, Math.min(labelSize, LABEL_SIZE_MAX))
				: DEFAULT_STYLE.labelSize,
	};
}

export async function saveStyle(style: MarkStyle): Promise<void> {
	await browser.storage.local.set({ [KEY]: style });
}

/** Calls back with the stored style and again after each change. Returns how to stop. */
export function watchStyle(onChange: (style: MarkStyle) => void): () => void {
	return watchStored(KEY, (stored) => onChange(readStyle(stored)));
}

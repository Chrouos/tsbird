import { describe, expect, it } from 'vitest';
import {
	DEFAULT_TRANSLATION_STYLE,
	LOOKS,
	readTranslationStyle,
	translationDeclarations,
	type Look,
} from './translation-style';

describe('translationDeclarations', () => {
	it('gives every look its own style', () => {
		const looks = Object.keys(LOOKS) as Look[];
		const styles = looks.map((look) =>
			translationDeclarations({ ...DEFAULT_TRANSLATION_STYLE, look, opacity: 50 }),
		);
		expect(new Set(styles).size).toBe(looks.length);
		for (const style of styles) expect(style).toContain('opacity: 0.5;');
	});

	it('can keep the colour of the page', () => {
		const style = translationDeclarations({ ...DEFAULT_TRANSLATION_STYLE, color: 'page' });
		expect(style).toContain('color: currentColor;');
	});
});

it('readTranslationStyle keeps what is valid and never passes on other CSS', () => {
	expect(readTranslationStyle(undefined)).toEqual(DEFAULT_TRANSLATION_STYLE);
	expect(
		readTranslationStyle({ look: 'toString', color: 'red; } * { display: none', opacity: 0, size: 999 }),
	).toEqual({ ...DEFAULT_TRANSLATION_STYLE, opacity: 30, size: 140 });
	const own = { look: 'box', color: '#A1B2C3', opacity: 60, size: 70 };
	expect(readTranslationStyle(own)).toEqual(own);
	expect(readTranslationStyle({ ...own, color: 'page' }).color).toBe('page');
});

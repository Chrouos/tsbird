import { describe, expect, it } from 'vitest';
import { DEFAULT_STYLE, markDeclarations, markRules, readStyle } from './mark-style';

describe('markDeclarations', () => {
	it('gets weaker with each level, unless that is turned off', () => {
		const levels = [1, 2, 3] as const;
		expect(new Set(levels.map((level) => markDeclarations(DEFAULT_STYLE, level))).size).toBe(3);
		const steady = { ...DEFAULT_STYLE, fades: false };
		expect(new Set(levels.map((level) => markDeclarations(steady, level))).size).toBe(1);
	});

	it('draws a line instead of an area', () => {
		const wavy = markDeclarations({ ...DEFAULT_STYLE, shape: 'wavy' }, 1);
		expect(wavy).toContain('underline wavy');
		expect(wavy).toContain('background-color: transparent');
		expect(wavy).toContain('text-decoration-skip-ink: none');
	});
});

it('markRules writes one rule for each level', () => {
	expect(markRules(DEFAULT_STYLE, (level) => `.l${level}`).match(/\.l[123] \{/g)).toHaveLength(3);
});

it('readStyle keeps what is valid and never passes on other CSS', () => {
	expect(readStyle(undefined)).toEqual(DEFAULT_STYLE);
	expect(readStyle({ shape: 'toString', color: 'red; } * { display: none', labelSize: 999 })).toEqual({
		...DEFAULT_STYLE,
		labelSize: 180,
	});
	expect(readStyle({ shape: 'dotted', color: '#A1B2C3', fades: false, label: 'hover' })).toEqual({
		shape: 'dotted',
		color: '#A1B2C3',
		fades: false,
		label: 'hover',
		labelSize: 100,
	});
});

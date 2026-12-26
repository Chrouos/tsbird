import { describe, expect, it } from 'vitest';
import {
	DEFAULT_LAYOUT,
	defaultPosition,
	fontSizes,
	joinLines,
	placeCaption,
	positionOf,
	readLayout,
} from './subtitle-layout';

const video = { left: 100, top: 50, width: 1000, height: 600 };
const bottomOf = (height: number, position = { x: 0.5, y: 0.75 }) =>
	placeCaption(video, { width: 400, height }, position).top + height;

describe('placeCaption', () => {
	it('keeps the bottom edge when the text gets more lines', () => {
		expect(bottomOf(40)).toBe(500);
		expect(bottomOf(120)).toBe(500);
	});

	it('stays inside the video', () => {
		const size = { width: 400, height: 80 };
		expect(placeCaption(video, size, { x: 0, y: 0 })).toEqual({ left: 108, top: 58 });
		expect(placeCaption(video, size, { x: 1, y: 1 })).toEqual({ left: 692, top: 562 });
	});
});

it('positionOf gives back where the captions were dropped', () => {
	const size = { width: 400, height: 80 };
	const corner = { left: 220, top: 130 };
	const placed = placeCaption(video, size, positionOf(video, size, corner));
	expect(placed.left).toBeCloseTo(220);
	expect(placed.top).toBeCloseTo(130);
	const outside = positionOf(video, size, { left: -900, top: 9000 });
	expect(outside.x).toBeCloseTo(0.208);
	expect(outside.y).toBeCloseTo(592 / 600);
});

it('defaultPosition leaves room for the controls, but not most of a small video', () => {
	expect(defaultPosition({ width: 1500, height: 900 }, 150).y).toBeCloseTo(1 - 150 / 900);
	expect(defaultPosition({ width: 320, height: 180 }, 150).y).toBeCloseTo(0.7);
});

it('fontSizes changes each language on its own', () => {
	const normal = fontSizes(DEFAULT_LAYOUT, 1500);
	const changed = fontSizes({ ...DEFAULT_LAYOUT, chinese: 150 }, 1500);
	expect(changed.english).toBe(normal.english);
	expect(changed.chinese).toBeCloseTo(normal.chinese * 1.5);
	expect(normal.chinese).toBeLessThan(normal.english);
});

it('joinLines joins one sentence and keeps speakers apart', () => {
	expect(joinLines(["It's just,", 'there are some things.'])).toEqual([
		"It's just, there are some things.",
	]);
	expect(joinLines(['- Who are you?', '- A friend', 'of yours.'])).toEqual([
		'- Who are you?',
		'- A friend of yours.',
	]);
});

it('readLayout replaces what cannot be used', () => {
	expect(readLayout(undefined)).toEqual(DEFAULT_LAYOUT);
	expect(
		readLayout({ english: 900, chinese: 'big', positions: { netflix: { x: 0.2, y: 0.4 }, youtube: { x: 7 } } }),
	).toEqual({ english: 200, chinese: 100, positions: { netflix: { x: 0.2, y: 0.4 } } });
});

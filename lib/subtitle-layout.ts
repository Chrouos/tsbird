import { browser } from 'wxt/browser';
import { watchStored } from './stored';

/** The middle of the bottom edge, as fractions of the video. */
export type Position = { x: number; y: number };

export type SubtitleLayout = {
	/** Sizes in percent. */
	english: number;
	chinese: number;
	/** Where the viewer dragged the captions, for each player. */
	positions: Record<string, Position>;
};
export type SizeName = 'english' | 'chinese';

export const DEFAULT_LAYOUT: SubtitleLayout = { english: 100, chinese: 100, positions: {} };
export const SIZE_STEP = 10;
export const SIZE_MIN = 60;
export const SIZE_MAX = 200;
const KEY = 'subtitleLayout';
const MARGIN = 8;

type Box = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/** Font sizes in pixels for a video of this width. */
export function fontSizes(layout: SubtitleLayout, videoWidth: number): Record<SizeName, number> {
	return {
		english: (clamp(videoWidth * 0.021, 18, 44) * layout.english) / 100,
		chinese: (clamp(videoWidth * 0.0155, 14, 32) * layout.chinese) / 100,
	};
}

/** Keeps the captions above this many pixels at the bottom, where the player shows its controls. */
export function defaultPosition(video: Size, controls: number): Position {
	return { x: 0.5, y: 1 - Math.min(controls / Math.max(video.height, 1), 0.3) };
}

/** The left top corner. The bottom edge stays when the text gets more lines. */
export function placeCaption(video: Box, size: Size, { x, y }: Position) {
	const left = video.left + video.width * x - size.width / 2;
	const top = video.top + video.height * y - size.height;
	return {
		left: clamp(left, video.left + MARGIN, video.left + video.width - size.width - MARGIN),
		top: clamp(top, video.top + MARGIN, video.top + video.height - size.height - MARGIN),
	};
}

export function positionOf(video: Box, size: Size, corner: { left: number; top: number }): Position {
	const { left, top } = placeCaption(video, size, {
		x: (corner.left + size.width / 2 - video.left) / video.width,
		y: (corner.top + size.height - video.top) / video.height,
	});
	return {
		x: (left + size.width / 2 - video.left) / video.width,
		y: (top + size.height - video.top) / video.height,
	};
}

/** Joins the lines that a player broke for its own font size. Another speaker keeps a line of their own. */
export function joinLines(lines: string[]): string[] {
	const joined: string[] = [];
	for (const line of lines) {
		if (joined.length === 0 || /^[-–—[(♪]/.test(line)) joined.push(line);
		else joined[joined.length - 1] += ` ${line}`;
	}
	return joined;
}

export function readLayout(stored: unknown): SubtitleLayout {
	const { english, chinese, positions } = (stored ?? {}) as Partial<SubtitleLayout>;
	const size = (value: unknown) =>
		typeof value === 'number' && Number.isFinite(value) ? clamp(value, SIZE_MIN, SIZE_MAX) : 100;
	const isPosition = (value: Position | null) =>
		[value?.x, value?.y].every((part) => typeof part === 'number' && part >= 0 && part <= 1);
	return {
		english: size(english),
		chinese: size(chinese),
		positions: Object.fromEntries(
			Object.entries(positions ?? {}).filter(([, position]) => isPosition(position)),
		),
	};
}

export async function saveLayout(layout: SubtitleLayout): Promise<void> {
	await browser.storage.local.set({ [KEY]: layout });
}

/** Calls back with the stored layout and again after each change. Returns how to stop. */
export function watchLayout(onChange: (layout: SubtitleLayout) => void): () => void {
	return watchStored(KEY, (stored) => onChange(readLayout(stored)));
}

export type Line = {
	/** Seconds into the video, for as long as the line was seen. */
	from: number;
	to: number;
	text: string;
	translation?: string;
};

const TOLERANCE_S = 0.5;
/** Chrome looks less often while the tab is in the background. */
const STILL_SHOWN_S = 2.5;

/** The captions of one video that were on the screen. Watching a part again adds nothing. */
export class Transcript {
	#lines: Line[] = [];
	#onScreen: Line[] = [];

	get size(): number {
		return this.#lines.length;
	}

	/** In the order of the video, also after going back. */
	get lines(): Line[] {
		return this.#lines.toSorted((a, b) => a.from - b.from);
	}

	/** Takes what is on the screen now. Automatic captions grow at their end, so a longer one replaces its beginning. */
	see(texts: string[], at: number, { grows = false } = {}) {
		const matches = (line: Line, text: string) =>
			line.text === text || (grows && (text.startsWith(line.text) || line.text.startsWith(text)));
		const isNear = ({ from, to }: Line, by: number) => at >= from - by && at <= to + by;
		const now = new Set<Line>();
		for (const text of texts) {
			const find = (lines: Line[], by: number) =>
				lines.find((line) => !now.has(line) && isNear(line, by) && matches(line, text));
			let line = find(this.#onScreen, STILL_SHOWN_S) ?? find(this.#lines, TOLERANCE_S);
			if (!line) this.#lines.push((line = { from: at, to: at, text }));
			if (text.length > line.text.length) {
				line.text = text;
				delete line.translation;
			}
			line.from = Math.min(line.from, at);
			line.to = Math.max(line.to, at);
			now.add(line);
		}
		this.#onScreen = [...now];
	}

	translated(text: string, translation: string) {
		for (const line of this.#lines) if (line.text === text) line.translation = translation;
	}
}

/** Each caption with its translation below, between asterisks. */
export function toText(lines: Line[]): string {
	return lines
		.map(({ text, translation }) => (translation ? `${text}\n*${translation}*\n` : `${text}\n`))
		.join('\n');
}

/** Without the number of notifications and the name of the site, which YouTube puts around it. */
export function fileName(pageTitle: string): string {
	const title = pageTitle
		.replace(/^\(\d+\+?\)\s*/, '')
		.replace(/\s+-\s+YouTube$/, '')
		.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return `${title.slice(0, 100) || 'tsbird'} 字幕.txt`;
}

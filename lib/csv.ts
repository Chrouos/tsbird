import { meaningOf, type Word } from './db';
import { senseLines } from './senses';

const COLUMNS = ['單字', '音標', '翻譯', '釋義', '例句', '例句翻譯', '來源'];

/** Anki and spreadsheets both open this file. */
export function toCsv(words: Word[]): string {
	const rows = words.map((word) => {
		const context = word.contexts.at(-1);
		return [
			word.term,
			word.phonetic ? `/${word.phonetic}/` : '',
			meaningOf(word),
			senseLines(word.senses)
				.map(({ label, terms }) => `${label}：${terms}`)
				.join('；'),
			context?.sentence ?? '',
			context?.translation ?? '',
			context?.url ?? '',
		];
	});
	// Excel reads a file without this mark in the system's old encoding.
	return `\uFEFF${[COLUMNS, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** Sentences come from web pages, and a spreadsheet would run one that starts like a formula. */
function cell(text: string): string {
	const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
	return `"${safe.replaceAll('"', '""')}"`;
}

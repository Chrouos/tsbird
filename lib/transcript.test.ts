import { expect, test } from 'vitest';
import { fileName, toText, Transcript } from './transcript';

const texts = (transcript: Transcript) => transcript.lines.map(({ text }) => text);

test('writes the translation below each caption', () => {
	const transcript = new Transcript();
	transcript.see(['Superior agility.'], 1);
	transcript.see(['Run!'], 4);
	transcript.translated('Superior agility.', '卓越的靈活性。');
	expect(toText(transcript.lines)).toBe('Superior agility.\n*卓越的靈活性。*\n\nRun!\n');
});

test('adds nothing when a part is watched again, and keeps the order of the video', () => {
	const transcript = new Transcript();
	for (const at of [10, 11, 12]) transcript.see(['Later.'], at);
	transcript.see([], 13);
	transcript.see(['Later.'], 11.5);
	transcript.see(['Earlier.'], 2);
	expect(texts(transcript)).toEqual(['Earlier.', 'Later.']);
});

test('keeps a caption that is said again later', () => {
	const transcript = new Transcript();
	transcript.see(['No.'], 1);
	transcript.see([], 2);
	transcript.see(['No.'], 5);
	expect(texts(transcript)).toEqual(['No.', 'No.']);
});

test('keeps each line of automatic captions once, in full', () => {
	const transcript = new Transcript();
	const see = (lines: string[], at: number) => transcript.see(lines, at, { grows: true });
	see(['so today'], 1);
	see(['so today we will'], 1.4);
	transcript.translated('so today we will', '所以今天我們會');
	see(['so today we will talk', 'about'], 2);
	see(['about birds', 'and'], 3);
	see(['about birds', 'and trees'], 3.2);
	see(['so today we'], 1.2);
	expect(texts(transcript)).toEqual(['so today we will talk', 'about birds', 'and trees']);
	expect(transcript.lines[0]!.translation).toBeUndefined();
});

test('a caption that starts like the one before stays separate', () => {
	const transcript = new Transcript();
	transcript.see(['No'], 1);
	transcript.see(['No way'], 1.2);
	expect(texts(transcript)).toEqual(['No', 'No way']);
});

test.each([
	['(3) What is love? - YouTube', 'What is love 字幕.txt'],
	['A/B: tests', 'A B tests 字幕.txt'],
	['', 'tsbird 字幕.txt'],
])('names the file after %j', (title, expected) => {
	expect(fileName(title)).toBe(expected);
});

test('keeps two lines on the screen apart when one starts like the other', () => {
	const transcript = new Transcript();
	transcript.see(['the birds sing', 'the'], 1, { grows: true });
	transcript.see(['the birds sing', 'the end'], 1.2, { grows: true });
	expect(texts(transcript)).toEqual(['the birds sing', 'the end']);
});

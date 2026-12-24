import { expect, test } from 'vitest';
import { formatDuration } from './duration';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

test.each([
	[1000, '1 分鐘'],
	[10 * MINUTE, '10 分鐘'],
	[59.9 * MINUTE, '59 分鐘'],
	[14.3 * 60 * MINUTE, '14 小時'],
	[23.9 * 60 * MINUTE, '23 小時'],
	[4.8 * DAY, '5 天'],
	[54 * DAY, '2 個月'],
	[360 * DAY, '11 個月'],
	[365 * DAY, '1 年'],
	[550 * DAY, '1.5 年'],
])('%d ms -> %s', (ms, expected) => {
	expect(formatDuration(ms)).toBe(expected);
});

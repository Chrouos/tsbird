const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function formatDuration(ms: number): string {
	if (ms < HOUR) return `${Math.min(59, Math.max(1, Math.round(ms / MINUTE)))} 分鐘`;
	if (ms < DAY) return `${Math.min(23, Math.round(ms / HOUR))} 小時`;
	const days = Math.round(ms / DAY);
	if (days < 30) return `${days} 天`;
	if (days < 365) return `${Math.min(11, Math.round(days / 30))} 個月`;
	return `${Math.round(days / 36.5) / 10} 年`;
}

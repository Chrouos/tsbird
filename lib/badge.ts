/** Shows how many words wait for review on the extension's icon. */
export async function showDueCount(count: number) {
	await browser.action.setBadgeBackgroundColor({ color: '#1766ad' });
	await browser.action.setBadgeTextColor({ color: '#ffffff' });
	await browser.action.setBadgeText({ text: count === 0 ? '' : count > 99 ? '99+' : String(count) });
}

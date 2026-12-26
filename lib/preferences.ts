import { DEFAULT_SITE_RULES, readSiteRules, siteIsEnabled, type SiteRules } from './site-access';

const DEFAULT_TOGGLES = {
	markWords: true,
	selectionToolbar: true,
	altClickToTranslate: true,
	clickToTranslate: false,
	inlineTranslation: true,
	translationAbove: true,
	subtitleWords: true,
	bilingualSubtitles: false,
};

export const DEFAULT_PREFERENCES = { ...DEFAULT_TOGGLES, siteRules: DEFAULT_SITE_RULES };
export type Preferences = typeof DEFAULT_PREFERENCES;
export type Preference = keyof typeof DEFAULT_TOGGLES;

const names = Object.keys(DEFAULT_TOGGLES) as Preference[];

export async function setPreference(name: Preference, enabled: boolean): Promise<void> {
	await browser.storage.local.set({ [name]: enabled });
}

function updateSiteRules(update: (current: SiteRules) => SiteRules): Promise<SiteRules> {
	return navigator.locks.request('tsbird-site-rules', async () => {
		const stored = await browser.storage.local.get('siteRules');
		const next = update(readSiteRules(stored.siteRules));
		await browser.storage.local.set({ siteRules: next });
		return next;
	});
}

export function setSiteRules({ mode, hosts }: SiteRules): Promise<SiteRules> {
	return updateSiteRules((current) => ({ ...current, mode, hosts }));
}

export function setSiteEnabled(host: string, enabled?: boolean): Promise<SiteRules> {
	return updateSiteRules(({ mode, hosts, overrides }) => {
		const remaining = { ...overrides };
		delete remaining[host];
		if (enabled !== undefined && enabled !== siteIsEnabled({ mode, hosts }, host)) {
			return { mode, hosts, overrides: { ...remaining, [host]: enabled } };
		}
		return { mode, hosts, overrides: remaining };
	});
}

export function watchPreferences(
	onChange: (preferences: Preferences) => void,
	onError: (error: unknown) => void,
) {
	let current = DEFAULT_PREFERENCES;
	let loading = true;
	let active = true;
	const pending: Partial<Preferences> = {};

	const changed: Parameters<typeof browser.storage.local.onChanged.addListener>[0] = (changes) => {
		const update: Partial<Preferences> = {};
		for (const name of names) {
			const change = changes[name];
			if (!change) continue;
			const value: unknown = change.newValue;
			update[name] = typeof value === 'boolean' ? value : DEFAULT_PREFERENCES[name];
		}
		if (changes.siteRules) update.siteRules = readSiteRules(changes.siteRules.newValue);
		if (Object.keys(update).length === 0) return;
		if (loading) Object.assign(pending, update);
		else onChange((current = { ...current, ...update }));
	};

	browser.storage.local.onChanged.addListener(changed);
	void browser.storage.local.get(DEFAULT_PREFERENCES).then((stored) => {
		if (!active) return;
		loading = false;
		for (const name of names) {
			if (typeof stored[name] !== 'boolean') stored[name] = DEFAULT_PREFERENCES[name];
		}
		stored.siteRules = readSiteRules(stored.siteRules);
		onChange((current = { ...DEFAULT_PREFERENCES, ...stored, ...pending }));
	}, (error: unknown) => {
		loading = false;
		if (active) onError(error);
	});

	return () => {
		active = false;
		// After an update or a reload, the old page script may not call the extension, not even to stop.
		if (browser.runtime?.id) browser.storage.local.onChanged.removeListener(changed);
	};
}

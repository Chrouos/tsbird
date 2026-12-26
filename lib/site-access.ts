export type SiteRules = {
	mode: 'allow' | 'block';
	hosts: string[];
	overrides?: Record<string, boolean>;
};

export const DEFAULT_SITE_RULES: SiteRules = { mode: 'block', hosts: [] };

export function siteIsEnabled({ mode, hosts, overrides }: SiteRules, hostname: string): boolean {
	const host = hostname.toLowerCase().replace(/\.$/, '');
	const override = overrides?.[host];
	if (typeof override === 'boolean') return override;
	const listed = hosts.some((entry) => host === entry || host.endsWith(`.${entry}`));
	return mode === 'allow' ? listed : !listed;
}

export function parseSiteHost(entry: string): string | null {
	const value = entry.trim();
	if (!value || /\s/.test(value)) return null;
	if (value.includes('://') && !/^https?:\/\//i.test(value)) return null;
	try {
		const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
		const host = url.hostname.replace(/\.$/, '');
		const validHost = host.startsWith('[') || /^[a-z\d-]+(?:\.[a-z\d-]+)*$/i.test(host);
		if (url.username || url.password || !validHost) return null;
		return host;
	} catch {
		return null;
	}
}

export function readSiteRules(value: unknown): SiteRules {
	if (!value || typeof value !== 'object' || !('mode' in value) || !('hosts' in value)) {
		return DEFAULT_SITE_RULES;
	}
	if ((value.mode !== 'allow' && value.mode !== 'block') || !Array.isArray(value.hosts)) {
		return DEFAULT_SITE_RULES;
	}
	const hosts = value.hosts.flatMap((entry: unknown) => {
		const host = typeof entry === 'string' ? parseSiteHost(entry) : null;
		return host ? [host] : [];
	});
	const overrides: Record<string, boolean> = {};
	if ('overrides' in value && value.overrides && typeof value.overrides === 'object') {
		for (const [entry, enabled] of Object.entries(value.overrides)) {
			const host = parseSiteHost(entry);
			if (host && typeof enabled === 'boolean') overrides[host] = enabled;
		}
	}
	return { mode: value.mode, hosts, overrides };
}

import { setSiteEnabled, setSiteRules } from '@/lib/preferences';
import { parseSiteHost, type SiteRules } from '@/lib/site-access';
import { useState, type FormEvent } from 'react';

type Draft = { mode: SiteRules['mode']; list: string };

export function SiteSettings({ rules, onSave }: { rules: SiteRules; onSave: (rules: SiteRules) => void }) {
	const [draft, setDraft] = useState<Draft | null>(null);
	const [saving, setSaving] = useState(false);
	const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
	const fields = draft ?? { mode: rules.mode, list: rules.hosts.join('\n') };
	const overrides = Object.entries(rules.overrides ?? {});

	function edit(next: Partial<Draft>) {
		setDraft({ ...fields, ...next });
		setMessage(null);
	}

	async function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const hosts = new Set<string>();
		for (const entry of fields.list.split('\n')) {
			if (!entry.trim()) continue;
			const host = parseSiteHost(entry);
			if (!host) {
				setMessage({ text: `無法辨識「${entry.trim()}」，請輸入網站網域或網址。`, error: true });
				return;
			}
			hosts.add(host);
		}
		const updated = { mode: fields.mode, hosts: [...hosts] };
		setSaving(true);
		try {
			onSave(await setSiteRules(updated));
			setDraft(null);
			setMessage({ text: '網站規則已儲存' });
		} catch {
			setMessage({ text: '儲存失敗，請再試一次。', error: true });
		} finally {
			setSaving(false);
		}
	}

	async function clearOverride(host: string) {
		setSaving(true);
		try {
			onSave(await setSiteEnabled(host));
			setMessage({ text: '已恢復清單規則' });
		} catch {
			setMessage({ text: '儲存失敗，請再試一次。', error: true });
		} finally {
			setSaving(false);
		}
	}

	return (
		<form className="site-settings" aria-labelledby="sites-heading" onSubmit={(event) => void save(event)}>
			<h2 id="sites-heading">啟用網站</h2>
			<label htmlFor="site-mode">網站規則</label>
			<select
				id="site-mode"
				value={fields.mode}
				disabled={saving}
				onChange={(event) => edit({ mode: event.currentTarget.value === 'allow' ? 'allow' : 'block' })}
			>
				<option value="block">在所有網站啟用，但排除清單中的網站</option>
				<option value="allow">只在清單中的網站啟用</option>
			</select>
			<label htmlFor="site-list">網站清單</label>
			<textarea
				id="site-list"
				aria-describedby="site-list-hint"
				value={fields.list}
				disabled={saving}
				rows={4}
				spellCheck={false}
				onChange={(event) => edit({ list: event.currentTarget.value })}
			/>
			<p className="muted" id="site-list-hint">每行輸入一個網域或網址，例如 mail.google.com。規則也適用於子網域。</p>
			<div className="site-settings-actions">
				<button className="primary" type="submit" disabled={!draft || saving}>儲存網站規則</button>
				{message && (
					<p className={message.error ? 'error' : 'muted'} role={message.error ? 'alert' : 'status'}>
						{message.text}
					</p>
				)}
			</div>
			{overrides.length > 0 && (
				<ul className="site-overrides" aria-label="網站個別設定">
					{overrides.map(([host, enabled]) => (
						<li key={host}>
							<span>{host} · {enabled ? '啟用' : '暫停'}</span>
							<button
								type="button"
								disabled={saving}
								aria-label={`恢復 ${host} 的清單規則`}
								onClick={() => void clearOverride(host)}
							>
								恢復清單規則
							</button>
						</li>
					))}
				</ul>
			)}
		</form>
	);
}

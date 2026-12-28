import { setPreference, watchPreferences, type Preference, type Preferences } from '@/lib/preferences';
import { useEffect, useState, type ReactNode } from 'react';
import { EngineSettings } from './EngineSettings';
import { Icon, type IconName } from './Icon';
import { SiteSettings } from './SiteSettings';

type Control = { name: Preference; label: string; hint?: string };

const groups: { title: string; icon: IconName; controls: Control[] }[] = [
	{
		title: '字典裡的單字',
		icon: 'marker',
		controls: [
			{
				name: 'markWords',
				label: '在網頁和字幕標出正在學的單字',
				hint: '學會後就不再標示。顏色、形狀和中文怎麼顯示，在「樣式」裡調整。',
			},
		],
	},
	{
		title: '查單字',
		icon: 'search',
		controls: [
			{ name: 'selectionToolbar', label: '選取文字時顯示工具列' },
			{
				name: 'altClickToTranslate',
				label: '按住 Alt 或 ⌥ 再點單字就翻譯',
				hint: '連結裡的單字也可以查，不會打開連結。',
			},
			{
				name: 'clickToTranslate',
				label: '單擊英文單字就翻譯',
				hint: '點網頁時容易不小心翻譯，所以預設關閉。',
			},
		],
	},
	{
		title: '翻譯顯示',
		icon: 'translate',
		controls: [
			{
				name: 'inlineTranslation',
				label: '在原文下方顯示行間譯文',
				hint: '用在單字和短片語。點中文可以打開完整卡片，較長的文字會直接用卡片顯示。',
			},
			{ name: 'translationAbove', label: '翻譯卡片優先顯示在原文上方' },
		],
	},
	{
		title: 'Netflix 和 YouTube 字幕',
		icon: 'captions',
		controls: [
			{
				name: 'subtitleWords',
				label: '點字幕裡的單字查意思',
				hint: '影片會先暫停，關掉卡片後繼續播放。請在播放器選英文字幕。',
			},
			{
				name: 'bilingualSubtitles',
				label: '在英文字幕上方顯示中文',
				hint: '看影片時移動滑鼠，也可以按播放器控制列上的雪雀切換、調整字幕大小。直接拖動字幕就能換位置。',
			},
		],
	},
];

/** The children come after the engine and before the switches. */
export function Settings({ children }: { children?: ReactNode }) {
	const [preferences, setPreferences] = useState<Preferences | null>(null);
	const [pending, setPending] = useState<Partial<Record<Preference, boolean>>>({});
	const [error, setError] = useState('');

	useEffect(() => watchPreferences(
		setPreferences,
		() => setError('讀不到設定，請重新整理這個頁面。'),
	), []);

	async function change(name: Preference, enabled: boolean) {
		setError('');
		setPending((current) => ({ ...current, [name]: enabled }));
		try {
			await setPreference(name, enabled);
			setPreferences((current) => current && { ...current, [name]: enabled });
		} catch {
			setError('儲存失敗，請再試一次。');
		} finally {
			setPending((current) => ({ ...current, [name]: undefined }));
		}
	}

	return (
		<section className="settings" aria-labelledby="settings-heading">
			<h1 id="settings-heading">設定</h1>
			<EngineSettings />
			{children}
			{!preferences && !error && <p role="status">讀取設定中…</p>}
			{preferences &&
				groups.map(({ title, icon, controls }) => (
					<fieldset key={title}>
						<legend>
							<Icon name={icon} />
							{title}
						</legend>
						{controls.map(({ name, label, hint }) => (
							<div className="setting" key={name}>
								<label>
									<span>{label}</span>
									<input
										type="checkbox"
										className="toggle"
										checked={pending[name] ?? preferences[name]}
										disabled={pending[name] !== undefined}
										aria-describedby={hint ? `${name}-hint` : undefined}
										onChange={(event) => void change(name, event.currentTarget.checked)}
									/>
								</label>
								{hint && (
									<p className="muted" id={`${name}-hint`}>
										{hint}
									</p>
								)}
							</div>
						))}
					</fieldset>
				))}
			{error && <p className="error" role="alert">{error}</p>}
			{preferences && (
				<SiteSettings
					rules={preferences.siteRules}
					onSave={(siteRules) => setPreferences((current) => current && { ...current, siteRules })}
				/>
			)}
		</section>
	);
}

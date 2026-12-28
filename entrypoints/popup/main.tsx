import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { countDue, db } from '@/lib/db';
import { isLearned } from '@/lib/mastery';
import { send, sendToPage, type PageState, type View } from '@/lib/messages';
import {
	setPreference,
	setSiteEnabled,
	watchPreferences,
	type Preference,
	type Preferences,
} from '@/lib/preferences';
import { parseSiteHost, siteIsEnabled } from '@/lib/site-access';
import { Icon, type IconName } from '../review/Icon';
import { Perch } from '../review/Sparrow';
import '../review/style.css';
import './style.css';

type Site = { tabId: number; host: string };

const opensPanel = 'sidePanel' in browser;

type QuickSetting = { name: Preference; label: string; icon: IconName };
const MARKS: QuickSetting = { name: 'markWords', label: '標出正在學的單字', icon: 'marker' };
const ON_PAGES: QuickSetting[] = [MARKS];
const ON_VIDEOS: QuickSetting[] = [
	{ name: 'bilingualSubtitles', label: '顯示中文字幕', icon: 'captions' },
	{ name: 'subtitleWords', label: '點字幕單字查意思', icon: 'tap' },
	MARKS,
];
const VIDEO_SITES = /(^|\.)(netflix|youtube)\.com$/;

function Popup() {
	const [preferences, setPreferences] = useState<Preferences | null>(null);
	/** null for a page that no extension may change, such as the settings of Chrome. */
	const [site, setSite] = useState<Site | null | undefined>(undefined);
	const [page, setPage] = useState<PageState | null | undefined>(undefined);
	const [error, setError] = useState('');
	const [windowId, setWindowId] = useState<number | null>(null);
	const due = useLiveQuery(() => countDue());
	const words = useLiveQuery(() => db.words.toArray());

	useEffect(() => {
		async function findSite() {
			const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
			setWindowId(tab?.windowId ?? null);
			const host = tab?.url && /^https?:/i.test(tab.url) ? parseSiteHost(tab.url) : null;
			if (!host || tab?.id === undefined) {
				setSite(null);
				return;
			}
			setSite({ tabId: tab.id, host });
			setPage(await sendToPage(tab.id, 'read'));
		}
		findSite().catch(() => setSite(null));
		return watchPreferences(setPreferences, () => setError('讀不到翻譯設定。'));
	}, []);

	const learned = words?.filter(isLearned).length ?? 0;
	const isVideo = site ? VIDEO_SITES.test(site.host) : false;
	const enabled = site && preferences ? siteIsEnabled(preferences.siteRules, site.host) : false;

	async function store(change: () => Promise<unknown>) {
		setError('');
		try {
			await change();
		} catch {
			setError('儲存失敗，請再試一次。');
		}
	}

	async function togglePage() {
		if (!site) return;
		const state = await sendToPage(site.tabId, 'toggle');
		setPage(state);
		// Closes, because the translation it started is behind the popup.
		if (state?.translated) window.close();
	}

	async function open(view: View) {
		const result = await send({ type: 'openReview', view });
		if (result.ok) window.close();
		else setError('打不開頁面，請再試一次。');
	}

	/** Chrome opens the panel only right after a click, so nothing may be awaited before. */
	function openPanel() {
		if (windowId === null) return;
		browser.sidePanel.open({ windowId }).then(
			() => window.close(),
			() => setError('打不開側邊欄，請再試一次。'),
		);
	}

	return (
		<main className="popup">
			<div className="popup-header">
				<span className="brand">
					<Perch />
					tsbird
				</span>
				{opensPanel && (
					<button type="button" className="panel-button" onClick={openPanel}>
						<Icon name="panel" />
						側邊欄
					</button>
				)}
				<button
					type="button"
					className="icon-button"
					aria-label="設定"
					title="設定"
					onClick={() => void open('settings')}
				>
					<Icon name="settings" />
				</button>
			</div>

			{site && preferences && (
				<label className="row site">
					<span>
						<strong>{site.host}</strong>
						<small className="muted">{enabled ? '在這個網站啟用' : '在這個網站暫停'}</small>
					</span>
					<input
						type="checkbox"
						className="toggle"
						aria-label={`在 ${site.host} 啟用 tsbird`}
						checked={enabled}
						onChange={() => void store(() => setSiteEnabled(site.host, !enabled))}
					/>
				</label>
			)}
			{site && page === null && (
				<p className="muted note">這個分頁還沒載入 tsbird，請重新整理網頁。</p>
			)}
			{site === null && <p className="muted note">這個頁面不能翻譯，請到一般網頁使用。</p>}

			{site && page && (
				<button
					type="button"
					className={isVideo ? 'translate' : 'translate primary'}
					disabled={!enabled}
					onClick={() => void togglePage()}
				>
					<Icon name="translate" />
					{page.translated ? '恢復原文' : '翻譯這一頁'}
				</button>
			)}
			{site && preferences && (
				<div className="quick">
					{(isVideo ? ON_VIDEOS : ON_PAGES).map(({ name, label, icon }) => (
						<label className="row" key={name}>
							<Icon name={icon} />
							<span>{label}</span>
							<input
								type="checkbox"
								className="toggle"
								checked={preferences[name]}
								disabled={!enabled}
								onChange={(event) => {
									const { checked } = event.currentTarget;
									void store(() => setPreference(name, checked));
								}}
							/>
						</label>
					))}
				</div>
			)}

			{words && (
				<div className="study">
					<p>
						<strong>
							{words.length === 0
								? '字典還是空的'
								: due
									? `${due} 個單字等你複習`
									: '目前沒有要複習的單字'}
						</strong>
						<small className="muted">
							{words.length === 0
								? '查到不會的字，就按「加入字典」。'
								: `學習中 ${words.length - learned} 個，已學會 ${learned} 個`}
						</small>
					</p>
					<div className="pair">
						<button
							type="button"
							className={due ? 'primary' : undefined}
							disabled={!due}
							onClick={() => void open('review')}
						>
							<Icon name="review" />
							複習
						</button>
						<button type="button" onClick={() => void open('dictionary')}>
							<Icon name="book" />
							字典
						</button>
					</div>
				</div>
			)}
			{error && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
			<p className="muted note">{isVideo
					? '字幕大小和位置：按播放器控制列上的雪雀，或直接拖動字幕。'
					: '選取文字，或按住 Alt（Mac 是 ⌥）再點單字，就能翻譯。'}</p>
		</main>
	);
}

createRoot(document.getElementById('root')!).render(<Popup />);

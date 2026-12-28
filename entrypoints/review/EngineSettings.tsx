import { useEffect, useState, type FormEvent } from 'react';
import { chromeCanTranslate, createChromeTranslator } from '@/lib/chrome-translator';
import { loadClaudeKey, removeClaudeKey, saveClaudeKey } from '@/lib/claude-key';
import { saveEngine, watchEngine, type Engine } from '@/lib/engine';
import { EngineError } from '@/lib/translate';
import { Icon, type IconName } from './Icon';
import { Perch } from './Sparrow';

const ENGINES: { id: Engine; name: string; icon: IconName; hint: string }[] = [
	{ id: 'bundled', name: '內建離線模型', icon: 'engine', hint: '不用設定。遇到新詞和專有名詞時比較容易翻錯。' },
	{
		id: 'chrome',
		name: 'Chrome 內建翻譯',
		icon: 'browser',
		hint: '免費，也在這台電腦上翻譯。通常比離線模型準。第一次使用會下載語言包。',
	},
	{
		id: 'claude',
		name: 'Claude（Haiku 5.5）',
		icon: 'spark',
		hint: '會參考上下文。需要你自己的 API 金鑰，費用由你的 Anthropic 帳戶支付。文字會傳到 Anthropic。',
	},
];

/** Chooses what translates sentences. Nothing is sent away before the reader enters a key. */
export function EngineSettings() {
	const [engine, setEngine] = useState<Engine | null>(null);
	const [key, setKey] = useState<string | null>(null);
	const [asksForKey, setAsksForKey] = useState(false);
	const [canUseChrome, setCanUseChrome] = useState(true);
	const [progress, setProgress] = useState<number | null>(null);
	const [error, setError] = useState('');

	useEffect(() => watchEngine(setEngine), []);
	useEffect(() => {
		loadClaudeKey().then(setKey, () => setError('讀不到儲存的金鑰。'));
		chromeCanTranslate().then(setCanUseChrome, () => setCanUseChrome(false));
	}, []);
	if (!engine) return null;

	async function use(next: Engine) {
		try {
			await saveEngine(next);
			setEngine(next);
			setAsksForKey(false);
		} catch {
			setError('儲存失敗，請再試一次。');
		}
	}

	async function choose(next: Engine) {
		setError('');
		if (next === 'claude' && !key) {
			setAsksForKey(true);
			return;
		}
		if (next === 'chrome') {
			setProgress(0);
			try {
				await createChromeTranslator(setProgress);
			} catch {
				setError('語言包沒有下載完成。請檢查網路，再選一次。');
				return;
			} finally {
				setProgress(null);
			}
		}
		await use(next);
	}

	async function removeKey() {
		setError('');
		try {
			if (engine === 'claude') await saveEngine('bundled');
			await removeClaudeKey();
			setKey(null);
		} catch {
			setError('刪除失敗，請再試一次。');
		}
	}

	const chosen = asksForKey ? 'claude' : engine;
	return (
		<fieldset className="engines">
			<legend>
				<Icon name="translate" />
				翻譯引擎
			</legend>
			<p className="muted setting">用來翻譯句子、整頁和字幕。單字一律先查內建字典。</p>
			{ENGINES.map(({ id, name, icon, hint }) => {
				const unavailable = id === 'chrome' && !canUseChrome;
				return (
					<div className="setting" key={id}>
						<label>
							<input
								type="radio"
								name="engine"
								checked={chosen === id}
								disabled={unavailable || progress !== null}
								aria-describedby={`engine-${id}-hint`}
								onChange={() => void choose(id)}
							/>
							<Icon name={icon} />
							<span>{name}</span>
						</label>
						<p className="muted" id={`engine-${id}-hint`}>
							{unavailable ? '這個瀏覽器不支援，需要桌面版 Chrome 138 以上。' : hint}
						</p>
						{id === 'chrome' && progress !== null && (
							<div className="working">
								<Perch hops="on" />
								<p role="status">下載語言包中，請先不要關掉這一頁…</p>
								{/* Chrome tells little on the way. Without a value the bar only shows that it goes on. */}
								<progress aria-label="下載進度" value={progress > 0 ? progress : undefined} />
							</div>
						)}
						{id === 'claude' && key && (
							<p className="saved-key">
								<span>已儲存金鑰（結尾 {key.slice(-4)}）</span>
								<button type="button" onClick={() => void removeKey()}>
									刪除金鑰
								</button>
							</p>
						)}
						{id === 'claude' && asksForKey && (
							<KeyForm
								onSaved={(saved) => {
									setKey(saved);
									void use('claude');
								}}
							/>
						)}
					</div>
				);
			})}
			{error && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
		</fieldset>
	);
}

const KEY_ERRORS: Record<string, string> = {
	'claude-key': 'Claude 不接受這組金鑰。請確認複製完整，而且金鑰還有效。',
	'claude-limit': 'Claude 暫時不接受更多請求。請稍後再試。',
	'claude-account': 'Claude 拒絕了這組金鑰的帳戶。請到 Claude Console 查看。',
};

function KeyForm({ onSaved }: { onSaved: (key: string) => void }) {
	const [checking, setChecking] = useState(false);
	const [error, setError] = useState('');

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const key = String(new FormData(event.currentTarget).get('key')).trim();
		if (!key) {
			setError('請貼上金鑰。');
			return;
		}
		setError('');
		setChecking(true);
		try {
			// Loaded only here, because the other pages of tsbird do not need it.
			const { checkClaudeKey } = await import('@/lib/claude');
			await checkClaudeKey(key);
			await saveClaudeKey(key);
			onSaved(key);
		} catch (error) {
			const kind = error instanceof EngineError ? error.kind : '';
			setError(KEY_ERRORS[kind] ?? '沒有檢查成功。請檢查網路，再試一次。');
			setChecking(false);
		}
	}

	return (
		<form className="key-form" onSubmit={(event) => void submit(event)}>
			<p>
				開啟後，你翻譯的文字、所在的句子、整頁翻譯的段落和網頁標題，以及影片的中文字幕，都會傳到
				Anthropic。金鑰只存在這個瀏覽器，沒有加密，建議在 Console 替它設定用量上限。
			</p>
			<label htmlFor="claude-key">Claude API 金鑰</label>
			<input
				id="claude-key"
				name="key"
				type="password"
				autoComplete="off"
				spellCheck={false}
				placeholder="sk-ant-…"
				aria-invalid={error ? true : undefined}
				aria-describedby={error ? 'claude-key-error' : undefined}
				onChange={() => setError('')}
			/>
			{error && (
				<p className="error" id="claude-key-error" role="alert">
					{error}
				</p>
			)}
			<div className="key-actions">
				<button type="submit" className="primary" disabled={checking}>
					{checking ? '檢查中…' : '檢查並使用 Claude'}
				</button>
				<a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">
					取得金鑰
				</a>
			</div>
		</form>
	);
}

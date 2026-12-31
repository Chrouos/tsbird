import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState, type ChangeEvent } from 'react';
import { createBackup, readBackup, restoreBackup } from '@/lib/backup';
import { db, meaningOf, restoreWord, setLearned, type Word } from '@/lib/db';
import { formatDuration } from '@/lib/duration';
import { isLearned, levelOf } from '@/lib/mastery';
import { senseLines } from '@/lib/senses';
import { toCsv } from '@/lib/csv';
import { EditMeaning } from './EditMeaning';
import { MarkedSentence, Senses, Source } from './Meaning';
import { SpeakButton } from './SpeakButton';
import { Perch } from './Sparrow';

type Notice = { word: Word; kind: 'deleted' | 'delete-failed' | 'restore-failed' };

export const GROUPS = { all: '全部', learning: '學習中', learned: '已學會' };
export type Group = keyof typeof GROUPS;
export const isIn = (group: Group, word: Word) =>
	group === 'all' || isLearned(word) === (group === 'learned');

export function Dictionary() {
	const words = useLiveQuery(() => db.words.orderBy('createdAt').reverse().toArray());
	const [search, setSearch] = useState('');
	const [group, setGroup] = useState<Group>('all');
	const [notice, setNotice] = useState<Notice | null>(null);

	async function remove(word: Word) {
		try {
			await db.words.delete(word.id);
			setNotice({ word, kind: 'deleted' });
		} catch (error) {
			console.error('Could not delete the word', error);
			setNotice({ word, kind: 'delete-failed' });
		}
	}

	async function restore(word: Word) {
		try {
			await restoreWord(word);
			setNotice(null);
		} catch (error) {
			console.error('Could not restore the word', error);
			setNotice({ word, kind: 'restore-failed' });
		}
	}

	if (!words) return null;
	const query = search.trim().toLowerCase();
	const found = words.filter(
		(word) =>
			isIn(group, word) &&
			(word.id.includes(query) || meaningOf(word).toLowerCase().includes(query)),
	);

	return (
		<>
			<div role="status">
				{notice && (
					<p className="notice">
						{notice.kind === 'deleted' && `已刪除「${notice.word.term}」。`}
						{notice.kind === 'delete-failed' && `沒有刪除「${notice.word.term}」。請重試。`}
						{notice.kind === 'restore-failed' && `沒有復原「${notice.word.term}」。請重試。`}
						<button
							type="button"
							onClick={() =>
								void (notice.kind === 'delete-failed' ? remove(notice.word) : restore(notice.word))
							}
						>
							{notice.kind === 'deleted' ? '復原' : '重試'}
						</button>
					</p>
				)}
			</div>
			{words.length === 0 ? (
				<EmptyDictionary />
			) : (
				<>
					<div className="list-bar">
						<h1>
							字典 <span className="muted">{words.length} 個項目</span>
						</h1>
						<input
							type="search"
							aria-label="搜尋英文或中文"
							placeholder="搜尋英文或中文"
							value={search}
							onChange={(event) => setSearch(event.target.value)}
						/>
						<button type="button" onClick={() => download(toCsv(words), 'text/csv', 'csv')}>
							匯出 CSV
						</button>
						<a className="primary button" href="#review">
							開始複習
						</a>
					</div>
					<div className="modes groups" role="group" aria-label="篩選單字">
						{(Object.keys(GROUPS) as Group[]).map((name) => (
							<button
								key={name}
								type="button"
								aria-pressed={group === name}
								onClick={() => setGroup(name)}
							>
								{GROUPS[name]} {words.filter((word) => isIn(name, word)).length}
							</button>
						))}
					</div>
					{found.length === 0 ? (
						<div className="message">
							{query ? (
								<>
									<p>找不到「{search.trim()}」。</p>
									<button type="button" onClick={() => setSearch('')}>
										清除搜尋
									</button>
								</>
							) : (
								<p>
									{group === 'learned'
										? '還沒有學會的單字。連續答對大約三次，或按「我學會了」，單字就會移到這裡。'
										: '所有單字都學會了。'}
								</p>
							)}
						</div>
					) : (
						<div className="table-area" tabIndex={0} role="region" aria-label="單字表">
							<table>
								<thead>
									<tr>
										<th scope="col">單字</th>
										<th scope="col">音標</th>
										<th scope="col">詞性</th>
										<th scope="col">翻譯</th>
										<th scope="col">例句</th>
										<th scope="col">例句翻譯</th>
										<th scope="col">複習</th>
										<th scope="col">
											<span className="visually-hidden">刪除</span>
										</th>
									</tr>
								</thead>
								<tbody>
									{found.map((word) => (
										<WordRow key={word.id} word={word} onRemove={() => void remove(word)} />
									))}
								</tbody>
							</table>
						</div>
					)}
				</>
			)}
			<Backup isEmpty={words.length === 0} />
		</>
	);
}

/** The dictionary is only in this browser, so a file is the way to keep it or to move it. */
function Backup({ isEmpty }: { isEmpty: boolean }) {
	const file = useRef<HTMLInputElement>(null);
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

	async function save() {
		setMessage(null);
		try {
			download(await createBackup(), 'application/json', 'json');
		} catch (error) {
			console.error('Could not make a backup', error);
			setMessage({ text: '沒有備份成功，請再試一次。', error: true });
		}
	}

	async function restore({ currentTarget: input }: ChangeEvent<HTMLInputElement>) {
		const [chosen] = input.files ?? [];
		if (!chosen) return;
		setBusy(true);
		setMessage(null);
		try {
			const backup = readBackup(await chosen.text());
			if (!backup) {
				setMessage({ text: '這不是 tsbird 的備份檔，或檔案已經損壞。字典沒有更動。', error: true });
				return;
			}
			const { added, merged } = await restoreBackup(backup);
			setMessage({ text: `已還原。新增 ${added} 個單字，合併 ${merged} 個原本就有的單字。` });
		} catch (error) {
			console.error('Could not restore the backup', error);
			setMessage({ text: '沒有還原成功，字典沒有更動。請再試一次。', error: true });
		} finally {
			// Choosing the same file again must count as a change.
			input.value = '';
			setBusy(false);
		}
	}

	return (
		<section className="backup" aria-labelledby="backup-heading">
			<h2 id="backup-heading">備份</h2>
			<p className="muted">
				備份檔包含所有單字、例句和複習進度，不含設定。還原只會加入和合併，不會刪掉現有的單字。
			</p>
			<div className="backup-actions">
				{!isEmpty && (
					<button type="button" onClick={() => void save()}>
						下載備份
					</button>
				)}
				<button type="button" disabled={busy} onClick={() => file.current?.click()}>
					從備份還原
				</button>
				<input
					ref={file}
					type="file"
					accept=".json,application/json"
					aria-label="備份檔"
					hidden
					onChange={(event) => void restore(event)}
				/>
				{message && (
					<p className={message.error ? 'error' : 'muted'} role={message.error ? 'alert' : 'status'}>
						{message.text}
					</p>
				)}
			</div>
		</section>
	);
}

function WordRow({ word, onRemove }: { word: Word; onRemove: () => void }) {
	const [open, setOpen] = useState(false);
	const context = word.contexts.at(-1);
	const learned = isLearned(word);
	return (
		<>
			<tr>
				<th scope="row">
					<button
						type="button"
						className="term"
						lang="en"
						aria-expanded={open}
						onClick={() => setOpen(!open)}
					>
						<span data-level={learned ? undefined : levelOf(word)}>{word.term}</span>
					</button>
				</th>
				<td className="muted">{word.phonetic && `/${word.phonetic}/`}</td>
				<td className="muted">{senseLines(word.senses)[0]?.label}</td>
				<td>{meaningOf(word)}</td>
				<td lang="en">{context?.sentence}</td>
				<td>{context?.translation}</td>
				<td className="muted">{learned ? '已學會' : dueText(word.dueAt)}</td>
				<td>
					<button
						type="button"
						className="icon-button"
						title="刪除"
						aria-label={`刪除「${word.term}」`}
						onClick={onRemove}
					>
						<svg viewBox="0 0 20 20" aria-hidden="true">
							<path d="M4 5.5h12M8 5.5V3.5h4v2M5.5 5.5l.75 11h7.5l.75-11M8.5 8.5v5M11.5 8.5v5" />
						</svg>
					</button>
				</td>
			</tr>
			{open && (
				<tr className="details">
					<td colSpan={8}>
						<div className="card-term muted">
							<SpeakButton text={word.term} />
							{word.phonetic && `/${word.phonetic}/`}
							<LearnedButton word={word} />
						</div>
						<EditMeaning word={word} />
						<Senses senses={word.senses} />
						{word.contexts.map((saved) => (
							<div key={saved.savedAt} className="context">
								<MarkedSentence sentence={saved.sentence} term={word.term} />
								{saved.translation && <p className="muted">{saved.translation}</p>}
								<Source context={saved} />
							</div>
						))}
					</td>
				</tr>
			)}
		</>
	);
}

/** Learned words are no longer marked on web pages. */
export function LearnedButton({ word, onDone }: { word: Word; onDone?: () => void }) {
	const [failed, setFailed] = useState(false);
	const learned = isLearned(word);

	async function change() {
		try {
			await setLearned(word.id, !learned);
			setFailed(false);
			onDone?.();
		} catch (error) {
			console.error('Could not change the word', error);
			setFailed(true);
		}
	}

	return (
		<>
			<button type="button" className="learned" onClick={() => void change()}>
				{learned ? '繼續學' : '我學會了'}
			</button>
			{failed && (
				<span className="error" role="alert">
					沒有存下來，請重試。
				</span>
			)}
		</>
	);
}

function download(text: string, type: string, extension: string) {
	const url = URL.createObjectURL(new Blob([text], { type }));
	const link = document.createElement('a');
	link.href = url;
	link.download = `tsbird-${new Date().toISOString().slice(0, 10)}.${extension}`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function EmptyDictionary() {
	return (
		<div className="message">
			<Perch />
			<h1>字典還是空的</h1>
			<p>在網頁上選取英文，或點影片字幕裡的單字，再按「加入字典」。</p>
			<p>之後在任何網頁看到這個字，都會標上顏色和中文，直到你學會。</p>
		</div>
	);
}

function dueText(dueAt: number): string {
	const wait = dueAt - Date.now();
	return wait > 0 ? `${formatDuration(wait)}後複習` : '可以複習';
}

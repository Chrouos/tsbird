import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, restoreWord, type Word } from '@/lib/db';
import { formatDuration } from '@/lib/duration';
import { MarkedSentence, Meaning, Source } from './Meaning';

type Notice = { word: Word; kind: 'deleted' | 'delete-failed' | 'restore-failed' };

export function Dictionary() {
	const words = useLiveQuery(() => db.words.orderBy('createdAt').reverse().toArray());
	const [search, setSearch] = useState('');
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
		({ id, translation }) => id.includes(query) || translation.toLowerCase().includes(query),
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
					<h1 className="list-title">字典裡有 {words.length} 個項目</h1>
					<label className="search">
						搜尋英文或中文
						<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
					</label>
					{found.length === 0 && (
						<div className="message">
							<p>找不到「{search.trim()}」。</p>
							<button type="button" onClick={() => setSearch('')}>
								清除搜尋
							</button>
						</div>
					)}
					<ul className="words">
						{found.map((word) => (
							<li key={word.id}>
								<div className="word-title">
									<h2 lang="en">{word.term}</h2>
									<span className="muted">{dueText(word.dueAt)}</span>
									<button
										type="button"
										aria-label={`刪除「${word.term}」`}
										onClick={() => void remove(word)}
									>
										刪除
									</button>
								</div>
								<Meaning word={word} />
								{word.contexts.map((context) => (
									<div key={context.savedAt} className="context">
										<MarkedSentence sentence={context.sentence} term={word.term} />
										<Source context={context} />
									</div>
								))}
							</li>
						))}
					</ul>
				</>
			)}
		</>
	);
}

export function EmptyDictionary() {
	return (
		<div className="message">
			<h1>字典還是空的</h1>
			<p>在網頁上選取英文，按「加入字典」，單字就會出現在這裡。</p>
		</div>
	);
}

function dueText(dueAt: number): string {
	const wait = dueAt - Date.now();
	return wait > 0 ? `${formatDuration(wait)}後複習` : '可以複習';
}

import { useState, type FormEvent } from 'react';
import { meaningOf, saveMeaning, type Word } from '@/lib/db';

/** Lets the reader correct the meaning, which is also the right answer in the quiz. */
export function EditMeaning({ word }: { word: Word }) {
	const current = meaningOf(word);
	const [draft, setDraft] = useState(current);
	const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
	const meaning = draft.trim();

	async function save(event: FormEvent) {
		event.preventDefault();
		if (!meaning) {
			setMessage({ text: '請輸入中文意思。', error: true });
			return;
		}
		try {
			await saveMeaning(word.id, meaning);
			setMessage({ text: '已儲存，測驗也會用這個意思' });
		} catch (error) {
			console.error('Could not save the meaning', error);
			setMessage({ text: '儲存失敗，請再試一次。', error: true });
		}
	}

	return (
		<form className="edit-meaning" onSubmit={(event) => void save(event)}>
			<label htmlFor={`meaning-${word.id}`}>中文意思</label>
			<input
				id={`meaning-${word.id}`}
				value={draft}
				onChange={(event) => {
					setDraft(event.target.value);
					setMessage(null);
				}}
			/>
			<button type="submit" disabled={meaning === current}>
				儲存意思
			</button>
			{message && (
				<p className={message.error ? 'error' : 'muted'} role={message.error ? 'alert' : 'status'}>
					{message.text}
				</p>
			)}
		</form>
	);
}

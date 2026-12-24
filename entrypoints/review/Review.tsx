import { useLiveQuery } from 'dexie-react-hooks';
import type { Grade } from 'ts-fsrs';
import { useEffect, useEffectEvent, useState } from 'react';
import { reviewQueue, type Word } from '@/lib/db';
import { formatDuration } from '@/lib/duration';
import { gradeWord, previewGrades } from '@/lib/schedule';
import { EmptyDictionary } from './Dictionary';
import { MarkedSentence, Meaning, Source } from './Meaning';

const GRADE_LABELS: Record<Grade, string> = { 1: '忘記', 2: '困難', 3: '記得', 4: '簡單' };
const CLOCK_MS = 5_000;

export function Review() {
	const [tick, setTick] = useState(0);
	useEffect(() => {
		const timer = setInterval(() => setTick((count) => count + 1), CLOCK_MS);
		return () => clearInterval(timer);
	}, []);
	// Words become due as time passes, which changes nothing in the database.
	const queue = useLiveQuery(() => reviewQueue(), [tick]);

	if (!queue) return null;
	const [word] = queue.due;
	if (word) return <Flashcard key={`${word.id} ${word.dueAt}`} word={word} left={queue.due.length} />;
	if (queue.nextDueAt === null) return <EmptyDictionary />;
	return (
		<div className="message">
			<h1>目前沒有要複習的單字</h1>
			<p>下一個單字在 {formatDuration(queue.nextDueAt - Date.now())}後複習。</p>
		</div>
	);
}

function Flashcard({ word, left }: { word: Word; left: number }) {
	const [answeredAt, setAnsweredAt] = useState<Date | null>(null);
	const [failed, setFailed] = useState(false);
	const context = word.contexts.at(-1);

	async function grade(choice: Grade) {
		setFailed(false);
		try {
			await gradeWord(word.id, choice);
		} catch (error) {
			console.error('Could not record the review', error);
			setFailed(true);
		}
	}

	const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
		if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
		const onControl = event.target instanceof Element && event.target.closest('button, a');
		if (event.key === ' ' && !answeredAt && !onControl) {
			event.preventDefault();
			setAnsweredAt(new Date());
		}
		const choice = answeredAt && ([1, 2, 3, 4] as const).find((key) => event.key === String(key));
		if (choice) void grade(choice);
	});
	useEffect(() => {
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, []);

	return (
		<article className="flashcard">
			<p className="count">還有 {left} 個</p>
			<h1 lang="en">{word.term}</h1>
			{context && (
				<MarkedSentence
					sentence={context.sentence}
					term={word.term}
					meaning={answeredAt ? word.translation : undefined}
				/>
			)}
			<div className="answer" aria-live="polite">
				{answeredAt && (
					<>
						<Meaning word={word} />
						{context && <Source context={context} />}
					</>
				)}
			</div>
			{failed && (
				<p className="error" role="alert">
					沒有存下這次評分。請再選一次評分來重試。
				</p>
			)}
			{answeredAt ? (
				<div className="grades" role="group" aria-label="評分">
					{previewGrades(word, answeredAt).map(({ grade: choice, dueAt }) => (
						<button key={choice} type="button" onClick={() => void grade(choice)}>
							<span>
								{GRADE_LABELS[choice]} <kbd>{choice}</kbd>
							</span>
							<small>{formatDuration(dueAt - answeredAt.getTime())}</small>
						</button>
					))}
				</div>
			) : (
				<button type="button" className="primary" onClick={() => setAnsweredAt(new Date())}>
					顯示答案 <kbd>Space</kbd>
				</button>
			)}
		</article>
	);
}

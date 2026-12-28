import { useLiveQuery } from 'dexie-react-hooks';
import type { Grade } from 'ts-fsrs';
import { useEffect, useEffectEvent, useState } from 'react';
import { db, meaningOf, reviewQueue, type Word } from '@/lib/db';
import { isLearned } from '@/lib/mastery';
import { formatDuration } from '@/lib/duration';
import { isQuizzable } from '@/lib/quiz';
import { gradeWord, previewGrades } from '@/lib/schedule';
import { EmptyDictionary, LearnedButton } from './Dictionary';
import { MarkedSentence, Meaning, Source } from './Meaning';
import { Quiz } from './Quiz';
import { SpeakButton } from './SpeakButton';
import { Perch } from './Sparrow';

const GRADE_LABELS: Record<Grade, string> = { 1: '忘記', 2: '困難', 3: '記得', 4: '簡單' };
const CLOCK_MS = 5_000;
const MODES = { quiz: '測驗', cards: '翻卡' };
type Mode = keyof typeof MODES;
const MODE_KEY = 'review-mode';

export function Review() {
	const [tick, setTick] = useState(0);
	useEffect(() => {
		const timer = setInterval(() => setTick((count) => count + 1), CLOCK_MS);
		return () => clearInterval(timer);
	}, []);
	// Words become due as time passes, which changes nothing in the database.
	const queue = useLiveQuery(() => reviewQueue(), [tick]);
	const words = useLiveQuery(() => db.words.toArray());
	const [mode, setMode] = useState<Mode>(() =>
		localStorage.getItem(MODE_KEY) === 'cards' ? 'cards' : 'quiz',
	);
	/** An answered question stays until 下一題, although its word has left the queue. */
	const [answered, setAnswered] = useState<Word | null>(null);
	const [score, setScore] = useState({ right: 0, total: 0 });

	if (!queue || !words) return null;
	const word = answered ?? queue.due[0];
	if (!word) {
		if (words.length === 0) return <EmptyDictionary />;
		const learned = words.filter(isLearned).length;
		return (
			<div className="message">
				<Perch hops="once" />
				<h1>目前沒有要複習的單字</h1>
				{score.total > 0 && (
					<p>
						這次測驗答對 {score.right} 題，共 {score.total} 題。
					</p>
				)}
				{queue.nextDueAt !== null && (
					<p>下一個單字在 {formatDuration(queue.nextDueAt - Date.now())}後複習。</p>
				)}
				<p>
					學習中 {words.length - learned} 個，已學會 {learned} 個。
				</p>
				<a className="button" href="#dictionary">
					查看字典
				</a>
			</div>
		);
	}

	const left = queue.due.filter(({ id }) => id !== word.id).length + 1;
	const key = `${word.id} ${word.dueAt}`;
	return (
		<>
			<div className="review-bar">
				<p className="count">還有 {left} 個</p>
				<div className="modes" role="group" aria-label="複習方式">
					{(Object.keys(MODES) as Mode[]).map((name) => (
						<button
							key={name}
							type="button"
							aria-pressed={mode === name}
							onClick={(event) => {
								// After a mouse click, Space must reach the card and not this button.
								if (event.detail > 0) event.currentTarget.blur();
								localStorage.setItem(MODE_KEY, name);
								setMode(name);
								setAnswered(null);
							}}
						>
							{MODES[name]}
						</button>
					))}
				</div>
			</div>
			{mode === 'quiz' && isQuizzable(word) ? (
				<Quiz
					key={key}
					word={word}
					words={words}
					onAnswer={(isRight) => {
						setAnswered(word);
						setScore(({ right, total }) => ({ right: right + Number(isRight), total: total + 1 }));
					}}
					onNext={() => setAnswered(null)}
				/>
			) : (
				<Flashcard key={key} word={word} />
			)}
		</>
	);
}

function Flashcard({ word }: { word: Word }) {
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
			<div className="card-term">
				<h1 lang="en">{word.term}</h1>
				<SpeakButton text={word.term} />
				{word.phonetic && <span className="muted">/{word.phonetic}/</span>}
			</div>
			{context && (
				<MarkedSentence
					sentence={context.sentence}
					term={word.term}
					meaning={answeredAt ? meaningOf(word) : undefined}
				/>
			)}
			<div className="answer" aria-live="polite">
				{answeredAt && (
					<>
						<Meaning word={word} />
						{context?.translation && <p className="muted">{context.translation}</p>}
						{context && <Source context={context} />}
						<p>
							<LearnedButton word={word} />
						</p>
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

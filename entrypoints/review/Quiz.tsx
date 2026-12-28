import { useEffect, useEffectEvent, useState } from 'react';
import { meaningOf, type Word } from '@/lib/db';
import { quizOptions } from '@/lib/quiz';
import { gradeWord } from '@/lib/schedule';
import { LearnedButton } from './Dictionary';
import { MarkedSentence, Meaning, Source } from './Meaning';
import { SpeakButton } from './SpeakButton';
import { Perch } from './Sparrow';

const AGAIN = 1;
const GOOD = 3;

/** One multiple-choice question. The answer decides the grade: 記得 when right, 忘記 when wrong. */
export function Quiz({
	word,
	words,
	onAnswer,
	onNext,
}: {
	word: Word;
	words: Word[];
	onAnswer: (isRight: boolean) => void;
	onNext: () => void;
}) {
	const [options] = useState(() => quizOptions(word, words));
	/** null means 不知道. */
	const [answer, setAnswer] = useState<{ choice: string | null } | null>(null);
	const [failed, setFailed] = useState(false);
	const context = word.contexts.at(-1);
	const rightAnswer = meaningOf(word);
	const isRight = answer?.choice === rightAnswer;

	async function record(right: boolean) {
		setFailed(false);
		try {
			await gradeWord(word.id, right ? GOOD : AGAIN);
		} catch (error) {
			console.error('Could not record the review', error);
			setFailed(true);
		}
	}

	function choose(choice: string | null) {
		if (answer) return;
		const right = choice === rightAnswer;
		setAnswer({ choice });
		onAnswer(right);
		void record(right);
	}

	const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
		if (answer || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
		if (event.key === '0') choose(null);
		const option = /^[1-9]$/.test(event.key) ? options[Number(event.key) - 1] : undefined;
		if (option !== undefined) choose(option);
	});
	useEffect(() => {
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, []);

	function stateOf(option: string) {
		if (!answer) return undefined;
		if (option === rightAnswer) return 'right';
		return option === answer.choice ? 'wrong' : 'other';
	}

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
					meaning={answer ? rightAnswer : undefined}
				/>
			)}
			<div className="options" role="group" aria-label="選出正確的意思">
				{options.map((option, index) => (
					<button
						key={option}
						type="button"
						data-state={stateOf(option)}
						disabled={answer !== null}
						onClick={() => choose(option)}
					>
						<kbd>{index + 1}</kbd>
						<span>{option}</span>
						{stateOf(option) === 'right' && <span className="mark">正確答案</span>}
						{stateOf(option) === 'wrong' && <span className="mark">你的答案</span>}
					</button>
				))}
			</div>
			<div className="answer" aria-live="polite">
				{answer && (
					<>
						<p className={isRight ? 'verdict right' : 'verdict'}>
							{isRight && <Perch hops="once" />}
							{isRight ? '答對了' : '還不熟，等一下會再考一次'}
						</p>
						<Meaning word={word} />
						{context?.translation && <p className="muted">{context.translation}</p>}
						{context && <Source context={context} />}
						<p>
							<LearnedButton word={word} onDone={onNext} />
						</p>
					</>
				)}
			</div>
			{failed && (
				<p className="error" role="alert">
					沒有存下這次作答。
					<button type="button" onClick={() => void record(isRight)}>
						重試
					</button>
				</p>
			)}
			{answer ? (
				// The key makes it a new button, so it takes the focus.
				<button key="next" type="button" className="primary" autoFocus onClick={onNext}>
					下一題 <kbd>Space</kbd>
				</button>
			) : (
				<button type="button" onClick={() => choose(null)}>
					不知道 <kbd>0</kbd>
				</button>
			)}
		</article>
	);
}

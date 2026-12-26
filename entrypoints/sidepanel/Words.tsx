import { useState } from 'react';
import { meaningOf, type Word } from '@/lib/db';
import { isLearned, levelOf } from '@/lib/mastery';
import { EmptyDictionary, GROUPS, isIn, LearnedButton, type Group } from '../review/Dictionary';
import { MarkedSentence } from '../review/Meaning';
import { SpeakButton } from '../review/SpeakButton';

/** The dictionary for a narrow panel next to the page, newest words first. */
export function Words({ words }: { words: Word[] }) {
	const [search, setSearch] = useState('');
	const [group, setGroup] = useState<Group>('learning');
	if (words.length === 0) return <EmptyDictionary />;

	const query = search.trim().toLowerCase();
	const found = words
		.filter(
			(word) =>
				isIn(group, word) &&
				(word.id.includes(query) || meaningOf(word).toLowerCase().includes(query)),
		)
		.sort((a, b) => b.createdAt - a.createdAt);

	return (
		<>
			<input
				type="search"
				className="search"
				aria-label="搜尋英文或中文"
				placeholder="搜尋英文或中文"
				value={search}
				onChange={(event) => setSearch(event.currentTarget.value)}
			/>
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
			{found.length === 0 && (
				<p className="muted none">
					{query ? `找不到「${search.trim()}」。` : '這裡還沒有單字。'}
				</p>
			)}
			<ul className="words">
				{found.map((word) => (
					<WordItem key={word.id} word={word} />
				))}
			</ul>
		</>
	);
}

function WordItem({ word }: { word: Word }) {
	const context = word.contexts.at(-1);
	return (
		<li>
			<div className="word-head">
				<strong lang="en">
					<span data-level={isLearned(word) ? undefined : levelOf(word)}>{word.term}</span>
				</strong>
				<SpeakButton text={word.term} />
				<LearnedButton word={word} />
			</div>
			<p>{meaningOf(word)}</p>
			{context && context.sentence !== word.term && (
				<div className="word-context">
					<MarkedSentence sentence={context.sentence} term={word.term} />
				</div>
			)}
		</li>
	);
}

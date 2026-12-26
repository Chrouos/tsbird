import { meaningOf, type Context, type Word } from '@/lib/db';
import { senseLines } from '@/lib/senses';
import { splitAtTerm } from '@/lib/text';
import type { Sense } from '@/lib/translate';

/** Zero width. Without it, a meaning wider than its word stretches the word's underline. */
const WORD_JOINER = '\u2060';

export function MarkedSentence({
	sentence,
	term,
	meaning,
}: {
	sentence: string;
	term: string;
	/** Shown under the word. Leave it out while the answer is hidden. */
	meaning?: string;
}) {
	const parts = splitAtTerm(sentence, term);
	if (!parts) return <p className="sentence">{sentence}</p>;
	const word = <mark>{parts.match}</mark>;
	return (
		<p className="sentence" lang="en">
			{parts.before}
			{meaning === undefined ? (
				word
			) : (
				<ruby>
					{WORD_JOINER}
					{word}
					{WORD_JOINER}
					<rt lang="zh-Hant-TW">{meaning}</rt>
				</ruby>
			)}
			{parts.after}
		</p>
	);
}

export function Meaning({ word }: { word: Word }) {
	return (
		<>
			<p className="translation">{meaningOf(word)}</p>
			<Senses senses={word.senses} />
		</>
	);
}

export function Senses({ senses }: { senses: Sense[] }) {
	if (senses.length === 0) return null;
	return (
		<dl className="senses">
			{senseLines(senses).map(({ label, terms }) => (
				<div key={label}>
					<dt>{label}</dt>
					<dd>{terms}</dd>
				</div>
			))}
		</dl>
	);
}

export function Source({ context: { url, title } }: { context: Context }) {
	const name = title || url;
	if (!/^https?:\/\//i.test(url)) return <span className="source">{name}</span>;
	return (
		<a className="source" href={url} target="_blank" rel="noreferrer">
			{name}
		</a>
	);
}

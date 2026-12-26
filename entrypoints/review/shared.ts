import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { showDueCount } from '@/lib/badge';
import { countDue, db } from '@/lib/db';
import { markRules, watchStyle } from '@/lib/mark-style';
import { publishVocabulary } from '@/lib/vocabulary-store';

/** The words of the dictionary. A change here also reaches the icon and open web pages. */
export function useWords() {
	const words = useLiveQuery(() => db.words.toArray());
	// A new word is due later than the time this last asked for, so only the words tell.
	const due = useLiveQuery(() => countDue(), [words]);
	useEffect(() => {
		if (due !== undefined) void showDueCount(due);
	}, [due]);
	useEffect(() => {
		if (!words) return;
		publishVocabulary().catch((error) =>
			console.error('Could not give the words to open pages', error),
		);
	}, [words]);
	return { words, due };
}

/** Marks words in the pages of tsbird like on the web. */
export function useMarkStyle() {
	useEffect(() => {
		const sheet = new CSSStyleSheet();
		document.adoptedStyleSheets.push(sheet);
		const stop = watchStyle((style) =>
			sheet.replaceSync(
				markRules(style, (level) =>
					level === 1 ? "mark, [data-level='1']" : `[data-level='${level}']`,
				),
			),
		);
		return () => {
			stop();
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
		};
	}, []);
}

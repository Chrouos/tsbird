/** Inflections that ECDICT also lists as words of their own, such as "felt". tsbird's dictionary drops where they lead. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Dictionary } from '../lib/translate.ts';

export type Lemmas = Record<string, { lemma: string; kinds: string }>;

export async function loadLemmas({ words }: Dictionary): Promise<Lemmas> {
	const csv = await readFile(path.join(import.meta.dirname, '../public/offline/../../.cache/ecdict.csv'), 'utf8');
	const lemmas: Lemmas = {};
	for (const line of csv.split('\n')) {
		const own = /^([a-z'-]+),/.exec(line)?.[1];
		if (!own || !Object.hasOwn(words, own)) continue;
		const exchange = /,((?:[a-z01]:[^,/]+\/?)+),[^,]*,[^,]*$/.exec(line.trimEnd())?.[1];
		if (!exchange) continue;
		const pairs = exchange.split('/').map((pair) => [pair[0]!, pair.slice(2)] as const);
		const lemma = pairs.find(([kind]) => kind === '0')?.[1];
		if (!lemma || lemma === own || !Object.hasOwn(words, lemma)) continue;
		lemmas[own] = { lemma, kinds: pairs.find(([kind]) => kind === '1')?.[1] ?? '' };
	}
	return lemmas;
}

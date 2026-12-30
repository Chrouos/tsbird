/** node eval/errors.ts [variant]: counts the wrong answers of the development set by cause, and writes them all to eval/errors-<variant>.csv. */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Sense } from '../lib/translate.ts';
import { cache, loadChinese, loadWordnet, type Item } from './corpus.ts';
import { LABELS, stem } from './score.ts';

type Outcome = { item: Item; shown: string; picked: string | null; senses: Sense[]; sentence: string; wrong: boolean; form: boolean };
const [name = 'now'] = process.argv.slice(2);
const outcomes: Outcome[] = JSON.parse(await readFile(path.join(cache, 'outcomes-dev.json'), 'utf8'))[name];
const { synsets } = await loadWordnet();
const chinese = await loadChinese();

const CAUSES = ['an inflection with an entry of its own', 'nothing picked: first meaning of another part of speech', 'nothing picked: first meaning of the same part of speech', 'picked another meaning'] as const;
const rows = outcomes.filter(({ wrong }) => wrong).map(({ item, shown, picked, senses, sentence, form }) => {
	const under = senses.filter(({ terms }) => terms.some((term) => stem(term) === stem(shown))).map(({ pos }) => pos);
	const fits = under.some((pos) => LABELS[item.pos]!.includes(pos));
	const cause = picked ? CAUSES[3] : form ? CAUSES[0] : fits ? CAUSES[2] : CAUSES[1];
	const gold = [...new Set(item.gold.flatMap((id) => [...(chinese.get(id) ?? [])]))].join(' / ');
	return [cause, item.term, item.pos, shown, gold, item.gold.map((id) => synsets.get(id)!.gloss).join(' | '), item.sentence, sentence];
});
const cell = (text: string) => `"${text.replaceAll('"', '""')}"`;
const header = ['cause', 'word', 'part of speech', 'shown', 'Chinese for the right sense', 'the right sense', 'sentence', 'translation'];
await writeFile(path.join(import.meta.dirname, `errors-${name}.csv`), '\uFEFF' + [header, ...rows].map((row) => row.map(cell).join(',')).join('\n') + '\n');
console.log(`${name}: ${rows.length} wrong of ${outcomes.length}`);
for (const cause of CAUSES) console.log(`  ${rows.filter(([one]) => one === cause).length}  ${cause}`);
const forms = outcomes.filter(({ form }) => form);
console.log(`  inflections with an entry of their own: ${forms.length} words, wrong ${((forms.filter(({ wrong }) => wrong).length / forms.length) * 100).toFixed(1)}%; other words: ${(((rows.length - forms.filter(({ wrong }) => wrong).length) / (outcomes.length - forms.length)) * 100).toFixed(1)}%`);

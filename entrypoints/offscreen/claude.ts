import { explainWithClaude, translateWithClaude } from '@/lib/claude';
import { loadClaudeKey } from '@/lib/claude-key';
import type { Explanation } from '@/lib/context';
import { EngineError, type TranslateError } from '@/lib/translate';
import type { Result } from '@/lib/result';

/** Captions and pages repeat themselves, and every answer costs the reader money. */
const KEPT = 500;
const answers = new Map<string, Promise<unknown>>();

export function translateByClaude(text: string, title?: string): Promise<string> {
	return once(JSON.stringify([text, title]), async () =>
		translateWithClaude(await requireKey(), text, title),
	);
}

export async function explainByClaude(request: {
	term: string;
	sentence: string;
}): Promise<Result<Explanation, TranslateError>> {
	const { term, sentence } = request;
	try {
		const value = await once(JSON.stringify([term, sentence, 'explain']), async () =>
			explainWithClaude(await requireKey(), { term, sentence }),
		);
		return { ok: true, value };
	} catch (error) {
		return { ok: false, error: error instanceof EngineError ? error.kind : 'engine' };
	}
}

async function requireKey(): Promise<string> {
	const key = await loadClaudeKey();
	if (!key) throw new EngineError('claude-key');
	return key;
}

function once<Answer>(id: string, ask: () => Promise<Answer>): Promise<Answer> {
	const known = answers.get(id) as Promise<Answer> | undefined;
	if (known) return known;
	const answer = ask();
	answers.set(id, answer);
	answer.catch(() => answers.delete(id));
	const [oldest] = answers.keys();
	if (answers.size > KEPT && oldest !== undefined) answers.delete(oldest);
	return answer;
}

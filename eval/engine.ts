/** The packaged model under Node, called with the same messages as entrypoints/offscreen/model.ts. */
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { cache } from './corpus.ts';

const root = path.join(import.meta.dirname, '..');
const memory = path.join(cache, 'model-answers.json');
const answers: Record<string, string> = existsSync(memory) ? JSON.parse(await readFile(memory, 'utf8')) : {};
const LANGUAGES = { from: 'en', to: 'zh' };

// Its package says that .js files are ES modules, and under Node this one is not.
const scripts = path.join(cache, 'worker');
await mkdir(scripts, { recursive: true });
await writeFile(path.join(scripts, 'package.json'), '{"type":"commonjs"}');
for (const name of ['translator-worker.js', 'bergamot-translator-worker.js', 'bergamot-translator-worker.wasm']) {
	await copyFile(path.join(root, 'node_modules/@browsermt/bergamot-translator/worker', name), path.join(scripts, name));
}

async function start() {
	const worker = new Worker(path.join(scripts, 'translator-worker.js'));
	const calls = new Map<number, PromiseWithResolvers<any>>();
	let last = 0;
	worker.on('message', ({ id, result, error }) => {
		const call = calls.get(id)!;
		calls.delete(id);
		if (error) call.reject(new Error(error.message));
		else call.resolve(result);
	});
	const call = (name: string, args: unknown[]) => {
		const waiting = Promise.withResolvers<any>();
		calls.set(++last, waiting);
		worker.postMessage({ id: last, name, args });
		return waiting.promise;
	};
	const read = async (name: string) => new Uint8Array(await readFile(path.join(root, 'public/offline', name))).buffer;
	await call('initialize', [{}]);
	const [model, shortlist, source, target] = await Promise.all(['model.bin', 'lex.bin', 'srcvocab.spm', 'trgvocab.spm'].map(read));
	await call('loadTranslationModel', [LANGUAGES, { model, shortlist, vocabs: [source, target], qualityModel: null }]);
	return { call, close: () => worker.terminate() };
}

export async function startEngines(count = 4, { remember = true } = {}) {
	const free = await Promise.all(Array.from({ length: count }, start));
	const all = [...free];
	const waiting: ((engine: (typeof free)[number]) => void)[] = [];
	const times: number[] = [];
	return {
		times,
		async translate(text: string): Promise<string> {
			if (remember && Object.hasOwn(answers, text)) return answers[text]!;
			const engine = free.pop() ?? (await new Promise<(typeof free)[number]>((resolve) => waiting.push(resolve)));
			try {
				const began = performance.now();
				const [response] = await engine.call('translate', [{ models: [LANGUAGES], texts: [{ text, html: false }] }]);
				times.push(performance.now() - began);
				return (answers[text] = response.target.text);
			} finally {
				const next = waiting.shift();
				if (next) next(engine);
				else free.push(engine);
			}
		},
		async close() {
			if (remember) await writeFile(memory, JSON.stringify(answers));
			await Promise.all(all.map((engine) => engine.close()));
		},
	};
}

import { readAsset } from './assets';

/** Long enough for a slow computer to load the model. */
const TIMEOUT_MS = 30_000;
const LANGUAGES = { from: 'en', to: 'zh' };

let engine: Engine | null = null;

export async function translateWithModel(text: string): Promise<string> {
	const used = (engine ??= new Engine());
	try {
		return await used.translate(text);
	} catch (error) {
		used.stop(error);
		throw error;
	}
}

/** Runs Bergamot's worker. It answers `{ id, name, args }` with `{ id, result }` or `{ id, error }`. */
class Engine {
	#worker = new Worker('/offline/translator-worker.js');
	#calls = new Map<
		number,
		{ resolve: (result: unknown) => void; reject: (reason: unknown) => void }
	>();
	#lastId = 0;
	#loaded: Promise<void>;

	constructor() {
		this.#worker.onmessage = ({ data: { id, result, error } }) => {
			const call = this.#calls.get(id);
			this.#calls.delete(id);
			if (error) call?.reject(new Error(error.message));
			else call?.resolve(result);
		};
		this.#worker.onerror = (event) => this.stop(new Error(event.message || 'The worker crashed'));
		this.#loaded = this.#load();
	}

	async translate(text: string): Promise<string> {
		await this.#loaded;
		const [response] = (await this.#call('translate', [
			{ models: [LANGUAGES], texts: [{ text, html: false }] },
		])) as [{ target: { text: string } }];
		return response.target.text;
	}

	/** After any failure the worker may be broken, so the next request starts a new one. */
	stop(reason: unknown) {
		if (engine === this) engine = null;
		this.#worker.terminate();
		for (const call of this.#calls.values()) call.reject(reason);
		this.#calls.clear();
	}

	async #load() {
		const read = (name: string) => readAsset(name).then((response) => response.arrayBuffer());
		const [model, shortlist, source, target] = await Promise.all([
			read('model.bin'),
			read('lex.bin'),
			read('srcvocab.spm'),
			read('trgvocab.spm'),
			this.#call('initialize', [{}]),
		]);
		await this.#call(
			'loadTranslationModel',
			[LANGUAGES, { model, shortlist, vocabs: [source, target], qualityModel: null }],
			[model, shortlist, source, target],
		);
	}

	async #call(name: string, args: unknown[], transfer: Transferable[] = []): Promise<unknown> {
		const id = ++this.#lastId;
		const answer = new Promise((resolve, reject) => this.#calls.set(id, { resolve, reject }));
		const timer = setTimeout(
			() => this.stop(new Error(`${name} did not finish in time`)),
			TIMEOUT_MS,
		);
		this.#worker.postMessage({ id, name, args }, transfer);
		try {
			return await answer;
		} finally {
			clearTimeout(timer);
		}
	}
}

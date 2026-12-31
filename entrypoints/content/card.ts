import { send } from '@/lib/messages';
import { senseLines } from '@/lib/senses';
import type { Translation } from '@/lib/translate';
import { button, element, iconButton, markTerm } from './dom';
import { ERROR_TEXT } from './error-text';
import { MAX_LENGTH, type Lookup, type LookupError } from './lookup';
import { NO_VOICE_TEXT, speak } from './speech';

/** Trying the same text again would give the same answer. */
const FINAL_ERRORS: LookupError[] = ['too-long', 'no-translation'];

/** A longer text is something to read, not a word to learn. */
const MAX_TERM_LENGTH = 40;

/**
 * Shows the translation of one selection. Each card writes only to its own
 * elements, so a late reply can never appear in a newer card.
 */
export function createCard({
	lookup,
	failure,
	onClose,
}: {
	lookup: Lookup;
	/** Set when saving from the toolbar failed. Retrying then saves too. */
	failure?: LookupError;
	onClose: () => void;
}): HTMLElement {
	const isPassage = lookup.text.length > MAX_TERM_LENGTH;
	const body = element('div', { className: 'card-body' });
	body.setAttribute('aria-live', 'polite');
	const footer = element('div', { className: 'card-footer' });
	const noVoice = element('p', { className: 'error', text: NO_VOICE_TEXT });
	const speakButton = (label: string, text: string) =>
		iconButton('speak', label, async () => {
			if (!(await speak(text))) body.append(noVoice);
		});
	const example = lookup.hasSentence ? createExample() : null;

	function show(content: Node[], actions: Node[]) {
		body.replaceChildren(...content);
		footer.replaceChildren(...actions);
		footer.hidden = actions.length === 0;
	}

	/** The sentence around the word. Its translation arrives later, because it needs the model. */
	function createExample() {
		const { sentence } = lookup.context;
		const english = element(
			'p',
			{},
			...markTerm(sentence, lookup.text),
			speakButton('朗讀例句', sentence),
		);
		english.lang = 'en';
		const chinese = element('p', { className: 'muted', text: '翻譯例句中…' });
		let started = false;
		return {
			element: element('div', { className: 'example' }, english, chinese),
			translate() {
				if (started) return;
				started = true;
				void lookup.explain().then((explained) => {
					if (explained) chinese.textContent = explained.sentence;
					else chinese.remove();
				});
			},
		};
	}

	function describe({ translation, senses, phonetic, lemma }: Translation): Node[] {
		const nodes: Node[] = [];
		if (phonetic || lemma) {
			const line = element('p', { className: 'muted' });
			line.textContent = [phonetic && `/${phonetic}/`, lemma && `${lemma} 的變化形`]
				.filter(Boolean)
				.join('　');
			nodes.push(line);
		}
		const meaning = element('p', { className: 'translation', text: translation });
		nodes.push(meaning);
		void lookup.explain().then((explained) => {
			if (explained?.meaning) meaning.textContent = explained.meaning;
			else if (explained && senses.length > 1) {
				if (explained.likely) meaning.textContent = explained.likely;
				meaning.after(
					element('p', { className: 'note', text: '這是字典的常見意思，在這句裡可能不同，請對照例句。' }),
				);
			}
		});
		if (senses.length > 0) {
			const list = element('dl', { className: 'senses' });
			for (const { label, terms } of senseLines(senses)) {
				list.append(element('dt', { text: label }), element('dd', { text: terms }));
			}
			nodes.push(list);
		}
		// Around a passage, the sentence would mostly repeat it.
		if (example && !isPassage) {
			nodes.push(example.element);
			example.translate();
		}
		return nodes;
	}

	function showError(content: Node[], error: LookupError, retry: () => void) {
		const text =
			error === 'too-long'
				? `選取的文字有 ${lookup.text.length} 個字元，太長了。請改選 ${MAX_LENGTH} 個字元以內的文字。`
				: ERROR_TEXT[error];
		const message = element('p', { className: 'error', text });
		show([...content, message], FINAL_ERRORS.includes(error) ? [] : [button('重試', retry)]);
	}

	async function translate({ thenSave }: { thenSave: boolean }) {
		show([element('p', { className: 'muted', text: '翻譯中…' })], []);
		const translated = await lookup.translate();
		if (!translated.ok) {
			const isUnknown = translated.error === 'no-translation' && example;
			if (isUnknown) example.translate();
			showError(isUnknown ? [example.element] : [], translated.error, () =>
				translate({ thenSave }),
			);
		} else if (thenSave) {
			await save(translated.value);
		} else {
			const add = saveButton(() => save(translated.value));
			show(describe(translated.value), [add]);
			const status = await lookup.status();
			if (status === 'new' || lookup.isSavingOrSaved) return;
			footer.replaceChildren(...learnedToggle(status === 'learned'));
			if (lookup.hasSentence) {
				add.textContent = '加入這個例句';
				footer.append(add);
			}
		}
	}

	/** Says how far the word is, next to the button that changes it. */
	function learnedToggle(learned: boolean): Node[] {
		const state = element('span', { className: 'known' });
		state.setAttribute('role', 'status');
		const toggle = button('', async () => {
			toggle.disabled = true;
			const result = await lookup.setLearned(!learned);
			toggle.disabled = false;
			if (result.ok) learned = !learned;
			render(result.ok);
		});
		const render = (ok = true) => {
			state.textContent = ok ? (learned ? '已學會' : '學習中') : '沒有存下來，請重試';
			toggle.textContent = learned ? '繼續學' : '我學會了';
		};
		render();
		return [state, toggle];
	}

	async function save(translation: Translation) {
		const pending = saveButton(() => {});
		pending.textContent = '加入中…';
		pending.disabled = true;
		show(describe(translation), [pending]);

		const saved = await lookup.save();
		if (!saved.ok) {
			showError(describe(translation), saved.error, () => save(translation));
			return;
		}
		const done = saveButton(() => {});
		done.textContent = '已加入';
		done.disabled = true;
		show(describe(translation), [
			button('前往複習', () => void send({ type: 'openReview' })),
			done,
		]);
	}

	const card = element(
		'div',
		{ className: isPassage ? 'card passage' : 'card' },
		element(
			'div',
			{ className: 'card-header' },
			element('p', { className: 'term', text: lookup.text }),
			speakButton('朗讀', lookup.text),
			iconButton('close', '關閉', onClose),
		),
		body,
		footer,
	);
	card.setAttribute('role', 'dialog');
	card.setAttribute('aria-label', '翻譯');
	card.tabIndex = -1;

	if (failure) showError([], failure, () => translate({ thenSave: true }));
	else void translate({ thenSave: lookup.isSavingOrSaved });
	return card;
}

function saveButton(onClick: () => void): HTMLButtonElement {
	const created = button('加入字典', onClick);
	created.className = 'primary';
	return created;
}

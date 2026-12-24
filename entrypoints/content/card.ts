import { send } from '@/lib/messages';
import { senseLines } from '@/lib/senses';
import type { Translation } from '@/lib/translate';
import { button, element, iconButton } from './dom';
import { MAX_LENGTH, type Lookup, type LookupError } from './lookup';
import { NO_VOICE_TEXT, speak } from './speech';

const ERROR_TEXT: Record<Exclude<LookupError, 'too-long'>, string> = {
	'no-translation': '翻不出這段文字。請改選整個句子。',
	engine: '離線翻譯沒有回應。請重試，還是不行就到 chrome://extensions 重新載入 tsbird。',
	storage: '沒有存進字典。請重試。',
	disconnected: '連不上 tsbird。請重試，還是不行就重新整理這個網頁。',
};

/** Trying the same text again would give the same answer. */
const FINAL_ERRORS: LookupError[] = ['too-long', 'no-translation'];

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
	const body = element('div', { className: 'card-body' });
	body.setAttribute('aria-live', 'polite');
	const footer = element('div', { className: 'card-footer' });
	const noVoice = element('p', { className: 'error', text: NO_VOICE_TEXT });
	const speakButton = button('朗讀', async () => {
		if (!(await speak(lookup.text))) body.append(noVoice);
	});

	function show(content: Node[], actions: Node[]) {
		body.replaceChildren(...content);
		footer.replaceChildren(speakButton, ...actions);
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
			showError([], translated.error, () => translate({ thenSave }));
		} else if (thenSave) {
			await save(translated.value);
		} else {
			show(describe(translated.value), [saveButton(() => save(translated.value))]);
		}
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
		{ className: 'card' },
		element(
			'div',
			{ className: 'card-header' },
			element('p', { className: 'term', text: lookup.text }),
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

function describe({ translation, senses }: Translation): Node[] {
	const nodes: Node[] = [element('p', { className: 'translation', text: translation })];
	if (senses.length > 0) {
		const list = element('dl', { className: 'senses' });
		for (const { label, terms } of senseLines(senses)) {
			list.append(element('dt', { text: label }), element('dd', { text: terms }));
		}
		nodes.push(list);
	}
	return nodes;
}

import type { Engine } from '@/lib/engine';
import { send } from '@/lib/messages';
import { collapseWhitespace, isEnglishProse, splitIntoParts, withoutListMarker } from '@/lib/text';
import {
	DEFAULT_TRANSLATION_STYLE,
	translationDeclarations,
	type TranslationStyle,
} from '@/lib/translation-style';
import { ERROR_TEXT } from './error-text';
import { nearestBlock } from './selection';

const TAG = 'tsbird-translation';
/** Whole subtrees that hold no prose, or that say they must not be translated. */
const SKIPPED = [
	TAG,
	'tsbird-ui',
	'tsbird-subtitles',
	'script, style, noscript, template, svg, math, pre, textarea, input, select, button, nav',
	'[role="navigation"], [contenteditable]:not([contenteditable="false"]), [aria-hidden="true"]',
	'.notranslate, [translate="no"]',
].join(', ');
const PART_LENGTH = 600;
/** A model on this computer answers one text at a time. A short queue lets a clicked word in between. */
const CONCURRENCY = 2;
const CONCURRENCY_ONLINE = 6;
const RESCAN_MS = 400;
const AHEAD = '400px';

type Entry = { text: string; host: HTMLElement | null };
type Block = { text: string; last: Node };

/** Apart from the style of the reader, so changing that starts no animation again. */
const motionSheet = new CSSStyleSheet();
motionSheet.replaceSync(`
	@media (prefers-reduced-motion: no-preference) {
		.pending { animation: wait 700ms ease-in-out infinite alternate; }
		.done { animation: arrive 260ms ease-out; }
	}
	@keyframes wait { to { opacity: 0.2; } }
	@keyframes arrive { from { opacity: 0; } }
`);

/** Writes a Chinese translation under each English paragraph, as the reader gets near it. */
export class PageTranslation {
	#active = false;
	/** Shared by all translations, so a new style reaches every one at once. */
	#sheet = new CSSStyleSheet();
	#entries = new Map<Element, Entry>();
	#queue = new Set<Element>();
	#running = 0;
	#concurrency = CONCURRENCY;
	#rescan: number | undefined;
	/** New text that has to stay the same until the next scan, because it may still be growing. */
	#unsettled = new Map<Element, string>();
	#near = new IntersectionObserver((changes) => this.#onNear(changes), { rootMargin: AHEAD });
	#changes = new MutationObserver((records) => {
		const isOwn = records.every(
			({ addedNodes, removedNodes }) =>
				addedNodes.length + removedNodes.length > 0 &&
				[...addedNodes, ...removedNodes].every((node) => node.nodeName.toLowerCase() === TAG),
		);
		if (!isOwn) this.#scanLater();
	});

	constructor() {
		this.restyle(DEFAULT_TRANSLATION_STYLE);
	}

	/** Translates again what is shown, because another engine says it differently. */
	changeEngine(engine: Engine) {
		this.#concurrency = engine === 'claude' ? CONCURRENCY_ONLINE : CONCURRENCY;
		if (!this.#active) return;
		this.stop();
		this.start();
	}

	restyle(style: TranslationStyle) {
		this.#sheet.replaceSync(`
			:host { font-size: ${style.size / 100}em !important; }
			.done { ${translationDeclarations(style)} }
			.pending { opacity: 0.5; }
			.failed { all: unset; cursor: pointer; text-decoration: underline; opacity: 0.75; }
			.failed:focus-visible { outline: 2px solid; outline-offset: 2px; }
		`);
	}

	get active(): boolean {
		return this.#active;
	}

	start() {
		if (this.#active) return;
		this.#active = true;
		this.#scan({ settled: true });
		this.#changes.observe(document.body, { childList: true, subtree: true, characterData: true });
	}

	stop() {
		this.#active = false;
		window.clearTimeout(this.#rescan);
		this.#rescan = undefined;
		this.#unsettled.clear();
		this.#changes.disconnect();
		this.#near.disconnect();
		this.#queue.clear();
		for (const { host } of this.#entries.values()) host?.remove();
		this.#entries.clear();
	}

	/** Translates only the paragraph around a node, or takes its translation away again. */
	toggleParagraph(node: Node) {
		const block = nearestBlock(node);
		if (!block) return;
		const entry = this.#entries.get(block);
		if (entry?.host?.isConnected) {
			this.#near.unobserve(block);
			this.#queue.delete(block);
			entry.host.remove();
			// While the whole page is translated, a missing entry would be translated again.
			if (this.#active) entry.host = null;
			else this.#entries.delete(block);
			return;
		}
		const text = collectBlocks(block).get(block)?.text;
		if (!text) return;
		this.#entries.set(block, { text, host: null });
		this.#enqueue(block);
	}

	/** Not postponed by further changes, because some pages never stop changing. */
	#scanLater() {
		this.#rescan ??= window.setTimeout(() => {
			this.#rescan = undefined;
			this.#scan();
		}, RESCAN_MS);
	}

	#scan({ settled = false } = {}) {
		if (!this.#active) return;
		const unsettled = new Map<Element, string>();
		for (const [block, { host }] of this.#entries) {
			if (block.isConnected) continue;
			host?.remove();
			this.#near.unobserve(block);
			this.#queue.delete(block);
			this.#entries.delete(block);
		}
		for (const [block, { text }] of collectBlocks(document.body)) {
			const known = this.#entries.get(block);
			// Also when the page removed the translation: adding it again could go on forever.
			if (known?.text === text) continue;
			if (!isEnglishProse(text, /^H[1-6]$/.test(block.tagName) ? 1 : undefined)) continue;
			if (!settled && this.#unsettled.get(block) !== text) {
				unsettled.set(block, text);
				continue;
			}
			known?.host?.remove();
			this.#entries.set(block, { text, host: null });
			this.#near.unobserve(block);
			this.#near.observe(block);
		}
		this.#unsettled = unsettled;
		if (unsettled.size > 0) this.#scanLater();
	}

	#onNear(changes: IntersectionObserverEntry[]) {
		for (const { target, isIntersecting } of changes) {
			// Scrolled past before its turn, so what is on the screen goes first.
			if (!isIntersecting) this.#queue.delete(target);
			else if (this.#entries.has(target)) this.#enqueue(target);
		}
	}

	#enqueue(block: Element) {
		this.#queue.add(block);
		this.#next();
	}

	#next() {
		for (const block of this.#queue) {
			if (this.#running >= this.#concurrency) return;
			this.#queue.delete(block);
			this.#near.unobserve(block);
			this.#running++;
			void this.#translate(block).finally(() => {
				this.#running--;
				this.#next();
			});
		}
	}

	async #translate(block: Element) {
		const entry = this.#entries.get(block);
		const last = entry && collectBlocks(block).get(block)?.last;
		if (!entry || !last) return;

		const { host, show } = createTranslation([this.#sheet, motionSheet]);
		entry.host?.remove();
		entry.host = host;
		// Next to text in a flex row, the translation would become another column.
		if (/flex|grid/.test(getComputedStyle(block).display)) block.after(host);
		else topChild(block, last).after(host);
		show('翻譯中…', 'pending');

		const translated: string[] = [];
		for (const text of splitIntoParts(withoutListMarker(entry.text), PART_LENGTH)) {
			const result = await send({ type: 'translate', text, title: document.title });
			if (this.#entries.get(block) !== entry || entry.host !== host) return;
			if (!result.ok && result.error !== 'no-translation') {
				const reason = result.error.startsWith('claude-') ? ERROR_TEXT[result.error] : '沒有翻出來。';
				show(`${reason}點一下重試`, 'failed', () => this.#enqueue(block));
				return;
			}
			if (result.ok) translated.push(result.value.translation);
		}
		const text = translated.join('');
		if (text && text !== entry.text) show(text, 'done');
		else host.remove();
	}
}

function topChild(block: Element, node: Node): ChildNode {
	let child = node;
	while (child.parentNode && child.parentNode !== block) child = child.parentNode;
	return child as ChildNode;
}

/** Groups the text under a root by the block that lays it out. */
function collectBlocks(root: Element): Map<Element, Block> {
	const blocks = new Map<Element, Block>();
	const blockOf = new Map<Element, Element | null>();
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
		if (node instanceof Element) {
			if (node.matches(SKIPPED)) return NodeFilter.FILTER_REJECT;
			return node.localName === 'br' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
		}
		return NodeFilter.FILTER_ACCEPT;
	});
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const parent = node.parentElement;
		if (!parent) continue;
		let block = blockOf.get(parent);
		if (block === undefined) blockOf.set(parent, (block = nearestBlock(parent)));
		if (!block) continue;
		const known = blocks.get(block);
		const added = node instanceof Text ? node.data : ' ';
		if (known) {
			known.text += added;
			if (added.trim()) known.last = node;
		} else if (added.trim()) {
			blocks.set(block, { text: added, last: node });
		}
	}
	for (const block of blocks.values()) block.text = collapseWhitespace(block.text);
	return blocks;
}

function createTranslation(sheets: CSSStyleSheet[]) {
	const host = document.createElement(TAG);
	host.lang = 'zh-Hant';
	// Inline and important, so the page's own rules cannot hide or shrink it.
	for (const [name, value] of [
		['display', 'block'],
		['margin', '0.3em 0 0'],
		['font-weight', 'inherit'],
		['text-transform', 'none'],
		['letter-spacing', 'normal'],
		['white-space', 'normal'],
	] as const) {
		host.style.setProperty(name, value, 'important');
	}
	const root = host.attachShadow({ mode: 'open' });
	root.adoptedStyleSheets = sheets;
	return {
		host,
		show(text: string, state: 'pending' | 'done' | 'failed', onRetry?: () => void) {
			const target = document.createElement(onRetry ? 'button' : 'span');
			target.textContent = text;
			target.className = state;
			if (onRetry) {
				target.addEventListener('click', (event) => {
					// The paragraph may be inside a link.
					event.preventDefault();
					event.stopPropagation();
					onRetry();
				});
			}
			host.dataset.state = state;
			root.replaceChildren(target);
		},
	};
}

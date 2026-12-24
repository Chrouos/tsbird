import { afterEach, expect, test, vi } from 'vitest';
import { translateWithGoogle } from './translate';

function respondWith(body: unknown, status = 200) {
	const text = typeof body === 'string' ? body : JSON.stringify(body);
	const fetchStub = vi.fn(async (_url: URL) => new Response(text, { status }));
	vi.stubGlobal('fetch', fetchStub);
	return fetchStub;
}

afterEach(() => vi.unstubAllGlobals());

test('returns the translation and the senses of a word', async () => {
	respondWith({
		sentences: [{ trans: '跑', orig: 'run' }, { src_translit: 'rən' }],
		dict: [
			{ pos: 'verb', terms: ['跑', '運行'], base_form: 'run' },
			{ pos: 'noun', terms: ['奔跑'] },
		],
		src: 'en',
	});
	expect(await translateWithGoogle('run')).toEqual({
		ok: true,
		value: {
			translation: '跑',
			senses: [
				{ pos: 'verb', terms: ['跑', '運行'] },
				{ pos: 'noun', terms: ['奔跑'] },
			],
		},
	});
});

test('joins sentences and allows a response without a dictionary', async () => {
	respondWith({ sentences: [{ trans: '你好。' }, { trans: '再見。' }], src: 'en' });
	expect(await translateWithGoogle('Hello. Bye.')).toEqual({
		ok: true,
		value: { translation: '你好。再見。', senses: [] },
	});
});

test('asks for English to Traditional Chinese and escapes the text', async () => {
	const fetchStub = respondWith({ sentences: [{ trans: '甲' }] });
	await translateWithGoogle('a&b=c d');
	const url = fetchStub.mock.calls[0]![0];
	expect(url.origin + url.pathname).toBe('https://translate.googleapis.com/translate_a/single');
	expect(url.searchParams.get('q')).toBe('a&b=c d');
	expect(url.searchParams.get('sl')).toBe('en');
	expect(url.searchParams.get('tl')).toBe('zh-TW');
	expect(url.searchParams.getAll('dt')).toEqual(['t', 'bd']);
});

test('reports a failed request as a network error', async () => {
	vi.stubGlobal('fetch', async () => {
		throw new TypeError('Failed to fetch');
	});
	expect(await translateWithGoogle('run')).toEqual({ ok: false, error: 'network' });
});

test('reports 429 as rate limiting', async () => {
	respondWith('<html>Too many requests</html>', 429);
	expect(await translateWithGoogle('run')).toEqual({ ok: false, error: 'rate-limited' });
});

test.each([
	['a server error', 500, { sentences: [{ trans: '跑' }] }],
	['a page that is not JSON', 200, '<html></html>'],
	['JSON of another shape', 200, [['跑', 'run']]],
	['an empty translation', 200, { sentences: [{ orig: 'run' }] }],
])('reports %s as an unexpected response', async (_name, status, body) => {
	respondWith(body, status);
	expect(await translateWithGoogle('run')).toEqual({ ok: false, error: 'unexpected-response' });
});

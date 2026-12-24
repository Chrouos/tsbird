import { expect, test } from 'vitest';
import { pickLocalVoice } from './voice';

function voice(name: string, options = {}) {
	return { name, lang: 'en-US', localService: true, default: false, ...options };
}

test('never picks an online voice', () => {
	const online = voice('Google US English', { localService: false, default: true });
	expect(pickLocalVoice([online])).toBeUndefined();
	expect(pickLocalVoice([online, voice('Microsoft David')])?.name).toBe('Microsoft David');
});

test('skips voices for other languages', () => {
	expect(pickLocalVoice([voice('Meijia', { lang: 'zh-TW', default: true })])).toBeUndefined();
});

test('prefers the default voice, then an ordinary macOS voice', () => {
	const voices = [voice('Albert'), voice('Samantha'), voice('Fred')];
	expect(pickLocalVoice(voices)?.name).toBe('Samantha');
	expect(pickLocalVoice([...voices, voice('Alex', { default: true })])?.name).toBe('Alex');
});

import { pickLocalVoice } from '@/lib/voice';

export const NO_VOICE_TEXT = '這台電腦沒有英文語音。請先在系統設定加入，再重試。';

const VOICES_TIMEOUT_MS = 5_000;

let speaking = false;

/** Speaks without sending the text anywhere. Returns false when no local voice exists. */
export async function speak(text: string): Promise<boolean> {
	const voice = pickLocalVoice(await loadVoices());
	if (!voice) return false;

	const utterance = new SpeechSynthesisUtterance(text);
	utterance.voice = voice;
	utterance.lang = voice.lang;
	speechSynthesis.cancel();
	speechSynthesis.speak(utterance);
	speaking = true;
	return true;
}

/** Leaves the page's own speech alone when tsbird has not spoken. */
export function stopSpeaking() {
	if (speaking) speechSynthesis.cancel();
	speaking = false;
}

/** Chrome returns an empty list the first time and fills it about two seconds later. */
export async function loadVoices(): Promise<SpeechSynthesisVoice[]> {
	const voices = speechSynthesis.getVoices();
	if (voices.length > 0) return voices;
	await new Promise((resolve) => {
		speechSynthesis.addEventListener('voiceschanged', resolve, { once: true });
		setTimeout(resolve, VOICES_TIMEOUT_MS);
	});
	return speechSynthesis.getVoices();
}

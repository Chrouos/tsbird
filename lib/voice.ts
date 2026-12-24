type Voice = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService' | 'default'>;

/** Online voices send the text to a server, so only voices on this computer qualify. */
export function pickLocalVoice<Candidate extends Voice>(voices: Candidate[]): Candidate | undefined {
	const local = voices.filter(({ lang, localService }) => localService && lang === 'en-US');
	return (
		local.find((voice) => voice.default) ??
		// macOS lists novelty voices such as "Bad News" as ordinary en-US voices.
		local.find(({ name }) => name.startsWith('Samantha')) ??
		local[0]
	);
}

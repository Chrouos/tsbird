import { useState } from 'react';
import { NO_VOICE_TEXT, speak } from '../content/speech';

export function SpeakButton({ text }: { text: string }) {
	const [failed, setFailed] = useState(false);
	return (
		<>
			<button
				type="button"
				className="icon-button"
				aria-label={`朗讀「${text}」`}
				title="朗讀"
				onClick={() => void speak(text).then((spoken) => setFailed(!spoken))}
			>
				<svg viewBox="0 0 20 20" aria-hidden="true">
					<path d="M3 7.75v4.5h3L10 15.5v-11L6 7.75zM12.75 7.5a3.6 3.6 0 0 1 0 5M15 5a7 7 0 0 1 0 10" />
				</svg>
			</button>
			{failed && (
				<span className="error" role="alert">
					{NO_VOICE_TEXT}
				</span>
			)}
		</>
	);
}

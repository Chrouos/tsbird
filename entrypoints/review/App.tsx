import { useState } from 'react';
import { Dictionary } from './Dictionary';
import { Review } from './Review';

const VIEWS = { review: '複習', dictionary: '字典' };
type View = keyof typeof VIEWS;

export function App() {
	const [view, setView] = useState<View>('review');
	const tab = (name: View) => (
		<button
			type="button"
			aria-current={view === name ? 'page' : undefined}
			onClick={() => setView(name)}
		>
			{VIEWS[name]}
		</button>
	);
	return (
		<>
			<header>
				<span className="brand">tsbird</span>
				<nav aria-label="主選單">
					{tab('review')}
					{tab('dictionary')}
				</nav>
			</header>
			<main>{view === 'review' ? <Review /> : <Dictionary />}</main>
		</>
	);
}

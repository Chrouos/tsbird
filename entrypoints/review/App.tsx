import { useEffect, useState } from 'react';
import type { View } from '@/lib/messages';
import { Dictionary } from './Dictionary';
import { Icon, type IconName } from './Icon';
import { Review } from './Review';
import { Settings } from './Settings';
import { useMarkStyle, useWords } from './shared';
import { Perch } from './Sparrow';
import { StyleSettings } from './StyleSettings';

const VIEWS: Record<View, string> = { review: '複習', dictionary: '字典', settings: '設定' };
const ICONS: Record<View, IconName> = { review: 'review', dictionary: 'book', settings: 'settings' };

/** The view is in the address, so the popup can open one and a reload stays on it. */
function viewInAddress(): View {
	const name = location.hash.slice(1);
	return Object.hasOwn(VIEWS, name) ? (name as View) : 'review';
}

export function App() {
	const [view, setView] = useState<View>(viewInAddress);
	useEffect(() => {
		const update = () => setView(viewInAddress());
		window.addEventListener('hashchange', update);
		return () => window.removeEventListener('hashchange', update);
	}, []);

	const { due } = useWords();
	useMarkStyle();

	return (
		<>
			<header>
				<a className="brand" href="#review">
					<Perch />
					tsbird
				</a>
				<nav aria-label="主選單">
					{(Object.keys(VIEWS) as View[]).map((name) => (
						<a key={name} href={`#${name}`} aria-current={view === name ? 'page' : undefined}>
							<Icon name={ICONS[name]} />
							{VIEWS[name]}{' '}
							{name === 'review' && due ? <span className="badge">{due}</span> : null}
						</a>
					))}
				</nav>
			</header>
			<main className={view === 'dictionary' ? 'wide' : undefined}>
				{view === 'review' && <Review />}
				{view === 'dictionary' && <Dictionary />}
				{view === 'settings' && (
					<Settings>
						<StyleSettings />
					</Settings>
				)}
			</main>
		</>
	);
}

import { StrictMode, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { send, type View } from '@/lib/messages';
import { Icon } from '../review/Icon';
import { ErrorBoundary } from '../review/ErrorBoundary';
import { Settings } from '../review/Settings';
import { useMarkStyle, useWords } from '../review/shared';
import { Perch } from '../review/Sparrow';
import { StyleSettings } from '../review/StyleSettings';
import { Words } from './Words';
import '../review/style.css';
import './style.css';

const TABS = { words: '單字', style: '樣式', settings: '設定' };
type Tab = keyof typeof TABS;
const NAMES = Object.keys(TABS) as Tab[];

const open = (view: View) => void send({ type: 'openReview', view });

function Panel() {
	const [tab, setTab] = useState<Tab>('words');
	const { words, due } = useWords();
	useMarkStyle();
	return (
		<>
			<header>
				<span className="brand">
					<Perch />
					tsbird
				</span>
				<button
					type="button"
					className={due ? 'primary' : undefined}
					onClick={() => open(due ? 'review' : 'dictionary')}
				>
					{due ? `複習 ${due} 個單字` : '打開字典'}
				</button>
				<nav aria-label="側邊欄" style={{ '--tab': NAMES.indexOf(tab) } as CSSProperties}>
					{NAMES.map((name) => (
						<button
							key={name}
							type="button"
							aria-pressed={tab === name}
							onClick={() => setTab(name)}
						>
							<Icon name={name} />
							{TABS[name]}
						</button>
					))}
				</nav>
			</header>
			<main>
				{tab === 'words' && words && <Words words={words} />}
				{tab === 'style' && (
					<section className="settings" aria-label="樣式">
						<StyleSettings />
					</section>
				)}
				{tab === 'settings' && <Settings />}
			</main>
		</>
	);
}

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<ErrorBoundary>
			<Panel />
		</ErrorBoundary>
	</StrictMode>,
);

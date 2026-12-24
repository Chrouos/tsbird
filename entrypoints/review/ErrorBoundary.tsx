import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	override state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	override render() {
		if (!this.state.failed) return this.props.children;
		return (
			<main className="message" role="alert">
				<h1>讀不到字典</h1>
				<p>你的單字還在這個瀏覽器裡。請重試，還是不行就重新啟動瀏覽器。</p>
				<button type="button" className="primary" onClick={() => location.reload()}>
					重試
				</button>
			</main>
		);
	}
}

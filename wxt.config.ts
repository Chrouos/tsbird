import { defineConfig } from 'wxt';

export default defineConfig({
	modules: ['@wxt-dev/module-react'],
	manifest: {
		name: 'tsbird',
		description: '選取網頁上的英文，看翻譯、存進個人字典、用間隔重複複習',
		// runtime.getContexts needs Chrome 116.
		minimum_chrome_version: '116',
		// With unlimitedStorage, Chrome does not delete the dictionary when the disk gets full.
		permissions: [
			'activeTab',
			'alarms',
			'offscreen',
			'scripting',
			'sidePanel',
			'storage',
			'unlimitedStorage',
		],
		// Starts tsbird again in open pages after an update. The content script already runs in all of them.
		host_permissions: ['http://*/*', 'https://*/*'],
		content_security_policy: {
			extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
		},
		action: { default_title: 'tsbird' },
		commands: {
			'translate-page': {
				suggested_key: { default: 'Alt+T' },
				description: '翻譯這一頁，或恢復原文',
			},
		},
	},
});

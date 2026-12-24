import { defineConfig } from 'wxt';

export default defineConfig({
	modules: ['@wxt-dev/module-react'],
	manifest: {
		name: 'tsbird',
		description: '選取網頁上的英文，看翻譯、存進個人字典、用間隔重複複習',
		// runtime.getContexts needs Chrome 116.
		minimum_chrome_version: '116',
		permissions: ['offscreen'],
		content_security_policy: {
			extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
		},
		action: { default_title: '開啟複習與字典' },
	},
});

import type { LookupError } from './lookup';

export const ERROR_TEXT: Record<Exclude<LookupError, 'too-long'>, string> = {
	'no-translation': '翻不出這段文字。請改選整個句子。',
	engine: '離線翻譯沒有回應。請重試，還是不行就到 chrome://extensions 重新載入 tsbird。',
	'claude-key': 'Claude 不接受這組 API 金鑰。請到 tsbird 的設定重新輸入。',
	'claude-account': 'Claude 拒絕了這次翻譯，通常是帳戶沒有額度。請到 Claude Console 查看，或在設定換一個翻譯引擎。',
	'claude-limit': 'Claude 的用量到了上限。請稍後重試，或在設定換一個翻譯引擎。',
	'claude-unreachable': '連不上 Claude。請檢查網路後重試，或在設定換一個翻譯引擎。',
	storage: '沒有存進字典。請重試。',
	disconnected: '連不上 tsbird。請重試，還是不行就重新整理這個網頁。',
};

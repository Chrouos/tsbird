import { Dexie, type Table } from 'dexie';

/**
 * Not in storage.local, because scripts in web pages can read that. Only tsbird's own pages
 * can open this database. It is separate from the dictionary, so no export contains the key.
 */
class SecretsDatabase extends Dexie {
	declare secrets: Table<{ name: string; value: string }, string>;

	constructor() {
		super('tsbird-secrets');
		this.version(1).stores({ secrets: 'name' });
	}
}

const database = new SecretsDatabase();
const NAME = 'claude';

export async function loadClaudeKey(): Promise<string | null> {
	return (await database.secrets.get(NAME))?.value ?? null;
}

export async function saveClaudeKey(value: string): Promise<void> {
	await database.secrets.put({ name: NAME, value });
}

export async function removeClaudeKey(): Promise<void> {
	await database.secrets.delete(NAME);
}

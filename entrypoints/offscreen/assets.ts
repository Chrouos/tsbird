/** Reads a file that scripts/assets.ts put in the package. */
export async function readAsset(name: string): Promise<Response> {
	const response = await fetch(`/offline/${name}`);
	if (!response.ok) throw new Error(`Could not read ${name}`);
	return response;
}

/** Must stay aligned with frontend `$lib/template/album-looks.ts`. */
export const ALBUM_LOOK_IDS = [
	'clean-white',
	'glass-dark',
	'paper',
	'cinematic',
	'session-soft',
] as const;

export type AlbumLookId = (typeof ALBUM_LOOK_IDS)[number];

export function isAlbumLookId(value: unknown): value is AlbumLookId {
	return typeof value === 'string' && (ALBUM_LOOK_IDS as readonly string[]).includes(value);
}

export function normalizeAlbumLookId(value: unknown): AlbumLookId | null {
	if (value === null || value === undefined) return null;
	const s = String(value).trim().toLowerCase();
	if (!s || s === 'auto' || s === 'inherit') return null;
	return isAlbumLookId(s) ? s : null;
}

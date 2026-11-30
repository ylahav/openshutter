import { describe, expect, it } from 'vitest';
import {
	ALBUM_LOOK_IDS,
	parseAlbumLookId,
	resolveAlbumLook,
	resolveAlbumLookId
} from './album-looks';

describe('album looks', () => {
	it('lists the five built-in looks', () => {
		expect([...ALBUM_LOOK_IDS]).toEqual([
			'clean-white',
			'glass-dark',
			'paper',
			'cinematic',
			'session-soft'
		]);
	});

	it('parses look ids and treats auto/empty as inherit', () => {
		expect(parseAlbumLookId('paper')).toBe('paper');
		expect(parseAlbumLookId(' Cinematic ')).toBe('cinematic');
		expect(parseAlbumLookId('auto')).toBeNull();
		expect(parseAlbumLookId('')).toBeNull();
		expect(parseAlbumLookId('nope')).toBeNull();
	});

	it('resolves album → module → theme → pack', () => {
		expect(
			resolveAlbumLookId({
				albumLookId: 'cinematic',
				moduleLookId: 'paper',
				themeLookId: 'clean-white',
				packId: 'noir'
			})
		).toBe('cinematic');
		expect(
			resolveAlbumLookId({
				moduleLookId: 'session-soft',
				themeLookId: 'paper',
				packId: 'noir'
			})
		).toBe('session-soft');
		expect(resolveAlbumLookId({ themeLookId: 'clean-white', packId: 'noir' })).toBe('clean-white');
		expect(resolveAlbumLookId({ packId: 'noir' })).toBe('glass-dark');
		expect(resolveAlbumLookId({ packId: 'studio' })).toBe('clean-white');
		expect(resolveAlbumLookId({ packId: 'atelier' })).toBe('paper');
		expect(resolveAlbumLookId({ packId: 'cinematic' })).toBe('cinematic');
		expect(resolveAlbumLookId({ packId: 'paper' })).toBe('paper');
	});

	it('returns catalog fields for the resolved look', () => {
		const look = resolveAlbumLook({ packId: 'cinematic' });
		expect(look.coverStyle).toBe('fullBleed');
		expect(look.slideshowAutoplay).toBe(true);
		expect(look.showHighlights).toBe(true);
	});
});

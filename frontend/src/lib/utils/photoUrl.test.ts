import { describe, expect, it } from 'vitest';
import { getPhotoGridUrl } from './photoUrl';

const cdnOriginal = 'https://cdn.example.com/albums/trip/photo.jpg';
const cdnSmall = 'https://cdn.example.com/albums/trip/small/small-photo.jpg';
const cdnMedium = 'https://cdn.example.com/albums/trip/medium/medium-photo.jpg';
const cdnLarge = 'https://cdn.example.com/albums/trip/large/large-photo.jpg';

describe('getPhotoGridUrl', () => {
	it('uses the large CDN thumbnail for remote album tiles', () => {
		const url = getPhotoGridUrl(
			{
				storage: {
					provider: 'backblaze',
					url: cdnOriginal,
					path: 'albums/trip/photo.jpg',
					thumbnailPath: cdnMedium,
					thumbnails: { small: cdnSmall, medium: cdnMedium, large: cdnLarge },
				},
			},
			'',
		);
		expect(url).toContain('/large/');
		expect(url).not.toContain('/small/');
		expect(url).not.toBe(cdnOriginal);
	});

	it('falls back to medium when large is missing', () => {
		const url = getPhotoGridUrl(
			{
				storage: {
					provider: 'backblaze',
					url: cdnOriginal,
					path: 'albums/trip/photo.jpg',
					thumbnailPath: cdnMedium,
					thumbnails: { small: cdnSmall, medium: cdnMedium },
				},
			},
			'',
		);
		expect(url).toContain('/medium/');
		expect(url).not.toBe(cdnOriginal);
	});

	it('falls back to the original when no thumbnail exists', () => {
		const url = getPhotoGridUrl(
			{
				storage: {
					provider: 'backblaze',
					url: cdnOriginal,
					path: 'albums/trip/photo.jpg',
				},
			},
			'',
		);
		expect(url.startsWith(cdnOriginal)).toBe(true);
	});
});

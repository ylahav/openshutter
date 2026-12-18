import { describe, expect, it } from 'vitest';
import { uploadApiUrl } from './upload-api-url';

describe('uploadApiUrl', () => {
	it('returns relative paths when PUBLIC_UPLOAD_ORIGIN is unset', () => {
		expect(uploadApiUrl('/api/photos/upload', '')).toBe('/api/photos/upload');
	});

	it('prefixes the configured origin', () => {
		expect(uploadApiUrl('/api/photos/upload-init', 'https://direct.example.com/')).toBe(
			'https://direct.example.com/api/photos/upload-init'
		);
	});
});

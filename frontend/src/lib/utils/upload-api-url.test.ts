import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_UPLOAD_ORIGIN: '' }
}));

import { env } from '$env/dynamic/public';
import { uploadApiUrl } from './upload-api-url';

describe('uploadApiUrl', () => {
	it('returns relative paths when PUBLIC_UPLOAD_ORIGIN is unset', () => {
		env.PUBLIC_UPLOAD_ORIGIN = '';
		expect(uploadApiUrl('/api/photos/upload')).toBe('/api/photos/upload');
	});

	it('prefixes the configured origin', () => {
		env.PUBLIC_UPLOAD_ORIGIN = 'https://direct.example.com/';
		expect(uploadApiUrl('/api/photos/upload-init')).toBe(
			'https://direct.example.com/api/photos/upload-init'
		);
	});
});
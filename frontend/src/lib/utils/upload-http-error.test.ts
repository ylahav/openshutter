import { describe, expect, it } from 'vitest';
import {
	formatUploadHttpError,
	isRetryableUploadHttpError,
	looksLikeHtmlErrorBody
} from './upload-http-error';

const CF_SNIPPET =
	'<!DOCTYPE html><!--[if lt IE 7]><html class="no-js ie6 oldie" lang="en-US"><![endif]-->';

describe('looksLikeHtmlErrorBody', () => {
	it('detects Cloudflare-style HTML', () => {
		expect(looksLikeHtmlErrorBody(CF_SNIPPET)).toBe(true);
	});

	it('ignores JSON', () => {
		expect(looksLikeHtmlErrorBody('{"error":"nope"}')).toBe(false);
	});
});

describe('formatUploadHttpError', () => {
	it('maps Cloudflare HTML to a short message', () => {
		const msg = formatUploadHttpError(524, CF_SNIPPET);
		expect(msg).toContain('CDN');
		expect(msg).not.toContain('<!DOCTYPE');
	});

	it('parses Nest JSON errors', () => {
		expect(
			formatUploadHttpError(400, JSON.stringify({ message: 'Album not found', error: 'Bad Request' }))
		).toBe('Album not found');
	});
});

describe('isRetryableUploadHttpError', () => {
	it('retries on Cloudflare HTML bodies', () => {
		expect(isRetryableUploadHttpError(502, CF_SNIPPET)).toBe(true);
	});

	it('does not retry on 400 JSON', () => {
		expect(isRetryableUploadHttpError(400, '{"message":"bad"}')).toBe(false);
	});
});
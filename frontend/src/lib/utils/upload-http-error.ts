/** True when the body looks like an HTML error page (nginx, Cloudflare, etc.), not JSON. */
export function looksLikeHtmlErrorBody(responseText: string): boolean {
	const t = (responseText || '').trimStart().slice(0, 800).toLowerCase();
	if (!t) return false;
	return (
		t.startsWith('<!doctype html') ||
		t.includes('<html') ||
		t.includes('cloudflare') ||
		t.includes('cf-error-details') ||
		t.includes('error code 524') ||
		t.includes('error code 502') ||
		t.includes('error code 503')
	);
}

export function isRetryableUploadHttpError(status: number, responseText: string): boolean {
	if (status === 0 || status === 429 || status === 502 || status === 503 || status === 504 || status === 524) {
		return true;
	}
	return looksLikeHtmlErrorBody(responseText);
}

function cloudflareTimeoutMessage(status: number, responseText: string): string | null {
	const lower = (responseText || '').toLowerCase();
	if (status === 524 || lower.includes('524')) {
		return 'Upload timed out at the CDN (often Cloudflare 524). The file may still have saved — check the album. Upload fewer photos at once, or increase the proxy timeout.';
	}
	if (status === 502 || status === 503 || lower.includes('502') || lower.includes('503')) {
		return 'The gateway returned a temporary error (502/503). Wait a moment and retry, or upload in smaller batches.';
	}
	if (status === 429 || lower.includes('429')) {
		return 'Too many requests at once (rate limited). Wait and retry, or upload fewer files in parallel.';
	}
	return null;
}

/** User-facing message for a failed photo upload HTTP response. */
export function formatUploadHttpError(
	status: number,
	responseText: string,
	statusText?: string
): string {
	if (status === 413) {
		if (responseText.includes('Content-length') || responseText.includes('exceeds limit')) {
			return 'File too large: SvelteKit body size limit exceeded. Set BODY_SIZE_LIMIT=100M environment variable and restart the server.';
		}
		return "File too large: The file exceeds the server's upload size limit. Configure nginx with `client_max_body_size 100M;` and set `BODY_SIZE_LIMIT=100M` environment variable.";
	}

	if (looksLikeHtmlErrorBody(responseText)) {
		const cf = cloudflareTimeoutMessage(status, responseText);
		if (cf) return cf;
		return 'The server or CDN returned an error page instead of JSON (usually a timeout or connection limit). Try again with fewer files at once.';
	}

	try {
		const errorResponse = JSON.parse(responseText) as {
			error?: unknown;
			message?: unknown;
			statusCode?: unknown;
		};
		const m = errorResponse.message;
		const msgStr = Array.isArray(m)
			? m.map(String).filter(Boolean).join('; ')
			: typeof m === 'string'
				? m
				: '';
		const errStr = typeof errorResponse.error === 'string' ? errorResponse.error : '';
		return (
			msgStr ||
			(errStr && errStr !== 'Bad Request' ? errStr : '') ||
			String(errorResponse.statusCode || '') ||
			`Upload failed (${status})`
		);
	} catch {
		if (
			responseText.includes('413') ||
			responseText.includes('Request Entity Too Large') ||
			responseText.includes('Content-length') ||
			responseText.includes('exceeds limit')
		) {
			return "File too large: The file exceeds the server's upload size limit. Configure nginx with `client_max_body_size 100M;` and set `BODY_SIZE_LIMIT=100M` environment variable.";
		}
		const trimmed = (responseText || statusText || 'Unknown error').trim();
		return trimmed.length > 200 ? `${trimmed.substring(0, 200)}…` : trimmed;
	}
}
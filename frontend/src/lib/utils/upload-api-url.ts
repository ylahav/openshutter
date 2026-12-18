import { PUBLIC_UPLOAD_ORIGIN } from '$app/env/public';

/**
 * Base URL for browser → app upload API calls (init, finalize, buffered POST).
 * When set (e.g. https://direct.example.com with Cloudflare proxy disabled), large
 * uploads avoid CDN timeouts. File bytes to S3/B2/Wasabi already bypass the app CDN
 * via presigned PUT; this mainly helps Google Drive and local buffered uploads.
 */
export function getUploadApiBase(origin: string = PUBLIC_UPLOAD_ORIGIN): string {
	return (origin ?? '').replace(/\/$/, '');
}

/** Absolute or same-origin path for an upload API route. */
export function uploadApiUrl(apiPath: string, origin: string = PUBLIC_UPLOAD_ORIGIN): string {
	const base = getUploadApiBase(origin);
	const path = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
	return base ? `${base}${path}` : path;
}

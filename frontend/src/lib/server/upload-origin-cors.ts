const UPLOAD_API_PATHS = [
	'/api/photos/upload',
	'/api/photos/upload-init',
	'/api/photos/upload-finalize',
	'/api/photos/upload-from-folder',
	'/api/photos/import-from-drive',
	'/api/videos/upload',
	'/api/videos/upload-init',
	'/api/videos/upload-finalize'
] as const;

export function isUploadApiPath(pathname: string): boolean {
	return UPLOAD_API_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Browser origins allowed to call the direct upload host.
 * adapter-node `ORIGIN` must be a **single** URL (the public site). Extra hosts
 * (e.g. www) go in comma-separated `UPLOAD_CORS_ORIGINS`.
 */
function allowedBrowserOrigins(): string[] {
	const fromUpload = (process.env.UPLOAD_CORS_ORIGINS ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
	if (fromUpload.length) return fromUpload;
	const origin = (process.env.ORIGIN ?? '').trim();
	// Comma-separated ORIGIN is invalid for adapter-node; only use if it's one URL.
	if (origin && !origin.includes(',')) return [origin];
	return origin
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
}

/**
 * CORS for cross-origin upload API when the admin UI is on the public CDN host
 * but uploads target PUBLIC_UPLOAD_ORIGIN (direct-to-origin DNS).
 */
export function uploadApiCorsHeaders(request: Request): Record<string, string> | null {
	if (!process.env.PUBLIC_UPLOAD_ORIGIN?.trim()) {
		return null;
	}
	const origin = request.headers.get('Origin');
	if (!origin) return null;
	if (!allowedBrowserOrigins().includes(origin)) return null;
	return {
		'Access-Control-Allow-Origin': origin,
		'Access-Control-Allow-Credentials': 'true',
		'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
		'Access-Control-Allow-Headers': 'Content-Type',
		Vary: 'Origin'
	};
}
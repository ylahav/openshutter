import type { Handle } from '@sveltejs/kit/hooks';
import { AUTH_JWT_SECRET } from '$app/env/private';
import { jwtVerify } from 'jose';
import { resolveSiteContext } from '$lib/server/site-context';
import { ownerCanAccessAdminPath } from '$lib/server/admin-access';
import { TFJS_WASM_PUBLIC_DIR, tfjsWasmFilename } from '$lib/utils/tfjs-wasm-asset';
import { authCookieDeleteOptions } from '$lib/server/auth-cookie';
import { isUploadApiPath, uploadApiCorsHeaders } from '$lib/server/upload-origin-cors';

// Simple static JWT secret - matches backend
// Frontend only uses this for UI state (showing user info)
// Backend handles all authentication enforcement
function getJWTSecret(): Uint8Array {
	const baseSecret = AUTH_JWT_SECRET;
	if (!baseSecret) {
		throw new Error('AUTH_JWT_SECRET environment variable must be set');
	}
	return new TextEncoder().encode(baseSecret);
}

export const handle: Handle = async ({ event, resolve }) => {
	const path = event.url.pathname;

	if (isUploadApiPath(path)) {
		const cors = uploadApiCorsHeaders(event.request);
		if (event.request.method === 'OPTIONS' && cors) {
			return new Response(null, { status: 204, headers: cors });
		}
	}

	// TFJS wasm locateFile uses the current page URL, so photo-edit and album
	// face-review request `/admin/.../tfjs-backend-wasm-simd.wasm`. Send that to
	// the static dir *before* the /admin auth gate (otherwise it 404s as a missing
	// admin page).
	const wasmFile = tfjsWasmFilename(path);
	if (wasmFile && !path.startsWith(`${TFJS_WASM_PUBLIC_DIR}/`)) {
		return Response.redirect(new URL(`${TFJS_WASM_PUBLIC_DIR}/${wasmFile}`, event.url), 302);
	}

	// Face-api weights live in static/models. adapter-node's sirv serves them
	// *before* this hook. If a request still reaches here the file is missing —
	// return a non-HTML 404 so TFJS rejects instead of hanging on the app shell
	// (or on a force-password-change redirect). Also skip site-context so a
	// missing model cannot block on MongoDB.
	if (path.startsWith('/models/')) {
		return new Response('Not found', {
			status: 404,
			headers: { 'content-type': 'text/plain; charset=utf-8' }
		});
	}

	// Default anonymous user - this is just for UI state
	// Backend handles all authentication enforcement
	event.locals.user = null;
	event.locals.siteContext = { type: 'global' };

	const token = event.cookies.get('auth_token');
	
	if (token) {
		try {
			// Verify token for UI state only - backend handles auth enforcement
			const { payload } = await jwtVerify(token, getJWTSecret());
			event.locals.user = {
				id: String(payload.sub),
				email: String(payload.email),
				name: String(payload.name),
				role: (payload.role as 'admin' | 'owner' | 'guest') ?? 'owner',
				forcePasswordChange: Boolean(payload.forcePasswordChange)
			};
		} catch {
			// Invalid/expired token - clear it
			// Don't log errors here - backend will handle authentication
			event.cookies.delete('auth_token', authCookieDeleteOptions());
		}
	}

	event.locals.siteContext = await resolveSiteContext(event.cookies, event.request);

	// Force password change: authenticated user with forcePasswordChange must go to change-password page first
	const isPageRequest = !path.startsWith('/api/') && !path.startsWith('/_');
	if (event.locals.user?.forcePasswordChange && isPageRequest && path !== '/auth/change-password-required' && path !== '/login') {
		const redirectUrl = new URL('/auth/change-password-required', event.url);
		redirectUrl.searchParams.set('redirect', path);
		return Response.redirect(redirectUrl, 303);
	}

	// For page routes, still check authentication (backend handles API routes)
	if (path.startsWith('/admin') && !path.startsWith('/api/')) {
		const sc = event.locals.siteContext;
		if (sc.type === 'owner-site' && event.locals.user) {
			if (event.locals.user.role === 'admin') {
				return Response.redirect(new URL('/', event.url), 303);
			}
			if (event.locals.user.role === 'owner' && event.locals.user.id !== sc.ownerId) {
				event.cookies.delete('auth_token', authCookieDeleteOptions());
				event.locals.user = null;
				return Response.redirect(new URL('/login?wrongSite=1', event.url), 303);
			}
		}
		if (!event.locals.user) {
			return Response.redirect(new URL('/login?redirect=' + encodeURIComponent(path), event.url), 303);
		}
		if (event.locals.user.role === 'owner' && !ownerCanAccessAdminPath(path)) {
			// Authenticated Editor hitting an admin-only route: bounce to the admin home, not login.
			return Response.redirect(new URL('/admin', event.url), 303);
		}
		if (event.locals.user.role !== 'admin' && event.locals.user.role !== 'owner') {
			return Response.redirect(new URL('/login?redirect=' + encodeURIComponent(path), event.url), 303);
		}
	}

	// Legacy /owner/* URLs — the whole /owner section has been folded into /admin.
	// Map each known path to its /admin counterpart; unknown paths fall through to /admin.
	if (path.startsWith('/owner') && !path.startsWith('/api/')) {
		const suffix = path.slice('/owner'.length); // '' | '/albums' | '/profile' | …
		let dest = '/admin';
		if (suffix === '' || suffix === '/') dest = '/admin';
		else if (suffix.startsWith('/albums')) dest = '/admin' + suffix;
		else if (suffix.startsWith('/photos')) dest = '/admin' + suffix;
		else if (suffix === '/analytics') dest = '/admin/analytics';
		else if (suffix === '/storage') dest = '/admin/storage';
		else if (suffix === '/blog') dest = '/admin/blogs';
		else if (suffix === '/blog/new') dest = '/admin/blog-articles/new';
		else if (suffix === '/profile') dest = '/admin/profile';
		else if (suffix === '/site-settings') dest = '/admin/site-settings';
		else if (suffix === '/theme') dest = '/admin/theme';
		return Response.redirect(new URL(dest + event.url.search, event.url), 303);
	}

	// Member area: for users with role "guest" (displayed as "Viewer") – portfolio & change password
	if (path.startsWith('/member') && !path.startsWith('/api/')) {
		if (!event.locals.user) {
			return Response.redirect(new URL('/login?redirect=' + encodeURIComponent(path), event.url), 303);
		}
		if (event.locals.user.role !== 'guest' && event.locals.user.role !== 'admin') {
			// Owners (Editor) and non-members go to the admin dashboard
			return Response.redirect(new URL('/admin', event.url), 303);
		}
	}

	const response = await resolve(event);

	if (isUploadApiPath(path)) {
		const cors = uploadApiCorsHeaders(event.request);
		if (cors) {
			for (const [key, value] of Object.entries(cors)) {
				response.headers.set(key, value);
			}
		}
	}

	return response;
};

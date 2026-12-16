import type { Cookies } from '@sveltejs/kit';

const AUTH_COOKIE_NAME = 'auth_token';

function cookieDomain(): string | undefined {
	const domain = process.env.AUTH_COOKIE_DOMAIN?.trim();
	return domain || undefined;
}

/** Options for `auth_token` — set AUTH_COOKIE_DOMAIN when using PUBLIC_UPLOAD_ORIGIN on a sibling host. */
export function authCookieSetOptions(maxAge: number): Parameters<Cookies['set']>[2] {
	const domain = cookieDomain();
	return {
		httpOnly: true,
		secure: true,
		path: '/',
		maxAge,
		sameSite: 'lax',
		...(domain ? { domain } : {})
	};
}

export function authCookieDeleteOptions(): Parameters<Cookies['delete']>[1] {
	const domain = cookieDomain();
	return {
		path: '/',
		...(domain ? { domain } : {})
	};
}

export { AUTH_COOKIE_NAME };
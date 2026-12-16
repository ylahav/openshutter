import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authCookieDeleteOptions } from '$lib/server/auth-cookie';

export const POST: RequestHandler = async ({ cookies }) => {
	cookies.delete('auth_token', authCookieDeleteOptions());
	return json({ success: true });
};


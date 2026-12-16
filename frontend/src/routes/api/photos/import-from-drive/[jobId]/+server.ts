import { json } from '@sveltejs/kit';
import { BACKEND_URL } from '$app/env/private';
import type { RequestHandler } from './$types';
import { logger } from '$lib/utils/logger';
import { parseError } from '$lib/utils/errorHandler';
import { requireAdminOrOwner } from '$lib/server/admin-access';

const API_BASE = `${BACKEND_URL}/api`;

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
	try {
		const denied = requireAdminOrOwner(locals);
		if (denied) return denied;

		const authToken = cookies.get('auth_token');
		const headers: HeadersInit = {};
		if (authToken) {
			headers['Authorization'] = `Bearer ${authToken}`;
			headers['Cookie'] = `auth_token=${authToken}`;
		}

		const backendResponse = await fetch(
			`${API_BASE}/photos/import-from-drive/${encodeURIComponent(params.jobId)}`,
			{ headers },
		);
		const data = await backendResponse.json().catch(() => ({
			error: `Backend returned ${backendResponse.status}: ${backendResponse.statusText}`,
		}));
		return json(data, { status: backendResponse.status });
	} catch (error) {
		logger.error('[Photo Import From Drive] status proxy error:', error);
		const parsed = parseError(error);
		return json(
			{ success: false, error: parsed.userMessage || parsed.message },
			{ status: parsed.status || 500 },
		);
	}
};

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backendGet, parseBackendResponse } from '$lib/utils/backend-api';
import { logger } from '$lib/utils/logger';
import { parseError } from '$lib/utils/errorHandler';
import { requireAdminOrOwner } from '$lib/server/admin-access';

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
	try {
		const denied = requireAdminOrOwner(locals);
		if (denied) return denied;
		const { albumId } = await params;
		if (!albumId) return json({ success: false, error: 'Album is required' }, { status: 400 });
		const response = await backendGet(`/admin/photos/describe/album/${albumId}`, { cookies });
		// parseBackendResponse already unwraps { success, data } to the job itself.
		const result = await parseBackendResponse<any>(response);
		const job =
			result && typeof result === 'object' && typeof result.jobId === 'string'
				? result
				: result?.data ?? null;
		return json({ success: true, data: job });
	} catch (error) {
		logger.error('Describe album status error:', error);
		const parsed = parseError(error);
		return json(
			{ success: false, error: parsed.userMessage || 'Could not read the describe job' },
			{ status: parsed.status || 500 },
		);
	}
};

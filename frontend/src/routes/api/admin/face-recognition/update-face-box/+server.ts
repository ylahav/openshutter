import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backendPost, parseBackendResponse } from '$lib/utils/backend-api';
import { logger } from '$lib/utils/logger';
import { parseError } from '$lib/utils/errorHandler';
import { isAdminOrOwner } from '$lib/server/admin-access';

/**
 * POST /api/admin/face-recognition/update-face-box
 * Persist a resized face rectangle.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	try {
		if (!isAdminOrOwner(locals.user)) {
			return json({ success: false, error: 'Forbidden' }, { status: 403 });
		}

		const body = await request.json();
		const response = await backendPost('/admin/face-recognition/update-face-box', body, { cookies });
		const result = await parseBackendResponse<any>(response);

		return json({
			success: true,
			data: result.data || result,
		});
	} catch (error) {
		logger.error('Update face box error:', error);
		const parsed = parseError(error);
		return json(
			{
				success: false,
				error: parsed.userMessage || 'Failed to update face box',
			},
			{ status: parsed.status || 500 },
		);
	}
};

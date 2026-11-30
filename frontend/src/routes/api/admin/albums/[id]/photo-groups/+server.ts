import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backendPut, parseBackendResponse } from '$lib/utils/backend-api';
import { logger } from '$lib/utils/logger';
import { parseError } from '$lib/utils/errorHandler';
import { requireAdminOrOwner } from '$lib/server/admin-access';

export const PUT: RequestHandler = async ({ params, request, locals, cookies }) => {
	try {
		const denied = requireAdminOrOwner(locals);
		if (denied) return denied;

		const { id } = await params;
		const body = await request.json();
		const response = await backendPut(`/admin/albums/${id}/photo-groups`, body, { cookies });
		const result = await parseBackendResponse(response);

		return json({
			success: true,
			data: result && typeof result === 'object' && 'data' in result ? (result as { data: unknown }).data : result
		});
	} catch (error) {
		logger.error('Update album photo groups error:', error);
		const parsed = parseError(error);
		return json(
			{
				success: false,
				error: parsed.userMessage || 'Failed to update photo groups'
			},
			{ status: parsed.status || 500 }
		);
	}
};

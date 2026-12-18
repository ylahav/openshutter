import { defineEnvVars } from '@sveltejs/kit/env';
import { building } from '$app/env';

export const variables = defineEnvVars({
	AUTH_JWT_SECRET: {
		description: 'JWT secret shared with the NestJS backend. Required at runtime.',
		schema: (value: string | undefined) => {
			if (value) return value;
			if (building) return '';
			throw new Error('AUTH_JWT_SECRET environment variable must be set');
		}
	},
	BACKEND_URL: {
		description: 'NestJS API origin used by SvelteKit server-side fetches.',
		schema: (value: string | undefined) => value || 'http://localhost:5000'
	},
	PUBLIC_UPLOAD_ORIGIN: {
		public: true,
		description:
			'Optional direct upload host (DNS-only) so buffered upload API calls skip Cloudflare. Empty = same origin.',
		schema: (value: string | undefined) => value ?? ''
	}
});

import tailwindcss from '@tailwindcss/vite'
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import path from 'path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// `__dirname` is a CJS global that Vite only shims when bundling the config.
// Derive it from import.meta.url so `configLoader: 'native'` works too.
const dirname = path.dirname(fileURLToPath(import.meta.url));

/** Copy TFJS WASM binaries into static/ so face-api can load them at /models/tfjs-wasm/. */
function copyTfjsWasmPlugin() {
	const destDir = path.join(dirname, 'static/models/tfjs-wasm');
	const copy = () => {
		const require = createRequire(import.meta.url);
		let srcDir: string | null = null;
		try {
			srcDir = path.join(path.dirname(require.resolve('@tensorflow/tfjs-backend-wasm/package.json')), 'dist');
		} catch {
			const pnpmDir = path.join(dirname, 'node_modules/.pnpm');
			if (fs.existsSync(pnpmDir)) {
				for (const name of fs.readdirSync(pnpmDir)) {
					if (!name.startsWith('@tensorflow+tfjs-backend-wasm@')) continue;
					const dist = path.join(pnpmDir, name, 'node_modules/@tensorflow/tfjs-backend-wasm/dist');
					if (fs.existsSync(dist)) {
						srcDir = dist;
						break;
					}
				}
			}
		}
		if (!srcDir || !fs.existsSync(srcDir)) {
			console.warn('[copy-tfjs-wasm] @tensorflow/tfjs-backend-wasm dist not found');
			return;
		}
		fs.mkdirSync(destDir, { recursive: true });
		for (const f of fs.readdirSync(srcDir)) {
			if (f.endsWith('.wasm')) {
				fs.copyFileSync(path.join(srcDir, f), path.join(destDir, f));
			}
		}
	};
	return {
		name: 'copy-tfjs-wasm',
		buildStart: copy,
		configureServer: copy,
	};
}

// Get configuration from environment variables (for development)
// These are only used during development - production uses adapter-node
// If you see "http proxy error: ECONNREFUSED" for /api, start the backend (e.g. pnpm dev from repo root).
const DEV_PORT = parseInt(process.env.PORT || process.env.VITE_PORT || '4000', 10);
const BACKEND_PORT = parseInt(process.env.BACKEND_PORT || '5000', 10);
const BACKEND_URL = process.env.BACKEND_URL || `http://localhost:${BACKEND_PORT}`;

export default defineConfig({
	plugins: [
		copyTfjsWasmPlugin(),
		tailwindcss(),
		sveltekit(),
	],
	build: {
		chunkSizeWarningLimit: 500,
		rollupOptions: {
			output: {
				manualChunks(id: string) {
					if (id.includes('@tiptap/')) return 'vendor-tiptap';
					if (id.includes('chart.js')) return 'vendor-chart';
					if (id.includes('@skeletonlabs/skeleton')) return 'vendor-skeleton';
					if (id.includes('/marked/') || id.includes('/marked@')) return 'vendor-marked';
				},
			},
		},
	},
	server: {
		port: DEV_PORT,
		fs: {
			// Allow serving files from the project root (for pnpm workspace)
			allow: [
				'..',
				path.resolve(dirname, '..'),
			],
		},
		proxy: {
			// Proxy API requests to backend, but exclude routes handled by SvelteKit
			// Use BACKEND_URL environment variable if set, otherwise construct from BACKEND_PORT
			'/api': {
				target: BACKEND_URL,
				changeOrigin: true,
				// Forward original Host so backend can resolve owner domains (e.g. sara.localhost:4000)
				configure: (proxy) => {
					proxy.on('proxyReq', (proxyReq, req) => {
						const host = req.headers.host;
						if (host) proxyReq.setHeader('X-Forwarded-Host', host);
					});
				},
				// Don't proxy routes that have SvelteKit handlers
				bypass: (req) => {
					// Let SvelteKit handle these routes
					const url = req.url || '';
					const pathOnly = url.split('?')[0] || url;
					const method = req.method || 'GET';

					if (
						url.startsWith('/api/auth/login') ||
						url.startsWith('/api/auth/google/') ||
						pathOnly === '/api/admin/storage' ||
						pathOnly.startsWith('/api/admin/storage/') ||
						url.startsWith('/api/admin/storage-options') ||
						url.startsWith('/api/admin/translations') ||
						url.startsWith('/api/owner/storage-options') ||
						(url.startsWith('/api/albums') && method === 'POST') ||
						url.startsWith('/api/albums/hierarchy') ||
						url.startsWith('/api/storage/wasabi/test') ||
						url.startsWith('/api/storage/backblaze/test') ||
						url.startsWith('/api/storage/google-drive/test')
					) {
						return req.url;
					}
					// Proxy everything else to backend
					return null;
				},
			},
		},
	},
	preview: {
		port: DEV_PORT,
		host: true, // Allow all hosts, or specify allowed hosts
		// Alternatively, specify allowed hosts explicitly:
		// allowedHosts: [
		// 	'demo.openshutter.org',
		// 	'localhost',
		// 	'127.0.0.1'
		// ]
	},
	css: {
		postcss: './postcss.config.js',
	},
	test: {
		environment: 'jsdom',
		include: ['src/**/*.test.ts'],
		setupFiles: ['src/test/setup.ts'],
	},
});

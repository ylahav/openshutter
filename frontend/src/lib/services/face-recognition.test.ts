import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertJsonManifest, selectTfBackend, withTimeout } from './face-recognition';

function jsonResponse(body: string, status = 200, contentType = 'application/json') {
	return {
		ok: status >= 200 && status < 300,
		status,
		headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
		text: async () => body
	};
}

describe('assertJsonManifest', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('accepts a JSON array manifest', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(jsonResponse('[{"paths":["tiny_face_detector_model.bin"]}]'))
		);
		await expect(assertJsonManifest('/models/face-api/x.json')).resolves.toBeUndefined();
	});

	it('rejects HTTP errors', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse('Not found', 404, 'text/plain')));
		await expect(assertJsonManifest('/models/face-api/x.json')).rejects.toThrow(/HTTP 404/);
	});

	it('rejects an HTML 200 (SPA/CDN fallback that hangs TFJS)', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(
				jsonResponse('<!DOCTYPE html><html><body>app</body></html>', 200, 'text/html; charset=utf-8')
			)
		);
		await expect(assertJsonManifest('/models/face-api/x.json')).rejects.toThrow(/HTML instead of JSON/);
	});

	it('rejects HTML even when Content-Type is missing', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(jsonResponse('<html>challenge</html>', 200, ''))
		);
		await expect(assertJsonManifest('/models/face-api/x.json')).rejects.toThrow(/HTML instead of JSON/);
	});

	it('rejects non-JSON bodies', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse('not-json', 200, 'text/plain')));
		await expect(assertJsonManifest('/models/face-api/x.json')).rejects.toThrow(/not valid JSON/);
	});
});

describe('withTimeout', () => {
	it('resolves when the promise wins', async () => {
		await expect(withTimeout(Promise.resolve('ok'), 50, 'test')).resolves.toBe('ok');
	});

	it('rejects when the promise never settles', async () => {
		await expect(withTimeout(new Promise(() => {}), 20, 'Face recognition model load')).rejects.toThrow(
			/timed out after 0.02s/
		);
	});
});

describe('selectTfBackend', () => {
	it('points wasm at /models/tfjs-wasm/ before setBackend', async () => {
		const tf = {
			setWasmPaths: vi.fn(),
			setBackend: vi.fn().mockResolvedValue(true),
			ready: vi.fn().mockResolvedValue(undefined),
			getBackend: vi.fn().mockReturnValue('wasm')
		};
		await selectTfBackend(tf, { hasWebGl: false });
		expect(tf.setWasmPaths).toHaveBeenCalledWith('/models/tfjs-wasm/');
		expect(tf.setBackend.mock.calls[0][0]).toBe('wasm');
	});

	it('uses webgl when the GPU context exists and setBackend succeeds', async () => {
		const tf = {
			setWasmPaths: vi.fn(),
			setBackend: vi.fn().mockResolvedValue(true),
			ready: vi.fn().mockResolvedValue(undefined),
			getBackend: vi.fn().mockReturnValue('webgl')
		};
		await expect(selectTfBackend(tf, { hasWebGl: true })).resolves.toBe('webgl');
		expect(tf.setBackend).toHaveBeenCalledWith('webgl');
		expect(tf.setBackend).not.toHaveBeenCalledWith('cpu');
		expect(tf.ready).toHaveBeenCalledOnce();
	});

	it('skips webgl and falls back to cpu when wasm also fails', async () => {
		const tf = {
			setWasmPaths: vi.fn(),
			setBackend: vi.fn(async (name: string) => name === 'cpu'),
			ready: vi.fn().mockResolvedValue(undefined),
			getBackend: vi.fn().mockReturnValue('cpu')
		};
		await expect(selectTfBackend(tf, { hasWebGl: false })).resolves.toBe('cpu');
		expect(tf.setBackend.mock.calls.map((c) => c[0])).toEqual(['wasm', 'cpu']);
	});

	it('throws when no backend starts', async () => {
		const tf = {
			setWasmPaths: vi.fn(),
			setBackend: vi.fn().mockResolvedValue(false),
			ready: vi.fn(),
			getBackend: vi.fn()
		};
		await expect(selectTfBackend(tf, { hasWebGl: false })).rejects.toThrow(/could not start/);
	});
});

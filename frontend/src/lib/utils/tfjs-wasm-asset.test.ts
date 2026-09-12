import { describe, expect, it } from 'vitest';
import { TFJS_WASM_PUBLIC_DIR, tfjsWasmFilename } from './tfjs-wasm-asset';

describe('tfjsWasmFilename', () => {
	it('extracts the sidecar wasm name from an album-page relative URL', () => {
		expect(
			tfjsWasmFilename('/admin/albums/6aa3fbaad8a222b288c83a87/tfjs-backend-wasm-simd.wasm')
		).toBe('tfjs-backend-wasm-simd.wasm');
	});

	it('accepts the threaded and non-simd variants', () => {
		expect(tfjsWasmFilename('/tfjs-backend-wasm.wasm')).toBe('tfjs-backend-wasm.wasm');
		expect(tfjsWasmFilename('/x/tfjs-backend-wasm-threaded-simd.wasm')).toBe(
			'tfjs-backend-wasm-threaded-simd.wasm'
		);
	});

	it('ignores unrelated paths', () => {
		expect(tfjsWasmFilename('/admin/photos/abc')).toBeNull();
		expect(tfjsWasmFilename('/models/face-api/tiny_face_detector/tiny_face_detector_model.bin')).toBeNull();
	});

	it('public dir is an absolute URL path', () => {
		expect(TFJS_WASM_PUBLIC_DIR).toBe('/models/tfjs-wasm');
	});
});

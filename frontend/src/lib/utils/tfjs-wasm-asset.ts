/** Public dir where Vite copies TFJS WASM binaries (see vite.config.ts copy plugin). */
export const TFJS_WASM_PUBLIC_DIR = '/models/tfjs-wasm'

/**
 * TFJS wasm locateFile falls back to the current page URL, so admin pages
 * request `/admin/photos/:id/tfjs-backend-wasm-simd.wasm` (or `/admin/albums/:id/...`).
 * Return the basename when the path is one of those binaries so hooks can redirect
 * to the static dir.
 */
export function tfjsWasmFilename(pathname: string): string | null {
	const name = pathname.split('/').pop() ?? ''
	if (!/^tfjs-backend-wasm[\w.-]*\.wasm$/.test(name)) return null
	return name
}

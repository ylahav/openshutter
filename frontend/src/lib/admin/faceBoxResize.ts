/** Geometry for dragging a face-box border to resize it. */

export type FaceBox = { x: number; y: number; width: number; height: number }

export type BoxEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

export const FACE_BOX_EDGE_TOLERANCE_PX = 8
export const FACE_BOX_MIN_SIZE = 16
/** Keep a dragged box large enough to grab again (source px ≈ this many CSS px). */
export const FACE_BOX_MIN_DISPLAY_PX = 32

export function minSourceSizeForScale(
	scale: number,
	minDisplayPx: number = FACE_BOX_MIN_DISPLAY_PX,
	minSourcePx: number = FACE_BOX_MIN_SIZE,
): number {
	if (!(scale > 0) || !Number.isFinite(scale)) return minSourcePx
	return Math.max(minSourcePx, minDisplayPx / scale)
}

export function cursorForEdge(edge: BoxEdge): string {
	switch (edge) {
		case 'n':
		case 's':
			return 'ns-resize'
		case 'e':
		case 'w':
			return 'ew-resize'
		case 'ne':
		case 'sw':
			return 'nesw-resize'
		case 'nw':
		case 'se':
			return 'nwse-resize'
	}
}

function near(a: number, b: number, tolerance: number): boolean {
	return Math.abs(a - b) <= tolerance
}

/**
 * Hit-test a point (same coordinate space as `box`) against the box border.
 * Corners win over edges. Interior (away from the border) returns null.
 */
export function hitTestBoxEdge(
	px: number,
	py: number,
	box: FaceBox,
	tolerance: number = FACE_BOX_EDGE_TOLERANCE_PX,
): BoxEdge | null {
	const left = box.x
	const right = box.x + box.width
	const top = box.y
	const bottom = box.y + box.height
	const inX = px >= left - tolerance && px <= right + tolerance
	const inY = py >= top - tolerance && py <= bottom + tolerance
	if (!inX || !inY) return null

	let nearL = near(px, left, tolerance)
	let nearR = near(px, right, tolerance)
	let nearT = near(py, top, tolerance)
	let nearB = near(py, bottom, tolerance)

	// A collapsed box is inside every edge's tolerance; pick the closer side
	// so the user can drag it open again.
	if (nearL && nearR) {
		if (Math.abs(px - left) <= Math.abs(px - right)) nearR = false
		else nearL = false
	}
	if (nearT && nearB) {
		if (Math.abs(py - top) <= Math.abs(py - bottom)) nearB = false
		else nearT = false
	}

	if (nearT && nearL) return 'nw'
	if (nearT && nearR) return 'ne'
	if (nearB && nearL) return 'sw'
	if (nearB && nearR) return 'se'
	if (nearT) return 'n'
	if (nearB) return 's'
	if (nearL) return 'w'
	if (nearR) return 'e'
	return null
}

/** Top-most box (last in the array) whose border contains the point. */
export function hitTestFacesEdge(
	px: number,
	py: number,
	boxes: FaceBox[],
	tolerance: number = FACE_BOX_EDGE_TOLERANCE_PX,
): { faceIndex: number; edge: BoxEdge } | null {
	for (let i = boxes.length - 1; i >= 0; i--) {
		const edge = hitTestBoxEdge(px, py, boxes[i], tolerance)
		if (edge) return { faceIndex: i, edge }
	}
	return null
}

function clamp(n: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, n))
}

/**
 * Move one edge (or a corner) by `dx`/`dy`. Left/right edges ignore `dy`;
 * top/bottom ignore `dx`. Result stays inside `bounds` with at least `minSize`.
 */
export function resizeBoxByEdge(
	box: FaceBox,
	edge: BoxEdge,
	dx: number,
	dy: number,
	minSize: number = FACE_BOX_MIN_SIZE,
	bounds: { width: number; height: number } = { width: Infinity, height: Infinity },
	minHeight: number = minSize,
): FaceBox {
	const moveN = edge === 'n' || edge === 'ne' || edge === 'nw'
	const moveS = edge === 's' || edge === 'se' || edge === 'sw'
	const moveW = edge === 'w' || edge === 'nw' || edge === 'sw'
	const moveE = edge === 'e' || edge === 'ne' || edge === 'se'

	let left = box.x
	let top = box.y
	let right = box.x + box.width
	let bottom = box.y + box.height

	if (moveN) top += dy
	if (moveS) bottom += dy
	if (moveW) left += dx
	if (moveE) right += dx

	const maxRight = Number.isFinite(bounds.width) ? bounds.width : right + Math.abs(dx) + minSize
	const maxBottom = Number.isFinite(bounds.height) ? bounds.height : bottom + Math.abs(dy) + minSize

	if (moveW) left = clamp(left, 0, right - minSize)
	if (moveE) right = clamp(right, left + minSize, maxRight)
	if (moveN) top = clamp(top, 0, bottom - minHeight)
	if (moveS) bottom = clamp(bottom, top + minHeight, maxBottom)

	return {
		x: left,
		y: top,
		width: right - left,
		height: bottom - top,
	}
}

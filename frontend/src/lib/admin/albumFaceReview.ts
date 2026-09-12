/**
 * Helpers for the album-level face review wizard.
 * Detection itself stays in the browser (FaceRecognitionService); this module
 * is the pure/queue logic plus the rotated-canvas helper used before detect.
 */

export const FACE_REVIEW_MATCH_THRESHOLD = 0.6
export const FACE_REVIEW_DETECT_TIMEOUT_MS = 60_000

export type AlbumFacePhoto = {
	_id: string
	filename: string
	title?: string | { en?: string; he?: string }
	url?: string
	rotation?: number
	processingStatus?: 'pending' | 'processing' | 'ready' | 'failed'
	storage?: {
		provider?: string
		url?: string
		path?: string
		thumbnailPath?: string
		thumbnails?: Record<string, string>
	}
}

export type ReviewFace = {
	box: { x: number; y: number; width: number; height: number }
	matchedPersonId?: string | null
	confidence?: number | null
	confirmed?: boolean
}

export type FaceMatchResult = {
	faceIndex: number
	personId?: string | null
	confidence?: number | null
}

export type ScanPhotoResult = {
	photo: AlbumFacePhoto
	faces: ReviewFace[]
	error?: string
}

export function isPhotoReadyForFaceScan(photo: {
	processingStatus?: string
}): boolean {
	return photo.processingStatus !== 'pending' && photo.processingStatus !== 'processing'
}

export function photosReadyForFaceScan<T extends { processingStatus?: string }>(
	photos: T[],
): T[] {
	return photos.filter(isPhotoReadyForFaceScan)
}

export function hasDisplayRotation(rotation?: number): boolean {
	return rotation === 90 || rotation === -90 || rotation === 180
}

export function rotatedCanvasSize(
	width: number,
	height: number,
	rot: number,
): { width: number; height: number } {
	const is90 = rot === 90 || rot === -90
	return { width: is90 ? height : width, height: is90 ? width : height }
}

export function normalizePersonId(id: string | null | undefined): string | null {
	if (id == null) return null
	const trimmed = String(id).trim()
	return trimmed ? trimmed : null
}

export function applyMatchesToFaces(
	faces: ReviewFace[],
	matches: FaceMatchResult[],
): ReviewFace[] {
	return faces.map((face, index) => {
		const match = matches.find((m) => m.faceIndex === index)
		if (!match) {
			return { ...face, confirmed: false }
		}
		return {
			...face,
			matchedPersonId: normalizePersonId(match.personId),
			confidence: match.confidence ?? null,
			confirmed: false,
		}
	})
}

export function parseMatchPayload(payload: unknown): FaceMatchResult[] {
	if (!payload || typeof payload !== 'object') return []
	const root = payload as Record<string, unknown>
	const inner =
		(root.data && typeof root.data === 'object'
			? (root.data as Record<string, unknown>)
			: root) ?? root
	const matches = inner.matches ?? (inner.data as Record<string, unknown> | undefined)?.matches
	if (!Array.isArray(matches)) return []
	return matches.map((m) => {
		const row = m as FaceMatchResult
		return {
			faceIndex: Number(row.faceIndex) || 0,
			personId: normalizePersonId(row.personId),
			confidence: typeof row.confidence === 'number' ? row.confidence : null,
		}
	})
}

export function reviewQueueFromScan(results: ScanPhotoResult[]): ScanPhotoResult[] {
	return results.filter((r) => !r.error && r.faces.length > 0)
}

export function autoAssignedCount(faces: ReviewFace[]): number {
	return faces.filter((face) => !!normalizePersonId(face.matchedPersonId)).length
}

/** Run browser detect only when this photo has no stored faces yet. */
export function shouldAutoDetectFaces(
	faces: Array<{ matchedPersonId?: string | null }>,
): boolean {
	return faces.length === 0
}

/** Try matching only when every stored face is still unnamed (match overwrites all faces). */
export function shouldAutoMatchFaces(
	faces: Array<{ matchedPersonId?: string | null }>,
): boolean {
	return faces.length > 0 && faces.every((face) => !normalizePersonId(face.matchedPersonId))
}

export function scanSummary(results: ScanPhotoResult[]): {
	scanned: number
	withFaces: number
	noFaces: number
	failed: number
} {
	return {
		scanned: results.length,
		withFaces: results.filter((r) => !r.error && r.faces.length > 0).length,
		noFaces: results.filter((r) => !r.error && r.faces.length === 0).length,
		failed: results.filter((r) => !!r.error).length,
	}
}

export function faceBoxPercentStyle(
	box: { x: number; y: number; width: number; height: number },
	sourceWidth: number,
	sourceHeight: number,
): string {
	if (sourceWidth <= 0 || sourceHeight <= 0) return 'display: none;'
	const left = (box.x / sourceWidth) * 100
	const top = (box.y / sourceHeight) * 100
	const width = (box.width / sourceWidth) * 100
	const height = (box.height / sourceHeight) * 100
	return `left: ${left}%; top: ${top}%; width: ${width}%; height: ${height}%;`
}

/**
 * Offscreen canvas with the image drawn at display rotation so face-api boxes
 * match the preview the wizard shows.
 */
export function createRotatedCanvas(
	img: HTMLImageElement,
	rot: number,
): HTMLCanvasElement {
	const w = img.naturalWidth
	const h = img.naturalHeight
	const size = rotatedCanvasSize(w, h, rot)
	const c = document.createElement('canvas')
	c.width = size.width
	c.height = size.height
	const ctx = c.getContext('2d')
	if (!ctx) return c
	ctx.save()
	if (rot === 90) {
		ctx.translate(c.width, 0)
		ctx.rotate((90 * Math.PI) / 180)
		ctx.drawImage(img, 0, 0, w, h, 0, 0, w, h)
	} else if (rot === -90) {
		ctx.translate(0, c.height)
		ctx.rotate((-90 * Math.PI) / 180)
		ctx.drawImage(img, 0, 0, w, h, 0, 0, w, h)
	} else if (rot === 180) {
		ctx.translate(c.width, c.height)
		ctx.rotate(Math.PI)
		ctx.drawImage(img, 0, 0, w, h, 0, 0, w, h)
	}
	ctx.restore()
	return c
}

export function detectionInput(
	img: HTMLImageElement,
	rotation?: number,
): HTMLImageElement | HTMLCanvasElement {
	if (hasDisplayRotation(rotation)) {
		return createRotatedCanvas(img, rotation!)
	}
	return img
}

export function serializeDetections(
	detections: Array<{
		descriptor: ArrayLike<number>
		box: ReviewFace['box']
		landmarks?: unknown
	}>,
): Array<{ descriptor: number[]; box: ReviewFace['box']; landmarks?: unknown }> {
	return detections.map((d) => ({
		descriptor: Array.from(d.descriptor),
		box: d.box,
		landmarks: d.landmarks,
	}))
}

export function detectionsToReviewFaces(
	detections: Array<{ box: ReviewFace['box'] }>,
): ReviewFace[] {
	return detections.map((d) => ({
		box: d.box,
		matchedPersonId: null,
		confidence: null,
		confirmed: false,
	}))
}

export function loadCrossOriginImage(url: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onload = () => resolve(img)
		img.onerror = () => reject(new Error(`Failed to load image: ${url}`))
		img.src = url
	})
}

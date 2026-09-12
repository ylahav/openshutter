import { describe, expect, it } from 'vitest'
import {
	applyMatchesToFaces,
	autoAssignedCount,
	detectionsToReviewFaces,
	faceBoxPercentStyle,
	hasDisplayRotation,
	isPhotoReadyForFaceScan,
	parseMatchPayload,
	photosReadyForFaceScan,
	reviewQueueFromScan,
	shouldAutoDetectFaces,
	shouldAutoMatchFaces,
	rotatedCanvasSize,
	scanSummary,
	serializeDetections,
	normalizePersonId,
} from './albumFaceReview'

describe('photosReadyForFaceScan', () => {
	it('keeps ready, failed, and legacy docs; drops pending/processing', () => {
		const photos = [
			{ _id: 'a', processingStatus: 'ready' as const },
			{ _id: 'b', processingStatus: 'pending' as const },
			{ _id: 'c', processingStatus: 'processing' as const },
			{ _id: 'd' },
			{ _id: 'e', processingStatus: 'failed' as const },
		]
		expect(photosReadyForFaceScan(photos).map((p) => p._id)).toEqual(['a', 'd', 'e'])
		expect(isPhotoReadyForFaceScan({ processingStatus: 'processing' })).toBe(false)
	})
})

describe('applyMatchesToFaces / parseMatchPayload', () => {
	it('applies person ids and confidence by faceIndex', () => {
		const faces = detectionsToReviewFaces([
			{ box: { x: 0, y: 0, width: 10, height: 10 } },
			{ box: { x: 20, y: 20, width: 10, height: 10 } },
		])
		const next = applyMatchesToFaces(faces, [
			{ faceIndex: 1, personId: 'p1', confidence: 0.72 },
		])
		expect(next[0].matchedPersonId).toBeNull()
		expect(next[1].matchedPersonId).toBe('p1')
		expect(next[1].confidence).toBe(0.72)
		expect(next[1].confirmed).toBe(false)
	})

	it('reads matches from nested API envelopes', () => {
		expect(
			parseMatchPayload({
				success: true,
				data: { matches: [{ faceIndex: 0, personId: 'abc', confidence: 0.5 }] },
			}),
		).toEqual([{ faceIndex: 0, personId: 'abc', confidence: 0.5 }])
	})

	it('treats empty personId as unmatched', () => {
		expect(normalizePersonId('  ')).toBeNull()
		expect(normalizePersonId(null)).toBeNull()
	})
})

describe('shouldAutoDetectFaces / shouldAutoMatchFaces', () => {
	it('auto-detects only when no faces are stored', () => {
		expect(shouldAutoDetectFaces([])).toBe(true)
		expect(
			shouldAutoDetectFaces([{ matchedPersonId: null }, { matchedPersonId: 'p1' }]),
		).toBe(false)
	})

	it('auto-matches only when every stored face is still unnamed', () => {
		expect(shouldAutoMatchFaces([])).toBe(false)
		expect(shouldAutoMatchFaces([{ matchedPersonId: 'p1' }])).toBe(false)
		expect(
			shouldAutoMatchFaces([{ matchedPersonId: 'p1' }, { matchedPersonId: '  ' }]),
		).toBe(false)
		expect(shouldAutoMatchFaces([{ matchedPersonId: null }])).toBe(true)
	})
})

describe('reviewQueueFromScan / scanSummary', () => {
	it('reviews only photos that have faces and were not errors', () => {
		const results = [
			{ photo: { _id: '1', filename: 'a.jpg' }, faces: [{ box: { x: 0, y: 0, width: 1, height: 1 } }] },
			{ photo: { _id: '2', filename: 'b.jpg' }, faces: [] },
			{ photo: { _id: '3', filename: 'c.jpg' }, faces: [], error: 'fail' },
		]
		expect(reviewQueueFromScan(results).map((r) => r.photo._id)).toEqual(['1'])
		expect(scanSummary(results)).toEqual({
			scanned: 3,
			withFaces: 1,
			noFaces: 1,
			failed: 1,
		})
		expect(autoAssignedCount(results[0].faces)).toBe(0)
		expect(
			autoAssignedCount([
				{ box: { x: 0, y: 0, width: 1, height: 1 }, matchedPersonId: 'p1', confidence: 0.8 },
				{ box: { x: 0, y: 0, width: 1, height: 1 } },
			]),
		).toBe(1)
	})
})

describe('faceBoxPercentStyle / rotation', () => {
	it('expresses the box as percentages of the source', () => {
		expect(faceBoxPercentStyle({ x: 50, y: 25, width: 50, height: 25 }, 100, 100)).toBe(
			'left: 50%; top: 25%; width: 50%; height: 25%;',
		)
		expect(faceBoxPercentStyle({ x: 0, y: 0, width: 1, height: 1 }, 0, 10)).toBe('display: none;')
	})

	it('treats 90 / -90 / 180 as display rotations', () => {
		expect(hasDisplayRotation(90)).toBe(true)
		expect(hasDisplayRotation(0)).toBe(false)
		expect(hasDisplayRotation(undefined)).toBe(false)
	})
})

describe('serializeDetections', () => {
	it('copies descriptors into a plain number array', () => {
		const out = serializeDetections([
			{
				descriptor: new Float32Array([1, 2]),
				box: { x: 1, y: 2, width: 3, height: 4 },
				landmarks: { nose: { x: 1, y: 2 } },
			},
		])
		expect(out[0].descriptor).toEqual([1, 2])
		expect(Array.isArray(out[0].descriptor)).toBe(true)
		expect(out[0].box).toEqual({ x: 1, y: 2, width: 3, height: 4 })
	})
})

describe('rotatedCanvasSize', () => {
	it('swaps width/height for 90° rotation', () => {
		expect(rotatedCanvasSize(200, 100, 90)).toEqual({ width: 100, height: 200 })
		expect(rotatedCanvasSize(200, 100, -90)).toEqual({ width: 100, height: 200 })
	})

	it('keeps width/height for 180° rotation', () => {
		expect(rotatedCanvasSize(200, 100, 180)).toEqual({ width: 200, height: 100 })
	})
})

import { describe, expect, it } from 'vitest'
import {
	cursorForEdge,
	hitTestBoxEdge,
	hitTestFacesEdge,
	minSourceSizeForScale,
	resizeBoxByEdge,
} from './faceBoxResize'

const box = { x: 100, y: 80, width: 40, height: 50 }

describe('hitTestBoxEdge', () => {
	it('returns null in the interior and outside', () => {
		expect(hitTestBoxEdge(120, 100, box, 6)).toBeNull()
		expect(hitTestBoxEdge(10, 10, box, 6)).toBeNull()
	})

	it('hits edges and prefers corners', () => {
		expect(hitTestBoxEdge(120, 80, box, 6)).toBe('n')
		expect(hitTestBoxEdge(120, 130, box, 6)).toBe('s')
		expect(hitTestBoxEdge(100, 105, box, 6)).toBe('w')
		expect(hitTestBoxEdge(140, 105, box, 6)).toBe('e')
		expect(hitTestBoxEdge(100, 80, box, 6)).toBe('nw')
		expect(hitTestBoxEdge(140, 80, box, 6)).toBe('ne')
		expect(hitTestBoxEdge(100, 130, box, 6)).toBe('sw')
		expect(hitTestBoxEdge(140, 130, box, 6)).toBe('se')
	})

	it('on a collapsed (line) box, picks the closer edge so it can be opened', () => {
		const line = { x: 100, y: 80, width: 3, height: 50 }
		expect(hitTestBoxEdge(100, 105, line, 8)).toBe('w')
		expect(hitTestBoxEdge(103, 105, line, 8)).toBe('e')
	})
})

describe('hitTestFacesEdge', () => {
	it('picks the top-most overlapping border', () => {
		const boxes = [
			{ x: 0, y: 0, width: 100, height: 100 },
			{ x: 80, y: 80, width: 40, height: 40 },
		]
		expect(hitTestFacesEdge(100, 80, boxes, 6)).toEqual({ faceIndex: 1, edge: 'n' })
	})
})

describe('resizeBoxByEdge', () => {
	it('moves only the grabbed edge', () => {
		expect(resizeBoxByEdge(box, 'n', 20, -10, 16)).toEqual({
			x: 100,
			y: 70,
			width: 40,
			height: 60,
		})
		expect(resizeBoxByEdge(box, 's', 20, 10, 16)).toEqual({
			x: 100,
			y: 80,
			width: 40,
			height: 60,
		})
		expect(resizeBoxByEdge(box, 'w', -10, 20, 16)).toEqual({
			x: 90,
			y: 80,
			width: 50,
			height: 50,
		})
		expect(resizeBoxByEdge(box, 'e', 10, 20, 16)).toEqual({
			x: 100,
			y: 80,
			width: 50,
			height: 50,
		})
	})

	it('moves a corner on both axes and respects min size + bounds', () => {
		expect(resizeBoxByEdge(box, 'se', 10, 10, 16)).toEqual({
			x: 100,
			y: 80,
			width: 50,
			height: 60,
		})
		const tiny = resizeBoxByEdge(box, 'n', 0, 1000, 16)
		expect(tiny.height).toBe(16)
		expect(tiny.y).toBe(box.y + box.height - 16)
		const clamped = resizeBoxByEdge(box, 'e', 10_000, 0, 16, { width: 130, height: 200 })
		expect(clamped.x + clamped.width).toBe(130)
	})
})

describe('minSourceSizeForScale', () => {
	it('keeps the box at least ~32 CSS pixels in source space', () => {
		expect(minSourceSizeForScale(0.2)).toBe(160)
		expect(minSourceSizeForScale(2)).toBe(16)
	})
})

describe('cursorForEdge', () => {
	it('uses axis-aligned cursors on borders', () => {
		expect(cursorForEdge('n')).toBe('ns-resize')
		expect(cursorForEdge('e')).toBe('ew-resize')
		expect(cursorForEdge('nw')).toBe('nwse-resize')
	})
})

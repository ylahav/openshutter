import { describe, expect, it } from 'vitest';
import { photoAspectRatio, photoAspectRatioCss, photoPixelSize } from './justify-rows';

describe('photo aspect helpers', () => {
	it('reads dimensions from the photo document', () => {
		expect(photoPixelSize({ dimensions: { width: 6000, height: 4000 } })).toEqual({
			width: 6000,
			height: 4000,
		});
		expect(photoAspectRatio({ dimensions: { width: 6000, height: 4000 } })).toBe(1.5);
		expect(photoAspectRatioCss({ dimensions: { width: 6000, height: 4000 } })).toBe('6000 / 4000');
	});

	it('swaps size for 90° display rotation', () => {
		expect(photoPixelSize({ dimensions: { width: 6000, height: 4000 }, rotation: 90 })).toEqual({
			width: 4000,
			height: 6000,
		});
	});
});

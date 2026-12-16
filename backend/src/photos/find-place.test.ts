import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { placesFromVision, samplePhotoIds, votePlaces, type PlaceHit } from './find-place.ts';

describe('samplePhotoIds', () => {
	it('keeps a short selection', () => {
		assert.deepEqual(samplePhotoIds(['a', 'b', 'a'], 5), ['a', 'b']);
	});

	it('spreads a long selection across five photos', () => {
		const ids = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
		const sampled = samplePhotoIds(ids, 5);
		assert.equal(sampled.length, 5);
		assert.equal(sampled[0], '0');
		assert.equal(sampled[sampled.length - 1], '9');
	});
});

describe('votePlaces', () => {
	it('prefers the landmark several photos agree on', () => {
		const tower: PlaceHit = { name: 'Eiffel Tower', score: 0.9, latitude: 48.8, longitude: 2.3, source: 'landmark' };
		const web: PlaceHit = { name: 'Paris', score: 0.6, source: 'web' };
		const ranked = votePlaces([[tower, web], [tower], [{ name: 'Paris', score: 0.6, source: 'web' }]]);
		assert.equal(ranked[0]?.name, 'Eiffel Tower');
		assert.equal(ranked[0]?.latitude, 48.8);
		assert.ok(ranked.some((item) => item.name === 'Paris'));
	});

	it('drops generic web labels', () => {
		const ranked = votePlaces([[{ name: 'City', score: 0.6, source: 'web' }]]);
		assert.equal(ranked.length, 0);
	});
});

describe('placesFromVision', () => {
	it('keeps a landmark, a web entity, and a matching page title', () => {
		const hits = placesFromVision({
			landmarkAnnotations: [
				{ description: 'Haeundae Beach', score: 0.8, locations: [{ latLng: { latitude: 35.16, longitude: 129.16 } }] },
			],
			webDetection: {
				webEntities: [
					{ description: 'Haeundae Beach', score: 0.9 },
					{ description: 'Busan', score: 0.1 },
				],
				bestGuessLabels: [{ label: 'beach' }],
				pagesWithMatchingImages: [
					{ pageTitle: 'Haeundae Beach - Wikipedia' },
					{ pageTitle: '10 best beaches in Busan - Tripadvisor' },
				],
			},
		});
		assert.equal(hits.some((hit) => hit.name === 'Haeundae Beach' && hit.source === 'landmark'), true);
		assert.equal(hits.some((hit) => hit.name === 'Haeundae Beach' && hit.source === 'web'), true);
		assert.equal(hits.some((hit) => hit.name === 'Busan'), false);
		assert.equal(hits.some((hit) => hit.name === 'beach'), true);
		assert.equal(hits.some((hit) => hit.name.startsWith('10 best')), false);
	});
});

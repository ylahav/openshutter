import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describePhotoPrompt, matchDescribedPhoto, parseDescribedPhotos } from './describe-photo-text.ts';

describe('describe photos', () => {
	it('asks for a place, a short landmark, and both descriptions', () => {
		const prompt = describePhotoPrompt(['IMG_8058.jpg', 'IMG_8059.jpg']);
		assert.match(prompt, /IMG_8058\.jpg/);
		assert.match(prompt, /description_he/);
		assert.match(prompt, /Place, City, Country/);
	});

	it('reads a batch and drops a coordinate of zero', () => {
		const entries = parseDescribedPhotos(JSON.stringify({
			photos: [
				{
					file: 'folder/IMG_8058.jpg',
					location: 'Ohrid, North Macedonia',
					landmark: 'Pedestrian street',
					description_en: 'A stone street.',
					description_he: 'רחוב אבן.',
					lat: 41.1135,
					lng: 20.8008,
				},
				{
					file: 'IMG_8059.jpg',
					location: 'Lake Ohrid, North Macedonia',
					landmark: 'Pier',
					description_en: 'A pier.',
					description_he: 'מזח.',
					lat: 0,
					lng: 0,
				},
			],
		}));
		assert.equal(entries.length, 2);
		assert.equal(entries[0].file, 'IMG_8058.jpg');
		assert.equal(entries[0].descriptionHe, 'רחוב אבן.');
		assert.deepEqual(entries[0].coordinates, { latitude: 41.1135, longitude: 20.8008 });
		assert.equal(entries[1].coordinates, undefined);
		assert.equal(matchDescribedPhoto('IMG_8058.jpg', entries), 0);
		assert.equal(matchDescribedPhoto('photos/IMG_8059.JPG', entries), 1);
	});
});

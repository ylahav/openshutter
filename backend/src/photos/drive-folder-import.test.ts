import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	isImportableImageFile,
	mimeTypeForImport,
	normalizeStorageFolderPath,
} from './drive-folder-import.ts';
import { indexPhotoLocations, parseLocationName, parsePhotoLocationsJson } from './photo-locations-json.ts';

describe('Drive folder import path', () => {
	it('keeps a path relative to the Drive root', () => {
		assert.equal(normalizeStorageFolderPath('  /2024/italy/ '), '2024/italy');
		assert.equal(normalizeStorageFolderPath('day 1'), 'day 1');
	});

	it('rejects an empty path and parent segments', () => {
		assert.equal(normalizeStorageFolderPath('   '), null);
		assert.equal(normalizeStorageFolderPath('/'), null);
		assert.equal(normalizeStorageFolderPath('../secret'), null);
		assert.equal(normalizeStorageFolderPath('2024/../secret'), null);
	});
});

describe('Drive folder import files', () => {
	it('accepts the same image types as upload and skips thumbnail names', () => {
		assert.equal(isImportableImageFile('IMG_7701.jpg', 'image/jpeg'), true);
		assert.equal(isImportableImageFile('scan.PNG', 'application/octet-stream'), true);
		assert.equal(isImportableImageFile('thumb-IMG_7701.jpg', 'image/jpeg'), false);
		assert.equal(isImportableImageFile('notes.txt', 'text/plain'), false);
		assert.equal(isImportableImageFile('.hidden.jpg', 'image/jpeg'), false);
	});

	it('maps a jpeg mime that Drive sometimes labels image/jpg', () => {
		assert.equal(mimeTypeForImport('IMG.jpg', 'image/jpg'), 'image/jpeg');
		assert.equal(mimeTypeForImport('scan.png', 'application/octet-stream'), 'image/png');
	});
});

describe('locations.json', () => {
	const sample = `[
		{
			"file": "IMG_7515.jpg",
			"location": "Vardar Riverbank Promenade (Kej 13-ti Noemvri), Skopje, North Macedonia",
			"landmark": "Riverside pedestrian promenade looking west along the Vardar River",
			"coordinates": { "lat": 41.9969, "lng": 21.4335 }
		},
		{ "file": "notes.txt" }
	]`;

	it('reads the filename, place, landmark, and coordinates', () => {
		const entries = parsePhotoLocationsJson(sample);
		assert.equal(entries.length, 1);
		assert.equal(entries[0].file, 'IMG_7515.jpg');
		assert.equal(entries[0].landmark, 'Riverside pedestrian promenade looking west along the Vardar River');
		assert.deepEqual(entries[0].coordinates, { latitude: 41.9969, longitude: 21.4335 });
	});

	it('splits a place, city, and country from the location string', () => {
		const parts = parseLocationName(
			'Vardar Riverbank Promenade (Kej 13-ti Noemvri), Skopje, North Macedonia',
		);
		assert.equal(parts.place, 'Vardar Riverbank Promenade (Kej 13-ti Noemvri)');
		assert.equal(parts.city, 'Skopje');
		assert.equal(parts.country, 'North Macedonia');
	});

	it('matches a photo filename without caring about case', () => {
		const byFile = indexPhotoLocations(parsePhotoLocationsJson(sample));
		assert.equal(byFile.get('img_7515.jpg')?.location.includes('Skopje'), true);
		assert.equal(byFile.has('missing.jpg'), false);
	});

	it('reads a day file whose list is named photos', () => {
		const entries = parsePhotoLocationsJson(`{
			"day": 7,
			"title": "Ohrid",
			"summary_en": "A day by the lake.",
			"photos": [
				{
					"file": "IMG_8058.jpg",
					"location": "Ohrid, North Macedonia",
					"landmark": "Pedestrian street",
					"description_en": "Stone-paved street.",
					"description_he": "רחוב.",
					"coordinates": { "lat": 41.1135, "lng": 20.8008 }
				}
			]
		}`);
		assert.equal(entries.length, 1);
		assert.equal(entries[0].file, 'IMG_8058.jpg');
		assert.equal(entries[0].location, 'Ohrid, North Macedonia');
		assert.deepEqual(entries[0].coordinates, { latitude: 41.1135, longitude: 20.8008 });
	});

	it('reads the list when notes follow the JSON array', () => {
		const entries = parsePhotoLocationsJson(`${sample}\n\`\`\`[cite: 80]\n\nWhenever you're ready, we can move on to Day 2!\n`);
		assert.equal(entries.length, 1);
		assert.equal(entries[0].file, 'IMG_7515.jpg');
	});
});

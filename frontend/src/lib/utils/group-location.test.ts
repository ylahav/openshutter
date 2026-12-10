import { describe, expect, it } from 'vitest';
import { sharedGroupLocation, type GroupLocationNode } from './group-location';

const tree: GroupLocationNode[] = [
	{ _id: 'kr', geoLevel: 'country', parentId: null, name: { en: 'South Korea' } },
	{ _id: 'busan-prov', geoLevel: 'state', parentId: 'kr', name: { en: 'Busan' } },
	{ _id: 'gyeonggi', geoLevel: 'state', parentId: 'kr', name: { en: 'Gyeonggi' } },
	{ _id: 'haeundae', geoLevel: 'name', parentId: 'busan-prov', name: { en: 'Haeundae' } },
	{ _id: 'gwangalli', geoLevel: 'name', parentId: 'busan-prov', name: { en: 'Gwangalli' } },
	{ _id: 'seoul', geoLevel: 'city', parentId: 'gyeonggi', name: { en: 'Seoul' } },
	{ _id: 'beach', geoLevel: 'name', parentId: 'kr', name: { en: 'Beach' } },
	{
		_id: 'pin-text',
		geoLevel: 'name',
		parentId: null,
		country: 'France',
		state: 'Ile-de-France',
		name: { en: 'Tower' }
	},
	{ _id: 'fr', geoLevel: 'country', parentId: null, name: { en: 'France' } },
	{ _id: 'idf', geoLevel: 'state', parentId: 'fr', name: { en: 'Ile-de-France' } }
];

describe('shared group location', () => {
	it('uses the place the photos share', () => {
		expect(sharedGroupLocation(['haeundae', 'haeundae'], tree)).toBe('haeundae');
	});

	it('uses the province when the photos only share that', () => {
		expect(sharedGroupLocation(['haeundae', 'gwangalli'], tree)).toBe('busan-prov');
	});

	it('uses the country when the photos are in different provinces', () => {
		expect(sharedGroupLocation(['haeundae', 'seoul'], tree)).toBe('kr');
	});

	it('uses the photo place when no province is defined', () => {
		expect(sharedGroupLocation(['beach'], tree)).toBe('beach');
	});

	it('focuses on the group title when the photos sit in that place', () => {
		expect(sharedGroupLocation(['haeundae', 'gwangalli'], tree, 'Haeundae')).toBe('busan-prov');
		expect(sharedGroupLocation(['haeundae', 'haeundae'], tree, 'Haeundae beach')).toBe('haeundae');
	});

	it('keeps the place the photos confirm when the title names somewhere else', () => {
		expect(sharedGroupLocation(['haeundae'], tree, 'Seoul')).toBe('haeundae');
	});

	it('does not use the title when no photo confirms a location', () => {
		expect(sharedGroupLocation([], tree, 'South Korea')).toBeNull();
	});
});

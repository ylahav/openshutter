import { describe, expect, it } from 'vitest';
import { sharedGroupLocation, type GroupLocationNode } from './group-location';

const tree: GroupLocationNode[] = [
	{ _id: 'kr', geoLevel: 'country', parentId: null },
	{ _id: 'busan', geoLevel: 'city', parentId: 'kr' },
	{ _id: 'haeundae', geoLevel: 'name', parentId: 'busan' },
	{ _id: 'gwangalli', geoLevel: 'name', parentId: 'busan' },
	{ _id: 'seoul', geoLevel: 'city', parentId: 'kr' },
	{ _id: 'fr', geoLevel: 'country', parentId: null }
];

describe('shared group location', () => {
	it('keeps a pin when every photo uses it', () => {
		expect(sharedGroupLocation(['haeundae', 'haeundae'], tree)).toBe('haeundae');
	});

	it('uses the shared city when the pins differ', () => {
		expect(sharedGroupLocation(['haeundae', 'gwangalli'], tree)).toBe('busan');
	});

	it('uses the shared country when the cities differ', () => {
		expect(sharedGroupLocation(['haeundae', 'seoul'], tree)).toBe('kr');
	});

	it('uses the location that appears most when nothing is shared', () => {
		expect(sharedGroupLocation(['haeundae', 'haeundae', 'fr'], tree)).toBe('haeundae');
	});

	it('returns nothing when no photo location is known', () => {
		expect(sharedGroupLocation(['', 'missing'], tree)).toBeNull();
	});
});

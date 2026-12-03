import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hierarchyError, locationWithAncestors, parentChainError } from './location-hierarchy.ts';

describe('location hierarchy', () => {
	it('nests country, state, city, then a name', () => {
		assert.equal(hierarchyError('country', null), null);
		assert.equal(hierarchyError('state', 'country'), null);
		assert.equal(hierarchyError('city', 'state'), null);
		assert.equal(hierarchyError('name', 'city'), null);
		assert.equal(hierarchyError('name', 'state'), null);
		assert.equal(hierarchyError('name', 'country'), null);
	});

	it('rejects a city under a country and a country with a parent', () => {
		assert.match(hierarchyError('city', 'country') ?? '', /state/);
		assert.match(hierarchyError('country', 'state') ?? '', /country/);
		assert.match(hierarchyError('name', null) ?? '', /parent/);
	});

	it('rejects a parent chain that loops through the location itself', () => {
		const byId = new Map<string, { parentId?: string | null }>([
			['paris', { parentId: 'france' }],
			['france', { parentId: 'europe' }],
			['europe', { parentId: null }],
		]);
		assert.equal(parentChainError('lyon', 'france', byId), null);
		assert.match(parentChainError('france', 'paris', byId) ?? '', /itself/);
	});

	it('builds a name path from country through state and city', () => {
		const byId = new Map([
			['france', { _id: 'france', name: { en: 'France' }, parentId: null }],
			['idf', { _id: 'idf', name: { en: 'Île-de-France' }, parentId: 'france' }],
			['paris', { _id: 'paris', name: { en: 'Paris' }, parentId: 'idf' }],
		]);
		const place = locationWithAncestors('paris', byId);
		assert.equal(place?._id, 'paris');
		assert.deepEqual(
			place?.ancestors.map((node) => node._id),
			['france', 'idf'],
		);
	});
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hierarchyError, locationWithAncestors, parentChainError } from './location-hierarchy.ts';

describe('location hierarchy', () => {
	it('lets a country sit under a continent and a place under a city or a country', () => {
		assert.equal(hierarchyError('continent', null), null);
		assert.equal(hierarchyError('country', 'continent'), null);
		assert.equal(hierarchyError('city', 'country'), null);
		assert.equal(hierarchyError('town', 'country'), null);
		assert.equal(hierarchyError('place', 'city'), null);
		assert.equal(hierarchyError('place', 'town'), null);
		assert.equal(hierarchyError('place', 'country'), null);
	});

	it('rejects a city under a continent and a continent with a parent', () => {
		assert.match(hierarchyError('city', 'continent') ?? '', /country/);
		assert.match(hierarchyError('continent', 'country') ?? '', /continent/);
		assert.match(hierarchyError('place', null) ?? '', /parent/);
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

	it('builds a place path from continent through country', () => {
		const byId = new Map([
			['europe', { _id: 'europe', name: { en: 'Europe' }, parentId: null }],
			['france', { _id: 'france', name: { en: 'France' }, parentId: 'europe' }],
			['paris', { _id: 'paris', name: { en: 'Paris' }, parentId: 'france' }],
		]);
		const place = locationWithAncestors('paris', byId);
		assert.equal(place?._id, 'paris');
		assert.deepEqual(
			place?.ancestors.map((node) => node._id),
			['europe', 'france'],
		);
	});
});

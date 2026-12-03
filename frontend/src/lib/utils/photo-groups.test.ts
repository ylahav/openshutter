import { describe, expect, it } from 'vitest';
import {
	assignPhotosToGroup,
	partitionPhotosByGroups,
	removePhotosFromGroups,
	serializeAlbumPhotoGroups,
} from './photo-groups';

describe('photo groups', () => {
	it('serializes and sorts groups by order', () => {
		const groups = serializeAlbumPhotoGroups([
			{ _id: 'b', order: 2, photoIds: ['2'] },
			{ _id: 'a', order: 1, photoIds: ['1'] },
		]);
		expect(groups.map((g) => g._id)).toEqual(['a', 'b']);
	});

	it('assigns each photo to the first group that lists it', () => {
		const photos = [{ _id: '1' }, { _id: '2' }, { _id: '3' }];
		const { groups, ungrouped } = partitionPhotosByGroups(photos, [
			{ _id: 'g1', order: 0, photoIds: ['1', '2'] },
			{ _id: 'g2', order: 1, photoIds: ['2', '3'] },
		]);
		expect(groups[0].photos.map((p) => p._id)).toEqual(['1', '2']);
		expect(groups[1].photos.map((p) => p._id)).toEqual(['3']);
		expect(ungrouped).toEqual([]);
	});

	it('keeps photos that are not in any group', () => {
		const photos = [{ _id: '1' }, { _id: 'x' }];
		const { ungrouped } = partitionPhotosByGroups(photos, [
			{ _id: 'g1', order: 0, photoIds: ['1'] },
		]);
		expect(ungrouped.map((p) => p._id)).toEqual(['x']);
	});

	it('adds selected photos to one group and removes them from others', () => {
		const next = assignPhotosToGroup(
			[
				{ _id: 'g1', order: 0, photoIds: ['1'] },
				{ _id: 'g2', order: 1, photoIds: ['2'] },
			],
			'g2',
			['1', '3'],
		);
		expect(next[0].photoIds).toEqual([]);
		expect(next[1].photoIds).toEqual(['2', '1', '3']);
	});

	it('keeps a leading photo that belongs to the group', () => {
		const groups = serializeAlbumPhotoGroups([
			{ _id: 'g1', order: 0, photoIds: ['1', '2'], leadingPhotoId: '2' },
		]);
		expect(groups[0].leadingPhotoId).toBe('2');
	});

	it('drops a leading photo that is not in the group', () => {
		const groups = serializeAlbumPhotoGroups([
			{ _id: 'g1', order: 0, photoIds: ['1'], leadingPhotoId: '9' },
		]);
		expect(groups[0].leadingPhotoId).toBeNull();
	});

	it('clears the leading photo when that photo leaves the group', () => {
		const next = removePhotosFromGroups(
			[{ _id: 'g1', order: 0, photoIds: ['1', '2'], leadingPhotoId: '2' }],
			['2'],
		);
		expect(next[0].photoIds).toEqual(['1']);
		expect(next[0].leadingPhotoId).toBeNull();
	});

	it('keeps a group location id', () => {
		const groups = serializeAlbumPhotoGroups([
			{ _id: 'g1', order: 0, photoIds: [], locationId: 'abc' },
		]);
		expect(groups[0].locationId).toBe('abc');
	});

	it('removes photos from all groups', () => {
		const next = removePhotosFromGroups(
			[
				{ _id: 'g1', order: 0, photoIds: ['1', '2'] },
				{ _id: 'g2', order: 1, photoIds: ['3'] },
			],
			['2', '3'],
		);
		expect(next[0].photoIds).toEqual(['1']);
		expect(next[1].photoIds).toEqual([]);
	});
});

export type AlbumPhotoGroup = {
	_id: string;
	title?: string | Record<string, string>;
	description?: string | Record<string, string>;
	photoIds?: string[];
	order?: number;
	locationId?: string | null;
	/** A photo in this group, shown on the closed visitor accordion. */
	leadingPhotoId?: string | null;
	/** Visitor payload: the leading photo document, so the accordion can show it before that page loads. */
	leadingPhoto?: Record<string, unknown> | null;
	location?: {
		_id?: string;
		name?: string | Record<string, string>;
		ancestors?: Array<{ _id?: string; name?: string | Record<string, string> }>;
	} | null;
};

export type PartitionedPhotoGroup<T extends { _id?: string }> = {
	group: AlbumPhotoGroup;
	photos: T[];
};

function groupId(value: unknown): string {
	return value == null ? '' : String(value);
}

export function serializeAlbumPhotoGroups(raw: unknown): AlbumPhotoGroup[] {
	if (!Array.isArray(raw)) return [];
	const groups: AlbumPhotoGroup[] = [];
	raw.forEach((item, index) => {
		if (!item || typeof item !== 'object') return;
		const row = item as AlbumPhotoGroup;
		const _id = groupId(row._id);
		if (!_id) return;
		const photoIds = Array.isArray(row.photoIds)
			? row.photoIds.map((id) => groupId(id)).filter(Boolean)
			: [];
		const leadingPhotoId = groupId(row.leadingPhotoId);
		groups.push({
			_id,
			title: row.title ?? {},
			description: row.description ?? {},
			photoIds,
			order: typeof row.order === 'number' ? row.order : index,
			locationId: groupId(row.locationId) || null,
			leadingPhotoId: leadingPhotoId && photoIds.includes(leadingPhotoId) ? leadingPhotoId : null,
			...(row.location && typeof row.location === 'object' ? { location: row.location } : {}),
			...(row.leadingPhoto && typeof row.leadingPhoto === 'object' ? { leadingPhoto: row.leadingPhoto } : {}),
		});
	});
	return groups.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a._id.localeCompare(b._id));
}

/** Split album photos into ordered groups, then leftovers (ungrouped). */
export function partitionPhotosByGroups<T extends { _id?: string }>(
	photos: T[],
	groups: AlbumPhotoGroup[] | unknown,
): { groups: PartitionedPhotoGroup<T>[]; ungrouped: T[] } {
	const list = Array.isArray(photos) ? photos : [];
	const byId = new Map(list.map((p) => [groupId(p._id), p]));
	const used = new Set<string>();
	const parsed = serializeAlbumPhotoGroups(groups);
	const grouped: PartitionedPhotoGroup<T>[] = [];
	for (const group of parsed) {
		const photosInGroup: T[] = [];
		for (const id of group.photoIds ?? []) {
			const photo = byId.get(id);
			if (!photo || used.has(id)) continue;
			used.add(id);
			photosInGroup.push(photo);
		}
		grouped.push({ group, photos: photosInGroup });
	}
	const ungrouped = list.filter((p) => !used.has(groupId(p._id)));
	return { groups: grouped, ungrouped };
}

/** Add photos to one group; they are removed from every other group. */
export function assignPhotosToGroup(
	groups: AlbumPhotoGroup[] | unknown,
	groupIdValue: string,
	photoIds: string[],
): AlbumPhotoGroup[] {
	const target = groupId(groupIdValue);
	const selected = [...new Set(photoIds.map((id) => groupId(id)).filter(Boolean))];
	const parsed = serializeAlbumPhotoGroups(groups);
	if (!target || selected.length === 0) return parsed;
	return parsed.map((g) => {
		if (g._id === target) {
			const merged = [...(g.photoIds ?? [])];
			for (const id of selected) {
				if (!merged.includes(id)) merged.push(id);
			}
			return { ...g, photoIds: merged };
		}
		return { ...g, photoIds: (g.photoIds ?? []).filter((id) => !selected.includes(id)) };
	});
}

/** Drop photos from every group (they become ungrouped). */
export function removePhotosFromGroups(
	groups: AlbumPhotoGroup[] | unknown,
	photoIds: string[],
): AlbumPhotoGroup[] {
	const drop = new Set(photoIds.map((id) => groupId(id)).filter(Boolean));
	const parsed = serializeAlbumPhotoGroups(groups);
	if (drop.size === 0) return parsed;
	return parsed.map((g) => {
		const photoIds = (g.photoIds ?? []).filter((id) => !drop.has(id));
		return {
			...g,
			photoIds,
			leadingPhotoId: g.leadingPhotoId && photoIds.includes(g.leadingPhotoId) ? g.leadingPhotoId : null,
		};
	});
}

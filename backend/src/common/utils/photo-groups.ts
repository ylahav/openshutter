import { Types } from 'mongoose';

export type PhotoGroupRecord = {
	_id: string;
	title: string | Record<string, string>;
	description: string | Record<string, string>;
	photoIds: string[];
	order: number;
	locationId?: string;
	leadingPhotoId?: string;
};

const OBJECT_ID_HEX = /^[a-fA-F0-9]{24}$/;

function asHexId(value: string): string | null {
	const s = value.trim();
	return OBJECT_ID_HEX.test(s) ? s : null;
}

/**
 * BSON/Mongoose ObjectId defines `_id` as a getter that returns itself.
 * Recursing on `_id` therefore overflows the stack — convert via toHexString first.
 */
function idString(value: unknown): string | null {
	if (value == null) return null;
	if (typeof value === 'string') return asHexId(value);
	if (typeof value !== 'object') return null;

	const withHex = value as { toHexString?: unknown };
	if (typeof withHex.toHexString === 'function') {
		try {
			return asHexId(String(withHex.toHexString()));
		} catch {
			return null;
		}
	}

	if (value instanceof Types.ObjectId) {
		return asHexId(value.toString());
	}

	if ('_id' in value) {
		const inner = (value as { _id?: unknown })._id;
		if (inner == null || inner === value) return null;
		if (typeof inner === 'string') return asHexId(inner);
		if (typeof inner === 'object' && inner !== null && typeof (inner as { toHexString?: unknown }).toHexString === 'function') {
			try {
				return asHexId(String((inner as { toHexString: () => string }).toHexString()));
			} catch {
				return null;
			}
		}
		try {
			return asHexId(String(inner));
		} catch {
			return null;
		}
	}

	try {
		return asHexId(String(value));
	} catch {
		return null;
	}
}

function asText(value: unknown): string | Record<string, string> {
	if (typeof value === 'string') return value;
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		const out: Record<string, string> = {};
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			if (typeof v === 'string') out[k] = v;
		}
		return out;
	}
	return {};
}

export function serializePhotoGroups(raw: unknown): PhotoGroupRecord[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.map((item, index) => {
			if (!item || typeof item !== 'object') return null;
			const row = item as Record<string, unknown>;
			const _id = idString(row._id) ?? new Types.ObjectId().toString();
			const photoIds = Array.isArray(row.photoIds)
				? row.photoIds.map((id) => idString(id)).filter((id): id is string => Boolean(id))
				: [];
			const order =
				typeof row.order === 'number' && Number.isFinite(row.order) ? row.order : index;
			const leadingPhotoId = idString(row.leadingPhotoId);
			return {
				_id,
				title: asText(row.title),
				description: asText(row.description),
				photoIds,
				order,
				...(idString(row.locationId) ? { locationId: idString(row.locationId)! } : {}),
				...(leadingPhotoId && photoIds.includes(leadingPhotoId) ? { leadingPhotoId } : {}),
			} satisfies PhotoGroupRecord;
		})
		.filter((g): g is PhotoGroupRecord => g !== null)
		.sort((a, b) => a.order - b.order || a._id.localeCompare(b._id));
}

/**
 * Validates groups for persistence. Each photo may belong to at most one group
 * (first group wins). Photo IDs not in `albumPhotoIds` are dropped.
 */
export function normalizePhotoGroupsForSave(
	raw: unknown,
	albumPhotoIds: Iterable<string>,
): Array<{
	_id: Types.ObjectId;
	title: string | Record<string, string>;
	description: string | Record<string, string>;
	photoIds: Types.ObjectId[];
	order: number;
	locationId?: Types.ObjectId;
	leadingPhotoId?: Types.ObjectId;
}> {
	const allowed = new Set(
		[...albumPhotoIds].map((id) => String(id)).filter((id) => OBJECT_ID_HEX.test(id)),
	);
	const claimed = new Set<string>();
	const groups = serializePhotoGroups(raw);
	return groups.map((group, index) => {
		const photoIds: Types.ObjectId[] = [];
		for (const id of group.photoIds) {
			if (!allowed.has(id) || claimed.has(id)) continue;
			claimed.add(id);
			photoIds.push(new Types.ObjectId(id));
		}
		const leading =
			group.leadingPhotoId && photoIds.some((id) => id.toString() === group.leadingPhotoId)
				? new Types.ObjectId(group.leadingPhotoId)
				: undefined;
		return {
			_id: OBJECT_ID_HEX.test(group._id) ? new Types.ObjectId(group._id) : new Types.ObjectId(),
			title: group.title,
			description: group.description,
			photoIds,
			order: index,
			...(group.locationId && OBJECT_ID_HEX.test(group.locationId)
				? { locationId: new Types.ObjectId(group.locationId) }
				: {}),
			...(leading ? { leadingPhotoId: leading } : {}),
		};
	});
}

export function sortPhotoIdsByGroups(photoIds: string[], groups: PhotoGroupRecord[]): string[] {
	const remaining = new Set(photoIds);
	const ordered: string[] = [];
	for (const group of [...groups].sort((a, b) => a.order - b.order)) {
		for (const id of group.photoIds) {
			if (!remaining.has(id)) continue;
			remaining.delete(id);
			ordered.push(id);
		}
	}
	for (const id of photoIds) {
		if (remaining.has(id)) ordered.push(id);
	}
	return ordered;
}

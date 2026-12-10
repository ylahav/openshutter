export type GroupLocationNode = {
	_id: string;
	parentId?: string | null;
	geoLevel?: string | null;
	country?: string | null;
	state?: string | null;
	name?: unknown;
};

function sameText(a: string, b: string) {
	return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function nameTexts(name: unknown): string[] {
	if (typeof name === 'string') return name.trim() ? [name.trim()] : [];
	if (!name || typeof name !== 'object') return [];
	return Object.values(name as Record<string, unknown>).filter(
		(value): value is string => typeof value === 'string' && !!value.trim()
	);
}

function walk(id: string, byId: Map<string, GroupLocationNode>): GroupLocationNode[] {
	const nodes: GroupLocationNode[] = [];
	const seen = new Set<string>();
	let current: string | null = id;
	while (current && byId.has(current) && !seen.has(current) && nodes.length < 8) {
		seen.add(current);
		const node = byId.get(current);
		if (!node) break;
		nodes.push(node);
		current = node.parentId ? String(node.parentId) : null;
	}
	return nodes.reverse();
}

function areaByName(level: 'country' | 'state', text: string, locations: GroupLocationNode[]): string | null {
	const match = locations.find(
		(location) => location.geoLevel === level && nameTexts(location.name).some((name) => sameText(name, text))
	);
	return match?._id ?? null;
}

function levelId(
	photoLocationId: string,
	level: 'country' | 'state',
	locations: GroupLocationNode[],
	byId: Map<string, GroupLocationNode>
): string | null {
	const node = byId.get(photoLocationId);
	if (!node) return null;
	const fromTree = walk(photoLocationId, byId).find((item) => item.geoLevel === level);
	if (fromTree) return fromTree._id;
	const text = (level === 'state' ? node.state : node.country)?.trim() || '';
	if (!text) return null;
	return areaByName(level, text, locations);
}

/** A limit is set only when every photo that has one agrees. */
function agreed(ids: Array<string | null>): string | null {
	const present = ids.filter((id): id is string => !!id);
	if (present.length === 0) return null;
	return present.every((id) => id === present[0]) ? present[0] : null;
}

function includesName(title: string, name: string): boolean {
	if (name.length < 3) return false;
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, 'iu').test(title);
}

function titleMatchIds(title: string, locations: GroupLocationNode[]): string[] {
	const text = title.trim();
	if (text.length < 2) return [];
	const exact: string[] = [];
	const partial: string[] = [];
	for (const location of locations) {
		const names = nameTexts(location.name);
		if (names.some((name) => sameText(name, text))) exact.push(location._id);
		else if (names.some((name) => includesName(text, name))) partial.push(location._id);
	}
	return exact.length > 0 ? exact : partial;
}

function under(photoId: string, areaId: string, byId: Map<string, GroupLocationNode>): boolean {
	return walk(photoId, byId).some((node) => node._id === areaId);
}

/**
 * The place the photos agree on.
 * Country and province, when the photos agree on them, only limit that place.
 * A group title limits it further when the photos sit in the named place.
 */
export function sharedGroupLocation(
	photoLocationIds: string[],
	locations: GroupLocationNode[],
	title = ''
): string | null {
	const byId = new Map(locations.map((location) => [location._id, location]));
	const ids = photoLocationIds.map((id) => id.trim()).filter((id) => byId.has(id));
	if (ids.length === 0) return null;

	const country = agreed(ids.map((id) => levelId(id, 'country', locations, byId)));
	const province = agreed(ids.map((id) => levelId(id, 'state', locations, byId)));
	let scoped = ids.filter((id) => {
		if (province && levelId(id, 'state', locations, byId) !== province && !under(id, province, byId)) return false;
		if (country && levelId(id, 'country', locations, byId) !== country && !under(id, country, byId)) return false;
		return true;
	});
	if (scoped.length === 0) return null;

	const titled = titleMatchIds(title, locations).find((id) => scoped.every((photoId) => under(photoId, id, byId)));
	if (titled) scoped = scoped.filter((photoId) => under(photoId, titled, byId));

	const chains = scoped.map((id) => walk(id, byId));
	const first = chains[0] ?? [];
	const common = first.filter((node) => chains.every((chain) => chain.some((item) => item._id === node._id)));
	if (common.length === 0) return null;
	return common[common.length - 1]?._id ?? null;
}

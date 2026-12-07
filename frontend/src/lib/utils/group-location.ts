export type GroupLocationNode = {
	_id: string;
	parentId?: string | null;
	geoLevel?: string | null;
};

function chainFromRoot(id: string, byId: Map<string, GroupLocationNode>): GroupLocationNode[] {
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

/**
 * The place the group's photos already share.
 * Same pin stays that pin. Different pins under one city, state, or country use that area.
 * When nothing is shared, the location used by the most photos wins.
 */
export function sharedGroupLocation(
	photoLocationIds: string[],
	locations: GroupLocationNode[]
): string | null {
	const byId = new Map(locations.map((location) => [location._id, location]));
	const ids = photoLocationIds.map((id) => id.trim()).filter((id) => byId.has(id));
	if (ids.length === 0) return null;

	const chains = ids.map((id) => chainFromRoot(id, byId));
	const first = chains[0] ?? [];
	const common = first.filter((node) => chains.every((chain) => chain.some((item) => item._id === node._id)));
	if (common.length > 0) {
		return common.reduce((best, node) => (first.indexOf(node) > first.indexOf(best) ? node : best))._id;
	}

	const counts = new Map<string, number>();
	for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
	let best = ids[0];
	let bestCount = 0;
	for (const [id, count] of counts) {
		if (count > bestCount) {
			best = id;
			bestCount = count;
		}
	}
	return best;
}

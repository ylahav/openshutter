export const GEO_LEVELS = ['continent', 'country', 'city', 'town', 'place'] as const;

export type GeoLevel = (typeof GEO_LEVELS)[number];

export function isGeoLevel(value: unknown): value is GeoLevel {
	return typeof value === 'string' && (GEO_LEVELS as readonly string[]).includes(value);
}

/**
 * What a location of this level may sit under.
 * A continent is a root. A place may sit under a country, or under a city or town.
 */
export function allowedParentLevels(level: GeoLevel): GeoLevel[] | null {
	switch (level) {
		case 'continent':
			return null;
		case 'country':
			return ['continent'];
		case 'city':
		case 'town':
			return ['country'];
		case 'place':
			return ['country', 'city', 'town'];
	}
}

/** Null when the parent level is allowed. */
export function hierarchyError(level: GeoLevel, parentLevel: GeoLevel | null): string | null {
	const allowed = allowedParentLevels(level);
	if (allowed === null) {
		return parentLevel ? 'A continent cannot belong to another location.' : null;
	}
	if (!parentLevel) return 'Choose a parent location.';
	if (!allowed.includes(parentLevel)) {
		const label = allowed.length === 1 ? allowed[0] : allowed.join(' or ');
		return `A ${level} must belong to a ${label}.`;
	}
	return null;
}

/** Walk from parentId toward the root. Rejects a loop through selfId. */
export function parentChainError(
	selfId: string | null,
	parentId: string,
	byId: Map<string, { parentId?: string | null }>,
): string | null {
	const seen = new Set<string>();
	let current: string | null = parentId;
	while (current) {
		if (selfId && current === selfId) return 'A location cannot be inside itself.';
		if (seen.has(current)) return 'Location parent cycle.';
		seen.add(current);
		if (seen.size > 8) return 'Location hierarchy is too deep.';
		const next: string | null | undefined = byId.get(current)?.parentId;
		current = next ? String(next) : null;
	}
	return null;
}

export type LocationPathNode = {
	_id: string;
	name?: unknown;
	geoLevel?: string | null;
	parentId?: string | null;
};

/** The location plus its ancestors, root first. */
export function locationWithAncestors(
	id: string,
	byId: Map<string, LocationPathNode>,
): {
	_id: string;
	name?: unknown;
	geoLevel?: GeoLevel;
	ancestors: Array<{ _id: string; name?: unknown; geoLevel?: GeoLevel }>;
} | null {
	if (!byId.has(id)) return null;
	const chain: string[] = [];
	const seen = new Set<string>();
	let current: string | null = id;
	while (current && byId.has(current) && !seen.has(current) && chain.length < 8) {
		seen.add(current);
		chain.push(current);
		const parent: string | null | undefined = byId.get(current)?.parentId;
		current = parent ? String(parent) : null;
	}
	chain.reverse();
	const toNode = (nodeId: string) => {
		const node = byId.get(nodeId);
		return {
			_id: nodeId,
			name: node?.name,
			geoLevel: isGeoLevel(node?.geoLevel) ? node.geoLevel : undefined,
		};
	};
	const ancestors = chain.filter((nodeId) => nodeId !== id).map(toNode);
	return { ...toNode(id), ancestors };
}

export const GEO_LEVELS = ['country', 'state', 'city', 'name'] as const;

export type GeoLevel = (typeof GEO_LEVELS)[number];

export function isGeoLevel(value: unknown): value is GeoLevel {
	return typeof value === 'string' && (GEO_LEVELS as readonly string[]).includes(value);
}

/** Country is the root. Then state, city, and a name. */
export function allowedParentLevels(level: GeoLevel): GeoLevel[] | null {
	switch (level) {
		case 'country':
			return null;
		case 'state':
			return ['country'];
		case 'city':
			return ['state'];
		case 'name':
			return ['city', 'state', 'country'];
	}
}

export function locationDisplayName(name: unknown, language: string): string {
	if (typeof name === 'string') return name.trim();
	if (name && typeof name === 'object') {
		const rec = name as Record<string, unknown>;
		const preferred = rec[language];
		const en = rec.en;
		const he = rec.he;
		const pick = [preferred, en, he].find((value) => typeof value === 'string' && value.trim());
		return typeof pick === 'string' ? pick.trim() : '';
	}
	return '';
}

/** Country / state / city / name, including this location. */
export function locationHierarchyLabel(
	location: { name?: unknown; ancestors?: Array<{ name?: unknown }> | null },
	language: string,
	fallback = '',
): string {
	const own = locationDisplayName(location.name, language) || fallback;
	const prefix = (location.ancestors ?? [])
		.map((ancestor) => locationDisplayName(ancestor.name, language))
		.filter(Boolean);
	return [...prefix, own].filter(Boolean).join(' / ');
}

export const GEO_LEVELS = ['continent', 'country', 'city', 'town', 'place'] as const;

export type GeoLevel = (typeof GEO_LEVELS)[number];

export function isGeoLevel(value: unknown): value is GeoLevel {
	return typeof value === 'string' && (GEO_LEVELS as readonly string[]).includes(value);
}

/** Continent is a root. A place may sit under a country, city, or town. */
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

/** Continent / country / city, including this location. */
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

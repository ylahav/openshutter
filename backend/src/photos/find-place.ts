/** One place name returned for a single photo by Cloud Vision. */
export type PlaceHit = {
	name: string;
	score: number;
	latitude?: number;
	longitude?: number;
	source: 'landmark' | 'web';
};

/** Name agreed across the sampled photos. */
export type PlaceSuggestion = {
	name: string;
	score: number;
	votes: number;
	latitude?: number;
	longitude?: number;
	source: 'landmark' | 'web';
};

const GENERIC = new Set([
	'photo',
	'image',
	'photography',
	'picture',
	'stock photography',
	'sky',
	'cloud',
	'building',
	'architecture',
	'city',
	'town',
	'landscape',
	'nature',
	'outdoor',
	'travel',
	'person',
	'people',
	'street',
	'road',
]);

export function samplePhotoIds(ids: string[], max = 5): string[] {
	const unique = [...new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))];
	if (unique.length <= max) return unique;
	const out: string[] = [];
	for (let i = 0; i < max; i++) {
		const idx = Math.round((i * (unique.length - 1)) / (max - 1));
		out.push(unique[idx]);
	}
	return [...new Set(out)];
}

/**
 * Each photo votes once per distinct name. A landmark counts double.
 * The display name keeps the first spelling Vision returned.
 */
export function votePlaces(perPhoto: PlaceHit[][]): PlaceSuggestion[] {
	const buckets = new Map<
		string,
		PlaceSuggestion & { scoreSum: number }
	>();
	for (const hits of perPhoto) {
		const seen = new Set<string>();
		for (const hit of hits) {
			const name = hit.name.replace(/\s+/g, ' ').trim();
			const key = name.toLowerCase();
			if (!name || name.length < 2 || GENERIC.has(key) || seen.has(key)) continue;
			if (hit.source === 'landmark' && hit.score < 0.2) continue;
			seen.add(key);
			const weight = hit.source === 'landmark' ? 2 : 1;
			const prev = buckets.get(key);
			if (!prev) {
				buckets.set(key, {
					name,
					score: hit.score,
					votes: weight,
					latitude: hit.latitude,
					longitude: hit.longitude,
					source: hit.source,
					scoreSum: hit.score * weight,
				});
				continue;
			}
			prev.votes += weight;
			prev.scoreSum += hit.score * weight;
			prev.score = prev.scoreSum / prev.votes;
			if (prev.latitude == null && hit.latitude != null && hit.longitude != null) {
				prev.latitude = hit.latitude;
				prev.longitude = hit.longitude;
			}
			if (hit.source === 'landmark') prev.source = 'landmark';
		}
	}
	return [...buckets.values()]
		.map(({ scoreSum: _scoreSum, ...rest }) => rest)
		.sort((a, b) => b.votes - a.votes || b.score - a.score)
		.slice(0, 5);
}

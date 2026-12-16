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
	'beach',
	'coast',
	'sea',
	'ocean',
	'water',
	'mountain',
	'park',
	'island',
	'bay',
	'tourist attraction',
	'landmark',
	'tourist destination',
	'vacation',
]);

/** Place names from one Cloud Vision annotate response, including image-search entities. */
export function placesFromVision(response: {
	landmarkAnnotations?: Array<{
		description?: string;
		score?: number;
		locations?: Array<{ latLng?: { latitude?: number; longitude?: number } }>;
	}>;
	webDetection?: {
		webEntities?: Array<{ description?: string; score?: number }>;
		bestGuessLabels?: Array<{ label?: string }>;
		pagesWithMatchingImages?: Array<{ pageTitle?: string }>;
	};
}): PlaceHit[] {
	const hits: PlaceHit[] = [];
	for (const item of response?.landmarkAnnotations || []) {
		const name = typeof item.description === 'string' ? item.description.trim() : '';
		if (!name) continue;
		const loc = item.locations?.[0]?.latLng;
		hits.push({
			name,
			score: typeof item.score === 'number' ? item.score : 0.5,
			latitude: typeof loc?.latitude === 'number' ? loc.latitude : undefined,
			longitude: typeof loc?.longitude === 'number' ? loc.longitude : undefined,
			source: 'landmark',
		});
	}
	const web = response?.webDetection;
	for (const item of web?.webEntities || []) {
		const name = typeof item.description === 'string' ? item.description.trim() : '';
		if (!name) continue;
		const score = typeof item.score === 'number' ? item.score : 0.5;
		if (score < 0.2) continue;
		hits.push({ name, score, source: 'web' });
	}
	for (const item of web?.bestGuessLabels || []) {
		const name = typeof item.label === 'string' ? item.label.trim() : '';
		if (!name) continue;
		hits.push({ name, score: 0.6, source: 'web' });
	}
	for (const item of web?.pagesWithMatchingImages || []) {
		const name = pagePlace(typeof item.pageTitle === 'string' ? item.pageTitle : '');
		if (!name) continue;
		hits.push({ name, score: 0.4, source: 'web' });
	}
	return hits;
}

function pagePlace(title: string): string {
	const first = title.split(/\s+[-|–—]\s+/)[0]?.replace(/\s+/g, ' ').trim() ?? '';
	if (first.length < 3 || first.length > 60) return '';
	if (/https?:|\b(best|top \d|things to do|photos?|review)\b/i.test(first)) return '';
	return first;
}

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

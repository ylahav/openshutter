export interface PhotoLocationEntry {
	file: string;
	location: string;
	landmark?: string;
	coordinates?: { latitude: number; longitude: number };
	/** Long English description. Used when describing photos, not by locations.json import. */
	descriptionEn?: string;
	/** Long Hebrew description. Used when describing photos, not by locations.json import. */
	descriptionHe?: string;
}

export interface ParsedLocationName {
	/** Full location string from the file. This is the place name stored in Locations. */
	name: string;
	place: string;
	city?: string;
	country?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

function coordinatesFrom(value: unknown): { latitude: number; longitude: number } | undefined {
	const record = asRecord(value);
	if (!record) return undefined;
	const lat = typeof record.lat === 'number' ? record.lat : typeof record.latitude === 'number' ? record.latitude : NaN;
	const lng = typeof record.lng === 'number' ? record.lng : typeof record.longitude === 'number' ? record.longitude : NaN;
	if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
	if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return undefined;
	return { latitude: lat, longitude: lng };
}

function entryFrom(value: unknown): PhotoLocationEntry | null {
	const record = asRecord(value);
	if (!record) return null;
	const file = typeof record.file === 'string' ? record.file.trim() : '';
	const location = typeof record.location === 'string' ? record.location.trim() : '';
	if (!file || !location) return null;
	const landmark = typeof record.landmark === 'string' ? record.landmark.trim() : '';
	const coordinates = coordinatesFrom(record.coordinates);
	return {
		file: file.split(/[/\\]/).pop() || file,
		location,
		...(landmark ? { landmark } : {}),
		...(coordinates ? { coordinates } : {}),
	};
}

/** First JSON array or object, ignoring a byte-order mark and any notes after it. */
function extractJsonValue(text: string): string | null {
	const start = text.search(/[\[{]/);
	if (start < 0) return null;
	let depth = 0;
	let inString = false;
	let escape = false;
	for (let i = start; i < text.length; i++) {
		const ch = text[i];
		if (inString) {
			if (escape) escape = false;
			else if (ch === '\\') escape = true;
			else if (ch === '"') inString = false;
			continue;
		}
		if (ch === '"') {
			inString = true;
			continue;
		}
		if (ch === '[' || ch === '{') depth++;
		else if (ch === ']' || ch === '}') {
			depth--;
			if (depth === 0) return text.slice(start, i + 1);
		}
	}
	return null;
}

/** A top-level list, or the `photos` / `locations` list on a day object. */
function photoRows(parsed: unknown): unknown[] | null {
	if (Array.isArray(parsed)) return parsed;
	const record = asRecord(parsed);
	if (!record) return null;
	if (Array.isArray(record.photos)) return record.photos;
	if (Array.isArray(record.locations)) return record.locations;
	return null;
}

/** Accepts a JSON array, or an object with a `photos` or `locations` array. */
export function parsePhotoLocationsJson(text: string): PhotoLocationEntry[] {
	const source = text.replace(/^\uFEFF/, '').trim();
	let parsed: unknown;
	try {
		parsed = JSON.parse(source) as unknown;
	} catch {
		const slice = extractJsonValue(source);
		if (!slice) {
			throw new Error('locations.json must be a list of { file, location, landmark, coordinates }');
		}
		parsed = JSON.parse(slice) as unknown;
	}
	const rows = photoRows(parsed);
	if (!rows) {
		throw new Error('locations.json must be a list of { file, location, landmark, coordinates }');
	}
	const entries: PhotoLocationEntry[] = [];
	for (const row of rows) {
		const entry = entryFrom(row);
		if (entry) entries.push(entry);
	}
	return entries;
}

/**
 * "Place, City, Country" → place, city, and country.
 * The last segment is the country. The one before it is the city when three or more segments exist.
 */
export function parseLocationName(location: string): ParsedLocationName {
	const name = location.trim().replace(/\s+/g, ' ');
	const parts = name.split(',').map((part) => part.trim()).filter(Boolean);
	if (parts.length >= 3) {
		return {
			name,
			place: parts.slice(0, -2).join(', '),
			city: parts[parts.length - 2],
			country: parts[parts.length - 1],
		};
	}
	if (parts.length === 2) {
		return { name, place: parts[0], country: parts[1] };
	}
	return { name, place: name };
}

export function indexPhotoLocations(entries: PhotoLocationEntry[]): Map<string, PhotoLocationEntry> {
	const byFile = new Map<string, PhotoLocationEntry>();
	for (const entry of entries) {
		byFile.set(entry.file.toLowerCase(), entry);
	}
	return byFile;
}

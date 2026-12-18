export function describePhotoPrompt(files: string[]): string {
	const labels = files.map((file, index) => `${index + 1}. ${file}`).join('\n');
	return [
		'These photos are from one album. Each image is labeled with its filename.',
		labels,
		'For every photo, say where it was taken and what it shows.',
		'location: the place in English. Use "Place, City, Country" when you can name a site, or "Town, Country" when you only know the town.',
		'landmark: one short English line naming what is in the frame.',
		'description_en: one or two sentences in English about what the photo shows.',
		'description_he: the same description in Hebrew.',
		'lat and lng: your best estimate of that place. Use 0 only when you cannot place the photo.',
		'file: the filename exactly as labeled.',
		'Return one entry per photo.',
	].join('\n');
}

function asRecord(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

function finiteCoord(value: unknown, min: number, max: number): number | null {
	const number = typeof value === 'number' ? value : NaN;
	if (!Number.isFinite(number) || number < min || number > max) return null;
	if (number === 0) return null;
	return number;
}

/** Rows Gemini returned for one batch. A row without a filename is dropped. */
export function parseDescribedPhotos(text: string) {
	let body = text.trim();
	if (body.startsWith('```')) {
		body = body.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '');
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return [];
	}
	const record = asRecord(parsed);
	const rows = Array.isArray(parsed) ? parsed : record?.photos;
	if (!Array.isArray(rows)) return [];
	const entries = [];
	for (const row of rows) {
		const item = asRecord(row);
		if (!item) continue;
		const file = typeof item.file === 'string' ? item.file.trim().split(/[/\\]/).pop() || '' : '';
		if (!file) continue;
		const coords = asRecord(item.coordinates);
		const lat = finiteCoord(item.lat ?? coords?.lat ?? coords?.latitude, -90, 90);
		const lng = finiteCoord(item.lng ?? coords?.lng ?? coords?.longitude, -180, 180);
		const location = typeof item.location === 'string' ? item.location.trim() : '';
		const landmark = typeof item.landmark === 'string' ? item.landmark.trim() : '';
		const descriptionEn = typeof item.description_en === 'string' ? item.description_en.trim() : '';
		const descriptionHe = typeof item.description_he === 'string' ? item.description_he.trim() : '';
		entries.push({
			file,
			location,
			...(landmark ? { landmark } : {}),
			...(descriptionEn ? { descriptionEn } : {}),
			...(descriptionHe ? { descriptionHe } : {}),
			...(lat != null && lng != null ? { coordinates: { latitude: lat, longitude: lng } } : {}),
		});
	}
	return entries;
}

/** Index of the row for this filename. Gemini sometimes adds a path or a short prefix. */
export function matchDescribedPhoto(name: string, rows: Array<{ file: string }>): number {
	const want = name.trim().toLowerCase().split(/[/\\]/).pop() || '';
	if (!want) return -1;
	const exact = rows.findIndex((row) => (row.file.trim().toLowerCase().split(/[/\\]/).pop() || '') === want);
	if (exact >= 0) return exact;
	return rows.findIndex((row) => {
		const got = row.file.trim().toLowerCase().split(/[/\\]/).pop() || '';
		if (!got) return false;
		return got.includes(want) || (want.includes(got) && got.length >= 5);
	});
}

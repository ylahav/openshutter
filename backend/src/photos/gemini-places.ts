/** Gemini's estimate of where a group's photos were taken. */
export type PlaceGuess = {
	places: string[];
	area: string;
	confidence: number;
};

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

/** Model for Find location and Describe photos. `GEMINI_MODEL` overrides the default. */
export function resolveGeminiModel(override?: string): string {
	return override?.trim() || process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export class GeminiPlacesError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'GeminiPlacesError';
	}
}

/** Names without repeats, first ones kept, at most three. */
export function mergePlaceNames(names: string[], max = 3): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const raw of names) {
		const name = raw.trim();
		const key = name.toLowerCase().replace(/\s+/g, ' ');
		if (!name || seen.has(key)) continue;
		seen.add(key);
		out.push(name);
		if (out.length === max) break;
	}
	return out;
}

/**
 * The specific places when Gemini is fairly sure, otherwise only the wider area.
 * A weak guess is dropped.
 */
export function bestPlaceNames(guess: PlaceGuess): string[] {
	if (guess.confidence >= 0.5 && guess.places.length > 0) return mergePlaceNames(guess.places);
	if (guess.area.trim() && guess.confidence >= 0.2) return [guess.area.trim()];
	return [];
}

export function geminiPlacePrompt(count: number, title = '', known: string[] = []): string {
	const places = known.map((name) => name.trim()).filter(Boolean);
	return [
		count === 1
			? 'This photo belongs to one photo group.'
			: `These ${count} photos belong to one photo group.`,
		title.trim() ? `The group is titled: ${title.trim()}.` : '',
		places.length > 0 ? `Places already known for these photos: ${places.join(', ')}.` : '',
		'Estimate where the photos were taken, from what they show (signs, writing, buildings, landscape).',
		'In "places" give at most 3 specific places (a site, a landmark, a neighbourhood or a town), the place seen in most photos first. In "area" give the city or region and the country. In "confidence" say how sure you are, from 0 to 1. If you cannot tell, leave "places" empty and give the widest area you can.',
		'Write the names in English.',
	]
		.filter(Boolean)
		.join('\n');
}

function decodeGeminiJson(text: string): unknown {
	let body = text.trim();
	if (body.startsWith('```')) {
		body = body.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '');
	}
	try {
		return JSON.parse(body);
	} catch {
		return null;
	}
}

/** The answer text, with thoughts left out. */
export function textFromGeminiResponse(json: unknown): string {
	const record = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
	const candidates = record.candidates;
	if (!Array.isArray(candidates) || candidates.length === 0) {
		const feedback = record.promptFeedback;
		const reason =
			feedback && typeof feedback === 'object' ? (feedback as Record<string, unknown>).blockReason : undefined;
		if (reason) throw new GeminiPlacesError(`Google Gemini declined the photos (${String(reason)}).`);
		return '';
	}
	const content = (candidates[0] as { content?: { parts?: unknown[] } } | undefined)?.content;
	const parts = content?.parts;
	if (!Array.isArray(parts)) return '';
	return parts
		.filter((part): part is { text: string } => {
			if (!part || typeof part !== 'object') return false;
			const row = part as { text?: unknown; thought?: unknown };
			return typeof row.text === 'string' && row.thought !== true;
		})
		.map((part) => part.text)
		.join('');
}

export function parseGeminiPlaceText(text: string): PlaceGuess {
	const data = decodeGeminiJson(text);
	if (!data || typeof data !== 'object') return { places: [], area: '', confidence: 0 };
	const row = data as Record<string, unknown>;
	const places = Array.isArray(row.places)
		? row.places.filter((place): place is string => typeof place === 'string' && !!place.trim()).map((place) => place.trim())
		: [];
	const confidence = typeof row.confidence === 'number' ? Math.min(1, Math.max(0, row.confidence)) : 0;
	return {
		places,
		area: typeof row.area === 'string' ? row.area.trim() : '',
		confidence,
	};
}

export async function estimatePlacesWithGemini(options: {
	apiKey: string;
	model?: string;
	jpegs: Buffer[];
	title?: string;
	known?: string[];
	fetchImpl?: typeof fetch;
}): Promise<{ names: string[]; area: string }> {
	const jpegs = options.jpegs.filter((jpeg) => jpeg.length > 0);
	if (jpegs.length === 0) return { names: [], area: '' };
	const model = resolveGeminiModel(options.model);
	const fetchImpl = options.fetchImpl ?? fetch;
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
	const response = await fetchImpl(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'x-goog-api-key': options.apiKey,
		},
		body: JSON.stringify({
			contents: [
				{
					role: 'user',
					parts: [
						{ text: geminiPlacePrompt(jpegs.length, options.title, options.known) },
						...jpegs.map((jpeg) => ({
							inlineData: { mimeType: 'image/jpeg', data: jpeg.toString('base64') },
						})),
					],
				},
			],
			generationConfig: {
				temperature: 0.2,
				responseMimeType: 'application/json',
				responseSchema: {
					type: 'OBJECT',
					properties: {
						places: { type: 'ARRAY', items: { type: 'STRING' } },
						area: { type: 'STRING' },
						confidence: { type: 'NUMBER' },
					},
					required: ['places', 'area', 'confidence'],
				},
			},
		}),
		signal: AbortSignal.timeout(90_000),
	});
	const raw = await response.text();
	let json: unknown = null;
	try {
		json = raw ? JSON.parse(raw) : null;
	} catch {
		json = null;
	}
	if (!response.ok) {
		const error = json && typeof json === 'object' ? (json as { error?: { message?: string } | string }).error : undefined;
		const message = typeof error === 'string' ? error : error?.message;
		throw new GeminiPlacesError(message ? `Google Gemini: ${message}` : `Google Gemini answered ${response.status}.`);
	}
	const guess = parseGeminiPlaceText(textFromGeminiResponse(json));
	return { names: bestPlaceNames(guess), area: guess.area };
}

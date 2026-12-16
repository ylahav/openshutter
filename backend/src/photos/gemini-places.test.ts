import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	bestPlaceNames,
	estimatePlacesWithGemini,
	geminiPlacePrompt,
	GeminiPlacesError,
	parseGeminiPlaceText,
	textFromGeminiResponse,
} from './gemini-places.ts';

describe('Gemini place guess', () => {
	it('keeps the specific places when the answer is sure', () => {
		const names = bestPlaceNames(
			parseGeminiPlaceText(
				'{"places": ["Bulguksa", "Seokguram", "Bulguksa "], "area": "Gyeongju, South Korea", "confidence": 0.8}',
			),
		);
		assert.deepEqual(names, ['Bulguksa', 'Seokguram']);
	});

	it('keeps only the area when the answer is unsure, and nothing when it is a guess', () => {
		assert.deepEqual(
			bestPlaceNames(parseGeminiPlaceText('{"places": ["Somewhere"], "area": "Busan, South Korea", "confidence": 0.3}')),
			['Busan, South Korea'],
		);
		assert.deepEqual(
			bestPlaceNames(parseGeminiPlaceText('{"places": [], "area": "Asia", "confidence": 0.1}')),
			[],
		);
	});

	it('reads a fenced answer and ignores thoughts', () => {
		const text = textFromGeminiResponse({
			candidates: [
				{
					content: {
						parts: [
							{ text: 'thinking…', thought: true },
							{ text: '```json\n{"places": ["Namsan"], "area": "Seoul", "confidence": 0.9}\n```' },
						],
					},
				},
			],
		});
		assert.deepEqual(bestPlaceNames(parseGeminiPlaceText(text)), ['Namsan']);
	});

	it('reports a blocked request', () => {
		assert.throws(
			() => textFromGeminiResponse({ promptFeedback: { blockReason: 'SAFETY' } }),
			(error: unknown) => error instanceof GeminiPlacesError && /SAFETY/.test(error.message),
		);
	});

	it('puts the group title and known places in the question', () => {
		const prompt = geminiPlacePrompt(3, 'Haeundae beach', ['Busan, South Korea']);
		assert.match(prompt, /3 photos/);
		assert.match(prompt, /Haeundae beach/);
		assert.match(prompt, /Busan, South Korea/);
		assert.match(prompt, /English/);
	});
});

describe('estimatePlacesWithGemini', () => {
	it('sends the photos and returns the sure place', async () => {
		let body = '';
		const names = await estimatePlacesWithGemini({
			apiKey: 'test-key',
			jpegs: [Buffer.from('jpeg')],
			title: 'Beach',
			fetchImpl: (async (_url, init) => {
				body = String(init?.body || '');
				const headers = init?.headers as Record<string, string>;
				assert.equal(headers['x-goog-api-key'], 'test-key');
				return new Response(
					JSON.stringify({
						candidates: [
							{
								content: {
									parts: [{ text: '{"places": ["Haeundae"], "area": "Busan, South Korea", "confidence": 0.9}' }],
								},
							},
						],
					}),
					{ status: 200 },
				);
			}) as typeof fetch,
		});
		assert.match(body, /Beach/);
		assert.match(body, /inlineData/);
		assert.deepEqual(names.names, ['Haeundae']);
		assert.equal(names.area, 'Busan, South Korea');
	});
});

import { normalizeTemplatePackId, type TemplatePackId } from '$lib/template-packs/ids';

export const ALBUM_LOOK_IDS = [
	'clean-white',
	'glass-dark',
	'paper',
	'cinematic',
	'session-soft'
] as const;

export type AlbumLookId = (typeof ALBUM_LOOK_IDS)[number];

export type AlbumCoverStyle = 'none' | 'banner' | 'fullBleed' | 'split' | 'stack';
export type AlbumChromeDensity = 'minimal' | 'labeled';
export type AlbumLookCaptionPlacement = 'overlay' | 'below' | 'none';

export type AlbumLook = {
	id: AlbumLookId;
	label: string;
	description: string;
	coverStyle: AlbumCoverStyle;
	photoCard: string;
	albumCard: string;
	gapPx: number;
	mobileGapPx: number;
	chromeDensity: AlbumChromeDensity;
	captionPlacement: AlbumLookCaptionPlacement;
	showSceneNav: boolean;
	showHighlights: boolean;
	highlightsCount: number;
	slideshowIntervalMs: number;
	slideshowAutoplay: boolean;
};

export const ALBUM_LOOKS: Record<AlbumLookId, AlbumLook> = {
	'clean-white': {
		id: 'clean-white',
		label: 'Clean white',
		description: 'Light canvas, airy justified rows, captions below the frame.',
		coverStyle: 'stack',
		photoCard: 'justified',
		albumCard: 'cards',
		gapPx: 16,
		mobileGapPx: 10,
		chromeDensity: 'labeled',
		captionPlacement: 'below',
		showSceneNav: false,
		showHighlights: false,
		highlightsCount: 0,
		slideshowIntervalMs: 4500,
		slideshowAutoplay: false
	},
	'glass-dark': {
		id: 'glass-dark',
		label: 'Glass dark',
		description: 'Dark tight grid, overlay captions, cinematic banner cover.',
		coverStyle: 'banner',
		photoCard: 'square-tight',
		albumCard: 'bare',
		gapPx: 2,
		mobileGapPx: 2,
		chromeDensity: 'minimal',
		captionPlacement: 'overlay',
		showSceneNav: false,
		showHighlights: false,
		highlightsCount: 0,
		slideshowIntervalMs: 4000,
		slideshowAutoplay: false
	},
	paper: {
		id: 'paper',
		label: 'Paper',
		description: 'Warm editorial, portrait grid, generous spacing.',
		coverStyle: 'split',
		photoCard: 'portrait',
		albumCard: 'list',
		gapPx: 20,
		mobileGapPx: 12,
		chromeDensity: 'labeled',
		captionPlacement: 'below',
		showSceneNav: false,
		showHighlights: true,
		highlightsCount: 6,
		slideshowIntervalMs: 5000,
		slideshowAutoplay: false
	},
	cinematic: {
		id: 'cinematic',
		label: 'Cinematic',
		description: 'Full-bleed cover, large previews, minimal chrome.',
		coverStyle: 'fullBleed',
		photoCard: 'large-preview',
		albumCard: 'overlay',
		gapPx: 8,
		mobileGapPx: 6,
		chromeDensity: 'minimal',
		captionPlacement: 'none',
		showSceneNav: false,
		showHighlights: true,
		highlightsCount: 8,
		slideshowIntervalMs: 3500,
		slideshowAutoplay: true
	},
	'session-soft': {
		id: 'session-soft',
		label: 'Session soft',
		description: 'Rounded cards, portrait grid, gentle spacing for session galleries.',
		coverStyle: 'banner',
		photoCard: 'portrait',
		albumCard: 'cards',
		gapPx: 14,
		mobileGapPx: 10,
		chromeDensity: 'labeled',
		captionPlacement: 'below',
		showSceneNav: false,
		showHighlights: false,
		highlightsCount: 0,
		slideshowIntervalMs: 4500,
		slideshowAutoplay: false
	}
};

export const PACK_DEFAULT_LOOK: Record<TemplatePackId, AlbumLookId> = {
	noir: 'glass-dark',
	studio: 'clean-white',
	atelier: 'paper',
	paper: 'paper',
	cinematic: 'cinematic'
};

export function isAlbumLookId(value: unknown): value is AlbumLookId {
	return typeof value === 'string' && (ALBUM_LOOK_IDS as readonly string[]).includes(value);
}

export function parseAlbumLookId(raw: unknown): AlbumLookId | null {
	if (typeof raw !== 'string') return null;
	const key = raw.trim().toLowerCase();
	if (!key || key === 'auto' || key === 'inherit') return null;
	return isAlbumLookId(key) ? key : null;
}

export function getAlbumLook(id: AlbumLookId | null | undefined): AlbumLook {
	return ALBUM_LOOKS[id ?? 'clean-white'] ?? ALBUM_LOOKS['clean-white'];
}

/**
 * album lookId → module `lookId` prop → theme `albumLook` → pack default.
 */
export function resolveAlbumLookId(opts: {
	albumLookId?: unknown;
	moduleLookId?: unknown;
	themeLookId?: unknown;
	packId?: TemplatePackId | string | null;
}): AlbumLookId {
	return (
		parseAlbumLookId(opts.albumLookId) ??
		parseAlbumLookId(opts.moduleLookId) ??
		parseAlbumLookId(opts.themeLookId) ??
		PACK_DEFAULT_LOOK[normalizeTemplatePackId(opts.packId)]
	);
}

export function resolveAlbumLook(opts: {
	albumLookId?: unknown;
	moduleLookId?: unknown;
	themeLookId?: unknown;
	packId?: TemplatePackId | string | null;
}): AlbumLook {
	return getAlbumLook(resolveAlbumLookId(opts));
}

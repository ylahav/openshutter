<!-- frontend/src/lib/page-builder/modules/AlbumGallery/Layout.svelte -->
<script lang="ts">
	import { browser } from '$app/env';
	import { currentLanguage } from '$stores/language';
	import { siteConfigData } from '$stores/siteConfig';
	import { activeTemplate } from '$stores/template';
	import { normalizeTemplatePackId, type TemplatePackId } from '$lib/template/packs/ids';
	import { MultiLangUtils } from '$lib/utils/multiLang';
	import { getAlbumName } from '$lib/utils/albumUtils';
	import { logger } from '$lib/utils/logger';
	import PhotoLightbox from '$lib/components/PhotoLightbox.svelte';
	import AlbumCover from '$lib/components/album/AlbumCover.svelte';
	import AlbumSceneNav from '$lib/components/album/AlbumSceneNav.svelte';
	import AlbumHighlights from '$lib/components/album/AlbumHighlights.svelte';
	import AlbumCollaborationPanel from '$lib/components/AlbumCollaborationPanel.svelte';
	import { getPhotoFullUrl, getPhotoGridUrl, getPhotoUrl } from '$lib/utils/photoUrl';
	import { auth } from '$lib/stores/auth';
	import {
		anyCollaborationSectionVisible,
		resolveCollaborationVisibility,
		showCollabServiceForViewer,
	} from '$lib/utils/collaboration-visibility';
	import { t } from '$stores/i18n';
	import { resolveAlbumLook, type AlbumCoverStyle } from '$lib/template/album-looks';
	import type { AlbumPathCrumb } from '$lib/components/album/AlbumCover.svelte';
	import { albumSlugFromRouteParams } from '$lib/utils/album-route-params';
	import { partitionPhotosByGroups, serializeAlbumPhotoGroups } from '$lib/utils/photo-groups';
	import { locationHierarchyLabel } from '$lib/utils/location-hierarchy';
	import { page } from '$app/state';
	import AlbumCard from './AlbumCard.svelte';
	import PhotoCard from './PhotoCard.svelte';
	import JustifiedPhotoGrid from './JustifiedPhotoGrid.svelte';
	import {
		photoCardCaptionPlacement,
		photoCardPresentation,
		resolveAlbumCardVariant,
		resolvePhotoGridVariant,
	} from './card-layout';
	import './_styles.scss';

	type AlbumCardSortBy = 'manual' | 'order' | 'name' | 'photoCount' | 'createdAt' | 'lastPhotoDate';
	type AlbumCardField = 'title' | 'cover' | 'description' | 'photoCount' | 'featuredBadge';
	const DEFAULT_CARD_FIELD_ORDER: AlbumCardField[] = ['cover', 'title', 'description', 'photoCount', 'featuredBadge'];
	type AlbumGalleryLayoutConfig = {
		title?: string | Record<string, string>;
		description?: string | Record<string, string>;
		albumHeaderFieldOrder?: Array<'albumTitle' | 'albumDescription' | 'albumStats'>;
		showAlbumPageTitle?: boolean;
		showAlbumPageDescription?: boolean;
		showAlbumPageStats?: boolean;
		showAlbumHero?: boolean;
		lookId?: string;
		coverStyle?: AlbumCoverStyle;
		albumSource?: 'root' | 'featured' | 'selected' | 'current';
		selectedAlbums?: string[];
		rootAlbumId?: string;
		rootGallery?: string;
		includeRoot?: boolean;
		showTitle?: boolean;
		showAlbumTitle?: boolean;
		showPhotoTitle?: boolean;
		showCover?: boolean;
		coverAspect?: 'video' | 'square' | 'portrait';
		showDescription?: boolean;
		showAlbumDescription?: boolean;
		showPhotoDescription?: boolean;
		descriptionLines?: number;
		cardFieldOrder?: AlbumCardField[];
		albumCardFieldOrder?: AlbumCardField[];
		photoCardFieldOrder?: Array<'title' | 'cover' | 'description' | 'featuredBadge'>;
		// Legacy saved shape, kept for backward compatibility
		cardLayout?: 'photoTitleDescription' | 'titlePhotoDescription';
		showPhotoCount?: boolean;
		showFeaturedBadge?: boolean;
		showAlbumFeaturedBadge?: boolean;
		showPhotoFeaturedBadge?: boolean;
		cardDataType?: 'subAlbums' | 'photos' | 'both';
		mixedDisplayMode?: 'grouped' | 'interleaved';
		/** `row`: cover left, text right; full-width list (album cards only). */
		albumCardLayout?: 'stack' | 'row';
		/** Theme-style album preset (spec: bare, cards, list, …). */
		albumCard?: string;
		/** Explicit album card visual preset; see `card-layout.ts`. */
		albumCardVariant?: string;
		/** Theme-style photo grid preset (spec: square-tight, landscape, …). */
		photoCard?: string;
		/** Photo grid preset when showing photos; see `card-layout.ts`. */
		photoGridVariant?: string;
		showSectionLabels?: boolean;
		/** When false, hides "Sub-albums" / "Photos" labels above grids. Takes precedence over `showSectionLabels` when set. */
		showHeading?: boolean;
		/** Set by AlbumsGrid layout only — Noir card chrome and listing defaults apply when pack is noir. */
		albumsGridVariant?: boolean;
		sortBy?: AlbumCardSortBy;
		sortDirection?: 'asc' | 'desc';
		limit?: number;
	};

	type AlbumCard = {
		cardType?: 'subAlbum' | 'photo';
		_id?: string;
		alias?: string;
		name?: string | Record<string, string>;
		description?: string | Record<string, string>;
		coverUrl?: string;
		childAlbumCount?: number;
		photoCount?: number;
		isFeatured?: boolean;
		order?: number;
		createdAt?: string | Date;
		lastPhotoDate?: string | Date;
	};

	let { config = {}, data = null }: { config?: AlbumGalleryLayoutConfig; data?: any } = $props();

	const albumGridPack = $derived(
		normalizeTemplatePackId(
			$activeTemplate ??
				$siteConfigData?.template?.frontendTemplate ??
				$siteConfigData?.template?.activeTemplate
		) as TemplatePackId
	);
	const isNoirPack = $derived(albumGridPack === 'noir');
	const noirAlbumGrid = $derived(isNoirPack && config?.albumsGridVariant === true);
	const titleText = $derived(MultiLangUtils.getTextValue(config?.title, $currentLanguage) || '');
	const descriptionHTML = $derived(
		config?.description ? MultiLangUtils.getHTMLValue(config.description, $currentLanguage) : ''
	);
	const selectedAlbums = $derived(
		Array.isArray(config?.selectedAlbums)
			? config.selectedAlbums
			: [config?.rootAlbumId, config?.rootGallery].filter(
					(v): v is string => typeof v === 'string' && v.trim().length > 0
				)
	);
	const albumHeaderFieldOrder = $derived.by(() => {
		const def: Array<'albumTitle' | 'albumDescription' | 'albumStats'> = ['albumTitle', 'albumDescription', 'albumStats'];
		const raw = Array.isArray(config?.albumHeaderFieldOrder) ? config.albumHeaderFieldOrder : def;
		const valid = raw.filter(
			(f): f is 'albumTitle' | 'albumDescription' | 'albumStats' =>
				f === 'albumTitle' || f === 'albumDescription' || f === 'albumStats'
		);
		const unique = Array.from(new Set(valid));
		return unique.length ? unique : def;
	});
	const showAlbumPageTitle = $derived(config?.showAlbumPageTitle !== false);
	const showAlbumPageDescription = $derived(config?.showAlbumPageDescription !== false);
	const showAlbumPageStats = $derived(config?.showAlbumPageStats !== false);
	const showAlbumHero = $derived(config?.showAlbumHero === true);
	/** 'root' = root-level albums only (no children), 'featured' = all featured albums (flattened), 'selected' = specific album IDs, 'current' = album from URL (alias) */
	const albumSource = $derived(config?.albumSource ?? 'root');

	let albums = $state<AlbumCard[]>([]);
	let loading = $state(true);
	let currentAlbumPagination = $state<{ page: number; limit: number; total: number; pages: number } | null>(null);
	let loadingMorePhotos = $state(false);
	let listError = $state<string | null>(null);
	let coverImages = $state<Record<string, string>>({});
	let lastAlbumsReloadKey = $state('');
	let currentAlbum = $state<any>(null);
	let albumPathCrumbs = $state<AlbumPathCrumb[]>([]);

	const albumLook = $derived(
		resolveAlbumLook({
			albumLookId: albumSource === 'current' ? currentAlbum?.lookId : undefined,
			moduleLookId: config?.lookId,
			themeLookId: $siteConfigData?.template?.albumLook,
			packId: albumGridPack
		})
	);
	const coverStyle = $derived(
		config?.coverStyle === 'none' ||
			config?.coverStyle === 'banner' ||
			config?.coverStyle === 'fullBleed' ||
			config?.coverStyle === 'split' ||
			config?.coverStyle === 'stack'
			? config.coverStyle
			: albumLook.coverStyle
	);
	const includeRoot = $derived(config?.includeRoot ?? true);
	const showTitle = $derived(config?.showTitle !== false);
	const showAlbumTitle = $derived(config?.showAlbumTitle ?? showTitle);
	const showPhotoTitle = $derived(config?.showPhotoTitle ?? showTitle);
	const showCover = $derived(config?.showCover !== false);
	const coverAspect = $derived(
		config?.coverAspect === 'square' || config?.coverAspect === 'portrait' || config?.coverAspect === 'video'
			? config.coverAspect
			: noirAlbumGrid
				? 'square'
				: 'video'
	);
	const showDescription = $derived(noirAlbumGrid ? config?.showDescription === true : config?.showDescription !== false);
	const showAlbumDescription = $derived(config?.showAlbumDescription ?? showDescription);
	const showPhotoDescription = $derived(config?.showPhotoDescription ?? showDescription);
	const descriptionLines = $derived(Math.min(6, Math.max(1, Number(config?.descriptionLines) || 2)));
	const cardFieldOrder = $derived.by(() => {
		const legacyOrder: AlbumCardField[] =
			config?.cardLayout === 'titlePhotoDescription'
				? ['title', 'cover', 'description', 'photoCount', 'featuredBadge']
				: DEFAULT_CARD_FIELD_ORDER;
		const raw = Array.isArray(config?.cardFieldOrder) ? config.cardFieldOrder : legacyOrder;
		const valid = raw.filter((f): f is AlbumCardField => DEFAULT_CARD_FIELD_ORDER.includes(f as AlbumCardField));
		const unique = Array.from(new Set(valid));
		return unique.length ? unique : DEFAULT_CARD_FIELD_ORDER;
	});
	const albumCardFieldOrder = $derived.by(() => {
		const raw = Array.isArray(config?.albumCardFieldOrder) ? config.albumCardFieldOrder : cardFieldOrder;
		const valid = raw.filter((f): f is AlbumCardField => DEFAULT_CARD_FIELD_ORDER.includes(f as AlbumCardField));
		const unique = Array.from(new Set(valid));
		return unique.length ? unique : DEFAULT_CARD_FIELD_ORDER;
	});
	const photoCardFieldOrder = $derived.by(() => {
		const defaultPhotoOrder: Array<'cover' | 'title' | 'description' | 'featuredBadge'> = ['cover', 'title', 'description', 'featuredBadge'];
		const raw = Array.isArray(config?.photoCardFieldOrder)
			? config.photoCardFieldOrder
			: cardFieldOrder.filter((f): f is 'cover' | 'title' | 'description' | 'featuredBadge' => f !== 'photoCount');
		const valid = raw.filter(
			(f): f is 'cover' | 'title' | 'description' | 'featuredBadge' =>
				f === 'cover' || f === 'title' || f === 'description' || f === 'featuredBadge'
		);
		const unique = Array.from(new Set(valid));
		return unique.length ? unique : defaultPhotoOrder;
	});
	const showPhotoCount = $derived(config?.showPhotoCount !== false);
	const showFeaturedBadge = $derived(config?.showFeaturedBadge !== false);
	const showAlbumFeaturedBadge = $derived(config?.showAlbumFeaturedBadge ?? showFeaturedBadge);
	const showPhotoFeaturedBadge = $derived(config?.showPhotoFeaturedBadge ?? showFeaturedBadge);
	const cardDataType = $derived(
		config?.cardDataType === 'subAlbums' || config?.cardDataType === 'photos' || config?.cardDataType === 'both'
			? config.cardDataType
			: 'both'
	);
	const mixedDisplayMode = $derived(config?.mixedDisplayMode === 'interleaved' ? 'interleaved' : 'grouped');
	/** AlbumsGrid sets `albumsGridVariant`; hide "Sub-albums" / "Photos" row titles unless `showHeading` is explicitly true (same for all packs). */
	const showGridSectionHeadings = $derived(
		albumLook.chromeDensity === 'minimal'
			? false
			: config?.albumsGridVariant === true
				? config?.showHeading === true
				: config?.showHeading === false
					? false
					: config?.showHeading === true
						? true
						: config?.showSectionLabels !== false
	);
	const albumCardLayout = $derived((config?.albumCardLayout === 'row' ? 'row' : 'stack') as 'stack' | 'row');
	const themeAlbumCard = $derived($siteConfigData?.template?.albumCard);
	const themePhotoCard = $derived($siteConfigData?.template?.photoCard);
	const moduleAlbumCard = $derived(config?.albumCard ?? config?.albumCardVariant);
	const modulePhotoCard = $derived(config?.photoCard ?? config?.photoGridVariant);
	const albumCardVisual = $derived(
		resolveAlbumCardVariant(
			moduleAlbumCard,
			albumLook.albumCard ?? themeAlbumCard,
			albumGridPack,
			noirAlbumGrid,
			albumCardLayout
		)
	);
	const photoGridVisual = $derived(
		resolvePhotoGridVariant(modulePhotoCard, albumLook.photoCard ?? themePhotoCard, albumGridPack)
	);
	const photoGridForLayout = $derived(
		mixedDisplayMode === 'interleaved' &&
			(photoGridVisual === 'largePreview' || photoGridVisual === 'justifiedRows')
			? 'default'
			: photoGridVisual
	);
	const photoCardPres = $derived(photoCardPresentation(photoGridForLayout));
	const photoCardCaption = $derived(albumLook.captionPlacement ?? photoCardCaptionPlacement(photoGridForLayout));

	const albumListBaseClass = $derived.by(() => {
		if (albumCardVisual === 'compactList') {
			return 'pb-albumGallery__list pb-albumGallery__list--compactAlbums';
		}
		if (albumCardLayout === 'row' || albumCardVisual === 'editorialList') {
			return 'pb-albumGallery__list pb-albumGallery__list--row';
		}
		const portraitExtra = albumCardVisual === 'portraitGrid' ? ' pb-albumGallery__list--portraitAlbums' : '';
		return `pb-albumGallery__list pb-albumGallery__list--grid${portraitExtra}`;
	});

	const photosGridModifierClass = $derived.by(() => {
		const v = photoGridForLayout;
		if (v === 'squareTight') return 'pb-albumGallery__list--photosSquareTight';
		if (v === 'landscape43') return 'pb-albumGallery__list--photosLandscape43';
		if (v === 'portrait34') return 'pb-albumGallery__list--photosPortrait34';
		if (v === 'masonry') return 'pb-albumGallery__list--photosMasonry';
		return '';
	});

	const groupedPhotosListClass = $derived(
		['pb-albumGallery__list', 'pb-albumGallery__list--photos', photosGridModifierClass]
			.filter(Boolean)
			.join(' ')
	);
	const interleavedListClass = $derived([albumListBaseClass, photosGridModifierClass].filter(Boolean).join(' '));

	const albumGallerySectionClass = $derived(
		[
			'pb-albumGallery',
			'pb-albumGallery--lookDensity',
			`pb-albumGallery--look-${albumLook.id}`,
			noirAlbumGrid ? 'pb-albumGallery--noirGrid' : '',
			albumCardVisual === 'bareSquare' && !noirAlbumGrid ? 'pb-albumGallery--bareSquareAlbums' : '',
		]
			.filter(Boolean)
			.join(' ')
	);
	const albumLookGapStyle = $derived(
		`--pb-look-gap:${albumLook.gapPx}px;--pb-look-gap-mobile:${albumLook.mobileGapPx}px`
	);

	const largePreviewHeroAspectClass = $derived('pb-albumGallery__aspect pb-albumGallery__aspect--video');

	const sortBy = $derived(
		config?.sortBy === 'order' ||
			config?.sortBy === 'name' ||
			config?.sortBy === 'photoCount' ||
			config?.sortBy === 'createdAt' ||
			config?.sortBy === 'lastPhotoDate'
			? config.sortBy
			: 'manual'
	);
	const sortDirection = $derived(config?.sortDirection === 'desc' ? 'desc' : 'asc');
	/** Cap for root/featured/selected grids only; album detail (`current`) shows all loaded photos + load more. */
	const maxItems = $derived(Math.min(500, Math.max(1, Number(config?.limit) || 12)));
	const albumListSliceCap = $derived(albumSource === 'current' ? Number.POSITIVE_INFINITY : maxItems);

	const sortedAlbums = $derived.by(() => {
		const list: AlbumCard[] = Array.isArray(albums) ? [...albums] : [];
		const cap = albumListSliceCap;
		if (sortBy === 'manual') {
			// "Manual" should respect explicit per-item order when present.
			// Fall back to source order for items without order.
			const withIndex = list.map((item, idx) => ({ item, idx }));
			withIndex.sort((a, b) => {
				const aoRaw = Number((a.item as any).order);
				const boRaw = Number((b.item as any).order);
				const ao = Number.isFinite(aoRaw) ? aoRaw : Number.POSITIVE_INFINITY;
				const bo = Number.isFinite(boRaw) ? boRaw : Number.POSITIVE_INFINITY;
				if (ao !== bo) return ao - bo;
				return a.idx - b.idx;
			});
			return withIndex.map((x) => x.item).slice(0, cap);
		}

		const dir = sortDirection === 'desc' ? -1 : 1;
		list.sort((a, b) => {
			if (sortBy === 'name') {
				return getAlbumName(a).localeCompare(getAlbumName(b), undefined, { sensitivity: 'base' }) * dir;
			}
			if (sortBy === 'photoCount') {
				const ap = Number((a as any).photoCount) || 0;
				const bp = Number((b as any).photoCount) || 0;
				return ((ap - bp) || getAlbumName(a).localeCompare(getAlbumName(b))) * dir;
			}
			if (sortBy === 'createdAt') {
				return (((new Date(a.createdAt ?? 0).getTime()) - (new Date(b.createdAt ?? 0).getTime())) || getAlbumName(a).localeCompare(getAlbumName(b))) * dir;
			}
			if (sortBy === 'lastPhotoDate') {
				return (((new Date(a.lastPhotoDate ?? 0).getTime()) - (new Date(b.lastPhotoDate ?? 0).getTime())) || getAlbumName(a).localeCompare(getAlbumName(b))) * dir;
			}
			const ao = Number((a as any).order) || 0;
			const bo = Number((b as any).order) || 0;
			return ((ao - bo) || getAlbumName(a).localeCompare(getAlbumName(b))) * dir;
		});
		return list.slice(0, cap);
	});

	const coverAspectClass = $derived(
		coverAspect === 'square'
			? 'pb-albumGallery__aspect pb-albumGallery__aspect--square'
			: coverAspect === 'portrait'
				? 'pb-albumGallery__aspect pb-albumGallery__aspect--portrait'
				: 'pb-albumGallery__aspect pb-albumGallery__aspect--video'
	);

	const albumCardCoverAspectClass = $derived(
		albumCardVisual === 'portraitGrid'
			? 'pb-albumGallery__aspect pb-albumGallery__aspect--portrait'
			: albumCardVisual === 'permanentOverlay'
				? 'pb-albumGallery__aspect pb-albumGallery__aspect--square'
				: albumCardVisual === 'roundedCard' || albumCardVisual === 'editorialList'
					? 'pb-albumGallery__aspect pb-albumGallery__aspect--landscape43'
					: coverAspectClass
	);

	const photoCoverAspectClass = $derived(
		photoGridForLayout === 'landscape43'
			? 'pb-albumGallery__aspect pb-albumGallery__aspect--landscape43'
			: photoGridForLayout === 'portrait34'
				? 'pb-albumGallery__aspect pb-albumGallery__aspect--portrait'
				: photoGridForLayout === 'squareTight' || photoGridForLayout === 'justifiedRows'
					? 'pb-albumGallery__aspect pb-albumGallery__aspect--square'
					: coverAspectClass
	);

	const albumItems = $derived(sortedAlbums.filter((item) => item.cardType !== 'photo'));
	const photoItems = $derived(sortedAlbums.filter((item) => item.cardType === 'photo'));
	const albumPhotoGroups = $derived(serializeAlbumPhotoGroups(currentAlbum?.photoGroups));
	const photoGroupLayout = $derived(
		albumSource === 'current' && albumPhotoGroups.length > 0
			? partitionPhotosByGroups(photoItems, albumPhotoGroups)
			: null
	);
	const orderedPhotoItems = $derived(
		photoGroupLayout
			? [...photoGroupLayout.groups.flatMap((section) => section.photos), ...photoGroupLayout.ungrouped]
			: photoItems
	);
	// Get album alias from page context (URL parameter), with URL fallback.
	const currentAlbumAlias = $derived.by(() => {
		const fromData =
			(typeof data?.params?.albumAlias === 'string' && data.params.albumAlias.trim()) ||
			(typeof data?.params?.alias === 'string' && data.params.alias.trim()) ||
			(typeof data?.albumAlias === 'string' && data.albumAlias.trim()) ||
			(typeof data?.alias === 'string' && data.alias.trim()) ||
			(typeof data?.routeParams?.albumAlias === 'string' && data.routeParams.albumAlias.trim()) ||
			'';
		if (fromData) return fromData;
		const fromRoute = albumSlugFromRouteParams(page?.params);
		if (fromRoute) return fromRoute;
		if (browser && typeof window !== 'undefined') {
			const path = window.location.pathname || '';
			const match = path.match(/^\/albums\/([^/?#]+)/);
			if (match?.[1]) return decodeURIComponent(match[1]);
		}
		return null;
	});

	const PHOTO_PAGE_SIZE = 100;

	const currentAlbumTitleText = $derived(currentAlbum ? MultiLangUtils.getTextValue(currentAlbum?.name, $currentLanguage) : '');
	const currentAlbumDescriptionHTML = $derived(
		currentAlbum?.description
			? MultiLangUtils.getHTMLValue(currentAlbum.description, $currentLanguage)
			: ''
	);
	const currentAlbumDescriptionText = $derived(stripHtml(currentAlbumDescriptionHTML));
	const currentAlbumLeadingPhotoUrl = $derived(getCurrentAlbumLeadingPhotoUrl(currentAlbum, albums));
	const currentAlbumHeroImage = $derived(
		currentAlbumLeadingPhotoUrl ||
			getCurrentAlbumCoverImage(currentAlbum) ||
			coverImages[currentAlbum?._id ?? ''] ||
			''
	);
	const currentAlbumPhotoCount = $derived(Number(currentAlbum?.photoCount) || 0);
	const loadedPhotoCount = $derived(sortedAlbums.filter((a) => a.cardType === 'photo').length);
	const showAlbumLoadMore = $derived(
		albumSource === 'current' &&
			currentAlbumPagination != null &&
			currentAlbumPagination.page < currentAlbumPagination.pages
	);
	// Prefer sub-albums count from the fetched payload (we store it on `currentAlbum` when available).
	const currentAlbumSubAlbumCount = $derived(Number((currentAlbum as any)?.childAlbumCount) || 0);
	const currentAlbumStatsText = $derived.by(() => {
		const parts: string[] = [];
		if (currentAlbumPhotoCount > 0) {
			parts.push(`${currentAlbumPhotoCount} ${currentAlbumPhotoCount === 1 ? 'photo' : 'photos'}`);
		}
		if (currentAlbumSubAlbumCount > 0) {
			parts.push(
				`${currentAlbumSubAlbumCount} ${currentAlbumSubAlbumCount === 1 ? 'sub-album' : 'sub-albums'}`
			);
		}
		return parts.join(' · ');
	});
	const collabVis = $derived(resolveCollaborationVisibility($siteConfigData?.features));
	const isAuthed = $derived($auth.authenticated && !!$auth.user);
	const canModerateAlbum = $derived(
		!!(
			isAuthed &&
			$auth.user &&
			currentAlbum &&
			($auth.user.role === 'admin' || $auth.user.id === currentAlbum.createdBy)
		)
	);
	const showCollabPanel = $derived(
		albumSource === 'current' &&
			!!currentAlbum &&
			anyCollaborationSectionVisible(collabVis, isAuthed, !!canModerateAlbum)
	);

	let lightboxOpen = $state(false);
	let lightboxIndex = $state(0);
	/** Photo grids mount after a group is opened, so the first paint is only the accordion headers. */
	let mountedPhotoGroups = $state<Record<string, boolean>>({});
	let backgroundPagesStopped = $state(false);
	let photoGroupAlbumKey = '';
	const prefetchedThumbs = new Set<string>();

	function albumEditorialIndex(list: AlbumCard[], index: number): number {
		let n = 0;
		for (let j = 0; j < index; j++) {
			if (list[j]?.cardType !== 'photo') n++;
		}
		return n + 1;
	}

	function openLightboxForPhoto(album: AlbumCard) {
		const idx = album?._id != null ? lightboxIndexById.get(String(album._id)) : undefined;
		lightboxIndex = typeof idx === 'number' ? idx : 0;
		lightboxOpen = true;
	}

	function stripHtml(value: string): string {
		return String(value ?? '')
			.replace(/<[^>]*>/g, ' ')
			.replace(/&nbsp;/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
	}

	function getCurrentAlbumCoverImage(album: any): string {
		if (!album || typeof album !== 'object') return '';
		return (
			album.coverUrl ||
			album.coverImage ||
			album.coverImageUrl ||
			album.thumbnailUrl ||
			album.previewUrl ||
			album.imageUrl ||
			''
		);
	}

	function getCurrentAlbumLeadingPhotoUrl(
		album: any,
		items: AlbumCard[]
	): string {
		if (!album || typeof album !== 'object') return '';
		const photos = (Array.isArray(items) ? items : []).filter(
			(item) => item.cardType === 'photo'
		) as any[];
		if (photos.length === 0) return '';

		const coverPhotoId = String(album?.coverPhotoId ?? '').trim();
		const byCoverId = coverPhotoId
			? photos.find((p) => String(p?._id ?? '') === coverPhotoId)
			: undefined;
		const leading = byCoverId ?? photos.find((p) => p?.isLeading === true);
		if (!leading) return '';
		return (
			getPhotoUrl(leading, { preferThumbnail: true, thumbnailSize: 'medium' }) ||
			getPhotoFullUrl(leading) ||
			leading.coverUrl ||
			''
		);
	}

	// Lightbox follows the on-page photo order (groups, then leftovers).
	const lightboxPhotosSource = $derived(orderedPhotoItems);
	const lightboxIndexById = $derived.by(() => {
		const m = new Map<string, number>();
		lightboxPhotosSource.forEach((p, idx) => {
			const id = (p as any)?._id;
			if (id != null) m.set(String(id), idx);
		});
		return m;
	});

	const lightboxPhotos = $derived(
		lightboxPhotosSource.map((p: any) => {
			const isVideo = (p as any)?.mediaType === 'video';
			return {
				_id: p?._id,
				// For videos we bypass photoUrl helpers and use the raw storage URL directly.
				url: isVideo ? (p?.storage?.url ?? '') : getPhotoFullUrl(p),
				// For videos this becomes the `<video poster="">` — the captured leading image.
				thumbnailUrl: isVideo
					? (typeof (p as any)?.poster?.url === 'string' ? (p as any).poster.url : '')
					: getPhotoUrl(p, { preferThumbnail: true }),
				title: p?.title ?? p?.name ?? p?.filename ?? p?.originalName ?? '',
				description: p?.description,
				takenAt: p?.exif?.dateTimeOriginal,
				exif: p?.exif,
				iptcXmp: p?.iptcXmp,
				rotation: p?.rotation,
				metadata: p?.metadata,
				storage: p?.storage,
				faceRecognition: p?.faceRecognition,
				mediaType: isVideo ? ('video' as const) : ('photo' as const),
				mimeType: p?.mimeType,
				duration: p?.duration
			};
		})
	);

	const effectiveSelectedAlbums = $derived(
		albumSource === 'selected'
			? Array.isArray(selectedAlbums)
				? selectedAlbums
				: selectedAlbums
					? [selectedAlbums]
					: []
			: []
	);

	const currentAlbumKey = $derived(albumSource === 'current' ? `current:${currentAlbumAlias || 'none'}` : '');
	const injectedAlbumsSig = $derived.by(() => {
		const d = data as { albums?: unknown; albumListLoading?: boolean; albumListError?: string | null } | null | undefined;
		if (d != null && Array.isArray(d.albums)) {
			const ids = (d.albums as { _id?: string }[]).map((a) => a?._id ?? '');
			return `inj:${JSON.stringify(ids)}:${d.albumListLoading === true}:${d.albumListError ?? ''}`;
		}
		return 'no-inj';
	});
	const albumsReloadKey = $derived.by(() => {
		if (albumSource === 'selected') {
			return `selected:${JSON.stringify(effectiveSelectedAlbums)}`;
		}
		if (albumSource === 'current') {
			return currentAlbumKey;
		}
		if (injectedAlbumsSig !== 'no-inj') {
			return injectedAlbumsSig;
		}
		return albumSource;
	});
	$effect(() => {
		if (!browser) return;
		if (albumsReloadKey === lastAlbumsReloadKey) return;
		lastAlbumsReloadKey = albumsReloadKey;
		void loadAlbums();
	});

	function albumFromApi(raw: any): any | null {
		if (!raw || typeof raw !== 'object') return null;
		if (raw.data && typeof raw.data === 'object' && (raw.data._id || raw.data.alias)) return raw.data;
		if (raw._id || raw.alias) return raw;
		return null;
	}

	function parentIdOf(album: any): string {
		const parent = album?.parentAlbumId;
		if (!parent) return '';
		if (typeof parent === 'string') return parent;
		if (typeof parent === 'object' && parent._id) return String(parent._id);
		return String(parent);
	}

	function crumbsFromAncestors(ancestors: any[]): AlbumPathCrumb[] {
		return [
			{ href: '/albums', label: $t('navigation.albums') },
			...ancestors.map((p) => ({
				href: `/albums/${encodeURIComponent(p.alias || p._id)}`,
				label: getAlbumName(p) || p.alias || 'Album'
			}))
		];
	}

	let albumPathLoadId = 0;
	async function loadAlbumPath(album: any) {
		const loadId = ++albumPathLoadId;
		if (!album) {
			albumPathCrumbs = crumbsFromAncestors([]);
			return;
		}
		if (Array.isArray(album.ancestorAlbums)) {
			albumPathCrumbs = crumbsFromAncestors(album.ancestorAlbums);
			return;
		}
		const parents: any[] = [];
		const seen = new Set<string>();
		let parentId = parentIdOf(album);
		while (parentId && !seen.has(parentId) && parents.length < 20) {
			seen.add(parentId);
			try {
				const res = await fetch(`/api/albums/${encodeURIComponent(parentId)}`, {
					credentials: 'include'
				});
				if (!res.ok) break;
				const parent = albumFromApi(await res.json().catch(() => null));
				if (!parent) break;
				parents.push(parent);
				parentId = parentIdOf(parent);
			} catch (err) {
				logger.error('Failed to load parent album for path:', err);
				break;
			}
		}
		if (loadId !== albumPathLoadId) return;
		albumPathCrumbs = crumbsFromAncestors(parents.reverse());
	}

	$effect(() => {
		if (!browser) return;
		const album = currentAlbum;
		$currentLanguage;
		void loadAlbumPath(album);
	});

	async function loadAlbums() {
		const d = data as {
			albums?: unknown;
			albumListLoading?: boolean;
			albumListError?: string | null;
		} | null | undefined;
		if (
			d != null &&
			Array.isArray(d.albums) &&
			albumSource !== 'current' &&
			albumSource !== 'selected'
		) {
			listError = typeof d.albumListError === 'string' && d.albumListError.trim() ? d.albumListError : null;
			if (listError) {
				albums = [];
				loading = false;
				currentAlbum = null;
				return;
			}
			loading = d.albumListLoading === true;
			if (loading) {
				albums = [];
				currentAlbum = null;
				return;
			}
			albums = d.albums as AlbumCard[];
			currentAlbum = null;
			if (albums.some((item) => item.cardType !== 'photo')) {
				await fetchCoverImages();
			}
			loading = false;
			return;
		}

		listError = null;
		loading = true;
		currentAlbumPagination = null;
		try {
			if (albumSource === 'current' && currentAlbumAlias) {
				// Fetch the current album from URL alias
				try {
					const response = await fetch(
						`/api/albums/${encodeURIComponent(currentAlbumAlias)}/data?page=1&limit=${PHOTO_PAGE_SIZE}&t=${Date.now()}`,
						{
							credentials: 'include',
						}
					);
					if (response.ok) {
						const result = await response.json();
						const albumData = result.success ? result.data : result;
						if (albumData?.album) {
							currentAlbumPagination =
								albumData.pagination && typeof albumData.pagination.pages === 'number'
									? albumData.pagination
									: null;
							// Keep a stable "current album" object for header rendering.
							currentAlbum = { ...albumData.album, childAlbumCount: Array.isArray(albumData.subAlbums) ? albumData.subAlbums.length : (albumData.album as any)?.childAlbumCount };
							if (Array.isArray((albumData.album as any)?.ancestorAlbums)) {
								albumPathCrumbs = crumbsFromAncestors((albumData.album as any).ancestorAlbums);
							}
							const subAlbums = Array.isArray(albumData.subAlbums)
								? albumData.subAlbums.map((item: any) => ({ ...item, cardType: 'subAlbum' as const }))
								: [];
							const photos = Array.isArray(albumData.photos) ? mapFetchedPhotosToAlbumCards(albumData.photos) : [];
							const videos = Array.isArray(albumData.videos) ? mapFetchedVideosToAlbumCards(albumData.videos) : [];
							const media = [...photos, ...videos];
							if (cardDataType === 'subAlbums') albums = subAlbums;
							else if (cardDataType === 'photos') albums = media;
							else albums = [...subAlbums, ...media];
							if (albums.some((item) => item.cardType === 'subAlbum')) {
								void fetchCoverImages();
							}
						}
					} else if (response.status === 404) {
						logger.warn(`Album not found: ${currentAlbumAlias}`);
						albums = [];
						currentAlbum = null;
						currentAlbumPagination = null;
					}
				} catch (err) {
					logger.error(`Failed to fetch current album ${currentAlbumAlias}:`, err);
					albums = [];
					currentAlbum = null;
					currentAlbumPagination = null;
				}
			} else if (albumSource === 'selected' && effectiveSelectedAlbums && effectiveSelectedAlbums.length > 0) {
				currentAlbum = null;
				const albumPromises = effectiveSelectedAlbums.map(async (albumId) => {
					try {
						const response = await fetch(`/api/albums/${albumId}`);
						if (response.ok) {
							return await response.json();
						}
					} catch (err) {
						logger.error(`Failed to fetch album ${albumId}:`, err);
					}
					return null;
				});

				const fetchedAlbums = await Promise.all(albumPromises);
				albums = fetchedAlbums.filter(
					(album) => album && (album.isPublic || album.isFeatured)
				);

				if (albums.length > 0) {
					void fetchCoverImages();
				}
			} else {
				currentAlbum = null;
				if (albumSource === 'root') {
					// For 'root', fetch only root-level albums (parentAlbumId=null)
					try {
						const response = await fetch('/api/albums?parentId=root');
						if (response.ok) {
							const result = await response.json();
							logger.debug('[AlbumGallery] Root albums response:', result);
							if (Array.isArray(result)) {
								albums = result;
								logger.debug(`[AlbumGallery] Loaded ${result.length} root albums (direct array)`);
							} else if (result.success && Array.isArray(result.data)) {
								albums = result.data;
								logger.debug(`[AlbumGallery] Loaded ${result.data.length} root albums (from result.data)`);
							} else if (result.data && Array.isArray(result.data)) {
								albums = result.data;
								logger.debug(`[AlbumGallery] Loaded ${result.data.length} root albums (from result.data fallback)`);
							} else {
								logger.warn('[AlbumGallery] Unexpected root albums response format:', result);
								albums = [];
							}
						} else {
							const errorText = await response.text();
							logger.error(`[AlbumGallery] Failed to fetch root albums: ${response.status} ${response.statusText}`, errorText);
							albums = [];
						}
					} catch (err) {
						logger.error('[AlbumGallery] Error fetching root albums:', err);
						albums = [];
					}
				} else {
					// For 'featured' or other cases, fetch hierarchy and flatten recursively
					const response = await fetch('/api/albums/hierarchy?includePrivate=false');
					if (response.ok) {
						const result = await response.json();
						const albumsData = result.success ? result.data : (result.data || result);
						if (Array.isArray(albumsData)) {
							// Flatten recursively
							const flattenAlbums = (items: any[]): any[] => {
								let resultList: any[] = [];
								for (const album of items) {
									if (album.isPublic || album.isFeatured) {
										resultList.push(album);
									}
									if (album.children && album.children.length > 0) {
										resultList = resultList.concat(flattenAlbums(album.children));
									}
								}
								return resultList;
							};
							albums = flattenAlbums(albumsData);
							if (albumSource === 'featured') {
								albums = albums.filter((a) => a.isFeatured);
							}
						}
					}
				}

				if (albums.length > 0) {
					void fetchCoverImages();
				}
			}
		} catch (err) {
			logger.error('Failed to load albums:', err);
			albums = [];
		} finally {
			loading = false;
		}
	}

	function mapFetchedPhotosToAlbumCards(raw: any[]): AlbumCard[] {
		return raw.map((item: any) => ({
			...item,
			cardType: 'photo' as const,
			name: item?.title ?? item?.name ?? item?.filename ?? item?.originalName ?? 'Photo',
			description: item?.description,
			order: typeof item?.order === 'number' ? item.order : (typeof item?.photoOrder === 'number' ? item.photoOrder : undefined),
			coverUrl: item?.thumbnailUrl || item?.previewUrl || ''
		}));
	}

	/**
	 * Videos are folded into the same card list as photos (with `cardType: 'photo'`)
	 * so every render path (justified rows, grouped grid, interleaved) picks them up
	 * without branching. `mediaType: 'video'` is the discriminator PhotoCard and
	 * PhotoLightbox use to swap in video-specific rendering.
	 */
	function mapFetchedVideosToAlbumCards(raw: any[]): AlbumCard[] {
		return raw.map((item: any) => ({
			...item,
			cardType: 'photo' as const,
			mediaType: 'video' as const,
			name: item?.title ?? item?.name ?? item?.filename ?? item?.originalName ?? 'Video',
			description: item?.description,
			// Use the uploaded poster (captured frame) when present; PhotoCard falls back
			// to the black play-icon placeholder when the string is empty.
			coverUrl: typeof item?.poster?.url === 'string' ? item.poster.url : ''
		}));
	}

	async function loadMorePhotosForCurrentAlbum(): Promise<boolean> {
		if (
			!currentAlbum?._id ||
			!currentAlbumPagination ||
			loadingMorePhotos ||
			currentAlbumPagination.page >= currentAlbumPagination.pages
		) {
			return true;
		}
		const albumId = String(currentAlbum._id);
		const nextPage = currentAlbumPagination.page + 1;
		loadingMorePhotos = true;
		try {
			const res = await fetch(
				`/api/albums/${encodeURIComponent(albumId)}/data?page=${nextPage}&limit=${PHOTO_PAGE_SIZE}&t=${Date.now()}`,
				{ cache: 'no-store', credentials: 'include' }
			);
			if (!res.ok) return false;
			const result = await res.json().catch(() => ({}));
			const albumData = result.success ? result.data : result;
			const newPhotosRaw = Array.isArray(albumData?.photos) ? albumData.photos : [];
			const newPhotoCards = mapFetchedPhotosToAlbumCards(newPhotosRaw);
			const existingIds = new Set(
				albums.filter((a) => a.cardType === 'photo').map((a) => String((a as any)._id ?? ''))
			);
			const mergedNew = newPhotoCards.filter((p) => p._id != null && !existingIds.has(String(p._id)));
			const subOnly = albums.filter((a) => a.cardType !== 'photo');
			const existingPhotos = albums.filter((a) => a.cardType === 'photo');
			albums = [...subOnly, ...existingPhotos, ...mergedNew];
			if (albumData?.pagination && typeof albumData.pagination.pages === 'number') {
				currentAlbumPagination = albumData.pagination;
			} else {
				currentAlbumPagination = { ...currentAlbumPagination, page: nextPage };
			}
			return true;
		} catch (e) {
			logger.error('[AlbumGallery] load more photos failed:', e);
			return false;
		} finally {
			loadingMorePhotos = false;
		}
	}

	function markGroupMounted(id: string, event: Event) {
		const open = (event.currentTarget as HTMLDetailsElement).open;
		if (!open || mountedPhotoGroups[id]) return;
		mountedPhotoGroups = { ...mountedPhotoGroups, [id]: true };
	}

	const randomLeadByGroup = new Map<string, string>();

	function groupLeadingUrl(
		group: { _id?: string; leadingPhotoId?: string | null; leadingPhoto?: Record<string, unknown> | null },
		photos: AlbumCard[],
	): string {
		const explicitId = group.leadingPhotoId ? String(group.leadingPhotoId) : '';
		const attached = group.leadingPhoto as AlbumCard | undefined;
		const attachedId = attached?._id ? String(attached._id) : '';
		const preferredId = explicitId || attachedId;
		const loaded = preferredId
			? photos.find((photo) => String(photo._id ?? '') === preferredId)
			: undefined;
		let source = (loaded || attached) as AlbumCard | undefined;
		if (!source && !explicitId && browser && photos.length > 0) {
			const groupKey = group._id ? String(group._id) : '';
			const cachedId = groupKey ? randomLeadByGroup.get(groupKey) : '';
			source = cachedId ? photos.find((photo) => String(photo._id ?? '') === cachedId) : undefined;
			if (!source) {
				source = photos[Math.floor(Math.random() * photos.length)];
				if (groupKey && source?._id) randomLeadByGroup.set(groupKey, String(source._id));
			}
		}
		if (!source) return '';
		return getPhotoGridUrl(source, '') || (typeof source.coverUrl === 'string' ? source.coverUrl : '');
	}

	function groupThumbUrl(photo: AlbumCard): string {
		if ((photo as { mediaType?: string }).mediaType === 'video') {
			return typeof photo.coverUrl === 'string' ? photo.coverUrl : '';
		}
		return getPhotoGridUrl(photo, '') || (typeof photo.coverUrl === 'string' ? photo.coverUrl : '');
	}

	$effect(() => {
		const key = currentAlbum?._id ? String(currentAlbum._id) : '';
		if (key === photoGroupAlbumKey) return;
		photoGroupAlbumKey = key;
		mountedPhotoGroups = {};
		backgroundPagesStopped = false;
		prefetchedThumbs.clear();
		randomLeadByGroup.clear();
	});

	$effect(() => {
		if (!browser || !photoGroupLayout || backgroundPagesStopped || loading || loadingMorePhotos) return;
		if (!currentAlbumPagination || currentAlbumPagination.page >= currentAlbumPagination.pages) return;
		const before = currentAlbumPagination.page;
		const timer = window.setTimeout(() => {
			void loadMorePhotosForCurrentAlbum().then((ok) => {
				if (!ok || (currentAlbumPagination?.page ?? 0) <= before) backgroundPagesStopped = true;
			});
		}, 250);
		return () => window.clearTimeout(timer);
	});

	$effect(() => {
		if (!browser || !photoGroupLayout) return;
		const queue = orderedPhotoItems.map(groupThumbUrl).filter((url) => url && !prefetchedThumbs.has(url));
		if (queue.length === 0) return;
		let cancelled = false;
		let timer = 0;
		let idleId = 0;
		const pump = () => {
			if (cancelled) return;
			for (let n = 0; n < 2 && queue.length > 0; n++) {
				const url = queue.shift();
				if (!url || prefetchedThumbs.has(url)) continue;
				prefetchedThumbs.add(url);
				const img = new Image();
				img.decoding = 'async';
				img.src = url;
			}
			if (queue.length === 0) return;
			if ('requestIdleCallback' in window) {
				idleId = window.requestIdleCallback(pump, { timeout: 800 });
			} else {
				timer = window.setTimeout(pump, 80);
			}
		};
		timer = window.setTimeout(pump, 200);
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
			if (idleId && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId);
		};
	});

	async function fetchCoverImages() {
		if (albums.length === 0) return;

		try {
			const response = await fetch('/api/albums/cover-images', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ albumIds: albums.filter((a) => a.cardType !== 'photo').map((a) => a._id) }),
			});

			if (response.ok) {
				const result = await response.json();
				if (result.success && result.data) {
					coverImages = result.data;
				} else if (result && typeof result === 'object' && !result.success) {
					coverImages = result;
				} else {
					coverImages = {};
				}
			}
		} catch (err) {
			logger.error('Failed to fetch cover images:', err);
			coverImages = {};
		}
	}
</script>

<section class={albumGallerySectionClass} style={albumLookGapStyle}>
	<div class="pb-albumGallery__container">
		{#if listError}
			<p class="pb-albumGallery__injectedError">{listError}</p>
		{/if}
		{#if titleText || descriptionHTML}
			<div class="pb-albumGallery__intro">
				{#if titleText}
					<h2 class="pb-albumGallery__title">
						{titleText}
					</h2>
				{/if}
				{#if descriptionHTML}
					<div class="pb-albumGallery__description">
						{@html descriptionHTML}
					</div>
				{/if}
			</div>
		{/if}

		{#if loading}
			<div class="pb-albumGallery__loading">
				<div class="pb-albumGallery__spinner" role="status" aria-label="Loading"></div>
				<p class="pb-albumGallery__loadingText">Loading galleries...</p>
			</div>
		{:else}
			{#if albumSource === 'current' && currentAlbum}
				{#if showAlbumHero || coverStyle !== 'none'}
				<AlbumCover
					style={coverStyle}
					imageUrl={currentAlbumHeroImage}
					title={showAlbumPageTitle ? currentAlbumTitleText : ''}
					description={showAlbumPageDescription ? currentAlbumDescriptionText : ''}
					stats={showAlbumPageStats ? currentAlbumStatsText : ''}
					path={albumPathCrumbs}
				/>
				{/if}
				{#if albumLook.showSceneNav}
					<AlbumSceneNav albums={albumItems} />
				{/if}
				{#if albumLook.showHighlights}
					<AlbumHighlights
						photos={photoItems}
						limit={albumLook.highlightsCount}
						onopen={(photo) => openLightboxForPhoto(photo)}
					/>
				{/if}
			{/if}

			{#snippet photosGrid(list: AlbumCard[])}
				{#if list.length === 0}
					<!-- empty -->
				{:else if photoGridForLayout === 'justifiedRows'}
					<div class="pb-albumGallery__photosJustified">
						<JustifiedPhotoGrid
							photos={list}
							gapPx={albumLook.gapPx}
							targetRowHeight={220}
							onopen={({ photo }) => openLightboxForPhoto(photo)}
						/>
					</div>
				{:else if photoGridVisual === 'largePreview'}
					<div class="pb-albumGallery__largePreview">
						<div class="pb-albumGallery__largePreviewHero">
							<PhotoCard
								gridIndex={0}
								photo={list[0]}
								coverAspectClass={largePreviewHeroAspectClass}
								cardFieldOrder={photoCardFieldOrder}
								showTitle={showPhotoTitle}
								{showCover}
								showDescription={showPhotoDescription}
								{descriptionLines}
								showFeaturedBadge={showPhotoFeaturedBadge}
								presentation="full"
								onopen={() => openLightboxForPhoto(list[0])}
							/>
						</div>
						{#if list.length > 1}
							<div
								class="pb-albumGallery__largePreviewRest pb-albumGallery__list pb-albumGallery__list--photos"
							>
								{#each list.slice(1) as album, pi}
									<PhotoCard
										gridIndex={pi + 1}
										photo={album}
										coverAspectClass={photoCoverAspectClass}
										cardFieldOrder={photoCardFieldOrder}
										showTitle={showPhotoTitle}
										{showCover}
										showDescription={showPhotoDescription}
										{descriptionLines}
										showFeaturedBadge={showPhotoFeaturedBadge}
										presentation={photoCardPres}
										captionPlacement={photoCardCaption}
										onopen={() => openLightboxForPhoto(album)}
									/>
								{/each}
							</div>
						{/if}
					</div>
				{:else}
					<div class={groupedPhotosListClass}>
						{#each list as album, pi}
							<PhotoCard
								gridIndex={pi}
								photo={album}
								coverAspectClass={photoCoverAspectClass}
								cardFieldOrder={photoCardFieldOrder}
								showTitle={showPhotoTitle}
								{showCover}
								showDescription={showPhotoDescription}
								{descriptionLines}
								showFeaturedBadge={showPhotoFeaturedBadge}
								presentation={photoCardPres}
								captionPlacement={photoCardCaption}
								onopen={() => openLightboxForPhoto(album)}
							/>
						{/each}
					</div>
				{/if}
			{/snippet}

			{#if sortedAlbums.length > 0}
				{#if photoGroupLayout}
					{#if albumItems.length > 0}
						{#if showGridSectionHeadings}
							<h3 class="pb-albumGallery__sectionTitle">
								Sub-albums
							</h3>
						{/if}
						<div class={albumListBaseClass}>
							{#each albumItems as album, ai}
								<AlbumCard
									album={album}
									href={`/albums/${album.alias ?? ''}`}
									coverUrl={coverImages[album._id ?? ''] || ''}
									coverAspectClass={albumCardCoverAspectClass}
									layout={albumCardLayout}
									cardFieldOrder={albumCardFieldOrder}
									showTitle={showAlbumTitle}
									{showCover}
									showDescription={showAlbumDescription}
									{descriptionLines}
									{showPhotoCount}
									showFeaturedBadge={showAlbumFeaturedBadge}
									variant={albumCardVisual}
									editorialIndex={albumCardVisual === 'editorialList' ? ai + 1 : undefined}
								/>
							{/each}
						</div>
					{/if}
					{#each photoGroupLayout.groups as section (section.group._id)}
						{#if section.photos.length > 0 || (section.group.photoIds?.length ?? 0) > 0}
							{@const groupTitle = MultiLangUtils.getTextValue(section.group.title, $currentLanguage)}
							{@const locationLabel = section.group.location
								? locationHierarchyLabel(section.group.location, $currentLanguage)
								: ''}
							{@const groupCount = section.group.photoIds?.length || section.photos.length}
							{@const groupDescription = MultiLangUtils.getHTMLValue(section.group.description, $currentLanguage)}
							{@const leadingUrl = groupLeadingUrl(section.group, section.photos)}
							<details
								class="pb-albumPhotoGroup"
								ontoggle={(event) => markGroupMounted(section.group._id, event)}
							>
								<summary>
									<span class="pb-albumPhotoGroup__head">
										<span class="pb-albumPhotoGroup__summaryText">
											<h3 class="pb-albumPhotoGroup__title">{groupTitle || 'Photos'}</h3>
											<p class="pb-albumPhotoGroup__meta">
												{groupCount}
												{#if locationLabel}
													{' · '}{locationLabel}
												{/if}
											</p>
										</span>
										<span class="pb-albumPhotoGroup__chevron" aria-hidden="true"></span>
									</span>
									{#if groupDescription || leadingUrl}
										<div
											class="pb-albumPhotoGroup__lead"
											class:pb-albumPhotoGroup__lead--paired={Boolean(
												groupDescription && leadingUrl
											)}
										>
											{#if groupDescription}
												<div
													class="pb-albumPhotoGroup__desc"
													onclick={(event) => event.stopPropagation()}
												>
													{@html groupDescription}
												</div>
											{/if}
											{#if leadingUrl}
												<img
													class="pb-albumPhotoGroup__leadPhoto"
													src={leadingUrl}
													alt=""
													onclick={(event) => event.stopPropagation()}
												/>
											{/if}
										</div>
									{/if}
								</summary>
								{#if mountedPhotoGroups[section.group._id]}
									<div class="pb-albumPhotoGroup__panel">
										{@render photosGrid(section.photos)}
									</div>
								{/if}
							</details>
						{/if}
					{/each}
					{#if photoGroupLayout.ungrouped.length > 0}
						<details class="pb-albumPhotoGroup" ontoggle={(event) => markGroupMounted('__ungrouped', event)}>
							<summary>
								<span class="pb-albumPhotoGroup__summaryText">
									<h3 class="pb-albumPhotoGroup__title">Photos</h3>
									<p class="pb-albumPhotoGroup__meta">{photoGroupLayout.ungrouped.length}</p>
								</span>
								<span class="pb-albumPhotoGroup__chevron" aria-hidden="true"></span>
							</summary>
							{#if mountedPhotoGroups['__ungrouped']}
								<div class="pb-albumPhotoGroup__panel">
									{@render photosGrid(photoGroupLayout.ungrouped)}
								</div>
							{/if}
						</details>
					{/if}
				{:else if cardDataType === 'both' && mixedDisplayMode === 'grouped'}
					{#if albumItems.length > 0}
						{#if showGridSectionHeadings}
							<h3 class="pb-albumGallery__sectionTitle">
								Sub-albums
							</h3>
						{/if}
						<div class={albumListBaseClass}>
							{#each albumItems as album, ai}
								<AlbumCard
									album={album}
									href={`/albums/${album.alias ?? ''}`}
									coverUrl={coverImages[album._id ?? ''] || ''}
									coverAspectClass={albumCardCoverAspectClass}
									layout={albumCardLayout}
									cardFieldOrder={albumCardFieldOrder}
									showTitle={showAlbumTitle}
									{showCover}
									showDescription={showAlbumDescription}
									{descriptionLines}
									{showPhotoCount}
									showFeaturedBadge={showAlbumFeaturedBadge}
									variant={albumCardVisual}
									editorialIndex={albumCardVisual === 'editorialList' ? ai + 1 : undefined}
								/>
							{/each}
						</div>
					{/if}
					{#if photoItems.length > 0}
						{#if showGridSectionHeadings}
							<h3 class="pb-albumGallery__sectionTitle">
								Photos
							</h3>
						{/if}
						{@render photosGrid(photoItems)}
					{/if}
				{:else}
					<div class={interleavedListClass}>
						{#each sortedAlbums as album, si}
							{#if album.cardType === 'photo'}
								<PhotoCard
									gridIndex={si}
									photo={album}
									coverAspectClass={photoCoverAspectClass}
									cardFieldOrder={photoCardFieldOrder}
									showTitle={showPhotoTitle}
									{showCover}
									showDescription={showPhotoDescription}
									{descriptionLines}
									showFeaturedBadge={showPhotoFeaturedBadge}
									presentation={photoCardPres}
									captionPlacement={photoCardCaption}
									onopen={() => openLightboxForPhoto(album)}
								/>
							{:else}
								<AlbumCard
									album={album}
									href={`/albums/${album.alias ?? ''}`}
									coverUrl={coverImages[album._id ?? ''] || ''}
									coverAspectClass={albumCardCoverAspectClass}
									layout={albumCardLayout}
									cardFieldOrder={albumCardFieldOrder}
									showTitle={showAlbumTitle}
									{showCover}
									showDescription={showAlbumDescription}
									{descriptionLines}
									{showPhotoCount}
									showFeaturedBadge={showAlbumFeaturedBadge}
									variant={albumCardVisual}
									editorialIndex={albumCardVisual === 'editorialList'
										? albumEditorialIndex(sortedAlbums, si)
										: undefined}
								/>
							{/if}
						{/each}
					</div>
				{/if}
				{#if showAlbumLoadMore && (!photoGroupLayout || backgroundPagesStopped)}
					<div class="pb-albumGallery__loadMoreWrap">
						<button
							type="button"
							class="pb-albumGallery__loadMore"
							disabled={loadingMorePhotos}
							onclick={loadMorePhotosForCurrentAlbum}
						>
							{loadingMorePhotos
								? 'Loading…'
								: `Load more photos (${loadedPhotoCount} / ${currentAlbumPagination?.total ?? loadedPhotoCount})`}
						</button>
					</div>
				{/if}
			{:else}
				<div class="pb-albumGallery__empty">
					<p class="pb-albumGallery__emptyText">No public albums available at the moment.</p>
					<a href="/albums" class="pb-albumGallery__emptyCta">
						Browse Albums
					</a>
				</div>
			{/if}
		{/if}
	</div>
</section>

{#if lightboxOpen && lightboxPhotos.length > 0}
	<PhotoLightbox
		photos={lightboxPhotos}
		startIndex={lightboxIndex}
		isOpen={lightboxOpen}
		onClose={() => (lightboxOpen = false)}
		autoPlay={albumLook.slideshowAutoplay}
		intervalMs={albumLook.slideshowIntervalMs}
		albumCollaboration={showCollabServiceForViewer(collabVis, 'comments', isAuthed, !!canModerateAlbum) &&
		currentAlbum
			? {
					albumId: String(currentAlbum._id),
					albumCreatorId: String(currentAlbum.createdBy ?? ''),
					albumAlias: String(currentAlbum.alias ?? '')
				}
			: undefined}
	/>
{/if}

{#if showCollabPanel && currentAlbum}
	<AlbumCollaborationPanel
		albumId={String(currentAlbum._id)}
		albumCreatorId={String(currentAlbum.createdBy ?? '')}
		albumAlias={String(currentAlbum.alias ?? '')}
		showActivity={showCollabServiceForViewer(collabVis, 'activity', isAuthed, !!canModerateAlbum)}
		showTasks={showCollabServiceForViewer(collabVis, 'tasks', isAuthed, !!canModerateAlbum)}
		showComments={showCollabServiceForViewer(collabVis, 'comments', isAuthed, !!canModerateAlbum)}
	/>
{/if}

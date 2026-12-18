<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { currentLanguage } from '$stores/language';
	import { MultiLangUtils } from '$utils/multiLang';
	import { locationHierarchyLabel } from '$lib/utils/location-hierarchy';
	import LocationCascadeSelect from '$lib/components/admin/LocationCascadeSelect.svelte';
	import { t } from '$stores/i18n';
	import AlbumBreadcrumbs from '$lib/components/AlbumBreadcrumbs.svelte';
	import AdminConfirmDialog from '$lib/components/admin/AdminConfirmDialog.svelte';
	import AlbumFaceReviewDialog from '$lib/components/admin/AlbumFaceReviewDialog.svelte';
	import { photosReadyForFaceScan } from '$lib/admin/albumFaceReview';
	import { getPhotoGridUrl, getPhotoFullUrl, getPhotoRotationStyle } from '$lib/utils/photoUrl';
	import { getAlbumName } from '$lib/utils/albumUtils';
	import { getPhotoTitle } from '$lib/utils/photoUtils';
	import { logger } from '$lib/utils/logger';
	import { handleError, handleApiErrorResponse } from '$lib/utils/errorHandler';
	import { adminToast } from '$lib/admin/adminToast';
	import { adminBtnPrimarySm, adminBtnSecondary, adminRingPrimary } from '$lib/admin/admin-cerberus';
	import type { PageData } from './$types';
	import AlbumPhotoGroups from '$lib/admin/AlbumPhotoGroups.svelte';
	import {
		assignPhotosToGroup,
		partitionPhotosByGroups,
		removePhotosFromGroups,
		serializeAlbumPhotoGroups,
		type AlbumPhotoGroup
	} from '$lib/utils/photo-groups';

	let { data }: { data: PageData } = $props();

	interface Person {
		_id: string;
		name: string | { en?: string; he?: string };
	}

	interface Album {
		_id: string;
		name: string | { en?: string; he?: string };
		description?: string | { en?: string; he?: string };
		alias: string;
		level: number;
		isFeatured: boolean;
		isPublic: boolean;
		isPublished?: boolean;
		photoCount: number;
		coverPhotoId?: string;
		parentAlbumId?: string;
		storagePath: string;
		photoGroups?: AlbumPhotoGroup[];
	}

	interface Photo {
		_id: string;
		title?: string | { en?: string; he?: string };
		filename: string;
		originalFilename?: string;
		url?: string;
		storage?: {
			provider?: string;
			url?: string;
			path?: string;
			thumbnailPath?: string;
			thumbnails?: Record<string, string>;
		};
		isPublished: boolean;
		/** Display-only rotation (e.g. from EXIF). Used by face review + thumbnails. */
		rotation?: number;
		/** Async processing state. Absent = 'ready' on legacy docs. */
		processingStatus?: 'pending' | 'processing' | 'ready' | 'failed';
		location?: string | { _id: string; name?: string | { en?: string; he?: string } } | null;
		description?: string | { en?: string; he?: string } | null;
		landmark?: string | null;
		exif?: {
			dateTime?: string | Date;
			dateTimeOriginal?: string | Date;
			dateTimeDigitized?: string | Date;
		} | null;
		dimensions?: { width?: number; height?: number } | null;
		metadata?: { width?: number; height?: number } | null;
	}

	interface Location {
		_id: string;
		name: string | { en?: string; he?: string };
		alias?: string;
		address?: string;
		category?: string;
		isActive?: boolean;
		ancestors?: Array<{ _id?: string; name?: string | { en?: string; he?: string }; geoLevel?: string }>;
		geoLevel?: string | null;
		parentId?: string | null;
	}

	const albumId = page.params.id;
	/** Shared header actions (non-destructive ghost); delete uses danger variant. */
	const btnGhost =
		'inline-flex items-center justify-center gap-2 rounded-md border border-(--color-surface-200-700) bg-transparent px-4 py-2 text-sm font-medium text-(--color-surface-900-100) hover:bg-[color-mix(in_oklab,var(--color-surface-950)_6%,transparent)] dark:hover:bg-[color-mix(in_oklab,var(--color-surface-50)_8%,transparent)] transition-colors';
	const btnGhostDanger =
		'inline-flex items-center justify-center gap-2 rounded-md border border-red-300/70 bg-transparent px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-800/80 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors';
	const btnGhostSm =
		'inline-flex items-center justify-center rounded-md border border-(--color-surface-200-700) bg-transparent px-3 py-1.5 text-xs font-medium text-(--color-surface-900-100) hover:bg-[color-mix(in_oklab,var(--color-surface-950)_6%,transparent)] dark:hover:bg-[color-mix(in_oklab,var(--color-surface-50)_8%,transparent)] transition-colors';
	const btnGhostDangerSm =
		'inline-flex items-center justify-center rounded-md border border-red-300/70 bg-transparent px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-800/80 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors';

	let album = $state<Album | null>(null);
	let childAlbums = $state<Array<{ _id: string; name?: Album['name']; order?: number }>>([]);
	let photos = $state<Photo[]>([]);
	let videos = $state<Array<{ _id: string; filename?: string; originalFilename?: string; title?: any; size?: number; duration?: number; dimensions?: { width?: number; height?: number }; storage?: { url?: string }; poster?: { url?: string } }>>([]);
	let loading = $state(true);
	let photosLoading = $state(true);
	let videosLoading = $state(true);
	let videoDeleteId = $state<string | null>(null);
	let albumError = $state('');
	let photosError = $state('');
	let videosError = $state('');
	/** Inline feedback for actions on this page (delete, bulk, etc.) */
	let error = $state('');
	let showDeleteDialog = $state(false);
	let showFaceReview = $state(false);
	const readyFaceReviewCount = $derived(photosReadyForFaceScan(photos).length);
	let photoDeleteDialog = $state<{
		isOpen: boolean;
		photoId: string | null;
		photoTitle: string;
		isDeleting: boolean;
	}>({
		isOpen: false,
		photoId: null,
		photoTitle: '',
		isDeleting: false,
	});
	
	// Bulk operations
	let selectedPhotoIds = $state(new Set<string>());
	type DescribeJob = {
		jobId: string;
		status: 'running' | 'completed' | 'failed';
		progress: number;
		total: number;
		current?: string;
		updated: number;
		placesCreated: number;
		failed: number;
		error?: string;
	};
	let describeJob = $state<DescribeJob | null>(null);
	let describePollTimer: ReturnType<typeof setInterval> | null = null;
	let describePollGeneration = 0;
	/** Photo that a later Shift-click ranges from. */
	let selectionAnchorId = $state<string | null>(null);
	let showLocationDialog = $state(false);
	let showAddToGroupDialog = $state(false);
	let selectedGroupId = $state('');
	let showMetadataDialog = $state(false);
	let locations = $state<Location[]>([]);
	let selectedLocationId = $state<string | null>(null);
	type PlaceSuggestion = {
		name: string;
		score: number;
		votes: number;
		latitude?: number;
		longitude?: number;
		source: 'landmark' | 'web';
	};
	let showFindPlaceDialog = $state(false);
	let findPlaceBusy = $state(false);
	let findPlaceApplying = $state(false);
	let findPlaceError = $state('');
	let findPlaceSuggestions = $state<PlaceSuggestion[]>([]);
	let findPlaceExamined = $state(0);
	let findPlaceSelectedCount = $state(0);
	let findPlaceChoice = $state(0);
	let showTagsDialog = $state(false);
	let tags = $state<{ _id: string; name: string | { en?: string; he?: string }; category?: string }[]>([]);
	let selectedTagIds = $state<string[]>([]);
	let showPeopleDialog = $state(false);
	let people = $state<Person[]>([]);
	let selectedPersonIds = $state<string[]>([]);
	let bulkDeleteDialogOpen = $state(false);
	let isBulkDeletingPhotos = $state(false);
	let bulkMetadataRating = $state('');
	let bulkMetadataCategory = $state('');
	let bulkExifDate = $state('');
	let bulkExifMake = $state('');
	let bulkExifModel = $state('');
	let isBulkUpdating = $state(false);
	/** Progress for bulk regenerate thumbnails (streaming) */
	let regenProgress = $state<{ total: number; processed: number; failed: number; inProgress: boolean } | null>(null);

	// Album and photo utility functions are now imported from shared utilities

	// Photo URL function is now imported from shared utility
	// Using empty string fallback for admin pages (as per original implementation)

	async function loadChildAlbums() {
		try {
			const response = await fetch(`/api/admin/albums?parentId=${encodeURIComponent(albumId)}&t=${Date.now()}`, {
				cache: 'no-store',
			});
			if (!response.ok) {
				childAlbums = [];
				return;
			}
			const result = await response.json();
			const list = Array.isArray(result) ? result : Array.isArray(result?.data) ? result.data : [];
			childAlbums = list
				.filter((item: { _id?: string }) => item?._id)
				.sort((a: { order?: number }, b: { order?: number }) => (a.order ?? 0) - (b.order ?? 0));
		} catch (err) {
			logger.error('Failed to load child albums:', err);
			childAlbums = [];
		}
	}

	async function loadAlbum() {
		try {
			loading = true;
			albumError = '';
			const response = await fetch(`/api/admin/albums/${albumId}?t=${Date.now()}`, {
				cache: 'no-store',
			});
			if (!response.ok) {
				await handleApiErrorResponse(response);
			}
			const result = await response.json();
			album = result.data || result;
		} catch (err) {
			logger.error('Failed to fetch album:', err);
			album = null;
			albumError = handleError(err, $t('admin.failedToLoadAlbum'));
		} finally {
			loading = false;
		}
	}

	async function loadPhotos(options?: { quiet?: boolean }) {
		if (!options?.quiet) {
			photosError = '';
			photosLoading = true;
		}
		try {
			const response = await fetch(`/api/admin/albums/${albumId}/photos?t=${Date.now()}`, {
				cache: 'no-store',
			});
			logger.debug('Photos API response status:', response.status);

			if (!response.ok) {
				await handleApiErrorResponse(response);
			}

			const result = await response.json();
			logger.debug('Photos API result:', result);
			if (result.success) {
				photos = result.data || [];
				logger.debug(`Loaded ${photos.length} photos`);
				if (photos.length > 0) {
					logger.debug('Sample photo:', {
						_id: photos[0]._id,
						filename: photos[0].filename,
						hasStorage: !!photos[0].storage,
						storage: photos[0].storage,
						thumbnailPath: photos[0].storage?.thumbnailPath,
						url: photos[0].storage?.url,
						constructedUrl: getPhotoGridUrl(photos[0], ''),
					});
				}
			} else {
				throw new Error(result.error || $t('admin.failedToLoadPhotos'));
			}
		} catch (err) {
			logger.error('Failed to fetch photos:', err);
			if (!options?.quiet) {
				photos = [];
				photosError = handleError(err, $t('admin.failedToFetchPhotos'));
			}
		} finally {
			if (!options?.quiet) photosLoading = false;
		}
	}

	function requestFaceReview() {
		if (photosLoading) return;
		if (readyFaceReviewCount === 0) {
			adminToast.info({ title: $t('admin.reviewFacesNoReady') });
			return;
		}
		showFaceReview = true;
	}

	function openPhotoDeleteDialog(photo: Photo) {
		photoDeleteDialog = {
			isOpen: true,
			photoId: photo._id,
			photoTitle: getPhotoTitle(photo),
			isDeleting: false,
		};
	}

	function closePhotoDeleteDialog() {
		// Create a new object to ensure reactivity
		photoDeleteDialog = {
			isOpen: false,
			photoId: null,
			photoTitle: '',
			isDeleting: false,
		};
	}

	async function confirmDeletePhoto() {
		if (!photoDeleteDialog.photoId || photoDeleteDialog.isDeleting) return;

		// Save values before any async operations
		const deletedPhotoId = photoDeleteDialog.photoId;
		const photoTitle = photoDeleteDialog.photoTitle;

		// Update isDeleting by creating a new object to ensure reactivity
		photoDeleteDialog = {
			...photoDeleteDialog,
			isDeleting: true,
		};
		error = '';

		try {
			logger.debug('[confirmDeletePhoto] Deleting photo:', deletedPhotoId);
			const response = await fetch(`/api/admin/photos/${deletedPhotoId}`, {
				method: 'DELETE',
			});

			logger.debug('[confirmDeletePhoto] Response status:', response.status, response.statusText);

			let result: { success?: boolean; error?: string; message?: string } = {};
			try {
				result = await response.json() as { success?: boolean; error?: string; message?: string };
				logger.debug('[confirmDeletePhoto] Response data:', result);
			} catch (parseError) {
				logger.warn('[confirmDeletePhoto] Failed to parse JSON response:', parseError);
			}

			if (response.ok && (result.success !== false)) {
				// Photo deleted successfully
				logger.debug('[confirmDeletePhoto] Photo deleted successfully, closing dialog');
				
				// Close dialog immediately
				closePhotoDeleteDialog();
				
				// Remove photo from local array immediately for better UX
				photos = photos.filter((p) => p._id !== deletedPhotoId);
				
				adminToast.success({
					title: $t('admin.photoDeletedSuccessfully').replace('{title}', photoTitle),
				});

				// Reload album and photos to update counts
				await Promise.all([loadAlbum(), loadPhotos()]);
			} else {
				const errorMsg = result.error || result.message || $t('admin.failedToDeletePhotoWithStatus')
					.replace('{status}', String(response.status));
				error = errorMsg;
				// Update isDeleting by creating a new object
				photoDeleteDialog = {
					...photoDeleteDialog,
					isDeleting: false,
				};
				logger.error('[confirmDeletePhoto] Delete failed:', errorMsg);
			}
		} catch (err) {
			logger.error('[confirmDeletePhoto] Exception during delete:', err);
			error = handleError(err, $t('admin.failedToDeletePhoto'));
			// Update isDeleting by creating a new object
			photoDeleteDialog = {
				...photoDeleteDialog,
				isDeleting: false,
			};
		}
	}

	async function deleteAlbum() {
		showDeleteDialog = false;
		error = '';
		
		const deleteUrl = `/api/admin/albums/${albumId}`;
		logger.debug('[deleteAlbum] Deleting album:', albumId, 'URL:', deleteUrl);
		
		try {
			const response = await fetch(deleteUrl, { method: 'DELETE' });
			logger.debug('[deleteAlbum] Response status:', response.status, response.statusText);
			
			if (response.ok) {
				logger.debug('[deleteAlbum] Album deleted successfully, redirecting...');
				goto('/admin/albums');
			} else {
				const errorText = await response.text();
				logger.error('[deleteAlbum] Delete failed:', response.status, errorText);
				
				let errorData: { error?: string; message?: string } = {};
				try {
					errorData = JSON.parse(errorText) as { error?: string; message?: string };
				} catch (parseError) {
					logger.warn('[deleteAlbum] Failed to parse error response as JSON');
				}
				
				error = errorData.error || errorData.message || `Failed to delete album (${response.status} ${response.statusText})`;
			}
		} catch (err) {
			logger.error('[deleteAlbum] Exception during delete:', err);
			error = handleError(err, $t('admin.failedToDeleteAlbum'));
		}
	}

	function displayedPhotoIds(): string[] {
		if (!hasPhotoGroups) return photosByTakenAt.map((photo) => photo._id);
		return [
			...photoGroupLayout.groups.flatMap((section) => section.photos.map((photo) => photo._id)),
			...photoGroupLayout.ungrouped.map((photo) => photo._id)
		];
	}

	function togglePhotoSelection(photoId: string) {
		const next = new Set(selectedPhotoIds);
		if (next.has(photoId)) next.delete(photoId);
		else next.add(photoId);
		selectedPhotoIds = next;
		selectionAnchorId = photoId;
	}

	/** Select every photo from the last clicked photo through this one, in grid order. */
	function selectPhotoRange(photoId: string) {
		const ids = displayedPhotoIds();
		const anchor =
			selectionAnchorId && ids.includes(selectionAnchorId) ? selectionAnchorId : photoId;
		const start = ids.indexOf(anchor);
		const end = ids.indexOf(photoId);
		if (start < 0 || end < 0) {
			togglePhotoSelection(photoId);
			return;
		}
		const from = Math.min(start, end);
		const to = Math.max(start, end);
		const next = new Set(selectedPhotoIds);
		for (let i = from; i <= to; i++) next.add(ids[i]);
		selectedPhotoIds = next;
		if (!selectionAnchorId) selectionAnchorId = photoId;
	}

	function onPhotoSelectClick(event: MouseEvent, photoId: string) {
		event.preventDefault();
		event.stopPropagation();
		window.getSelection()?.removeAllRanges();
		if (event.shiftKey) selectPhotoRange(photoId);
		else togglePhotoSelection(photoId);
	}

	function toggleSelectAll() {
		selectedPhotoIds =
			selectedPhotoIds.size === photos.length ? new Set() : new Set(photos.map((p) => p._id));
	}

	function photoIdsAllSelected(ids: string[]): boolean {
		return ids.length > 0 && ids.every((id) => selectedPhotoIds.has(id));
	}

	/** Select every photo in a group, or clear them if they are already selected. */
	function toggleSelectPhotoIds(ids: string[]) {
		const next = new Set(selectedPhotoIds);
		if (photoIdsAllSelected(ids)) {
			for (const id of ids) next.delete(id);
		} else {
			for (const id of ids) next.add(id);
		}
		selectedPhotoIds = next;
	}

	function clearPhotoSelection() {
		selectedPhotoIds = new Set();
		selectionAnchorId = null;
	}

	async function loadLocations() {
		try {
			const response = await fetch('/api/admin/locations?limit=1000');
			if (response.ok) {
				const result = await response.json();
				locations = Array.isArray(result.data) ? result.data : [];
			}
		} catch (err) {
			logger.error('Failed to load locations:', err);
		}
	}

	function photoTakenAtDate(photo: Photo): Date | null {
		const raw =
			photo.exif?.dateTimeOriginal ?? photo.exif?.dateTime ?? photo.exif?.dateTimeDigitized;
		if (!raw) return null;
		const date = new Date(raw);
		return Number.isNaN(date.getTime()) ? null : date;
	}

	function sortPhotosByTakenAt(list: Photo[]): Photo[] {
		return [...list].sort((a, b) => {
			const aTime = photoTakenAtDate(a)?.getTime() ?? Number.POSITIVE_INFINITY;
			const bTime = photoTakenAtDate(b)?.getTime() ?? Number.POSITIVE_INFINITY;
			if (aTime !== bTime) return aTime - bTime;
			return a._id.localeCompare(b._id);
		});
	}

	function photoTileAspectRatio(photo: Photo): string | null {
		let width = Number(photo.dimensions?.width || photo.metadata?.width || 0);
		let height = Number(photo.dimensions?.height || photo.metadata?.height || 0);
		if (photo.rotation === 90 || photo.rotation === -90) {
			const swapped = width;
			width = height;
			height = swapped;
		}
		if (!(width > 0 && height > 0)) return null;
		return `${width} / ${height}`;
	}

	function formatPhotoTakenAt(photo: Photo): string | null {
		const date = photoTakenAtDate(photo);
		if (!date) return null;
		const datePart = date.toLocaleDateString($currentLanguage === 'he' ? 'he-IL' : 'en-US', {
			year: 'numeric',
			month: 'short',
			day: 'numeric'
		});
		const hh = String(date.getHours()).padStart(2, '0');
		const mm = String(date.getMinutes()).padStart(2, '0');
		return `${datePart} ${hh}:${mm}`;
	}

	function photoLocationId(photo: Photo): string | null {
		const loc = photo.location;
		if (!loc) return null;
		if (typeof loc === 'string') return loc || null;
		return loc._id || null;
	}

	function photoBaseName(photo: Photo): string {
		const raw = (photo.originalFilename || photo.filename || '').trim();
		const slash = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\'));
		return slash >= 0 ? raw.slice(slash + 1) : raw;
	}

	function photoDescriptionText(photo: Photo): string {
		const description = photo.description;
		if (!description) return '';
		if (typeof description === 'string') return description.trim();
		return (MultiLangUtils.getTextValue(description, $currentLanguage) || '').trim();
	}

	function photoLocationLabel(photo: Photo): string | null {
		const id = photoLocationId(photo);
		if (!id) return null;
		const loc = locations.find((item) => item._id === id);
		if (!loc) return $t('admin.unnamedLocation');
		return (
			MultiLangUtils.getTextValue(loc.name, $currentLanguage) ||
			loc.address ||
			$t('admin.unnamedLocation')
		);
	}

	async function bulkUpdatePhotos(updates: {
		isPublished?: boolean;
		location?: string | null;
		tags?: string[];
		people?: string[];
		metadata?: Record<string, unknown>;
		exif?: Record<string, unknown>;
	}) {
		if (selectedPhotoIds.size === 0 || isBulkUpdating) return;

		isBulkUpdating = true;
		error = '';

		try {
			const response = await fetch('/api/admin/photos/bulk-update', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					photoIds: Array.from(selectedPhotoIds),
					updates
				})
			});

			const result = await response.json();

			if (result.success) {
				const msg = result.data?.message || `Updated ${selectedPhotoIds.size} photo(s)`;
				adminToast.success({ title: msg });
				selectedPhotoIds = new Set();
				showLocationDialog = false;
				showTagsDialog = false;
				showPeopleDialog = false;
				selectedLocationId = null;
				selectedTagIds = [];
				selectedPersonIds = [];

				// Reload photos to reflect changes
				await loadPhotos();
			} else {
				error = result.error || 'Failed to update photos';
			}
		} catch (err) {
			logger.error('Bulk update failed:', err);
			error = `Failed to update photos: ${err instanceof Error ? err.message : 'Unknown error'}`;
		} finally {
			isBulkUpdating = false;
		}
	}

	function openLocationDialog() {
		showLocationDialog = true;
		if (locations.length === 0) {
			loadLocations();
		}
	}

	function openAddToGroupDialog() {
		const groups = serializeAlbumPhotoGroups(album?.photoGroups);
		if (groups.length === 0) {
			adminToast.info({
				title: $t('admin.addToGroupNoneYet'),
			});
			return;
		}
		selectedGroupId = groups[0]._id;
		showAddToGroupDialog = true;
	}

	async function persistPhotoGroups(next: AlbumPhotoGroup[], successTitle: string) {
		if (!album) return;
		const payload = next.map((g, i) => ({
			_id: g._id,
			title: g.title ?? {},
			description: g.description ?? {},
			photoIds: g.photoIds ?? [],
			order: i,
		}));
		const response = await fetch(`/api/admin/albums/${album._id}/photo-groups`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ groups: payload }),
		});
		if (!response.ok) await handleApiErrorResponse(response);
		const result = await response.json();
		const saved = serializeAlbumPhotoGroups(result?.data?.photoGroups ?? payload);
		album = { ...album, photoGroups: saved };
		adminToast.success({ title: successTitle });
	}

	async function applyAddToGroup() {
		if (!album || !selectedGroupId || selectedPhotoIds.size === 0 || isBulkUpdating) return;
		isBulkUpdating = true;
		error = '';
		try {
			await persistPhotoGroups(
				assignPhotosToGroup(album.photoGroups, selectedGroupId, Array.from(selectedPhotoIds)),
				$t('admin.addToGroupSuccess'),
			);
			selectedPhotoIds = new Set();
			showAddToGroupDialog = false;
		} catch (err) {
			error = handleError(err, $t('admin.addToGroupFailed'));
		} finally {
			isBulkUpdating = false;
		}
	}

	async function ungroupPhoto(photoId: string) {
		if (!album || isBulkUpdating) return;
		isBulkUpdating = true;
		error = '';
		try {
			await persistPhotoGroups(
				removePhotosFromGroups(album.photoGroups, [photoId]),
				$t('admin.removeFromGroupSuccess'),
			);
			const next = new Set(selectedPhotoIds);
			next.delete(photoId);
			selectedPhotoIds = next;
		} catch (err) {
			error = handleError(err, $t('admin.removeFromGroupFailed'));
		} finally {
			isBulkUpdating = false;
		}
	}

	function applyLocation() {
		if (selectedLocationId !== null) {
			bulkUpdatePhotos({ location: selectedLocationId });
		}
	}

	function locationNameText(location: Location): string {
		if (typeof location.name === 'string') return location.name;
		return location.name?.en || location.name?.he || '';
	}

	function matchingLocation(name: string): Location | undefined {
		const key = name.trim().toLowerCase();
		return locations.find((location) => locationNameText(location).trim().toLowerCase() === key);
	}

	async function openFindPlaceDialog() {
		if (selectedPhotoIds.size === 0 || findPlaceBusy) return;
		showFindPlaceDialog = true;
		findPlaceBusy = true;
		void loadLocations();
		findPlaceError = '';
		findPlaceSuggestions = [];
		findPlaceChoice = 0;
		findPlaceSelectedCount = selectedPhotoIds.size;
		findPlaceExamined = 0;
		try {
			const response = await fetch('/api/admin/photos/find-place', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({ photoIds: Array.from(selectedPhotoIds) })
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok || result.success === false) {
				findPlaceError = result.error || $t('admin.findPlaceFailed');
				return;
			}
			const data = result.data ?? {};
			findPlaceSuggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
			findPlaceExamined = Number(data.examined) || 0;
			findPlaceSelectedCount = Number(data.selected) || selectedPhotoIds.size;
			if (findPlaceSuggestions.length === 0) {
				findPlaceError = data.error || $t('admin.findPlaceNone');
			}
		} catch (err) {
			findPlaceError = err instanceof Error ? err.message : $t('admin.findPlaceFailed');
		} finally {
			findPlaceBusy = false;
		}
	}

	async function applyFindPlace() {
		const suggestion = findPlaceSuggestions[findPlaceChoice];
		if (!suggestion || findPlaceApplying) return;
		findPlaceApplying = true;
		findPlaceError = '';
		try {
			if (locations.length === 0) await loadLocations();
			let locationId = matchingLocation(suggestion.name)?._id;
			if (!locationId) {
				const response = await fetch('/api/admin/locations', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					credentials: 'include',
					body: JSON.stringify({
						name: { en: suggestion.name },
						category: suggestion.source === 'landmark' ? 'landmark' : 'custom',
						locationKind: 'place',
						isActive: true,
						coordinates:
							suggestion.latitude != null && suggestion.longitude != null
								? { latitude: suggestion.latitude, longitude: suggestion.longitude }
								: undefined
					})
				});
				const created = await response.json().catch(() => ({}));
				if (!response.ok || created.success === false) {
					await loadLocations();
					locationId = matchingLocation(suggestion.name)?._id;
					if (!locationId) {
						findPlaceError = created.error || $t('admin.findPlaceFailed');
						return;
					}
				} else {
					locationId = created.data?._id;
				}
			}
			if (!locationId) {
				findPlaceError = $t('admin.findPlaceFailed');
				return;
			}
			showFindPlaceDialog = false;
			await loadLocations();
			await bulkUpdatePhotos({ location: locationId });
		} catch (err) {
			findPlaceError = err instanceof Error ? err.message : $t('admin.findPlaceFailed');
		} finally {
			findPlaceApplying = false;
		}
	}

	async function loadTags() {
		try {
			const response = await fetch('/api/admin/tags?limit=500', { credentials: 'include' });
			if (!response.ok) return;
			const result = await response.json();
			const data = result.data ?? result;
			tags = Array.isArray(data) ? data : data?.data ?? [];
		} catch (err) {
			logger.error('Failed to load tags', err);
		}
	}

	function openTagsDialog() {
		showTagsDialog = true;
		selectedTagIds = [];
		if (tags.length === 0) {
			loadTags();
		}
	}

	function toggleTag(tagId: string) {
		if (selectedTagIds.includes(tagId)) {
			selectedTagIds = selectedTagIds.filter((id) => id !== tagId);
		} else {
			selectedTagIds = [...selectedTagIds, tagId];
		}
	}

	function applyTags() {
		bulkUpdatePhotos({ tags: selectedTagIds });
		showTagsDialog = false;
	}

	async function loadPeople() {
		try {
			const response = await fetch('/api/admin/people?limit=1000', { credentials: 'include' });
			if (!response.ok) return;
			const result = await response.json();
			const data = result.data ?? result;
			people = Array.isArray(data) ? data : data?.data ?? [];
		} catch (err) {
			logger.error('Failed to load people', err);
		}
	}

	function openPeopleDialog() {
		showPeopleDialog = true;
		selectedPersonIds = [];
		if (people.length === 0) {
			loadPeople();
		}
	}

	function togglePerson(personId: string) {
		if (selectedPersonIds.includes(personId)) {
			selectedPersonIds = selectedPersonIds.filter((id) => id !== personId);
		} else {
			selectedPersonIds = [...selectedPersonIds, personId];
		}
	}

	function applyPeople() {
		bulkUpdatePhotos({ people: selectedPersonIds });
		showPeopleDialog = false;
	}

	function openBulkDeleteDialog() {
		bulkDeleteDialogOpen = true;
	}

	async function confirmBulkDeletePhotos() {
		if (selectedPhotoIds.size === 0 || isBulkDeletingPhotos) return;
		isBulkDeletingPhotos = true;
		error = '';
		bulkDeleteDialogOpen = false;
		const ids = Array.from(selectedPhotoIds);
		let deleted = 0;
		let failed = 0;
		try {
			for (const id of ids) {
				const response = await fetch(`/api/admin/photos/${id}`, { method: 'DELETE' });
				if (response.ok) {
					deleted++;
					photos = photos.filter((p) => p._id !== id);
				} else {
					failed++;
				}
			}
			selectedPhotoIds = new Set();
			await Promise.all([loadAlbum(), loadPhotos()]);
			if (deleted > 0) {
				adminToast.success({
					title: $t('admin.bulkDeletePhotosSuccess').replace('{count}', String(deleted)),
				});
			}
			if (failed > 0) {
				error = $t('admin.bulkDeletePhotosPartial').replace('{failed}', String(failed));
			}
		} catch (err) {
			logger.error('Bulk delete photos failed:', err);
			error = handleError(err, $t('admin.failedToDeletePhoto'));
		} finally {
			isBulkDeletingPhotos = false;
		}
	}

	function openMetadataDialog() {
		showMetadataDialog = true;
		bulkMetadataRating = '';
		bulkMetadataCategory = '';
		bulkExifDate = '';
		bulkExifMake = '';
		bulkExifModel = '';
	}

	function applyMetadata() {
		const metadata: Record<string, unknown> = {};
		if (bulkMetadataRating !== '') {
			const r = Number(bulkMetadataRating);
			if (r >= 1 && r <= 5) metadata.rating = r;
		}
		if (bulkMetadataCategory.trim() !== '') metadata.category = bulkMetadataCategory.trim();
		const exif: Record<string, unknown> = {};
		if (bulkExifDate.trim()) exif.dateTime = new Date(bulkExifDate.trim()).toISOString();
		if (bulkExifMake.trim()) exif.make = bulkExifMake.trim();
		if (bulkExifModel.trim()) exif.model = bulkExifModel.trim();
		if (Object.keys(metadata).length > 0 || Object.keys(exif).length > 0) {
			bulkUpdatePhotos({ ...(Object.keys(metadata).length > 0 ? { metadata } : {}), ...(Object.keys(exif).length > 0 ? { exif } : {}) });
			showMetadataDialog = false;
		}
	}

	async function bulkReExtractExif() {
		if (selectedPhotoIds.size === 0 || isBulkUpdating) return;

		isBulkUpdating = true;
		error = '';

		try {
			const response = await fetch('/api/admin/photos/bulk/re-extract-exif', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ photoIds: Array.from(selectedPhotoIds) })
			});

			const result = await response.json();

			if (result.success) {
				const msg = result.processedCount != null
					? `Re-extracted EXIF for ${result.processedCount} photo(s)${result.failedCount > 0 ? `; ${result.failedCount} failed.` : ''}`
					: (result.message || 'Re-extracted EXIF for selected photos.');
				adminToast.success({ title: msg });
				selectedPhotoIds = new Set();
				await loadPhotos();
			} else {
				error = result.error || 'Failed to re-extract EXIF';
			}
		} catch (err) {
			logger.error('Bulk re-extract EXIF failed:', err);
			error = `Failed to re-extract EXIF: ${err instanceof Error ? err.message : 'Unknown error'}`;
		} finally {
			isBulkUpdating = false;
		}
	}

	async function bulkRegenerateThumbnails() {
		if (selectedPhotoIds.size === 0 || isBulkUpdating || regenProgress?.inProgress) return;

		isBulkUpdating = true;
		error = '';
		regenProgress = { total: selectedPhotoIds.size, processed: 0, failed: 0, inProgress: true };

		try {
			const response = await fetch('/api/admin/photos/bulk/regenerate-thumbnails-stream', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ photoIds: Array.from(selectedPhotoIds) })
			});

			if (!response.ok) {
				const err = await response.json().catch(() => ({}));
				error = err.error || 'Failed to start regenerate thumbnails';
				regenProgress = null;
				isBulkUpdating = false;
				return;
			}

			const reader = response.body?.getReader();
			if (!reader) {
				error = 'No response stream';
				regenProgress = null;
				isBulkUpdating = false;
				return;
			}

			const decoder = new TextDecoder();
			let buffer = '';
			let lastDone: { success: boolean; message?: string; error?: string } | null = null;

			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';
				for (const line of lines) {
					if (!line.trim()) continue;
					try {
						const data = JSON.parse(line);
						if (data.event === 'progress') {
							regenProgress = {
								total: data.total ?? regenProgress?.total ?? 0,
								processed: data.processedCount ?? 0,
								failed: data.failedCount ?? 0,
								inProgress: true
							};
						} else if (data.event === 'done') {
							lastDone = {
								success: !!data.success,
								message: data.message,
								error: data.error
							};
						}
					} catch (_e) {
						// skip malformed lines
					}
				}
			}

			regenProgress = regenProgress ? { ...regenProgress, inProgress: false } : null;

			if (lastDone?.success) {
				const doneMsg =
					lastDone.message ??
					`Regenerated thumbnails for ${regenProgress ? regenProgress.processed : 0} photo(s).`;
				adminToast.success({ title: doneMsg });
				selectedPhotoIds = new Set();
				await loadPhotos();
			} else if (lastDone && !lastDone.success) {
				error = lastDone.error ?? 'Failed to regenerate thumbnails';
			}
		} catch (err) {
			logger.error('Bulk regenerate thumbnails failed:', err);
			error = `Failed to regenerate thumbnails: ${err instanceof Error ? err.message : 'Unknown error'}`;
		} finally {
			regenProgress = null;
			isBulkUpdating = false;
		}
	}

	async function loadVideos() {
		videosError = '';
		videosLoading = true;
		try {
			const response = await fetch(`/api/videos?albumId=${encodeURIComponent(String(albumId))}&t=${Date.now()}`, {
				cache: 'no-store',
				credentials: 'include',
			});
			if (!response.ok) {
				await handleApiErrorResponse(response);
			}
			const result = await response.json();
			videos = Array.isArray(result?.data) ? result.data : Array.isArray(result) ? result : [];
		} catch (err) {
			logger.error('Failed to fetch videos:', err);
			videos = [];
			videosError = handleError(err, 'Failed to load videos');
		} finally {
			videosLoading = false;
		}
	}

	async function deleteVideo(videoId: string) {
		if (!confirm('Delete this video?')) return;
		videoDeleteId = videoId;
		try {
			const response = await fetch(`/api/videos/${videoId}`, {
				method: 'DELETE',
				credentials: 'include',
			});
			if (!response.ok) {
				await handleApiErrorResponse(response);
			}
			videos = videos.filter((v) => v._id !== videoId);
		} catch (err) {
			logger.error('Failed to delete video:', err);
			videosError = handleError(err, 'Failed to delete video');
		} finally {
			videoDeleteId = null;
		}
	}

	function formatVideoDuration(seconds: number | undefined): string {
		if (!Number.isFinite(seconds as number) || (seconds as number) <= 0) return '';
		const s = Number(seconds);
		const m = Math.floor(s / 60);
		const r = Math.round(s % 60);
		return `${m}:${r.toString().padStart(2, '0')}`;
	}

	function formatVideoSize(bytes: number | undefined): string {
		if (!Number.isFinite(bytes as number) || (bytes as number) <= 0) return '';
		const mb = Number(bytes) / 1024 / 1024;
		if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
		return `${mb.toFixed(1)} MB`;
	}

	/** True while any photo is still being processed by the backend worker. */
	const anyPhotoProcessing = $derived(
		photos.some((p) => p.processingStatus === 'pending' || p.processingStatus === 'processing')
	);
	const photosByTakenAt = $derived(sortPhotosByTakenAt(photos));
	const photoGroupLayout = $derived.by(() => {
		const partitioned = partitionPhotosByGroups(photos, album?.photoGroups);
		return {
			groups: partitioned.groups.map((section) => ({
				...section,
				photos: sortPhotosByTakenAt(section.photos)
			})),
			ungrouped: sortPhotosByTakenAt(partitioned.ungrouped)
		};
	});
	const hasPhotoGroups = $derived(photoGroupLayout.groups.length > 0);

	/** Interval handle for the processing-status poll — clears itself when nothing is left to process. */
	let processingPollTimer: ReturnType<typeof setInterval> | null = null;
	function startProcessingPollIfNeeded() {
		if (processingPollTimer) return;
		processingPollTimer = setInterval(async () => {
			await loadPhotos();
			if (!anyPhotoProcessing && processingPollTimer) {
				clearInterval(processingPollTimer);
				processingPollTimer = null;
			}
		}, 5000);
	}

	// Kick off the poll when new pending photos appear (e.g. after returning from the upload page).
	$effect(() => {
		if (anyPhotoProcessing) startProcessingPollIfNeeded();
	});

	function stopDescribePoll() {
		if (describePollTimer) {
			clearInterval(describePollTimer);
			describePollTimer = null;
		}
	}

	function describeJobSeen(jobId: string): boolean {
		try {
			return sessionStorage.getItem(`describe-photos-seen:${jobId}`) === '1';
		} catch {
			return false;
		}
	}

	function dismissDescribeJob() {
		if (describeJob?.jobId) {
			try {
				sessionStorage.setItem(`describe-photos-seen:${describeJob.jobId}`, '1');
			} catch {
				/* private browsing */
			}
		}
		describeJob = null;
	}

	async function refreshDescribeJob(jobId: string, generation: number) {
		const response = await fetch(`/api/admin/photos/describe/job/${jobId}?t=${Date.now()}`, {
			cache: 'no-store',
			credentials: 'include'
		});
		const result = await response.json().catch(() => ({}));
		if (generation !== describePollGeneration) return;
		if (!response.ok || result.success === false || !result.data) return;
		const previous = describeJob?.progress;
		describeJob = result.data;
		if (result.data.status === 'running') {
			if (result.data.progress !== previous) {
				void loadPhotos({ quiet: true });
				void loadLocations();
			}
			return;
		}
		stopDescribePoll();
		await loadPhotos({ quiet: true });
		await loadLocations();
	}

	function watchDescribeJob(jobId: string) {
		stopDescribePoll();
		const generation = ++describePollGeneration;
		void refreshDescribeJob(jobId, generation);
		describePollTimer = setInterval(() => void refreshDescribeJob(jobId, generation), 2000);
	}

	async function resumeDescribeJob() {
		const response = await fetch(`/api/admin/photos/describe/album/${albumId}?t=${Date.now()}`, {
			cache: 'no-store',
			credentials: 'include'
		});
		const result = await response.json().catch(() => ({}));
		const job = (result.data?.jobId ? result.data : result.jobId ? result : null) as DescribeJob | null;
		if (!job?.jobId) return;
		if (job.status !== 'running' && describeJobSeen(job.jobId)) return;
		describeJob = job;
		if ((job.updated || 0) > 0 || (job.progress || 0) > 0) {
			void loadPhotos({ quiet: true });
			void loadLocations();
		}
		if (job.status === 'running') watchDescribeJob(job.jobId);
	}

	async function startDescribePhotos() {
		if (selectedPhotoIds.size === 0 || describeJob?.status === 'running') return;
		const response = await fetch('/api/admin/photos/describe', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			credentials: 'include',
			body: JSON.stringify({ albumId, photoIds: Array.from(selectedPhotoIds) })
		});
		const result = await response.json().catch(() => ({}));
		if (!response.ok || result.success === false || !result.data?.jobId) {
			adminToast.error({ title: result.message || result.error || $t('admin.describePhotosFailed') });
			return;
		}
		describeJob = result.data;
		watchDescribeJob(result.data.jobId);
	}

	onMount(async () => {
		await Promise.all([loadAlbum(), loadPhotos(), loadVideos(), loadLocations(), loadChildAlbums()]);
		void resumeDescribeJob();
	});

	onDestroy(() => {
		if (processingPollTimer) {
			clearInterval(processingPollTimer);
			processingPollTimer = null;
		}
		stopDescribePoll();
	});
</script>

<svelte:head>
	<title>{album ? getAlbumName(album) : $t('admin.albumFallbackTitle')} - {$t('navigation.admin')}</title>
</svelte:head>

{#if loading}
	<div class="min-h-[50vh] flex items-center justify-center">
			<div class="text-center">
			<div class="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-(--color-primary-600)"></div>
			<p class="mt-4 text-(--color-surface-600-400)">{$t('admin.loadingAlbum')}</p>
		</div>
	</div>
{:else if albumError || !album}
	<div class="min-h-[50vh] flex items-center justify-center">
		<div class="text-center">
			<h1 class="text-2xl font-bold text-(--color-surface-950-50) mb-4">{$t('admin.errorTitle')}</h1>
			<p class="text-(--color-surface-600-400) mb-4">{albumError || $t('admin.albumNotFound')}</p>
			<a href="/admin/albums" class="{adminBtnPrimarySm} {adminRingPrimary}">
				{$t('admin.backToAlbums')}
			</a>
		</div>
	</div>
{:else}
	<div class="py-8">
		<div class="max-w-7xl mx-auto px-4">
			<!-- Breadcrumbs -->
			{#if album}
				<AlbumBreadcrumbs album={album} role="admin" />
			{/if}

			<!-- Header -->
			<div class="mb-6">
				<div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
					<div class="min-w-0">
						<h1 class="text-3xl font-bold text-(--color-surface-950-50)">{getAlbumName(album)}</h1>
						<p class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-(--color-surface-600-400)">
							<span class="font-medium text-(--color-surface-800-200) tabular-nums">
								{album.photoCount || 0}
								{album.photoCount === 1 ? $t('admin.photoSingular') : $t('admin.photosPlural')}
							</span>
							<span class="text-(--color-surface-400-500)" aria-hidden="true">·</span>
							{#if album.isPublished !== false}
								<span
									class="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100"
								>
									{$t('admin.dashboardPublished')}
								</span>
							{:else}
								<span
									class="inline-flex items-center rounded-full bg-(--color-surface-200-600) px-2.5 py-0.5 text-xs font-medium text-(--color-surface-800-200)"
								>
									{$t('admin.dashboardDraft')}
								</span>
							{/if}
							{#if album.isPublic === true}
								<span
									class="inline-flex items-center rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-900 dark:bg-sky-900/45 dark:text-sky-100"
								>
									{$t('admin.public')}
								</span>
							{:else}
								<span
									class="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"
								>
									{$t('admin.private')}
								</span>
							{/if}
							{#if album.isFeatured}
								<span class="text-(--color-surface-400-500)" aria-hidden="true">·</span>
								<span class="inline-flex items-center gap-1 text-amber-800 dark:text-amber-200">
									⭐ {$t('admin.featured')}
								</span>
							{/if}
						</p>
					</div>
					<div class="flex shrink-0 flex-wrap items-center gap-2">
						<a href="/admin/photos/upload?albumId={albumId}" class={btnGhost}>
							{$t('admin.uploadPhotos')}
						</a>
						<button
							type="button"
							class={btnGhost}
							disabled={photosLoading || photos.length === 0}
							onclick={requestFaceReview}
						>
							{$t('admin.reviewFaces')}
						</button>
						<a href="/admin/albums/new?parentAlbumId={albumId}" class={btnGhost}>
							{$t('admin.createSubAlbum')}
						</a>
						<a href="/admin/albums/{albumId}/edit" class={btnGhost}>
							{$t('admin.editAlbum')}
						</a>
						<button type="button" onclick={() => (showDeleteDialog = true)} class={btnGhostDanger}>
							{$t('admin.deleteAlbum')}
						</button>
						<a href="/admin/albums" class={btnGhost}>
							{$t('admin.back')}
						</a>
					</div>
				</div>
			</div>

			{#if error}
				<div class="mb-4 p-4 rounded-md bg-red-50 text-red-700 text-sm">{error}</div>
			{/if}
			{#if photosError}
				<div class="mb-4 p-4 rounded-md bg-red-50 text-red-700 text-sm">{photosError}</div>
			{/if}

			<!-- Album Description (context callout, not an input) -->
			{#if album.description}
				<div
					class="album-description-callout mb-6 rounded-r-lg border border-(--color-surface-200-700) border-l-[3px] border-l-(--color-primary-500) bg-[color-mix(in_oklab,var(--color-surface-950)_4%,transparent)] py-3 pl-4 pr-4 text-sm leading-relaxed text-(--color-surface-700-300) dark:bg-[color-mix(in_oklab,var(--color-surface-50)_5%,transparent)] [&_a]:text-(--color-primary-600) [&_a]:underline"
					role="note"
					aria-label={$t('admin.albumDescriptionNote')}
				>
					{@html MultiLangUtils.getHTMLValue(album.description, $currentLanguage) || ''}
				</div>
			{/if}

			{#if childAlbums.length > 0}
				<div class="card preset-outlined-surface-200-800 bg-surface-50-950 mb-6 p-6">
					<h2 class="text-2xl font-bold text-(--color-surface-950-50)">{$t('admin.childAlbums')}</h2>
					<div class="mt-4 flex flex-wrap gap-2">
						{#each childAlbums as child (child._id)}
							<a href="/admin/albums/{child._id}" class={btnGhost}>
								{MultiLangUtils.getTextValue(child.name, $currentLanguage) || $t('admin.albumFallbackTitle')}
							</a>
						{/each}
					</div>
				</div>
			{/if}

			<AlbumPhotoGroups
				albumId={album._id}
				groups={album.photoGroups ?? []}
				photos={photos}
				onsaved={(next) => {
					album = { ...album, photoGroups: next };
				}}
			/>

			<!-- Photos Grid -->
			<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-6">
				{#if anyPhotoProcessing}
					{@const pendingCount = photos.filter((p) => p.processingStatus === 'pending' || p.processingStatus === 'processing').length}
					<div
						class="mb-4 flex items-center gap-3 rounded-md border border-[color-mix(in_oklab,var(--color-primary-500)_20%,transparent)] bg-[color-mix(in_oklab,var(--color-primary-500)_10%,transparent)] px-4 py-3"
						role="status"
					>
						<svg class="h-5 w-5 shrink-0 animate-spin text-(--color-primary-600)" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
						</svg>
						<p class="text-sm text-(--color-surface-900-100)">
							{pendingCount} {pendingCount === 1 ? 'photo is' : 'photos are'} being processed — thumbnails and metadata will appear shortly.
						</p>
					</div>
				{/if}
				<div class="flex items-center justify-between mb-6">
					<h2 class="text-2xl font-bold text-(--color-surface-950-50)">
						{$t('admin.photosHeading')} ({photos.length}{#if album && album.photoCount !== photos.length}<span class="text-sm font-normal text-(--color-surface-600-400)">{' / '}{album.photoCount}{' '}{$t('admin.totalLabel')}</span>{/if})
					</h2>
					{#if photos.length > 0}
						<div class="flex items-center gap-2">
							<button type="button" onclick={toggleSelectAll} class={btnGhostSm}>
								{selectedPhotoIds.size === photos.length
									? $t('admin.deselectAll')
									: $t('admin.selectAll')}
							</button>
						</div>
					{/if}
				</div>

				{#if describeJob}
					<div class="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
						<div class="flex items-start justify-between gap-3">
							<p class="text-sm text-amber-950 dark:text-amber-100">
								{#if describeJob.status === 'running'}
									{describeJob.current
										? $t('admin.describePhotosProgress')
												.replace('{current}', describeJob.current)
												.replace('{progress}', String(describeJob.progress))
												.replace('{total}', String(describeJob.total))
										: $t('admin.describePhotosReading')
												.replace('{progress}', String(describeJob.progress))
												.replace('{total}', String(describeJob.total))}
									{#if describeJob.error}
										{' '}{describeJob.error}
									{/if}
								{:else}
									{$t('admin.describePhotosDone')
										.replace('{updated}', String(describeJob.updated))
										.replace('{created}', String(describeJob.placesCreated))}
									{#if describeJob.failed > 0}
										{' '}{$t('admin.describePhotosFailedCount').replace('{failed}', String(describeJob.failed))}
									{/if}
									{#if describeJob.error}
										{' '}{describeJob.error}
									{/if}
								{/if}
							</p>
							{#if describeJob.status !== 'running'}
								<button type="button" class={btnGhostSm} onclick={dismissDescribeJob}>
									{$t('admin.describePhotosDismiss')}
								</button>
							{/if}
						</div>
					</div>
				{/if}

				{#if selectedPhotoIds.size > 0}
					<div
						class="sticky top-4 z-40 mb-4 overflow-visible rounded-lg border border-[color-mix(in_oklab,var(--color-primary-500)_22%,transparent)] bg-[color-mix(in_oklab,var(--color-primary-500)_10%,transparent)] shadow-sm dark:border-[color-mix(in_oklab,var(--color-primary-400)_25%,transparent)] dark:bg-[color-mix(in_oklab,var(--color-primary-500)_12%,transparent)]"
						role="region"
						aria-label={$t('admin.bulkSelectionBarAria')}
					>
						<div
							class="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
						>
							<p class="text-sm font-semibold text-(--color-primary-950) dark:text-(--color-primary-100)">
								{$t('admin.albumDetailPhotosSelected').replace('{count}', String(selectedPhotoIds.size))}
							</p>
							<div class="flex flex-wrap items-center gap-2">
								<button
									type="button"
									onclick={openTagsDialog}
									disabled={isBulkUpdating}
									class={btnGhostSm + ' border-(--color-primary-300-600) bg-[color-mix(in_oklab,var(--color-surface-50)_55%,transparent)] dark:bg-[color-mix(in_oklab,var(--color-surface-950)_35%,transparent)]'}
								>
									{$t('admin.bulkActionAddTag')}
								</button>
								<button
									type="button"
									onclick={openPeopleDialog}
									disabled={isBulkUpdating}
									class={btnGhostSm + ' border-(--color-primary-300-600) bg-[color-mix(in_oklab,var(--color-surface-50)_55%,transparent)] dark:bg-[color-mix(in_oklab,var(--color-surface-950)_35%,transparent)]'}
								>
									{$t('admin.bulkActionTagPerson')}
								</button>
								<button
									type="button"
									onclick={openAddToGroupDialog}
									disabled={isBulkUpdating}
									class={btnGhostSm + ' border-(--color-primary-300-600) bg-[color-mix(in_oklab,var(--color-surface-50)_55%,transparent)] dark:bg-[color-mix(in_oklab,var(--color-surface-950)_35%,transparent)]'}
								>
									{$t('admin.bulkActionAddToGroup')}
								</button>
								<button
									type="button"
									onclick={openBulkDeleteDialog}
									disabled={isBulkUpdating || isBulkDeletingPhotos}
									class={btnGhostDangerSm}
								>
									{$t('admin.delete')}
								</button>
								<button
									type="button"
									onclick={clearPhotoSelection}
									disabled={isBulkUpdating || isBulkDeletingPhotos}
									class={btnGhostSm + ' border-(--color-primary-300-600)'}
								>
									{$t('admin.clearFilters')}
								</button>
								<details class="relative z-50 min-w-0 sm:ml-1">
									<summary
										class="cursor-pointer list-none rounded-md border border-(--color-surface-200-700) bg-transparent px-3 py-1.5 text-xs font-medium text-(--color-surface-800-200) hover:bg-[color-mix(in_oklab,var(--color-surface-950)_6%,transparent)] dark:hover:bg-[color-mix(in_oklab,var(--color-surface-50)_8%,transparent)] [&::-webkit-details-marker]:hidden"
									>
										{$t('admin.bulkMoreActions')}
									</summary>
									<div
										class="absolute right-0 z-60 mt-1 min-w-48 rounded-md border border-(--color-surface-200-700) bg-(--color-surface-50-950) py-1 shadow-xl"
									>
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-(--color-surface-100-900)"
											onclick={() => {
												bulkUpdatePhotos({ isPublished: true });
											}}
											disabled={isBulkUpdating}
										>
											{$t('admin.bulkPublishPhotos')}
										</button>
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-(--color-surface-100-900)"
											onclick={() => bulkUpdatePhotos({ isPublished: false })}
											disabled={isBulkUpdating}
										>
											{$t('admin.bulkUnpublishPhotos')}
										</button>
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-(--color-surface-100-900)"
											onclick={() => {
												(document.activeElement as HTMLElement)?.blur?.();
												openAddToGroupDialog();
											}}
											disabled={isBulkUpdating}
										>
											{$t('admin.bulkActionAddToGroup')}
										</button>
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-(--color-surface-100-900)"
											onclick={() => {
												(document.activeElement as HTMLElement)?.blur?.();
												openLocationDialog();
											}}
											disabled={isBulkUpdating}
										>
											{$t('admin.setLocation')}
										</button>
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-(--color-surface-100-900)"
											onclick={() => {
												(document.activeElement as HTMLElement)?.blur?.();
												void openFindPlaceDialog();
											}}
											disabled={isBulkUpdating || findPlaceBusy}
										>
											{$t('admin.findPlace')}
										</button>
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-(--color-surface-100-900)"
											onclick={() => {
												(document.activeElement as HTMLElement)?.blur?.();
												void startDescribePhotos();
											}}
											disabled={isBulkUpdating || describeJob?.status === 'running'}
										>
											{$t('admin.describePhotos')}
										</button>
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-(--color-surface-100-900)"
											onclick={() => {
												(document.activeElement as HTMLElement)?.blur?.();
												openMetadataDialog();
											}}
											disabled={isBulkUpdating}
										>
											{$t('admin.setMetadata')}
										</button>
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-(--color-surface-100-900)"
											onclick={() => {
												(document.activeElement as HTMLElement)?.blur?.();
												bulkReExtractExif();
											}}
											disabled={isBulkUpdating}
										>
											{$t('admin.reExtractExif')}
										</button>
										<button
											type="button"
											class="block w-full px-3 py-2 text-left text-sm hover:bg-(--color-surface-100-900)"
											onclick={() => {
												(document.activeElement as HTMLElement)?.blur?.();
												bulkRegenerateThumbnails();
											}}
											disabled={isBulkUpdating || (regenProgress?.inProgress ?? false)}
										>
											{$t('admin.regenerateThumbnails')}
										</button>
									</div>
								</details>
							</div>
						</div>
					</div>
				{/if}

				{#if regenProgress?.inProgress}
					<div class="mb-4 p-4 bg-amber-50 border border-amber-200 rounded-lg">
						<div class="flex items-center justify-between mb-2">
							<span class="text-sm font-medium text-amber-900">
								Regenerating thumbnails… {regenProgress.processed + regenProgress.failed}/{regenProgress.total}
								{#if regenProgress.failed > 0}
									<span class="text-amber-700">({regenProgress.failed} failed)</span>
								{/if}
							</span>
						</div>
						<div class="w-full bg-amber-200 rounded-full h-2.5">
							<div
								class="bg-amber-600 h-2.5 rounded-full transition-all duration-300"
								style="width: {regenProgress.total ? Math.round(((regenProgress.processed + regenProgress.failed) / regenProgress.total) * 100) : 0}%"
							></div>
						</div>
					</div>
				{/if}

				{#snippet photoTile(photo: Photo, groupId: string | null = null)}
					{@const photoUrl = getPhotoGridUrl(photo, '')}
					{@const photoFallbackUrl = getPhotoFullUrl(photo, '')}
					{@const isSelected = selectedPhotoIds.has(photo._id)}
					{@const isProcessing = photo.processingStatus === 'pending' || photo.processingStatus === 'processing'}
					{@const isFailed = photo.processingStatus === 'failed'}
					{@const takenAtLabel = formatPhotoTakenAt(photo)}
					{@const locationLabel = photoLocationLabel(photo)}
					{@const baseName = photoBaseName(photo)}
					{@const landmarkLabel = (photo.landmark || '').trim() || photoDescriptionText(photo)}
					{@const tileAspect = photoTileAspectRatio(photo)}
					<div
						class="relative z-0 group select-none"
						onclick={(event) => {
							if (!event.shiftKey) return;
							const target = event.target;
							if (target instanceof Element && target.closest('a, button')) return;
							event.preventDefault();
							window.getSelection()?.removeAllRanges();
							selectPhotoRange(photo._id);
						}}
					>
						<div
							class="relative overflow-hidden rounded-lg bg-(--color-surface-200-800) {tileAspect
								? ''
								: 'aspect-square'} {isSelected
								? 'ring-4 ring-(--color-primary-500) ring-offset-2 ring-offset-(--color-surface-50-950)'
								: ''}"
							style={tileAspect ? `aspect-ratio: ${tileAspect}` : ''}
						>
							<div class="absolute top-2 left-2 z-20">
								<button
									type="button"
									role="checkbox"
									aria-checked={isSelected}
									onclick={(event) => onPhotoSelectClick(event, photo._id)}
									class="flex h-5 w-5 items-center justify-center rounded border {isSelected
										? 'border-(--color-primary-600) bg-(--color-primary-600) text-white'
										: 'border-surface-300-700 bg-(--color-surface-50-950)/90 text-transparent'} cursor-pointer focus:ring-2 focus:ring-(--color-primary-500)"
									title={isSelected
										? 'Deselect'
										: 'Select. Shift-click another photo to select the range.'}
								>
									<svg class="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
										<path
											fill-rule="evenodd"
											d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
											clip-rule="evenodd"
										/>
									</svg>
								</button>
							</div>
							{#if isProcessing}
								<div class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-(--color-surface-100-900) text-(--color-surface-600-400)">
									<svg class="h-8 w-8 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
										<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
									</svg>
									<span class="text-xs font-medium">Processing…</span>
								</div>
							{:else if isFailed}
								<div class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300">
									<svg class="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
										<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M4.93 19h14.14a2 2 0 001.72-3l-7.07-12a2 2 0 00-3.44 0l-7.07 12a2 2 0 001.72 3z" />
									</svg>
									<span class="text-xs font-medium">Processing failed</span>
								</div>
							{:else if photoUrl}
								<img
									src={photoUrl}
									alt={getPhotoTitle(photo)}
									class="relative z-0 h-full w-full object-contain"
									loading="lazy"
									style="image-orientation: from-image; {getPhotoRotationStyle(photo)}"
									onerror={(e) => {
										const target = e.currentTarget as HTMLImageElement;
										if (
											photoFallbackUrl &&
											photoFallbackUrl !== photoUrl &&
											target.src !== photoFallbackUrl
										) {
											target.src = photoFallbackUrl;
											return;
										}
										logger.debug('Image failed to load:', photoUrl, photo);
										target.style.display = 'none';
									}}
								/>
							{:else}
								<div class="flex h-full w-full items-center justify-center">
									<svg class="w-12 h-12 text-(--color-surface-400-600)" fill="none" viewBox="0 0 24 24" stroke="currentColor">
										<path
											stroke-linecap="round"
											stroke-linejoin="round"
											stroke-width="2"
											d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
										/>
									</svg>
								</div>
							{/if}
							<div
								class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-black/0 opacity-0 transition-[opacity,background-color] group-hover:pointer-events-auto group-hover:bg-black/50 group-hover:opacity-100"
							>
								<div class="flex flex-wrap justify-center gap-2">
									<a
										href="/admin/photos/{photo._id}/edit"
										class="rounded-md border border-white/50 bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm hover:bg-white/20"
									>
										{$t('admin.edit')}
									</a>
									{#if groupId}
										<button
											type="button"
											onclick={() => ungroupPhoto(photo._id)}
											disabled={isBulkUpdating}
											class="rounded-md border border-white/50 bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm hover:bg-white/20 disabled:opacity-50"
										>
											{$t('admin.removeFromGroup')}
										</button>
									{/if}
									<button
										type="button"
										onclick={() => openPhotoDeleteDialog(photo)}
										disabled={photoDeleteDialog.isDeleting}
										class="rounded-md border border-red-300/80 bg-red-500/20 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500/35 disabled:opacity-50"
									>
										{$t('admin.delete')}
									</button>
								</div>
							</div>
							{#if !photo.isPublished}
								<div class="absolute top-2 right-2 z-20">
									<span
										class="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-yellow-100 text-yellow-800"
									>
										{$t('admin.draft')}
									</span>
								</div>
							{/if}
						</div>
						<div class="mt-1.5 min-w-0 space-y-0.5 px-0.5">
							{#if baseName}
								<p class="truncate text-[11px] font-medium leading-tight text-(--color-surface-900-100)" title={baseName}>
									{baseName}
								</p>
							{/if}
							<p
								class="flex items-center gap-1 text-[11px] leading-tight {takenAtLabel
									? 'text-(--color-surface-700-300)'
									: 'text-(--color-surface-500-500)'}"
								title={takenAtLabel || $t('admin.photoNoDateTaken')}
							>
								<svg class="h-3 w-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
								</svg>
								<span class="truncate">{takenAtLabel || $t('admin.photoNoDateTaken')}</span>
							</p>
							<p
								class="flex items-center gap-1 text-[11px] leading-tight {locationLabel
									? 'text-(--color-surface-700-300)'
									: 'text-(--color-surface-500-500)'}"
								title={locationLabel || $t('admin.noLocation')}
							>
								<svg class="h-3 w-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
								</svg>
								<span class="truncate">{locationLabel || $t('admin.noLocation')}</span>
							</p>
							{#if landmarkLabel}
								<p class="truncate text-[11px] leading-tight text-(--color-surface-600-400)" title={landmarkLabel}>
									{landmarkLabel}
								</p>
							{/if}
						</div>
					</div>
				{/snippet}

				{#if photosLoading}
					<div class="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" role="status" aria-live="polite">
						{#each Array(12) as _, i (i)}
							<div class="aspect-square animate-pulse rounded-lg bg-(--color-surface-200-800)"></div>
						{/each}
					</div>
					<p class="mt-4 text-center text-sm text-(--color-surface-600-400)">{$t('admin.loadingPhotos')}</p>
				{:else if photos.length === 0}
					<div class="text-center py-12">
						<svg
							class="mx-auto h-12 w-12 text-(--color-surface-400-600)"
							fill="none"
							viewBox="0 0 24 24"
							stroke="currentColor"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
							/>
						</svg>
						<h3 class="mt-2 text-sm font-medium text-(--color-surface-950-50)">No photos yet</h3>
						<p class="mt-1 text-sm text-(--color-surface-600-400)">Upload photos to get started</p>
						<div class="mt-6">
							<a
								href="/admin/photos/upload?albumId={albumId}"
								class="{adminBtnPrimarySm} {adminRingPrimary}"
							>
								Upload Photos
							</a>
						</div>
					</div>
				{:else if hasPhotoGroups}
					<div class="space-y-4">
						{#each photoGroupLayout.groups as section (section.group._id)}
							<details class="rounded-lg border border-surface-200-800 bg-(--color-surface-50-950)" open>
								<summary
									class="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 font-medium text-(--color-surface-900-100) marker:content-none [&::-webkit-details-marker]:hidden"
								>
									<span class="inline-flex min-w-0 items-center gap-2">
										<span class="text-(--color-surface-500-400)" aria-hidden="true">▾</span>
										{MultiLangUtils.getTextValue(section.group.title, $currentLanguage) || $t('admin.untitledPhotoGroup')}
										<span class="text-sm font-normal text-(--color-surface-500-400)">
											{section.photos.length}
											{section.photos.length === 1 ? $t('admin.photoSingular') : $t('admin.photosPlural')}
											{#if section.group.locationId}
												{@const groupLocation = locations.find((location) => location._id === section.group.locationId)}
												{#if groupLocation}
													{' · '}
													{locationHierarchyLabel(groupLocation, $currentLanguage)}
												{/if}
											{/if}
										</span>
									</span>
									{#if section.photos.length > 0}
										<button
											type="button"
											class="{btnGhostSm} shrink-0"
											onclick={(event) => {
												event.preventDefault();
												event.stopPropagation();
												toggleSelectPhotoIds(section.photos.map((photo) => photo._id));
											}}
										>
											{photoIdsAllSelected(section.photos.map((photo) => photo._id))
												? $t('admin.deselectAll')
												: $t('admin.selectAll')}
										</button>
									{/if}
								</summary>
								<div class="px-4 pb-4">
									{#if section.photos.length === 0}
										<p class="text-sm text-(--color-surface-600-400)">{$t('admin.groupAccordionEmpty')}</p>
									{:else}
										<div class="relative z-0 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 items-start gap-4">
											{#each section.photos as photo (photo._id)}
												{@render photoTile(photo, section.group._id)}
											{/each}
										</div>
									{/if}
								</div>
							</details>
						{/each}
						{#if photoGroupLayout.ungrouped.length > 0}
							<div class="flex items-center justify-between gap-2 pt-2">
								<h3 class="text-lg font-semibold text-(--color-surface-900-100)">
									{$t('admin.ungroupedPhotos')}
									<span class="text-sm font-normal text-(--color-surface-500-400)">
										({photoGroupLayout.ungrouped.length})
									</span>
								</h3>
								<button
									type="button"
									class={btnGhostSm}
									onclick={() =>
										toggleSelectPhotoIds(photoGroupLayout.ungrouped.map((photo) => photo._id))}
								>
									{photoIdsAllSelected(photoGroupLayout.ungrouped.map((photo) => photo._id))
										? $t('admin.deselectAll')
										: $t('admin.selectAll')}
								</button>
							</div>
							<div class="relative z-0 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 items-start gap-4">
								{#each photoGroupLayout.ungrouped as photo (photo._id)}
									{@render photoTile(photo, null)}
								{/each}
							</div>
						{/if}
					</div>
				{:else}
					<div class="relative z-0 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 items-start gap-4">
						{#each photosByTakenAt as photo (photo._id)}
							{@render photoTile(photo, null)}
						{/each}
					</div>
				{/if}
			</div>
			<!-- Videos Grid (v1: no poster, play icon + delete) -->
			<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-6 mt-6">
				<div class="flex items-center justify-between mb-6">
					<h2 class="text-2xl font-bold text-(--color-surface-950-50)">
						Videos ({videos.length})
					</h2>
					<a href="/admin/photos/upload?albumId={albumId}" class={btnGhostSm}>
						{$t('admin.uploadVideo')}
					</a>
				</div>

				{#if videosError}
					<div class="mb-4 rounded-md bg-red-50 p-4 text-sm text-red-700">{videosError}</div>
				{/if}

				{#if videosLoading}
					<div class="text-center py-8 text-sm text-(--color-surface-600-400)">Loading videos…</div>
				{:else if videos.length === 0}
					<div class="text-center py-8 text-sm text-(--color-surface-600-400)">
						No videos in this album.
					</div>
				{:else}
					<div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
						{#each videos as video}
							<div class="relative group">
								<div class="aspect-video w-full overflow-hidden rounded-md bg-black flex items-center justify-center relative">
									{#if video.poster?.url}
										<img
											src={video.poster.url}
											alt=""
											loading="lazy"
											class="absolute inset-0 h-full w-full object-cover"
										/>
									{/if}
									<svg class="relative w-12 h-12 text-white/85 drop-shadow" viewBox="0 0 24 24" aria-hidden="true">
										<path fill="currentColor" d="M8 5v14l11-7z" />
									</svg>
									{#if video.duration}
										<span class="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white">
											{formatVideoDuration(video.duration)}
										</span>
									{/if}
								</div>
								<div class="mt-2 text-xs text-(--color-surface-800-200)">
									<div class="truncate font-medium" title={video.originalFilename || video.filename || ''}>
										{video.originalFilename || video.filename || 'Video'}
									</div>
									<div class="mt-0.5 flex gap-2 text-(--color-surface-500-500)">
										{#if video.size}<span>{formatVideoSize(video.size)}</span>{/if}
										{#if video.dimensions?.width && video.dimensions?.height}
											<span>{video.dimensions.width}×{video.dimensions.height}</span>
										{/if}
									</div>
								</div>
								<div class="absolute top-2 right-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
									<a
										href="/admin/videos/{video._id}/edit"
										class="rounded-md border border-white/50 bg-white/10 px-2 py-1 text-xs font-medium text-white backdrop-blur-sm hover:bg-white/20"
									>
										{$t('admin.edit')}
									</a>
									<button
										type="button"
										onclick={() => deleteVideo(video._id)}
										disabled={videoDeleteId === video._id}
										class="rounded-md border border-red-300/80 bg-red-500/20 px-2 py-1 text-xs font-medium text-white backdrop-blur-sm hover:bg-red-500/35 disabled:opacity-50"
									>
										{videoDeleteId === video._id ? 'Deleting…' : $t('admin.delete')}
									</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<!-- Delete Album Confirmation Dialog -->
{#if album}
	<AdminConfirmDialog
		open={showDeleteDialog}
		title={$t('admin.deleteAlbum')}
		message={$t('admin.confirmDeleteAlbumWithPhotos')
			.replace('{name}', getAlbumName(album))}
		confirmText={$t('admin.deleteAlbum')}
		cancelText={$t('admin.cancel')}
		variant="danger"
		onOpenChange={(o) => {
			if (!o) showDeleteDialog = false;
		}}
		onConfirm={deleteAlbum}
	/>
{/if}

{#if showFaceReview}
	<AlbumFaceReviewDialog
		photos={photos}
		onClose={() => {
			showFaceReview = false;
		}}
	/>
{/if}

<!-- Delete Photo Confirmation Dialog -->
<AdminConfirmDialog
	open={photoDeleteDialog.isOpen}
	title={$t('admin.deletePhoto')}
	message={$t('admin.confirmDeletePhoto')
		.replace('{title}', photoDeleteDialog.photoTitle)}
	confirmText={photoDeleteDialog.isDeleting ? $t('admin.deleting') : $t('admin.delete')}
	cancelText={$t('admin.cancel')}
	variant="danger"
	confirmDisabled={photoDeleteDialog.isDeleting}
	onOpenChange={(o) => {
		if (!o) closePhotoDeleteDialog();
	}}
	onConfirm={confirmDeletePhoto}
/>

<AdminConfirmDialog
	open={bulkDeleteDialogOpen}
	title={$t('admin.bulkDeletePhotosTitle')}
	message={$t('admin.bulkDeletePhotosMessage').replace('{count}', String(selectedPhotoIds.size))}
	confirmText={isBulkDeletingPhotos ? $t('admin.deleting') : $t('admin.delete')}
	cancelText={$t('admin.cancel')}
	variant="danger"
	confirmDisabled={isBulkDeletingPhotos}
	onOpenChange={(o) => {
		if (!o) bulkDeleteDialogOpen = false;
	}}
	onConfirm={confirmBulkDeletePhotos}
/>

<!-- Add to photo group dialog -->
{#if showAddToGroupDialog && album}
	<div class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
		<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-6 max-w-md w-full mx-4">
			<h3 class="text-lg font-semibold mb-4">
				{$t('admin.addToGroupForCount')
					.replace('{count}', String(selectedPhotoIds.size))
					.replace(
						'{photosLabel}',
						selectedPhotoIds.size === 1 ? $t('admin.photoSingular') : $t('admin.photosPlural')
					)}
			</h3>
			<div class="mb-4">
				<label for="photo-group-select" class="block text-sm font-medium text-(--color-surface-800-200) mb-2">
					{$t('admin.selectPhotoGroup')}
				</label>
				<select
					id="photo-group-select"
					bind:value={selectedGroupId}
					class="w-full px-3 py-2 border border-surface-300-700 rounded-md focus:outline-none focus:ring-2 focus:ring-(--color-primary-500)"
				>
					{#each serializeAlbumPhotoGroups(album.photoGroups) as group (group._id)}
						<option value={group._id}>
							{MultiLangUtils.getTextValue(group.title, $currentLanguage) || $t('admin.untitledPhotoGroup')}
						</option>
					{/each}
				</select>
				<p class="mt-2 text-xs text-(--color-surface-500-400)">{$t('admin.addToGroupHint')}</p>
			</div>
			<div class="flex justify-end gap-2">
				<button
					onclick={() => {
						showAddToGroupDialog = false;
					}}
					type="button"
					class="{adminBtnSecondary} {adminRingPrimary}"
				>
					{$t('admin.cancel')}
				</button>
				<button
					type="button"
					onclick={applyAddToGroup}
					disabled={isBulkUpdating || !selectedGroupId}
					class="{adminBtnPrimarySm} {adminRingPrimary} disabled:opacity-50"
				>
					{isBulkUpdating ? $t('admin.applying') : $t('admin.apply')}
				</button>
			</div>
		</div>
	</div>
{/if}

<!-- Location Selection Dialog -->
{#if showLocationDialog}
	<div class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
		<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-6 max-w-md w-full mx-4">
			<h3 class="text-lg font-semibold mb-4">
				{$t('admin.setLocationForCount')
					.replace('{count}', String(selectedPhotoIds.size))
					.replace(
						'{photosLabel}',
						selectedPhotoIds.size === 1 ? $t('admin.photoSingular') : $t('admin.photosPlural')
					)}
			</h3>
			<div class="mb-4">
				<LocationCascadeSelect
					idPrefix="album-set-location"
					{locations}
					value={selectedLocationId ?? ''}
					onSelect={(id) => (selectedLocationId = id || null)}
				/>
			</div>
			<div class="flex justify-end gap-2">
				<button
					onclick={() => { showLocationDialog = false; selectedLocationId = null; }}
					type="button"
					class="{adminBtnSecondary} {adminRingPrimary}"
				>
					{$t('admin.cancel')}
				</button>
				<button
					type="button"
					onclick={applyLocation}
					disabled={isBulkUpdating}
					class="{adminBtnPrimarySm} {adminRingPrimary} disabled:opacity-50"
				>
					{isBulkUpdating ? $t('admin.applying') : $t('admin.apply')}
				</button>
		</div>
	</div>
</div>
{/if}

<!-- Find place from the photos themselves (no GPS) -->
{#if showFindPlaceDialog}
	<div class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
		<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-6 max-w-md w-full mx-4">
			<h3 class="text-lg font-semibold mb-2">
				{$t('admin.findPlaceTitle').replace('{count}', String(findPlaceSelectedCount))}
			</h3>
			{#if findPlaceBusy}
				<p class="text-sm text-(--color-surface-600-400) mb-4">{$t('admin.findPlaceSearching')}</p>
			{:else}
				<p class="text-sm text-(--color-surface-600-400) mb-4">
					{$t('admin.findPlaceExamined')
						.replace('{examined}', String(findPlaceExamined))
						.replace('{selected}', String(findPlaceSelectedCount))}
				</p>
				{#if findPlaceError}
					<p class="mb-4 text-sm text-red-700 dark:text-red-300">{findPlaceError}</p>
				{/if}
				{#if findPlaceSuggestions.length > 0}
					<div class="mb-4 space-y-2">
						{#each findPlaceSuggestions as suggestion, index (suggestion.name)}
							<label class="flex items-start gap-2 rounded-md border border-surface-200-800 p-2 cursor-pointer">
								<input type="radio" name="find-place" checked={findPlaceChoice === index} onchange={() => (findPlaceChoice = index)} />
								<span class="text-sm text-(--color-surface-950-50)">
									{suggestion.name}
									<span class="block text-xs text-(--color-surface-500-400)">
										{matchingLocation(suggestion.name) ? $t('admin.findPlaceExisting') : $t('admin.findPlaceNew')}
									</span>
								</span>
							</label>
						{/each}
					</div>
				{/if}
			{/if}
			<div class="flex justify-end gap-2">
				<button
					type="button"
					onclick={() => {
						showFindPlaceDialog = false;
					}}
					class="{adminBtnSecondary} {adminRingPrimary}"
					disabled={findPlaceApplying}
				>
					{$t('admin.cancel')}
				</button>
				<button
					type="button"
					onclick={() => void applyFindPlace()}
					disabled={findPlaceBusy || findPlaceApplying || findPlaceSuggestions.length === 0}
					class="{adminBtnPrimarySm} {adminRingPrimary} disabled:opacity-50"
				>
					{findPlaceApplying ? $t('admin.applying') : $t('admin.findPlaceAssign')}
				</button>
			</div>
		</div>
	</div>
{/if}

<!-- Tags Selection Dialog -->
{#if showTagsDialog}
	<div class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
		<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-6 max-w-md w-full mx-4 max-h-[80vh] flex flex-col">
			<h3 class="text-lg font-semibold mb-2">Set Tags for {selectedPhotoIds.size} Photo{selectedPhotoIds.size === 1 ? '' : 's'}</h3>
			<p class="text-sm text-(--color-surface-600-400) mb-4">
				{$t('admin.setTagsDescription')}
			</p>
			<div class="flex-1 overflow-y-auto border border-surface-200-800 rounded-md p-3 mb-4 min-h-50">
				{#if tags.length === 0}
					<p class="text-sm text-(--color-surface-600-400)">{$t('admin.loadingTags')}</p>
				{:else}
					<div class="space-y-2">
						{#each tags as tag}
							{@const tagName = typeof tag.name === 'string' ? tag.name : MultiLangUtils.getTextValue(tag.name, $currentLanguage) || tag._id}
							<label class="flex items-center gap-2 cursor-pointer hover:bg-(--color-surface-50-950) p-2 rounded">
								<input
									type="checkbox"
									checked={selectedTagIds.includes(tag._id)}
									onchange={() => toggleTag(tag._id)}
								/>
								<span class="text-sm text-(--color-surface-950-50)">{tagName}</span>
								{#if tag.category}
									<span class="text-xs text-(--color-surface-600-400)">({tag.category})</span>
								{/if}
							</label>
						{/each}
					</div>
				{/if}
			</div>
			<div class="flex justify-end gap-2">
				<button
					type="button"
					onclick={() => { showTagsDialog = false; selectedTagIds = []; }}
					class="{adminBtnSecondary} {adminRingPrimary}"
				>
					{$t('admin.cancel')}
				</button>
				<button
					type="button"
					onclick={applyTags}
					disabled={isBulkUpdating}
					class="{adminBtnPrimarySm} {adminRingPrimary} disabled:opacity-50"
				>
					{isBulkUpdating ? $t('admin.applying') : $t('admin.apply')}
				</button>
			</div>
		</div>
	</div>
{/if}

<!-- People (bulk tag) dialog -->
{#if showPeopleDialog}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
		<div class="card preset-outlined-surface-200-800 bg-surface-50-950 mx-4 flex max-h-[80vh] w-full max-w-md flex-col p-6">
			<h3 class="mb-2 text-lg font-semibold">
				{$t('admin.bulkTagPersonDialogTitle').replace('{count}', String(selectedPhotoIds.size))}
			</h3>
			<p class="mb-4 text-sm text-(--color-surface-600-400)">
				{$t('admin.bulkTagPersonDialogDescription')}
			</p>
			<div class="mb-4 min-h-50 flex-1 overflow-y-auto rounded-md border border-surface-200-800 p-3">
				{#if people.length === 0}
					<p class="text-sm text-(--color-surface-600-400)">{$t('admin.loadingPeople')}</p>
				{:else}
					<div class="space-y-2">
						{#each people as person}
							{@const personName =
								typeof person.name === 'string'
									? person.name
									: MultiLangUtils.getTextValue(person.name, $currentLanguage) || person._id}
							<label
								class="flex cursor-pointer items-center gap-2 rounded p-2 hover:bg-(--color-surface-50-950)"
							>
								<input
									type="checkbox"
									checked={selectedPersonIds.includes(person._id)}
									onchange={() => togglePerson(person._id)}
								/>
								<span class="text-sm text-(--color-surface-950-50)">{personName}</span>
							</label>
						{/each}
					</div>
				{/if}
			</div>
			<div class="flex justify-end gap-2">
				<button
					type="button"
					onclick={() => {
						showPeopleDialog = false;
						selectedPersonIds = [];
					}}
					class="{adminBtnSecondary} {adminRingPrimary}"
				>
					{$t('admin.cancel')}
				</button>
				<button
					type="button"
					onclick={applyPeople}
					disabled={isBulkUpdating}
					class="{adminBtnPrimarySm} {adminRingPrimary} disabled:opacity-50"
				>
					{isBulkUpdating ? $t('admin.applying') : $t('admin.apply')}
				</button>
			</div>
		</div>
	</div>
{/if}

<!-- Metadata (Rating/Category) Dialog -->
{#if showMetadataDialog}
	<div class="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
		<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-6 max-w-md w-full mx-4">
			<h3 class="text-lg font-semibold mb-4">
				{$t('admin.setMetadataForCount')
					.replace('{count}', String(selectedPhotoIds.size))
					.replace(
						'{photosLabel}',
						selectedPhotoIds.size === 1 ? $t('admin.photoSingular') : $t('admin.photosPlural')
					)}
			</h3>
			<p class="text-sm text-(--color-surface-600-400) mb-4">
				{$t('admin.setMetadataDescription')}
			</p>
			<div class="space-y-4 mb-4">
				<div>
					<label for="bulk-rating" class="block text-sm font-medium text-(--color-surface-800-200) mb-1">
						{$t('admin.ratingLabel')}
					</label>
					<select
						id="bulk-rating"
						bind:value={bulkMetadataRating}
						class="w-full px-3 py-2 border border-surface-300-700 rounded-md focus:outline-none focus:ring-2 focus:ring-(--color-primary-500)"
					>
						<option value="">{ $t('admin.leaveUnchangedOption') }</option>
						{#each [1, 2, 3, 4, 5] as n}
							<option value={n}>{n}</option>
						{/each}
					</select>
				</div>
				<div>
					<label for="bulk-category" class="block text-sm font-medium text-(--color-surface-800-200) mb-1">
						{$t('admin.categoryLabel')}
					</label>
					<input
						id="bulk-category"
						type="text"
						bind:value={bulkMetadataCategory}
						class="w-full px-3 py-2 border border-surface-300-700 rounded-md focus:outline-none focus:ring-2 focus:ring-(--color-primary-500)"
						placeholder={$t('admin.categoryPlaceholder')}
					/>
				</div>
				<div class="border-t border-surface-200-800 pt-3 mt-3">
					<span class="block text-sm font-medium text-(--color-surface-800-200) mb-2">
						{$t('admin.exifOverridesLabel')}
					</span>
					<div class="grid grid-cols-1 gap-3">
						<div>
							<label for="bulk-exif-date" class="block text-xs font-medium text-(--color-surface-600-400) mb-0.5">
								{$t('admin.exifDateTakenLabel')}
							</label>
							<input
								id="bulk-exif-date"
								type="datetime-local"
								class="w-full px-3 py-2 border border-surface-300-700 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-(--color-primary-500)"
								bind:value={bulkExifDate}
							/>
						</div>
						<div>
							<label for="bulk-exif-make" class="block text-xs font-medium text-(--color-surface-600-400) mb-0.5">
								{$t('admin.exifMakeLabel')}
							</label>
							<input
								id="bulk-exif-make"
								type="text"
								class="w-full px-3 py-2 border border-surface-300-700 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-(--color-primary-500)"
								placeholder={$t('admin.exifMakePlaceholder')}
								bind:value={bulkExifMake}
							/>
						</div>
						<div>
							<label for="bulk-exif-model" class="block text-xs font-medium text-(--color-surface-600-400) mb-0.5">
								{$t('admin.exifModelLabel')}
							</label>
							<input
								id="bulk-exif-model"
								type="text"
								class="w-full px-3 py-2 border border-surface-300-700 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-(--color-primary-500)"
								placeholder={$t('admin.exifModelPlaceholder')}
								bind:value={bulkExifModel}
							/>
						</div>
					</div>
				</div>
			</div>
			<div class="flex justify-end gap-2">
				<button
					type="button"
					onclick={() => { showMetadataDialog = false; bulkMetadataRating = ''; bulkMetadataCategory = ''; bulkExifDate = ''; bulkExifMake = ''; bulkExifModel = ''; }}
					class="{adminBtnSecondary} {adminRingPrimary}"
				>
					{$t('admin.cancel')}
				</button>
				<button
					type="button"
					onclick={applyMetadata}
					disabled={isBulkUpdating || (bulkMetadataRating === '' && bulkMetadataCategory.trim() === '' && !bulkExifDate.trim() && !bulkExifMake.trim() && !bulkExifModel.trim())}
					class="{adminBtnPrimarySm} {adminRingPrimary} disabled:opacity-50 disabled:cursor-not-allowed"
				>
					{isBulkUpdating ? $t('admin.applying') : $t('admin.apply')}
				</button>
			</div>
		</div>
	</div>
{/if}

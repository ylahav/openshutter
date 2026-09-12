<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { currentLanguage } from '$stores/language';
	import { MultiLangUtils } from '$utils/multiLang';
	import { t } from '$stores/i18n';
	import { getPhotoFullUrl } from '$lib/utils/photoUrl';
	import { getPhotoTitle } from '$lib/utils/photoUtils';
	import { logger } from '$lib/utils/logger';
	import { handleApiErrorResponse } from '$lib/utils/errorHandler';
	import { adminToast } from '$lib/admin/adminToast';
	import { adminBtnPrimarySm, adminBtnSecondary } from '$lib/admin/admin-cerberus';
	import FaceDetectionViewer from '$lib/components/FaceDetectionViewer.svelte';
	import FaceMatchingPanel from '$lib/components/FaceMatchingPanel.svelte';
	import {
		photosReadyForFaceScan,
		shouldAutoDetectFaces,
		shouldAutoMatchFaces,
		type AlbumFacePhoto,
	} from '$lib/admin/albumFaceReview';

	interface Person {
		_id: string;
		fullName?: string | { en?: string; he?: string };
		firstName?: string | { en?: string; he?: string };
		name?: string | { en?: string; he?: string };
	}

	type FaceRow = {
		box: { x: number; y: number; width: number; height: number };
		landmarks?: {
			leftEye: { x: number; y: number };
			rightEye: { x: number; y: number };
			nose: { x: number; y: number };
			mouth: { x: number; y: number };
		};
		matchedPersonId?: string;
		confidence?: number;
	};

	interface Props {
		photos: AlbumFacePhoto[];
		onClose: () => void;
	}

	let { photos, onClose }: Props = $props();

	let queue = $state<AlbumFacePhoto[]>([]);
	let photoIndex = $state(0);
	let faces = $state<FaceRow[]>([]);
	let people = $state<Person[]>([]);
	let matching = $state(false);
	let stepReady = $state(false);
	let autoDetectThisPhoto = $state(false);

	const currentPhoto = $derived(queue[photoIndex] ?? null);
	const imageUrl = $derived(currentPhoto ? getPhotoFullUrl(currentPhoto, '') : '');

	function personName(person: Person): string {
		return (
			MultiLangUtils.getTextValue(
				person.fullName || person.firstName || person.name || {},
				$currentLanguage,
			) || 'Unknown'
		);
	}

	function getPersonNameById(personId: string | null | undefined): string {
		if (!personId) return 'Unknown';
		const person = people.find((p) => String(p._id) === String(personId).trim());
		return person ? personName(person) : 'Unknown';
	}

	function getFaceLabel(faceIndex: number, matchedPersonId: string | undefined = undefined): string {
		if (!matchedPersonId) return `Face ${faceIndex + 1}`;
		const name = getPersonNameById(matchedPersonId);
		return name && name !== 'Unknown' ? name : `Face ${faceIndex + 1}`;
	}

	function mapFaces(raw: unknown): FaceRow[] {
		if (!Array.isArray(raw)) return [];
		return raw.map((face: FaceRow & { matchedPersonId?: unknown }) => ({
			box: face.box,
			landmarks: face.landmarks,
			matchedPersonId: face.matchedPersonId != null ? String(face.matchedPersonId) : undefined,
			confidence: face.confidence,
		}));
	}

	async function fetchPeople() {
		try {
			const response = await fetch('/api/admin/people?limit=1000', { credentials: 'include' });
			if (!response.ok) return;
			const result = await response.json();
			const data = result.data ?? result;
			const list = Array.isArray(data) ? data : data?.data ?? [];
			people = list.map((person: Person) => ({
				...person,
				_id: String(person._id),
			}));
		} catch (err) {
			logger.error('Failed to load people for face review', err);
		}
	}

	async function loadFaces(photoId: string) {
		try {
			const response = await fetch(`/api/admin/photos/${photoId}?t=${Date.now()}`, {
				credentials: 'include',
				cache: 'no-store',
			});
			if (!response.ok) return;
			const result = await response.json();
			const photo = result.data || result;
			faces = mapFaces(photo?.faceRecognition?.faces);
		} catch (err) {
			logger.error('Failed to load photo faces', err);
		}
	}

	async function autoMatch(photoId: string) {
		matching = true;
		try {
			const response = await fetch('/api/admin/face-recognition/match', {
				method: 'POST',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ photoId, threshold: 0.6 }),
			});
			if (!response.ok) {
				await handleApiErrorResponse(response);
			}
		} catch (err) {
			logger.error('Auto-match failed during album face review', err);
		} finally {
			matching = false;
		}
	}

	async function onFaceDetected(photoId: string, detected: { descriptor?: unknown }[]) {
		if (currentPhoto?._id !== photoId) return;
		await loadFaces(photoId);
		if (currentPhoto?._id !== photoId) return;
		if (detected.length > 0 && shouldAutoMatchFaces(faces)) {
			await autoMatch(photoId);
			if (currentPhoto?._id !== photoId) return;
			await loadFaces(photoId);
		}
		await fetchPeople();
	}

	async function onMatchComplete() {
		const photo = currentPhoto;
		if (!photo) return;
		await loadFaces(photo._id);
		await fetchPeople();
	}

	async function showPhoto(index: number) {
		if (index < 0 || index >= queue.length) return;
		stepReady = false;
		autoDetectThisPhoto = false;
		photoIndex = index;
		faces = [];
		const photo = queue[index];
		await loadFaces(photo._id);
		if (currentPhoto?._id !== photo._id) return;
		if (shouldAutoMatchFaces(faces)) {
			await autoMatch(photo._id);
			if (currentPhoto?._id !== photo._id) return;
			await loadFaces(photo._id);
		}
		autoDetectThisPhoto = shouldAutoDetectFaces(faces);
		stepReady = true;
	}

	function goPrev() {
		void showPhoto(photoIndex - 1);
	}

	function goNext() {
		if (photoIndex >= queue.length - 1) {
			onClose();
			return;
		}
		void showPhoto(photoIndex + 1);
	}

	function handleKeydown(e: KeyboardEvent) {
		const tag = (e.target as HTMLElement | null)?.tagName;
		if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
		if (e.key === 'Escape') {
			e.preventDefault();
			onClose();
			return;
		}
		if (e.key === 'ArrowRight') {
			e.preventDefault();
			goNext();
		} else if (e.key === 'ArrowLeft') {
			e.preventDefault();
			goPrev();
		}
	}

	onMount(() => {
		const prevOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		window.addEventListener('keydown', handleKeydown);
		queue = photosReadyForFaceScan(photos);
		void fetchPeople();
		if (queue.length === 0) {
			adminToast.info({ title: $t('admin.reviewFacesNoReady') });
			onClose();
		} else {
			void showPhoto(0);
		}
		return () => {
			document.body.style.overflow = prevOverflow;
		};
	});

	onDestroy(() => {
		if (typeof window !== 'undefined') {
			window.removeEventListener('keydown', handleKeydown);
		}
	});
</script>

<div
	class="fixed inset-0 z-[10040] flex items-center justify-center bg-black/50 p-4"
	role="dialog"
	aria-modal="true"
	aria-labelledby="album-face-review-title"
>
	<div
		class="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-(--color-surface-200-700) bg-surface-50-950 shadow-xl"
	>
		<header
			class="flex shrink-0 items-center justify-between gap-3 border-b border-(--color-surface-200-700) px-4 py-3"
		>
			<div class="min-w-0">
				<h2 id="album-face-review-title" class="truncate text-lg font-semibold">
					{$t('admin.reviewFaces')}
				</h2>
				{#if currentPhoto}
					<p class="truncate text-sm text-(--color-surface-600-400)">
						{$t('admin.reviewFacesPhotoProgress')
							.replace('{current}', String(photoIndex + 1))
							.replace('{total}', String(queue.length))}
						· {getPhotoTitle(currentPhoto)}
					</p>
				{/if}
			</div>
			<button type="button" class={adminBtnSecondary} onclick={onClose}>
				{$t('admin.reviewFacesClose')}
			</button>
		</header>

		<div class="min-h-0 flex-1 overflow-y-auto p-4">
			{#if currentPhoto && imageUrl && stepReady}
				{@const reviewingPhotoId = currentPhoto._id}
				<p class="mb-4 text-sm text-(--color-surface-600-400)">
					{$t('admin.reviewFacesHint')}
				</p>
				{#key reviewingPhotoId}
					<div class="space-y-6">
						<FaceDetectionViewer
							imageUrl={imageUrl}
							photoId={reviewingPhotoId}
							rotation={currentPhoto.rotation}
							detectedFaces={faces}
							{getFaceLabel}
							{people}
							getPersonName={getPersonNameById}
							autoDetect={autoDetectThisPhoto}
							onFaceDetected={(detected) => onFaceDetected(reviewingPhotoId, detected)}
							onError={(err) => {
								if (err && !err.includes('No faces detected')) {
									adminToast.error({ title: err });
								}
							}}
						/>
						<FaceMatchingPanel
							photoId={reviewingPhotoId}
							{faces}
							onMatchComplete={onMatchComplete}
						/>
					</div>
				{/key}
			{:else}
				<p class="text-sm text-(--color-surface-600-400)">
					{$t('admin.reviewFacesLoadingPhoto')}
				</p>
			{/if}
		</div>

		<footer
			class="flex shrink-0 items-center justify-between gap-2 border-t border-(--color-surface-200-700) px-4 py-3"
		>
			<button
				type="button"
				class={adminBtnSecondary}
				disabled={!stepReady || photoIndex === 0}
				onclick={goPrev}
			>
				{$t('admin.reviewFacesPrev')}
			</button>
			<button
				type="button"
				class={adminBtnPrimarySm}
				disabled={!stepReady || matching}
				onclick={goNext}
			>
				{photoIndex >= queue.length - 1 ? $t('admin.reviewFacesDone') : $t('admin.reviewFacesNext')}
			</button>
		</footer>
	</div>
</div>

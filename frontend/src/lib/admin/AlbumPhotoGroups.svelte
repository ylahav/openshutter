<script lang="ts">
	import { onMount } from 'svelte';
	import { currentLanguage } from '$stores/language';
	import { MultiLangUtils } from '$utils/multiLang';
	import MultiLangInput from '$lib/components/MultiLangInput.svelte';
	import MultiLangHTMLEditor from '$lib/components/MultiLangHTMLEditor.svelte';
	import { handleError, handleApiErrorResponse } from '$lib/utils/errorHandler';
	import { adminToast } from '$lib/admin/adminToast';
	import { adminBtnPrimarySm, adminBtnSecondary } from '$lib/admin/admin-cerberus';
	import { locationHierarchyLabel } from '$lib/utils/location-hierarchy';
	import { agreedAreaParent, locationForRecognizedPlaces, sharedGroupLocation } from '$lib/utils/group-location';
	import LocationCascadeSelect from '$lib/components/admin/LocationCascadeSelect.svelte';
	import { getPhotoGridUrl } from '$lib/utils/photoUrl';
	import {
		serializeAlbumPhotoGroups,
		type AlbumPhotoGroup
	} from '$lib/utils/photo-groups';

	type GroupPhoto = {
		_id: string;
		title?: unknown;
		filename?: string;
		originalName?: string;
		storage?: unknown;
		url?: string;
		location?: string | { _id?: string } | null;
	};

	let {
		albumId,
		groups = [],
		photos = [],
		onsaved
	}: {
		albumId: string;
		groups?: AlbumPhotoGroup[];
		photos?: GroupPhoto[];
		onsaved?: (next: AlbumPhotoGroup[]) => void;
	} = $props();

	let draft = $state<AlbumPhotoGroup[]>([]);
	let expandedId = $state('');
	let saving = $state(false);
	let error = $state('');
	let lastLoadedKey = $state('');
	let locationOptions = $state<
		Array<{ _id: string; name?: unknown; geoLevel?: string | null; parentId?: string | null; country?: string | null; state?: string | null; city?: string | null; ancestors?: Array<{ name?: unknown }> }>
	>([]);
	let findNotes = $state<Record<string, string>>({});
	let findSuggestions = $state<Record<string, string>>({});
	let findNewPlaces = $state<Record<string, { name: string; area?: string; latitude?: number; longitude?: number; source?: string }>>({});
	let findingGroupId = $state('');
	let addingGroupId = $state('');

	onMount(async () => {
		try {
			const response = await fetch('/api/admin/locations?limit=1000', { credentials: 'include' });
			if (!response.ok) return;
			const body = await response.json();
			locationOptions = Array.isArray(body?.data) ? body.data : [];
		} catch {
			locationOptions = [];
		}
	});

	$effect(() => {
		const key = JSON.stringify(serializeAlbumPhotoGroups(groups));
		if (key === lastLoadedKey) return;
		lastLoadedKey = key;
		draft = serializeAlbumPhotoGroups(groups).map((g) => ({
			...g,
			title: typeof g.title === 'object' && g.title ? { ...g.title } : g.title || {},
			description:
				typeof g.description === 'object' && g.description ? { ...g.description } : g.description || {},
			photoIds: [...(g.photoIds ?? [])],
			locationId: g.locationId || null,
			leadingPhotoId: g.leadingPhotoId || null,
		}));
	});

	function newGroupId() {
		const bytes = new Uint8Array(12);
		if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
			crypto.getRandomValues(bytes);
		} else {
			for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
		}
		return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
	}

	function addGroup() {
		const id = newGroupId();
		draft = [
			...draft,
			{
				_id: id,
				title: { en: `Group ${draft.length + 1}` },
				description: {},
				photoIds: [],
				locationId: null,
				leadingPhotoId: null,
				order: draft.length,
			},
		];
		expandedId = id;
	}

	function removeGroup(id: string) {
		draft = draft.filter((g) => g._id !== id).map((g, i) => ({ ...g, order: i }));
		if (expandedId === id) expandedId = '';
	}

	function photosInGroup(group: AlbumPhotoGroup): GroupPhoto[] {
		const ids = new Set(group.photoIds ?? []);
		return photos.filter((photo) => ids.has(photo._id));
	}

	function photoLocationId(photo: GroupPhoto): string {
		if (!photo.location) return '';
		if (typeof photo.location === 'string') return photo.location;
		return photo.location._id ? String(photo.location._id) : '';
	}

	function setGroupLocation(groupId: string, locationId: string) {
		draft = draft.map((group) => (group._id === groupId ? { ...group, locationId } : group));
	}

	function clearNewPlace(groupId: string) {
		if (!findNewPlaces[groupId]) return;
		const next = { ...findNewPlaces };
		delete next[groupId];
		findNewPlaces = next;
	}

	function showFoundLocation(groupId: string, locationId: string, seen = '') {
		findSuggestions = { ...findSuggestions, [groupId]: locationId };
		clearNewPlace(groupId);
		const location = locationOptions.find((item) => item._id === locationId);
		const label = locationHierarchyLabel(location ?? { name: '' }, $currentLanguage);
		const ownNames = location
			? Object.values(location.name && typeof location.name === 'object' ? location.name : { name: location?.name })
					.filter((value): value is string => typeof value === 'string')
					.map((value) => value.trim().toLowerCase())
			: [];
		const seenText = seen.trim();
		const imageNote =
			seenText && !ownNames.includes(seenText.toLowerCase()) ? ` The photos look like ${seenText}.` : '';
		findNotes = {
			...findNotes,
			[groupId]: label ? `${label}.${imageNote} Not saved yet.` : `Location found.${imageNote} Not saved yet.`
		};
	}

	async function findGroupLocation(groupId: string) {
		const group = draft.find((item) => item._id === groupId);
		if (!group || findingGroupId) return;
		const title = MultiLangUtils.getTextValue(group.title, $currentLanguage).trim();
		const groupPhotos = photosInGroup(group);
		if (groupPhotos.length === 0) {
			findSuggestions = { ...findSuggestions, [groupId]: '' };
			clearNewPlace(groupId);
			findNotes = { ...findNotes, [groupId]: 'Add photos to this group first.' };
			return;
		}
		const photoIds = groupPhotos.map(photoLocationId);
		const knownId = agreedAreaParent(photoIds, locationOptions);
		const known = knownId
			? locationHierarchyLabel(
					locationOptions.find((location) => location._id === knownId) ?? { name: '' },
					$currentLanguage
				)
			: '';
		findingGroupId = groupId;
		findSuggestions = { ...findSuggestions, [groupId]: '' };
		clearNewPlace(groupId);
		findNotes = { ...findNotes, [groupId]: 'Looking at the photos…' };
		try {
			const response = await fetch('/api/admin/photos/estimate-place', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({
					photoIds: groupPhotos.map((photo) => photo._id),
					title,
					known: known ? [known] : []
				})
			});
			const result = await response.json().catch(() => ({}));
			const message = typeof result?.message === 'string' ? result.message : '';
			const error = typeof result?.error === 'string' ? result.error : '';
			if (!response.ok || result?.success === false) {
				findNotes = {
					...findNotes,
					[groupId]: message || (error && error !== 'Bad Request' ? error : '') || 'Could not estimate a place from these photos.'
				};
				return;
			}
			const data = result?.data ?? {};
			const suggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
			const names = suggestions
				.map((item: { name?: string }) => String(item?.name || '').trim())
				.filter(Boolean);
			const top = names[0] || '';
			const recognized = top ? locationForRecognizedPlaces([top], locationOptions, photoIds, title) : null;
			if (recognized) {
				showFoundLocation(groupId, recognized, top);
				return;
			}
			if (top) {
				const area = typeof data.area === 'string' ? data.area.trim() : '';
				const where = area && !top.toLowerCase().includes(area.toLowerCase()) ? `${top} (${area})` : top;
				findNewPlaces = {
					...findNewPlaces,
					[groupId]: { name: top, area, source: 'gemini' }
				};
				findNotes = {
					...findNotes,
					[groupId]: `The photos look like ${where}. It is not in your locations.`
				};
				return;
			}
			const shared = sharedGroupLocation(photoIds, locationOptions, title);
			if (shared) {
				showFoundLocation(groupId, shared);
				return;
			}
			findNotes = {
				...findNotes,
				[groupId]: data.error || 'These photos do not confirm one location.'
			};
		} catch (err) {
			const shared = sharedGroupLocation(photoIds, locationOptions, title);
			if (shared) {
				showFoundLocation(groupId, shared);
				return;
			}
			findNotes = {
				...findNotes,
				[groupId]: err instanceof Error ? err.message : 'These photos do not confirm one location.'
			};
		} finally {
			findingGroupId = '';
		}
	}

	function useFoundLocation(groupId: string) {
		const locationId = findSuggestions[groupId];
		if (!locationId) return;
		setGroupLocation(groupId, locationId);
		findSuggestions = { ...findSuggestions, [groupId]: '' };
		findNotes = {
			...findNotes,
			[groupId]: 'Added to this group. Save groups to store it.'
		};
	}

	async function addFoundLocation(groupId: string) {
		const place = findNewPlaces[groupId];
		if (!place || addingGroupId) return;
		addingGroupId = groupId;
		try {
			const group = draft.find((item) => item._id === groupId);
			const photoIds = group ? photosInGroup(group).map(photoLocationId) : [];
			const parentId = agreedAreaParent(photoIds, locationOptions);
			const areaParts = (place.area || '')
				.split(',')
				.map((part) => part.trim())
				.filter(Boolean);
			const areaFields =
				!parentId && areaParts.length >= 2
					? { city: areaParts[0], country: areaParts[areaParts.length - 1] }
					: {};
			const response = await fetch('/api/admin/locations', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({
					name: { en: place.name },
					category: place.source === 'landmark' ? 'landmark' : 'custom',
					locationKind: 'place',
					isActive: true,
					...areaFields,
					...(parentId ? { geoLevel: 'name', parentId } : {}),
					coordinates:
						place.latitude != null && place.longitude != null
							? { latitude: place.latitude, longitude: place.longitude }
							: undefined
				})
			});
			const created = await response.json().catch(() => ({}));
			let location = created?.data?._id ? created.data : created;
			let locationId = location?._id ? String(location._id) : '';
			if (!response.ok || created?.success === false || !locationId) {
				const reload = await fetch('/api/admin/locations?limit=1000', { credentials: 'include' });
				const body = await reload.json().catch(() => ({}));
				const rows = Array.isArray(body?.data) ? body.data : [];
				if (rows.length > 0) locationOptions = rows;
				const existing = rows.find((item: { name?: unknown }) => {
					const name = item?.name;
					if (typeof name === 'string') return name.trim().toLowerCase() === place.name.toLowerCase();
					if (!name || typeof name !== 'object') return false;
					return Object.values(name).some(
						(value) => typeof value === 'string' && value.trim().toLowerCase() === place.name.toLowerCase()
					);
				});
				if (!existing?._id) {
					const message = typeof created?.message === 'string' ? created.message : '';
					const errorText = typeof created?.error === 'string' ? created.error : '';
					findNotes = {
						...findNotes,
						[groupId]: message || errorText || 'Could not add that location.'
					};
					return;
				}
				location = existing;
				locationId = String(existing._id);
			}
			if (!locationOptions.some((item) => item._id === locationId)) {
				locationOptions = [...locationOptions, location];
			}
			showFoundLocation(groupId, locationId, place.name);
			findNotes = {
				...findNotes,
				[groupId]: `${place.name} was added to your locations. Not saved on this group yet.`
			};
		} catch (err) {
			findNotes = {
				...findNotes,
				[groupId]: err instanceof Error ? err.message : 'Could not add that location.'
			};
		} finally {
			addingGroupId = '';
		}
	}

	function photoLabel(photo: GroupPhoto): string {
		const title = MultiLangUtils.getTextValue(photo.title, $currentLanguage);
		return title || photo.originalName || photo.filename || 'Photo';
	}

	function moveGroup(index: number, dir: -1 | 1) {
		const next = index + dir;
		if (next < 0 || next >= draft.length) return;
		const copy = [...draft];
		const [row] = copy.splice(index, 1);
		copy.splice(next, 0, row);
		draft = copy.map((g, i) => ({ ...g, order: i }));
	}

	async function save() {
		saving = true;
		error = '';
		try {
			const payload = draft.map((g, i) => ({
				_id: g._id,
				title: g.title ?? {},
				description: g.description ?? {},
				photoIds: g.photoIds ?? [],
				locationId: g.locationId || null,
				leadingPhotoId: g.leadingPhotoId || null,
				order: i,
			}));
			const response = await fetch(`/api/admin/albums/${albumId}/photo-groups`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ groups: payload }),
			});
			if (!response.ok) await handleApiErrorResponse(response);
			const result = await response.json();
			const saved = serializeAlbumPhotoGroups(result?.data?.photoGroups ?? payload);
			draft = saved;
			lastLoadedKey = JSON.stringify(saved);
			onsaved?.(saved);
			adminToast.success({ title: 'Photo groups saved' });
		} catch (err) {
			error = handleError(err, 'Failed to save photo groups');
		} finally {
			saving = false;
		}
	}
</script>

<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-6 mb-6">
	<div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-4">
		<div>
			<h2 class="text-2xl font-bold text-(--color-surface-950-50)">Photo groups</h2>
			<p class="mt-1 text-sm text-(--color-surface-600-400)">
				Create empty groups with a title and description. Grouped photos appear in the accordion
				below. Select ungrouped photos, then use <strong>Add to group</strong>.
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<button type="button" class={adminBtnSecondary} onclick={addGroup}>Add group</button>
			<button type="button" class={adminBtnPrimarySm} onclick={save} disabled={saving}>
				{saving ? 'Saving…' : 'Save groups'}
			</button>
		</div>
	</div>

	{#if error}
		<p class="mb-3 text-sm text-red-700">{error}</p>
	{/if}

	{#if draft.length === 0}
		<p class="text-sm text-(--color-surface-600-400)">No groups yet. Add a group, save it, then select photos and add them to the group.</p>
	{:else}
		<ol class="space-y-3">
			{#each draft as group, index (group._id)}
				<li class="rounded-lg border border-surface-200-800 p-3">
					<div class="flex flex-wrap items-center gap-2">
						<span class="tabular-nums text-xs text-(--color-surface-500-400) w-6">{index + 1}</span>
						<button
							type="button"
							class="min-w-0 flex-1 text-left font-medium text-(--color-surface-900-100)"
							onclick={() => (expandedId = expandedId === group._id ? '' : group._id)}
						>
							{MultiLangUtils.getTextValue(group.title, $currentLanguage) || 'Untitled group'}
							<span class="ml-2 text-xs font-normal text-(--color-surface-500-400)">
								{(group.photoIds ?? []).length} photo{(group.photoIds ?? []).length === 1 ? '' : 's'}
								{#if group.locationId}
									{@const locationLabel = locationHierarchyLabel(
										locationOptions.find((location) => location._id === group.locationId) ?? { name: '' },
										$currentLanguage
									)}
									{#if locationLabel}
										{' · '}{locationLabel}
									{/if}
								{/if}
							</span>
						</button>
						<button type="button" class="text-xs px-2 py-1 border border-surface-300-700 rounded" disabled={index === 0} onclick={() => moveGroup(index, -1)}>Up</button>
						<button type="button" class="text-xs px-2 py-1 border border-surface-300-700 rounded" disabled={index === draft.length - 1} onclick={() => moveGroup(index, 1)}>Down</button>
						<button type="button" class="text-xs px-2 py-1 border border-red-300 text-red-700 rounded" onclick={() => removeGroup(group._id)}>Remove</button>
					</div>

					{#if expandedId === group._id}
						<div class="mt-4 space-y-4">
							<div>
								<span class="block text-sm font-medium mb-1">Title</span>
								<MultiLangInput
									value={typeof group.title === 'object' && group.title ? group.title : {}}
									onChange={(value) => {
										draft = draft.map((g) => (g._id === group._id ? { ...g, title: value } : g));
									}}
									placeholder="Group title"
								/>
							</div>
							<div>
								<span class="block text-sm font-medium mb-1">Description</span>
								<MultiLangHTMLEditor
									value={typeof group.description === 'object' && group.description ? group.description : {}}
									onChange={(value) => {
										draft = draft.map((g) => (g._id === group._id ? { ...g, description: value } : g));
									}}
									placeholder="Optional description"
									height={160}
								/>
							</div>
							<div>
								<div class="mb-1 flex flex-wrap items-center gap-2">
									<p class="block text-sm font-medium">Location</p>
									<button
										type="button"
										class="text-xs px-2 py-1 border border-surface-300-700 rounded disabled:opacity-50"
										disabled={photosInGroup(group).length === 0 || findingGroupId === group._id}
										onclick={() => findGroupLocation(group._id)}
									>
										{findingGroupId === group._id ? 'Looking…' : 'Find location'}
									</button>
								</div>
								<LocationCascadeSelect
									idPrefix="group-location-{group._id}"
									locations={locationOptions}
									value={group.locationId ?? ''}
									onSelect={(locationId) => {
										draft = draft.map((g) => (g._id === group._id ? { ...g, locationId: locationId || null } : g));
									}}
								/>
								{#if findSuggestions[group._id]}
									<p class="mt-1 text-sm text-(--color-surface-800-200)">{findNotes[group._id]}</p>
									<button
										type="button"
										class="mt-1 text-xs px-2 py-1 border border-surface-300-700 rounded"
										onclick={() => useFoundLocation(group._id)}
									>
										Use this location
									</button>
								{:else if findNewPlaces[group._id]}
									<p class="mt-1 text-sm text-(--color-surface-800-200)">{findNotes[group._id]}</p>
									<button
										type="button"
										class="mt-1 text-xs px-2 py-1 border border-surface-300-700 rounded disabled:opacity-50"
										disabled={addingGroupId === group._id}
										onclick={() => addFoundLocation(group._id)}
									>
										{addingGroupId === group._id ? 'Adding…' : 'Add this location'}
									</button>
								{:else if findNotes[group._id]}
									<p class="mt-1 text-sm text-(--color-surface-600-400)">{findNotes[group._id]}</p>
								{/if}
							</div>
							<div>
								<p class="mb-1 block text-sm font-medium">Leading photo</p>
								{#if photosInGroup(group).length === 0}
									<p class="text-sm text-(--color-surface-600-400)">
										Add photos to this group, then choose one as the leading photo. Until then, the public album shows a random photo from the group.
									</p>
								{:else}
									<div class="flex gap-2 overflow-x-auto pb-1">
										<button
											type="button"
											class="shrink-0 rounded-md border px-3 py-2 text-xs {group.leadingPhotoId
												? 'border-surface-300-700 text-(--color-surface-700-300)'
												: 'border-(--color-primary-600) text-(--color-primary-700)'}"
											onclick={() => {
												draft = draft.map((g) => (g._id === group._id ? { ...g, leadingPhotoId: null } : g));
											}}
										>
											Random
										</button>
										{#each photosInGroup(group) as photo (photo._id)}
											{@const thumb = getPhotoGridUrl(photo, '')}
											<button
												type="button"
												class="w-24 shrink-0 overflow-hidden rounded-md border text-left {group.leadingPhotoId === photo._id
													? 'border-(--color-primary-600) ring-2 ring-(--color-primary-500)'
													: 'border-surface-300-700'}"
												onclick={() => {
													draft = draft.map((g) =>
														g._id === group._id ? { ...g, leadingPhotoId: photo._id } : g
													);
												}}
											>
												{#if thumb}
													<img src={thumb} alt="" class="h-16 w-full object-cover" />
												{/if}
												<span class="block truncate px-1 py-1 text-[11px] text-(--color-surface-800-200)">
													{photoLabel(photo)}
												</span>
											</button>
										{/each}
									</div>
								{/if}
							</div>
							<p class="text-sm text-(--color-surface-600-400)">
								Photos in this group are shown in the accordion in the Photos section below.
							</p>
						</div>
					{/if}
				</li>
			{/each}
		</ol>
	{/if}
</div>

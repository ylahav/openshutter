<script lang="ts">
	import { onMount } from 'svelte';
	import { currentLanguage } from '$stores/language';
	import { MultiLangUtils } from '$utils/multiLang';
	import MultiLangInput from '$lib/components/MultiLangInput.svelte';
	import MultiLangHTMLEditor from '$lib/components/MultiLangHTMLEditor.svelte';
	import { handleError, handleApiErrorResponse } from '$lib/utils/errorHandler';
	import { adminToast } from '$lib/admin/adminToast';
	import { adminBtnPrimarySm, adminBtnSecondary } from '$lib/admin/admin-cerberus';
	import { locationDisplayName, locationHierarchyLabel } from '$lib/utils/location-hierarchy';
	import { sharedGroupLocation } from '$lib/utils/group-location';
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
	let findingGroupId = $state('');
	let findNotes = $state<Record<string, string>>({});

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

	function locationNameKey(name: unknown): string {
		return locationDisplayName(name, 'en').trim().toLowerCase();
	}

	async function findGroupLocation(groupId: string) {
		const group = draft.find((item) => item._id === groupId);
		if (!group || findingGroupId) return;
		const groupPhotos = photosInGroup(group);
		if (groupPhotos.length === 0) {
			findNotes = { ...findNotes, [groupId]: 'Add photos to this group first.' };
			return;
		}
		findingGroupId = groupId;
		findNotes = { ...findNotes, [groupId]: '' };
		try {
			const shared = sharedGroupLocation(
				groupPhotos.map(photoLocationId),
				locationOptions
			);
			if (shared) {
				setGroupLocation(groupId, shared);
				const label = locationHierarchyLabel(
					locationOptions.find((location) => location._id === shared) ?? { name: '' },
					$currentLanguage
				);
				findNotes = {
					...findNotes,
					[groupId]: label
						? `Using ${label}, from the photos in this group. Save groups to keep it.`
						: 'Location set from the photos in this group. Save groups to keep it.'
				};
				return;
			}

			const response = await fetch('/api/admin/photos/find-place', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({ photoIds: groupPhotos.map((photo) => photo._id) })
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok || result.success === false) {
				findNotes = {
					...findNotes,
					[groupId]: result.error || 'Could not find a location for this group.'
				};
				return;
			}
			const suggestions = Array.isArray(result.data?.suggestions) ? result.data.suggestions : [];
			const suggestion = suggestions[0] as
				| { name?: string; source?: string; latitude?: number; longitude?: number }
				| undefined;
			const name = suggestion?.name?.trim() || '';
			if (!name) {
				findNotes = {
					...findNotes,
					[groupId]: 'No place recognized in these photos.'
				};
				return;
			}
			let locationId =
				locationOptions.find((location) => locationNameKey(location.name) === name.toLowerCase())?._id || '';
			if (!locationId) {
				const createdResponse = await fetch('/api/admin/locations', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					credentials: 'include',
					body: JSON.stringify({
						name: { en: name },
						category: suggestion?.source === 'landmark' ? 'landmark' : 'custom',
						locationKind: 'place',
						isActive: true,
						coordinates:
							suggestion?.latitude != null && suggestion?.longitude != null
								? { latitude: suggestion.latitude, longitude: suggestion.longitude }
								: undefined
					})
				});
				const created = await createdResponse.json().catch(() => ({}));
				locationId = created.data?._id ? String(created.data._id) : '';
				if (!createdResponse.ok || !locationId) {
					findNotes = {
						...findNotes,
						[groupId]: created.error || 'Could not save the place found for this group.'
					};
					return;
				}
				locationOptions = [...locationOptions, { _id: locationId, name: { en: name }, geoLevel: 'name', parentId: null }];
			}
			setGroupLocation(groupId, locationId);
			findNotes = {
				...findNotes,
				[groupId]: `Using ${name}, recognized in the photos. Save groups to keep it.`
			};
		} catch (err) {
			findNotes = { ...findNotes, [groupId]: handleError(err, 'Could not find a location for this group.') };
		} finally {
			findingGroupId = '';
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
										disabled={findingGroupId === group._id || photosInGroup(group).length === 0}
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
								{#if findNotes[group._id]}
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

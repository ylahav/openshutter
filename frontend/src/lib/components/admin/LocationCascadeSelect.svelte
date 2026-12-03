<script lang="ts">
	import { t } from '$stores/i18n';
	import { currentLanguage } from '$stores/language';
	import { locationDisplayName } from '$lib/utils/location-hierarchy';

	type Loc = {
		_id: string;
		name?: unknown;
		geoLevel?: string | null;
		parentId?: string | null;
		country?: string | null;
		state?: string | null;
		city?: string | null;
	};

	type Level = 'country' | 'state' | 'city' | 'name';
	type Option = { value: string; label: string };

	let {
		locations = [],
		value = '',
		idPrefix = 'location-cascade',
		deepest = 'name',
		useFields = true,
		commitText = false,
		onSelect
	}: {
		locations?: Loc[];
		value?: string;
		idPrefix?: string;
		deepest?: Level;
		/** Also offer the country, state, and city text stored on a place that is not in the tree. */
		useFields?: boolean;
		/** Report a text country, state, or city as the selection, not only a saved location. */
		commitText?: boolean;
		onSelect?: (id: string) => void;
	} = $props();

	function label(loc: Loc) {
		return locationDisplayName(loc.name, $currentLanguage) || loc._id;
	}

	function textKey(kind: 'country' | 'state' | 'city', text: string) {
		return `text:${kind}:${text}`;
	}

	function textOf(id: string, kind: 'country' | 'state' | 'city') {
		const prefix = `text:${kind}:`;
		return id.startsWith(prefix) ? id.slice(prefix.length) : '';
	}

	function sameText(a: string, b: string) {
		return a.trim().toLowerCase() === b.trim().toLowerCase();
	}

	function ancestorIds(id: string) {
		const byId = new Map(locations.map((item) => [item._id, item]));
		const ids: string[] = [];
		const seen = new Set<string>();
		let current: string | null = id;
		while (current && byId.has(current) && !seen.has(current) && ids.length < 8) {
			seen.add(current);
			ids.push(current);
			const parent = byId.get(current)?.parentId;
			current = parent ? String(parent) : null;
		}
		return ids;
	}

	function isGrouping(item: Loc) {
		return item.geoLevel === 'country' || item.geoLevel === 'state' || item.geoLevel === 'city';
	}

	function matchesCountry(item: Loc) {
		if (!countryId) return false;
		const text = textOf(countryId, 'country');
		if (text) {
			if (item.country && sameText(item.country, text)) return true;
			const node = locations.find((entry) => entry.geoLevel === 'country' && sameText(label(entry), text));
			return node ? ancestorIds(item._id).includes(node._id) : false;
		}
		if (ancestorIds(item._id).includes(countryId)) return true;
		const node = locations.find((entry) => entry._id === countryId);
		return !!node && !!item.country && sameText(item.country, label(node));
	}

	function matchesState(item: Loc) {
		if (!stateId) return true;
		const text = textOf(stateId, 'state');
		if (text) return !!item.state && sameText(item.state, text);
		return ancestorIds(item._id).includes(stateId);
	}

	function matchesCity(item: Loc) {
		if (!cityId) return true;
		const text = textOf(cityId, 'city');
		if (text) return !!item.city && sameText(item.city, text);
		return ancestorIds(item._id).includes(cityId);
	}

	function countryChoices(): Option[] {
		const options: Option[] = [];
		const seen = new Set<string>();
		for (const item of locations) {
			if (item.geoLevel !== 'country') continue;
			const text = label(item).trim();
			if (!text || seen.has(text.toLowerCase())) continue;
			seen.add(text.toLowerCase());
			options.push({ value: item._id, label: text });
		}
		if (useFields) {
			for (const item of locations) {
				const text = (item.country || '').trim();
				if (!text || seen.has(text.toLowerCase())) continue;
				seen.add(text.toLowerCase());
				options.push({ value: textKey('country', text), label: text });
			}
		}
		return options.sort((a, b) => a.label.localeCompare(b.label));
	}

	function stateChoices(): Option[] {
		const options: Option[] = [];
		const seen = new Set<string>();
		for (const item of locations) {
			if (item.geoLevel !== 'state' || (countryId && !matchesCountry(item))) continue;
			const text = label(item).trim();
			if (!text || seen.has(text.toLowerCase())) continue;
			seen.add(text.toLowerCase());
			options.push({ value: item._id, label: text });
		}
		if (useFields) {
			for (const item of locations) {
				const text = (item.state || '').trim();
				if (!text || (countryId && !matchesCountry(item)) || seen.has(text.toLowerCase())) continue;
				seen.add(text.toLowerCase());
				options.push({ value: textKey('state', text), label: text });
			}
		}
		return options.sort((a, b) => a.label.localeCompare(b.label));
	}

	function cityChoices(): Option[] {
		const options: Option[] = [];
		const seen = new Set<string>();
		for (const item of locations) {
			if (item.geoLevel !== 'city' || (countryId && !matchesCountry(item)) || !matchesState(item)) continue;
			const text = label(item).trim();
			if (!text || seen.has(text.toLowerCase())) continue;
			seen.add(text.toLowerCase());
			options.push({ value: item._id, label: text });
		}
		if (useFields) {
			for (const item of locations) {
				const text = (item.city || '').trim();
				if (!text || (countryId && !matchesCountry(item)) || !matchesState(item) || seen.has(text.toLowerCase())) continue;
				seen.add(text.toLowerCase());
				options.push({ value: textKey('city', text), label: text });
			}
		}
		return options.sort((a, b) => a.label.localeCompare(b.label));
	}

	function nameChoices(): Option[] {
		return locations
			.filter((item) => !isGrouping(item) && (!countryId || matchesCountry(item)) && matchesState(item) && matchesCity(item))
			.map((item) => ({ value: item._id, label: label(item) }))
			.sort((a, b) => a.label.localeCompare(b.label));
	}

	function optionsFor(level: Level): Option[] {
		const options =
			level === 'country' ? countryChoices() : level === 'state' ? stateChoices() : level === 'city' ? cityChoices() : nameChoices();
		const selected = selectedId(level);
		if (!selected || options.some((option) => option.value === selected)) return options;
		const text = level === 'name' ? '' : textOf(selected, level);
		const loc = locations.find((item) => item._id === selected);
		const extra = text || (loc ? label(loc) : '');
		return extra ? [...options, { value: selected, label: extra }] : options;
	}

	function filtersFor(loc: Loc): Record<Level, string> {
		const ids = ancestorIds(loc._id);
		const countryNode = locations.find((item) => ids.includes(item._id) && item.geoLevel === 'country');
		const stateNode = locations.find((item) => ids.includes(item._id) && item.geoLevel === 'state');
		const cityNode = locations.find((item) => ids.includes(item._id) && item.geoLevel === 'city');
		const countryText = (loc.country || '').trim();
		const stateText = (loc.state || '').trim();
		const cityText = (loc.city || '').trim();
		const countryMatch = countryChoices().find((option) =>
			countryNode ? option.value === countryNode._id : countryText && sameText(option.label, countryText)
		);
		const stateMatch = stateText
			? { value: stateNode?._id || textKey('state', stateText) }
			: stateNode
				? { value: stateNode._id }
				: undefined;
		const cityMatch = cityText
			? { value: cityNode?._id || textKey('city', cityText) }
			: cityNode
				? { value: cityNode._id }
				: undefined;
		return {
			country: countryMatch?.value || (countryNode ? countryNode._id : countryText ? textKey('country', countryText) : ''),
			state: stateMatch?.value || '',
			city: cityMatch?.value || '',
			name: isGrouping(loc) ? '' : loc._id,
		};
	}

	let countryId = $state('');
	let stateId = $state('');
	let cityId = $state('');
	let nameId = $state('');
	let appliedValue = '';
	let fromHere = false;

	$effect(() => {
		const id = value ?? '';
		const list = locations;
		if (fromHere) {
			fromHere = false;
			appliedValue = id;
			return;
		}
		if (id === appliedValue) return;
		if (id && !list.some((item) => item._id === id)) return;
		appliedValue = id;
		if (!id) {
			countryId = '';
			stateId = '';
			cityId = '';
			nameId = '';
			return;
		}
		const loc = list.find((item) => item._id === id);
		if (!loc) return;
		const next = filtersFor(loc);
		countryId = next.country;
		stateId = next.state;
		cityId = next.city;
		nameId = next.name;
	});

	function emit(id: string) {
		if ((value ?? '') === id) return;
		fromHere = true;
		onSelect?.(id);
	}

	function fillParents(loc: Loc, level: Level) {
		const next = filtersFor(loc);
		if (level === 'state' || level === 'city' || level === 'name') countryId = next.country;
		if (level === 'city' || level === 'name') stateId = next.state;
		if (level === 'name') cityId = next.city;
	}

	function choose(level: Level, id: string) {
		const picked = id && !id.startsWith('text:') ? locations.find((item) => item._id === id) : undefined;
		if (picked) fillParents(picked, level);

		if (level === 'country') countryId = id;
		else if (level === 'state') stateId = id;
		else if (level === 'city') cityId = id;
		else nameId = id;

		if (level === 'country' && stateId && !stateChoices().some((option) => option.value === stateId)) stateId = '';
		if ((level === 'country' || level === 'state') && cityId && !cityChoices().some((option) => option.value === cityId)) cityId = '';
		if (level !== 'name' && nameId && !nameChoices().some((option) => option.value === nameId)) nameId = '';

		if (level === 'name') {
			emit(nameId);
			return;
		}
		if (id.startsWith('text:')) {
			if (commitText) emit(id);
			else if (value && !nameChoices().some((option) => option.value === value)) emit('');
			return;
		}
		if (id) emit(id);
		else if (!nameId) emit('');
	}

	const selectClass =
		'w-full rounded-md border border-surface-300-700 bg-(--color-surface-50-950) px-3 py-2 text-sm text-(--color-surface-900-100) focus:outline-none focus:ring-2 focus:ring-(--color-primary-500) disabled:opacity-50';

	const levels = $derived(
		(['country', 'state', 'city', 'name'] as const).slice(
			0,
			(['country', 'state', 'city', 'name'] as const).indexOf(deepest) + 1
		)
	);

	function selectedId(level: Level) {
		if (level === 'country') return countryId;
		if (level === 'state') return stateId;
		if (level === 'city') return cityId;
		return nameId;
	}

	function levelLabel(level: Level) {
		if (level === 'country') return $t('admin.locationLevelCountry');
		if (level === 'state') return $t('admin.locationLevelState');
		if (level === 'city') return $t('admin.locationLevelCity');
		return $t('admin.locationLevelName');
	}
</script>

<div class="grid gap-3 sm:grid-cols-2">
	{#each levels as level (level)}
		{@const options = optionsFor(level)}
		{#if level === 'country' || level === 'name' || options.length > 0 || selectedId(level)}
			<div>
				<label class="mb-1 block text-sm font-medium text-(--color-surface-800-200)" for="{idPrefix}-{level}">
					{levelLabel(level)}
				</label>
				<select
					id="{idPrefix}-{level}"
					class={selectClass}
					value={selectedId(level)}
					onchange={(event) => choose(level, (event.currentTarget as HTMLSelectElement).value)}
				>
					<option value="">{$t('admin.locationCascadeChoose')}</option>
					{#each options as option (option.value)}
						<option value={option.value}>{option.label}</option>
					{/each}
				</select>
			</div>
		{/if}
	{/each}
</div>

<script lang="ts">
	type HighlightPhoto = {
		_id?: string;
		coverUrl?: string;
		name?: string | Record<string, string>;
		isFeatured?: boolean;
	};

	let {
		photos = [],
		limit = 6,
		onopen
	}: {
		photos?: HighlightPhoto[];
		limit?: number;
		onopen?: (photo: HighlightPhoto) => void;
	} = $props();

	const items = $derived.by(() => {
		const list = Array.isArray(photos) ? photos.filter((p) => p?.coverUrl) : [];
		const featured = list.filter((p) => p.isFeatured);
		const source = featured.length ? featured : list;
		return source.slice(0, Math.max(1, limit));
	});
</script>

{#if items.length > 0}
	<section class="pb-albumHighlights" aria-label="Highlights">
		<div class="pb-albumHighlights__track">
			{#each items as photo (photo._id)}
				<button
					type="button"
					class="pb-albumHighlights__item"
					onclick={() => onopen?.(photo)}
				>
					<img class="pb-albumHighlights__img" src={photo.coverUrl} alt="" />
				</button>
			{/each}
		</div>
	</section>
{/if}

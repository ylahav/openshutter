<script lang="ts">
	/**
	 * Grid-cell `<img>` wrapper tuned for mobile bandwidth + perceived speed.
	 *
	 * Tiles at low `index` (above-fold) load eagerly at high fetch priority so
	 * the visible viewport paints fast. Tiles further down load lazily at low
	 * priority so the browser can defer them until scroll reveals them.
	 *
	 * `EAGER_COUNT` (8) roughly matches the number of tiles visible in a 2-col
	 * mobile grid on typical phones; adjust if the default column count changes.
	 */

	interface Props {
		/** Grid position (0 = first visible tile). Tune loading + priority off this. */
		index?: number;
		src?: string;
		/** If the preferred `src` 404s (missing variant), swap to this once. */
		fallbackSrc?: string;
		alt?: string;
		className?: string;
		style?: string;
		draggable?: boolean;
		onload?: (e: Event) => void;
		onerror?: (e: Event) => void;
	}

	let {
		index = 0,
		src = '',
		fallbackSrc = '',
		alt = '',
		className = '',
		style = '',
		draggable,
		onload,
		onerror
	}: Props = $props();

	const EAGER_COUNT = 8;

	/** When equal to `src`, the preferred URL already failed and we show `fallbackSrc`. */
	let failedSrc = $state('');
	const displaySrc = $derived(
		failedSrc === src && fallbackSrc && fallbackSrc !== src ? fallbackSrc : src
	);

	const loading = $derived<'eager' | 'lazy'>(index < EAGER_COUNT ? 'eager' : 'lazy');
	const fetchPriority = $derived<'high' | 'auto' | 'low'>(
		index < 4 ? 'high' : index < EAGER_COUNT ? 'auto' : 'low'
	);

	function handleError(e: Event) {
		if (failedSrc !== src && fallbackSrc && fallbackSrc !== src) {
			failedSrc = src;
			return;
		}
		onerror?.(e);
	}
</script>

{#if displaySrc}
	<img
		src={displaySrc}
		{alt}
		class={className}
		{style}
		{draggable}
		{loading}
		decoding="async"
		fetchpriority={fetchPriority}
		onload={(e) => onload?.(e)}
		onerror={handleError}
	/>
{/if}

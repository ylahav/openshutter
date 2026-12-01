<script lang="ts">
	import type { AlbumCoverStyle } from '$lib/template/album-looks';

	export type AlbumPathCrumb = { href: string; label: string };

	let {
		style = 'banner',
		imageUrl = '',
		title = '',
		description = '',
		backHref = '/albums',
		backLabel = 'Albums',
		path = [] as AlbumPathCrumb[],
		stats = ''
	}: {
		style?: AlbumCoverStyle;
		imageUrl?: string;
		title?: string;
		description?: string;
		backHref?: string;
		backLabel?: string;
		path?: AlbumPathCrumb[];
		stats?: string;
	} = $props();

	const coverClass = $derived(`pb-albumCover pb-albumCover--${style}`);
	const crumbs = $derived(path.length > 0 ? path : [{ href: backHref, label: backLabel }]);
</script>

{#snippet albumPath()}
	<nav class="pb-albumCover__path" aria-label="Album path">
		{#each crumbs as crumb, i (crumb.href + crumb.label)}
			{#if i > 0}
				<span class="pb-albumCover__pathSep" aria-hidden="true">/</span>
			{/if}
			<a href={crumb.href}>{crumb.label}</a>
		{/each}
	</nav>
{/snippet}

{#if style === 'none'}
	<header class="{coverClass} pb-albumCover--plain">
		{@render albumPath()}
		{#if title}
			<h1 class="pb-albumCover__title">{title}</h1>
		{/if}
		{#if description}
			<p class="pb-albumCover__desc">{description}</p>
		{/if}
		{#if stats}
			<p class="pb-albumCover__stats">{stats}</p>
		{/if}
	</header>
{:else if style === 'split'}
	<header class={coverClass}>
		{#if imageUrl}
			<div class="pb-albumCover__splitMedia">
				<img class="pb-albumCover__img" src={imageUrl} alt="" />
			</div>
		{/if}
		<div class="pb-albumCover__splitCopy">
			{@render albumPath()}
			{#if title}
				<h1 class="pb-albumCover__title">{title}</h1>
			{/if}
			{#if description}
				<p class="pb-albumCover__desc">{description}</p>
			{/if}
			{#if stats}
				<p class="pb-albumCover__stats">{stats}</p>
			{/if}
		</div>
	</header>
{:else if style === 'stack'}
	<header class={coverClass}>
		<div class="pb-albumCover__stackCopy">
			{@render albumPath()}
			{#if title}
				<h1 class="pb-albumCover__title">{title}</h1>
			{/if}
			{#if description}
				<p class="pb-albumCover__desc">{description}</p>
			{/if}
			{#if stats}
				<p class="pb-albumCover__stats">{stats}</p>
			{/if}
		</div>
		{#if imageUrl}
			<div class="pb-albumCover__stackMedia">
				<img class="pb-albumCover__img" src={imageUrl} alt="" />
			</div>
		{/if}
	</header>
{:else}
	<header class={coverClass}>
		{#if imageUrl}
			<img class="pb-albumCover__img" src={imageUrl} alt="" />
		{/if}
		<div class="pb-albumCover__ov" aria-hidden="true"></div>
		<div class="pb-albumCover__content">
			{@render albumPath()}
			{#if title}
				<h1 class="pb-albumCover__title">{title}</h1>
			{/if}
			{#if description}
				<p class="pb-albumCover__desc">{description}</p>
			{/if}
			{#if stats}
				<p class="pb-albumCover__stats">{stats}</p>
			{/if}
		</div>
	</header>
{/if}

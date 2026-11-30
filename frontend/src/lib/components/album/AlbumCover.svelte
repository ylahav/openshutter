<script lang="ts">
	import type { AlbumCoverStyle } from '$lib/template/album-looks';

	let {
		style = 'banner',
		imageUrl = '',
		title = '',
		description = '',
		backHref = '/albums',
		backLabel = '← albums',
		stats = ''
	}: {
		style?: AlbumCoverStyle;
		imageUrl?: string;
		title?: string;
		description?: string;
		backHref?: string;
		backLabel?: string;
		stats?: string;
	} = $props();

	const coverClass = $derived(`pb-albumCover pb-albumCover--${style}`);
</script>

{#if style === 'none'}
	<header class="{coverClass} pb-albumCover--plain">
		<a class="pb-albumCover__back" href={backHref}>{backLabel}</a>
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
			<a class="pb-albumCover__back" href={backHref}>{backLabel}</a>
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
			<a class="pb-albumCover__back" href={backHref}>{backLabel}</a>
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
			<a class="pb-albumCover__back" href={backHref}>{backLabel}</a>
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

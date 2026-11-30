<script lang="ts">
	import { page } from '$app/stores';
	import Layout from '$lib/page-builder/modules/AlbumGallery/Layout.svelte';
	import { albumSlugFromRouteParams } from '$lib/utils/album-route-params';

	const alias = $derived(albumSlugFromRouteParams($page.params) ?? '');
</script>

<Layout
	config={{
		albumSource: 'current',
		cardDataType: 'both',
		mixedDisplayMode: 'grouped',
		showAlbumHero: true
	}}
	data={{ params: { albumAlias: alias }, alias }}
/>

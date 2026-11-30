<script lang="ts">
	import './styles.scss';
	import PackSimpleCmsPage from '$lib/components/album/PackSimpleCmsPage.svelte';
	import type { PageData } from '$lib/types/page-builder';

	let { page = null }: { page?: PageData | null } = $props();
</script>

<PackSimpleCmsPage {page} />

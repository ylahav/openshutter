<script lang="ts">
	import { currentLanguage } from '$stores/language';
	import { MultiLangUtils } from '$utils/multiLang';

	type SceneAlbum = {
		_id?: string;
		alias?: string;
		name?: string | Record<string, string>;
	};

	let { albums = [] }: { albums?: SceneAlbum[] } = $props();

	const scenes = $derived((Array.isArray(albums) ? albums : []).filter((a) => a?.alias || a?._id));
</script>

{#if scenes.length > 0}
	<nav class="pb-albumScenes" aria-label="Album sections">
		<div class="pb-albumScenes__track">
			{#each scenes as scene (scene._id ?? scene.alias)}
				<a class="pb-albumScenes__chip" href={`/albums/${scene.alias || scene._id}`}>
					{MultiLangUtils.getTextValue(scene.name, $currentLanguage) || scene.alias || 'Album'}
				</a>
			{/each}
		</div>
	</nav>
{/if}

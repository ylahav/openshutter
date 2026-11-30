<script lang="ts">
	import { ALBUM_LOOKS, ALBUM_LOOK_IDS, type AlbumLookId } from '$lib/template/album-looks';

	let {
		value = '',
		inheritLabel = 'Inherit (pack / theme default)',
		onchange
	}: {
		value?: string;
		inheritLabel?: string;
		onchange?: (next: string) => void;
	} = $props();

	function select(id: string) {
		onchange?.(id);
	}
</script>

<div class="album-look-picker" role="listbox" aria-label="Album look">
	<button
		type="button"
		class="album-look-picker__option {value === '' ? 'album-look-picker__option--active' : ''}"
		aria-selected={value === ''}
		onclick={() => select('')}
	>
		<span class="album-look-picker__glyph album-look-picker__glyph--inherit" aria-hidden="true"></span>
		<span class="album-look-picker__copy">
			<strong>{inheritLabel}</strong>
			<span>Use the active pack or theme look.</span>
		</span>
	</button>
	{#each ALBUM_LOOK_IDS as id (id)}
		{@const look = ALBUM_LOOKS[id as AlbumLookId]}
		<button
			type="button"
			class="album-look-picker__option {value === id ? 'album-look-picker__option--active' : ''}"
			aria-selected={value === id}
			onclick={() => select(id)}
		>
			<span class="album-look-picker__glyph album-look-picker__glyph--{id}" aria-hidden="true"></span>
			<span class="album-look-picker__copy">
				<strong>{look.label}</strong>
				<span>{look.description}</span>
			</span>
		</button>
	{/each}
</div>

<style>
	.album-look-picker {
		display: grid;
		gap: 0.5rem;
	}
	.album-look-picker__option {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		width: 100%;
		text-align: start;
		padding: 0.65rem 0.75rem;
		border: 1px solid var(--color-surface-300-700, #d4d4d4);
		border-radius: 0.5rem;
		background: var(--color-surface-50-950, transparent);
		cursor: pointer;
	}
	.album-look-picker__option--active {
		border-color: var(--color-primary-500, #2563eb);
		outline: 1px solid var(--color-primary-500, #2563eb);
	}
	.album-look-picker__glyph {
		width: 2.5rem;
		height: 2.5rem;
		flex-shrink: 0;
		border-radius: 0.35rem;
		background: var(--color-surface-200-800, #e5e5e5);
	}
	.album-look-picker__glyph--inherit {
		background: repeating-linear-gradient(
			135deg,
			transparent,
			transparent 4px,
			rgba(0, 0, 0, 0.08) 4px,
			rgba(0, 0, 0, 0.08) 8px
		);
	}
	.album-look-picker__glyph--clean-white,
	.album-look-picker__glyph--glass-dark,
	.album-look-picker__glyph--paper,
	.album-look-picker__glyph--cinematic,
	.album-look-picker__glyph--session-soft {
		position: relative;
		border: 1px solid rgba(0, 0, 0, 0.08);
	}
	.album-look-picker__glyph--clean-white {
		background: linear-gradient(#f4f4f2 42%, transparent 42%),
			linear-gradient(90deg, #e8e8e4 31%, transparent 31%, transparent 35%, #e8e8e4 35%, #e8e8e4 65%, transparent 65%, transparent 69%, #e8e8e4 69%);
		background-color: #f4f4f2;
	}
	.album-look-picker__glyph--glass-dark {
		background: linear-gradient(#1c1c1c 42%, transparent 42%),
			linear-gradient(90deg, #2a2a2a 31%, transparent 31%, transparent 35%, #2a2a2a 35%, #2a2a2a 65%, transparent 65%, transparent 69%, #2a2a2a 69%);
		background-color: #141414;
	}
	.album-look-picker__glyph--paper {
		background: linear-gradient(#e8e1d3 42%, transparent 42%),
			linear-gradient(90deg, #d8d0c0 31%, transparent 31%, transparent 35%, #d8d0c0 35%, #d8d0c0 65%, transparent 65%, transparent 69%, #d8d0c0 69%);
		background-color: #f3efe6;
	}
	.album-look-picker__glyph--cinematic {
		background: linear-gradient(#111 58%, transparent 58%),
			linear-gradient(90deg, #2a2a2a 48%, transparent 48%, transparent 52%, #2a2a2a 52%);
		background-color: #0a0a0a;
	}
	.album-look-picker__glyph--session-soft {
		background: linear-gradient(#ead5df 42%, transparent 42%),
			linear-gradient(90deg, #e4c9d6 31%, transparent 31%, transparent 35%, #e4c9d6 35%, #e4c9d6 65%, transparent 65%, transparent 69%, #e4c9d6 69%);
		background-color: #f3e8ee;
		border-radius: 0.85rem;
	}
	.album-look-picker__copy {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}
	.album-look-picker__copy strong {
		font-size: 0.875rem;
	}
	.album-look-picker__copy span {
		font-size: 0.75rem;
		color: var(--color-surface-600-400, #737373);
	}
</style>

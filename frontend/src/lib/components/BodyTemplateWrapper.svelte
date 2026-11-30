<script lang="ts">
	import { activeTemplate } from '$stores/template';
	import { loadPackPageBuilderPartials } from '$lib/template/load-pack-page-builder-partials';
	import '$lib/styles/globals.css';
	import '$templates/styles/main.scss';

	let { children }: { children?: import('svelte').Snippet } = $props();

	const loadedPackStyles = new Set<string>();

	async function ensurePackStyles(templateName: string) {
		if (loadedPackStyles.has(templateName)) return;
		if (templateName === 'noir') {
			await import('$templates/noir/styles/styles.scss');
		} else if (templateName === 'studio') {
			await import('$templates/studio/styles/styles.scss');
			await import('$templates/studio/styles/_login.scss');
		} else if (templateName === 'atelier') {
			await import('$templates/atelier/styles/styles.scss');
		} else if (templateName === 'paper') {
			await import('$templates/paper/styles.scss');
		} else if (templateName === 'cinematic') {
			await import('$templates/cinematic/styles.scss');
		} else {
			await import('$templates/noir/styles/styles.scss');
		}
		await loadPackPageBuilderPartials(templateName);
		loadedPackStyles.add(templateName);
	}

$effect(() => { void ensurePackStyles($activeTemplate || 'noir'); });</script>

{#if $activeTemplate === 'noir'}
	<main
		class="tpl-pack-noir min-h-screen w-full relative overflow-x-clip transition-colors duration-300 bg-(--tp-canvas) text-(--tp-fg) [font-family:var(--os-font-body)]"
	>
		<div class="@container w-full">
			{@render children?.()}
		</div>
	</main>
{:else if $activeTemplate === 'studio'}
	<main
		class="tpl-pack-studio min-h-screen w-full relative overflow-x-clip transition-colors duration-300 bg-(--tp-canvas) text-(--tp-fg) [font-family:var(--os-font-body)]"
	>
		<div class="@container w-full">
			{@render children?.()}
		</div>
	</main>
{:else if $activeTemplate === 'atelier'}
	<main
		class="tpl-pack-atelier min-h-screen w-full relative overflow-x-clip transition-colors duration-300 bg-(--tp-canvas) text-(--tp-fg) [font-family:var(--os-font-body)]"
	>
		<div class="@container w-full">
			{@render children?.()}
		</div>
	</main>
{:else if $activeTemplate === 'paper'}
	<main
		class="tpl-pack-paper min-h-screen w-full relative overflow-x-clip transition-colors duration-300 bg-(--tp-canvas) text-(--tp-fg) [font-family:var(--os-font-body)]"
	>
		<div class="@container w-full">
			{@render children?.()}
		</div>
	</main>
{:else if $activeTemplate === 'cinematic'}
	<main
		class="tpl-pack-cinematic min-h-screen w-full relative overflow-x-clip transition-colors duration-300 bg-(--tp-canvas) text-(--tp-fg) [font-family:var(--os-font-body)]"
	>
		<div class="@container w-full">
			{@render children?.()}
		</div>
	</main>
{:else}
	<main class="min-h-screen w-full bg-background text-foreground">
		<div class="@container os-shell-container">
			{@render children?.()}
		</div>
	</main>
{/if}

import { page } from '$app/state';
import { toStore } from 'svelte/store';

/**
 * Reactive view of the current route's SvelteKit load data.
 * In Svelte 5, `$: items = data.items` from `export let data` may not re-render
 * after navigation or invalidate(); subscribing via the page state does.
 */
export function routePageData<T extends Record<string, unknown>>() {
	return toStore(() => page.data as T);
}

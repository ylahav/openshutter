import { page } from '$app/state';
import { siteConfigData } from '$stores/siteConfig';
import { fromStore, toStore, type Readable } from 'svelte/store';
import type { TemplatePackId } from '$lib/template-packs/ids';
import {
	getConfiguredPackId,
	resolveVisitorTemplatePackId,
	type PageDataForPack
} from '$lib/template-packs/resolve-visitor-pack';

const configRef = fromStore(siteConfigData);

const activeTemplateId = $derived.by(() => {
	const cfg = configRef.current;
	let pathname = '/';
	let pageData: PageDataForPack = undefined;
	try {
		pathname = page.url.pathname;
		pageData = page.data as PageDataForPack;
	} catch {
		/* No request / component context (e.g. Vitest importing pack Login stub). */
		return getConfiguredPackId(cfg);
	}
	return resolveVisitorTemplatePackId(pathname, cfg, pageData);
});

/**
 * Resolved visitor pack id (`noir` | `studio` | `atelier` | `paper` | `cinematic`).
 * Implemented with Svelte 5 runes + `toStore` so routes still use `$activeTemplate` while sources stay stores (`page`, `siteConfigData`).
 */
export const activeTemplate: Readable<TemplatePackId> = toStore(() => activeTemplateId);

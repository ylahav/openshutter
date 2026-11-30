import type { Component } from 'svelte';
import type { TemplatePack } from './types';
import { logger } from '$lib/utils/logger';
import { normalizeTemplatePackId } from './ids';
import type { TemplatePackId } from './ids';
import type {
	PackAboutPageProps,
	PackAlbumPageProps,
	PackCmsPageProps,
	PackContactPageProps,
	PackLoginPageProps,
	PackSearchPageProps
} from './pack-page-props';

export { TEMPLATE_PACK_IDS, isKnownTemplatePack, normalizeTemplatePackId } from './ids';
export type { TemplatePackId } from './ids';

function packPage<P extends Record<string, any>>(mod: unknown): Component<P> {
	return (mod as { default: Component<P> }).default;
}

const packCache = new Map<TemplatePackId, TemplatePack>();

const loginRegistryStub = () => import('$lib/template-packs/PackLoginRegistryStub.svelte');

const packLoaders: Record<TemplatePackId, () => Promise<TemplatePack>> = {
	noir: async () => {
		const [Album, Search, Contact, CmsPage, Login] = await Promise.all([
			import('$templates/noir/Album.svelte'),
			import('$templates/noir/Search.svelte'),
			import('$templates/noir/Contact.svelte'),
			import('$templates/noir/CmsPage.svelte'),
			loginRegistryStub()
		]);
		return {
			name: 'noir',
			pages: {
				Album: packPage<PackAlbumPageProps>(Album),
				About: packPage<PackAboutPageProps>(CmsPage),
				Search: packPage<PackSearchPageProps>(Search),
				Contact: packPage<PackContactPageProps>(Contact),
				CmsPage: packPage<PackCmsPageProps>(CmsPage),
				Login: packPage<PackLoginPageProps>(Login)
			}
		};
	},
	studio: async () => {
		const [Album, About, Search, Contact, CmsPage, Login] = await Promise.all([
			import('$templates/studio/Album.svelte'),
			import('$templates/studio/About.svelte'),
			import('$templates/studio/Search.svelte'),
			import('$templates/studio/Contact.svelte'),
			import('$templates/studio/CmsPage.svelte'),
			loginRegistryStub()
		]);
		return {
			name: 'studio',
			pages: {
				Album: packPage<PackAlbumPageProps>(Album),
				About: packPage<PackAboutPageProps>(About),
				Search: packPage<PackSearchPageProps>(Search),
				Contact: packPage<PackContactPageProps>(Contact),
				CmsPage: packPage<PackCmsPageProps>(CmsPage),
				Login: packPage<PackLoginPageProps>(Login)
			}
		};
	},
	atelier: async () => {
		const [Album, About, Search, Contact, CmsPage, Login] = await Promise.all([
			import('$templates/atelier/Album.svelte'),
			import('$templates/atelier/About.svelte'),
			import('$templates/atelier/Search.svelte'),
			import('$templates/atelier/Contact.svelte'),
			import('$templates/atelier/CmsPage.svelte'),
			loginRegistryStub()
		]);
		return {
			name: 'atelier',
			pages: {
				Album: packPage<PackAlbumPageProps>(Album),
				About: packPage<PackAboutPageProps>(About),
				Search: packPage<PackSearchPageProps>(Search),
				Contact: packPage<PackContactPageProps>(Contact),
				CmsPage: packPage<PackCmsPageProps>(CmsPage),
				Login: packPage<PackLoginPageProps>(Login)
			}
		};
	},
	paper: async () => {
		const [Album, About, Search, Contact, CmsPage, Login] = await Promise.all([
			import('$templates/paper/Album.svelte'),
			import('$templates/paper/About.svelte'),
			import('$templates/paper/Search.svelte'),
			import('$templates/paper/Contact.svelte'),
			import('$templates/paper/CmsPage.svelte'),
			loginRegistryStub()
		]);
		return {
			name: 'paper',
			pages: {
				Album: packPage<PackAlbumPageProps>(Album),
				About: packPage<PackAboutPageProps>(About),
				Search: packPage<PackSearchPageProps>(Search),
				Contact: packPage<PackContactPageProps>(Contact),
				CmsPage: packPage<PackCmsPageProps>(CmsPage),
				Login: packPage<PackLoginPageProps>(Login)
			}
		};
	},
	cinematic: async () => {
		const [Album, About, Search, Contact, CmsPage, Login] = await Promise.all([
			import('$templates/cinematic/Album.svelte'),
			import('$templates/cinematic/About.svelte'),
			import('$templates/cinematic/Search.svelte'),
			import('$templates/cinematic/Contact.svelte'),
			import('$templates/cinematic/CmsPage.svelte'),
			loginRegistryStub()
		]);
		return {
			name: 'cinematic',
			pages: {
				Album: packPage<PackAlbumPageProps>(Album),
				About: packPage<PackAboutPageProps>(About),
				Search: packPage<PackSearchPageProps>(Search),
				Contact: packPage<PackContactPageProps>(Contact),
				CmsPage: packPage<PackCmsPageProps>(CmsPage),
				Login: packPage<PackLoginPageProps>(Login)
			}
		};
	}
};

export async function getTemplatePack(templateName: string | null | undefined): Promise<TemplatePack> {
	const key = normalizeTemplatePackId(templateName);
	const cached = packCache.get(key);
	if (cached) return cached;

	try {
		const pack = await packLoaders[key]();
		packCache.set(key, pack);
		return pack;
	} catch (err) {
		logger.error(`[TemplatePacks] Failed loading pack "${key}", falling back to atelier`, err);
		const fallback = await packLoaders.atelier();
		packCache.set('atelier', fallback);
		return fallback;
	}
}

export async function listTemplatePacks(): Promise<TemplatePack[]> {
	return Promise.all(Object.keys(packLoaders).map((name) => getTemplatePack(name)));
}

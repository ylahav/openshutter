import type { MultiLangText, MultiLangHTML } from '$lib/types/multi-lang';

export interface Page {
	_id: string;
	title: MultiLangText | string;
	subtitle?: MultiLangText | string;
	alias: string;
	slug?: string;
	pageRole?: 'home' | 'gallery' | 'login' | 'search' | 'blog' | 'album' | 'blog-category' | 'blog-article';
	parentPageId?: string | null;
	routeParams?: string[];
	/** Optional per-page template pack override (`noir` | `studio` | `atelier` | `paper` | `cinematic`). */
	frontendTemplate?: string;
	/** Optional multi-pack assignment (`noir` | `studio` | `atelier` | `paper` | `cinematic`). Empty = default fallback. */
	frontendTemplates?: string[];
	leadingImage?: string;
	introText?: MultiLangHTML | string;
	content?: MultiLangHTML | string;
	layout?: {
		zones?: string[];
	};
	category: 'system' | 'site';
	isPublished?: boolean;
	/** Reserved **login** role page: when true, the login form heading is not shown (title still stored). */
	hideLoginTitle?: boolean;
	/** Opt-in: render `site_config.template.headerModules` above this page. */
	showHeader?: boolean;
	/** Opt-in: render `site_config.template.footerModules` below this page. */
	showFooter?: boolean;
	createdAt?: string;
	updatedAt?: string;
}

export interface PageCategoryOption {
	value: string;
	label: string;
}

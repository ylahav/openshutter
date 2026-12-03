<script lang="ts">
  import { currentLanguage } from '$stores/language';
  import { MultiLangUtils } from '$utils/multiLang';
  import { logger } from '$lib/utils/logger';

  interface TemplateAlbum {
    _id: string;
    alias?: string;
    name: any;
    parentAlbumId?: string;
    ancestorAlbums?: Array<{ _id: string; alias?: string; name: any }>;
  }

  interface BreadcrumbItem {
    _id: string;
    name: string | Record<string, string>;
    href: string;
  }

  let {
    album = undefined,
    albumId = undefined,
    role = 'public',
    currentPage = undefined
  }: {
    album?: TemplateAlbum;
    albumId?: string;
    role?: 'admin' | 'owner' | 'public';
    currentPage?: 'view' | 'edit';
  } = $props();

  let breadcrumbs = $state<BreadcrumbItem[]>([]);
  let loading = $state(true);
  let currentAlbum = $state<TemplateAlbum | null>(null);

  function getBasePathAndRootName() {
    if (role === 'admin' || role === 'owner') {
      return { basePath: '/admin/albums', rootName: 'Albums Management' };
    }
    return { basePath: '/albums', rootName: 'Albums' };
  }

  function isAdminRole() {
    return role === 'admin' || role === 'owner';
  }

  /** ObjectId string from a string, a populated album, or an extended JSON id. */
  function parentIdOf(source: { parentAlbumId?: unknown } | null | undefined): string {
    const raw = source?.parentAlbumId;
    if (!raw || raw === 'null') return '';
    if (typeof raw === 'string') return raw;
    if (typeof raw === 'object') {
      const record = raw as { _id?: unknown; $oid?: unknown };
      if (record._id) return String(record._id);
      if (record.$oid) return String(record.$oid);
    }
    return '';
  }

  function unwrapAlbum(payload: unknown): TemplateAlbum | null {
    if (!payload || typeof payload !== 'object') return null;
    const record = payload as { data?: unknown; _id?: unknown };
    const source =
      record.data && typeof record.data === 'object' && (record.data as { _id?: unknown })._id
        ? (record.data as Record<string, unknown>)
        : (record as Record<string, unknown>);
    if (!source._id) return null;
    const parentAlbumId = parentIdOf(source);
    return {
      _id: String(source._id),
      alias: typeof source.alias === 'string' ? source.alias : undefined,
      name: source.name,
      parentAlbumId: parentAlbumId || undefined,
      ancestorAlbums: Array.isArray(source.ancestorAlbums)
        ? (source.ancestorAlbums as TemplateAlbum['ancestorAlbums'])
        : undefined,
    };
  }

  function albumFetchUrl(id: string) {
    return isAdminRole() ? `/api/admin/albums/${id}` : `/api/albums/${id}`;
  }

  async function fetchAlbum(id: string): Promise<TemplateAlbum | null> {
    const res = await fetch(albumFetchUrl(id));
    if (!res.ok) return null;
    return unwrapAlbum(await res.json());
  }

  async function loadAlbum() {
    if (album) {
      currentAlbum = unwrapAlbum(album) ?? album;
      return;
    }

    if (albumId) {
      try {
        currentAlbum = await fetchAlbum(albumId);
      } catch (err) {
        logger.error('Failed to fetch album:', err);
      }
    }
  }

  async function buildBreadcrumbs(token: number) {
    try {
      loading = true;
      await loadAlbum();
      if (token !== breadcrumbRequest) return;

      if (!currentAlbum) {
        breadcrumbs = [];
        return;
      }

      const items: BreadcrumbItem[] = [];

      const { basePath, rootName } = getBasePathAndRootName();

      // Root
      items.push({
        _id: 'root',
        name: rootName,
        href: basePath,
      });

      // Parent chain - root first. Prefer ancestors already on the album.
      const parentChain: TemplateAlbum[] = [];
      const knownAncestors = currentAlbum.ancestorAlbums?.filter((parent) => parent?._id) ?? [];
      if (knownAncestors.length > 0) {
        parentChain.push(...knownAncestors);
      } else {
        const seen = new Set<string>([currentAlbum._id]);
        let currentParentId = parentIdOf(currentAlbum);
        while (currentParentId && !seen.has(currentParentId) && parentChain.length < 20) {
          seen.add(currentParentId);
          try {
            const parent = await fetchAlbum(currentParentId);
            if (token !== breadcrumbRequest) return;
            if (!parent) break;
            parentChain.push(parent);
            currentParentId = parentIdOf(parent);
          } catch (err) {
            logger.error('Failed to fetch parent album:', err);
            break;
          }
        }
        parentChain.reverse();
      }

      // Add all parents in order (root -> ... -> parent -> current)
      parentChain.forEach((parent) => {
          const parentHref =
            role === 'public' ? `${basePath}/${parent.alias || parent._id}` : `${basePath}/${parent._id}`;
          items.push({
            _id: parent._id,
            name: parent.name,
            href: parentHref,
          });
        });

      // Current album
      const currentHref =
        role === 'public'
          ? `${basePath}/${currentAlbum.alias || currentAlbum._id}`
          : `${basePath}/${currentAlbum._id}${currentPage === 'edit' ? '/edit' : ''}`;

      items.push({
        _id: currentAlbum._id,
        name: currentAlbum.name,
        href: currentHref,
      });

      if (token !== breadcrumbRequest) return;
      breadcrumbs = items;
    } catch (err) {
      if (token !== breadcrumbRequest) return;
      logger.error('Failed to build breadcrumbs:', err);
      const { basePath, rootName } = getBasePathAndRootName();
      
      if (currentAlbum) {
        const currentHref =
          role === 'public'
            ? `${basePath}/${currentAlbum.alias || currentAlbum._id}`
            : `${basePath}/${currentAlbum._id}${currentPage === 'edit' ? '/edit' : ''}`;

        breadcrumbs = [
          {
            _id: 'root',
            name: rootName,
            href: basePath,
          },
          {
            _id: currentAlbum._id,
            name: currentAlbum.name,
            href: currentHref,
          },
        ];
      } else {
        breadcrumbs = [];
      }
    } finally {
      if (token === breadcrumbRequest) loading = false;
    }
  }

  let builtFor = '';
  let breadcrumbRequest = 0;
  $effect(() => {
    const key = `${album?._id ?? albumId ?? ''}|${parentIdOf(album)}|${role}|${currentPage ?? ''}`;
    if (key === builtFor) return;
    builtFor = key;
    const token = ++breadcrumbRequest;
    buildBreadcrumbs(token);
  });
</script>

{#if loading}
  <nav class="flex items-center space-x-2 text-sm text-gray-500 mb-4">
    <span>Loading...</span>
  </nav>
{:else}
  <nav class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm mb-2" aria-label="Breadcrumb">
    {#each breadcrumbs as item, index}
      {@const isLast = index === breadcrumbs.length - 1}
      {@const displayName =
        typeof item.name === 'string'
          ? item.name
          : MultiLangUtils.getTextValue(item.name, $currentLanguage)}

      <div class="flex items-center space-x-2">
        {#if index > 0}
          <svg
            class="w-4 h-4 text-gray-400 shrink-0"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M9 5l7 7-7 7"
            />
          </svg>
        {/if}

        {#if isLast}
          <span class="text-gray-900 font-semibold">{displayName}</span>
        {:else}
          <a
            href={item.href}
            class="text-gray-600 hover:text-gray-900 transition-colors hover:underline"
          >
            {displayName}
          </a>
        {/if}
      </div>
    {/each}
  </nav>
{/if}

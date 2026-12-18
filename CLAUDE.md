# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

OpenShutter is a self-hosted photo gallery management system. The monorepo contains two packages:

- `frontend/` — SvelteKit 3 + Svelte 5 web app (port 4000)
- `backend/` — NestJS REST API (port 5000)

Database: MongoDB (default URI `mongodb://localhost:27017/openshutter`).

**Version** is `package.json` (`1.9.0`) in the root, frontend, and backend packages — keep them in sync. The admin left sidebar footer shows it (`$lib/app-version` → `AdminSidebar`).

## Commands

Run from the repo root unless noted.

```bash
pnpm install            # install all workspace deps
pnpm dev                # start both backend and frontend (backend first, 3s delay)
pnpm dev:frontend       # frontend only
pnpm dev:backend        # backend only
pnpm build              # production build (backend then frontend)
pnpm lint               # ESLint both packages
pnpm type-check         # TypeScript check (frontend only)
pnpm test:e2e           # Playwright E2E (requires app running on :4000)
pnpm test:e2e:ui        # Playwright interactive UI mode
```

Frontend unit tests (run from `frontend/`):

```bash
pnpm vitest run         # single run
pnpm vitest             # watch mode
```

## Architecture

### Request flow

**Dev and production route `/api/*` differently. This matters, and it bites.**

- **Production:** nginx has a single `location /` sending *everything* to SvelteKit on :4000. NestJS on :5000 is never proxied — it is reached only server-side via `BACKEND_URL`. So the routes under `frontend/src/routes/api/` **are** the production API surface: they authenticate the caller (`$lib/server/admin-access.ts`), then call the backend. See `docs/guides/nginx-openshutter.conf` — and never split `/api/` off to :5000, which would route the public past that auth layer.
- **Dev:** the Vite dev server proxies `/api/*` straight to NestJS *except* for a short bypass list (auth login, storage admin, storage-options, translations, album creation, hierarchy). See `frontend/vite.config.ts` `proxy.bypass`.

Consequence: for most routes, a request in dev **skips the SvelteKit handler entirely** and its role gate never runs, while in production that same gate is the thing enforcing access. A green auth test against the dev server is not evidence about production. To exercise a proxy route's gate locally, either add it to `proxy.bypass` temporarily, or run the built app — `pnpm build && pnpm start`. `proxy.bypass` lives under Vite's `server` config, so neither `vite preview` nor the adapter-node server (`node build/index.js`) applies it, and `/api/*` reaches the SvelteKit handlers exactly as it does in production.

### Frontend path aliases

Defined in `frontend/vite.config.ts` (`sveltekit({ alias })`):

| Alias | Resolves to |
|-------|-------------|
| `$components` | `src/lib/components` |
| `$stores` | `src/lib/stores` |
| `$types` | `src/lib/types` |
| `$utils` | `src/lib/utils` |
| `$pageBuilder` | `src/lib/page-builder` |
| `$templates` | `src/templates` |

### Multi-tenancy (owner domains)

The app supports multiple "owners", each with their own subdomain or custom domain. A NestJS middleware resolves the request host to a site context (owner + config) and attaches it to every request. The frontend reads this context via cookies/SSR. Owner-specific storage, settings, and domains all flow through this.

### Storage providers

Storage (Google Drive, AWS S3, Backblaze B2, Wasabi, local) is configured through the **admin panel UI**, not env vars — credentials are stored in the database. The `backend/src/storage/` module abstracts all providers behind a common interface. **Import from Drive** (`/admin/photos/upload` → Import from Drive) takes a folder path inside the Drive folder set in Admin → Storage, lists the photos in that folder, and registers each one through the photo upload pipeline. The original file stays in the folder. The album must use Google Drive. The folder path is stored on the album as `importSourcePath` and filled in on the next visit. A `locations.json` beside the photos (`file`, `location`, `landmark`, `coordinates`, as a list or a day object’s `photos` array) creates any missing place and sets `photo.location`. **Describe photos** on an album (`POST /api/admin/photos/describe`) sends the selected photos to Gemini in the background and saves a place, a short `landmark`, and `description.en` / `description.he`. The job is stored in `describe_photo_jobs` so leaving the page does not stop it. A Gemini limit or API failure stops the job; photos already described stay saved. Model is `GEMINI_MODEL` or `gemini-3.5-flash-lite`. Photo edit shows landmark, place, and both descriptions. Requires `GEMINI_API_KEY`.

### Templating system

Two separate surfaces (not the same code path):

1. **Visitor templates** — gallery/album presentation; template packs live in `frontend/src/templates/`, driven by `TEMPLATING.md` (the engineering north star)
2. **Page builder** — admin-authored custom pages; module system documented in `PAGE_BUILDER_MODULES.md`

### Face recognition

Detection runs **in the browser** (`@vladmandic/face-api` + TFJS, including wasm under `/models/tfjs-wasm/`). NestJS only stores results, matches (Euclidean distance `<` 0.6), and assigns people (`backend/src/face-detection/`). Weights live in `frontend/static/models/face-api/`. Album **Review faces** walks ready photos one by one with the same UI as photo edit (**Adjust boxes** resizes a rectangle). Setup: `docs/guides/FACE_RECOGNITION_SETUP.md`.

### Videos

Videos are a separate collection from photos (`backend/src/videos/`, model `Video.ts`). V1 accepts **MP4 only** (H.264/AAC), up to **500MB**, no server-side transcoding.

**Uploads** use a **direct-to-storage presigned flow** to bypass Cloudflare's 100MB body limit and nginx/SvelteKit body limits: `POST /api/videos/upload-init` mints a presigned S3-compatible PUT URL, the browser PUTs the file straight to storage, then `POST /api/videos/upload-finalize` verifies via HEAD and inserts the doc. Only providers that implement `IStorageService.getPresignedUploadUrl` support this — all three S3-compatible providers (Backblaze, AWS S3, Wasabi) do; Google Drive and local do not. A buffered `POST /api/videos/upload` still exists as a fallback for small files or providers without presign. The bucket needs CORS allowing `s3_put` from the browser origin (B2 UI presets cover only downloads — use CLI or API for `s3_put`).

**Uploads share the photos upload page**: `/admin/photos/upload` (single unified media upload) detects MP4 and delegates to the video path. Standalone `/admin/videos/upload` redirects there.

**Posters**: the video edit page (`/admin/videos/[id]/edit`) can capture the current frame as a poster via a hidden `<video crossorigin="anonymous">` + canvas.drawImage + `POST /api/videos/[id]/poster`. Requires CORS on the video's read URL — if `publicBaseUrl` points at a Cloudflare Worker, the Worker must set `Access-Control-Allow-Origin`. Poster URL surfaces in visitor cards (grid + lightbox `poster=""`) and admin album detail thumbnails. Admin edit UI mirrors photo edit: `MultiLangInput` for title, `MultiLangHTMLEditor` for description.

Album pages return both `photos` and `videos` from `GET /api/albums/:idOrAlias/data`; the visitor `AlbumGallery` folds videos into the photo-card grid with `mediaType: 'video'`, `coverUrl = poster.url`, and a play-icon overlay + duration badge sits on top of the poster.

### Photo groups

An album can split some of its **photos** (not videos) into ordered sections with a multilingual title, HTML description, optional `locationId`, and optional `leadingPhotoId` (a photo in that group). Groups live on the album document as `photoGroups[]` (`_id`, `title`, `description`, `photoIds[]`, `locationId`, `leadingPhotoId`, `order`) — not on Photo. Admin UI is on `/admin/albums/:id`: **Photo groups** creates empty groups (title, description, location, leading photo or Random, and order). **Find location** sends a few of the group’s photos to Google Gemini (`GEMINI_API_KEY`, free tier), which estimates the place from what they show. A country or province the photos agree on only limits the search, and the group title can limit it further. The place shown is one the photos confirm. **Find location** only shows that place. If it is missing from Locations, **Add this location** creates it. **Use this location**, then **Save groups**, stores it. Select ungrouped photos and **Add to group** (bulk action, same pattern as Set location). **Random** does not store `leadingPhotoId`. Grouped photos render in that group’s accordion in the Photos section; leftover photos sit under **Ungrouped**. Persist with `PUT /api/admin/albums/:id/photo-groups` (`AdminOrOwnerGuard`; SvelteKit proxy `requireAdminOrOwner`). A photo may appear in at most one group (first group wins on save). The group location does not rewrite each photo’s location. Helpers: `backend/src/common/utils/photo-groups.ts`, `frontend/src/lib/utils/photo-groups.ts`. Operator guide: `docs/guides/PHOTO_GROUPS.md`.

Visitor `GET /api/albums/:idOrAlias/data` returns `album.photoGroups` (with `location` name and ancestors when `locationId` is set). When any group has `photoIds`, photo fetch loads all matching photos, sorts by group order then leftovers, then slices for the page — so page 1 is the start of the grouped sequence. `AlbumGallery/Layout.svelte` (`albumSource: 'current'`) starts each group as a closed accordion: title, then description and leading photo side by side. A group with no leading photo shows a random published photo from that group. The photo grid mounts when that group is opened. Further pages and thumbnails load in the background. Ungrouped photos are their own accordion. Mixed interleaved mode is ignored while groups exist. Empty groups stay hidden until they have photos.

### Locations

A location may sit in a tree: **country** (no parent) → **state** → **city** → **name**. Fields are `geoLevel` and `parentId` on the location document, plus the country, state, and city text already stored on a place. The location editor does not ask for a Hierarchy level; country, state, and city are the fields. **Find on map** fills city, state or province, country, and address in English from the place name. **Admin → Locations** shows the tree; places with no level are grouped by their country text. Album, photo, and video pickers step through country, state, city, and name. Choosing a country narrows the lists under it, and choosing a name, city, or state fills the fields above it when those values exist. Deleting a location that still has children is rejected. A country, state, or city is stored as an area; a name stays a pin.

The album cover (`AlbumCover`) shows **Albums / parent / …** above the title (`album.ancestorAlbums` from `getAlbumData`), not a single back link. Admin album detail and album edit (`AlbumBreadcrumbs`) show the same parents between Albums Management and the current album. Those lookups use `GET /api/admin/albums/:id`, so an unpublished parent stays in the trail. Photo tiles use `getPhotoGridUrl` — remote/CDN providers request the **large** (~800px) thumbnail, not the original and not 200px `small`; local storage still prefers the original. Grid CSS keeps native width/height (`object-fit: contain`).

### Key documentation

| Path | Contents |
|------|----------|
| `docs/development/TEMPLATING.md` | Visitor templating north-star (engineering) |
| `docs/development/PAGE_BUILDER_MODULES.md` | Page builder module authoring |
| `docs/development/TYPE_SYSTEM.md` | Shared TypeScript type conventions |
| `docs/guides/LOCAL_DEVELOPMENT.md` | MongoDB setup, env vars, troubleshooting |
| `docs/guides/STORAGE.md` | Storage provider configuration |
| `docs/guides/WHITE_LABEL.md` | Multi-tenant / owner domain setup |
| `docs/guides/PHOTO_GROUPS.md` | Album photo groups (admin workflow, visitor layout, API) |
| `docs/guides/ALBUM_COLLABORATION.md` | Album activity / tasks / comments panel (defaults, Sharing matrix, moderator always-on) |
| `docs/guides/access-control.md` | Admin/Owner/Guest permission model (includes photo-groups PUT) |

## Environment Variables

Copy `backend/env.example` → `backend/.env` and `frontend/env.development.example` → `frontend/.env`.

Critical vars:

| Var | Where | Note |
|-----|-------|------|
| `MONGODB_URI` | backend | MongoDB connection string |
| `AUTH_JWT_SECRET` | backend **and** frontend | **Required** — both processes throw on startup if missing; must match |
| `NODE_ENV` | both | `development` or `production` |
| `ORIGIN` | frontend (prod only) | **One** public URL (CSRF). Do not comma-separate hosts. |
| `PUBLIC_UPLOAD_ORIGIN` | frontend (prod, optional) | Direct upload host (DNS-only) so buffered uploads skip Cloudflare. See `docs/guides/PHOTO_UPLOAD.md`. |
| `AUTH_COOKIE_DOMAIN` | frontend (prod, optional) | Parent domain (`.example.com`) when uploads use `PUBLIC_UPLOAD_ORIGIN`. |
| `BACKEND_URL` | frontend (prod) | Where the frontend server reaches the NestJS API |
| `BODY_SIZE_LIMIT` | frontend (prod) | `500M` for MP4 uploads (100M is fine if only photos). Video uploads bypass this via the direct-to-storage presigned flow, but the buffered `/api/videos/upload` fallback still respects it. |

Google Maps, Cloud Vision (`GOOGLE_CLOUD_VISION_API_KEY`, used by AI tags and album **Find place**; the Google project must have billing enabled), Gemini (`GEMINI_API_KEY`, free key for group **Find location** and album **Describe photos**; `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`), email (SMTP), and Google OAuth callback URL are optional backend vars — see `backend/env.example`.

## Roles

Three roles with escalating capabilities: **Guest** (viewer, `/member`) → **Owner** (Editor, lands on `/admin`) → **Admin** (`/admin` + system management). "Owner" is the backend role name; the UI label is "Editor" (`frontend/src/lib/constants/roles.ts`). Editor manages content (albums, photos, videos, tags/people/locations for their own creations, pages, blog, analytics, templates, theme, storage, profile, per-owner site settings) but not system-level pages (users, groups, site-config, backup-restore, audit-logs, marketplace, modules, translations, import-sync, docs). The legacy `/owner/*` tree was folded into `/admin/*` — `hooks.server.ts` redirects any residual `/owner/*` URL to its `/admin/*` counterpart. All frontend role logic lives in `frontend/src/lib/server/admin-access.ts`: `ownerCanAccessAdminPath` (the page allowlist, consumed by both `hooks.server.ts` and `frontend/src/routes/admin/+layout.server.ts`) and the `isAdmin` / `isAdminOrOwner` / `isOwner` predicates plus `requireAdmin` / `requireAdminOrOwner` gates used by every `/api` proxy route. Each proxy's gate must mirror the `@UseGuards` on the NestJS controller it forwards to — never stricter, or the endpoint becomes unreachable for a role the backend serves. Covered by `admin-access.test.ts`. Sidebar filtering is keyed by `adminOnly` per item in `frontend/src/lib/admin/admin-nav-sections.ts`. Backend guards enforce ownership on writes for tags/people/locations (owner can create, but only edit/delete items they created). Detailed permission matrix: `docs/guides/access-control.md`.

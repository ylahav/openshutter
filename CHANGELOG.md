## [1.9.0] - 2026-12-18

### Changed
- **Import from Drive.** When the folder path is empty, the album’s own Drive folder is used. The form suggests that folder (or the last import path) when you open the page.

### Added
- **Describe photos.** On an album, select photos and choose Describe photos. Gemini writes each photo’s place, a short landmark, and English and Hebrew descriptions. The work continues if you leave the page. Refreshing the album shows progress again. Each photo is saved as soon as it is described. A GPS reading already on the photo is kept instead of Gemini’s coordinates. When Gemini hits its limit or does not answer, the job stops; photos already described stay saved. Photo edit shows the place, landmark, and both descriptions. Requires `GEMINI_API_KEY`. Set `GEMINI_MODEL` to choose the model (default `gemini-3.5-flash-lite`). Guide: [`docs/guides/PHOTO_UPLOAD.md`](docs/guides/PHOTO_UPLOAD.md).

### Changed
- **Drive folder import.** The path is inside the folder set in Admin → Storage. A missing folder lists the folders that are there, and a Drive error is reported on its own instead of as a missing folder. `locations.json` can be a day object whose photo list is named `photos`. Import renews an expired Drive access token on the saved connection, so saving storage settings first is not required.
- **Album photos.** Each photo on the album page shows its file name, such as `IMG_7789.jpg`, above the date and place.

## [1.8.0] - 2026-12-10

### Added
- **Import photos from a Google Drive folder.** On an album’s upload page, **Import from Drive** takes a folder path relative to the Drive root in Admin → Storage. Each photo in that folder is registered the same way an upload is (duplicate check, thumbnails, EXIF, database record). The original file stays in the folder. The album must use Google Drive. The folder path is saved on the album and filled in the next time you open Import from Drive. A `locations.json` in that folder sets each photo’s location. A missing place is added, with its coordinates. The landmark is saved as the photo description when that description is empty.
- **Find location on a photo group.** On an album, open a group and click **Find location**. A few of the group’s photos go to Google Gemini, which estimates the place from what they show. A country or province the photos agree on only limits the search, and the group title can limit it further. The place shown is one the photos confirm. **Find location** only shows that place. If it is not in your locations, **Add this location** creates it. **Use this location**, then **Save groups**, stores it on the group. Requires `GEMINI_API_KEY` (a free key from Google AI Studio).
- **Google Drive My Drive (OAuth).** Admin → Storage → Google Drive can connect with a Google account so uploads use personal / paid Drive storage. A service account still needs a Workspace shared drive.
- **Uploads can skip Cloudflare.** Set `PUBLIC_UPLOAD_ORIGIN` to a DNS-only hostname (for example `https://direct.your-domain-name.com`). The admin upload page sends upload API calls there. `ORIGIN` stays a single public URL so CSRF accepts those posts. Guide: `docs/guides/PHOTO_UPLOAD.md`.

### Changed
- **Duplicate photo skip.** When the same file bytes are already stored, the skip reason includes that photo’s id and album id (`photoId=…, albumId=…`).
- **Upload errors.** A CDN HTML error page is shown as a short message, and transient gateway failures are retried. Buffered uploads run two at a time.
- **Photo group header.** On the public album, a group’s description and leading photo stay on one row until a narrow screen.

## [1.7.6] - 2026-12-06

### Added
- **Remove link.** The description editor has a Remove Link button beside Insert Link. Click the linked text, then Remove Link. The words stay.

### Changed
- **Find on map.** Adding a location and clicking Find on map fills city, state or province, country, and address in English. A name or address still written in another language is replaced with the English place name. English text you already typed stays.
- **Album photo selection.** On an album, select one photo, then Shift-click another. Every photo between them is selected, in the order shown on the page. A normal click still selects or clears just that photo.
- **Album pages.** The row of subalbum buttons is hidden. Child albums stay in the gallery.

## [1.7.5] - 2026-12-04

### Changed
- **Google Drive connection.** Admin → Storage connects with a service account JSON key and a folder ID. There is no OAuth redirect, consent screen, or Renew Token button. A config that already has a refresh token keeps serving until a JSON key is saved. Drive calls include shared-drive folders, so a folder the service account can see is found during Test connection.

### Removed
- Google Drive OAuth popup, setup page, callback (`/api/auth/google/callback`), token exchange, and auth-url route.

## [1.7.4] - 2026-12-03

### Changed
- **Album groups.** A public album with photo groups opens as a closed accordion per group: title, then the description and leading photo side by side. Photos load when a group is opened, and later pages and thumbnails continue in the background. A group can have a leading photo, chosen from the photos in that group. When none is chosen, the album shows a random published photo from the group. That pick is not saved.
- **Album trail.** Album management and album edit show parent albums between Albums Management and the current album. Unpublished parents stay in the trail.
- **Location editor.** The Hierarchy dropdown is gone. Country, state, and city are the fields that place a location.
- **Location picking.** Choosing a name fills country, state, and city when that place has them. Choosing a city or state fills the fields above it the same way.

## [1.7.3] - 2026-12-03

### Fixed
- **Description editor.** Typing or using the toolbar left the cursor where it was. It no longer jumps to the end.

### Changed
- **Location picking.** Country, state, city, and name are the only steps. Choosing a country narrows the lists under it. Places that only have a country are grouped under that country and can be picked by name. The separate “Not in the hierarchy” list is gone.

## [1.7.2] - 2026-12-03

### Changed
- **Location hierarchy.** Locations nest as country, then state, then city, then a name. Choosing a location uses those four steps. Older continent, town, and place records stay selectable until you edit them.

## [1.7.1] - 2026-12-03

### Fixed
- **Location map.** A location with coordinates shows an OpenStreetMap preview in the editor, and **Open map** opens it from the editor, the hierarchy list, and the place card.

## [1.7.0] - 2026-12-02

### Added
- **Location hierarchy.** A location can be a continent, a country under that continent, then a city or town, or a place under the country, city, or town. Admin → Locations shows the tree, and location pickers show the path (Europe / France / Paris).
- **Photo group location.** On an album, each photo group can be given a location. The public album page shows that path under the group title.
- **Select all photos in a group.** On an album, each group heading has **Select all**. The existing bulk bar (Set location and the rest) applies to that selection.
- **Find place from selected photos.** On an album, select photos and choose **More → Find place**. Up to five of them go to Google Cloud Vision (landmark and web detection, no GPS). Confirm a suggested name to reuse or create a location and assign it to the whole selection. Requires `GOOGLE_CLOUD_VISION_API_KEY` on the backend and a billing account on that Google project. Setup: `docs/guides/PHOTO_UPLOAD.md`.

## [1.6.0] - 2026-12-01

### Added
- **Admin sidebar shows the app version** (`1.6.0`) at the bottom of the left menu.
- **Visitor album cover shows the parent path** (Albums / parent / …) above the title instead of a single back link.
- **Admin album tiles show date/time and location** under each thumbnail, sorted by taken-at (oldest first, time as HH:MM).
- **Album photo groups.** On `/admin/albums/:id`, **Photo groups** creates empty titled sections (multilingual title + HTML description, Up/Down order). Select photos in the album grid, then **Add to group** (same bulk bar as Add tag / Set location) to assign them. A photo belongs to at most one group. The public album page renders each group’s title, description, and photos in that order, then leftover ungrouped photos. Videos stay ungrouped. Save is `PUT /api/admin/albums/:id/photo-groups` (`AdminOrOwnerGuard`). `GET /api/albums/:idOrAlias/data` includes `photoGroups`; when any group has photos, that fetch sorts photos in group order before paging.
- **Face boxes can be resized.** On photo edit (and album face review), **Adjust boxes** lets you click-hold a rectangle border and drag it: left/right edges move horizontally, top/bottom move vertically, corners move both. The updated box is saved (`POST /api/admin/face-recognition/update-face-box`).
- **Album face review.** On `/admin/albums/:id`, **Review faces** opens a popup with the same face section as photo edit: one photo, detected boxes, auto-assigned names when known, assign/update via the dropdown, **Next** = done with that photo.

### Changed
- **Album grids load the 800px `large` thumbnail** (admin and visitor), not the original file and not the 200px `small` variant — sharp tiles without multi‑MB CDN cache.
- **Thumbnails keep the original width/height proportion** in admin album management and the visitor album grid (`object-fit: contain`).
- **Photo import is per-album by basename.** Same album + same file name: identical hash is skipped; a new export (e.g. from RAW) overwrites that photo and keeps title, tags, people, and location.
- **Disabling album collaboration hides the panel for admins too.** Uncheck **Enabled** on Comments / Tasks / Activity (**Admin → Site configuration → Sharing**) to remove Activity, Tasks, and Comments from the album page for everyone. Owners and admins still see a service when it is enabled but Visitors / Signed-in are off.
- **SvelteKit 3 config lives in `vite.config.ts`.** `svelte.config.js` is no longer read; adapter, aliases (`$lib`, `$components`, `$pageBuilder`, …), and preprocess are passed to `sveltekit(...)`. `$app/stores` / `$app/environment` are `$app/state` / `$app/env`. Private env (`AUTH_JWT_SECRET`, `BACKEND_URL`) is declared in `frontend/src/env.ts` and imported from `$app/env/private`.
- **Album collaboration panel documented.** Activity / Tasks / Comments under a public album default on; **Admin → Site configuration → Sharing** controls **Enabled** (everyone) and Visitors / Signed-in. Guide: `docs/guides/ALBUM_COLLABORATION.md`.

### Removed
- **Backend `@types/adm-zip`.** `adm-zip` 0.6 ships its own types; the DefinitelyTyped stub is deprecated.

### Fixed
- **Album photo groups crashed GET/PUT with `Maximum call stack size exceeded`.** BSON/Mongoose `ObjectId` exposes `_id` as a getter that returns itself; `idString` followed that and recursed forever when serializing groups loaded from Mongo. Conversion now uses `toHexString` and never walks `_id` into the same object.
- **Adjusting a face box collapsed it to a vertical line.** Drag deltas mixed viewport `clientX` with canvas-relative coordinates, so the first move jumped and crushed the width. Deltas now use `clientX`/`clientY` throughout, the box stays at least ~32 CSS pixels, and a collapsed line can be grabbed from either side to open it again.
- **Backend `pnpm dev` crashed on Windows with `Could not load the "sharp" module using the win32-x64 runtime`.** The optional `@img/sharp-win32-x64` binary was incomplete (no `index.cjs`). It is now an optional backend dependency, and the workspace lockfile keeps Windows + Linux sharp binaries.
- **Auto Match Faces used a too-strict cutoff.** The API treated `threshold: 0.6` as a *confidence* floor (`1 - distance >= 0.6`, i.e. distance ≤ 0.4) instead of face-api’s *distance* ceiling (`distance < 0.6`), so typical same-person distances around 0.45–0.55 were dropped. Matching now uses distance.
- **Mongoose duplicate index on `StorageRestoreScanCache.expiresAt`.** The field had both `index: true` and a TTL `schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })`, so MongoDB ignored the TTL options. The path index is gone; only the TTL index remains.
- **Album photo checkboxes did not show selection.** Toggling the top-left box mutated a `Set` in place (`selectedPhotoIds = selectedPhotoIds`), which Svelte 5 does not treat as a change, so the ring, checked state, and bulk bar never updated. Selection now assigns a new `Set`, and the highlight sits on the card (not the overflow-clipped thumbnail).
- **`pnpm build:prod` no longer dies when `openshutter-deployment.tar.gz` is locked on Windows** (`EBUSY` from Explorer or antivirus). Cleanup of old archives is optional; if the canonical tarball cannot be replaced, the script writes a timestamped `openshutter-deployment-<iso>.tar.gz` instead of aborting after a successful compile.
- **Photo edit “Add Person” opened nothing.** The People-field button wrapped `showPeoplePopup = true` in an unused nested function, so the picker never ran. It now opens the people collection popup the same way as Add Location.
- **Face recognition no longer sits on "Loading face recognition models..." forever in production.** TFJS wasm was requested as `/admin/photos/:id/tfjs-backend-wasm-simd.wasm` (relative to the edit page) and 404'd because Vite never emits those binaries next to the chunk, and WebGL is unavailable on some sessions. Build now copies `@tensorflow/tfjs-backend-wasm` `*.wasm` to `/models/tfjs-wasm/`, `setWasmPaths` points there before any tensor work, stray page-relative wasm GETs 302 to that dir (ahead of the `/admin` auth gate), and backends try WebGL (only if a GPU context exists) → wasm → CPU. Load failures surface the real error instead of a generic "models missing" message.

## [1.5.0] - 2026-08-19

### Security
- **`/api/admin/site-config` was reachable with no authentication.** `SiteConfigController` was `@Controller()` with no class guard, no method guards, and there is no global `APP_GUARD` — `@UseGuards` was not even imported. Five admin routes were exposed: `GET`/`PUT /api/admin/site-config`, `POST /api/admin/site-config/{upload-asset,test-email}`, `GET /api/admin/languages`. Confirmed before the fix: an unauthenticated `GET` returned 200 with the full config (title, description, logo, languages, SMTP settings), while a correctly-guarded route like `/api/admin/audit-logs` returned 401 — and the `PUT` would have let an unauthenticated caller rewrite site configuration. Not internet-reachable in practice, because nginx sends everything to SvelteKit and never proxies to `:5000`, so the `requireAdmin` gate in the SvelteKit proxy route was the live barrier; this closes it at the source so the backend no longer depends on the frontend to stay safe. `AdminGuard` is applied per-method, since `GET /api/site-config` on the same controller is genuinely public and serves every visitor page.

### Fixed
- **Google Drive auth failures no longer masquerade as 404s.** Serving a Drive file ended in a catch-all that rewrote every failure as `NotFoundException`, so a deleted OAuth client surfaced as "404 File not found" — reading like data loss when the files are fine and the credentials are not. `deleted_client` / `invalid_client` now count as auth errors and return the existing 401 `GOOGLE_DRIVE_TOKEN_INVALID` + `requiresRenewal` shape that `lib/utils/imageErrorHandler.ts` already handles, with a message saying to create a *new* OAuth client (re-authorizing against a deleted client id cannot succeed). The final fallback throws `ServiceUnavailableException` rather than `NotFoundException` — a provider outage is not a missing file. New `GoogleDriveService.checkAuth()` lets the serve path tell "file missing" from "auth broken"; `getFileBuffer` keeps its `Buffer | null` contract because 11 call sites depend on null-means-skip and several are not inside a `try`.
- **Site configuration no longer prompts "Reload site?" after every save.** The save handler force-reloads the page 500ms after a successful save (so Header/Menu components on other pages pick up the new config) but never re-captured the dirty-tracking baseline. `baselineSerialized` kept the pre-edit payload while `getSavePayload()` returned the saved one, so the page stayed permanently dirty — the `beforeunload` guard then blocked the app's own reload with a browser confirmation, and the amber "unsaved changes" banner stayed lit after saving. `captureBaseline()` now runs against the server response before the reload.
- **Editors locked out of 15 endpoints the backend already served.** The SvelteKit proxy gated `admin/analytics/*` (6), `admin/dashboard`, `admin/photos/{,bulk/}re-extract-exif` + `regenerate-thumbnails{,-stream}` (5) and `admin/tags/{feedback/stats,related/by-id}` (2) on `role === 'admin'`, while the NestJS controllers behind them are all `AdminOrOwnerGuard`. The proxy 401'd before the backend was ever reached. The photo endpoints matter most: the owner ownership gates added in the same release were unreachable through the proxy.
- **Admin error page showed nothing.** `routes/admin/+error.svelte` read `status` and `error` from `$props()`, but SvelteKit route components only receive `data`/`form` — both were permanently `undefined`, so every admin error rendered an empty heading and the generic fallback message instead of the real status and text. Now reads from the page store.

### Changed
- **All frontend role logic consolidated into `frontend/src/lib/server/admin-access.ts`.** Authorization was previously defined in 116 places: 113 inline role comparisons across `/api` proxy routes plus a byte-identical copy of the `/admin` page allowlist in both `hooks.server.ts` and `routes/admin/+layout.server.ts`. Now one module exports `isAdmin` / `isAdminOrOwner` / `isOwner`, the `requireAdmin` / `requireAdminOrOwner` gates, and `ownerCanAccessAdminPath`. Each route's own response body and status are preserved — only the predicate moved. 76 new unit tests cover the predicates, the 401 bodies, and every `/admin` page route classified explicitly, so a new page extending an allowed prefix (e.g. anything under `/admin/storage`) can't be granted to Editors silently.

### Removed
- **Dead pre-NestJS frontend service trees (~5,800 lines).** The frontend's original service layer talked to MongoDB directly; that moved to NestJS long ago, leaving `$lib/mongodb.ts` as a stub whose every function threw plus two parallel service trees still importing it. Deleted `src/services/` (14 files — only `face-recognition.ts` had a live consumer and moved to `src/lib/services/`), five orphaned `src/lib/services/*` files, the `mongodb.ts` stub and its `legacy-mongo-*` typing shims, and `api/storage/{backblaze,google-drive}/test` + `api/storage/local` (all three reached the throwing stub via `storageConfigService.refreshCache()`, so they 500'd on first call; nothing called them and the backend already serves local files). Also removed `MultiLangHTML.svelte`, which had type annotations inside a destructuring pattern and so never parsed — it survived only because nothing imported it. Note `src/lib/services/storage/` was never in the repo at all: `frontend/.gitignore` carries a bare `storage/` pattern that matches any directory at any depth, so the subtree those three routes imported was absent from a fresh clone.
- **Two stale ~400-line "Edit Module" dialogs** in `admin/pages/+page.svelte`, disabled behind `{#if false && …}` since 2026-04-08. The live dialog is elsewhere in the same file; these were abandoned copies (790 lines).

### Build
- **CI is green again** — it had been failing lint *and* type-check, and the workflow was disabled manually on 2026-06-18. Fixed all 13 ESLint errors and both `tsc` errors: `portalToBody.ts` imported `Action` from `svelte` (Svelte 5 moved it to `svelte/action`); `searchBar`/`searchFilter` branches appeared three times in one `{:else if}` chain in `admin/pages` (all copies byte-identical, so no behaviour change — 44 dead lines removed); `$state` + `$effect` prop-sync replaced with writable `$derived` in `AlbumTree.svelte` and `admin/templates`; the unshipped "Page structure" tab in `templates/overrides` now sits behind a named flag instead of a literal `false`. Re-enabling the workflow is a separate step.
- **`vite.config.ts` no longer warns under `configLoader: 'native'`.** `__dirname` is a CJS global Vite only shims when it bundles the config; derived from `import.meta.url` via `fileURLToPath` instead of `import.meta.dirname`, which would require Node 20.11+ against the repo's declared `engines: >=18`.
- **`.claude/` and `graphify-out/`** added to `.gitignore` and `.dockerignore`.

### Docs
- **⚠️ Corrected the production nginx guidance — the old version was unsafe.** Both `docs/guides/nginx-openshutter.conf` and `SERVER_DEPLOYMENT.md` told deployers to add `location /api/ { proxy_pass http://localhost:5000; }`. That is not the architecture this project runs: `/api/*` is served by **SvelteKit**, whose routes authenticate the caller before calling NestJS server-side via `BACKEND_URL`. Splitting `/api/` off to `:5000` routes the public straight past that auth layer — and, before the site-config fix above, straight onto unguarded endpoints. Real deployments use a single `location /` to the SvelteKit port with `:5000` never proxied. If you deployed from the old config, fix your nginx and keep 5000 firewalled.
- **Documented the dev/prod `/api` divergence** in `CLAUDE.md`. Vite proxies `/api/*` to NestJS except a short bypass list, so in dev most requests skip the SvelteKit handler and its role gate never runs, while in production that gate is what enforces access. A green auth test in dev says nothing about production; use `pnpm build && pnpm start` to exercise the real path.
- Synced docs with the code removals above: `README`/`TYPE_SYSTEM` (the `mongodb.ts` stub and `legacy-mongo-*` shims are gone), `TEMPLATING` (`frontend/src/services/template.ts` / `TemplateService` gone, `PUBLIC_ENABLE_TEMPLATE_PACK_LOADER` now inert), `access-control.md` + `CLAUDE.md` (role logic now lives in `$lib/server/admin-access.ts`).

## [1.4.6] - 2026-07-14

### UI
- **Album management shows video counts.** The albums management tree (`/admin/albums`) rendered `X photos · Y sub-albums` per row, silently hiding the video collection that landed in 1.4.1. Row now reads `X photos · Y videos · Z sub-albums` when the album contains at least one video; photo-only albums stay unchanged. Backend already tracked `album.videoCount` on upload/delete, so numbers reflect current state immediately. Uses new `admin.videoSingular` / `admin.videosPlural` i18n keys in `en.json` and `he.json`.

### Build
- **Dep bumps:** `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` 3.1085.0 → 3.1086.0, `@tiptap/*` 3.27.3 → 3.27.4 (core + color + link + text-align + text-style + underline + starter-kit), `@sveltejs/kit` 2.69.2 → 2.69.3, `svelte-dnd-action` 0.9.70 → 0.9.74, `@typescript-eslint/*` 8.63.0 → 8.64.0 (eslint-plugin, parser). `pnpm-workspace.yaml` `minimumReleaseAgeExclude` extended to cover the new versions transitively.

## [1.4.5] - 2026-07-13

### Changed
- **Face-api migration: `face-api.js@0.22.2` → `@vladmandic/face-api@1.7.15`** across frontend and backend. The old package (unmaintained since 2020, pinning ancient TFJS) is replaced with the actively-maintained vladmandic fork on TFJS 4.x. Six files updated: dynamic `import('face-api.js')` and static `import * as faceapi from 'face-api.js'` become `'@vladmandic/face-api'` in `frontend/src/services/face-recognition{,-server}.ts`, `frontend/src/lib/services/face-recognition-server.ts`, `backend/src/services/face-recognition{,-server}.ts`. Model weights repackaged: vladmandic ships single `<name>_model.bin` files instead of `-shard1`/`-shard2`; old shard files removed from `frontend/static/models/face-api/{tiny_face_detector,face_landmark_68,face_recognition}/`, replaced with vladmandic's `.bin` + updated manifests, and **`ssd_mobilenetv1`** now ships too (was 404-ing in prod).

### Fixed
- **Face detection button no longer hangs at "Detecting…":** two contributing causes — (1) the missing SSD manifest caused face-api's loader to feed an HTML 404 body into TFJS on some paths; the pre-migration HEAD-probe fix already handled this, and the migration solves it fully by shipping the SSD model. (2) `<img>` in **`FaceDetectionViewer.svelte`** was missing **`crossorigin="anonymous"`**, so images from the B2/CDN origin loaded as **tainted canvases** — WebGL then refused `texSubImage2D` with a `SecurityError`. The `<img>` now sends a CORS request; requires the CDN Worker to return `Access-Control-Allow-Origin`.
- **Face detection false-positive flood:** the fallback detection strategy previously dropped confidence to 0.05 across three input sizes and ran SSD at 0.2/maxResults 20 — that combination invented boxes on busy backgrounds (temple carvings, brocade, foliage) whenever the primary pass returned 0. New strategy: (1) primary TinyFaceDetector at 0.3, size 416; (2) if 0 results, retry at 0.3 with size 512 (different input scale, same confidence); (3) if 0, SSD at strict 0.6 confidence / 8 max results; (4) hard cap of 8 total detections, sorted by score. Removed the redundant component-level 0.1 second-pass in **`FaceDetectionViewer.svelte`**.
- **Owner can now manage faces on their own photos:** **`FaceDetectionController`** (`/admin/face-recognition/*`) was on **`AdminGuard`**, returning 401 for owners even when the SvelteKit proxy accepted them. Widened to **`AdminOrOwnerGuard`** and added a `enforcePhotoOwnership(db, photo, req)` helper on each of `/detect`, `/match`, `/assign`, `/add-manual-face`, `/remove-face`: owners can only touch faces on photos in albums they created (`album.createdBy === user.id`); admins bypass. 403 Forbidden otherwise.

### Added
- **60-second timeout on client face detection.** `Promise.race` guard in **`FaceDetectionViewer.svelte`** — if TFJS or face-api ever hang silently, the button unlocks with an error toast instead of staying at "Detecting…" indefinitely.

## [1.4.4] - 2026-07-13

### Added
- **Async photo processing pipeline:** Photo uploads via the presigned direct-to-storage flow now insert a lightweight **`processingStatus: 'pending'`** doc and return immediately — EXIF, thumbnails, dimensions, IPTC/XMP all run in a new **`PhotoProcessingWorker`** off the HTTP request path. Fixes 504s on bulk uploads (100+ photos) where per-photo processing kept **`upload-finalize`** requests pending past Cloudflare's ~100s edge timeout. Worker uses MongoDB as its queue (no Redis), atomic `findOneAndUpdate` claim, crash recovery at startup, stuck-reaper at 10min, chains next claim off job completion instead of waiting for the poll tick, default concurrency 4 (tunable via **`PHOTO_PROCESSING_CONCURRENCY`**). Photo schema gains **`processingStatus`**, **`processingError`**, **`processingStartedAt`**; **`dimensions`** and **`storage.thumbnailPath`** relaxed with defaults so pending docs can insert.
- **Owner-scoped list views:** As an owner, **`/admin/locations`**, **`/admin/tags`**, **`/admin/people`** now show only rows the owner created OR that appear on their photos (via `photos.distinct` against owner albums). Location `usageCount` and per-person photo counts are scoped to the owner's photos too. Admins are unchanged.
- **Owner-scoped admin dashboard:** **`/admin`** dashboard totals (photos, albums, published/public/featured, tags applied, storage used, recent albums) are scoped to the caller when they're an owner. Site-wide `STORAGE_QUOTA_BYTES` is hidden for owners since it doesn't apply per-tenant. Admins keep the full site-wide view.

### Fixed
- **Owners blocked by SvelteKit proxies:** Seven `/api/admin/{locations,tags,people}/**/+server.ts` handlers gated on `role === 'admin'` and returned 401 for owners even though the backend controllers accept `AdminOrOwnerGuard`. Widened all seven to allow both roles; backend still enforces ownership on writes.
- **Locations page crashed at hydration:** Seven stale `saving` refs in **`/admin/locations/+page.svelte`** referenced a variable that had been renamed to `crudSaving` — threw `ReferenceError: saving is not defined` on render, breaking both the list view and the create dialog. Updated to `$crudSaving`.
- **Bulk uploads no longer stampede:** **`/admin/photos/upload`** page previously fired all N `uploadFile` calls in parallel; added a client-side concurrency cap of 4 in-flight uploads via **`runWithConcurrencyLimit`** (both drag-drop and folder paths).

### UI
- Admin album detail (**`/admin/albums/[id]`**) shows a **"N photos are being processed…"** banner while any photos are pending/processing, spinner-placeholder tiles for pending/processing photos, red-hazard tiles for failed ones, and polls every 5s until everything is ready. Visitor gallery, gallery-leading photos, album cover fallback, and search all exclude non-ready photos from public responses.

## [1.4.3] - 2026-07-12

### Added
- **Presigned direct-to-storage uploads for AWS S3 and Wasabi:** **`AwsS3Service`** and **`WasabiService`** now implement **`IStorageService.getPresignedUploadUrl`** using the same `PutObjectCommand` + `getSignedUrl` pattern that Backblaze uses (Content-Type signed, no `ContentLength` on the signed command). **`photo-upload`** and **`video-upload`** already feature-detect the method, so direct uploads on S3- and Wasabi-backed owners light up automatically — no config or code changes on the upload paths. Google Drive and local storage continue to fall back to the buffered path. Bucket CORS must allow `PUT` from the frontend origin with `Content-Type` in `AllowedHeaders`.

## [1.4.2] - 2026-07-12

### Changed
- **Deployment tarball is now flat** (no top-level `openshutter/` wrapper). `tar xzf openshutter-deployment.tar.gz` from the live deploy dir (e.g. `/var/www/yairl.com`) now overwrites **`backend/`**, **`frontend/`**, **`build.sh`** in place — previously it created a nested `./openshutter/` subfolder that PM2 wasn't reading from, so updated **`package.json`** files never reached the running processes. README and **`docs/guides/SERVER_DEPLOYMENT.md`** drop the now-obsolete `cd openshutter` step.

### Build
- **Dep bumps:** `postcss` 8.5.17, `eslint` 10.7.0.

## [1.4.1] - 2026-07-11

### Added
- **MP4 video uploads alongside photos:** New separate **`videos`** collection with model **`Video.ts`** (title, description, filename, hash, duration, dimensions, `storage`, `albumId`, `tags`, `people`, `location`, `isPublished`). Endpoints under **`/api/videos/*`**:
  - **`POST /upload`** (`AdminOrOwnerGuard`, ≤500MB, `video/mp4` only, `ftyp/isom|mp42|avc1|…` magic-byte check; body: `albumId` required, plus optional `title`, `description`, `duration`, `width`, `height` — client extracts intrinsics from a hidden `<video>` before sending).
  - **`GET /?albumId=`** — lightweight list for the admin album page.
  - **`GET /:id`** (public, published-only) / **`GET /:id/admin`** (`AdminOrOwnerGuard`, returns unpublished too, owner scoped to their own albums).
  - **`PUT /:id`** (`AdminOrOwnerGuard`) — updates title, description, tags, people, location, isPublished.
  - **`DELETE /:id`** (`AdminOrOwnerGuard`) — removes storage object + decrements **`Album.videoCount`**.
  - **`Album.videoCount`** field; **`AlbumsService.getAlbumData`** now returns a **`videos`** array alongside photos.
  - Storage goes through the same **`StorageManager`** + album folder pipeline as photos; no compression, no thumbnails, no EXIF/IPTC extraction for videos.
- **Frontend video upload UI:** **`/admin/videos/upload?albumId=…`** (single-file MP4 picker, XHR progress bar, client-side metadata extraction) and **`/admin/videos/[id]/edit`** (title EN/HE, description EN/HE, location dropdown, tags/people checkbox lists, isPublished). "Upload Video" button next to "Upload Photos" on the album admin toolbar; hover on any video card shows **Edit** + **Delete** actions.
- **Videos in the visitor gallery + lightbox:** **`AlbumGallery/Layout.svelte`** folds fetched videos into the card list with `cardType: 'photo'` + `mediaType: 'video'` so every render path (justified rows, grouped grid, interleaved, largePreview, masonry) picks them up without branching. **`PhotoCard.svelte`** renders a dark placeholder with a centered play icon + `m:ss` duration badge when `mediaType === 'video'` and no poster is present (or overlays them on top of the poster when one is set — tile, masonry, default, and `JustifiedPhotoGrid`). **`PhotoLightbox.svelte`** swaps `<img>` for `<video controls preload="metadata">` when the current item is a video and skips the face-detection canvas. `LightboxPhoto` gained `mediaType`, `mimeType`, `duration`.
- **Direct-to-storage presigned upload for videos:** Two-step flow bypasses Cloudflare's 100MB body limit and nginx/SvelteKit body limits. **`POST /api/videos/upload-init`** mints a presigned S3-compatible PUT URL, the browser PUTs the file straight to storage, then **`POST /api/videos/upload-finalize`** verifies via HEAD and inserts the doc. Implemented on **`BackblazeService`** via optional **`IStorageService.getPresignedUploadUrl`** (Content-Type signed, checksum params disabled — those broke browser PUTs). Buffered **`POST /api/videos/upload`** retained as fallback for small files or providers without presign. Standalone **`/admin/videos/upload`** merged into **`/admin/photos/upload`** (single "Upload Media" page detects MP4 and routes accordingly); the standalone route redirects.
- **Direct-to-storage presigned upload for photos:** Mirrors the video flow. Client SHA-256s the file and **`POST /api/photos/upload-init`**; backend either short-circuits with `{ skipped: true }` on hash-match dedupe, returns `{ supported: false }` for providers without presign (Google Drive, local — client falls back to buffered **`/api/photos/upload`**), or returns a signed PUT URL. **`upload-finalize`** downloads from storage, verifies via HEAD, and delegates to the existing **`uploadPhoto()`** pipeline with an **`alreadyInStorage`** flag — no code duplication for thumbnail generation, EXIF/IPTC, or doc creation. Caveat: EXIF orientation pre-baking is skipped on the direct path (buffer never reaches the backend before the PUT); originals rely on the serve endpoint's per-request baking or browser image-orientation. **`replaceIfExists`** currently forces the buffered path.
- **Video edit UI + poster capture:** **`/admin/videos/[id]/edit`** now matches photo edit — **`MultiLangInput`** for title, **`MultiLangHTMLEditor`** for description, location dropdown, tags/people checkbox lists, `isPublished`. Poster capture uses a hidden **`<video crossorigin="anonymous">`** + `canvas.drawImage` + **`POST /api/videos/:id/poster`**; probe + timeout guards against silent CORS hangs. Requires CORS on the video's read URL — a Cloudflare Worker fronting the storage must set `Access-Control-Allow-Origin`.

### Changed
- **"Editor" role (backend name: Owner) now lands on `/admin` instead of `/owner`:** The entire **`/owner/*`** page tree is deleted; **`hooks.server.ts`** and the residual `/owner` layout redirect legacy URLs to their **`/admin/*`** equivalents. New **`/admin/profile`**, **`/admin/site-settings`**, **`/admin/theme`** mirror the former owner pages (backend **`/api/owner/*`** endpoints unchanged). Sidebar filtered by **`adminOnly`** per item — system pages (users, groups, site-config, backup-restore, audit-logs, marketplace, modules, translations, import-sync, docs) stay admin-only. Backend enforces ownership on **`tags`** / **`people`** / **`locations`** writes: owner can create; only edit/delete items they created. Analytics scoped by **`ownerId`** for owner callers across overview, views, search, tags, and storage endpoints. Frontend hides users/groups cards for non-admin.
- **`BODY_SIZE_LIMIT` default bumped to 500M** in **`env.production.example`** and **`ecosystem.config.js.example`**; **`docs/guides/nginx-openshutter.conf`** **`client_max_body_size`** bumped to 500M (both HTTP + HTTPS blocks). Video uploads bypass this via the direct-to-storage flow, but the buffered fallback still respects it.
- **`AlbumsService.getAlbumData` returns both `photos` and `videos`;** **`Album.videoCount`** field added so admin listings can show the mixed count without a second query.

### Fixed
- **Mobile album grid ran the same large thumbnails as desktop:** **`AlbumGallery`** now switches to smaller thumb sizes on mobile and eager-loads only the first few above-the-fold photos, lazy-loading the rest. Cuts initial payload sharply on constrained connections.
- **Lightbox auto-play timer cancelled itself immediately:** the **`$effect`** that scheduled the next-slide `setTimeout` also depended on **`currentIndex`**, so the moment the timeout fired (and updated `currentIndex`), the effect re-ran and cleared its own pending timer before it could advance. Moved the timer handle out of the reactive dependency chain.
- **Mobile lightbox stacked info/share panel awkwardly:** the panel now stacks below the photo on narrow viewports instead of squeezing into a side column that overlapped the image.
- **Wide photos hid the lightbox nav arrows:** arrows now overlay the photo at a fixed viewport position instead of laying out flush against the image edge.
- **Nav arrows blocked toolbar / info panel interactions:** lowered the arrow z-index below the toolbar and info/share panel so they no longer eat clicks meant for either.
- **Share icons invisible in dark lightbox background:** explicit dark fills instead of `currentColor` inheritance — the icons were rendering black-on-black.
- **Mobile hamburger + share buttons had broken icons:** proper SVG icons and hamburger toggle behavior on mobile.
- **`/admin/site-settings` was reachable by system admins:** the page is owner/editor-scoped; hidden from admin.
- **Owners couldn't list their own contact-form submissions:** the list endpoint now permits owners fetching submissions inside their own owner scope.

### Build
- **`pnpm build:prod` now runs a single Node script on every platform** (**`scripts/build-for-production.mjs`**). The old Windows PowerShell launcher (`scripts/build-for-production.ps1`, invoked with `-ExecutionPolicy Bypass`) and the Unix `build-for-production.sh` are deleted. This dodges Norton's **`IDP.HELU.PSE80`** Behavioral Protection heuristic, which flags the PowerShell invocation pattern that many droppers use. The Node script also runs `pnpm` from inside each package directory instead of `pnpm --filter` from root — filter mode's stdio wrapping raced Vite 8/rolldown writes on Windows and produced `ENOENT: .svelte-kit/output/server/manifest-full.js` in **`vite-plugin-sveltekit-compile`**. Deployment archive is **`openshutter-deployment.tar.gz`** on every platform (was `.zip` on Windows, `.tar.gz` on Unix); README and **`docs/guides/SERVER_DEPLOYMENT.md`** updated accordingly.
- **Reverted `typescript` from `^7.0.2` back to `^6.0.3`** in both backend and frontend. TypeScript 7 (the Corsa/Go rewrite) reshaped its npm package — the classic JS compiler API moved to **`typescript/unstable/sync`** and the default export is a version stub — so `require('typescript')` inside **`@nestjs/cli`** returned no compiler namespace and `nest build` failed with **`tsBinary.getParsedCommandLineOfConfigFile is not a function`**. **`@nestjs/cli`**, **`svelte-check`**, and **`@typescript-eslint`** all still need the TS 5/6 shape; revisit once they consume `typescript/unstable/*`.
- **Dep bumps:** Nest 11.1.28, AWS SDK 3.1084, mongoose 9.7.4, sveltekit 2.69.2, `@sveltejs/vite-plugin-svelte` 7.2, vite 8.1.4, tiptap 3.27.3, marked 18.0.6, typescript-eslint 8.63, `@types/node` 26.1.1.

### Non-goals (v1, still standing)
- No server-side transcoding, poster/thumbnail extraction (FFmpeg not required), or HLS/DASH streaming — browser plays the stored MP4 directly.
- No range-request streaming layer; providers handle `Range` themselves.
- No search on videos, no video-as-album-cover, no video hover-preview.

## [1.3.4] - 2026-07-02

### Fixed
- **Search page crashed with `effect_update_depth_exceeded`:** **`SearchResultsModule`** and **`AdvancedFilterSearch`** declared **`searchTimeout`** as **`$state(null)`**. The effect that reads **`$searchModulesState`** / `filters` also calls **`triggerSearch()`**, which writes **`searchTimeout = setTimeout(...)`** — a synchronous state write inside a reactive effect that already depends on state, so Svelte 5 aborted with `effect_update_depth_exceeded` before the search POST fired (empty Network tab, no results). The timeout handle is not reactive UI data; both files now use a plain `let`.
- **Lightbox info/share panel had no visible gap next to the photo:** **`PhotoLightbox`** used **`ml-4`** (physical `margin-left`) on the info/share side panel. In RTL (Hebrew) the flex row reverses visually, so the physical left margin fell on the viewport-facing side while the image-facing edge collapsed against the photo. Replaced with **`gap-6`** on the parent flex container — direction-agnostic and consistent between LTR and RTL.
- **Album cover fell back to a broken `/api/placeholder/400/300` URL:** **`AlbumLeadingPhotoService.getAlbumCoverImageUrl`** (and the batch variant) returned `/api/placeholder/400/300` as the final fallback when an album had no leading photo and no site logo — but no such endpoint exists, so **`AlbumCard`** rendered a broken `<img>`. Both callers now return `''`, which activates the styled "No cover" placeholder already implemented in every `AlbumCard` variant. Also removed two orphaned frontend `album-leading-photo.ts` copies (dead code, not imported anywhere).

### Changed
- **Photo text search now resolves people, tags, and locations:** **`SearchService.searchPhotos`** used to match **`q`** only against **`title.<lang>`**, **`description.<lang>`**, **`filename`**, and **`originalFilename`**. Typing a person's name returned nothing even though the person had photos (explicit `people: [id]` filter worked). It now runs three lightweight name lookups (people **`firstName`/`lastName`/`fullName`/`nickname`**, tag **`name`**, location **`name`/`address`/`city`/`country`**), collects matching **`_id`**s, and folds **`people`/`tags`/`location`** `$in` clauses into the same `$or` as the existing text-field matches — so text search now finds photos referenced by any of those entities.
- **Album cover falls back through the full descendant tree:** **`AlbumLeadingPhotoService.getAlbumLeadingPhoto`** step 4 used to inline "coverPhotoId → isLeading → first photo" for each direct child only, so an empty grandparent whose direct children were also empty (but whose grandchildren had photos) got the site logo. It now recurses via the same method on each direct child (depth cap **`MAX_DESCENDANT_DEPTH = 10`**) — an empty ancestor picks a random child branch that itself has resolved a photo, at any depth.

> Note: prior work merged since 2026-06-26 (direct CDN URLs across upload/replace/crop/restore, storage **`publicBaseUrl`** + B2 config, page-builder photo module, module-instance pre-fill and share-or-override, `ModulePropsForm` grouped fields + `showIf`, inline featureList editor, album-gallery photo captions, hero `backgroundFullWidth`, admin/photos replace-file preserving metadata, etc.) is not itemized here — see `git log v1.3.3..HEAD` for the full list.

## [1.3.3] - 2026-06-25

### Added
- **Sticky header (per-pack):** **`site_config.template.headerSticky`** + **`headerStickyByPack`** make the site-wide page-builder header `position: sticky; top: 0` via **`.pb-page-header--sticky`**. Toggle on the header section in **Admin → Templates → Header & Footer** per tab.
- **Per-row grid templates for site header/footer:** **`headerRowTemplates(+ByPack)`** / **`footerRowTemplates(+ByPack)`** — per-row CSS `grid-template-columns` (same shorthand as `layoutShell` row templates: `1-3-1`, `auto 1fr auto`, `1fr 2fr 3fr 2fr`). Edited per row in **Admin → Templates → Header & Footer**; forwarded to **`PageBuilderGrid`** as **`rowTemplateColumnsByRow`**.
- **Move cell left / right in grid builder:** **`RowColumnLayoutBuilder`** gained optional **`onMoveCell`** prop with **`←`** / **`→`** buttons on each occupied cell (disabled at row edges). Wired in the header/footer editor for both slots.
- **Named menus (multi-menu site navigation):** **Admin → Site config → Navigation** now lists reusable menus stored on **`template.menuInstances`** — create by name, edit items (label/labelKey, href, type link/login/logout, showWhen, roles, external), orientation, auth-buttons toggle, active-page highlight, separator, and optional container/item/active CSS classes. Legacy single-menu editor remains as a fallback (`template.headerConfig.menu`) with a one-click "Copy legacy menu into a new named menu" action. The **Menu module** in the header/footer chrome admin and CMS page builder gets a **"Menu to render"** dropdown (`instanceRef`) populated from these names; per-placement props (e.g. `orientation`) override the named menu's own settings. Shared `MenuItemsListEditor` component drives both editors. The buried per-Menu-module instance editor under **Admin → Pages** is replaced with the same picker.
- **Google Drive folder tree (async):** **`POST /api/admin/storage/:providerId/tree/start`** and **`GET .../tree/status/:jobId`** run a **`storage-tree-scan`** background job so large Drive scans do not block behind gateway timeouts. Scan skips image **variant** subfolders and uses **preview mode** (capped file names, counts for busy folders). SvelteKit proxies **`tree/start`** and **`tree/status`**. Admin **View Tree** polls every ~2s with live progress; loading clears when the job completes. Documented in **`docs/guides/STORAGE.md`**, **`GOOGLE_DRIVE.md`**, **`SERVER_DEPLOYMENT.md`**, **`MANUAL_TEST_DEDICATED_STORAGE.md`** (Scenario E).

### Changed
- **Header/footer admin — "Override default" now copies the default chrome:** Clicking **Override default** on a pack tab in **Admin → Templates → Header & Footer** seeds the pack with a cloned copy of the default modules / sticky / row-templates instead of an empty grid, so authors start from the working header they already see. Revert-to-inherit clears the matching per-pack sticky + row-template entries (previously they lingered).
- **Admin sidebar — Site group order:** **Site config** is now the first item in the **Site** group (was after Templates / Theme layout / Pages).
- **Admin albums tree:** Recursive accordion when manual reorder is off; **`AdminAlbumTreeRow`** extraction; expand/collapse and DnD interaction fixes.
- **Admin albums / photos loading:** Loading states on albums list tree and album photo grid; upload page feedback.
- **Admin storage restore / import-sync:** Expanded restore preview and async photo-scan status polling.

### Fixed
- **Sticky header didn't actually stick:** **`BodyTemplateWrapper`**'s `<main>` used **`overflow-x-hidden`**, which establishes a scroll container (per CSS spec, hidden on one axis implies a scrolling context) and swallows page scroll from sticky descendants. Switched to **`overflow-x-clip`** — still clips horizontal overflow but does not create a scroll container, so **`position: sticky`** on **`.pb-page-header`** works.
- **Admin → Pages — edit buttons did nothing after closing a dialog:** Cancel buttons on Create / Edit / Delete dialogs wrote local state directly (`showEditDialog = false`) and left the `dialogs.show*` store stuck at `true`. The next **`dialogs.openEdit()`** called **`set(true)`** on an already-`true` store; Svelte's **`safe_not_equal`** skipped the subscriber on a same-value set, so the local **`showEditDialog`** stayed `false` and the dialog never reopened. All three Cancel buttons now call **`dialogs.closeAll()`** so the store and local mirror stay in sync.
- **Header/footer chrome admin — edit and remove targeted the wrong rows:** Modules loaded from the backend have no local `_id` (it's stripped on serialize). `cloneModules` preserved the `undefined`, and the edit dialog's `m._id === module._id` match plus the row remover's `m._id !== moduleId` filter both treated every undefined-id module as the same one — editing any single Menu placement re-typed every other entry to `menu`, and removing a single cell wiped the list. `cloneModules` now mints a stable local id when one is missing (preserving any existing `_id`, so dirty-check baselines still align). `frontend/src/routes/admin/templates/header-footer/+page.svelte`.
- **Admin Google Drive View Tree HTTP 502:** Replaced synchronous tree fetch with async job + polling (see **Added** above).
- **Admin album tree accordion:** Chevron expand/collapse and row interaction when not in manual-sort mode.
- **Admin photo thumbnails (local storage):** **`photoUrl`** and storage serve proxy path encoding for grid thumbnails on **`/admin/albums`**.
- **`StorageTreeItem`:** Fixed broken **`node`** binding from invalid destructuring so trees render after load.

### Changed
- **Svelte 5 runes migration (frontend):** Bulk conversion of visitor and admin `.svelte` files from `export let` / `$:` to `$props()`, `$state`, `$derived`, and `$effect`. Admin list routes increasingly use **`+page.server.ts`** preload plus **`routePageData()`** or **`$derived(data.*)`** instead of client-only fetch loops.
- **Admin navigation:** Sidebar links use **`data-sveltekit-reload`**; **`hooks.client.ts`** and **`adminNavigate()`** force full navigation when client routing leaves stale admin content.
- **Admin storage UI:** **Amazon S3** and **Backblaze B2** use structured forms (same pattern as Wasabi) instead of JSON textareas on `/admin/storage`.
- **Admin UI — Manage templates polish:** Theme cards use **`btn-sm`** Skeleton presets (**`adminBtnSm*`**), **`adminBadgePrimary`** / **`adminBadgeCaution`** instead of raw green/amber fills, Cerberus **labels/inputs/selects** in modals, **primary** spinner token, and **`adminBtnDanger`** on delete confirm. Shared fragments live in **`admin-cerberus.ts`** (`adminBtnSmSecondary`, `adminBtnSmPrimary`, `adminBtnSmDanger`, badges).
- **Admin UI Phase 6 (Wave 5):** **Audit logs** use **`adminToast`** for load/export outcomes, **`admin-cerberus`** for apply/clear/export/pagination, and a retry panel instead of a red error strip. **Contact submissions** use **`adminToast`** on load failure, Cerberus for search/pagination, **`adminInputSmClass`**, and new **en/he** copy. **UI docs** (`/admin/docs/ui`) use primary **`color-mix`** for the selected sidebar entry. **Google Drive OAuth setup** uses **`adminToast`**, **`logger`** instead of **`console.error`**, and Cerberus for storage links / close; **`postMessage`** types and payloads are unchanged.
- **Admin UI Phase 6 (Wave 4):** **Templates** list uses **`adminToast`** for create/duplicate/apply/delete/preview feedback and **`admin-cerberus`** for modal and primary actions. **Template customize** drops **`NotificationDialog`** and inline banners in favor of **`adminToast`**; save/back use Cerberus; **Active** uses primary **`color-mix`**. **Theme overrides** routes save/load/reset messages through **`adminToast`**, uses Cerberus for main save and layout-editor primary actions, and uses primary **`color-mix`** for preview modal device/page selection. **Theme & layout** (component visibility) uses **`adminToast`** and Cerberus for save/reset.
- **Admin UI Phase 6 (Wave 3):** **Pages** builder routes composable and inline success text through **`adminToast`** and replaces raw primary buttons with **`admin-cerberus`** (including **`PageFilters`** add-page CTA). **Tags**, **people**, and **groups** mirror locations-style composable **`message`** → toast and Cerberus primaries. **Blog categories** list and **blog articles** list use the same patterns; **blog article/category** create and edit forms use **`adminToast`** instead of green/red strips and Cerberus for submit and tag-add controls. **Blog workspace** hub links use Cerberus-styled primary anchors.
- **Admin UI Phase 6 (Wave 2):** Import/sync, backup/restore, and translations use **`adminToast`** for transient feedback (with **`info`** where path hints are non-errors) and **`admin-cerberus`** for primary actions. **Locations** routes composable success **`message`** through **`adminToast`** while keeping inline **`error`** for validation. **Analytics** export uses Cerberus primary classes. **Marketplace** approval/pending badges use theme **`color-mix`** instead of raw Tailwind greens/ambers.
- **Admin UI Phase 6 (Wave 1):** Dashboard, albums list/detail/edit, users, site-config, and storage shells use **`admin-cerberus`** and/or **`adminToast`** per roadmap. **Album detail** uses **`adminToast`** for batch successes; bulk dialogs use Cerberus buttons. **Album edit** drops **`NotificationDialog`** in favor of **`adminToast`**. **Site config** is toast-first for save/upload/test email; top **`message`** banner is errors-only. **Photo upload** adds batch-completion toasts, removes **`AlertModal`** for validation, uses Cerberus for mode tabs and footer actions, and restyles upload reports without raw **`green-50` / `yellow-50`**. **Photo edit** replaces the page **`Toast`** with **`adminToast`** for operations and uses Cerberus for primary/secondary controls.

### Fixed
- **Homepage endless “Loading galleries…”:** **`Hero/Layout.svelte`** `$effect` no longer increments a reactive `galleryFetchGen` on every run (stale-fetch token is a plain `let`). **`AlbumGallery/Layout.svelte`** uses a stable **`albumsReloadKey`** instead of a broken `albumSource !== lastAlbumSource` check for `albumSource: 'current'`.
- **Admin templates page crash:** **`ThemePackPreviewThumb.svelte`** — fixed `$props()` destructuring (`packId: string` → `{ packId }`). Same pattern in **`PageDisplay.svelte`** (`alias`).
- **Admin toast (success) looked empty:** `AdminToastRegion` applied enter opacity on `Toast.Message`, but Zag’s `data-state` is on the **`Toast` root**, so the message stayed at **opacity 0**. Removed that animation from the message card and aligned the title with **`dark:text-(--base-font-color-dark)`** for admin dark mode.
- **Admin `/admin/storage` on Node deployments:** SvelteKit **`frontend/src/routes/api/admin/storage/**`** proxies **`GET/PUT /api/admin/storage...`**, **`POST .../test`**, and **`GET .../tree`** to Nest with forwarded auth cookies (replacing missing routes that returned HTML/404 in production). **`OwnerStorageView`** used from **`/admin/storage`** with **`isSiteAdmin`**: per-provider enable/disable, structured forms for major providers (GDrive, Local, Wasabi, S3, Backblaze), and Google Drive tree errors surfaced from the API. Vite dev **`server.proxy.bypass`** routes **`/api/admin/storage`** to SvelteKit. Documented in **`docs/guides/STORAGE.md`** and **`README.md`**.
- **Photo crop — face rectangles after crop:** **`POST /api/admin/photos/:id/crop`** now translates stored **`faceRecognition.faces[].box`** (and **`landmarks`**) into the cropped image's coordinate system instead of leaving them in the original image's frame. Faces fully outside the crop area are dropped; partial overlaps are clipped and only kept when at least 25% of the original face area survives the crop. Descriptors and **`matchedPersonId`** are preserved so existing person assignments survive the edit. The first-crop backup also snapshots the current **`faceRecognition`** into a new **`originalBackupFaceRecognition`** field, and **`POST /api/admin/photos/:id/restore-original`** restores it (and clears the snapshot) so face boxes match the restored file.
- **Photo edit — face detection loop / stale overlays:** Admin and owner photo edit pages only show the full-page loading spinner when **`loading && !photo`**, so background reloads no longer unmount **`FaceDetectionViewer`** (which reset rotation re-detect state and re-triggered detection). **`FaceDetectionViewer`** always syncs **`detectedFaces`** into local **`faces`** (including when empty), redraws the overlay canvas when **`faces`** is empty so rectangles disappear after removal, avoids overlapping auto-detect runs with **`isDetecting`**, and skips success toasts for automatic rotation re-detect (manual **Detect faces** still shows feedback). Removed **`scrollIntoView`** to the face-matching section after face reload so the viewport no longer jumps when a toast appears.
- **Photo edit — remove last face rectangle:** After **`POST /api/admin/face-recognition/remove-face`**, the canvas clears without a full page refresh (prop sync + optimistic local update).

### Changed
- **Display rotation:** **`POST /api/admin/photos/:id/rotate`** now **accumulates** **`angle`** with the stored **`rotation`** (normalized to **0 / 90 / 180 / -90**); **`rotation`** is **`$unset`** when the result is **0** so repeated **180°** toggles back to the native orientation. **`GET /api/admin/photos/:id`** and rotate responses set **`canRestoreOriginal`** when either **`originalBackupPath`** exists **or** a non-zero **`rotation`** is set. **`POST /api/admin/photos/:id/restore-original`** clears display **`rotation`** when restoring from file backup; if there is no file backup but **`rotation`** is set, restore clears **`rotation`** only (rotation-only undo).
- **Admin/owner photo edit notifications:** Replaced modal **`NotificationDialog`** with **`Toast`** for edit actions (save, rotate, crop, restore, face detect/remove/errors) so messages do not block the page.
- **Photo cropper UI (`PhotoCropper.svelte`):** Responsive canvas height, flex layout for controls (no overlap), pan when zoomed, and zoom anchored to cursor for easier editing.

### Added
- **Admin UI Phase 5 (platform):** [`frontend/src/lib/admin/README.md`](frontend/src/lib/admin/README.md) index; [`ADMIN_INTERACTION_PATTERNS.md`](frontend/src/lib/admin/ADMIN_INTERACTION_PATTERNS.md) (forms, toasts, confirms, drawers, `AdminSortableList`, ESLint/PR checklist); [`ADMIN_TOAST_CONFIRM_AUDIT.md`](frontend/src/lib/admin/ADMIN_TOAST_CONFIRM_AUDIT.md) route snapshot; [`form-errors.ts`](frontend/src/lib/admin/form-errors.ts); [`AdminSortableList.svelte`](frontend/src/lib/components/admin/AdminSortableList.svelte); **ESLint** warns on `confirm`/`alert` in admin scripts (`frontend/eslint.config.js`); [`.github/ADMIN_UI_PR_CHECKLIST.md`](.github/ADMIN_UI_PR_CHECKLIST.md) + PR template item. Roadmap checklist **A** in [`docs/archive/development/ADMIN_UI_ROADMAP.md`](docs/archive/development/ADMIN_UI_ROADMAP.md).
- **`POST /api/admin/face-recognition/remove-face`** — removes a stored face by **`faceIndex`**; drops the person from **`photo.people`** when that face was the only reference on the photo. Admin/owner photo edit UI: select a face, **Remove face** or **Delete** / **Backspace** (when not typing in a field).
- **`frontend/src/lib/components/Toast.svelte`** — bottom-centered non-blocking toast (default **5s** auto-dismiss, optional dismiss control) for admin/owner photo edit feedback.
- **Album gallery (page builder):** On **`albumSource: current`**, photo lists paginate (**100** photos per fetch) with a **Load more photos** button; the old **`maxItems`** slice no longer hides photos beyond the module **`limit`** on album pages. Listing grids (`root` / `featured` / `selected`) keep a higher cap (**500**). See **`docs/development/PAGE_BUILDER_MODULES.md`**.
- **Docs:** [`docs/archive/development/NEXT_STEPS.md`](docs/archive/development/NEXT_STEPS.md) — post–engineering-quality merge priorities (CI, roadmap links, optional hygiene). [`ENGINEERING_QUALITY_TASKS.md`](docs/archive/development/ENGINEERING_QUALITY_TASKS.md) updated to reflect merge to `main`; [`docs/index.md`](docs/index.md) links the new doc.
- **Search tag-filter analytics:** `GET /api/admin/analytics/search` returns **`tagFilterStats`** (searches using tag filters, share of searches, zero-result counts, top tags in filters with resolved names). CSV export (`type=search`) includes tag-filter sections. **`metadata.ownerScopeId`** on `analytics_events` search rows for owner-site / v1 host context. **Owner:** `GET /api/owner/analytics/search-tag-filters`, UI **`/owner/analytics`**, dashboard card on **`/owner`**, SvelteKit **`/api/owner/analytics/search-tag-filters`**. Documented in **`docs/archive/development/design/ADVANCED_ANALYTICS_DESIGN.md`** and **`docs/guides/owner-dashboard.md`**. **`AlbumAccessContext`** documents optional **`ownerSiteId`**.
- **AI providers health API:** Admin-only endpoint **`GET /api/admin/ai/providers/health`** reports configured provider, auto fallback order, active provider, and per-provider availability/reason for **`google-vision`**, **`clip`**, and **`local`**.
- **Analytics visibility for AI health:** Admin Analytics overview now includes an **AI Providers Health** panel with active provider status and a manual refresh action.
- **Vendored BTAG core (TypeScript):** Added local STAG-style core at **`backend/src/services/stag/btag-core.ts`** (CLIP/ResNet tagging + XMP generation) so no private npm registry package is required.
- **XMP sidecar generation on apply-tags:** Applying tags now writes/updates local photo sidecars (`<image>.xmp`) with **`dc:subject`** and **`lr:hierarchicalSubject`** (`st|` prefix by default, configurable via **`STAG_XMP_PREFIX`**).
- **Collaboration visibility:** **Admin → Site config → Sharing** exposes a matrix (**comments** / **tasks** / **activity** × **visitors** / **signed-in users**), stored as **`features.collaboration`**. Legacy **`enableComments: false`** without `collaboration` still turns all off. Album owners/admins always see collaboration blocks for moderation. APIs and public album templates respect the same flags.
- **Collaboration (Phase 4 Stage 3 — extended):** Threaded replies (one level), `@mentions` with **in-app notifications** and email when configured, **comment reporting**, **per-photo comments** in **`PhotoLightbox`** (via **`albumCollaboration`** prop), **`AlbumCollaborationPanel`** (activity feed, tasks with optional approval, album comments), **`GET/PATCH`** notification APIs and **`/notifications`** page, header **Notifications** link with unread badge, **`comments:read` / `comments:write`** on API keys and **v1** album comments. **`docs/COLLABORATION_PHASE4_STAGE3.md`** and **`PHASE_4_WORKFLOW.md`** §3 updated.
- **Album comments (Phase 4 Stage 3 MVP):** New **`album_comments`** collection and **`CommentsModule`**: **`GET/POST /api/comments/album/:albumId`**, **`PATCH /api/comments/:id`** (`hidden`). Permissions mirror **album view** for read/post; **admin** or **album creator** moderates. Public album templates include collaboration UI; i18n **en/he**. SvelteKit **`/api/comments/**`** proxies. **`GET /albums/.../data`** serialized album includes **`createdBy`** for UI moderation.
- **`backendPatch`** in **`frontend/src/lib/utils/backend-api.ts`** for SvelteKit API routes.
- **Integration marketplace (Phase 4 Stage 2):** Public **`GET /api/marketplace`** supports **`limit`** (default 100, max 200) and **`offset`**. Listing detail page shows **screenshots** when present. **Admin → Marketplace** can **edit tags** (comma-separated) per listing.

### Changed
- **Google Drive — OAuth visible scope:** Authorization URLs now request **`https://www.googleapis.com/auth/drive`** (was `drive.file`) so uploads work in normal My Drive folders; consent screen scopes may need updating, then **renew token**. Owner and admin auth URL generation updated (`OwnerStorageView`, `storage-admin.controller`).
- **Google Drive — upload errors:** Service-account **`storageQuotaExceeded`** responses surface a clear message (personal My Drive vs **Shared drive** / OAuth); generic 403 text no longer masks this. **`docs/guides/STORAGE.md`**, **`docs/guides/GOOGLE_DRIVE.md`**, **`SERVER_DEPLOYMENT.md`** updated.
- **Photo upload proxy:** SvelteKit **`/api/photos/upload`** forwards Nest **`message`** before generic **`error: Bad Request`** so failures show the real backend text.
- **Shared UI components:** Site-facing chrome controls (`Menu`, `LanguageSelector`, `ThemeToggle`, `TemplateSelector`) live under **`frontend/src/lib/page-builder/primitives/<name>/`** with a **README per component**. Imports use **`$pageBuilder/primitives/...`** (`$pageBuilder` alias in **`frontend/svelte.config.js`**). Deprecated import paths are blocked by ESLint. **Admin →** **UI components** / **`/admin/docs/ui`** render Markdown from **`primitives/`** and **`modules/`**, including a **“two layers”** intro (`_visitor-ui-layers.md`).
- **Album gallery / packs:** Shared **`AlbumGallery`** layouts (card variants, justified rows, **`albumsGrid`** integration) and pack **Home/Gallery** shells lean on page-builder modules; Noir **`_albumsGrid.scss`** and duplicate pack **AlbumList/AlbumCard** components removed in favor of the shared module. **`siteConfig.template`** gains optional **`albumCard`** / **`photoCard`** theme keys for grid presets.
- **Noir visitor header:** Fixed **`n-header`** no longer covers the first page-builder content row; **`_header.scss`** reserves space on **`.pb-page`** via **`--noir-fixed-header-reserve`** (see **`docs/development/TEMPLATING.md`**).
- **Documentation:** Consolidated visitor templating into **[`docs/development/TEMPLATING.md`](docs/development/TEMPLATING.md)** (requirements, page builder/theming, tasks checklist, §8 pack appendix) and page-builder module authoring into **[`docs/development/PAGE_BUILDER_MODULES.md`](docs/development/PAGE_BUILDER_MODULES.md)**. Earlier splits (`TEMPLATING_REQUIREMENTS.md`, `TEMPLATING_TASKS.md`, `UI_COMPONENT_MODULES.md`, `MODULE_URL_PARAMS.md`) were later removed. **2026-04:** Operator templating is **[`docs/guides/TEMPLATING_USER_GUIDE.md`](docs/guides/TEMPLATING_USER_GUIDE.md)**; dev spec **[`docs/development/TEMPLATING.md`](docs/development/TEMPLATING.md)** now includes maintainer quick reference plus tokens/SCSS (former `THEMING.md` / `TEMPLATE_STYLES.md` / `TEMPLATING_SYSTEM.md`).
- **Templating polish (branch `chore/templating-polish`):** Public layout shell **`.os-shell-container`** uses **logical** horizontal margin/padding for RTL. **`frontend/src/lib/template-packs/registry.test.ts`** covers built-in pack ids and fallback. Polish sprint and Milestone 3 wording for About/Page Builder vs pack shells live under **`TEMPLATING.md`** Part III.
- **Templating — light/dark:** `dark:` Tailwind classes on **minimal**, **default**, and **elegant** template **Album**, **Gallery**, **Search**, **AlbumList**/**AlbumCard** (minimal), and related copy — surfaces, cards, loaders, and prose blocks read correctly when the theme toggle selects dark mode.
- **Templating — full-bleed dark mode:** Page canvas backgrounds live on **`<main>`** in **`BodyTemplateWrapper`** (`w-full` + per-pack colors); template route roots inside **`.os-shell-container`** no longer set their own `min-h-screen` **background** (those only painted the max-width column). **Elegant** shell uses a full-width gradient on `<main>`; **minimal** uses **`dark:bg-neutral-950`** on `<main>` to match the former inner fill.
- **ThemeColorApplier:** Custom **`template.customColors.background`** no longer applies **`background-color` with `!important` on `<main>`** (only on **`body`**). The previous rule overrode pack **`BodyTemplateWrapper`** backgrounds for default/minimal/elegant; **modern** still looked correct because its shell uses a **gradient** (`background-image`), not only `background-color`.
- **Templating — RTL:** Pack **Header**/**Hero**/**AlbumCard**/**AlbumList** and **Gallery**/**Album** share blocks use **`ms-*`/`me-*`** and **`text-start`/`text-end`** instead of physical **left/right** margin and alignment classes for RTL-friendly layout.
- **Documentation:** Folder layout — **`docs/guides/`** (install & operations), **`docs/development/`** (PRD, templating, page builder), **`docs/archive/development/`** (phase workflows, roadmaps, **`design/`** specs). Earlier file merges (white-label, photo upload, theming, templating §8, etc.) unchanged in substance. See **`docs/index.md`**.
- **AI provider orchestration:** `auto` now resolves providers in order **`google-vision` → `clip` → `local`** (when not explicitly pinned), with better health diagnostics and operator-facing reasons.
- **Google Vision quality:** Suggestion extraction now fuses multiple Vision signals (labels/objects/landmarks/web entities), then normalizes, de-duplicates, and re-ranks for better relevance.
- **Clip provider implementation:** `clip` now uses the vendored BTAG core and DB-backed candidate labels, with fallback labels when needed.
- **Tag optimization (Phase 4 Stage 4):** Implemented slices A-D end-to-end. Added dismissed suggestion feedback capture (close + per-row dismiss, debounced), photo-level related-tags API with fallback co-occurrence, admin feedback stats endpoint and Tags-page signals panel, and optional feedback-based tag search boost behind `features.enableTagFeedbackSearchBoost` (default off) with Site Config toggle.
- **Admin i18n coverage:** Localized remaining **Site configuration** sections and controls in **en/he** (Languages, Branding, SEO, Contact, Navigation, EXIF, IPTC/XMP, storage status badges), including tab labels such as **`admin.contactTitle`** and common state keys like **`admin.enabled`**.
- **Welcome email templates:** **`welcomeEmail.subject`** and **`welcomeEmail.body`** now support **multi-language values** end-to-end. Admin form uses multilingual editors, legacy string values are normalized to `{ en: ... }`, and sending resolves templates by user preferred language with fallback.
- **Docs:** Phase 4 **Stages 1–3** status in **`PHASE_4_WORKFLOW.md`**, **`SYSTEM_PRD.md`**, **`README.md`**, **`docs/index.md`**, **`COLLABORATION_PHASE4_STAGE3.md`**, **`MARKETPLACE_EXPANSION_PHASE4.md`**, **`WHITE_LABEL_DESIGN.md`**. White-label SEO/sitemap and storage polish remain **deferred (low priority)** in the workflow.
- **Frontend database access**: The SvelteKit app no longer opens MongoDB or registers Mongoose models. Persistence and queries go through the NestJS backend API only. `frontend/src/lib/mongodb.ts` exports `connectToDatabase` / `connectMongoose` stubs that throw with a clear message. Narrow collection helpers (`legacy-mongo-audit.ts`, `legacy-mongo-storage-config.ts`) remain for typed legacy call sites; shared domain types live under `frontend/src/lib/types` and `frontend/src/types`.
- **Admin → Users (owners)**: Per-provider JSON for dedicated storage is no longer edited inline on the user form; owners configure credentials on **Owner → Storage**. Copy and i18n updated accordingly.

### Fixed
- **`AlbumGalleryModule`:** Declared missing **`albumCard`** / **`photoCard`** props so the reactive `config` merge no longer throws **`ReferenceError`** on album routes.
- **AI suggestions apply flow:** Fixed Tag Suggestions modal payload handling so **Apply** reliably sends selected suggestions to backend.
- **AI suggestions empty-state regressions:** Removed frontend hardcoded high `minConfidence` override and applied provider-specific defaults (lower threshold for CLIP), preventing valid CLIP results from being filtered out.
- **Build compatibility for new STAG core:** Fixed TypeScript 6 compatibility issues in vendored STAG files (transformers typings, `replaceAll`, strict typing) and Windows build cleanup robustness.
- **Local AI tagging on Node.js 23+:** `@tensorflow/tfjs-node` failed loading MobileNet with `util.isNullOrUndefined is not a function` because Node removed those helpers. Apply a small `util` polyfill before loading tfjs-node (`tfjs-node-util-polyfill.ts`). Documented in `docs/AI_TAGGING_DESIGN.md`.
- **Elegant theme – album load more**: Album page now shows a “Load more” button for large albums; pagination (first 50 photos, then load next page) was previously missing in the elegant template.
- **Owner dashboard – storage card**: The **Storage management** card on `/owner` now appears when **Use dedicated per-owner storage** is enabled, even if the owner’s profile still uses the main site storage connection (`useAdminConfig`).

### Added
- **Admin owner UX:** Creating a user with role **Editor (owner)** opens the **edit** dialog immediately so admins can add **custom domains** without searching the user list. Owner Domains section gains a **DNS/TLS** `<details>` checklist, full **i18n** (en/he), and clearer copy. **Dedicated storage** checkbox shows a short **next steps** note for `/owner/storage`.
- **White-label public assets (Phase 4 Stage 1):** Optional **`whiteLabel.logo`** and **`whiteLabel.favicon`** in site config; public headers, page-builder Logo module, and tab icon use them with fallback to global **`logo`** / **`favicon`**. Admin Branding tab: URL fields + upload. Helpers **`publicSiteLogo`** / **`publicSiteFavicon`** stores and **`getPublicLogo` / `getPublicFavicon`**. Root **`LICENSE`** (MIT, matches **`package.json`**). **`docs/PHASE_4_WORKFLOW.md`** §1.x expanded (licensing, upgrades, overrides).
- **Owner-domain SEO (Phase 4 Stage 1):** Root layout emits **`<link rel="canonical">`** and **`og:url`** from the current request URL (correct host for custom domains); **`noindex, nofollow`** on **`/admin`** and **`/owner`**. Helpers in **`frontend/src/lib/utils/canonical-url.ts`**.
- **White-label (Phase 4 Stage 1):** Optional **`whiteLabel.productName`** (`MultiLangText`) in site config for display name in UI/emails when it differs from public site title; Admin → Site config (Branding) multi-language field; backend **`productDisplayNameFromSiteConfig`** for welcome email **`{{siteTitle}}`**. New **`docs/WHITE_LABEL_DEPLOY.md`** runbook; **`docs/PHASE_4_WORKFLOW.md`** §1.2.6 storage paragraph refreshed (dedicated owner storage vs future polish).
- **Owner-domain scoping for pages and blog (Phase 4)**: On custom owner hosts, public **pages** (`GET /api/pages/:slug`, `GET /api/v1/pages`) are limited to the owner’s `createdBy`; public **blog** list and article-by-slug (`GET /api/blog`, `GET /api/blog/:slug`, `GET /api/v1/blog`) are limited to that owner’s `authorId`. Shared helper `ownerSiteUserIdFromRequest`; `BlogModule` and `V1BlogController`; frontend routes `/api/blog` and `/api/blog/[slug]`. Documented in `docs/WHITE_LABEL_DESIGN.md` and `docs/API_MARKETPLACE.md`.
- **Dedicated per-owner storage**: Admins can enable **Use dedicated per-owner storage** per owner (Admin → Users) and restrict **Allowed Storage Providers**. Owners with this flag manage per-provider credentials on `/owner/storage` (stored separately from the shared profile `storageConfig`). Backend uses owner storage context for uploads, serving, and related flows where applicable; includes APIs and SvelteKit proxies for dedicated config.
- **Playwright E2E**: `e2e/dedicated-storage.spec.ts` exercises admin toggle, owner dashboard card, and `/owner/storage` (dedicated banner vs site-admin panel). Run with `pnpm test:e2e` after `pnpm exec playwright install chromium` and `E2E_ADMIN_*` / `E2E_OWNER_*` env vars. See `e2e/README.md`.
- **Docs**: `docs/MANUAL_TEST_DEDICATED_STORAGE.md` (manual QA checklist); `docs/STORAGE.md` section on dedicated storage; doc index links updated.
- **Phase 3 complete**: All Phase 3 stages implemented (Migration, AI tagging, Advanced analytics, API marketplace, Smart tag suggestions & search optimization). See `docs/archive/development/PHASE_3_WORKFLOW.md`.
- **Smart Tag Suggestions & Tag-Based Search Optimization (Phase 3 Stage 6)** ✅
  - **Context-based tag suggestions**: Suggest tags based on similar photos, IPTC/XMP keywords, location, and tag co-occurrence patterns
  - **API endpoint**: `GET /api/admin/photos/:id/suggest-tags-from-context` with optional `maxSuggestions` and `sources` query parameters
  - **TagSuggestionsService**: Backend service implementing four suggestion sources:
    - Similar photos analysis (same album, location, EXIF metadata)
    - IPTC/XMP keyword extraction and matching (exact and fuzzy)
    - Location-based tag suggestions from photos at the same location
    - Tag co-occurrence pattern analysis
  - **Frontend integration**: "Suggest from Context" button in photo edit page alongside AI suggestions
  - **Enhanced TagSuggestionsModal**: Displays source information (similar, IPTC, location, co-occurrence) and reasons for each suggestion
  - **Search optimization**: 
    - Added compound indexes for tag queries: `{ tags: 1, albumId: 1, isPublished: 1 }`, `{ tags: 1, location: 1, isPublished: 1 }`, `{ tags: 1, 'exif.dateTime': 1, isPublished: 1 }`
    - Relevance scoring for tag-based queries with bonuses for album/location matches
    - Improved query performance and result relevance
  - Design documented in `docs/SMART_TAG_SUGGESTIONS_DESIGN.md`
- **AI-powered photo tagging (Phase 3 Stage 2)** ✅
  - Single-photo and bulk tag suggestions via `POST /api/admin/photos/:id/suggest-tags`, `POST /api/admin/photos/bulk-suggest-tags`, `GET /api/admin/photos/bulk-suggest-tags/:jobId`, `POST /api/admin/photos/:id/apply-tags`
  - Supports **local storage** (file path) and **Google Drive** (download to temp file, process, then cleanup)
  - **Local AI provider**: Full TensorFlow.js implementation with MobileNet v2 model for on-device image classification
    - Uses `@tensorflow-models/mobilenet` package with ImageNet class names (1000 classes)
    - Model loads on first use and is cached for subsequent requests
    - Image preprocessing with Sharp (resize to 224x224, RGB conversion)
    - Returns tag suggestions with confidence scores and class names
  - Tag mapping to existing tags (exact/fuzzy); optional create-new-tags on apply
  - Photo edit page: "Suggest Tags" button and modal; apply selected suggestions
  - Design and storage behaviour documented in `docs/AI_TAGGING_DESIGN.md`
- **Sentry error tracking integration**
  - Frontend logger automatically sends errors to Sentry when configured
  - Optional integration - works even if Sentry is not initialized
  - Captures both Error objects and error messages with context
  - Added `@sentry/sveltekit` dependency for error tracking
- **Advanced Analytics (Phase 3 Stage 3)** ✅
  - **View tracking**: Automatic tracking of photo and album views with privacy protection (hashed IPs, anonymized user agents)
  - **Search analytics**: Track search queries, result counts, and search patterns
  - **Analytics API endpoints**:
    - `GET /api/admin/analytics/overview` - Overview statistics
    - `GET /api/admin/analytics/views` - Views analytics with time series data
    - `GET /api/admin/analytics/search` - Search analytics and popular queries
    - `GET /api/admin/analytics/tags` - Tag usage trends over time
    - `GET /api/admin/analytics/storage` - Storage breakdown by provider and album
    - `GET /api/admin/analytics/export` - CSV/JSON export functionality
  - **Enhanced analytics dashboard**:
    - Tabbed interface (Overview, Views, Search, Tags, Storage)
    - Interactive charts using Chart.js (line, bar, pie charts)
    - Date range filtering and period selection (daily/weekly/monthly)
    - CSV export for all analytics types
    - Time series visualizations for trends
  - **Event logging**: Lightweight `analytics_events` collection for tracking views and searches
  - Design documented in `docs/ADVANCED_ANALYTICS_DESIGN.md`
- **Backend URL env split**: `EMAIL_BASE_URL` for email links (welcome emails) and `GOOGLE_OAUTH_CALLBACK_BASE_URL` for Google Drive OAuth callback; both optional, fall back to `FRONTEND_URL`
- **Theme Select module**: New page-builder module so end users can switch among site themes (Minimal, Modern, Elegant). Available in header and footer in Theme Builder → Pages → Page structure → Layout grid (“Theme Select” in the module dropdown). Uses the same logic as the header template selector: admins update site config; other users’ choice is stored in `localStorage` and applied on reload.
- **Default font variable definitions**: All font types (heading, body, links, lists, form inputs, form labels) are now defined in `:root` in `globals.css` with defaults; Theme Builder overrides still apply via `#theme-custom-colors`. Header area uses the heading font. Multi-word font family names from Theme Builder are quoted in CSS so they apply correctly.

### Changed
- **Light/dark mode**: Tailwind v4 `@custom-variant dark` uses the `.dark` class so the theme toggle updates the view. Body, header, footer, PageRenderer, RichText, and all template headers/footers (default, minimal, modern, elegant) use `dark:` variants. All page-builder modules (AlbumGallery, Cta, FeatureGrid, Hero, SocialMedia, AuthButtons, UserGreeting, SiteTitle, RichText) and shared UI primitives under **`page-builder/primitives`** (menu, language selector, template selector, theme toggle) support dark mode.
- **Theme selection persistence**: When an admin changes the active theme via Theme Select (or header template selector), the frontend now sends both `frontendTemplate` and `activeTemplate` so the selected theme persists after reload (the store reads `frontendTemplate` first).
- **Theme Select in layout grid**: “Theme Select” is included in the header and footer module allowlists on the template overrides page so it appears in “Choose module…” when assigning modules to the layout grid.

## [1.3.0] - 2026-05-05

### Fixed
- **Migration import replace semantics (templates/pages):** `configMode=replace` now fully replaces imported pages and page modules (instead of merge-like upserts), and template merge rules now treat `layoutShellInstances` and `menuInstances` as replace-whole keys to prevent stale instances after import/apply.
- **Templates/pages migration bundle completeness:** Export/import packages now include the `themes` collection (`themes.json`) so non-active template headers/layouts are preserved across environments; preview/result metadata now includes theme counts/imported themes.
- **Layout shell runtime fallback:** `LayoutShellModule` now resolves presets by merging `layoutPresets` with `layoutShellInstances` (instances override presets), so an empty `layoutShellInstances` object no longer hides valid presets like `atelier_header`.
- **Admin page duplication on deployed server:** Added missing SvelteKit API proxy `POST /api/admin/pages/:id/duplicate` to forward to backend and avoid 404 “resource not found” errors in production deployments.
- **Search filters in admin/owner contexts:** `SearchFilter` now loads filter options with admin-first endpoint fallback (`/api/admin/{tags,people,locations}` then public APIs), and supports multiple payload shapes (`data` / `items` / `results` / array), preventing empty filter lists in the popup.
- **Search filter chip labels:** Active tag chips now resolve multilingual names instead of rendering raw objects (`[object Object]`) or unresolved IDs when data is available; filter options auto-load when active filters exist so labels resolve without opening the popup first.
- **Photo edit location selection + save validation:** Admin and owner photo edit pages update `formData` immutably for location changes so first selection renders immediately; location admin save now omits coordinates unless both latitude and longitude are valid finite numbers, avoiding validation errors when fields are empty.

## [1.0.8] - 2025-02-16

### Added
- **Footer social media module**: Footer now always includes the social media module when using page-module layout. If site config has footer modules but none is `socialMedia`, the default social module is prepended so links appear above the copyright. Social links use Site config → Contact → Social media (Facebook, Instagram, Twitter, LinkedIn).
- **Backend HTTP error preservation**: `BackendHttpError` and `AuthenticationError` are thrown by the frontend backend-api when the backend returns non-OK; `parseError()` returns their status so API routes return 503/404/401 instead of 500. Reduces generic 500s for albums and site-config when the backend is unreachable or returns an error.
- **backend-errors.ts**: Shared error classes (`AuthenticationError`, `BackendHttpError`) moved to a client-safe module so `errorHandler` can use them without pulling in server-only `backend-api`, fixing Vite "impossible situation" when errorHandler is used in browser code.

### Changed
- **Site config**: Theme Colors section removed from the Branding tab; colors are controlled via template/theme customization only.
- **Footer styling**: Footer area uses a light gray background (`bg-gray-100`) and top border so it no longer shows a large black bar; content is wrapped in a max-width container with padding.
- **Backend site config**: Default config and admin GET response always include `exifMetadata` and `iptcXmpMetadata` (with `displayFields: []` when absent). `getAdminConfig` is wrapped in try/catch with logging and returns a proper error response on failure.
- **Default footer layout (backend and frontend)**: Default footer has two rows: row 0 = social media module, row 1 = copyright rich text. Backend themes controller and database-init defaults updated to match.

### Fixed
- **500 on /admin/site-config and album pages**: API routes now preserve backend status (401, 404, 503) via `parseError()` and `BackendHttpError`; site-config API returns 401 for `AuthenticationError`. Backend logs errors in `getAdminConfig`.
- **Build: await in non-async function**: Replaced inline `async` event handlers with named async functions so the SvelteKit/Vite build accepts them: site-config (logo/favicon upload), template-builder (save location grid), member (logout), modern Album (photo image error).
- **Footer social media not showing**: When stored footer modules did not include a social media module, the default one is now merged in so the footer always shows social links when configured in Contact.

- **Album Published Status**: Albums now have an `isPublished` field to control visibility on the frontend
  - New albums default to `isPublished: true` (published)
  - Albums without `isPublished` field are treated as published (backward compatibility)
  - Published/unpublished toggle in albums management page with visual indicators (✓/○)
  - Public/private toggle in albums management page with visual indicators (🌐/🔒)
  - "Unpublished" badge displayed in album tree for unpublished albums
- **Album Visibility Rules**: Enhanced album visibility logic with strict publication requirements
  - Albums must be published (`isPublished: true` or missing) to be visible on frontend
  - Public albums: Published + public (`isPublic: true`) - visible to everyone
  - Private albums: Published + private (`isPublic: false`) - require authentication
    - **Open Private**: Without restrictions - visible to all logged-in users
    - **Restricted Private**: With `allowedUsers` or `allowedGroups` - only visible if user matches restrictions
- **Theme Builder – Home page from theme**: Home page can be driven by theme `pageModules` and `pageLayout`. When a theme has home modules configured and is applied, the public home page uses `PageRenderer` with those modules; otherwise it falls back to the legacy template switcher. Apply theme now fetches the full theme (including `pageModules`/`pageLayout`) and writes them to site config; saving overrides for the active theme auto-applies to site config.
- **Hero module – Background image aspect ratio**: When the Hero uses a background image, the section height preserves the image aspect ratio (no squashing/stretching). Aspect ratio is computed on image load and applied via CSS so width/height relation is maintained across viewport sizes.
- **Page Builder Module Structure**: Unified structure for all modules (Hero, RichText, FeatureGrid, AlbumGallery, CTA)
  - Each module: `*Module.svelte` wrapper + `ModuleName/Layout.svelte` + `config.ts` + `data.ts`
  - Layout components receive `config`, `data`, `templateConfig`; wrappers build config from props
  - Hero background style: `galleryLeading` uses gallery-leading photo as background (client-side fetch in `onMount`)
  - AlbumGallery: `loadAlbums` reactive block guarded with `browser` to avoid SSR fetch errors
- **Leading photo from sub-albums**
  - Backend PUT `/api/admin/albums/:id/cover-photo` to set album cover/leading photo; accepts photos from the album or any descendant (sub-album, sub-sub-album).
  - When parent has no photos, admin "Select leading photo" fetches photos from all descendant albums (not only direct children); sub-sub-album photos can be chosen as leading photo.
  - Loading indicator while photos load in the modal; "Saving..." overlay and disabled buttons while setting cover photo.
- **Card view aspect ratio**
  - Album and photo cards preserve original photo proportions: cover/thumbnail images use `object-contain` so height/width ratio is preserved (no cropping).
  - Album card cover area uses 3:2 aspect ratio (e.g. 384×256) to match typical photo proportions; applies to default, elegant, and minimal template album cards and home albums section.
- **Advanced search and filtering**
  - Backend Search module: GET /api/search (query params) and POST /api/search (body) with q, type, page, limit, albumId, tags, people, locationIds, dateFrom, dateTo, sortBy, sortOrder
  - Search photos (regex on title/description/filename, filters by album/tags/people/location/date), albums, people, locations
  - Frontend filter panel: "Filters" button opens drawer with album dropdown, tags/people/locations multi-select, date from/to, sort (newest/oldest first)
  - Filters and sort synced to URL; chip remove updates URL; Apply applies filters without changing URL; search triggered via POST
  - Search results header shows search summary (query and active filters); loading state shows "Thinking..." with icon
- **Bulk Set Tags**: Album page bulk action "Set Tags" with dialog to add/remove tags for selected photos; backend bulk-update supports tags
- **Advanced photo metadata management**
  - **Bulk re-extract EXIF**: Album page bulk action "Re-extract EXIF" for selected photos; POST `/api/admin/photos/bulk/re-extract-exif`
  - **Manual EXIF overrides**: Photo edit section "Override EXIF (date/camera)" for date taken, make, model; merged on save
  - **Bulk EXIF overrides**: Set Metadata dialog on album page now includes EXIF overrides (date taken, make, model) for selected photos
  - **Backend**: Single photo update and bulk update merge EXIF by key (dot notation); date fields stored as Date
- **Face recognition UI**: Assigned names on face rectangles and in panel
  - Photo edit: face detection rectangles show the assigned person's name instead of "Face X" when a face is assigned
  - Face matching panel shows the assigned person's name (e.g. "Jane Doe (set by you)") instead of "Face X (set by you)"
  - Optional `getFaceLabel` prop on FaceDetectionViewer for custom labels; edit page passes labels from people list
- **Album Reordering**: Drag-and-drop album reordering in admin albums management
  - Drag handle (⋮⋮) on each album for easy reordering
  - Reorder albums within the same parent or move to different parents
  - Accordion navigation starts collapsed (only root albums visible by default)
  - Click arrow icon to expand/collapse album hierarchies
  - Changes persist to database and survive page reloads
- **Page Builder - Row/Column Layout System**: Enhanced page builder with flexible row/column-based layout
  - Add rows with custom column proportions (e.g., 1,2,3 for 1/6, 1/3, 1/2 widths)
  - Assign modules to individual columns within rows
  - Reorder rows with up/down controls for immediate visual feedback
  - Support for both new row/column and legacy zone-based layouts
- **Module-Specific Forms**: Replaced JSON editing with intuitive forms for module configuration
  - **Feature Grid Module**: Form-based editor with icon selector, title, subtitle, and feature items (icon, title, rich text description)
  - **Rich Text Module**: Form-based editor with title, body (rich text), and background color selection
  - **Albums Grid Module**: Form-based editor with title, description (rich text), and multi-select album picker
    - Checkbox-based album selection from hierarchical list
    - Display only selected albums in the grid
    - Support for selecting multiple albums from any level in the hierarchy
    - Cover images properly displayed for all selected albums
- **Icon Management System**: Comprehensive icon system for page builder modules
  - Icon selector dropdown with visual icon previews next to names
  - Sorted icon list (alphabetically)
  - Support for SVG icons, emojis, and custom text
  - IconRenderer component for consistent icon display across modules
  - Easy icon addition process (add to list + add SVG definition)
- **Page Title/Subtitle Display**: Page titles and subtitles now prominently displayed on public pages when explicitly set on the page (not auto-pulled from site config for module-based home).

### Changed
- **Home page with theme modules**: Home no longer auto-displays site config title/description when using PageRenderer; only module-defined content (e.g. Hero, RichText) is shown unless the page object has explicit title/subtitle.
- **Theme apply**: Applying a theme now loads the full theme by ID (including `pageModules`, `pageLayout`) before writing to site config, so saved theme edits are reflected after apply.
- **Theme overrides save**: Saving overrides for the currently active theme also updates site config (auto-apply), so home page updates appear without a separate "Apply" step.
- **Page Builder UI**: Improved user experience for page management
  - Removed hard-coded `introText` and `content` fields from page administration
  - Module-based content replaces static page fields
- **Albums Grid Module**: Renamed from "Album Gallery" to "Albums Grid" and enhanced functionality
  - Changed from single root album selection to multiple album selection
  - Removed "include root" flag (now shows only explicitly selected albums)
  - Multi-select interface with checkboxes for easier album selection
  - Visual row/column layout builder with drag-and-drop reordering
- **Module Editing**: Streamlined module editing workflow
  - Module-specific forms replace generic JSON editor
  - Better validation and error handling
  - Immediate visual feedback for row reordering
- **Icon System**: Refactored icon management
  - Removed React-specific icon library (lucide-react) dependency
  - Created Svelte-compatible icon system with SVG definitions
  - Icon selector component with visual previews

### Changed
- **Album Visibility Rules**: Updated album visibility logic to require both `isPublished: true` AND `isPublic: true` for public albums
  - Private albums without restrictions (`allowedUsers` and `allowedGroups` empty/missing) are visible to all logged-in users
  - Private albums with restrictions require explicit `allowedUsers` or `allowedGroups` matching
  - Missing `isPublished` field defaults to `true` for backward compatibility
- **Albums Grid Module**: Fixed root albums filtering to show only root-level albums (`parentAlbumId: null`)
  - Changed from hierarchy endpoint to direct root albums query (`/api/albums?parentId=root`)
  - Ensures only top-level albums are displayed when `albumSource === 'root'`

### Fixed
- **Album Toggle UI Updates**: Fixed published/public toggle buttons not updating immediately after click
  - Toggle functions now reload albums from server to ensure UI reflects latest state
  - Added `{#key}` block to force AlbumTree re-render when albums change
  - Toggle buttons now update instantly without requiring page refresh
- **Albums Grid Root Filtering**: Fixed albumsGrid showing sub-albums when set to 'root'
  - Now correctly fetches only root-level albums (`parentAlbumId: null`)
  - Prevents sub-albums from appearing in root albums grid
- **Leading photo modal (parent album with no photos)**: Prev/Next pagination now updates the displayed photo list (reactive `coverPhotoModalPaginatedPhotos`); setting a sub-album photo as leading photo no longer returns server error (dedicated cover-photo endpoint and descendant validation).
- **Backend**: Resolved TS7022 implicit any for `doc` in album cover-photo descendant check (explicit type and casts).
- **Search**: Fixed "Search Error" when filtering by people (normalize filter IDs to strings in frontend; backend locationIds filter support)
- **Locations**: Fixed "Invalid request" when adding new location (CreateLocationDto `name` allowed via @Allow() for ValidationPipe)
- **Svelte Reactivity**: Fixed Map reactivity issues in row/column layout builder
- **Icon Display**: Fixed icon rendering to show actual SVG icons instead of text names
- **Page Rendering**: Fixed page title and subtitle not displaying on public pages
- **Row Reordering**: Fixed row reordering to provide immediate visual feedback without page reload
- **Albums Grid Cover Images**: Fixed cover photos not displaying in albums grid module
  - Now properly fetches cover image URLs using the cover-images API endpoint
  - Cover images display correctly for all selected albums in the grid
- **Page Builder SSR**: Hero `galleryLeading` fetch and AlbumGallery `loadAlbums` now run only on client (onMount / browser guard) to avoid "Cannot call fetch eagerly during server-side rendering" 500 errors
- **Dynamic routes**: `/favicon.ico` and other static assets (robots.txt, sitemap.xml) short-circuit to 404 without calling backend pages API

### Architecture
- **Backend Migration to NestJS**: Migrated backend from Express.js to NestJS framework
  - **NestJS Framework**: Complete migration to NestJS for better structure, dependency injection, and maintainability
  - **Modular Architecture**: Organized code into modules (PhotosModule, AlbumsModule, DatabaseModule, ConfigModule)
  - **Dependency Injection**: Services now use NestJS dependency injection pattern
  - **Configuration Management**: Replaced dotenv with @nestjs/config for centralized configuration
  - **Database Integration**: Migrated to @nestjs/mongoose for MongoDB connection management
  - **Global Middleware**: Implemented ValidationPipe and HttpExceptionFilter for consistent error handling
  - **API Response Format**: Standardized to NestJS response format (removed custom { success, data } wrappers)
  - **File Upload**: Converted multer handling to NestJS FileInterceptor with custom validation
  - **CORS**: Using NestJS built-in CORS support instead of express-cors
  - **Code Cleanup**: Removed old Express routes, unused dependencies (cors, dotenv), and empty directories
- **Frontend/Backend Split**: Separated the monolithic Next.js application into distinct frontend and backend services
  - **Frontend**: Next.js 15 application (port 4000) focused on UI and rendering
  - **Backend**: Node.js/NestJS application (port 5000) handling API, database connections, and business logic
  - **API Proxy**: Frontend proxies API requests to the backend transparently
  - **Improved Scalability**: Better separation of concerns and easier independent scaling
- **Database Optimization**:
  - Direct Mongoose integration via NestJS MongooseModule
  - Improved connection handling and model registration
  - Fixed orphaned data issues during migration

### Added
- **Face Recognition System**: Complete face detection and recognition functionality
  - Client-side face detection using face-api.js with TinyFaceDetector model
  - Face descriptor extraction (128D vectors) for face matching
  - Manual face selection, resizing, and deletion on photos
  - Visual distinction between auto-detected and manually selected faces (different border colors)
  - Face matching against known people with confidence scores
  - Manual face-to-person assignment via dropdown selection
  - Bulk face detection at album level for processing multiple photos
  - Face detection display in frontend album view (PhotoLightbox) with bounding boxes
  - Face recognition models stored in `public/models/face-api/`
  - API endpoints for face detection, matching, and assignment
  - Face data stored in photo documents with descriptors, bounding boxes, and matched person IDs
- **Photo Metadata Display**: Enhanced photo cards with metadata information
  - Tags, people names, and location displayed below photos in album management view
  - Same metadata display in frontend album view (all templates: default, modern, fancy, minimal)
  - People displayed as names (not IDs) using multilingual support
  - Location displayed with multilingual name extraction
  - Tags displayed with multilingual support
- **Popup Dialogs**: Replaced browser alerts with styled popup dialogs
  - Confirmation dialogs for bulk operations (face detection, EXIF re-reading)
  - Notification dialogs for success/error messages
  - Consistent UI/UX across all admin operations
- **Album Breadcrumbs Navigation**: Added breadcrumb navigation to all album pages
  - Breadcrumbs show full album hierarchy (Albums → Parent Albums → Current Album)
  - Available on admin, owner, and public album pages
  - Clickable links for easy navigation through album hierarchy
  - Supports both ID-based (admin/owner) and alias-based (public) routing
  - Integrated into all template styles (default, modern, fancy, minimal)
- **Album Tree Drag-and-Drop**: Implemented drag-and-drop reordering for albums in management page
  - Visual drag handles (⋮⋮) for each album row
  - Reorder albums within same parent or move between parents
  - Optimistic UI updates with server synchronization
  - Prevents moving albums into their own descendants
  - Real-time visual feedback during drag operations
- **Album Tree Accordion**: Added collapsible sections for album hierarchy
  - Accordion toggle for level 2+ albums (level 1 nodes can expand/collapse children)
  - Arrow indicator only appears when album has sub-albums
  - Smooth expand/collapse animations
  - State persists during navigation
- **File Upload Size Limit Documentation**: Added comprehensive documentation for handling file upload size limits
  - Created `docs/UPLOAD_LIMITS.md` with explanations and solutions for Next.js body size limits
  - Documented default limits (~4.5MB for JSON, ~20MB for form data)
  - Provided solutions for development and production environments
  - Added configuration notes in API route and next.config.js
  - API route configured to accept up to 100MB files (server-level limit may need additional configuration)

### Changed
- **Face Recognition UI**: Improved user experience for face detection and matching
  - Replaced browser `alert()` calls with popup notification dialogs
  - Added confirmation dialog for bulk face detection operations
  - Enhanced error handling with user-friendly messages
  - Improved visual feedback during face detection and matching processes
- **Photo API Endpoints**: Enhanced photo APIs to populate metadata references
  - GET `/api/photos/[id]` now populates location object with multilingual name
  - GET `/api/albums/[id]/photos` and `/api/albums/by-alias/[alias]/photos` populate tags, people, and location as display names/objects
  - Bulk update API searches locations by multilingual name fields (name.en, name.he)
- **Photo Metadata Editor**: Improved location handling in photo edit form
  - Added useEffect to sync location prop changes to form fields
  - Ensures form fields update when location data is populated from API
- **Album Page Spacing**: Reduced excessive spacing on album pages for better content density
  - Reduced section padding from 5rem (80px) to 2rem (32px) top, 1rem (16px) bottom
  - Reduced breadcrumb margins from 24px to 8px (mb-6 to mb-2)
  - Reduced bottom margins from 32px to 16px throughout album pages
  - Tighter spacing between album header, sub-albums, and photos sections
  - Improved visual hierarchy with optimized spacing throughout
  - Added `sectionTight` CSS class for compact album page sections
- **Search UI**: Replaced search field in header with search icon that opens a popup
  - Search icon in desktop header opens advanced filter popup (all templates: default, modern, fancy, minimal)
  - Popup includes all filter options (Albums, Tags, People, Locations)
  - Submit button navigates to search page with selected filters as URL parameters
  - Search page automatically reads and applies filter parameters from URL
  - Fixed popup z-index to appear above all content using React portal (renders to document.body)
  - Fixed popup centering with proper overflow handling
- **Date Range Filter**: Temporarily removed from search interface (still supported in API)
  - Date range filter section hidden in both search page and search popup
  - Date parameters still accepted by API but not exposed in UI
- **Public Access Control for Filters**: Tags, People, and Locations filters now show only public content for non-authenticated users
  - Tags API: Returns only tags used in published photos within public albums, plus tags on public albums
  - People API: Returns only people tagged in published photos within public albums
  - Locations API: Returns only locations used in published photos within public albums
  - All filter sections remain visible for all users, but content is filtered based on authentication status
  - Fixed ObjectId handling in all three APIs to properly compare MongoDB ObjectIds with Mongoose ObjectIds

### Added
- **Album File Check Feature**: Added ability to compare local folder with album photos
  - "Check Local Files" button in album management page
  - Compares local files with uploaded photos by `originalFilename`
  - Shows missing files (in local but not uploaded) and extra files (uploaded but not in local)
  - Dialog to select and upload missing files directly from the check results
  - Upload progress indicator during batch upload
  - Supports selecting individual files or all files for upload

### Fixed
- **Face Recognition Errors**: Fixed multiple face recognition issues
  - Fixed "Descriptors must have the same length" error by adding descriptor normalization and validation
  - Fixed face detection not updating photo.people array by preserving matchedPersonId values
  - Fixed TypeScript errors related to faceRecognition property in Photo interface
  - Fixed canvas build errors in Docker by adding Python and graphics libraries
  - Fixed HMR errors related to nested dynamic imports in PhotoFaceRecognition component
- **TypeScript Build Errors**: Fixed TypeScript 5+ compatibility issues
  - Added `override` modifier to ErrorBoundary component methods (componentDidCatch, render)
  - Fixed useState declaration syntax errors
  - Fixed property access errors (detection.detection.box → detection.box)
  - Fixed undefined property access errors (photo.faceRecognition.faces.length)
- **Location Lookup**: Fixed location search in bulk update operations
  - Updated API to search locations by multilingual name fields (name.en, name.he) using case-insensitive regex
  - Fixed location not appearing in photo edit form after bulk update
  - Ensured location data is properly populated from ObjectId references
- **Logout Redirect**: Fixed production logout redirecting to localhost instead of production domain
  - Updated MobileNavigation to use NextAuth's signOut with relative callback URL
  - Fixed logout flow to respect NEXTAUTH_URL environment variable
- **Locations API**: Fixed 500 error when fetching locations
  - Added connectMongoose() call before using LocationModel (Mongoose models require Mongoose connection)
  - Replaced $text search with regex search across multilingual fields (name.en, name.he, names.en, names.he)
  - Fixed sorting to use only root-level fields (removed nested multilingual fields from sort options)
  - Added comprehensive error logging for debugging
- **Locations Display**: Fixed empty location names in admin interface
  - Updated admin locations page to handle both 'name' and 'names' fields
  - Improved getDisplayName helper to extract text from multilingual objects correctly
  - Added fallback display showing location ID when name is missing
- **CollectionPopup Locations**: Fixed location selection and display in popup
  - Updated to handle both 'name' and 'names' fields when displaying locations
  - Fixed search filtering to work with multilingual location names
  - Enhanced search to include address, city, and country fields
  - Updated API search to query both 'name' and 'names' fields
- **Person Creation**: Fixed person creation from photo edit page
  - Improved name parsing to split full names into firstName and lastName
  - Handles single-word names by using the name for both fields
  - Ensures both firstName and lastName have values (required by API validation)
- **Photo People Update**: Fixed people not being saved when editing photos
  - Enhanced people lookup to search across all multilingual fields (fullName.en/he, firstName.en/he, lastName.en/he)
  - Added ObjectId support for direct ID lookups
  - Improved error handling with detailed logging for missing people
  - Added validation to return clear error messages when people aren't found
- **Search Functionality**: Enhanced person search to support first names, last names, and full names with comprehensive matching
  - Added word-by-word matching in fullName fields
  - Improved ObjectId matching for photos referencing people
  - Added debug logging for troubleshooting search issues
  - Fixed search results to only show photos and albums (removed people/locations from results)
- **React Error #31**: Fixed production error where multilingual objects were being rendered directly
  - Fixed album name display in photo upload page to properly extract text from multilingual objects
  - Added proper MultiLangUtils handling throughout upload components
- **Photo Thumbnails**: Fixed black boxes in search results
  - Switched from Next.js Image component to regular img tag for API-served images
  - Improved thumbnail path handling with fallback to full image URL
- **Search Filters**: Simplified left sidebar filters
  - Removed unnecessary filters (date range, storage provider, visibility, mine only, tags)
  - Streamlined to essential filters: Search Type, Album, and Sort options
- **Turbopack HMR**: Fixed Hot Module Replacement issues
  - Created wrapper modules for next-auth/react (`src/hooks/useAuth.ts`)
  - Created wrapper module for lucide-react icons (`src/lib/icons.ts`)
  - Updated all components to use wrappers instead of direct imports
- **Icon Manifest**: Fixed PWA manifest errors
  - Removed references to missing screenshot files
  - Cleaned up shortcut icon references
- **Storage API**: Improved error handling and logging
  - Added better path validation and error messages
  - Enhanced logging for debugging image loading issues

## v0.9.5 - 2025-10-29

### Highlights
- Infrastructure: Upgrade Docker base to Node.js 20 for Next.js 16 compatibility
- Deployment: Added external MongoDB compose using host networking; improved build artifacts packaging and cleanup
- Frontend: Album lightbox on modern template with prev/next, EXIF toggle, and autoplay
- Admin: Album page shows fetched photos immediately (no manual refresh required)

### Features
- Docker
  - Builder/runner images updated to `node:20-alpine`
  - New `docker-compose.external-mongodb.yml` for deployments with external MongoDB (same-host friendly via `network_mode: host`)
- Frontend Album View (Modern Template)
  - Integrated `PhotoLightbox` with:
    - Navigation (prev/next, arrow keys)
    - EXIF panel (toggle with button or “I”)
    - Slideshow autoplay (toggle with button or spacebar)
- Documentation
  - Deployment docs updated with external Mongo option and host networking notes
  - Docker deployment guide updated with run instructions for both modes
  - PRD updated to include Wasabi/Backblaze as S3-compatible providers and required config

### Fixes
- Build scripts: remove old `openshutter-image.tar` and `openshutter-deployment.tar.gz` before exporting to prevent file growth across builds
- Admin Albums: `AlbumDetailView` now syncs `localPhotos` with incoming `photos` prop so photos render as soon as they load
- Fetch freshness: album/photos/sub-albums requests use `cache: 'no-store'` and a timestamp to avoid stale responses

### Upgrade Notes
- Rebuild Docker images after pulling: `pnpm build:prod` or `pnpm docker:build`
- For external MongoDB on the same server, set `MONGODB_URI=mongodb://localhost:27017/openshutter` and use `docker-compose.external-mongodb.yml`
- For Wasabi/Backblaze usage, configure endpoint, region, bucket, and credentials in admin storage settings

## v0.9.3 (Pre-release) - 2025-01-15

### Highlights
- **Content Protection System**: Advanced right-click and developer tools protection
- **Enhanced Theme System**: Improved theme provider with proper client-side mounting
- **Security Features**: Comprehensive content protection with customizable warnings
- **CSS Utilities**: New utility classes for content protection and user interaction control

### Features
- **Right-Click Protection**:
  - Disables right-click context menu (except in text editors and input fields)
  - Blocks F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+U keyboard shortcuts
  - Prevents Ctrl+S (save page) and drag-and-drop of images
  - Configurable warning messages for blocked actions
  - Smart detection of text editors and input fields to allow context menus
- **Content Protection Components**:
  - `RightClickDisabler`: Core protection component with event handling
  - `ClientRightClickDisabler`: Client-side wrapper with dynamic import
  - Integration with root layout for site-wide protection
- **Enhanced Theme Provider**:
  - Proper client-side mounting to prevent hydration issues
  - Improved theme switching with system preference detection
  - Better performance with conditional rendering

### Security Features
- **Multi-layer Protection**:
  - CSS-based user selection and drag prevention
  - JavaScript event blocking for developer tools
  - Keyboard shortcut interception
  - Image and media protection
- **Smart Exceptions**:
  - Allows right-click in text editors (ProseMirror, Quill, TipTap)
  - Preserves functionality in input fields and contenteditable elements
  - Maintains accessibility for legitimate user interactions
- **Configurable Warnings**:
  - Customizable warning messages for blocked actions
  - Optional warning display with user-friendly messages
  - Professional content protection without breaking UX

### CSS Enhancements
- **Content Protection Utilities**:
  - `.no-context-menu`: Prevents text selection and context menus
  - `.no-drag`: Disables drag and drop functionality
  - `.no-copy`: Prevents content copying
- **Media Protection**:
  - Global image and video protection
  - Selective re-enabling for interactive elements
  - Gallery image clickability preservation
- **Template Variables**:
  - Enhanced CSS custom properties for all templates
  - Improved dark mode support
  - Better color consistency across themes

### Technical Improvements
- **Client-Side Optimization**:
  - Dynamic imports for right-click protection
  - SSR-safe component loading
  - Performance-optimized event handling
- **Theme System**:
  - Hydration-safe theme provider
  - System preference detection
  - Smooth theme transitions
- **Code Quality**:
  - TypeScript improvements
  - Better error handling
  - Enhanced maintainability

### Internationalization
- **Content Protection Messages**:
  - Configurable warning messages in multiple languages
  - Professional content protection messaging
  - User-friendly security notifications

### Fixes/Improvements
- **Theme Provider**: Fixed hydration issues with proper client-side mounting
- **Content Protection**: Added comprehensive right-click and developer tools blocking
- **CSS Utilities**: Enhanced content protection with smart exceptions
- **Performance**: Optimized client-side component loading
- **Security**: Multi-layer content protection system

### Breaking Changes
- None

### Upgrade Notes
- Content protection is enabled by default but can be configured
- Theme provider changes are backward compatible
- Clear browser cache for new CSS utilities
- Rebuild after pulling: `pnpm install && pnpm build`

## v0.9.2 (Pre-release) - 2025-01-15

### Highlights
- **Advanced Search System**: Comprehensive search across photos, albums, people, and locations
- **People Management**: Complete people tagging and organization system with multi-language support
- **Location Management**: Geospatial location tracking with coordinates and categories
- **Enhanced Tag System**: Improved tag management with categories and usage tracking
- **Bulk Photo Operations**: Efficient management of multiple photos with metadata updates
- **Multi-Language Search**: Search functionality with RTL support and language-specific queries
- **Mobile-First PWA**: Progressive Web App with offline capabilities and mobile optimization
- **Touch-Optimized Interface**: Mobile navigation, photo upload, and search with gesture support

### Features
- **Search Page** (`/search`): Advanced search interface with filtering and sorting
  - Search across photos, albums, people, and locations
  - Advanced filtering: tags, dates, storage provider, privacy settings
  - Multi-language search support with RTL compatibility
  - Sorting options: relevance, date, filename, size
  - Pagination support for large result sets
- **People Management System**:
  - Person profiles with firstName, lastName, fullName, nickname, description (multi-language)
  - People admin interface with CRUD operations
  - Integration with photos for people tagging
  - Profile image support with storage provider integration
- **Location Management System**:
  - Location profiles with coordinates, addresses, and categories
  - Geospatial search capabilities
  - Location admin interface with coordinate-based search
  - Integration with photos for location tagging
- **Enhanced Tag System**:
  - Tag categories for better organization (general, location, event, object, mood, technical, custom)
  - Usage tracking across photos
  - Tag admin interface with bulk operations
  - Color coding and description support
- **Bulk Photo Operations**:
  - Bulk metadata updates for tags, people, locations
  - Bulk actions component for admin interface
  - Enhanced photo management capabilities
  - Batch operations for large photo collections
- **Mobile Capabilities**:
  - Progressive Web App (PWA) with offline support
  - Mobile-optimized components for navigation, search, and photo management
  - Touch-friendly interface with gesture support
  - Camera integration for direct photo capture
  - Mobile-specific routes and layouts
  - Enhanced service worker for better mobile caching

### API Endpoints
- **Search**: GET `/api/search` - comprehensive search with filtering
- **People**: GET/POST `/api/admin/people`, GET/PUT/DELETE `/api/admin/people/[id]`
- **Locations**: GET/POST `/api/admin/locations`, GET/PUT/DELETE `/api/admin/locations/[id]`
- **Tags**: GET/POST `/api/admin/tags`, GET/PUT/DELETE `/api/admin/tags/[id]`
- **Bulk Operations**: PUT `/api/photos/bulk-update` - bulk photo metadata updates

### Database Models
- **Person Model**: Multi-language person profiles with relationships
- **Location Model**: Geospatial location data with coordinates and categories
- **Tag Model**: Enhanced tag system with categories and usage tracking
- **Photo Model**: Updated with people, location, and enhanced tag relationships

### Documentation
- Updated README.md with new search, people, locations, and tags features
- Updated functional-spec.md with new entities and API endpoints
- Updated SYSTEM_PRD.md with new user stories and requirements
- Enhanced project structure documentation

### Internationalization
- Added search functionality translations (EN/HE)
- Added people management translations
- Added location management translations
- Added tag management translations
- Enhanced multi-language search support

### Fixes/Improvements
- Enhanced database optimization for search operations
- Improved multi-language field handling
- Better error handling for search operations
- Enhanced UI components for search and management interfaces
- **Type Consolidation**: Consolidated duplicate `SearchFilters` interfaces into shared types
- **Build Optimization**: Fixed TypeScript errors and improved type consistency
- **Code Quality**: Eliminated duplicate code and improved maintainability

### Breaking Changes
- None

### Upgrade Notes
- Ensure env and DB are configured; new models will be created automatically
- Clear browser cache for new search and admin assets
- Rebuild after pulling: `pnpm install && pnpm build`
- New search functionality requires no additional configuration

## v0.9 (Pre-release) - 2025-09-15

### Highlights
- Admin: Blog Categories Management (create/edit/list with search, status filter, pagination)
- Owner Dashboard: Initial pages and guards
- API: Admin CRUD for blog categories; owner blog endpoints
- i18n: Added missing admin keys and pagination; EN/HE coverage
- Docs: Updated README, functional spec, admin setup; added translation guide

### Features
- Admin blog categories UI (list, create, edit, activate/deactivate, sort order, leading image)
- Admin API: `/api/admin/blog-categories`, `/api/admin/blog-categories/[id]`
- Owner blog endpoints and pages scaffold
- Safer client fetching handling for varying API response shapes

### Documentation
- README: Added Blog Categories feature; structure updates
- Functional Spec: BlogCategory entity; admin UI flow; endpoints
- Admin Setup: Content Management includes Blog Categories
- New: `docs/translation-guide.md`
- Index: linked translation guide

### Internationalization
- Added admin keys and pagination (EN/HE). Examples:
  - `admin.blogCategories`, `admin.manageBlogCategories`, `admin.createNewCategory`
  - `admin.basicInformation`, `admin.leadingImage`, `admin.sortOrderHelp`
  - `pagination.previous`, `pagination.next`

### Fixes/Improvements
- Prevented runtime TypeError on categories when undefined
- Robust pagination parsing on client
- Minor UI/RTL tweaks

### Breaking Changes
- None

### Upgrade Notes
- Ensure env and DB are configured; migrate translations if you maintain custom locales
- Clear browser cache for new admin assets
- Rebuild after pulling: `pnpm install && pnpm build`

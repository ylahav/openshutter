# Photo Upload Features

OpenShutter provides comprehensive photo upload capabilities with duplicate detection, bulk upload from local folders, and detailed upload reporting.

## Upload Methods

### 1. File Upload (Browser)

Upload individual or multiple photos through the web interface.

**Access**: `/admin/photos/upload`

**Features**:

- Drag and drop support
- Multiple file selection
- Real-time upload progress
- Automatic duplicate detection
- Detailed upload reports

**Supported Formats**:

- JPEG/JPG
- PNG
- GIF
- BMP
- WebP
- TIFF/TIF

**File Size Limit**: 100MB per file

### 2. Bulk Upload from Local Folder

Upload all photos from a local folder on your computer in a single operation.

**Access**: `/admin/photos/upload` → "Upload from Folder" tab

**Features**:

- Browser-based folder selection
- Automatic image detection
- Batch processing with individual file progress
- Duplicate detection and skipping
- Comprehensive upload reports
- Error handling and recovery

**Usage**:

1. Navigate to `/admin/photos/upload`
2. Select an album (required)
3. Switch to "Upload from Folder" tab
4. Click "Choose Folder" and select a folder from your computer
5. All images in the folder will be automatically uploaded
6. Review the upload report with progress for each file

**Note**: This uses client-side folder selection. Files are uploaded individually through the standard upload endpoint. For server-side folder uploads, use the API endpoint directly.

**Request Body**:

```json
{
  "folderPath": "/path/to/photos",
  "albumId": "optional-album-id",
  "title": "Optional title",
  "description": "Optional description",
  "tags": ["tag1", "tag2"]
}
```

**Response**:

```json
{
  "total": 10,
  "successful": 7,
  "skipped": 2,
  "failed": 1,
  "successes": [
    {
      "filename": "photo1.jpg",
      "photoId": "507f1f77bcf86cd799439011",
      "message": "Uploaded successfully"
    }
  ],
  "skippedItems": [
    {
      "filename": "photo2.jpg",
      "reason": "Photo with same hash already exists (photoId=507f1f77bcf86cd799439012, albumId=507f1f77bcf86cd799439099)"
    }
  ],
  "failures": [
    {
      "filename": "photo3.jpg",
      "error": "File read error"
    }
  ]
}
```

### 3. Import from a Google Drive folder

Put the album’s photos in a folder inside the Google Drive folder configured in Admin → Storage. Open the album’s upload page and import that folder.

**Access**: `/admin/photos/upload?albumId=…` → **Import from Drive**

The album must use Google Drive. The path is inside the folder set in Admin → Storage, for example `2024/italy`. Leave out that folder’s own name. Leave the path empty to use the album’s own Drive folder (`storagePath`). If the folder is missing, the message names the Drive folder it searched and the folders inside it. After an import starts, that path is saved on the album and filled in the next time you open Import from Drive (otherwise the album’s Drive folder is suggested). The server lists the photos in that folder only, not in subfolders, and registers each one the same way an upload does: duplicate check, thumbnails, EXIF, and a database record. The original file stays in the Drive folder. It is not copied again.

If the same folder contains `locations.json`, each row is matched to a photo by filename. The list can be the whole file, or the `photos` or `locations` array inside a day object. Text after the JSON is ignored. The row has `file`, `location`, `landmark`, and `coordinates` (`lat`, `lng`). A location string that is not already in Locations is added as a place (country and city are taken from the end of the string, and the coordinates are stored on the place). The photo’s location is set to that place. The landmark is saved as the photo description when the description is empty. A photo that was skipped as a duplicate still receives its location.

The work runs in the background so a large folder does not depend on one long HTTP request. The page polls until the import finishes. Keep the page open to see the report. An Editor can import only into albums they created.

**Request** `POST /api/photos/import-from-drive`:

```json
{
  "folderPath": "2024/italy",
  "albumId": "album-id",
  "replaceIfExists": false
}
```

**Response**: `{ "jobId": "…" }`. Poll `GET /api/photos/import-from-drive/:jobId` until `status` is `completed` or `failed`. A completed job includes the same upload report as a folder upload (`successful`, `skipped`, `failed`, and per-file reasons).

### 4. Describe photos (Gemini)

On an album, select photos and open **More** → **Describe photos**. The server sends the photos to Google Gemini in small batches and, for each one, saves:

- a place in Locations when the name is new, and that place on the photo
- a short **landmark** (shown under the place on the album and on photo edit)
- **description.en** and **description.he** (shown in the description editor on photo edit)

You can leave the album page. The job continues on the backend and is stored in `describe_photo_jobs`. Opening the album again shows the progress. Each photo is written as soon as Gemini returns it. If a GPS reading is already on the photo, that is kept instead of Gemini’s coordinates. If Gemini hits its rate or quota limit, or does not answer, the job stops. Photos already described stay saved; start again later for the rest.

**Requirements**: `GEMINI_API_KEY` on the backend (free key from [Google AI Studio](https://aistudio.google.com/apikey)). Optional `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).

**Request** `POST /api/admin/photos/describe` (Admin or Editor; Editor only for albums they created):

```json
{
  "albumId": "album-id",
  "photoIds": ["photo-id-1", "photo-id-2"]
}
```

**Response**: `{ "success": true, "data": { "jobId": "…", "status": "running", … } }`. Poll `GET /api/admin/photos/describe/job/:jobId` or `GET /api/admin/photos/describe/album/:albumId` for progress.

This is not the same as group **Find location** (one shared place for a photo group) or Drive `locations.json` import (landmark only fills an empty English description and does not set `photo.landmark`).

## Duplicate Detection

OpenShutter automatically detects duplicate photos using multiple methods:

### Same album + same base name

Duplicate detection is **per album** and keyed on **original filename** (basename, case-insensitive).

- **Identical bytes** (same SHA-256 hash) → skipped. The reason names the existing `photoId` and `albumId`.
- **New version** (same name, different hash — e.g. re-exported from RAW) → **overwrites** the existing photo. Title, tags, people, location, and album grouping are kept; file, EXIF, thumbnails, and face boxes are replaced.

The same filename in a different album is not a duplicate.

## Upload Reports

Upload and Drive import both return a report with:

### Summary Statistics

- **Total**: Total number of files processed
- **Successful**: Number of successfully uploaded photos
- **Skipped**: Number of duplicates or skipped files
- **Failed**: Number of failed uploads

### Detailed Lists

#### Successful Uploads

- Filename
- Photo ID (for reference)
- Success message

#### Skipped Files

- Filename
- Reason for skipping (identical bytes include `photoId` and `albumId`)

#### Failed Uploads

- Filename
- Error message describing the failure

## API Endpoints

### Single Photo Upload

**Endpoint**: `POST /api/photos/upload`

**Method**: FormData (multipart/form-data)

**Parameters**:

- `file`: Photo file (required)
- `albumId`: Album ID (optional)
- `title`: Photo title (optional)
- `description`: Photo description (optional)
- `tags`: Comma-separated tags or JSON array (optional)

**Response**:

- Success: Photo object with `_id`, metadata, and storage information
- Skipped: Object with `skipped: true` and `reason`
- Error: Error object with `error` message

### Bulk Folder Upload (Server-Side)

**Endpoint**: `POST /api/photos/upload-from-folder`

**Method**: JSON

**Note**: This endpoint is for server-side folder uploads. The web interface uses client-side folder selection which uploads files individually.

**Request Body**:

```json
{
  "folderPath": "/path/to/photos",
  "albumId": "optional-album-id",
  "title": "Optional title",
  "description": "Optional description",
  "tags": ["tag1", "tag2"]
}
```

**Response**: UploadReport object (see above)

### Import from a Google Drive folder

**Endpoint**: `POST /api/photos/import-from-drive`, then `GET /api/photos/import-from-drive/:jobId`

**Method**: JSON. Admin or Editor. The album must use Google Drive.

See [Import from a Google Drive folder](#3-import-from-a-google-drive-folder).

### Describe photos

See [Describe photos (Gemini)](#4-describe-photos-gemini).

## Technical Details

### Hash Storage

- SHA-256 hash is stored in the `hash` field of each photo document
- Hash is indexed for fast duplicate lookups
- Hash is calculated from the original file buffer before compression

### Database Indexes

- `hash`: Indexed for fast duplicate detection
- `originalFilename + size`: Composite index for fallback detection
- `filename`: Unique index (already exists)

### Error Handling

- Network errors are caught and reported
- File read errors are caught per-file
- Invalid file formats are skipped
- Storage errors are reported with details

## Best Practices

1. **Use Album Selection**: Always select an album before uploading to organize photos properly
2. **Check Reports**: Review upload reports to identify any issues
3. **Handle Duplicates**: Duplicate detection prevents accidental re-uploads
4. **Local Folder Upload**: Use the "Upload from Folder" tab to select a folder from your computer
5. **File Formats**: Stick to supported image formats for best compatibility
6. **File Sizes**: Keep files under 100MB for optimal performance
7. **Server Folder Uploads**: For server-side folder uploads, use the API endpoint directly with absolute paths
8. **Drive folder import**: Put originals in a folder inside the Drive folder set in Admin → Storage, then use **Import from Drive** on the album upload page. The path is inside that folder.
9. **Describe photos**: After import, select photos on the album and use **Describe photos** when you want Gemini to fill place, landmark, and English/Hebrew descriptions. You can leave the page while it runs.

## Troubleshooting

### Upload Fails with "File too large"

- Check nginx configuration: `client_max_body_size 100M;`
- Set `BODY_SIZE_LIMIT=100M` environment variable
- See [Upload size limits](#upload-size-limits) below

### Duplicate Detection Not Working

- Ensure photos have been uploaded at least once (hash needs to be calculated)
- Check database indexes are created
- Verify hash field is being populated

### Folder Upload Issues

- **Client-side folder selection**: Ensure you're selecting a folder from your computer, not entering a server path
- **No files selected**: Make sure the folder contains image files (JPEG, PNG, GIF, BMP, WebP, TIFF)
- **Server-side folder upload**: If using the API endpoint directly, verify the path exists on the server, check file system permissions, and use absolute paths

### Some Photos Skipped Unexpectedly

- Check the upload report for specific reasons
- Verify hash calculation is working correctly
- Check if photos exist in the database with the same hash. The skip reason includes that photo’s `photoId` and `albumId`.

## Security Considerations

- **Admin Only**: All upload endpoints require admin authentication
- **Client-Side Upload**: Local folder selection is secure as files are uploaded directly from the user's browser
- **Path Validation**: Server folder paths (API endpoint) should be validated to prevent directory traversal
- **File Type Validation**: Only image files are processed
- **Size Limits**: File size limits prevent DoS attacks

---

## Upload size limits

File uploads use a two-tier architecture:

1. **SvelteKit Frontend Route**: `POST /api/photos/upload` (port 4000) — proxies uploads to the backend; requires admin authentication.
2. **NestJS Backend API**: `POST /api/photos/upload` (port 5000) — accepts files up to **100MB**; stores via the configured storage provider.

The SvelteKit route (`frontend/src/routes/api/photos/upload/+server.ts`) proxies FormData to the backend while handling authentication and errors.

### Production configuration

Configure limits at **three** levels:

1. **SvelteKit `BODY_SIZE_LIMIT`** — Default is **512KB**; set e.g. `BODY_SIZE_LIMIT=100M` in PM2 env, shell, or `.env`, then restart the SvelteKit server.
2. **Nginx** — Set `client_max_body_size 100M;` in the server block (see [`nginx-openshutter.conf`](./nginx-openshutter.conf)).
3. **Backend** — NestJS limit **100MB** (already aligned).

### Common errors

- **"Content-length … exceeds limit of 524288 bytes"** — Raise SvelteKit `BODY_SIZE_LIMIT`.
- **413 from nginx** — Raise `client_max_body_size`.
- **Raw HTML starting with `<!DOCTYPE html>` (often `no-js ie6 oldie`)** — This is usually a **CDN or reverse-proxy error page** (e.g. Cloudflare **524** timeout or **502**), not Google Drive or storage JSON. Each photo upload waits for the server to process the file and push to storage (slow on **Google Drive**). Too many parallel uploads can trip connection limits or timeouts even when some files succeed. Upload in **smaller batches** (the admin UI limits parallel uploads and retries transient CDN errors). Prefer **routing uploads around Cloudflare** (below) instead of raising CDN timeouts.

### Bypass Cloudflare for uploads

Cloudflare cannot disable its proxy per URL path on the same hostname. Long **buffered** uploads (`POST /api/photos/upload`, used for **Google Drive** and **local** storage) should hit your origin on a **separate DNS record with proxying off** (grey cloud).

1. **DNS** — e.g. `direct.your-domain-name.com` → same server IP as the public site, **DNS only** (not proxied).
2. **Nginx** — Add `direct.your-domain-name.com` to `server_name` on the same SvelteKit `proxy_pass` block (see comments in [`nginx-openshutter.conf`](./nginx-openshutter.conf)).
3. **Frontend env** (PM2 / `env.production`):
   - `ORIGIN=https://your-domain-name.com` — **one URL only** (adapter-node rejects comma-separated `ORIGIN`). This makes SvelteKit treat requests as that origin so CSRF accepts uploads from the public site to `direct.…`.
   - `PUBLIC_UPLOAD_ORIGIN=https://direct.your-domain-name.com`
   - `AUTH_COOKIE_DOMAIN=.your-domain-name.com` (share `auth_token` between public and direct hosts)
   - Optional: `UPLOAD_CORS_ORIGINS=https://your-domain-name.com,https://www.your-domain-name.com` if you need www
4. **Restart** the SvelteKit process after changing env (CSRF for this setup is fixed by runtime `ORIGIN`, not only by rebuild).
5. **Log in again** after changing `AUTH_COOKIE_DOMAIN` so the session cookie is set on the parent domain.

If uploads fail with `**Cross-site POST form submissions are forbidden**`, `ORIGIN` is missing, wrong, or comma-separated. Set a **single** `ORIGIN=https://your-domain-name.com` and restart. Do **not** put `direct.…` in `ORIGIN`.

The admin UI still loads on the public URL; only upload API calls (`upload-init`, `upload-finalize`, buffered `upload`, and the same for videos) use `PUBLIC_UPLOAD_ORIGIN`. Presigned **PUT** URLs for S3/B2/Wasabi already go straight to storage and never pass through Cloudflare.

#### Walkthrough (site on `https://your-domain-name.com` behind Cloudflare)

Substitute your real domain everywhere you see `your-domain-name.com`.

**Goal:** You keep browsing admin on `https://your-domain-name.com` (orange cloud / proxied). Upload XHRs go to `https://direct.your-domain-name.com` (grey cloud / DNS only) → nginx on your VPS → SvelteKit, with no Cloudflare in the middle.

**1. Cloudflare DNS** (dashboard → your zone → DNS → Records)

| Type | Name   | Content              | Proxy status |
|------|--------|----------------------|--------------|
| A    | `your-domain-name.com` | (often CF proxy IPs) | Proxied (orange) — leave as-is |
| A    | `direct`    | **your VPS public IPv4** | **DNS only (grey cloud)** |

Important:

- The `direct` record must point at the **real server IP**, not a Cloudflare proxy IP. If you only have a proxied apex A record, find the origin IP in your hoster panel or on the server: `curl -4 ifconfig.me`.
- Do **not** CNAME `direct` → `your-domain-name.com` when the apex is proxied — that can still route through Cloudflare. Use an **A** (or **AAAA**) to the origin.
- TTL can stay Auto; grey-cloud changes apply within minutes.

**2. TLS certificate on the server**

Browsers will call `https://direct.your-domain-name.com`. Nginx needs a cert that includes that name.

```bash
# If you use Certbot on the same box as nginx (adjust -d names to your site):
sudo certbot certonly --nginx -d your-domain-name.com -d www.your-domain-name.com -d direct.your-domain-name.com
# Or expand an existing cert:
sudo certbot certonly --nginx --expand -d your-domain-name.com -d direct.your-domain-name.com
```

In the **HTTPS** `server { }` block for OpenShutter, add `direct.your-domain-name.com` to `server_name` next to `your-domain-name.com` (same `proxy_pass` to SvelteKit, same upload limits as in [`nginx-openshutter.conf`](./nginx-openshutter.conf)). Then:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

**3. Frontend environment** (e.g. `frontend/.env.production` or PM2 env for your SvelteKit process)

```env
ORIGIN=https://your-domain-name.com
PUBLIC_UPLOAD_ORIGIN=https://direct.your-domain-name.com
AUTH_COOKIE_DOMAIN=.your-domain-name.com
BODY_SIZE_LIMIT=500M
```

Restart PM2 after editing env. `**ORIGIN` must be a single URL** — the public site users browse (not `direct.…`, not a comma list). That is what stops **403 Cross-site POST form submissions are forbidden**. `**AUTH_COOKIE_DOMAIN`** uses a leading dot so both hosts share the login cookie.

**4. Log in again** at `https://your-domain-name.com/login` after setting `AUTH_COOKIE_DOMAIN`, so `auth_token` is issued for `.your-domain-name.com`.

**5. Verify**

```bash
# From your laptop — should NOT show cf-ray in response headers (no Cloudflare):
curl -sI https://direct.your-domain-name.com/api/photos/upload-init | head
```

In the browser on `https://your-domain-name.com/admin/photos/upload`, open DevTools → Network, upload one photo (Google Drive / buffered path). You should see:

- `POST https://direct.your-domain-name.com/api/photos/upload` (or `upload-init` / `upload-finalize` for presigned storage)
- Status 200 (or JSON error from your app, not HTML `<!DOCTYPE`)

If upload returns **401**, the cookie is not shared — recheck `AUTH_COOKIE_DOMAIN` and log in again. If **CORS** errors appear, add `https://your-domain-name.com` to `ORIGIN` and ensure the deployed build includes the upload CORS hook (`hooks.server.ts`).

**6. Security note**

A grey-cloud hostname exposes your **origin IP** in public DNS (standard tradeoff for bypassing the CDN). Only upload API traffic needs `direct.your-domain-name.com`; you do not need to link it on the public site. Keep firewall/nginx limited to 443 (and 22 from your IP) as today.

**7. What does *not* change**

- Visitor pages and most admin API calls still use `https://your-domain-name.com` through Cloudflare.
- A separate CDN hostname (e.g. `cdn.your-domain-name.com` for storage reads) is unchanged; this is only for **uploading** through your app server.

---

## Photo metadata (EXIF, IPTC/XMP)

OpenShutter supports configurable EXIF display, per-photo and bulk re-extraction, and manual overrides for date/camera.

### Configurable EXIF display

- **Site config**: Admin → Site config → EXIF metadata tab. Choose which EXIF fields to show site-wide (or leave empty to show all).
- **Display**: Photo lightbox uses `filterExifByDisplayFields()`.

### Re-extract EXIF

- **Per photo**: Photo edit → EXIF → "Re-extract from file".
- **Bulk**: Album page → select photos → "Re-extract EXIF". API: `POST /api/admin/photos/bulk/re-extract-exif` with `{ photoIds: string[] }`.

### Find a place from the pictures

On `/admin/albums/:id`, select photos and choose **More → Find place**. This does not use GPS. The server sends up to five of the selected files to Google Cloud Vision (`LANDMARK_DETECTION` and web best-guess) and shows the names the photos agree on. Confirming reuses a location with that name, or creates one, then assigns it to every selected photo. API: `POST /api/admin/photos/find-place` with `{ photoIds: string[] }`.

The key is not in the repo. Create it in Google Cloud Console, then put it in `backend/.env` (production: the Nest process env, not the frontend):

1. Enable **Cloud Vision API** for the project ([API library](https://console.cloud.google.com/apis/library)).
2. **APIs & Services → Credentials → Create credentials → API key**. Restrict the key to the Cloud Vision API.
3. Link a billing account to that project. Vision refuses calls with HTTP 403 until billing is enabled, even though the first 1,000 image units each month are free. Wait a few minutes after enabling billing.
4. Set `GOOGLE_CLOUD_VISION_API_KEY` and restart the backend.

This is the same key as AI tag suggestions. It is not `GOOGLE_MAPS_API_KEY`.

For per-photo place, landmark, and English/Hebrew descriptions from Gemini (no Cloud Vision billing), use **Describe photos** instead. See [Describe photos (Gemini)](#4-describe-photos-gemini).

### Rotate & thumbnails

- **Rotate**: Photo edit → 90° CCW/CW/180°. API: `POST /api/admin/photos/:id/rotate` with `{ angle: 90 | -90 | 180 }`.
- **Regenerate thumbnails**: Per photo or bulk; bulk may use `POST /api/admin/photos/bulk/regenerate-thumbnails-stream` (NDJSON progress).
- **Sizes** (longest edge, aspect preserved): `micro` 80, `small` 200, `medium` 400, `large` 800, `hero` 1200. Admin and visitor **album grids** request `**large`** via `getPhotoGridUrl` (not the original file). Local storage still prefers the original when variants are missing. Tiles use `object-fit: contain` so the original width/height proportion is kept.

### Manual EXIF overrides

Photo edit "Override EXIF (date/camera)" or bulk "Set Metadata" — merged on save.

### IPTC/XMP

- locationExtracted on upload (`exifr`); stored in `iptcXmp`. **Site config → IPTC/XMP Metadata** tab controls display fields in the lightbox.
- Re-extract updates IPTC/XMP with EXIF.

### APIs (summary)

- `POST /api/admin/photos/:id/re-extract-exif`, bulk variants, rotate, bulk thumbnail regenerate, `PUT /api/admin/photos/:id` (exif/iptcXmp), `POST /api/admin/photos/bulk-update`.

---

*Last updated: December 2026*

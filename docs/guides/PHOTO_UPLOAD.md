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
      "reason": "Photo with same hash already exists"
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

## Duplicate Detection

OpenShutter automatically detects duplicate photos using multiple methods:

### Same album + same base name

Duplicate detection is **per album** and keyed on **original filename** (basename, case-insensitive).

- **Identical bytes** (same SHA-256 hash) → skipped
- **New version** (same name, different hash — e.g. re-exported from RAW) → **overwrites** the existing photo. Title, tags, people, location, and album grouping are kept; file, EXIF, thumbnails, and face boxes are replaced.

The same filename in a different album is not a duplicate.

## Upload Reports

Both upload methods provide detailed reports with:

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
- Reason for skipping (e.g., "Photo already exists", "Photo with same hash already exists")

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
- Check if photos exist in the database with same hash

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

### Rotate & thumbnails

- **Rotate**: Photo edit → 90° CCW/CW/180°. API: `POST /api/admin/photos/:id/rotate` with `{ angle: 90 | -90 | 180 }`.
- **Regenerate thumbnails**: Per photo or bulk; bulk may use `POST /api/admin/photos/bulk/regenerate-thumbnails-stream` (NDJSON progress).
- **Sizes** (longest edge, aspect preserved): `micro` 80, `small` 200, `medium` 400, `large` 800, `hero` 1200. Admin and visitor **album grids** request **`large`** via `getPhotoGridUrl` (not the original file). Local storage still prefers the original when variants are missing. Tiles use `object-fit: contain` so the original width/height proportion is kept.

### Manual EXIF overrides

Photo edit "Override EXIF (date/camera)" or bulk "Set Metadata" — merged on save.

### IPTC/XMP

- Extracted on upload (`exifr`); stored in `iptcXmp`. **Site config → IPTC/XMP Metadata** tab controls display fields in the lightbox.
- Re-extract updates IPTC/XMP with EXIF.

### APIs (summary)

- `POST /api/admin/photos/:id/re-extract-exif`, bulk variants, rotate, bulk thumbnail regenerate, `PUT /api/admin/photos/:id` (exif/iptcXmp), `POST /api/admin/photos/bulk-update`.

---

*Last updated: December 2026*

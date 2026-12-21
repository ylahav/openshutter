# Google Drive Storage

Google Drive can connect in two ways:

1. **My Drive (OAuth)** — sign in with your Google account. Uploads use **your** Drive storage (including paid Google One space). Use this with a personal Gmail account.
2. **Service account** — a JSON key and folder ID. Uploads need a **Google Workspace shared drive**. A personal My Drive folder shared with the service account can create empty folders and still refuse photo uploads (`storageQuotaExceeded`).

---

## My Drive (OAuth) — personal Gmail / paid storage

1. **Google Cloud Console** → APIs & Services → Library → enable **Google Drive API**.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID** (Web application).
3. Add the authorized redirect URI: `{your-site}/api/auth/google/callback`  
   Example: `http://localhost:4000/api/auth/google/callback` or `https://your-domain.com/api/auth/google/callback`.
4. If the OAuth consent screen is in **Testing**, add your Gmail address under **Test users**.
5. **Admin → Storage → Google Drive**:
   - Auth method: **My Drive (Google account / OAuth)**
   - Paste **Client ID** and **Client Secret**
   - Storage type: **Visible in My Drive**
   - Folder ID: your gallery folder (for example `y-gallery`), or leave empty for My Drive root
   - Save, then **Connect Google account** and sign in with the account that owns the paid storage
6. **Test connection**, then upload a photo.

Optional env: `GOOGLE_OAUTH_CALLBACK_BASE_URL` (falls back to `FRONTEND_URL`).

---

## Service account — Workspace shared drive

1. Enable **Google Drive API**.
2. **IAM & Admin → Service Accounts** → create a service account → **Keys → JSON**.
3. Create or open a **Shared drive** (Workspace). Add the service account email as **Content manager**.
4. Create a gallery folder inside that shared drive. Copy its folder ID.
5. **Admin → Storage → Google Drive** → Auth method **Service account** → paste the JSON key and folder ID → Save → **Test connection**.

Personal @gmail.com accounts generally cannot create shared drives.

**File not found** on Test connection means the service account cannot see that folder ID. Share the folder / shared drive with the `client_email` from the JSON key.

---

## View folder tree (Admin → Storage)

**View Tree** lists folders under your configured **Folder ID** without downloading file contents.

- **Large galleries:** Scan runs as a **background job** so nginx/proxy timeouts do not return **502** while Drive is still listing folders. The dialog polls every few seconds and shows the folder currently being scanned; when the job finishes, the loading message is removed and the tree appears.
- **Variant folders:** Subfolders named `hero`, `large`, `medium`, `small`, `micro`, `thumb`, or `thumbnails` are skipped during the scan so the tree focuses on album structure, not every resized derivative.
- **File listing:** Preview mode shows at most a few file names per folder; busy folders display a file count instead of every name.

**API (admin, authenticated):**

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/api/admin/storage/google-drive/tree/start?maxDepth=3` | Start scan; returns `{ jobId }` |
| `GET` | `/api/admin/storage/google-drive/tree/status/:jobId` | Progress (`current`, `status`) and final `tree` when `status === 'completed'` |
| `GET` | `/api/admin/storage/google-drive/tree` | Legacy synchronous tree (avoid for large drives) |

Details: [`STORAGE.md`](./STORAGE.md) — **Google Drive folder tree**.

---

## Import photos already in a folder

On an album’s upload page, open **Import from Drive**. Enter a folder path inside the Drive folder configured in Admin → Storage (for example `2024/italy`, without that folder’s own name), or leave it empty to use the album’s own Drive folder. The import lists the photos in that folder and adds each one the same way an upload does. The original file stays in the folder. Subfolders are not scanned. The album must use Google Drive. If the folder contains `locations.json` (`file`, `location`, `landmark`, `coordinates`), a missing place is added and the photo’s location is set. Import renews an expired OAuth access token on the saved connection. Details: [`PHOTO_UPLOAD.md`](./PHOTO_UPLOAD.md).

## Summary

- Paid personal Drive space → **My Drive (OAuth)** with your Google account.
- Service account → **Workspace shared drive** only.

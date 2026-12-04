# Google Drive Storage

Google Drive connects with a **service account JSON key** and a **folder ID**. There is no OAuth redirect and no refresh token to renew.

A config that already has an OAuth refresh token keeps serving files until an admin saves a JSON key. The storage form shows a note in that case. Saving with an empty key is rejected, so opening the form does not wipe the saved token.

---

## Connect

1. **Google Cloud Console** → APIs & Services → Library → enable **Google Drive API**.
2. **IAM & Admin → Service Accounts** → create a service account → **Keys → Add key → Create new key → JSON**. Download the file. It must include `client_email` and `private_key`.
3. In Google Drive, create a folder (or use an existing one). Share it with the service account email (for example `xxx@yyy.iam.gserviceaccount.com`) as **Editor**.
4. Copy the folder ID from the URL: `https://drive.google.com/drive/folders/FOLDER_ID`.
5. **Admin → Storage → Google Drive**. Paste the full JSON key and the folder ID. Save, then **Test connection**.

No redirect URI, no consent screen, and no refresh token.

**File not found** on Test connection means the service account cannot see that folder ID. Open the folder URL, and share it with the `client_email` from the JSON key (Content manager on a shared drive, Editor on a normal folder). A personal My Drive folder can be visible and still refuse uploads.

### Uploads and personal Drive

Service accounts cannot consume **personal My Drive** storage for file uploads. A folder shared from a personal account does not fix this. Google returns **403** with `storageQuotaExceeded` or “Service Accounts do not have storage quota”.

**What works:** a **Google Workspace** shared drive. Create a shared drive, add the service account as **Content manager** (or **Manager**), put the gallery folder inside that shared drive, and set **Folder ID** to that folder. See [Google’s shared drives overview](https://developers.google.com/workspace/drive/api/guides/about-shareddrives).

Personal @gmail.com accounts generally cannot create shared drives.

### Already-saved OAuth token

If the stored config is still OAuth, photos keep using that refresh token until you save a JSON key and folder ID. The admin form does not offer Client ID, Client Secret, or Renew Token. When that token expires, paste a service account key instead of starting a new OAuth flow.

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

## Summary

Paste the service account JSON key and a folder ID, then test the connection. Use a Workspace shared drive for uploads. An older OAuth token, if one is already saved, keeps working until that JSON key is saved.

# Album collaboration (activity, tasks, comments)

The public album page (`albumView` / `AlbumGallery` with `albumSource: current`) renders **Activity feed**, **Tasks**, and **Comments** under the photos. That is `AlbumCollaborationPanel`, not photo groups.

## Why it shows

Comments, tasks, and activity default **on**. If `features.collaboration` is missing, or a service is omitted, that service is treated as enabled (`enabled !== false`). Legacy `features.enableComments: false` with **no** `collaboration` object still turns everything off.

**Admin → Site configuration → Sharing → Comments & collaboration** is the matrix:

| Column | Meaning |
|--------|---------|
| **Enabled** | Service exists site-wide. Off = hidden for **everyone**, including admins and album owners. |
| **Visitors** | Anonymous viewers can see it. |
| **Signed-in** | Authenticated users can see it. Posting comments and creating tasks still requires a signed-in user. |

When a service is **enabled**, album owners and admins still see it so they can moderate, even if Visitors / Signed-in are off.

**To remove Activity / Tasks / Comments from the album page:** Admin → **Site configuration** → **Sharing** → **Comments & collaboration**. Uncheck **Enabled** on Comments, Tasks, and Activity. Save. Refresh the album.

## Where it lives

- Visitor UI: `frontend/src/lib/components/AlbumCollaborationPanel.svelte` (comments via `AlbumComments`; lightbox can take the same comments when `albumCollaboration` is passed).
- Visibility: `frontend/src/lib/utils/collaboration-visibility.ts` (mirrors `backend/src/comments/collaboration-feature.util.ts`).
- APIs: `/api/comments/...`, `/api/collaboration/...` (SvelteKit proxies in production).
- Settings stored on site config: `features.collaboration.{comments,tasks,activity}.{enabled,public,authenticated}`.

Engineering notes: [`PHASE_4_WORKFLOW.md`](../archive/development/PHASE_4_WORKFLOW.md) Stage 3.

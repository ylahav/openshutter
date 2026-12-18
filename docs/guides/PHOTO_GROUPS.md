# Album photo groups

Split some of an album’s **photos** into ordered sections. Each group has a multilingual title, an optional HTML description, an optional location, an optional leading photo, and a list of photo IDs. The public album opens each group as a closed accordion, then an accordion for leftover ungrouped photos.

Videos are not grouped.

## Admin workflow (`/admin/albums/:id`)

Groups start **empty**. Photos are assigned from the album grid, the same way as **Set location**. Grouped photos are shown **inside that group’s accordion** in the Photos section (same tiles: select, edit, delete). Ungrouped photos sit below under **Ungrouped**.

1. In **Photo groups**, click **Add group**. Set title, description, an optional **Location**, and — after photos are in the group — a **Leading photo**. **Random** leaves the choice unset. Use **Up** / **Down** for order. Click **Save groups**.
2. In **Ungrouped**, select one or more photos. Select one photo, then Shift-click another to select every photo between them.
3. Click **Add to group** (bulk bar, also under **More**). Pick the group, then **Apply**. The photos move into that group’s accordion.

On a group’s heading, **Select all** checks every photo in that group. The bulk bar (Set location, tags, Find place, and the rest) then applies to that selection. **Select all** again clears just those photos. Ungrouped photos have the same control.

**Random** does not store a photo. The public album then shows one published photo from the group, chosen when the album loads. Choosing a thumbnail stores that photo as `leadingPhotoId`. Removing the photo from the group clears the stored choice.

The location is the group’s own place. It does not change the location stored on each photo. **Find location** sends a few of the group’s photos to Google Gemini, which estimates the place from what they show. A country or province the photos agree on only limits the search, and the group title can limit it further. The place shown is one the photos confirm. It is not saved. If that place is not in your locations, **Add this location** creates it. **Use this location** puts it on the group, and **Save groups** stores it. Requires `GEMINI_API_KEY` on the backend (a free key from [Google AI Studio](https://aistudio.google.com/apikey)). Optional `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite` (same as album **Describe photos**). The picker steps through country, then state, then city, then a name. Choosing a country narrows the lists under it. A place that only has a country still appears under that country and in the name list.

A photo can belong to at most one group. Adding it to a group removes it from any other. Hover a grouped tile and choose **Remove from group** to send it back to Ungrouped.

**Add to group** only lists groups that have already been saved. Create the group and save it before assigning photos.

Editors (owners) can do this on albums they created. The same album detail page is `/admin/albums/:id` (legacy `/owner/albums/:id` redirects there).

## Visitor album

`GET /api/albums/:idOrAlias/data` returns `album.photoGroups`. A group with `locationId` also includes `location` (`name` plus `ancestors`, root first) so the page can show the path. When any group has photos, the photo list is sorted in group order (then ungrouped), then paged — page 1 is the start of that sequence.

`AlbumGallery` (`albumSource: current`) starts each group as a closed accordion (`.pb-albumPhotoGroup`). Closed, it shows the title, then the description and leading photo side by side. When the group has no leading photo, a random published photo from that group is shown instead. The random choice is not saved. Opening a group shows its photos. Later pages and thumbnails keep loading in the background. Ungrouped photos are an accordion too. Mixed **interleaved** sub-album/photo mode is skipped while groups exist. Empty groups stay hidden until they have photos. The cover above the photos shows **Albums / parent albums** (`ancestorAlbums`), not a single back link.

Groups are **not** page-builder module props. Author them on the album; the `albumView` module reads `album.photoGroups`.

## Data

Stored on the **album** document (`photoGroups[]`), not on Photo:

```ts
{
  _id: ObjectId,
  title: MultiLangText | string,
  description?: MultiLangHTML | string,
  photoIds: ObjectId[],
  order: number,
  locationId?: ObjectId,
  leadingPhotoId?: ObjectId,
}
```

## API

- `PUT /api/admin/albums/:id/photo-groups` — replace groups (`AdminOrOwnerGuard`; owners only for albums they created). Body: `{ groups: [{ _id?, title, description, photoIds, locationId?, leadingPhotoId?, order? }] }`. Photo IDs not in the album are dropped; if a photo is listed twice, the first group wins. `locationId` must be an existing location id, or omitted to clear it. `leadingPhotoId` must be one of that group's photos, or it is dropped. When it is omitted, the visitor response adds `leadingPhoto` for a random published photo in the group. That choice is not stored.
- SvelteKit proxy (production): `frontend/src/routes/api/admin/albums/[id]/photo-groups/+server.ts` (`requireAdminOrOwner`).
- `GET /api/albums/:idOrAlias/data` — visitor payload includes `album.photoGroups`.
- Admin `GET /api/admin/albums/:id` includes serialized `photoGroups`.

Helpers: `backend/src/common/utils/photo-groups.ts`, `frontend/src/lib/utils/photo-groups.ts` (`assignPhotosToGroup` for the bulk action). Admin UI: `frontend/src/lib/admin/AlbumPhotoGroups.svelte`.

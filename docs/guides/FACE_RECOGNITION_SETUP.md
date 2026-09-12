# Face Recognition Setup Guide

OpenShutter detects faces **in the browser** (`@vladmandic/face-api` + TensorFlow.js). The NestJS API **stores** descriptors, **matches** them to people, and **assigns** names. Detection does not run on the server.

Weights ship with the frontend. You only need to replace them if you are updating models.

## What is already in the repo

```
frontend/static/models/face-api/
  tiny_face_detector/     # frontal faces (default)
  face_landmark_68/
  face_recognition/
  ssd_mobilenetv1/        # extra pass for profile / side faces
```

Each folder has a `*_model-weights_manifest.json` and a `*_model.bin` (vladmandic pack, not the old `-shard1` files).

At **build / dev start**, Vite also copies TFJS WASM binaries to `frontend/static/models/tfjs-wasm/` (gitignored). The browser loads them from `/models/tfjs-wasm/`. If WebGL is unavailable, detection falls back to wasm, then CPU.

Served URLs:

- `/models/face-api/...` — face-api weights
- `/models/tfjs-wasm/*.wasm` — TFJS backends

A missing `/models/*` file must return a **plain 404**, not the SvelteKit HTML shell (that hangs TFJS). Production hooks already do this.

## Optional: replace or add models

Weights come from [vladmandic/face-api](https://github.com/vladmandic/face-api) (not the unmaintained `justadudewhohacks/face-api.js` shard layout).

Copy folders into `frontend/static/models/face-api/` so the names match the tree above. Then rebuild the frontend.

If `ssd_mobilenetv1` is missing, detection still runs; only the extra profile/side pass is skipped.

## People descriptors (needed for auto-assign)

Matching needs a 128-D descriptor on each person. NestJS does **not** extract one from a People-page profile photo (`POST /api/admin/face-recognition/person-descriptor` is a leftover SvelteKit proxy with no backend handler).

Descriptors are stored when you **assign a detected face** to that person (photo edit or album **Review faces**). The first assign copies the face descriptor onto the person if they do not have one yet.

Without descriptors, faces still detect; they stay **Not assigned** until you pick someone. **Auto Match Faces** can only name people who already have a descriptor from an earlier assign.

## Using it

### Photo edit (`/admin/photos/:id/edit`)

Two different **Add Person** controls:

| Control | Where | What it does |
|---------|--------|----------------|
| **Add Person** | **People** field (metadata, above location) | Opens the people picker so you can tag the photo (and create a person from that popup) |
| **Add person** | Face list under the image | Creates a person and assigns them to that detected face |

Face recognition (no Expand step — the section is always on the page):

1. Open **Admin → Albums → [album] → photo → Edit**
2. Wait until models load (or Retry if they fail)
3. **Detect Faces** — boxes on the image. Unassigned labels are **Face 1**, **Face 2**, …; assigned boxes show the person’s name. Auto-detected = green; manual draw = orange / “(Manual)”
4. **Adjust boxes** — click **Adjust boxes**, then click-hold a rectangle **border** and drag. Left/right edges move horizontally; top/bottom move vertically; corners move both. The box stays large enough to grab; a saved “line” from an older bug can be opened by dragging the right side outward. The new box is saved on the photo.
5. **Manual selection** — draw a rectangle, then pick a person or add without assigning
6. **Auto Match Faces** — compare each face descriptor to people who already have a stored descriptor. `threshold` is Euclidean **distance** (default **0.6**, lower = stricter), not a confidence floor.
7. For each face: choose a person in the dropdown, or **Add person** (first + last name). That tags `photo.people` as well

### Album face review (`/admin/albums/:id`)

Same face UI as photo edit (boxes on the photo + assign names), one album photo at a time.

1. **Review faces** in the album header opens a popup
2. The current photo is shown; detection runs automatically
3. Found faces appear as boxes; auto-detected names show on the box and in **Set who each face is**
4. **Adjust boxes** if a rectangle is off — click **Adjust boxes**, then drag a border
5. Assign or change a name with the dropdown (or **Add person**)
6. **Next** means this photo is done — opens the next one (**Previous** goes back). Last photo: **Done**

Photos still `pending` / `processing` are skipped. If the photo already has faces, those (and names) load from the server — detection runs automatically only when none are stored yet. **Next** does not wait for every face to be named.

### Visitor album

1. Open a public album → photo lightbox
2. **👥** toggles the overlay
3. Green boxes = matched (name on the box); orange = unmatched
4. Matched people also list in the photo info panel

## API

All under `/api/admin/face-recognition/` (admin or editor; owners only on photos in albums they created).

**`POST detect`** — store client-side detections (detection itself is in the browser):

```json
{
  "photoId": "…",
  "faces": [
    {
      "descriptor": [128],
      "box": { "x": 100, "y": 150, "width": 200, "height": 250 },
      "landmarks": {},
      "matchedPersonId": "…",
      "confidence": 0.85
    }
  ],
  "onlyMatched": false
}
```

`onlyMatched: true` drops unmatched faces. Album review and photo edit do **not** set this.

**`POST match`** — `{ "photoId": "…", "threshold": 0.6 }`  
`threshold` is face-api **distance** (match if distance `<` threshold). Returns matches; updates `photo.people`. People with no stored descriptor are skipped.

**`POST assign`** — `{ "photoId": "…", "faceIndex": 0, "personId": "…" }`  
`personId: null` unassigns. If the person has no descriptor yet, the face’s descriptor is copied onto them.

**`POST update-face-box`** — `{ "photoId": "…", "faceIndex": 0, "box": { "x", "y", "width", "height" }, "descriptor": [128] }`  
Saves a resized rectangle (from **Adjust boxes**). `descriptor` is optional.

**`POST add-manual-face`** — box drawn on photo edit, optional person.

There is a leftover SvelteKit proxy for `POST /api/admin/face-recognition/bulk-detect` and `POST /api/admin/face-recognition/person-descriptor`; NestJS implements neither. Use album **Review faces** and **assign** instead of those proxies.

## Matching threshold

Default **0.6** (distance). Lower = stricter. Pass `threshold` on `match`, or change `FaceRecognitionService.findBestMatch()`.

## Troubleshooting

### “Failed to load face recognition models” / hangs on loading

1. Confirm `/models/face-api/.../…_manifest.json` returns JSON (not HTML)
2. Confirm `/models/tfjs-wasm/tfjs-backend-wasm-simd.wasm` is **200** (not a request under `/admin/photos/:id/` or `/admin/albums/:id/`). Rebuild the frontend so wasm is copied; production 302s stray page-relative wasm GETs to `/models/tfjs-wasm/`
3. WebGL may be blocked; wasm then CPU should still work (slower)
4. Use **Retry** on photo edit

### No faces detected

Low resolution, tiny faces, harsh angle/light. Try **Manual selection**, or add `ssd_mobilenetv1` if you removed it.

### Auto-assign never fills in

The person has no descriptor yet. Assign them once on a clear face (that copies the descriptor), then **Auto Match Faces** on other photos. A bad crop or a face that is not the same person will also miss.

### Add Person on photo edit does nothing

The **People** field button must open the people picker (`showPeoplePopup`). That is separate from **Add person** on a face row.

## Performance

- Weights ~6 MB plus TFJS wasm
- Detection ~100–500 ms per photo in the browser (album review is sequential)
- Matching ~10–50 ms per face on the API (number of people with descriptors)

## Privacy

Descriptors are stored in MongoDB and cannot be turned back into a face image. Only admins/editors can run recognition. Face data is not on public APIs.

## Features (current)

- Detect + optional manual boxes on photo edit
- **Adjust boxes** — drag a detection rectangle’s border
- Auto-match (distance `<` 0.6) and per-face assign / add person
- Album **Review faces**: photo-by-photo detect, show auto-assign, let you set the rest
- Lightbox overlay for visitors

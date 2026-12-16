# Admin UI smoke checklist (Phase 6)

Use after **layout, nav, or admin styling** changes, and before a release that touches **`/admin/**`**. Assumes a **site admin** account and a running stack (`pnpm dev` or equivalent).

See also: **[`ADMIN_UI_ROADMAP.md`](../archive/development/ADMIN_UI_ROADMAP.md)** (Phase 6 waves), **[`ADMIN_TOAST_CONFIRM_AUDIT.md`](../../frontend/src/lib/admin/ADMIN_TOAST_CONFIRM_AUDIT.md)** (per-route patterns).

## 1. Shell and navigation

- [ ] Open **`/admin`** — top bar, sidebar, and light/dark toggle render; no visitor pack header/footer.
- [ ] Sidebar footer shows **Version 1.8.0** (from `package.json`); collapsed sidebar shows `1.8.0`.
- [ ] Click each **sidebar** item — route loads without console errors; active state updates.
- [ ] Trigger a **toast** (e.g. Site config → save, or Templates → create flow) — toast appears and dismisses.

## 2. Waves 1–2 (core + heavy config)

- [ ] **Dashboard** — cards load or show a sensible empty/error state.
- [ ] **Albums** — list loads; open one album. The top trail is Albums Management, then each parent album, then this album (same trail on **Edit**). Tiles show taken date/time (HH:MM) and location when present, native aspect (not cropped square); optional: upload path from sidebar; **Photo groups** card renders (add empty group, set a location or **Find location** (shown only until **Use this location**, then save), choose a leading photo or leave **Random**, reorder / save); select photos (Shift-click selects the range between two photos) → **Add to group**; grouped photos appear in that group’s accordion with the location path. With `GOOGLE_CLOUD_VISION_API_KEY` and billing enabled, **More → Find place** returns a suggestion (or a clear error).
- [ ] **Site config** — open a tab, save a harmless change, confirm toast.
- [ ] **Storage** — page loads; Google Drive section does not throw if disabled.
- [ ] **Import / backup / translations / marketplace / analytics / locations** — open each; at least one primary action renders (no blank shell). **Locations**: create/edit has country, state, and city, and no Hierarchy dropdown. **Find on map** fills city, state or province, country, and address in English. Pickers step through country / state / city / name; choosing a country narrows the lists, and choosing a name fills the fields above it when they have values. A description editor keeps the cursor where you left it after typing or a toolbar action.

## 3. Waves 3–4 (content + themes)

- [ ] **Pages** or **Blog** hub — list opens.
- [ ] **Templates** — list themes; **Create** modal opens; **Theme builder** link opens overrides; card actions (Edit / Set default / Preview / Duplicate / Delete) use Skeleton buttons and badges look theme-aligned.
- [ ] **Theme & layout** — page loads; save disabled until change (if applicable).

## 4. Wave 5 (supporting)

- [ ] **Audit logs** — filters apply; empty or table renders.
- [ ] **Contact submissions** — list or empty state; search submit does not break.
- [ ] **UI docs** (`/admin/docs/ui`) — nav switches doc; markdown renders.
- [ ] **Storage → Google Drive** — **My Drive (OAuth)** shows Client ID, Client Secret, and **Connect Google account**. **Service account** shows the JSON key and folder ID. Test connection reports success, or the real Google error.

## 5. Owner subset (`ownerCanAccess`)

Owners do **not** land on **`/admin`** today. With an **owner** account, verify allowed routes only (see `ownerCanAccessAdminPath` in `frontend/src/lib/server/admin-access.ts`):

- [ ] **Albums / photos / storage** (as applicable) — no 403 on allowed paths; no cross-owner data in lists you can see.

## 6. Regression guard

- [ ] No accidental **guest** access to `/admin` (unauthenticated redirect).
- [ ] **API proxies** still return JSON for `/api/admin/*` routes you touched (not HTML error pages).

---

*Last updated: 2026-05 — aligned with Phase 6 Waves 1–5.*

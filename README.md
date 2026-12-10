# OpenShutter 📸

A comprehensive photo gallery management system with multi-storage support, advanced organization features, and beautiful presentations.

**Version 1.8.0** — also shown at the bottom of the admin left sidebar. Release notes: [`CHANGELOG.md`](./CHANGELOG.md).

🌐 **Live Demo**: [demo.openshutter.org](https://demo.openshutter.org)

## ✨ Features

- **Multi-Storage Support**: Google Drive, AWS S3, Backblaze B2, Wasabi, and local storage
- **Smart Tagging System**: Organize photos with intelligent tags and dynamic collections
- **Advanced Search**: Comprehensive search across photos, albums, people, and locations
- **People Management**: Tag and organize photos by people with multi-language support
- **Face Recognition**: Detect faces in photos, match them to known people, and auto-tag photos
- **Location Management**: Places nest as country, state, city, then a name. Choosing a country narrows the lists under it, and choosing a name fills country, state, and city when they are known. The location editor uses those fields; it has no separate Hierarchy dropdown. Admin groups places that only have a country under that country. Selected album photos can suggest a place from the pictures (Google Cloud Vision, no GPS).
- **Album Management**: Hierarchical albums with advanced privacy controls, drag-and-drop reordering, accordion navigation, photo groups (titled sections on the public album), and a parent-album path above the visitor album title. Album management and album edit show those parent albums in the trail at the top.
- **Photo Groups**: Group some photos on an album with a title, description, optional location, and an optional leading photo. **Find location** shows a place the photos confirm; **Use this location**, then **Save groups**, stores it. **Select all** on a group runs the bulk actions (including Set location) on those photos. The visitor album opens each group as a closed accordion: title, then the description and leading photo side by side. When no leading photo is chosen, it shows a random published photo from the group.
- **Advanced Access Control**: Granular permissions for albums (public, private, user/group-specific)
- **Owner Dashboard**: Dedicated interface for album owners to manage their collections
- **Viewer Member Area**: Simple `/member` area for Viewer (guest) users to edit profile, preferred language, and password
- **Cover Photo Selection**: Admin interface for selecting album cover photos
- **Batch Operations**: Upload and manage hundreds of photos efficiently
- **Bulk Photo Management**: Apply tags, locations, and metadata to multiple photos
- **Multi-Language Support**: Full internationalization (i18n) with RTL support, reactive translation system, and comprehensive language coverage
- **Responsive Design**: Beautiful galleries for all devices with masonry layouts; elegant template: mobile hamburger menu with full navigation (menu, auth, template/language/theme); lightbox uses SVG icons for consistent display; sub-album cards show leading photos
- **Mobile-First PWA**: Progressive Web App with offline capabilities and mobile optimization
- **Touch-Optimized Interface**: Mobile navigation, photo upload, and search with gesture support
- **Real-time Updates**: Live photo uploads and collaborative features
- **Role-Based Access**: Admin, Owner, and Guest roles with different capabilities
- **Storage Management**: Configure and manage multiple storage providers through admin interface
- **Profile Management**: Users can edit their profiles and change passwords
- **Welcome Emails**: Optional, configurable welcome email sent when admins create new users (SMTP + template in Site Config)
- **Social Sharing**: Configurable share buttons (X, Facebook, WhatsApp, Copy link) on album and photo level; single-photo links open at that photo (`#p=index`); control which options and where to show (Site Config → Sharing)
- **Template Customization**: Customizable gallery templates and themes
- **Site Configuration**: Sidebar navigation for many sections (Basic, Languages, Branding, SEO, Contact, Services, Navigation, EXIF, Sharing, Email); dropdown on small screens
- **Page Builder**: Flexible row/column-based page builder with module system
  - Create custom pages with drag-and-drop row/column layouts
  - Module types: Hero, Rich Text, Feature Grid, Albums Grid, Call-to-Action
  - Form-based module configuration with icon selector and rich text editing
  - Multi-language support for page titles, subtitles, and module content
  - Visual row reordering with immediate feedback
- **About Page**: Dedicated landing page that introduces openShutter and highlights key features
- **Blog Categories Management**: Create and manage blog categories with multi-language support
- **Content Protection**: Advanced right-click and developer tools protection with smart exceptions
- **Security Features**: Multi-layer content protection with customizable warnings
- **Face Recognition**: AI-powered face detection and recognition with automatic people tagging

## 🚀 Tech Stack

- **Frontend**: SvelteKit 2, Svelte 5, TypeScript, Tailwind CSS
- **Backend**: Node.js, NestJS, Mongoose
- **Database**: MongoDB
- **Storage**: Google Drive API, AWS S3, Backblaze B2, Wasabi, Local Storage
- **Authentication**: JWT-based sessions compatible with SvelteKit (see env examples below)
- **Rich Text**: Tiptap Editor
- **State Management**: Svelte stores and reactivity (migrating from React Query)

## 📱 Mobile Features

- **Progressive Web App (PWA)**: Install on mobile devices with native app experience
- **Offline Support**: View cached photos and albums without internet connection
- **Touch Navigation**: Swipe gestures, pinch-to-zoom, and touch-friendly controls
- **Mobile Upload**: Direct camera integration for photo capture and upload
- **Mobile Search**: Touch-optimized search with filters and gesture navigation
- **Responsive Gallery**: Masonry layouts optimized for mobile screens
- **Mobile Shortcuts**: Quick access to mobile-optimized features

## 🔒 Content Protection

- **Right-Click Protection**: Disables context menu while preserving functionality in text editors
- **Developer Tools Blocking**: Prevents F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+U shortcuts
- **Content Security**: Blocks Ctrl+S (save page) and drag-and-drop of images
- **Smart Exceptions**: Allows right-click in text editors (ProseMirror, Quill, TipTap)
- **Configurable Warnings**: Customizable warning messages for blocked actions
- **Multi-Layer Protection**: CSS and JavaScript-based content protection
- **Accessibility Preserved**: Maintains legitimate user interactions and accessibility

## 📋 Prerequisites

- Node.js 18+ (includes [Corepack](https://nodejs.org/api/corepack.html) for pnpm)
- **pnpm** — enable with `corepack enable` then `corepack prepare pnpm@10.33.0 --activate` (version matches root `package.json` `packageManager`), or see [pnpm installation](https://pnpm.io/installation)
- **MongoDB** — a running server reachable at `MONGODB_URI` (default `mongodb://localhost:27017/openshutter`; see [docs/guides/LOCAL_DEVELOPMENT.md](docs/guides/LOCAL_DEVELOPMENT.md))
- Google Cloud Platform account (for Google Drive integration)
- AWS account (for S3 integration, optional)

## 🛠️ Installation

### Local Development

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd openshutter
   ```

2. **Install dependencies**
   ```bash
   pnpm install
   ```

3. **Set up environment variables**
   
   **Backend** (`backend/.env`):
   ```bash
   cd backend
   cp env.example .env
   ```
   
   Edit `backend/.env` with your configuration:
   ```env
   # MongoDB Configuration
   MONGODB_URI=mongodb://localhost:27017/openshutter
   MONGODB_DB=openshutter
   
   # Authentication Configuration
   AUTH_JWT_SECRET=your_jwt_secret
   
   # Application Configuration
   NODE_ENV=development
   PORT=5000
   FRONTEND_URL=http://localhost:4000
   # Optional: Separate URL for email links (falls back to FRONTEND_URL)
   EMAIL_BASE_URL=http://localhost:4000
   ```
   
   **Frontend** (`frontend/.env.production` or `frontend/.env.development`):
   ```bash
   cd frontend
   cp env.development.example .env.development
   ```
   
   Edit `frontend/.env.development` with your configuration:
   ```env
   # Authentication Configuration (SvelteKit)
   AUTH_JWT_SECRET=your_jwt_secret
   
   # Application Configuration
   NODE_ENV=development
   BACKEND_URL=http://localhost:5000
   PORT=4000
   ```

4. **Set up MongoDB**
   - Install MongoDB locally or use MongoDB Atlas
   - Create a database named `openshutter` (or rely on the driver creating it on first connect)
   - Ensure `MONGODB_URI` in **`backend/.env`** matches your instance (default local URI above)

## 🔐 Initial Admin Access

On a fresh installation, you'll be guided through an **Initial Setup Wizard** that allows you to:

- Set your admin username/email
- Create a secure password
- Configure your site title (required)
- Optionally add a site description
- Optionally upload a logo

The setup wizard automatically appears when you first visit the site. After completing setup, you'll be redirected to the login page.

**Default Credentials (Fallback)**: If the setup wizard doesn't appear, you can use:
- **Email**: `admin@openshutter.org`
- **Password**: `admin123!`

**⚠️ IMPORTANT**: Always change default credentials immediately after first login!

For detailed admin setup instructions, see [docs/guides/ADMIN_SETUP.md](docs/guides/ADMIN_SETUP.md).

## 🚀 Development

**Before `pnpm dev`:** start MongoDB (local service or Atlas). The API expects a live database; without it, the admin dashboard and public home page API routes will fail even if Node processes start.

For separate terminals, env vars, and troubleshooting (“dashboard won’t load”, “could not reach gallery server”), see **[docs/guides/LOCAL_DEVELOPMENT.md](docs/guides/LOCAL_DEVELOPMENT.md)**.

1. **Start the development server** (from the **repository root**—starts backend + frontend)
   ```bash
   pnpm dev
   ```

2. **Open your browser**
   Navigate to [http://localhost:4000](http://localhost:4000)

3. **Available scripts**
   ```bash
   pnpm dev          # Start full stack dev (backend + frontend)
   pnpm build        # Build backend + frontend for production
   pnpm start        # Start production servers (backend + SvelteKit preview)
   pnpm lint         # Run ESLint
   pnpm type-check   # Run TypeScript type checking
   ```

### Frontend runtime notes (local)

- `frontend/pnpm start` runs `node build/index.js` and reads values from the process environment.
- `frontend/pnpm startondev` loads `frontend/.env.production` before starting the built app.
- `frontend/pnpm start:local` runs `build` then `startondev`.
- `frontend/pnpm start:local:https` runs the built app on `http://localhost:4001` and an HTTPS proxy on `https://localhost:4000` for production-like local testing.

### Admin styling isolation

- Admin routes (`/admin`) now use a dedicated stylesheet: `frontend/src/lib/styles/admin.css`.
- Public template styles are loaded only through `BodyTemplateWrapper` (non-admin routes).
- This keeps admin UI layout/styles independent from gallery template packs.

## 🚀 Production Deployment

> **📖 Full Deployment Guide**: For complete instructions including environment setup, MongoDB configuration, PM2 management, Nginx, and SSL, see **[docs/guides/SERVER_DEPLOYMENT.md](docs/guides/SERVER_DEPLOYMENT.md)**

### Quick Deployment Steps

1. **Build production package**
   ```bash
   pnpm build:prod
   ```

2. **Deploy to server**
   ```bash
   # Copy to server
   scp openshutter-deployment.tar.gz user@your-server:/opt/openshutter/
   
   # On server: Extract in place, install dependencies, and start with PM2
   ssh user@your-server
   cd /opt/openshutter
   tar -xzf openshutter-deployment.tar.gz
   chmod +x build.sh start.sh
   ./build.sh  # Interactive setup - configures ports, database, and creates ecosystem.config.js
   
   # Start backend
   cd backend && pm2 start dist/main.js --name openshutter-backend --env production && cd ..
   
   # Start frontend using auto-generated ecosystem.config.js (recommended)
   cd frontend && pm2 start ecosystem.config.js && cd ..
   
   pm2 save
   ```

### Available Commands

```bash
pnpm build:prod      # Build production package
pnpm dev             # Start development server
pnpm build          # Build for production
pnpm start          # Start production server
```

For detailed deployment instructions, see [docs/guides/SERVER_DEPLOYMENT.md](docs/guides/SERVER_DEPLOYMENT.md).

## 📁 Project Structure

```
.
├── frontend/            # SvelteKit 2 frontend application
│   ├── src/
│   │   ├── routes/      # SvelteKit routes (+page.svelte, +layout.svelte)
│   │   │   ├── admin/   # Admin pages (migrated to SvelteKit)
│   │   │   ├── albums/  # Album pages (migrated to SvelteKit)
│   │   │   └── auth/    # Authentication routes
│   │   ├── lib/         # SvelteKit library code
│   │   │   ├── components/  # Svelte components
│   │   │   ├── stores/      # Svelte stores (language, siteConfig, i18n)
│   │   │   ├── types/       # TypeScript types (no Mongoose; DB is backend-only)
│   │   │   ├── utils/       # Utility functions
│   │   │   └── i18n/        # Translation files (en.json, he.json)
│   │   └── templates/   # Gallery templates
│   ├── public/          # Static assets
│   ├── vite.config.ts   # Vite + SvelteKit configuration & API proxy
│   └── package.json     # Frontend dependencies
│
├── backend/             # Node.js/NestJS backend application
│   ├── src/
│   │   ├── albums/      # Albums module (controller, service, module)
│   │   ├── photos/      # Photos module (controller, service, module)
│   │   ├── config/      # Configuration (NestJS ConfigModule)
│   │   ├── database/    # Database module (Mongoose integration)
│   │   ├── models/      # Mongoose models (Album, Photo, etc.)
│   │   ├── services/    # Business logic (Upload, Storage, etc.)
│   │   ├── common/      # Shared filters, interceptors, etc.
│   │   ├── app.module.ts # Root NestJS module
│   │   └── main.ts      # NestJS application entry point
│   └── package.json     # Backend dependencies
│
├── scripts/             # Build and deployment scripts
├── docs/                # Documentation files
├── storage/             # Local storage directory (if using local storage)
├── logs/                # Application logs
└── .gitignore           # Git ignore rules (excludes tmp/, build artifacts, etc.)
```

**Note**: The `tmp/` folder (if present) contains temporary build artifacts and can be safely deleted. It is excluded from version control via `.gitignore`.

**Status**: The frontend is built on SvelteKit. All core user/admin flows run through Svelte routes under `frontend/src/routes`.

**Database from the frontend**: The SvelteKit app does not connect to MongoDB — use the NestJS backend API. There is no longer a `mongodb.ts` shim: the stub and the last legacy services importing it were deleted, so a direct DB import from the frontend now fails to resolve rather than throwing at runtime.

## 🔧 Configuration

### Storage Provider Setup

**All storage providers are configured through the admin dashboard at `/admin/storage` (admin access required).**

#### Google Drive Setup
1. **Enable Google Drive API**
   - Go to [Google Cloud Console](https://console.cloud.google.com/)
   - Navigate to APIs & Services > Library
   - Search for "Google Drive API" and enable it

2. **Create a service account key**
   - IAM & Admin > Service Accounts > create a service account
   - Keys > Add key > Create new key > JSON
   - The file must include `client_email` and `private_key`

3. **Share a folder and configure the admin dashboard**
   - Share a Drive folder with the service account email as Editor
   - Login as admin and go to `/admin/storage`
   - Paste the JSON key and the folder ID, then test the connection
   - A personal My Drive folder cannot hold uploads. Use a Workspace shared drive. See `docs/guides/GOOGLE_DRIVE.md`.

#### AWS S3 Setup
1. **Create S3 Bucket**
   - Go to AWS S3 Console
   - Click "Create bucket"
   - Choose a unique bucket name
   - Select your preferred region

2. **Create IAM User**
   - Go to AWS IAM Console
   - Create a new user with programmatic access
   - Attach the `AmazonS3FullAccess` policy
   - Save the access key ID and secret access key

3. **Configure in Admin Dashboard**
   - Login as admin and go to `/admin/storage`
   - Enter your AWS S3 credentials
   - Test the connection

#### Local Storage Setup
1. **Configure in Admin Dashboard**
   - Login as admin and go to `/admin/storage`
   - Enable local storage provider
   - Set storage path and file size limits
   - Test the connection

### MongoDB Setup

1. **Local Installation**
   ```bash
   # macOS with Homebrew
   brew install mongodb-community
   brew services start mongodb-community
   
   # Ubuntu/Debian
   sudo apt update
   sudo apt install mongodb
   sudo systemctl start mongodb
   ```

2. **MongoDB Atlas (Cloud)**
   - Create account at [MongoDB Atlas](https://www.mongodb.com/atlas)
   - Create a new cluster
   - Get connection string
   - Update `MONGODB_URI` in **`backend/.env`**

## 🗂️ Storage Management

### Storage Settings Page

Access the storage configuration at `/admin/storage` (admin only):

- **Google Drive**: Configure OAuth credentials, folder ID, and connection testing
- **AWS S3 / Backblaze B2**: Site-wide JSON configuration on the admin page (when not using the Wasabi-style form)
- **Local Storage**: Configure storage path and file size limits
- **Asset Uploads**: Logo/favicon uploads require at least one enabled storage provider (enable Local Storage if your default provider is disabled)
- **Provider Status**: Enable/disable providers per tab (stored in `storage_configs`)
- **API path**: `/api/admin/storage/*` is implemented in SvelteKit and forwarded to the Nest backend (see `docs/guides/STORAGE.md`)
- **Connection Testing**: Test storage provider connectivity
- **Usage Monitoring**: View storage quotas and usage statistics

### Storage Provider Features

- **Google Drive**: Cloud storage with API integration
- **AWS S3**: Scalable object storage with CDN support
- **Local Storage**: File storage on local server
- **Multi-Provider**: Use multiple providers simultaneously
- **Database Configuration**: All storage settings stored in MongoDB
- **Admin Interface**: Easy configuration through web interface

## 🧪 Testing

```bash
# Run tests (when implemented)
pnpm test

# Run type checking
pnpm type-check

# Run linting
pnpm lint
```

## 📦 Additional Deployment Information

For comprehensive deployment instructions including:
- Environment variable configuration
- MongoDB setup and authentication
- PM2 process management
- Nginx reverse proxy configuration
- SSL/HTTPS setup
- Troubleshooting common issues

See the complete guide: **[docs/guides/SERVER_DEPLOYMENT.md](docs/guides/SERVER_DEPLOYMENT.md)**

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🆘 Support

- **Documentation**: [Project Wiki](link-to-wiki)
- **Issues**: [GitHub Issues](link-to-issues)
- **Discussions**: [GitHub Discussions](link-to-discussions)

## 🗺️ Roadmap

### Phase 1 (Current) ✅
- [x] Core album and photo management
- [x] Google Drive storage integration
- [x] Basic user authentication
- [x] Responsive web interface
- [x] Tag-based photo collections
- [x] Admin-only dashboard access
- [x] New home page structure with header, hero, albums, footer
- [x] Initial admin user setup
- [x] Storage settings page with multi-provider support
- [x] Rich text editor with link support (Tiptap)
- [x] EXIF data extraction and processing
- [x] Multi-language support with RTL
- [x] **Comprehensive i18n System** - Reactive translation store, aligned translation files, and full UI translation coverage
- [x] Template customization system
- [x] **Advanced Access Control System** - Granular album permissions
- [x] **Cover Photo Selection** - Admin interface for album covers
- [x] **UI Improvements** - Masonry layouts, role-based redirects
- [x] **Code Cleanup** - Translation file optimization
- [x] **Owner Dashboard** - Dedicated interface for album owners
- [x] **Profile Management** - User profile editing and password changes
- [x] **Role-Based Access Control** - Admin, Owner, and Guest roles
- [x] **Album Ownership Tracking** - Track who created each album
- [x] **Advanced Search System** - Comprehensive search across photos, albums, people, locations
- [x] **People Management** - Tag and organize photos by people with multi-language support
- [x] **Location Management** - Geospatial location tracking with coordinates and categories
- [x] **Enhanced Tag System** - Categories, usage tracking, and bulk operations
- [x] **Bulk Photo Operations** - Apply metadata to multiple photos simultaneously
- [x] **Face Recognition System** - AI-powered face detection, matching, and auto-tagging
  - [x] **Album Review faces** — on `/admin/albums/:id`, one ready photo at a time (detect, adjust boxes, auto-assign / name faces). Guide: [`docs/guides/FACE_RECOGNITION_SETUP.md`](docs/guides/FACE_RECOGNITION_SETUP.md)
- [x] **Photo Metadata Display** - Tags, people, and location shown in photo cards
- [x] **Popup Dialogs** - Replaced browser alerts with styled confirmation and notification dialogs
- [x] **Album Reordering** - Drag-and-drop album reordering with accordion navigation (collapsed by default)
- [x] **Album photo groups** — on `/admin/albums/:id`, create empty titled groups (optional location and leading photo), then select photos and **Add to group**. The public album opens each group as a closed accordion: title, then description and leading photo side by side. **Random** shows a published photo from the group without saving it. API: `PUT /api/admin/albums/:id/photo-groups`. Guide: [`docs/guides/PHOTO_GROUPS.md`](docs/guides/PHOTO_GROUPS.md).

### Phase 2 (Next 6 months) *
- [x] **Advanced search and filtering**
  - [x] Backend GET /api/search with filters: q, type, albumId, tags, people, locationIds, dateFrom, dateTo, sortBy, sortOrder
  - [x] Search across photos (with filters), albums, people, locations
  - [x] Filter panel UI: album, tags, people, locations, date range, sort (newest/oldest)
  - [x] Filters synced to URL; chip remove and Apply update URL and re-run search
- [x] **Face detection – manual selection** – Draw a rectangle around an area and assign a person from the people list
- [x] **Face detection – remove a stored rectangle** – Select a face on the overlay, then **Remove face** or **Delete** / **Backspace**; **`POST /api/admin/face-recognition/remove-face`**
- [x] **Photo editing capabilities** (rotate, crop)
  - [x] **Display rotation** (90° CW, 90° CCW, 180°) from the photo edit page (admin and owner): **`POST /api/admin/photos/:id/rotate`** with **`{ angle: 90 | -90 | 180 }`** **accumulates** with the stored **`rotation`** (normalized; unset when net rotation is **0**). **`canRestoreOriginal`** is true when a pre-crop file backup exists **or** when display rotation is non-zero; **`POST /api/admin/photos/:id/restore-original`** clears rotation (rotation-only undo) or restores the file backup and clears rotation.
  - [x] Crop single photo from the photo edit page (admin and owner) via **`PhotoCropper.svelte`** (responsive canvas, pan when zoomed). Backend replaces the file, regenerates thumbnails, re-extracts EXIF, snapshots the pre-crop file as **`originalBackupPath`** for restore, and translates stored **`faceRecognition.faces[].box`** / **`landmarks`** into the new image coordinate system (faces fully outside the crop are dropped; partial overlaps are clipped). API: **`POST /api/admin/photos/:id/crop`** with **`{ x, y, width, height }`** in original-image pixels; restore via **`POST /api/admin/photos/:id/restore-original`**.
  - [x] **Photo edit feedback** – Success and error messages use a bottom **`Toast`** (about **5** seconds, non-blocking) instead of a modal dialog; no automatic scroll to the face-matching section after face reload.
- [x] **Social sharing features** – Share buttons (X, Facebook, WhatsApp, Copy link) on album and in photo lightbox; configurable in Site Config → Sharing (which options, album vs photo level); single-photo share URL with `#p=index` opens lightbox at that photo; elegant template: share on album grid per photo
- [x] **Enhanced tag analytics** (search/tag-filter behavior) — Admin **Analytics → Search** includes `tagFilterStats` (summary + top tags in filters, CSV export). Owners: **`/owner/analytics`** and **`GET /api/owner/analytics/search-tag-filters`**. Search events set **`metadata.ownerScopeId`** on owner custom domains; **`GET/POST /api/v1/search`** logs analytics like site search. See **[`docs/archive/development/design/ADVANCED_ANALYTICS_DESIGN.md`](docs/archive/development/design/ADVANCED_ANALYTICS_DESIGN.md)**. Deeper admin-only insights (e.g. time series of tag filters only) remain optional.
- [x] **User role management** – Admin/Owner/Guest roles, Admin → Users (role + groupAliases), Admin → Groups, owner dashboard and owner album/photo management (`/owner/albums`, `/owner/photos/[id]/edit`), AdminOrOwnerGuard and ownership enforcement
- [x] **Welcome email on user creation** – Configurable SMTP settings and welcome email subject/body in Site Config; sent when an admin creates a new user (optional)
- [x] **Force password change on first login** – System-generated or admin-set passwords mark the user to change password on first login; blocking modal/flow ensures password is updated before accessing protected areas
- [x] **Viewer member area** – `/member` dashboard for Viewer (guest) users with profile (including preferred language) and password change pages, plus role-based redirects to `/member` after login
- **Advanced photo metadata management**
  - [x] Configurable EXIF display (site config: choose which EXIF fields to show; lightbox and display respect it)
  - [x] Re-extract EXIF per photo (admin photo edit)
  - [x] Custom metadata fields (e.g. rating, category) editable per photo
  - [x] Bulk metadata operations: bulk re-extract EXIF (album page), bulk set date/make/model via Set Metadata dialog
  - [x] Manual override of EXIF-derived fields (date taken, make, model) in photo edit and bulk Set Metadata
  - [x] **IPTC/XMP import** – On upload and on “Re-extract from file”, IPTC and XMP metadata are extracted (exifr) and stored in the photo’s `iptcXmp` field (keywords, caption, copyright, creator, city, country, etc.); API and templates can use `iptcXmp`. Export (write back to file) optional/future.

### Phase 3 (Next 12 months) *
- [x] Import/Sync & storage migration: export/import portable packages, import from raw folders, and migrate photo storage between providers (see [`docs/archive/development/design/IMPORT_SYNC_DESIGN.md`](docs/archive/development/design/IMPORT_SYNC_DESIGN.md) and [`docs/archive/development/PHASE_3_WORKFLOW.md`](docs/archive/development/PHASE_3_WORKFLOW.md))
- [x] **AI-powered photo tagging** – Suggest tags per photo or in bulk; supports local storage and Google Drive (downloads to temp file); **Local AI provider fully implemented** with TensorFlow.js MobileNet v2 model for on-device classification; design in [`docs/archive/development/design/AI_TAGGING_DESIGN.md`](docs/archive/development/design/AI_TAGGING_DESIGN.md)
- [x] **Site-wide template packs** — Visitor-facing **packs** are registered in code (`frontend/src/lib/template-packs/registry.ts`): required shells **Home**, **Gallery** (albums list), **Album**, **Login**, plus optional chrome such as **Header** / **Footer** (see `types.ts`). **About** and **custom / Page Builder pages** are not separate pack components; they use the shared **page builder** (`PageRenderer` + modules from site config). Admin selects the active pack and options under **Site configuration** (theme/layout) and **Template configuration** (component visibility, etc.). Adding a built-in pack means new Svelte under `frontend/src/lib/templates/<packId>/` plus a **registry** entry — not a loose per-folder `config.ts` as the only contract. Details: [`docs/development/TEMPLATING.md`](docs/development/TEMPLATING.md) (requirements, implementation, §8 pack appendix), [Part III checklist](docs/development/TEMPLATING.md#part-iii-implementation-checklist-and-backlog); Admin / themes: [`docs/guides/TEMPLATING_USER_GUIDE.md`](docs/guides/TEMPLATING_USER_GUIDE.md); page builder modules: [`docs/development/PAGE_BUILDER_MODULES.md`](docs/development/PAGE_BUILDER_MODULES.md).
- [x] **Advanced analytics** – Admin analytics dashboard (views, search, tags, storage); event logging with privacy (hashed IPs); design in [`docs/archive/development/design/ADVANCED_ANALYTICS_DESIGN.md`](docs/archive/development/design/ADVANCED_ANALYTICS_DESIGN.md)
- [x] **API marketplace** – Public API at `/api/v1/` with OpenAPI docs; API keys and scopes; developer portal (`/developers`, `/developers/keys`, `/developers/docs`); marketplace (`/marketplace`, submit, admin approval); design in [`docs/archive/development/design/API_MARKETPLACE.md`](docs/archive/development/design/API_MARKETPLACE.md)
- [x] **Smart tag suggestions & tag-based search optimization** – Context-based tag suggestions from similar photos, IPTC keywords, location, and patterns; optimized search with compound indexes and relevance scoring; design in [`docs/archive/development/design/SMART_TAG_SUGGESTIONS_DESIGN.md`](docs/archive/development/design/SMART_TAG_SUGGESTIONS_DESIGN.md)

### Phase 4 (Next 18 months) *
- [ ] Enterprise features (SSO, audit logs, quotas, multi-tenancy)
- [ ] Video support
- [x] Advanced collaboration — album comments (Phase 4 Stage 3 MVP — see [`docs/archive/development/PHASE_4_WORKFLOW.md`](docs/archive/development/PHASE_4_WORKFLOW.md) supplementary detail)
- [x] Integration marketplace (Phase 4 Stage 2 — see [`docs/archive/development/PHASE_4_WORKFLOW.md`](docs/archive/development/PHASE_4_WORKFLOW.md) supplementary detail)
- [x] White-label solutions (Phase 4 Stage 1 — see [`docs/archive/development/PHASE_4_WORKFLOW.md`](docs/archive/development/PHASE_4_WORKFLOW.md))
- [ ] Mobile app development

*Note: Roadmap phases and timelines are subject to change based on user feedback, technical requirements, and development priorities.

## 🔐 Access Control

### Album Access Levels
- **Published Albums**: Albums must be published (`isPublished: true`) to be visible on the frontend
  - Default: New albums are published by default (`isPublished: true`)
  - Missing field: Albums without `isPublished` field are treated as published (backward compatibility)
- **Public Albums**: Published albums that are public (`isPublic: true`) - visible to all users (logged in or anonymous)
- **Private Albums**: Published albums that are private (`isPublic: false`) - require authentication
  - **Open Private**: No specific restrictions - visible to all logged-in users
    - Albums with empty or missing `allowedUsers` and `allowedGroups` arrays
  - **Restricted Private**: Limited to specific users or groups
    - `allowedUsers`: Array of specific user IDs
    - `allowedGroups`: Array of group aliases
    - User must be in `allowedUsers` OR belong to one of `allowedGroups`

### User Roles
- **Admin**: Full access to dashboard, storage settings, and administrative functions
- **Owner**: Access to own albums + public albums + albums with granted access
  - Can create, edit, and delete own albums
  - Can upload and manage photos in own albums
  - Can edit profile and change password
- **Guest**: Access to albums based on permissions

User management (Admin → Users) includes assigning **role** (admin/owner/guest) and **groups**; groups are used to limit who can access specific albums (see **Groups** below).

### Role-Based Redirects
- **Admin users**: Redirected to `/admin` after login
- **Owner users**: Redirected to `/owner` (owner dashboard) after login
- **Guest/Viewer users**: Redirected to `/member` (member area) after login

### Album Ownership
- Albums track who created them via `createdBy` field
- Owners can only edit/delete albums they created
- Admins can manage all albums regardless of ownership

### Groups (user role & permissions)
- **Groups** limit access to specific albums and are part of user role/permission management.
- **Users** have `groupAliases`: the list of groups they belong to (set in Admin → Users when creating/editing a user).
- **Albums** can be restricted with `allowedUsers` (specific user IDs) and/or `allowedGroups` (group aliases).
- A user can access a restricted private album if they are in `allowedUsers` **or** if one of their `groupAliases` is in the album’s `allowedGroups`.
- Admin → **Groups** defines groups (alias, name); Admin → **Users** assigns users to groups; album edit sets which groups (and users) can access that album.

### Implementation status (user roles & groups)

| Area | Status | Notes |
|------|--------|--------|
| **Admin → Users** | ✅ Done | Create/edit users with role (admin/owner/guest), groupAliases, blocked, storage providers. List with role/blocked filters. |
| **Admin → Groups** | ✅ Done | CRUD groups (alias, name). |
| **User/Album schema** | ✅ Done | User has `groupAliases`; Album has `allowedUsers`, `allowedGroups` in DB and create DTO. |
| **Owner management** | ✅ Done | Owner dashboard (`/owner/albums`), owner album CRUD and photo upload/edit/delete; owner photo edit at `/owner/photos/[id]/edit`; backend AdminOrOwnerGuard and ownership enforcement (album.createdBy / photo’s album). |
| **Album edit – access control UI** | ✅ Done | Admin album edit form includes access section with **allowedUsers** and **allowedGroups** selectors, persisted via the admin albums API. |
| **Album update API** | ✅ Done | Backend `UpdateAlbumDto` and PUT handler accept and persist `allowedUsers` / `allowedGroups` and serialize them for admin/owner UIs. |
| **Album list by access** | ✅ Done | Public albums and hierarchy APIs use an access context (user + groups) to filter by `isPublic`, `createdBy`, `allowedUsers`, and `allowedGroups` so restricted albums are only returned to permitted users. |

---

**Made with ❤️ by the OpenShutter Team**

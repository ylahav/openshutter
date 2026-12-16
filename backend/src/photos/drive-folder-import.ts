const EXT_MIME: Record<string, string> = {
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.png': 'image/png',
	'.gif': 'image/gif',
	'.bmp': 'image/bmp',
	'.webp': 'image/webp',
	'.tif': 'image/tiff',
	'.tiff': 'image/tiff',
};

const IMPORTABLE_MIME = new Set(Object.values(EXT_MIME));

/** Folder path relative to the storage root. Rejects empty paths and `..`. */
export function normalizeStorageFolderPath(input: string): string | null {
	const normalized = input.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
	if (!normalized) return null;
	const parts = normalized.split('/').filter(Boolean);
	if (parts.length === 0) return null;
	if (parts.some((part) => part === '.' || part === '..')) return null;
	return parts.join('/');
}

function baseName(name: string): string {
	const parts = name.split('/');
	return parts[parts.length - 1] || name;
}

export function extensionOf(name: string): string {
	const base = baseName(name);
	const dot = base.lastIndexOf('.');
	if (dot <= 0) return '';
	return base.slice(dot).toLowerCase();
}

/** Photos the upload page accepts. Skips thumbnail derivatives (`thumb-…`). */
export function isImportableImageFile(name: string, mimeType?: string): boolean {
	const base = baseName(name);
	if (!base || base.startsWith('.')) return false;
	if (base.toLowerCase().startsWith('thumb-')) return false;
	const ext = extensionOf(base);
	if (ext && EXT_MIME[ext]) return true;
	const mime = (mimeType || '').toLowerCase();
	if (mime === 'image/jpg') return true;
	return IMPORTABLE_MIME.has(mime);
}

export function mimeTypeForImport(name: string, mimeType?: string): string {
	const mime = (mimeType || '').toLowerCase();
	if (mime === 'image/jpg' || mime === 'image/jpeg') return 'image/jpeg';
	if (IMPORTABLE_MIME.has(mime)) return mime;
	return EXT_MIME[extensionOf(name)] || 'image/jpeg';
}

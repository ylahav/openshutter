type PhotoSizeLike = {
	width?: number;
	height?: number;
	rotation?: number;
	dimensions?: { width?: number; height?: number } | null;
	metadata?: { width?: number; height?: number } | null;
};

/** Original pixel size after display-only rotation, if known. */
export function photoPixelSize(photo: PhotoSizeLike | null | undefined): { width: number; height: number } | null {
	let width = Number(photo?.dimensions?.width ?? photo?.metadata?.width ?? photo?.width ?? 0);
	let height = Number(photo?.dimensions?.height ?? photo?.metadata?.height ?? photo?.height ?? 0);
	if (photo?.rotation === 90 || photo?.rotation === -90) {
		const swapped = width;
		width = height;
		height = swapped;
	}
	if (!(width > 0 && height > 0)) return null;
	return { width, height };
}

/** CSS `aspect-ratio` value, or empty when dimensions are unknown. */
export function photoAspectRatioCss(photo: PhotoSizeLike | null | undefined): string {
	const size = photoPixelSize(photo);
	return size ? `${size.width} / ${size.height}` : '';
}

/** Aspect ratio width/height for justified photo rows. */
export function photoAspectRatio(photo: PhotoSizeLike): number {
	const size = photoPixelSize(photo);
	return size ? size.width / size.height : 1;
}

export type JustifiedCell<T> = { item: T; widthPx: number; heightPx: number };

/**
 * Pack photos into rows of roughly `targetRowHeight`, scaling each row to fill `containerWidth`.
 */
export function layoutJustifiedRows<T extends { aspect: number }>(
	items: T[],
	containerWidth: number,
	targetRowHeight: number,
	gap: number
): JustifiedCell<T>[][] {
	if (items.length === 0 || containerWidth <= 0) return [];

	const rows: T[][] = [];
	let row: T[] = [];

	const rowRawWidth = (r: T[]) =>
		r.reduce((s, p) => s + p.aspect * targetRowHeight, 0) + gap * Math.max(0, r.length - 1);

	for (const item of items) {
		const next = [...row, item];
		if (row.length > 0 && rowRawWidth(next) > containerWidth) {
			rows.push(row);
			row = [item];
		} else {
			row = next;
		}
	}
	if (row.length) rows.push(row);

	return rows.map((r) => {
		const rawSum = r.reduce((s, p) => s + p.aspect * targetRowHeight, 0);
		const available = containerWidth - gap * (r.length - 1);
		const scale = available / rawSum;
		const heightPx = targetRowHeight * scale;
		return r.map((item) => ({
			item,
			widthPx: item.aspect * heightPx,
			heightPx,
		}));
	});
}
